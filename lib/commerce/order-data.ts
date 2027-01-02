import 'server-only';

import { getSupabaseAdmin, type AppUser } from '@/lib/auth';
import type { OnlineSale } from '@/lib/storage';
import { callInbox, inboxDatabase, inboxDatabaseError, isUuid } from '@/lib/whatsapp-inbox';
import { canChangeStatus, couriers, orderStatusLabels, type Courier } from './orders';
import { getSharedProductForStaff } from './retailer-data';
import { getShopProductByCode } from './shop-data';
import type { Order, OrderEvent, OrderItem, OrderStatus } from './staff-types';
import { readOrderMessage, type OrderCustomer } from './whatsapp';

type OrderRow = {
  id: string; number: number; conversation_id: string | null; message_id: string | null; customer_name: string; customer_phone: string; customer_address: string;
  items: OrderItem[]; status: OrderStatus; history: OrderEvent[]; courier: Courier | null; tracking_id: string | null; opened_at: string | null; staff_name: string; created_at: string;
};
const columns = 'id,number,conversation_id,message_id,customer_name,customer_phone,customer_address,items,status,history,courier,tracking_id,opened_at,staff_name,created_at';
const DUPLICATE = '23505';
const NOT_ENOUGH_STOCK = 'EX001'; // raised by 005_order_stock.sql
const table = () => inboxDatabase().from('shop_orders');

const toOrder = (row: OrderRow): Order => ({
  id: row.id, number: `ELX-${row.number}`, conversationId: row.conversation_id, messageId: row.message_id,
  customer: { id: row.conversation_id ?? row.id, name: row.customer_name, phone: row.customer_phone.length > 10 ? `+${row.customer_phone}` : row.customer_phone, address: row.customer_address },
  items: row.items, status: row.status, history: row.history, placedAt: new Date(row.created_at).toISOString(),
  courier: row.courier, trackingId: row.tracking_id, opened: row.opened_at !== null, staffName: row.staff_name,
});

/** Newest first. Callers must check getCurrentUser() first: everything here except trackOrder is for staff. */
export async function listOrders(conversationId?: string): Promise<Order[]> {
  // shortcut: the newest 500 orders. Add paging when there are more.
  const query = table().select(columns);
  const { data, error } = await (conversationId ? query.eq('conversation_id', conversationId) : query).order('number', { ascending: false }).limit(500);
  if (error) throw inboxDatabaseError('listOrders', error.code);
  return (data as OrderRow[]).map(toOrder);
}

export async function getOrder(id: string): Promise<Order | null> {
  if (!isUuid(id)) return null;
  const { data, error } = await table().select(columns).eq('id', id).maybeSingle();
  if (error) throw inboxDatabaseError('getOrder', error.code);
  return data && toOrder(data as OrderRow);
}

export async function countNewOrders(): Promise<number> {
  const { count, error } = await table().select('id', { count: 'exact', head: true }).is('opened_at', null).neq('status', 'cancelled');
  if (error) throw inboxDatabaseError('countNewOrders', error.code);
  return count ?? 0;
}

export async function markOrderOpened(id: string): Promise<void> {
  const { error } = await table().update({ opened_at: new Date().toISOString() }).eq('id', id).is('opened_at', null);
  if (error) throw inboxDatabaseError('markOrderOpened', error.code);
}

export type NewOrder = OrderCustomer & { messageId: string; items: { code: string; quantity: number; priceInr: number }[] };

/** Online orders added up by product and month for the staff totals. The database does the adding, so no customer details leave it. */
export async function readOnlineSales(): Promise<OnlineSale[]> {
  if (!getSupabaseAdmin()) return [];
  try { return await callInbox<OnlineSale[]>('shop_online_sales'); }
  catch (error) {
    console.error('Unable to load online sales.', error instanceof Error ? error.message : 'unknown');
    throw new Error('Online orders could not be loaded.');
  }
}

/** One product sold through a retailer's link. Both amounts are for one piece. There are no customer details in it: retailers see their own. */
export type RetailerSale = { number: string; at: string; status: OrderStatus; name: string; code: string; quantity: number; companyInr: number; shareInr: number; retailerId: string; retailerName: string };

/** Newest first. Without an ID it returns every retailer's sales, for staff only. */
export async function readRetailerSales(retailerId?: string): Promise<RetailerSale[]> {
  if (!getSupabaseAdmin()) return [];
  const PAGE = 1000, sales: RetailerSale[] = [];
  for (let start = 0; ; start += PAGE) {
    const { data, error } = await table().select('number,status,items,created_at').contains('items', JSON.stringify([{ retailer: retailerId ? { id: retailerId } : {} }])).order('number', { ascending: false }).range(start, start + PAGE - 1);
    if (error) throw inboxDatabaseError('readRetailerSales', error.code);
    for (const row of data as Pick<OrderRow, 'number' | 'status' | 'items' | 'created_at'>[]) for (const { name, code, quantity, priceInr, retailer } of row.items) {
      if (retailer && (!retailerId || retailer.id === retailerId)) sales.push({ number: `ELX-${row.number}`, at: new Date(row.created_at).toISOString(), status: row.status, name, code, quantity, companyInr: priceInr, shareInr: retailer.shareInr, retailerId: retailer.id, retailerName: retailer.name });
    }
    if (data.length < PAGE) return sales;
  }
}

/** Units left by product code, or null when unknown. For staff only. */
export async function readUnitsLeft(): Promise<Map<string, number> | null> {
  try { return new Map((await callInbox<{ code: string; units_left: number }[]>('shop_stock')).map(item => [item.code, Math.max(0, item.units_left)])); }
  catch (error) { console.error('Unable to load stock.', error instanceof Error ? error.message : 'unknown'); return null; }
}

/** The products come from the customer's saved message, not from the browser. Creating it twice returns the first order. The database refuses an order for more than is left. */
export async function createOrder(input: NewOrder, user: AppUser): Promise<{ id: string; number: string } | { short: string[] } | 'not_found'> {
  const { data: message, error: messageError } = await inboxDatabase().from('wa_messages').select('conversation_id,direction,body').eq('id', input.messageId).maybeSingle();
  if (messageError) throw inboxDatabaseError('createOrder', messageError.code);
  const request = message?.direction === 'in' ? readOrderMessage(message.body) : null;
  const items: OrderItem[] = [];
  for (const { code, quantity, priceInr } of input.items) {
    const asked = request?.items.some(item => item.code === code);
    if (asked && request?.retailerId) {
      const shared = await getSharedProductForStaff(code, request.retailerId);
      if (!shared) return 'not_found';
      // Our part is the retailer price; whatever the customer paid above it is the retailer's.
      const companyInr = Math.min(priceInr, shared.baseInr);
      items.push({ name: shared.name, code: shared.code, priceInr: companyInr, quantity, retailer: { ...shared.retailer, shareInr: Math.round((priceInr - companyInr) * 100) / 100 } });
      continue;
    }
    const product = asked ? await getShopProductByCode(code) : null;
    if (!product) return 'not_found';
    items.push({ name: product.name, code: product.code, priceInr, quantity });
  }
  if (!message || !items.length) return 'not_found';

  const created = await table().insert({
    conversation_id: message.conversation_id, message_id: input.messageId, customer_name: input.name, customer_phone: input.phone, customer_address: input.address,
    items, history: [{ status: 'new', at: new Date().toISOString() }], staff_id: user.id, staff_name: user.name,
  }).select('id,number').single();
  if (created.error?.code === NOT_ENOUGH_STOCK) {
    const short = JSON.parse(created.error.details) as { code: string; left: number }[];
    return { short: short.map(({ code, left }) => `${items.find(item => item.code === code)?.name ?? code}: ${left} left`) };
  }
  const saved = created.error?.code === DUPLICATE
    ? await table().select('id,number').eq('message_id', input.messageId).neq('status', 'cancelled').single() : created;
  if (saved.error) throw inboxDatabaseError('createOrder', saved.error.code);
  return { id: saved.data.id, number: `ELX-${saved.data.number}` };
}

export type OrderChange = { status?: OrderStatus; courier?: Courier; trackingId?: string };

/** Moves one step, or corrects the tracking ID of a shipped order. "conflict" means the step is not allowed or someone else changed it first. */
export async function changeOrder(id: string, { status, courier, trackingId }: OrderChange): Promise<'saved' | 'not_found' | 'conflict'> {
  const order = await getOrder(id);
  if (!order) return 'not_found';
  if (status ? !canChangeStatus(order.status, status) : order.status !== 'shipped') return 'conflict';
  const { data, error } = await table().update({
    ...(status && { status, history: [...order.history, { status, at: new Date().toISOString() }] }),
    ...(courier && trackingId && { courier, tracking_id: trackingId }),
  }).eq('id', id).eq('status', order.status).select('id');
  if (error) throw inboxDatabaseError('changeOrder', error.code);
  return data.length ? 'saved' : 'conflict';
}

export type TrackedOrder = { number: string; status: string; steps: { label: string; at: string }[]; courier: { name: string; url: string; trackingId: string } | null };

/** Public. Needs the order number and its phone number, and never returns the name, address, phone or price. */
export async function trackOrder(number: number, phone: string): Promise<TrackedOrder | null> {
  const { data, error } = await table().select(columns).eq('number', number).maybeSingle();
  if (error) throw inboxDatabaseError('trackOrder', error.code);
  const row = data as OrderRow | null;
  // The last ten digits, so the number matches with or without the country code.
  if (!row || row.customer_phone.slice(-10) !== phone.slice(-10)) return null;
  return {
    number: `ELX-${row.number}`, status: orderStatusLabels[row.status],
    steps: row.history.map(({ status, at }) => ({ label: orderStatusLabels[status], at })),
    courier: row.courier && row.tracking_id ? { ...couriers[row.courier], trackingId: row.tracking_id } : null,
  };
}

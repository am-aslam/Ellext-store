import 'server-only';

import type { AppUser } from '@/lib/auth';
import { inboxDatabase, inboxDatabaseError, isUuid } from '@/lib/whatsapp-inbox';
import { canChangeStatus, couriers, orderStatusLabels, type Courier } from './orders';
import { getShopProductByCode } from './shop-data';
import type { Order, OrderEvent, OrderItem, OrderStatus } from './staff-types';
import { readOrderMessage, type OrderCustomer } from './whatsapp';

type OrderRow = {
  id: string; number: number; conversation_id: string | null; message_id: string | null; customer_name: string; customer_phone: string; customer_address: string;
  items: OrderItem[]; status: OrderStatus; history: OrderEvent[]; courier: Courier | null; tracking_id: string | null; opened_at: string | null; staff_name: string; created_at: string;
};
const columns = 'id,number,conversation_id,message_id,customer_name,customer_phone,customer_address,items,status,history,courier,tracking_id,opened_at,staff_name,created_at';
const DUPLICATE = '23505';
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

export type NewOrder = OrderCustomer & { messageId: string; variant?: string; quantity: number; priceInr: number };

/** The product comes from the customer's saved message, not from the browser. Creating it twice returns the first order. */
export async function createOrder(input: NewOrder, user: AppUser): Promise<{ id: string; number: string } | 'not_found' | 'bad_option'> {
  const { data: message, error: messageError } = await inboxDatabase().from('wa_messages').select('conversation_id,direction,body').eq('id', input.messageId).maybeSingle();
  if (messageError) throw inboxDatabaseError('createOrder', messageError.code);
  const request = message?.direction === 'in' ? readOrderMessage(message.body) : null;
  const product = request && await getShopProductByCode(request.code);
  if (!message || !product) return 'not_found';
  if (product.variants ? !product.variants.some(item => item.label === input.variant) : input.variant) return 'bad_option';

  const item: OrderItem = { name: product.name, code: product.code, ...(input.variant && { variant: input.variant }), priceInr: input.priceInr, quantity: input.quantity };
  const created = await table().insert({
    conversation_id: message.conversation_id, message_id: input.messageId, customer_name: input.name, customer_phone: input.phone, customer_address: input.address,
    items: [item], history: [{ status: 'new', at: new Date().toISOString() }], staff_id: user.id, staff_name: user.name,
  }).select('id,number').single();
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

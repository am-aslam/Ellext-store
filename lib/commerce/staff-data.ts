import 'server-only';

import { callInbox, inboxDatabase, inboxDatabaseError, isUuid } from '@/lib/whatsapp-inbox';
import { listOrders, readUnitsLeft } from './order-data';
import { getSharedProductForStaff } from './retailer-data';
import { getShopProductByCode } from './shop-data';
import type { Conversation, ConversationSummary, Customer, MessageStatus, OrderRequest } from './staff-types';
import { readOrderMessage } from './whatsapp';

type CustomerRow = { id: string; name: string; phone: string | null };
type ListRow = { id: string; customer_id: string; name: string; phone: string | null; last_customer_message_at: string | null; unread: number; last_direction: 'in' | 'out'; last_type: string; last_body: string; last_sent_at: string };
type MessageRow = { id: string; direction: 'in' | 'out'; type: string; body: string; sent_at: string; status: MessageStatus | null; staff_name: string | null };

// A reply still "sending" after this long means the server stopped before Meta answered.
const SENDING_LIMIT_MS = 60_000;
const iso = (value: string) => new Date(value).toISOString();
const toCustomer = ({ id, name, phone }: CustomerRow): Customer => ({ id, name: name || (phone ? `+${phone}` : 'WhatsApp customer'), phone: phone ? `+${phone}` : 'Phone hidden by WhatsApp' });
const toText = (type: string, body: string) => type === 'text' ? body : `Unsupported message (${type.replace(/_/g, ' ')})`;

const readRequest = ({ direction, type, body }: MessageRow) => direction === 'in' && type === 'text' ? readOrderMessage(body) : null;

async function toOrderRequest(row: MessageRow, unitsLeft: Map<string, number> | null): Promise<OrderRequest | undefined> {
  const message = readRequest(row);
  if (!message) return undefined;
  const { name, phone, address, retailerId } = message;
  const found = await Promise.all(message.items.map(async item => ({ ...item, ...(retailerId ? await getSharedProductForStaff(item.code, retailerId).then(shared => ({ product: shared, retailer: shared && { ...shared.retailer, baseInr: shared.baseInr } })) : { product: await getShopProductByCode(item.code), retailer: null }) })));
  const items = found.flatMap(({ product, retailer, code, quantity }) => product ? [{ name: product.name, code, image: product.photo, priceInr: product.priceInr, quantity, left: unitsLeft?.get(product.code) ?? null, ...(retailer && { retailer }) }] : []);
  // Shown to staff, so a product missing from the order is never a surprise.
  return items.length ? { name, phone, address, items, missing: found.filter(item => !item.product).map(item => item.code) } : undefined;
}

/** Staff data source. Callers must check getCurrentUser() first: these read with full database access. */
export async function listConversations(): Promise<ConversationSummary[]> {
  const rows = await callInbox<ListRow[]>('wa_list_conversations');
  return rows.map(row => ({
    id: row.id, unread: row.unread,
    customer: toCustomer({ id: row.customer_id, name: row.name, phone: row.phone }),
    lastCustomerMessageAt: row.last_customer_message_at && iso(row.last_customer_message_at),
    lastMessage: { direction: row.last_direction, text: toText(row.last_type, row.last_body), sentAt: iso(row.last_sent_at) },
  }));
}

export async function getConversation(id: string): Promise<Conversation | null> {
  if (!isUuid(id)) return null;
  const database = inboxDatabase();
  const [chat, messages, orders] = await Promise.all([
    database.from('wa_conversations').select('id,last_customer_message_at,customer:wa_customers(id,name,phone)').eq('id', id).maybeSingle(),
    // shortcut: the newest 500 messages. Add "load older" when a chat gets longer.
    database.from('wa_messages').select('id,direction,type,body,sent_at,status,staff_name').eq('conversation_id', id)
      .order('sent_at', { ascending: false }).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(500),
    // The chat must still open when orders cannot be loaded.
    listOrders(id).catch(error => { console.error('Unable to load chat orders.', error instanceof Error ? error.message : 'unknown'); return null; }),
  ]);
  if (chat.error) throw inboxDatabaseError('getConversation', chat.error.code);
  if (messages.error) throw inboxDatabaseError('getConversation', messages.error.code);
  if (!chat.data) return null;
  const now = Date.now();
  const unitsLeft = (messages.data as MessageRow[]).some(readRequest) ? await readUnitsLeft() : null;
  return {
    id,
    customer: { ...toCustomer(chat.data.customer as unknown as CustomerRow), address: orders?.[0]?.customer.address },
    lastCustomerMessageAt: chat.data.last_customer_message_at && iso(chat.data.last_customer_message_at),
    messages: await Promise.all((messages.data as MessageRow[]).reverse().map(async row => ({
      id: row.id, direction: row.direction, text: toText(row.type, row.body), sentAt: iso(row.sent_at),
      ...(row.status && { status: row.status === 'sending' && now - Date.parse(row.sent_at) > SENDING_LIMIT_MS ? 'unconfirmed' : row.status }),
      ...(row.staff_name && { staffName: row.staff_name }),
      orderRequest: await toOrderRequest(row, unitsLeft),
    }))),
    orders,
  };
}

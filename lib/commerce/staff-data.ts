import 'server-only';

import { callInbox, inboxDatabase, inboxDatabaseError, isUuid } from '@/lib/whatsapp-inbox';
import { buildMockOrders, mockCustomers } from './mock/inbox';
import type { Conversation, ConversationSummary, Customer, MessageStatus, StaffOrder } from './staff-types';

type CustomerRow = { id: string; name: string; phone: string | null };
type ListRow = { id: string; customer_id: string; name: string; phone: string | null; last_customer_message_at: string | null; unread: number; last_direction: 'in' | 'out'; last_type: string; last_body: string; last_sent_at: string };
type MessageRow = { id: string; direction: 'in' | 'out'; type: string; body: string; sent_at: string; status: MessageStatus | null; staff_name: string | null };

// A reply still "sending" after this long means the server stopped before Meta answered.
const SENDING_LIMIT_MS = 60_000;
const iso = (value: string) => new Date(value).toISOString();
const toCustomer = ({ id, name, phone }: CustomerRow): Customer => ({ id, name: name || (phone ? `+${phone}` : 'WhatsApp customer'), phone: phone ? `+${phone}` : 'Phone hidden by WhatsApp' });
const toText = (type: string, body: string) => type === 'text' ? body : `Unsupported message (${type.replace(/_/g, ' ')})`;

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
  const [chat, messages] = await Promise.all([
    database.from('wa_conversations').select('id,last_customer_message_at,customer:wa_customers(id,name,phone)').eq('id', id).maybeSingle(),
    // shortcut: the newest 500 messages. Add "load older" when a chat gets longer.
    database.from('wa_messages').select('id,direction,type,body,sent_at,status,staff_name').eq('conversation_id', id)
      .order('sent_at', { ascending: false }).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(500),
  ]);
  if (chat.error) throw inboxDatabaseError('getConversation', chat.error.code);
  if (messages.error) throw inboxDatabaseError('getConversation', messages.error.code);
  if (!chat.data) return null;
  const now = Date.now();
  return {
    id,
    customer: toCustomer(chat.data.customer as unknown as CustomerRow),
    lastCustomerMessageAt: chat.data.last_customer_message_at && iso(chat.data.last_customer_message_at),
    messages: (messages.data as MessageRow[]).reverse().map(row => ({
      id: row.id, direction: row.direction, text: toText(row.type, row.body), sentAt: iso(row.sent_at),
      ...(row.status && { status: row.status === 'sending' && now - Date.parse(row.sent_at) > SENDING_LIMIT_MS ? 'unconfirmed' : row.status }),
      ...(row.staff_name && { staffName: row.staff_name }),
    })),
    // Orders are still demo data, so none belong to a real customer yet.
    orders: [],
  };
}

/** Demo data, newest first. */
export async function listOrders(): Promise<StaffOrder[]> {
  return buildMockOrders(Date.now()).map(order => ({
    ...order,
    customer: mockCustomers.find(customer => customer.id === order.customerId)!,
    conversationId: null,
  })).sort((a, b) => b.placedAt.localeCompare(a.placedAt));
}

export async function getOrder(id: string): Promise<StaffOrder | null> {
  return (await listOrders()).find(order => order.id === id) ?? null;
}

import 'server-only';

import { buildMockInbox, mockCustomers, mockTemplates } from './mock/inbox';
import type { Conversation, ConversationSummary, MessageTemplate, StaffOrder } from './staff-types';

function readConversations(): Conversation[] {
  const { conversations, orders } = buildMockInbox(Date.now());
  return conversations.map(({ id, customerId, unread, messages }) => {
    const customer = mockCustomers.find(item => item.id === customerId)!;
    const { text, sentAt, direction, attachment } = messages[messages.length - 1];
    return {
      id, customer, unread, messages,
      lastMessage: { text, sentAt, direction, attachment },
      lastCustomerMessageAt: messages.filter(message => message.direction === 'in').pop()?.sentAt ?? null,
      orders: orders.filter(order => order.customerId === customerId).sort((a, b) => b.placedAt.localeCompare(a.placedAt)),
    };
  });
}

/** Staff data source. Callers must check getCurrentUser() first. Replace these function bodies when a real backend exists. */
export async function listConversations(): Promise<ConversationSummary[]> {
  return readConversations().map(({ messages: _messages, orders: _orders, ...summary }) => summary);
}

export async function getConversation(id: string): Promise<Conversation | null> {
  return readConversations().find(conversation => conversation.id === id) ?? null;
}

/** Newest first. */
export async function listOrders(): Promise<StaffOrder[]> {
  const { orders, conversations } = buildMockInbox(Date.now());
  return orders.map(order => ({
    ...order,
    customer: mockCustomers.find(customer => customer.id === order.customerId)!,
    conversationId: conversations.find(conversation => conversation.customerId === order.customerId)?.id ?? null,
  })).sort((a, b) => b.placedAt.localeCompare(a.placedAt));
}

export async function getOrder(id: string): Promise<StaffOrder | null> {
  return (await listOrders()).find(order => order.id === id) ?? null;
}

export async function listMessageTemplates(): Promise<MessageTemplate[]> {
  return mockTemplates;
}

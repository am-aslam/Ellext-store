// Staff-only shapes. Shop code must not import this file: it describes customer details.
export type Customer = { id: string; name: string; phone: string; address?: string };

export type MessageStatus = 'sent' | 'delivered' | 'read' | 'failed';
export type Attachment =
  | { kind: 'image'; name: string; sizeKb: number; src: string }
  | { kind: 'file'; name: string; sizeKb: number }
  | { kind: 'voice'; seconds: number };
export type Message = {
  id: string;
  direction: 'in' | 'out';
  text: string;
  sentAt: string;
  status?: MessageStatus;
  templateId?: string;
  attachment?: Attachment;
};
export type MessageTemplate = { id: string; name: string; body: string };

export type OrderStatus = 'new' | 'confirmed' | 'packed' | 'shipped' | 'delivered' | 'cancelled';
/** Name, code, variant and price are copied when the order is placed, so later product edits never change it. */
export type OrderItem = { name: string; code: string; variant?: string; priceInr: number; quantity: number };
export type OrderEvent = { status: OrderStatus; at: string };
export type Order = { id: string; number: string; customerId: string; placedAt: string; status: OrderStatus; history: OrderEvent[]; items: OrderItem[] };
export type StaffOrder = Order & { customer: Customer; conversationId: string | null };
/** Status changes made in this tab, by order ID. */
export type OrderChanges = Record<string, OrderEvent[]>;

export type ConversationSummary = {
  id: string;
  customer: Customer;
  unread: number;
  lastCustomerMessageAt: string | null;
  lastMessage: Pick<Message, 'text' | 'sentAt' | 'direction' | 'attachment'>;
};
export type Conversation = ConversationSummary & { messages: Message[]; orders: Order[] };

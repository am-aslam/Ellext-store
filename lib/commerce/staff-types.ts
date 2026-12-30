// Staff-only shapes. Shop code must not import this file: it describes customer details.
export type Customer = { id: string; name: string; phone: string; address?: string };

/** "unconfirmed" means Meta never answered, so the reply may or may not have been sent. */
export type MessageStatus = 'sending' | 'unconfirmed' | 'sent' | 'delivered' | 'read' | 'failed';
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
  staffName?: string;
  attachment?: Attachment;
};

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
export type Conversation = Pick<ConversationSummary, 'id' | 'customer' | 'lastCustomerMessageAt'> & { messages: Message[]; orders: Order[] };

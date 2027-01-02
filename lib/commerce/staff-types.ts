import type { Courier } from './orders';
import type { OrderCustomer } from './whatsapp';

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
  orderRequest?: OrderRequest;
};

export type OrderStatus = 'new' | 'confirmed' | 'packed' | 'shipped' | 'delivered' | 'cancelled';
/** Name, code and price are copied when the order is placed, so later product edits never change it. */
// `variant` is only on orders from before the shop used real products.
export type OrderItem = { name: string; code: string; variant?: string; priceInr: number; quantity: number;
  /** Sold through a retailer's link. priceInr is then only the EllextStore share, so no total ever counts the retailer's money as ours. */
  retailer?: { id: string; name: string; shareInr: number } };
export type OrderEvent = { status: OrderStatus; at: string };
export type Order = {
  id: string; number: string; placedAt: string; status: OrderStatus; history: OrderEvent[]; items: OrderItem[];
  customer: Customer; conversationId: string | null; messageId: string | null;
  courier: Courier | null; trackingId: string | null;
  /** False until any staff member has opened it. */
  opened: boolean;
  /** Who created the order and confirmed the payment. */
  staffName: string;
};
/** What a customer asked for in an order message from the shop, with the shop's own product details. */
export type OrderRequest = OrderCustomer & { items: { name: string; code: string; image: string; priceInr: number; quantity: number; /** Units left, or null when unknown. */ left: number | null; /** Set for a retailer's link: the part of priceInr that is ours. */ retailer?: { id: string; name: string; baseInr: number } }[]; missing: string[] };

export type ConversationSummary = {
  id: string;
  customer: Customer;
  unread: number;
  lastCustomerMessageAt: string | null;
  lastMessage: Pick<Message, 'text' | 'sentAt' | 'direction' | 'attachment'>;
};
export type Conversation = Pick<ConversationSummary, 'id' | 'customer' | 'lastCustomerMessageAt'> & { /** Null when orders could not be loaded. */ messages: Message[]; orders: Order[] | null };

import type { Conversation, ConversationSummary, Message, Order } from './staff-types';

export const REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;
export const MAX_MESSAGE_LENGTH = 4096;

/** WhatsApp allows free text for 24 hours after the customer's last message. This only guides the screen: the database enforces it in wa_start_reply. */
export function getReplyWindow(lastCustomerMessageAt: string | null, now: number): { open: boolean; msLeft: number } {
  const last = lastCustomerMessageAt ? Date.parse(lastCustomerMessageAt) : NaN;
  if (!Number.isFinite(last)) return { open: false, msLeft: 0 };
  const msLeft = Math.min(REPLY_WINDOW_MS, Math.max(0, last + REPLY_WINDOW_MS - now));
  return { open: msLeft > 0, msLeft };
}

/** Enter sends, except with Shift, on a touch keyboard, or while an IME is composing (Safari then reports key code 229). */
export const isSendKey = ({ key, shiftKey, isComposing, keyCode }: { key: string; shiftKey: boolean; isComposing: boolean; keyCode: number }, touch: boolean) =>
  key === 'Enter' && !shiftKey && !isComposing && keyCode !== 229 && !touch;

export function formatTimeLeft(ms: number): string {
  const minutes = Math.max(1, Math.floor(ms / 60_000));
  return minutes < 60 ? `${minutes}m left` : `${Math.floor(minutes / 60)}h ${minutes % 60}m left`;
}

const timeZone = 'Asia/Kolkata';
const dateTime = new Intl.DateTimeFormat('en-IN', { timeZone, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const time = new Intl.DateTimeFormat('en-IN', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const shortDate = new Intl.DateTimeFormat('en-IN', { timeZone, day: 'numeric', month: 'short' });
const fullDate = new Intl.DateTimeFormat('en-IN', { timeZone, day: 'numeric', month: 'short', year: 'numeric' });
const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
export const formatDateTime = (value: string) => dateTime.format(new Date(value));
export const formatTime = (value: string) => time.format(new Date(value));

/** Today, Yesterday, then the date, by the calendar day in India. */
export function formatDay(value: string, now: number): string {
  const key = dayKey.format(new Date(value));
  if (key === dayKey.format(now)) return 'Today';
  if (key === dayKey.format(now - 24 * 60 * 60 * 1000)) return 'Yesterday';
  return key.slice(0, 4) === dayKey.format(now).slice(0, 4) ? shortDate.format(new Date(value)) : fullDate.format(new Date(value));
}

export const formatFileSize = (sizeKb: number) => sizeKb < 1000 ? `${sizeKb} KB` : `${(sizeKb / 1000).toFixed(1)} MB`;

export function getMessagePreview({ text, attachment }: Pick<Message, 'text' | 'attachment'>): string {
  if (text || !attachment) return text;
  return attachment.kind === 'image' ? 'Photo' : attachment.kind === 'voice' ? 'Voice note' : attachment.name;
}

export type UnreadChat = Pick<ConversationSummary, 'id' | 'unread' | 'lastCustomerMessageAt'>;
/** Chats that got a customer message between two checks. Reading a chat never counts as new. */
export function findNewChats(before: UnreadChat[], after: UnreadChat[]): UnreadChat[] {
  const old = new Map(before.map(chat => [chat.id, chat]));
  return after.filter(chat => {
    const previous = old.get(chat.id);
    return chat.unread > (previous?.unread ?? 0) || (chat.unread > 0 && (chat.lastCustomerMessageAt ?? '') > (previous?.lastCustomerMessageAt ?? ''));
  });
}

export const inboxTabs = ['All', 'New', 'Closed'] as const;
export type InboxTab = typeof inboxTabs[number];
export function isInTab(conversation: Pick<ConversationSummary, 'unread' | 'lastCustomerMessageAt'>, tab: InboxTab, now: number): boolean {
  if (tab === 'New') return conversation.unread > 0;
  return tab === 'All' || !getReplyWindow(conversation.lastCustomerMessageAt, now).open;
}

/** Splits text around a search term. Odd positions are the matches. */
export function splitMatches(text: string, query: string): string[] {
  return query ? text.split(new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi')) : [text];
}

export function searchMessages(messages: Message[], query: string): Message[] {
  const names = (message: Message) => message.attachment && 'name' in message.attachment ? message.attachment.name : '';
  return query ? messages.filter(message => splitMatches(message.text, query).length > 1 || splitMatches(names(message), query).length > 1) : messages;
}

/** Expects orders newest first, as staff-data returns them. */
export const findCurrentOrder = (orders: Order[]) => orders.find(order => order.status !== 'delivered' && order.status !== 'cancelled');

export function listSharedFiles(messages: Conversation['messages']) {
  return messages.flatMap(({ id, sentAt, attachment }) => attachment && attachment.kind !== 'voice' ? [{ id, sentAt, attachment }] : []).reverse();
}

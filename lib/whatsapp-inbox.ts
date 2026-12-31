import 'server-only';

import { getSupabaseAdmin, type AppUser } from '@/lib/auth';
import type { DeliveryUpdate, IncomingMessage } from '@/lib/whatsapp-webhook';
import type { MessageStatus } from '@/lib/commerce/staff-types';

const GRAPH_API = 'https://graph.facebook.com/v27.0';
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === 'string' && uuid.test(value);

export function inboxDatabase() {
  const client = getSupabaseAdmin();
  if (!client) throw new Error('The inbox database is not configured.');
  return client;
}

/** Keeps only the error code: database error text can contain a customer's phone number. */
export const inboxDatabaseError = (action: string, code: string | undefined) => new Error(`Inbox database error (${code || 'no answer'}) in ${action}.`);

export async function callInbox<T>(name: string, params: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await inboxDatabase().rpc(name, params);
  if (error) throw inboxDatabaseError(name, error.code);
  return data as T;
}

/** Saves all of one webhook call, or throws. Returns the IDs of messages that were new. */
export const saveWebhook = (messages: IncomingMessage[], statuses: DeliveryUpdate[]) =>
  callInbox<string[]>('wa_save_webhook', { p_messages: messages, p_statuses: statuses });

export const markRead = (conversationId: string, messageId: string) =>
  callInbox<null>('wa_mark_read', { p_conversation_id: conversationId, p_message_id: messageId });

type SendResult = { status: 'sent' | 'failed' | 'unconfirmed'; waMessageId: string | null; errorCode: number | null };

/** Never throws and never retries: without a clear answer the message may have been sent, so it is "unconfirmed". */
async function sendText(config: { token: string; phoneNumberId: string }, recipient: { phone: string | null; wa_user_id: string | null }, messageId: string, text: string): Promise<SendResult> {
  try {
    const response = await fetch(`${GRAPH_API}/${config.phoneNumberId}/messages`, {
      method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(10_000),
      headers: { authorization: `Bearer ${config.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp', recipient_type: 'individual', type: 'text', text: { preview_url: false, body: text },
        ...(recipient.phone ? { to: `+${recipient.phone}` } : { recipient: recipient.wa_user_id }),
        // Meta returns this with every delivery update, so an update can find the reply even if this call never answers.
        biz_opaque_callback_data: messageId,
      }),
    });
    const result = await response.json().catch(() => null) as { messages?: { id?: unknown }[]; error?: { code?: unknown } } | null;
    const waMessageId = result?.messages?.[0]?.id;
    if (response.ok && typeof waMessageId === 'string') return { status: 'sent', waMessageId, errorCode: null };
    const code = result?.error?.code;
    const errorCode = typeof code === 'number' && Number.isInteger(code) ? code : null;
    return { status: response.status >= 400 && response.status < 500 ? 'failed' : 'unconfirmed', waMessageId: null, errorCode };
  } catch { return { status: 'unconfirmed', waMessageId: null, errorCode: null }; }
}

type Started = { outcome: 'ready' | 'duplicate' | 'window_closed' | 'not_found'; phone: string | null; wa_user_id: string | null; status: MessageStatus | null };
export type ReplyResult = { outcome: 'not_configured' } | { outcome: 'window_closed' } | { outcome: 'not_found' } | { outcome: 'saved'; status: MessageStatus; errorCode: number | null };

export async function sendReply({ conversationId, messageId, text, user }: { conversationId: string; messageId: string; text: string; user: AppUser }): Promise<ReplyResult> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (!token || !phoneNumberId) return { outcome: 'not_configured' };

  // The database checks the 24-hour rule and saves the reply in one step. Only "ready" may be sent.
  const [started] = await callInbox<Started[]>('wa_start_reply', { p_conversation_id: conversationId, p_message_id: messageId, p_body: text, p_staff_id: user.id, p_staff_name: user.name });
  if (started.outcome === 'duplicate') return { outcome: 'saved', status: started.status ?? 'unconfirmed', errorCode: null };
  if (started.outcome !== 'ready') return { outcome: started.outcome };

  const sent = await sendText({ token, phoneNumberId }, started, messageId, text);
  if (sent.status !== 'sent') console.error(JSON.stringify({ event: 'whatsapp_reply_not_sent', status: sent.status, errorCode: sent.errorCode }));
  // If this fails the reply is already out, and Meta's delivery update will correct the saved status.
  try { await callInbox<null>('wa_finish_reply', { p_message_id: messageId, p_status: sent.status, p_wa_message_id: sent.waMessageId, p_error_code: sent.errorCode }); }
  catch (error) { console.error(JSON.stringify({ event: 'whatsapp_reply_status_not_saved', error: error instanceof Error ? error.message : 'unknown' })); }
  return { outcome: 'saved', status: sent.status, errorCode: sent.errorCode };
}

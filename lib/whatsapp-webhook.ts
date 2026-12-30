import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/** Names match the columns read by wa_save_webhook in 002_whatsapp_inbox.sql. */
export type IncomingMessage = { wa_message_id: string; wa_user_id: string | null; phone: string | null; name: string; type: string; body: string; sent_at: string | null };
export type DeliveryUpdate = { wa_message_id: string; message_id: string | null; status: string; error_code: number | null };

const sha256 = (value: string) => createHash('sha256').update(value).digest();

export function isMatchingToken(provided: string | null, expected: string): boolean {
  return provided !== null && timingSafeEqual(sha256(provided), sha256(expected));
}

/** Meta signs the exact bytes it sends, so check the raw body and never re-serialized JSON. */
export function isValidSignature(rawBody: Buffer, header: string | null, appSecret: string): boolean {
  const provided = /^sha256=([a-f0-9]{64})$/i.exec(header ?? '')?.[1];
  if (!provided) return false;
  return timingSafeEqual(Buffer.from(provided, 'hex'), createHmac('sha256', appSecret).update(rawBody).digest());
}

/** Returns null when the body is larger than maxBytes. */
export async function readRawBody(request: Request, maxBytes: number): Promise<Buffer | null> {
  if (Number(request.headers.get('content-length') || 0) > maxBytes) return null;
  if (!request.body) return Buffer.alloc(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks, bytes);
    bytes += value.byteLength;
    if (bytes > maxBytes) { await reader.cancel(); return null; }
    chunks.push(value);
  }
}

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(item => typeof item === 'object' && item !== null) : [];
}

const record = (value: unknown): Record<string, unknown> => records([value])[0] ?? {};
const text = (value: unknown, pattern = /^[^]{1,512}$/): string | null => typeof value === 'string' && pattern.test(value) ? value : null;
const phonePattern = /^[0-9]{5,20}$/;

/** Removes characters Postgres cannot store: null bytes and broken halves of emoji. */
export const cleanText = (value: string) => value.replace(/\0|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');

/** Reads only events for our own number. Meta sends one app all of its numbers' events. */
export function parseWebhook(payload: unknown, phoneNumberId: string) {
  const result = { messages: [] as IncomingMessage[], statuses: [] as DeliveryUpdate[], skipped: 0, otherNumbers: 0 };
  const values = records(record(payload).entry).flatMap(entry => records(entry.changes)).map(change => record(change.value));
  for (const value of values) {
    const messages = records(value.messages), statuses = records(value.statuses);
    if (!messages.length && !statuses.length) continue;
    if (record(value.metadata).phone_number_id !== phoneNumberId) { result.otherNumbers += 1; continue; }
    for (const message of messages) {
      const id = text(message.id), userId = text(message.from_user_id), phone = text(message.from, phonePattern);
      // System notices, such as a changed number, are not written by the customer and must not open the reply window.
      if (message.type === 'system') continue;
      if (!id || (!userId && !phone)) { result.skipped += 1; continue; }
      const contact = records(value.contacts).find(item => (userId && item.user_id === userId) || (phone && item.wa_id === phone));
      const name = record(contact?.profile).name, body = record(message.text).body;
      const time = new Date(Number(message.timestamp ?? NaN) * 1000);
      result.messages.push({
        wa_message_id: id, wa_user_id: userId, phone,
        name: typeof name === 'string' ? cleanText(name).trim().slice(0, 200) : '',
        type: text(message.type, /^[a-z_]{1,40}$/) ?? 'unknown',
        body: message.type === 'text' && typeof body === 'string' ? cleanText(body).slice(0, 65_536) : '',
        sent_at: Number.isFinite(time.getTime()) ? time.toISOString() : null,
      });
    }
    for (const update of statuses) {
      const id = text(update.id), status = update.status === 'played' ? 'read' : text(update.status, /^(sent|delivered|read|failed)$/);
      if (!id || !status) continue;
      const code = records(update.errors)[0]?.code;
      result.statuses.push({
        wa_message_id: id, status,
        message_id: text(update.biz_opaque_callback_data, /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i),
        error_code: typeof code === 'number' && Number.isInteger(code) && Math.abs(code) < 2 ** 31 ? code : null,
      });
    }
  }
  return result;
}

/** Keeps only what is safe to log. Message IDs can encode the sender's phone number, so only a one-way fingerprint leaves here. */
export const describeForLog = ({ wa_message_id, type, sent_at }: IncomingMessage) => ({ messageFingerprint: sha256(wa_message_id).toString('hex').slice(0, 16), type, time: sent_at });

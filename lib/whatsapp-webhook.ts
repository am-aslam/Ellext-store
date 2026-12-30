import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export type WhatsAppMessageEvent = { messageFingerprint: string; type: string; time: string | null };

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

/** Keeps only what is safe to log. Message IDs can encode the sender's phone number, so only a one-way fingerprint leaves here. */
export function extractMessageEvents(payload: unknown): WhatsAppMessageEvent[] {
  return records([payload])
    .flatMap(body => records(body.entry))
    .flatMap(entry => records(entry.changes))
    .flatMap(change => records([change.value]))
    .flatMap(value => records(value.messages))
    .flatMap(message => {
      if (typeof message.id !== 'string' || !message.id) return [];
      const time = new Date(Number(message.timestamp ?? NaN) * 1000);
      return [{
        messageFingerprint: sha256(message.id).toString('hex').slice(0, 16),
        type: typeof message.type === 'string' && /^[a-z_]{1,40}$/.test(message.type) ? message.type : 'unknown',
        time: Number.isFinite(time.getTime()) ? time.toISOString() : null,
      }];
    });
}

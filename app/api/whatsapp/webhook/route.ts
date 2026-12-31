import { NextResponse } from 'next/server';
import { saveWebhook } from '@/lib/whatsapp-inbox';
import { describeForLog, isMatchingToken, isValidSignature, parseWebhook, readRawBody } from '@/lib/whatsapp-webhook';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const MAX_WEBHOOK_BODY_BYTES = 3 * 1024 * 1024;

// Public on purpose: Meta has no dashboard login. The verify token protects GET and the signature protects POST.
export async function GET(request: Request) {
  const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN?.trim();
  if (!verifyToken) return NextResponse.json({ error: 'WhatsApp webhook is not configured.' }, { status: 503 });
  const params = new URL(request.url).searchParams;
  const challenge = params.get('hub.challenge');
  if (params.get('hub.mode') !== 'subscribe' || !challenge || !isMatchingToken(params.get('hub.verify_token'), verifyToken)) {
    return NextResponse.json({ error: 'Webhook verification failed.' }, { status: 403 });
  }
  return new NextResponse(challenge, { headers: { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' } });
}

export async function POST(request: Request) {
  const appSecret = process.env.WHATSAPP_APP_SECRET?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (!appSecret || !phoneNumberId) return NextResponse.json({ error: 'WhatsApp webhook is not configured.' }, { status: 503 });
  const rawBody = await readRawBody(request, MAX_WEBHOOK_BODY_BYTES);
  if (!rawBody) return NextResponse.json({ error: 'Request body is too large.' }, { status: 413 });
  if (!isValidSignature(rawBody, request.headers.get('x-hub-signature-256'), appSecret)) {
    return NextResponse.json({ error: 'Invalid signature.' }, { status: 401 });
  }
  let payload: unknown;
  try { payload = JSON.parse(rawBody.toString('utf8')); }
  catch { return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 }); }
  const { messages, statuses, skipped, otherNumbers } = parseWebhook(payload, phoneNumberId);
  if (skipped) console.warn(JSON.stringify({ event: 'whatsapp_messages_skipped', reason: 'no message or sender ID', count: skipped }));
  if (otherNumbers) console.warn(JSON.stringify({ event: 'whatsapp_other_number_ignored', count: otherNumbers }));
  if (!messages.length && !statuses.length) return NextResponse.json({ success: true });
  try {
    // Meta can send the same message more than once. Only new ones come back.
    const saved = new Set(await saveWebhook(messages, statuses));
    for (const message of messages) if (saved.delete(message.wa_message_id)) console.info(JSON.stringify({ event: 'whatsapp_message_received', ...describeForLog(message) }));
    return NextResponse.json({ success: true });
  } catch (error) {
    // Anything but 200 makes Meta send it again later.
    console.error(JSON.stringify({ event: 'whatsapp_save_failed', error: error instanceof Error ? error.message : 'unknown' }));
    return NextResponse.json({ error: 'The message could not be saved.' }, { status: 500 });
  }
}

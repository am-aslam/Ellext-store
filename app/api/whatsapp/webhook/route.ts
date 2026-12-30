import { NextResponse } from 'next/server';
import { extractMessageEvents, isMatchingToken, isValidSignature, readRawBody } from '@/lib/whatsapp-webhook';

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
  if (!appSecret) return NextResponse.json({ error: 'WhatsApp webhook is not configured.' }, { status: 503 });
  const rawBody = await readRawBody(request, MAX_WEBHOOK_BODY_BYTES);
  if (!rawBody) return NextResponse.json({ error: 'Request body is too large.' }, { status: 413 });
  if (!isValidSignature(rawBody, request.headers.get('x-hub-signature-256'), appSecret)) {
    return NextResponse.json({ error: 'Invalid signature.' }, { status: 401 });
  }
  let payload: unknown;
  try { payload = JSON.parse(rawBody.toString('utf8')); }
  catch { return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 }); }
  // Meta may deliver the same event more than once. Skip repeats here before saving messages.
  for (const event of extractMessageEvents(payload)) console.info(JSON.stringify({ event: 'whatsapp_message_received', ...event }));
  return NextResponse.json({ success: true });
}

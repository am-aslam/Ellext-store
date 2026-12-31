import { NextResponse } from 'next/server';
import { trackOrder } from '@/lib/commerce/order-data';
import { startTry, WAIT_SECONDS } from '@/lib/commerce/track-limit';
import { cleanPhone } from '@/lib/commerce/whatsapp';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const answer = (body: object, status = 200, headers = {}) => NextResponse.json(body, { status, headers: { 'cache-control': 'no-store', ...headers } });

/**
 * Public: customers have no login. A wrong order number and a wrong phone number get the same answer,
 * and five wrong tries from one connection or for one order number start a wait.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { number?: unknown; phone?: unknown } | null;
  const number = typeof body?.number === 'string' ? /^\s*(?:ELX-?)?(\d{1,12})\s*$/i.exec(body.number)?.[1] : undefined;
  const phone = typeof body?.phone === 'string' ? cleanPhone(body.phone) : null;
  if (!number || !phone) return answer({ error: 'Enter your order number, such as ELX-1001, and your phone number.' }, 400);
  // Vercel sets x-real-ip itself, so a visitor cannot choose it.
  const address = request.headers.get('x-real-ip');
  const notAGuess = startTry([`order:${Number(number)}`, ...(address ? [`address:${address}`] : [])]);
  if (!notAGuess) return answer({ error: 'Too many tries. Please wait 15 minutes and try again.' }, 429, { 'retry-after': String(WAIT_SECONDS) });
  try {
    const order = await trackOrder(Number(number), phone);
    if (order) notAGuess();
    return order ? answer(order) : answer({ error: 'No order matches this order number and phone number.' }, 404);
  } catch (error) {
    notAGuess();
    console.error('Unable to track order.', error instanceof Error ? error.message : 'unknown');
    return answer({ error: 'Tracking is not available right now. Try again soon.' }, 503);
  }
}

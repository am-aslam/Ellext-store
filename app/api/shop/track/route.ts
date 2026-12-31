import { NextResponse } from 'next/server';
import { trackOrder } from '@/lib/commerce/order-data';
import { cleanPhone } from '@/lib/commerce/whatsapp';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const answer = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'cache-control': 'no-store' } });

/**
 * Public: customers have no login. A wrong order number and a wrong phone number get the same answer.
 * shortcut: no limit on attempts. Add a firewall rate limit before the shop goes live.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { number?: unknown; phone?: unknown } | null;
  const number = typeof body?.number === 'string' ? /^\s*(?:ELX-?)?(\d{1,12})\s*$/i.exec(body.number)?.[1] : undefined;
  const phone = typeof body?.phone === 'string' ? cleanPhone(body.phone) : null;
  if (!number || !phone) return answer({ error: 'Enter your order number, such as ELX-1001, and your phone number.' }, 400);
  try {
    const order = await trackOrder(Number(number), phone);
    return order ? answer(order) : answer({ error: 'No order matches this order number and phone number.' }, 404);
  } catch (error) {
    console.error('Unable to track order.', error instanceof Error ? error.message : 'unknown');
    return answer({ error: 'Tracking is not available right now. Try again soon.' }, 503);
  }
}

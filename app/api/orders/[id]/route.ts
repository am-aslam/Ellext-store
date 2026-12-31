import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { changeOrder, markOrderOpened } from '@/lib/commerce/order-data';
import { cleanTrackingId, isCourier, orderStatuses } from '@/lib/commerce/orders';
import type { OrderStatus } from '@/lib/commerce/staff-types';
import { isUuid } from '@/lib/whatsapp-inbox';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** Marks an order opened, moves it one step, or corrects its tracking ID. */
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  if (!await getCurrentUser()) return fail('Sign in to change an order.', 401);
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!isUuid(params.id) || !body) return fail('Choose an order.', 400);
  try {
    if (body.opened === true) { await markOrderOpened(params.id); return NextResponse.json({ success: true }); }
    const status = body.status as OrderStatus | undefined;
    if (status !== undefined && !orderStatuses.includes(status)) return fail('Choose a valid status.', 400);
    const tracked = status === undefined || status === 'shipped';
    const trackingId = tracked && typeof body.trackingId === 'string' ? cleanTrackingId(body.trackingId) : null;
    const courier = tracked && isCourier(body.courier) ? body.courier : null;
    if (tracked && (!courier || !trackingId)) return fail('Choose the courier and enter a tracking ID of 6 to 30 letters and numbers.', 400);
    const result = await changeOrder(params.id, { status, ...(courier && trackingId && { courier, trackingId }) });
    if (result === 'not_found') return fail('This order no longer exists.', 404);
    if (result === 'conflict') return fail('This order was already changed. Check its latest status and try again.', 409);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Unable to change order.', error instanceof Error ? error.message : 'unknown');
    return fail('The change could not be saved. Try again.', 503);
  }
}

import { NextResponse } from 'next/server';
import { getCurrentUser, setRetailerActive } from '@/lib/auth';
import { isUuid } from '@/lib/whatsapp-inbox';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Any staff member can switch a retailer on or off. Staff accounts are refused by setRetailerActive. */
export async function PATCH(request: Request) {
  if (!await getCurrentUser()) return NextResponse.json({ error: 'Sign in to manage retailers.' }, { status: 401 });
  const body = await request.json().catch(() => null) as { id?: unknown; active?: unknown } | null;
  if (!isUuid(body?.id) || typeof body?.active !== 'boolean') return NextResponse.json({ error: 'Choose a retailer.' }, { status: 400 });
  try {
    if (!await setRetailerActive(body.id, body.active)) return NextResponse.json({ error: 'This retailer account was not found.' }, { status: 404 });
    return NextResponse.json({ active: body.active });
  } catch {
    return NextResponse.json({ error: 'The retailer could not be changed. Please try again.' }, { status: 503 });
  }
}

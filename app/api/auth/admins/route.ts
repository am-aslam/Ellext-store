import { NextResponse } from 'next/server';
import { createAdmin, createRetailer, generateTemporaryPassword, getCurrentUser } from '@/lib/auth';
import { creatableRoles, roleLabels, type AccountRole } from '@/lib/roles';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const actor = await getCurrentUser();
  if (!actor) return NextResponse.json({ error: 'Sign in to create accounts.' }, { status: 403 });
  try {
    const body = await request.json() as { email?: string; name?: string; phone?: string; role?: AccountRole };
    const email = body.email?.trim() || '';
    const name = body.name?.trim() || '';
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'Enter a name and a valid email.' }, { status: 400 });
    }
    const role = body.role;
    if (role !== 'retailer' && role !== 'admin' && role !== 'gateway_admin') return NextResponse.json({ error: 'Choose a Retailer, Admin or Gateway Admin account.' }, { status: 400 });
    if (!creatableRoles[actor.role].includes(role)) return NextResponse.json({ error: `Your account cannot create ${roleLabels[role]} accounts.` }, { status: 403 });
    const password = generateTemporaryPassword();
    if (role === 'retailer') {
      const phone = String(body.phone ?? '').replace(/[\s()+-]/g, '');
      if (!/^\d{10,15}$/.test(phone) || name.length > 100) return NextResponse.json({ error: 'Enter a name of up to 100 characters and a phone number with 10 to 15 digits.' }, { status: 400 });
      return NextResponse.json({ user: await createRetailer(email, name, phone, password, actor), password }, { status: 201 });
    }
    const user = await createAdmin(email, name, password, role, actor);
    return NextResponse.json({ user, password }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to create this account.';
    return NextResponse.json({ error: message }, { status: 409 });
  }
}

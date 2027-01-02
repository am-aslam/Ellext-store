import { NextResponse } from 'next/server';
import { createAdmin, generateTemporaryPassword, getCurrentUser } from '@/lib/auth';
import { hasFullAccess } from '@/lib/roles';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const actor = await getCurrentUser();
  if (!actor || !hasFullAccess(actor.role)) return NextResponse.json({ error: 'Only the Super Admin or a Gateway Admin can create accounts.' }, { status: 403 });
  try {
    const body = await request.json() as { email?: string; name?: string; role?: string };
    const email = body.email?.trim() || '';
    const name = body.name?.trim() || '';
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'Enter a name and a valid email.' }, { status: 400 });
    }
    if (body.role !== 'admin' && body.role !== 'gateway_admin') return NextResponse.json({ error: 'Choose an Admin or Gateway Admin account.' }, { status: 400 });
    if (body.role === 'gateway_admin' && actor.role !== 'super_admin') return NextResponse.json({ error: 'Only the Super Admin can create Gateway Admin accounts.' }, { status: 403 });
    const password = generateTemporaryPassword();
    const user = await createAdmin(email, name, password, body.role);
    return NextResponse.json({ user, password }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to create this account.';
    return NextResponse.json({ error: message }, { status: 409 });
  }
}

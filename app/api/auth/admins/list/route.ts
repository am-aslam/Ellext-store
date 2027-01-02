import { NextResponse } from 'next/server';
import { getCurrentUser, listAccounts } from '@/lib/auth';
import { hasFullAccess } from '@/lib/roles';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const actor = await getCurrentUser();
  if (!actor || !hasFullAccess(actor.role)) return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
  return NextResponse.json({ accounts: await listAccounts() });
}

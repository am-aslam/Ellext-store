import { NextResponse } from 'next/server';
import { getCurrentUser, listAccounts } from '@/lib/auth';
import { hasFullAccess } from '@/lib/roles';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const actor = await getCurrentUser();
  if (!actor) return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
  const accounts = await listAccounts();
  return NextResponse.json({ accounts: hasFullAccess(actor.role) ? accounts : accounts.filter(account => account.role === 'retailer') });
}

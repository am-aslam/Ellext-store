import { NextResponse } from 'next/server';
import { getCurrentUser, getSupabase, getSupabaseAdmin } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const answer = (token: string | null, status = 200) => NextResponse.json({ token }, { status, headers: { 'cache-control': 'no-store' } });

/**
 * Gives signed-in staff a short-lived Supabase token that can only listen for inbox pings: the database refuses it everywhere else.
 * A null token means this account can't use Realtime, so the inbox keeps checking by itself.
 */
export async function POST() {
  const user = await getCurrentUser();
  if (!user) return answer(null, 401);
  const admin = getSupabaseAdmin();
  const auth = getSupabase()?.auth;
  if (!admin || !auth) return answer(null);
  try {
    // Look the account up first: a link for an unknown email would create a new account.
    const { data: account, error: accountError } = await admin.auth.admin.getUserById(user.id);
    if (accountError && accountError.status !== 404) throw accountError;
    const role = account.user?.app_metadata?.role;
    if (!account.user?.email || (role !== 'admin' && role !== 'super_admin')) return answer(null);
    const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: 'magiclink', email: account.user.email });
    if (linkError) throw linkError;
    const { data, error } = await auth.verifyOtp({ type: 'magiclink', token_hash: link.properties.hashed_token });
    if (error) throw error;
    if (!data.session || data.user?.id !== user.id) return answer(null);
    // Only the token is needed. Ending its login stops it from being used to change the account.
    await admin.auth.admin.signOut(data.session.access_token, 'local');
    return answer(data.session.access_token);
  } catch (error) {
    const { status, code } = error as { status?: number; code?: string };
    console.error(JSON.stringify({ event: 'inbox_realtime_token_failed', status: status ?? null, code: code ?? null }));
    return answer(null, 503);
  }
}

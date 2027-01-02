import { NextResponse } from 'next/server';
import { changeRetailerPassword, getCurrentRetailer } from '@/lib/auth';
import { passwordProblem } from '@/lib/password';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** A retailer changes their own password. The current one is checked first, so an unlocked phone is not enough. */
export async function POST(request: Request) {
  try {
    const retailer = await getCurrentRetailer();
    if (!retailer) return fail('Sign in as a retailer.', 401);
    const body = await request.json().catch(() => null) as { current?: unknown; next?: unknown } | null;
    if (typeof body?.current !== 'string' || !body.current) return fail('Enter your current password.', 400);
    const problem = passwordProblem(body.current, body.next);
    if (problem) return fail(problem, 400);
    const refused = await changeRetailerPassword(retailer, body.current, body.next as string);
    return refused ? fail(refused, 400) : NextResponse.json({ changed: true });
  } catch (error) {
    console.error('Unable to change a retailer password.', error instanceof Error ? error.message : 'unknown');
    return fail('Your password could not be changed. Please try again.', 503);
  }
}

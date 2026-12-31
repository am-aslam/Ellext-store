import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { MAX_MESSAGE_LENGTH } from '@/lib/commerce/messaging';
import { isUuid, sendReply } from '@/lib/whatsapp-inbox';
import { cleanText } from '@/lib/whatsapp-webhook';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const refusals: Record<number, string> = {
  0: 'The WhatsApp access token is not valid. Ask the Super Admin to renew it.',
  190: 'The WhatsApp access token has expired. Ask the Super Admin to renew it.',
  131030: 'This phone is not on the allowed list of the Meta test number.',
  131047: 'WhatsApp refused this reply because 24 hours have passed since the customer’s last message.',
};
const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** A 502 means Meta clearly refused, so the screen may try again as a new message. */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return fail('Sign in to reply.', 401);
  const body = await request.json().catch(() => null) as { conversationId?: unknown; messageId?: unknown; text?: unknown } | null;
  const text = typeof body?.text === 'string' ? cleanText(body.text).trim() : '';
  if (!isUuid(body?.conversationId) || !isUuid(body?.messageId) || !text || text.length > MAX_MESSAGE_LENGTH) return fail(`Enter a reply of up to ${MAX_MESSAGE_LENGTH} characters.`, 400);
  try {
    const result = await sendReply({ conversationId: body.conversationId, messageId: body.messageId, text, user });
    if (result.outcome === 'not_configured') return fail('Replies are not set up on this site yet.', 503);
    if (result.outcome === 'not_found') return fail('This conversation no longer exists.', 404);
    if (result.outcome === 'window_closed') return fail('More than 24 hours have passed since the customer’s last message, so this reply was not sent.', 409);
    if (result.status === 'failed') return fail(refusals[result.errorCode ?? -1] ?? `WhatsApp refused this reply${result.errorCode ? ` (code ${result.errorCode})` : ''}.`, 502);
    return NextResponse.json({ status: result.status });
  } catch (error) {
    console.error('Unable to send reply.', error instanceof Error ? error.message : 'unknown');
    return fail('The reply could not be saved. Press Send to try again; it will not be sent twice.', 503);
  }
}

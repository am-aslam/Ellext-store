import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { isUuid, markRead } from '@/lib/whatsapp-inbox';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Marks a chat read for all staff, up to the given message. */
export async function POST(request: Request) {
  if (!await getCurrentUser()) return NextResponse.json({ error: 'Sign in to open the inbox.' }, { status: 401 });
  const body = await request.json().catch(() => null) as { conversationId?: unknown; messageId?: unknown } | null;
  if (!isUuid(body?.conversationId) || !isUuid(body?.messageId)) return NextResponse.json({ error: 'Choose a conversation.' }, { status: 400 });
  try {
    await markRead(body.conversationId, body.messageId);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Unable to mark chat read.', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ error: 'The chat could not be marked as read.' }, { status: 503 });
  }
}

import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { countNewOrders } from '@/lib/commerce/order-data';
import { listConversations } from '@/lib/commerce/staff-data';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const answer = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'cache-control': 'no-store' } });

/** Unread chats and unopened orders for the menu counts and alerts. Sends IDs and numbers only: no names, phone numbers or message text. */
export async function GET() {
  if (!await getCurrentUser()) return answer({ error: 'Sign in to open the inbox.' }, 401);
  const at = Date.now();
  try {
    const [conversations, newOrders] = await Promise.all([
      listConversations(),
      countNewOrders().catch(error => { console.error('Unable to count new orders.', error instanceof Error ? error.message : 'unknown'); return 0; }),
    ]);
    const chats = conversations.filter(chat => chat.unread > 0).map(({ id, unread, lastCustomerMessageAt }) => ({ id, unread, lastCustomerMessageAt }));
    return answer({ at, chats, newOrders });
  } catch (error) {
    console.error('Unable to count unread chats.', error instanceof Error ? error.message : 'unknown');
    return answer({ error: 'Unread chats could not be counted.' }, 503);
  }
}

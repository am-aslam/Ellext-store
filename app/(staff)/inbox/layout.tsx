import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { InboxShell } from '@/components/inbox/inbox-shell';
import { getCurrentUser } from '@/lib/auth';
import { listConversations } from '@/lib/commerce/staff-data';

export const dynamic = 'force-dynamic';

// Every inbox page repeats this check, because Next.js can load a page without running its layout again.
export default async function InboxLayout({ children }: { children: ReactNode }) {
  if (!await getCurrentUser()) redirect('/sign-in?next=%2Finbox');
  // Taken before reading, so newer unread counts are never replaced by these.
  const serverNow = Date.now();
  const conversations = await listConversations().catch(error => {
    console.error('Unable to load inbox.', error instanceof Error ? error.message : 'unknown');
    return null;
  });
  return <InboxShell conversations={conversations} serverNow={serverNow}>{children}</InboxShell>;
}

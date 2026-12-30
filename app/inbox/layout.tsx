import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { InboxShell } from '@/components/inbox/inbox-shell';
import { getCurrentUser } from '@/lib/auth';
import { listConversations, listMessageTemplates } from '@/lib/commerce/staff-data';

export const dynamic = 'force-dynamic';

// Every inbox page repeats this check, because Next.js can load a page without running its layout again.
export default async function InboxLayout({ children }: { children: ReactNode }) {
  if (!await getCurrentUser()) redirect('/sign-in?next=%2Finbox');
  const [conversations, templates] = await Promise.all([listConversations(), listMessageTemplates()]).catch(error => {
    console.error('Unable to load inbox.', error);
    return [null, []] as const;
  });
  return <InboxShell conversations={conversations} templates={[...templates]} serverNow={Date.now()}>{children}</InboxShell>;
}

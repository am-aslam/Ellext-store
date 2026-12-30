import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function InboxPage() {
  if (!await getCurrentUser()) redirect('/sign-in?next=%2Finbox');
  return <div className="inbox-state"><strong>Choose a conversation</strong><p>Messages and customer details will appear here.</p></div>;
}

import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function OrdersPage() {
  if (!await getCurrentUser()) redirect('/sign-in?next=%2Forders');
  return <div className="inbox-state"><strong>Choose an order</strong><p>Items, progress and customer details will appear here.</p></div>;
}

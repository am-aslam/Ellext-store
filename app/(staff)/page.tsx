import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { hasFullAccess } from '@/lib/roles';
import DashboardClient from './dashboard-client';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/sign-in');
  return <DashboardClient isSuperAdmin={hasFullAccess(user.role)} />;
}

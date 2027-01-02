import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { hasFullAccess } from '@/lib/roles';
import SuperAdminClient from './super-admin-client';

export const dynamic = 'force-dynamic';
export default async function SuperAdminPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/sign-in');
  if (!hasFullAccess(user.role)) redirect('/');
  return <SuperAdminClient userName={user.name} isSuperAdmin={user.role === 'super_admin'} />;
}

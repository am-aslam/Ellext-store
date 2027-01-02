import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { controlPanels } from '@/lib/roles';
import SuperAdminClient from '../super-admin/super-admin-client';

export const dynamic = 'force-dynamic';
export default async function GatewayAdminPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/sign-in');
  if (user.role !== 'gateway_admin') redirect(controlPanels[user.role]);
  return <SuperAdminClient userName={user.name} role={user.role} />;
}

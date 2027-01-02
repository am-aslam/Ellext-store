import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { hasFullAccess } from '@/lib/roles';
import CompanyGrowthClient from './client';

export const dynamic = 'force-dynamic';

export default async function CompanyGrowthPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/sign-in');
  if (!hasFullAccess(user.role)) redirect('/');
  return <CompanyGrowthClient userName={user.name} />;
}

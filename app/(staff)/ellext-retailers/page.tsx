import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { controlPanels } from '@/lib/roles';
import EllextRetailersClient from './client';

export const dynamic = 'force-dynamic';

export default async function EllextRetailersPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/sign-in');
  return <EllextRetailersClient accountsPage={controlPanels[user.role]} />;
}

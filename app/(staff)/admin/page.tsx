import { redirect } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { AccountSections } from '@/components/account-sections';
import { getCurrentUser } from '@/lib/auth';
import { controlPanels } from '@/lib/roles';

export const dynamic = 'force-dynamic';
export default async function AdminPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/sign-in');
  if (user.role !== 'admin') redirect(controlPanels[user.role]);
  return <main className="app-main">
    <header className="app-header"><div><h1>Admin</h1><p>Create retailer accounts and switch them on or off.</p></div><span className="app-user"><ShieldCheck size={17} /> {user.name} · Admin</span></header>
    <AccountSections role={user.role} />
  </main>;
}

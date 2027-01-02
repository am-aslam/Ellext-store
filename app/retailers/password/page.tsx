import { PasswordForm } from '@/components/retailers/password-form';
import { requireRetailer } from '../access';

export const dynamic = 'force-dynamic';

export default async function RetailerPasswordPage() {
  const { email } = await requireRetailer();
  return <>
    <header className="app-header"><div><h1>Change password</h1><p>Choose a password only you know.</p></div></header>
    <PasswordForm email={email} />
  </>;
}

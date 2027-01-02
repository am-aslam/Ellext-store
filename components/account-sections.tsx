'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, MessageCircle, Plus, ShieldCheck, X } from 'lucide-react';
import type { Account } from '@/lib/auth';
import { buildRetailerLoginUrl } from '@/lib/commerce/whatsapp';
import { fetchWithDataLoading } from '@/lib/data-fetch';
import { creatableRoles, hasFullAccess, roleLabels, type UserRole } from '@/lib/roles';

/** `phone` is only on retailer accounts. */
type CreatedCredential = { name: string; email: string; password: string; phone?: string };

const accountText = {
  retailer: { label: 'Retailer', heading: 'Retailer accounts', access: 'Retailers open only their own panel, never staff pages.', empty: 'Create a retailer to give them their own panel.' },
  admin: { label: 'Admin', heading: 'Admin accounts', access: 'Admins open the daily staff pages and can create retailers.', empty: 'Create the first Admin account to provide dashboard access.' },
  gateway_admin: { label: 'Gateway Admin', heading: 'Full-access accounts', access: 'The same access as Super Admin, including creating Admin and Retailer accounts. Only the Super Admin can create Gateway Admins.', empty: 'Create a Gateway Admin to share full access.' },
};

function AccountSection({ role, accounts, loaded, canCreate, onCreated }: { role: keyof typeof accountText; accounts: Account[]; loaded: boolean; canCreate: boolean; onCreated: () => Promise<void> }) {
  const { label, heading, access, empty } = accountText[role];
  const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [phone, setPhone] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [credential, setCredential] = useState<CreatedCredential | null>(null); const [copied, setCopied] = useState(false);
  async function createAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setBusy(true);
    try {
      const response = await fetchWithDataLoading('/api/auth/admins', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, email, role, ...(role === 'retailer' && { phone }) }) });
      const result = await response.json(); if (!response.ok) throw new Error(result.error || `Unable to create ${label} account.`);
      setCredential({ name: result.user.name, email: result.user.email, password: result.password, phone: result.user.phone }); setName(''); setEmail(''); setPhone(''); await onCreated();
    } catch (cause) { setError(cause instanceof Error ? cause.message : `Unable to create ${label} account.`); }
    finally { setBusy(false); }
  }
  async function setActive(account: Account, active: boolean) {
    setError(''); setBusy(true);
    try {
      const response = await fetchWithDataLoading('/api/auth/retailers', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: account.id, active }) });
      if (!response.ok) throw new Error((await response.json()).error || 'The retailer could not be changed.');
      await onCreated();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The retailer could not be changed.'); }
    finally { setBusy(false); }
  }
  async function copyCredentials() {
    if (!credential) return;
    await navigator.clipboard.writeText(`Email: ${credential.email}\nTemporary password: ${credential.password}`);
    setCopied(true); window.setTimeout(() => setCopied(false), 1800);
  }
  return <div className="admin-columns"><section className="app-panel"><div className="admin-panel-heading"><div className="app-icon"><Plus size={17} /></div><div><h2>Create {label} account</h2><p>{canCreate ? 'Generate a temporary password to share securely.' : `Only the Super Admin can create ${label} accounts.`}</p></div></div>
      {canCreate && <form className="action-form" onSubmit={createAccount}><label>{label} name<input required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} placeholder={role === 'retailer' ? 'Full name' : 'Team member name'} /></label><label>{label} email<input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@company.com" /></label>{role === 'retailer' && <label>Retailer phone<input required type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="10 to 15 digits" /></label>}
        <button className="form-submit" disabled={busy}>{busy ? 'Creating account…' : `Create ${label} credentials`} <Plus size={16} /></button>
      </form>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {credential && <div className="credential-card" role="status"><div className="credential-head"><strong>Share these credentials</strong><button aria-label="Dismiss credentials" onClick={() => setCredential(null)}><X size={15} /></button></div><p>{credential.phone ? 'Send or copy' : 'Copy'} this temporary password now. It will only be shown once.</p><div><small>Email</small><code>{credential.email}</code></div><div><small>Temporary password</small><code>{credential.password}</code></div>{credential.phone && <a className="copy-credentials" href={buildRetailerLoginUrl({ ...credential, phone: credential.phone })} target="_blank" rel="noopener noreferrer"><MessageCircle size={15} />Send on WhatsApp</a>}<button className="copy-credentials" onClick={copyCredentials}>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? 'Copied' : 'Copy credentials'}</button></div>}
    </section>
    <section className="app-panel"><div className="admin-panel-heading"><div className="app-icon"><ShieldCheck size={17} /></div><div><h2>{heading} <span>{accounts.length}</span></h2><p>{access}</p></div></div>
      {accounts.length ? <ul className="admin-list">{accounts.map(account => <li key={account.id}><span className="admin-avatar">{account.name.slice(0, 1).toUpperCase()}</span><span><strong>{account.name}</strong><small>{account.email}{account.phone && ` · ${account.phone}`}</small>{account.createdBy && <small>Created by {account.createdBy}</small>}</span>{role === 'retailer' ? <button type="button" className="app-button app-button-soft" aria-label={`${account.active ? 'Switch off' : 'Switch on'} ${account.name}`} disabled={busy} onClick={() => void setActive(account, !account.active)}>{account.active ? 'Switch off' : 'Switch on'}</button> : <em>{roleLabels[account.role]}</em>}</li>)}</ul> : !loaded ? <div className="admin-list-empty" role="status">Loading…</div> : <div className="admin-list-empty"><ShieldCheck size={20} /><strong>No {label} accounts yet</strong><span>{empty}</span></div>}
    </section></div>;
}

/** The accounts this role can see. A full-access panel also lists the full-access accounts it cannot create. */
export function AccountSections({ role }: { role: UserRole }) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const refresh = useCallback(async () => {
    try {
      const response = await fetchWithDataLoading('/api/auth/admins/list');
      if (!response.ok) throw new Error();
      setAccounts((await response.json()).accounts); setLoaded(true); setFailed(false);
    } catch { setFailed(true); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  const sections = hasFullAccess(role) ? ['retailer', 'admin', 'gateway_admin'] as const : ['retailer'] as const;
  return <>
    {failed && <p className="form-error" role="alert">The accounts could not be loaded. Refresh the page to try again.</p>}
    {sections.map(section => <AccountSection key={section} role={section} accounts={accounts.filter(account => account.role === section || (section === 'gateway_admin' && account.role === 'super_admin'))} loaded={loaded} canCreate={creatableRoles[role].includes(section)} onCreated={refresh} />)}
  </>;
}

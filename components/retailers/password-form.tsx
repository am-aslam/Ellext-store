'use client';

import { useState, type FormEvent } from 'react';
import { fetchWithDataLoading } from '@/lib/data-fetch';
import { MIN_PASSWORD, passwordProblem } from '@/lib/password';

const empty = { current: '', next: '', repeat: '' };

export function PasswordForm({ email }: { email: string }) {
  const [draft, setDraft] = useState(empty);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const change = (next: Partial<typeof empty>) => { setDraft(current => ({ ...current, ...next })); setError(''); setNotice(''); };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNotice('');
    const problem = passwordProblem(draft.current, draft.next) ?? (draft.next === draft.repeat ? null : 'The two new passwords are not the same.');
    if (problem) { setError(problem); return; }
    setBusy(true); setError('');
    try {
      const response = await fetchWithDataLoading('/api/retailers/password', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ current: draft.current, next: draft.next }) });
      if (!response.ok) throw new Error((await response.json()).error);
      setDraft(empty); setNotice('Password changed. Any other device is now signed out.');
    } catch (cause) { setError(cause instanceof Error && cause.message ? cause.message : 'Your password could not be changed. Please try again.'); }
    setBusy(false);
  };

  return <form className="app-panel order-form password-form" onSubmit={save}>
    {/* Tells password managers which account this is. */}
    <input type="email" autoComplete="username" value={email} readOnly hidden />
    <label>Current password<input type="password" autoComplete="current-password" required value={draft.current} onChange={event => change({ current: event.target.value })} /></label>
    <label>New password<input type="password" autoComplete="new-password" required minLength={MIN_PASSWORD} value={draft.next} onChange={event => change({ next: event.target.value })} /><small>At least {MIN_PASSWORD} characters</small></label>
    <label>New password again<input type="password" autoComplete="new-password" required value={draft.repeat} onChange={event => change({ repeat: event.target.value })} /></label>
    {error && <p className="order-form-error" role="alert">{error}</p>}
    <p role="status" className="shop-editor-saved">{notice}</p>
    <button className="form-submit" disabled={busy}>{busy ? 'Changing…' : 'Change password'}</button>
  </form>;
}

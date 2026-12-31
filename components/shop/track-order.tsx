'use client';

import { useState, type FormEvent } from 'react';

type Tracked = { number: string; status: string; steps: { label: string; at: string }[]; courier: { name: string; url: string; trackingId: string } | null };
const date = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export function TrackOrder() {
  const [order, setOrder] = useState<Tracked | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true); setError(''); setOrder(null);
    try {
      // Sent in the body, so the phone number never appears in a web address.
      const response = await fetch('/api/shop/track', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ number: form.get('number'), phone: form.get('phone') }) });
      const result = await response.json();
      if (response.ok) setOrder(result); else setError(result.error);
    } catch { setError('Tracking is not available right now. Check your connection and try again.'); }
    setBusy(false);
  };

  return <>
    <form className="order-form" onSubmit={submit}>
      <label>Order number<input name="number" required maxLength={20} placeholder="ELX-1001" autoCapitalize="characters" autoComplete="off" /></label>
      <label>Phone number used for the order<input name="phone" type="tel" required maxLength={20} autoComplete="tel" /></label>
      {error && <p className="order-form-error" role="alert">{error}</p>}
      <button type="submit" className="shop-order-button" disabled={busy}>{busy ? 'Checking…' : 'Track order'}</button>
    </form>
    <div role="status">{order && <section className="shop-tracked">
      <h2>{order.number}: {order.status}</h2>
      <ol>{order.steps.map(step => <li key={step.label}><b>{step.label}</b><time dateTime={step.at}>{date.format(new Date(step.at))}</time></li>)}</ol>
      {order.courier && <><p>{order.courier.name} tracking ID<strong>{order.courier.trackingId}</strong></p>
        <a className="shop-order-button" href={order.courier.url} target="_blank" rel="noopener noreferrer">Open {order.courier.name} tracking</a>
        <p className="shop-order-note">Enter the tracking ID on the courier’s page for live updates.</p></>}
    </section>}</div>
  </>;
}

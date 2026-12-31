'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRef, useState, type FormEvent } from 'react';
import { OrderStatusBadge } from '@/components/orders/order-status-badge';
import { formatInr } from '@/lib/commerce/format';
import type { Order, OrderRequest } from '@/lib/commerce/staff-types';
import { useAlerts } from './inbox-alerts';
import { useInbox } from './inbox-shell';

/** The product a customer asked for, shown under their message, with a button to create the order. */
export function OrderRequestCard({ conversationId, messageId, request, order, canCreate }: { conversationId: string; messageId: string; request: OrderRequest; order?: Order; canCreate: boolean }) {
  const { refresh, drafts, setDraft } = useInbox();
  const { recount } = useAlerts();
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { product } = request;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/orders', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ messageId, name: form.get('name'), phone: form.get('phone'), address: form.get('address'), variant: form.get('variant'), quantity: Number(form.get('quantity')), priceInr: Number(form.get('price')), paid: form.get('paid') === 'on' }),
      });
      const result = await response.json();
      if (response.ok) {
        dialog.current?.close();
        // Staff read this and press Send themselves.
        if (!drafts[conversationId]?.trim()) setDraft(conversationId, `Thank you! Your order number is ${result.number}. Track it here with your phone number: ${window.location.origin}/shop/track`);
        refresh(); recount();
      } else setError(result.error);
    } catch { setError('The order could not be saved. Check your connection and try again; it will not be created twice.'); }
    setBusy(false);
  };

  return <div className="inbox-request">
    <Image src={product.image} alt="" width={64} height={64} />
    <div><b>{product.name}</b><span>{request.variant && `${request.variant} · `}{formatInr(product.priceInr)}</span></div>
    {order ? <Link href={`/orders/${order.id}`} className="orders-secondary">{order.number}<OrderStatusBadge status={order.status} /></Link>
      : canCreate && <button type="button" className="inbox-send" onClick={() => dialog.current?.showModal()}>Create order</button>}
    <dialog ref={dialog} className="orders-dialog" aria-label="Create order">
      <h2>Create order</h2><p>{product.name} · {product.code}</p>
      <form className="order-form" onSubmit={submit}>
        {product.variants && <label>Option<select name="variant" required defaultValue={product.variants.includes(request.variant ?? '') ? request.variant : ''}><option value="" disabled>Choose an option</option>{product.variants.map(label => <option key={label}>{label}</option>)}</select></label>}
        <div className="order-form-pair">
          <label>Quantity<input name="quantity" type="number" required min={1} max={100} step={1} defaultValue={1} /></label>
          <label>Price each (₹)<input name="price" type="number" required min={0.01} max={10_000_000} step={0.01} defaultValue={product.priceInr} /></label>
        </div>
        <label>Customer name<input name="name" required maxLength={100} defaultValue={request.name} /></label>
        <label>Phone number<input name="phone" type="tel" required maxLength={20} defaultValue={request.phone} /></label>
        <label>Delivery address<textarea name="address" required maxLength={500} rows={3} defaultValue={request.address} /></label>
        <label className="order-form-check"><input name="paid" type="checkbox" required />Payment received</label>
        {error && <p className="order-form-error" role="alert">{error}</p>}
        <div><button type="button" className="orders-secondary" onClick={() => dialog.current?.close()}>Close</button><button type="submit" className="inbox-send" disabled={busy}>{busy ? 'Saving…' : 'Create order'}</button></div>
      </form>
    </dialog>
  </div>;
}

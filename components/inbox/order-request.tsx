'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRef, useState, type FormEvent } from 'react';
import { OrderStatusBadge } from '@/components/orders/order-status-badge';
import { formatInr } from '@/lib/commerce/format';
import { retailerShopPath } from '@/lib/commerce/listing';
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
  const [included, setIncluded] = useState(() => request.items.map(item => item.code));
  const items = request.items.filter(item => included.includes(item.code));
  const seller = request.items[0]?.retailer;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/orders', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ messageId, name: form.get('name'), phone: form.get('phone'), address: form.get('address'), items: items.map(({ code }) => ({ code, quantity: Number(form.get(`quantity-${code}`)), priceInr: Number(form.get(`price-${code}`)) })), paid: form.get('paid') === 'on' }),
      });
      const result = await response.json();
      if (response.ok) {
        dialog.current?.close();
        // Staff read this and press Send themselves.
        if (!drafts[conversationId]?.trim()) setDraft(conversationId, `Thank you! Your order number is ${result.number}. Track it here with your phone number: ${window.location.origin}${seller ? retailerShopPath(seller.id) : '/shop'}/track`);
        refresh(); recount();
      } else { setError(result.error); if (response.status === 409) refresh(); }
    } catch { setError('The order could not be saved. Check your connection and try again; it will not be created twice.'); }
    setBusy(false);
  };

  return <div className="inbox-request">
    <ul className="inbox-request-lines">
      {request.items.map(item => <li key={item.code}><Image src={item.image} alt="" width={64} height={64} unoptimized /><div><b>{item.name}</b><span>{item.quantity} × {formatInr(item.priceInr)}</span>{item.retailer && <span>Shared by {item.retailer.name}: EllextStore {formatInr(item.retailer.baseInr)}, retailer {formatInr(item.priceInr - item.retailer.baseInr)}</span>}{!order && (item.left !== null && item.left < item.quantity ? <strong className="order-form-error">Only {item.left} left</strong> : <span>{item.left === null ? 'Stock unknown' : `${item.left} left`}</span>)}</div></li>)}
      {request.missing.length > 0 && <li>Not in the shop any more: {request.missing.join(', ')}</li>}
    </ul>
    {order ? <Link href={`/orders/${order.id}`} className="orders-secondary">{order.number}<OrderStatusBadge status={order.status} /></Link>
      : canCreate && <button type="button" className="inbox-send" onClick={() => dialog.current?.showModal()}>Create order</button>}
    <dialog ref={dialog} className="orders-dialog" aria-label="Create order">
      <h2>Create order</h2><p>Check every product, quantity and price.</p>
      <form className="order-form" onSubmit={submit}>
        {items.map(item => <fieldset key={item.code} className="order-form-item"><legend>{item.name}</legend>
          <div className="order-form-pair">
            <label>Quantity{item.left !== null && ` (${item.left} left)`}<input name={`quantity-${item.code}`} type="number" required min={1} max={100} step={1} defaultValue={item.quantity} /></label>
            <label>Price each (₹)<input name={`price-${item.code}`} type="number" required min={0.01} max={10_000_000} step={0.01} defaultValue={item.priceInr} /></label>
          </div>
          {item.retailer && <small>{item.retailer.name} gets everything above {formatInr(item.retailer.baseInr)}.</small>}
          {items.length > 1 && <button type="button" className="orders-secondary" onClick={() => setIncluded(included.filter(code => code !== item.code))}>Leave out</button>}
        </fieldset>)}
        {items.length < request.items.length && <button type="button" className="orders-secondary" onClick={() => setIncluded(request.items.map(item => item.code))}>Put back all products</button>}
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

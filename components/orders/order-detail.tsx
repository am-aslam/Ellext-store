'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, MessageCircle } from 'lucide-react';
import { useEffect, useRef, useState, useTransition, type FormEvent } from 'react';
import { Avatar } from '@/components/inbox/avatar';
import { useAlerts } from '@/components/inbox/inbox-alerts';
import { formatInr } from '@/lib/commerce/format';
import { formatDateTime } from '@/lib/commerce/messaging';
import { canCancel, couriers, getNextStatus, getOrderTotal, getPaidPrice, orderStatusLabels } from '@/lib/commerce/orders';
import type { Order } from '@/lib/commerce/staff-types';
import { OrderProgress } from './order-progress';
import { OrderStatusBadge } from './order-status-badge';

const patchOrder = (id: string, change: object) => fetch(`/api/orders/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(change) });

export function OrderDetail({ order }: { order: Order }) {
  const router = useRouter();
  const { recount } = useAlerts();
  const cancelDialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [editing, setEditing] = useState(false);
  const { id, customer, conversationId, opened, courier, trackingId } = order;
  const next = getNextStatus(order.status);
  // Stays busy until the new status is on screen, so a double-click cannot skip a step.
  const busy = saving || refreshing;

  const save = async (change: object) => {
    if (busy) return;
    setSaving(true); setError('');
    try {
      const response = await patchOrder(id, change);
      if (response.ok) setEditing(false); else setError((await response.json()).error);
      startRefresh(() => router.refresh());
      recount();
    } catch { setError('The change could not be saved. Check your connection and try again.'); }
    setSaving(false);
  };
  const saveTracking = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void save({ ...(next === 'shipped' && { status: 'shipped' }), courier: form.get('courier'), trackingId: form.get('trackingId') });
  };

  useEffect(() => {
    if (opened) return;
    patchOrder(id, { opened: true }).then(() => { recount(); router.refresh(); }).catch(() => {});
  }, [id, opened, recount, router]);

  return <div className="orders-detail">
    <div className="orders-main">
      <header className="orders-header">
        <Link href="/orders" className="inbox-icon-button inbox-back" aria-label="Back to orders"><ArrowLeft size={20} /></Link>
        <div><h2>{order.number}</h2><p>Created <time dateTime={order.placedAt} suppressHydrationWarning>{formatDateTime(order.placedAt)}</time> · Payment received by {order.staffName}</p></div>
        <span role="status"><OrderStatusBadge status={order.status} /></span>
      </header>
      <OrderProgress order={order} />
      {(next === 'shipped' || editing) && <form className="order-form orders-shipping" onSubmit={saveTracking}>
        <div className="order-form-pair">
          <label>Courier<select name="courier" required defaultValue={courier ?? ''}><option value="" disabled>Choose a courier</option>{Object.entries(couriers).map(([value, { name }]) => <option key={value} value={value}>{name}</option>)}</select></label>
          <label>Tracking ID<input name="trackingId" required minLength={6} maxLength={40} autoComplete="off" autoCapitalize="characters" defaultValue={trackingId ?? ''} /></label>
        </div>
        <button type="submit" className="inbox-send" disabled={busy}>{editing ? 'Save tracking ID' : 'Add tracking ID and mark as shipped'}</button>
      </form>}
      {courier && trackingId && !editing && <div className="orders-actions orders-tracking">
        <p>{couriers[courier].name} tracking ID <strong>{trackingId}</strong></p>
        <a className="orders-secondary" href={couriers[courier].url} target="_blank" rel="noopener noreferrer">Open courier page</a>
        {order.status === 'shipped' && <button type="button" className="orders-secondary" onClick={() => setEditing(true)}>Change</button>}
      </div>}
      {error && <p className="order-form-error" role="alert">{error}</p>}
      <div className="orders-actions">
        {next && next !== 'shipped' && <button type="button" className="inbox-send" disabled={busy} onClick={() => save({ status: next })}>Mark as {orderStatusLabels[next].toLowerCase()}</button>}
        {canCancel(order.status) && <button type="button" className="orders-secondary" disabled={busy} onClick={() => cancelDialog.current?.showModal()}>Cancel order</button>}
        {!next && <p>{order.status === 'cancelled' ? 'This order was cancelled.' : 'This order is complete.'}</p>}
      </div>
      <section className="orders-items"><h3>Items</h3>
        <ul>{order.items.map(item => <li key={`${item.code}-${item.variant ?? ''}`}>
          <span><b>{item.name}</b><small>{item.code}{item.variant && ` · ${item.variant}`}</small><small>{item.quantity} × {formatInr(getPaidPrice(item))}</small>{item.retailer && <small>Shared by {item.retailer.name}: EllextStore {formatInr(item.priceInr * item.quantity)}, retailer {formatInr(item.retailer.shareInr * item.quantity)}</small>}</span>
          <strong>{formatInr(getPaidPrice(item) * item.quantity)}</strong>
        </li>)}</ul>
        <p className="orders-total"><span>Total</span><strong>{formatInr(getOrderTotal(order))}</strong></p>
      </section>
    </div>
    <aside className="orders-customer" aria-label="Customer">
      <div className="inbox-profile"><Avatar customer={customer} large /><h3>{customer.name}</h3><p>{customer.phone}</p></div>
      <section><h4>Delivery address</h4><p>{customer.address}</p></section>
      {conversationId && <Link href={`/inbox/${conversationId}`} className="orders-secondary"><MessageCircle size={18} aria-hidden />Open chat</Link>}
    </aside>
    <dialog ref={cancelDialog} className="orders-dialog" aria-labelledby="orders-cancel-title">
      <h2 id="orders-cancel-title">Cancel {order.number}?</h2><p>A cancelled order cannot be reopened. Any refund is done by you, outside this app.</p>
      <div><button type="button" className="orders-secondary" onClick={() => cancelDialog.current?.close()}>Keep order</button><button type="button" className="inbox-send" onClick={() => { cancelDialog.current?.close(); void save({ status: 'cancelled' }); }}>Yes, cancel it</button></div>
    </dialog>
  </div>;
}

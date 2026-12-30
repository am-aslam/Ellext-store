'use client';

import Link from 'next/link';
import { ArrowLeft, MessageCircle } from 'lucide-react';
import { useRef } from 'react';
import { Avatar } from '@/components/inbox/avatar';
import { formatInr } from '@/lib/commerce/format';
import { formatDateTime } from '@/lib/commerce/messaging';
import { applyOrderChanges, canCancel, canChangeStatus, getNextStatus, getOrderTotal, orderStatusLabels } from '@/lib/commerce/orders';
import type { OrderStatus, StaffOrder } from '@/lib/commerce/staff-types';
import { addOrderChange, useOrderChanges } from './order-changes';
import { OrderProgress } from './order-progress';
import { OrderStatusBadge } from './order-status-badge';

export function OrderDetail({ order: original }: { order: StaffOrder }) {
  const order = applyOrderChanges(original, useOrderChanges());
  const cancelDialog = useRef<HTMLDialogElement>(null);
  const { customer, conversationId } = order;
  const next = getNextStatus(order.status);
  const change = (status: OrderStatus) => { if (canChangeStatus(order.status, status)) addOrderChange(order.id, { status, at: new Date().toISOString() }); };

  return <div className="orders-detail">
    <div className="orders-main">
      <header className="orders-header">
        <Link href="/orders" className="inbox-icon-button inbox-back" aria-label="Back to orders"><ArrowLeft size={20} /></Link>
        <div><h2>{order.number}</h2><p>Placed <time dateTime={order.placedAt} suppressHydrationWarning>{formatDateTime(order.placedAt)}</time></p></div>
        <span role="status"><OrderStatusBadge status={order.status} /></span>
      </header>
      <OrderProgress order={order} />
      <div className="orders-actions">
        {/* detail > 1 is the second half of a double-click, which would otherwise skip a step. */}
        {next && <button type="button" className="inbox-send" onClick={event => { if (event.detail <= 1) change(next); }}>Mark as {orderStatusLabels[next].toLowerCase()}</button>}
        {canCancel(order.status) && <button type="button" className="orders-secondary" onClick={() => cancelDialog.current?.showModal()}>Cancel order</button>}
        {!next && <p>{order.status === 'cancelled' ? 'This order was cancelled.' : 'This order is complete.'}</p>}
      </div>
      <section className="orders-items"><h3>Items</h3>
        <ul>{order.items.map(item => <li key={`${item.code}-${item.variant ?? ''}`}>
          <span><b>{item.name}</b><small>{item.code}{item.variant && ` · ${item.variant}`}</small><small>{item.quantity} × {formatInr(item.priceInr)}</small></span>
          <strong>{formatInr(item.priceInr * item.quantity)}</strong>
        </li>)}</ul>
        <p className="orders-total"><span>Total</span><strong>{formatInr(getOrderTotal(order))}</strong></p>
      </section>
    </div>
    <aside className="orders-customer" aria-label="Customer">
      <div className="inbox-profile"><Avatar customer={customer} large /><h3>{customer.name}</h3><p>{customer.phone}</p></div>
      <section><h4>Delivery address</h4><p>{customer.address ?? 'Not added yet'}</p></section>
      {conversationId && <Link href={`/inbox/${conversationId}`} className="orders-secondary"><MessageCircle size={18} aria-hidden />Open chat</Link>}
    </aside>
    <dialog ref={cancelDialog} className="orders-dialog" aria-labelledby="orders-cancel-title">
      <h2 id="orders-cancel-title">Cancel {order.number}?</h2><p>A cancelled order cannot be reopened.</p>
      <div><button type="button" className="orders-secondary" onClick={() => cancelDialog.current?.close()}>Keep order</button><button type="button" className="inbox-send" onClick={() => { change('cancelled'); cancelDialog.current?.close(); }}>Yes, cancel it</button></div>
    </dialog>
  </div>;
}

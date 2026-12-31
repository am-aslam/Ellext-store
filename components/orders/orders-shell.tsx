'use client';

import { Search } from 'lucide-react';
import { useRouter, useSelectedLayoutSegment } from 'next/navigation';
import { useEffect, useState, useTransition, type ReactNode } from 'react';
import { filterOrders, orderStatuses, orderStatusLabels } from '@/lib/commerce/orders';
import type { Order, OrderStatus } from '@/lib/commerce/staff-types';
import { useAlerts } from '@/components/inbox/inbox-alerts';
import { OrderList } from './order-list';

export function OrdersShell({ orders, children }: { orders: Order[] | null; children: ReactNode }) {
  const router = useRouter();
  const activeId = useSelectedLayoutSegment();
  const { listen } = useAlerts();
  // Shows orders and changes made by other staff.
  useEffect(() => listen(() => router.refresh()), [listen, router]);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<OrderStatus | ''>('');
  const [retrying, startRetry] = useTransition();
  const visible = orders && filterOrders(orders, query, status);

  return <main className="inbox-page orders-page" data-chat={activeId ? 'open' : 'none'}>
    <section className="inbox-list-pane" aria-label="Orders">
      <header className="inbox-heading"><h1>Orders</h1></header>
      {visible ? <>
        <div className="inbox-search orders-search" role="search" data-open="true"><Search size={18} aria-hidden /><input type="search" aria-label="Search orders" placeholder="Order, customer or product" maxLength={100} value={query} onChange={event => setQuery(event.target.value)} /></div>
        <div className="orders-filters" role="group" aria-label="Filter by status">{(['', ...orderStatuses] as const).map(value => <button key={value} type="button" aria-pressed={status === value} onClick={() => setStatus(value)}>{value ? orderStatusLabels[value] : 'All'}</button>)}</div>
        <p className="visually-hidden" role="status">{visible.length} {visible.length === 1 ? 'order' : 'orders'} shown</p>
        {visible.length ? <OrderList orders={visible} activeId={activeId} />
          : orders.length ? <div className="inbox-state"><strong>No matching orders</strong><p>Try another search or status.</p><button type="button" onClick={() => { setQuery(''); setStatus(''); }}>Clear filters</button></div>
            : <div className="inbox-state"><strong>No orders yet</strong><p>Create an order from a customer’s order message in the Inbox.</p></div>}
      </> : <div className="inbox-state" role="alert"><strong>Orders could not be loaded</strong><p>Check your connection and try again.</p><button type="button" disabled={retrying} onClick={() => startRetry(() => router.refresh())}>{retrying ? 'Trying…' : 'Try again'}</button></div>}
    </section>
    <section className="inbox-chat-pane" aria-label="Order details">{children}</section>
  </main>;
}

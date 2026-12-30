'use client';

import Link from 'next/link';
import { Search } from 'lucide-react';
import { useRouter, useSelectedLayoutSegment } from 'next/navigation';
import { useState, useTransition, type ReactNode } from 'react';
import { BrandLogo } from '@/components/brand-logo';
import { InboxRail } from '@/components/inbox/inbox-rail';
import { MobileFinanceNav } from '@/components/mobile-finance-nav';
import { applyOrderChanges, filterOrders, orderStatuses, orderStatusLabels } from '@/lib/commerce/orders';
import type { OrderStatus, StaffOrder } from '@/lib/commerce/staff-types';
import { useOrderChanges } from './order-changes';
import { OrderList } from './order-list';

export function OrdersShell({ orders, children }: { orders: StaffOrder[] | null; children: ReactNode }) {
  const router = useRouter();
  const activeId = useSelectedLayoutSegment();
  const changes = useOrderChanges();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<OrderStatus | ''>('');
  const [retrying, startRetry] = useTransition();
  const visible = orders && filterOrders(orders.map(order => applyOrderChanges(order, changes)), query, status);

  return <main className="inbox-page orders-page" data-chat={activeId ? 'open' : 'none'}><div className="inbox-card">
    <InboxRail active="/orders" />
    <section className="inbox-list-pane" aria-label="Orders">
      <div className="finance-mobile-topline"><MobileFinanceNav active="/orders" /><Link href="/" className="currency-mobile-home"><BrandLogo /></Link></div>
      <header className="inbox-heading"><h1>Orders</h1><span className="inbox-demo" title="Nothing is saved">Demo data</span></header>
      {visible ? <>
        <div className="inbox-search orders-search" role="search" data-open="true"><Search size={18} aria-hidden /><input type="search" aria-label="Search orders" placeholder="Order, customer or product" maxLength={100} value={query} onChange={event => setQuery(event.target.value)} /></div>
        <div className="orders-filters" role="group" aria-label="Filter by status">{(['', ...orderStatuses] as const).map(value => <button key={value} type="button" aria-pressed={status === value} onClick={() => setStatus(value)}>{value ? orderStatusLabels[value] : 'All'}</button>)}</div>
        <p className="visually-hidden" role="status">{visible.length} {visible.length === 1 ? 'order' : 'orders'} shown</p>
        {visible.length ? <OrderList orders={visible} activeId={activeId} />
          : orders.length ? <div className="inbox-state"><strong>No matching orders</strong><p>Try another search or status.</p><button type="button" onClick={() => { setQuery(''); setStatus(''); }}>Clear filters</button></div>
            : <div className="inbox-state"><strong>No orders yet</strong><p>New orders will appear here.</p></div>}
      </> : <div className="inbox-state" role="alert"><strong>Orders could not be loaded</strong><p>Check your connection and try again.</p><button type="button" disabled={retrying} onClick={() => startRetry(() => router.refresh())}>{retrying ? 'Trying…' : 'Try again'}</button></div>}
    </section>
    <section className="inbox-chat-pane" aria-label="Order details">{children}</section>
  </div></main>;
}

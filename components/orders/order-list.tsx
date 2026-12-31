import Link from 'next/link';
import { Avatar } from '@/components/inbox/avatar';
import { formatInr } from '@/lib/commerce/format';
import { formatDateTime } from '@/lib/commerce/messaging';
import { getOrderTotal } from '@/lib/commerce/orders';
import type { Order } from '@/lib/commerce/staff-types';
import { OrderStatusBadge } from './order-status-badge';

export function OrderList({ orders, activeId }: { orders: Order[]; activeId: string | null }) {
  return <ul className="inbox-list">{orders.map(order => <li key={order.id}><Link href={`/orders/${order.id}`} aria-current={activeId === order.id ? 'page' : undefined}>
    <Avatar customer={order.customer} />
    <span>
      <span className="inbox-row"><b>{order.number}{!order.opened && <span className="orders-unopened"><span className="visually-hidden"> not opened yet</span></span>}</b><OrderStatusBadge status={order.status} /></span>
      <span className="inbox-row"><span className="inbox-preview">{order.customer.name}</span><b>{formatInr(getOrderTotal(order))}</b></span>
      <time className="orders-date" dateTime={order.placedAt} suppressHydrationWarning>{formatDateTime(order.placedAt)}</time>
    </span>
  </Link></li>)}</ul>;
}

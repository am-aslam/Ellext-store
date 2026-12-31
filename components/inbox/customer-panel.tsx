import Link from 'next/link';
import { OrderStatusBadge } from '@/components/orders/order-status-badge';
import { formatInr } from '@/lib/commerce/format';
import { formatDateTime, type listSharedFiles } from '@/lib/commerce/messaging';
import { getOrderTotal } from '@/lib/commerce/orders';
import type { Customer, Order } from '@/lib/commerce/staff-types';
import { FileRow } from './attachment';
import { Avatar } from './avatar';

function OrderCard({ order }: { order: Order }) {
  return <Link href={`/orders/${order.id}`} className="inbox-order">
    <div className="inbox-row"><b>{order.number}</b><OrderStatusBadge status={order.status} /></div>
    <time dateTime={order.placedAt} suppressHydrationWarning>{formatDateTime(order.placedAt)}</time>
    {order.items.map(item => <p key={`${item.code}-${item.variant ?? ''}`}>{item.quantity} × {item.name}{item.variant && ` (${item.variant})`}</p>)}
    <strong>{formatInr(getOrderTotal(order))}</strong>
  </Link>;
}

export function CustomerPanel({ customer, orders, currentOrder, files }: { customer: Customer; orders: Order[] | null; currentOrder?: Order; files: ReturnType<typeof listSharedFiles> }) {
  const pastOrders = (orders ?? []).filter(order => order !== currentOrder);
  return <aside className="inbox-customer" id="inbox-customer" aria-label="Customer and orders">
    <div className="inbox-profile"><Avatar customer={customer} large /><h3>{customer.name}</h3><p>{customer.phone}</p></div>
    <section><h4>Current order</h4>{currentOrder ? <OrderCard order={currentOrder} /> : <p>{orders ? 'No current order.' : 'Orders could not be loaded.'}</p>}</section>
    {pastOrders.length > 0 && <section><h4>Past orders</h4>{pastOrders.map(order => <OrderCard key={order.id} order={order} />)}</section>}
    <section><h4>Delivery address</h4><p>{customer.address ?? 'Not added yet'}</p></section>
    <section><h4>Shared files</h4>{files.length ? <ul className="inbox-files">{files.map(file => <li key={file.id}><FileRow file={file.attachment} detail={formatDateTime(file.sentAt)} /></li>)}</ul> : <p>No files shared yet.</p>}</section>
  </aside>;
}

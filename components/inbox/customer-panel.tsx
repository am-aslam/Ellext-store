import { formatInr } from '@/lib/commerce/format';
import { formatDateTime, type listSharedFiles } from '@/lib/commerce/messaging';
import type { Customer, Order, OrderStatus } from '@/lib/commerce/staff-types';
import { FileRow } from './attachment';
import { Avatar } from './avatar';

const statusLabels: Record<OrderStatus, string> = { new: 'New', confirmed: 'Confirmed', packed: 'Packed', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled' };

function OrderCard({ order }: { order: Order }) {
  return <div className="inbox-order">
    <div className="inbox-row"><b>{order.number}</b><span className="inbox-order-status">{statusLabels[order.status]}</span></div>
    <time dateTime={order.placedAt} suppressHydrationWarning>{formatDateTime(order.placedAt)}</time>
    {order.items.map(item => <p key={`${item.code}-${item.variant ?? ''}`}>{item.quantity} × {item.name}{item.variant && ` (${item.variant})`}</p>)}
    <strong>{formatInr(order.items.reduce((total, item) => total + item.priceInr * item.quantity, 0))}</strong>
  </div>;
}

export function CustomerPanel({ customer, orders, currentOrder, files }: { customer: Customer; orders: Order[]; currentOrder?: Order; files: ReturnType<typeof listSharedFiles> }) {
  const pastOrders = orders.filter(order => order !== currentOrder);
  return <aside className="inbox-customer" id="inbox-customer" aria-label="Customer and orders">
    <div className="inbox-profile"><Avatar customer={customer} large /><h3>{customer.name}</h3><p>{customer.phone}</p></div>
    <section><h4>Current order</h4>{currentOrder ? <OrderCard order={currentOrder} /> : <p>No current order.</p>}</section>
    {pastOrders.length > 0 && <section><h4>Past orders</h4>{pastOrders.map(order => <OrderCard key={order.id} order={order} />)}</section>}
    <section><h4>Delivery address</h4><p>{customer.address ?? 'Not added yet'}</p></section>
    <section><h4>Shared files</h4>{files.length ? <ul className="inbox-files">{files.map(file => <li key={file.id}><FileRow file={file.attachment} detail={formatDateTime(file.sentAt)} /></li>)}</ul> : <p>No files shared yet.</p>}</section>
  </aside>;
}

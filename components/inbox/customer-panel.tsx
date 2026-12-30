import { formatInr } from '@/lib/commerce/format';
import { formatDateTime } from '@/lib/commerce/messaging';
import type { Customer, Order, OrderStatus } from '@/lib/commerce/staff-types';

const statusLabels: Record<OrderStatus, string> = { new: 'New', confirmed: 'Confirmed', packed: 'Packed', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled' };

export function CustomerPanel({ customer, orders }: { customer: Customer; orders: Order[] }) {
  return <aside className="inbox-customer" id="inbox-customer" aria-label="Customer and orders">
    <h3>Customer</h3>
    <dl><dt>Name</dt><dd>{customer.name}</dd><dt>Phone</dt><dd>{customer.phone}</dd><dt>Address</dt><dd>{customer.address ?? 'Not added yet'}</dd></dl>
    <h3>Orders</h3>
    {orders.length ? <ul>{orders.map(order => <li key={order.id}>
      <div className="inbox-row"><b>{order.number}</b><span className="inbox-order-status">{statusLabels[order.status]}</span></div>
      <time dateTime={order.placedAt} suppressHydrationWarning>{formatDateTime(order.placedAt)}</time>
      {order.items.map(item => <p key={`${item.code}-${item.variant ?? ''}`}>{item.quantity} × {item.name}{item.variant && ` (${item.variant})`}</p>)}
      <strong>{formatInr(order.items.reduce((total, item) => total + item.priceInr * item.quantity, 0))}</strong>
    </li>)}</ul> : <p className="inbox-muted">No orders yet.</p>}
  </aside>;
}

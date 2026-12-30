import type { Order, OrderChanges, OrderStatus, StaffOrder } from './staff-types';

export const orderSteps = ['new', 'confirmed', 'packed', 'shipped', 'delivered'] as const satisfies readonly OrderStatus[];
export const orderStatuses: readonly OrderStatus[] = [...orderSteps, 'cancelled'];
export const orderStatusLabels: Record<OrderStatus, string> = { new: 'New', confirmed: 'Confirmed', packed: 'Packed', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled' };

export function getNextStatus(status: OrderStatus): OrderStatus | null {
  if (status === 'cancelled') return null;
  return orderSteps[orderSteps.indexOf(status) + 1] ?? null;
}
export const canCancel = (status: OrderStatus) => status === 'new' || status === 'confirmed' || status === 'packed';

/** One step forward at a time, or cancel before shipping. The real backend must enforce this too. */
export const canChangeStatus = (from: OrderStatus, to: OrderStatus) => to === 'cancelled' ? canCancel(from) : getNextStatus(from) === to;

export function applyOrderChanges<T extends Order>(order: T, changes: OrderChanges): T {
  const added = changes[order.id];
  return added?.length ? { ...order, status: added[added.length - 1].status, history: [...order.history, ...added] } : order;
}

export const getOrderTotal = (order: Order) => order.items.reduce((total, item) => total + item.priceInr * item.quantity, 0);

export function filterOrders(orders: StaffOrder[], query: string, status: OrderStatus | ''): StaffOrder[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return orders.filter(order => {
    const { name, phone } = order.customer;
    const text = [order.number, name, phone, phone.replace(/\s/g, ''), ...order.items.flatMap(item => [item.name, item.code])].join(' ').toLowerCase();
    return (!status || order.status === status) && words.every(word => text.includes(word));
  });
}

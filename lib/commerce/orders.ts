import type { Order, OrderStatus } from './staff-types';

export const orderSteps = ['new', 'confirmed', 'packed', 'shipped', 'delivered'] as const satisfies readonly OrderStatus[];
export const orderStatuses: readonly OrderStatus[] = [...orderSteps, 'cancelled'];
export const orderStatusLabels: Record<OrderStatus, string> = { new: 'New', confirmed: 'Confirmed', packed: 'Packed', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled' };

/** Each courier's own free tracking page. */
export const couriers = {
  bluedart: { name: 'Blue Dart', url: 'https://www.bluedart.com/tracking' },
  dtdc: { name: 'DTDC', url: 'https://www.dtdc.com/track-your-shipment/' },
  indiapost: { name: 'India Post', url: 'https://www.indiapost.gov.in/' },
} as const;
export type Courier = keyof typeof couriers;
export const isCourier = (value: unknown): value is Courier => typeof value === 'string' && Object.hasOwn(couriers, value);
export function cleanTrackingId(value: string): string | null {
  const id = value.replace(/\s/g, '').toUpperCase();
  return /^[A-Z0-9-]{6,30}$/.test(id) ? id : null;
}

export function getNextStatus(status: OrderStatus): OrderStatus | null {
  if (status === 'cancelled') return null;
  return orderSteps[orderSteps.indexOf(status) + 1] ?? null;
}
export const canCancel = (status: OrderStatus) => status === 'new' || status === 'confirmed' || status === 'packed';

/** One step forward at a time, or cancel before shipping. The server enforces this too. */
export const canChangeStatus = (from: OrderStatus, to: OrderStatus) => to === 'cancelled' ? canCancel(from) : getNextStatus(from) === to;

export const getOrderTotal = (order: Order) => order.items.reduce((total, item) => total + item.priceInr * item.quantity, 0);

export function filterOrders(orders: Order[], query: string, status: OrderStatus | ''): Order[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return orders.filter(order => {
    const { name, phone } = order.customer;
    const text = [order.number, order.trackingId, name, phone, phone.replace(/\s/g, ''), ...order.items.flatMap(item => [item.name, item.code])].join(' ').toLowerCase();
    return (!status || order.status === status) && words.every(word => text.includes(word));
  });
}

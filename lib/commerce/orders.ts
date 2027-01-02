import type { Order, OrderItem, OrderStatus } from './staff-types';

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

/** What the customer paid for one piece, with the retailer's share when there is one. */
export const getPaidPrice = (item: OrderItem) => item.priceInr + (item.retailer?.shareInr ?? 0);
export const getOrderTotal = (order: Order) => order.items.reduce((total, item) => total + getPaidPrice(item) * item.quantity, 0);

/** Cancelled orders are not sales. */
export const sumRetailerSales = (sales: { status: OrderStatus; quantity: number; companyInr: number; shareInr: number }[]) => sales.filter(sale => sale.status !== 'cancelled').reduce((total, sale) => ({
  pieces: total.pieces + sale.quantity, companyInr: total.companyInr + sale.companyInr * sale.quantity, shareInr: total.shareInr + sale.shareInr * sale.quantity,
}), { pieces: 0, companyInr: 0, shareInr: 0 });

export function filterOrders(orders: Order[], query: string, status: OrderStatus | ''): Order[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return orders.filter(order => {
    const { name, phone } = order.customer;
    const text = [order.number, order.trackingId, name, phone, phone.replace(/\s/g, ''), ...order.items.flatMap(item => [item.name, item.code])].join(' ').toLowerCase();
    return (!status || order.status === status) && words.every(word => text.includes(word));
  });
}

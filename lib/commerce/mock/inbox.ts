import type { Customer, Order, OrderItem, OrderStatus } from '../staff-types';

const MINUTE = 60_000;
const DAY = 24 * 60;

export const mockCustomers: Customer[] = [
  { id: 'cu1', name: 'Demo Asha', phone: '+91 00000 00001', address: '12 Sample Street, Kochi 000001' },
  { id: 'cu2', name: 'Demo Farhan', phone: '+91 00000 00002', address: '4 Example Road, Bengaluru 000002' },
  { id: 'cu4', name: 'Demo Joseph', phone: '+91 00000 00004', address: '88 Test Lane, Chennai 000004' },
];

/** Demo orders only. The inbox reads real chats. Times are relative to now. */
export function buildMockOrders(now: number): Order[] {
  const ago = (minutes: number) => new Date(now - minutes * MINUTE).toISOString();
  const order = (id: string, number: string, customerId: string, steps: [OrderStatus, number][], items: OrderItem[]): Order => {
    const history = steps.map(([status, minutes]) => ({ status, at: ago(minutes) }));
    return { id, number, customerId, items, history, placedAt: history[0].at, status: history[history.length - 1].status };
  };
  return [
    order('o1', 'ELX-1001', 'cu2', [['new', 5 * DAY], ['confirmed', 5 * DAY - 40], ['packed', 3 * DAY], ['shipped', DAY + 60]], [{ name: 'Classic Bangle', code: 'ELX-B001', priceInr: 1850, quantity: 1 }]),
    order('o2', 'ELX-1002', 'cu4', [['new', 4 * DAY], ['confirmed', 4 * DAY - 30], ['packed', 2 * DAY + 90]], [{ name: 'Everyday Midi Dress', code: 'ELX-D001', variant: 'M', priceInr: 2499, quantity: 1 }, { name: 'Petal Earrings', code: 'ELX-E001', priceInr: 899, quantity: 2 }]),
    order('o3', 'ELX-1003', 'cu1', [['new', 20]], [{ name: 'Solitaire Ring', code: 'ELX-R001', variant: 'Size 7', priceInr: 1299, quantity: 1 }]),
    order('o4', 'ELX-0990', 'cu1', [['new', 40 * DAY], ['confirmed', 40 * DAY - 25], ['packed', 39 * DAY], ['shipped', 38 * DAY], ['delivered', 35 * DAY]], [{ name: 'Pearl Drop Chain', code: 'ELX-C001', priceInr: 2199, quantity: 1 }]),
    order('o5', 'ELX-0995', 'cu4', [['new', 12 * DAY], ['cancelled', 11 * DAY]], [{ name: 'Textured Bangle', code: 'ELX-B002', priceInr: 2050, quantity: 1 }]),
    order('o6', 'ELX-1000', 'cu2', [['new', 6 * DAY], ['confirmed', 6 * DAY - 90]], [{ name: 'Petal Earrings', code: 'ELX-E001', priceInr: 899, quantity: 1 }]),
  ];
}

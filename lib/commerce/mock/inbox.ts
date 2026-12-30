import type { Customer, Message, MessageTemplate, Order, OrderItem, OrderStatus } from '../staff-types';

const MINUTE = 60_000;
const HOUR = 60;
const DAY = 24 * HOUR;

export const mockCustomers: Customer[] = [
  { id: 'cu1', name: 'Demo Asha', phone: '+91 00000 00001', address: '12 Sample Street, Kochi 000001' },
  { id: 'cu2', name: 'Demo Farhan', phone: '+91 00000 00002', address: '4 Example Road, Bengaluru 000002' },
  { id: 'cu3', name: 'Demo Meera', phone: '+91 00000 00003' },
  { id: 'cu4', name: 'Demo Joseph', phone: '+91 00000 00004', address: '88 Test Lane, Chennai 000004' },
];

export const mockTemplates: MessageTemplate[] = [
  { id: 'order_update', name: 'Order update', body: 'Hello {{name}}, we have an update on your order {{order}}. Reply here and we will share the details.' },
  { id: 'order_shipped', name: 'Order shipped', body: 'Hello {{name}}, your order {{order}} has been shipped. Reply here if you need any help.' },
  { id: 'follow_up', name: 'Follow up', body: 'Hello {{name}}, thank you for contacting EllextStore. Reply here if you would like to continue.' },
];

/** Times are relative to now, so the demo always has open, closing and closed reply windows. */
export function buildMockInbox(now: number): { orders: Order[]; conversations: { id: string; customerId: string; unread: number; messages: Message[] }[] } {
  const ago = (minutes: number) => new Date(now - minutes * MINUTE).toISOString();
  const order = (id: string, number: string, customerId: string, steps: [OrderStatus, number][], items: OrderItem[]): Order => {
    const history = steps.map(([status, minutes]) => ({ status, at: ago(minutes) }));
    return { id, number, customerId, items, history, placedAt: history[0].at, status: history[history.length - 1].status };
  };
  return {
    orders: [
      order('o1', 'ELX-1001', 'cu2', [['new', 5 * DAY], ['confirmed', 5 * DAY - 40], ['packed', 3 * DAY], ['shipped', DAY + 60]], [{ name: 'Classic Bangle', code: 'ELX-B001', priceInr: 1850, quantity: 1 }]),
      order('o2', 'ELX-1002', 'cu4', [['new', 4 * DAY], ['confirmed', 4 * DAY - 30], ['packed', 2 * DAY + 90]], [{ name: 'Everyday Midi Dress', code: 'ELX-D001', variant: 'M', priceInr: 2499, quantity: 1 }, { name: 'Petal Earrings', code: 'ELX-E001', priceInr: 899, quantity: 2 }]),
      order('o3', 'ELX-1003', 'cu1', [['new', 20]], [{ name: 'Solitaire Ring', code: 'ELX-R001', variant: 'Size 7', priceInr: 1299, quantity: 1 }]),
      order('o4', 'ELX-0990', 'cu1', [['new', 40 * DAY], ['confirmed', 40 * DAY - 25], ['packed', 39 * DAY], ['shipped', 38 * DAY], ['delivered', 35 * DAY]], [{ name: 'Pearl Drop Chain', code: 'ELX-C001', priceInr: 2199, quantity: 1 }]),
      order('o5', 'ELX-0995', 'cu4', [['new', 12 * DAY], ['cancelled', 11 * DAY]], [{ name: 'Textured Bangle', code: 'ELX-B002', priceInr: 2050, quantity: 1 }]),
      order('o6', 'ELX-1000', 'cu2', [['new', 6 * DAY], ['confirmed', 6 * DAY - 90]], [{ name: 'Petal Earrings', code: 'ELX-E001', priceInr: 899, quantity: 1 }]),
    ],
    conversations: [
      { id: 'c1', customerId: 'cu1', unread: 2, messages: [
        { id: 'm11', direction: 'in', text: 'The pearl chain arrived safely. It looks lovely!', sentAt: ago(3 * DAY), attachment: { kind: 'image', name: 'pearl-chain.jpg', sizeKb: 840, src: '/shop/chain.svg' } },
        { id: 'm12', direction: 'out', text: 'Thank you for the photo! Here is your care guide.', sentAt: ago(3 * DAY - 12), status: 'read', attachment: { kind: 'file', name: 'jewellery-care.pdf', sizeKb: 320 } },
        { id: 'm13', direction: 'in', text: '', sentAt: ago(DAY + 30), attachment: { kind: 'voice', seconds: 14 } },
        { id: 'm14', direction: 'out', text: 'Yes, we have solitaire rings from size 6 to 8.', sentAt: ago(DAY), status: 'read' },
        { id: 'm1', direction: 'in', text: 'Hello, I would like to order:\nSolitaire Ring\nCode: ELX-R001\nOption: Size 7', sentAt: ago(25) },
        { id: 'm2', direction: 'out', text: 'Thank you! Size 7 is in stock. I have created order ELX-1003 for you.', sentAt: ago(20), status: 'read' },
        { id: 'm3', direction: 'in', text: 'Great. When will it arrive?', sentAt: ago(6) },
        { id: 'm4', direction: 'in', text: 'Please send it to the same address as last time.', sentAt: ago(5) },
      ] },
      { id: 'c2', customerId: 'cu2', unread: 0, messages: [
        { id: 'm5', direction: 'in', text: 'Has my bangle been shipped?', sentAt: ago(23 * HOUR + 20) },
        { id: 'm6', direction: 'out', text: 'Yes, it left our store this morning.', sentAt: ago(23 * HOUR + 5), status: 'delivered' },
        { id: 'm15', direction: 'out', text: '', sentAt: ago(23 * HOUR), status: 'delivered', attachment: { kind: 'file', name: 'ELX-1001-invoice.pdf', sizeKb: 1950 } },
      ] },
      { id: 'c3', customerId: 'cu3', unread: 1, messages: [
        { id: 'm7', direction: 'in', text: 'Do you have the wrap dress in size S?', sentAt: ago(30 * HOUR), attachment: { kind: 'image', name: 'wrap-dress.jpg', sizeKb: 1210, src: '/shop/dress.svg' } },
      ] },
      { id: 'c4', customerId: 'cu4', unread: 0, messages: [
        { id: 'm8', direction: 'in', text: 'Please add two pairs of the petal earrings as well.', sentAt: ago(4 * DAY) },
        { id: 'm9', direction: 'out', text: 'Done. Both are in order ELX-1002.', sentAt: ago(4 * DAY - 10), status: 'read' },
        { id: 'm10', direction: 'out', text: 'Hello Demo Joseph, we have an update on your order ELX-1002. Reply here and we will share the details.', sentAt: ago(2 * DAY), status: 'failed', templateId: 'order_update' },
      ] },
    ],
  };
}

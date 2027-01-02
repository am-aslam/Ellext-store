const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const cache = new Map();

function resolveLocal(specifier, fromFile) {
  const base = specifier.startsWith('@/') ? path.join(root, specifier.slice(2))
    : specifier.startsWith('.') ? path.resolve(path.dirname(fromFile), specifier) : null;
  if (!base) return null;
  const found = ['', '.ts', '.tsx', '/index.ts'].map(end => base + end).find(file => fs.existsSync(file) && fs.statSync(file).isFile());
  assert.ok(found, `Cannot resolve ${specifier} from ${fromFile}`);
  return found;
}

// Files loaded with mocks are never cached, so one test cannot affect another.
function load(file, mocks) {
  if (!mocks && cache.has(file)) return cache.get(file).exports;
  const loaded = new Module(file, module);
  if (!mocks) cache.set(file, loaded);
  const originalRequire = Module.createRequire(file);
  loaded.require = specifier => {
    if (mocks && Object.hasOwn(mocks, specifier)) return mocks[specifier];
    if (specifier === 'server-only') return {};
    const local = resolveLocal(specifier, file);
    return local ? load(local, mocks) : originalRequire(specifier);
  };
  loaded._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText, file);
  return loaded.exports;
}

const { buildWhatsAppOrderUrl, cleanPhone, readOrderMessage } = load(path.join(root, 'lib/commerce/whatsapp.ts'));
const { MAX_LINES, parseCart, setQuantity } = load(path.join(root, 'lib/commerce/cart.ts'));

const asha = { name: 'Fake Asha', phone: '+91 98000 00001', address: '12 Sample Street\nKochi 000001' };
const ring = { name: 'Ring & Co #1', code: 'ELX-1', priceInr: 1299, quantity: 1 };

test('the WhatsApp order carries the product and delivery details, and staff can read them back', () => {
  const url = new URL(buildWhatsAppOrderUrl('+91 98000-00000', [ring], asha, 'https://shop.invalid'));
  assert.equal(url.origin + url.pathname, 'https://wa.me/919800000000');
  const text = url.searchParams.get('text');
  assert.equal(text, 'Hello, I would like to order:\n\nProduct: Ring & Co #1\nCode: ELX-1\nQuantity: 1\nPrice: ₹1,299\nhttps://shop.invalid/shop/elx-1\n\nTotal: ₹1,299\n\nName: Fake Asha\nPhone: +91 98000 00001\nAddress: 12 Sample Street, Kochi 000001');
  assert.deepEqual(readOrderMessage(text), { items: [{ code: 'ELX-1', quantity: 1 }], name: 'Fake Asha', phone: '+91 98000 00001', address: '12 Sample Street, Kochi 000001' });
  const sneaky = new URL(buildWhatsAppOrderUrl('919800000000', [ring], { ...asha, name: 'A\nCode: ELX-9' }, 'https://shop.invalid')).searchParams.get('text');
  assert.deepEqual(readOrderMessage(sneaky).items, [{ code: 'ELX-1', quantity: 1 }]);
  assert.deepEqual(readOrderMessage(text.replace('Quantity: 1\n', '')).items, [{ code: 'ELX-1', quantity: 1 }], 'a message without a quantity means one');
  for (const other of ['', 'Hi', 'Code: ELX-1', 'Hello, I would like to order:\na ring']) assert.equal(readOrderMessage(other), null);
});

test('a whole cart fits in one WhatsApp message and is read back', () => {
  const lines = Array.from({ length: MAX_LINES }, (_, i) => ({ name: 'Long product name '.repeat(7), code: `P000000${10 + i}`, priceInr: 100, quantity: i % 3 + 1 }));
  const url = buildWhatsAppOrderUrl('919800000000', lines, asha, 'https://shop.invalid');
  assert.ok(url.length < 8000, `${url.length} characters`);
  const text = new URL(url).searchParams.get('text');
  assert.match(text, /Total: ₹3,900/);
  assert.deepEqual(readOrderMessage(text).items, lines.map(({ code, quantity }) => ({ code, quantity })));
});

test('the cart keeps only real codes and sensible quantities', () => {
  for (const raw of ['', 'broken', '{}', '[null,1,{"code":"<b>","quantity":1},{"code":"P0000000A","quantity":0.5}]']) assert.deepEqual(parseCart(raw), []);
  const one = setQuantity([], 'P0000000A', 1);
  assert.deepEqual(setQuantity(one, 'P0000000A', 99), [{ code: 'P0000000A', quantity: 10 }]);
  assert.deepEqual(parseCart(JSON.stringify([...one, ...one])), one, 'no product twice');
  assert.deepEqual(setQuantity(one, 'P0000000A', 0), []);
});

test('no order link without a full business number, and phone numbers are checked', () => {
  for (const number of [undefined, '', '12345', '09800000000', 'not-a-number']) assert.equal(buildWhatsAppOrderUrl(number, [ring], asha, ''), null);
  assert.deepEqual(['+91 98000-00001', '9800000001', '12345', 'phone', '1234567890123456'].map(cleanPhone), ['919800000001', '9800000001', null, null, null]);
});


const order = (id, number, name, phone, status, code, itemName, priceInr, quantity = 1) => ({ id, number, status, customer: { id, name, phone }, trackingId: status === 'shipped' ? 'BD1234567' : null, items: [{ name: itemName, code, priceInr, quantity }] });
const orders = [
  order('o3', 'ELX-1003', 'Fake Asha', '+910000000001', 'new', 'ELX-R001', 'Solitaire Ring', 1299),
  order('o2', 'ELX-1002', 'Fake Joseph', '+910000000004', 'packed', 'ELX-E001', 'Petal Earrings', 899, 2),
  order('o1', 'ELX-1001', 'Fake Farhan', '+910000000002', 'shipped', 'ELX-B001', 'Classic Bangle', 1850),
  order('o0', 'ELX-1000', 'Fake Asha', '+910000000001', 'delivered', 'ELX-C001', 'Pearl Drop Chain', 2199),
];
const messaging = load(path.join(root, 'lib/commerce/messaging.ts'));
const HOUR = 60 * 60 * 1000;

test('reply window closes exactly 24 hours after the customer’s last message', () => {
  const last = '2026-12-30T10:00:00.000Z';
  const at = offset => messaging.getReplyWindow(last, Date.parse(last) + offset);
  assert.deepEqual(at(0), { open: true, msLeft: 24 * HOUR });
  assert.deepEqual(at(24 * HOUR - 1), { open: true, msLeft: 1 });
  assert.deepEqual(at(24 * HOUR), { open: false, msLeft: 0 });
  assert.deepEqual(at(-HOUR), { open: true, msLeft: 24 * HOUR }, 'a slow clock must not extend the window');
  for (const missing of [null, 'not a date']) assert.equal(messaging.getReplyWindow(missing, Date.now()).open, false);
  assert.deepEqual([1, 59 * 60_000, HOUR, 23.5 * HOUR].map(messaging.formatTimeLeft), ['1m left', '59m left', '1h 0m left', '23h 30m left']);
});

test('only new customer messages raise an alert', () => {
  const chat = (id, unread, minute) => ({ id, unread, lastCustomerMessageAt: `2026-12-30T10:0${minute}:00.000Z` });
  const fresh = (before, after) => messaging.findNewChats(before, after).map(item => item.id);
  assert.deepEqual(fresh([], [chat('a', 1, 0)]), ['a']);
  assert.deepEqual(fresh([chat('a', 1, 0)], [chat('a', 2, 1)]), ['a']);
  assert.deepEqual(fresh([chat('a', 3, 0)], [chat('a', 1, 1)]), ['a'], 'read, then written to again between checks');
  assert.deepEqual(fresh([chat('a', 1, 0), chat('b', 2, 0)], [chat('a', 1, 0)]), [], 'unchanged or read');
  assert.deepEqual(fresh([chat('a', 3, 0)], [chat('a', 1, 0)]), [], 'partly read');
});

const chats = [['c1', 2, 1], ['c2', 0, 23], ['c3', 1, 30], ['c4', 0, 96]].map(([id, unread, hoursAgo]) => ({ id, unread, lastCustomerMessageAt: new Date(Date.now() - hoursAgo * HOUR).toISOString() }));
// The real functions are tested in whatsapp-inbox.test.cjs.
const inbox = { listConversations: async () => chats, getConversation: async id => chats.find(chat => chat.id === id) ?? null, listOrders: async () => orders, getOrder: async id => orders.find(item => item.id === id) ?? null };

function loadStaffPage(section, file, user, data = {}) {
  const calls = [];
  const stop = kind => target => { throw new Error(`${kind}:${target ?? ''}`); };
  const read = name => async (...args) => { calls.push(name); return (data[name] ?? inbox[name])(...args); };
  const component = load(path.join(root, 'app/(staff)', section, file), {
    '@/lib/auth': { getCurrentUser: async () => user },
    'next/navigation': { redirect: stop('redirect'), notFound: stop('notFound') },
    '@/lib/commerce/staff-data': Object.fromEntries(['listConversations', 'getConversation'].map(name => [name, read(name)])),
    '@/lib/commerce/order-data': Object.fromEntries(['listOrders', 'getOrder'].map(name => [name, read(name)])),
    '@/components/inbox/inbox-shell': { InboxShell: () => null },
    '@/components/inbox/chat-thread': { ChatThread: () => null },
    '@/components/orders/orders-shell': { OrdersShell: () => null },
    '@/components/orders/order-detail': { OrderDetail: () => null },
  }).default;
  return { component, calls };
}

test('every inbox and orders entry point sends signed-out visitors to sign-in before reading data', async () => {
  const files = ['layout.tsx', 'page.tsx', '[id]/page.tsx'];
  for (const section of ['inbox', 'orders']) {
    const found = fs.readdirSync(path.join(root, 'app/(staff)', section), { recursive: true }).map(file => file.split(path.sep).join('/')).filter(file => /(^|\/)(page|layout|route)\.tsx?$/.test(file));
    assert.deepEqual(found.sort(), [...files].sort(), `add new ${section} routes to this test`);
    for (const file of files) {
      const { component, calls } = loadStaffPage(section, file, null);
      await assert.rejects(component({ params: { id: 'c1' }, children: null }), { message: `redirect:/sign-in?next=%2F${section}` }, file);
      assert.deepEqual(calls, [], file);
    }
  }
});

test('signed-in staff get the inbox, and a failed list becomes an error state', async t => {
  const user = { id: 'u', email: 'a@example.invalid', name: 'A', role: 'admin' };
  const good = await loadStaffPage('inbox', 'layout.tsx', user).component({ children: null });
  assert.equal(good.props.conversations.length, 4);
  assert.equal((await loadStaffPage('inbox', '[id]/page.tsx', user).component({ params: { id: 'c1' } })).props.conversation.id, 'c1');
  await assert.rejects(loadStaffPage('inbox', '[id]/page.tsx', user).component({ params: { id: 'nope' } }), /notFound/);
  t.mock.method(console, 'error', () => {});
  const failed = await loadStaffPage('inbox', 'layout.tsx', user, { listConversations: async () => { throw new Error('offline'); } }).component({ children: null });
  assert.equal(failed.props.conversations, null);
});

test('Enter sends, except with Shift, on touch keyboards and while an IME is composing', () => {
  const press = (extra, touch = false) => messaging.isSendKey({ key: 'Enter', shiftKey: false, isComposing: false, keyCode: 13, ...extra }, touch);
  assert.equal(press({}), true);
  for (const extra of [{ shiftKey: true }, { isComposing: true }, { keyCode: 229 }, { key: 'a', keyCode: 65 }]) assert.equal(press(extra), false, JSON.stringify(extra));
  assert.equal(press({}, true), false);
});

test('inbox tabs: New means unread, Closed means the reply window has closed', () => {
  const ids = tab => chats.filter(item => messaging.isInTab(item, tab, Date.now())).map(item => item.id);
  assert.deepEqual(ids('All'), ['c1', 'c2', 'c3', 'c4']);
  assert.deepEqual(ids('New'), ['c1', 'c3']);
  assert.deepEqual(ids('Closed'), ['c3', 'c4']);
});

test('date separators follow the calendar day in India', () => {
  const now = Date.parse('2026-12-30T19:00:00.000Z'); // 00:30 on 31 December in India
  assert.equal(messaging.formatDay('2026-12-30T18:30:00.000Z', now), 'Today');
  assert.equal(messaging.formatDay('2026-12-30T18:29:59.000Z', now), 'Yesterday');
  assert.equal(messaging.formatDay('2026-12-29T10:00:00.000Z', now), '29 Dec');
  assert.equal(messaging.formatDay('2025-12-31T10:00:00.000Z', now), '31 Dec 2025');
});

test('chat search matches text and file names, and treats symbols as plain text', () => {
  const messages = [
    { id: '1', text: 'Price is 10.50 (final)' },
    { id: '2', text: '', attachment: { kind: 'file', name: 'Invoice.pdf', sizeKb: 1 } },
    { id: '3', text: '', attachment: { kind: 'voice', seconds: 3 } },
  ];
  const found = query => messaging.searchMessages(messages, query).map(message => message.id);
  assert.deepEqual(found(''), ['1', '2', '3']);
  assert.deepEqual(found('PRICE'), ['1']);
  assert.deepEqual(found('(final)'), ['1']);
  assert.deepEqual(found('invoice'), ['2']);
  assert.deepEqual(found('.*'), []);
  assert.deepEqual(messaging.splitMatches('Ring and ring', 'ring'), ['', 'Ring', ' and ', 'ring', '']);
});

test('current order skips finished orders, and shared files skip voice notes', async () => {
  const own = orders.filter(item => item.customer.name === 'Fake Asha');
  assert.equal(messaging.findCurrentOrder(own).number, 'ELX-1003');
  assert.equal(messaging.findCurrentOrder(own.map(order => ({ ...order, status: 'cancelled' }))), undefined);
  const messages = [{ kind: 'image', name: 'chain.jpg' }, { kind: 'voice', seconds: 3 }, undefined, { kind: 'file', name: 'care.pdf' }].map((attachment, index) => ({ id: String(index), sentAt: '', attachment }));
  assert.deepEqual(messaging.listSharedFiles(messages).map(file => file.attachment.name), ['care.pdf', 'chain.jpg']);
  assert.deepEqual([{ text: 'Hi' }, { text: '', attachment: { kind: 'voice', seconds: 3 } }, { text: '', attachment: { kind: 'file', name: 'a.pdf', sizeKb: 1 } }].map(messaging.getMessagePreview), ['Hi', 'Voice note', 'a.pdf']);
  assert.deepEqual([320, 1950].map(messaging.formatFileSize), ['320 KB', '1.9 MB']);
});

const orderRules = load(path.join(root, 'lib/commerce/orders.ts'));

test('orders move one step at a time and can be cancelled only before shipping', () => {
  const allowed = orderRules.orderStatuses.flatMap(from => orderRules.orderStatuses.filter(to => orderRules.canChangeStatus(from, to)).map(to => `${from}>${to}`));
  assert.deepEqual(allowed, ['new>confirmed', 'new>cancelled', 'confirmed>packed', 'confirmed>cancelled', 'packed>shipped', 'packed>cancelled', 'shipped>delivered']);
});

test('order search and status filter work together', async () => {
  const find = (query, status = '') => orderRules.filterOrders(orders, query, status).map(item => item.number);
  assert.equal(find('').length, 4);
  assert.deepEqual(find('elx-1002'), ['ELX-1002']);
  assert.deepEqual(find('asha'), ['ELX-1003', 'ELX-1000']);
  assert.deepEqual(find('+910000000002'), ['ELX-1001']);
  assert.deepEqual(find('bd1234567'), ['ELX-1001'], 'tracking ID');
  assert.deepEqual(find('petal joseph'), ['ELX-1002']);
  assert.deepEqual(find('asha', 'packed'), []);
  assert.equal(orderRules.getOrderTotal(orders[1]), 1798);
  assert.deepEqual([' bd 123 4567 ', 'abc', 'EE123456789IN', '<script>'].map(orderRules.cleanTrackingId), ['BD1234567', null, 'EE123456789IN', null]);
});

test('signed-in staff get the orders, and a failed list becomes an error state', async t => {
  const user = { id: 'u', email: 'a@example.invalid', name: 'A', role: 'admin' };
  assert.equal((await loadStaffPage('orders', 'layout.tsx', user).component({ children: null })).props.orders.length, 4);
  assert.equal((await loadStaffPage('orders', '[id]/page.tsx', user).component({ params: { id: 'o1' } })).props.order.number, 'ELX-1001');
  await assert.rejects(loadStaffPage('orders', '[id]/page.tsx', user).component({ params: { id: 'nope' } }), /notFound/);
  t.mock.method(console, 'error', () => {});
  const failed = await loadStaffPage('orders', 'layout.tsx', user, { listOrders: async () => { throw new Error('offline'); } }).component({ children: null });
  assert.equal(failed.props.orders, null);
});

test('a retailer gets their sign-in details in their own WhatsApp chat, with a live-site link', () => {
  const { buildRetailerLoginUrl } = load(path.join(root, 'lib/commerce/whatsapp.ts'));
  const link = phone => new URL(buildRetailerLoginUrl({ name: 'Test & Co', phone, email: 'r+1@example.invalid', password: 'a&b#c%d' }));
  assert.equal(link('9800000001').pathname, '/919800000001');
  assert.equal(link('919800000001').pathname, '/919800000001');
  const text = link('9800000001').searchParams.get('text');
  for (const part of ['Test & Co', 'https://ellextstore.vercel.app/sign-in', 'Email: r+1@example.invalid', 'Temporary password: a&b#c%d']) assert.ok(text.includes(part), part);
});

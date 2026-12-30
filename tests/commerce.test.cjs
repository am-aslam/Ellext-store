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

const shop = load(path.join(root, 'lib/commerce/shop-data.ts'));
const { buildWhatsAppOrderUrl } = load(path.join(root, 'lib/commerce/whatsapp.ts'));
const search = params => shop.listShopProducts(shop.parseShopQuery(params));

test('WhatsApp link carries the product name, code and chosen option', () => {
  const url = new URL(buildWhatsAppOrderUrl('+91 98000-00000', { name: 'Ring & Co #1', code: 'ELX-1' }, 'Size 7'));
  assert.equal(url.origin + url.pathname, 'https://wa.me/919800000000');
  assert.equal(url.searchParams.get('text'), 'Hello, I would like to order:\nRing & Co #1\nCode: ELX-1\nOption: Size 7');
});

test('WhatsApp link is refused for a missing or invalid number', () => {
  for (const number of [undefined, '', '12345', '09800000000', 'not-a-number']) assert.equal(buildWhatsAppOrderUrl(number, { name: 'A', code: 'B' }), null);
});

test('shop search, filters and sort work together', async () => {
  assert.deepEqual((await search({ q: 'elx-r001' })).map(item => item.code), ['ELX-R001']);
  assert.deepEqual((await search({ category: 'Ring', inStock: '1' })).map(item => item.code), ['ELX-R001']);
  assert.deepEqual(await search({ q: 'no such product' }), []);
  const prices = (await search({ sort: 'price-asc' })).map(item => item.priceInr);
  assert.deepEqual(prices, [...prices].sort((a, b) => a - b));
  assert.equal((await search({}))[0].id, 'p1', 'sorting must not reorder the source list');
  assert.equal(shop.parseShopQuery({ sort: 'bad', q: ['one', 'two'] }).sort, 'featured');
  assert.equal(await shop.getShopProduct('missing'), null);
});

test('mock products are consistent and expose no private fields', async () => {
  const products = await search({});
  assert.equal(new Set(products.map(item => item.slug)).size, products.length);
  const allowed = new Set(['id', 'code', 'slug', 'name', 'description', 'category', 'priceInr', 'images', 'inStock', 'variants']);
  for (const product of products) {
    assert.deepEqual(Object.keys(product).filter(key => !allowed.has(key)), []);
    if (product.variants) assert.equal(product.inStock, product.variants.some(item => item.inStock));
    for (const image of product.images) assert.ok(fs.existsSync(path.join(root, 'public', image)), image);
  }
});

test('shop code can never reach staff data, existing products or auth', () => {
  const walk = directory => fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? walk(path.join(directory, entry.name)) : [path.join(directory, entry.name)]);
  const queue = [...walk(path.join(root, 'app/shop')), ...walk(path.join(root, 'components/shop'))];
  const allowed = /^(app\/shop\/|components\/shop\/|components\/(brand-logo|loading-animation)\.tsx$|lib\/commerce\/(types|shop-data|format|whatsapp|mock\/shop)\.ts$)/;
  const seen = new Set();
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const relative = path.relative(root, file).split(path.sep).join('/');
    assert.match(relative, allowed, `Shop code must not import ${relative}`);
    const source = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(source, /\/api\//, `${relative} must not call staff APIs`);
    for (const { fileName } of ts.preProcessFile(source).importedFiles) { const local = resolveLocal(fileName, file); if (local) queue.push(local); }
  }
  assert.ok(seen.size > 10);
});

const staff = load(path.join(root, 'lib/commerce/staff-data.ts'));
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

test('a template with a missing value is never offered', () => {
  assert.equal(messaging.fillTemplate('Hi {{name}}, order {{order}}', { name: 'A$&', order: 'X1' }), 'Hi A$&, order X1');
  assert.equal(messaging.fillTemplate('Hi {{name}}, order {{order}}', { name: 'A' }), null);
});

test('mock inbox covers open, closing and closed windows, with matching details', async () => {
  const list = await staff.listConversations();
  const windows = list.map(item => messaging.getReplyWindow(item.lastCustomerMessageAt, Date.now()));
  assert.ok(windows.some(item => item.msLeft > 23 * HOUR));
  assert.ok(windows.some(item => item.open && item.msLeft < HOUR));
  assert.ok(windows.some(item => !item.open));
  const products = new Map((await search({})).map(item => [item.code, item.name]));
  for (const summary of list) {
    assert.ok(!('messages' in summary) && !('orders' in summary), 'the list must stay light');
    const conversation = await staff.getConversation(summary.id);
    const times = conversation.messages.map(message => message.sentAt);
    assert.deepEqual(times, [...times].sort());
    for (const order of conversation.orders) {
      assert.equal(order.customerId, conversation.customer.id);
      for (const item of order.items) assert.equal(products.get(item.code), item.name);
    }
  }
  assert.equal(await staff.getConversation('missing'), null);
});

function loadStaffPage(section, file, user, data = {}) {
  const calls = [];
  const stop = kind => target => { throw new Error(`${kind}:${target ?? ''}`); };
  const read = name => async (...args) => { calls.push(name); return (data[name] ?? staff[name])(...args); };
  const component = load(path.join(root, 'app', section, file), {
    '@/lib/auth': { getCurrentUser: async () => user },
    'next/navigation': { redirect: stop('redirect'), notFound: stop('notFound') },
    '@/lib/commerce/staff-data': Object.fromEntries(['listConversations', 'getConversation', 'listMessageTemplates', 'listOrders', 'getOrder'].map(name => [name, read(name)])),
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
    const found = fs.readdirSync(path.join(root, 'app', section), { recursive: true }).map(file => file.split(path.sep).join('/')).filter(file => /(^|\/)(page|layout|route)\.tsx?$/.test(file));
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

test('inbox tabs: New means unread, Closed means the reply window has closed', async () => {
  const list = await staff.listConversations();
  const ids = tab => list.filter(item => messaging.isInTab(item, tab, Date.now())).map(item => item.id);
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
  const { orders, messages } = await staff.getConversation('c1');
  assert.equal(messaging.findCurrentOrder(orders).number, 'ELX-1003');
  assert.equal(messaging.findCurrentOrder(orders.map(order => ({ ...order, status: 'cancelled' }))), undefined);
  assert.deepEqual(messaging.listSharedFiles(messages).map(file => file.attachment.name), ['jewellery-care.pdf', 'pearl-chain.jpg']);
  for (const { id } of await staff.listConversations()) for (const { attachment } of (await staff.getConversation(id)).messages) {
    if (attachment?.kind === 'image') assert.ok(fs.existsSync(path.join(root, 'public', attachment.src)), attachment.src);
  }
  assert.deepEqual([{ text: 'Hi' }, { text: '', attachment: { kind: 'voice', seconds: 3 } }, { text: '', attachment: { kind: 'file', name: 'a.pdf', sizeKb: 1 } }].map(messaging.getMessagePreview), ['Hi', 'Voice note', 'a.pdf']);
  assert.deepEqual([320, 1950].map(messaging.formatFileSize), ['320 KB', '1.9 MB']);
});

const orderRules = load(path.join(root, 'lib/commerce/orders.ts'));

test('orders move one step at a time and can be cancelled only before shipping', () => {
  const allowed = orderRules.orderStatuses.flatMap(from => orderRules.orderStatuses.filter(to => orderRules.canChangeStatus(from, to)).map(to => `${from}>${to}`));
  assert.deepEqual(allowed, ['new>confirmed', 'new>cancelled', 'confirmed>packed', 'confirmed>cancelled', 'packed>shipped', 'packed>cancelled', 'shipped>delivered']);
});

test('mock orders cover every status, with a valid history and matching products', async () => {
  const orders = await staff.listOrders();
  assert.deepEqual(new Set(orders.map(order => order.status)), new Set(orderRules.orderStatuses));
  assert.deepEqual(orders.map(order => order.placedAt), orders.map(order => order.placedAt).sort().reverse());
  const products = new Map((await search({})).map(item => [item.code, item.name]));
  for (const { history, status, placedAt, items, customer, customerId } of orders) {
    assert.equal(customer.id, customerId);
    assert.deepEqual([history[0].status, history[0].at, history[history.length - 1].status], ['new', placedAt, status]);
    history.slice(1).forEach((event, index) => { assert.ok(orderRules.canChangeStatus(history[index].status, event.status)); assert.ok(event.at > history[index].at); });
    for (const item of items) assert.equal(products.get(item.code), item.name);
  }
  assert.equal(await staff.getOrder('missing'), null);
});

test('status changes update a copy of the order and its history', async () => {
  const order = await staff.getOrder('o3');
  const event = { status: 'confirmed', at: '2026-12-30T10:00:00.000Z' };
  const changed = orderRules.applyOrderChanges(order, { o3: [event] });
  assert.deepEqual([changed.status, changed.history.length, changed.history[1]], ['confirmed', 2, event]);
  assert.deepEqual([order.status, order.history.length], ['new', 1]);
  assert.equal(orderRules.applyOrderChanges(order, { o1: [event] }), order);
});

test('order search and status filter work together', async () => {
  const orders = await staff.listOrders();
  const find = (query, status = '') => orderRules.filterOrders(orders, query, status).map(order => order.number);
  assert.equal(find('').length, 6);
  assert.deepEqual(find('elx-1002'), ['ELX-1002']);
  assert.deepEqual(find('asha'), ['ELX-1003', 'ELX-0990']);
  assert.deepEqual(find('+910000000002'), ['ELX-1001', 'ELX-1000']);
  assert.deepEqual(find('petal joseph'), ['ELX-1002']);
  assert.deepEqual(find('joseph', 'cancelled'), ['ELX-0995']);
  assert.deepEqual(find('asha', 'packed'), []);
  assert.equal(orderRules.getOrderTotal(await staff.getOrder('o2')), 4297);
});

test('signed-in staff get the orders, and a failed list becomes an error state', async t => {
  const user = { id: 'u', email: 'a@example.invalid', name: 'A', role: 'admin' };
  assert.equal((await loadStaffPage('orders', 'layout.tsx', user).component({ children: null })).props.orders.length, 6);
  assert.equal((await loadStaffPage('orders', '[id]/page.tsx', user).component({ params: { id: 'o1' } })).props.order.number, 'ELX-1001');
  await assert.rejects(loadStaffPage('orders', '[id]/page.tsx', user).component({ params: { id: 'nope' } }), /notFound/);
  t.mock.method(console, 'error', () => {});
  const failed = await loadStaffPage('orders', 'layout.tsx', user, { listOrders: async () => { throw new Error('offline'); } }).component({ children: null });
  assert.equal(failed.props.orders, null);
});

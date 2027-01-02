const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const { test, beforeEach, afterEach } = require('node:test');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
function load(relativePath, mocks = {}) {
  const filename = path.join(root, relativePath);
  const loaded = new Module(filename, module);
  const originalRequire = Module.createRequire(filename);
  loaded.require = specifier => {
    if (Object.hasOwn(mocks, specifier)) return mocks[specifier];
    if (specifier === 'server-only') return {};
    if (specifier.startsWith('@/')) return load(`${specifier.slice(2)}.ts`, mocks);
    return specifier.startsWith('.') ? load(path.relative(root, path.resolve(path.dirname(filename), `${specifier}.ts`)), mocks) : originalRequire(specifier);
  };
  loaded._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
  return loaded.exports;
}

const PHONE = '919800000001';
const user = { id: 'staff-1', name: 'Staff', email: 'staff@example.invalid', role: 'admin' };
const SELLER = '11111111-2222-4333-8444-555555555555';
let rows, down, currentUser, logs, beforeUpdate, unitsLeft;

/** A small in-memory stand-in for the Supabase client. The real table rules are tested in whatsapp-inbox-db.test.cjs and order-stock-db.test.cjs. */
function from(name) {
  const filters = [];
  let action = 'read', values, single = false, countOnly = false, newestFirst = false;
  const run = () => {
    if (down) return { data: null, count: null, error: { code: '42P01', message: PHONE } };
    if (action === 'insert') {
      if (rows.shop_orders.some(row => row.message_id === values.message_id && row.status !== 'cancelled')) return { data: null, error: { code: '23505' } };
      const short = values.items.filter(item => item.quantity > unitsLeft).map(({ code }) => ({ code, left: unitsLeft }));
      if (short.length) return { data: null, error: { code: 'EX001', details: JSON.stringify(short) } };
      const row = { id: randomUUID(), number: 1001 + rows.shop_orders.length, status: 'new', courier: null, tracking_id: null, opened_at: null, created_at: '2026-12-31T10:00:00Z', ...values };
      rows.shop_orders.push(row);
      return { data: row, error: null };
    }
    if (action === 'update') beforeUpdate?.();
    const found = rows[name].filter(row => filters.every(filter => filter(row)));
    if (action === 'update') found.forEach(row => Object.assign(row, values));
    if (countOnly) return { data: null, count: found.length, error: null };
    if (newestFirst) found.reverse();
    return { data: single ? found[0] ?? null : found, error: null };
  };
  const chain = {
    select: (_columns, options) => { countOnly = Boolean(options?.head); return chain; },
    insert: next => { action = 'insert'; values = next; return chain; },
    update: next => { action = 'update'; values = next; return chain; },
    eq: (key, value) => { filters.push(row => row[key] === value); return chain; },
    neq: (key, value) => { filters.push(row => row[key] !== value); return chain; },
    contains: (key, value) => { const [wanted] = JSON.parse(value); filters.push(row => row[key].some(item => item.retailer && (!wanted.retailer.id || item.retailer.id === wanted.retailer.id))); return chain; },
    range: () => chain,
    is: (key, value) => { filters.push(row => row[key] === value); return chain; },
    order: () => { newestFirst = true; return chain; }, limit: () => chain,
    single: () => { single = true; return chain; }, maybeSingle: () => { single = true; return chain; },
    then: (resolve, reject) => Promise.resolve().then(run).then(resolve, reject),
  };
  return chain;
}
const mocks = { 'next/server': { NextResponse: Response }, '@/lib/auth': { getSupabaseAdmin: () => ({ from }), getCurrentUser: async () => currentUser }, './retailer-data': { getSharedProductForStaff: async (code, id) => code === 'P0000000A' && id === SELLER ? { code, name: 'Solitaire Ring', priceInr: 250, baseInr: 150, retailer: { id, name: 'Test Retailer' } } : null }, './shop-data': { getShopProductByCode: async code => ({ P0000000A: { code, name: 'Solitaire Ring', priceInr: 1299 }, P0000000B: { code, name: 'Bangle', priceInr: 500 } })[code] ?? null } };
const create = load('app/api/orders/route.ts', mocks);
const change = load('app/api/orders/[id]/route.ts', mocks);
const track = load('app/api/shop/track/route.ts', mocks);
const data = load('lib/commerce/order-data.ts', mocks);
const { buildWhatsAppOrderUrl } = load('lib/commerce/whatsapp.ts');

const request = (body, method = 'POST') => new Request('https://example.invalid', { method, body: JSON.stringify(body) });
const answer = async response => [response.status, await response.json()];
const orderText = (...codes) => new URL(buildWhatsAppOrderUrl('919800000000', (codes.length ? codes : ['P0000000A']).map(code => ({ name: 'Product', code, priceInr: 1, quantity: 1 })), { name: 'Fake', phone: PHONE, address: 'Fake street' }, '')).searchParams.get('text');
const message = (extra = {}) => { const row = { id: randomUUID(), conversation_id: randomUUID(), direction: 'in', body: orderText(), ...extra }; rows.wa_messages.push(row); return row.id; };
const line = (extra = {}) => ({ code: 'P0000000A', quantity: 2, priceInr: 1299, ...extra });
const form = (messageId, extra = {}) => ({ messageId, name: 'Fake', phone: '+91 98000 00001', address: 'Fake street', items: [line()], paid: true, ...extra });
const send = body => create.POST(request(body)).then(answer);
const patch = (id, body) => change.PATCH(request(body, 'PATCH'), { params: { id } }).then(answer);
const find = body => track.POST(request(body)).then(answer);
const newOrder = async () => (await send(form(message())))[1].id;
const shipping = { status: 'shipped', courier: 'bluedart', trackingId: 'bd 1234567' };

const originalError = console.error;
beforeEach(() => { rows = { shop_orders: [], wa_messages: [] }; down = false; unitsLeft = Infinity; currentUser = user; logs = []; beforeUpdate = null; console.error = (...args) => logs.push(args.join(' ')); });
afterEach(() => { console.error = originalError; });

test('signed-out visitors cannot create or change orders', async () => {
  const id = await newOrder();
  currentUser = null;
  assert.equal((await send(form(message())))[0], 401);
  assert.equal((await patch(id, { status: 'confirmed' }))[0], 401);
  assert.deepEqual([rows.shop_orders.length, rows.shop_orders[0].status], [1, 'new']);
});

test('staff create one order from a customer message, with the product taken from the shop', async () => {
  const messageId = message();
  const [status, first] = await send(form(messageId, { productName: 'Fake product' }));
  assert.deepEqual([status, first.number], [200, 'ELX-1001']);
  assert.deepEqual(await send(form(messageId)), [200, first], 'pressing twice returns the same order');
  const [row] = rows.shop_orders;
  assert.equal(rows.shop_orders.length, 1);
  assert.deepEqual(row.items, [{ name: 'Solitaire Ring', code: 'P0000000A', priceInr: 1299, quantity: 2 }]);
  assert.deepEqual([row.customer_phone, row.staff_name, row.conversation_id, row.history[0].status], [PHONE, 'Staff', rows.wa_messages[0].conversation_id, 'new']);
  await patch(first.id, { status: 'cancelled' });
  assert.equal((await send(form(messageId)))[1].number, 'ELX-1002', 'a cancelled order can be created again');
});

const sharedText = (id, customer = {}) => new URL(buildWhatsAppOrderUrl('919800000000', [{ name: 'Product', code: 'P0000000A', priceInr: 250, quantity: 2 }], { name: 'Fake', phone: PHONE, address: 'Fake street', ...customer }, 'https://example.invalid', id)).searchParams.get('text');
const { readOrderMessage } = load('lib/commerce/whatsapp.ts');
const { getOrderTotal, sumRetailerSales } = load('lib/commerce/orders.ts');

test('an order from a shared link keeps our share and the retailer share apart', async () => {
  const order = async (priceInr, body = sharedText(SELLER)) => send(form(message({ body }), { items: [line({ priceInr })] }));
  assert.equal((await order(250))[0], 200);
  assert.deepEqual(rows.shop_orders[0].items, [{ name: 'Solitaire Ring', code: 'P0000000A', priceInr: 150, quantity: 2, retailer: { id: SELLER, name: 'Test Retailer', shareInr: 100 } }], 'priceInr, which every staff total uses, is only our share');
  await order(120);
  assert.deepEqual([rows.shop_orders[1].items[0].priceInr, rows.shop_orders[1].items[0].retailer.shareInr], [120, 0], 'a discount below our price is never charged to the retailer');
  await order(1299, orderText());
  assert.equal('retailer' in rows.shop_orders[2].items[0], false);
  assert.equal((await order(250, sharedText(randomUUID())))[0], 404, 'an unknown retailer is not silently dropped');

  const [, second] = await data.listOrders();
  assert.equal(getOrderTotal((await data.listOrders())[2]), 500, 'the customer paid the full price');
  assert.equal(getOrderTotal(second), 240);
  rows.shop_orders[1].status = 'cancelled';
  rows.shop_orders.push({ ...structuredClone(rows.shop_orders[0]), number: 2000 });
  rows.shop_orders[3].items[0].retailer.id = 'someone-else';
  const own = await data.readRetailerSales(SELLER);
  assert.deepEqual(own.map(sale => sale.number), ['ELX-1002', 'ELX-1001'], 'never another retailer’s sales');
  assert.doesNotMatch(JSON.stringify(own), new RegExp(`${PHONE}|Fake`), 'no customer details');
  assert.deepEqual(sumRetailerSales(own), { pieces: 2, companyInr: 300, shareInr: 200 }, 'cancelled orders do not count');
  assert.equal((await data.readRetailerSales()).length, 3);
});

test('the retailer is read only from the link of the product itself', () => {
  assert.equal(readOrderMessage(sharedText(SELLER)).retailerId, SELLER);
  assert.equal('retailerId' in readOrderMessage(orderText()), false);
  assert.equal(readOrderMessage(sharedText(SELLER).replace('/p0000000a', '/p0000000b')).retailerId, undefined, 'another product’s link');
  assert.equal(readOrderMessage(orderText('P0000000A', 'P0000000B') + `\nhttps://example.invalid/s/${SELLER}/p0000000a`).retailerId, undefined, 'a cart has no retailer');
});

test('an order needs a real order message, a payment and complete details', async () => {
  const messageId = message();
  for (const bad of [{ paid: false }, { paid: 'yes' }, { name: ' ' }, { address: '' }, { phone: '123' }, { items: [] }, { items: 'x' }, { items: [null] }, { items: [line(), line()] }, ...[{ quantity: 0 }, { quantity: 1.5 }, { quantity: '2' }, { priceInr: 0 }, { priceInr: -5 }].map(change => ({ items: [line(change)] })), { messageId: 'x' }]) assert.equal((await send(form(messageId, bad)))[0], 400, JSON.stringify(bad));
  for (const wrong of [message({ body: 'Hi' }), message({ direction: 'out' }), message({ body: orderText('P0000000B') }), randomUUID()]) assert.equal((await send(form(wrong)))[0], 404);
  assert.deepEqual(rows.shop_orders, []);
});

test('a cart becomes one order, and staff can only order what the customer asked for', async () => {
  const messageId = message({ body: orderText('P0000000A', 'P0000000B', 'P99999999') });
  const second = line({ code: 'P0000000B', quantity: 1, priceInr: 500 });
  assert.equal((await send(form(messageId, { items: [line(), line({ code: 'P99999999' })] })))[0], 404, 'a product that no longer exists');
  assert.equal((await send(form(message(), { items: [line(), second] })))[0], 404, 'a product the customer did not ask for');
  assert.deepEqual(rows.shop_orders, []);
  assert.equal((await send(form(messageId, { items: [line(), second] })))[0], 200);
  assert.deepEqual(rows.shop_orders[0].items.map(item => [item.name, item.quantity, item.priceInr]), [['Solitaire Ring', 2, 1299], ['Bangle', 1, 500]]);
});

test('an order for more than is left is refused, and staff see which product and how many are left', async () => {
  unitsLeft = 1;
  const [status, { error }] = await send(form(message()));
  assert.deepEqual([status, error], [409, 'Not enough stock. Solitaire Ring: 1 left. Nothing was saved.']);
  assert.deepEqual(rows.shop_orders, []);
});

test('orders move one step at a time,and shipping needs a courier and tracking ID', async () => {
  const id = await newOrder();
  assert.equal((await patch(id, { status: 'packed' }))[0], 409);
  assert.equal((await patch(id, { courier: 'dtdc', trackingId: 'D1234567' }))[0], 409, 'no tracking ID before shipping');
  for (const status of ['confirmed', 'packed']) assert.equal((await patch(id, { status }))[0], 200);
  for (const bad of [{ status: 'shipped' }, { ...shipping, courier: 'other' }, { ...shipping, courier: 'toString' }, { ...shipping, trackingId: '<b>' }, { status: 'unknown' }]) assert.equal((await patch(id, bad))[0], 400);
  assert.equal((await patch(id, shipping))[0], 200);
  assert.equal((await patch(id, { courier: 'dtdc', trackingId: 'D1234567' }))[0], 200, 'a typing mistake can be corrected');
  assert.equal((await patch(id, { status: 'cancelled' }))[0], 409);
  assert.equal((await patch(id, { status: 'delivered' }))[0], 200);
  const order = await data.getOrder(id);
  assert.deepEqual([order.status, order.courier, order.trackingId], ['delivered', 'dtdc', 'D1234567']);
  assert.deepEqual(order.history.map(event => event.status), ['new', 'confirmed', 'packed', 'shipped', 'delivered']);
  assert.equal((await patch(randomUUID(), { status: 'confirmed' }))[0], 404);
});

test('two staff changing an order together cannot overwrite each other', async () => {
  const id = await newOrder();
  beforeUpdate = () => { rows.shop_orders[0].status = 'cancelled'; };
  assert.equal((await patch(id, { status: 'confirmed' }))[0], 409);
  assert.equal(rows.shop_orders[0].history.length, 1);
});

test('the new order count drops when any staff member opens the order', async () => {
  const id = await newOrder();
  await newOrder();
  assert.equal(await data.countNewOrders(), 2);
  assert.equal((await patch(id, { opened: true }))[0], 200);
  assert.equal(await data.countNewOrders(), 1);
  assert.deepEqual([(await data.getOrder(id)).opened, rows.shop_orders[0].status], [true, 'new']);
});

test('customers track an order with its number and phone, and see no private details', async () => {
  const id = await newOrder();
  for (const step of [{ status: 'confirmed' }, { status: 'packed' }, shipping]) await patch(id, step);
  currentUser = null;
  for (const number of ['ELX-1001', 'elx1001', ' 1001 ']) assert.equal((await find({ number, phone: '9800000001' }))[0], 200, number);
  const [, order] = await find({ number: 'ELX-1001', phone: '+91 98000 00001' });
  assert.deepEqual([order.status, order.steps.map(step => step.label), order.courier.name, order.courier.trackingId], ['Shipped', ['New', 'Confirmed', 'Packed', 'Shipped'], 'Blue Dart', 'BD1234567']);
  assert.deepEqual(Object.keys(order).sort(), ['courier', 'number', 'status', 'steps']);
  for (const secret of ['Fake street', PHONE, '1299', 'Staff', id]) assert.ok(!JSON.stringify(order).includes(secret), secret);
  assert.deepEqual(await find({ number: 'ELX-1001', phone: '9800000002' }), await find({ number: 'ELX-9999', phone: '9800000001' }), 'both wrong answers look the same');
  for (const bad of [{}, { number: 'ELX-1001' }, { number: 'ELX-1001', phone: '1' }, { number: '1 or 1=1', phone: PHONE }]) assert.equal((await find(bad))[0], 400);
});

test('database problems give a clear answer, and customer details are never logged', async () => {
  const messageId = message();
  down = true;
  assert.equal((await send(form(messageId)))[0], 503);
  assert.equal((await patch(randomUUID(), { status: 'confirmed' }))[0], 503);
  assert.equal((await find({ number: '1001', phone: PHONE }))[0], 503);
  assert.equal(logs.length, 3);
  assert.ok(logs.every(line => !line.includes(PHONE)));
});

test('five wrong guesses start a wait, for one connection and for one order number', async t => {
  let now = Date.now() + 3_600_000; // past any wait started by the tests above
  t.mock.method(Date, 'now', () => now);
  const from = (address, body) => track.POST(new Request('https://example.invalid', { method: 'POST', body: JSON.stringify(body), headers: address ? { 'x-real-ip': address } : {} }));
  await newOrder();
  const right = { number: '1001', phone: PHONE };
  for (let i = 0; i < 8; i += 1) assert.equal((await from('10.0.0.9', right)).status, 200, 'the right details are never counted');

  const guesses = await Promise.all(Array.from({ length: 9 }, (_, i) => from('10.0.0.1', { number: String(2000 + i), phone: PHONE })));
  assert.deepEqual(guesses.map(item => item.status), [404, 404, 404, 404, 404, 429, 429, 429, 429], 'tries sent at the same time count too');
  assert.equal(guesses[8].headers.get('retry-after'), '900');
  assert.equal((await from('10.0.0.1', right)).status, 429);
  assert.equal((await from('10.0.0.2', right)).status, 200, 'other visitors are not affected');

  for (let i = 0; i < 5; i += 1) assert.equal((await from(`10.0.1.${i}`, { number: '1001', phone: `980000010${i}` })).status, 404);
  assert.equal((await from('10.0.0.3', right)).status, 429, 'one order cannot be guessed from many connections');
  now += 15 * 60 * 1000 + 1;
  assert.equal((await from('10.0.0.1', right)).status, 200);
});

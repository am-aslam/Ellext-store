// Tests 005_order_stock.sql. Set STOCK_TEST_DB_URL to a throwaway local Postgres that already has every migration; it empties the orders and products there.
const assert = require('node:assert/strict');
const { test, before, after, beforeEach } = require('node:test');
const { Pool } = require('pg');

const url = process.env.STOCK_TEST_DB_URL;
if (!url) test('order stock tests', { skip: 'STOCK_TEST_DB_URL is not set' }, () => {});
else {
  if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('These tests delete data, so they only run on a local database.');
  const pool = new Pool({ connectionString: url, max: 12 });
  const PRODUCTS = 'ellextstore:v1:currency-rows', SALES = 'ellextstore:v1:selling-entries';
  const id = n => `0000000${n}-1111-4111-8111-111111111111`, code = n => `P0000000${n}`;
  const as = async (role, sql, params = []) => {
    const client = await pool.connect();
    try { await client.query(`SET ROLE ${role}`); return (await client.query(sql, params)).rows; }
    finally { await client.query('RESET ROLE'); client.release(); }
  };
  const server = (sql, params) => as('service_role', sql, params);
  const put = (key, rows) => server('UPDATE public.dashboard_shared_state SET payload = $2 WHERE storage_key = $1 RETURNING 1', [key, JSON.stringify(rows)]);
  const product = (n, productCount, extra = {}) => ({ id: id(n), productCount, active: true, ...extra });
  const sale = (n, soldCount, retailerSoldCount) => ({ sourceId: id(n), soldCount, ...(retailerSoldCount !== undefined && { retailerSoldCount }) });
  const order = (lines, extra = {}) => {
    const row = { message_id: null, customer_name: 'Fake', customer_phone: '919800000001', customer_address: 'Fake street', items: JSON.stringify(lines.map(([n, quantity, priceInr = 100]) => ({ name: 'Fake', code: code(n), quantity, priceInr }))), history: '[{}]', staff_id: 's', staff_name: 'Staff', ...extra };
    const keys = Object.keys(row);
    return server(`INSERT INTO public.shop_orders (${keys}) VALUES (${keys.map((_, index) => `$${index + 1}`)}) RETURNING id, number`, Object.values(row));
  };
  const left = async n => Number((await server('SELECT units_left FROM public.shop_stock() WHERE code = $1', [code(n)]))[0]?.units_left);
  const online = async () => (await server('SELECT public.shop_online_sales() AS lines'))[0].lines;
  const outcomes = async work => (await Promise.allSettled(work)).map(result => result.status === 'fulfilled' ? 'saved' : result.reason.code).sort();

  before(() => pool.query('SELECT public.shop_online_sales()'));
  beforeEach(async () => {
    await pool.query('TRUNCATE public.shop_orders, public.wa_customers CASCADE');
    await pool.query('DELETE FROM public.dashboard_shared_state');
    await server('INSERT INTO public.dashboard_shared_state (storage_key, payload) VALUES ($1, $2)', [PRODUCTS, JSON.stringify([product(1, 5), product(2, 1)])]);
    await server('INSERT INTO public.dashboard_shared_state (storage_key, payload) VALUES ($1, $2)', [SALES, '[]']);
  });
  after(() => pool.end());

  test('an order is a sale at its own price, and cancelling returns the stock', async () => {
    const [{ id: first }] = await order([[1, 2, 249.5], [2, 1, 80]]);
    await order([[1, 1, 300]]);
    assert.deepEqual((await online()).map(line => [line.code, line.sold, line.amountInr]), [[code(1), 3, 799], [code(2), 1, 80]]);
    assert.deepEqual([await left(1), await left(2)], [2, 0]);
    await server("UPDATE public.shop_orders SET status = 'cancelled' WHERE id = $1", [first]);
    assert.deepEqual((await online()).map(line => [line.code, line.sold, line.amountInr]), [[code(1), 1, 300]]);
    assert.deepEqual([await left(1), await left(2)], [4, 1]);
  });

  test('an order counts in the month it was created in India', async () => {
    await order([[1, 1]], { created_at: '2026-12-31T18:29:00Z' });
    await order([[1, 1]], { created_at: '2026-12-31T18:31:00Z' });
    assert.deepEqual((await online()).map(line => line.month), ['2026-12', '2027-01']);
  });

  test('an order cannot take more than is left after manual and retailer sales', async () => {
    await put(SALES, [sale(1, 2, 2)]);
    await assert.rejects(order([[1, 2], [2, 1]]), error => {
      assert.equal(error.code, 'EX001');
      assert.deepEqual(JSON.parse(error.detail), [{ code: code(1), left: 1 }]);
      return true;
    });
    await assert.rejects(order([[1, 1], [1, 1]]), { code: 'EX001' }, 'the same product on two lines is added up');
    await assert.rejects(order([[9, 1]]), { code: 'EX001' }, 'an unknown product');
    await assert.rejects(order([], { items: '[{"code":"P00000001"}]' }), { code: 'EX001' }, 'a line without a quantity');
    assert.deepEqual(await online(), []);
    await order([[1, 1], [2, 1]]);
  });

  test('ten orders for the last item at the same moment: one is saved', async () => {
    assert.deepEqual(await outcomes(Array.from({ length: 10 }, () => order([[2, 1]]))), [...Array(9).fill('EX001'), 'saved']);
    assert.equal(await left(2), 0);
  });

  test('an order and a manual sale of the last item at the same moment: one is saved', async () => {
    for (let round = 0; round < 15; round += 1) {
      await pool.query('TRUNCATE public.shop_orders');
      await put(SALES, []);
      assert.deepEqual(await outcomes([order([[2, 1]]), put(SALES, [sale(2, 1)])]), ['EX001', 'saved']);
      assert.equal(await left(2), 0);
    }
  });

  test('an order and a lower product count at the same moment: one is saved', async () => {
    for (let round = 0; round < 15; round += 1) {
      await pool.query('TRUNCATE public.shop_orders');
      await put(PRODUCTS, [product(1, 5), product(2, 1)]);
      assert.deepEqual(await outcomes([order([[2, 1]]), put(PRODUCTS, [product(1, 5), product(2, 0)])]), ['EX001', 'saved']);
    }
  });

  test('a retailer sale and a lower product count at the same moment: one is saved', async () => {
    for (let round = 0; round < 15; round += 1) {
      await put(SALES, []);
      await put(PRODUCTS, [product(1, 5), product(2, 1)]);
      assert.deepEqual(await outcomes([put(SALES, [sale(2, 0, 1)]), put(PRODUCTS, [product(1, 5), product(2, 0)])]), ['EX001', 'saved']);
    }
  });

  test('pressing Create order twice for the last item gives the duplicate answer, not "out of stock"', async () => {
    await server('SELECT public.wa_save_webhook($1::jsonb, $2::jsonb)', [JSON.stringify([{ wa_message_id: 'wamid.stock', wa_user_id: 'IN.1', phone: '15555550123', name: 'Fake', type: 'text', body: 'Hi', sent_at: new Date().toISOString() }]), '[]']);
    const [{ id: message_id }] = await server('SELECT id FROM public.wa_messages');
    assert.deepEqual(await outcomes(Array.from({ length: 4 }, () => order([[2, 1]], { message_id }))), ['23505', '23505', '23505', 'saved']);
  });

  test('products with sales cannot be deleted, but can be archived; unsold ones can go', async () => {
    await order([[1, 1]]);
    await assert.rejects(put(PRODUCTS, [product(2, 1)]), { code: 'EX003' });
    await put(PRODUCTS, [product(1, 5, { active: false }), product(2, 1)]);
    await put(PRODUCTS, [product(1, 5, { active: false })]);
    await put(SALES, [sale(1, 1)]);
    await server("UPDATE public.shop_orders SET status = 'cancelled'");
    await assert.rejects(put(PRODUCTS, []), { code: 'EX003' }, 'a manual sale is enough');
    await put(SALES, [sale(1, 0)]);
    await put(PRODUCTS, []);
  });

  test('a product that is already oversold can be corrected but not made worse', async () => {
    await pool.query('ALTER TABLE public.dashboard_shared_state DISABLE TRIGGER dashboard_shared_state_stock');
    await put(SALES, [sale(2, 4), { sourceId: 'deleted-product', soldCount: 60 }]);
    await pool.query('ALTER TABLE public.dashboard_shared_state ENABLE TRIGGER dashboard_shared_state_stock');
    await put(PRODUCTS, [product(1, 5), product(2, 1, { description: 'Renamed' })]);
    await put(SALES, [sale(2, 3), { sourceId: 'deleted-product', soldCount: 60 }]);
    await assert.rejects(put(SALES, [sale(2, 5)]), { code: 'EX001', detail: '4' });
    await put(SALES, [sale(2, 3), sale(1, 2)]);
  });

  test('an order cannot change its products or be reopened; its status can move', async () => {
    const [{ id: row }] = await order([[1, 1]]);
    await server("UPDATE public.shop_orders SET status = 'confirmed' WHERE id = $1", [row]);
    await assert.rejects(server("UPDATE public.shop_orders SET items = '[{}]' WHERE id = $1", [row]), { code: 'EX002' });
    await server("UPDATE public.shop_orders SET status = 'cancelled' WHERE id = $1", [row]);
    await assert.rejects(server("UPDATE public.shop_orders SET status = 'new' WHERE id = $1", [row]), { code: 'EX002' });
  });

  test('the public roles cannot call the functions', async () => {
    for (const role of ['anon', 'authenticated']) for (const call of ['public.shop_online_sales()', 'public.shop_stock()']) await assert.rejects(as(role, `SELECT * FROM ${call}`), { code: '42501' }, `${role} ${call}`);
  });
}

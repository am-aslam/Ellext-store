// Tests 006_retailer_shops.sql. Set SHOP_TEST_DB_URL to a throwaway local Postgres that already has the file; it empties the table there.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test, before, after } = require('node:test');
const { Pool } = require('pg');

const url = process.env.SHOP_TEST_DB_URL;
if (!url) test('retailer shop table tests', { skip: 'SHOP_TEST_DB_URL is not set' }, () => {});
else {
  if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('These tests delete data, so they only run on a local database.');
  const pool = new Pool({ connectionString: url, max: 2 });
  const as = async (role, sql, params = []) => {
    const client = await pool.connect();
    try { await client.query(`SET ROLE ${role}`); return (await client.query(sql, params)).rows; }
    finally { await client.query('RESET ROLE'); client.release(); }
  };
  const id = randomUUID(), PNG = 'data:image/png;base64,AAAA';
  const save = row => { const keys = Object.keys(row); return as('service_role', `INSERT INTO public.retailer_shops (${keys}) VALUES (${keys.map((_, index) => `$${index + 1}`)}) ON CONFLICT (retailer_id) DO UPDATE SET (${keys}, updated_at) = ROW(${keys.map(key => `EXCLUDED.${key}`)}, now()) RETURNING *`, Object.values(row)); };
  const good = { retailer_id: id, name: 'Shop', color: '#112233' };
  before(async () => { await pool.query('TRUNCATE public.retailer_shops'); await pool.query('INSERT INTO auth.users (id) VALUES ($1)', [id]); });
  after(() => pool.end());

  test('the server saves a shop, and a new photo gets a new address', async () => {
    const [first] = await save({ ...good, logo: PNG });
    assert.match(first.logo_version, /^[a-f0-9]{32}$/);
    assert.equal(first.cover_version, null);
    const [kept] = await save({ ...good, name: 'New name' });
    assert.deepEqual([kept.name, kept.logo_version], ['New name', first.logo_version], 'a photo left out is kept');
    assert.notEqual((await save({ ...good, logo: `${PNG}BBBB` }))[0].logo_version, first.logo_version);
  });
  test('wrong names, colours and files are refused', async () => {
    for (const bad of [{ name: '' }, { name: 'x'.repeat(61) }, { about: 'x'.repeat(201) }, { color: 'red' }, { color: '#112233;x' }, { logo: 'data:image/svg+xml;base64,AAAA' }, { cover: 'https://example.invalid' }, { logo: PNG + 'A'.repeat(400_000) }]) {
      await assert.rejects(save({ ...good, ...bad }), { code: '23514' }, JSON.stringify(bad).slice(0, 60));
    }
    await assert.rejects(save({ ...good, retailer_id: randomUUID() }), { code: '23503' }, 'no account');
  });
  test('browsers cannot reach the table, and deleting the account deletes its shop', async () => {
    for (const role of ['anon', 'authenticated']) await assert.rejects(as(role, 'SELECT * FROM public.retailer_shops'), { code: '42501' });
    assert.equal((await pool.query("SELECT relrowsecurity FROM pg_class WHERE oid = 'public.retailer_shops'::regclass")).rows[0].relrowsecurity, true);
    await pool.query('DELETE FROM auth.users WHERE id = $1', [id]);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM public.retailer_shops')).rows[0].n, 0);
  });
}

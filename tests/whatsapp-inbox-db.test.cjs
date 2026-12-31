// Tests 002_whatsapp_inbox.sql, 003_inbox_pings.sql and 004_shop_orders.sql. Set INBOX_TEST_DB_URL to the database of a throwaway local
// Supabase that has Realtime running (`supabase start`); it drops the wa_ and shop_orders tables there.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { test, before, after, beforeEach } = require('node:test');
const { Pool } = require('pg');

const url = process.env.INBOX_TEST_DB_URL;
if (!url) test('inbox database tests', { skip: 'INBOX_TEST_DB_URL is not set' }, () => {});
else {
  if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('These tests drop tables, so they only run on a local database.');
  const pool = new Pool({ connectionString: url });
  const migration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/002_whatsapp_inbox.sql'), 'utf8');
  const pingMigration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/003_inbox_pings.sql'), 'utf8');
  const orderMigration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/004_shop_orders.sql'), 'utf8');
  const tables = ['shop_orders', 'wa_customers', 'wa_conversations', 'wa_messages'];
  const HOUR = 3_600_000;
  const ago = ms => new Date(Date.now() - ms).toISOString();
  // Every call runs as the server's role, not as the database owner.
  const as = async (role, sql, params = []) => {
    const client = await pool.connect();
    try { await client.query(`SET ROLE ${role}`); return (await client.query(sql, params)).rows; }
    finally { await client.query('RESET ROLE'); client.release(); }
  };
  const server = (sql, params) => as('service_role', sql, params);
  const incoming = (extra = {}) => ({ wa_message_id: `wamid.${randomUUID()}`, wa_user_id: 'IN.1', phone: '15555550123', name: 'Fake', type: 'text', body: 'Hi', sent_at: ago(1000), ...extra });
  const save = async (messages, statuses = []) => (await server('SELECT public.wa_save_webhook($1::jsonb, $2::jsonb) AS saved', [JSON.stringify(messages), JSON.stringify(statuses)]))[0].saved;
  const list = () => server('SELECT * FROM public.wa_list_conversations()');
  const start = async (conversation, id = randomUUID(), body = 'Reply') => ({ id, ...(await server('SELECT * FROM public.wa_start_reply($1, $2, $3, $4, $5)', [conversation, id, body, 'staff-1', 'Staff']))[0] });
  const finish = (id, status, waId = null, code = null) => server('SELECT public.wa_finish_reply($1, $2, $3, $4)', [id, status, waId, code]);
  const message = async id => (await server('SELECT * FROM public.wa_messages WHERE id = $1', [id]))[0];
  const status = (waId, value, messageId = null) => save([], [{ wa_message_id: waId, message_id: messageId, status: value, error_code: null }]);

  before(async () => {
    await pool.query('DROP TABLE IF EXISTS public.shop_orders, public.wa_messages, public.wa_conversations, public.wa_customers CASCADE');
    const old = await pool.query("SELECT oid::regprocedure AS name FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'wa\\_%'");
    for (const { name } of old.rows) await pool.query(`DROP FUNCTION ${name}`);
    await pool.query(migration);
    await pool.query('DROP POLICY IF EXISTS "Staff can listen to inbox pings" ON realtime.messages');
    await pool.query(pingMigration);
    await pool.query(orderMigration);
  });
  beforeEach(() => pool.query('TRUNCATE public.wa_customers, public.shop_orders CASCADE'));
  after(() => pool.end());

  test('the public roles cannot read, change or call anything', async () => {
    await save([incoming()]);
    const { rows } = await pool.query("SELECT relname, relrowsecurity FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname = ANY($1)", [tables]);
    assert.equal(rows.length, 4);
    assert.ok(rows.every(row => row.relrowsecurity));
    assert.equal((await pool.query('SELECT 1 FROM pg_policies WHERE tablename = ANY($1)', [tables])).rows.length, 0);
    const functions = (await pool.query("SELECT oid, proname FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'wa\\_%'")).rows;
    assert.equal(functions.length, 6);
    for (const role of ['anon', 'authenticated']) {
      for (const table of tables) for (const sql of [`SELECT * FROM public.${table}`, `DELETE FROM public.${table}`, `INSERT INTO public.${table} DEFAULT VALUES`]) await assert.rejects(as(role, sql), { code: '42501' }, `${role}: ${sql}`);
      for (const { oid, proname } of functions) assert.equal((await pool.query('SELECT has_function_privilege($1, $2::oid, $3) AS ok', [role, oid, 'EXECUTE'])).rows[0].ok, false, `${role} ${proname}`);
      await assert.rejects(as(role, 'SELECT * FROM public.wa_list_conversations()'), { code: '42501' });
    }
  });

  test('row-level security still blocks the public if a grant is added by mistake', async () => {
    await save([incoming()]);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('GRANT SELECT ON public.wa_messages TO anon');
      await client.query('SET LOCAL ROLE anon');
      assert.equal((await client.query('SELECT * FROM public.wa_messages')).rows.length, 0);
    } finally { await client.query('ROLLBACK'); client.release(); }
  });

  test('a repeated message is saved and counted once, even when deliveries overlap', async () => {
    const first = incoming();
    const saved = await Promise.all(Array.from({ length: 6 }, () => save([first])));
    assert.equal(saved.flat().length, 1);
    assert.deepEqual(await save([first, first]), []);
    const [chat] = await list();
    assert.equal(chat.unread, 1);
  });

  test('overlapping first messages create one customer', async () => {
    await Promise.all(Array.from({ length: 6 }, () => save([incoming()])));
    const chats = await list();
    assert.equal(chats.length, 1);
    assert.equal(chats[0].unread, 6);
  });

  test('one bad message in a call saves nothing, so Meta can send the whole call again', async () => {
    await assert.rejects(save([incoming(), incoming({ phone: 'not a phone' })]));
    assert.deepEqual(await list(), []);
  });

  test('customers are matched by WhatsApp ID first, and a hidden phone is allowed', async () => {
    await save([incoming({ wa_user_id: null, sent_at: ago(4000) })]);
    await save([incoming({ sent_at: ago(3000) })]);
    await save([incoming({ phone: null, name: 'New name', sent_at: ago(2000) })]);
    let chats = await list();
    assert.equal(chats.length, 1, 'the phone-only customer is linked to the WhatsApp ID');
    assert.deepEqual([chats[0].phone, chats[0].name, chats[0].unread], [null, 'New name', 3]);
    await save([incoming({ sent_at: ago(500) })]);
    assert.equal((await list())[0].phone, '15555550123', 'the phone returns when Meta sends it again');
    await save([incoming({ wa_user_id: 'IN.2', phone: null })]);
    await save([incoming({ wa_user_id: 'IN.3' })]);
    chats = await list();
    assert.equal(chats.length, 3, 'a phone number with a new owner is a new customer');
  });

  test('a message delivered late does not reopen the window or bring back old details', async () => {
    await save([incoming({ sent_at: ago(HOUR), name: 'Current' })]);
    const [before] = await list();
    await save([incoming({ sent_at: ago(30 * HOUR), name: 'Old', phone: '15555550999' })]);
    const [chat] = await list();
    assert.deepEqual([chat.name, chat.phone, chat.last_customer_message_at], ['Current', '15555550123', before.last_customer_message_at]);
    assert.equal(chat.unread, 2);
  });

  test('replies stop exactly when the 24 hours end, by the database clock', async () => {
    await save([incoming({ sent_at: ago(24 * HOUR - 5000) })]);
    const [{ id }] = await list();
    assert.equal((await start(id)).outcome, 'ready');
    await pool.query("UPDATE public.wa_conversations SET last_customer_message_at = clock_timestamp() - interval '24 hours'");
    const late = await start(id);
    assert.equal(late.outcome, 'window_closed');
    assert.equal(await message(late.id), undefined, 'a refused reply is not saved');
    await save([incoming({ sent_at: new Date(Date.now() + 48 * HOUR).toISOString() })]);
    const [chat] = await list();
    assert.ok(Date.parse(chat.last_customer_message_at) <= Date.now() + 5000, 'a time in the future cannot extend the window');
    assert.equal((await start(randomUUID())).outcome, 'not_found');
  });

  test('the same reply sent several times at once is allowed once', async () => {
    await save([incoming()]);
    const [{ id }] = await list();
    const reply = randomUUID();
    const outcomes = (await Promise.all(Array.from({ length: 5 }, () => start(id, reply)))).map(row => row.outcome).sort();
    assert.deepEqual(outcomes, ['duplicate', 'duplicate', 'duplicate', 'duplicate', 'ready']);
  });

  test('delivery updates only move forward', async () => {
    await save([incoming()]);
    const [{ id }] = await list();
    const reply = await start(id);
    await finish(reply.id, 'sent', 'wamid.reply');
    await status('wamid.reply', 'read');
    await status('wamid.reply', 'delivered');
    await status('wamid.reply', 'failed');
    assert.equal((await message(reply.id)).status, 'read');
    await status('wamid.unknown', 'read');
    assert.equal((await list())[0].unread, 1, 'updates never count as messages');
  });

  test('an update that arrives before the send call answers is kept', async () => {
    await save([incoming()]);
    const [{ id }] = await list();
    const early = await start(id);
    await status('wamid.early', 'delivered', early.id);
    await finish(early.id, 'unconfirmed');
    const row = await message(early.id);
    assert.deepEqual([row.status, row.wa_message_id], ['delivered', 'wamid.early']);
    const failed = await start(id);
    await finish(failed.id, 'failed', null, 131047);
    assert.deepEqual([(await message(failed.id)).status, (await message(failed.id)).error_code], ['failed', 131047]);
  });

  test('each real change sends one empty private ping, and repeats send none', async () => {
    const pings = async () => (await pool.query("SELECT payload - 'id' AS payload, event, topic, private FROM realtime.messages WHERE topic = 'staff-inbox'")).rows;
    const count = async action => { const before = (await pings()).length; await action(); return (await pings()).length - before; };
    const first = incoming();
    assert.equal(await count(() => save([first])), 1);
    assert.equal(await count(() => save([first])), 0);
    const [{ id }] = await list();
    let reply;
    assert.equal(await count(async () => { reply = await start(id); }), 1);
    assert.equal(await count(() => finish(reply.id, 'sent', 'wamid.ping')), 1);
    assert.equal(await count(() => status('wamid.ping', 'delivered')), 1);
    assert.equal(await count(() => status('wamid.ping', 'delivered')), 0);
    const [{ id: seen }] = await server("SELECT id FROM public.wa_messages WHERE direction = 'in'");
    assert.equal(await count(() => server('SELECT public.wa_mark_read($1, $2)', [id, seen])), 1);
    assert.equal(await count(() => server('SELECT public.wa_mark_read($1, $2)', [id, seen])), 0);
    for (const ping of await pings()) assert.deepEqual(ping, { payload: {}, event: 'changed', topic: 'staff-inbox', private: true });
  });

  test('only staff may listen to pings, on that channel only, and no browser may send them', async () => {
    await save([incoming()]);
    const seenBy = async (role, claims, topic = 'staff-inbox', sql = 'SELECT 1 FROM realtime.messages LIMIT 1') => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query("SELECT set_config('request.jwt.claims', $1, true), set_config('realtime.topic', $2, true)", [JSON.stringify(claims), topic]);
        await client.query(`SET LOCAL ROLE ${role}`);
        return (await client.query(sql)).rowCount;
      } finally { await client.query('ROLLBACK'); client.release(); }
    };
    const claims = role => ({ role: 'authenticated', app_metadata: role ? { role } : {} });
    for (const role of ['admin', 'super_admin']) assert.equal(await seenBy('authenticated', claims(role)), 1, role);
    assert.equal(await seenBy('authenticated', claims(null)), 0);
    assert.equal(await seenBy('authenticated', { ...claims(null), user_metadata: { role: 'admin' } }), 0, 'users can edit their own user_metadata');
    assert.equal(await seenBy('authenticated', claims('admin'), 'other'), 0);
    assert.equal(await seenBy('anon', claims('admin')), 0);
    await assert.rejects(seenBy('authenticated', claims('admin'), 'staff-inbox', "INSERT INTO realtime.messages (topic, extension, event, payload, private) VALUES ('staff-inbox', 'broadcast', 'changed', '{}', true)"), { code: '42501' });
  });

  const createOrder = async (extra = {}) => {
    const row = { message_id: null, conversation_id: null, customer_name: 'Fake', customer_phone: '919800000001', customer_address: 'Fake street', items: '[{}]', history: '[{}]', staff_id: 's', staff_name: 'Staff', ...extra };
    const keys = Object.keys(row);
    return (await server(`INSERT INTO public.shop_orders (${keys}) VALUES (${keys.map((_, index) => `$${index + 1}`)}) RETURNING *`, Object.values(row)))[0];
  };

  test('one message makes one order, unless the first was cancelled', async () => {
    await save([incoming()]);
    const [{ id: message_id, conversation_id }] = await server('SELECT id, conversation_id FROM public.wa_messages');
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => createOrder({ message_id, conversation_id })));
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    assert.ok(results.every(result => result.status === 'fulfilled' || result.reason.code === '23505'));
    await server("UPDATE public.shop_orders SET status = 'cancelled'");
    const second = await createOrder({ message_id, conversation_id });
    assert.ok(Number(second.number) > 1000);
    assert.deepEqual([second.status, second.opened_at], ['new', null]);
    await pool.query('DELETE FROM public.wa_customers');
    assert.equal((await server('SELECT 1 FROM public.shop_orders WHERE message_id IS NULL')).length, 2, 'orders stay when a chat is removed');
  });

  test('orders cannot ship without tracking, be deleted by the server, or hold bad details', async () => {
    const { id } = await createOrder();
    const change = sql => server(`UPDATE public.shop_orders SET ${sql} WHERE id = $1`, [id]);
    await assert.rejects(change("status = 'shipped'"), { code: '23514' });
    await assert.rejects(change("courier = 'other'"), { code: '23514' });
    await assert.rejects(change("tracking_id = '<b>'"), { code: '23514' });
    await change("status = 'shipped', courier = 'dtdc', tracking_id = 'D12345678'");
    await assert.rejects(server('DELETE FROM public.shop_orders'), { code: '42501' });
    for (const bad of [{ customer_phone: '12' }, { items: '[]' }, { customer_name: '' }]) await assert.rejects(createOrder(bad), { code: '23514' });
    const { rows } = await pool.query("SELECT count(*)::int AS pings FROM realtime.messages WHERE topic = 'staff-inbox'");
    assert.ok(rows[0].pings >= 2, 'creating and changing an order sends a ping');
  });

  test('marking a chat read leaves newer messages unread', async () => {
    await save([incoming()]);
    const [{ id }] = await list();
    const [{ id: seen }] = await server("SELECT id FROM public.wa_messages WHERE direction = 'in'");
    await save([incoming()]);
    await server('SELECT public.wa_mark_read($1, $2)', [id, seen]);
    assert.equal((await list())[0].unread, 1);
    await server('SELECT public.wa_mark_read($1, $2)', [randomUUID(), seen]);
  });
}

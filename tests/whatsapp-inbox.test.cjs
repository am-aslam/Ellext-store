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

const PHONE = '15555550123';
const TEXT = 'Private fake reply';
const user = { id: 'staff-1', name: 'Staff', email: 'staff@example.invalid', role: 'admin' };
const CHAT = randomUUID();
let calls, sent, logs, answers, tables, currentUser, meta;
const query = table => {
  const chain = { then: (resolve, reject) => Promise.resolve(tables[table]).then(resolve, reject) };
  for (const name of ['select', 'eq', 'order', 'limit', 'maybeSingle']) chain[name] = () => chain;
  return chain;
};
const database = {
  rpc: async (name, params) => { calls.push([name, params]); const answer = answers[name]; return typeof answer === 'function' ? answer(params) : answer ?? { data: null, error: null }; },
  from: query,
};
const mocks = { 'next/server': { NextResponse: Response }, '@/lib/auth': { getSupabaseAdmin: () => database, getCurrentUser: async () => currentUser } };
const reply = load('app/api/inbox/reply/route.ts', mocks);
const read = load('app/api/inbox/read/route.ts', mocks);
const staff = load('lib/commerce/staff-data.ts', mocks);
const post = (route, body) => route.POST(new Request('https://example.invalid', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }));
const send = (extra = {}) => post(reply, { conversationId: CHAT, messageId: randomUUID(), text: TEXT, ...extra });
const started = extra => ({ data: [{ outcome: 'ready', phone: PHONE, wa_user_id: 'IN.1', status: 'sending', ...extra }], error: null });
const finished = () => calls.filter(([name]) => name === 'wa_finish_reply').map(([, params]) => [params.p_status, params.p_wa_message_id, params.p_error_code]);

const originalFetch = globalThis.fetch;
const original = { info: console.info, warn: console.warn, error: console.error, log: console.log };
beforeEach(() => {
  process.env.WHATSAPP_ACCESS_TOKEN = 'fake-access-token';
  process.env.WHATSAPP_PHONE_NUMBER_ID = '100200300';
  calls = []; sent = []; logs = []; tables = {}; currentUser = user;
  answers = { wa_start_reply: started() };
  meta = () => Response.json({ messages: [{ id: 'wamid.reply' }] });
  globalThis.fetch = async (url, options) => { sent.push({ url, headers: options.headers, body: JSON.parse(options.body) }); return meta(); };
  for (const level of Object.keys(original)) console[level] = (...args) => logs.push(args.join(' '));
});
afterEach(() => { Object.assign(console, original); globalThis.fetch = originalFetch; });

test('signed-out visitors cannot reply or mark a chat read', async () => {
  currentUser = null;
  assert.equal((await send()).status, 401);
  assert.equal((await post(read, { conversationId: CHAT, messageId: randomUUID() })).status, 401);
  assert.deepEqual([calls, sent], [[], []]);
});

test('bad input is refused before the database or Meta is used', async () => {
  for (const extra of [{ text: '' }, { text: ' \0 ' }, { text: 5 }, { text: 'x'.repeat(4097) }, { conversationId: 'c1' }, { messageId: undefined }]) assert.equal((await send(extra)).status, 400);
  assert.equal((await post(reply, '{broken')).status, 400);
  assert.equal((await post(read, { conversationId: CHAT, messageId: 'x' })).status, 400);
  assert.deepEqual([calls, sent], [[], []]);
});

test('a reply is saved first, then sent, then its result is recorded', async () => {
  const messageId = randomUUID();
  const response = await send({ messageId, text: `  ${TEXT}  ` });
  assert.deepEqual([response.status, await response.json()], [200, { status: 'sent' }]);
  assert.deepEqual(calls[0], ['wa_start_reply', { p_conversation_id: CHAT, p_message_id: messageId, p_body: TEXT, p_staff_id: 'staff-1', p_staff_name: 'Staff' }]);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, 'https://graph.facebook.com/v27.0/100200300/messages');
  assert.deepEqual(sent[0].body, { messaging_product: 'whatsapp', recipient_type: 'individual', type: 'text', text: { preview_url: false, body: TEXT }, to: `+${PHONE}`, biz_opaque_callback_data: messageId });
  assert.deepEqual(finished(), [['sent', 'wamid.reply', null]]);
  assert.deepEqual(logs, []);
});

test('a customer with a hidden phone is reached by WhatsApp ID', async () => {
  answers.wa_start_reply = started({ phone: null });
  assert.equal((await send()).status, 200);
  assert.equal(sent[0].body.recipient, 'IN.1');
  assert.ok(!('to' in sent[0].body));
});

test('nothing is sent when the 24 hours are over, the chat is gone or the reply is a repeat', async () => {
  for (const [outcome, status] of [['window_closed', 409], ['not_found', 404]]) {
    answers.wa_start_reply = started({ outcome, phone: null, wa_user_id: null, status: null });
    assert.equal((await send()).status, status, outcome);
  }
  answers.wa_start_reply = started({ outcome: 'duplicate', status: 'delivered' });
  const repeat = await send();
  assert.deepEqual([repeat.status, await repeat.json()], [200, { status: 'delivered' }]);
  answers.wa_start_reply = started({ outcome: 'duplicate', status: 'failed' });
  assert.equal((await send()).status, 502);
  assert.deepEqual(sent, []);
});

test('nothing is sent when it cannot be saved, or when replies are not set up', async () => {
  answers.wa_start_reply = { data: null, error: { code: '23514', message: `Failing row contains (${PHONE}, ${TEXT})` } };
  assert.equal((await send()).status, 503);
  delete process.env.WHATSAPP_ACCESS_TOKEN;
  assert.equal((await send()).status, 503);
  assert.deepEqual(sent, []);
  assert.match(logs.join('\n'), /23514/);
  for (const secret of [PHONE, TEXT]) assert.ok(!logs.join('\n').includes(secret));
});

test('a refusal from Meta is "failed", and no clear answer is "unconfirmed"', async () => {
  meta = () => Response.json({ error: { code: 131047, message: `${PHONE} ${TEXT}` } }, { status: 400 });
  const refused = await send();
  assert.equal(refused.status, 502);
  assert.match((await refused.json()).error, /24 hours/);
  for (const answer of [() => { throw new Error(`timeout ${PHONE}`); }, () => new Response('oops', { status: 500 }), () => Response.json({}), () => new Response('not json')]) {
    meta = answer;
    const unclear = await send();
    assert.deepEqual([unclear.status, await unclear.json()], [200, { status: 'unconfirmed' }]);
  }
  assert.equal(sent.length, 5, 'one call each: replies are never repeated automatically');
  assert.deepEqual(finished(), [['failed', null, 131047], ...Array(4).fill(['unconfirmed', null, null])]);
  for (const secret of [PHONE, TEXT, 'fake-access-token']) assert.ok(!logs.join('\n').includes(secret));
});

test('a sent reply still counts as sent when its result cannot be recorded', async () => {
  answers.wa_finish_reply = { data: null, error: { code: '08006', message: 'offline' } };
  assert.equal((await send()).status, 200);
});

test('marking read passes on the last message seen', async () => {
  const messageId = randomUUID();
  assert.equal((await post(read, { conversationId: CHAT, messageId })).status, 200);
  assert.deepEqual(calls, [['wa_mark_read', { p_conversation_id: CHAT, p_message_id: messageId }]]);
});

test('only current Supabase staff get a Realtime token, and it is never logged', async () => {
  const id = randomUUID();
  let account, links, ended, linkError;
  const admin = {
    getUserById: async () => account ? { data: { user: account }, error: null } : { data: { user: null }, error: { status: 404 } },
    generateLink: async input => { links.push(input); return linkError ? { data: null, error: linkError } : { data: { properties: { hashed_token: 'fake-hash' } }, error: null }; },
    signOut: async (token, scope) => { ended.push([token, scope]); return { error: null }; },
  };
  const verifyOtp = async () => ({ data: { user: { id }, session: { access_token: 'fake-realtime-token' } }, error: null });
  const route = load('app/api/inbox/realtime/route.ts', { ...mocks, '@/lib/auth': { getCurrentUser: async () => currentUser, getSupabaseAdmin: () => ({ auth: { admin } }), getSupabase: () => ({ auth: { verifyOtp } }) } });
  const ask = async () => { links = []; ended = []; const response = await route.POST(); return [response.status, (await response.json()).token]; };
  const staffAccount = { id, email: 'staff@example.invalid', app_metadata: { role: 'admin' } };

  currentUser = null; account = staffAccount;
  assert.deepEqual([await ask(), links], [[401, null], []]);
  currentUser = { ...user, id };
  assert.deepEqual(await ask(), [200, 'fake-realtime-token']);
  assert.deepEqual([links, ended], [[{ type: 'magiclink', email: 'staff@example.invalid' }], [['fake-realtime-token', 'local']]]);
  account = null;
  assert.deepEqual([await ask(), links], [[200, null], []], 'an unknown account must never be created');
  account = { ...staffAccount, app_metadata: {} };
  assert.deepEqual([await ask(), links], [[200, null], []], 'a removed role ends access');
  account = staffAccount; linkError = { status: 500, code: 'unexpected', message: 'staff@example.invalid' };
  assert.deepEqual(await ask(), [503, null]);
  assert.equal(logs.length, 1);
  for (const secret of ['staff@example.invalid', 'fake-hash', 'fake-realtime-token']) assert.ok(!logs[0].includes(secret));
});

test('database rows become chats, with safe text for missing details', async () => {
  const at = '2026-12-30T10:21:07.123456+00:00';
  answers.wa_list_conversations = { data: [{ id: CHAT, customer_id: 'k', name: '', phone: PHONE, last_customer_message_at: at, unread: 2, last_direction: 'in', last_type: 'image', last_body: '', last_sent_at: at }], error: null };
  assert.deepEqual(await staff.listConversations(), [{ id: CHAT, unread: 2, customer: { id: 'k', name: `+${PHONE}`, phone: `+${PHONE}` }, lastCustomerMessageAt: '2026-12-30T10:21:07.123Z', lastMessage: { direction: 'in', text: 'Unsupported message (image)', sentAt: '2026-12-30T10:21:07.123Z' } }]);

  const row = extra => ({ id: 'm', direction: 'out', type: 'text', body: 'Hi', sent_at: at, status: 'sent', staff_name: 'Staff', ...extra });
  tables = {
    wa_conversations: { data: { id: CHAT, last_customer_message_at: null, customer: { id: 'k', name: 'A', phone: null } }, error: null },
    wa_messages: { data: [row({ id: 'new', status: 'sending', sent_at: new Date().toISOString() }), row({ id: 'stuck', status: 'sending' }), row({ id: 'first', direction: 'in', status: null, staff_name: null })], error: null },
  };
  const chat = await staff.getConversation(CHAT);
  assert.equal(chat.customer.phone, 'Phone hidden by WhatsApp');
  assert.deepEqual(chat.messages.map(message => [message.id, message.status, message.staffName]), [['first', undefined, undefined], ['stuck', 'unconfirmed', 'Staff'], ['new', 'sending', 'Staff']]);
  assert.equal(await staff.getConversation('not-an-id'), null);
  tables.wa_conversations = { data: null, error: null };
  assert.equal(await staff.getConversation(CHAT), null);
  tables.wa_messages = { data: null, error: { code: '42501', message: PHONE } };
  await assert.rejects(staff.getConversation(CHAT), error => /42501/.test(error.message) && !error.message.includes(PHONE));
});

test('the unread count needs a login and never carries customer details', async () => {
  const at = '2026-12-30T10:21:07.123Z';
  const chat = (id, unread) => ({ id, customer_id: 'k', name: 'Private Name', phone: PHONE, last_customer_message_at: at, unread, last_direction: 'in', last_type: 'text', last_body: 'private words', last_sent_at: at });
  answers.wa_list_conversations = { data: [chat(CHAT, 2), chat('read-chat', 0)], error: null };
  const route = load('app/api/inbox/unread/route.ts', { ...mocks, '@/lib/auth': { getCurrentUser: async () => currentUser }, '@/lib/commerce/staff-data': staff });
  currentUser = null;
  assert.equal((await route.GET()).status, 401);
  currentUser = user;
  const text = await (await route.GET()).text();
  assert.deepEqual(JSON.parse(text).chats, [{ id: CHAT, unread: 2, lastCustomerMessageAt: at }]);
  for (const secret of ['Private Name', PHONE, 'private words']) assert.ok(!text.includes(secret));
  answers.wa_list_conversations = { data: null, error: { code: '42501', message: PHONE } };
  assert.equal((await route.GET()).status, 503);
});

test('a Gateway Admin stays a Gateway Admin from creation to sign-in, and a changed cookie is refused', async () => {
  const names = ['VERCEL', 'NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'ELLEXTSTORE_SESSION_SECRET'];
  const saved = Object.fromEntries(names.map(name => [name, process.env[name]]));
  const account = (id, app_metadata) => ({ id, email: `${id}@example.invalid`, app_metadata, user_metadata: { name: id }, created_at: '2026-12-01T00:00:00Z' });
  const found = { owner: account('owner', { role: 'super_admin' }), plain: account('plain', { role: 'admin' }), removed: account('removed', { gateway: true }), shop: account('shop', { role: 'retailer', name: 'Test Retailer', phone: '910000000000' }) };
  const actor = { id: 'owner', name: 'Owner', role: 'super_admin' };
  const jar = new Map();
  const passwords = {};
  let lookup = id => found[id] ? { data: { user: found[id] }, error: null } : { data: { user: null }, error: { status: 404 } };
  const auth = load('lib/auth.ts', {
    '@supabase/supabase-js': { createClient: () => ({ auth: {
      admin: { listUsers: async () => ({ data: { users: Object.values(found) }, error: null }), createUser: async input => { const id = input.email.split('@')[0]; found[id] = account(id, input.app_metadata); return { data: { user: found[id] }, error: null }; },
        getUserById: async id => lookup(id), updateUserById: async (id, { app_metadata, password }) => { if (password) passwords[id] = password; Object.assign(found[id].app_metadata, app_metadata); return { data: {}, error: null }; } },
      signInWithPassword: async ({ email, password }) => { const id = email.split('@')[0]; return password === (passwords[id] ?? 'x') ? { data: { user: found[id], session: {} }, error: null } : { data: { user: null, session: null }, error: { status: 400, code: 'invalid_credentials', message: 'Invalid login credentials' } }; },
    } }) },
    'better-sqlite3': class { constructor() { throw new Error('must not open a local database'); } },
    'next/headers': { cookies: () => ({ get: name => jar.has(name) ? { value: jar.get(name) } : undefined, set: (name, value) => jar.set(name, value) }) },
  });
  Object.assign(process.env, { VERCEL: '1', NEXT_PUBLIC_SUPABASE_URL: 'https://example.invalid', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'fake', SUPABASE_SERVICE_ROLE_KEY: 'fake', ELLEXTSTORE_SESSION_SECRET: 'fake-secret' });
  try {
    assert.equal((await auth.createAdmin('gate@example.invalid', 'Gate', 'long-password', 'gateway_admin', actor)).role, 'gateway_admin');
    assert.deepEqual(found.gate.app_metadata, { role: 'admin', gateway: true, created_by: 'Owner', created_by_id: 'owner' }, 'an older app version sees an Admin, never a Super Admin');
    assert.deepEqual(Object.fromEntries((await auth.listAccounts()).map(({ id, role }) => [id, role])), { owner: 'super_admin', plain: 'admin', gate: 'gateway_admin', shop: 'retailer' });
    for (const [id, role] of [['owner', 'super_admin'], ['plain', 'admin'], ['gate', 'gateway_admin']]) {
      await auth.signIn(`${id}@example.invalid`, 'x');
      assert.equal((await auth.getCurrentUser()).role, role);
      assert.equal(await auth.getCurrentRetailer(), null, 'staff are not retailers');
    }
    const [version, payload, signature] = jar.get(auth.SESSION_COOKIE).split('.');
    const raised = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url')), role: 'super_admin' })).toString('base64url');
    jar.set(auth.SESSION_COOKIE, [version, raised, signature].join('.'));
    assert.equal(await auth.getCurrentUser(), null);
    await assert.rejects(auth.signIn('removed@example.invalid', 'x'), /does not have dashboard access/);

    const created = await auth.createRetailer('second@example.invalid', 'Second Retailer', '911111111111', 'long-password', actor);
    assert.deepEqual([created.name, created.phone], ['Second Retailer', '911111111111'], 'staff need both to send the sign-in details');
    assert.deepEqual(found.second.app_metadata, { role: 'retailer', name: 'Second Retailer', phone: '911111111111', created_by: 'Owner', created_by_id: 'owner' });
    await auth.signIn('shop@example.invalid', 'x');
    assert.equal(await auth.getCurrentUser(), null, 'a retailer never counts as staff');
    assert.deepEqual(await auth.getCurrentRetailer(), { id: 'shop', email: 'shop@example.invalid', name: 'Test Retailer', phone: '910000000000', amounts: {} });
    await auth.setRetailerAmount('shop', 'P0000000A', 100);
    await auth.setRetailerAmount('shop', 'P0000000B', 50);
    assert.deepEqual((await auth.getCurrentRetailer()).amounts, { P0000000A: 100, P0000000B: 50 });
    for (const id of ['owner', 'missing']) await assert.rejects(auth.setRetailerAmount(id, 'P0000000A', 1), /not found/);
    assert.equal('amounts' in found.owner.app_metadata, false);
    found.shop.user_metadata.name = 'Changed by the account itself';
    assert.equal((await auth.getCurrentRetailer()).name, 'Test Retailer');
    assert.equal(await auth.setRetailerActive('shop', false), true);
    assert.equal(await auth.getCurrentRetailer(), null, 'switched off at once, with the same cookie');
    await assert.rejects(auth.signIn('shop@example.invalid', 'x'), /switched off/);
    assert.equal(await auth.setRetailerActive('shop', true), true);
    assert.equal((await auth.getCurrentRetailer()).id, 'shop');
    for (const id of ['owner', 'plain', 'gate', 'missing']) assert.equal(await auth.setRetailerActive(id, false), false, `${id} is not a retailer`);
    assert.equal('disabled' in found.owner.app_metadata, false);
    const otherDevice = jar.get(auth.SESSION_COOKIE);
    const me = await auth.getCurrentRetailer();
    assert.match(await auth.changeRetailerPassword(me, 'wrong', 'new-password'), /not correct/);
    assert.deepEqual([passwords.shop, jar.get(auth.SESSION_COOKIE)], [undefined, otherDevice], 'a wrong current password changes nothing');
    assert.equal(await auth.changeRetailerPassword(me, 'x', 'new-password'), null);
    assert.deepEqual(await auth.getCurrentRetailer(), me, 'this device stays signed in, and nothing else on the account changed');
    jar.set(auth.SESSION_COOKIE, otherDevice);
    assert.equal(await auth.getCurrentRetailer(), null, 'every other device is signed out');
    await assert.rejects(auth.signIn('shop@example.invalid', 'x'), /Invalid login/);
    await auth.signIn('shop@example.invalid', 'new-password');
    assert.deepEqual(await auth.getCurrentRetailer(), me);
    found.shop.app_metadata.role = 'admin';
    assert.equal(await auth.getCurrentRetailer(), null, 'the saved role decides, not the cookie');
    lookup = () => ({ data: { user: null }, error: { status: 500 } });
    await assert.rejects(auth.getCurrentRetailer(), /could not be checked/);
  } finally { for (const [name, value] of Object.entries(saved)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; } }
});

test('first-time setup works only on the development computer', async () => {
  const saved = { VERCEL: process.env.VERCEL, NODE_ENV: process.env.NODE_ENV, NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY };
  const created = [];
  const admin = { listUsers: async () => ({ data: { users: [] }, error: null }), createUser: async input => { created.push(input.email); return { data: { user: { id: 'new', email: input.email } }, error: null }; } };
  const auth = load('lib/auth.ts', { '@supabase/supabase-js': { createClient: () => ({ auth: { admin } }) }, 'better-sqlite3': class { constructor() { throw new Error('must not open a local database'); } }, 'next/headers': { cookies: () => ({}) } });
  Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: 'https://example.invalid', SUPABASE_SERVICE_ROLE_KEY: 'fake' });
  try {
    for (const env of [{ VERCEL: '1', NODE_ENV: 'development' }, { NODE_ENV: 'production' }]) {
      delete process.env.VERCEL;
      Object.assign(process.env, env);
      await assert.rejects(auth.createFirstSuperAdmin('stranger@example.invalid', 'Stranger', 'long-password'), /turned off/);
    }
    assert.deepEqual(created, []);
    delete process.env.VERCEL;
    process.env.NODE_ENV = 'development';
    assert.equal((await auth.createFirstSuperAdmin('owner@example.invalid', 'Owner', 'long-password')).role, 'super_admin');
  } finally { for (const [name, value] of Object.entries(saved)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; } }
});

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const { test, beforeEach, afterEach } = require('node:test');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
function loadTypeScript(relativePath, mocks = {}) {
  const filename = path.join(root, relativePath);
  const loaded = new Module(filename, module);
  const originalRequire = Module.createRequire(filename);
  loaded.require = specifier => Object.hasOwn(mocks, specifier) ? mocks[specifier] : originalRequire(specifier);
  loaded._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
  return loaded.exports;
}

// Stands in for the database: remembers IDs, so repeats are not new.
let saves, savedIds, saveError;
const saveWebhook = async (messages, statuses) => {
  if (saveError) throw saveError;
  saves.push({ messages, statuses });
  return messages.map(item => item.wa_message_id).filter(id => !savedIds.has(id) && savedIds.add(id));
};
// A plain Response stands in for NextResponse; the handlers use nothing beyond it.
const route = loadTypeScript('app/api/whatsapp/webhook/route.ts', {
  'next/server': { NextResponse: Response },
  '@/lib/whatsapp-webhook': loadTypeScript('lib/whatsapp-webhook.ts'),
  '@/lib/whatsapp-inbox': { saveWebhook },
});

const URL_BASE = 'https://example.invalid/api/whatsapp/webhook';
const TOKEN = 'fake-verify-token';
const SECRET = 'fake-app-secret';
const PHONE = '15555550123';
const NAME = 'Fake Customer';
const TEXT = 'Private fake text ✨';
const MESSAGE_ID = `wamid.${Buffer.from(`xxx${PHONE}yyy`).toString('base64')}`;

const message = (extra = {}) => ({ from: PHONE, id: MESSAGE_ID, timestamp: '1798600000', type: 'text', text: { body: TEXT }, ...extra });
const NUMBER_ID = '100200300';
const payload = value => ({ object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: 'messages', value: { metadata: { phone_number_id: NUMBER_ID }, ...value } }] }] });
const incoming = (...messages) => payload({ contacts: [{ wa_id: PHONE, profile: { name: NAME } }], messages });
const sign = (body, secret = SECRET) => `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`;
const verify = params => route.GET(new Request(`${URL_BASE}?${new URLSearchParams(params)}`));
const post = (body, signature = sign(body)) => route.POST(new Request(URL_BASE, { method: 'POST', body, headers: signature === null ? {} : { 'x-hub-signature-256': signature } }));

let logs;
const original = { info: console.info, warn: console.warn, error: console.error, log: console.log };
beforeEach(() => {
  process.env.WHATSAPP_VERIFY_TOKEN = TOKEN;
  process.env.WHATSAPP_APP_SECRET = SECRET;
  process.env.WHATSAPP_PHONE_NUMBER_ID = NUMBER_ID;
  logs = [];
  saves = [];
  savedIds = new Set();
  saveError = null;
  for (const level of Object.keys(original)) console[level] = (...args) => logs.push(args.join(' '));
});
afterEach(() => { Object.assign(console, original); });

test('GET returns the challenge as plain text for the right token', async () => {
  const response = await verify({ 'hub.mode': 'subscribe', 'hub.verify_token': TOKEN, 'hub.challenge': '12345' });
  assert.equal(response.status, 200);
  assert.equal(await response.text(), '12345');
  assert.match(response.headers.get('content-type'), /^text\/plain/);
});

test('GET refuses a wrong or missing token, mode or challenge', async () => {
  for (const params of [
    { 'hub.mode': 'subscribe', 'hub.verify_token': 'wrong', 'hub.challenge': '12345' },
    { 'hub.mode': 'subscribe', 'hub.challenge': '12345' },
    { 'hub.mode': 'other', 'hub.verify_token': TOKEN, 'hub.challenge': '12345' },
    { 'hub.mode': 'subscribe', 'hub.verify_token': TOKEN },
  ]) {
    const response = await verify(params);
    assert.equal(response.status, 403);
    assert.doesNotMatch(await response.text(), /12345/);
  }
});

test('both methods fail closed when not configured', async () => {
  delete process.env.WHATSAPP_VERIFY_TOKEN;
  process.env.WHATSAPP_APP_SECRET = ' ';
  assert.equal((await verify({ 'hub.mode': 'subscribe', 'hub.verify_token': '', 'hub.challenge': '1' })).status, 503);
  const body = JSON.stringify(incoming(message()));
  assert.equal((await post(body, sign(body, ''))).status, 503);
  process.env.WHATSAPP_APP_SECRET = SECRET;
  delete process.env.WHATSAPP_PHONE_NUMBER_ID;
  assert.equal((await post(body)).status, 503);
  assert.deepEqual([logs, saves], [[], []]);
});

test('POST saves the sender, text and time, and a repeat is logged once', async () => {
  const value = { contacts: [{ user_id: 'IN.9', profile: { name: ` ${NAME}\0 ` } }, { wa_id: PHONE, profile: { name: 'Second' } }], messages: [message({ from: undefined, from_user_id: 'IN.9', text: { body: `a\0b\uD83D ${TEXT}` } }), message({ id: 'wamid.2' })] };
  const body = JSON.stringify(payload(value));
  assert.equal((await post(body)).status, 200);
  assert.deepEqual(saves[0].messages, [
    { wa_message_id: MESSAGE_ID, wa_user_id: 'IN.9', phone: null, name: NAME, type: 'text', body: `ab ${TEXT}`, sent_at: new Date(1798600000 * 1000).toISOString() },
    { wa_message_id: 'wamid.2', wa_user_id: null, phone: PHONE, name: 'Second', type: 'text', body: TEXT, sent_at: new Date(1798600000 * 1000).toISOString() },
  ]);
  assert.equal((await post(body)).status, 200);
  assert.equal(logs.length, 2);
});

test('a failed save returns 500, so Meta sends the message again', async () => {
  saveError = new Error('Inbox database error (08006) in wa_save_webhook.');
  assert.equal((await post(JSON.stringify(incoming(message())))).status, 500);
  assert.equal(logs.length, 1);
  assert.equal(JSON.parse(logs[0]).event, 'whatsapp_save_failed');
  saveError = null;
  assert.equal((await post(JSON.stringify(incoming(message())))).status, 200);
  assert.equal(saves.length, 1);
});

test('events for another number, system notices and messages without a sender are not saved', async () => {
  assert.equal((await post(JSON.stringify(payload({ metadata: { phone_number_id: '999' }, messages: [message()] })))).status, 200);
  assert.equal((await post(JSON.stringify(incoming(message({ type: 'system' }), message({ from: 'not a phone' }))))).status, 200);
  assert.deepEqual(saves, []);
  assert.deepEqual(logs.map(line => JSON.parse(line).event), ['whatsapp_other_number_ignored', 'whatsapp_messages_skipped']);
  assert.ok(!logs.join('\n').includes('999'));
});

test('delivery updates keep only the ID, status and error code', async () => {
  const own = crypto.randomUUID();
  const statuses = [
    { id: 'wamid.a', status: 'failed', recipient_id: PHONE, biz_opaque_callback_data: own, errors: [{ code: 131047, title: TEXT }] },
    { id: 'wamid.b', status: 'played', biz_opaque_callback_data: 'not-an-id' }, { id: 'wamid.c', status: 'deleted' }, { status: 'sent' },
  ];
  assert.equal((await post(JSON.stringify(payload({ statuses })))).status, 200);
  assert.deepEqual(saves, [{ messages: [], statuses: [
    { wa_message_id: 'wamid.a', status: 'failed', message_id: own, error_code: 131047 },
    { wa_message_id: 'wamid.b', status: 'read', message_id: null, error_code: null },
  ] }]);
  assert.deepEqual(logs, []);
});

test('POST logs only fingerprint, type and time', async () => {
  const response = await post(JSON.stringify(incoming(message(), message({ id: 'wamid.second', type: 'image' }))));
  assert.equal(response.status, 200);
  assert.equal(logs.length, 2);
  const [first, second] = logs.map(line => JSON.parse(line));
  assert.deepEqual(first, {
    event: 'whatsapp_message_received',
    messageFingerprint: crypto.createHash('sha256').update(MESSAGE_ID).digest('hex').slice(0, 16),
    type: 'text',
    time: new Date(1798600000 * 1000).toISOString(),
  });
  assert.equal(second.type, 'image');
  assert.notEqual(first.messageFingerprint, second.messageFingerprint);
  for (const secret of [PHONE, NAME, TEXT, MESSAGE_ID, MESSAGE_ID.slice(6)]) assert.ok(!logs.join('\n').includes(secret));
});

test('POST rejects missing, wrong and malformed signatures without logging', async () => {
  const body = JSON.stringify(incoming(message()));
  const good = sign(body);
  for (const signature of [null, '', sign(body, 'other-secret'), good.slice(7), good.slice(0, -1), `${good}00`, good.replace('sha256', 'sha1'), `sha256=${'z'.repeat(64)}`]) {
    assert.equal((await post(body, signature)).status, 401, String(signature));
  }
  assert.deepEqual(logs, []);
});

test('POST checks the raw bytes, not equivalent JSON', async () => {
  const body = JSON.stringify(incoming(message()));
  assert.equal((await post(JSON.stringify(JSON.parse(body), null, 2), sign(body))).status, 401);
  const escaped = body.replace('✨', '\\u2728');
  assert.equal((await post(escaped)).status, 200);
});

test('POST rejects oversized bodies and correctly signed broken JSON', async () => {
  const huge = 'x'.repeat(3 * 1024 * 1024 + 1);
  assert.equal((await post(huge)).status, 413);
  const declared = new Request(URL_BASE, { method: 'POST', body: '{}', headers: { 'content-length': String(huge.length), 'x-hub-signature-256': sign('{}') } });
  assert.equal((await route.POST(declared)).status, 413);
  assert.equal((await post('{broken')).status, 400);
  assert.deepEqual(logs, []);
});

test('POST accepts delivery updates and unknown shapes without logging', async () => {
  const bodies = [payload({ statuses: [{ id: MESSAGE_ID, status: 'delivered', recipient_id: PHONE }] }), {}, null, [], 'text', { entry: 'x' }, { entry: [null, { changes: [null, { value: null }] }] }, { entry: [{ changes: [{ value: { messages: [message()] } }] }] }, payload({ messages: [null, {}, { id: 5 }] })];
  for (const body of bodies) assert.equal((await post(JSON.stringify(body))).status, 200);
  assert.equal(saves.length, 1, 'only the delivery update is saved');
  for (const line of logs) assert.match(line, /^\{"event":"whatsapp_(other_number_ignored|messages_skipped)"/);
});

test('unexpected type and time values never reach the log', async () => {
  assert.equal((await post(JSON.stringify(incoming(message({ type: PHONE, timestamp: TEXT }), message({ id: 'wamid.2', timestamp: '9'.repeat(30) }))))).status, 200);
  assert.deepEqual(logs.map(line => { const { type, time } = JSON.parse(line); return [type, time]; }), [['unknown', null], ['text', null]]);
});

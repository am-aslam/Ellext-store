const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
function load(file) {
  const filename = path.join(root, file);
  const loaded = new Module(filename, module);
  const originalRequire = Module.createRequire(filename);
  loaded.require = name => {
    if (name === 'server-only') return {};
    if (name === 'next/headers') return { cookies: () => ({ get: () => undefined }) };
    if (!name.startsWith('@/') && !name.startsWith('.')) return originalRequire(name);
    const target = name.startsWith('@/') ? name.slice(2) : path.join(path.dirname(file), name);
    return load(`${target}.ts`);
  };
  loaded._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
  return loaded.exports;
}

// The real clock is replaced so a 10 second limit is checked without waiting for it.
function shortTimeouts(t) {
  const asked = [];
  const real = AbortSignal.timeout;
  t.mock.method(AbortSignal, 'timeout', ms => { asked.push(ms); return real.call(AbortSignal, 40); });
  return asked;
}

test('a page read gives up after 10 seconds, so the page unlocks', async t => {
  const asked = shortTimeouts(t);
  t.mock.method(globalThis, 'fetch', (_url, init) => new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason))));
  await assert.rejects(load('lib/data-fetch.ts').fetchWithDataLoading('/api/shared-dashboard?key=x'), /did not answer within 10 seconds/);
  assert.deepEqual(asked, [10_000]);
});

test('Supabase answers are never kept, so switching a retailer off closes their shop at once', async t => {
  const names = { NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:1', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'x', SUPABASE_SERVICE_ROLE_KEY: 'x' };
  const before = Object.fromEntries(Object.keys(names).map(name => [name, process.env[name]]));
  Object.assign(process.env, names);
  t.after(() => { for (const name in before) if (before[name] === undefined) delete process.env[name]; else process.env[name] = before[name]; });
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (_url, init) => { asked.push(init.cache); return Response.json({ id: 'r', app_metadata: { role: 'retailer', disabled: true } }); });
  assert.equal((await load('lib/auth.ts').getRetailer('11111111-2222-4333-8444-555555555555')).active, false);
  assert.deepEqual(asked, ['no-store']);
});

test('a silent Supabase is asked once per read, and waiting photos do not each repeat the whole list', async t => {
  shortTimeouts(t);
  for (const method of ['info', 'warn', 'error']) t.mock.method(console, method, () => {});
  let requests = 0;
  const server = http.createServer(() => { requests += 1; });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const names = { NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${server.address().port}`, NEXT_PUBLIC_SUPABASE_ANON_KEY: 'x', SUPABASE_SERVICE_ROLE_KEY: 'x', SUPABASE_DB_URL: '' };
  const before = Object.fromEntries(Object.keys(names).map(name => [name, process.env[name]]));
  Object.assign(process.env, names);
  t.after(() => {
    for (const name in before) if (before[name] === undefined) delete process.env[name]; else process.env[name] = before[name];
    server.closeAllConnections(); server.close();
  });
  const auth = load('lib/auth.ts');
  await assert.rejects(auth.readSharedDashboardForBrowser(['ellextstore:v1:currency-rate']));
  assert.equal(requests, 1, 'no hidden retries');
  const photos = await Promise.allSettled(['a', 'b', 'c', 'd'].map(letter => auth.readSharedProductPhoto(letter.repeat(64))));
  assert.ok(photos.every(photo => photo.status === 'rejected'));
  assert.equal(requests, 2, 'four photos, one large read');
});

test('a failed photo never downloads the whole product list when Postgres is set up', async t => {
  for (const method of ['info', 'warn', 'error']) t.mock.method(console, method, () => {});
  const names = { NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:1', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'x', SUPABASE_SERVICE_ROLE_KEY: 'x', SUPABASE_DB_URL: 'postgres://x:x@127.0.0.1:1/x' };
  const before = Object.fromEntries(Object.keys(names).map(name => [name, process.env[name]]));
  const pool = globalThis.ellextExpensePool;
  delete globalThis.ellextExpensePool;
  Object.assign(process.env, names);
  t.after(() => { globalThis.ellextExpensePool = pool; for (const name in before) if (before[name] === undefined) delete process.env[name]; else process.env[name] = before[name]; });
  const request = t.mock.method(globalThis, 'fetch', async () => { throw new Error('no request expected'); });
  await assert.rejects(load('lib/auth.ts').readSharedProductPhoto('a'.repeat(64)));
  assert.equal(request.mock.callCount(), 0);
});

test('only the Supabase shared pooler moves to its serverless port', () => {
  const { serverlessDatabaseUrl } = load('lib/auth.ts');
  const pooler = 'postgresql://user.ref:p%40ss@aws-0-example.pooler.supabase.com:5432/postgres?x=1';
  assert.equal(serverlessDatabaseUrl(pooler), pooler.replace(':5432', ':6543'));
  for (const other of [pooler.replace(':5432', ':6543'), 'postgres://a:b@127.0.0.1:5432/postgres', 'postgres://a:b@db.example.supabase.co:5432/postgres']) assert.equal(serverlessDatabaseUrl(other), other);
});

test('a user save locks the page until it ends; the automatic exchange-rate save does not', async t => {
  const locks = [];
  const before = globalThis.document;
  globalThis.document = { documentElement: { toggleAttribute: (_name, on) => locks.push(on) } };
  t.after(() => { globalThis.document = before; });
  t.mock.method(console, 'info', () => {});
  t.mock.method(globalThis, 'fetch', async () => Response.json({ revision: '2026-01-01T00:00:00Z', storageMode: 'supabase' }));
  const { saveSharedDashboardValue } = load('lib/shared-dashboard.ts');
  await saveSharedDashboardValue('ellextstore:v1:currency-rate', { usdToInr: 85, updatedAt: '2026-01-01T00:00:00Z' });
  assert.deepEqual(locks, []);
  await saveSharedDashboardValue('ellextstore:v1:product-categories', ['Ring']);
  assert.deepEqual(locks, [true, false]);
});

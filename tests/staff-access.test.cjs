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
const users = { signedOut: null, admin: { id: 'a', email: 'a@example.invalid', name: 'Test Admin', role: 'admin' }, superAdmin: { id: 's', email: 's@example.invalid', name: 'Test Owner', role: 'super_admin' }, gatewayAdmin: { id: 'g', email: 'g@example.invalid', name: 'Test Gateway', role: 'gateway_admin' } };
const staffPages = ['/', '/currency-exchange', '/product-percentage', '/selling-details', '/ellext-retailers', '/expense-ledger', '/inbox', '/inbox/[id]', '/orders', '/orders/[id]'];
const superAdminPages = ['/super-admin', '/company-growth'];
const publicPages = ['/shop', '/shop/[slug]', '/shop/cart', '/shop/track', '/sign-in', '/sign-up'];

const pages = new Map(fs.readdirSync(path.join(root, 'app'), { recursive: true }).map(file => file.split(path.sep).join('/')).filter(file => /(^|\/)page\.tsx$/.test(file))
  .map(file => [`/${file.split('/').slice(0, -1).filter(part => !part.startsWith('(')).join('/')}`, path.join(root, 'app', file)]));

async function open(route, user) {
  const stop = kind => target => { throw new Error(`${kind}:${target ?? ''}`); };
  const screen = { __esModule: true, default: () => null };
  const page = load(pages.get(route), {
    '@/lib/auth': { getCurrentUser: async () => user },
    'next/navigation': { redirect: stop('redirect'), notFound: stop('notFound') },
    '@/lib/commerce/staff-data': { getConversation: async () => ({}) },
    '@/lib/commerce/order-data': { getOrder: async () => ({}) },
    '@/components/inbox/chat-thread': { ChatThread: () => null },
    '@/components/orders/order-detail': { OrderDetail: () => null },
    './client': screen, './dashboard-client': screen, './super-admin-client': screen,
  }).default;
  return Promise.resolve().then(() => page({ params: { id: 'x' } })).then(() => 'opens', error => error.message);
}

test('every page is listed as staff, Super Admin or public', () => {
  assert.deepEqual([...pages.keys()].sort(), [...staffPages, ...superAdminPages, ...publicPages].sort());
});

test('Admin and Super Admin open every staff page, and signed-out visitors go to sign-in', async () => {
  for (const route of staffPages) {
    assert.equal(await open(route, users.admin), 'opens', route);
    assert.equal(await open(route, users.superAdmin), 'opens', route);
    assert.equal(await open(route, users.gatewayAdmin), 'opens', route);
    assert.match(await open(route, users.signedOut), /^redirect:\/sign-in/, route);
  }
});

test('Super Admin and Company Growth refuse Admin on the server', async () => {
  for (const route of superAdminPages) {
    assert.equal(await open(route, users.superAdmin), 'opens', route);
    assert.equal(await open(route, users.gatewayAdmin), 'opens', route);
    assert.equal(await open(route, users.admin), 'redirect:/', route);
    assert.match(await open(route, users.signedOut), /^redirect:\/sign-in/, route);
  }
});

test('Admin can save and delete shared data and expenses, but cannot manage Admin accounts', async () => {
  const call = async (file, method, user, body) => {
    const saved = [];
    const save = name => async (...args) => { saved.push(name); return { storageMode: 'sqlite', revision: '2026-01-01T00:00:00.000Z', args }; };
    const route = load(path.join(root, 'app/api', file), { '@/lib/auth': {
      getCurrentUser: async () => user, generateTemporaryPassword: () => 'invented', SharedDashboardConflictError: class extends Error {},
      ...Object.fromEntries(['writeSharedDashboardValue', 'mutateSharedDashboardRow', 'addExpenseLedgerRecord', 'deleteExpenseLedgerRecord', 'createAdmin', 'listAccounts'].map(name => [name, save(name)])),
    } });
    const info = console.info; console.info = () => {};
    try { return [(await route[method](new Request('http://test.invalid/', { method, ...(body && { body: JSON.stringify(body) }) }))).status, saved.length]; }
    finally { console.info = info; }
  };
  const allowed = [
    ['shared-dashboard/route.ts', 'PUT', { key: 'ellextstore:v1:currency-rate', value: { usdToInr: 84.5, updatedAt: '2026-01-01T00:00:00.000Z' } }, 200],
    ['shared-dashboard/route.ts', 'PUT', { key: 'ellextstore:v1:selling-entries', operation: 'row-delete', id: 'p1', baseRow: {} }, 200],
    ['expense-ledger/route.ts', 'POST', { amount: 10, category: 'Other', note: 'Tape' }, 201],
    ['expense-ledger/route.ts', 'DELETE', { id: 'e1' }, 200],
  ];
  for (const [file, method, body, status] of allowed) {
    assert.deepEqual(await call(file, method, users.admin, body), [status, 1], `${method} ${file}`);
    assert.deepEqual(await call(file, method, users.signedOut, body), [401, 0], `${method} ${file}`);
  }
  for (const role of ['admin', 'gateway_admin']) {
    const body = { email: 'x@example.invalid', name: 'X', role };
    assert.deepEqual(await call('auth/admins/route.ts', 'POST', users.admin, body), [403, 0], `Admin must not create ${role}`);
    assert.deepEqual(await call('auth/admins/route.ts', 'POST', users.signedOut, body), [403, 0]);
    assert.deepEqual(await call('auth/admins/route.ts', 'POST', users.superAdmin, body), [201, 1], role);
  }
  const create = (user, role) => call('auth/admins/route.ts', 'POST', user, { email: 'x@example.invalid', name: 'X', role });
  assert.deepEqual(await create(users.gatewayAdmin, 'admin'), [201, 1], 'Gateway Admin creates Admin');
  assert.deepEqual(await create(users.gatewayAdmin, 'gateway_admin'), [403, 0], 'Gateway Admin must not create Gateway Admin, even without the form');
  for (const user of [users.superAdmin, users.gatewayAdmin]) assert.deepEqual(await create(user, 'super_admin'), [400, 0], 'nobody can create a second Super Admin');
  assert.deepEqual(await call('auth/admins/list/route.ts', 'GET', users.gatewayAdmin), [200, 1]);
  for (const role of [undefined, 'owner']) assert.deepEqual(await call('auth/admins/route.ts', 'POST', users.superAdmin, { email: 'x@example.invalid', name: 'X', role }), [400, 0], 'full access is never a default');
  assert.deepEqual(await call('auth/admins/list/route.ts', 'GET', users.admin), [403, 0]);
});

test('the shared menu lists the staff pages and the shop for Admin and adds two for Super Admin', () => {
  const { renderToStaticMarkup } = require('react-dom/server');
  const { createElement } = require('react');
  const { StaffShell } = load(path.join(root, 'components/staff-shell.tsx'), { 'next/navigation': { usePathname: () => '/orders/o1', useRouter: () => ({}) } });
  const menu = (isSuperAdmin, part) => {
    const html = renderToStaticMarkup(createElement(StaffShell, { user: isSuperAdmin ? users.superAdmin : users.admin }, 'content'));
    const nav = new RegExp(`<${part}.*?</${part}>`, 's').exec(html)[0];
    assert.equal(nav.match(/aria-current="page"[^>]*href="\/orders"|href="\/orders"[^>]*aria-current="page"/g)?.length, 1, 'only Orders is marked');
    assert.equal(nav.match(/aria-current/g).length, 1);
    assert.doesNotMatch(nav, /Sign out/, 'Sign out is only in the profile');
    assert.equal(html.match(/Sign out/g).length, 1);
    assert.equal(html.match(/aria-label="Profile" aria-haspopup="dialog"/g).length, 2, 'one profile button for the rail and one for phones');
    const card = /<dialog class="app-profile".*?<\/dialog>/s.exec(html)[0];
    for (const text of [/Sign out/, isSuperAdmin ? /Test Owner/ : /Test Admin/, isSuperAdmin ? /<em>Super Admin</ : /<em>Admin</]) assert.match(card, text);
    const shop = /<a[^>]*href="\/shop"[^>]*>/.exec(nav)[0];
    assert.match(shop, /target="_blank"/, 'the shop opens in a new tab');
    return [...nav.matchAll(/href="([^"]+)"/g)].map(match => match[1]).filter(href => href !== '/shop').sort();
  };
  for (const part of ['aside', 'dialog']) {
    assert.deepEqual(menu(false, part), staffPages.filter(route => !route.includes('[')).sort(), part);
    assert.deepEqual(menu(true, part), [...staffPages.filter(route => !route.includes('[')), ...superAdminPages].sort(), part);
  }
});

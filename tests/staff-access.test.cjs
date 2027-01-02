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
const fullAccessPages = ['/company-growth'];
const panels = { superAdmin: '/super-admin', gatewayAdmin: '/gateway-admin', admin: '/admin' };
const retailerPages = ['/retailers', '/retailers/products', '/retailers/shop', '/retailers/password'];
const publicPages = ['/shop', '/shop/[slug]', '/shop/cart', '/shop/track', '/s/[retailer]', '/s/[retailer]/[code]', '/s/[retailer]/track', '/sign-in', '/sign-up'];

const pages = new Map(fs.readdirSync(path.join(root, 'app'), { recursive: true }).map(file => file.split(path.sep).join('/')).filter(file => /(^|\/)page\.tsx$/.test(file))
  .map(file => [`/${file.split('/').slice(0, -1).filter(part => !part.startsWith('(')).join('/')}`, path.join(root, 'app', file)]));

async function open(route, user, retailer = null) {
  const stop = kind => target => { throw new Error(`${kind}:${target ?? ''}`); };
  const screen = { __esModule: true, default: () => null };
  const page = load(pages.get(route), {
    '@/lib/auth': { getCurrentUser: async () => user, getCurrentRetailer: async () => retailer },
    '@/components/account-sections': { AccountSections: () => null },
    'next/navigation': { redirect: stop('redirect'), notFound: stop('notFound') },
    '@/lib/commerce/staff-data': { getConversation: async () => ({}) },
    '@/lib/commerce/order-data': { getOrder: async () => ({}), readRetailerSales: async id => { assert.equal(id, retailer.id, 'only their own sales'); return []; } },
    '@/lib/commerce/retailer-data': { listRetailerProducts: async () => [] },
    '@/lib/commerce/retailer-shop': { getShopLook: async () => ({ name: 'Shop' }) },
    '@/components/retailers/retailer-sales-panel': { RetailerSalesPanel: () => null },
    '@/components/inbox/chat-thread': { ChatThread: () => null },
    '@/components/orders/order-detail': { OrderDetail: () => null },
    './client': screen, './dashboard-client': screen, './super-admin-client': screen, '../super-admin/super-admin-client': screen,
  }).default;
  return Promise.resolve().then(() => page({ params: { id: 'x' } })).then(() => 'opens', error => error.message);
}

test('every page is listed as staff, full access, control panel, retailer or public', () => {
  assert.deepEqual([...pages.keys()].sort(), [...staffPages, ...fullAccessPages, ...Object.values(panels), ...retailerPages, ...publicPages].sort());
});

test('Admin and Super Admin open every staff page, and signed-out visitors go to sign-in', async () => {
  for (const route of staffPages) {
    assert.equal(await open(route, users.admin), 'opens', route);
    assert.equal(await open(route, users.superAdmin), 'opens', route);
    assert.equal(await open(route, users.gatewayAdmin), 'opens', route);
    assert.match(await open(route, users.signedOut), /^redirect:\/sign-in/, route);
  }
});

test('each account opens only its own control panel and is sent there from the others', async () => {
  for (const [role, own] of Object.entries(panels)) {
    for (const route of [...Object.values(panels), ...retailerPages]) assert.equal(await open(route, users[role]), route === own ? 'opens' : `redirect:${own}`, `${role} ${route}`);
  }
  for (const route of Object.values(panels)) assert.match(await open(route, null, { id: 'r' }), /^redirect:\/sign-in/, `a retailer at ${route}`);
  for (const route of retailerPages) {
    assert.equal(await open(route, null, { id: 'r', name: 'Test Retailer', email: 'r@example.invalid', phone: '910000000000', amounts: {} }), 'opens', route);
    assert.match(await open(route, null), /^redirect:\/sign-in/, route);
  }
});

test('only the retailer panel asks for a retailer; every other protected file asks for staff', () => {
  const files = fs.readdirSync(path.join(root, 'app'), { recursive: true }).map(file => file.split(path.sep).join('/')).filter(file => /\.tsx?$/.test(file));
  const asking = files.filter(file => fs.readFileSync(path.join(root, 'app', file), 'utf8').includes('getCurrentRetailer'));
  assert.deepEqual(asking.sort(), ['api/retailers/amount/route.ts', 'api/retailers/password/route.ts', 'api/retailers/shop/route.ts', 'api/retailers/sold/route.ts', 'retailers/access.ts']);
});

test('only a signed-in retailer saves an amount, on their own account and for a product they can share', async () => {
  const call = async (retailer, body) => {
    const saved = [];
    const route = load(path.join(root, 'app/api/retailers/amount/route.ts'), { '@/lib/auth': { getCurrentRetailer: async () => retailer, setRetailerAmount: async (...args) => { saved.push(args); } }, '@/lib/commerce/retailer-data': { listRetailerProducts: async () => [{ code: 'P0000000A' }] } });
    return [(await route.POST(new Request('http://test.invalid/', { method: 'POST', body: JSON.stringify(body) }))).status, saved];
  };
  const good = { code: 'P0000000A', amountInr: 100.5, id: 'someone-else' };
  assert.deepEqual(await call({ id: 'r' }, good), [200, [['r', 'P0000000A', 100.5]]]);
  assert.deepEqual(await call(null, good), [401, []]);
  assert.deepEqual(await call({ id: 'r' }, { ...good, code: 'P0000000B' }), [404, []]);
  for (const amountInr of [undefined, '100', -1, 0.001, 1_000_001, null]) assert.deepEqual(await call({ id: 'r' }, { ...good, amountInr }), [400, []], String(amountInr));
});

test('a retailer changes only their own password, and only to a usable one', async () => {
  const call = async (retailer, body, refused = null) => {
    const saved = [];
    const route = load(path.join(root, 'app/api/retailers/password/route.ts'), { '@/lib/auth': { getCurrentRetailer: async () => retailer, changeRetailerPassword: async ({ id }, ...rest) => { saved.push([id, ...rest]); return refused; } } });
    return [(await route.POST(new Request('http://test.invalid/', { method: 'POST', body: JSON.stringify(body) }))).status, saved];
  };
  const good = { current: 'old-password', next: 'new-password', id: 'someone-else' };
  const saved = [['r', 'old-password', 'new-password']];
  assert.deepEqual(await call({ id: 'r' }, good), [200, saved]);
  assert.deepEqual(await call({ id: 'r' }, good, 'Your current password is not correct.'), [400, saved]);
  assert.deepEqual(await call(null, good), [401, []]);
  for (const body of [null, { ...good, current: '' }, { ...good, current: 1 }, { ...good, next: 'short' }, { ...good, next: undefined }, { ...good, next: ['new-password'] }, { ...good, next: 'old-password' }, { ...good, next: 'é'.repeat(37) }]) assert.deepEqual(await call({ id: 'r' }, body), [400, []], JSON.stringify(body));
});

test('a retailer changes only their own shop, and only with safe details', async () => {
  const call = async (retailer, body) => {
    const saved = [];
    const route = load(path.join(root, 'app/api/retailers/shop/route.ts'), { '@/lib/auth': { getCurrentRetailer: async () => retailer }, '@/lib/commerce/retailer-shop': { saveShopLook: async (...args) => { saved.push(args); } } });
    return [(await route.PUT(new Request('http://test.invalid/', { method: 'PUT', body: JSON.stringify(body) }))).status, saved];
  };
  const good = { name: '  Gold \n Corner ', about: '', color: '#112233', logo: null, retailerId: 'someone-else' };
  assert.deepEqual(await call({ id: 'r' }, good), [200, [['r', { name: 'Gold Corner', about: '', color: '#112233', logo: null }]]], 'a photo left out is not touched');
  assert.deepEqual(await call(null, good), [401, []]);
  for (const bad of [{ name: ' ' }, { name: 'x'.repeat(61) }, { about: 'x'.repeat(201) }, { color: '#ffffff' }, { logo: 'data:image/svg+xml;base64,AAAA' }, { cover: '/api/shop/brand/x' }]) assert.deepEqual(await call({ id: 'r' }, { ...good, ...bad }), [400, []], JSON.stringify(bad).slice(0, 60));
});

test('a retailer is told only about their own paid sales, without customer details', async () => {
  const sale = { number: 'ELX-1001', at: '', status: 'new', name: 'Ring', code: 'P0000000A', quantity: 2, companyInr: 150, shareInr: 100, retailerId: 'r', retailerName: 'Test' };
  const call = async retailer => {
    const route = load(path.join(root, 'app/api/retailers/sold/route.ts'), { '@/lib/auth': { getCurrentRetailer: async () => retailer }, '@/lib/commerce/order-data': { readRetailerSales: async id => { assert.equal(id, 'r'); return [sale, { ...sale, number: 'ELX-1000', status: 'cancelled' }]; } } });
    const response = await route.GET();
    return [response.status, await response.json()];
  };
  assert.deepEqual(await call({ id: 'r' }), [200, { retailerId: 'r', sales: [{ number: 'ELX-1001', name: 'Ring', commissionInr: 200 }] }]);
  assert.equal((await call(null))[0], 401);
});

test('Company Growth refuses Admin on the server', async () => {
  for (const route of fullAccessPages) {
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
      ...Object.fromEntries(['writeSharedDashboardValue', 'mutateSharedDashboardRow', 'addExpenseLedgerRecord', 'deleteExpenseLedgerRecord', 'createAdmin', 'createRetailer', 'setRetailerActive'].map(name => [name, save(name)])),
      listAccounts: async () => { saved.push('listAccounts'); return []; },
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
  const retailer = { email: 'x@example.invalid', name: 'Test Retailer', phone: '+91 00000 00000', role: 'retailer' };
  for (const user of [users.superAdmin, users.gatewayAdmin, users.admin]) assert.deepEqual(await call('auth/admins/route.ts', 'POST', user, retailer), [201, 1], `${user.role} creates a retailer`);
  assert.deepEqual(await call('auth/admins/route.ts', 'POST', users.signedOut, retailer), [403, 0]);
  for (const phone of [undefined, '', '12345', 'not a phone', '1234567890123456']) assert.deepEqual(await call('auth/admins/route.ts', 'POST', users.admin, { ...retailer, phone }), [400, 0], String(phone));
  const target = { id: '00000000-0000-4000-8000-000000000001', active: false };
  assert.deepEqual(await call('auth/retailers/route.ts', 'PATCH', users.admin, target), [200, 1]);
  assert.deepEqual(await call('auth/retailers/route.ts', 'PATCH', users.signedOut, target), [401, 0]);
  for (const body of [{ ...target, id: 'x' }, { ...target, active: 'no' }]) assert.deepEqual(await call('auth/retailers/route.ts', 'PATCH', users.admin, body), [400, 0]);
  assert.deepEqual(await call('auth/admins/list/route.ts', 'GET', users.signedOut), [403, 0]);
});

test('an Admin sees only retailers in the account list', async () => {
  const accounts = ['super_admin', 'gateway_admin', 'admin', 'retailer'].map(role => ({ id: role, role }));
  const list = async user => (await (await load(path.join(root, 'app/api/auth/admins/list/route.ts'), { '@/lib/auth': { getCurrentUser: async () => user, listAccounts: async () => accounts } }).GET()).json()).accounts.map(({ role }) => role);
  assert.deepEqual(await list(users.admin), ['retailer']);
  assert.deepEqual(await list(users.gatewayAdmin), accounts.map(({ role }) => role));
});

test('the shared menu lists the staff pages, the shop and the own panel, and adds Company Growth for full access', () => {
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
    assert.deepEqual(menu(false, part), [...staffPages.filter(route => !route.includes('[')), '/admin'].sort(), part);
    assert.deepEqual(menu(true, part), [...staffPages.filter(route => !route.includes('[')), ...fullAccessPages, '/super-admin'].sort(), part);
  }
});

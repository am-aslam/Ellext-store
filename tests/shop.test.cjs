const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
function find(specifier, fromFile) {
  const base = specifier.startsWith('@/') ? path.join(root, specifier.slice(2)) : specifier.startsWith('.') ? path.resolve(path.dirname(fromFile), specifier) : null;
  return base && ['.ts', '.tsx', ''].map(end => base + end).find(file => fs.existsSync(file) && fs.statSync(file).isFile());
}
// Every load is fresh, so one test's saved product list cannot reach another.
function load(relativePath, mocks = {}, seen = new Map()) {
  const filename = path.join(root, relativePath);
  if (seen.has(filename)) return seen.get(filename).exports;
  const loaded = new Module(filename, module);
  seen.set(filename, loaded);
  const originalRequire = Module.createRequire(filename);
  loaded.require = specifier => {
    if (Object.hasOwn(mocks, specifier)) return mocks[specifier];
    if (specifier === 'server-only') return {};
    const local = find(specifier, filename);
    return local ? load(path.relative(root, local), mocks, seen) : originalRequire(specifier);
  };
  loaded._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText, filename);
  return loaded.exports;
}

const PNG = 'data:image/png;base64,AAAA';
const digest = name => crypto.createHash('sha256').update(name).digest('hex');
const id = n => `0000000${n}-1111-4111-8111-111111111111`;
const row = (n, extra) => ({ id: id(n), name: `Fake product ${n}`, category: 'Ring', price: 100 * n, retailer: null, active: true, available: true, photo: digest(`photo ${n}`), costUsd: 7, productCount: 4321, ...extra });
const stored = [row(1), row(2, { category: 'Chain', name: 'Pearl\n chain' }), row(3, { active: false }), row(4, { price: null }), row(5, { price: 0 }), row(6, { available: false }), row(7, { photo: null })];
function shopWith(rows, seen = new Map()) {
  const state = { rows, reads: 0, down: false, photos: [] };
  const mocks = { '@/lib/auth': {
    queryShopProducts: async () => { state.reads += 1; if (state.down) throw new Error('down'); return state.rows; },
    readSharedProductPhoto: async value => { state.photos.push(value); return PNG; },
  } };
  return { state, data: load('lib/commerce/shop-data.ts', mocks, seen), photo: load('app/api/shop/photo/[digest]/route.ts', mocks, seen) };
}
const codes = products => products.map(product => product.code);

test('only active, priced, available products with a photo are listed, and only with public fields', async () => {
  const { data } = shopWith(stored);
  const products = await data.listShopProducts(data.parseShopQuery({}));
  assert.deepEqual(codes(products), ['P00000001', 'P00000002']);
  for (const product of [...products, await data.getShopProductByCode('P00000001')]) assert.deepEqual(Object.keys(product).sort(), ['category', 'code', 'name', 'photo', 'priceInr']);
  assert.doesNotMatch(JSON.stringify(products), /costUsd|productCount|4321|1111-4111/, 'no cost, stock count or staff ID');
  assert.deepEqual(await data.listShopCategories(), ['Chain', 'Ring']);
  for (const hidden of ['P00000003', 'P00000004', 'P00000005', 'P00000006', 'P00000007', 'missing']) assert.equal(await data.getShopProduct(hidden), null, hidden);
});

test('search, category and sort work on real products', async () => {
  const { data } = shopWith(stored);
  const search = async params => codes(await data.listShopProducts(data.parseShopQuery(params)));
  assert.deepEqual(await search({ q: ' pearl  CHAIN' }), ['P00000002']);
  assert.deepEqual(await search({ category: 'Ring' }), ['P00000001']);
  assert.deepEqual(await search({ sort: 'price-desc' }), ['P00000002', 'P00000001']);
  assert.deepEqual(await search({ q: 'nothing' }), []);
  assert.equal(data.parseShopQuery({ sort: 'bad', q: ['one', 'two'] }).sort, 'featured');
});

test('a link and an order survive a rename, and staff can still finish an order for a sold-out product', async () => {
  const { data } = shopWith([row(1, { name: 'New name' }), stored[5]]);
  assert.equal((await data.getShopProduct('p00000001')).name, 'New name');
  assert.equal((await data.getShopProductByCode('P00000006')).name, 'Fake product 6');
});

test('the list is read once a minute, and the last one is used while the database is down', async t => {
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(console, 'warn', () => {});
  const { data, state } = shopWith(stored);
  await Promise.all([data.listShopCategories(), data.listShopCategories()]);
  assert.equal(state.reads, 1);
  now += 61_000; state.down = true;
  assert.equal((await data.listShopCategories()).length, 2);
  now += 16_000; state.down = false; state.rows = [stored[0]];
  assert.equal((await data.listShopCategories()).length, 1);
  const cold = shopWith(stored); cold.state.down = true;
  await assert.rejects(cold.data.listShopCategories());
});

test('public photos are served only for listed products', async () => {
  const { photo, state } = shopWith(stored);
  const get = value => photo.GET(new Request('https://example.invalid'), { params: { digest: value } });
  const ok = await get(digest('photo 1'));
  assert.deepEqual([ok.status, ok.headers.get('content-type')], [200, 'image/png']);
  const [, browser, shared] = /^public, max-age=(\d+), s-maxage=(\d+)$/.exec(ok.headers.get('cache-control'));
  assert.ok(Number(browser) + 2 * Number(shared) <= 3600, 'gone within an hour of being hidden');
  for (const n of [3, 4, 5, 6]) assert.equal((await get(digest(`photo ${n}`))).status, 404, `hidden product ${n}`);
  assert.equal((await get('x')).status, 400);
  assert.equal(state.photos.length, 1, 'a hidden photo is never read');
});

test('shop code reaches staff data only through the one public product query', () => {
  const walk = directory => fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? walk(path.join(directory, entry.name)) : [path.join(directory, entry.name)]);
  const queue = [...walk(path.join(root, 'app/shop')), ...walk(path.join(root, 'components/shop')), ...walk(path.join(root, 'app/s'))];
  const allowed = /^(app\/shop\/|app\/s\/|components\/shop\/|components\/brand-logo\.tsx$|lib\/storage\.ts$|lib\/commerce\/(types|shop-data|shop-source|retailer-data|retailer-shop|shop-look|listing|format|whatsapp|cart)\.ts$)/;
  const seen = new Set();
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const relative = path.relative(root, file).split(path.sep).join('/');
    assert.match(relative, allowed, `Shop code must not import ${relative}`);
    const source = fs.readFileSync(file, 'utf8');
    if (relative === 'lib/storage.ts') continue;
    assert.doesNotMatch(source, /\/api\/(?!shop\/)/, `${relative} must not call staff APIs`);
    if (relative === 'lib/commerce/retailer-shop.ts') {
      assert.deepEqual([...source.matchAll(/\.from\('(\w+)'\)/g)].map(match => match[1]), ['retailer_shops'], 'only the table with shop names and logos');
      continue;
    }
    if (relative === 'lib/commerce/retailer-data.ts') {
      assert.deepEqual(source.match(/import \{([^}]+)\} from '@\/lib\/auth'/)[1].split(',').map(name => name.trim()), ['getRetailer', 'type Retailer']);
      continue;
    }
    if (relative === 'lib/commerce/shop-source.ts') {
      assert.deepEqual(source.match(/import \{([^}]+)\} from '@\/lib\/auth'/)[1].split(',').map(name => name.trim()), ['queryShopProducts', 'readSharedProductPhoto']);
      const selected = source.slice(source.lastIndexOf("SELECT item->>'id' AS id"), source.lastIndexOf('FROM item LEFT JOIN'));
      assert.doesNotMatch(source, /'usd'|unitExpense|retailerSoldCount/, 'the query must not read costs or sales');
      assert.deepEqual([...selected.matchAll(/ AS (\w+)[,\s]/g)].map(match => match[1]), ['id', 'name', 'category', 'price', 'retailer', 'active', 'available', 'photo']);
      continue;
    }
    for (const { fileName } of ts.preProcessFile(source).importedFiles) { const local = find(fileName, file); if (local) queue.push(local); }
  }
  assert.ok(seen.size > 15);
});

const SELLER = '11111111-2222-4333-8444-555555555555';
const standardLook = { name: 'Test Retailer', about: '', color: '#426d6d', logo: null, cover: null };
function retailerShop(rows, retailer, look) {
  const mocks = { '@/lib/auth': { queryShopProducts: async () => rows, readSharedProductPhoto: async () => PNG, getRetailer: async value => value === SELLER ? retailer : null, getSupabaseAdmin: () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => look ?? { data: null, error: null } }) }) }) }) } };
  const seen = new Map();
  return { ...load('lib/commerce/retailer-data.ts', mocks, seen), shop: load('lib/commerce/shop-data.ts', mocks, seen), photo: load('app/api/shop/photo/[digest]/route.ts', mocks, seen) };
}

test('a retailer shop shows only products they added an amount to, with only the full price', async () => {
  const retailer = { id: SELLER, name: 'Test Retailer', active: true, amounts: { P00000001: 100, P00000002: 0.1, P00000003: 5, P00000006: 5 } };
  const rows = [row(1, { price: null, retailer: 150 }), row(2, { retailer: 0.2 }), row(3, { active: false, retailer: 150 }), row(4), row(6, { available: false, retailer: 150 }), row(7, { retailer: 150 })];
  const { getRetailerShop, getSharedProductForStaff, listRetailerProducts, shop, photo } = retailerShop(rows, retailer);
  const product = (n, category, priceInr) => ({ code: `P0000000${n}`, name: `Fake product ${n}`, category, photo: `/api/shop/photo/${digest(`photo ${n}`)}`, priceInr });
  assert.deepEqual(await getRetailerShop(SELLER), { look: standardLook, products: [product(1, 'Ring', 250), product(2, 'Ring', 0.3)] }, 'no split, email, phone or hidden product');
  for (const id of ['', 'x', SELLER.replace('1', '2')]) assert.equal(await getRetailerShop(id), null, id);
  assert.deepEqual((await listRetailerProducts(retailer)).map(item => [item.code, item.baseInr, item.amountInr]), [['P00000001', 150, 100], ['P00000002', 0.2, 0.1], ['P00000007', 150, null]]);
  const publicList = await shop.listShopProducts(shop.parseShopQuery({}));
  assert.deepEqual(codes(publicList), ['P00000002', 'P00000004', 'P00000007'], 'a retailer price alone does not put a product in the shop');
  assert.deepEqual(Object.keys(publicList[0]).sort(), ['category', 'code', 'name', 'photo', 'priceInr'], 'the shop never gets the retailer price');
  assert.equal(await shop.getShopProductByCode('P00000001'), null, 'no selling price means no shop order');
  const get = n => photo.GET(new Request('https://example.invalid'), { params: { digest: digest(`photo ${n}`) } });
  assert.deepEqual([(await get(1)).status, (await get(3)).status], [200, 404]);
  retailer.active = false;
  assert.equal(await getRetailerShop(SELLER), null, 'the shop of a switched-off retailer closes');
  const sold = await getSharedProductForStaff('P00000006', SELLER);
  assert.deepEqual([sold.priceInr, sold.baseInr, sold.retailer], [155, 150, { id: SELLER, name: 'Test Retailer' }], 'staff can still finish an order');
});

const { shopLink } = load('lib/commerce/listing.ts');
const { productShareText, shareProductWithImage } = load('lib/product-share.ts');
const facts = { id: id(1), active: true, priceInr: 1299, sharedPriceInr: 1299, available: true, hasPhoto: true };
const details = { category: 'Ring', description: '  Gold   ring ', price: '₹1,299', available: true };

test('a shared link holds only the product code on the live site', () => {
  assert.deepEqual(shopLink(facts), { link: 'https://ellextstore.vercel.app/shop/p00000001' });
  for (const [change, reason] of [[{ available: false }, /no units left/], [{ sharedPriceInr: 1500 }, /not saved yet/], [{ priceInr: undefined }, /no saved selling price/], [{ active: false }, /archived/], [{ hasPhoto: false }, /no photo/]]) assert.match(shopLink({ ...facts, ...change }).reason, reason);
});

test('sharing keeps today’s text and adds the link only when there is one', () => {
  const today = '📢 *PRODUCT AVAILABLE!*\n\n✨ *Product Name:* Ring\n\n📝 *Description:* Gold ring\n\n💰 *Price:* ₹1,299\n\n📦 *Availability:* In Stock\n🚚 *Delivery:* Available\n\n📞 *For Orders:* DM US\n\n📸 Product images attached.\n\n*EllextStore*';
  assert.equal(productShareText(details), today);
  const { link } = shopLink(facts);
  assert.equal(productShareText({ ...details, link }), today.replace('📸', `🛒 *Buy now:* ${link}\n\n📸`));
});

test('a retailer shop uses its own name, colour and photos, and still opens when they cannot be read', async t => {
  t.mock.method(console, 'warn', () => {});
  const retailer = { id: SELLER, name: 'Test Retailer', active: true, amounts: {} };
  const row = { name: 'Gold Corner', about: 'Hello', color: '#112233', logo_version: 'a'.repeat(32), cover_version: null };
  assert.deepEqual((await retailerShop([], retailer, { data: row, error: null }).getRetailerShop(SELLER)).look, { name: 'Gold Corner', about: 'Hello', color: '#112233', logo: `/api/shop/brand/${SELLER}/${'a'.repeat(32)}`, cover: null });
  assert.deepEqual((await retailerShop([], retailer, { data: null, error: { code: 'PGRST205' } }).getRetailerShop(SELLER)).look, standardLook, 'before the table exists');
});

test('shop colours must be readable and photos must be real photo files', () => {
  const { isReadableColor, isShopPhoto, DEFAULT_COLOR } = load('lib/commerce/shop-look.ts');
  for (const color of [DEFAULT_COLOR, '#000000', '#b00020']) assert.equal(isReadableColor(color), true, color);
  for (const color of ['#ffffff', '#ffd700', '#777777', 'red', '#112233;background:url(x)', '#FFF', null]) assert.equal(isReadableColor(color), false, String(color));
  assert.equal(isShopPhoto('logo', PNG), true);
  for (const photo of ['data:image/svg+xml;base64,AAAA', 'data:text/html;base64,AAAA', 'https://example.invalid/x.png', `${PNG}"><script>`, PNG + 'A'.repeat(400_000), 5]) assert.equal(isShopPhoto('logo', photo), false, String(photo).slice(0, 50));
});

test('a retailer shares the same message, signed with their own name', () => {
  assert.equal(productShareText({ ...details, seller: 'Test Retailer' }), productShareText(details).replace('*EllextStore*', '*Test Retailer*'));
});

test('a retailer shop never links to the EllextStore shop', () => {
  const files = ['app/s/[retailer]/page.tsx', 'app/s/[retailer]/[code]/page.tsx', 'app/s/[retailer]/track/page.tsx', 'app/s/[retailer]/not-found.tsx', 'components/shop/retailer-shop-frame.tsx'];
  for (const file of files) assert.doesNotMatch(fs.readFileSync(path.join(root, file), 'utf8'), /["'`]\/shop|productPath|<AddToCart/, file);
});

test('phones get the photo as a file together with the text', async t => {
  const shared = [];
  const replace = (name, value) => { const before = Object.getOwnPropertyDescriptor(globalThis, name); Object.defineProperty(globalThis, name, { value, configurable: true, writable: true }); t.after(() => before ? Object.defineProperty(globalThis, name, before) : delete globalThis[name]); };
  replace('navigator', { canShare: () => true, share: async value => { shared.push(value); } });
  replace('createImageBitmap', async () => ({ width: 1, height: 1, close() {} }));
  replace('document', { createElement: () => ({ getContext: () => ({ fillRect() {}, drawImage() {} }), toBlob: done => done(new Blob(['x'], { type: 'image/jpeg' })) }) });
  const requests = t.mock.method(globalThis, 'fetch', async () => new Response('x'));
  await shareProductWithImage({ image: '/photo', filename: 'Ring', text: 'caption' });
  assert.equal(requests.mock.callCount(), 1, 'only the photo is loaded, because phones block a late share');
  assert.deepEqual([shared[0].files[0].name, shared[0].files[0].type, shared[0].text], ['Ring.jpg', 'image/jpeg', 'caption']);
});

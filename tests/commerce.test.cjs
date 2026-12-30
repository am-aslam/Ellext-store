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

function load(file) {
  if (cache.has(file)) return cache.get(file).exports;
  const loaded = new Module(file, module);
  cache.set(file, loaded);
  const originalRequire = Module.createRequire(file);
  loaded.require = specifier => { const local = resolveLocal(specifier, file); return local ? load(local) : originalRequire(specifier); };
  loaded._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, file);
  return loaded.exports;
}

const shop = load(path.join(root, 'lib/commerce/shop-data.ts'));
const { buildWhatsAppOrderUrl } = load(path.join(root, 'lib/commerce/whatsapp.ts'));
const search = params => shop.listShopProducts(shop.parseShopQuery(params));

test('WhatsApp link carries the product name, code and chosen option', () => {
  const url = new URL(buildWhatsAppOrderUrl('+91 98000-00000', { name: 'Ring & Co #1', code: 'ELX-1' }, 'Size 7'));
  assert.equal(url.origin + url.pathname, 'https://wa.me/919800000000');
  assert.equal(url.searchParams.get('text'), 'Hello, I would like to order:\nRing & Co #1\nCode: ELX-1\nOption: Size 7');
});

test('WhatsApp link is refused for a missing or invalid number', () => {
  for (const number of [undefined, '', '12345', '09800000000', 'not-a-number']) assert.equal(buildWhatsAppOrderUrl(number, { name: 'A', code: 'B' }), null);
});

test('shop search, filters and sort work together', async () => {
  assert.deepEqual((await search({ q: 'elx-r001' })).map(item => item.code), ['ELX-R001']);
  assert.deepEqual((await search({ category: 'Ring', inStock: '1' })).map(item => item.code), ['ELX-R001']);
  assert.deepEqual(await search({ q: 'no such product' }), []);
  const prices = (await search({ sort: 'price-asc' })).map(item => item.priceInr);
  assert.deepEqual(prices, [...prices].sort((a, b) => a - b));
  assert.equal((await search({}))[0].id, 'p1', 'sorting must not reorder the source list');
  assert.equal(shop.parseShopQuery({ sort: 'bad', q: ['one', 'two'] }).sort, 'featured');
  assert.equal(await shop.getShopProduct('missing'), null);
});

test('mock products are consistent and expose no private fields', async () => {
  const products = await search({});
  assert.equal(new Set(products.map(item => item.slug)).size, products.length);
  const allowed = new Set(['id', 'code', 'slug', 'name', 'description', 'category', 'priceInr', 'images', 'inStock', 'variants']);
  for (const product of products) {
    assert.deepEqual(Object.keys(product).filter(key => !allowed.has(key)), []);
    if (product.variants) assert.equal(product.inStock, product.variants.some(item => item.inStock));
    for (const image of product.images) assert.ok(fs.existsSync(path.join(root, 'public', image)), image);
  }
});

test('shop code can never reach staff data, existing products or auth', () => {
  const walk = directory => fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? walk(path.join(directory, entry.name)) : [path.join(directory, entry.name)]);
  const queue = [...walk(path.join(root, 'app/shop')), ...walk(path.join(root, 'components/shop'))];
  const allowed = /^(app\/shop\/|components\/shop\/|components\/(brand-logo|loading-animation)\.tsx$|lib\/commerce\/(types|shop-data|format|whatsapp|mock\/shop)\.ts$)/;
  const seen = new Set();
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const relative = path.relative(root, file).split(path.sep).join('/');
    assert.match(relative, allowed, `Shop code must not import ${relative}`);
    const source = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(source, /\/api\//, `${relative} must not call staff APIs`);
    for (const { fileName } of ts.preProcessFile(source).importedFiles) { const local = resolveLocal(fileName, file); if (local) queue.push(local); }
  }
  assert.ok(seen.size > 10);
});

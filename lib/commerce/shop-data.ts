import { mockShopProducts } from './mock/shop';
import { shopSorts, type ShopProduct, type ShopQuery, type ShopSort } from './types';

/** The shop's only data source. Replace these function bodies when a real backend exists. */
export async function listShopProducts(query: ShopQuery): Promise<ShopProduct[]> {
  const words = query.q.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = mockShopProducts.filter(product => {
    const text = `${product.name} ${product.code} ${product.category} ${product.description}`.toLowerCase();
    return words.every(word => text.includes(word))
      && (!query.category || product.category === query.category)
      && (!query.inStock || product.inStock);
  });
  if (query.sort === 'price-asc') matches.sort((a, b) => a.priceInr - b.priceInr);
  if (query.sort === 'price-desc') matches.sort((a, b) => b.priceInr - a.priceInr);
  return matches;
}

export async function listShopCategories(): Promise<string[]> {
  return Array.from(new Set(mockShopProducts.map(product => product.category)));
}

export async function getShopProduct(slug: string): Promise<ShopProduct | null> {
  return mockShopProducts.find(product => product.slug === slug) ?? null;
}

/** For staff: finds the product a customer named in an order message. */
export async function getShopProductByCode(code: string): Promise<ShopProduct | null> {
  return mockShopProducts.find(product => product.code === code) ?? null;
}

export function parseShopQuery(params: Record<string, string | string[] | undefined>): ShopQuery {
  const read = (key: string) => { const value = params[key]; return (Array.isArray(value) ? value[0] : value) ?? ''; };
  const sort = read('sort') as ShopSort;
  return {
    q: read('q').trim().slice(0, 100),
    category: read('category'),
    inStock: read('inStock') === '1',
    sort: shopSorts.includes(sort) ? sort : 'featured',
  };
}

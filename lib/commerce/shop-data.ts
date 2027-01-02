import { productPhotoLink } from '@/lib/storage';
import { shopSource, type SourceProduct } from './shop-source';
import { shopSorts, type ShopProduct, type ShopQuery, type ShopSort } from './types';

// Named one by one, so a field added to the source can never reach the public by accident.
const toPublic = ({ code, name, category, priceInr, photo }: SourceProduct): ShopProduct => ({ code, name, category, priceInr, photo });
const listed = async () => (await shopSource()).filter(product => product.listed).map(toPublic);

export async function listShopProducts(query: ShopQuery): Promise<ShopProduct[]> {
  const words = query.q.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (await listed()).filter(product => {
    const text = `${product.name} ${product.code} ${product.category}`.toLowerCase();
    return words.every(word => text.includes(word)) && (!query.category || product.category === query.category);
  });
  if (query.sort === 'price-asc') matches.sort((a, b) => a.priceInr - b.priceInr);
  if (query.sort === 'price-desc') matches.sort((a, b) => b.priceInr - a.priceInr);
  return matches;
}

export async function listShopCategories(): Promise<string[]> {
  return Array.from(new Set((await listed()).map(product => product.category))).sort();
}

export async function getShopProduct(code: string): Promise<ShopProduct | null> {
  return (await listed()).find(product => product.code === code.toUpperCase()) ?? null;
}

/** For staff: the product a customer named in an order message, even if it has just left the shop. Its photo needs a staff login. */
export async function getShopProductByCode(code: string): Promise<ShopProduct | null> {
  const product = (await shopSource()).find(item => item.priceInr > 0 && item.code === code.toUpperCase());
  return product ? { ...toPublic(product), photo: product.photoDigest ? productPhotoLink + product.photoDigest : '/ellext-icon.png' } : null;
}

export function parseShopQuery(params: Record<string, string | string[] | undefined>): ShopQuery {
  const read = (key: string) => { const value = params[key]; return (Array.isArray(value) ? value[0] : value) ?? ''; };
  const sort = read('sort') as ShopSort;
  return { q: read('q').trim().slice(0, 100), category: read('category'), sort: shopSorts.includes(sort) ? sort : 'featured' };
}

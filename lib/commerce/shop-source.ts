import 'server-only';

import { queryShopProducts, readSharedProductPhoto } from '@/lib/auth';
import { notListedReason, productCode } from './listing';
import type { ShopProduct } from './types';

type Row = { id: string; name: string; category: string; price: number | null; active: boolean; available: boolean; photo: string | null };

// The only staff data the shop may read. Costs, stock counts, sales and retailer prices stay inside the database.
const SHOP_PRODUCTS = `
  WITH item AS (
    SELECT storage_key, item, position FROM public.dashboard_shared_state, jsonb_array_elements(payload) WITH ORDINALITY AS list(item, position)
    WHERE storage_key IN ('ellextstore:v1:currency-rows', 'ellextstore:v1:product-increases', 'ellextstore:v1:selling-entries')
  ), price AS (
    SELECT item->>'sourceId' AS id, max((item->>'increaseInr')::numeric) AS price FROM item
    WHERE storage_key = 'ellextstore:v1:product-increases' AND jsonb_typeof(item->'increaseInr') = 'number' GROUP BY 1
  ), sold AS (
    SELECT item->>'sourceId' AS id, sum(CASE WHEN jsonb_typeof(item->'soldCount') = 'number' THEN (item->>'soldCount')::numeric ELSE 0 END
      + CASE WHEN jsonb_typeof(item->'retailerSoldCount') = 'number' THEN (item->>'retailerSoldCount')::numeric ELSE 0 END) AS sold FROM item
    WHERE storage_key = 'ellextstore:v1:selling-entries' GROUP BY 1
  )
  SELECT item->>'id' AS id, trim(item->>'description') AS name, COALESCE(NULLIF(trim(item->>'category'), ''), 'Other') AS category,
    price.price::float8 AS price, item->'active' = 'true'::jsonb AS active,
    CASE WHEN jsonb_typeof(item->'productCount') = 'number' THEN (item->>'productCount')::numeric > COALESCE(sold.sold, 0) ELSE false END AS available,
    CASE WHEN left(item->>'image', 40) ~* '^data:image/(jpeg|png|webp|gif|avif|bmp);base64,' THEN encode(sha256(convert_to(item->>'image', 'UTF8')), 'hex') END AS photo
  FROM item LEFT JOIN price ON price.id = item->>'id' LEFT JOIN sold ON sold.id = item->>'id'
  WHERE storage_key = 'ellextstore:v1:currency-rows' AND item->>'id' IS NOT NULL AND trim(item->>'description') <> ''
  ORDER BY position DESC`;

export type SourceProduct = ShopProduct & { listed: boolean; photoDigest: string | null };

async function readProducts(): Promise<SourceProduct[]> {
  const codes = new Set<string>();
  return (await queryShopProducts<Row>(SHOP_PRODUCTS)).flatMap(({ id, name, category, price, active, available, photo }) => {
    const code = productCode(id);
    if (!code || !price || price <= 0 || codes.has(code)) return [];
    codes.add(code);
    return [{ code, name: name.replace(/\s+/g, ' '), category, priceInr: price, photo: `/api/shop/photo/${photo}`, photoDigest: photo, listed: !notListedReason({ id, active, priceInr: price, available, hasPhoto: Boolean(photo) }) }];
  });
}

const FRESH_MS = 60_000;
const RETRY_MS = 15_000;
let saved: { products: SourceProduct[]; until: number } | null = null;
let reading: Promise<SourceProduct[]> | null = null;

/** Every priced product, listed or not. Kept for a minute; when the database fails, the last list is used. */
export async function shopSource(): Promise<SourceProduct[]> {
  if (saved && Date.now() < saved.until) return saved.products;
  reading ??= readProducts().then(products => {
    saved = { products, until: Date.now() + FRESH_MS };
    return products;
  }).catch(error => {
    if (!saved) throw error;
    console.warn('The shop list could not be refreshed; showing the last one.');
    saved.until = Date.now() + RETRY_MS;
    return saved.products;
  }).finally(() => { reading = null; });
  return reading;
}

/** The stored photo, only while its product is listed. */
export async function readListedPhoto(digest: string): Promise<string | null> {
  return (await shopSource()).some(product => product.listed && product.photoDigest === digest) ? readSharedProductPhoto(digest) : null;
}

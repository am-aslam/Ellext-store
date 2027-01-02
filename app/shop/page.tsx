import Link from 'next/link';
import { ProductGrid } from '@/components/shop/product-card';
import { ShopBanners } from '@/components/shop/shop-banner';
import { ProductFilters } from '@/components/shop/product-filters';
import { listShopProducts, parseShopQuery } from '@/lib/commerce/shop-data';

export default async function ShopPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const query = parseShopQuery(searchParams);
  const products = await listShopProducts(query);
  const filtered = Boolean(query.q || query.category);
  return <>
    {!filtered && query.sort === 'featured' && <ShopBanners products={products} />}
    <div className="shop-section">
      <h1>{query.q ? `Results for “${query.q}”` : query.category || 'All products'} <span role="status">{products.length} {products.length === 1 ? 'product' : 'products'}</span></h1>
      <ProductFilters query={query} />
    </div>
    {products.length ? <ProductGrid products={products} priority={4} />
      : <div className="shop-state"><strong>{filtered ? 'No products match your search' : 'No products yet'}</strong><p>{filtered ? 'Try another word or see everything.' : 'Please check back soon.'}</p>{filtered && <Link href="/shop">See all products</Link>}</div>}
  </>;
}

import Link from 'next/link';
import { ProductCard } from '@/components/shop/product-card';
import { ProductFilters } from '@/components/shop/product-filters';
import { listShopCategories, listShopProducts, parseShopQuery } from '@/lib/commerce/shop-data';

export default async function ShopPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const query = parseShopQuery(searchParams);
  const [products, categories] = await Promise.all([listShopProducts(query), listShopCategories()]);
  const filtered = Boolean(query.q || query.category || query.inStock);
  return <>
    <div className="shop-heading"><h1>Shop</h1><p>Clothing and jewellery, ordered over WhatsApp.</p></div>
    <ProductFilters query={query} categories={categories} />
    <p className="shop-count" role="status">{products.length} {products.length === 1 ? 'product' : 'products'}</p>
    {products.length ? <div className="shop-grid">{products.map(product => <ProductCard key={product.id} product={product} />)}</div>
      : <div className="shop-state"><strong>{filtered ? 'No products match your search' : 'No products yet'}</strong><p>{filtered ? 'Try another word or clear the filters.' : 'Please check back soon.'}</p>{filtered && <Link href="/shop">Clear filters</Link>}</div>}
  </>;
}

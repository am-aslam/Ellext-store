import Link from 'next/link';
import { Suspense } from 'react';
import { BrandLogo } from '@/components/brand-logo';
import { listShopCategories } from '@/lib/commerce/shop-data';
import { ShopNav } from './shop-nav';

export async function ShopHeader() {
  // Order tracking must keep working when products cannot be read.
  const categories = await listShopCategories().catch(() => []);
  return <header className="shop-header">
    <Link href="/shop" className="shop-brand"><BrandLogo /></Link>
    <Suspense><ShopNav categories={categories} /></Suspense>
  </header>;
}

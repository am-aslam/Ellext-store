import Link from 'next/link';
import { BrandLogo } from '@/components/brand-logo';

export function ShopHeader() {
  return <header className="shop-header">
    <Link href="/shop" className="shop-brand"><BrandLogo /></Link>
    <span className="shop-demo">Demo data</span>
  </header>;
}

import Link from 'next/link';
import { BrandLogo } from '@/components/brand-logo';

export function ShopHeader() {
  return <header className="shop-header">
    <Link href="/shop" className="shop-brand"><BrandLogo /></Link>
    <nav aria-label="Shop"><span className="shop-demo">Demo data</span><Link href="/shop/track">Track order</Link></nav>
  </header>;
}

'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { ShoppingCart, Truck } from 'lucide-react';
import { useCart } from './use-cart';

export function ShopNav({ categories }: { categories: string[] }) {
  const pathname = usePathname();
  const category = useSearchParams().get('category') ?? '';
  const pieces = useCart().lines.reduce((sum, line) => sum + line.quantity, 0);
  const current = (value: string) => pathname === '/shop' && category === value ? 'page' as const : undefined;
  return <>
    <nav className="shop-nav" aria-label="Categories">
      <Link href="/shop" aria-current={current('')}>All</Link>
      {categories.map(item => <Link key={item} href={`/shop?category=${encodeURIComponent(item)}`} aria-current={current(item)}>{item}</Link>)}
    </nav>
    <div className="shop-actions">
      <Link href="/shop/track" aria-label="Track order" aria-current={pathname === '/shop/track' ? 'page' : undefined}><Truck size={21} /><span>Track order</span></Link>
      <Link href="/shop/cart" aria-label={`Cart, ${pieces} ${pieces === 1 ? 'item' : 'items'}`} aria-current={pathname === '/shop/cart' ? 'page' : undefined}><ShoppingCart size={21} /><span>Cart</span>{pieces > 0 && <b>{pieces}</b>}</Link>
    </div>
  </>;
}

import type { Metadata } from 'next';
import Link from 'next/link';
import { ShopHeader } from '@/components/shop/shop-header';
import { liveSite } from '@/lib/commerce/listing';

export const metadata: Metadata = {
  metadataBase: new URL(liveSite),
  title: 'EllextStore — Shop',
  description: 'Clothing and jewellery from EllextStore.',
  // Hidden from Google until the shop is announced. Remove this line then.
  robots: { index: false, follow: false },
};
// Prices and stock are read when a page is opened, never at build time.
export const dynamic = 'force-dynamic';

export default function ShopLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <div className="shop-page">
    <ShopHeader />
    <main className="shop-main">{children}</main>
    <footer className="shop-footer"><span>© EllextStore</span><nav aria-label="Footer"><Link href="/shop">All products</Link><Link href="/shop/cart">Cart</Link><Link href="/shop/track">Track order</Link></nav></footer>
  </div>;
}

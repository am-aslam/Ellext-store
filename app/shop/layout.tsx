import type { Metadata } from 'next';
import { ShopHeader } from '@/components/shop/shop-header';

export const metadata: Metadata = {
  title: 'EllextStore — Shop',
  description: 'Clothing and jewellery from EllextStore.',
  // Remove once the shop shows real products instead of demo data.
  robots: { index: false, follow: false },
};

export default function ShopLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <div className="shop-page"><ShopHeader /><main className="shop-main">{children}</main><footer className="shop-footer">© EllextStore</footer></div>;
}

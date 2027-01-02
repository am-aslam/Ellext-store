import type { Metadata } from 'next';
import { liveSite } from '@/lib/commerce/listing';

export const metadata: Metadata = { metadataBase: new URL(liveSite), robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

export default function RetailerShopLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return children;
}

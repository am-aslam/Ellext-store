import type { Metadata } from 'next';
import { RetailerShopFrame } from '@/components/shop/retailer-shop-frame';
import { TrackOrder } from '@/components/shop/track-order';
import { getRetailerShop } from '@/lib/commerce/retailer-data';

export const metadata: Metadata = { title: 'Track order' };

export default async function RetailerTrackPage({ params }: { params: { retailer: string } }) {
  // Tracking keeps working after a retailer is switched off or when products cannot be read.
  const shop = await getRetailerShop(params.retailer).catch(() => null);
  return <RetailerShopFrame retailerId={params.retailer} look={shop?.look}><div className="shop-track"><div className="shop-heading"><h1>Track your order</h1></div><TrackOrder /></div></RetailerShopFrame>;
}

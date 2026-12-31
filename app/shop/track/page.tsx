import type { Metadata } from 'next';
import { TrackOrder } from '@/components/shop/track-order';

export const metadata: Metadata = { title: 'Track order — EllextStore' };

export default function TrackPage() {
  return <div className="shop-track"><div className="shop-heading"><h1>Track your order</h1></div><TrackOrder /></div>;
}

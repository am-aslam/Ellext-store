import type { Metadata } from 'next';
import { BrandLogo } from '@/components/brand-logo';
import { RetailerNav } from '@/components/retailers/retailer-nav';
import { SoldAlerts } from '@/components/retailers/sold-alerts';
import { SignOutButton } from '@/components/sign-out-button';

export const metadata: Metadata = { title: 'Retailer panel · EllextStore', robots: { index: false, follow: false } };

// Only the frame. Each page checks the retailer itself with requireRetailer().
export default function RetailerLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <div className="retailer-page">
    <header className="retailer-top"><span className="retailer-logo"><BrandLogo /></span><RetailerNav /><SignOutButton /></header>
    <main className="retailer-main"><SoldAlerts />{children}</main>
  </div>;
}

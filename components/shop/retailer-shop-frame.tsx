import Image from 'next/image';
import Link from 'next/link';
import { Truck } from 'lucide-react';
import { retailerShopPath } from '@/lib/commerce/listing';
import type { ShopLook } from '@/lib/commerce/shop-look';
import { shopColors } from './shop-banner';

/** A retailer's own shop. It never links to the EllextStore shop, where prices differ. */
export function RetailerShopFrame({ retailerId, look, children }: { retailerId: string; look?: ShopLook; children: React.ReactNode }) {
  const home = retailerShopPath(retailerId);
  return <div className="shop-page" style={look && shopColors(look.color)}>
    <header className="shop-header retailer-shop-header">
      {look ? <Link href={home} className="retailer-shop-name">{look.logo && <Image src={look.logo} alt="" width={44} height={44} unoptimized />}{look.name}</Link> : <span />}
      <div className="shop-actions"><Link href={`${home}/track`} aria-label="Track order"><Truck size={21} /><span>Track order</span></Link></div>
    </header>
    <main className="shop-main">{children}</main>
    <footer className="shop-footer"><span>Orders and delivery by EllextStore</span></footer>
  </div>;
}

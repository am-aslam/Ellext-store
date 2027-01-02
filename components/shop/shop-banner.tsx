import type { CSSProperties } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { formatInr } from '@/lib/commerce/format';
import { productPath, retailerLinkPath } from '@/lib/commerce/listing';
import type { ShopLook } from '@/lib/commerce/shop-look';
import type { ShopProduct } from '@/lib/commerce/types';
import { BannerRow } from './banner-row';

/** Every shop style uses these two colours, so changing them recolours the whole page. */
export const shopColors = (color: string) => ({ '--teal': color, '--teal-dark': `color-mix(in srgb, ${color} 82%, black)` }) as CSSProperties;

// Retailers' photos are already small, so they are not resized again.
export function ShopBanner({ look }: { look: ShopLook }) {
  return <div className="shop-banner shop-banner-look">
    {look.cover && <Image src={look.cover} alt="" fill sizes="100vw" priority unoptimized />}
    <div>
      {look.logo && <Image src={look.logo} alt="" width={64} height={64} className="shop-banner-logo" unoptimized />}
      <span><strong>{look.name || 'Your shop name'}</strong>{look.about && <small>{look.about}</small>}</span>
    </div>
  </div>;
}

const MAX_PRODUCTS = 6;

/** Moving banners above the products: in a retailer's shop their own banner first, then the newest products. */
export function ShopBanners({ products, look, retailerId }: { products: ShopProduct[]; look?: ShopLook; retailerId?: string }) {
  if (!look && !products.length) return null;
  return <BannerRow>
    {look && <ShopBanner look={look} />}
    {products.slice(0, MAX_PRODUCTS).map((product, index) => <Link key={product.code} href={retailerId ? retailerLinkPath(product.code, retailerId) : productPath(product.code)} className="shop-banner shop-banner-product">
      <span><small>{product.category}</small><strong>{product.name}</strong><b>{formatInr(product.priceInr)}</b><em>Shop now</em></span>
      <span className="shop-banner-photo"><Image src={product.photo} alt="" fill sizes="(max-width: 700px) 40vw, 260px" priority={index < 2} /></span>
    </Link>)}
  </BannerRow>;
}

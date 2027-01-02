import Image from 'next/image';
import Link from 'next/link';
import { formatInr } from '@/lib/commerce/format';
import { productPath, retailerLinkPath } from '@/lib/commerce/listing';
import type { ShopProduct } from '@/lib/commerce/types';
import { AddToCart } from './add-to-cart';

export function ProductGrid({ products, priority = 0, retailerId }: { products: ShopProduct[]; priority?: number; /** Set in a retailer's own shop, which has no cart. */ retailerId?: string }) {
  return <ul className="shop-grid">{products.map((product, index) => <li key={product.code} className="shop-card">
    <Link href={retailerId ? retailerLinkPath(product.code, retailerId) : productPath(product.code)}>
      <span className="shop-card-image"><Image src={product.photo} alt="" fill sizes="(max-width: 700px) 50vw, 240px" priority={index < priority} /></span>
      <span className="shop-card-category">{product.category}</span>
      <h3>{product.name}</h3>
      <strong>{formatInr(product.priceInr)}</strong>
    </Link>
    {!retailerId && <AddToCart code={product.code} name={product.name} />}
  </li>)}</ul>;
}

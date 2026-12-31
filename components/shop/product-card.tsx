import Image from 'next/image';
import Link from 'next/link';
import { formatInr } from '@/lib/commerce/format';
import { productPath } from '@/lib/commerce/listing';
import type { ShopProduct } from '@/lib/commerce/types';
import { AddToCart } from './add-to-cart';

export function ProductGrid({ products, priority = 0 }: { products: ShopProduct[]; priority?: number }) {
  return <ul className="shop-grid">{products.map((product, index) => <li key={product.code} className="shop-card">
    <Link href={productPath(product.code)}>
      <span className="shop-card-image"><Image src={product.photo} alt="" fill sizes="(max-width: 700px) 50vw, (max-width: 1100px) 33vw, 25vw" priority={index < priority} /></span>
      <span className="shop-card-category">{product.category}</span>
      <h3>{product.name}</h3>
      <strong>{formatInr(product.priceInr)}</strong>
    </Link>
    <AddToCart code={product.code} name={product.name} />
  </li>)}</ul>;
}

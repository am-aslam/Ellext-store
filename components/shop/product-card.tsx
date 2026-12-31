import Image from 'next/image';
import Link from 'next/link';
import { formatInr } from '@/lib/commerce/format';
import type { ShopProduct } from '@/lib/commerce/types';

export function ProductCard({ product }: { product: ShopProduct }) {
  return <Link href={`/shop/${product.slug}`} className="shop-card">
    <span className="shop-card-image"><Image src={product.images[0]} alt="" fill sizes="(max-width: 700px) 50vw, 280px" />{!product.inStock && <span className="shop-stock-badge">Out of stock</span>}</span>
    <span className="shop-card-category">{product.category}</span>
    <h2>{product.name}</h2>
    <strong>{formatInr(product.priceInr)}</strong>
  </Link>;
}

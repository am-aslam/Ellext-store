import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { ProductGallery } from '@/components/shop/product-gallery';
import { WhatsAppOrderButton } from '@/components/shop/whatsapp-order-button';
import { formatInr } from '@/lib/commerce/format';
import { getShopProduct } from '@/lib/commerce/shop-data';

type Props = { params: { slug: string } };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const product = await getShopProduct(params.slug);
  return product ? { title: `${product.name} — EllextStore`, description: product.description, openGraph: { title: product.name, description: product.description, images: product.images.slice(0, 1) } } : { title: 'Product not found — EllextStore' };
}

export default async function ProductPage({ params }: Props) {
  const product = await getShopProduct(params.slug);
  if (!product) notFound();
  return <>
    <Link href="/shop" className="shop-back"><ArrowLeft size={17} /> All products</Link>
    <article className="shop-product">
      <ProductGallery images={product.images} name={product.name} />
      <div className="shop-product-info">
        <span className="shop-card-category">{product.category}</span>
        <h1>{product.name}</h1>
        <strong className="shop-price">{formatInr(product.priceInr)}</strong>
        <p className={product.inStock ? 'shop-in-stock' : 'shop-out-of-stock'}>{product.inStock ? 'In stock' : 'Out of stock'}</p>
        <p>{product.description}</p>
        <p className="shop-code">Code: {product.code}</p>
        <WhatsAppOrderButton product={product} businessNumber={process.env.NEXT_PUBLIC_WHATSAPP_NUMBER} />
      </div>
    </article>
  </>;
}

import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeft } from 'lucide-react';
import { AddToCart } from '@/components/shop/add-to-cart';
import { ProductGrid } from '@/components/shop/product-card';
import { WhatsAppOrderButton } from '@/components/shop/whatsapp-order-button';
import { formatInr } from '@/lib/commerce/format';
import { getShopProduct, listShopProducts, parseShopQuery } from '@/lib/commerce/shop-data';

export const dynamic = 'force-dynamic';

type Props = { params: { slug: string } };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const product = await getShopProduct(params.slug);
  if (!product) return { title: 'Product not found — EllextStore' };
  const description = `${product.category} · ${formatInr(product.priceInr)} · Buy now on EllextStore`;
  return { title: `${product.name} — EllextStore`, description, openGraph: { title: product.name, description, images: [product.photo] } };
}

export default async function ProductPage({ params }: Props) {
  const [product, products] = await Promise.all([getShopProduct(params.slug), listShopProducts(parseShopQuery({}))]);
  if (!product) notFound();
  const others = products.filter(item => item.code !== product.code);
  const more = [...others.filter(item => item.category === product.category), ...others.filter(item => item.category !== product.category)];
  return <>
    <Link href="/shop" className="shop-back"><ChevronLeft size={18} /> All products</Link>
    <section className="shop-product">
      <div className="shop-photo"><Image src={product.photo} alt={product.name} fill sizes="(max-width: 800px) 100vw, 55vw" priority /></div>
      <div className="shop-info">
        <span className="shop-card-category">{product.category}</span>
        <h1>{product.name}</h1>
        <strong className="shop-price">{formatInr(product.priceInr)}</strong>
        <div className="shop-buy">
          <WhatsAppOrderButton items={[{ ...product, quantity: 1 }]} businessNumber={process.env.NEXT_PUBLIC_WHATSAPP_NUMBER} />
          <AddToCart code={product.code} name={product.name} />
        </div>
        <dl className="shop-facts">
          <div><dt>Availability</dt><dd className="shop-in-stock">In stock</dd></div>
          <div><dt>Category</dt><dd>{product.category}</dd></div>
          <div><dt>Product code</dt><dd>{product.code}</dd></div>
        </dl>
      </div>
    </section>
    {more.length > 0 && <section><div className="shop-section"><h2>More products</h2></div><ProductGrid products={more} /></section>}
  </>;
}

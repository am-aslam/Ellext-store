import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeft } from 'lucide-react';
import { ProductGrid } from '@/components/shop/product-card';
import { RetailerShopFrame } from '@/components/shop/retailer-shop-frame';
import { WhatsAppOrderButton } from '@/components/shop/whatsapp-order-button';
import { formatInr } from '@/lib/commerce/format';
import { retailerShopPath } from '@/lib/commerce/listing';
import { getRetailerShop } from '@/lib/commerce/retailer-data';

type Props = { params: { retailer: string; code: string } };

async function find({ retailer, code }: Props['params']) {
  const shop = await getRetailerShop(retailer);
  const product = shop?.products.find(item => item.code === code.toUpperCase());
  return shop && product ? { shop, product } : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const found = await find(params);
  if (!found) return { title: 'Product not found' };
  const { shop, product } = found;
  const description = `${product.category} · ${formatInr(product.priceInr)} · Buy now from ${shop.look.name}`;
  return { title: `${product.name} — ${shop.look.name}`, description, openGraph: { title: product.name, description, images: [product.photo] } };
}

export default async function RetailerProductPage({ params }: Props) {
  const found = await find(params);
  if (!found) notFound();
  const { shop, product } = found;
  const more = shop.products.filter(item => item.code !== product.code);
  return <RetailerShopFrame retailerId={params.retailer} look={shop.look}>
    <Link href={retailerShopPath(params.retailer)} className="shop-back"><ChevronLeft size={18} /> All products</Link>
    <section className="shop-product">
      <div className="shop-photo"><Image src={product.photo} alt={product.name} fill sizes="(max-width: 800px) 100vw, 55vw" priority /></div>
      <div className="shop-info">
        <span className="shop-card-category">{product.category}</span>
        <h1>{product.name}</h1>
        <strong className="shop-price">{formatInr(product.priceInr)}</strong>
        <div className="shop-buy"><WhatsAppOrderButton items={[{ ...product, quantity: 1 }]} businessNumber={process.env.NEXT_PUBLIC_WHATSAPP_NUMBER} retailerId={params.retailer} /></div>
        <dl className="shop-facts">
          <div><dt>Availability</dt><dd className="shop-in-stock">In stock</dd></div>
          <div><dt>Category</dt><dd>{product.category}</dd></div>
          <div><dt>Product code</dt><dd>{product.code}</dd></div>
        </dl>
      </div>
    </section>
    {more.length > 0 && <section><div className="shop-section"><h2>More products</h2></div><ProductGrid products={more} retailerId={params.retailer} /></section>}
  </RetailerShopFrame>;
}

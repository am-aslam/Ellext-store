import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ProductGrid } from '@/components/shop/product-card';
import { RetailerShopFrame } from '@/components/shop/retailer-shop-frame';
import { ShopBanners } from '@/components/shop/shop-banner';
import { getRetailerShop } from '@/lib/commerce/retailer-data';

type Props = { params: { retailer: string } };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const shop = await getRetailerShop(params.retailer);
  if (!shop) return { title: 'Shop not found' };
  const { name, about, cover, logo } = shop.look;
  const photo = cover ?? logo;
  return { title: name, description: about || undefined, openGraph: { title: name, description: about || undefined, images: photo ? [photo] : [] } };
}

export default async function RetailerShopPage({ params }: Props) {
  const shop = await getRetailerShop(params.retailer);
  if (!shop) notFound();
  const { look, products } = shop;
  return <RetailerShopFrame retailerId={params.retailer} look={look}>
    <ShopBanners products={products} look={look} retailerId={params.retailer} />
    <div className="shop-section"><h1>All products <span>{products.length} {products.length === 1 ? 'product' : 'products'}</span></h1></div>
    {products.length ? <ProductGrid products={products} priority={4} retailerId={params.retailer} /> : <div className="shop-state"><strong>No products yet</strong><p>Please check back soon.</p></div>}
  </RetailerShopFrame>;
}

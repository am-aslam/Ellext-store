import type { Metadata } from 'next';
import { CartView } from '@/components/shop/cart-view';
import { listShopProducts, parseShopQuery } from '@/lib/commerce/shop-data';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Your cart — EllextStore' };

export default async function CartPage() {
  // shortcut: sends the whole public list and the browser picks its cart from it. Look up by code when there are hundreds.
  const products = await listShopProducts(parseShopQuery({}));
  return <><div className="shop-heading"><h1>Your cart</h1></div><CartView products={products} businessNumber={process.env.NEXT_PUBLIC_WHATSAPP_NUMBER} /></>;
}

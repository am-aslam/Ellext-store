import { ShareShop } from '@/components/retailers/share-shop';
import { ShopEditor } from '@/components/retailers/shop-editor';
import { getShopLook } from '@/lib/commerce/retailer-shop';
import { requireRetailer } from '../access';

export const dynamic = 'force-dynamic';

export default async function RetailerShopSettingsPage() {
  const retailer = await requireRetailer();
  const look = await getShopLook(retailer);
  return <>
    <header className="app-header"><div><h1>My shop</h1><p>Choose how your shop looks to customers.</p></div></header>
    <ShareShop retailerId={retailer.id} name={look.name} />
    <ShopEditor look={look} />
  </>;
}

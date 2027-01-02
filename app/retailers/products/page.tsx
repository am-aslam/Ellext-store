import Image from 'next/image';
import { ShareProduct } from '@/components/retailers/share-product';
import { ShareShop } from '@/components/retailers/share-shop';
import { formatInr } from '@/lib/commerce/format';
import { listRetailerProducts } from '@/lib/commerce/retailer-data';
import { getShopLook } from '@/lib/commerce/retailer-shop';
import { requireRetailer } from '../access';

export const dynamic = 'force-dynamic';

export default async function RetailerProductsPage() {
  const retailer = await requireRetailer();
  const [products, look] = await Promise.all([listRetailerProducts(retailer), getShopLook(retailer)]);
  return <>
    <header className="app-header"><div><h1>Products</h1><p>Add your amount, then share the link. Customers see only the full price, and your shop shows every product you added an amount to.</p></div></header>
    <ShareShop retailerId={retailer.id} name={look.name} />
    <section className="app-panel" aria-label="Products">
      {products.length ? <ul className="shop-grid">{products.map(product => <li key={product.code} className="shop-card">
        <span className="shop-card-image"><Image src={product.photo} alt="" fill sizes="(max-width: 700px) 50vw, 240px" /></span>
        <span className="shop-card-category">{product.category}</span>
        <h3>{product.name}</h3>
        <strong>{formatInr(product.baseInr)}</strong>
        <small className="retailer-price-note">{product.amountInr === null ? 'Your amount is not added yet' : `You add ${formatInr(product.amountInr)} · customer pays ${formatInr(product.baseInr + product.amountInr)}`}</small>
        <ShareProduct product={product} retailerId={retailer.id} shopName={look.name} />
      </li>)}</ul> : <p>No products yet. They show here when EllextStore sets a retailer amount.</p>}
    </section>
  </>;
}

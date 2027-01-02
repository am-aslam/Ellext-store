import Link from 'next/link';
import { OrderStatusBadge } from '@/components/orders/order-status-badge';
import { formatInr } from '@/lib/commerce/format';
import { formatDateTime } from '@/lib/commerce/messaging';
import { readRetailerSales } from '@/lib/commerce/order-data';
import { sumRetailerSales } from '@/lib/commerce/orders';
import { requireRetailer } from './access';

export const dynamic = 'force-dynamic';

export default async function RetailerPage() {
  const retailer = await requireRetailer();
  const sales = await readRetailerSales(retailer.id);
  const totals = sumRetailerSales(sales);
  return <>
    <header className="app-header"><div><h1>{retailer.name}</h1><p>Sales from the links you shared.</p></div><Link href="/retailers/products" className="app-button">Share products</Link></header>
    <section className="app-stats" aria-label="Your sales">
      <article><span>Items sold</span><strong>{totals.pieces.toLocaleString('en-IN')}</strong><small>Cancelled orders are not counted</small></article>
      <article><span>Customers paid</span><strong>{formatInr(totals.companyInr + totals.shareInr)}</strong><small>Your share and EllextStore’s</small></article>
      <article><span>Your share</span><strong>{formatInr(totals.shareInr)}</strong><small>The amount you added</small></article>
      <article><span>EllextStore share</span><strong>{formatInr(totals.companyInr)}</strong><small>The retailer price</small></article>
    </section>
    <section className="app-panel" aria-labelledby="retailer-sales"><h2 id="retailer-sales">Your sales</h2>
      {sales.length ? <ul className="retailer-sales">{sales.slice(0, 50).map(sale => <li key={`${sale.number}-${sale.code}`}>
        <span><b>{sale.name}</b><small>{sale.number} · {formatDateTime(sale.at)} · {sale.quantity} × {formatInr(sale.companyInr + sale.shareInr)}</small></span>
        <OrderStatusBadge status={sale.status} />
        <strong>{formatInr(sale.shareInr * sale.quantity)}<small>your share</small></strong>
      </li>)}</ul> : <p>No sales yet. Share a product link, and orders from it will show here once EllextStore confirms them.</p>}
    </section>
    <section className="app-panel" aria-labelledby="retailer-profile"><h2 id="retailer-profile">Your details</h2>
      <dl className="retailer-details"><div><dt>Name</dt><dd>{retailer.name}</dd></div><div><dt>Email</dt><dd>{retailer.email}</dd></div><div><dt>Phone</dt><dd>{retailer.phone}</dd></div></dl>
      <p>To change these details, contact EllextStore.</p>
    </section>
  </>;
}

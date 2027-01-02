import { Store } from 'lucide-react';
import { formatInr } from '@/lib/commerce/format';
import { readRetailerSales, type RetailerSale } from '@/lib/commerce/order-data';
import { sumRetailerSales } from '@/lib/commerce/orders';

/** Staff only: what each retailer's shared links sold, and how the money is split. */
export async function RetailerSalesPanel() {
  const sales = await readRetailerSales().catch(() => null);
  const byRetailer = new Map<string, RetailerSale[]>();
  for (const sale of sales ?? []) if (sale.status !== 'cancelled') byRetailer.set(sale.retailerId, [...byRetailer.get(sale.retailerId) ?? [], sale]);
  const total = sumRetailerSales(sales ?? []);
  return <section className="app-panel" aria-labelledby="retailer-shares">
    <div className="app-panel-heading"><div><span className="app-icon"><Store size={16} /></span><div><h2 id="retailer-shares">Sales from retailer links</h2><p>Collected amount counts only the EllextStore share</p></div></div></div>
    {!sales ? <p role="alert">Retailer sales could not be loaded. Refresh to try again.</p> : !byRetailer.size ? <p>No sales from retailer links yet.</p>
      : <div className="retailer-table"><table><thead><tr><th scope="col">Retailer</th><th scope="col">Items</th><th scope="col">Customers paid</th><th scope="col">EllextStore share</th><th scope="col">Retailer share</th></tr></thead>
        <tbody>{[...Array.from(byRetailer.values(), list => ({ id: list[0].retailerId, name: list[0].retailerName, ...sumRetailerSales(list) })), { id: 'total', name: 'Total', ...total }].map(row => <tr key={row.id}>
          <th scope="row">{row.name}</th><td>{row.pieces.toLocaleString('en-IN')}</td><td>{formatInr(row.companyInr + row.shareInr)}</td><td>{formatInr(row.companyInr)}</td><td>{formatInr(row.shareInr)}</td></tr>)}</tbody></table></div>}
  </section>;
}

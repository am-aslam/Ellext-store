'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChartNoAxesColumnIncreasing, ShoppingBag } from 'lucide-react';
import { isStoredCurrencyRows, isStoredProductIncreases, isStoredSellingEntries, storageKeys, type CurrencyRow, type ProductIncrease, type SellingEntry } from '@/lib/storage';
import { getSharedDataDiagnostics, loadDashboardOverview, readCachedSharedDashboardValue, reconcileSharedReferences } from '@/lib/shared-dashboard';
import { calculateDashboardSales } from '@/lib/financial-calculations';

type DashboardSale = ReturnType<typeof calculateDashboardSales>['rows'][number];
type DashboardData = ReturnType<typeof calculateDashboardSales>;
const emptyDashboard: DashboardData = { rows: [], sold: 0, available: 0, collected: null };
const formatInr = (amount: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(amount);
const formatDate = (date: string) => new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(date));

function readSavedCopy() {
  const { rows, increases, sales } = reconcileSharedReferences(
    readCachedSharedDashboardValue(storageKeys.currencyRows, isStoredCurrencyRows) ?? [],
    readCachedSharedDashboardValue(storageKeys.productIncreases, isStoredProductIncreases) ?? [],
    readCachedSharedDashboardValue(storageKeys.sellingEntries, isStoredSellingEntries) ?? [],
  );
  return { rows, increases, sales, hasExcludedRecords: getSharedDataDiagnostics().some(issue => issue.status !== 'financial_calculation_incomplete') };
}

export default function Dashboard({ isSuperAdmin }: { isSuperAdmin: boolean }) {
  const [data, setData] = useState<DashboardData>(emptyDashboard);
  const [syncWarning, setSyncWarning] = useState('');
  const [loaded, setLoaded] = useState(false);
  const reload = useCallback(async () => {
    let rows: CurrencyRow[];
    let increases: ProductIncrease[];
    let sales: SellingEntry[];
    let sharedReadError = '';
    let hasExcludedRecords = false;
    try {
      const overview = await loadDashboardOverview();
      rows = overview.rows;
      increases = overview.increases;
      sales = overview.sales;
      hasExcludedRecords = overview.validationIssues.some(issue => issue.status !== 'financial_calculation_incomplete');
    } catch (cause) {
      sharedReadError = cause instanceof Error ? cause.message : 'Shared data request failed.';
      ({ rows, increases, sales, hasExcludedRecords } = readSavedCopy());
    }
    setData(calculateDashboardSales(rows, increases, sales, hasExcludedRecords));
    setSyncWarning(sharedReadError ? `${sharedReadError} Showing this browser’s cached data only; unsynced changes are not visible to other accounts.` : '');
    setLoaded(true);
  }, []);
  useEffect(() => {
    // Show this browser's saved copy at once, then refresh it from the server.
    const saved = readSavedCopy();
    setData(calculateDashboardSales(saved.rows, saved.increases, saved.sales, saved.hasExcludedRecords));
    void reload();
    window.addEventListener('storage', reload);
    window.addEventListener('focus', reload);
    const interval = window.setInterval(() => void reload(), 15000);
    return () => {
      window.removeEventListener('storage', reload);
      window.removeEventListener('focus', reload);
      window.clearInterval(interval);
    };
  }, [reload]);

  const totalProducts = useMemo(() => data.rows.reduce((total, item) => total + item.row.productCount, 0), [data.rows]);
  const collectedRows = [...data.rows].filter(item => item.collected !== null && item.collected > 0).sort((a, b) => (b.collected ?? 0) - (a.collected ?? 0)).slice(0, 6);
  const soldRows = [...data.rows].filter(item => item.sold > 0).sort((a, b) => b.sold - a.sold).slice(0, 6);
  const salesLogs = [...data.rows].filter(item => item.hasLog).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).slice(0, 8);
  const maxCollected = Math.max(...collectedRows.map(item => item.collected ?? 0), 0);
  const maxSold = Math.max(...soldRows.map(item => item.sold), 0);

  return <main className="app-main" data-wait={!loaded && !data.rows.length}>
    <header className="app-header"><div><h1>Dashboard</h1><p>Sales performance from your Selling Details.</p></div><Link href="/selling-details" className="app-button"><ChartNoAxesColumnIncreasing size={17} /> View selling details</Link></header>
    {syncWarning && <div className="app-warning" role="alert"><strong>Company data is not syncing</strong><span>{syncWarning}</span>{isSuperAdmin && <Link href="/super-admin">Check Supabase status</Link>}</div>}

    <section className="app-stats" aria-label="Sales summary">
      <article><span>Collected amount</span><strong>{data.collected === null ? '—' : formatInr(data.collected)}</strong><small>{data.collected === null ? 'Set company selling amounts in Product Percentage' : 'Sold items × company selling amount'}</small></article>
      <article><span>Items sold</span><strong>{data.sold.toLocaleString('en-IN')}</strong><small>Recorded in Selling Details</small></article>
      <article><span>Products available</span><strong>{data.available.toLocaleString('en-IN')}</strong><small>Across {data.rows.length.toLocaleString('en-IN')} active product rows</small></article>
      <article><span>Products tracked</span><strong>{totalProducts.toLocaleString('en-IN')}</strong><small>From Currency Exchange</small></article>
    </section>

    <section className="dashboard-analytics" aria-label="Sales charts and log">
      <div className="dashboard-chart-stack">
        <article className="app-panel">
          <div className="app-panel-heading"><div><span className="app-icon"><ChartNoAxesColumnIncreasing size={16} /></span><div><h2>Collected by product</h2><p>Sales value from sold items</p></div></div><strong>{data.collected === null ? '—' : formatInr(data.collected)}</strong></div>
          {data.collected === null ? <div className="dashboard-chart-empty">Set company selling amounts in Product Percentage to chart collected sales.</div> : collectedRows.length ? <div className="dashboard-bars">{collectedRows.map(item => <div className="dashboard-bar-row" key={item.row.id}><span title={item.row.description}>{item.row.description}</span><div className="dashboard-bar-track" role="progressbar" aria-label={`Collected value for ${item.row.description}`} aria-valuemin={0} aria-valuemax={maxCollected} aria-valuenow={item.collected ?? 0}><i style={{ width: `${maxCollected ? Math.max(3, (item.collected ?? 0) / maxCollected * 100) : 0}%` }} /></div><b>{formatInr(item.collected ?? 0)}</b></div>)}</div> : <div className="dashboard-chart-empty">Sold items will appear here when sales are recorded.</div>}
        </article>
        <article className="app-panel">
          <div className="app-panel-heading"><div><span className="app-icon"><ShoppingBag size={16} /></span><div><h2>Items sold by product</h2><p>Sold units from Selling Details</p></div></div><strong>{data.sold.toLocaleString('en-IN')}</strong></div>
          {soldRows.length ? <div className="dashboard-bars">{soldRows.map(item => <div className="dashboard-bar-row" key={item.row.id}><span title={item.row.description}>{item.row.description}</span><div className="dashboard-bar-track" role="progressbar" aria-label={`Sold count for ${item.row.description}`} aria-valuemin={0} aria-valuemax={maxSold} aria-valuenow={item.sold}><i style={{ width: `${maxSold ? Math.max(3, item.sold / maxSold * 100) : 0}%` }} /></div><b>{item.sold.toLocaleString('en-IN')}</b></div>)}</div> : <div className="dashboard-chart-empty">Sold item counts will appear here once entered.</div>}
        </article>
      </div>
      <aside className="app-panel dashboard-log-card" aria-labelledby="dashboard-log-title">
        <div className="app-panel-heading"><div><span className="app-icon"><ChartNoAxesColumnIncreasing size={15} /></span><div><h2 id="dashboard-log-title">Recent sales log</h2><p>Latest saved sales entries</p></div></div><Link href="/selling-details" aria-label="Open all selling details">See all <span aria-hidden>→</span></Link></div>
        {salesLogs.length ? <div className="dashboard-log-list">{salesLogs.map(item => <article className="dashboard-log-item" key={item.row.id}><span className="dashboard-log-image" aria-hidden><ShoppingBag size={16} /></span><div className="dashboard-log-copy"><b title={item.row.description}>{item.row.description}</b><small>{formatDate(item.updatedAt)} · {item.sold.toLocaleString('en-IN')} sold</small></div><strong>{item.collected === null ? '—' : formatInr(item.collected)}</strong></article>)}</div> : <div className="dashboard-log-empty"><span className="dashboard-empty-icon"><ChartNoAxesColumnIncreasing size={18} /></span><b>No sales log yet</b><p>Saved sold counts will show here.</p><Link href="/selling-details">Record sales</Link></div>}
      </aside>
    </section>
  </main>;
}

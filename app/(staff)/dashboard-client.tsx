'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChartNoAxesColumnIncreasing, ShoppingBag } from 'lucide-react';
import { isStoredCurrencyRows, isStoredProductIncreases, isStoredSellingEntries, storageKeys } from '@/lib/storage';
import { blocksTotals, getSharedDataDiagnostics, loadDashboardOverview, onlineUnavailable, readCachedOnlineSales, readCachedSharedDashboardValue, reconcileSharedReferences } from '@/lib/shared-dashboard';
import { calculateDashboardSales, countOrDash, deletedNote, salesSplit } from '@/lib/financial-calculations';

type DashboardData = ReturnType<typeof calculateDashboardSales> & { deletedUnits: number };
const emptyDashboard: DashboardData = { rows: [], manual: 0, retailer: 0, online: null, sold: null, available: null, collected: null, deletedUnits: 0 };
const formatInr = (amount: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(amount);
const formatDate = (date: string) => new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(date));

function readSavedCopy(online = readCachedOnlineSales()): DashboardData {
  const { rows, increases, sales, deletedUnits } = reconcileSharedReferences(
    readCachedSharedDashboardValue(storageKeys.currencyRows, isStoredCurrencyRows) ?? [],
    readCachedSharedDashboardValue(storageKeys.productIncreases, isStoredProductIncreases) ?? [],
    readCachedSharedDashboardValue(storageKeys.sellingEntries, isStoredSellingEntries) ?? [],
    { online },
  );
  return { ...calculateDashboardSales(rows, increases, sales, online, getSharedDataDiagnostics().some(blocksTotals)), deletedUnits };
}

export default function Dashboard({ isSuperAdmin, retailerSales }: { isSuperAdmin: boolean; retailerSales: React.ReactNode }) {
  const [data, setData] = useState<DashboardData>(emptyDashboard);
  const [syncWarning, setSyncWarning] = useState('');
  const [loaded, setLoaded] = useState(false);
  const reload = useCallback(async () => {
    let sharedReadError = '';
    try {
      const { rows, increases, sales, online, deletedUnits, validationIssues } = await loadDashboardOverview();
      setData({ ...calculateDashboardSales(rows, increases, sales, online, validationIssues.some(blocksTotals)), deletedUnits });
    } catch (cause) {
      sharedReadError = cause instanceof Error ? cause.message : 'Shared data request failed.';
      // Saved order totals may be too low by now, so they are hidden.
      setData(readSavedCopy(null));
    }
    setSyncWarning(sharedReadError ? `${sharedReadError} Showing this browser’s cached data only; unsynced changes are not visible to other accounts.` : '');
    setLoaded(true);
  }, []);
  useEffect(() => {
    // Show this browser's saved copy at once, then refresh it from the server.
    setData(readSavedCopy());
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

  const activeRows = useMemo(() => data.rows.filter(item => item.row.active), [data.rows]);
  const totalProducts = activeRows.reduce((total, item) => total + item.row.productCount, 0);
  const unknown = data.online === null && (loaded ? onlineUnavailable : 'Loading…');
  const soldItems = unknown ? [] : data.rows;
  const collectedRows = [...soldItems].filter(item => item.collected !== null && item.collected > 0).sort((a, b) => (b.collected ?? 0) - (a.collected ?? 0)).slice(0, 6);
  const soldRows = [...soldItems].filter(item => item.sold > 0).sort((a, b) => b.sold - a.sold).slice(0, 6);
  const salesLogs = soldItems.flatMap(item => item.updatedAt ? [{ ...item, updatedAt: item.updatedAt }] : []).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).slice(0, 8);
  const maxCollected = Math.max(...collectedRows.map(item => item.collected ?? 0), 0);
  const maxSold = Math.max(...soldRows.map(item => item.sold), 0);

  return <main className="app-main" data-wait={!loaded && !data.rows.length}>
    <header className="app-header"><div><h1>Dashboard</h1><p>Sales performance from your Selling Details.</p></div><Link href="/selling-details" className="app-button"><ChartNoAxesColumnIncreasing size={17} /> View selling details</Link></header>
    {syncWarning && <div className="app-warning" role="alert"><strong>Company data is not syncing</strong><span>{syncWarning}</span>{isSuperAdmin && <Link href="/super-admin">Check Supabase status</Link>}</div>}

    <section className="app-stats" aria-label="Sales summary">
      <article><span>Collected amount</span><strong>{data.collected === null ? '—' : formatInr(data.collected)}</strong><small>{unknown ? unknown : data.collected === null ? 'Set company selling amounts in Product Percentage' : 'Manual and retailer sales, and online orders'}</small></article>
      <article><span>Items sold</span><strong>{countOrDash(data.sold)}</strong><small>{salesSplit(data)}</small>{data.deletedUnits > 0 && <small>{deletedNote(data.deletedUnits)}</small>}</article>
      <article><span>Products available</span><strong>{countOrDash(data.available)}</strong><small>Across {activeRows.length.toLocaleString('en-IN')} active product rows</small></article>
      <article><span>Products tracked</span><strong>{totalProducts.toLocaleString('en-IN')}</strong><small>From Currency Exchange</small></article>
    </section>

    <section className="dashboard-analytics" aria-label="Sales charts and log">
      <div className="dashboard-chart-stack">
        <article className="app-panel">
          <div className="app-panel-heading"><div><span className="app-icon"><ChartNoAxesColumnIncreasing size={16} /></span><div><h2>Collected by product</h2><p>Sales value from sold items</p></div></div><strong>{data.collected === null ? '—' : formatInr(data.collected)}</strong></div>
          {unknown ? <div className="dashboard-chart-empty">{unknown}</div> : data.collected === null ? <div className="dashboard-chart-empty">Set company selling amounts in Product Percentage to chart collected sales.</div> : collectedRows.length ? <div className="dashboard-bars">{collectedRows.map(item => <div className="dashboard-bar-row" key={item.row.id}><span title={item.row.description}>{item.row.description}</span><div className="dashboard-bar-track" role="progressbar" aria-label={`Collected value for ${item.row.description}`} aria-valuemin={0} aria-valuemax={maxCollected} aria-valuenow={item.collected ?? 0}><i style={{ width: `${maxCollected ? Math.max(3, (item.collected ?? 0) / maxCollected * 100) : 0}%` }} /></div><b>{formatInr(item.collected ?? 0)}</b></div>)}</div> : <div className="dashboard-chart-empty">Sold items will appear here when sales are recorded.</div>}
        </article>
        <article className="app-panel">
          <div className="app-panel-heading"><div><span className="app-icon"><ShoppingBag size={16} /></span><div><h2>Items sold by product</h2><p>Manual, retailer and online</p></div></div><strong>{countOrDash(data.sold)}</strong></div>
          {soldRows.length ? <div className="dashboard-bars">{soldRows.map(item => <div className="dashboard-bar-row" key={item.row.id}><span title={item.row.description}>{item.row.description}</span><div className="dashboard-bar-track" role="progressbar" aria-label={`Sold count for ${item.row.description}`} aria-valuemin={0} aria-valuemax={maxSold} aria-valuenow={item.sold}><i style={{ width: `${maxSold ? Math.max(3, item.sold / maxSold * 100) : 0}%` }} /></div><b>{item.sold.toLocaleString('en-IN')}</b></div>)}</div> : <div className="dashboard-chart-empty">{unknown || 'Sold item counts will appear here once entered.'}</div>}
        </article>
      </div>
      <aside className="app-panel dashboard-log-card" aria-labelledby="dashboard-log-title">
        <div className="app-panel-heading"><div><span className="app-icon"><ChartNoAxesColumnIncreasing size={15} /></span><div><h2 id="dashboard-log-title">Recent sales log</h2><p>Latest saved sales and online orders</p></div></div><Link href="/selling-details" aria-label="Open all selling details">See all <span aria-hidden>→</span></Link></div>
        {salesLogs.length ? <div className="dashboard-log-list">{salesLogs.map(item => <article className="dashboard-log-item" key={item.row.id}><span className="dashboard-log-image" aria-hidden><ShoppingBag size={16} /></span><div className="dashboard-log-copy"><b title={item.row.description}>{item.row.description}</b><small>{formatDate(item.updatedAt)} · {item.sold.toLocaleString('en-IN')} sold</small></div><strong>{item.collected === null ? '—' : formatInr(item.collected)}</strong></article>)}</div> : <div className="dashboard-log-empty"><span className="dashboard-empty-icon"><ChartNoAxesColumnIncreasing size={18} /></span><b>{unknown ? 'Sales log unavailable' : 'No sales log yet'}</b><p>{unknown || 'Saved sales and online orders will show here.'}</p><Link href="/selling-details">Record sales</Link></div>}
      </aside>
    </section>
    {retailerSales}
  </main>;
}

'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Check, ReceiptText, Store, TrendingUp } from 'lucide-react';
import { defaultProductCategories, isStoredCurrencyRate, isStoredCurrencyRows, isStoredExpenseLedger, isStoredProductIncreases, isStoredSellingEntries, readVersioned, readVersionedRaw, storageKeys, writeVersioned, type CurrencyRateSnapshot, type CurrencyRow, type ExpenseLedgerEntry, type OnlineSale, type ProductIncrease, type SellingEntry } from '@/lib/storage';
import { blocksTotals, getSharedDataDiagnostics, loadOnlineSales, loadSharedDashboardValue, onlineUnavailable, readCachedSharedDashboardValue, reconcileSharedReferences } from '@/lib/shared-dashboard';
import { setSharedDataDiagnostics, type SharedDataDiagnostic } from '@/lib/shared-data-diagnostics';
import { productCode } from '@/lib/commerce/listing';
import { calculateCompanyGrowth, countOrDash, deletedNote, salesSplit } from '@/lib/financial-calculations';
import { fetchWithDataLoading } from '@/lib/data-fetch';

const money = (value: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(value);
const moneyOrDash = (value: number | null) => value === null ? '—' : money(value);
const safeLegacyExpenses = (value: unknown): value is { id: string; amount: number; note: string; date: string }[] => Array.isArray(value) && value.every(item => !!item && typeof item === 'object' && typeof item.id === 'string' && Number.isFinite(item.amount) && item.amount >= 0 && typeof item.note === 'string' && typeof item.date === 'string' && Number.isFinite(Date.parse(item.date)));

export default function CompanyGrowthClient({ userName }: { userName: string }) {
  const [rows, setRows] = useState<CurrencyRow[]>([]);
  const [expenses, setExpenses] = useState<ExpenseLedgerEntry[]>([]);
  const [legacyExpenses, setLegacyExpenses] = useState<{ id: string; amount: number; note: string; date: string }[]>([]);
  const [rate, setRate] = useState<CurrencyRateSnapshot | null>(null);
  const [increases, setIncreases] = useState<ProductIncrease[]>([]);
  const [sales, setSales] = useState<SellingEntry[]>([]);
  const [online, setOnline] = useState<OnlineSale[] | null>(null);
  const [deletedUnits, setDeletedUnits] = useState(0);
  const [ready, setReady] = useState(false);
  const [storageHealthy, setStorageHealthy] = useState(true);
  const [notice, setNotice] = useState('');
  const [validationIssues, setValidationIssues] = useState<SharedDataDiagnostic[]>([]);
  const [expenseDataKnown, setExpenseDataKnown] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async <T,>(key: typeof storageKeys.currencyRows | typeof storageKeys.currencyRate | typeof storageKeys.productIncreases | typeof storageKeys.sellingEntries, validate: (value: unknown) => value is T, fallback: T): Promise<T> => {
      try { return await loadSharedDashboardValue(key, validate) ?? fallback; }
      catch { if (active) { setStorageHealthy(false); setNotice('Shared company data is unavailable. Showing saved data on this device.'); } return readCachedSharedDashboardValue(key, validate) ?? fallback; }
    };
    void (async () => {
      const ledgerRequest = fetchWithDataLoading('/api/expense-ledger', { cache: 'no-store' });
      const statusRequest = fetchWithDataLoading('/api/auth/status', { cache: 'no-store' });
      // Both are awaited below, inside their own error handling.
      ledgerRequest.catch(() => {}); statusRequest.catch(() => {});
      const [savedRows, savedRate, savedIncreases, savedSales, savedOnline] = await Promise.all([
        load(storageKeys.currencyRows, isStoredCurrencyRows, [] as CurrencyRow[]),
        load(storageKeys.currencyRate, isStoredCurrencyRate, null),
        load(storageKeys.productIncreases, isStoredProductIncreases, [] as ProductIncrease[]),
        load(storageKeys.sellingEntries, isStoredSellingEntries, [] as SellingEntry[]),
        loadOnlineSales(),
      ]);
      if (!active) return;
      const safeRead = reconcileSharedReferences(savedRows, savedIncreases, savedSales, { rateAvailable: savedRate !== null, online: savedOnline });
      if (!savedOnline) setNotice(onlineUnavailable);
      setOnline(savedOnline); setDeletedUnits(safeRead.deletedUnits); setRows(safeRead.rows); setRate(savedRate); setIncreases(safeRead.increases); setSales(safeRead.sales);
      const rawLegacyExpenses = readVersionedRaw(storageKeys.companyExpenses);
      const savedLegacyExpenses = rawLegacyExpenses !== null && safeLegacyExpenses(rawLegacyExpenses) ? rawLegacyExpenses : [];
      setLegacyExpenses(savedLegacyExpenses);
      if (rawLegacyExpenses !== null && !safeLegacyExpenses(rawLegacyExpenses)) {
        setSharedDataDiagnostics('legacy-company-expenses', [{ dataset: storageKeys.companyExpenses, recordIndex: null, field: '$', rule: 'invalid_legacy_expense_snapshot', status: 'financial_calculation_incomplete' }]);
      } else if (savedLegacyExpenses.length > 0) {
        setSharedDataDiagnostics('legacy-company-expenses', [{ dataset: storageKeys.companyExpenses, recordIndex: null, field: '$', rule: 'browser_local_legacy_expenses_not_shared', status: 'financial_calculation_incomplete' }]);
      } else setSharedDataDiagnostics('legacy-company-expenses', []);
      setExpenses(readVersioned(storageKeys.expenseLedger, isStoredExpenseLedger) ?? []);
      try {
        const response = await ledgerRequest;
        if (!response.ok) throw new Error('Expense service unavailable');
        const result = await response.json() as { entries?: ExpenseLedgerEntry[] };
        if (Array.isArray(result.entries) && isStoredExpenseLedger(result.entries)) {
          const pending = (readVersioned(storageKeys.expenseLedger, isStoredExpenseLedger) ?? []).filter(entry => entry.localOnly);
          const combined = [...pending, ...result.entries].filter((entry, index, all) => all.findIndex(candidate => candidate.id === entry.id) === index);
          if (active) setExpenses(combined);
          writeVersioned(storageKeys.expenseLedger, combined);
          if (active) setExpenseDataKnown(pending.length === 0);
          setSharedDataDiagnostics('expense-ledger', pending.length === 0 ? [] : [{ dataset: storageKeys.expenseLedger, recordIndex: null, field: 'localOnly', rule: 'unsynced_expense_draft_excluded_from_company_totals', status: 'financial_calculation_incomplete' }]);
        } else {
          if (active) setExpenseDataKnown(false);
          setSharedDataDiagnostics('expense-ledger', [{ dataset: storageKeys.expenseLedger, recordIndex: null, field: '$', rule: 'invalid_expense_ledger_snapshot', status: 'financial_calculation_incomplete' }]);
        }
      } catch { if (active) { setNotice('Could not refresh the shared expense ledger; showing saved records.'); setExpenseDataKnown(false); } setSharedDataDiagnostics('expense-ledger', [{ dataset: storageKeys.expenseLedger, recordIndex: null, field: '$', rule: 'expense_ledger_unavailable', status: 'financial_calculation_incomplete' }]); }
      if (active) { setValidationIssues(getSharedDataDiagnostics()); setReady(true); }
      try {
        const response = await statusRequest;
        if (response.ok) { const status = await response.json() as { mode?: string }; if (active) setStorageHealthy(status.mode === 'supabase'); }
      } catch { if (active) setStorageHealthy(false); }
    })();
    return () => { active = false; };
  }, []);
  const metrics = useMemo(() => {
    const active = rows.filter(row => row.active);
    const excludedCoreRecords = validationIssues.some(blocksTotals);
    const legacyExpenseUnknown = validationIssues.some(issue => issue.dataset === storageKeys.companyExpenses);
    const ledgerExpenses = expenseDataKnown ? expenses.reduce((sum, item) => sum + item.amount, 0) : null;
    const operatingExpenses = ledgerExpenses === null || legacyExpenseUnknown ? null : ledgerExpenses + legacyExpenses.reduce((sum, item) => sum + item.amount, 0);
    const summary = calculateCompanyGrowth({ rows, increases, sales, online, rate, operatingExpenses, ledgerExpenses, hasExcludedRecords: excludedCoreRecords });
    const entryById = new Map(sales.map(item => [item.sourceId, item]));
    const codes = new Set(rows.map(row => productCode(row.id)));
    const extraCategories = Array.from(new Set(active.map(row => row.category).filter((category): category is string => !!category && !defaultProductCategories.includes(category))));
    const byCategory = [...defaultProductCategories, ...extraCategories].map(category => ({ category, stock: summary.products.reduce((sum, item) => item.row.active && (item.row.category ?? 'Ring') === category ? sum + item.left : sum, 0) })).filter(item => item.stock > 0 || active.some(row => (row.category ?? 'Ring') === item.category));
    const months = Array.from({ length: 6 }, (_, index) => {
      const date = new Date(); date.setDate(1); date.setMonth(date.getMonth() - (5 - index));
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      // Manual and retailer counts carry only their last edit date; online orders have their own month.
      const amounts = summary.products.flatMap(item => {
        const entry = entryById.get(item.row.id);
        return [
          entry?.updatedAt.slice(0, 7) === key ? item.manualInr : 0,
          (entry?.retailerUpdatedAt ?? entry?.updatedAt)?.slice(0, 7) === key ? item.retailerInr : 0,
        ];
      }).concat((online ?? []).filter(item => item.month === key && codes.has(item.code)).map(item => item.amountInr));
      const monthlyRevenue = excludedCoreRecords || !online ? null : amounts.reduce((total, amount) => total === null || amount === null ? null : total + amount, 0);
      return { label: new Intl.DateTimeFormat('en-IN', { month: 'short' }).format(date), revenue: monthlyRevenue };
    });
    return { ...summary, byCategory, months };
  }, [rows, increases, sales, online, expenses, legacyExpenses, rate, validationIssues, expenseDataKnown]);
  const maxRevenue = Math.max(...metrics.months.map(item => item.revenue ?? 0), 1);
  const expenseNotes = [...expenses].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));

  return <main className="app-main" aria-busy={!ready} data-wait={!ready}>
    <header className="app-header"><div><h1>Company Growth</h1><p>Margins, sales performance, and live stock overview.</p></div><span className={`growth-status ${storageHealthy ? 'growth-online' : 'growth-offline'}`}><i/>{storageHealthy ? 'Company data available' : 'Local storage unavailable'}</span></header>
    <section className="app-stats app-stats-3"><article><span>Sales revenue</span><strong>{moneyOrDash(metrics.revenue)}</strong><small>{countOrDash(metrics.totals.sold)} units sold · {salesSplit(metrics.totals)}</small>{deletedUnits > 0 && <small>{deletedNote(deletedUnits)}</small>}</article><article><span>Gross profit</span><strong>{moneyOrDash(metrics.grossProfit)}</strong><small>Revenue less verified purchase cost</small></article><article><span>Gross margin</span><strong>{metrics.grossMargin === null ? '—' : `${metrics.grossMargin.toFixed(1)}%`}</strong><small>Gross profit ÷ sales revenue</small></article><article><span>Operating expenses</span><strong>{moneyOrDash(metrics.operatingExpenses)}</strong><small>Verified Expense Ledger total</small></article><article><span>Net profit</span><strong>{moneyOrDash(metrics.netProfit)}</strong><small>Gross profit less verified expenses</small></article><article><span>Net margin</span><strong>{metrics.netMargin === null ? '—' : `${metrics.netMargin.toFixed(1)}%`}</strong><small>Net profit ÷ sales revenue</small></article></section>
    <section className="app-panel retailer-growth-panel"><div className="app-panel-heading"><div><h2>Online and retailer sales</h2></div><Link href="/ellext-retailers" className="expense-growth-link"><Store size={15}/> Manage retailer sales</Link></div><div className="retailer-growth-summary"><article><span>Items ordered online</span><b>{countOrDash(metrics.totals.online)}</b></article><article><span>Online collection</span><b>{moneyOrDash(metrics.onlineRevenue)}</b></article><article><span>Items sold to retailers</span><b>{metrics.totals.retailer.toLocaleString('en-IN')}</b></article><article><span>Retailer collection</span><b>{moneyOrDash(metrics.retailerRevenue)}</b></article></div>{metrics.retailerRows.length ? <div className="retailer-growth-list">{metrics.retailerRows.map(({row,amount,count})=><div key={row.id}><span><b>{row.category || 'Product'} · {row.description}</b><small>{count.toLocaleString('en-IN')} retailer items × {moneyOrDash(amount)}</small></span><strong>{amount === null && count > 0 ? '—' : money(count*(amount ?? 0))}</strong></div>)}</div> : <p className="growth-empty-note">Retailer sales will appear here after the Admin saves retailer amounts and sold counts.</p>}</section>
    <div className="growth-columns"><section className="app-panel"><div className="app-panel-heading"><div><h2>Revenue trend</h2></div><span>Last 6 months</span></div><div className="growth-chart" role="img" aria-label="Monthly sales revenue for the past six months">{metrics.months.map(item => <div className="growth-bar-column" key={item.label}><b>{moneyOrDash(item.revenue)}</b><div><i style={{ height: `${Math.max(4, (item.revenue ?? 0) / maxRevenue * 100)}%` }}/></div><small>{item.label}</small></div>)}</div><div className="growth-profit-line"><span>Net profit after expenses</span><b>{moneyOrDash(metrics.netProfit)}</b></div></section>
      <section className="app-panel"><div className="app-panel-heading"><div><h2>Expense summary</h2></div><b>{moneyOrDash(metrics.operatingExpenses)}</b></div><ul className="growth-expense-list"><li><span><b>Expense Ledger</b><small>{expenseDataKnown ? `${expenses.length} entries recorded by the Admin team` : 'Expense totals unavailable'}</small></span><strong>{moneyOrDash(metrics.ledgerExpenses)}</strong></li><li><span><b>Net profit</b><small>Gross profit less verified operating expenses</small></span><strong>{moneyOrDash(metrics.netProfit)}</strong></li></ul><div className="growth-ledger-notes"><b>Latest expense notes</b>{expenseNotes.length ? expenseNotes.slice(0,5).map(item => <div key={item.id}><span>{item.note}<small>{item.category}</small></span><strong>{money(item.amount)}</strong></div>) : <small>No expense notes have been added yet.</small>}</div><Link className="expense-growth-link" href="/expense-ledger"><ReceiptText size={15}/> Open expense ledger</Link></section></div>
    <div className="growth-columns growth-lower"><section className="app-panel"><div className="app-panel-heading"><div><h2>Live stock by category</h2></div><b>{countOrDash(metrics.totals.available)} eligible total</b></div><div className="growth-stock-list">{metrics.byCategory.map(item => <div key={item.category}><span>{item.category}</span><b>{countOrDash(online && item.stock)} in stock</b><i><em style={{ width: `${metrics.totals.available ? Math.max(2,item.stock / metrics.totals.available * 100) : 0}%` }}/></i></div>)}{metrics.byCategory.length === 0 && <p className="growth-empty-note">Add product purchases to populate stock by category.</p>}</div></section><section className="app-panel growth-health"><div className="app-panel-heading"><div><h2>Company status</h2></div><span className={`growth-status ${storageHealthy ? 'growth-online' : 'growth-offline'}`}><i/>{storageHealthy ? 'Live' : 'Issue'}</span></div><div className="growth-health-row"><span className="growth-health-icon"><Check size={18}/></span><div><b>{storageHealthy ? 'Dashboard operating normally' : 'Browser storage unavailable'}</b><small>{ready ? 'Dashboard records are loaded from this browser.' : 'Checking dashboard data…'}</small></div></div><div className="growth-health-row"><span className="growth-health-icon"><TrendingUp size={18}/></span><div><b>Exchange reference rate</b><small>{rate ? `1 USD = ${rate.usdToInr.toFixed(4)} INR` : 'No verified current rate stored'}</small></div></div><p>Signed in as {userName}. Growth reports are visible to Super Admin only.</p></section></div>
    {notice && <div className="toast" role="status">{notice}<button onClick={() => setNotice('')} aria-label="Dismiss">×</button></div>}
  </main>;
}

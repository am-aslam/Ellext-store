'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Check, ChartNoAxesColumnIncreasing, LockKeyhole, Percent, Plus, UnlockKeyhole, X } from 'lucide-react';
import { isStoredCurrencyRows, isStoredProductIncreases, isStoredSellingEntries, storageKeys, type CurrencyRow, type OnlineSale, type ProductIncrease, type SellingEntry } from '@/lib/storage';
import { blocksTotals, getSharedDataDiagnostics, loadOnlineSales, loadSharedDashboardValue, onlineUnavailable, readCachedOnlineSales, readCachedSharedDashboardValue, reconcileSharedReferences, saveSharedDashboardRow } from '@/lib/shared-dashboard';
import { calculateProductSales, countOrDash, deletedNote, salesSplit, totalSales } from '@/lib/financial-calculations';

const formatMoney = (amount: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(amount);
const formatDate = (date: string) => new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(date));

export default function SellingDetailsPage() {
  const [sourceRows, setSourceRows] = useState<CurrencyRow[]>([]);
  const [increases, setIncreases] = useState<ProductIncrease[]>([]);
  const [entries, setEntries] = useState<SellingEntry[]>([]);
  const [online, setOnline] = useState<OnlineSale[] | null>(null);
  const [excluded, setExcluded] = useState({ records: false, deletedUnits: 0 });
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [editingIds, setEditingIds] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<CurrencyRow | null>(null);
  const [notice, setNotice] = useState('');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async <T,>(key: typeof storageKeys.currencyRows | typeof storageKeys.productIncreases | typeof storageKeys.sellingEntries, validate: (value: unknown) => value is T, fallback: T): Promise<T> => {
      try { return await loadSharedDashboardValue(key, validate) ?? fallback; }
      catch { if (active) setNotice('Shared company data is unavailable. Device data was preserved for recovery; reconnect before editing shared records.'); return readCachedSharedDashboardValue(key, validate) ?? fallback; }
    };
    const show = (rows: CurrencyRow[], savedIncreases: ProductIncrease[], savedEntries: SellingEntry[], savedOnline: OnlineSale[] | null) => {
      const safeRead = reconcileSharedReferences(rows, savedIncreases, savedEntries, { online: savedOnline });
      setOnline(savedOnline); setExcluded({ records: getSharedDataDiagnostics().some(blocksTotals), deletedUnits: safeRead.deletedUnits });
      setSourceRows(safeRead.rows); setIncreases(safeRead.increases); setEntries(safeRead.sales);
      setDrafts(Object.fromEntries(safeRead.sales.map(entry => [entry.sourceId, String(entry.soldCount)])));
    };
    // Show this browser's saved copy at once; the page stays locked until the server answers.
    show(readCachedSharedDashboardValue(storageKeys.currencyRows, isStoredCurrencyRows) ?? [], readCachedSharedDashboardValue(storageKeys.productIncreases, isStoredProductIncreases) ?? [], readCachedSharedDashboardValue(storageKeys.sellingEntries, isStoredSellingEntries) ?? [], readCachedOnlineSales());
    void (async () => {
      const [rows, savedIncreases, savedEntries, savedOnline] = await Promise.all([
        load(storageKeys.currencyRows, isStoredCurrencyRows, [] as CurrencyRow[]),
        load(storageKeys.productIncreases, isStoredProductIncreases, [] as ProductIncrease[]),
        load(storageKeys.sellingEntries, isStoredSellingEntries, [] as SellingEntry[]),
        loadOnlineSales(),
      ]);
      if (!active) return;
      show(rows, savedIncreases, savedEntries, savedOnline);
      if (!savedOnline) setNotice(onlineUnavailable);
      setLoaded(true);
    })();
    return () => { active = false; };
  }, []);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setPreview(null); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const products = useMemo(() => calculateProductSales(sourceRows, increases, entries, online).map(item => ({ ...item, limit: Math.max(0, item.row.productCount - item.retailer - item.online) })), [sourceRows, increases, entries, online]);
  const items = useMemo(() => products.filter(item => item.row.active), [products]);
  const companyAmountMap = useMemo(() => new Map(increases.map(item => [item.sourceId, item.increaseInr])), [increases]);
  const entryMap = useMemo(() => new Map(entries.map(entry => [entry.sourceId, entry])), [entries]);
  const totals = totalSales(products, online !== null, excluded.records);

  const saveSoldCount = async (row: CurrencyRow, limit: number) => {
    const rawValue = drafts[row.id] ?? '0';
    const soldCount = Number(rawValue);
    if (!Number.isInteger(soldCount) || soldCount < 0 || soldCount > limit) {
      setErrors(current => ({ ...current, [row.id]: `Enter 0–${limit}. Retailer sales and online orders use the rest.` }));
      return;
    }
    const entry: SellingEntry = { ...entryMap.get(row.id), sourceId: row.id, soldCount, updatedAt: new Date().toISOString() };
    try {
      const storageMode = await saveSharedDashboardRow(storageKeys.sellingEntries, entry, entryMap.get(row.id) ?? null);
      setEntries(current => [...current.filter(item => item.sourceId !== row.id), entry]);
      setEditingIds(current => current.filter(id => id !== row.id));
      setErrors(current => ({ ...current, [row.id]: '' }));
      setNotice(storageMode === 'sqlite' ? `Saved locally only for ${row.description}; Supabase is unavailable, so other accounts will not see this update yet.` : `Sales updated for ${row.description}`);
    } catch (cause) {
      setErrors(current => ({ ...current, [row.id]: cause instanceof Error ? `${cause.message} The entry was preserved for recovery.` : 'Could not save the sold count.' }));
    }
  };
  const unlockSoldCount = (row: CurrencyRow) => {
    setDrafts(current => ({ ...current, [row.id]: String(entryMap.get(row.id)?.soldCount ?? 0) }));
    setEditingIds(current => current.includes(row.id) ? current : [...current, row.id]);
    setErrors(current => ({ ...current, [row.id]: '' }));
    setNotice(`Sold item count unlocked for ${row.description}`);
  };
  const lockSoldCount = (row: CurrencyRow) => {
    setDrafts(current => ({ ...current, [row.id]: String(entryMap.get(row.id)?.soldCount ?? 0) }));
    setEditingIds(current => current.filter(id => id !== row.id));
    setErrors(current => ({ ...current, [row.id]: '' }));
    setNotice(`Sold item count locked for ${row.description}`);
  };
  const changeSoldDraft = (row: CurrencyRow, value: string) => {
    setDrafts(current => ({ ...current, [row.id]: value }));
    setErrors(current => ({ ...current, [row.id]: '' }));
  };

  return <main className="app-main" aria-busy={!loaded} data-wait={!loaded && !sourceRows.length}>
    <header className="app-header"><div><h1>Selling Details</h1><p>Record sold items and collected amounts.</p></div><Link href="/expense-ledger" className="app-button"><Plus size={17}/> Expense ledger</Link></header>
    <div className="app-stats">
      <article><span>Items sold</span><strong>{countOrDash(totals.sold)}</strong><small>{salesSplit(totals)}</small>{excluded.deletedUnits > 0 && <small>{deletedNote(excluded.deletedUnits)}</small>}</article>
      <article><span>Collected amount</span><strong>{totals.collected === null ? '—' : formatMoney(totals.collected)}</strong><small>{totals.collected !== null ? `Available: ${countOrDash(totals.available)}` : online ? 'Unavailable: a sold record has no saved price or needs fixing' : onlineUnavailable}</small></article>
      <Link href="/expense-ledger" className="app-stat-link"><Plus size={17} /><span>Operating expenses<br /><b>Open expense ledger</b></span></Link>
      <Link href="/product-percentage" className="app-stat-link"><Percent size={17} /><span>Company selling amounts<br /><b>Manage product pricing</b></span></Link>
    </div>
    <div className="currency-table-heading"><div><h2>Product sales rows</h2><p>{items.length} active product {items.length === 1 ? 'row' : 'rows'} from Currency Exchange. Online orders are counted automatically, so don’t add them to Manual sales.</p></div></div>
    {items.length > 0 ? <><div className="currency-table-wrap selling-table-wrap selling-desktop-table"><table className="currency-table selling-table"><thead><tr><th>Date</th><th>Image</th><th>Description</th><th>Company amount</th><th>Product count</th><th>Manual sales</th><th>Retailer</th><th>Online orders</th><th>Available</th><th>Collected amount</th></tr></thead>
      <tbody>{items.map(item => {
        const { row } = item;
        const companyAmount = companyAmountMap.get(row.id);
        return <tr key={row.id}>
          <td className="currency-date">{formatDate(row.date)}</td>
          <td><button className="currency-image-button" onClick={() => setPreview(row)} aria-label={`Preview image for ${row.description}`}><Image src={row.image} alt={row.description} fill sizes="64px" unoptimized /></button></td>
          <td className="currency-description" title={row.description}><span>{row.description}</span></td>
          <td className="currency-money">{companyAmount === undefined ? '—' : formatMoney(companyAmount)}</td>
          <td><span className="product-count-pill">{row.productCount.toLocaleString('en-IN')}</span></td>
          <td><div className={`selling-count-editor ${editingIds.includes(row.id) ? 'count-editing' : 'count-locked'}`}><label className="visually-hidden" htmlFor={`sold-${row.id}`}>Manual sales for {row.description}</label><input id={`sold-${row.id}`} type="number" min="0" max={item.limit} step="1" value={drafts[row.id] ?? '0'} disabled={!editingIds.includes(row.id)} onChange={event => changeSoldDraft(row, event.target.value)} />{editingIds.includes(row.id) ? <><button onClick={() => saveSoldCount(row, item.limit)} aria-label={`Save and lock sold count for ${row.description}`} title="Save and lock"><Check size={15} /></button><button className="count-lock-button" onClick={() => lockSoldCount(row)} aria-label={`Cancel and lock sold count for ${row.description}`} title="Cancel and lock"><LockKeyhole size={14} /></button></> : <button className="count-unlock-button" onClick={() => unlockSoldCount(row)} aria-label={`Unlock sold count for ${row.description}`} title="Unlock to edit"><UnlockKeyhole size={15} /></button>}{errors[row.id] && <small className="increase-error" role="alert">{errors[row.id]}</small>}</div></td>
          <td>{item.retailer.toLocaleString('en-IN')}</td>
          <td>{countOrDash(online && item.online)}</td>
          <td><span className="product-count-pill">{countOrDash(online && item.left)}</span></td>
          <td className="currency-money">{!online || item.collected === null ? '—' : formatMoney(item.collected)}</td>
        </tr>;
      })}</tbody>
    </table></div>
    <div className="selling-mobile-list">{items.map(item => {
      const { row } = item;
      const companyAmount = companyAmountMap.get(row.id);
      return <article className="selling-mobile-card" key={row.id}>
        <div className="selling-mobile-head"><button className="currency-image-button" onClick={() => setPreview(row)} aria-label={`Preview image for ${row.description}`}><Image src={row.image} alt={row.description} fill sizes="64px" unoptimized /></button><div><span>{formatDate(row.date)}</span><b>{row.description}</b></div></div>
        <div className="selling-mobile-values"><div><span>Company amount</span><b>{companyAmount === undefined ? '—' : formatMoney(companyAmount)}</b></div><div><span>Available</span><b>{countOrDash(online && item.left)} of {row.productCount.toLocaleString('en-IN')}</b></div><div><span>Retailer</span><b>{item.retailer.toLocaleString('en-IN')}</b></div><div><span>Online orders</span><b>{countOrDash(online && item.online)}</b></div><div><span>Collected</span><b>{!online || item.collected === null ? '—' : formatMoney(item.collected)}</b></div><div><span>Manual sales</span><div className={`selling-count-editor ${editingIds.includes(row.id) ? 'count-editing' : 'count-locked'}`}><label className="visually-hidden" htmlFor={`mobile-sold-${row.id}`}>Manual sales for {row.description}</label><input id={`mobile-sold-${row.id}`} type="number" min="0" max={item.limit} step="1" value={drafts[row.id] ?? '0'} disabled={!editingIds.includes(row.id)} onChange={event => changeSoldDraft(row, event.target.value)} />{editingIds.includes(row.id) ? <><button onClick={() => saveSoldCount(row, item.limit)} aria-label={`Save and lock sold count for ${row.description}`} title="Save and lock"><Check size={15} /></button><button className="count-lock-button" onClick={() => lockSoldCount(row)} aria-label={`Cancel and lock sold count for ${row.description}`} title="Cancel and lock"><LockKeyhole size={14} /></button></> : <button className="count-unlock-button" onClick={() => unlockSoldCount(row)} aria-label={`Unlock sold count for ${row.description}`} title="Unlock to edit"><UnlockKeyhole size={15} /></button>}{errors[row.id] && <small className="increase-error" role="alert">{errors[row.id]}</small>}</div></div></div>
      </article>;
    })}</div></> : <div className="currency-empty percentage-empty-state"><span className="currency-empty-icon"><ChartNoAxesColumnIncreasing size={20} /></span><strong>No products to record sales for</strong><p>Add active product rows in Currency Exchange. They will appear here with their company selling amount and available product count.</p><Link href="/currency-exchange" className="currency-empty-link"><ArrowLeftRight size={15} /> Go to Currency Exchange</Link></div>}
    <footer className="currency-source"><span className="rate-dot" />Collected = manual sales × company amount + retailer sales × retailer amount + online orders at their own prices.</footer>
    {preview && <div className="modal-scrim image-preview-scrim" onMouseDown={event => { if (event.target === event.currentTarget) setPreview(null); }}><section className="image-preview-card" role="dialog" aria-modal="true" aria-label={`${preview.description} image preview`}><button className="modal-close image-preview-close" onClick={() => setPreview(null)} aria-label="Close image preview"><X size={18} /></button><Image src={preview.image} alt={preview.description} fill sizes="(max-width: 700px) 90vw, 640px" unoptimized /><p>{preview.description}</p></section></div>}
    {notice && <div className="toast" role="status"><Check size={16} />{notice}<button onClick={() => setNotice('')} aria-label="Dismiss"><X size={15} /></button></div>}
  </main>;
}

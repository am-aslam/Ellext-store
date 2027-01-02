'use client';

import { useEffect, useState } from 'react';
import { Check, Database, FileSpreadsheet, FileText, ShieldCheck } from 'lucide-react';
import { isStoredCurrencyRate, isStoredCurrencyRows, isStoredProductIncreases, isStoredSellingEntries, storageKeys, type CurrencyRateSnapshot, type CurrencyRow, type OnlineSale, type ProductIncrease, type SellingEntry } from '@/lib/storage';
import { blocksTotals, getSharedDataDiagnostics, loadOnlineSales, loadSharedDashboardValue, onlineUnavailable, reconcileSharedReferences } from '@/lib/shared-dashboard';
import { calculateProductSales, deletedNote, salesSplit, totalSales } from '@/lib/financial-calculations';
import { fetchWithDataLoading } from '@/lib/data-fetch';
import { AccountSections } from '@/components/account-sections';
import { roleLabels, type UserRole } from '@/lib/roles';

type AuthStatus = {
  mode: 'supabase' | 'sqlite'; supabaseConfigured: boolean; deployment?: 'vercel' | 'local';
  sharedDataReady?: boolean; sharedDataError?: string;
  diagnostics?: {
    auth: string; restApi: string; database: string; schema: string;
    sharedTable: string; permissions: string;
  };
};
type BackupRow = {
  date: string;
  description: string;
  status: 'Active' | 'Archived';
  usdBuy: number;
  inrBuy: number | null;
  increase: number | null;
  sellingPrice: number | null;
  productCount: number;
  manual: number;
  retailer: number;
  online: number;
  soldCount: number;
  collected: number | null;
  updatedAt: string;
};
type SalesBackup = { rows: BackupRow[]; rate: CurrencyRateSnapshot | null; split: string; deletedUnits: number; totalSold: number; totalCollected: number | null; generatedAt: string };
type ExportFormat = 'excel' | 'pdf';

function makeSalesBackup(products: CurrencyRow[], rate: CurrencyRateSnapshot | null, increases: ProductIncrease[], sales: SellingEntry[], online: OnlineSale[], deletedUnits: number, hasExcludedRecords: boolean): SalesBackup {
  const increasesById = new Map(increases.map((increase: ProductIncrease) => [increase.sourceId, increase.increaseInr]));
  const productSales = calculateProductSales(products, increases, sales, online);
  const totals = totalSales(productSales, true, hasExcludedRecords);
  const rows: BackupRow[] = productSales.flatMap(({ row: product, manual, retailer, online: ordered, sold, collected, updatedAt }) => {
    if (!updatedAt) return [];
    const inrBuy = rate ? product.usd * rate.usdToInr : null;
    const companyAmount = increasesById.get(product.id);
    const increase = inrBuy === null || companyAmount === undefined ? null : companyAmount - inrBuy;
    const sellingPrice = companyAmount ?? null;
    return [{
      date: product.date,
      description: product.description,
      status: product.active ? 'Active' as const : 'Archived' as const,
      usdBuy: product.usd,
      inrBuy,
      increase,
      sellingPrice,
      productCount: product.productCount,
      manual, retailer, online: ordered,
      soldCount: sold,
      collected,
      updatedAt,
    }];
  }).sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt));
  return {
    rows,
    rate,
    split: salesSplit(totals),
    deletedUnits,
    totalSold: totals.sold ?? 0,
    totalCollected: totals.collected,
    generatedAt: new Date().toISOString(),
  };
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function backupFilename(extension: 'xlsx' | 'pdf') {
  return `ellextstore-sales-backup-${new Date().toISOString().slice(0, 10)}.${extension}`;
}

export default function SuperAdminClient({ userName, role }: { userName: string; role: UserRole }) {
  const [status, setStatus] = useState<AuthStatus | null>(null);
  const [backup, setBackup] = useState<SalesBackup | null>(null);
  const [backupLoading, setBackupLoading] = useState(true);
  const [exporting, setExporting] = useState<ExportFormat | null>(null);
  const [backupError, setBackupError] = useState('');
  const [backupNotice, setBackupNotice] = useState('');
  useEffect(() => { fetchWithDataLoading('/api/auth/status').then(async response => { if (response.ok) setStatus(await response.json()); }).catch(() => {}); }, []);
  useEffect(() => {
    let active = true;
    const updateBackup = async () => {
      try {
        setBackupLoading(true);
        const [products, rate, increases, sales, online] = await Promise.all([
          loadSharedDashboardValue(storageKeys.currencyRows, isStoredCurrencyRows),
          loadSharedDashboardValue(storageKeys.currencyRate, isStoredCurrencyRate),
          loadSharedDashboardValue(storageKeys.productIncreases, isStoredProductIncreases),
          loadSharedDashboardValue(storageKeys.sellingEntries, isStoredSellingEntries),
          loadOnlineSales(),
        ]);
        if (!online) throw new Error(onlineUnavailable);
        const safeRead = reconcileSharedReferences(products ?? [], increases ?? [], sales ?? [], { rateAvailable: rate !== null, online });
        const hasExcludedRecords = getSharedDataDiagnostics().some(blocksTotals);
        if (active) {
          setBackup(makeSalesBackup(safeRead.rows, rate, safeRead.increases, safeRead.sales, online, safeRead.deletedUnits, hasExcludedRecords));
          setBackupError('');
        }
      } catch (cause) {
        if (active) setBackupError(cause instanceof Error ? `Shared sales data could not be loaded: ${cause.message}` : 'Shared sales data could not be loaded.');
      } finally {
        if (active) setBackupLoading(false);
      }
    };
    void updateBackup();
    window.addEventListener('storage', updateBackup);
    window.addEventListener('focus', updateBackup);
    const interval = window.setInterval(updateBackup, 15000);
    return () => { active = false; window.removeEventListener('storage', updateBackup); window.removeEventListener('focus', updateBackup); window.clearInterval(interval); };
  }, []);
  async function exportExcel() {
    if (!backup?.rows.length) return;
    setExporting('excel'); setBackupError(''); setBackupNotice('');
    try {
      const ExcelJS = (await import('exceljs')).default;
      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'EllextStore';
      workbook.created = new Date(backup.generatedAt);
      const sheet = workbook.addWorksheet('Sales Data', { views: [{ state: 'frozen', ySplit: 8 }] });
      sheet.columns = [
        { header: 'Date', key: 'date', width: 15 }, { header: 'Product', key: 'description', width: 38 },
        { header: 'Status', key: 'status', width: 12 }, { header: 'USD buy / unit', key: 'usdBuy', width: 16 },
        { header: 'INR buy / unit', key: 'inrBuy', width: 16 }, { header: 'Company increase / unit', key: 'increase', width: 23 },
        { header: 'Selling price / unit', key: 'sellingPrice', width: 20 }, { header: 'Product count', key: 'productCount', width: 16 },
        { header: 'Manual sales', key: 'manual', width: 14 }, { header: 'Retailer sales', key: 'retailer', width: 14 }, { header: 'Online orders', key: 'online', width: 14 },
        { header: 'Sold items', key: 'soldCount', width: 14 }, { header: 'Collected amount (INR)', key: 'collected', width: 23 },
        { header: 'Last updated', key: 'updatedAt', width: 24 },
      ];
      sheet.mergeCells('A1:N1');
      sheet.getCell('A1').value = 'EllextStore · Sales Backup';
      sheet.getCell('A1').font = { bold: true, size: 16, color: { argb: 'FF202020' } };
      sheet.getCell('A1').alignment = { vertical: 'middle' };
      sheet.getRow(1).height = 28;
      sheet.addRow(['Generated', new Date(backup.generatedAt).toLocaleString('en-IN')]);
      sheet.addRow(['USD → INR rate', backup.rate?.usdToInr ?? 'Unavailable']);
      sheet.addRow(['Saved sales rows', backup.rows.length]);
      sheet.addRow(['Total items sold', backup.totalSold]);
      sheet.addRow(['Total collected (INR)', backup.totalCollected]);
      sheet.addRow([deletedNote(backup.deletedUnits)]);
      const headerRow = sheet.addRow(sheet.columns.map((column) => column.header));
      headerRow.height = 24;
      headerRow.eachCell((cell) => { cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2864F5' } }; cell.alignment = { vertical: 'middle', wrapText: true }; });
      for (const row of backup.rows) {
        const excelRow = sheet.addRow({
          date: new Date(row.date).toLocaleDateString('en-IN'), description: row.description, status: row.status,
          usdBuy: row.usdBuy, inrBuy: row.inrBuy, increase: row.increase, sellingPrice: row.sellingPrice,
          productCount: row.productCount, manual: row.manual, retailer: row.retailer, online: row.online, soldCount: row.soldCount, collected: row.collected,
          updatedAt: new Date(row.updatedAt).toLocaleString('en-IN'),
        });
        excelRow.getCell(4).numFmt = '$#,##0.00';
        for (const cellIndex of [5, 6, 7, 13]) excelRow.getCell(cellIndex).numFmt = '₹#,##0.00';
        if (excelRow.number % 2 === 1) excelRow.eachCell((cell) => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF7F9F7' } }; });
      }
      sheet.autoFilter = { from: 'A8', to: 'N8' };
      const buffer = await workbook.xlsx.writeBuffer();
      downloadBlob(new Blob([buffer as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), backupFilename('xlsx'));
      setBackupNotice('Excel sales backup downloaded.');
    } catch (cause) { setBackupError(cause instanceof Error ? cause.message : 'Could not create the Excel backup.'); }
    finally { setExporting(null); }
  }
  async function exportPdf() {
    if (!backup?.rows.length) return;
    setExporting('pdf'); setBackupError(''); setBackupNotice('');
    try {
      const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
      const document = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
      document.setFontSize(17); document.setTextColor(32, 32, 32); document.text('EllextStore · Sales Backup', 38, 40);
      document.setFontSize(9); document.setTextColor(120, 120, 120);
      document.text(`Generated ${new Date(backup.generatedAt).toLocaleString('en-IN')}  ·  ${backup.rows.length} saved sales rows  ·  ${backup.totalSold.toLocaleString('en-IN')} items sold (${backup.split})  ${deletedNote(backup.deletedUnits)}`, 38, 58);
      document.text(`USD → INR: ${backup.rate ? backup.rate.usdToInr.toFixed(4) : 'Unavailable'}  ·  Total collected: ${backup.totalCollected === null ? 'Unavailable' : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(backup.totalCollected)}`, 38, 73);
      autoTable(document, {
        startY: 90,
        head: [['Date', 'Product', 'Status', 'USD buy / unit', 'INR buy / unit', 'Increase / unit', 'Product count', 'Manual', 'Retailer', 'Online', 'Sold items', 'Collected (INR)']],
        body: backup.rows.map((row) => [
          new Date(row.date).toLocaleDateString('en-IN'), row.description, row.status,
          `$${row.usdBuy.toFixed(2)}`, row.inrBuy === null ? '—' : row.inrBuy.toFixed(2), row.increase === null ? '—' : row.increase.toFixed(2),
          String(row.productCount), String(row.manual), String(row.retailer), String(row.online), String(row.soldCount), row.collected === null ? '—' : row.collected.toFixed(2),
        ]),
        margin: { left: 38, right: 38 },
        styles: { fontSize: 7, cellPadding: 5, overflow: 'linebreak' },
        headStyles: { fillColor: [40, 100, 245], textColor: [255, 255, 255] },
        alternateRowStyles: { fillColor: [247, 249, 247] },
        columnStyles: { 1: { cellWidth: 150 }, 2: { cellWidth: 48 }, 6: { halign: 'right' }, 7: { halign: 'right' }, 8: { halign: 'right' }, 9: { halign: 'right' }, 10: { halign: 'right' }, 11: { halign: 'right' } },
        didDrawPage: () => { document.setFontSize(8); document.setTextColor(140, 140, 140); document.text(`EllextStore sales backup  ·  Page ${document.getNumberOfPages()}`, 38, document.internal.pageSize.getHeight() - 18); },
      });
      document.save(backupFilename('pdf'));
      setBackupNotice('PDF sales backup downloaded.');
    } catch (cause) { setBackupError(cause instanceof Error ? cause.message : 'Could not create the PDF backup.'); }
    finally { setExporting(null); }
  }
  const usingLocal = status?.mode === 'sqlite';
  const sharedTableMissing = status?.diagnostics
    ? status.diagnostics.sharedTable === 'missing'
    : status?.mode === 'supabase' && status.sharedDataReady === false;
  const sharedDataUnavailable = status?.mode === 'supabase' && status.sharedDataReady === false && !sharedTableMissing;

  return <main className="app-main">
    <header className="app-header"><div><h1>{roleLabels[role]}</h1><p>Manage dashboard access and check the active data store.</p></div><span className="app-user"><ShieldCheck size={17} /> {userName} · {roleLabels[role]}</span></header>
    <section className={`store-status ${usingLocal || sharedTableMissing || sharedDataUnavailable ? 'store-status-local' : 'store-status-online'}`} role="status"><span className="store-status-icon"><Database size={19} /></span><div><strong>{usingLocal ? (status?.supabaseConfigured ? 'Supabase is unavailable' : 'Supabase is not configured') : sharedTableMissing ? 'Supabase connected; shared table is missing' : sharedDataUnavailable ? 'Supabase shared data is unavailable' : 'Supabase is connected'}</strong><p>{usingLocal ? status?.deployment === 'vercel' ? 'Vercel SQLite is temporary and does not sync between accounts or function instances. Admin changes will not appear for Super Admin until Supabase reconnects.' : 'The app is using the local SQLite database. Changes are shared only through this local app instance.' : sharedTableMissing ? `${status?.sharedDataError || 'Supabase does not expose public.dashboard_shared_state.'}${status?.sharedDataError?.includes('001_dashboard_schema.sql') ? '' : ' Apply supabase/migrations/001_dashboard_schema.sql in the Supabase SQL Editor, then refresh the API schema cache.'}` : sharedDataUnavailable ? status?.sharedDataError || 'The Supabase REST API, database, or table permissions could not be verified.' : 'Supabase is active and the shared company data table is available.'}{status?.diagnostics && <><br />Auth: {status.diagnostics.auth} · REST API: {status.diagnostics.restApi} · PostgreSQL: {status.diagnostics.database} · Schema: {status.diagnostics.schema} · Permissions: {status.diagnostics.permissions}</>}</p></div><span className="store-status-pill">{usingLocal ? 'Local database' : sharedTableMissing ? 'Table missing' : sharedDataUnavailable ? 'Unavailable' : 'Supabase'}</span></section>
    <AccountSections role={role} />
    <section className="app-panel backup-panel" aria-labelledby="backup-title"><div className="admin-panel-heading"><div className="app-icon"><Database size={17} /></div><div><h2 id="backup-title">Sales data backup</h2><p>Export manual sales, retailer sales and online orders per product. Files download to your device.{backup ? ` ${backup.split}. ${deletedNote(backup.deletedUnits)}` : ''}</p></div></div>
      <div className="backup-summary"><span><small>Saved rows</small><b>{backup?.rows.length ?? '—'}</b></span><span><small>Items sold</small><b>{backup?.totalSold.toLocaleString('en-IN') ?? '—'}</b></span><span><small>Total collected</small><b>{backup?.totalCollected === null || backup?.totalCollected === undefined ? '—' : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(backup.totalCollected)}</b></span></div>
      <div className="backup-actions"><button className="app-button" onClick={() => void exportExcel()} disabled={!backup?.rows.length || exporting !== null}><FileSpreadsheet size={17} />{exporting === 'excel' ? 'Preparing Excel…' : 'Export Excel (.xlsx)'}</button><button className="app-button app-button-soft" onClick={() => void exportPdf()} disabled={!backup?.rows.length || exporting !== null}><FileText size={17} />{exporting === 'pdf' ? 'Preparing PDF…' : 'Export PDF'}</button></div>
      {backupLoading && <p className="backup-empty" role="status">Loading shared sales data…</p>}
      {!backupLoading && !backupError && !backup?.rows.length && <p className="backup-empty">No sales yet. Save a sale in Selling Details or create an order to enable exports.</p>}
      {!backupLoading && backupError && <p className="backup-empty">Backup statistics are unavailable until shared storage reconnects.</p>}
      {backupError && <p className="form-error" role="alert">{backupError}</p>}{backupNotice && <p className="backup-success" role="status"><Check size={14} />{backupNotice}</p>}
    </section>
  </main>;
}

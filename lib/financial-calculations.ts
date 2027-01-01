import { productCode } from './commerce/listing';
import type { CurrencyRateSnapshot, CurrencyRow, OnlineSale, ProductIncrease, SellingEntry } from './storage';

export type ProductSales = {
  row: CurrencyRow;
  manual: number; retailer: number; online: number; sold: number;
  /** Product count less everything sold, never below 0. */
  left: number;
  /** Null when units were sold without a saved price. */
  manualInr: number | null; retailerInr: number | null; onlineInr: number; collected: number | null;
  /** The latest saved sale or online order. */
  updatedAt: string | null;
};

/** The one sales calculation for every staff page. The shop and the database checks use shop_stock() in 005_order_stock.sql, which must agree. */
export function calculateProductSales(rows: CurrencyRow[], increases: ProductIncrease[], entries: SellingEntry[], online: OnlineSale[] | null): ProductSales[] {
  const prices = new Map(increases.map(item => [item.sourceId, item.increaseInr]));
  const entryById = new Map(entries.map(item => [item.sourceId, item]));
  return rows.map(row => {
    const entry = entryById.get(row.id);
    const code = productCode(row.id);
    const orders = (online ?? []).filter(item => item.code === code);
    const manual = entry?.soldCount ?? 0;
    const retailer = entry?.retailerSoldCount ?? 0;
    const onlineSold = orders.reduce((total, item) => total + item.sold, 0);
    const onlineInr = orders.reduce((total, item) => total + item.amountInr, 0);
    const value = (count: number, price: number | undefined) => count === 0 ? 0 : price === undefined ? null : count * price;
    const manualInr = value(manual, prices.get(row.id));
    const retailerInr = value(retailer, entry?.retailerAmountInr);
    const sold = manual + retailer + onlineSold;
    const times = [entry?.updatedAt, ...orders.map(item => item.lastOrderedAt)].filter((time): time is string => Boolean(time));
    return {
      row, manual, retailer, online: onlineSold, sold, left: Math.max(0, row.productCount - sold),
      manualInr, retailerInr, onlineInr, collected: manualInr === null || retailerInr === null ? null : manualInr + retailerInr + onlineInr,
      updatedAt: times.sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null,
    };
  });
}

/** Null means unknown: a total that leaves something out must not look like a real one. */
export type SalesTotals = { manual: number; retailer: number; online: number | null; sold: number | null; available: number | null; collected: number | null };

/** Archived products keep their past sales; only active ones count as available. */
export function totalSales(products: ProductSales[], onlineKnown: boolean, hasExcludedRecords = false): SalesTotals {
  const sum = (read: (item: ProductSales) => number) => products.reduce((total, item) => total + read(item), 0);
  return {
    manual: sum(item => item.manual), retailer: sum(item => item.retailer),
    online: onlineKnown ? sum(item => item.online) : null,
    sold: onlineKnown ? sum(item => item.sold) : null,
    available: onlineKnown ? sum(item => item.row.active ? item.left : 0) : null,
    collected: onlineKnown && !hasExcludedRecords && products.every(item => item.collected !== null) ? sum(item => item.collected ?? 0) : null,
  };
}

export const countOrDash = (value: number | null) => value === null ? '—' : value.toLocaleString('en-IN');
export const salesSplit = (totals: Pick<SalesTotals, 'manual' | 'retailer' | 'online'>) => `Manual ${countOrDash(totals.manual)} · Retailer ${countOrDash(totals.retailer)} · Online ${countOrDash(totals.online)}`;
export const deletedNote = (units: number) => units ? `Not counted: ${units.toLocaleString('en-IN')} sold ${units === 1 ? 'unit' : 'units'} of deleted products.` : '';

export type DashboardSalesSummary = SalesTotals & { rows: ProductSales[] };

export function calculateDashboardSales(
  rows: CurrencyRow[],
  increases: ProductIncrease[],
  sellingEntries: SellingEntry[],
  online: OnlineSale[] | null,
  hasExcludedRecords = false,
): DashboardSalesSummary {
  const products = calculateProductSales(rows, increases, sellingEntries, online).filter(item => item.row.active || item.sold > 0)
    .sort((left, right) => Date.parse(right.row.date) - Date.parse(left.row.date));
  return { rows: products, ...totalSales(products, online !== null, hasExcludedRecords) };
}

export type CompanyGrowthSummary = {
  totals: SalesTotals;
  revenue: number | null;
  retailerRevenue: number | null;
  onlineRevenue: number | null;
  cogs: number | null;
  grossProfit: number | null;
  operatingExpenses: number | null;
  ledgerExpenses: number | null;
  netProfit: number | null;
  grossMargin: number | null;
  netMargin: number | null;
  products: ProductSales[];
  retailerRows: { row: CurrencyRow; amount: number | null; count: number }[];
};

export function calculateCompanyGrowth(input: {
  rows: CurrencyRow[];
  increases: ProductIncrease[];
  sales: SellingEntry[];
  online: OnlineSale[] | null;
  rate: CurrencyRateSnapshot | null;
  operatingExpenses: number | null;
  ledgerExpenses: number | null;
  hasExcludedRecords: boolean;
}): CompanyGrowthSummary {
  const { rate, hasExcludedRecords } = input;
  const products = calculateProductSales(input.rows, input.increases, input.sales, input.online);
  const totals = totalSales(products, input.online !== null, hasExcludedRecords);
  const revenue = totals.collected;
  const retailerRevenue = hasExcludedRecords || products.some(item => item.retailerInr === null) ? null : products.reduce((total, item) => total + (item.retailerInr ?? 0), 0);
  const onlineRevenue = hasExcludedRecords || input.online === null ? null : products.reduce((total, item) => total + item.onlineInr, 0);
  const cogsKnown = !hasExcludedRecords && totals.sold !== null && (totals.sold === 0 || rate !== null);
  const cogs = cogsKnown ? products.reduce((total, item) => total + item.row.usd * (rate?.usdToInr ?? 0) * item.sold, 0) : null;
  const grossProfit = revenue !== null && cogs !== null ? revenue - cogs : null;
  const netProfit = grossProfit !== null && input.operatingExpenses !== null ? grossProfit - input.operatingExpenses : null;
  const amounts = new Map(input.sales.map(item => [item.sourceId, item.retailerAmountInr]));

  return {
    totals, revenue, retailerRevenue, onlineRevenue, cogs, grossProfit,
    operatingExpenses: input.operatingExpenses,
    ledgerExpenses: input.ledgerExpenses,
    netProfit,
    grossMargin: revenue && grossProfit !== null ? grossProfit / revenue * 100 : null,
    netMargin: revenue && netProfit !== null ? netProfit / revenue * 100 : null,
    products,
    retailerRows: products.filter(item => item.retailer > 0 || item.row.active && amounts.get(item.row.id) !== undefined)
      .map(item => ({ row: item.row, amount: amounts.get(item.row.id) ?? null, count: item.retailer })),
  };
}

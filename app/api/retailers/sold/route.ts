import { NextResponse } from 'next/server';
import { getCurrentRetailer } from '@/lib/auth';
import { readRetailerSales } from '@/lib/commerce/order-data';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const answer = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'cache-control': 'no-store' } });

/** The signed-in retailer's latest paid sales, for their notifications. Staff create an order only after the payment arrives. */
export async function GET() {
  try {
    const retailer = await getCurrentRetailer();
    if (!retailer) return answer({ error: 'Sign in as a retailer.' }, 401);
    const sales = (await readRetailerSales(retailer.id)).filter(sale => sale.status !== 'cancelled').slice(0, 20);
    return answer({ retailerId: retailer.id, sales: sales.map(({ number, name, quantity, shareInr }) => ({ number, name, commissionInr: shareInr * quantity })) });
  } catch { return answer({ error: 'Sales could not be loaded.' }, 503); }
}

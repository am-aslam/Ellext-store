import { NextResponse } from 'next/server';
import { getCurrentRetailer, setRetailerAmount } from '@/lib/auth';
import { isRetailerAmount } from '@/lib/commerce/listing';
import { listRetailerProducts } from '@/lib/commerce/retailer-data';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** A retailer saves the amount they add to one product. It is always saved on their own account. */
export async function POST(request: Request) {
  try {
    const retailer = await getCurrentRetailer();
    if (!retailer) return fail('Sign in as a retailer.', 401);
    const body = await request.json().catch(() => null) as { code?: unknown; amountInr?: unknown } | null;
    if (!isRetailerAmount(body?.amountInr)) return fail('Enter your amount, 0 or more, with at most 2 decimals.', 400);
    const product = (await listRetailerProducts(retailer)).find(item => item.code === body?.code);
    if (!product) return fail('This product is not available any more.', 404);
    await setRetailerAmount(retailer.id, product.code, body.amountInr);
    return NextResponse.json({ amountInr: body.amountInr });
  } catch (error) {
    console.error('Unable to save a retailer amount.', error instanceof Error ? error.message : 'unknown');
    return fail('Your amount could not be saved. Please try again.', 503);
  }
}

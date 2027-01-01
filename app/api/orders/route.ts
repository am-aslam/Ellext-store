import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { MAX_LINES } from '@/lib/commerce/cart';
import { createOrder } from '@/lib/commerce/order-data';
import { cleanPhone } from '@/lib/commerce/whatsapp';
import { isUuid } from '@/lib/whatsapp-inbox';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });
const text = (value: unknown, max: number) => typeof value === 'string' && value.trim() && value.trim().length <= max ? value.trim() : null;

/** Creates an order from a customer's order message, after staff have checked it. */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return fail('Sign in to create an order.', 401);
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!isUuid(body?.messageId)) return fail('Choose an order message.', 400);
  const name = text(body.name, 100), address = text(body.address, 500), phone = typeof body.phone === 'string' ? cleanPhone(body.phone) : null;
  if (!name || !address) return fail('Enter the customer’s name and address.', 400);
  if (!phone) return fail('Enter a phone number of 10 to 15 digits.', 400);
  if (!Array.isArray(body.items) || !body.items.length || body.items.length > MAX_LINES) return fail('Choose at least one product.', 400);
  const items: { code: string; quantity: number; priceInr: number }[] = [];
  for (const line of body.items as (Record<string, unknown> | null)[]) {
    const { code, quantity, priceInr } = line ?? {};
    if (typeof code !== 'string' || items.some(item => item.code === code)) return fail('Choose each product once.', 400);
    if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 1 || quantity > 100) return fail('Enter a quantity from 1 to 100.', 400);
    if (typeof priceInr !== 'number' || !Number.isFinite(priceInr) || priceInr <= 0 || priceInr > 10_000_000) return fail('Enter a price above 0.', 400);
    items.push({ code, quantity, priceInr: Math.round(priceInr * 100) / 100 });
  }
  if (body.paid !== true) return fail('Confirm that the payment was received.', 400);
  try {
    const order = await createOrder({ messageId: body.messageId, name, phone, address, items }, user);
    if (order === 'not_found') return fail('This message is not an order for these products.', 404);
    if ('short' in order) return fail(`Not enough stock. ${order.short.join('; ')}. Nothing was saved.`, 409);
    return NextResponse.json(order);
  } catch (error) {
    console.error('Unable to create order.', error instanceof Error ? error.message : 'unknown');
    return fail('The order could not be saved. Try again; it will not be created twice.', 503);
  }
}

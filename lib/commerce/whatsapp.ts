import { MAX_LINES } from './cart';
import { formatInr } from './format';
import { liveSite, productPath, retailerLinkPath } from './listing';
import type { ShopProduct } from './types';

export type OrderCustomer = { name: string; phone: string; address: string };
export type OrderLine = Pick<ShopProduct, 'name' | 'code' | 'priceInr'> & { quantity: number };
export type OrderMessage = OrderCustomer & { items: { code: string; quantity: number }[]; /** Whose shared link the customer used. */ retailerId?: string };

const GREETING = 'Hello, I would like to order:';
const oneLine = (value: string) => value.split(/[\r\n]+/).map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join(', ');

/** Digits only, or null when it cannot be a phone number. */
export function cleanPhone(value: string): string | null {
  const digits = value.replace(/[\s()+.-]/g, '');
  return /^\d{10,15}$/.test(digits) ? digits : null;
}

/** Opens the retailer's own WhatsApp chat with their sign-in details. Staff press Send themselves. */
export function buildRetailerLoginUrl({ name, phone, email, password }: { name: string; phone: string; email: string; password: string }): string {
  const text = [`Hello ${name}, your EllextStore retailer account is ready.`, '', `Sign in: ${liveSite}/sign-in`, `Email: ${email}`, `Temporary password: ${password}`, '', 'After signing in, open Password and choose your own. Please do not share it with anyone.'].join('\n');
  // WhatsApp needs the country code. A 10-digit number is an Indian one.
  return `https://wa.me/${phone.length === 10 ? `91${phone}` : phone}?text=${encodeURIComponent(text)}`;
}

/** Returns null when the configured number is missing or is not a full international number. */
export function buildWhatsAppOrderUrl(number: string | undefined, items: OrderLine[], customer: OrderCustomer, origin: string, retailerId?: string): string | null {
  const digits = (number ?? '').replace(/[\s()+-]/g, '');
  if (!/^[1-9]\d{9,14}$/.test(digits)) return null;
  const text = [GREETING, '', ...items.flatMap(item => [`Product: ${item.name}`, `Code: ${item.code}`, `Quantity: ${item.quantity}`, `Price: ${formatInr(item.priceInr)}${item.quantity > 1 ? ' each' : ''}`,
    // Links only for a single product: a long message would not open in WhatsApp.
    ...(items.length === 1 ? [origin + (retailerId ? retailerLinkPath(item.code, retailerId) : productPath(item.code))] : []), '']),
    `Total: ${formatInr(items.reduce((sum, item) => sum + item.quantity * item.priceInr, 0))}`,
    '', `Name: ${oneLine(customer.name)}`, `Phone: ${oneLine(customer.phone)}`, `Address: ${oneLine(customer.address)}`].join('\n');
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

/** Reads an order message back. The customer can edit it before sending, so staff check every detail and the price comes from the shop. */
export function readOrderMessage(text: string): OrderMessage | null {
  if (!text.trimStart().startsWith(GREETING)) return null;
  const read = (label: string) => new RegExp(`^${label}: *(.+)$`, 'm').exec(text)?.[1].trim() ?? '';
  const items = new Map<string, number>();
  for (const [, code, quantity] of Array.from(text.matchAll(/^Code: *(\S+)[ \t\r]*(?:\nQuantity: *(\d{1,3})\b)?/gm)).slice(0, MAX_LINES)) items.set(code, (items.get(code) ?? 0) + Math.max(1, Number(quantity ?? 1)));
  if (!items.size) return null;
  const [, retailerId, linkCode] = /\/s\/([0-9a-f-]{36})\/(p[0-9a-f]{8})\s*$/m.exec(text) ?? [];
  return { ...(items.size === 1 && items.has(linkCode?.toUpperCase()) && { retailerId }), items: Array.from(items, ([code, quantity]) => ({ code, quantity })), name: read('Name'), phone: read('Phone'), address: read('Address') };
}

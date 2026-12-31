import { formatInr } from './format';
import type { ShopProduct } from './types';

export type OrderCustomer = { name: string; phone: string; address: string };
export type OrderMessage = OrderCustomer & { code: string; variant?: string };

const GREETING = 'Hello, I would like to order:';
const oneLine = (value: string) => value.split(/[\r\n]+/).map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join(', ');

/** Digits only, or null when it cannot be a phone number. */
export function cleanPhone(value: string): string | null {
  const digits = value.replace(/[\s()+.-]/g, '');
  return /^\d{10,15}$/.test(digits) ? digits : null;
}

/** Returns null when the configured number is missing or is not a full international number. */
export function buildWhatsAppOrderUrl(number: string | undefined, product: Pick<ShopProduct, 'name' | 'code' | 'priceInr'>, customer: OrderCustomer, productUrl: string, variantLabel?: string): string | null {
  const digits = (number ?? '').replace(/[\s()+-]/g, '');
  if (!/^[1-9]\d{9,14}$/.test(digits)) return null;
  const text = [GREETING, '', `Product: ${product.name}`, `Code: ${product.code}`, ...(variantLabel ? [`Option: ${variantLabel}`] : []), `Price: ${formatInr(product.priceInr)}`, productUrl,
    '', `Name: ${oneLine(customer.name)}`, `Phone: ${oneLine(customer.phone)}`, `Address: ${oneLine(customer.address)}`].join('\n');
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

/** Reads an order message back. The customer can edit it before sending, so staff check every detail and the price comes from the shop. */
export function readOrderMessage(text: string): OrderMessage | null {
  if (!text.trimStart().startsWith(GREETING)) return null;
  const read = (label: string) => new RegExp(`^${label}: *(.+)$`, 'm').exec(text)?.[1].trim() ?? '';
  const code = read('Code');
  if (!code) return null;
  return { code, variant: read('Option') || undefined, name: read('Name'), phone: read('Phone'), address: read('Address') };
}

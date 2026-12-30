import type { ShopProduct } from './types';

/** Returns null when the configured number is missing or is not a full international number. */
export function buildWhatsAppOrderUrl(number: string | undefined, product: Pick<ShopProduct, 'name' | 'code'>, variantLabel?: string): string | null {
  const digits = (number ?? '').replace(/[\s()+-]/g, '');
  if (!/^[1-9]\d{9,14}$/.test(digits)) return null;
  const option = variantLabel ? `\nOption: ${variantLabel}` : '';
  return `https://wa.me/${digits}?text=${encodeURIComponent(`Hello, I would like to order:\n${product.name}\nCode: ${product.code}${option}`)}`;
}

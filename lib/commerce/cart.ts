/** The cart lives only in the customer's browser. It holds codes and quantities; names and prices always come from the shop. */
export type CartLine = { code: string; quantity: number };
export const MAX_LINES = 20;
export const MAX_QUANTITY = 10;

export function parseCart(raw: string): CartLine[] {
  let value: unknown;
  try { value = JSON.parse(raw || '[]'); } catch { return []; }
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap(line => {
    const { code, quantity } = (line ?? {}) as Partial<CartLine>;
    if (typeof code !== 'string' || !/^P[0-9A-F]{8}$/.test(code) || seen.has(code) || !Number.isInteger(quantity) || quantity! < 1) return [];
    seen.add(code);
    return [{ code, quantity: Math.min(quantity!, MAX_QUANTITY) }];
  }).slice(0, MAX_LINES);
}

/** Sets one product's quantity; 0 removes it. */
export function setQuantity(lines: CartLine[], code: string, quantity: number): CartLine[] {
  if (quantity < 1) return lines.filter(line => line.code !== code);
  const next = { code, quantity: Math.min(quantity, MAX_QUANTITY) };
  return lines.some(line => line.code === code) ? lines.map(line => line.code === code ? next : line) : [...lines, next].slice(0, MAX_LINES);
}

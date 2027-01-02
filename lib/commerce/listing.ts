/** Shared links always use the live site, even when staff share from a preview or their own computer. */
export const liveSite = 'https://ellextstore.vercel.app';

/** A product's public code. It comes from the ID, so renaming the product never breaks a link or an order. */
export function productCode(id: string): string | null {
  const start = /^([0-9a-f]{8})-[0-9a-f]{4}-/i.exec(id)?.[1];
  return start ? `P${start.toUpperCase()}` : null;
}
export const productPath = (code: string) => `/shop/${code.toLowerCase()}`;
/** A retailer's own shop, apart from the EllextStore shop. Prices are looked up on the server, so nobody can change one in the link. */
export const retailerShopPath = (retailerId: string) => `/s/${retailerId}`;
export const retailerLinkPath = (code: string, retailerId: string) => `${retailerShopPath(retailerId)}/${code.toLowerCase()}`;
export const isRetailerId = (value: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
/** What a retailer may add to the retailer price: rupees and paise, 0 or more. */
export const isRetailerAmount = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= 1_000_000 && Math.round(value * 100) / 100 === value;

export type ListingFacts = { id: string; active: boolean; priceInr: number | null | undefined; available: boolean; hasPhoto: boolean };

/** Why a product is not in the public shop, or null when it is. The shop and the staff Share button both use this. */
export function notListedReason({ id, active, priceInr, available, hasPhoto }: ListingFacts): string | null {
  if (!active) return 'it is archived';
  if (!priceInr || priceInr <= 0) return 'it has no saved selling price';
  if (!available) return 'it has no units left';
  if (!hasPhoto) return 'it has no photo';
  return productCode(id) ? null : 'it has no shop code';
}

export type ShareFacts = ListingFacts & { sharedPriceInr: number };

export function shopLink(facts: ShareFacts): { link: string } | { reason: string } {
  const reason = notListedReason(facts) ?? (facts.priceInr === facts.sharedPriceInr ? null : 'the new price is not saved yet');
  return reason ? { reason } : { link: liveSite + productPath(productCode(facts.id)!) };
}

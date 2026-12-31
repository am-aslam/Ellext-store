// Public product shape. Purchase cost, stock counts and other staff data must never be added here: the shop is open to everyone.
export type ShopProduct = { code: string; name: string; category: string; priceInr: number; photo: string };

export const shopSorts = ['featured', 'price-asc', 'price-desc'] as const;
export type ShopSort = typeof shopSorts[number];
export type ShopQuery = { q: string; category: string; sort: ShopSort };

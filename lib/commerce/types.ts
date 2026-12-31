// Public product shape. Purchase cost must never be added here: the shop is open to everyone.
export type ShopVariant = { id: string; label: string; inStock: boolean };
export type ShopProduct = {
  id: string;
  code: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  priceInr: number;
  images: string[];
  inStock: boolean;
  variants?: ShopVariant[];
};

export const shopSorts = ['featured', 'price-asc', 'price-desc'] as const;
export type ShopSort = typeof shopSorts[number];
export type ShopQuery = { q: string; category: string; inStock: boolean; sort: ShopSort };

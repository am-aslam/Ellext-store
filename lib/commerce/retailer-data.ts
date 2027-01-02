import 'server-only';

import { getRetailer, type Retailer } from '@/lib/auth';
import { productPhotoLink } from '@/lib/storage';
import { isRetailerId } from './listing';
import { getShopLook } from './retailer-shop';
import type { ShopLook } from './shop-look';
import { shopSource } from './shop-source';
import type { ShopProduct } from './types';

/** What a retailer sees: the amount staff set for retailers and their own amount, null until they save one. */
export type RetailerProduct = Omit<ShopProduct, 'priceInr'> & { baseInr: number; amountInr: number | null };

export async function listRetailerProducts({ amounts }: Retailer): Promise<RetailerProduct[]> {
  return (await shopSource()).flatMap(({ code, name, category, photo, retailerInr, retailerListed }) =>
    retailerListed ? [{ code, name, category, photo, baseInr: retailerInr, amountInr: amounts[code] ?? null }] : []);
}

const addAmounts = (baseInr: number, amountInr: number) => Math.round((baseInr + amountInr) * 100) / 100;

/** A retailer's own shop, for customers: the products they saved an amount for. Only the full price leaves, never how it is split. */
export async function getRetailerShop(retailerId: string): Promise<{ look: ShopLook; products: ShopProduct[] } | null> {
  const retailer = isRetailerId(retailerId) ? await getRetailer(retailerId) : null;
  if (!retailer?.active) return null;
  const [look, listed] = await Promise.all([getShopLook(retailer), listRetailerProducts(retailer)]);
  const products = listed.flatMap(({ code, name, category, photo, baseInr, amountInr }) => amountInr === null ? [] : [{ code, name, category, photo, priceInr: addAmounts(baseInr, amountInr) }]);
  return { look, products };
}

/** For staff: also finds a product that has just sold out and a retailer who was switched off after the customer ordered. */
export async function getSharedProductForStaff(code: string, retailerId: string): Promise<(ShopProduct & { baseInr: number; retailer: { id: string; name: string } }) | null> {
  const product = (await shopSource()).find(item => item.retailerInr > 0 && item.code === code.toUpperCase());
  const retailer = product && isRetailerId(retailerId) ? await getRetailer(retailerId) : null;
  const amount = product && retailer?.amounts[product.code];
  if (!product || !retailer || amount === undefined) return null;
  return {
    code: product.code, name: product.name, category: product.category, photo: product.photoDigest ? productPhotoLink + product.photoDigest : '/ellext-icon.png',
    priceInr: addAmounts(product.retailerInr, amount), baseInr: product.retailerInr, retailer: { id: retailer.id, name: retailer.name },
  };
}

import { NextResponse } from 'next/server';
import { getCurrentRetailer } from '@/lib/auth';
import { saveShopLook } from '@/lib/commerce/retailer-shop';
import { isReadableColor, isShopPhoto, MAX_ABOUT, MAX_SHOP_NAME, shopPhotos, type ShopPhoto } from '@/lib/commerce/shop-look';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });
const oneLine = (value: unknown) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';

/** A retailer saves how their own shop looks. */
export async function PUT(request: Request) {
  try {
    const retailer = await getCurrentRetailer();
    if (!retailer) return fail('Sign in as a retailer.', 401);
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    const name = oneLine(body?.name), about = oneLine(body?.about), color = body?.color;
    if (!name || name.length > MAX_SHOP_NAME) return fail(`Enter a shop name of up to ${MAX_SHOP_NAME} characters.`, 400);
    if (about.length > MAX_ABOUT) return fail(`Keep the description under ${MAX_ABOUT} characters.`, 400);
    if (!isReadableColor(color)) return fail('Choose a darker colour, so the text on buttons can be read.', 400);
    const photos: Partial<Record<ShopPhoto, string | null>> = {};
    for (const kind of Object.keys(shopPhotos) as ShopPhoto[]) {
      const photo = body?.[kind];
      if (photo === undefined) continue;
      if (photo !== null && !isShopPhoto(kind, photo)) return fail(`The ${kind} must be a smaller PNG, JPG or WebP photo.`, 400);
      photos[kind] = photo;
    }
    await saveShopLook(retailer.id, { name, about, color, ...photos });
    return NextResponse.json({ saved: true });
  } catch (error) {
    console.error('Unable to save a retailer shop.', error instanceof Error ? error.message : 'unknown');
    return fail('Your shop could not be saved. Please try again.', 503);
  }
}

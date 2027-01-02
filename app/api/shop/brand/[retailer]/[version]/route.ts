import { isRetailerId } from '@/lib/commerce/listing';
import { readShopPhoto } from '@/lib/commerce/retailer-shop';
import { photoResponse, refusePhoto } from '@/lib/product-photo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Public: a retailer's logo or cover photo. Its address changes with the photo, so copies can be kept. */
export async function GET(_request: Request, { params }: { params: { retailer: string; version: string } }) {
  if (!isRetailerId(params.retailer) || !/^[a-f0-9]{32}$/.test(params.version)) return refusePhoto(400);
  try { return photoResponse(await readShopPhoto(params.retailer, params.version), 'public, max-age=86400'); }
  catch { return refusePhoto(503); }
}

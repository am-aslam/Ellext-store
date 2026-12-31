import { readListedPhoto } from '@/lib/commerce/shop-source';
import { photoResponse, refusePhoto } from '@/lib/product-photo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Public, but only for products in the shop. The network and the photo resizer each keep a copy, so together they stay under an hour. */
export async function GET(_request: Request, { params }: { params: { digest: string } }) {
  if (!/^[a-f0-9]{64}$/.test(params.digest)) return refusePhoto(400);
  try { return photoResponse(await readListedPhoto(params.digest), 'public, max-age=600, s-maxage=1200'); }
  catch { return refusePhoto(503); }
}

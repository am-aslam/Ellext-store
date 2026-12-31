import { getCurrentUser, readSharedProductPhoto } from '@/lib/auth';
import { photoResponse, refusePhoto } from '@/lib/product-photo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** One product photo, named by the SHA-256 of its saved text, so a link can never show a different photo. */
export async function GET(request: Request) {
  if (!await getCurrentUser()) return refusePhoto(401);
  const digest = new URL(request.url).searchParams.get('v') ?? '';
  if (!/^[a-f0-9]{64}$/.test(digest)) return refusePhoto(400);
  try { return photoResponse(await readSharedProductPhoto(digest), 'private, max-age=31536000, immutable'); }
  catch { return refusePhoto(503); }
}

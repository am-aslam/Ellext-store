import { getCurrentUser, readSharedProductPhoto } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** One product photo, named by the SHA-256 of its saved text, so a link can never show a different photo. */
export async function GET(request: Request) {
  const refuse = (status: number) => new Response(null, { status, headers: { 'cache-control': 'no-store' } });
  if (!await getCurrentUser()) return refuse(401);
  const digest = new URL(request.url).searchParams.get('v') ?? '';
  if (!/^[a-f0-9]{64}$/.test(digest)) return refuse(400);
  let photo: string | null;
  try { photo = await readSharedProductPhoto(digest); }
  catch { return refuse(503); }
  // Photos only: an SVG or HTML file opened from this address could run scripts as the signed-in user.
  const parts = /^data:(image\/(?:jpeg|png|webp|gif|avif|bmp));base64,/i.exec(photo ?? '');
  if (!photo || !parts) return refuse(404);
  return new Response(Buffer.from(photo.slice(parts[0].length), 'base64'), { headers: {
    'content-type': parts[1].toLowerCase(),
    'cache-control': 'private, max-age=31536000, immutable',
    'x-content-type-options': 'nosniff',
  } });
}

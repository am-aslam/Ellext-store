/** Sends a stored photo. Photos only: an SVG or HTML file opened from our address could run scripts. */
export function photoResponse(photo: string | null, cacheControl: string): Response {
  const parts = /^data:(image\/(?:jpeg|png|webp|gif|avif|bmp));base64,/i.exec(photo ?? '');
  if (!photo || !parts) return refusePhoto(404);
  return new Response(Buffer.from(photo.slice(parts[0].length), 'base64'), { headers: {
    'content-type': parts[1].toLowerCase(), 'cache-control': cacheControl, 'x-content-type-options': 'nosniff',
  } });
}
export const refusePhoto = (status: number) => new Response(null, { status, headers: { 'cache-control': 'no-store' } });

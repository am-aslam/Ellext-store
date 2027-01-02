/** How a retailer's shop looks to customers. The photos are addresses, never the stored files. */
export type ShopLook = { name: string; about: string; color: string; logo: string | null; cover: string | null };

export const DEFAULT_COLOR = '#426d6d';
export const MAX_SHOP_NAME = 60;
export const MAX_ABOUT = 200;
/** The longest side and the longest stored text of each photo. The database has the same text limits. */
export const shopPhotos = { logo: { side: 400, length: 400_000 }, cover: { side: 1600, length: 900_000 } } as const;
export type ShopPhoto = keyof typeof shopPhotos;

export const isShopPhoto = (kind: ShopPhoto, value: unknown): value is string =>
  typeof value === 'string' && value.length <= shopPhotos[kind].length && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value);

/** Buttons have white text and links sit on white, so the colour must be dark enough to read (WCAG 4.5:1). */
export function isReadableColor(color: unknown): color is string {
  if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/.test(color)) return false;
  const [red, green, blue] = [1, 3, 5].map(start => { const part = parseInt(color.slice(start, start + 2), 16) / 255; return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4; });
  return 1.05 / (0.2126 * red + 0.7152 * green + 0.0722 * blue + 0.05) >= 4.5;
}

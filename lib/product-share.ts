'use client';

type ProductShare = { image: string; filename: string; text: string };

function safeJpegName(value: string): string {
  return `${value.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 60) || 'ellext-product'}.jpg`;
}

async function asJpegFile(image: string, filename: string): Promise<File> {
  const response = await fetch(image);
  if (!response.ok) throw new Error('The product image could not be loaded for sharing.');
  const bitmap = await createImageBitmap(await response.blob());
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext('2d');
  if (!context) { bitmap.close(); throw new Error('This browser cannot prepare the product image.'); }
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const jpeg = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('The product image could not be converted to JPG.')), 'image/jpeg', 0.92));
  return new File([jpeg], safeJpegName(filename), { type: 'image/jpeg' });
}

export type ProductDetails = { category?: string; description: string; price: string; available: boolean; link?: string; /** Who signs the message. */ seller?: string };

/** The caption customers receive. It must never hold a purchase cost or other staff data. */
export function productShareText({ category, description, price, available, link, seller = 'EllextStore' }: ProductDetails): string {
  return [
    `📢 *${available ? 'PRODUCT AVAILABLE!' : 'PRODUCT OUT OF STOCK'}*`, '',
    `✨ *Product Name:* ${category || 'Product'}`, '',
    `📝 *Description:* ${description.trim().replace(/\s+/g, ' ').slice(0, 180)}`, '',
    `💰 *Price:* ${price}`, '',
    `📦 *Availability:* ${available ? 'In Stock' : 'Out of Stock'}`,
    `🚚 *Delivery:* ${available ? 'Available' : 'Not Available'}`, '',
    '📞 *For Orders:* DM US', '',
    ...(link ? [`🛒 *Buy now:* ${link}`, ''] : []),
    '📸 Product images attached.', '',
    `*${seller}*`,
  ].join('\n');
}

/** Opens the platform share sheet with the JPG and its caption (WhatsApp is chosen there). */
export async function shareProductWithImage({ image, filename, text }: ProductShare): Promise<void> {
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
    throw new Error('Image and caption sharing needs a browser or phone with the system share sheet. Open this page on a compatible mobile device to share to WhatsApp.');
  }
  const file = await asJpegFile(image, filename);
  // Check file support separately. Some Android share targets treat `title`
  // as the message and silently drop `text` when both are supplied.
  if (!navigator.canShare({ files: [file] })) {
    throw new Error('This device cannot share the product image and caption together. Try WhatsApp sharing from a compatible phone.');
  }
  await navigator.share({ files: [file], text });
}

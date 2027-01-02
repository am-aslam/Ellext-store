'use client';

import { useRouter } from 'next/navigation';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { ShopBanner, shopColors } from '@/components/shop/shop-banner';
import { DEFAULT_COLOR, isReadableColor, MAX_ABOUT, MAX_SHOP_NAME, shopPhotos, type ShopLook, type ShopPhoto } from '@/lib/commerce/shop-look';
import { fetchWithDataLoading } from '@/lib/data-fetch';

const labels: Record<ShopPhoto, string> = { logo: 'Logo', cover: 'Cover photo' };

/** Makes a photo small enough to store. WebP keeps a logo's see-through background. */
async function preparePhoto(file: File, { side, length }: { side: number; length: number }): Promise<string> {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('This photo could not be opened. Choose a PNG, JPG or WebP photo.'); });
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot prepare photos.');
  try {
    for (let scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height)), attempt = 0; attempt < 8; attempt += 1, scale *= 0.8) {
      canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const photo = canvas.toDataURL('image/webp', 0.86);
      if (photo.length <= length) return photo;
    }
  } finally { bitmap.close(); }
  throw new Error('This photo is too large. Choose a smaller one.');
}

export function ShopEditor({ look }: { look: ShopLook }) {
  const router = useRouter();
  const [draft, setDraft] = useState(look);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const change = (next: Partial<ShopLook>) => { setDraft(current => ({ ...current, ...next })); setError(''); setNotice(''); };
  const readable = isReadableColor(draft.color);

  const choose = async (kind: ShopPhoto, event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try { change({ [kind]: await preparePhoto(file, shopPhotos[kind]) }); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'This photo could not be used.'); }
  };
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    // An unchanged photo is an address, not a file, so it is left out and kept.
    const photos = Object.fromEntries((Object.keys(labels) as ShopPhoto[]).filter(kind => draft[kind] !== look[kind]).map(kind => [kind, draft[kind]]));
    try {
      const response = await fetchWithDataLoading('/api/retailers/shop', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: draft.name, about: draft.about, color: draft.color, ...photos }) });
      if (!response.ok) throw new Error((await response.json()).error);
      setNotice('Saved. Customers see your new shop now.'); router.refresh();
    } catch (cause) { setError(cause instanceof Error && cause.message ? cause.message : 'Your shop could not be saved. Please try again.'); }
    setBusy(false);
  };

  return <div className="shop-editor">
    <form className="app-panel order-form" onSubmit={save}>
      <label>Shop name<input required maxLength={MAX_SHOP_NAME} value={draft.name} onChange={event => change({ name: event.target.value })} /></label>
      <label>About your shop<textarea rows={3} maxLength={MAX_ABOUT} value={draft.about} onChange={event => change({ about: event.target.value })} placeholder="What you sell, or a welcome message" /></label>
      {(Object.keys(labels) as ShopPhoto[]).map(kind => <div key={kind} className="shop-editor-photo">
        <label>{labels[kind]}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={event => void choose(kind, event)} /></label>
        {draft[kind] && <button type="button" className="orders-secondary" onClick={() => change({ [kind]: null })}>Remove {labels[kind].toLowerCase()}</button>}
      </div>)}
      <div className="shop-editor-photo">
        <label>Shop colour<input type="color" value={draft.color} onChange={event => change({ color: event.target.value.toLowerCase() })} /></label>
        {draft.color !== DEFAULT_COLOR && <button type="button" className="orders-secondary" onClick={() => change({ color: DEFAULT_COLOR })}>Use standard colour</button>}
      </div>
      {!readable && <p className="order-form-error" role="alert">Choose a darker colour, so the text on buttons can be read.</p>}
      {error && <p className="order-form-error" role="alert">{error}</p>}
      <p role="status" className="shop-editor-saved">{notice}</p>
      <button type="submit" className="app-button" disabled={busy || !readable}>{busy ? 'Saving…' : 'Save my shop'}</button>
    </form>
    <section className="app-panel" aria-label="Preview"><h2>Preview</h2>
      <div className="shop-editor-preview" style={shopColors(draft.color)}><ShopBanner look={draft} /><span className="shop-order-button" aria-hidden>Buy now</span></div>
    </section>
  </div>;
}

'use client';

import { useRouter } from 'next/navigation';
import { useId, useRef, useState, type FormEvent } from 'react';
import { Check, Copy, Share2 } from 'lucide-react';
import { formatInr } from '@/lib/commerce/format';
import { isRetailerAmount, retailerLinkPath } from '@/lib/commerce/listing';
import type { RetailerProduct } from '@/lib/commerce/retailer-data';
import { fetchWithDataLoading } from '@/lib/data-fetch';
import { productShareText, shareProductWithImage } from '@/lib/product-share';

export function ShareProduct({ product, retailerId, shopName }: { product: RetailerProduct; retailerId: string; shopName: string }) {
  const { code, name, baseInr } = product;
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [saved, setSaved] = useState(product.amountInr);
  const [draft, setDraft] = useState(product.amountInr === null ? '' : String(product.amountInr));
  const [origin, setOrigin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const amount = draft.trim() === '' ? NaN : Number(draft);
  const valid = isRetailerAmount(amount);
  // The link always sells at the saved amount, so it is hidden while another amount is typed.
  const link = origin && valid && saved === amount ? origin + retailerLinkPath(code, retailerId) : '';

  const open = () => { setOrigin(window.location.origin); setError(''); setCopied(false); dialog.current?.showModal(); };
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!valid) return setError('Enter your amount, 0 or more, with at most 2 decimals.');
    setBusy(true); setError('');
    try {
      const response = await fetchWithDataLoading('/api/retailers/amount', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, amountInr: amount }) });
      if (!response.ok) throw new Error((await response.json()).error);
      setSaved(amount); router.refresh();
    } catch (cause) { setError(cause instanceof Error && cause.message ? cause.message : 'Your amount could not be saved. Please try again.'); }
    setBusy(false);
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); window.setTimeout(() => setCopied(false), 1800); }
    catch { setError('The link could not be copied. Select it and copy it yourself.'); }
  };
  const share = async () => {
    const text = productShareText({ category: product.category, description: name, price: formatInr(baseInr + amount), available: true, link, seller: shopName });
    try { await shareProductWithImage({ image: product.photo, filename: product.category, text }); }
    catch (cause) { if (!(cause instanceof Error && cause.name === 'AbortError')) setError('Sharing did not work. Copy the link instead.'); }
  };

  return <>
    <button type="button" className="shop-add" aria-label={`Share ${name}`} onClick={open}><Share2 size={18} /> Share</button>
    <dialog ref={dialog} className="orders-dialog" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>Share {name}</h2>
      <p>EllextStore amount: {formatInr(baseInr)}</p>
      <form className="order-form" onSubmit={save}>
        <label>Your amount (₹)<input type="number" inputMode="decimal" required min={0} max={1_000_000} step={0.01} value={draft} onChange={event => { setDraft(event.target.value); setError(''); }} /></label>
        <p className="retailer-total" role="status"><span>Customer pays</span><strong>{valid ? formatInr(baseInr + amount) : '—'}</strong></p>
        {error && <p className="order-form-error" role="alert">{error}</p>}
        {link ? <>
          <label>Your link<input readOnly value={link} onFocus={event => event.target.select()} /></label>
          <div><button type="button" className="app-button" onClick={share}><Share2 size={17} />Share on WhatsApp</button>
            <button type="button" className="app-button app-button-soft" onClick={copy}>{copied ? <Check size={17} /> : <Copy size={17} />}{copied ? 'Copied' : 'Copy link'}</button></div>
          <small>If you change your amount later, links you already sent show the new price.</small>
        </> : <button type="submit" className="app-button" disabled={busy}>{busy ? 'Saving…' : 'Save and get link'}</button>}
        <button type="button" className="orders-secondary" onClick={() => dialog.current?.close()}>Close</button>
      </form>
    </dialog>
  </>;
}

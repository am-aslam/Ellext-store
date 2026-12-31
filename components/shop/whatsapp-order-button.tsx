'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { MessageCircle, ShoppingBag } from 'lucide-react';
import { formatInr } from '@/lib/commerce/format';
import { buildWhatsAppOrderUrl, cleanPhone } from '@/lib/commerce/whatsapp';
import type { ShopProduct } from '@/lib/commerce/types';

type OrderProduct = Pick<ShopProduct, 'name' | 'code' | 'slug' | 'priceInr' | 'inStock' | 'variants'>;

export function WhatsAppOrderButton({ product, businessNumber }: { product: OrderProduct; businessNumber?: string }) {
  const [variantId, setVariantId] = useState('');
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const options = useRef<HTMLFieldSetElement>(null);
  // On a slow phone an option can be tapped before this code has loaded.
  useEffect(() => { setVariantId(options.current?.querySelector<HTMLInputElement>('input:checked')?.value ?? ''); }, []);
  const variants = product.variants ?? [];
  const variant = variants.find(item => item.id === variantId);
  const buildUrl = (customer: { name: string; phone: string; address: string }, origin: string) => buildWhatsAppOrderUrl(businessNumber, product, customer, `${origin}/shop/${product.slug}`, variant?.label);
  const blocked = !product.inStock ? 'This product is out of stock.'
    : !buildUrl({ name: '', phone: '', address: '' }, '') ? 'WhatsApp ordering is not available right now.'
      : variants.length > 0 && !variant ? 'Choose an option to order.' : '';

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const [name, phone, address] = ['name', 'phone', 'address'].map(field => String(form.get(field)).trim());
    if (!name || !address) return setError('Enter your name and full address.');
    if (!cleanPhone(phone)) return setError('Enter a phone number of 10 to 15 digits.');
    setError('');
    const url = buildUrl({ name, phone, address }, window.location.origin);
    if (url) window.location.assign(url);
  };

  return <div className="shop-order">
    {variants.length > 0 && <fieldset ref={options} className="shop-variants"><legend>Choose an option</legend>{variants.map(item => <label key={item.id}><input type="radio" name="variant" value={item.id} checked={item.id === variantId} disabled={!item.inStock} onChange={() => setVariantId(item.id)} /><span>{item.label}{!item.inStock && <small>Sold out</small>}</span></label>)}</fieldset>}
    <button className="shop-order-button" type="button" disabled={Boolean(blocked)} aria-describedby="shop-order-note" onClick={() => dialog.current?.showModal()}><ShoppingBag size={19} /> Buy now</button>
    <p id="shop-order-note" className="shop-order-note" aria-live="polite">{blocked || 'No account needed. You finish the order on WhatsApp.'}</p>
    <dialog ref={dialog} className="orders-dialog" aria-labelledby="shop-buy-title">
      <h2 id="shop-buy-title">Delivery details</h2>
      <p>{product.name}{variant && ` · ${variant.label}`} · {formatInr(product.priceInr)}</p>
      <form className="order-form" onSubmit={submit}>
        <label>Full name<input name="name" required maxLength={100} autoComplete="name" /></label>
        <label>Phone number<input name="phone" type="tel" required maxLength={20} autoComplete="tel" /></label>
        <label>Full address<textarea name="address" required maxLength={500} rows={3} autoComplete="street-address" placeholder="House, street, city, state and PIN code" /></label>
        {error && <p className="order-form-error" role="alert">{error}</p>}
        <button type="submit" className="shop-order-button"><MessageCircle size={19} /> Continue to WhatsApp</button>
        <button type="button" className="orders-secondary" onClick={() => dialog.current?.close()}>Cancel</button>
        <small>Press Send in WhatsApp to place your order. We receive your details only when you send the message.</small>
      </form>
    </dialog>
  </div>;
}

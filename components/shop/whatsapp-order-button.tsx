'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { MessageCircle, ShoppingBag } from 'lucide-react';
import { formatInr } from '@/lib/commerce/format';
import { buildWhatsAppOrderUrl, cleanPhone, type OrderCustomer, type OrderLine } from '@/lib/commerce/whatsapp';

export function WhatsAppOrderButton({ items, businessNumber, label = 'Buy now', plain = false, retailerId }: { items: OrderLine[]; businessNumber?: string; label?: string; plain?: boolean; retailerId?: string }) {
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const buildUrl = (customer: OrderCustomer, origin: string) => buildWhatsAppOrderUrl(businessNumber, items, customer, origin, retailerId);
  const blocked = !buildUrl({ name: '', phone: '', address: '' }, '');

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
    <button className={plain ? 'shop-text-button' : 'shop-order-button'} type="button" disabled={blocked} aria-describedby={plain ? undefined : `${id}-note`} onClick={() => dialog.current?.showModal()}>{!plain && <ShoppingBag size={19} />} {label}</button>
    {!plain && <p id={`${id}-note`} className="shop-order-note">{blocked ? 'WhatsApp ordering is not available right now.' : 'No account needed. You finish the order on WhatsApp.'}</p>}
    <dialog ref={dialog} className="orders-dialog" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>Delivery details</h2>
      <p>{items.length === 1 ? items[0].name : `${items.length} products`} · {formatInr(items.reduce((sum, item) => sum + item.quantity * item.priceInr, 0))}</p>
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

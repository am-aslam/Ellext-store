'use client';

import Image from 'next/image';
import Link from 'next/link';
import { Minus, Plus, Trash2 } from 'lucide-react';
import { MAX_QUANTITY } from '@/lib/commerce/cart';
import { formatInr } from '@/lib/commerce/format';
import { productPath } from '@/lib/commerce/listing';
import type { ShopProduct } from '@/lib/commerce/types';
import { useCart } from './use-cart';
import { WhatsAppOrderButton } from './whatsapp-order-button';

export function CartView({ products, businessNumber }: { products: ShopProduct[]; businessNumber?: string }) {
  const { ready, lines, setQuantity } = useCart();
  if (!ready) return <div className="shop-state" role="status">Loading your cart…</div>;
  const items = lines.flatMap(({ code, quantity }) => { const product = products.find(item => item.code === code); return product ? [{ ...product, quantity }] : []; });
  const gone = lines.filter(line => !items.some(item => item.code === line.code));
  const pieces = items.reduce((sum, item) => sum + item.quantity, 0);
  const total = items.reduce((sum, item) => sum + item.quantity * item.priceInr, 0);

  return <>
    {gone.length > 0 && <p className="shop-notice" role="status">{gone.length === 1 ? 'One product in your cart is' : `${gone.length} products in your cart are`} no longer available. <button type="button" onClick={() => gone.forEach(line => setQuantity(line.code, 0))}>Remove</button></p>}
    {!items.length ? <div className="shop-state"><strong>Your cart is empty</strong><p>Add products and buy them together in one order.</p><Link href="/shop">See all products</Link></div>
      : <div className="shop-cart">
        <ul className="shop-cart-lines">{items.map(item => <li key={item.code}>
          <Link href={productPath(item.code)} className="shop-cart-photo" aria-label={item.name}><Image src={item.photo} alt="" fill sizes="120px" /></Link>
          <div className="shop-cart-text">
            <Link href={productPath(item.code)}>{item.name}</Link>
            <span>{formatInr(item.priceInr)}</span>
            <div className="shop-quantity" role="group" aria-label={`Quantity of ${item.name}`}>
              <button type="button" aria-label="One less" disabled={item.quantity === 1} onClick={() => setQuantity(item.code, item.quantity - 1)}><Minus size={16} /></button>
              <output>{item.quantity}</output>
              <button type="button" aria-label="One more" disabled={item.quantity === MAX_QUANTITY} onClick={() => setQuantity(item.code, item.quantity + 1)}><Plus size={16} /></button>
            </div>
          </div>
          <div className="shop-cart-side">
            <strong>{formatInr(item.quantity * item.priceInr)}</strong>
            {items.length > 1 && <WhatsAppOrderButton items={[item]} businessNumber={businessNumber} label="Buy only this" plain />}
            <button type="button" className="shop-text-button" aria-label={`Remove ${item.name}`} onClick={() => setQuantity(item.code, 0)}><Trash2 size={16} /> Remove</button>
          </div>
        </li>)}</ul>
        <aside className="shop-summary" aria-label="Order summary">
          <h2>Order summary</h2>
          <p><span>{pieces} {pieces === 1 ? 'item' : 'items'}</span><span>{formatInr(total)}</span></p>
          <p className="shop-summary-total"><span>Total</span><strong>{formatInr(total)}</strong></p>
          <WhatsAppOrderButton items={items} businessNumber={businessNumber} label={items.length > 1 ? 'Buy all' : 'Buy now'} />
          <Link href="/shop" className="shop-text-button">Continue shopping</Link>
        </aside>
      </div>}
  </>;
}

'use client';

import { useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { buildWhatsAppOrderUrl } from '@/lib/commerce/whatsapp';
import type { ShopProduct } from '@/lib/commerce/types';

type OrderProduct = Pick<ShopProduct, 'name' | 'code' | 'inStock' | 'variants'>;

export function WhatsAppOrderButton({ product, businessNumber }: { product: OrderProduct; businessNumber?: string }) {
  const [variantId, setVariantId] = useState('');
  const variants = product.variants ?? [];
  const variant = variants.find(item => item.id === variantId);
  const url = buildWhatsAppOrderUrl(businessNumber, product, variant?.label);
  const blocked = !product.inStock ? 'This product is out of stock.'
    : !url ? 'WhatsApp ordering is not available right now.'
      : variants.length > 0 && !variant ? 'Choose an option to order.' : '';

  return <div className="shop-order">
    {variants.length > 0 && <fieldset className="shop-variants"><legend>Choose an option</legend>{variants.map(item => <label key={item.id}><input type="radio" name="variant" value={item.id} checked={item.id === variantId} disabled={!item.inStock} onChange={() => setVariantId(item.id)} /><span>{item.label}{!item.inStock && <small>Out of stock</small>}</span></label>)}</fieldset>}
    {url && !blocked
      ? <a className="shop-order-button" href={url} target="_blank" rel="noopener noreferrer"><MessageCircle size={19} /> Order on WhatsApp</a>
      : <button className="shop-order-button" type="button" disabled aria-describedby="shop-order-note"><MessageCircle size={19} /> Order on WhatsApp</button>}
    <p id="shop-order-note" className="shop-order-note" aria-live="polite">{blocked || 'Opens WhatsApp with the product details filled in.'}</p>
  </div>;
}

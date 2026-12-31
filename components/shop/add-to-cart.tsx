'use client';

import Link from 'next/link';
import { Check, ShoppingCart } from 'lucide-react';
import { MAX_LINES } from '@/lib/commerce/cart';
import { useCart } from './use-cart';

export function AddToCart({ code, name }: { code: string; name: string }) {
  const { ready, lines, setQuantity } = useCart();
  if (lines.some(line => line.code === code)) return <Link href="/shop/cart" className="shop-add" data-added aria-label={`${name} is in your cart. View cart`}><Check size={18} /> View cart</Link>;
  const full = lines.length >= MAX_LINES;
  return <button type="button" className="shop-add" disabled={!ready || full} aria-label={`Add ${name} to cart`} onClick={() => setQuantity(code, 1)}><ShoppingCart size={18} /> {full ? 'Cart is full' : 'Add to cart'}</button>;
}

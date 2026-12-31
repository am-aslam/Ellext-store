'use client';

import { useMemo, useSyncExternalStore } from 'react';
import { parseCart, setQuantity } from '@/lib/commerce/cart';

const KEY = 'ellext-shop-cart';
const CHANGED = 'ellext-shop-cart-changed';
// Browsers that block storage keep the cart until the page is closed.
let memory = '';
const read = () => { try { return localStorage.getItem(KEY) ?? memory; } catch { return memory; } };
const subscribe = (listener: () => void) => {
  window.addEventListener('storage', listener); window.addEventListener(CHANGED, listener);
  return () => { window.removeEventListener('storage', listener); window.removeEventListener(CHANGED, listener); };
};

export function useCart() {
  const raw = useSyncExternalStore<string | null>(subscribe, read, () => null);
  const lines = useMemo(() => parseCart(raw ?? ''), [raw]);
  return {
    /** False while the server's page is still waking up, when the cart is not known yet. */
    ready: raw !== null, lines,
    setQuantity: (code: string, quantity: number) => {
      memory = JSON.stringify(setQuantity(parseCart(read()), code, quantity));
      try { localStorage.setItem(KEY, memory); } catch { /* kept in memory */ }
      window.dispatchEvent(new Event(CHANGED));
    },
  };
}

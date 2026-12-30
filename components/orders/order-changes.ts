'use client';

import { useSyncExternalStore } from 'react';
import type { OrderChanges, OrderEvent } from '@/lib/commerce/staff-types';

// Demo only: status changes live in this browser tab, shared by Orders and Inbox, and a refresh clears them.
const none: OrderChanges = {};
let changes = none;
const listeners = new Set<() => void>();

export function addOrderChange(orderId: string, event: OrderEvent) {
  changes = { ...changes, [orderId]: [...(changes[orderId] ?? []), event] };
  listeners.forEach(listener => listener());
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const useOrderChanges = () => useSyncExternalStore(subscribe, () => changes, () => none);

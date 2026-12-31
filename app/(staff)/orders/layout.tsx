import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { OrdersShell } from '@/components/orders/orders-shell';
import { getCurrentUser } from '@/lib/auth';
import { listOrders } from '@/lib/commerce/order-data';

export const dynamic = 'force-dynamic';

// Every orders page repeats this check, because Next.js can load a page without running its layout again.
export default async function OrdersLayout({ children }: { children: ReactNode }) {
  if (!await getCurrentUser()) redirect('/sign-in?next=%2Forders');
  const orders = await listOrders().catch(error => { console.error('Unable to load orders.', error); return null; });
  return <OrdersShell orders={orders}>{children}</OrdersShell>;
}

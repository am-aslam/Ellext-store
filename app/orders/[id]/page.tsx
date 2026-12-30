import { notFound, redirect } from 'next/navigation';
import { OrderDetail } from '@/components/orders/order-detail';
import { getCurrentUser } from '@/lib/auth';
import { getOrder } from '@/lib/commerce/staff-data';

export const dynamic = 'force-dynamic';

export default async function OrderPage({ params }: { params: { id: string } }) {
  if (!await getCurrentUser()) redirect('/sign-in?next=%2Forders');
  const order = await getOrder(params.id);
  if (!order) notFound();
  return <OrderDetail key={order.id} order={order} />;
}

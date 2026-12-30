import { orderStatusLabels } from '@/lib/commerce/orders';
import type { OrderStatus } from '@/lib/commerce/staff-types';

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return <span className={`inbox-order-status orders-status-${status}`}>{orderStatusLabels[status]}</span>;
}

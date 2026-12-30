import { Check, X } from 'lucide-react';
import { formatDateTime } from '@/lib/commerce/messaging';
import { orderStatusLabels, orderSteps } from '@/lib/commerce/orders';
import type { Order } from '@/lib/commerce/staff-types';

/** A cancelled order shows only what happened; any other order also shows the steps still to come. */
export function OrderProgress({ order }: { order: Order }) {
  const steps = order.status === 'cancelled' ? order.history.map(event => event.status) : orderSteps;
  return <ol className="orders-progress" aria-label="Order progress">{steps.map(status => {
    const event = order.history.find(item => item.status === status);
    return <li key={status} className={status === 'cancelled' ? 'orders-step-cancelled' : event ? 'orders-step-done' : undefined} aria-current={order.status === status ? 'step' : undefined}>
      <span className="orders-step-mark" aria-hidden>{status === 'cancelled' ? <X size={15} /> : event && <Check size={15} />}</span>
      <span><b>{orderStatusLabels[status]}</b>{event ? <time dateTime={event.at} suppressHydrationWarning>{formatDateTime(event.at)}</time> : <small>Not yet</small>}</span>
    </li>;
  })}</ol>;
}

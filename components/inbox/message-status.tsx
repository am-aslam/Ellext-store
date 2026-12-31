import { Check, CheckCheck, CircleAlert, CircleHelp, Clock3 } from 'lucide-react';
import type { MessageStatus as Status } from '@/lib/commerce/staff-types';

const looks: Record<Status, { label: string; icon: typeof Check; showLabel?: boolean }> = {
  sending: { label: 'Sending', icon: Clock3 },
  sent: { label: 'Sent', icon: Check },
  delivered: { label: 'Delivered', icon: CheckCheck },
  read: { label: 'Read', icon: CheckCheck },
  failed: { label: 'Not delivered', icon: CircleAlert, showLabel: true },
  unconfirmed: { label: 'Not confirmed', icon: CircleHelp, showLabel: true },
};

export function MessageStatus({ status }: { status: Status }) {
  const { label, icon: Icon, showLabel } = looks[status];
  return <span className="inbox-status" data-status={status} title={label}><Icon size={16} aria-hidden /><span className={showLabel ? undefined : 'visually-hidden'}>{label}</span></span>;
}

import Link from 'next/link';
import { formatDay, formatTime, getMessagePreview, getReplyWindow } from '@/lib/commerce/messaging';
import type { ConversationSummary } from '@/lib/commerce/staff-types';
import { Avatar } from './avatar';

export function ConversationList({ conversations, activeId, now }: { conversations: ConversationSummary[]; activeId: string | null; now: number }) {
  return <ul className="inbox-list">{conversations.map(({ id, customer, unread, lastMessage, lastCustomerMessageAt }) => {
    const day = formatDay(lastMessage.sentAt, now);
    return <li key={id}><Link href={`/inbox/${id}`} aria-current={activeId === id ? 'page' : undefined}>
      <Avatar customer={customer} />
      <span>
        <span className="inbox-row"><b>{customer.name}</b><time dateTime={lastMessage.sentAt} suppressHydrationWarning>{day === 'Today' ? formatTime(lastMessage.sentAt) : day}</time></span>
        <span className="inbox-row"><span className="inbox-preview">{lastMessage.direction === 'out' && 'You: '}{getMessagePreview(lastMessage)}</span>{unread > 0 && <span className="inbox-unread">{unread}<span className="visually-hidden"> unread</span></span>}</span>
        {!getReplyWindow(lastCustomerMessageAt, now).open && <small>Reply window closed</small>}
      </span>
    </Link></li>;
  })}</ul>;
}

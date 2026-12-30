import Link from 'next/link';
import { formatDateTime, getReplyWindow } from '@/lib/commerce/messaging';
import type { ConversationSummary } from '@/lib/commerce/staff-types';

export function ConversationList({ conversations, activeId, now }: { conversations: ConversationSummary[]; activeId: string | null; now: number }) {
  if (!conversations.length) return <div className="inbox-state"><strong>No conversations yet</strong><p>Customer messages will appear here.</p></div>;
  return <ul className="inbox-list">{conversations.map(({ id, customer, unread, lastMessage, lastCustomerMessageAt }) => <li key={id}>
    <Link href={`/inbox/${id}`} aria-current={activeId === id ? 'page' : undefined}>
      <span className="inbox-row"><b>{customer.name}</b><time dateTime={lastMessage.sentAt} suppressHydrationWarning>{formatDateTime(lastMessage.sentAt)}</time></span>
      <span className="inbox-row"><span className="inbox-preview">{lastMessage.direction === 'out' && 'You: '}{lastMessage.text}</span>{unread > 0 && <span className="inbox-unread">{unread}<span className="visually-hidden"> unread</span></span>}</span>
      {!getReplyWindow(lastCustomerMessageAt, now).open && <small>Templates only</small>}
    </Link>
  </li>)}</ul>;
}

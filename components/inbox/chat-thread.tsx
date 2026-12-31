'use client';

import Link from 'next/link';
import { ArrowLeft, Search, UserRound } from 'lucide-react';
import { Fragment, useEffect, useRef, useState } from 'react';
import { findCurrentOrder, formatDay, formatTime, formatTimeLeft, getReplyWindow, listSharedFiles, searchMessages, splitMatches } from '@/lib/commerce/messaging';
import type { Conversation, Message } from '@/lib/commerce/staff-types';
import { MessageAttachment } from './attachment';
import { Avatar } from './avatar';
import { CustomerPanel } from './customer-panel';
import { useInbox } from './inbox-shell';
import { MessageStatus } from './message-status';
import { OrderRequestCard } from './order-request';
import { ReplyBox } from './reply-box';

export function ChatThread({ conversation }: { conversation: Conversation }) {
  const { id, customer, lastCustomerMessageAt } = conversation;
  const { orders } = conversation;
  const { now, refresh, outbox, sendReply, retryReply, removeReply } = useInbox();
  // Once the server has a reply, its version is the right one.
  const waiting = (outbox[id] ?? []).filter(reply => !conversation.messages.some(message => message.id === reply.id));
  const messages: Message[] = [...conversation.messages, ...waiting.map(({ id: messageId, text, sentAt, status }) => ({ id: messageId, text, sentAt, status, direction: 'out' as const }))];
  const [showDetails, setShowDetails] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [search, setSearch] = useState('');
  const log = useRef<HTMLDivElement>(null);
  const query = search.trim();
  const visible = searchMessages(messages, query);
  const replyWindow = getReplyWindow(lastCustomerMessageAt, now);
  const currentOrder = findCurrentOrder(orders ?? []);

  const newestId = messages[messages.length - 1]?.id;
  const newestIncomingId = messages.findLast(message => message.direction === 'in')?.id;

  const unsentCount = waiting.filter(reply => reply.error).length;

  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight; }, [newestId, unsentCount, showDetails, replyWindow.open, query]);

  // Only a chat that is really on screen counts as read.
  useEffect(() => {
    if (!newestIncomingId) return;
    const markRead = () => {
      if (document.hidden) return;
      document.removeEventListener('visibilitychange', markRead);
      fetch('/api/inbox/read', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ conversationId: id, messageId: newestIncomingId }) })
        .then(response => { if (response.ok) refresh(); }).catch(() => {});
    };
    document.addEventListener('visibilitychange', markRead);
    markRead();
    return () => document.removeEventListener('visibilitychange', markRead);
  }, [id, newestIncomingId, refresh]);

  return <div className="inbox-chat" data-details={showDetails ? 'open' : 'closed'}>
    <div className="inbox-chat-main">
      <header className="inbox-chat-header">
        <Link href="/inbox" className="inbox-icon-button inbox-back" aria-label="Back to conversations"><ArrowLeft size={20} /></Link>
        <Avatar customer={customer} />
        <div><h2>{customer.name}</h2><p className={replyWindow.open ? 'inbox-window-open' : 'inbox-window-closed'}>{replyWindow.open ? `Reply window · ${formatTimeLeft(replyWindow.msLeft)}` : 'Reply window closed'}</p></div>
        <button type="button" className="inbox-icon-button inbox-search-toggle" aria-expanded={showSearch} aria-controls="inbox-search" aria-label="Search messages" onClick={() => { setShowSearch(!showSearch); setSearch(''); }}><Search size={20} /></button>
        <button type="button" className="inbox-icon-button inbox-details-toggle" aria-expanded={showDetails} aria-controls="inbox-customer" aria-label="Customer and orders" onClick={() => setShowDetails(current => !current)}><UserRound size={20} /></button>
      </header>
      <div className="inbox-search" id="inbox-search" role="search" data-open={showSearch}>
        <Search size={18} aria-hidden />
        <input type="search" aria-label="Search this chat" placeholder="Search this chat" maxLength={100} value={search} onChange={event => setSearch(event.target.value)} />
        {query && <p role="status">{visible.length ? `${visible.length} ${visible.length === 1 ? 'message' : 'messages'} found` : 'No messages match your search'}</p>}
      </div>
      <div className="inbox-messages" ref={log} role="log" aria-label={`Messages with ${customer.name}`} tabIndex={0}>
        {visible.map((message, index) => {
          const day = formatDay(message.sentAt, now);
          const unsent = waiting.find(reply => reply.id === message.id && reply.error);
          return <Fragment key={message.id}>
            {(index === 0 || formatDay(visible[index - 1].sentAt, now) !== day) && <div className="inbox-day"><span suppressHydrationWarning>{day}</span></div>}
            <div className={`inbox-message inbox-message-${message.direction}`}>
              <div className="inbox-bubble">
                <span className="visually-hidden">{message.direction === 'in' ? customer.name : 'You'}: </span>
                {message.attachment && <MessageAttachment attachment={message.attachment} />}
                {message.text && <p>{splitMatches(message.text, query).map((part, position) => position % 2 ? <mark key={position}>{part}</mark> : part)}</p>}
                {!unsent && <small>{message.staffName && `${message.staffName} · `}<time dateTime={message.sentAt} suppressHydrationWarning>{formatTime(message.sentAt)}</time>{message.status && <MessageStatus status={message.status} />}</small>}
              </div>
              {message.orderRequest && <OrderRequestCard conversationId={id} messageId={message.id} request={message.orderRequest} order={orders?.find(order => order.messageId === message.id && order.status !== 'cancelled')} canCreate={orders !== null} />}
              {unsent && <div className="inbox-unsent" role="alert"><span>{unsent.error}</span><button type="button" onClick={() => retryReply(id, unsent)}>Try again</button>{unsent.canRemove && <button type="button" onClick={() => removeReply(id, unsent.id)}>Remove</button>}</div>}
            </div>
          </Fragment>;
        })}
      </div>
      {replyWindow.open ? <ReplyBox conversationId={id} onSend={text => { setSearch(''); return sendReply(id, text); }} />
        : <div className="inbox-templates"><p>More than 24 hours have passed since the customer’s last message, so WhatsApp does not allow a reply. You can type here again once they write to you.</p></div>}
    </div>
    <CustomerPanel customer={customer} orders={orders} currentOrder={currentOrder} files={listSharedFiles(messages)} />
  </div>;
}

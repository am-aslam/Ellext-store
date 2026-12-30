'use client';

import Link from 'next/link';
import { ArrowLeft, Search, UserRound } from 'lucide-react';
import { Fragment, useEffect, useRef, useState } from 'react';
import { findCurrentOrder, formatDay, formatTime, formatTimeLeft, getReplyWindow, listSharedFiles, searchMessages, splitMatches } from '@/lib/commerce/messaging';
import { applyOrderChanges } from '@/lib/commerce/orders';
import { useOrderChanges } from '@/components/orders/order-changes';
import type { Conversation, MessageStatus } from '@/lib/commerce/staff-types';
import { MessageAttachment } from './attachment';
import { Avatar } from './avatar';
import { CustomerPanel } from './customer-panel';
import { useInbox, type OutgoingMessage } from './inbox-shell';
import { ReplyBox } from './reply-box';
import { TemplatePicker } from './template-picker';

const statusLabels: Record<MessageStatus, string> = { sent: 'Sent', delivered: 'Delivered', read: 'Read', failed: 'Not delivered' };

export function ChatThread({ conversation }: { conversation: Conversation }) {
  const { id, customer, lastCustomerMessageAt } = conversation;
  const orderChanges = useOrderChanges();
  const orders = conversation.orders.map(order => applyOrderChanges(order, orderChanges));
  const { now, refreshNow, sent, addSent } = useInbox();
  const [showDetails, setShowDetails] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [search, setSearch] = useState('');
  const log = useRef<HTMLDivElement>(null);
  const messages = [...conversation.messages, ...(sent[id] ?? [])];
  const query = search.trim();
  const visible = searchMessages(messages, query);
  const replyWindow = getReplyWindow(lastCustomerMessageAt, now);
  const currentOrder = findCurrentOrder(orders);

  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight; }, [messages.length, showDetails, replyWindow.open, query]);

  // Check again at the moment of sending: the window may have closed since the last clock update.
  const sendReply = (message: OutgoingMessage) => {
    if (!getReplyWindow(lastCustomerMessageAt, Date.now()).open) { refreshNow(); return false; }
    addSent(id, message);
    setSearch('');
    return true;
  };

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
          return <Fragment key={message.id}>
            {(index === 0 || formatDay(visible[index - 1].sentAt, now) !== day) && <div className="inbox-day"><span suppressHydrationWarning>{day}</span></div>}
            <div className={`inbox-message inbox-message-${message.direction}`}>
              <div className="inbox-bubble">
                <span className="visually-hidden">{message.direction === 'in' ? customer.name : 'You'}: </span>
                {message.attachment && <MessageAttachment attachment={message.attachment} />}
                {message.text && <p>{splitMatches(message.text, query).map((part, position) => position % 2 ? <mark key={position}>{part}</mark> : part)}</p>}
              </div>
              <small>{message.templateId && 'Template · '}<time dateTime={message.sentAt} suppressHydrationWarning>{formatTime(message.sentAt)}</time>{message.status && <span className={message.status === 'failed' ? 'inbox-failed' : undefined}> · {statusLabels[message.status]}</span>}</small>
            </div>
          </Fragment>;
        })}
      </div>
      {replyWindow.open ? <ReplyBox conversationId={id} onSend={sendReply} />
        : <TemplatePicker values={{ name: customer.name, order: (currentOrder ?? orders[0])?.number }} onSend={(text, templateId) => { addSent(id, { text, templateId }); setSearch(''); }} />}
    </div>
    <CustomerPanel customer={customer} orders={orders} currentOrder={currentOrder} files={listSharedFiles(messages)} />
  </div>;
}

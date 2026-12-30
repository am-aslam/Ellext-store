'use client';

import Link from 'next/link';
import { ArrowLeft, UserRound } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatDateTime, formatTimeLeft, getReplyWindow } from '@/lib/commerce/messaging';
import type { Conversation, MessageStatus } from '@/lib/commerce/staff-types';
import { CustomerPanel } from './customer-panel';
import { useInbox } from './inbox-shell';
import { ReplyBox } from './reply-box';
import { TemplatePicker } from './template-picker';

const statusLabels: Record<MessageStatus, string> = { sent: 'Sent', delivered: 'Delivered', read: 'Read', failed: 'Not delivered' };

export function ChatThread({ conversation }: { conversation: Conversation }) {
  const { id, customer, orders, lastCustomerMessageAt } = conversation;
  const { now, refreshNow, sent, addSent } = useInbox();
  const [showDetails, setShowDetails] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const messages = [...conversation.messages, ...(sent[id] ?? [])];
  const replyWindow = getReplyWindow(lastCustomerMessageAt, now);

  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight; }, [messages.length, showDetails, replyWindow.open]);

  // Check again at the moment of sending: the window may have closed since the last clock update.
  const sendReply = (text: string) => {
    if (!getReplyWindow(lastCustomerMessageAt, Date.now()).open) { refreshNow(); return false; }
    addSent(id, text);
    return true;
  };

  return <div className="inbox-chat" data-details={showDetails ? 'open' : 'closed'}>
    <div className="inbox-chat-main">
      <header className="inbox-chat-header">
        <Link href="/inbox" className="inbox-icon-button inbox-back" aria-label="Back to conversations"><ArrowLeft size={20} /></Link>
        <div><h2>{customer.name}</h2><p className={replyWindow.open ? 'inbox-window-open' : 'inbox-window-closed'}>{replyWindow.open ? `Reply window open · ${formatTimeLeft(replyWindow.msLeft)}` : 'Reply window closed'}</p></div>
        <button type="button" className="inbox-icon-button inbox-details-toggle" aria-expanded={showDetails} aria-controls="inbox-customer" aria-label="Customer and orders" onClick={() => setShowDetails(current => !current)}><UserRound size={20} /></button>
      </header>
      <div className="inbox-messages" ref={log} role="log" aria-label={`Messages with ${customer.name}`} tabIndex={0}>
        {messages.map(message => <div key={message.id} className={`inbox-message inbox-message-${message.direction}`}>
          <span className="visually-hidden">{message.direction === 'in' ? customer.name : 'You'}: </span>
          <p>{message.text}</p>
          <small>{message.templateId && 'Template · '}<time dateTime={message.sentAt} suppressHydrationWarning>{formatDateTime(message.sentAt)}</time>{message.status && <span className={message.status === 'failed' ? 'inbox-failed' : undefined}> · {statusLabels[message.status]}</span>}</small>
        </div>)}
      </div>
      {replyWindow.open ? <ReplyBox conversationId={id} onSend={sendReply} />
        : <TemplatePicker values={{ name: customer.name, order: orders[0]?.number }} onSend={(text, templateId) => addSent(id, text, templateId)} />}
    </div>
    <CustomerPanel customer={customer} orders={orders} />
  </div>;
}

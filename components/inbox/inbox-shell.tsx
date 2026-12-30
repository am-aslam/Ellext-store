'use client';

import Link from 'next/link';
import { useRouter, useSelectedLayoutSegment } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useTransition, type ReactNode } from 'react';
import { BrandLogo } from '@/components/brand-logo';
import { MobileFinanceNav } from '@/components/mobile-finance-nav';
import { inboxTabs, isInTab, type InboxTab } from '@/lib/commerce/messaging';
import type { ConversationSummary, Message, MessageTemplate } from '@/lib/commerce/staff-types';
import { ConversationList } from './conversation-list';
import { InboxRail } from './inbox-rail';

export type OutgoingMessage = Pick<Message, 'text' | 'templateId' | 'attachment'>;
type InboxState = {
  now: number;
  refreshNow: () => void;
  templates: MessageTemplate[];
  sent: Record<string, Message[]>;
  addSent: (conversationId: string, message: OutgoingMessage) => void;
  drafts: Record<string, string>;
  setDraft: (conversationId: string, text: string) => void;
};
const InboxContext = createContext<InboxState | null>(null);
const emptyTabs: Record<InboxTab, [string, string]> = {
  All: ['No conversations yet', 'Customer messages will appear here.'],
  New: ['No new messages', 'You have read everything.'],
  Closed: ['No closed chats', 'Chats appear here 24 hours after the customer’s last message.'],
};

export function useInbox(): InboxState {
  const state = useContext(InboxContext);
  if (!state) throw new Error('useInbox must be used inside InboxShell.');
  return state;
}

/** Replies and drafts live here, in page memory only: nothing is sent, and a refresh clears them. */
export function InboxShell({ conversations, templates, serverNow, children }: { conversations: ConversationSummary[] | null; templates: MessageTemplate[]; serverNow: number; children: ReactNode }) {
  const router = useRouter();
  const activeId = useSelectedLayoutSegment();
  const [now, setNow] = useState(serverNow);
  const [sent, setSent] = useState<InboxState['sent']>({});
  const [drafts, setDrafts] = useState<InboxState['drafts']>({});
  const [openedIds, setOpenedIds] = useState<string[]>([]);
  // Chats already read when the tab was chosen. A chat read later stays in New until the next switch.
  const [tab, setTab] = useState<{ name: InboxTab; readIds: string[] }>({ name: 'All', readIds: [] });
  const [retrying, startRetry] = useTransition();
  const refreshNow = useCallback(() => setNow(Date.now()), []);

  useEffect(() => {
    refreshNow();
    const timer = window.setInterval(refreshNow, 15_000);
    return () => window.clearInterval(timer);
  }, [refreshNow]);

  useEffect(() => {
    if (activeId) setOpenedIds(current => current.includes(activeId) ? current : [...current, activeId]);
  }, [activeId]);

  const state = useMemo<InboxState>(() => ({
    now, refreshNow, templates, sent, drafts,
    addSent: (conversationId, content) => setSent(current => {
      const previous = current[conversationId] ?? [];
      const message: Message = { ...content, id: `local-${conversationId}-${previous.length}`, direction: 'out', sentAt: new Date().toISOString(), status: 'sent' };
      return { ...current, [conversationId]: [...previous, message] };
    }),
    setDraft: (conversationId, text) => setDrafts(current => ({ ...current, [conversationId]: text })),
  }), [now, refreshNow, templates, sent, drafts]);

  const rows = conversations?.filter(item => isInTab({ ...item, unread: tab.readIds.includes(item.id) ? 0 : item.unread }, tab.name, now)).map(conversation => ({
    ...conversation,
    unread: openedIds.includes(conversation.id) ? 0 : conversation.unread,
    lastMessage: sent[conversation.id]?.slice(-1)[0] ?? conversation.lastMessage,
  })).sort((a, b) => b.lastMessage.sentAt.localeCompare(a.lastMessage.sentAt));

  return <InboxContext.Provider value={state}><main className="inbox-page" data-chat={activeId ? 'open' : 'none'}><div className="inbox-card">
    <InboxRail active="/inbox" />
    <section className="inbox-list-pane" aria-label="Conversations">
      <div className="finance-mobile-topline"><MobileFinanceNav active="/inbox" /><Link href="/" className="currency-mobile-home"><BrandLogo /></Link></div>
      <header className="inbox-heading"><h1>Inbox</h1><span className="inbox-demo" title="Nothing is sent or saved">Demo data</span></header>
      {rows ? <>
        <div className="inbox-tabs" role="group" aria-label="Filter chats">{inboxTabs.map(name => <button key={name} type="button" aria-pressed={tab.name === name} onClick={() => setTab({ name, readIds: openedIds })}>{name}</button>)}</div>
        {rows.length ? <ConversationList conversations={rows} activeId={activeId} now={now} />
          : <div className="inbox-state" role="status"><strong>{emptyTabs[tab.name][0]}</strong><p>{emptyTabs[tab.name][1]}</p></div>}
      </> : <div className="inbox-state" role="alert"><strong>Conversations could not be loaded</strong><p>Check your connection and try again.</p><button type="button" disabled={retrying} onClick={() => startRetry(() => router.refresh())}>{retrying ? 'Trying…' : 'Try again'}</button></div>}
    </section>
    <section className="inbox-chat-pane" aria-label="Chat">{children}</section>
  </div></main></InboxContext.Provider>;
}

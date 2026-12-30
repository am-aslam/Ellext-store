'use client';

import Link from 'next/link';
import { useRouter, useSelectedLayoutSegment } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useTransition, type ReactNode } from 'react';
import { BrandLogo } from '@/components/brand-logo';
import { MobileFinanceNav } from '@/components/mobile-finance-nav';
import { StaffSidebar } from '@/components/staff-sidebar';
import type { ConversationSummary, Message, MessageTemplate } from '@/lib/commerce/staff-types';
import { ConversationList } from './conversation-list';

type InboxState = {
  now: number;
  refreshNow: () => void;
  templates: MessageTemplate[];
  sent: Record<string, Message[]>;
  addSent: (conversationId: string, text: string, templateId?: string) => void;
  drafts: Record<string, string>;
  setDraft: (conversationId: string, text: string) => void;
};
const InboxContext = createContext<InboxState | null>(null);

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
    addSent: (conversationId, text, templateId) => setSent(current => {
      const previous = current[conversationId] ?? [];
      const message: Message = { id: `local-${conversationId}-${previous.length}`, direction: 'out', text, sentAt: new Date().toISOString(), status: 'sent', templateId };
      return { ...current, [conversationId]: [...previous, message] };
    }),
    setDraft: (conversationId, text) => setDrafts(current => ({ ...current, [conversationId]: text })),
  }), [now, refreshNow, templates, sent, drafts]);

  const rows = conversations?.map(conversation => ({
    ...conversation,
    unread: openedIds.includes(conversation.id) ? 0 : conversation.unread,
    lastMessage: sent[conversation.id]?.slice(-1)[0] ?? conversation.lastMessage,
  })).sort((a, b) => b.lastMessage.sentAt.localeCompare(a.lastMessage.sentAt));

  return <InboxContext.Provider value={state}><main className="page-shell"><div className="dashboard currency-dashboard">
    <StaffSidebar active="/inbox" />
    <section className="main-panel currency-main inbox-main" data-chat={activeId ? 'open' : 'none'}>
      <header className="currency-header inbox-header"><div>
        <div className="finance-mobile-topline"><MobileFinanceNav active="/inbox" /><Link href="/" className="currency-mobile-home"><BrandLogo /></Link></div>
        <span className="currency-kicker">ELLEXTSTORE · CUSTOMERS</span><h1>Inbox</h1>
      </div><span className="inbox-demo">Demo data · nothing is sent</span></header>
      <div className="inbox-grid">
        <section className="inbox-list-pane" aria-label="Conversations">
          {rows ? <ConversationList conversations={rows} activeId={activeId} now={now} />
            : <div className="inbox-state" role="alert"><strong>Conversations could not be loaded</strong><p>Check your connection and try again.</p><button type="button" disabled={retrying} onClick={() => startRetry(() => router.refresh())}>{retrying ? 'Trying…' : 'Try again'}</button></div>}
        </section>
        <section className="inbox-chat-pane" aria-label="Chat">{children}</section>
      </div>
    </section>
  </div></main></InboxContext.Provider>;
}

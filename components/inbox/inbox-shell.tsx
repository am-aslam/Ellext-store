'use client';

import Link from 'next/link';
import { useRouter, useSelectedLayoutSegment } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from 'react';
import { BrandLogo } from '@/components/brand-logo';
import { MobileFinanceNav } from '@/components/mobile-finance-nav';
import { inboxTabs, isInTab, type InboxTab } from '@/lib/commerce/messaging';
import type { ConversationSummary } from '@/lib/commerce/staff-types';
import { ConversationList } from './conversation-list';
import { InboxRail } from './inbox-rail';

type InboxState = {
  now: number;
  /** Loads the list and the open chat again. */
  refresh: () => void;
  /** Returns null when the reply was accepted, or what went wrong. */
  sendReply: (conversationId: string, text: string) => Promise<string | null>;
  drafts: Record<string, string>;
  setDraft: (conversationId: string, text: string) => void;
};
const REFRESH_MS = 10_000;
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

/** Drafts live here, in page memory only, so they survive switching chats but not a page reload. */
export function InboxShell({ conversations, serverNow, children }: { conversations: ConversationSummary[] | null; serverNow: number; children: ReactNode }) {
  const router = useRouter();
  const activeId = useSelectedLayoutSegment();
  const [now, setNow] = useState(serverNow);
  const [drafts, setDrafts] = useState<InboxState['drafts']>({});
  const [tab, setTab] = useState<InboxTab>('All');
  // A chat opened from the New tab stays there until the next tab switch, so it doesn't vanish while being read.
  const [openedIds, setOpenedIds] = useState<string[]>([]);
  const [refreshing, startRefresh] = useTransition();
  const attempts = useRef<Record<string, { messageId: string; text: string }>>({});
  const refresh = useCallback(() => { setNow(Date.now()); startRefresh(() => router.refresh()); }, [router]);

  // Starts counting again after each refresh finishes, so slow ones never pile up.
  useEffect(() => {
    if (refreshing) return;
    const refreshVisible = () => { if (!document.hidden) refresh(); };
    const timer = window.setInterval(refreshVisible, REFRESH_MS);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', refreshVisible); };
  }, [refresh, refreshing]);

  useEffect(() => {
    if (activeId) setOpenedIds(current => current.includes(activeId) ? current : [...current, activeId]);
  }, [activeId]);

  const sendReply = useCallback(async (conversationId: string, text: string) => {
    // Until the server gives a clear answer, trying again reuses the same ID, so the customer can't get it twice.
    const last = attempts.current[conversationId];
    const attempt = last?.text === text ? last : { messageId: crypto.randomUUID(), text };
    attempts.current[conversationId] = attempt;
    try {
      const response = await fetch('/api/inbox/reply', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ conversationId, ...attempt }) });
      const result = await response.json().catch(() => null) as { error?: string; status?: string } | null;
      if (response.status < 500 || (response.status === 502 && result?.error)) delete attempts.current[conversationId];
      refresh();
      return response.ok && result?.status ? null : result?.error ?? 'The reply could not be sent. Try again.';
    } catch { return 'No answer from the server. Check your connection and press Send again; it will not be sent twice.'; }
  }, [refresh]);

  const state = useMemo<InboxState>(() => ({
    now, refresh, sendReply, drafts,
    setDraft: (conversationId, text) => setDrafts(current => ({ ...current, [conversationId]: text })),
  }), [now, refresh, sendReply, drafts]);

  const rows = conversations?.map(item => item.id === activeId ? { ...item, unread: 0 } : item)
    .filter(item => isInTab(item, tab, now) || (tab === 'New' && openedIds.includes(item.id)));

  return <InboxContext.Provider value={state}><main className="inbox-page" data-chat={activeId ? 'open' : 'none'}><div className="inbox-card">
    <InboxRail active="/inbox" />
    <section className="inbox-list-pane" aria-label="Conversations">
      <div className="finance-mobile-topline"><MobileFinanceNav active="/inbox" /><Link href="/" className="currency-mobile-home"><BrandLogo /></Link></div>
      <header className="inbox-heading"><h1>Inbox</h1></header>
      {rows ? <>
        <div className="inbox-tabs" role="group" aria-label="Filter chats">{inboxTabs.map(name => <button key={name} type="button" aria-pressed={tab === name} onClick={() => { setTab(name); setOpenedIds([]); }}>{name}</button>)}</div>
        {rows.length ? <ConversationList conversations={rows} activeId={activeId} now={now} />
          : <div className="inbox-state" role="status"><strong>{emptyTabs[tab][0]}</strong><p>{emptyTabs[tab][1]}</p></div>}
      </> : <div className="inbox-state" role="alert"><strong>Conversations could not be loaded</strong><p>Check your connection and try again.</p><button type="button" disabled={refreshing} onClick={refresh}>{refreshing ? 'Trying…' : 'Try again'}</button></div>}
    </section>
    <section className="inbox-chat-pane" aria-label="Chat">{children}</section>
  </div></main></InboxContext.Provider>;
}

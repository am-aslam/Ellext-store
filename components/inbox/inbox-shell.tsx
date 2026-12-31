'use client';

import { Bell, BellOff } from 'lucide-react';
import { useRouter, useSelectedLayoutSegment } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from 'react';
import { inboxTabs, isInTab, type InboxTab } from '@/lib/commerce/messaging';
import type { ConversationSummary, MessageStatus } from '@/lib/commerce/staff-types';
import { ConversationList } from './conversation-list';
import { useAlerts } from './inbox-alerts';

/** canRemove: the server clearly did not send it. Without that it may have been sent, so only trying again is safe. */
export type OutgoingReply = { id: string; text: string; sentAt: string; status: MessageStatus; error?: string; canRemove?: boolean };
type InboxState = {
  now: number;
  /** Loads the list and the open chat again. */
  refresh: () => void;
  /** Replies that the server has not shown yet, oldest first, by conversation. */
  outbox: Record<string, OutgoingReply[]>;
  /** Shows the reply at once, then sends it. Returns WhatsApp's reason when it refused, otherwise null. */
  sendReply: (conversationId: string, text: string) => Promise<string | null>;
  /** Uses the same ID, so a reply that did get through is not sent twice. */
  retryReply: (conversationId: string, reply: OutgoingReply) => Promise<string | null>;
  removeReply: (conversationId: string, messageId: string) => void;
  drafts: Record<string, string>;
  setDraft: (conversationId: string, text: string) => void;
};
const REFRESH_MS = 10_000;
const CONNECTED_REFRESH_MS = 60_000;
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
  const [outbox, setOutbox] = useState<InboxState['outbox']>({});
  // One queue per chat, so quick replies reach the customer in the order they were written.
  const queues = useRef<Record<string, Promise<unknown>>>({});
  const refresh = useCallback(() => { setNow(Date.now()); startRefresh(() => router.refresh()); }, [router]);

  const busy = useRef(false);
  const changed = useRef(false);
  busy.current = refreshing;
  // Several pings close together need only one more refresh. A hidden page refreshes when it is shown again.
  const onPing = useCallback(() => {
    if (document.hidden) return;
    if (busy.current) changed.current = true; else refresh();
  }, [refresh]);
  const { connected, listen, receive, on, setOn, canAsk, ask } = useAlerts();
  useEffect(() => listen(onPing), [listen, onPing]);
  // Updates the menu count from the list that was just loaded.
  useEffect(() => {
    if (conversations) receive({ at: serverNow, chats: conversations.filter(chat => chat.unread > 0) });
  }, [conversations, serverNow, receive]);

  // Starts counting again after each refresh finishes, so slow ones never pile up.
  useEffect(() => {
    if (refreshing) return;
    if (changed.current) { changed.current = false; refresh(); return; }
    const refreshVisible = () => { if (!document.hidden) refresh(); };
    const timer = window.setInterval(refreshVisible, connected ? CONNECTED_REFRESH_MS : REFRESH_MS);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', refreshVisible); };
  }, [refresh, refreshing, connected]);

  useEffect(() => {
    if (activeId) setOpenedIds(current => current.includes(activeId) ? current : [...current, activeId]);
  }, [activeId]);

  const removeReply = useCallback((conversationId: string, messageId: string) =>
    setOutbox(current => ({ ...current, [conversationId]: (current[conversationId] ?? []).filter(reply => reply.id !== messageId) })), []);

  const retryReply = useCallback((conversationId: string, { id, text, sentAt }: OutgoingReply) => {
    const show = (change: Pick<OutgoingReply, 'status' | 'error' | 'canRemove'>) => setOutbox(current => {
      const replies = current[conversationId] ?? [];
      const reply = { id, text, sentAt, ...change };
      return { ...current, [conversationId]: replies.some(item => item.id === id) ? replies.map(item => item.id === id ? reply : item) : [...replies, reply] };
    });
    const send = async () => {
      try {
        const response = await fetch('/api/inbox/reply', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ conversationId, messageId: id, text }) });
        const result = await response.json().catch(() => null) as { error?: string; status?: MessageStatus } | null;
        const refusedByWhatsApp = response.status === 502 && !!result?.error;
        if (response.ok && result?.status) show({ status: result.status });
        else if (refusedByWhatsApp) show({ status: 'failed' });
        else show({ status: 'failed', error: result?.error ?? 'The reply could not be sent.', canRemove: response.status < 500 });
        refresh();
        return refusedByWhatsApp ? result!.error! : null;
      } catch {
        show({ status: 'failed', error: 'No answer from the server. Try again; it will not be sent twice.' });
        return null;
      }
    };
    show({ status: 'sending' });
    const sent = (queues.current[conversationId] ?? Promise.resolve()).then(send);
    queues.current[conversationId] = sent;
    return sent;
  }, [refresh]);

  const sendReply = useCallback((conversationId: string, text: string) =>
    retryReply(conversationId, { id: crypto.randomUUID(), text, sentAt: new Date().toISOString(), status: 'sending' }), [retryReply]);

  const state = useMemo<InboxState>(() => ({
    now, refresh, outbox, sendReply, retryReply, removeReply, drafts,
    setDraft: (conversationId, text) => setDrafts(current => ({ ...current, [conversationId]: text })),
  }), [now, refresh, outbox, sendReply, retryReply, removeReply, drafts]);

  const rows = conversations?.map(item => item.id === activeId ? { ...item, unread: 0 } : item)
    .filter(item => isInTab(item, tab, now) || (tab === 'New' && openedIds.includes(item.id)));

  return <InboxContext.Provider value={state}><main className="inbox-page" data-chat={activeId ? 'open' : 'none'}>
    <section className="inbox-list-pane" aria-label="Conversations">
      <header className="inbox-heading"><h1>Inbox</h1><button type="button" className="inbox-icon-button" aria-pressed={on} aria-label="Message alerts" title={on ? 'Alerts are on' : 'Alerts are off'} onClick={() => setOn(!on)}>{on ? <Bell size={20} /> : <BellOff size={20} />}</button></header>
      {on && canAsk && <button type="button" className="inbox-allow-alerts" onClick={ask}>Allow pop-ups when this tab is in the background</button>}
      {rows ? <>
        <div className="inbox-tabs" role="group" aria-label="Filter chats">{inboxTabs.map(name => <button key={name} type="button" aria-pressed={tab === name} onClick={() => { setTab(name); setOpenedIds([]); }}>{name}</button>)}</div>
        {rows.length ? <ConversationList conversations={rows} activeId={activeId} now={now} />
          : <div className="inbox-state" role="status"><strong>{emptyTabs[tab][0]}</strong><p>{emptyTabs[tab][1]}</p></div>}
      </> : <div className="inbox-state" role="alert"><strong>Conversations could not be loaded</strong><p>Check your connection and try again.</p><button type="button" disabled={refreshing} onClick={refresh}>{refreshing ? 'Trying…' : 'Try again'}</button></div>}
    </section>
    <section className="inbox-chat-pane" aria-label="Chat">{children}</section>
  </main></InboxContext.Provider>;
}

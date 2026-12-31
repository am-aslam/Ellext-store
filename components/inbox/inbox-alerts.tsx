'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { MessageCircle, X } from 'lucide-react';
import { findNewChats, type UnreadChat } from '@/lib/commerce/messaging';
import { useInboxPings } from './use-inbox-pings';

type Snapshot = { at: number; chats: UnreadChat[] };
type Popup = { text: string; href: string };
type Alerts = {
  connected: boolean;
  /** Calls the listener on every inbox ping. Returns a function that stops it. */
  listen: (listener: () => void) => () => void;
  /** Takes unread counts another part of the page already loaded. */
  receive: (snapshot: Snapshot) => void;
  /** Checks the counts now. */
  recount: () => void;
  on: boolean;
  setOn: (on: boolean) => void;
  /** True while the browser has not asked about pop-ups outside this tab yet. */
  canAsk: boolean;
  ask: () => void;
};

const CHECK_MS = 20_000;
const CONNECTED_CHECK_MS = 60_000;
const POPUP_MS = 7_000;
const SETTING = 'ellextstore:ui:v1:message-alerts';
const AlertsContext = createContext<Alerts | null>(null);
export const InboxAlertsProvider = AlertsContext.Provider;

export function useAlerts(): Alerts {
  const alerts = useContext(AlertsContext);
  if (!alerts) throw new Error('useAlerts must be used inside StaffShell.');
  return alerts;
}

const openChat = (pathname: string) => /^\/inbox\/([^/]+)/.exec(pathname)?.[1];

let audio: AudioContext | undefined;
/** Two short notes. Browsers allow sound only after the first click or key press on the page. */
function playSound() {
  if (!navigator.userActivation?.hasBeenActive) return;
  try {
    audio ??= new AudioContext();
    void audio.resume();
    for (const [pitch, delay] of [[880, 0], [1175, 0.13]]) {
      const start = audio.currentTime + delay;
      const note = audio.createOscillator();
      const volume = audio.createGain();
      note.frequency.value = pitch;
      volume.gain.setValueAtTime(0.0001, start);
      volume.gain.exponentialRampToValueAtTime(0.2, start + 0.02);
      volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
      note.connect(volume).connect(audio.destination);
      note.start(start);
      note.stop(start + 0.24);
    }
  } catch { /* No sound on this device; the count and pop-up still show. */ }
}

/** Unread count, sound and pop-ups for the whole staff app. StaffShell runs this once. */
export function useInboxAlerts() {
  const pathname = usePathname();
  const router = useRouter();
  const [chats, setChats] = useState<UnreadChat[]>([]);
  const [newOrders, setNewOrders] = useState(0);
  const [popup, setPopup] = useState<Popup | null>(null);
  const [on, setOnState] = useState(true);
  const [canAsk, setCanAsk] = useState(false);
  const latest = useRef<Snapshot | null>(null);
  const listeners = useRef(new Set<() => void>());
  const page = useRef({ pathname, on });
  page.current = { pathname, on };

  useEffect(() => {
    try { setOnState(localStorage.getItem(SETTING) !== 'off'); } catch { /* Alerts stay on. */ }
    setCanAsk('Notification' in window && Notification.permission === 'default');
  }, []);

  const receive = useCallback((next: Snapshot) => {
    const before = latest.current;
    if (before && next.at < before.at) return;
    latest.current = next;
    setChats(next.chats);
    // The first answer only sets the count, so opening the app does not alert about old messages.
    if (!before) return;
    const reading = document.hidden ? undefined : openChat(page.current.pathname);
    const fresh = findNewChats(before.chats, next.chats).filter(chat => chat.id !== reading);
    if (!fresh.length) return;
    const text = fresh.length === 1 ? 'New WhatsApp message' : `New messages in ${fresh.length} chats`;
    const href = fresh.length === 1 ? `/inbox/${fresh[0].id}` : '/inbox';
    setPopup({ text, href });
    if (!page.current.on) return;
    const announce = () => {
      playSound();
      if (!document.hidden || !('Notification' in window) || Notification.permission !== 'granted') return;
      try {
        // No customer details here: this can show on a locked or shared screen.
        const notice = new Notification('EllextStore', { body: text, icon: '/ellext-icon.png', tag: 'inbox-message' });
        notice.onclick = () => { window.focus(); router.push(href); notice.close(); };
      } catch { /* Android needs a service worker for this. */ }
    };
    // With several tabs open, only one makes the sound.
    if (navigator.locks) void navigator.locks.request('ellext-message-alert', { ifAvailable: true }, async lock => {
      if (!lock) return;
      announce();
      await new Promise(resolve => setTimeout(resolve, 3_000));
    });
    else announce();
  }, [router]);

  const checking = useRef(false);
  const again = useRef(false);
  const check = useCallback(async () => {
    if (checking.current) { again.current = true; return; }
    checking.current = true;
    try {
      do {
        again.current = false;
        const response = await fetch('/api/inbox/unread', { cache: 'no-store' });
        if (!response.ok) continue;
        const next = await response.json() as Snapshot & { newOrders: number };
        receive(next);
        setNewOrders(next.newOrders);
      } while (again.current);
    } catch { /* Offline: the next check tries again. */ } finally { checking.current = false; }
  }, [receive]);

  const onPing = useCallback(() => { void check(); listeners.current.forEach(listener => listener()); }, [check]);
  const connected = useInboxPings(onPing);

  // Keeps checking in a hidden tab too, because that is when an alert matters most.
  useEffect(() => {
    void check();
    const timer = window.setInterval(check, connected ? CONNECTED_CHECK_MS : CHECK_MS);
    return () => window.clearInterval(timer);
  }, [check, connected]);

  useEffect(() => {
    if (!popup) return;
    const timer = window.setTimeout(() => setPopup(null), POPUP_MS);
    return () => window.clearTimeout(timer);
  }, [popup]);

  // The chat on screen is being read, so it is not counted.
  const reading = openChat(pathname);
  const unread = chats.reduce((total, chat) => chat.id === reading ? total : total + chat.unread, 0);

  useEffect(() => {
    const title = document.title.replace(/^\(\d+\+?\) /, '');
    document.title = unread ? `(${formatCount(unread)}) ${title}` : title;
  }, [unread, pathname]);

  const listen = useCallback((listener: () => void) => { listeners.current.add(listener); return () => { listeners.current.delete(listener); }; }, []);
  const setOn = useCallback((next: boolean) => {
    setOnState(next);
    if (next) playSound();
    try { localStorage.setItem(SETTING, next ? 'on' : 'off'); } catch { /* Kept until the page is reloaded. */ }
  }, []);
  const ask = useCallback(() => { void Notification.requestPermission().then(answer => setCanAsk(answer === 'default')); }, []);

  const alerts = useMemo<Alerts>(() => ({ connected, listen, receive, recount: check, on, setOn, canAsk, ask }), [connected, listen, receive, check, on, setOn, canAsk, ask]);
  return { alerts, unread, newOrders, popup, closePopup: () => setPopup(null) };
}

export const formatCount = (count: number) => count > 99 ? '99+' : String(count);

export function UnreadBadge({ count, label }: { count: number; label: string }) {
  return count > 0 ? <span className="inbox-unread app-badge">{formatCount(count)}<span className="visually-hidden"> {label}</span></span> : null;
}

export function MessagePopup({ popup, onClose }: { popup: Popup | null; onClose: () => void }) {
  return <div className="app-message-popup" role="status">{popup && <div>
    <MessageCircle size={20} aria-hidden /><span>{popup.text}</span>
    <Link href={popup.href} onClick={onClose}>Open</Link>
    <button type="button" aria-label="Close message alert" onClick={onClose}><X size={17} /></button>
  </div>}</div>;
}

'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, X } from 'lucide-react';
import { formatInr } from '@/lib/commerce/format';

type Sold = { number: string; name: string; commissionInr: number };
const CHECK_MS = 30_000;
const orderNumber = (sale: Sold) => Number(sale.number.replace(/\D/g, ''));
const soldText = ({ name, commissionInr }: Sold) => `One of your items was sold: ${name}.${commissionInr > 0 ? ` Your commission of ${formatInr(commissionInr)} will be credited to your bank account soon.` : ''}`;

// shortcut: closed notifications are remembered in this browser only, and nothing arrives while the panel is closed. Push messages would need a service worker.
const seenKey = (retailerId: string) => `ellextstore:ui:v1:sold-seen:${retailerId}`;
const readSeen = (key: string) => { try { return Number(localStorage.getItem(key)) || 0; } catch { return 0; } };

export function SoldAlerts() {
  const router = useRouter();
  const [sales, setSales] = useState<Sold[]>([]);
  const [canAsk, setCanAsk] = useState(false);
  const key = useRef('');
  const newest = useRef<number | null>(null);

  const check = useCallback(async () => {
    try {
      const response = await fetch('/api/retailers/sold', { cache: 'no-store' });
      if (!response.ok) return;
      const result = await response.json() as { retailerId: string; sales: Sold[] };
      key.current = seenKey(result.retailerId);
      const seen = readSeen(key.current);
      setSales(result.sales.filter(sale => orderNumber(sale) > seen));
      const latest = Math.max(0, ...result.sales.map(orderNumber));
      const before = newest.current;
      newest.current = Math.max(latest, before ?? 0);
      // The first answer only fills the list, so opening the panel does not pop up old sales.
      if (before === null || latest <= before) return;
      router.refresh();
      if (!document.hidden || !('Notification' in window) || Notification.permission !== 'granted') return;
      const notice = new Notification('EllextStore', { body: soldText(result.sales[0]), icon: '/ellext-icon.png', tag: 'item-sold' });
      notice.onclick = () => { window.focus(); notice.close(); };
    } catch { /* Offline, or Android without a service worker: the list still shows at the next check. */ }
  }, [router]);

  useEffect(() => {
    setCanAsk('Notification' in window && Notification.permission === 'default');
    void check();
    const timer = window.setInterval(check, CHECK_MS);
    return () => window.clearInterval(timer);
  }, [check]);

  const close = () => {
    try { localStorage.setItem(key.current, String(Math.max(readSeen(key.current), ...sales.map(orderNumber)))); } catch { /* They show again after a reload. */ }
    setSales([]);
  };
  const ask = () => { void Notification.requestPermission().then(answer => setCanAsk(answer === 'default')); };

  return <div className="sold-alerts">
    <div role="status">{sales.length > 0 && <section className="sold-alert" aria-label="New sales">
      <Bell size={20} aria-hidden />
      <ul>{sales.map(sale => <li key={sale.number}>{soldText(sale)} <small>{sale.number}</small></li>)}</ul>
      <button type="button" aria-label="Close sale notifications" onClick={close}><X size={18} /></button>
    </section>}</div>
    {canAsk && <button type="button" className="app-button app-button-soft" onClick={ask}><Bell size={17} />Show sale pop-ups on this device</button>}
  </div>;
}

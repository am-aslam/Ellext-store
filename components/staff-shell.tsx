'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useRef, type ReactNode } from 'react';
import { ArrowLeftRight, ChartNoAxesColumnIncreasing, LayoutDashboard, LogOut, Menu, MessageCircle, Package, Percent, ReceiptText, ShieldCheck, ShoppingBag, Store, TrendingUp, X } from 'lucide-react';
import { InboxAlertsProvider, MessagePopup, UnreadBadge, useInboxAlerts } from '@/components/inbox/inbox-alerts';
import { BrandLogo } from '@/components/brand-logo';
import { fetchWithDataLoading } from '@/lib/data-fetch';
import { hasFullAccess, roleLabels, type UserRole } from '@/lib/roles';

const staffRoutes = [
  { href: '/', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/currency-exchange', label: 'Currency Exchange', icon: ArrowLeftRight },
  { href: '/product-percentage', label: 'Product Percentage', icon: Percent },
  { href: '/selling-details', label: 'Selling Details', icon: ChartNoAxesColumnIncreasing },
  { href: '/ellext-retailers', label: 'Retailers', icon: Store },
  { href: '/expense-ledger', label: 'Expense Ledger', icon: ReceiptText },
  { href: '/inbox', label: 'Inbox', icon: MessageCircle },
  { href: '/orders', label: 'Orders', icon: Package },
  { href: '/shop', label: 'Shop', icon: ShoppingBag, newTab: true },
  { href: '/super-admin', label: 'Super Admin', icon: ShieldCheck, superAdminOnly: true },
  { href: '/company-growth', label: 'Company Growth', icon: TrendingUp, superAdminOnly: true },
];

// These two read customer data while loading, so they are not fetched ahead. The others only carry the page itself.
const readsDatabase = ['/inbox', '/orders'];

async function signOut() {
  await fetchWithDataLoading('/api/auth/sign-out', { method: 'POST' });
  window.location.assign('/sign-in');
}

/** Page frame, icon rail and phone menu for every staff page. Hiding a link is not access control: each page checks the role on the server. */
export function StaffShell({ user, children }: { user: { name: string; email: string; role: UserRole }; children: ReactNode }) {
  const pathname = usePathname();
  const menu = useRef<HTMLDialogElement>(null);
  const profile = useRef<HTMLDialogElement>(null);
  const { alerts, unread, newOrders, popup, closePopup } = useInboxAlerts();
  const closeMenu = () => menu.current?.close();
  const routes = staffRoutes.filter(route => hasFullAccess(user.role) || !route.superAdminOnly);
  const current = (href: string) => pathname === href || (href !== '/' && pathname.startsWith(`${href}/`)) ? 'page' as const : undefined;

  const initial = user.name.trim().slice(0, 1).toUpperCase();
  const profileButton = { type: 'button' as const, 'aria-label': 'Profile', 'aria-haspopup': 'dialog' as const, onClick: () => profile.current?.showModal() };

  return <div className="app-page"><div className="app-card">
    <aside className="app-rail">
      <span className="app-rail-logo"><BrandLogo /></span>
      <nav aria-label="Main navigation">{routes.map(({ href, label, icon: Icon, newTab }) => <Link key={href} href={href} target={newTab ? '_blank' : undefined} prefetch={newTab ? false : readsDatabase.includes(href) ? undefined : true} className="app-rail-item" aria-current={current(href)}><Icon size={21} strokeWidth={1.8} /><span className="app-rail-label">{label}</span>{href === '/inbox' && <UnreadBadge count={unread} label="unread" />}{href === '/orders' && <UnreadBadge count={newOrders} label="new" />}</Link>)}</nav>
      <button {...profileButton} className="app-rail-item"><span className="app-profile-initial">{initial}</span><span className="app-rail-label">Profile</span></button>
    </aside>
    <div className="app-topbar">
      <button type="button" className="app-menu-button" aria-label="Open menu" aria-haspopup="dialog" onClick={() => menu.current?.showModal()}><Menu size={21} /><UnreadBadge count={unread + newOrders} label="new" /></button>
      <Link href="/"><BrandLogo /></Link>
      <button {...profileButton} className="app-profile-button"><span className="app-profile-initial">{initial}</span></button>
    </div>
    <dialog ref={menu} className="app-menu" aria-label="Menu" onClick={event => { if (event.target === event.currentTarget) closeMenu(); }}>
      <div>
        <header><BrandLogo /><button type="button" className="app-menu-button" aria-label="Close menu" onClick={closeMenu}><X size={20} /></button></header>
        <nav aria-label="Main navigation">{routes.map(({ href, label, icon: Icon, newTab }) => <Link key={href} href={href} target={newTab ? '_blank' : undefined} prefetch={newTab ? false : undefined} className="app-menu-item" aria-current={current(href)} onClick={closeMenu}><Icon size={20} strokeWidth={1.8} />{label}{href === '/inbox' && <UnreadBadge count={unread} label="unread" />}{href === '/orders' && <UnreadBadge count={newOrders} label="new" />}</Link>)}</nav>
      </div>
    </dialog>
    <dialog ref={profile} className="app-profile" aria-label="Profile" onClick={event => { if (event.target === event.currentTarget) profile.current?.close(); }}>
      <div>
        <header><span className="app-profile-initial">{initial}</span><div><strong>{user.name}</strong><small>{user.email}</small><em>{roleLabels[user.role]}</em></div><button type="button" className="app-menu-button" aria-label="Close profile" onClick={() => profile.current?.close()}><X size={20} /></button></header>
        <button type="button" className="app-menu-item" onClick={signOut}><LogOut size={20} />Sign out</button>
      </div>
    </dialog>
    <InboxAlertsProvider value={alerts}>{children}</InboxAlertsProvider>
    <MessagePopup popup={popup} onClose={closePopup} />
  </div></div>;
}

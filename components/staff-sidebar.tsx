'use client';

import Link from 'next/link';
import { LogOut } from 'lucide-react';
import { BrandLogo } from '@/components/brand-logo';
import { financeRoutes, type FinanceRoute } from '@/components/mobile-finance-nav';
import { fetchWithDataLoading } from '@/lib/data-fetch';

export async function signOut() {
  await fetchWithDataLoading('/api/auth/sign-out', { method: 'POST' });
  window.location.assign('/sign-in');
}

export function StaffSidebar({ active }: { active: FinanceRoute }) {
  return <aside className="sidebar currency-sidebar">
    <Link href="/" className="brand currency-brand"><BrandLogo /></Link>
    <nav className="primary-nav" aria-label="Main navigation">
      {financeRoutes.filter(route => route.href !== '/company-growth').map(({ href, label, icon: Icon }) => <Link key={href} className={`nav-link ${active === href ? 'selected' : ''}`} href={href} aria-current={active === href ? 'page' : undefined}><Icon size={19} strokeWidth={1.8} /><span>{label}</span></Link>)}
    </nav>
    <button className="logout currency-logout staff-logout" type="button" onClick={signOut}><LogOut size={17} /> Sign out</button>
  </aside>;
}

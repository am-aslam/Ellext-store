'use client';

import Image from 'next/image';
import Link from 'next/link';
import { LogOut } from 'lucide-react';
import { financeRoutes, type FinanceRoute } from '@/components/mobile-finance-nav';
import { fetchWithDataLoading } from '@/lib/data-fetch';

async function signOut() {
  await fetchWithDataLoading('/api/auth/sign-out', { method: 'POST' });
  window.location.assign('/sign-in');
}

/** Icon menu shared by Inbox and Orders. */
export function InboxRail({ active }: { active: FinanceRoute }) {
  return <aside className="inbox-rail">
    <span className="inbox-rail-logo"><Image src="/ellext-icon.png" alt="EllextStore" width={34} height={34} /></span>
    <nav aria-label="Main navigation">
      {financeRoutes.filter(route => route.href !== '/company-growth').map(({ href, label, icon: Icon }) => <Link key={href} href={href} className="inbox-rail-item" aria-current={href === active ? 'page' : undefined}><Icon size={21} strokeWidth={1.8} /><span className="inbox-rail-label">{label}</span></Link>)}
    </nav>
    <button type="button" className="inbox-rail-item" onClick={signOut}><LogOut size={20} /><span className="inbox-rail-label">Sign out</span></button>
  </aside>;
}

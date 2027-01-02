'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const links = [['/retailers', 'Dashboard'], ['/retailers/products', 'Products'], ['/retailers/shop', 'My shop'], ['/retailers/password', 'Password']] as const;

export function RetailerNav() {
  const pathname = usePathname();
  return <nav className="retailer-nav" aria-label="Retailer">{links.map(([href, label]) => <Link key={href} href={href} aria-current={pathname === href ? 'page' : undefined}>{label}</Link>)}</nav>;
}

'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition, type FormEvent } from 'react';
import { Search } from 'lucide-react';
import type { ShopQuery, ShopSort } from '@/lib/commerce/types';

export function ProductFilters({ query }: { query: ShopQuery }) {
  const router = useRouter();
  const [draft, setDraft] = useState(query);
  const [pending, startTransition] = useTransition();
  const { q, category, sort } = query;
  // Follow the URL when the visitor clears filters or uses Back.
  useEffect(() => { setDraft({ q, category, sort }); }, [q, category, sort]);

  const apply = (next: ShopQuery) => {
    setDraft(next);
    const params = new URLSearchParams();
    if (next.q.trim()) params.set('q', next.q.trim());
    if (next.category) params.set('category', next.category);
    if (next.sort !== 'featured') params.set('sort', next.sort);
    const search = params.toString();
    startTransition(() => router.push(search ? `/shop?${search}` : '/shop', { scroll: false }));
  };
  const submit = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); apply(draft); };

  return <form className="shop-filters" role="search" action="/shop" onSubmit={submit} aria-busy={pending}>
    {category && <input type="hidden" name="category" value={category} />}
    <div className="shop-search"><label className="visually-hidden" htmlFor="shop-q">Search products</label><input id="shop-q" name="q" type="search" maxLength={100} value={draft.q} onChange={event => setDraft({ ...draft, q: event.target.value })} placeholder="Search products" /><button type="submit" aria-label="Search"><Search size={18} /></button></div>
    <select name="sort" aria-label="Sort by" value={draft.sort} onChange={event => apply({ ...draft, sort: event.target.value as ShopSort })}><option value="featured">Newest</option><option value="price-asc">Price: low to high</option><option value="price-desc">Price: high to low</option></select>
  </form>;
}

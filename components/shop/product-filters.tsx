'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition, type FormEvent } from 'react';
import { Search } from 'lucide-react';
import type { ShopQuery, ShopSort } from '@/lib/commerce/types';

export function ProductFilters({ query, categories }: { query: ShopQuery; categories: string[] }) {
  const router = useRouter();
  const [draft, setDraft] = useState(query);
  const [pending, startTransition] = useTransition();
  const { q, category, inStock, sort } = query;
  // Follow the URL when the visitor clears filters or uses Back.
  useEffect(() => { setDraft({ q, category, inStock, sort }); }, [q, category, inStock, sort]);

  const apply = (next: ShopQuery) => {
    setDraft(next);
    const params = new URLSearchParams();
    if (next.q.trim()) params.set('q', next.q.trim());
    if (next.category) params.set('category', next.category);
    if (next.inStock) params.set('inStock', '1');
    if (next.sort !== 'featured') params.set('sort', next.sort);
    const search = params.toString();
    startTransition(() => router.push(search ? `/shop?${search}` : '/shop', { scroll: false }));
  };
  const submit = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); apply(draft); };

  return <form className="shop-filters" role="search" action="/shop" onSubmit={submit} aria-busy={pending}>
    <div className="shop-search"><label className="visually-hidden" htmlFor="shop-q">Search products</label><input id="shop-q" name="q" type="search" maxLength={100} value={draft.q} onChange={event => setDraft({ ...draft, q: event.target.value })} placeholder="Search by name or code" /><button type="submit" aria-label="Search"><Search size={18} /></button></div>
    <label className="shop-select"><span>Category</span><select name="category" value={draft.category} onChange={event => apply({ ...draft, category: event.target.value })}><option value="">All</option>{categories.map(item => <option key={item} value={item}>{item}</option>)}</select></label>
    <label className="shop-select"><span>Sort by</span><select name="sort" value={draft.sort} onChange={event => apply({ ...draft, sort: event.target.value as ShopSort })}><option value="featured">Featured</option><option value="price-asc">Price: low to high</option><option value="price-desc">Price: high to low</option></select></label>
    <label className="shop-check"><input type="checkbox" name="inStock" value="1" checked={draft.inStock} onChange={event => apply({ ...draft, inStock: event.target.checked })} /> In stock only</label>
  </form>;
}

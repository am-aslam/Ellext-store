'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';

const MOVE_MS = 5_000;

/** A row of banners that moves by itself. It stops for anyone who points at it, tabs into it, pauses it or asks their device for less motion. */
export function BannerRow({ children }: { children: React.ReactNode }) {
  const track = useRef<HTMLDivElement>(null);
  const resting = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [scrolls, setScrolls] = useState(false);

  useEffect(() => {
    const row = track.current!;
    setPlaying(!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const watcher = new ResizeObserver(() => setScrolls(row.scrollWidth > row.clientWidth + 1));
    watcher.observe(row);
    return () => watcher.disconnect();
  }, []);

  const move = (direction: 1 | -1) => {
    const row = track.current;
    const first = row?.firstElementChild;
    if (!row || !first) return;
    const end = row.scrollWidth - row.clientWidth;
    const step = first.getBoundingClientRect().width + parseFloat(getComputedStyle(row).columnGap);
    const left = direction === 1 ? (row.scrollLeft >= end - 2 ? 0 : row.scrollLeft + step) : (row.scrollLeft <= 2 ? end : row.scrollLeft - step);
    row.scrollTo({ left, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  useEffect(() => {
    if (!playing || !scrolls) return;
    const timer = window.setInterval(() => { if (!resting.current && !document.hidden) move(1); }, MOVE_MS);
    return () => window.clearInterval(timer);
  }, [playing, scrolls]);

  const rest = (value: boolean) => () => { resting.current = value; };
  return <section className="shop-banners" aria-label="Featured" onPointerEnter={rest(true)} onPointerLeave={rest(false)} onFocus={rest(true)} onBlur={rest(false)}>
    <div ref={track} className="shop-banner-row">{children}</div>
    {scrolls && <div className="shop-banner-buttons">
      <button type="button" aria-label="Previous banner" onClick={() => move(-1)}><ChevronLeft size={18} /></button>
      <button type="button" aria-label={playing ? 'Stop moving banners' : 'Move banners by themselves'} onClick={() => setPlaying(!playing)}>{playing ? <Pause size={16} /> : <Play size={16} />}</button>
      <button type="button" aria-label="Next banner" onClick={() => move(1)}><ChevronRight size={18} /></button>
    </div>}
  </section>;
}

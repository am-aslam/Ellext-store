'use client';

import { useState } from 'react';
import { Check, Copy, ExternalLink, Share2 } from 'lucide-react';
import { retailerShopPath } from '@/lib/commerce/listing';

export function ShareShop({ retailerId, name }: { retailerId: string; name: string }) {
  const [note, setNote] = useState('');
  const path = retailerShopPath(retailerId);
  const copy = async () => {
    try { await navigator.clipboard.writeText(window.location.origin + path); setNote('Shop link copied.'); }
    catch { setNote('The link could not be copied. Open your shop and copy its address.'); }
  };
  const share = async () => {
    const url = window.location.origin + path;
    if (!navigator.share) { window.open(`https://wa.me/?text=${encodeURIComponent(`${name}\n${url}`)}`, '_blank', 'noopener,noreferrer'); return; }
    try { await navigator.share({ title: name, text: name, url }); }
    catch (cause) { if (!(cause instanceof Error && cause.name === 'AbortError')) setNote('Sharing did not work. Copy the link instead.'); }
  };
  return <div className="share-shop">
    <button type="button" className="app-button" onClick={share}><Share2 size={17} />Share my shop</button>
    <button type="button" className="app-button app-button-soft" onClick={copy}>{note === 'Shop link copied.' ? <Check size={17} /> : <Copy size={17} />}Copy shop link</button>
    <a className="app-button app-button-soft" href={path} target="_blank" rel="noopener noreferrer"><ExternalLink size={17} />View shop</a>
    <span role="status">{note}</span>
  </div>;
}

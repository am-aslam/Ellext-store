'use client';

import { FileText, Image as ImageIcon, Paperclip, SendHorizontal } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { MAX_MESSAGE_LENGTH } from '@/lib/commerce/messaging';
import type { Attachment } from '@/lib/commerce/staff-types';
import { useInbox, type OutgoingMessage } from './inbox-shell';

// Demo only: samples stand in for real uploads, so no file on the device is ever opened.
const samples: { label: string; icon: typeof FileText; attachment: Attachment }[] = [
  { label: 'Sample photo', icon: ImageIcon, attachment: { kind: 'image', name: 'sample-ring.jpg', sizeKb: 640, src: '/shop/ring.svg' } },
  { label: 'Sample file', icon: FileText, attachment: { kind: 'file', name: 'sample-catalogue.pdf', sizeKb: 2400 } },
];

export function ReplyBox({ conversationId, onSend }: { conversationId: string; onSend: (message: OutgoingMessage) => boolean }) {
  const { drafts, setDraft } = useInbox();
  const [attaching, setAttaching] = useState(false);
  const draft = drafts[conversationId] ?? '';
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (draft.trim() && onSend({ text: draft.trim() })) setDraft(conversationId, '');
  };
  return <form className="inbox-reply" onSubmit={submit} onKeyDown={event => { if (event.key === 'Escape') setAttaching(false); }}>
    <button type="button" className="inbox-icon-button inbox-attach" aria-label="Attach a sample" aria-expanded={attaching} aria-controls="inbox-attach-menu" onClick={() => setAttaching(!attaching)}><Paperclip size={20} /></button>
    {attaching && <div className="inbox-attach-menu" id="inbox-attach-menu">{samples.map(({ label, icon: Icon, attachment }) => <button key={label} type="button" onClick={() => { onSend({ text: '', attachment }); setAttaching(false); }}><Icon size={18} aria-hidden />{label}</button>)}</div>}
    <label className="visually-hidden" htmlFor="inbox-reply-text">Reply</label>
    <textarea id="inbox-reply-text" rows={1} maxLength={MAX_MESSAGE_LENGTH} placeholder="Type here" value={draft} onChange={event => setDraft(conversationId, event.target.value)} />
    <button type="submit" className="inbox-send" aria-label="Send reply" disabled={!draft.trim()}><span>Send</span><SendHorizontal size={19} /></button>
  </form>;
}

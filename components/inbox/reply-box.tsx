'use client';

import { SendHorizontal } from 'lucide-react';
import type { FormEvent } from 'react';
import { MAX_MESSAGE_LENGTH } from '@/lib/commerce/messaging';
import { useInbox } from './inbox-shell';

export function ReplyBox({ conversationId, onSend }: { conversationId: string; onSend: (text: string) => boolean }) {
  const { drafts, setDraft } = useInbox();
  const draft = drafts[conversationId] ?? '';
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (draft.trim() && onSend(draft.trim())) setDraft(conversationId, '');
  };
  return <form className="inbox-reply" onSubmit={submit}>
    <label className="visually-hidden" htmlFor="inbox-reply-text">Reply</label>
    <textarea id="inbox-reply-text" rows={2} maxLength={MAX_MESSAGE_LENGTH} placeholder="Write a reply" value={draft} onChange={event => setDraft(conversationId, event.target.value)} />
    <button type="submit" aria-label="Send reply" disabled={!draft.trim()}><SendHorizontal size={20} /></button>
  </form>;
}

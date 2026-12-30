'use client';

import { SendHorizontal } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { MAX_MESSAGE_LENGTH } from '@/lib/commerce/messaging';
import { useInbox } from './inbox-shell';

export function ReplyBox({ conversationId, onSend }: { conversationId: string; onSend: (text: string) => Promise<string | null> }) {
  const { drafts, setDraft } = useInbox();
  const [sending, setSending] = useState(false);
  // Stops a second click that arrives before the button is redrawn as disabled.
  const busy = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const draft = drafts[conversationId] ?? '';
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft.trim() || busy.current) return;
    busy.current = true;
    setSending(true);
    setError(null);
    const problem = await onSend(draft.trim());
    // The draft stays when the reply was not sent, so nothing has to be typed again.
    if (!problem) setDraft(conversationId, '');
    setError(problem);
    busy.current = false;
    setSending(false);
  };
  return <form className="inbox-reply" onSubmit={submit}>
    {error && <p className="inbox-reply-error" role="alert">{error}</p>}
    <label className="visually-hidden" htmlFor="inbox-reply-text">Reply</label>
    <textarea id="inbox-reply-text" rows={1} maxLength={MAX_MESSAGE_LENGTH} placeholder="Type here" value={draft} readOnly={sending} onChange={event => setDraft(conversationId, event.target.value)} />
    <button type="submit" className="inbox-send" aria-label={sending ? 'Sending reply' : 'Send reply'} disabled={!draft.trim() || sending}><span>{sending ? 'Sending…' : 'Send'}</span><SendHorizontal size={19} /></button>
  </form>;
}

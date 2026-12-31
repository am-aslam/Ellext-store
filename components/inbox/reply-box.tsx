'use client';

import { SendHorizontal } from 'lucide-react';
import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { MAX_MESSAGE_LENGTH, isSendKey } from '@/lib/commerce/messaging';
import { useInbox } from './inbox-shell';

export function ReplyBox({ conversationId, onSend }: { conversationId: string; onSend: (text: string) => Promise<string | null> }) {
  const { drafts, setDraft } = useInbox();
  const [error, setError] = useState<string | null>(null);
  const draft = drafts[conversationId] ?? '';
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    // Clear at once, so the next reply can be typed while this one is being sent.
    setDraft(conversationId, '');
    setError(await onSend(text));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const { key, shiftKey, nativeEvent } = event;
    if (!isSendKey({ key, shiftKey, isComposing: nativeEvent.isComposing, keyCode: nativeEvent.keyCode }, window.matchMedia('(hover: none) and (pointer: coarse)').matches)) return;
    event.preventDefault();
    // A key held down repeats, and must not send the next draft by accident.
    if (!event.repeat) event.currentTarget.form?.requestSubmit();
  };
  return <form className="inbox-reply" onSubmit={submit}>
    {error && <p className="inbox-reply-error" role="alert">{error}</p>}
    <label className="visually-hidden" htmlFor="inbox-reply-text">Reply</label>
    <textarea id="inbox-reply-text" rows={1} maxLength={MAX_MESSAGE_LENGTH} placeholder="Type here" value={draft} onKeyDown={onKeyDown} onChange={event => setDraft(conversationId, event.target.value)} />
    {/* Keeps the typing focus, so a phone keyboard stays open after sending. */}
    <button type="submit" className="inbox-send" aria-label="Send reply" disabled={!draft.trim()} onMouseDown={event => event.preventDefault()}><span>Send</span><SendHorizontal size={19} /></button>
  </form>;
}

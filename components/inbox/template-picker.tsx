'use client';

import { useState, type FormEvent } from 'react';
import { fillTemplate } from '@/lib/commerce/messaging';
import { useInbox } from './inbox-shell';

export function TemplatePicker({ values, onSend }: { values: Record<string, string | undefined>; onSend: (text: string, templateId: string) => void }) {
  const { templates } = useInbox();
  const [selectedId, setSelectedId] = useState('');
  const options = templates.flatMap(({ id, name, body }) => { const text = fillTemplate(body, values); return text ? [{ id, name, text }] : []; });
  const selected = options.find(option => option.id === selectedId);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!selected) return;
    onSend(selected.text, selected.id);
    setSelectedId('');
  };
  return <form className="inbox-templates" onSubmit={submit}>
    <p>More than 24 hours have passed since the customer’s last message. Send a template; you can type freely again once they reply.</p>
    {options.length ? <>
      <fieldset><legend className="visually-hidden">Choose a template</legend>{options.map(option => <label key={option.id}>
        <input type="radio" name="template" value={option.id} checked={selectedId === option.id} onChange={() => setSelectedId(option.id)} />
        <span><b>{option.name}</b>{option.text}</span>
      </label>)}</fieldset>
      <button className="inbox-send" type="submit" disabled={!selected}>Send template</button>
    </> : <p>No templates are available.</p>}
  </form>;
}

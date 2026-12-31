'use client';

import Image from 'next/image';
import { FileText, Pause, Play } from 'lucide-react';
import { useRef, useState } from 'react';
import { formatFileSize } from '@/lib/commerce/messaging';
import type { Attachment } from '@/lib/commerce/staff-types';

type Kind<K extends Attachment['kind']> = Extract<Attachment, { kind: K }>;
const bars = [6, 10, 16, 9, 20, 26, 14, 22, 12, 8, 18, 24, 15, 10, 21, 13, 7, 17, 11, 6];
const wave = <svg viewBox="0 0 100 28" preserveAspectRatio="none" fill="currentColor" aria-hidden>{bars.map((height, index) => <rect key={index} x={index * 5 + 1} y={(28 - height) / 2} width="2.4" height={height} rx="1.2" />)}</svg>;

function Photo({ photo }: { photo: Kind<'image'> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return <>
    <button type="button" className="inbox-photo" aria-label={`Open photo ${photo.name}`} onClick={() => dialog.current?.showModal()}><Image unoptimized src={photo.src} alt="" width={170} height={130} /></button>
    <dialog ref={dialog} className="inbox-lightbox" aria-label={photo.name} onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <Image unoptimized src={photo.src} alt={photo.name} width={600} height={600} />
      <div>{photo.name}<button type="button" onClick={() => dialog.current?.close()}>Close</button></div>
    </dialog>
  </>;
}

// Demo only: there is no sound, so Play just moves the waveform.
function VoiceNote({ note }: { note: Kind<'voice'> }) {
  const [state, setState] = useState<'idle' | 'playing' | 'paused'>('idle');
  const playing = state === 'playing';
  return <div className="inbox-voice">
    <button type="button" aria-label={`${playing ? 'Pause' : 'Play'} voice note, ${note.seconds} seconds, demo without sound`} onClick={() => setState(playing ? 'paused' : 'playing')}>{playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}</button>
    <span className={`inbox-wave ${state === 'idle' ? '' : 'inbox-wave-started'}`} onAnimationEnd={() => setState('idle')}>{wave}<svg viewBox="0 0 100 28" preserveAspectRatio="none" fill="currentColor" aria-hidden style={{ animationDuration: `${note.seconds}s`, animationPlayState: playing ? 'running' : 'paused' }}>{wave.props.children}</svg></span>
    <span>{Math.floor(note.seconds / 60)}:{String(note.seconds % 60).padStart(2, '0')}</span>
  </div>;
}

export function FileRow({ file, detail }: { file: Kind<'image'> | Kind<'file'>; detail: string }) {
  return <div className="inbox-file"><span><FileText size={19} aria-hidden /></span><span><b>{file.name}</b><small>{formatFileSize(file.sizeKb)} · {detail}</small></span></div>;
}

export function MessageAttachment({ attachment }: { attachment: Attachment }) {
  if (attachment.kind === 'image') return <Photo photo={attachment} />;
  if (attachment.kind === 'voice') return <VoiceNote note={attachment} />;
  return <FileRow file={attachment} detail="Demo file" />;
}

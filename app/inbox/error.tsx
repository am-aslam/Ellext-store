'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useTransition } from 'react';

export default function InboxError({ reset }: { error: Error; reset: () => void }) {
  const router = useRouter();
  const [retrying, startRetry] = useTransition();
  const retry = useCallback(() => startRetry(() => { router.refresh(); reset(); }), [router, reset]);
  // The open chat reloads by itself, so a short connection problem must also clear by itself.
  useEffect(() => { const timer = window.setInterval(retry, 10_000); return () => window.clearInterval(timer); }, [retry]);
  return <div className="inbox-state" role="alert"><strong>This conversation could not be loaded</strong><p>Check your connection and try again.</p><button type="button" disabled={retrying} onClick={retry}>{retrying ? 'Trying…' : 'Try again'}</button><Link href="/inbox">Back to conversations</Link></div>;
}

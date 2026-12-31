'use client';

import { useEffect, useState } from 'react';

const RETRY_MS = 30_000;
// A new token is fetched this long before the old one ends, because Realtime closes the channel at expiry.
const RENEW_EARLY_MS = 5 * 60_000;
const expiresAt = (token: string) => JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp * 1000;

/** Calls onPing when any chat changes, and after each reconnect. Returns whether the live connection is up. */
export function useInboxPings(onPing: () => void): boolean {
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    let stopped = false;
    let close = () => {};
    let timer: number | undefined;
    let current: string | null = null;

    const getToken = async (): Promise<string | null> => {
      if (current && expiresAt(current) - Date.now() > RENEW_EARLY_MS) return current;
      const response = await fetch('/api/inbox/realtime', { method: 'POST' });
      if (response.status >= 500) throw new Error('Realtime login is not available.');
      current = (await response.json()).token;
      return current;
    };
    const retry = () => {
      if (stopped) return;
      setConnected(false);
      close();
      window.clearTimeout(timer);
      timer = window.setTimeout(connect, RETRY_MS);
    };
    const connect = async () => {
      try {
        // No token means this account can't listen, so there is nothing to retry.
        if (!await getToken() || stopped) return;
        const { createClient } = await import('@supabase/supabase-js');
        if (stopped) return;
        const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!.trim(), process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!.trim(), {
          // Asked for again on every heartbeat. If a renewal fails, the old token stays in use until it ends.
          accessToken: () => getToken().catch(() => current),
        });
        let open = true;
        close = () => { open = false; close = () => {}; void client.removeAllChannels(); void client.realtime.disconnect(); };
        // Without this wait the channel joins with only the public key, and is refused.
        await client.realtime.setAuth();
        if (stopped) return;
        client.channel('staff-inbox', { config: { private: true } })
          .on('broadcast', { event: 'changed' }, onPing)
          .subscribe(status => {
            if (!open) return;
            if (status === 'SUBSCRIBED') { setConnected(true); onPing(); } else retry();
          });
      } catch { retry(); }
    };
    void connect();
    return () => { stopped = true; window.clearTimeout(timer); close(); };
  }, [onPing]);
  return connected;
}

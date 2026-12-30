export const REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;
export const MAX_MESSAGE_LENGTH = 4096;

/** WhatsApp allows free text for 24 hours after the customer's last message. The real backend must enforce this too. */
export function getReplyWindow(lastCustomerMessageAt: string | null, now: number): { open: boolean; msLeft: number } {
  const last = lastCustomerMessageAt ? Date.parse(lastCustomerMessageAt) : NaN;
  if (!Number.isFinite(last)) return { open: false, msLeft: 0 };
  const msLeft = Math.min(REPLY_WINDOW_MS, Math.max(0, last + REPLY_WINDOW_MS - now));
  return { open: msLeft > 0, msLeft };
}

export function formatTimeLeft(ms: number): string {
  const minutes = Math.max(1, Math.floor(ms / 60_000));
  return minutes < 60 ? `${minutes}m left` : `${Math.floor(minutes / 60)}h ${minutes % 60}m left`;
}

/** Returns null when a placeholder has no value, so an incomplete template can never be sent. */
export function fillTemplate(body: string, values: Record<string, string | undefined>): string | null {
  let complete = true;
  const text = body.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => { const value = values[key]; if (!value) complete = false; return value ?? ''; });
  return complete ? text : null;
}

const dateTime = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const formatDateTime = (value: string) => dateTime.format(new Date(value));

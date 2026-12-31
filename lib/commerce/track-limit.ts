const MAX_WRONG = 5;
export const WAIT_SECONDS = 15 * 60;
const wrong = new Map<string, { count: number; until: number }>();

/**
 * Counts a try before it is checked, so many tries at once cannot slip through. Returns null when there were too many;
 * otherwise call the result when the try was not a wrong guess.
 * shortcut: each server copy counts on its own. Add a Vercel firewall rule for one shared limit.
 */
export function startTry(keys: string[]): (() => void) | null {
  const now = Date.now();
  if (wrong.size > 10_000) wrong.forEach((entry, key) => { if (entry.until <= now) wrong.delete(key); });
  const entries = keys.map(key => {
    let entry = wrong.get(key);
    if (!entry || entry.until <= now) wrong.set(key, entry = { count: 0, until: now + WAIT_SECONDS * 1000 });
    return entry;
  });
  if (entries.some(entry => entry.count >= MAX_WRONG)) return null;
  entries.forEach(entry => { entry.count += 1; });
  return () => entries.forEach(entry => { entry.count -= 1; });
}

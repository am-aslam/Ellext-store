export const MIN_PASSWORD = 8;

/** Why this new password cannot be used, or null. Supabase reads only the first 72 bytes, so a longer one is refused. */
export function passwordProblem(current: string, next: unknown): string | null {
  if (typeof next !== 'string' || next.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters for your new password.`;
  if (new TextEncoder().encode(next).length > 72) return 'Use a shorter new password.';
  return next === current ? 'Choose a new password that is different from your current one.' : null;
}

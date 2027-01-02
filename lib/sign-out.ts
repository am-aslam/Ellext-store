import { fetchWithDataLoading } from '@/lib/data-fetch';

export async function signOut() {
  await fetchWithDataLoading('/api/auth/sign-out', { method: 'POST' });
  window.location.assign('/sign-in');
}

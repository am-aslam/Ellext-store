let pendingSaves = 0;
// Staff pages stay locked until their data answers, so an answer that never comes must not keep them locked.
const READ_TIMEOUT_MS = 10_000;

/** Fetch from the app's own API. While a save runs, CSS blocks clicks inside the page so a double click cannot save twice; the menu keeps working. */
export async function fetchWithDataLoading(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (!init?.method || init.method === 'GET') {
    return fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(READ_TIMEOUT_MS) }).catch(error => {
      throw error?.name === 'TimeoutError' ? new Error('The server did not answer within 10 seconds.') : error;
    });
  }

  pendingSaves += 1;
  document.documentElement.toggleAttribute('data-saving', true);
  try {
    return await fetch(input, init);
  } finally {
    pendingSaves -= 1;
    document.documentElement.toggleAttribute('data-saving', pendingSaves > 0);
  }
}

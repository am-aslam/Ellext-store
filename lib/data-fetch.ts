let pendingSaves = 0;

/** Fetch from the app's own API. While a save runs, CSS blocks clicks inside the page so a double click cannot save twice; the menu keeps working. */
export async function fetchWithDataLoading(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (!init?.method || init.method === 'GET') return fetch(input, init);

  pendingSaves += 1;
  document.documentElement.toggleAttribute('data-saving', true);
  try {
    return await fetch(input, init);
  } finally {
    pendingSaves -= 1;
    document.documentElement.toggleAttribute('data-saving', pendingSaves > 0);
  }
}

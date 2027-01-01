const PUBLIC_INTERVAL_MS = 1_200;
const TIMEOUT_MS = 12_000;
const INITIAL_BACKOFF_MS = 60_000;

export class RateLimitError extends Error {
  constructor(readonly retryAt: number) {
    super('CoinGecko rate limit reached');
  }
}

function retryDelay(header: string | null, fallback: number): number {
  if (!header) return fallback;
  const ms = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
  return Number.isFinite(ms) && ms > 0 ? ms : fallback;
}

// One queue per access mode. A 429 also stops waiting catalog and Market Wave calls.
export function createRequests(hasKey: boolean, fetchFn: typeof fetch = fetch.bind(globalThis)) {
  let queue = Promise.resolve();
  let nextStart = 0;
  let retryAt = 0;
  let backoff = INITIAL_BACKOFF_MS;
  let disposed = false;
  let current: AbortController | undefined;

  const request: typeof fetch = (url, init) => {
    const task = queue.then(async () => {
      if (disposed) throw new Error('Cancelled');
      if (Date.now() < retryAt) throw new RateLimitError(retryAt);
      const wait = nextStart - Date.now();
      if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
      if (disposed) throw new Error('Cancelled');
      if (!hasKey) nextStart = Date.now() + PUBLIC_INTERVAL_MS;
      const controller = new AbortController();
      current = controller;
      const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
      try {
        // A WebView can include the authenticated URL in a network error.
        let response: Response;
        try {
          response = await fetchFn(url, { ...init, signal: controller.signal });
        } catch {
          throw new Error('Could not reach CoinGecko. Refresh to retry.');
        }
        if (response.status === 429) {
          retryAt = Date.now() + retryDelay(response.headers.get('Retry-After'), backoff);
          backoff = Math.min(backoff * 2, 300_000);
          throw new RateLimitError(retryAt);
        }
        if (response.ok) backoff = INITIAL_BACKOFF_MS;
        return response;
      } finally {
        clearTimeout(timeout);
        current = undefined;
      }
    });
    queue = task.then(() => {}, () => {});
    return task;
  };
  return {
    fetch: request,
    dispose() {
      disposed = true;
      current?.abort();
    },
  };
}

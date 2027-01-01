const TIMEOUT_MS = 12_000;
const INITIAL_BACKOFF_MS = 60_000;

export const API_ROOT = 'https://api.coingecko.com/api/v3';
export type Query = <T>(path: `/${string}`, signal?: AbortSignal) => Promise<T>;

export class CooldownError extends Error {
  constructor(readonly retryAt: number, readonly status: 429 | 503 = 429) {
    super(status === 429 ? 'CoinGecko rate limit reached' : 'CoinGecko is busy');
  }
}

export class HttpError extends Error {
  constructor(readonly status: number) {
    super(`CoinGecko request failed with status ${status}`);
  }
}

function retryDelay(header: string | null, fallback: number): number {
  if (!header) return fallback;
  const ms = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
  return Number.isFinite(ms) && ms > 0 ? ms : fallback;
}

// Retain the reason across restarts. Older versions stored a numeric deadline only.
function readCooldown(slot: string): CooldownError | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(slot) ?? 'null');
    if (value === null) return;
    const time = typeof value === 'number' ? value : value.retryAt;
    if (Number.isFinite(time) && time > Date.now()) {
      return new CooldownError(time, value.status === 503 ? 503 : 429);
    }
    localStorage.removeItem(slot);
  } catch {
    return undefined;
  }
}

function saveCooldown(slot: string, { retryAt, status }: CooldownError) {
  try {
    localStorage.setItem(slot, JSON.stringify({ retryAt, status }));
  } catch {
    // The active queue still enforces its cooldown without persistent storage.
  }
}

interface QueueOptions {
  cooldownSlot: string;
  spacingMs: number;
  fetchFn?: typeof fetch;
}

// Each workflow owns a queue. Prices, search and Wave share its rate limit.
export function createRequests({ cooldownSlot, spacingMs, fetchFn = fetch.bind(globalThis) }: QueueOptions) {
  let queue = Promise.resolve();
  let nextStart = 0;
  let cooldown: CooldownError | undefined;
  let backoff = INITIAL_BACKOFF_MS;
  let disposed = false;
  let current: AbortController | undefined;

  function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
    const task = queue.then(async () => {
      if (disposed || signal?.aborted) throw new Error('Cancelled');
      if (cooldown && Date.now() < cooldown.retryAt) throw cooldown;
      const wait = nextStart - Date.now();
      if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
      if (disposed || signal?.aborted) throw new Error('Cancelled');
      // Another window can receive a longer cooldown while this request waits in the queue.
      cooldown = readCooldown(cooldownSlot);
      if (cooldown) throw cooldown;
      nextStart = Date.now() + spacingMs;
      const controller = new AbortController();
      current = controller;
      const abort = () => controller.abort();
      signal?.addEventListener('abort', abort, { once: true });
      const timeout = setTimeout(abort, TIMEOUT_MS);
      try {
        const response = await fetchFn(url, { signal: controller.signal });
        if (controller.signal.aborted) throw new Error('Cancelled');
        const retryAfter = response.headers.get('Retry-After');
        if (response.status === 429 || (response.status === 503 && retryAfter)) {
          const retryAt = Date.now() + retryDelay(retryAfter, backoff);
          cooldown = readCooldown(cooldownSlot);
          if (!cooldown || retryAt > cooldown.retryAt) {
            cooldown = new CooldownError(retryAt, response.status);
            saveCooldown(cooldownSlot, cooldown);
          }
          backoff = Math.min(backoff * 2, 300_000);
          throw cooldown;
        }
        if (!response.ok) throw new HttpError(response.status);
        // Keep the timeout and cancellation active until the entire body arrives.
        const data = await response.json() as T;
        if (controller.signal.aborted) throw new Error('Cancelled');
        backoff = INITIAL_BACKOFF_MS;
        return data;
      } catch (error) {
        if (error instanceof CooldownError || error instanceof HttpError) throw error;
        // Never surface transport or parsing errors that may contain a request URL.
        throw new Error('Could not reach CoinGecko. Refresh to retry.');
      } finally {
        signal?.removeEventListener('abort', abort);
        clearTimeout(timeout);
        current = undefined;
      }
    });
    queue = task.then(() => {}, () => {});
    return task;
  }

  return {
    getJson,
    getCooldown: () => cooldown && cooldown.retryAt > Date.now() ? cooldown : undefined,
    dispose() {
      disposed = true;
      current?.abort();
    },
  };
}

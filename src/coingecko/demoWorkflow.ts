import { createFeed } from './feed';
import { API_ROOT, createRequests, HttpError, saveDeadline } from './requests';

const DEMO_COOLDOWN = 'even-crypto:demo-retry-at';

export class InvalidKeyError extends Error {
  constructor() {
    super('CoinGecko API key is invalid');
  }
}

export function resetDemoCooldown() {
  saveDeadline(DEMO_COOLDOWN, 0);
}

export function createDemoWorkflow(apiKey: string, onWaveExpired: () => void) {
  const key = apiKey.trim();
  if (!key) throw new InvalidKeyError();
  const requests = createRequests({ cooldownSlot: DEMO_COOLDOWN, spacingMs: 0 });

  async function query<T>(path: `/${string}`, signal?: AbortSignal): Promise<T> {
    const url = new URL(API_ROOT + path);
    url.searchParams.set('x_cg_demo_api_key', key);
    try {
      return await requests.getJson<T>(url.toString(), signal);
    } catch (error) {
      if (error instanceof HttpError && (error.status === 401 || error.status === 403)) {
        throw new InvalidKeyError();
      }
      throw error;
    }
  }

  return createFeed({
    access: { mode: 'demo', priceMinutes: 5 },
    query,
    onWaveExpired,
    dispose: requests.dispose,
  });
}

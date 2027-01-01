import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { createFeed } from './feed';
import { API_ROOT, createRequests, HttpError } from './requests';

export class InvalidKeyError extends Error {
  constructor() {
    super('CoinGecko API key is invalid');
  }
}

export function createDemoWorkflow(apiKey: string, onWaveExpired: () => void) {
  const key = apiKey.trim();
  if (!key) throw new InvalidKeyError();
  // Each key retains its own deadline after a switch, without storing a second copy of the key.
  const fingerprint = bytesToHex(sha256(new TextEncoder().encode(key)));
  const requests = createRequests({ cooldownSlot: 'even-crypto:demo-retry-at:' + fingerprint, spacingMs: 0 });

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
    getCooldown: requests.getCooldown,
    onWaveExpired,
    dispose: requests.dispose,
  });
}

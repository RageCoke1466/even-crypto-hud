import { createFeed } from './feed';
import { API_ROOT, createRequests, type Query } from './requests';

export function createPublicWorkflow(onWaveExpired: () => void) {
  const requests = createRequests({
    cooldownSlot: 'even-crypto:public-retry-at',
    spacingMs: 1_200,
  });
  const query: Query = (path, signal) => requests.getJson(API_ROOT + path, signal);

  return createFeed({
    access: { mode: 'public', priceMinutes: 10 },
    query,
    getCooldown: requests.getCooldown,
    onWaveExpired,
    dispose: requests.dispose,
  });
}

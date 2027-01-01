import { WAVE_REFRESH_MINUTES } from '../app';
import { CoinGeckoMarketActivitySource } from '../market/coinGeckoMarketActivitySource';
import type { MarketActivitySnapshot } from '../market/types';
import { CoinGeckoCoinCatalogSource } from '../prices/coinCatalogSource';
import { CoinGeckoPriceSource } from '../prices/coingeckoPriceSource';
import { createRequests } from './requests';

const WAVE_INTERVAL_MS = WAVE_REFRESH_MINUTES * 60_000;

export function createFeed(apiKey: string | null) {
  const requests = createRequests(!!apiKey);
  const options = { apiKey, fetchFn: requests.fetch };
  const market = new CoinGeckoMarketActivitySource(options);
  let wave: MarketActivitySnapshot | undefined;
  let expiresAt = 0;
  let pending: Promise<MarketActivitySnapshot | undefined> | undefined;

  return {
    prices: new CoinGeckoPriceSource(options),
    catalog: new CoinGeckoCoinCatalogSource(options),
    currentWave() {
      return Date.now() < expiresAt ? wave : undefined;
    },
    fetchWave() {
      if (!pending) {
        const started = Date.now();
        pending = market.getLatest().then(result => {
          wave = result;
          expiresAt = started + WAVE_INTERVAL_MS;
          return wave;
        }).catch(() => undefined).finally(() => { pending = undefined; });
      }
      return pending;
    },
    dispose: requests.dispose,
  };
}

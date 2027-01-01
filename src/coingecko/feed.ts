import { WAVE_REFRESH_MINUTES } from '../app';
import { CoinGeckoMarketActivitySource } from '../market/coinGeckoMarketActivitySource';
import type { MarketActivitySnapshot } from '../market/types';
import { CoinGeckoCoinCatalogSource } from '../prices/coinCatalogSource';
import { CoinGeckoPriceSource } from '../prices/coingeckoPriceSource';
import type { Query } from './requests';

const WAVE_INTERVAL_MS = WAVE_REFRESH_MINUTES * 60_000;

export interface Access {
  mode: 'public' | 'demo';
  priceMinutes: number;
}

interface FeedOptions {
  access: Access;
  query: Query;
  onWaveExpired: () => void;
  dispose: () => void;
}

export function createFeed({ access, query, onWaveExpired, dispose: disposeRequests }: FeedOptions) {
  const market = new CoinGeckoMarketActivitySource(query);
  let wave: MarketActivitySnapshot | undefined;
  let expiresAt = 0;
  let waveTimer: number | undefined;
  let disposed = false;
  let pending: Promise<MarketActivitySnapshot | undefined> | undefined;

  return {
    access,
    prices: new CoinGeckoPriceSource(query),
    catalog: new CoinGeckoCoinCatalogSource(query),
    currentWave() {
      return Date.now() < expiresAt ? wave : undefined;
    },
    fetchWave() {
      if (!pending) {
        const started = Date.now();
        pending = market.getLatest().then(result => {
          if (disposed) return undefined;
          wave = result;
          expiresAt = started + WAVE_INTERVAL_MS;
          window.clearTimeout(waveTimer);
          waveTimer = window.setTimeout(() => {
            wave = undefined;
            onWaveExpired();
          }, Math.max(0, expiresAt - Date.now()));
          return wave;
        }).catch(() => undefined).finally(() => { pending = undefined; });
      }
      return pending;
    },
    dispose() {
      disposed = true;
      window.clearTimeout(waveTimer);
      disposeRequests();
    },
  };
}

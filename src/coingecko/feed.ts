import { WAVE_REFRESH_MINUTES } from '../app';
import { CoinGeckoMarketActivitySource } from '../market/coinGeckoMarketActivitySource';
import type { MarketActivitySnapshot } from '../market/types';
import { CoinGeckoCoinCatalogSource } from '../prices/coinCatalogSource';
import { CoinGeckoPriceSource } from '../prices/coingeckoPriceSource';
import type { CooldownError, Query } from './requests';

const WAVE_INTERVAL_MS = WAVE_REFRESH_MINUTES * 60_000;

export interface Access {
  mode: 'public' | 'demo';
  priceMinutes: number;
}

interface FeedOptions {
  access: Access;
  query: Query;
  getCooldown: () => CooldownError | undefined;
  onWaveExpired: () => void;
  dispose: () => void;
}

export function createFeed({ access, query, getCooldown, onWaveExpired, dispose: disposeRequests }: FeedOptions) {
  const market = new CoinGeckoMarketActivitySource(query);
  let wave: MarketActivitySnapshot | undefined;
  let nextWaveAt = 0;
  let waveTimer: number | undefined;
  let disposed = false;
  let pending: { controller: AbortController; result: Promise<MarketActivitySnapshot | undefined> } | undefined;

  function scheduleWave() {
    window.clearTimeout(waveTimer);
    if (!nextWaveAt || disposed) return;
    waveTimer = window.setTimeout(() => {
      nextWaveAt = 0;
      wave = undefined;
      onWaveExpired();
    }, Math.max(0, nextWaveAt - Date.now()));
  }

  function cancelWave() {
    pending?.controller.abort();
    pending = undefined;
  }

  return {
    access,
    getCooldown,
    prices: new CoinGeckoPriceSource(query),
    catalog: new CoinGeckoCoinCatalogSource(query),
    currentWave() {
      return Date.now() < nextWaveAt ? wave : undefined;
    },
    scheduleWave,
    cancelWave,
    fetchWave() {
      if (pending) return pending.result;
      const started = Date.now();
      if (disposed || started < nextWaveAt) return Promise.resolve(wave);
      window.clearTimeout(waveTimer);
      wave = undefined;
      nextWaveAt = 0;
      const controller = new AbortController();
      const result = market.getLatest(controller.signal).catch(() => {
        // Stop the rest of the batch if a required endpoint failed.
        controller.abort();
        return undefined;
      }).then(activity => {
        if (pending?.controller !== controller) return undefined;
        pending = undefined;
        // A failed attempt also consumes this interval. Price refreshes must not restart it.
        nextWaveAt = started + WAVE_INTERVAL_MS;
        wave = Date.now() < nextWaveAt ? activity : undefined;
        scheduleWave();
        return wave;
      });
      pending = { controller, result };
      return result;
    },
    dispose() {
      disposed = true;
      window.clearTimeout(waveTimer);
      cancelWave();
      disposeRequests();
    },
  };
}

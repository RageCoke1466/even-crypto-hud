import type { WatchlistCoin } from '../settings/watchlistStore';
import type { CryptoWatchlistSnapshot } from './types';

const KEY = 'even-crypto:last-quotes';
export const QUOTE_MAX_AGE_MS = 60 * 60 * 1000;

interface CachedQuotes {
  time: number;
  quotes: { id: string; price: number; change24h?: number }[];
}

export function createQuoteCache(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) {
  let last: CachedQuotes | undefined;
  return {
    save(snapshot: CryptoWatchlistSnapshot) {
      last = {
        time: snapshot.updatedAt.getTime(),
        quotes: snapshot.assets.map(({ coin, price, change24h }) => ({ id: coin.id, price, change24h })),
      };
      try {
        storage.setItem(KEY, JSON.stringify(last));
      } catch {
        // A full phone cache must not discard the in-memory snapshot.
      }
    },
    load(coins: WatchlistCoin[], now: number): CryptoWatchlistSnapshot | null {
      try {
        const data: CachedQuotes = last ?? JSON.parse(storage.getItem(KEY) ?? 'null');
        if (!Number.isFinite(data?.time) || data.time > now || now - data.time >= QUOTE_MAX_AGE_MS) return null;
        const base = { updatedAt: new Date(data.time), quoteSymbol: 'USD', provider: 'coingecko' } as const;
        const assets = coins.flatMap(coin => {
          const value = data.quotes.find(item => item.id === coin.id);
          if (!value || !Number.isFinite(value.price) || value.price < 0) return [];
          const change24h = Number.isFinite(value.change24h) ? value.change24h : undefined;
          return [{ ...base, coin, price: value.price, change24h }];
        });
        return assets.length ? { ...base, assets } : null;
      } catch {
        return null;
      }
    },
    clear() {
      last = undefined;
      try {
        storage.removeItem(KEY);
      } catch {
        // Storage can be unavailable even though in-memory quotes still work.
      }
    },
  };
}

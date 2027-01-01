import { describe, expect, it } from 'vitest';
import { createQuoteCache } from './quoteCache';
import { DEFAULT_WATCHLIST } from '../settings/watchlistStore';
import type { CryptoWatchlistSnapshot } from './types';

const [btc, eth, sol] = DEFAULT_WATCHLIST;
const updatedAt = new Date('2027-01-01T10:00:00Z');
const fixed = { updatedAt, quoteSymbol: 'USD', provider: 'coingecko' } as const;
const snapshot: CryptoWatchlistSnapshot = {
  ...fixed, assets: [
    { ...fixed, coin: btc, price: 100, change24h: 3 },
    { ...fixed, coin: eth, price: 10 },
  ],
};

describe('last successful quotes', () => {
  it('restores matching IDs and the original timestamp across launches, without market activity', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    };
    createQuoteCache(storage).save(snapshot);
    const cache = createQuoteCache(storage);
    const pinned = { ...btc, pinned: true };
    const next = cache.load([sol, pinned], +updatedAt + 10_000);
    expect(next).toEqual({ ...fixed, assets: [{ ...snapshot.assets[0], coin: pinned }] });
    expect(cache.load([sol], +updatedAt)).toBeNull();
    expect(cache.load([btc], +updatedAt + 3_600_001)).toBeNull();
    expect(cache.load([btc], +updatedAt - 100)).toBeNull();
    cache.clear();
    expect(cache.load([btc], +updatedAt)).toBeNull();
  });

  it('ignores malformed storage and still works in memory when storage is full', () => {
    const cache = createQuoteCache({
      getItem: () => '{',
      setItem: () => { throw new Error('full'); },
      removeItem: () => {},
    });
    expect(cache.load([btc], +updatedAt)).toBeNull();
    cache.save(snapshot);
    expect(cache.load([btc], +updatedAt)?.assets[0]?.price).toBe(100);
  });
});

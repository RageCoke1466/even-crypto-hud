import { describe, expect, it } from 'vitest';
import { buildMarketView } from './app';
import { DEFAULT_WATCHLIST as watchlist } from './settings/watchlistStore';
import type { CryptoWatchlistSnapshot } from './prices/types';

const updatedAt = new Date(2026, 11, 25, 14, 32);
const snapshot: CryptoWatchlistSnapshot = {
  updatedAt, quoteSymbol: 'USD', provider: 'coingecko',
  assets: watchlist.map((coin, index) => ({
    coin, price: [67412.42, 3540.12, 172.4, 0.000012345678][index], change24h: 2.35,
    updatedAt, quoteSymbol: 'USD', provider: 'coingecko',
  })),
  marketActivity: {
    score: 22, volumeActivityScore: 20, volatilityActivityScore: 26, trendingActivityScore: 18,
    updatedAt, provider: 'coingecko',
  },
};
const saved = { watchlist, page: 0, snapshot };

describe('market view', () => {
  it('allows public prices and respects an empty watchlist', () => {
    expect(buildMarketView(saved).frame.status).toBe('ready');
    const empty = buildMarketView({ ...saved, watchlist: [] });
    expect(empty.frame).toEqual({ status: 'empty', page: 0, pages: 1, quotes: [] });
  });

  it('keeps only matching cached quotes with their original time and no wave', () => {
    const failure = { kind: 'cooldown', message: 'Will retry.' } as const;
    const view = buildMarketView({ ...saved, failure });
    expect(view.frame).toMatchObject({ status: 'stale', timestamp: '14:32' });
    expect(view.frame.quotes[0].price).toBe('$67,412.42');
    expect(view.frame.score).toBeUndefined();
    expect(view.message).toContain('14:32');
    expect(view.message).toContain('Will retry.');
    const unknown = [{ id: 'unknown', symbol: 'BTC', name: 'Other' }];
    expect(buildMarketView({ ...saved, failure, watchlist: unknown }).frame.status).toBe('loading');
  });

  it.each(['error', 'cooldown', 'invalid-key'] as const)('keeps %s details off G2 without cached prices', kind => {
    const failure = { kind, message: 'Phone message' };
    const view = buildMarketView({ ...saved, snapshot: null, failure });
    expect(view.frame.status).toBe(kind === 'cooldown' ? 'loading' : kind);
    expect(view.frame.quotes.every(q => q.price === '—' && q.change === '—')).toBe(true);
    expect(view.frame.score).toBeUndefined();
    expect(view.frame.timestamp).toBeUndefined();
    expect(JSON.stringify(view.frame)).not.toContain('Phone message');
  });

  it('uses placeholders and the selected page while loading', () => {
    const { frame, message } = buildMarketView({ ...saved, snapshot: null, watchlist: watchlist.slice(0, 2) });
    expect(message).toBe('Fetching BTC, ETH from CoinGecko...');
    expect(frame).toMatchObject({ status: 'loading', page: 0, pages: 1, quotes: [
      { symbol: 'BTC', price: '—', change: '—' }, { symbol: 'ETH', price: '—', change: '—' },
    ] });
  });

  it('formats the visible quotes once, including small prices, the local time and score', () => {
    const { frame, message } = buildMarketView(saved);
    expect(message).toBe('BTC, ETH, SOL, XRP updated from CoinGecko.');
    expect(frame).toMatchObject({ status: 'ready', timestamp: '14:32', score: 22 });
    expect(frame.quotes.map(q => q.price)).toEqual(['$67,412.42', '$3,540.12', '$172.40', '$0.00001235']);
    expect(frame.quotes[0].change).toBe('+2.4%');
  });

  it('keeps a missing primary quote ahead of visible prices on later pages', () => {
    const pinned = { id: 'dogecoin', name: 'Dogecoin', symbol: 'DOGE', pinned: true };
    const { frame, message } = buildMarketView({ ...saved, watchlist: [...watchlist, pinned], page: 1 });
    expect(frame).toMatchObject({ status: 'ready', page: 1, pages: 2, quotes: [
      { symbol: 'DOGE', price: '—', change: '—' }, { symbol: 'XRP', price: '$0.00001235' },
    ] });
    expect(message).toBe('Some prices are unavailable on this page.');
  });
});

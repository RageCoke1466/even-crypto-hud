import { describe, expect, it } from 'vitest';
import { DEFAULT_WATCHLIST as coins } from '../settings/watchlistStore';
import { presentQuotes } from '../formatters/quotes';
import { waveHeight, wavePhase } from '../market/wave';

describe('watchlist preview', () => {
  it('holds the primary slot even if only the secondary has a price', () => {
    const rows = presentQuotes(coins.slice(0, 2), [{
      coin: coins[1], price: 0.00002184, change24h: -12.56, updatedAt: new Date(),
      provider: 'coingecko', quoteSymbol: 'USD',
    }]);
    expect(rows).toEqual([
      {symbol: 'BTC', price: '—', change: '—'},
      {symbol: 'ETH', price: '$0.00002184', change: '-12.6%'},
    ]);
  });

  it('raises amplitude and speed with activity while keeping the wave in bounds', () => {
    const peak = (score: number) => Math.max(...Array.from({length: 201}, (_, i) =>
      Math.abs(waveHeight(i / 200, score, 1.8))));
    expect(peak(10)).toBeLessThan(peak(50));
    expect(peak(50)).toBeLessThan(peak(100));
    expect(peak(100)).toBeLessThanOrEqual(1);
    expect(wavePhase(1000, 10)).toBeLessThan(wavePhase(1000, 100));
  });
});

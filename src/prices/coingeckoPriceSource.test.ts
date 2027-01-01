import { describe, expect, it, vi } from 'vitest';
import { CoinGeckoPriceSource } from './coingeckoPriceSource';
import type { WatchlistCoin } from '../settings/watchlistStore';

const watchlist: WatchlistCoin[] = [
  { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin' },
  { id: 'ethereum', symbol: 'ETH', name: 'Ethereum' },
  { id: 'solana', symbol: 'SOL', name: 'Solana' },
  { id: 'ripple', symbol: 'XRP', name: 'XRP' },
];

describe('CoinGeckoPriceSource', () => {
  it('queries every watchlist coin by ID in a single request', async () => {
    const query = vi.fn().mockResolvedValue({
      bitcoin: { usd: 67412.42, usd_24h_change: -1.23 },
      ethereum: { usd: 3540.12, usd_24h_change: 0 },
      solana: { usd: 172.4, usd_24h_change: null },
      ripple: { usd: 2.41 },
    });
    const source = new CoinGeckoPriceSource(query, () => new Date('2026-06-07T21:32:00.000Z'));
    const snapshot = await source.getPrices(watchlist);

    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(
      '/simple/price?ids=bitcoin%2Cethereum%2Csolana%2Cripple&vs_currencies=usd&precision=full&include_24hr_change=true', undefined,
    );
    expect(snapshot).toEqual({
      quoteSymbol: 'USD',
      assets: [
        {
          coin: { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin' },
          quoteSymbol: 'USD',
          price: 67412.42, change24h: -1.23,
          updatedAt: new Date('2026-06-07T21:32:00.000Z'),
          provider: 'coingecko',
        },
        {
          coin: { id: 'ethereum', symbol: 'ETH', name: 'Ethereum' },
          quoteSymbol: 'USD',
          price: 3540.12, change24h: 0,
          updatedAt: new Date('2026-06-07T21:32:00.000Z'),
          provider: 'coingecko',
        },
        {
          coin: { id: 'solana', symbol: 'SOL', name: 'Solana' },
          quoteSymbol: 'USD',
          price: 172.4,
          updatedAt: new Date('2026-06-07T21:32:00.000Z'),
          provider: 'coingecko',
        },
        {
          coin: { id: 'ripple', symbol: 'XRP', name: 'XRP' },
          quoteSymbol: 'USD',
          price: 2.41,
          updatedAt: new Date('2026-06-07T21:32:00.000Z'),
          provider: 'coingecko',
        },
      ],
      updatedAt: new Date('2026-06-07T21:32:00.000Z'),
      provider: 'coingecko',
    });
  });

  it('reports an empty response as a stable message', async () => {
    const source = new CoinGeckoPriceSource(vi.fn().mockResolvedValue({ bitcoin: {} }));
    await expect(source.getPrices([watchlist[0]])).rejects.toThrow(
      'CoinGecko response did not include requested USD prices',
    );
  });
});

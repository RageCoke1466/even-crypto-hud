import { describe, expect, it, vi } from 'vitest';
import { CoinGeckoMarketActivitySource } from './coinGeckoMarketActivitySource';

const GLOBAL_MARKET_URL = '/global';
const TOP_MARKETS_URL =
  '/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=50&page=1&price_change_percentage=24h';
const TRENDING_URL = '/search/trending';

describe('CoinGeckoMarketActivitySource', () => {
  it('combines volume, volatility, and trending activity into a CoinGecko-only score', async () => {
    const query = vi.fn().mockImplementation(async (url: string) => {
      switch (url) {
        case GLOBAL_MARKET_URL:
          return {
            data: {
              total_market_cap: { usd: 1000 },
              total_volume: { usd: 50 },
              updated_at: 1779878351,
            },
          };
        case TOP_MARKETS_URL:
          return [
            {
              id: 'bitcoin',
              symbol: 'btc',
              market_cap: 600,
              total_volume: 30,
              price_change_percentage_24h: 4,
            },
            {
              id: 'ethereum',
              symbol: 'eth',
              market_cap: 400,
              total_volume: 20,
              price_change_percentage_24h: -4,
            },
            {
              id: 'tether',
              symbol: 'usdt',
              market_cap: 2000,
              total_volume: 1000,
              price_change_percentage_24h: 20,
            },
          ];
        case TRENDING_URL:
          return {
            coins: [
              { item: { id: 'bitcoin', data: { market_cap_btc: '100', total_volume_btc: '6.8', price_change_percentage_24h: { usd: 3.3 } } } },
              { item: { id: 'tether', data: { market_cap_btc: '200', total_volume_btc: '150', price_change_percentage_24h: { usd: 1 } } } },
              { item: { id: 'solana', data: { market_cap_btc: 100, total_volume_btc: 6.8, price_change_percentage_24h: { usd: -3.3 } } } },
              { item: { id: 'bad', data: { market_cap_btc: '90', total_volume_btc: null, price_change_percentage_24h: { usd: 0 } } } },
            ],
          };
        default:
          throw new Error(`Unexpected URL: ${String(url)}`);
      }
    });
    const source = new CoinGeckoMarketActivitySource(query);

    const { signal } = new AbortController();
    await expect(source.getLatest(signal)).resolves.toEqual({
      score: 56,
      volumeActivityScore: 38,
      volatilityActivityScore: 76,
      trendingActivityScore: 60,
      updatedAt: new Date('2026-05-27T10:39:11.000Z'),
      provider: 'coingecko',
    });
    expect(query).toHaveBeenCalledTimes(3);
    for (const url of [GLOBAL_MARKET_URL, TOP_MARKETS_URL, TRENDING_URL]) {
      expect(query).toHaveBeenCalledWith(url, signal);
    }
  });

  it('excludes stablecoins from volatility calculations', async () => {
    const query = buildQuery({
      global: {
        data: {
          total_market_cap: { usd: 1000 },
          total_volume: { usd: 50 },
          updated_at: 1779878351,
        },
      },
      topMarkets: [
        {
          id: 'bitcoin',
          symbol: 'btc',
          market_cap: 100,
          total_volume: 5,
          price_change_percentage_24h: 1,
        },
        {
          id: 'usd-coin',
          symbol: 'usdc',
          market_cap: 1000,
          total_volume: 900,
          price_change_percentage_24h: 35,
        },
      ],
      trending: { coins: [] },
    });
    const source = new CoinGeckoMarketActivitySource(query);

    const activity = await source.getLatest();

    expect(activity.volatilityActivityScore).toBe(6);
  });

  it.each(['missing', 'offline'])('normalizes the remaining weights when trending is %s', async (scenario) => {
    const query = vi.fn().mockImplementation(async (url: string) => {
      switch (url) {
        case GLOBAL_MARKET_URL:
          return {
            data: {
              total_market_cap: { usd: 1000 },
              total_volume: { usd: 50 },
              updated_at: 1779878351,
            },
          };
        case TOP_MARKETS_URL:
          return [
            {
              id: 'bitcoin',
              symbol: 'btc',
              market_cap: 600,
              total_volume: 30,
              price_change_percentage_24h: 4,
            },
            {
              id: 'ethereum',
              symbol: 'eth',
              market_cap: 400,
              total_volume: 20,
              price_change_percentage_24h: -4,
            },
          ];
        case TRENDING_URL:
          if (scenario === 'offline') throw new TypeError('Offline');
          return {
            coins: [{ item: { id: 'bitcoin' } }, { item: { id: 'solana' } }],
          };
        default:
          throw new Error(`Unexpected URL: ${String(url)}`);
      }
    });
    const source = new CoinGeckoMarketActivitySource(query);

    await expect(source.getLatest()).resolves.toEqual({
      score: 55,
      volumeActivityScore: 38,
      volatilityActivityScore: 76,
      trendingActivityScore: undefined,
      updatedAt: new Date('2026-05-27T10:39:11.000Z'),
      provider: 'coingecko',
    });
    expect(query).toHaveBeenCalledTimes(3);
  });

  it('rejects responses without a valid total market cap', async () => {
    const query = buildQuery({
      global: { data: { total_volume: { usd: 50 }, updated_at: 1779878351 } },
      topMarkets: [],
      trending: { coins: [] },
    });
    const source = new CoinGeckoMarketActivitySource(query);

    await expect(source.getLatest()).rejects.toThrow(
      'CoinGecko market activity response did not include a valid total market cap',
    );
  });
});

function buildQuery(fixtures: {
  global: unknown;
  topMarkets: unknown;
  trending: unknown;
}) {
  return vi.fn().mockImplementation(async (url: string) => {
    switch (url) {
      case GLOBAL_MARKET_URL:
        return fixtures.global;
      case TOP_MARKETS_URL:
        return fixtures.topMarkets;
      case TRENDING_URL:
        return fixtures.trending;
      default:
        throw new Error('Unexpected market request');
    }
  });
}

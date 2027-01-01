import type { WatchlistCoin } from '../settings/watchlistStore';
import { buildCoinGeckoUrl, InvalidKeyError } from '../coingecko/auth';
import type { CryptoPriceSnapshot, CryptoWatchlistSnapshot, PriceProvider } from './types';

const SIMPLE_PRICE_URL = 'https://api.coingecko.com/api/v3/simple/price';

type FetchFn = typeof fetch;

interface CoinGeckoPriceSourceOptions {
  apiKey?: string | null;
  fetchFn?: FetchFn;
  now?: () => Date;
}

type CoinGeckoSimplePriceResponse = Record<string, { usd?: number; usd_24h_change?: number | null } | undefined>;

export class CoinGeckoPriceSource implements PriceProvider {
  private readonly apiKey?: string | null;
  private readonly fetchFn: FetchFn;
  private readonly now: () => Date;

  constructor(options: CoinGeckoPriceSourceOptions) {
    this.apiKey = options.apiKey?.trim();
    this.fetchFn = options.fetchFn ?? fetch.bind(globalThis);
    this.now = options.now ?? (() => new Date());
  }

  async getPrices(coins: WatchlistCoin[]): Promise<CryptoWatchlistSnapshot> {
    const requestedAt = this.now();
    const ids = coins.map((coin) => coin.id);
    const params = new URLSearchParams({
      ids: ids.join(','),
      vs_currencies: 'usd',
      precision: 'full',
      include_24hr_change: 'true',
    });

    const response = await this.fetchFn(buildCoinGeckoUrl(`${SIMPLE_PRICE_URL}?${params.toString()}`, this.apiKey));

    if (this.apiKey && (response.status === 401 || response.status === 403)) {
      throw new InvalidKeyError();
    }

    if (response.status === 429) {
      throw new Error('CoinGecko rate limit reached');
    }

    if (!response.ok) {
      throw new Error(`CoinGecko request failed with status ${response.status}`);
    }

    const data = (await response.json()) as CoinGeckoSimplePriceResponse;
    const assets = coins.flatMap((coin): CryptoPriceSnapshot[] => {
      const price = data[coin.id]?.usd;
      const change = data[coin.id]?.usd_24h_change;

      if (typeof price !== 'number' || !Number.isFinite(price)) {
        return [];
      }

      return [
        {
          coin,
          quoteSymbol: 'USD',
          price,
          change24h: typeof change === 'number' && Number.isFinite(change) ? change : undefined,
          updatedAt: requestedAt,
          provider: 'coingecko',
        },
      ];
    });

    if (assets.length === 0) {
      throw new Error('CoinGecko response did not include requested USD prices');
    }

    return {
      quoteSymbol: 'USD',
      assets,
      updatedAt: requestedAt,
      provider: 'coingecko',
    };
  }

  async getBtcUsd(): Promise<CryptoPriceSnapshot> {
    const snapshot = await this.getPrices([{ id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin' }]);
    return snapshot.assets[0];
  }
}

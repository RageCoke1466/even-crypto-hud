import type { WatchlistCoin } from '../settings/watchlistStore';
import type { Query } from '../coingecko/requests';
import type { CryptoPriceSnapshot, CryptoWatchlistSnapshot, PriceProvider } from './types';

type CoinGeckoSimplePriceResponse = Record<string, { usd?: number; usd_24h_change?: number | null } | undefined>;

export class CoinGeckoPriceSource implements PriceProvider {
  constructor(private readonly query: Query, private readonly now: () => Date = () => new Date()) {}

  async getPrices(coins: WatchlistCoin[], signal?: AbortSignal): Promise<CryptoWatchlistSnapshot> {
    const requestedAt = this.now();
    const ids = coins.map((coin) => coin.id);
    const params = new URLSearchParams({
      ids: ids.join(','),
      vs_currencies: 'usd',
      precision: 'full',
      include_24hr_change: 'true',
    });

    const data = await this.query<CoinGeckoSimplePriceResponse>(`/simple/price?${params}`, signal);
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

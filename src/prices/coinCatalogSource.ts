import type { CoinCatalogEntry } from '../settings/watchlistStore';
import type { Query } from '../coingecko/requests';

interface CoinGeckoCoinListEntry {
  id?: unknown;
  symbol?: unknown;
  name?: unknown;
}

export class CoinGeckoCoinCatalogSource {
  constructor(private readonly query: Query) {}

  async getCoins(): Promise<CoinCatalogEntry[]> {
    const data = await this.query<CoinGeckoCoinListEntry[]>('/coins/list');

    if (!Array.isArray(data)) {
      throw new Error('CoinGecko coin catalog response was not a list');
    }

    return data.flatMap((coin): CoinCatalogEntry[] => {
      if (typeof coin.id !== 'string' || typeof coin.symbol !== 'string' || typeof coin.name !== 'string') {
        return [];
      }

      return [
        {
          id: coin.id,
          symbol: coin.symbol.toUpperCase(),
          name: coin.name,
        },
      ];
    });
  }
}

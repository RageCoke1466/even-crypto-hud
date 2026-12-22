import type { CryptoPriceSnapshot } from '../prices/types';
import type { WatchlistCoin } from '../settings/watchlistStore';
import { formatUsd } from './priceFormatter';

export interface Quote {
  symbol: string;
  price: string;
  change: string;
}

export function presentQuotes(coins: WatchlistCoin[], assets: CryptoPriceSnapshot[]): Quote[] {
  return coins.map(({ id, symbol }) => {
    const asset = assets.find(item => item.coin.id === id);
    const change = asset?.change24h;
    const rounded = change === undefined ? undefined : Number(change.toFixed(1));
    return {
      symbol,
      price: asset ? formatUsd(asset.price) : '—',
      change: rounded === undefined ? '—' : (rounded > 0 ? '+' : '') + rounded.toFixed(1) + '%',
    };
  });
}

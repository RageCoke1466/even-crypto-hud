import type { CryptoPriceSnapshot } from '../prices/types';
import type { WatchlistCoin } from '../settings/watchlistStore';

export interface Quote {
  symbol: string;
  price: string;
  change: string;
}

export function presentQuotes(coins: WatchlistCoin[], assets: CryptoPriceSnapshot[]): Quote[] {
  return coins.map(({ id, symbol }) => {
    const asset = assets.find((item) => item.coin.id === id);
    const change = asset?.change24h;
    const rounded = change === undefined ? undefined : Number(change.toFixed(1));
    return {
      symbol,
      price: asset ? formatUsd(asset.price) : '—',
      change: rounded === undefined ? '—' : (rounded > 0 ? '+' : '') + rounded.toFixed(1) + '%',
    };
  });
}

export function formatUsd(value: number): string {
  const isSubDollar = value < 1;
  const minimumFractionDigits = isSubDollar ? 4 : 2;
  const maximumFractionDigits = isSubDollar ? 8 : 2;

  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits,
    maximumFractionDigits,
  }).format(value);
}

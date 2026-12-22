import {
  formatHudSnapshot,
  formatKeyRequiredHud,
  formatLoadingHud,
  type HudPageContext,
  type HudText,
} from './formatters/priceFormatter';
import type { CryptoWatchlistSnapshot } from './prices/types';
import type { WatchlistCoin } from './settings/watchlistStore';

export const PRICE_REFRESH_MINUTES = 5;

export interface CryptoAppState {
  message: string;
  hudText: HudText;
  shouldFetch: boolean;
}

export function buildMissingKeyState(): CryptoAppState {
  return {
    message: 'Open Settings to add your CoinGecko Demo API key.',
    hudText: formatKeyRequiredHud(),
    shouldFetch: false,
  };
}

export function buildSnapshotState(
  snapshot: CryptoWatchlistSnapshot,
  page?: HudPageContext,
  coins?: WatchlistCoin[],
): CryptoAppState {
  const symbols = snapshot.assets.map((asset) => asset.coin.symbol).join(', ');

  return {
    message:
      coins && coins.length > snapshot.assets.length
        ? 'Some prices are unavailable on this page.'
        : `${symbols} updated from CoinGecko.`,
    hudText: formatHudSnapshot(snapshot, page, coins),
    shouldFetch: true,
  };
}

export function buildLoadingState(coins: WatchlistCoin[], page?: HudPageContext): CryptoAppState {
  const symbols = coins.map((coin) => coin.symbol).join(', ');

  return {
    message: `Fetching ${symbols} from CoinGecko...`,
    hudText: formatLoadingHud(coins, page),
    shouldFetch: true,
  };
}

export function buildEmptyWatchlistState(): CryptoAppState {
  return {
    message: 'Add a coin to your watchlist to start updates.',
    hudText: {
      timestamp: '',
      rows: ['', '', '', ''],
      activityGauge: '',
    },
    shouldFetch: false,
  };
}

export function buildErrorState(message: string, previousHud: HudText): CryptoAppState {
  return {
    message,
    hudText: previousHud,
    shouldFetch: true,
  };
}

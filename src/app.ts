import { formatLocalTime, presentQuotes, type Quote } from './formatters/quotes';
import type { CryptoWatchlistSnapshot } from './prices/types';
import { getWatchlistPage, getWatchlistPageCount } from './settings/watchlistPaging';
import type { WatchlistCoin } from './settings/watchlistStore';

export function priceRefreshMinutes(hasKey: boolean): number {
  return hasKey ? 5 : 10;
}

export const WAVE_REFRESH_MINUTES = 15;

export interface PriceFailure {
  kind: 'error' | 'rate-limited' | 'invalid-key';
  message: string;
}

export interface MarketFrame {
  status: PriceFailure['kind'] | 'empty' | 'loading' | 'ready' | 'stale';
  quotes: Quote[];
  page: number;
  pages: number;
  timestamp?: string;
  score?: number;
}

interface MarketInput {
  watchlist: WatchlistCoin[];
  page: number;
  snapshot: CryptoWatchlistSnapshot | null;
  failure?: PriceFailure;
}

export function buildMarketView({ watchlist, page, snapshot, failure }: MarketInput): {
  frame: MarketFrame;
  message: string;
} {
  const pages = getWatchlistPageCount(watchlist);
  if (!watchlist.length) {
    return {
      frame: { status: 'empty', quotes: [], page, pages },
      message: 'Add a coin to your watchlist to start updates.',
    };
  }

  const coins = getWatchlistPage(watchlist, page);
  const symbols = coins.map(coin => coin.symbol).join(', ');
  const quotes = presentQuotes(coins, snapshot?.assets ?? []);
  if (failure) {
    if (snapshot && quotes.some(q => q.price !== '—')) {
      const timestamp = formatLocalTime(snapshot.updatedAt);
      return {
        frame: { status: 'stale', quotes, page, pages, timestamp },
        message: failure.message + ' Showing cached prices from ' + timestamp + '.',
      };
    }
    return { frame: { status: failure.kind, quotes, page, pages }, message: failure.message };
  }
  if (!snapshot) {
    return {
      frame: { status: 'loading', quotes, page, pages },
      message: `Fetching ${symbols} from CoinGecko...`,
    };
  }
  return {
    frame: {
      status: 'ready', quotes, page, pages,
      timestamp: formatLocalTime(snapshot.updatedAt),
      score: snapshot.marketActivity?.score,
    },
    message: quotes.some(quote => quote.price === '—')
      ? 'Some prices are unavailable on this page.'
      : `${symbols} updated from CoinGecko.`,
  };
}

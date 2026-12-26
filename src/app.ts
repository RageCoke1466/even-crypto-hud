import { formatLocalTime, presentQuotes, type Quote } from './formatters/quotes';
import type { CryptoWatchlistSnapshot } from './prices/types';
import { getWatchlistPage, getWatchlistPageCount } from './settings/watchlistPaging';
import type { WatchlistCoin } from './settings/watchlistStore';

export const PRICE_REFRESH_MINUTES = 5;

export interface MarketFrame {
  status: 'missing-key' | 'empty' | 'loading' | 'error' | 'ready';
  quotes: Quote[];
  page: number;
  pages: number;
  timestamp?: string;
  score?: number;
}

interface MarketInput {
  watchlist: WatchlistCoin[];
  page: number;
  hasKey: boolean;
  snapshot: CryptoWatchlistSnapshot | null;
  priceError: string;
}

export function buildMarketView({ watchlist, page, hasKey, snapshot, priceError }: MarketInput): {
  frame: MarketFrame;
  message: string;
} {
  const pages = getWatchlistPageCount(watchlist);
  if (!hasKey) {
    return {
      frame: { status: 'missing-key', quotes: [], page, pages },
      message: 'Open Settings to add your CoinGecko Demo API key.',
    };
  }
  if (!watchlist.length) {
    return {
      frame: { status: 'empty', quotes: [], page, pages },
      message: 'Add a coin to your watchlist to start updates.',
    };
  }

  const coins = getWatchlistPage(watchlist, page);
  const symbols = coins.map(coin => coin.symbol).join(', ');
  const quotes = presentQuotes(coins, priceError ? [] : snapshot?.assets ?? []);
  if (priceError) {
    return { frame: { status: 'error', quotes, page, pages }, message: priceError };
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

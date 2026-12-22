import { describe, expect, it } from 'vitest';
import {
  WATCHLIST_PAGE_SIZE,
  getNextWatchlistPageIndex,
  getWatchlistPage,
  getWatchlistPageCount,
} from './watchlistPaging';
import type { WatchlistCoin } from './watchlistStore';

const watchlist: WatchlistCoin[] = [
  { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin' },
  { id: 'ethereum', symbol: 'ETH', name: 'Ethereum' },
  { id: 'solana', symbol: 'SOL', name: 'Solana' },
  { id: 'ripple', symbol: 'XRP', name: 'XRP' },
  { id: 'dogecoin', symbol: 'DOGE', name: 'Dogecoin' },
  { id: 'cardano', symbol: 'ADA', name: 'Cardano' },
];

describe('watchlist paging', () => {
  it('splits watchlist coins into four-row glasses pages', () => {
    expect(WATCHLIST_PAGE_SIZE).toBe(4);
    expect(getWatchlistPageCount(watchlist)).toBe(2);
    expect(getWatchlistPage(watchlist, 0).map((coin) => coin.id)).toEqual([
      'bitcoin',
      'ethereum',
      'solana',
      'ripple',
    ]);
    expect(getWatchlistPage(watchlist, 1).map((coin) => coin.id)).toEqual(['bitcoin', 'dogecoin', 'cardano']);
  });

  it('keeps the same primary coin across three pages without changing watchlist order', () => {
    const coins = [...watchlist, {id: 'a', symbol:'A', name:'A'}, {id:'b',symbol:'B',name:'B'}]
      .map(coin => ({...coin, pinned: coin.id === 'solana'}));
    expect(getWatchlistPageCount(coins)).toBe(3);
    const pages = [0, 1, 2].map(i => getWatchlistPage(coins, i).map(c => c.id));
    expect(pages).toEqual([
      ['solana', 'bitcoin', 'ethereum', 'ripple'],
      ['solana', 'dogecoin', 'cardano', 'a'],
      ['solana', 'b'],
    ]);
    expect(coins[0].id).toBe('bitcoin');
    expect(getWatchlistPage([], 3)).toEqual([]);
    expect(getWatchlistPage(coins.slice(0, 1), 5)).toEqual(coins.slice(0, 1));
    expect(getWatchlistPageCount(coins.slice(0, 7))).toBe(2);
  });

  it('wraps manual page movement at the start and end of the watchlist', () => {
    expect(getNextWatchlistPageIndex(0, watchlist, 'next')).toBe(1);
    expect(getNextWatchlistPageIndex(1, watchlist, 'next')).toBe(0);
    expect(getNextWatchlistPageIndex(0, watchlist, 'previous')).toBe(1);
    expect(getNextWatchlistPageIndex(1, watchlist, 'previous')).toBe(0);
  });
});

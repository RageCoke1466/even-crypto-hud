import type { WatchlistCoin } from './watchlistStore';

export const WATCHLIST_PAGE_SIZE = 4;
export const SECONDARY_COUNT = WATCHLIST_PAGE_SIZE - 1;

export type WatchlistPageDirection = 'next' | 'previous';

export function getPrimaryCoin(items: WatchlistCoin[]): WatchlistCoin | undefined {
  return items.find(coin => coin.pinned) ?? items[0];
}

export function getWatchlistPage(items: WatchlistCoin[], pageIndex: number): WatchlistCoin[] {
  const primary = getPrimaryCoin(items);
  if (!primary) return [];
  const start = normalizeWatchlistPageIndex(pageIndex, items) * SECONDARY_COUNT;
  const others = items.filter(coin => coin.id !== primary.id);
  return [primary, ...others.slice(start, start + SECONDARY_COUNT)];
}

export function getWatchlistPageCount(items: readonly unknown[]): number {
  return Math.max(1, Math.ceil((items.length - 1) / SECONDARY_COUNT));
}

export function getNextWatchlistPageIndex<T>(
  currentPageIndex: number,
  items: T[],
  direction: WatchlistPageDirection,
): number {
  const pageCount = getWatchlistPageCount(items);

  if (pageCount <= 1) {
    return 0;
  }

  const normalizedPageIndex = normalizeWatchlistPageIndex(currentPageIndex, items);
  return direction === 'next'
    ? (normalizedPageIndex + 1) % pageCount
    : (normalizedPageIndex - 1 + pageCount) % pageCount;
}

export function normalizeWatchlistPageIndex(pageIndex: number, items: readonly unknown[]): number {
  const pageCount = getWatchlistPageCount(items);

  if (pageIndex < 0) {
    return 0;
  }

  return Math.min(pageIndex, pageCount - 1);
}

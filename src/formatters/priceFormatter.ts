import { presentQuotes } from './quotes';
import type { CryptoWatchlistSnapshot } from '../prices/types';
import type { WatchlistCoin } from '../settings/watchlistStore';

export interface HudText {
  timestamp: string;
  rows: [string, string, string, string];
  activityGauge: string;
}

export interface HudPageContext {
  currentPage: number;
  totalPages: number;
}

export function formatHudSnapshot(
  snapshot: CryptoWatchlistSnapshot,
  page?: HudPageContext,
  coins = snapshot.assets.map((asset) => asset.coin),
): HudText {
  const localTime = formatLocalTime(snapshot.updatedAt);

  return {
    timestamp: hasMultiplePages(page) ? `LAST ${localTime} ${formatPageLabel(page)}` : `LAST UPDATED ${localTime}`,
    rows: normalizeRows(
      presentQuotes(coins, snapshot.assets).map(
        ({ symbol, price, change }) =>
          symbol.slice(0, 8).padEnd(6) + price.padStart(7) + (change === '—' ? '' : ' ' + change),
      ),
    ),
    activityGauge: snapshot.marketActivity ? formatActivityGauge(snapshot.marketActivity.score) : '',
  };
}

export function formatKeyRequiredHud(): HudText {
  return {
    timestamp: '',
    rows: ['KEY REQUIRED', 'OPEN PHONE', '', ''],
    activityGauge: '',
  };
}

export function formatLoadingHud(coins: WatchlistCoin[], page?: HudPageContext): HudText {
  return {
    timestamp: hasMultiplePages(page) ? `PAGE ${page.currentPage + 1}/${page.totalPages}` : '',
    rows: normalizeRows(coins.map((coin) => `${coin.symbol.padEnd(6)}LOADING`)),
    activityGauge: '',
  };
}

function formatActivityGauge(score: number): string {
  const tickCount = 7;
  const pointerIndex = Math.round((clamp(score, 0, 100) / 100) * (tickCount - 1));
  const ticks = Array.from({ length: tickCount }, (_, index) => (index === pointerIndex ? '^' : '-')).join('');

  return `QUIET \\${ticks}/ ACTIVE`;
}

export function formatLocalTime(date: Date): string {
  return new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

function normalizeRows(rows: string[]): HudText['rows'] {
  return [rows[0] ?? '', rows[1] ?? '', rows[2] ?? '', rows[3] ?? ''];
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}

function hasMultiplePages(page: HudPageContext | undefined): page is HudPageContext {
  return Boolean(page && page.totalPages > 1);
}

function formatPageLabel(page: HudPageContext): string {
  return `P${page.currentPage + 1}/${page.totalPages}`;
}

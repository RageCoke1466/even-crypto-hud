import type { MarketFrame } from '../app';

export interface Prompt {
  icon: 'key' | 'list' | 'alert';
  title: string;
  context?: string;
  action: string;
  detail: string;
}

export const prompts: Record<MarketFrame['status'], Prompt | undefined> = {
  'invalid-key': { icon: 'key', title: 'Check API key', action: 'Open Settings', detail: 'Clear or replace' },
  'rate-limited': { icon: 'alert', title: 'Rate limited', context: 'CoinGecko', action: 'Waiting to retry', detail: 'No action needed' },
  stale: undefined,
  empty: { icon: 'list', title: 'Watchlist empty', action: 'Search by symbol', detail: 'Add a coin' },
  error: { icon: 'alert', title: 'Prices unavailable', action: 'Open Crypto HUD', detail: 'Refresh watchlist' },
  loading: undefined,
  ready: undefined,
};

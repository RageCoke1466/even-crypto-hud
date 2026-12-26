import type { MarketFrame } from '../app';

export interface Prompt {
  icon: 'key' | 'list' | 'alert';
  title: string;
  action: string;
  detail: string;
}

export const prompts: Record<MarketFrame['status'], Prompt | undefined> = {
  'missing-key': { icon: 'key', title: 'API key needed', action: 'Open Settings', detail: 'Add a Demo key' },
  empty: { icon: 'list', title: 'Watchlist empty', action: 'Search by symbol', detail: 'Add a coin' },
  error: { icon: 'alert', title: 'Prices unavailable', action: 'Open Crypto HUD', detail: 'Refresh watchlist' },
  loading: undefined,
  ready: undefined,
};

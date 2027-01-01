import { describe, expect, it } from 'vitest';
import type { MarketFrame } from '../app';
import { buildFallbackPage, fallbackText, fallbackUpdate } from './textFallback';

const frame: MarketFrame = {
  status: 'ready', page: 1, pages: 2, timestamp: '14:32', score: 75,
  quotes: [
    { symbol: 'BTC', price: '—', change: '—' },
    { symbol: 'ETH', price: '$3,540.12', change: '-1.1%' },
    { symbol: 'DOGE', price: '$0.1245', change: '+3.6%' },
    { symbol: 'SHIB', price: '$0.00001235', change: '—' },
  ],
};

describe('G2 text fallback', () => {
  it('uses a single borderless text target with gesture capture', () => {
    const text = fallbackText(frame);
    const page = buildFallbackPage(text);
    expect(page.containerTotalNum).toBe(1);
    expect(page.textObject).toMatchObject([{
      containerName: 'fallback', content: text, borderWidth: 0, isEventCapture: 1,
    }]);
  });

  it('keeps the pinned slot, price changes, precision, time and page', () => {
    expect(fallbackText(frame).split('\n')).toEqual([
      '14:32   2/2', 'BTC  —', 'ETH  $3,540.12  -1.1%', 'DOGE  $0.1245  +3.6%', 'SHIB  $0.00001235',
    ]);
  });

  it('shows a single loading label with the page and symbols', () => {
    const loading: MarketFrame = {
      status: 'loading', quotes: [{symbol: 'BTC', price: '—', change: '—'}], page: 0, pages: 2,
    };
    expect(fallbackText(loading)).toBe('LOADING   1/2\nBTC  —');
  });

  it('marks cached prices as stale while keeping the time and page', () => {
    expect(fallbackText({ ...frame, status: 'stale' })).toContain('CACHED 14:32   2/2');
  });

  it.each([
    ['rate-limited', 'Rate limited', 'Waiting to retry'],
    ['invalid-key', 'Check API key', 'Open Settings'],
    ['empty', 'Watchlist empty', 'Add a coin'],
    ['error', 'Prices unavailable', 'Refresh watchlist'],
  ] as const)('replaces previous quotes with %s instructions', (status, title, action) => {
    const text = fallbackText({ ...frame, status });
    expect(text).toContain(title);
    expect(text).toContain(action);
    expect(text).not.toContain('BTC');
    const update = fallbackUpdate(text, fallbackText(frame).length);
    expect(update.content?.trimEnd()).toBe(text);
    expect(update.contentLength).toBeGreaterThanOrEqual(fallbackText(frame).length);
    expect(update.contentOffset).toBe(0);
  });
});

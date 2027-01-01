import { afterEach, describe, expect, it, vi } from 'vitest';
import { CoinGeckoPriceSource } from '../prices/coingeckoPriceSource';
import { CoinGeckoCoinCatalogSource } from '../prices/coinCatalogSource';
import { DEFAULT_WATCHLIST } from '../settings/watchlistStore';
import { createRequests, RateLimitError } from './requests';

afterEach(() => vi.useRealTimers());

describe('public CoinGecko access', () => {
  it('omits authentication from public catalog and quote requests', async () => {
    const fetchFn = vi.fn()
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json({ bitcoin: { usd: 1 } }));
    await new CoinGeckoCoinCatalogSource({ fetchFn }).getCoins();
    await new CoinGeckoPriceSource({ apiKey: '  ', fetchFn }).getPrices(DEFAULT_WATCHLIST);
    expect(fetchFn.mock.calls.map(([url]) => new URL(url).searchParams.has('x_cg_demo_api_key'))).toEqual([false, false]);
  });

  it('paces anonymous requests and cancels queued work on a key change', async () => {
    vi.useFakeTimers();
    const fetchFn = vi.fn(async () => Response.json({}));
    const requests = createRequests(false, fetchFn);
    const first = requests.fetch('https://api.coingecko.com/api/v3/global');
    const second = requests.fetch('https://api.coingecko.com/api/v3/coins/list');
    await vi.advanceTimersByTimeAsync(900);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await first;
    requests.dispose();
    const cancelled = expect(second).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(1500);
    await cancelled;
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it.each(['120', new Date('2027-01-01T00:02:00Z').toUTCString()])('respects Retry-After %s across endpoints', async (value) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-01T00:00:00Z'));
    const fetchFn = vi.fn().mockResolvedValueOnce(new Response('', { status: 429, headers: { 'Retry-After': value } }))
      .mockResolvedValue(Response.json([]));
    const requests = createRequests(false, fetchFn);
    const quote = requests.fetch('price');
    const queued = requests.fetch('wave');
    await expect(quote).rejects.toMatchObject({ retryAt: Date.now() + 120_000 });
    await expect(queued).rejects.toBeInstanceOf(RateLimitError);
    await vi.advanceTimersByTimeAsync(119_999);
    await expect(requests.fetch('catalog')).rejects.toBeInstanceOf(RateLimitError);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect((await requests.fetch('price')).ok).toBe(true);
  });

  it('backs off on repeated 429s with no headers and resets after success', async () => {
    vi.useFakeTimers();
    const fetchFn = vi.fn().mockResolvedValueOnce(new Response('', {status: 429}))
      .mockResolvedValueOnce(new Response('', {status: 429}))
      .mockResolvedValueOnce(Response.json({})).mockResolvedValue(new Response('', {status: 429}));
    const requests = createRequests(true, fetchFn);
    for (const delay of [60_000, 120_000]) {
      await expect(requests.fetch('price')).rejects.toMatchObject({ retryAt: Date.now() + delay });
      await vi.advanceTimersByTimeAsync(delay);
    }
    await requests.fetch('price');
    await expect(requests.fetch('price')).rejects.toMatchObject({ retryAt: Date.now() + 60_000 });
  });
});

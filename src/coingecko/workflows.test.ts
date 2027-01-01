import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_WATCHLIST } from '../settings/watchlistStore';
import { createDemoWorkflow, InvalidKeyError } from './demoWorkflow';
import { createPublicWorkflow } from './publicWorkflow';
import { HttpError, RateLimitError } from './requests';

const fetchFn = vi.fn(async (url: string, _options?: RequestInit) => {
  switch (new URL(url).pathname) {
    case '/api/v3/simple/price': return Response.json({ bitcoin: { usd: 100 } });
    case '/api/v3/coins/list': return Response.json([{ id: 'bitcoin', symbol: 'btc', name: 'Bitcoin' }]);
    case '/api/v3/global': return Response.json({ data: { total_market_cap: { usd: 500 }, total_volume: { usd: 30 }, updated_at: 100 } });
    case '/api/v3/coins/markets': return Response.json([]);
    case '/api/v3/search/trending': return Response.json({ coins: [] });
    default: throw new Error('Unexpected endpoint');
  }
});

beforeEach(() => {
  localStorage.clear();
  fetchFn.mockClear();
  vi.useFakeTimers();
  vi.stubGlobal('fetch', fetchFn);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('CoinGecko workflows', () => {
  it.each(['public', 'demo'])('routes every %s endpoint through its own authentication and pacing', async mode => {
    const key = mode === 'demo' ? 'example+key' : null;
    const workflow = key ? createDemoWorkflow(' ' + key + ' ', vi.fn()) : createPublicWorkflow(vi.fn());
    expect(workflow.access).toEqual({ mode, priceMinutes: key ? 5 : 10 });
    await workflow.prices.getPrices(DEFAULT_WATCHLIST);
    const wave = workflow.fetchWave();
    const catalog = workflow.catalog.getCoins();
    await vi.advanceTimersByTimeAsync(100);
    expect(fetchFn).toHaveBeenCalledTimes(key ? 5 : 1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await wave).toBeDefined();
    expect(await catalog).toHaveLength(1);
    const urls = fetchFn.mock.calls.map(([url]) => new URL(url));
    expect(urls.map(url => url.pathname)).toEqual([
      '/api/v3/simple/price', '/api/v3/global', '/api/v3/coins/markets', '/api/v3/search/trending', '/api/v3/coins/list',
    ]);
    for (const url of urls) {
      expect(url.origin).toBe('https://api.coingecko.com');
      expect(url.searchParams.getAll('x_cg_demo_api_key')).toEqual(key ? [key] : []);
    }
    for (const [,options] of fetchFn.mock.calls) expect(options?.headers).toBeUndefined();
    workflow.dispose();
  });

  it('rejects an empty Demo key without making a public request', () => {
    expect(() => createDemoWorkflow('  ', vi.fn())).toThrow(InvalidKeyError);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it.each([401, 403])('treats HTTP %i as a key error only in Demo mode', async status => {
    const demo = createDemoWorkflow('example', vi.fn());
    const publicFeed = createPublicWorkflow(vi.fn());
    fetchFn.mockResolvedValueOnce(new Response('', { status })).mockResolvedValueOnce(new Response('', { status }));
    await expect(demo.prices.getPrices(DEFAULT_WATCHLIST)).rejects.toBeInstanceOf(InvalidKeyError);
    await expect(publicFeed.prices.getPrices(DEFAULT_WATCHLIST)).rejects.toBeInstanceOf(HttpError);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    demo.dispose();
    publicFeed.dispose();
  });

  it('shares a 429 across endpoints within the Demo workflow only', async () => {
    const demo = createDemoWorkflow('example', vi.fn());
    const publicFeed = createPublicWorkflow(vi.fn());
    fetchFn.mockResolvedValueOnce(new Response('', { status: 429 }));
    await expect(demo.catalog.getCoins()).rejects.toBeInstanceOf(RateLimitError);
    await expect(demo.prices.getPrices(DEFAULT_WATCHLIST)).rejects.toBeInstanceOf(RateLimitError);
    expect(await demo.fetchWave()).toBeUndefined();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await expect(publicFeed.prices.getPrices(DEFAULT_WATCHLIST)).resolves.toMatchObject({ provider: 'coingecko' });
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(localStorage)).not.toContain('example');
    demo.dispose();
    publicFeed.dispose();
  });
});

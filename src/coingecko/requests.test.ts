import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRequests, RateLimitError } from './requests';

afterEach(() => {
  vi.useRealTimers();
  localStorage.removeItem('test-retry-at');
});

describe('CoinGecko request queue', () => {
  it('paces anonymous requests and cancels queued work on a key change', async () => {
    vi.useFakeTimers();
    const fetchFn = vi.fn(async () => Response.json({}));
    const requests = createRequests({ cooldownSlot: 'test-retry-at', spacingMs: 1_200, fetchFn });
    const first = requests.getJson('https://api.coingecko.com/api/v3/global');
    const second = requests.getJson('https://api.coingecko.com/api/v3/coins/list');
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
    const requests = createRequests({ cooldownSlot: 'test-retry-at', spacingMs: 1_200, fetchFn });
    const quote = requests.getJson('price');
    const queued = requests.getJson('wave');
    await expect(quote).rejects.toMatchObject({ retryAt: Date.now() + 120_000 });
    await expect(queued).rejects.toBeInstanceOf(RateLimitError);
    await vi.advanceTimersByTimeAsync(119_999);
    await expect(requests.getJson('catalog')).rejects.toBeInstanceOf(RateLimitError);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(requests.getJson('price')).resolves.toEqual([]);
  });

  it('observes a deadline written by another open window during the pacing delay', async () => {
    vi.useFakeTimers();
    const fetchFn = vi.fn(async () => Response.json({}));
    const requests = createRequests({ cooldownSlot: 'test-retry-at', spacingMs: 1_200, fetchFn });
    await requests.getJson('price');
    const queued = requests.getJson('wave');
    await vi.advanceTimersByTimeAsync(100);
    const retryAt = Date.now() + 60_000;
    localStorage.setItem('test-retry-at', String(retryAt));
    const blocked = expect(queued).rejects.toMatchObject({ retryAt });
    await vi.advanceTimersByTimeAsync(1200);
    await blocked;
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    await expect(requests.getJson('price')).resolves.toEqual({});
    expect(localStorage.getItem('test-retry-at')).toBeNull();
  });

  it('does not shorten an existing cooldown on a concurrent response', async () => {
    const retryAt = Date.now() + 600_000;
    const fetchFn = async () => {
      localStorage.setItem('test-retry-at', String(retryAt));
      return new Response('', { status: 429, headers: { 'Retry-After': '30' } });
    };
    const requests = createRequests({ cooldownSlot: 'test-retry-at', spacingMs: 0, fetchFn });
    await expect(requests.getJson('price')).rejects.toMatchObject({ retryAt });
    expect(localStorage.getItem('test-retry-at')).toBe(String(retryAt));
  });

  it('honors an explicit Retry-After on temporary service failures', async () => {
    vi.useFakeTimers();
    const fetchFn = vi.fn().mockResolvedValueOnce(new Response('', { status: 503, headers: { 'Retry-After': '90' } }))
      .mockResolvedValue(Response.json({}));
    const requests = createRequests({ cooldownSlot: 'test-retry-at', spacingMs: 0, fetchFn });
    await expect(requests.getJson('wave')).rejects.toMatchObject({ retryAt: Date.now() + 90_000 });
    await vi.advanceTimersByTimeAsync(89_999);
    await expect(requests.getJson('price')).rejects.toBeInstanceOf(RateLimitError);
    await vi.advanceTimersByTimeAsync(1);
    await expect(requests.getJson('price')).resolves.toEqual({});
  });

  it('backs off on repeated 429s with no headers and resets after success', async () => {
    vi.useFakeTimers();
    const fetchFn = vi.fn().mockResolvedValueOnce(new Response('', {status: 429}))
      .mockResolvedValueOnce(new Response('', {status: 429}))
      .mockResolvedValueOnce(Response.json({})).mockResolvedValue(new Response('', {status: 429}));
    const requests = createRequests({ cooldownSlot: 'test-retry-at', spacingMs: 0, fetchFn });
    for (const delay of [60_000, 120_000]) {
      await expect(requests.getJson('price')).rejects.toMatchObject({ retryAt: Date.now() + delay });
      await vi.advanceTimersByTimeAsync(delay);
    }
    await requests.getJson('price');
    await expect(requests.getJson('price')).rejects.toMatchObject({ retryAt: Date.now() + 60_000 });
  });
});

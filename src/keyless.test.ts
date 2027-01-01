import { setImmediate } from 'node:timers/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const quotes = { bitcoin: { usd: 100, usd_24h_change: 2 }, ethereum: { usd: 19 }, solana: { usd: 5 }, ripple: { usd: 1 } };
const globalMarket = { data: { total_market_cap: { usd: 100 }, total_volume: { usd: 3 }, updated_at: 1798800000 } };
const fetchFn = vi.fn(async (input: string) => {
  switch (new URL(input).pathname) {
    case '/api/v3/simple/price': return Response.json(quotes);
    case '/api/v3/global': return Response.json(globalMarket);
    case '/api/v3/coins/markets': return Response.json([{ id: 'bitcoin', market_cap: 10, total_volume: 1, price_change_percentage_24h: 3 }]);
    case '/api/v3/search/trending': return Response.json({ coins: [] });
    case '/api/v3/coins/list': return Response.json([{ id: 'dogecoin', name: 'Dogecoin', symbol: 'doge' }]);
    default: throw new Error('Unexpected endpoint');
  }
});
const calls = () => fetchFn.mock.calls.map(([input]) => new URL(input));
const priceCalls = () => calls().filter(url => url.pathname.endsWith('/price'));
const waveCalls = () => calls().filter(url => url.pathname.endsWith('/global'));
const preview = () => document.querySelector('[data-role="preview"]')?.textContent;
async function advance(ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
  await setImmediate();
}
const click = async (selector: string) => {
  document.querySelector<HTMLButtonElement>(selector)!.click();
  await advance(15);
};
const limited = () => new Response('', { status: 429, headers: { 'Retry-After': '90' } });

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal('fetch', fetchFn);
  fetchFn.mockClear();
  window.localStorage.clear();
  document.body.innerHTML = '<div id="app"></div>';
});
afterEach(() => {
  window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }));
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('renders public prices before the wave, reuses activity for 15 minutes and loads the catalog on demand', async () => {
  await import('./main');
  await advance(100);
  expect(preview()).toContain('$100.00');
  expect(calls().map(url => url.pathname)).toEqual(['/api/v3/simple/price']);
  await advance(5_000);
  expect(calls()).toHaveLength(4);
  expect(document.querySelector('[data-role="preview"] svg')).toBeTruthy();
  const search = document.querySelector<HTMLInputElement>('#coin-search')!;
  search.focus();
  await advance(2000);
  search.blur();
  search.focus();
  await advance(300_000);
  expect(calls().filter(url => url.pathname.endsWith('/list'))).toHaveLength(1);
  expect(priceCalls()).toHaveLength(1);
  await advance(300_000);
  expect(priceCalls()).toHaveLength(2);
  expect(calls()).toHaveLength(6);
  const time = document.querySelector('time')!.textContent;
  await advance(300_000);
  expect(waveCalls()).toHaveLength(2);
  expect(priceCalls()).toHaveLength(2);
  expect(document.querySelector('time')?.textContent).toBe(time);
  expect(document.querySelector('[data-role="preview"] svg')).toBeTruthy();
  await advance(300_000);
  expect(priceCalls()).toHaveLength(3);
  expect(waveCalls()).toHaveLength(2);
  expect(calls().every(url => !url.searchParams.has('x_cg_demo_api_key'))).toBe(true);
});

it('uses six public quote requests and four wave updates in the first hour of continuous viewing', async () => {
  await import('./main');
  await advance(60 * 60_000 - 1);
  expect(priceCalls()).toHaveLength(6);
  expect(waveCalls()).toHaveLength(4);
  expect(calls()).toHaveLength(18);
  expect(document.querySelector('[data-role="preview"] svg')).toBeTruthy();
});

it('switches the quote schedule and both interval labels when saving and clearing a Demo key', async () => {
  await import('./main');
  await advance(5_000);
  expect(document.querySelector('aside')?.textContent).toContain('10 min');
  await click('[aria-label="Settings"]');
  expect(document.querySelector('.settings dl')?.textContent).toContain('Prices10 min');
  document.querySelector<HTMLInputElement>('#coingecko-key')!.value = 'example';
  await click('.key-form button[type=submit]');
  expect(document.querySelector('aside')?.textContent).toContain('5 min');
  expect(priceCalls()).toHaveLength(2);
  await advance(299_900);
  expect(priceCalls()).toHaveLength(2);
  await advance(200);
  expect(priceCalls()).toHaveLength(3);
  await click('[aria-label="Settings"]');
  expect(document.querySelector('.settings dl')?.textContent).toContain('Prices5 min');
  await click('[data-action="clear"]');
  expect(document.querySelector('.settings dl')?.textContent).toContain('Prices10 min');
  await click('[aria-label="Back to watchlist"]');
  expect(document.querySelector('aside')?.textContent).toContain('10 min');
  await advance(599_900);
  expect(priceCalls()).toHaveLength(4);
  await advance(200);
  expect(priceCalls().map(url => url.searchParams.has('x_cg_demo_api_key'))).toEqual([false, true, true, false, false]);
  expect(waveCalls()).toHaveLength(3);
});

it('does not postpone a wave refresh when an edit restarts the price timer', async () => {
  await import('./main');
  await advance(14 * 60_000);
  await click('[data-action="edit"]');
  await click('[aria-label="Remove XRP"]');
  await advance(65_000);
  expect(waveCalls()).toHaveLength(2);
  expect(priceCalls()).toHaveLength(3);
  await click('[aria-label="Remove SOL"]');
  await click('[aria-label="Remove ETH"]');
  await click('[aria-label="Remove BTC"]');
  await advance(16 * 60_000);
  expect(waveCalls()).toHaveLength(2);
});

it('keeps cached prices and the original time when throttled, blocks repeated refresh and recovers automatically', async () => {
  await import('./main');
  await advance(6_000);
  const timestamp = document.querySelector('time')!.textContent;
  fetchFn.mockResolvedValueOnce(limited());
  await advance(594_100);
  expect(preview()).toContain('CACHED');
  expect(preview()).toContain('$100.00');
  expect(document.querySelector('time')?.textContent).toBe(timestamp);
  expect(document.querySelector('[data-role="preview"] svg')).toBeNull();
  await click('[data-action="refresh-watchlist"]');
  await advance(89_000);
  expect(calls()).toHaveLength(5);
  fetchFn.mockResolvedValueOnce(Response.json({ bitcoin: { usd: 110 } }));
  await advance(1_100);
  expect(preview()).toContain('$110.00');
  expect(preview()).not.toContain('CACHED');
});

it('waits after a cold-start 429 and accepts a personal Demo key immediately', async () => {
  fetchFn.mockResolvedValueOnce(limited());
  await import('./main');
  await advance(50);
  expect(preview()).toContain('RATE LIMITED');
  await click('[aria-label="Settings"]');
  document.querySelector<HTMLInputElement>('#coingecko-key')!.value = 'example';
  await click('.key-form button[type=submit]');
  expect(preview()).toContain('$100.00');
  await advance(100_000);
  expect(calls()).toHaveLength(5);
  expect(calls().slice(1).every(url => url.searchParams.get('x_cg_demo_api_key') === 'example')).toBe(true);
});

it('explains an invalid personal key and clearing it restores public quotes', async () => {
  window.localStorage.setItem('even-crypto:coingecko-api-key', 'invalid');
  fetchFn.mockResolvedValueOnce(new Response('', {status: 401}));
  await import('./main');
  await advance(100);
  expect(document.querySelector('.error')?.textContent).toContain('Settings');
  await click('[aria-label="Settings"]');
  await click('[data-action="clear"]');
  await click('[aria-label="Back to watchlist"]');
  expect(preview()).toContain('$100.00');
  expect(calls()[1].searchParams.has('x_cg_demo_api_key')).toBe(false);
});

it('stops displaying expired quotes without ignoring a longer cooldown', async () => {
  await import('./main');
  await advance(5000);
  fetchFn.mockResolvedValueOnce(new Response('', {status: 429, headers: {'Retry-After': '7200'}}));
  await advance(600_000);
  expect(preview()).toContain('CACHED');
  await advance(3_000_000);
  expect(preview()).not.toContain('$100.00');
  expect(preview()).toContain('RATE LIMITED');
  expect(calls()).toHaveLength(5);
});

it('does not queue another quote request if a retry is still pending', async () => {
  fetchFn.mockResolvedValueOnce(new Response('', {status: 503}));
  await import('./main');
  await advance(100);
  let release!: (response: Response) => void;
  fetchFn.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  await click('[data-action="refresh-watchlist"]');
  await advance(1_300);
  await click('[data-action="refresh-watchlist"]');
  release(Response.json(quotes));
  await advance(6_000);
  expect(calls().filter(url => url.pathname.endsWith('/price'))).toHaveLength(2);
  expect(preview()).toContain('$100.00');
});

it('does not surface transport messages that may contain a personal key', async () => {
  window.localStorage.setItem('even-crypto:coingecko-api-key', 'private-example');
  fetchFn.mockImplementationOnce(async url => { throw new TypeError('Request failed for ' + url); });
  await import('./main');
  await advance(100);
  expect(document.querySelector('.error')?.textContent).toBeTruthy();
  expect(document.body.innerHTML).not.toContain('private-example');
});

it('keeps live prices and suppresses queued work when the wave gets a 429', async () => {
  fetchFn.mockResolvedValueOnce(Response.json(quotes)).mockResolvedValueOnce(limited());
  await import('./main');
  await advance(6_000);
  expect(preview()).toContain('$100.00');
  expect(preview()).toContain('WAVE —');
  expect(calls()).toHaveLength(2);
  const search = document.querySelector<HTMLInputElement>('#coin-search')!;
  search.focus();
  await advance(500);
  expect(calls()).toHaveLength(2);
  expect(document.body.textContent).toContain('locally available');
  search.blur();
  await advance(90_000);
  search.focus();
  await advance(500);
  expect(calls()).toHaveLength(3);
  expect(document.body.textContent).not.toContain('locally available');
});

it('shows the cached quote on reopening offline and never treats public denial as an invalid key', async () => {
  await import('./main');
  await advance(5_000);
  window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }));
  vi.resetModules();
  document.body.innerHTML = '<div id="app"></div>';
  fetchFn.mockResolvedValueOnce(new Response('', { status: 403 }));
  await import('./main');
  await advance(100);
  expect(preview()).toContain('CACHED');
  expect(preview()).toContain('$100.00');
  expect(document.body.textContent).not.toContain('API key');
});

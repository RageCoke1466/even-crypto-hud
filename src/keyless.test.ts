import { setImmediate } from 'node:timers/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const quotes = { bitcoin: { usd: 100, usd_24h_change: 2 }, ethereum: { usd: 19 }, solana: { usd: 5 }, ripple: { usd: 1 } };
const globalMarket = { data: { total_market_cap: { usd: 100 }, total_volume: { usd: 3 }, updated_at: 1798800000 } };
const fetchFn = vi.fn(async (input: string, _init?: RequestInit) => {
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
const banner = () => document.querySelector('[data-role="cooldown"]');
async function advance(ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
  await setImmediate();
}
const click = async (selector: string) => {
  document.querySelector<HTMLButtonElement>(selector)!.click();
  await advance(15);
};
const limited = () => new Response('', { status: 429, headers: { 'Retry-After': '90' } });
const keySlot = 'even-crypto:coingecko-api-key';
const listSlot = 'even-crypto:watchlist';
const priceKeys = () => priceCalls().map(url => url.searchParams.get('x_cg_demo_api_key'));
async function setKey(key: string) {
  await click('[aria-label="Settings"]');
  if (key) {
    document.querySelector<HTMLInputElement>('#coingecko-key')!.value = key;
    await click('.key-form button[type=submit]');
  } else {
    await click('[data-action="clear"]');
    await click('[aria-label="Back to watchlist"]');
  }
}

async function reopen() {
  window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }));
  vi.resetModules();
  document.body.innerHTML = '<div id="app"></div>';
  await import('./main');
  await advance(100);
}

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

it('keeps the countdown on the phone while G2 retains the last quote and time', async () => {
  const { text } = await withBridge(async () => '');
  await advance(5000);
  const time = document.querySelector('.optic time')!.textContent!;
  fetchFn.mockResolvedValueOnce(limited());
  await advance(595_100);
  expect(banner()).toBe(document.querySelector('#app')!.firstElementChild);
  expect(banner()?.textContent).toContain('Public API rate limit');
  expect(banner()?.textContent).toContain(time);
  expect(banner()?.textContent).toContain('1:30');
  expect(document.querySelector('aside')?.textContent).not.toContain('rate limit');
  expect(text.mock.calls.at(-1)?.[0].content).toContain('CACHED ' + time);
  const writes = text.mock.calls.length;
  await advance(45_000);
  expect(banner()?.textContent).toContain('0:45');
  expect(text).toHaveBeenCalledTimes(writes);
  expect(priceCalls()).toHaveLength(2);
  await advance(45_000);
  expect(banner()).toBeNull();
  expect(priceCalls()).toHaveLength(3);
  expect(preview()).not.toContain('CACHED');
});

it('opens Settings from the public notice and drops it when switching to a working key', async () => {
  fetchFn.mockResolvedValueOnce(limited());
  const { text } = await withBridge(async () => '');
  await advance(100);
  expect(banner()?.textContent).toContain('Public API rate limit');
  expect(text.mock.calls.at(-1)?.[0].content).toContain('BTC  —');
  expect(text.mock.calls.at(-1)?.[0].content).not.toMatch(/limit|retry/i);
  await click('[data-role="cooldown"] button');
  expect(document.querySelector('#coingecko-key')).toBeTruthy();
  expect(banner()?.querySelector('button')).toBeNull();
  document.querySelector<HTMLInputElement>('#coingecko-key')!.value = 'working';
  await click('.key-form button[type=submit]');
  expect(banner()).toBeNull();
  expect(preview()).toContain('$100.00');
  await setKey('');
  expect(banner()?.textContent).toContain('Public API rate limit');
});

it('keeps the original public deadline when adding a coin after clearing a Demo key', async () => {
  localStorage.setItem(keySlot, 'demo-example');
  localStorage.setItem(listSlot, JSON.stringify([{ id: 'bitcoin', name: 'Bitcoin', symbol: 'BTC' }]));
  await import('./main');
  await advance(100);
  expect(banner()).toBeNull();
  fetchFn.mockResolvedValueOnce(limited());
  await setKey('');
  await advance(15_000);
  const search = document.querySelector<HTMLInputElement>('#coin-search')!;
  search.focus();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'eth');
  search.dispatchEvent(new Event('input', { bubbles: true }));
  await advance(50);
  await click('[data-action="add-coin"][data-coin-id="ethereum"]');
  expect(banner()?.textContent).toContain('1:15');
  expect(document.querySelectorAll('[data-role="cooldown"]')).toHaveLength(1);
  expect(preview()).toContain('CACHED');
  expect(preview()).not.toContain('$19.00');
  expect(priceKeys()).toEqual(['demo-example', null]);
  await advance(75_000);
  expect(banner()).toBeNull();
  expect(preview()).toContain('$19.00');
  expect(priceKeys()).toEqual(['demo-example', null, null]);
});

it('stops the countdown and removes the notification when the phone page closes', async () => {
  fetchFn.mockResolvedValueOnce(limited());
  await import('./main');
  await advance(100);
  expect(banner()).toBeTruthy();
  window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }));
  expect(banner()).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

it('distinguishes Demo throttling from public access across a restart', async () => {
  localStorage.setItem(keySlot, 'personal-test-key');
  fetchFn.mockResolvedValueOnce(limited());
  await import('./main');
  await advance(100);
  expect(banner()?.textContent).toContain('Demo key rate limit');
  expect(banner()?.querySelector('button')).toBeNull();
  await advance(10_000);
  await reopen();
  expect(banner()?.textContent).toContain('1:20');
  expect(banner()?.textContent).not.toContain('personal-test-key');
  await setKey('');
  expect(banner()).toBeNull();
});

it('reports a temporary 503 cooldown as service downtime, including after reopening', async () => {
  fetchFn.mockResolvedValueOnce(new Response('', { status: 503, headers: { 'Retry-After': '60' } }));
  await import('./main');
  await advance(100);
  expect(banner()?.textContent).toContain('CoinGecko is busy');
  await reopen();
  expect(banner()?.textContent).toContain('CoinGecko is busy');
  expect(document.body.textContent).not.toMatch(/rate limit/i);
  expect(banner()?.querySelector('button')).toBeNull();
  await advance(60_000);
  expect(banner()).toBeNull();
});

it('shows search-only limits with a cooldown, without promising an automatic price retry', async () => {
  localStorage.setItem(listSlot, '[]');
  await import('./main');
  await advance(100);
  fetchFn.mockResolvedValueOnce(limited());
  document.querySelector<HTMLInputElement>('#coin-search')!.focus();
  await advance(100);
  expect(banner()?.textContent).toContain('Public API rate limit');
  expect(banner()?.textContent).toContain('Try again in');
  expect(preview()).toContain('Watchlist empty');
  await advance(90_000);
  expect(banner()).toBeNull();
  expect(calls()).toHaveLength(1);
});

it('waits after a cold-start 429 and accepts a personal Demo key immediately', async () => {
  fetchFn.mockResolvedValueOnce(limited());
  await import('./main');
  await advance(50);
  expect(preview()).toContain('LOADING');
  expect(banner()?.textContent).toContain('Public API rate limit');
  await click('[aria-label="Settings"]');
  document.querySelector<HTMLInputElement>('#coingecko-key')!.value = 'example';
  await click('.key-form button[type=submit]');
  expect(preview()).toContain('$100.00');
  await advance(100_000);
  expect(calls()).toHaveLength(5);
  expect(calls().slice(1).every(url => url.searchParams.get('x_cg_demo_api_key') === 'example')).toBe(true);
});

it('explains an invalid personal key and clearing it restores public quotes', async () => {
  window.localStorage.setItem(keySlot, 'invalid');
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
  expect(preview()).toContain('LOADING');
  expect(banner()?.textContent).toContain('rate limit');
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
  window.localStorage.setItem(keySlot, 'private-example');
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
  expect(banner()?.textContent).toContain('Public API rate limit');
  expect(banner()?.textContent).toContain('Try again in');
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
  fetchFn.mockResolvedValueOnce(new Response('', { status: 403 }));
  await reopen();
  expect(preview()).toContain('CACHED');
  expect(preview()).toContain('$100.00');
  expect(document.body.textContent).not.toContain('API key');
});

it('keeps the public cooldown across Demo access, clearing the key and reopening', async () => {
  fetchFn.mockResolvedValueOnce(limited());
  await import('./main');
  await advance(100);
  await setKey('example');
  expect(preview()).toContain('$100.00');
  await setKey('');
  expect(preview()).toContain('CACHED');
  await reopen();
  await advance(88_000);
  expect(priceCalls()).toHaveLength(2);
  await advance(2_000);
  expect(priceCalls().map(url => url.searchParams.has('x_cg_demo_api_key'))).toEqual([false, true, false]);
  expect(preview()).not.toContain('CACHED');
});

it('does not let a repeated Demo key reset its limit or let a Demo cooldown block a new key or public access', async () => {
  window.localStorage.setItem(keySlot, 'example');
  fetchFn.mockResolvedValueOnce(limited());
  await import('./main');
  await advance(100);
  await setKey('example');
  await reopen();
  expect(priceCalls()).toHaveLength(1);
  expect(preview()).toContain('LOADING');
  expect(banner()?.textContent).toContain('rate limit');
  fetchFn.mockResolvedValueOnce(limited());
  await setKey('replacement');
  expect(priceCalls()).toHaveLength(2);
  expect(preview()).toContain('LOADING');
  expect(banner()?.textContent).toContain('rate limit');
  await setKey('');
  expect(preview()).toContain('$100.00');
  expect(priceCalls().map(url => url.searchParams.get('x_cg_demo_api_key'))).toEqual(['example', 'replacement', null]);
});

it('keeps separate Demo deadlines across replacements, public access and restarts', async () => {
  localStorage.setItem(keySlot, 'first-key');
  fetchFn.mockResolvedValueOnce(limited());
  await import('./main');
  await advance(100);
  await setKey('');
  await reopen();
  await setKey('second-key');
  expect(priceKeys()).toEqual(['first-key', null, null, 'second-key']);
  await setKey('first-key');
  await advance(88_000);
  expect(priceKeys()).toHaveLength(4);
  await advance(2_000);
  expect(priceKeys().at(-1)).toBe('first-key');
  expect(priceKeys()).toHaveLength(5);
});

it('does not forget a limited key when switching directly to another key and back', async () => {
  localStorage.setItem(keySlot, 'first-key');
  fetchFn.mockResolvedValueOnce(limited());
  await import('./main');
  await advance(100);
  await setKey('second-key');
  expect(JSON.stringify(localStorage)).not.toContain('first-key');
  await setKey('first-key');
  expect(priceKeys()).toEqual(['first-key', 'second-key']);
});

it('cancels an outstanding public quote and stays on Demo after an old response arrives', async () => {
  let finish!: (response: Response) => void;
  fetchFn.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await import('./main');
  await advance(100);
  await setKey('personal');
  expect(fetchFn.mock.calls[0][1]?.signal?.aborted).toBe(true);
  finish(Response.json({ bitcoin: { usd: 1 } }));
  await advance(300_000);
  expect(preview()).toContain('$100.00');
  expect(priceKeys()).toEqual([null, 'personal', 'personal']);
  expect(calls().slice(1).every(url => url.searchParams.get('x_cg_demo_api_key') === 'personal')).toBe(true);
});

it.each(['storage', 'pageshow', 'clear'])('stops using a key removed in another window on %s', async action => {
  localStorage.setItem(keySlot, 'old-key');
  await import('./main');
  await advance(100);
  localStorage.removeItem(keySlot);
  if (action === 'clear') await setKey('');
  if (action === 'storage') window.dispatchEvent(new StorageEvent('storage', { key: keySlot }));
  if (action === 'pageshow') window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  await advance(300_000);
  expect(priceKeys()).toEqual(['old-key', null]);
  expect(document.querySelector('aside')?.textContent).toContain('10 min');
});

it('never sends superseded public quotes when the list is cleared during Wave loading', async () => {
  await import('./main');
  await advance(900);
  await click('[data-action="edit"]');
  for (const symbol of ['XRP', 'SOL', 'ETH', 'BTC']) {
    await click('[aria-label="Remove ' + symbol + '"]');
    await advance(200);
  }
  await advance(12_000);
  expect(priceCalls()).toHaveLength(1);
  expect(preview()).toContain('Watchlist empty');
});

it('cancels queued Wave requests when the last coin is removed', async () => {
  localStorage.setItem(listSlot, JSON.stringify([{ id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin' }]));
  await import('./main');
  await advance(100);
  await click('[data-action="edit"]');
  await click('[aria-label="Remove BTC"]');
  await advance(6_000);
  expect(preview()).toContain('Watchlist empty');
  expect(calls().map(url => url.pathname)).toEqual(['/api/v3/simple/price']);
});

it('prioritizes the due public quote over Wave at 30 minutes', async () => {
  await import('./main');
  await advance(30 * 60_000 - 1);
  const before = calls().length;
  await advance(5_000);
  expect(calls().slice(before).map(url => url.pathname)).toEqual([
    '/api/v3/simple/price', '/api/v3/global', '/api/v3/coins/markets', '/api/v3/search/trending',
  ]);
});

it('backs off a failed Wave batch independently of successful Demo quotes', async () => {
  localStorage.setItem(keySlot, 'demo');
  // A small delay in the 5-minute quote makes the next Wave timer fire first.
  await import('./main');
  await advance(299_000);
  fetchFn.mockImplementationOnce(async () => {
    await new Promise(resolve => setTimeout(resolve, 100));
    return Response.json(quotes);
  });
  await advance(600_950);
  const before = calls().length;
  const respond = fetchFn.getMockImplementation()!;
  fetchFn.mockImplementation(async (url, init) =>
    new URL(url).pathname.endsWith('/global') ? new Response('', { status: 503 }) : respond(url, init));
  try {
    await advance(5 * 60_000 + 500);
    expect(priceCalls()).toHaveLength(5);
    expect(calls().slice(before).filter(url => url.pathname.endsWith('/global'))).toHaveLength(1);
    expect(preview()).toContain('$100.00');
  } finally {
    fetchFn.mockImplementation(respond);
  }
  await advance(10 * 60_000 + 500);
  expect(waveCalls()).toHaveLength(3);
  expect(document.querySelector('[data-role="preview"] svg')).toBeTruthy();
});

it.each([null, 'demo'])('recovers when the response body stalls after HTTP 200 (key %s)', async key => {
  if (key) window.localStorage.setItem(keySlot, key);
  const interval = (key ? 5 : 10) * 60_000;
  await import('./main');
  await advance(5_000);
  let signal: AbortSignal | undefined;
  fetchFn.mockImplementationOnce(async (_url, init) => {
    signal = init?.signal ?? undefined;
    return new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"bitcoin":'));
        signal?.addEventListener('abort', () => controller.error(new Error('aborted')));
      },
    }));
  });
  await advance(interval + 8_000);
  expect(signal?.aborted).toBe(true);
  expect(preview()).toContain('CACHED');
  expect(document.querySelector('[data-role="preview"] svg')).toBeNull();
  await advance(interval);
  expect(priceCalls()).toHaveLength(3);
  expect(preview()).toContain('$100.00');
  expect(preview()).not.toContain('CACHED');
});

async function withBridge(getLocalStorage: (slot: string) => Promise<string>) {
  let emit!: (event: { sysEvent: { eventType: number } }) => void;
  const text = vi.fn(async (_data: { content: string }) => true);
  vi.doMock('./even/bridge', () => ({
    hasEvenHostBridge: () => true,
    connectEvenBridge: async () => ({
      getLocalStorage,
      setLocalStorage: async () => true,
      onEvenHubEvent: (listener: typeof emit) => { emit = listener; return () => {}; },
      createStartUpPageContainer: async () => 0,
      rebuildPageContainer: async () => true,
      textContainerUpgrade: text,
    }),
  }));
  try {
    await import('./main');
  } finally {
    vi.doUnmock('./even/bridge');
  }
  return { text, systemEvent: (eventType: number) => emit({ sysEvent: { eventType } }) };
}

it('applies a late Even watchlist and allows manual sync while the key read is stalled', async () => {
  localStorage.setItem(listSlot, '[]');
  let saved = JSON.stringify([{ id: 'bitcoin', name: 'Bitcoin', symbol: 'BTC' }]);
  const bridge = await withBridge(async slot => {
    if (slot === keySlot) return new Promise<string>(() => {});
    await new Promise(resolve => setTimeout(resolve, 1900));
    return saved;
  });
  await advance(1600);
  expect(preview()).toContain('Watchlist empty');
  await advance(500);
  expect(priceCalls().map(url => url.searchParams.get('ids'))).toEqual(['bitcoin']);
  expect(bridge.text.mock.calls.at(-1)?.[0].content).toContain('$100.00');
  saved = '[]';
  await click('[data-action="refresh-watchlist"]');
  await advance(2000);
  expect(preview()).toContain('Watchlist empty');
  expect(bridge.text.mock.calls.at(-1)?.[0].content).not.toContain('$100.00');
});

it('immediately clears fallback quotes when an empty Even list arrives before the key', async () => {
  await withBridge(async slot => {
    if (slot === keySlot) return new Promise<string>(() => {});
    await new Promise(resolve => setTimeout(resolve, 6000));
    return '[]';
  });
  await advance(2000);
  expect(preview()).toContain('$100.00');
  await advance(4200);
  expect(preview()).toContain('Watchlist empty');
  await advance(600_000);
  expect(priceCalls()).toHaveLength(1);
});

it('discards expired cached quotes before replaying the glasses page after suspension', async () => {
  const { OsEventTypeList } = await import('@evenrealities/even_hub_sdk');
  const { text, systemEvent } = await withBridge(async () => '');
  await advance(5000);
  fetchFn.mockResolvedValueOnce(new Response('', { status: 429, headers: { 'Retry-After': '7200' } }));
  await advance(600_000);
  expect(preview()).toContain('CACHED');
  systemEvent(OsEventTypeList.FOREGROUND_EXIT_EVENT);
  window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
  text.mockClear();
  vi.setSystemTime(Date.now() + 61 * 60_000);
  window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  systemEvent(OsEventTypeList.FOREGROUND_ENTER_EVENT);
  await advance(100);
  expect(text.mock.calls.length).toBeGreaterThan(0);
  expect(text.mock.calls.every(([update]) => !update.content.includes('$100.00'))).toBe(true);
  expect(preview()).toContain('LOADING');
  expect(banner()?.textContent).toContain('rate limit');
  expect(priceCalls()).toHaveLength(2);
});

it('rechecks the Wave and quote deadlines on foreground entry even without a pageshow event', async () => {
  const { OsEventTypeList } = await import('@evenrealities/even_hub_sdk');
  const { systemEvent } = await withBridge(async () => '');
  await advance(5000);
  systemEvent(OsEventTypeList.FOREGROUND_EXIT_EVENT);
  vi.setSystemTime(Date.now() + 16 * 60_000);
  systemEvent(OsEventTypeList.FOREGROUND_ENTER_EVENT);
  await advance(100);
  expect(priceCalls()).toHaveLength(2);
  expect(preview()).toContain('WAVE —');
  await advance(5000);
  expect(waveCalls()).toHaveLength(2);
  expect(document.querySelector('[data-role="preview"] svg')).toBeTruthy();
});

it('recalculates the remaining cache lifetime when resuming part way through a cooldown', async () => {
  await import('./main');
  await advance(5000);
  fetchFn.mockResolvedValueOnce(new Response('', { status: 429, headers: { 'Retry-After': '7200' } }));
  await advance(600_000);
  vi.setSystemTime(Date.now() + 48 * 60_000);
  window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  await advance(100);
  expect(preview()).toContain('CACHED');
  await advance(2 * 60_000);
  expect(preview()).toContain('LOADING');
  expect(banner()?.textContent).toContain('rate limit');
  expect(priceCalls()).toHaveLength(2);
});

it('does not restart a public query when a slow key read confirms the same workflow', async () => {
  await withBridge(async slot => {
    if (slot !== keySlot) return JSON.stringify([{ id: 'bitcoin', name: 'Bitcoin', symbol: 'BTC' }]);
    await new Promise(resolve => setTimeout(resolve, 1600));
    return '';
  });
  await advance(1550);
  expect(preview()).toContain('$100.00');
  await advance(100);
  expect(preview()).toContain('$100.00');
  await advance(6500);
  expect(priceCalls()).toHaveLength(1);
  expect(priceCalls()[0].searchParams.get('ids')).toBe('bitcoin');
});

it.each(['in-progress', 'failed'])('resumes a catalog search (%s) when Even restores a Demo key', async state => {
  await withBridge(async slot => {
    if (slot !== keySlot) return '[]';
    await new Promise(resolve => setTimeout(resolve, 900));
    return 'restored';
  });
  await advance(100);
  if (state === 'failed') fetchFn.mockResolvedValueOnce(limited());
  else fetchFn.mockImplementationOnce((_url, init) => new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new Error('Cancelled')));
  }));
  const search = document.querySelector<HTMLInputElement>('#coin-search')!;
  search.focus();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'doge');
  search.dispatchEvent(new Event('input', { bubbles: true }));
  await advance(200);
  expect(document.body.textContent).toContain(state === 'failed' ? 'Reopen search' : 'Loading coins');
  await advance(1000);
  expect(calls().map(url => url.searchParams.get('x_cg_demo_api_key'))).toEqual([null, 'restored']);
  expect(document.querySelector('.results')?.textContent).toContain('DOGE');
});

it('explains an invalid Demo key when search is the only request on an empty list', async () => {
  localStorage.setItem(listSlot, '[]');
  localStorage.setItem(keySlot, 'invalid');
  await import('./main');
  await advance(100);
  fetchFn.mockResolvedValueOnce(new Response('', { status: 401 }));
  document.querySelector<HTMLInputElement>('#coin-search')!.focus();
  await advance(100);
  expect(document.querySelector('aside')?.textContent).toContain('Settings');
  expect(priceCalls()).toHaveLength(0);
});

it('gives a newly saved key priority over an older key still loading from Even', async () => {
  await withBridge(async slot => {
    if (slot !== keySlot) return '';
    await new Promise(resolve => setTimeout(resolve, 2500));
    return 'older-key';
  });
  await advance(1600);
  await setKey('new-key');
  await advance(300_000);
  expect(priceKeys()).toEqual([null, 'new-key', 'new-key']);
  expect(localStorage.getItem(keySlot)).toBe('new-key');
  expect(document.querySelector('aside')?.textContent).toContain('5 min');
});

it('switches to a late Demo key even when the Even list is still unavailable', async () => {
  await withBridge(async slot => {
    if (slot !== keySlot) return new Promise<string>(() => {});
    await new Promise(resolve => setTimeout(resolve, 1800));
    return 'restored';
  });
  await advance(1600);
  expect(priceCalls()).toHaveLength(1);
  await advance(500);
  expect(priceCalls().map(url => url.searchParams.get('x_cg_demo_api_key'))).toEqual([null, 'restored']);
  expect(document.querySelector('aside')?.textContent).toContain('5 min');
  await advance(300_000);
  expect(priceCalls()).toHaveLength(3);
});

it('ignores a key restored after the page was closed with a search in flight', async () => {
  await withBridge(async slot => {
    if (slot !== keySlot) return '[]';
    await new Promise(resolve => setTimeout(resolve, 1000));
    return 'restored';
  });
  await advance(100);
  fetchFn.mockImplementationOnce((_url, init) => new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new Error('Cancelled')));
  }));
  document.querySelector<HTMLInputElement>('#coin-search')!.focus();
  await advance(200);
  window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }));
  await advance(2_000);
  expect(calls()).toHaveLength(1);
  expect(localStorage.getItem(keySlot)).toBeNull();
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WatchlistCoin } from './settings/watchlistStore';

const bridgeState = vi.hoisted(() => ({
  hasBridge: false,
  evenHubCallbacks: [] as Array<
    (event: {
      listEvent?: { eventType?: number };
      textEvent?: { eventType?: number };
      sysEvent?: { eventType?: number };
    }) => void
  >,
  bridge: {
    getLocalStorage: vi.fn(),
    setLocalStorage: vi.fn(),
    createStartUpPageContainer: vi.fn(),
    rebuildPageContainer: vi.fn(),
    textContainerUpgrade: vi.fn(),
    shutDownPageContainer: vi.fn(),
    onEvenHubEvent: vi.fn(),
  },
}));

const priceState = vi.hoisted(() => ({
  requestedCoinIds: [] as string[][],
  nextError: null as Error | null,
  holdNextRequest: false,
  release: null as (() => void) | null,
}));

const marketActivityState = vi.hoisted(() => ({
  requests: 0,
  nextError: null as Error | null,
}));

vi.mock('./even/bridge', () => ({
  hasEvenHostBridge: () => bridgeState.hasBridge,
  connectEvenBridge: vi.fn(async () => bridgeState.bridge),
}));

vi.mock('./prices/coinCatalogSource', () => ({
  CoinGeckoCoinCatalogSource: class {
    async getCoins() {
      return [
        { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin' },
        { id: 'ethereum', symbol: 'ETH', name: 'Ethereum' },
        { id: 'solana', symbol: 'SOL', name: 'Solana' },
        { id: 'ripple', symbol: 'XRP', name: 'XRP' },
      ];
    }
  },
}));

vi.mock('./prices/coingeckoPriceSource', () => ({
  CoinGeckoPriceSource: class {
    async getPrices(coins: WatchlistCoin[]) {
      priceState.requestedCoinIds.push(coins.map((coin) => coin.id));

      if (priceState.holdNextRequest) {
        priceState.holdNextRequest = false;
        await new Promise<void>((release) => {
          priceState.release = release;
        });
      }

      if (priceState.nextError) {
        const error = priceState.nextError;
        priceState.nextError = null;
        throw error;
      }

      return {
        quoteSymbol: 'USD',
        assets: coins.map((coin, index) => ({
          coin,
          quoteSymbol: 'USD',
          price: [62914, 1676, 66, 1.16][index] ?? 1,
          updatedAt: new Date(),
          provider: 'coingecko',
        })),
        updatedAt: new Date(),
        provider: 'coingecko',
      };
    }
  },
}));

vi.mock('./market/coinGeckoMarketActivitySource', () => ({
  CoinGeckoMarketActivitySource: class {
    async getLatest() {
      marketActivityState.requests += 1;

      if (marketActivityState.nextError) {
        const error = marketActivityState.nextError;
        marketActivityState.nextError = null;
        throw error;
      }

      return {
        score: 50,
        volumeActivityScore: 40,
        volatilityActivityScore: 60,
        trendingActivityScore: 50,
        updatedAt: new Date(),
        provider: 'coingecko',
      };
    }
  },
}));

async function flushAsyncWork(): Promise<void> {
  await new Promise((resolve) => window.setTimeout(resolve, 0));
  await Promise.resolve();
}

describe('phone UI shell', () => {
  beforeEach(() => {
    vi.resetModules();
    bridgeState.hasBridge = false;
    bridgeState.bridge.getLocalStorage.mockReset();
    bridgeState.bridge.setLocalStorage.mockReset();
    bridgeState.bridge.createStartUpPageContainer.mockReset();
    bridgeState.bridge.createStartUpPageContainer.mockResolvedValue(0);
    bridgeState.bridge.rebuildPageContainer.mockReset();
    bridgeState.bridge.rebuildPageContainer.mockResolvedValue(true);
    bridgeState.bridge.textContainerUpgrade.mockReset();
    bridgeState.bridge.textContainerUpgrade.mockResolvedValue(true);
    bridgeState.bridge.shutDownPageContainer.mockReset();
    bridgeState.bridge.shutDownPageContainer.mockResolvedValue(true);
    bridgeState.evenHubCallbacks = [];
    bridgeState.bridge.onEvenHubEvent.mockReset();
    bridgeState.bridge.onEvenHubEvent.mockImplementation((callback) => {
      bridgeState.evenHubCallbacks.push(callback);
      return () => undefined;
    });
    priceState.release = null;
    priceState.requestedCoinIds = [];
    priceState.nextError = null;
    priceState.holdNextRequest = false;
    marketActivityState.requests = 0;
    marketActivityState.nextError = null;

    const storage = new Map<string, string>();
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
        removeItem: (key: string) => storage.delete(key),
        clear: () => storage.clear(),
      },
    });
    document.body.innerHTML = '<div id="app"></div>';
  });

  afterEach(() => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }));
  });

  it('opens the four default coins without setup or a key', async () => {
    await import('./main');
    await flushAsyncWork();
    expect(document.querySelector('h1')?.textContent).toBe('Crypto HUD');
    expect(document.querySelector('#coin-search')).toBeTruthy();
    expect(document.querySelector('[data-action="refresh-watchlist"]')).toBeTruthy();
    expect(document.querySelector<HTMLImageElement>('header h1 img')?.src).toContain('crypto-hud-logo.png');
    expect(document.querySelector('header [aria-label="Settings"] svg')).toBeTruthy();
    expect(document.querySelector('header')?.textContent).not.toContain('CoinGecko');
    expect(document.querySelector('#coingecko-key')).toBeNull();
    expect(document.querySelector('[data-action="setup-key"]')).toBeNull();
    expect(document.querySelectorAll('[data-role="watchlist-chip"]')).toHaveLength(4);
    expect(document.querySelector('[data-role="preview"]')?.textContent).toContain('$62,914.00');
    expect(priceState.requestedCoinIds).toEqual([['bitcoin', 'ethereum', 'solana', 'ripple']]);
    expect(document.querySelector('aside')?.textContent).toContain('10 min');
  });

  it('opens a separate settings screen and discards unsaved changes on return', async () => {
    window.localStorage.setItem(keySlot, 'saved-secret');
    await import('./main');
    await flushAsyncWork();
    await click('[aria-label="Settings"]');
    const settings = document.querySelector('[aria-labelledby="settings-title"]');
    expect(settings?.querySelector('h1')?.textContent).toBe('Settings');
    expect(settings?.textContent).toContain('CoinGecko Demo');
    expect(settings?.textContent).toContain('Prices5 min');
    expect(settings?.textContent).toContain('Market Wave15 min');
    expect(settings?.textContent).toContain('Saved');
    expect(document.body.innerHTML).not.toContain('saved-secret');
    const input = document.querySelector<HTMLInputElement>('#coingecko-key')!;
    expect(input.value).toBe('');
    input.value = 'discard-this';
    await click('[aria-label="Back to watchlist"]');
    expect(document.querySelector('.key-form')).toBeNull();
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Settings');
    expect(window.localStorage.getItem(keySlot)).toBe('saved-secret');
    await click('[aria-label="Settings"]');
    expect(document.querySelector<HTMLInputElement>('#coingecko-key')!.value).toBe('');
  });

  it('guides a new user to a Demo key and hides the guide after saving', async () => {
    await import('./main');
    await flushAsyncWork();
    await click('[aria-label="Settings"]');
    expect(document.querySelector('.key-label')?.textContent).toContain('Optional');
    expect(document.querySelector('.settings dl')?.textContent).toContain('Public');
    const guide = document.querySelector<HTMLDetailsElement>('.key-form details');
    expect(guide?.open).toBe(false);
    await click('.key-form summary');
    expect(guide?.open).toBe(true);
    expect(guide?.textContent).toContain('Developer Dashboard');
    expect(guide?.textContent).toContain('API Keys');
    expect(guide?.textContent).toContain('+ Add New Key');
    const input = document.querySelector<HTMLInputElement>('#coingecko-key')!;
    expect(input.type).toBe('password');
    input.value = '  sample-only  ';
    await click('.key-form button[type="submit"]');
    expect(window.localStorage.getItem('even-crypto:coingecko-api-key')).toBe('sample-only');
    expect(document.querySelector('.key-form')).toBeNull();
    await click('[aria-label="Settings"]');
    expect(document.querySelector('.key-form details')).toBeTruthy();
    expect(document.querySelector<HTMLInputElement>('#coingecko-key')!.value).toBe('');
    expect(document.body.innerHTML).not.toContain('sample-only');
  });

  it('copies just the public signup link without submitting or clearing the entered key', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    try {
      await import('./main');
      await flushAsyncWork();
      await click('[aria-label="Settings"]');
      const input = document.querySelector<HTMLInputElement>('#coingecko-key')!;
      input.value = 'private-sample';
      await click('.key-form summary');
      expect(document.querySelector('.key-form details button')).toBeTruthy();
      await click('.key-form details button');
      expect(writeText).toHaveBeenCalledExactlyOnceWith('https://www.coingecko.com/en/api/pricing');
      expect(document.querySelector('.key-form details')?.textContent).toContain('Copied');
      expect(input.value).toBe('private-sample');
      expect(window.localStorage.getItem('even-crypto:coingecko-api-key')).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps a readable signup address when clipboard access is unavailable', async () => {
    await import('./main');
    await flushAsyncWork();
    await click('[aria-label="Settings"]');
    expect(document.querySelector('.key-form details button')).toBeTruthy();
    await click('.key-form summary');
    await click('.key-form details button');
    const guide = document.querySelector('.key-form details')!;
    expect(guide.textContent).toContain('coingecko.com/en/api/pricing');
    expect(guide.textContent).toContain('manually');
    expect(guide.textContent).not.toContain('Copied');
  });

  it('pins by ID independently of order, unpins and falls back when removed', async () => {
    bridgeState.hasBridge = true;
    bridgeState.bridge.getLocalStorage.mockResolvedValue('');
    bridgeState.bridge.setLocalStorage.mockResolvedValue(true);
    const { DEFAULT_WATCHLIST } = await import('./settings/watchlistStore');
    window.localStorage.setItem('even-crypto:watchlist', JSON.stringify(DEFAULT_WATCHLIST));
    window.localStorage.setItem('even-crypto:coingecko-api-key', 'test');
    await import('./main');
    await flushAsyncWork();
    const primary = () => document.querySelector('[data-role="primary"]')?.textContent;
    const click = async (action: string, id?: string) => {
      const prefix = id ? '[data-coin-id="' + id + '"] ' : '';
      const button = document.querySelector<HTMLButtonElement>(prefix + '[data-action="' + action + '"]');
      expect(button).toBeTruthy();
      button!.click();
      await flushAsyncWork();
    };
    const count = priceState.requestedCoinIds.length;
    expect(primary()).toContain('BTC');
    await click('pin', 'solana');
    expect(primary()).toContain('SOL');
    expect(JSON.parse(window.localStorage.getItem('even-crypto:watchlist')!)[2].pinned).toBe(true);
    expect(bridgeState.bridge.setLocalStorage).toHaveBeenCalledWith(
      'even-crypto:watchlist',
      window.localStorage.getItem('even-crypto:watchlist'),
    );
    await click('pin', 'ethereum');
    expect(document.querySelectorAll('[data-action="pin"][aria-pressed="true"]')).toHaveLength(1);
    expect(primary()).toContain('ETH');
    await click('pin', 'ethereum');
    expect(primary()).toContain('BTC');
    await click('pin', 'solana');
    await click('edit');
    await click('move-coin-down', 'bitcoin');
    expect(primary()).toContain('SOL');
    expect(priceState.requestedCoinIds).toHaveLength(count);
    await click('remove-coin', 'solana');
    expect(primary()).toContain('ETH');
    expect(window.localStorage.getItem('even-crypto:watchlist')).not.toContain('pinned');
  });

  it('keeps a deliberately empty list and fetches a newly added coin without a key', async () => {
    window.localStorage.setItem(listSlot, '[]');
    await import('./main');
    await flushAsyncWork();
    const input = document.querySelector<HTMLInputElement>('#coin-search')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input, 'eth');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await flushAsyncWork();
    document.querySelector<HTMLButtonElement>('[data-action="add-coin"]')!.click();
    await flushAsyncWork();
    expect(document.querySelector('.featured')?.textContent).toContain('ETH');
    expect(input.value).toBe('');
    expect(document.querySelector('aside')?.textContent).toContain('10 min');
  });

  it('restores a non-first pin and pages the preview without fetching again', async () => {
    bridgeState.hasBridge = true;
    const { DEFAULT_WATCHLIST } = await import('./settings/watchlistStore');
    const saved = [...DEFAULT_WATCHLIST, { id: 'dogecoin', name: 'Dogecoin', symbol: 'DOGE', pinned: true }];
    bridgeState.bridge.getLocalStorage.mockImplementation(async (key: string) =>
      key === 'even-crypto:watchlist' ? JSON.stringify(saved) : 'test',
    );
    await import('./main');
    await flushAsyncWork();
    expect(document.querySelector('[data-role="primary"]')?.textContent).toContain('DOGE');
    expect(document.querySelector('.secondary')?.textContent).toContain('BTC');
    const count = priceState.requestedCoinIds.length;
    document.querySelector<HTMLButtonElement>('[aria-label="Next page"]')!.click();
    await flushAsyncWork();
    expect(document.querySelector('[data-role="primary"]')?.textContent).toContain('DOGE');
    expect(document.querySelector('.secondary')?.textContent).toContain('XRP');
    await click('[data-action="edit"]');
    await click('[aria-label="Settings"]');
    await click('[aria-label="Back to watchlist"]');
    expect(document.querySelector('[data-action="edit"]')?.textContent).toBe('Done');
    expect(document.querySelector('[data-role="primary"]')?.textContent).toContain('DOGE');
    expect(document.querySelector('.secondary')?.textContent).toContain('XRP');
    expect(priceState.requestedCoinIds).toHaveLength(count);
  });

  it('ignores old prices after the user clears the key during refresh', async () => {
    const { DEFAULT_WATCHLIST } = await import('./settings/watchlistStore');
    window.localStorage.setItem('even-crypto:watchlist', JSON.stringify(DEFAULT_WATCHLIST));
    window.localStorage.setItem('even-crypto:coingecko-api-key', 'test');
    priceState.holdNextRequest = true;
    await import('./main');
    await flushAsyncWork();
    document.querySelector<HTMLButtonElement>('[aria-label="Settings"]')!.click();
    await flushAsyncWork();
    document.querySelector<HTMLButtonElement>('[data-action="clear"]')!.click();
    await flushAsyncWork();
    expect(document.querySelector('[data-action="clear"]')).toBeNull();
    await click('[aria-label="Back to watchlist"]');
    priceState.nextError = new Error('Old keyed response');
    priceState.release!();
    await flushAsyncWork();
    expect(priceState.requestedCoinIds).toHaveLength(2);
    expect(document.querySelector('aside')?.textContent).toContain('10 min');
    expect(document.querySelector('[data-role="primary"]')?.textContent).toContain('$62,914.00');
    expect(document.body.textContent).not.toContain('Old keyed response');
    expect(window.localStorage.getItem('even-crypto:coingecko-api-key')).toBeNull();
  });

  const keySlot = 'even-crypto:coingecko-api-key';
  const listSlot = 'even-crypto:watchlist';
  const bitcoin = { id: 'bitcoin', name: 'Bitcoin', symbol: 'BTC' };
  const ethereum = { id: 'ethereum', name: 'Ethereum', symbol: 'ETH' };

  async function delayConnection() {
    bridgeState.hasBridge = true;
    const { connectEvenBridge } = await import('./even/bridge');
    let connect!: () => void;
    vi.mocked(connectEvenBridge).mockImplementationOnce(
      () => new Promise((resolve) => {
        connect = () => resolve(bridgeState.bridge as unknown as Awaited<ReturnType<typeof connectEvenBridge>>);
      }),
    );
    return async () => {
      connect();
      await flushAsyncWork();
    };
  }

  async function click(selector: string) {
    document.querySelector<HTMLButtonElement>(selector)!.click();
    await flushAsyncWork();
  }

  it('does not initialize the glasses after the page closes during a delayed connection', async () => {
    const connect = await delayConnection();
    bridgeState.bridge.getLocalStorage.mockResolvedValue('');
    await import('./main');
    await flushAsyncWork();
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }));
    await connect();
    expect(bridgeState.bridge.onEvenHubEvent).not.toHaveBeenCalled();
    expect(bridgeState.bridge.createStartUpPageContainer).not.toHaveBeenCalled();
  });

  it('merges additions made before connection with the saved list and its pin', async () => {
    const connect = await delayConnection();
    window.localStorage.setItem(listSlot, '[]');
    const saved = [{ id: 'solana', symbol: 'SOL', name: 'Solana', pinned: true }, ethereum];
    bridgeState.bridge.getLocalStorage.mockImplementation(async (key: string) =>
      key === listSlot ? JSON.stringify(saved) : 'test',
    );
    bridgeState.bridge.setLocalStorage.mockResolvedValue(true);
    await import('./main');
    await flushAsyncWork();
    const input = document.querySelector<HTMLInputElement>('#coin-search')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'btc');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await flushAsyncWork();
    await click('[data-action="add-coin"]');
    await connect();

    const merged = [...saved, bitcoin];
    expect(JSON.parse(window.localStorage.getItem(listSlot)!)).toEqual(merged);
    expect(bridgeState.bridge.setLocalStorage).toHaveBeenCalledTimes(1);
    expect(JSON.parse(bridgeState.bridge.setLocalStorage.mock.calls[0][1])).toEqual(merged);
    expect(document.querySelector('[data-role="primary"]')?.textContent).toContain('SOL');
    expect(priceState.requestedCoinIds.at(-1)).toEqual(['solana', 'ethereum', 'bitcoin']);
  });

  it('holds edits during the first read and replays a pin without toggling it off', async () => {
    bridgeState.hasBridge = true;
    window.localStorage.setItem(listSlot, JSON.stringify([bitcoin]));
    let release!: (list: string) => void;
    const reading = new Promise<string>((resolve) => { release = resolve; });
    bridgeState.bridge.getLocalStorage.mockImplementation(async (key: string) => key === listSlot ? reading : '');
    bridgeState.bridge.setLocalStorage.mockResolvedValue(true);
    await import('./main');
    await flushAsyncWork();
    await click('[data-action="pin"]');
    expect(bridgeState.bridge.setLocalStorage).not.toHaveBeenCalled();

    const saved = [ethereum, { ...bitcoin, pinned: true }];
    release(JSON.stringify(saved));
    await flushAsyncWork();
    expect(JSON.parse(window.localStorage.getItem(listSlot)!)).toEqual(saved);
    expect(document.querySelector('.featured')?.textContent).toContain('BTC');
  });

  it('propagates an explicit clear when the bridge connects late', async () => {
    const connect = await delayConnection();
    window.localStorage.setItem(keySlot, 'saved');
    let remoteKey = 'saved';
    bridgeState.bridge.getLocalStorage.mockImplementation(async (key: string) => key === keySlot ? remoteKey : '[]');
    bridgeState.bridge.setLocalStorage.mockImplementation(async (key: string, value: string) => {
      if (key === keySlot) remoteKey = value;
      return true;
    });
    await import('./main');
    await flushAsyncWork();
    await click('[aria-label="Settings"]');
    await click('[data-action="clear"]');
    await connect();
    expect(window.localStorage.getItem(keySlot)).toBeNull();
    expect(remoteKey).toBe('');
    expect(document.querySelector('#coingecko-key')).toBeTruthy();
  });

  it('restores the key independently and preserves pending edits after a failed list read', async () => {
    bridgeState.hasBridge = true;
    window.localStorage.setItem(listSlot, JSON.stringify([bitcoin]));
    let unavailable = true;
    bridgeState.bridge.getLocalStorage.mockImplementation(async (key: string) => {
      if (key === keySlot) return 'saved';
      if (unavailable) throw new Error('read failed');
      return JSON.stringify([ethereum, bitcoin]);
    });
    bridgeState.bridge.setLocalStorage.mockResolvedValue(true);
    await import('./main');
    await flushAsyncWork();
    expect(document.querySelector('aside')?.textContent).toContain('5 min');
    expect(window.localStorage.getItem(keySlot)).toBe('saved');
    await click('[data-action="pin"]');
    expect(bridgeState.bridge.setLocalStorage).not.toHaveBeenCalled();
    unavailable = false;
    await click('[data-action="refresh-watchlist"]');
    expect(JSON.parse(window.localStorage.getItem(listSlot)!)).toEqual([ethereum, { ...bitcoin, pinned: true }]);
    expect(bridgeState.bridge.setLocalStorage).toHaveBeenCalledWith(listSlot, window.localStorage.getItem(listSlot));
  });

  it('retries a failed quote request on manual refresh with an unchanged list', async () => {
    bridgeState.hasBridge = true;
    bridgeState.bridge.getLocalStorage.mockImplementation(async (key: string) =>
      key === keySlot ? 'test' : JSON.stringify([bitcoin]),
    );
    priceState.nextError = new Error('Temporary outage');
    await import('./main');
    await flushAsyncWork();
    expect(document.querySelector('[data-role="message"]')?.textContent).toBe('Temporary outage');
    await click('[data-action="refresh-watchlist"]');
    expect(priceState.requestedCoinIds).toEqual([['bitcoin'], ['bitcoin']]);
    expect(document.querySelector('[data-role="primary"]')?.textContent).toContain('$62,914.00');
    expect(document.querySelector('.error')).toBeNull();
  });

  it('restores a saved CoinGecko key from Even App bridge storage after launch', async () => {
    bridgeState.hasBridge = true;
    bridgeState.bridge.getLocalStorage.mockImplementation(async (key: string) => key === keySlot ? '  cg_demo_saved  ' : '[]');

    await import('./main');
    await flushAsyncWork();

    expect(document.querySelector('#coingecko-key')).toBeNull();
    expect(document.body.innerHTML).not.toContain('cg_demo_saved');
    expect(window.localStorage.getItem('even-crypto:coingecko-api-key')).toBe('cg_demo_saved');
    expect(priceState.requestedCoinIds).toHaveLength(0);
    expect(document.querySelector('[data-role="message"]')?.textContent).toBe(
      'Add a coin to your watchlist to start updates.',
    );
  });

  function lastFallback(): string {
    return bridgeState.bridge.textContainerUpgrade.mock.calls.at(-1)?.[0].content.trimEnd();
  }

  it('switches the fallback from public prices to a personal key, retaining quotes on a 429', async () => {
    bridgeState.hasBridge = true;
    bridgeState.bridge.getLocalStorage.mockImplementation(async (key: string) => {
      if (key === 'even-crypto:watchlist') {
        return JSON.stringify([{ id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin' }]);
      }

      return '';
    });

    await import('./main');
    await flushAsyncWork();

    const initialPage = bridgeState.bridge.createStartUpPageContainer.mock.calls.at(-1)?.[0];
    expect(initialPage.textObject).toMatchObject([{ containerName: 'fallback' }]);
    expect(lastFallback()).toContain('BTC  $62,914.00');

    priceState.holdNextRequest = true;
    const { RateLimitError } = await import('./coingecko/requests');
    priceState.nextError = new RateLimitError(Date.now() + 60_000);
    await click('[aria-label="Settings"]');
    const apiKeyInput = document.querySelector<HTMLInputElement>('#coingecko-key');
    const form = document.querySelector<HTMLFormElement>('.key-form');

    apiKeyInput!.value = 'cg_demo_saved';
    form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flushAsyncWork();

    expect(lastFallback()).toBe('LOADING   1/1\nBTC  —');
    priceState.release!();
    await flushAsyncWork();
    expect(lastFallback()).toContain('CACHED');
    expect(lastFallback()).toContain('BTC  $62,914.00');
    expect(document.querySelector('[data-role="message"]')?.textContent).toContain('rate limit');
  });

  async function enableG2Images() {
    bridgeState.hasBridge = true;
    const { connectEvenBridge } = await import('./even/bridge');
    const { ImageRawDataUpdateResult } = await import('@evenrealities/even_hub_sdk');
    vi.mocked(connectEvenBridge).mockResolvedValueOnce({
      ...bridgeState.bridge,
      updateImageRawData: async () => ImageRawDataUpdateResult.success,
    } as unknown as Awaited<ReturnType<typeof connectEvenBridge>>);
    const fillText = vi.fn();
    const ctx = {
      fillRect: vi.fn(), fillText, beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
      arc: vi.fn(), stroke: vi.fn(), closePath: vi.fn(), strokeRect: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,iVBORw==');
    const labels = () => fillText.mock.calls.map(([text]) => text);
    return { fillText, labels };
  }

  it('respects an empty Even list, shows errors and returns to public prices on one G2 page', async () => {
    const { fillText, labels } = await enableG2Images();
    let savedList = '[]';
    bridgeState.bridge.getLocalStorage.mockImplementation(async (key: string) => key === listSlot ? savedList : 'test');
    bridgeState.bridge.setLocalStorage.mockImplementation(async (key: string, value: string) => {
      if (key === listSlot) savedList = value;
      return true;
    });
    try {
      await import('./main');
      await flushAsyncWork();
      expect(labels()).toEqual(expect.arrayContaining(['Watchlist empty', 'Add a coin']));
      expect(priceState.requestedCoinIds).toHaveLength(0);

      fillText.mockClear();
      priceState.nextError = new Error('Rate limit reached');
      const input = document.querySelector<HTMLInputElement>('#coin-search')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'BTC');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await flushAsyncWork();
      await click('[data-action="add-coin"]');
      expect(labels()).toContain('Prices unavailable');
      expect(labels()).not.toContain('Rate limit reached');
      expect(document.querySelector('.error')?.textContent).toBe('Rate limit reached');
      expect(document.querySelector('[data-role="primary"]')?.textContent).toContain('BTC');
      expect(document.querySelector('[data-role="preview"]')?.textContent).toContain('UNAVAILABLE');

      fillText.mockClear();
      await click('[data-action="refresh-watchlist"]');
      expect(labels()).toContain('$62,914.00');

      fillText.mockClear();
      await click('[aria-label="Settings"]');
      // Allow the loading frame to reach G2. Identical completed prices need no repaint.
      priceState.holdNextRequest = true;
      await click('[data-action="clear"]');
      expect(labels()).toContain('—');
      priceState.release!();
      await flushAsyncWork();
      expect(labels()).toContain('$62,914.00');
      expect(document.querySelector('.settings dl')?.textContent).toContain('10 min');
      expect(bridgeState.bridge.createStartUpPageContainer).toHaveBeenCalledTimes(1);
      expect(bridgeState.bridge.rebuildPageContainer).not.toHaveBeenCalled();
      expect(bridgeState.bridge.textContainerUpgrade).not.toHaveBeenCalled();
    } finally {
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }));
      vi.restoreAllMocks();
    }
  });

  it('clears G2 prices and the wave when the last coin is removed', async () => {
    const { fillText, labels } = await enableG2Images();
    bridgeState.bridge.getLocalStorage.mockResolvedValue('');
    window.localStorage.setItem(keySlot, 'test');
    window.localStorage.setItem(listSlot, JSON.stringify([bitcoin]));
    try {
      await import('./main');
      await flushAsyncWork();
      expect(labels()).toContain('$62,914.00');
      fillText.mockClear();
      await click('[data-action="edit"]');
      await click('[data-action="remove-coin"]');
      expect(labels()).toContain('Watchlist empty');
      expect(labels()).not.toContain('BTC');
      expect(priceState.requestedCoinIds).toHaveLength(1);
      expect(bridgeState.bridge.rebuildPageContainer).not.toHaveBeenCalled();
      expect(bridgeState.bridge.textContainerUpgrade).not.toHaveBeenCalled();
    } finally {
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }));
      vi.restoreAllMocks();
    }
  });

  it.each(['phone', 'Even storage'])('keeps the G2 market layout while loading a list from %s', async (source) => {
    const { fillText, labels } = await enableG2Images();
    const { DEFAULT_WATCHLIST } = await import('./settings/watchlistStore');
    const list = [...DEFAULT_WATCHLIST, { id: 'dogecoin', symbol: 'DOGE', name: 'Dogecoin', pinned: true }];
    const stored = { [keySlot]: 'test', [listSlot]: JSON.stringify(list) };
    if (source === 'phone') {
      for (const [key, value] of Object.entries(stored)) window.localStorage.setItem(key, value);
    }
    bridgeState.bridge.getLocalStorage.mockImplementation(async (key: keyof typeof stored) => stored[key]);
    priceState.holdNextRequest = true;
    marketActivityState.nextError = new Error('Activity unavailable');

    try {
      await import('./main');
      await flushAsyncWork();
      const page = bridgeState.bridge.createStartUpPageContainer.mock.calls[0]?.[0];
      expect(page?.imageObject?.map((region: { containerName: string }) => region.containerName))
        .toEqual(['primary', 'secondary', 'wave', 'timestamp']);
      expect(labels()).toEqual([
        'DOGE', '—', '—', '24H',
        'BTC', '—', '—', 'ETH', '—', '—', 'SOL', '—', '—',
        'LOADING', '--:--   1/2',
      ]);
      fillText.mockClear();
      bridgeState.evenHubCallbacks[0]({ textEvent: { eventType: 2 } });
      await flushAsyncWork();
      expect(labels()).toEqual(['XRP', '—', '—', '--:--   2/2']);
      expect(priceState.requestedCoinIds).toHaveLength(1);

      fillText.mockClear();
      priceState.release!();
      await flushAsyncWork();
      expect(labels()).toEqual(
        expect.arrayContaining(['DOGE', '$1.00', 'XRP', 'WAVE —', expect.stringMatching(/2\/2$/)]),
      );
      expect(bridgeState.bridge.rebuildPageContainer).not.toHaveBeenCalled();
      expect(bridgeState.bridge.textContainerUpgrade).not.toHaveBeenCalled();
    } finally {
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }));
      vi.restoreAllMocks();
    }
  });

  it('shows loading text on glasses without image support before prices resolve', async () => {
    bridgeState.hasBridge = true;
    bridgeState.bridge.getLocalStorage.mockResolvedValue('');
    bridgeState.bridge.setLocalStorage.mockResolvedValue(true);
    priceState.holdNextRequest = true;
    window.localStorage.setItem('even-crypto:coingecko-api-key', 'cg_demo_saved');
    window.localStorage.setItem(
      'even-crypto:watchlist',
      JSON.stringify([{ id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin' }]),
    );

    await import('./main');
    await flushAsyncWork();

    const initialPage = bridgeState.bridge.createStartUpPageContainer.mock.calls.at(-1)?.[0];
    expect(priceState.requestedCoinIds).toContainEqual(['bitcoin']);
    expect(initialPage.textObject).toMatchObject([{ content: 'LOADING   1/1\nBTC  —' }]);
    expect(lastFallback()).toBe('LOADING   1/1\nBTC  —');
    expect(document.querySelector('[data-role="message"]')?.textContent).toBe('Fetching BTC from CoinGecko...');
  });

  it('restores a saved watchlist from Even App bridge storage after launch', async () => {
    bridgeState.hasBridge = true;
    bridgeState.bridge.getLocalStorage.mockImplementation(async (key: string) => {
      if (key === 'even-crypto:coingecko-api-key') {
        return 'cg_demo_saved';
      }

      if (key === 'even-crypto:watchlist') {
        return JSON.stringify([
          { id: 'dogecoin', symbol: 'doge', name: 'Dogecoin' },
          { id: 'cardano', symbol: 'ada', name: 'Cardano' },
        ]);
      }

      return '';
    });

    await import('./main');
    await flushAsyncWork();

    const chips = Array.from(document.querySelectorAll<HTMLElement>('[data-role="watchlist-chip"]'));

    expect(chips.map((chip) => chip.dataset.coinId)).toEqual(['dogecoin', 'cardano']);
    expect(JSON.parse(window.localStorage.getItem('even-crypto:watchlist') ?? '')).toEqual([
      { id: 'dogecoin', symbol: 'DOGE', name: 'Dogecoin' },
      { id: 'cardano', symbol: 'ADA', name: 'Cardano' },
    ]);
    expect(priceState.requestedCoinIds).toContainEqual(['dogecoin', 'cardano']);
    expect(marketActivityState.requests).toBeGreaterThan(0);
    expect(document.querySelector('[data-role="preview"] svg')?.getAttribute('aria-label')).toContain(
      'Market activity 50',
    );
  });

  it('reorders watchlist coins without refetching prices or market activity', async () => {
    bridgeState.hasBridge = true;
    bridgeState.bridge.getLocalStorage.mockImplementation(async (key: string) => {
      if (key === 'even-crypto:coingecko-api-key') {
        return 'cg_demo_saved';
      }

      if (key === 'even-crypto:watchlist') {
        return JSON.stringify([
          { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin' },
          { id: 'ethereum', symbol: 'ETH', name: 'Ethereum' },
          { id: 'solana', symbol: 'SOL', name: 'Solana' },
        ]);
      }

      return '';
    });

    await import('./main');
    await flushAsyncWork();

    const requestCount = priceState.requestedCoinIds.length;
    const marketActivityRequestCount = marketActivityState.requests;
    bridgeState.bridge.textContainerUpgrade.mockClear();

    document.querySelector<HTMLButtonElement>('[data-action="edit"]')!.click();
    await flushAsyncWork();
    document
      .querySelector<HTMLButtonElement>(
        '[data-role="watchlist-chip"][data-coin-id="bitcoin"] [data-action="move-coin-down"]',
      )
      ?.click();
    await flushAsyncWork();

    const chips = Array.from(document.querySelectorAll<HTMLElement>('[data-role="watchlist-chip"]'));

    expect(chips.map((chip) => chip.dataset.coinId)).toEqual(['ethereum', 'bitcoin', 'solana']);
    expect(
      JSON.parse(window.localStorage.getItem('even-crypto:watchlist') ?? '').map((coin: WatchlistCoin) => coin.id),
    ).toEqual(['ethereum', 'bitcoin', 'solana']);
    expect(priceState.requestedCoinIds).toHaveLength(requestCount);
    expect(marketActivityState.requests).toBe(marketActivityRequestCount);
    expect(lastFallback().split('\n').slice(1)).toEqual(['ETH  $1,676.00', 'BTC  $62,914.00', 'SOL  $66.00']);
  });

  it('keeps watchlist prices visible when market activity data is unavailable', async () => {
    bridgeState.hasBridge = true;
    marketActivityState.nextError = new Error('CoinGecko market activity rate limit reached');
    bridgeState.bridge.getLocalStorage.mockImplementation(async (key: string) => {
      if (key === 'even-crypto:coingecko-api-key') {
        return 'cg_demo_saved';
      }

      if (key === 'even-crypto:watchlist') {
        return JSON.stringify([{ id: 'bitcoin', symbol: 'btc', name: 'Bitcoin' }]);
      }

      return '';
    });

    await import('./main');
    await flushAsyncWork();

    expect(priceState.requestedCoinIds).toContainEqual(['bitcoin']);
    expect(marketActivityState.requests).toBeGreaterThan(0);
    expect(lastFallback()).toContain('BTC  $62,914.00');
    expect(lastFallback()).not.toContain('WAVE');
    expect(document.querySelector('[data-role="message"]')?.textContent).toBe('BTC updated from CoinGecko.');
  });

  it('refreshes watchlist controls from Even App bridge storage on request', async () => {
    let remoteWatchlist = '';
    bridgeState.hasBridge = true;
    bridgeState.bridge.getLocalStorage.mockImplementation(async (key: string) => {
      if (key === 'even-crypto:coingecko-api-key') {
        return 'cg_demo_saved';
      }

      if (key === 'even-crypto:watchlist') {
        return remoteWatchlist;
      }

      return '';
    });

    await import('./main');
    await flushAsyncWork();

    remoteWatchlist = JSON.stringify([{ id: 'dogecoin', symbol: 'doge', name: 'Dogecoin' }]);
    document.querySelector<HTMLButtonElement>('[data-action="refresh-watchlist"]')?.click();
    await flushAsyncWork();

    const chips = Array.from(document.querySelectorAll<HTMLElement>('[data-role="watchlist-chip"]'));

    expect(chips.map((chip) => chip.dataset.coinId)).toEqual(['dogecoin']);
    expect(priceState.requestedCoinIds).toContainEqual(['dogecoin']);
  });

  it('clears removed watchlist rows on glasses even when the provider refresh fails', async () => {
    bridgeState.hasBridge = true;
    bridgeState.bridge.getLocalStorage.mockImplementation(async (key: string) => {
      if (key === 'even-crypto:coingecko-api-key') {
        return 'cg_demo_saved';
      }

      if (key === 'even-crypto:watchlist') {
        return JSON.stringify([
          { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin' },
          { id: 'ethereum', symbol: 'ETH', name: 'Ethereum' },
          { id: 'solana', symbol: 'SOL', name: 'Solana' },
        ]);
      }

      return '';
    });

    await import('./main');
    await flushAsyncWork();
    bridgeState.bridge.textContainerUpgrade.mockClear();

    const { RateLimitError } = await import('./coingecko/requests');
    priceState.nextError = new RateLimitError(Date.now() + 60_000);
    document.querySelector<HTMLButtonElement>('[data-action="edit"]')!.click();
    await flushAsyncWork();
    document
      .querySelector<HTMLButtonElement>(
        '[data-role="watchlist-chip"][data-coin-id="solana"] [data-action="remove-coin"]',
      )
      ?.click();
    await flushAsyncWork();

    const chips = Array.from(document.querySelectorAll<HTMLElement>('[data-role="watchlist-chip"]'));

    expect(chips.map((chip) => chip.dataset.coinId)).toEqual(['bitcoin', 'ethereum']);
    expect(priceState.requestedCoinIds).toContainEqual(['bitcoin', 'ethereum']);
    expect(lastFallback()).toContain('CACHED');
    expect(lastFallback()).not.toContain('SOL');
    expect(lastFallback()).toContain('BTC  $62,914.00');
    expect(document.querySelector('[data-role="message"]')?.textContent).toContain('rate limit');
  });

  it('rebuilds an existing native glasses page when startup create is rejected', async () => {
    bridgeState.hasBridge = true;
    bridgeState.bridge.createStartUpPageContainer.mockResolvedValue(1);
    bridgeState.bridge.getLocalStorage.mockImplementation(async (key: string) => {
      if (key === 'even-crypto:coingecko-api-key') {
        return 'cg_demo_saved';
      }

      if (key === 'even-crypto:watchlist') {
        return JSON.stringify([{ id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin' }]);
      }

      return '';
    });

    await import('./main');
    await flushAsyncWork();

    const rebuiltPage = bridgeState.bridge.rebuildPageContainer.mock.calls.at(-1)?.[0];
    expect(rebuiltPage.textObject).toMatchObject([{ containerName: 'fallback' }]);
    expect(lastFallback()).toContain('BTC  $62,914.00');
  });

  it('fetches every saved watchlist coin and pages the glasses HUD with scroll gestures', async () => {
    bridgeState.hasBridge = true;
    bridgeState.bridge.getLocalStorage.mockImplementation(async (key: string) => {
      if (key === 'even-crypto:coingecko-api-key') {
        return 'cg_demo_saved';
      }

      if (key === 'even-crypto:watchlist') {
        return JSON.stringify([
          { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin' },
          { id: 'ethereum', symbol: 'ETH', name: 'Ethereum' },
          { id: 'solana', symbol: 'SOL', name: 'Solana' },
          { id: 'ripple', symbol: 'XRP', name: 'XRP' },
          { id: 'dogecoin', symbol: 'DOGE', name: 'Dogecoin' },
          { id: 'cardano', symbol: 'ADA', name: 'Cardano' },
        ]);
      }

      return '';
    });

    await import('./main');
    await flushAsyncWork();

    expect(priceState.requestedCoinIds).toContainEqual([
      'bitcoin',
      'ethereum',
      'solana',
      'ripple',
      'dogecoin',
      'cardano',
    ]);
    const firstPage = lastFallback();
    expect(firstPage.split('\n')).toEqual([
      expect.stringMatching(/^\d{2}:\d{2}   1\/2$/), 'BTC  $62,914.00', 'ETH  $1,676.00', 'SOL  $66.00', 'XRP  $1.16',
    ]);
    expect(document.querySelector('[aria-label="Next page"]')).toBeTruthy();
    expect(document.querySelector('[data-role="primary"]')?.textContent).toContain('BTC');

    bridgeState.bridge.textContainerUpgrade.mockClear();
    bridgeState.bridge.createStartUpPageContainer.mockClear();
    bridgeState.bridge.rebuildPageContainer.mockClear();
    const requestCount = priceState.requestedCoinIds.length;
    const marketActivityRequestCount = marketActivityState.requests;

    await bridgeState.evenHubCallbacks[0]({ textEvent: { eventType: 2 } });
    await flushAsyncWork();

    expect(priceState.requestedCoinIds).toHaveLength(requestCount);
    expect(marketActivityState.requests).toBe(marketActivityRequestCount);
    expect(bridgeState.bridge.createStartUpPageContainer).not.toHaveBeenCalled();
    expect(bridgeState.bridge.rebuildPageContainer).not.toHaveBeenCalled();
    expect(lastFallback().split('\n')).toEqual([
      expect.stringMatching(/^\d{2}:\d{2}   2\/2$/), 'BTC  $62,914.00', 'DOGE  $1.00', 'ADA  $1.00',
    ]);
    expect(document.querySelector('[data-role="primary"]')?.textContent).toContain('BTC');

    bridgeState.bridge.textContainerUpgrade.mockClear();
    bridgeState.bridge.createStartUpPageContainer.mockClear();
    bridgeState.bridge.rebuildPageContainer.mockClear();

    await bridgeState.evenHubCallbacks[0]({ textEvent: { eventType: 1 } });
    await flushAsyncWork();

    expect(bridgeState.bridge.createStartUpPageContainer).not.toHaveBeenCalled();
    expect(bridgeState.bridge.rebuildPageContainer).not.toHaveBeenCalled();
    expect(lastFallback()).toBe(firstPage);
  });

  it('registers EvenHub events and opens the system exit dialog on root double-tap', async () => {
    bridgeState.hasBridge = true;
    bridgeState.bridge.getLocalStorage.mockResolvedValue('');

    await import('./main');
    await flushAsyncWork();

    expect(bridgeState.bridge.onEvenHubEvent).toHaveBeenCalledTimes(1);
    expect(bridgeState.evenHubCallbacks).toHaveLength(1);

    await bridgeState.evenHubCallbacks[0]({ textEvent: { eventType: 3 } });
    await flushAsyncWork();

    expect(bridgeState.bridge.shutDownPageContainer).toHaveBeenCalledWith(1);
  });
});

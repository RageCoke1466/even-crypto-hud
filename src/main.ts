import './styles.css';
import { mountPhone } from './phone/Phone';
import { OsEventTypeList, type EvenHubEvent } from '@evenrealities/even_hub_sdk';
import { buildMarketView, type PriceFailure } from './app';
import { connectEvenBridge, hasEvenHostBridge } from './even/bridge';
import { createDisplay } from './even/marketPage';
import { createPublicWorkflow } from './coingecko/publicWorkflow';
import { createDemoWorkflow, InvalidKeyError, resetDemoCooldown } from './coingecko/demoWorkflow';
import { RateLimitError } from './coingecko/requests';
import { createQuoteCache, QUOTE_MAX_AGE_MS } from './prices/quoteCache';
import type { CryptoWatchlistSnapshot } from './prices/types';
import {
  clearApiKeyFromBridgeStorage,
  createBrowserApiKeyStore,
  loadApiKeyFromBridgeStorage,
  saveApiKeyToBridgeStorage,
} from './settings/apiKeyStore';
import { createBrowserCoinCatalogStore } from './settings/coinCatalogStore';
import {
  DEFAULT_WATCHLIST,
  createBrowserWatchlistStore,
  loadWatchlistFromBridgeStorage,
  saveWatchlistToBridgeStorage,
  type WatchlistEdit,
} from './settings/watchlistStore';
import {
  getNextWatchlistPageIndex,
  getWatchlistPageCount,
  normalizeWatchlistPageIndex,
  type WatchlistPageDirection,
} from './settings/watchlistPaging';

const root = document.querySelector<HTMLElement>('#app');

if (!root) {
  throw new Error('App root not found');
}

const keyStore = createBrowserApiKeyStore();
const watchlistStore = createBrowserWatchlistStore();
const coinCatalogStore = createBrowserCoinCatalogStore();
const renderPhone = mountPhone(root);
const quoteCache = createQuoteCache(window.localStorage);
let feed = selectWorkflow(keyStore.load());
let catalogLoading = false;
let catalogNotice = '';
let priceRequest: AbortController | undefined;
let requestedCoins: string | undefined;
let expiryTimer: number | undefined;
let timer: number | undefined;
let startupTimer: number | undefined;
let watchlist = watchlistStore.load();
let catalog = coinCatalogStore.loadAny() ?? DEFAULT_WATCHLIST;
let page = 0;
let snapshot: CryptoWatchlistSnapshot | null = null;
let failure: PriceFailure | undefined;
let notice = '';
let displayNotice = '';
let requestVersion = 0;
let watchlistVersion = 0;
let keyVersion = 0;
let storageWrites = Promise.resolve();

type Bridge = Awaited<ReturnType<typeof connectEvenBridge>>;
let evenBridge: Bridge | null = null;
let pendingEdits: WatchlistEdit[] | null = null;
let restoring = false;
let unsubscribeEvenHubEvents: (() => void) | null = null;
let display: ReturnType<typeof createDisplay> | undefined;
let pageClosed = false;
let glassesPageShuttingDown = false;

function render() {
  const { frame, message } = buildMarketView({ watchlist, page, snapshot, failure });
  renderPhone({
    watchlist,
    catalog,
    frame,
    access: feed.access,
    onSearch: loadCatalog,
    catalogLoading,
    message,
    notice: [notice, catalogNotice, displayNotice].filter(Boolean).join(' '),
    onChange: changeWatchlist,
    onKey: changeKey,
    onPage: showPage,
    onRefresh: () => void restoreSettings(true),
  });
  return frame;
}

function publish() {
  const frame = render();
  return display?.show(frame);
}

function showPage(index: number) {
  page = normalizeWatchlistPageIndex(index, watchlist);
  void publish();
}

function writeStorage(write: () => Promise<boolean>) {
  storageWrites = storageWrites
    .then(async () => {
      if (!(await write())) throw new Error('Storage unavailable');
    })
    .catch(() => {
      notice = 'Saved on phone. Even storage sync failed.';
      render();
    });
}

function persistKey(bridge: Bridge, key: string | null) {
  writeStorage(() => (key ? saveApiKeyToBridgeStorage(bridge, key) : clearApiKeyFromBridgeStorage(bridge)));
}

function selectWorkflow(key: string | null) {
  return key ? createDemoWorkflow(key, onWaveExpired) : createPublicWorkflow(onWaveExpired);
}

function switchWorkflow(key: string | null, reason: 'edit' | 'restore') {
  const previous = keyStore.load();
  if (previous === key) return;
  if (key) keyStore.save(key);
  else keyStore.clear();
  if (previous && key) resetDemoCooldown();

  const resumePrices = reason === 'edit' || requestedCoins !== undefined;
  const resumeSearch = catalogLoading;
  requestVersion++;
  priceRequest?.abort();
  priceRequest = undefined;
  requestedCoins = undefined;
  window.clearTimeout(timer);
  window.clearTimeout(expiryTimer);
  feed.dispose();
  feed = selectWorkflow(key);
  snapshot = null;
  failure = undefined;
  catalogLoading = false;
  catalogNotice = '';
  // The startup fallback can already be running while Even is still restoring the list.
  if (resumePrices) void refreshPrice(true);
  if (resumeSearch) void loadCatalog();
}

function changeKey(key: string) {
  keyVersion++;
  switchWorkflow(key.trim() || null, 'edit');
  if (evenBridge) persistKey(evenBridge, keyStore.load());
}

function changeWatchlist(edit: WatchlistEdit) {
  const next = edit(watchlist);
  const membershipChanged = next.length !== watchlist.length;
  watchlistVersion++;
  watchlistStore.save(next);
  watchlist = next;
  page = normalizeWatchlistPageIndex(page, watchlist);
  const bridge = evenBridge;
  if (pendingEdits) pendingEdits.push(edit);
  else if (bridge) writeStorage(() => saveWatchlistToBridgeStorage(bridge, next));
  if (membershipChanged) void refreshPrice(true);
  else void publish();
}

async function restoreWatchlist(bridge: Bridge, manual: boolean) {
  const version = watchlistVersion;
  try {
    await storageWrites;
    const remote = await loadWatchlistFromBridgeStorage(bridge);
    if (pageClosed) return;
    // After the first read, a newer local edit already has its own queued write.
    if (!pendingEdits && version !== watchlistVersion) return;

    // Keep phone edits local until we can apply them to the saved list, including its pin.
    const edits = pendingEdits ?? [];
    const next = remote ? edits.reduce((items, edit) => edit(items), remote) : watchlist;
    const changed = JSON.stringify(next) !== JSON.stringify(watchlist);
    if (changed) {
      watchlistStore.save(next);
      watchlist = next;
      page = normalizeWatchlistPageIndex(page, watchlist);
    }
    if ((!remote && !manual) || edits.length) {
      writeStorage(() => saveWatchlistToBridgeStorage(bridge, next));
    }
    pendingEdits = null;
    if (manual) notice = remote || edits.length ? 'Watchlist synced.' : 'No saved watchlist found in Even storage.';
  } catch {
    notice = 'Could not read the Even watchlist. Refresh to retry.';
  }
}

async function restoreKey(bridge: Bridge) {
  // A local edit before connection takes precedence, including an explicit clear.
  if (keyVersion > 0) {
    persistKey(bridge, keyStore.load());
    return;
  }
  try {
    const remote = await loadApiKeyFromBridgeStorage(bridge);
    if (pageClosed || keyVersion > 0) return;
    const local = keyStore.load();
    if (remote) switchWorkflow(remote, 'restore');
    else if (local) persistKey(bridge, local);
  } catch {
    notice = 'Could not read the API key from Even storage.';
  }
}

function quoteIds() {
  return JSON.stringify(watchlist.map(coin => coin.id).sort());
}

async function restoreSettings(manual = false) {
  if (restoring) return;
  const bridge = evenBridge;
  if (!bridge) {
    notice = 'Open in the Even app to sync your watchlist.';
    if (failure) await refreshPrice();
    else render();
    return;
  }
  restoring = true;
  try {
    await Promise.all([restoreWatchlist(bridge, manual), manual ? undefined : restoreKey(bridge)]);
  } finally {
    restoring = false;
  }
  if (pageClosed) return;
  window.clearTimeout(startupTimer);
  // A slow bridge may finish after the startup timer already requested these coins.
  if (requestedCoins !== quoteIds()) await refreshPrice(true);
  else if (manual && failure) await refreshPrice();
  else await publish();
}

async function loadCatalog() {
  if (pageClosed || catalogLoading || coinCatalogStore.loadFresh(new Date())) return;
  const source = feed;
  catalogLoading = true;
  catalogNotice = '';
  render();
  try {
    const fetched = await source.catalog.getCoins();
    if (source !== feed || pageClosed) return;
    catalog = fetched;
    coinCatalogStore.save(fetched, new Date());
  } catch {
    if (source !== feed || pageClosed) return;
    catalogNotice = 'Using the locally available coin list. Reopen search to retry.';
  } finally {
    if (source === feed && !pageClosed) {
      catalogLoading = false;
      render();
    }
  }
}

function priceFailure(error: unknown): PriceFailure {
  if (error instanceof RateLimitError) {
    return { kind: 'rate-limited', message: 'CoinGecko rate limit reached. Retrying automatically.' };
  }
  if (error instanceof InvalidKeyError) {
    return { kind: 'invalid-key', message: 'Open Settings to replace your Demo key or clear it for public access.' };
  }
  return { kind: 'error', message: error instanceof Error ? error.message : 'Price update failed.' };
}

async function refreshPrice(reset = false) {
  if (pageClosed || (priceRequest && !reset)) return;
  priceRequest?.abort();
  requestedCoins = quoteIds();
  const version = ++requestVersion;
  window.clearTimeout(timer);
  if (reset) window.clearTimeout(expiryTimer);
  if (!watchlist.length) {
    priceRequest = undefined;
    failure = undefined;
    snapshot = null;
    quoteCache.clear();
    await publish();
    return;
  }
  if (reset) {
    snapshot = null;
    failure = undefined;
  }
  priceRequest = new AbortController();
  if (!snapshot) void publish();
  const source = feed;
  let delay = source.access.priceMinutes * 60_000;
  try {
    const prices = await source.prices.getPrices(watchlist, priceRequest.signal);
    if (pageClosed || version !== requestVersion) return;
    failure = undefined;
    quoteCache.save(prices);
    snapshot = { ...prices, marketActivity: source.currentWave() };
  } catch (error) {
    if (pageClosed || version !== requestVersion) return;
    failure = priceFailure(error);
    snapshot = error instanceof InvalidKeyError ? null : quoteCache.load(watchlist, Date.now());
    if (error instanceof RateLimitError) delay = Math.max(1_000, error.retryAt - Date.now());
  }
  priceRequest = undefined;
  window.clearTimeout(expiryTimer);
  if (failure && snapshot) {
    // Retry-After may outlast the cached quote. Expiry never triggers an early request.
    expiryTimer = window.setTimeout(() => {
      snapshot = null;
      quoteCache.clear();
      void publish();
    }, snapshot.updatedAt.getTime() + QUOTE_MAX_AGE_MS - Date.now());
  }
  if (failure?.kind !== 'invalid-key') {
    timer = window.setTimeout(() => void refreshPrice(), Math.min(delay, 2_147_483_647));
  }
  // Publish prices immediately. Wave data is independent of this watchlist.
  void publish();
  if (!failure && snapshot && !snapshot.marketActivity) await refreshWave(source);
}

function onWaveExpired() {
  if (pageClosed || failure || !snapshot?.marketActivity) return;
  snapshot = { ...snapshot, marketActivity: undefined };
  void publish();
  // An in-flight quote will start the wave after publishing the new prices.
  if (!priceRequest) void refreshWave(feed);
}

async function refreshWave(source: typeof feed) {
  const version = requestVersion;
  const marketActivity = await source.fetchWave();
  if (!marketActivity || pageClosed || source !== feed || version !== requestVersion || !snapshot || failure) return;
  snapshot = { ...snapshot, marketActivity };
  await publish();
}

async function connect() {
  if (!hasEvenHostBridge(window)) {
    await refreshPrice();
    return;
  }
  // Let Even restore an existing list and key before making the first public request.
  // A slow or unavailable bridge must not stall the phone.
  startupTimer = window.setTimeout(() => {
    if (requestedCoins === undefined) void refreshPrice();
  }, 1500);
  pendingEdits = [];
  try {
    const bridge = await connectEvenBridge();
    if (pageClosed) return;
    evenBridge = bridge;
    display = createDisplay(evenBridge, (message) => {
      if (displayNotice === message) return;
      displayNotice = message;
      render();
    });
    bindEvenHubEvents(evenBridge);
    await restoreSettings();
  } catch {
    notice = 'Could not connect to G2.';
    window.clearTimeout(startupTimer);
    if (requestedCoins === undefined) await refreshPrice();
    else render();
  }
}

function bindEvenHubEvents(bridge: Bridge): void {
  if (unsubscribeEvenHubEvents) {
    return;
  }

  unsubscribeEvenHubEvents = bridge.onEvenHubEvent((event) => {
    switch (event.sysEvent?.eventType) {
      case OsEventTypeList.FOREGROUND_EXIT_EVENT:
        display?.setActive(false);
        return;
      case OsEventTypeList.FOREGROUND_ENTER_EVENT:
        display?.setActive(true);
        return;
      case OsEventTypeList.ABNORMAL_EXIT_EVENT:
      case OsEventTypeList.SYSTEM_EXIT_EVENT:
        display?.dispose();
        return;
    }
    if (isDoubleTapEvent(event)) {
      void shutDownGlassesPage();
      return;
    }

    const pageDirection = scrollPageDirectionFromEvent(event);

    if (!pageDirection) {
      return;
    }

    if (getWatchlistPageCount(watchlist) > 1) showPage(getNextWatchlistPageIndex(page, watchlist, pageDirection));
  });
}

function isDoubleTapEvent(event: EvenHubEvent): boolean {
  return [event.textEvent?.eventType, event.listEvent?.eventType, event.sysEvent?.eventType].includes(
    OsEventTypeList.DOUBLE_CLICK_EVENT,
  );
}

function scrollPageDirectionFromEvent(event: EvenHubEvent): WatchlistPageDirection | null {
  const eventTypes = [event.textEvent?.eventType, event.listEvent?.eventType, event.sysEvent?.eventType];

  if (eventTypes.includes(OsEventTypeList.SCROLL_BOTTOM_EVENT)) {
    return 'next';
  }

  if (eventTypes.includes(OsEventTypeList.SCROLL_TOP_EVENT)) {
    return 'previous';
  }

  return null;
}

async function shutDownGlassesPage(): Promise<void> {
  if (!evenBridge || glassesPageShuttingDown) {
    return;
  }

  glassesPageShuttingDown = true;

  try {
    const shutDown = await evenBridge.shutDownPageContainer(1);

    if (shutDown) return;

    notice = 'Glasses HUD exit was not accepted.';
  } catch {
    notice = 'Glasses HUD exit failed.';
  } finally {
    render();
    glassesPageShuttingDown = false;
  }
}

render();
void connect();
window.addEventListener('pagehide', (event) => {
  if (!event.persisted) {
    pageClosed = true;
    window.clearTimeout(timer);
    window.clearTimeout(expiryTimer);
    window.clearTimeout(startupTimer);
    priceRequest?.abort();
    feed.dispose();
    display?.dispose();
    unsubscribeEvenHubEvents?.();
  }
});

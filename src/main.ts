import './styles.css';
import { mountPhone } from './phone/Phone';
import { OsEventTypeList, type EvenHubEvent } from '@evenrealities/even_hub_sdk';
import {
  buildEmptyWatchlistState,
  buildErrorState,
  buildLoadingState,
  buildMissingKeyState,
  buildSnapshotState,
  PRICE_REFRESH_MINUTES,
  type CryptoAppState,
} from './app';
import { connectEvenBridge, hasEvenHostBridge } from './even/bridge';
import { createDisplay } from './even/marketPage';
import { presentQuotes } from './formatters/quotes';
import { formatLocalTime, type HudText } from './formatters/priceFormatter';
import { CoinGeckoMarketActivitySource } from './market/coinGeckoMarketActivitySource';
import { CoinGeckoCoinCatalogSource } from './prices/coinCatalogSource';
import { CoinGeckoPriceSource } from './prices/coingeckoPriceSource';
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
  getWatchlistPage,
  getWatchlistPageCount,
  normalizeWatchlistPageIndex,
  type WatchlistPageDirection,
} from './settings/watchlistPaging';

const REFRESH_INTERVAL_MS = PRICE_REFRESH_MINUTES * 60 * 1000;

const root = document.querySelector<HTMLElement>('#app');

if (!root) {
  throw new Error('App root not found');
}

const keyStore = createBrowserApiKeyStore();
const watchlistStore = createBrowserWatchlistStore();
const coinCatalogStore = createBrowserCoinCatalogStore();
const renderPhone = mountPhone(root);
let watchlist = watchlistStore.load();
let catalog = coinCatalogStore.loadAny() ?? DEFAULT_WATCHLIST;
let page = 0;
let snapshot: CryptoWatchlistSnapshot | null = null;
let priceError = '';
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
let currentHudText: HudText = buildMissingKeyState().hudText;

function currentState(): CryptoAppState {
  if (!keyStore.load()) return buildMissingKeyState();
  if (!watchlist.length) return buildEmptyWatchlistState();
  const coins = getWatchlistPage(watchlist, page);
  const context = { currentPage: page, totalPages: getWatchlistPageCount(watchlist) };
  if (priceError) {
    return buildErrorState(priceError, {
      timestamp: '',
      rows: ['PRICE ERROR', 'OPEN PHONE', '', ''],
      activityGauge: '',
    });
  }
  if (!snapshot) return buildLoadingState(coins, context);
  const assets = snapshot.assets;
  const visible = coins.flatMap((coin) => assets.find((asset) => coin.id === asset.coin.id) ?? []);
  return buildSnapshotState({ ...snapshot, assets: visible }, context, coins);
}

function render() {
  const state = currentState();
  currentHudText = state.hudText;
  renderPhone({
    watchlist,
    catalog,
    snapshot,
    page,
    hasKey: !!keyStore.load(),
    message: state.message,
    notice: [notice, displayNotice].filter(Boolean).join(' '),
    failed: !!priceError,
    onChange: changeWatchlist,
    onKey: changeKey,
    onPage: showPage,
    onRefresh: () => void restoreSettings(true),
  });
}

function publish() {
  render();
  return syncGlasses(currentHudText);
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

function changeKey(key: string) {
  keyVersion++;
  if (key) keyStore.save(key);
  else keyStore.clear();
  if (evenBridge) persistKey(evenBridge, key);
  void loadCatalog();
  void refreshPrice(true);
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

async function restoreWatchlist(bridge: Bridge, manual: boolean): Promise<boolean> {
  const version = watchlistVersion;
  try {
    await storageWrites;
    const remote = await loadWatchlistFromBridgeStorage(bridge);
    // After the first read, a newer local edit already has its own queued write.
    if (!pendingEdits && version !== watchlistVersion) return false;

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
    return changed;
  } catch {
    notice = 'Could not read the Even watchlist. Refresh to retry.';
    return false;
  }
}

async function restoreKey(bridge: Bridge): Promise<boolean> {
  // A local edit before connection takes precedence, including an explicit clear.
  if (keyVersion > 0) {
    persistKey(bridge, keyStore.load());
    return false;
  }
  try {
    const remote = await loadApiKeyFromBridgeStorage(bridge);
    if (keyVersion > 0) return false;
    const local = keyStore.load();
    if (remote && remote !== local) {
      keyStore.save(remote);
      void loadCatalog();
      return true;
    }
    if (local && !remote) persistKey(bridge, local);
  } catch {
    notice = 'Could not read the API key from Even storage.';
  }
  return false;
}

async function restoreSettings(manual = false) {
  if (restoring) return;
  const bridge = evenBridge;
  if (!bridge) {
    notice = 'Open in the Even app to sync your watchlist.';
    if (priceError) await refreshPrice(true);
    else render();
    return;
  }
  restoring = true;
  let changed: boolean;
  try {
    const [listChanged, keyChanged] = await Promise.all([
      restoreWatchlist(bridge, manual),
      manual ? false : restoreKey(bridge),
    ]);
    changed = listChanged || keyChanged;
  } finally {
    restoring = false;
  }
  if (pageClosed) return;
  if (changed || (manual && priceError)) await refreshPrice(manual);
  else await publish();
}

async function loadCatalog() {
  const apiKey = keyStore.load();
  const cached = coinCatalogStore.loadFresh(new Date());
  if (!apiKey || cached) return;
  const version = keyVersion;
  try {
    const fetched = await new CoinGeckoCoinCatalogSource({ apiKey }).getCoins();
    if (version !== keyVersion || apiKey !== keyStore.load()) return;
    catalog = fetched;
    coinCatalogStore.save(fetched, new Date());
  } catch {
    if (version !== keyVersion || apiKey !== keyStore.load()) return;
    notice = 'Using the locally available coin list.';
  }
  render();
}

async function refreshPrice(syncLoading = false) {
  const version = ++requestVersion;
  const apiKey = keyStore.load();
  priceError = '';
  if (syncLoading || !apiKey || !watchlist.length) snapshot = null;
  render();
  if (!apiKey || !watchlist.length) {
    await syncGlasses(currentHudText);
    return;
  }
  // A list restored from Even storage can arrive before the first G2 page exists.
  // Start the price request without waiting for the image transfers.
  if (syncLoading || (!snapshot && typeof evenBridge?.updateImageRawData === 'function')) {
    void syncGlasses(currentHudText);
  }
  try {
    const [prices, marketActivity] = await Promise.all([
      new CoinGeckoPriceSource({ apiKey }).getPrices(watchlist),
      new CoinGeckoMarketActivitySource({ apiKey }).getLatest().catch(() => undefined),
    ]);
    if (version !== requestVersion) return;
    snapshot = { ...prices, marketActivity };
  } catch (error) {
    if (version !== requestVersion) return;
    snapshot = null;
    priceError = error instanceof Error ? error.message : 'Price update failed';
  }
  await publish();
}

async function connect() {
  if (!hasEvenHostBridge(window)) return;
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
    render();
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

async function syncGlasses(hudText: HudText): Promise<void> {
  if (!display) return;
  const coins = getWatchlistPage(watchlist, page);
  if (!keyStore.load() || !coins.length || priceError) {
    await display.show(hudText);
    return;
  }
  const time = snapshot ? formatLocalTime(snapshot.updatedAt) : '--:--';
  await display.show(hudText, {
    quotes: presentQuotes(coins, snapshot?.assets ?? []),
    loading: !snapshot,
    score: snapshot?.marketActivity?.score,
    label: time + '   ' + (page + 1) + '/' + getWatchlistPageCount(watchlist),
  });
}

void connect();
void loadCatalog();
void refreshPrice();
const timer = window.setInterval(() => {
  if (keyStore.load()) void refreshPrice();
}, REFRESH_INTERVAL_MS);
window.addEventListener('pagehide', (event) => {
  if (!event.persisted) {
    pageClosed = true;
    window.clearInterval(timer);
    display?.dispose();
    unsubscribeEvenHubEvents?.();
  }
});

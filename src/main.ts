import './styles.css';
import { mountPhone } from './phone/Phone';
import { OsEventTypeList, type EvenHubEvent } from '@evenrealities/even_hub_sdk';
import {
  buildEmptyWatchlistState,
  buildErrorState,
  buildLoadingState,
  buildMissingKeyState,
  buildSnapshotState,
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
  type WatchlistCoin,
} from './settings/watchlistStore';
import {
  getNextWatchlistPageIndex,
  getWatchlistPage,
  getWatchlistPageCount,
  normalizeWatchlistPageIndex,
  type WatchlistPageDirection,
} from './settings/watchlistPaging';

const REFRESH_INTERVAL_MS = 5 * 60 * 1000;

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
let requestVersion = 0;
let watchlistVersion = 0;
let keyVersion = 0;
let storageWrites = Promise.resolve();

let evenBridge: Awaited<ReturnType<typeof connectEvenBridge>> | null = null;
let unsubscribeEvenHubEvents: (() => void) | null = null;
let display: ReturnType<typeof createDisplay> | undefined;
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
    notice,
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

function changeKey(key: string) {
  keyVersion++;
  if (key) keyStore.save(key);
  else keyStore.clear();
  const bridge = evenBridge;
  if (bridge)
    writeStorage(() => (key ? saveApiKeyToBridgeStorage(bridge, key) : clearApiKeyFromBridgeStorage(bridge)));
  void loadCatalog();
  void refreshPrice(true);
}

function changeWatchlist(next: WatchlistCoin[]) {
  const membershipChanged = next.length !== watchlist.length;
  watchlistVersion++;
  watchlistStore.save(next);
  watchlist = next;
  page = normalizeWatchlistPageIndex(page, watchlist);
  const bridge = evenBridge;
  if (bridge) writeStorage(() => saveWatchlistToBridgeStorage(bridge, next));
  if (membershipChanged) void refreshPrice(true);
  else void publish();
}

async function restoreSettings(manual = false) {
  const bridge = evenBridge;
  if (!bridge) {
    notice = 'Open in the Even app to sync your watchlist.';
    render();
    return;
  }
  const version = watchlistVersion;
  const keyAtStart = keyVersion;
  let changed = false;
  try {
    await storageWrites;
    const remote = await loadWatchlistFromBridgeStorage(bridge);
    if (version === watchlistVersion && (manual || version === 0)) {
      if (remote) {
        changed = JSON.stringify(watchlist) !== JSON.stringify(remote);
        watchlist = remote;
        watchlistStore.save(remote);
        page = normalizeWatchlistPageIndex(page, watchlist);
        if (manual) notice = 'Watchlist synced.';
      } else if (manual) {
        notice = 'No saved watchlist found in Even storage.';
      } else {
        const local = watchlist;
        writeStorage(() => saveWatchlistToBridgeStorage(bridge, local));
      }
    } else if (!manual && version > 0) {
      const local = watchlist;
      writeStorage(() => saveWatchlistToBridgeStorage(bridge, local));
    }
    if (!manual) {
      const remoteKey = await loadApiKeyFromBridgeStorage(bridge);
      const localKey = keyStore.load();
      if (keyAtStart === keyVersion && keyVersion === 0 && remoteKey && remoteKey !== localKey) {
        keyStore.save(remoteKey);
        changed = true;
        void loadCatalog();
      } else if (keyAtStart === keyVersion && localKey && localKey !== remoteKey) {
        writeStorage(() => saveApiKeyToBridgeStorage(bridge, localKey));
      }
    }
  } catch {
    notice = 'Could not read Even storage.';
  }
  if (changed) await refreshPrice(manual);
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
  if (syncLoading) await syncGlasses(currentHudText);
  if (version !== requestVersion) return;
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
  try {
    evenBridge = await connectEvenBridge();
    display = createDisplay(evenBridge, (message) => {
      notice = message;
      render();
    });
    bindEvenHubEvents(evenBridge);
    await restoreSettings();
  } catch {
    notice = 'Could not connect to G2.';
    render();
  }
}

function bindEvenHubEvents(bridge: Awaited<ReturnType<typeof connectEvenBridge>>): void {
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
  if (!snapshot || !keyStore.load() || !coins.length) {
    await display.show(hudText);
    return;
  }
  await display.show(hudText, {
    quotes: presentQuotes(coins, snapshot.assets),
    score: snapshot.marketActivity?.score,
    label: formatLocalTime(snapshot.updatedAt) + '   ' + (page + 1) + '/' + getWatchlistPageCount(watchlist),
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
    window.clearInterval(timer);
    display?.dispose();
    unsubscribeEvenHubEvents?.();
  }
});

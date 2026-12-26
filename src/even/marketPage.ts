import {
  CreateStartUpPageContainer,
  DeviceConnectType,
  ImageContainerProperty,
  ImageRawDataUpdate,
  ImageRawDataUpdateResult,
  RebuildPageContainer,
  TextContainerProperty,
  type EvenAppBridge,
} from '@evenrealities/even_hub_sdk';
import type { HudText } from '../formatters/priceFormatter';
import { buildCryptoHudPage, updateCryptoHudPage } from './cryptoPage';
import { createPainter, regions, type MarketFrame, type Region } from './marketImages';

export type { MarketFrame } from './marketImages';

// The local simulator has no Bluetooth hop. Keep the SDK's 100 ms cadence on devices.
const DEVICE_FRAME_MS = 100;
const SIMULATOR_FRAME_MS = 1000 / 30;
const RETRY_DELAY_MS = 1000;

class TransferFailed extends Error {}

export function buildMarketPage() {
  return new CreateStartUpPageContainer({
    containerTotalNum: 5,
    textObject: [
      new TextContainerProperty({
        containerID: 5,
        containerName: 'input',
        xPosition: 0,
        yPosition: 0,
        width: 576,
        height: 32,
        borderWidth: 0,
        paddingLength: 0,
        content: '',
        isEventCapture: 1,
      }),
    ],
    imageObject: Object.entries(regions).map(
      ([containerName, region]) => new ImageContainerProperty({ ...region, containerName }),
    ),
  });
}

type Draw = (region: Region, frame: MarketFrame, ms: number) => Uint8Array | number[];
type Layout = 'text' | 'market';

export function createDisplay(
  bridge: EvenAppBridge,
  setNotice: (message: string) => void,
  draw: Draw = createPainter(),
) {
  const frameInterval = import.meta.env.MODE === 'simulator' ? SIMULATOR_FRAME_MS : DEVICE_FRAME_MS;
  let layout: Layout | null = null;
  let active = true;
  let connected = true;
  let started = false;
  let disposed = false;
  let imagesEnabled = typeof bridge.updateImageRawData === 'function';
  let timer: ReturnType<typeof setTimeout> | undefined;
  let revision = 0;
  let queue = Promise.resolve();
  let latest: { text: HudText; frame?: MarketFrame } | undefined;
  let previous: MarketFrame | undefined;
  const start = performance.now();

  async function ensureLayout(
    target: Layout,
    build: () => CreateStartUpPageContainer,
    current: () => boolean,
  ) {
    if (layout === target) return;
    const page = build();
    // The startup call is single-use, even if its result arrives after a lifecycle change.
    layout = null;
    previous = undefined;
    if (!started) {
      started = true;
      const result = await bridge.createStartUpPageContainer(page);
      if (!current()) return;
      if (result === 0) {
        layout = target;
        return;
      }
    }
    const rebuilt = await bridge.rebuildPageContainer(new RebuildPageContainer(page.toJson()));
    if (!current()) return;
    if (!rebuilt) throw new Error('Could not build G2 page');
    layout = target;
  }

  async function send(region: Region, frame: MarketFrame) {
    const data = new ImageRawDataUpdate({
      containerID: regions[region].containerID,
      containerName: region,
      imageData: draw(region, frame, performance.now() - start),
    });
    const result = await bridge.updateImageRawData(data).catch(() => ImageRawDataUpdateResult.sendFailed);
    if (ImageRawDataUpdateResult.isSendFailed(result)) throw new TransferFailed();
    if (!ImageRawDataUpdateResult.isSuccess(result)) throw new Error('G2 image rejected');
  }

  // One queue owns native writes. A new page supersedes queued pages and wave frames.
  function schedule(kind: 'page' | 'wave' | 'retry' = 'page'): Promise<void> {
    const animation = kind === 'wave';
    clearTimeout(timer);
    const job = ++revision;
    const current = () => job === revision && active && connected && !disposed;
    queue = queue
      .then(async () => {
        if (!current() || !latest) return;
        const { text, frame } = latest;
        if (frame && imagesEnabled) {
          try {
            await ensureLayout('market', buildMarketPage, current);
            if (!current()) return;
            const frameStart = performance.now();
            if (animation) {
              await send('wave', frame);
            } else {
              const prior = previous;
              // An interrupted page can leave a partially written framebuffer.
              previous = undefined;
              if (JSON.stringify(prior?.quotes[0]) !== JSON.stringify(frame.quotes[0])) {
                await send('primary', frame);
              }
              if (!current()) return;
              if (JSON.stringify(prior?.quotes.slice(1)) !== JSON.stringify(frame.quotes.slice(1))) {
                await send('secondary', frame);
              }
              if (!current()) return;
              if (!prior || prior.score !== frame.score || prior.loading !== frame.loading) {
                await send('wave', frame);
              }
              if (!current()) return;
              if (prior?.label !== frame.label) await send('timestamp', frame);
              if (!current()) return;
              previous = frame;
              setNotice('');
            }
            if (current() && frame.score !== undefined) {
              // Count drawing and transfer time toward the interval. Never queue catch-up frames.
              const elapsed = animation ? performance.now() - frameStart : 0;
              timer = setTimeout(() => {
                void schedule('wave');
              }, Math.max(0, Math.ceil(frameInterval - elapsed)));
            }
            return;
          } catch (error) {
            if (!current()) return;
            // A transport failure can recover. Invalid image data needs a new session or layout.
            if (error instanceof TransferFailed) {
              if (kind !== 'retry') timer = setTimeout(() => void schedule('retry'), RETRY_DELAY_MS);
            } else {
              imagesEnabled = false;
            }
            setNotice('Image updates unavailable. Showing text on G2.');
          }
        }
        await ensureLayout('text', () => buildCryptoHudPage(text), current);
        if (!current()) return;
        const results = await updateCryptoHudPage(bridge, text);
        if (!current()) return;
        if (results.some((ok) => !ok)) throw new Error('G2 text update failed');
        if (!frame) setNotice('');
      })
      .catch(() => {
        if (!current()) return;
        layout = null;
        setNotice('Could not update G2. Reopen the app to reconnect.');
      });
    return queue;
  }

  function resetPage() {
    layout = null;
    previous = undefined;
    imagesEnabled = typeof bridge.updateImageRawData === 'function';
    void schedule();
  }

  const unsubscribe = bridge.onDeviceStatusChanged?.(({ connectType }) => {
    if (disposed) return;
    if (connectType === DeviceConnectType.Connected) {
      if (connected) return;
      connected = true;
      resetPage();
    } else if (
      connectType === DeviceConnectType.Disconnected ||
      connectType === DeviceConnectType.ConnectionFailed
    ) {
      connected = false;
      void schedule();
    }
  });

  return {
    show(text: HudText, frame?: MarketFrame) {
      latest = { text, frame };
      return schedule();
    },
    setActive(value: boolean) {
      if (disposed || active === value) return;
      active = value;
      if (active) resetPage();
      else void schedule();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(timer);
      revision++;
      unsubscribe?.();
    },
  };
}

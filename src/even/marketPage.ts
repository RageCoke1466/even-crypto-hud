import {
  CreateStartUpPageContainer,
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
  warn: (message: string) => void,
  draw: Draw = createPainter(),
) {
  const frameInterval = import.meta.env.MODE === 'simulator' ? SIMULATOR_FRAME_MS : DEVICE_FRAME_MS;
  let layout: Layout | null = null;
  let active = true;
  let needsRebuild = false;
  let disposed = false;
  let imagesEnabled = typeof bridge.updateImageRawData === 'function';
  let timer: ReturnType<typeof setTimeout> | undefined;
  let revision = 0;
  let queue = Promise.resolve();
  let latest: { text: HudText; frame?: MarketFrame } | undefined;
  let previous: MarketFrame | undefined;
  const start = performance.now();

  async function ensureLayout(target: Layout, build: () => CreateStartUpPageContainer) {
    if (layout === target && !needsRebuild) return;
    const page = build();
    previous = undefined;
    let created = false;
    if (!layout) created = (await bridge.createStartUpPageContainer(page)) === 0;
    if (!created && !(await bridge.rebuildPageContainer(new RebuildPageContainer(page.toJson())))) {
      throw new Error('Could not build G2 page');
    }
    layout = target;
    needsRebuild = false;
  }

  async function send(region: Region, frame: MarketFrame) {
    const result = await bridge.updateImageRawData(
      new ImageRawDataUpdate({
        containerID: regions[region].containerID,
        containerName: region,
        imageData: draw(region, frame, performance.now() - start),
      }),
    );
    if (!ImageRawDataUpdateResult.isSuccess(result)) throw new Error('G2 image rejected');
  }

  // One queue owns native writes. A new page supersedes queued pages and wave frames.
  function schedule(animation = false): Promise<void> {
    clearTimeout(timer);
    const job = ++revision;
    const current = () => job === revision && active && !disposed;
    queue = queue
      .then(async () => {
        if (!current() || !latest) return;
        const { text, frame } = latest;
        if (frame && imagesEnabled) {
          try {
            await ensureLayout('market', buildMarketPage);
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
              if (!prior || prior.score !== frame.score) await send('wave', frame);
              if (!current()) return;
              if (prior?.label !== frame.label) await send('timestamp', frame);
              previous = frame;
            }
            if (current() && frame.score !== undefined) {
              // Count drawing and transfer time toward the interval. Never queue catch-up frames.
              const elapsed = animation ? performance.now() - frameStart : 0;
              timer = setTimeout(() => {
                void schedule(true);
              }, Math.max(0, Math.ceil(frameInterval - elapsed)));
            }
            return;
          } catch {
            if (!current()) return;
            imagesEnabled = false;
            warn('Image updates unavailable. Showing text on G2.');
          }
        }
        await ensureLayout('text', () => buildCryptoHudPage(text));
        if (!current()) return;
        const results = await updateCryptoHudPage(bridge, text);
        if (results.some((ok) => !ok)) throw new Error('G2 text update failed');
      })
      .catch(() => {
        if (!current()) return;
        layout = null;
        warn('Could not update G2. Reopen the app to reconnect.');
      });
    return queue;
  }

  return {
    show(text: HudText, frame?: MarketFrame) {
      latest = { text, frame };
      return schedule();
    },
    setActive(value: boolean) {
      if (disposed || active === value) return;
      active = value;
      if (value) {
        needsRebuild = true;
        previous = undefined;
        imagesEnabled = typeof bridge.updateImageRawData === 'function';
      }
      void schedule();
    },
    dispose() {
      disposed = true;
      clearTimeout(timer);
      revision++;
    },
  };
}

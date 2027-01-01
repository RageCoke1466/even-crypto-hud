import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DeviceConnectType,
  DeviceStatus,
  ImageRawDataUpdateResult,
  type EvenAppBridge,
} from '@evenrealities/even_hub_sdk';
import type { MarketFrame } from '../app';
import { buildMarketPage, createDisplay } from './marketPage';

const frame: MarketFrame = {
  status: 'ready', page: 0, pages: 2,
  quotes: [
    { symbol: 'SOL', price: '$172.40', change: '+4.8%' },
    { symbol: 'BTC', price: '$67,412.30', change: '+2.4%' },
  ],
  score: 73,
  timestamp: '14:32',
};
const prompt: MarketFrame = { status: 'invalid-key', quotes: [], page: 0, pages: 1 };

function setup(withImages = true) {
  vi.useFakeTimers();
  const setNotice = vi.fn();
  const unsubscribe = vi.fn();
  let onStatus: ((device: DeviceStatus) => void) | undefined;
  const status = (connectType: DeviceConnectType) => onStatus?.(new DeviceStatus({ sn: 'g2', connectType }));
  const bridge = {
    onDeviceStatusChanged(callback: (device: DeviceStatus) => void) {
      onStatus = callback;
      return unsubscribe;
    },
    createStartUpPageContainer: vi.fn(async () => 0),
    rebuildPageContainer: vi.fn(async () => true),
    textContainerUpgrade: vi.fn(async (_update: unknown) => true),
    updateImageRawData: vi.fn(async (_image: { containerName: string }) => ImageRawDataUpdateResult.success),
  };
  const draw = vi.fn((_region: string, _frame: MarketFrame, _ms: number) => [137, 80, 78, 71]);
  const display = createDisplay(
    (withImages ? bridge : { ...bridge, updateImageRawData: undefined }) as unknown as EvenAppBridge, setNotice, draw,
  );
  return { display, bridge, draw, status, unsubscribe, setNotice };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('G2 market display', () => {
  it('allocates non-overlapping primary, secondary and wave regions and one input target', () => {
    const page = buildMarketPage();
    expect(page.containerTotalNum).toBe(5);
    const images = page.imageObject!;
    expect(images.map((i) => i.containerName)).toEqual(['primary', 'secondary', 'wave', 'timestamp']);
    expect(page.textObject?.filter((t) => t.isEventCapture)).toMatchObject([{ content: '' }]);
    expect(images[0].xPosition! + images[0].width!).toBeLessThanOrEqual(images[1].xPosition!);
    expect(images[1].yPosition! + images[1].height!).toBeLessThanOrEqual(images[2].yPosition!);
    for (const image of images) {
      expect(image.width!).toBeLessThanOrEqual(288);
      expect(image.height!).toBeLessThanOrEqual(144);
      expect(image.xPosition! + image.width!).toBeLessThanOrEqual(576);
      expect(image.yPosition! + image.height!).toBeLessThanOrEqual(288);
    }
  });

  it.each([
    ['simulator', 30],
    ['production', 10],
  ])('paces wave frames in %s from draw start, including bridge latency', async (mode, fps) => {
    vi.stubEnv('MODE', mode);
    const { display, bridge, draw } = setup();
    await display.show(frame);
    draw.mockClear();
    bridge.updateImageRawData.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 15));
      return ImageRawDataUpdateResult.success;
    });
    await vi.advanceTimersByTimeAsync(1000);
    const calls = draw.mock.calls;
    expect(calls.length).toBeGreaterThanOrEqual(fps - 1);
    expect(calls.length).toBeLessThanOrEqual(fps);
    expect(calls.every(([name]) => name === 'wave')).toBe(true);
    expect(calls.at(-1)![2]).toBeGreaterThanOrEqual(1000 - 1000 / fps);
    display.dispose();
    await vi.advanceTimersByTimeAsync(50);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps one wave in flight and gives a page turn priority over delayed frames', async () => {
    vi.stubEnv('MODE', 'simulator');
    const { display, bridge } = setup();
    await display.show(frame);
    bridge.updateImageRawData.mockClear();
    bridge.updateImageRawData.mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve, 250));
      return ImageRawDataUpdateResult.success;
    });
    await vi.advanceTimersByTimeAsync(80);
    expect(bridge.updateImageRawData).toHaveBeenCalledTimes(1);
    const pageTurn = display.show({ ...frame, page: 1, quotes: frame.quotes.slice(0, 1) });
    await vi.advanceTimersByTimeAsync(190);
    expect(bridge.updateImageRawData).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(25);
    await pageTurn;
    expect(bridge.updateImageRawData.mock.calls.map(([image]) => image.containerName)).toEqual([
      'wave', 'secondary', 'timestamp',
    ]);
    display.dispose();
  });

  it('only redraws the side panel when paging and stops animation outside the foreground', async () => {
    const { display, bridge } = setup();
    await display.show(frame);
    const names = () => bridge.updateImageRawData.mock.calls.map(([image]) => image.containerName);
    expect(names()).toEqual(['primary', 'secondary', 'wave', 'timestamp']);
    bridge.updateImageRawData.mockClear();
    await display.show({ ...frame, page: 1, quotes: frame.quotes.slice(0, 1) });
    expect(names()).toEqual(['secondary', 'timestamp']);
    expect(bridge.rebuildPageContainer).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(500);
    expect(names().slice(2)).toEqual(Array(5).fill('wave'));
    display.setActive(false);
    const count = names().length;
    await vi.advanceTimersByTimeAsync(1500);
    expect(names()).toHaveLength(count);
    display.setActive(true);
    await vi.advanceTimersByTimeAsync(350);
    expect(names().length).toBeGreaterThan(count);
    display.dispose();
  });

  it('serializes images, coalesces pages and clears the previous wave when activity is missing', async () => {
    const { display, bridge, draw } = setup();
    let resolve!: (value: ImageRawDataUpdateResult) => void;
    const gate = new Promise<ImageRawDataUpdateResult>((accept) => {
      resolve = accept;
    });
    bridge.updateImageRawData.mockImplementationOnce(() => gate);
    const first = display.show(frame);
    await vi.advanceTimersByTimeAsync(800);
    const second = display.show({ ...frame, timestamp: 'old' });
    const last = display.show({ ...frame, score: undefined, timestamp: 'latest' });
    expect(bridge.updateImageRawData).toHaveBeenCalledTimes(1);
    resolve(ImageRawDataUpdateResult.success);
    await Promise.all([first, second, last]);
    expect(draw).toHaveBeenCalledWith(
      'timestamp',
      expect.objectContaining({ timestamp: 'latest' }),
      expect.any(Number),
    );
    expect(draw).toHaveBeenCalledWith('wave', expect.objectContaining({ score: undefined }), expect.any(Number));
    const count = bridge.updateImageRawData.mock.calls.length;
    await vi.advanceTimersByTimeAsync(1000);
    expect(bridge.updateImageRawData).toHaveBeenCalledTimes(count);
    display.dispose();
  });

  it('recovers the full image page and animation after a transient wave send fails', async () => {
    const { display, bridge, setNotice } = setup();
    await display.show(frame);
    bridge.updateImageRawData.mockClear();
    bridge.updateImageRawData.mockResolvedValueOnce(ImageRawDataUpdateResult.sendFailed);
    await vi.advanceTimersByTimeAsync(100);
    expect(bridge.textContainerUpgrade).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1100);
    expect(bridge.updateImageRawData.mock.calls.map(([image]) => image.containerName)).toEqual([
      'wave', 'primary', 'secondary', 'wave', 'timestamp', 'wave',
    ]);
    expect(setNotice).toHaveBeenLastCalledWith('');
    display.dispose();
  });

  it('bounds retries after a rejected transfer and retries on the next page change', async () => {
    const { display, bridge, draw } = setup();
    bridge.updateImageRawData.mockRejectedValue(new Error('offline'));
    await display.show(frame);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(bridge.updateImageRawData).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
    bridge.updateImageRawData.mockResolvedValue(ImageRawDataUpdateResult.success);
    await display.show({ ...frame, timestamp: 'page 2' });
    expect(draw).toHaveBeenCalledWith('timestamp', expect.objectContaining({ timestamp: 'page 2' }), expect.any(Number));
    display.dispose();
  });

  it('cancels retries while offline and rebuilds the latest page once on reconnect', async () => {
    const { display, bridge, draw, status, unsubscribe } = setup();
    bridge.updateImageRawData.mockResolvedValueOnce(ImageRawDataUpdateResult.sendFailed);
    await display.show(frame);
    status(DeviceConnectType.Disconnected);
    bridge.rebuildPageContainer.mockClear();
    bridge.textContainerUpgrade.mockClear();
    await display.show({ ...frame, timestamp: 'new' });
    await vi.advanceTimersByTimeAsync(5000);
    expect(bridge.updateImageRawData).toHaveBeenCalledTimes(1);
    expect(bridge.textContainerUpgrade).not.toHaveBeenCalled();
    expect(bridge.rebuildPageContainer).not.toHaveBeenCalled();
    status(DeviceConnectType.Connected);
    await vi.advanceTimersByTimeAsync(1);
    status(DeviceConnectType.Connected);
    await vi.advanceTimersByTimeAsync(1);
    expect(bridge.rebuildPageContainer).toHaveBeenCalledTimes(1);
    expect(draw).toHaveBeenCalledWith('timestamp', expect.objectContaining({ timestamp: 'new' }), expect.any(Number));
    display.dispose();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('uses the page being created when a newer frame arrives during startup', async () => {
    const { display, bridge, draw } = setup();
    let finish!: (result: number) => void;
    bridge.createStartUpPageContainer.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const first = display.show(prompt);
    await vi.advanceTimersByTimeAsync(1);
    const latest = display.show(frame);
    finish(0);
    await Promise.all([first, latest]);
    expect(bridge.createStartUpPageContainer).toHaveBeenCalledTimes(1);
    expect(bridge.rebuildPageContainer).not.toHaveBeenCalled();
    expect(draw.mock.calls.map(([, rendered]) => rendered)).toEqual([frame, frame, frame, frame]);
    display.dispose();
  });

  it('reuses the current prompt without extra transfers when only the page selection changes', async () => {
    const { display, bridge } = setup();
    await display.show(prompt);
    await display.show({ ...prompt, page: 1, pages: 2 });
    expect(bridge.updateImageRawData).toHaveBeenCalledTimes(4);
    expect(vi.getTimerCount()).toBe(0);
    display.dispose();
  });

  it('clears precisely the previous text when a shorter prompt replaces four quotes', async () => {
    const { display, bridge } = setup(false);
    await display.show({ ...frame, quotes: [...frame.quotes, ...frame.quotes] });
    await display.show(prompt);
    const [first, second] = bridge.textContainerUpgrade.mock.calls.map(([update]) => (update as { content: string }).content);
    expect(first).toBe(first.trimEnd());
    expect(second).toHaveLength(first.length);
    expect(second).not.toContain('BTC');
    expect(second).toContain('CoinGecko');
    expect(bridge.rebuildPageContainer).not.toHaveBeenCalled();
    display.dispose();
  });

  it('does not rebuild a rejected startup after disposal', async () => {
    const { display, bridge } = setup();
    let finish!: (result: number) => void;
    bridge.createStartUpPageContainer.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const first = display.show(frame);
    await vi.advanceTimersByTimeAsync(1);
    display.dispose();
    finish(1);
    await first;
    expect(bridge.rebuildPageContainer).not.toHaveBeenCalled();
    expect(bridge.updateImageRawData).not.toHaveBeenCalled();
  });

  it('does not let an old startup consume a foreground rebuild', async () => {
    const { display, bridge } = setup();
    let finish!: (result: number) => void;
    bridge.createStartUpPageContainer.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const first = display.show(frame);
    await vi.advanceTimersByTimeAsync(1);
    display.setActive(false);
    display.setActive(true);
    finish(0);
    await first;
    await vi.advanceTimersByTimeAsync(1);
    expect(bridge.createStartUpPageContainer).toHaveBeenCalledTimes(1);
    expect(bridge.rebuildPageContainer).toHaveBeenCalledTimes(1);
    expect(bridge.updateImageRawData).toHaveBeenCalledTimes(4);
    display.dispose();
  });

  it('rebuilds on a second foreground entry even if the previous rebuild was pending', async () => {
    const { display, bridge } = setup();
    await display.show(frame);
    let finish!: (result: boolean) => void;
    bridge.rebuildPageContainer.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    display.setActive(false);
    display.setActive(true);
    await vi.advanceTimersByTimeAsync(1);
    display.setActive(false);
    display.setActive(true);
    finish(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(bridge.rebuildPageContainer).toHaveBeenCalledTimes(2);
    expect(bridge.updateImageRawData).toHaveBeenCalledTimes(8);
    display.dispose();
  });

  it('clears all old regions and stops animation when switching to a prompt', async () => {
    const { display, bridge, draw } = setup();
    await display.show(frame);
    for (const status of ['invalid-key', 'empty', 'error', 'rate-limited'] as const) {
      draw.mockClear();
      await display.show({ ...prompt, status });
      await vi.advanceTimersByTimeAsync(1000);
      expect(draw.mock.calls.map(([region]) => region)).toEqual(['primary', 'secondary', 'wave', 'timestamp']);
      expect(vi.getTimerCount()).toBe(0);
    }
    await display.show(frame);
    expect(bridge.createStartUpPageContainer).toHaveBeenCalledTimes(1);
    expect(bridge.rebuildPageContainer).not.toHaveBeenCalled();
    expect(bridge.textContainerUpgrade).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(1);
    display.dispose();
  });

  it('shows the current setup prompt during transfer failure, then recovers the image page', async () => {
    const { display, bridge, draw } = setup();
    bridge.updateImageRawData.mockResolvedValueOnce(ImageRawDataUpdateResult.sendFailed);
    await display.show(prompt);
    expect(bridge.textContainerUpgrade).toHaveBeenCalledWith(expect.objectContaining({
      content: expect.stringContaining('Check API key'),
    }));
    await vi.advanceTimersByTimeAsync(1200);
    expect(draw).toHaveBeenCalledWith('primary', prompt, expect.any(Number));
    expect(bridge.updateImageRawData).toHaveBeenCalledTimes(5);
    expect(vi.getTimerCount()).toBe(0);
    display.dispose();
  });

  it('uses rebuild for recovery after a failed text update', async () => {
    const { display, bridge } = setup(false);
    bridge.textContainerUpgrade.mockResolvedValueOnce(false);
    await display.show(prompt);
    await display.show(prompt);
    expect(bridge.createStartUpPageContainer).toHaveBeenCalledTimes(1);
    expect(bridge.rebuildPageContainer).toHaveBeenCalledTimes(1);
    display.dispose();
  });

  it('falls back to text on invalid image size and does not leave a retry timer running', async () => {
    const { display, bridge } = setup();
    bridge.updateImageRawData.mockResolvedValueOnce(ImageRawDataUpdateResult.imageSizeInvalid);
    await display.show(frame);
    expect(bridge.rebuildPageContainer).toHaveBeenCalledWith(
      expect.objectContaining({
        containerTotalNum: 1,
        textObject: [expect.objectContaining({ containerName: 'fallback', isEventCapture: 1 })],
      }),
    );
    expect(vi.getTimerCount()).toBe(0);
    display.dispose();
  });
});

it('restores a lost native page on re-entry and uses the latest hidden selection', async () => {
  const { display, bridge, draw } = setup();
  await display.show(frame);
  display.setActive(false);
  await display.show({ ...frame, timestamp: 'while hidden' });
  expect(bridge.updateImageRawData).toHaveBeenCalledTimes(4);
  display.setActive(true);
  await vi.advanceTimersByTimeAsync(50);
  expect(bridge.rebuildPageContainer).toHaveBeenCalledTimes(1);
  expect(draw).toHaveBeenCalledWith(
    'timestamp',
    expect.objectContaining({ timestamp: 'while hidden' }),
    expect.any(Number),
  );
  display.dispose();
});

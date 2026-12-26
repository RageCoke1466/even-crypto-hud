import type { Quote } from '../formatters/quotes';
import { waveHeight, wavePhase } from '../market/wave';

export interface MarketFrame {
  quotes: Quote[];
  label: string;
  loading?: boolean;
  score?: number;
}

export const regions = {
  primary: { containerID: 1, xPosition: 24, yPosition: 34, width: 264, height: 144 },
  secondary: { containerID: 2, xPosition: 308, yPosition: 34, width: 244, height: 144 },
  wave: { containerID: 3, xPosition: 24, yPosition: 204, width: 288, height: 56 },
  timestamp: { containerID: 4, xPosition: 336, yPosition: 204, width: 216, height: 56 },
};

export type Region = keyof typeof regions;

function print(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  size: number,
  maxWidth: number,
  color = '#fff',
  align: CanvasTextAlign = 'left',
) {
  ctx.font = '500 ' + size + 'px ui-monospace, Menlo, monospace';
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.textAlign = align;
  ctx.fillText(value, x, y, maxWidth);
}

function direction(value: string) {
  return value.replace(/^\+/, '▲ ').replace(/^-/, '▼ ');
}

function primary(ctx: CanvasRenderingContext2D, quotes: Quote[]) {
  const coin = quotes[0];
  if (!coin) return;
  print(ctx, coin.symbol, 4, 24, 30, 240);
  print(ctx, coin.price, 4, 73, 40, 242);
  print(ctx, direction(coin.change), 4, 122, 25, 143, '#ddd');
  print(ctx, '24H', 163, 122, 21, 70, '#aaa');
  ctx.fillStyle = '#666';
  ctx.fillRect(262, 2, 2, 140);
}

function secondary(ctx: CanvasRenderingContext2D, quotes: Quote[]) {
  quotes.slice(1, 4).forEach((coin, i) => {
    const y = i * 48 + (4 - quotes.length) * 24;
    print(ctx, coin.symbol, 1, y + 10, 19, 122);
    print(ctx, direction(coin.change), 242, y + 10, 18, 112, '#ddd', 'right');
    print(ctx, coin.price, 1, y + 32, 23, 241);
  });
}

function wave(ctx: CanvasRenderingContext2D, { score, loading }: MarketFrame, elapsed: number) {
  const { width, height } = regions.wave;
  if (score === undefined) {
    print(ctx, loading ? 'LOADING' : 'WAVE —', 4, height / 2, 20, width, '#aaa');
    return;
  }
  const phase = wavePhase(elapsed, score);
  for (const echo of [true, false]) {
    ctx.beginPath();
    ctx.strokeStyle = echo ? '#777' : '#eee';
    ctx.lineWidth = echo ? 1.8 : 2.5;
    ctx.lineJoin = 'round';
    for (let x = 0; x < width; x++) {
      const y = height * (0.5 + 0.455 * waveHeight(x / (width - 1), score, phase, echo));
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}

export function createPainter() {
  const canvas = document.createElement('canvas');
  return (region: Region, frame: MarketFrame, elapsed: number): Uint8Array => {
    const { width, height } = regions[region];
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, width, height);
    if (region === 'wave') wave(ctx, frame, elapsed);
    else if (region === 'primary') primary(ctx, frame.quotes);
    else if (region === 'timestamp')
      print(ctx, frame.label, width - 4, height / 2, 23, width - 8, '#ccc', 'right');
    else secondary(ctx, frame.quotes);
    const binary = atob(canvas.toDataURL('image/png').split(',')[1]);
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  };
}

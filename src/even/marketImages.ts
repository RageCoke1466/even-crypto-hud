import type { MarketFrame } from '../app';
import type { Quote } from '../formatters/quotes';
import { waveHeight, wavePhase } from '../market/wave';
import { prompts, type Prompt } from './prompts';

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
}

function secondary(ctx: CanvasRenderingContext2D, quotes: Quote[]) {
  quotes.slice(1, 4).forEach((coin, i) => {
    const y = i * 48 + (4 - quotes.length) * 24;
    print(ctx, coin.symbol, 1, y + 10, 19, 122);
    print(ctx, direction(coin.change), 242, y + 10, 18, 112, '#ddd', 'right');
    print(ctx, coin.price, 1, y + 32, 23, 241);
  });
}

function wave(ctx: CanvasRenderingContext2D, { score, status }: MarketFrame, elapsed: number) {
  const { width, height } = regions.wave;
  if (score === undefined) {
    const label = status === 'loading' ? 'LOADING' : status === 'stale' ? 'CACHED' : 'WAVE —';
    print(ctx, label, 4, height / 2, 20, width, '#aaa');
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

function promptIcon(ctx: CanvasRenderingContext2D, icon: Prompt['icon']) {
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  if (icon === 'key') {
    ctx.arc(22, 42, 16, 0, Math.PI * 2);
    ctx.moveTo(38, 42);
    ctx.lineTo(72, 42);
    ctx.lineTo(72, 54);
    ctx.moveTo(58, 42);
    ctx.lineTo(58, 51);
  } else if (icon === 'list') {
    for (const y of [24, 42, 60]) {
      ctx.moveTo(8, y);
      ctx.lineTo(12, y);
      ctx.moveTo(26, y);
      ctx.lineTo(60, y);
    }
  } else {
    ctx.arc(30, 42, 24, 0, Math.PI * 2);
    ctx.moveTo(30, 30);
    ctx.lineTo(30, 44);
    ctx.moveTo(30, 53);
    ctx.lineTo(30, 54);
  }
  ctx.stroke();
}

function paintPrompt(ctx: CanvasRenderingContext2D, region: Region, prompt: Prompt) {
  if (region === 'primary') {
    promptIcon(ctx, prompt.icon);
    print(ctx, prompt.title, 4, 106, 28, 244);
  } else if (region === 'secondary') {
    print(ctx, prompt.context ?? 'ON YOUR PHONE', 4, 24, 18, 232, '#aaa');
    print(ctx, prompt.action, 4, 68, 24, 236);
    print(ctx, prompt.detail, 4, 108, 24, 236);
  } else if (region === 'wave') {
    print(ctx, 'CRYPTO HUD', 4, 28, 20, 266, '#aaa');
  } else {
    print(ctx, 'CoinGecko', 212, 28, 20, 208, '#aaa', 'right');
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
    const prompt = prompts[frame.status];
    if (prompt) paintPrompt(ctx, region, prompt);
    else if (region === 'wave') wave(ctx, frame, elapsed);
    else if (region === 'primary') primary(ctx, frame.quotes);
    else if (region === 'timestamp') {
      const label = (frame.timestamp ?? '--:--') + '   ' + (frame.page + 1) + '/' + frame.pages;
      print(ctx, label, width - 4, height / 2, 23, width - 8, '#ccc', 'right');
    } else secondary(ctx, frame.quotes);
    if (region === 'primary') {
      ctx.fillStyle = '#666';
      ctx.fillRect(width - 2, 2, 2, height - 4);
    }
    const binary = atob(canvas.toDataURL('image/png').split(',')[1]);
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  };
}

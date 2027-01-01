import { CreateStartUpPageContainer, TextContainerProperty, TextContainerUpgrade } from '@evenrealities/even_hub_sdk';
import type { MarketFrame } from '../app';
import { prompts } from './prompts';

const target = { containerID: 1, containerName: 'fallback' };

export function fallbackText(frame: MarketFrame): string {
  const prompt = prompts[frame.status];
  if (prompt) {
    const title = frame.status === 'invalid-key' ? 'CoinGecko ' + prompt.title : prompt.title;
    return [title, prompt.context ?? 'On your phone', prompt.action, prompt.detail].join('\n');
  }
  const time = frame.timestamp ?? '--:--';
  const heading = frame.status === 'loading' ? 'LOADING' : frame.status === 'stale' ? 'CACHED ' + time : time;
  const rows = frame.quotes.map(({ symbol, price, change }) => {
    const quote = symbol.slice(0, 8) + '  ' + price;
    return change === '—' ? quote : quote + '  ' + change;
  });
  return [heading + '   ' + (frame.page + 1) + '/' + frame.pages, ...rows].join('\n');
}

export function buildFallbackPage(content: string) {
  return new CreateStartUpPageContainer({
    containerTotalNum: 1,
    textObject: [new TextContainerProperty({
      ...target, xPosition: 24, yPosition: 28, width: 528, height: 232,
      borderWidth: 0, paddingLength: 0, isEventCapture: 1, content,
    })],
  });
}

export function fallbackUpdate(text: string, previousLength: number) {
  // Clear any trailing characters from a longer page.
  const content = text.padEnd(previousLength);
  return new TextContainerUpgrade({ ...target, content, contentOffset: 0, contentLength: content.length });
}

import { useEffect, useRef, useState } from 'react';
import type { Quote } from '../formatters/quotes';
import { waveHeight, wavePhase } from '../market/wave';

interface PreviewProps {
  quotes: Quote[];
  score?: number;
  timestamp?: string;
  page: number;
  pages: number;
  onPage: (page: number) => void;
  hasKey: boolean;
  onSetup: () => void;
  failed: boolean;
}

function MarketWave({score, paused}: { score: number; paused: boolean }) {
  const curve = useRef<SVGPathElement>(null);
  const echo = useRef<SVGPathElement>(null);
  const elapsed = useRef(0);

  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    function draw() {
      const phase = wavePhase(elapsed.current, score);
      function line(trail: boolean) {
        let d = '';
        for (let x = 0; x <= 240; x++) {
          const y = 20 + 18 * waveHeight(x / 240, score, phase, trail);
          d += (x ? 'L' : 'M') + x + ' ' + y.toFixed(2);
        }
        return d;
      }
      curve.current?.setAttribute('d', line(false));
      echo.current?.setAttribute('d', line(true));
    }
    function tick(now: number) {
      if (now - last >= 32) {
        elapsed.current += Math.min(80, now - last);
        last = now;
        draw();
      }
      frame = requestAnimationFrame(tick);
    }
    draw();
    if (!paused && typeof requestAnimationFrame === 'function') frame = requestAnimationFrame(tick);
    return () => { if (frame) cancelAnimationFrame(frame); };
  }, [score, paused]);

  return <svg viewBox="0 0 240 40" preserveAspectRatio="none" role="img"
    aria-label={'Market activity ' + score + ' out of 100'} fill="none" stroke="currentColor">
    <path ref={echo} opacity=".35" strokeWidth="1.4" />
    <path ref={curve} strokeWidth="1.9" />
  </svg>;
}

function Change({ value }: { value: string }) {
  const direction = value.startsWith('+') ? '▲ ' : value.startsWith('-') ? '▼ ' : '';
  return <span className="change" aria-label={value}>{direction}{direction ? value.slice(1) : value}</span>;
}

function Price({price}: {price: string}) {
  const [integer, fraction] = price.split('.');
  return <strong className={'price' + (price.length > 10 ? ' compact' : '')}>
    {integer}{fraction && <span className={integer === '$0' ? '' : 'cents'}>.{fraction}</span>}
  </strong>;
}

export function Preview({ quotes, timestamp, page, pages, onPage, score, hasKey, failed, onSetup }: PreviewProps) {
  const [paused, setPaused] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  const [primary, ...others] = quotes;
  return <section aria-label="Glasses preview">
    <div className="optic" data-role="preview">
      {!hasKey || !primary ? <div className="empty-hud">
        <strong>{hasKey ? 'Watchlist empty' : 'API key required'}</strong>
        {hasKey ? <span>Add a coin below</span> :
          <button type="button" data-action="setup-key" onClick={onSetup}>Set up CoinGecko <span aria-hidden="true">→</span></button>}
      </div> : <>
        <div className={'quotes' + (others.length ? '' : ' solo')}>
          <div className="primary" data-role="primary">
            <b>{primary.symbol}</b>
            <Price price={primary.price} />
            <div><Change value={primary.change} /><small>24H</small></div>
          </div>
          {others.length > 0 && <div className="secondary">
            {others.map((quote, index) => <div className="mini" key={index}>
              <div><b>{quote.symbol}</b><Change value={quote.change} /></div>
              <Price price={quote.price} />
            </div>)}
          </div>}
        </div>
        <footer>
          {score !== undefined && !failed ? <MarketWave score={score} paused={paused} />
            : <span>{failed ? 'UNAVAILABLE' : timestamp ? 'WAVE —' : 'LOADING'}</span>}
          <time>{timestamp ?? '--:--'}</time>
          <span>{page + 1}/{pages}</span>
        </footer>
      </>}
    </div>
    <nav className="pager" aria-label="Preview pages">
      <span>G2 preview</span>
      {pages > 1 && <div>
        <button aria-label="Previous page" onClick={() => onPage((page + pages - 1) % pages)}>‹</button>
        {pages <= 6 ? Array.from({length: pages}, (_, i) => <i className={page === i ? 'active' : ''} key={i} />)
          : <span>{page + 1}/{pages}</span>}
        <button aria-label="Next page" onClick={() => onPage((page + 1) % pages)}>›</button>
      </div>}
      {score !== undefined && !failed && <button aria-label={paused ? 'Play Market Wave' : 'Pause Market Wave'}
        onClick={() => setPaused(!paused)}>{paused ? '▶' : 'Ⅱ'}</button>}
    </nav>
  </section>;
}

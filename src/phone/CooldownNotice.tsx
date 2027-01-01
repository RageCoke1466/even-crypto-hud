import { useEffect, useState } from 'react';
import type { Access } from '../coingecko/feed';
import type { CooldownError } from '../coingecko/requests';

interface Props {
  cooldown: CooldownError;
  mode: Access['mode'];
  retryingPrices: boolean;
  cachedAt?: string;
  onSettings?: () => void;
}

function timeLeft(seconds: number) {
  const pad = (n: number) => String(n).padStart(2, '0');
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return (hours ? hours + ':' + pad(minutes % 60) : minutes) + ':' + pad(seconds % 60);
}

export function CooldownNotice({ cooldown, mode, retryingPrices, cachedAt, onSettings }: Props) {
  const { retryAt, status } = cooldown;
  // Count down locally. These ticks must never publish frames or schedule network requests.
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer: number | undefined;
    function tick() {
      window.clearTimeout(timer);
      const now = Date.now();
      setNow(now);
      const remaining = retryAt - now;
      if (remaining > 0) timer = window.setTimeout(tick, remaining % 1000 || 1000);
    }
    tick();
    window.addEventListener('pageshow', tick);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pageshow', tick);
    };
  }, [retryAt]);

  const seconds = Math.ceil((retryAt - now) / 1000);
  if (seconds <= 0) return null;
  const publicLimit = status === 429 && mode === 'public';
  const title = status === 503 ? 'CoinGecko is busy' : publicLimit ? 'Public API rate limit' : 'Demo key rate limit';
  return <div className="cooldown" data-role="cooldown">
    <div className="cooldown-bar">
      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="13.5" r="8.25" />
        <path d="M10 2h4M12 2v3M18 7l1.8-1.8M12 9v4.5l3 1.8" />
      </svg>
      <div>
        <strong role="status">{title}</strong>
        <p>{cachedAt && <span>Prices from {cachedAt}</span>}
          <span>{retryingPrices ? 'Retry in ' : 'Try again in '}<span role="timer">{timeLeft(seconds)}</span></span>
        </p>
      </div>
      {publicLimit && onSettings && <button aria-label="Add Demo key" onClick={onSettings}>Add key
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6"
          strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 3 5 5-5 5" /></svg>
      </button>}
    </div>
  </div>;
}

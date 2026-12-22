import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { formatLocalTime } from '../formatters/priceFormatter';
import { presentQuotes } from '../formatters/quotes';
import type { CryptoWatchlistSnapshot } from '../prices/types';
import { getPrimaryCoin, getWatchlistPage, getWatchlistPageCount, SECONDARY_COUNT } from '../settings/watchlistPaging';
import {
  addCoinToWatchlist, moveWatchlistCoin, removeWatchlistCoin, searchCoinCatalog, setCoinPinned,
  type CoinCatalogEntry, type WatchlistCoin, type WatchlistEdit,
} from '../settings/watchlistStore';
import { Preview } from './Preview';

interface PhoneProps {
  watchlist: WatchlistCoin[];
  catalog: CoinCatalogEntry[];
  page: number;
  hasKey: boolean;
  snapshot: CryptoWatchlistSnapshot | null;
  message: string;
  failed: boolean;
  notice: string;
  onKey: (key: string) => void;
  onRefresh: () => void;
  onChange: (edit: WatchlistEdit) => void;
  onPage: (page: number) => void;
}

function Pin({coin, onClick}: {coin: WatchlistCoin; onClick: () => void}) {
  return <button type="button" className="pin" data-action="pin" onClick={onClick}
    aria-pressed={!!coin.pinned} aria-label={(coin.pinned ? 'Unpin ' : 'Pin ') + coin.symbol}>
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
      <path fill={coin.pinned ? 'currentColor' : 'none'} d="M7.5 3.2h9v2l-1.35.8v4.6l2.85 3.2V15H6v-1.2l2.85-3.2V6L7.5 5.2Z"/>
      <path d="M12 15v6" />
    </svg>
  </button>;
}

const marks: Record<string, string> = { bitcoin: '₿', ethereum: 'Ξ', solana: '≋', dogecoin: 'Ð' };

function Watchlist({watchlist, page, catalog, onChange, onPage}: PhoneProps) {
  const [editing, setEditing] = useState(false);
  const [search, setSearch] = useState('');
  const primary = getPrimaryCoin(watchlist);
  const results = searchCoinCatalog(catalog, search, watchlist);
  let secondaryIndex = 0;

  return <section aria-label="Watchlist">
    <div className="section-title">
      <h2>Watchlist</h2>
      {watchlist.length > 0 && <button data-action="edit" aria-pressed={editing}
        onClick={() => setEditing(!editing)}>{editing ? 'Done' : 'Edit'}</button>}
    </div>
    <ul className="assets">
      {watchlist.map((coin, index) => {
        const main = coin === primary;
        const group = main ? null : Math.floor(secondaryIndex++ / SECONDARY_COUNT);
        const label = group === null ? (coin.pinned ? 'Pinned' : 'Default') : 'Page ' + (group + 1);
        const info = <>
          <span className="medal" aria-hidden="true">{marks[coin.id] ?? coin.symbol[0]}</span>
          <b>{coin.symbol}</b>
          {!editing && coin.name !== coin.symbol && <span className="name">{coin.name}</span>}
          <span className="badge">{label}</span>
        </>;
        return <li key={coin.id} data-coin-id={coin.id} data-role="watchlist-chip"
          className={main ? 'featured' : group === page ? 'viewing' : ''}>
          {group === null || editing ? <div className="asset">{info}</div> :
            <button className="asset" onClick={() => onPage(group)} aria-label={'Show ' + coin.symbol + ', ' + label}>
              {info}
            </button>}
          {editing ? <div className="moves">
            <button aria-label={'Move ' + coin.symbol + ' up'} data-action="move-coin-up" disabled={!index}
              onClick={() => onChange(items => moveWatchlistCoin(items, coin.id, 'up'))}>↑</button>
            <button aria-label={'Move ' + coin.symbol + ' down'} data-action="move-coin-down" disabled={index === watchlist.length - 1}
              onClick={() => onChange(items => moveWatchlistCoin(items, coin.id, 'down'))}>↓</button>
            <button aria-label={'Remove ' + coin.symbol} data-action="remove-coin" onClick={() => {
              onChange(items => removeWatchlistCoin(items, coin.id));
              if (watchlist.length === 1) setEditing(false);
            }}>×</button>
          </div> : <Pin coin={coin} onClick={() => onChange(items => setCoinPinned(items, coin.id, !coin.pinned))} />}
        </li>;
      })}
    </ul>
    <label className="search" htmlFor="coin-search">
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>
      </svg>
      <input id="coin-search" type="search" autoComplete="off" placeholder="Add coin by symbol, name or ID"
        aria-label="Add coin" value={search} onChange={e => setSearch(e.target.value)} />
    </label>
    {search.trim() && <ul className="results">
      {results.length === 0 && <li>No additional matches</li>}
      {results.map(coin => <li key={coin.id}>
        <span><b>{coin.symbol}</b> {coin.name} · {coin.id}</span>
        <button data-action="add-coin" data-coin-id={coin.id} onClick={() => {
          onChange(items => addCoinToWatchlist(items, coin));
          setSearch('');
        }}>Add</button>
      </li>)}
    </ul>}
  </section>;
}

const demoAddress = 'www.coingecko.com/en/api/pricing';

function DemoKeyGuide() {
  const [copyStatus, setCopyStatus] = useState('');
  async function copyLink() {
    try {
      await navigator.clipboard.writeText('https://' + demoAddress);
      setCopyStatus('Copied. Paste the link in your browser.');
    } catch {
      setCopyStatus('Copy the address manually or type it in your browser.');
    }
  }

  return <details className="key-guide" onToggle={event => {
    if (!event.currentTarget.open) setCopyStatus('');
  }}>
    <summary>How to get a free Demo key</summary>
    <ol>
      <li>Open this page in your browser. Choose the free <strong>Demo</strong> plan and sign in or create an account.
        <div>
          <span>{demoAddress}</span>
          <button type="button" onClick={copyLink}>Copy link</button>
        </div>
        <p role="status">{copyStatus}</p>
      </li>
      <li>In the <strong>Developer Dashboard</strong>, open <strong>API Keys</strong> and select <strong>+ Add New Key</strong>.</li>
      <li>Copy your key, return here and paste it above. Tap <strong>Save key</strong>. Keep your key private.</li>
    </ol>
  </details>;
}

function Phone(props: PhoneProps) {
  const {snapshot, page, watchlist, hasKey, failed, onKey} = props;
  const [settings, setSettings] = useState(false);
  const visible = getWatchlistPage(watchlist, page);
  return <>
    <header>
      <h1><span className="logo" aria-hidden="true"><i/><i/><i/><i/><i/></span>Crypto HUD</h1>
      <button className="source" aria-expanded={!hasKey || settings} disabled={!hasKey}
        onClick={() => setSettings(!settings)}>CoinGecko {hasKey && (settings ? '⌃' : '⌄')}</button>
    </header>
    <Preview quotes={presentQuotes(visible, snapshot?.assets ?? [])} timestamp={snapshot ? formatLocalTime(snapshot.updatedAt) : undefined}
      score={snapshot?.marketActivity?.score} page={page} pages={getWatchlistPageCount(watchlist)}
      onPage={props.onPage} hasKey={hasKey} failed={failed} />
    {(!hasKey || settings) && <form className="key-form" onSubmit={event => {
      event.preventDefault();
      const key = String(new FormData(event.currentTarget).get('key') ?? '').trim();
      if (key) {
        event.currentTarget.reset();
        setSettings(false);
        onKey(key);
      }
    }}>
      <label htmlFor="coingecko-key">CoinGecko Demo API key</label>
      <div>
        <input id="coingecko-key" type="password" autoComplete="off" autoCapitalize="none" spellCheck={false} name="key" required
          placeholder={hasKey ? 'Replace saved key' : 'Paste your key'} />
        <button type="submit">Save key</button>
      </div>
      <DemoKeyGuide />
      {hasKey && <button type="button" data-action="clear" onClick={() => {onKey(''); setSettings(false);}}>Clear saved key</button>}
    </form>}
    <Watchlist {...props} />
    <aside>
      <p role="status" data-role="message" className={failed ? 'error' : ''}>{props.message}</p>
      {props.notice && <p role="status">{props.notice}</p>}
      <div><span>Market activity by CoinGecko · 5 min</span>
        <button data-action="refresh-watchlist" onClick={props.onRefresh}>Refresh watchlist</button>
      </div>
    </aside>
  </>;
}

export function mountPhone(container: HTMLElement) {
  const root = createRoot(container);
  return (props: PhoneProps) => root.render(<Phone {...props} />);
}

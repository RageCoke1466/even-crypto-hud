import { Activity, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { getPrimaryCoin, SECONDARY_COUNT } from '../settings/watchlistPaging';
import {
  addCoinToWatchlist, moveWatchlistCoin, removeWatchlistCoin, searchCoinCatalog, setCoinPinned,
  type CoinCatalogEntry, type WatchlistCoin, type WatchlistEdit,
} from '../settings/watchlistStore';
import logo from '../../assets/logo/crypto-hud-logo.png';
import type { MarketFrame } from '../app';
import type { Access } from '../coingecko/feed';
import type { CooldownError } from '../coingecko/requests';
import { CooldownNotice } from './CooldownNotice';
import { Settings } from './Settings';
import { Preview } from './Preview';

interface PhoneProps {
  watchlist: WatchlistCoin[];
  catalog: CoinCatalogEntry[];
  frame: MarketFrame;
  access: Access;
  cooldown?: CooldownError;
  retryingPrices: boolean;
  catalogLoading: boolean;
  onSearch: () => void;
  message: string;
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

function Watchlist({watchlist, frame: {page}, catalog, catalogLoading, onSearch, onChange, onPage}: PhoneProps) {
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
        aria-label="Add coin" onFocus={onSearch} value={search} onChange={e => setSearch(e.target.value)} />
    </label>
    {search.trim() && <ul className="results">
      {results.length === 0 && <li>{catalogLoading ? 'Loading coins…' : 'No additional matches'}</li>}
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

function Phone(props: PhoneProps) {
  const {frame, access} = props;
  const failed = frame.status === 'error' || frame.status === 'invalid-key';
  const [settings, setSettings] = useState(false);
  const gear = useRef<HTMLButtonElement>(null);
  const wasInSettings = useRef(false);

  useLayoutEffect(() => {
    if (!settings && wasInSettings.current) gear.current?.focus();
    wasInSettings.current = settings;
  }, [settings]);

  return <>
    {props.cooldown && <CooldownNotice cooldown={props.cooldown} mode={access.mode}
      retryingPrices={props.retryingPrices} cachedAt={frame.status === 'stale' ? frame.timestamp : undefined}
      onSettings={settings ? undefined : () => setSettings(true)} />}
    <Activity mode={settings ? 'hidden' : 'visible'}>
      <div className="watchlist-page">
        <header>
          <h1><img className="logo" src={logo} width="36" height="36" alt="" />Crypto HUD</h1>
          <button ref={gear} className="icon-button gear" aria-label="Settings" onClick={() => setSettings(true)}>
            <svg aria-hidden="true" viewBox="0 0 24 24" width="23" height="23" fill="none"
              stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round">
              <path d="M10.4 2h3.2l.6 2.3 1.7.7 2.05-1.2 2.25 2.25L19 8.1l.7 1.7 2.3.6v3.2l-2.3.6-.7 1.7 1.2 2.05-2.25 2.25L15.9 19l-1.7.7-.6 2.3h-3.2l-.6-2.3-1.7-.7-2.05 1.2-2.25-2.25L5 15.9l-.7-1.7-2.3-.6v-3.2l2.3-.6.7-1.7-1.2-2.05L6.05 3.8 8.1 5l1.7-.7Z" />
              <circle cx="12" cy="12" r="3.4" />
            </svg>
          </button>
        </header>
        <Preview quotes={frame.quotes} timestamp={frame.timestamp} score={frame.score}
          page={frame.page} pages={frame.pages}
          onPage={props.onPage} status={frame.status} />
        <Watchlist {...props} />
        <aside>
          {props.message && <p role="status" data-role="message" className={failed ? 'error' : ''}>{props.message}</p>}
          {props.notice && <p role="status">{props.notice}</p>}
          <div><span>Powered by <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">CoinGecko</a> · {access.priceMinutes} min</span>
            <button data-action="refresh-watchlist" onClick={props.onRefresh}>Refresh watchlist</button>
          </div>
        </aside>
      </div>
    </Activity>
    {settings && <Settings access={access} onKey={props.onKey} notice={props.notice} onBack={() => setSettings(false)} />}
  </>;
}

export function mountPhone(container: HTMLElement) {
  const root = createRoot(container);
  return {
    render: (props: PhoneProps) => root.render(<Phone {...props} />),
    unmount: () => root.unmount(),
  };
}

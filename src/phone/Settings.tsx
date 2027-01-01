import { useState } from 'react';
import { WAVE_REFRESH_MINUTES } from '../app';
import type { Access } from '../coingecko/feed';

interface SettingsProps {
  access: Access;
  notice: string;
  onKey: (key: string) => void;
  onBack: () => void;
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

export function Settings({access, notice, onKey, onBack}: SettingsProps) {
  const hasKey = access.mode === 'demo';
  return <section className="settings" aria-labelledby="settings-title"
    onKeyDown={event => { if (event.key === 'Escape') onBack(); }}>
    <header>
      <button className="icon-button" aria-label="Back to watchlist" onClick={onBack} autoFocus>
        <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none"
          stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m15 5-7 7 7 7" />
        </svg>
      </button>
      <h1 id="settings-title">Settings</h1>
    </header>
    <h2>Data source</h2>
    <dl>
      <div><dt>Provider</dt><dd>CoinGecko</dd></div>
      <div><dt>Access</dt><dd>{hasKey ? 'Personal Demo key' : 'Public'}</dd></div>
      <div><dt>Prices</dt><dd>{access.priceMinutes} min</dd></div>
      <div><dt>Market Wave</dt><dd>{WAVE_REFRESH_MINUTES} min</dd></div>
    </dl>
    <form className="key-form" onSubmit={event => {
      event.preventDefault();
      const key = String(new FormData(event.currentTarget).get('key') ?? '').trim();
      if (!key) return;
      onKey(key);
      onBack();
    }}>
      <div className="key-label">
        <label htmlFor="coingecko-key">CoinGecko Demo API key</label>
        <span role="status" className={hasKey ? 'saved' : ''}>{hasKey ? 'Saved' : 'Optional'}</span>
      </div>
      <p className="key-help">{hasKey
        ? 'Clear your saved key to switch back to public access.'
        : 'Public access works without a key. Add a personal key if you often reach the shared limit.'}</p>
      <input key={String(hasKey)} id="coingecko-key" type="password" autoComplete="off" autoCapitalize="none"
        spellCheck={false} name="key" required pattern=".*\S.*" placeholder={hasKey ? 'Paste a replacement key' : 'Paste your key'} />
      <button type="submit">Save key</button>
      <DemoKeyGuide />
      {hasKey && <button type="button" data-action="clear" onClick={() => onKey('')}>Clear saved key</button>}
    </form>
    {notice && <p role="status">{notice}</p>}
  </section>;
}

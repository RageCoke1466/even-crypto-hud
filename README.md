<p align="center">
  <img src="assets/logo/crypto-hud-logo.png" alt="Crypto HUD logo" width="112">
</p>

# Crypto HUD for Even G2

Pin one coin on your phone and keep it in view as you scroll through your watchlist on Even G2. Each page shows USD prices and 24-hour changes for up to four coins.

**[Noncommercial license](LICENSE)** · Commercial use requires separate written permission.

<table>
  <thead>
    <tr><th>Phone watchlist</th><th>Even G2 · BTC pinned</th></tr>
  </thead>
  <tbody>
    <tr>
      <td rowspan="2" align="center"><img src="assets/screenshots/v0.3.3/inapp.png" alt="Phone preview and seven-coin watchlist with BTC pinned in the second row" width="252"></td>
      <td align="center"><img src="assets/screenshots/v0.3.3/glasses.png" alt="G2 page 1 of 2 with BTC on the left, ETH, SOL and XRP on the right, and Market Wave below" width="464"><br><strong>Page 1</strong> · ETH, SOL and XRP</td>
    </tr>
    <tr>
      <td align="center"><img src="assets/screenshots/v0.3.3/glasses-page-2.png" alt="G2 page 2 of 2 with BTC still on the left and DOGE, ADA and AVAX on the right" width="464"><br><strong>Page 2</strong> · DOGE, ADA and AVAX</td>
    </tr>
  </tbody>
</table>

*Sample prices shown in a mobile browser and the Even Hub simulator.*

## Get started

1. Pair your Even G2 with the Even Realities App (2.2.10 or later) and open Crypto HUD in Even Hub.
2. View BTC, ETH, SOL and XRP on first launch. Starting with 0.3.6, public quotes work without a CoinGecko account or key. Saved lists, including an empty list, take precedence.
3. Search by symbol, name or CoinGecko ID and tap **Add**. Use **Edit** to reorder or remove coins.
4. Tap the pin next to a coin to keep it on every page. Tap it again to return to the first coin in your list. Pinning preserves the list order.

### Optional CoinGecko Demo key

Public access shares a rate limit with other users on the same network. To use your own quota, tap the **Settings** gear and save a personal Demo key. Your existing key continues to work after an update.

1. Open [CoinGecko API pricing](https://www.coingecko.com/en/api/pricing) in your browser. Choose the free **Demo** plan, sign in or create an account, and complete the signup form.
2. In the [Developer Dashboard](https://www.coingecko.com/en/developers/dashboard), open **API Keys**. Copy an existing Demo key or choose **+ Add New Key** to create one.
3. Return to **Settings** in Crypto HUD on your phone. Paste only the key into **CoinGecko Demo API key** and tap **Save key** to return to the watchlist. Use a Demo key for this endpoint.

Saving a key immediately switches prices, search and Market Wave to Demo access. If CoinGecko limits your key, Crypto HUD waits and retries with the same key. If the key is invalid, replace it or tap **Clear saved key** to return to public access.

For these steps on your phone, expand **How to get a free Demo key** below the input. Tap **Copy link** and paste the address in your browser. If copying is unavailable, type the displayed address manually.

Keep your key out of screenshots, issues and support messages. If a key is exposed, revoke it in CoinGecko and replace it in Crypto HUD. For screenshots of the signup process, see [CoinGecko's official guide](https://support.coingecko.com/articles/9471335603-user-guide-how-to-sign-up-for-coingecko-demo-api-and-generate-an-api-key).

## Read the display

- **On G2**, scroll down for the next page or up for the previous one. The left side stays fixed while the right side cycles through the other coins in groups of three.
- **On your phone**, tap a coin marked with a page number to jump to its page or use the arrows below the preview. The pause button stops the wave in the phone preview only.
- **Market Wave** shows activity across the crypto market. The wave grows taller and moves faster as activity rises. It combines CoinGecko data on trading volume, volatility and trending coins. The app reuses the activity score for up to 15 minutes. If trending data is missing, it uses the other two signals. Check the arrow and percentage beside each coin for price direction.
- **Last update** shows the local time of the latest price snapshot. While active, Crypto HUD refreshes prices every 10 minutes with public access or every 5 minutes with a personal Demo key.
- **CACHED** marks previously fetched quotes during a temporary outage or rate limit. The app keeps the last successful prices on the phone for up to an hour, preserves the original time and pauses Market Wave. It retries automatically. With no recent quotes, G2 shows a status message instead.

Crypto HUD is read-only. It has no trading or wallet connection. If you add a key, the app saves it on the phone and syncs it with Even storage when available. Open **Settings** to check the data source and refresh interval, replace your key or clear it. The network permission in `app.json` allows requests only to `https://api.coingecko.com`.

## Development

Use Node.js 24 LTS and the pnpm version in `package.json`. For device testing, you also need Developer Center access in the Even Realities App.

### Run locally

```bash
pnpm install --frozen-lockfile
pnpm run dev
```

Open the local URL printed by Vite. The dev server listens on `127.0.0.1` by default. The app loads the CoinGecko catalog when you open search and caches it for 30 minutes.

### Run the simulator

```bash
pnpm simulator
```

This starts a separate Vite server on `127.0.0.1:5173` (or the next available port) and the Even Hub simulator with automation on port `9898`. Press `Ctrl-C` once to stop both processes.

To capture both displays, run these commands in another terminal while the simulator is open. Close the API key form and use sample data before sharing screenshots.

```bash
curl -fsS http://127.0.0.1:9898/api/screenshot/webview -o /tmp/even-crypto-phone.png
curl -fsS http://127.0.0.1:9898/api/screenshot/glasses -o /tmp/even-crypto-glasses.png
```

The glasses PNG uses transparency for unlit pixels. View it against black to see the display clearly.

### Test on a phone

Use a trusted Wi-Fi network. This command makes the dev server reachable on your network.

```bash
pnpm run dev:lan
```

In another terminal, replace the example address and port with the network URL printed by Vite.

```bash
pnpm exec evenhub qr --url http://192.168.1.23:5173/
```

Scan the QR code from the Even Realities App developer area. Stop the server with `Ctrl-C` when you finish testing.

### Verify changes

```bash
pnpm test
pnpm run typecheck
pnpm run build
```

### Release

Download `even-crypto.ehpk` from [GitHub Releases](https://github.com/RageCoke1466/even-crypto-hud/releases).

To publish a new version, update `version` in both `package.json` and `app.json`, then merge the change to `main`. The release workflow checks the build, creates the `v<version>` tag and uploads the package.

## Contributing

Before submitting code or documentation, read the [contribution guide](CONTRIBUTING.md) and [Contributor License Agreement](CLA.md). Each external contributor signs on the pull request and retains ownership of their work. The agreement lets the project owner use and sublicense contributions for commercial and closed-source products, including Crypto HUD Pro.

## License

The [Crypto HUD Noncommercial License 1.0](LICENSE) allows personal use, study, modification and redistribution for noncommercial purposes. If you share a copy, include the license, preserve applicable notices and identify any changes.

Commercial use, including use in business operations or in a paid or ad-supported product, requires separate prior written permission from the relevant rights holders.

Third-party components keep their own licenses. The build includes the project terms in `LICENSE.txt` and bundled dependency notices in `THIRD-PARTY-NOTICES.txt`.

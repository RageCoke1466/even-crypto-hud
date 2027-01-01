export class InvalidKeyError extends Error {
  constructor() {
    super('CoinGecko API key is invalid');
  }
}

export function buildCoinGeckoUrl(url: string, apiKey?: string | null): string {
  const key = apiKey?.trim();
  if (!key) return url;
  const authenticatedUrl = new URL(url);
  authenticatedUrl.searchParams.set('x_cg_demo_api_key', key);
  return authenticatedUrl.toString();
}

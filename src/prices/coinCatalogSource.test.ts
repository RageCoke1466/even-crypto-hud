import { describe, expect, it, vi } from 'vitest';
import { CoinGeckoCoinCatalogSource } from './coinCatalogSource';

describe('CoinGeckoCoinCatalogSource', () => {
  it('queries the coin catalog and normalizes symbols', async () => {
    const query = vi.fn().mockResolvedValue([{ id: 'bitcoin', symbol: 'btc', name: 'Bitcoin' }]);
    const source = new CoinGeckoCoinCatalogSource(query);

    await expect(source.getCoins()).resolves.toEqual([{ id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin' }]);
    expect(query).toHaveBeenCalledWith('/coins/list');
  });

  it('rejects responses that are not lists', async () => {
    const source = new CoinGeckoCoinCatalogSource(vi.fn().mockResolvedValue({}));
    await expect(source.getCoins()).rejects.toThrow('CoinGecko coin catalog response was not a list');
  });
});

import { isSermaye, type SermayeDosyasi } from '../core/portfolio/sermaye';
import { dataBase, type Market } from './markets';

/** Temettü ve bedelsizler. Dosya yalnızca BIST'te üretiliyor; yoksa `null`. */
export class SermayeClient {
  private readonly cache = new Map<Market, Promise<SermayeDosyasi | null>>();

  constructor(private readonly fetchImpl: typeof fetch = (...args) => fetch(...args)) {}

  dosya(market: Market): Promise<SermayeDosyasi | null> {
    if (market !== 'bist') return Promise.resolve(null);
    const existing = this.cache.get(market);
    if (existing) return existing;
    const promise = (async () => {
      const res = await this.fetchImpl(`${dataBase()}${market}/fundamentals/ek/sermaye.json`);
      if (!res.ok) return null;
      const json: unknown = await res.json();
      return isSermaye(json) ? json : null;
    })().catch(() => {
      this.cache.delete(market);
      return null;
    });
    this.cache.set(market, promise);
    return promise;
  }
}

export const sermayeClient = new SermayeClient();

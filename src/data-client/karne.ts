import {
  isKarneBasligi,
  karneOku,
  type KarneBasligi,
  type KarneVerisi,
} from '../core/screen/filtreKarnesi';
import { indexedDbCache, type BinaryCache } from './cache';
import { dataBase, type Market } from './markets';

/**
 * Filtre karnesi istemcisi. Özet (~8 KB) hazır taramaların listesinde, tam
 * veri (~1 MB) yalnızca kullanıcı kendi filtresinin karnesini açınca iniyor.
 * Dosya üretilmemişse `null`.
 */
export class KarneClient {
  private readonly basliklar = new Map<Market, Promise<KarneBasligi | null>>();
  private readonly veriler = new Map<Market, Promise<KarneVerisi | null>>();

  constructor(
    private readonly fetchImpl: typeof fetch = (...args) => fetch(...args),
    private readonly cache: BinaryCache = indexedDbCache(),
  ) {}

  baslik(market: Market): Promise<KarneBasligi | null> {
    const existing = this.basliklar.get(market);
    if (existing) return existing;
    const promise = (async () => {
      const res = await this.fetchImpl(`${dataBase()}${market}/karne/ozet.json`);
      if (!res.ok) return null;
      const json: unknown = await res.json();
      return isKarneBasligi(json) ? json : null;
    })().catch(() => {
      this.basliklar.delete(market);
      return null;
    });
    this.basliklar.set(market, promise);
    return promise;
  }

  veri(market: Market): Promise<KarneVerisi | null> {
    const existing = this.veriler.get(market);
    if (existing) return existing;
    const promise = (async () => {
      const b = await this.baslik(market);
      if (!b) return null;
      const prefix = `${market}/karne.bin@`;
      const kayitli = await this.cache.get(prefix + b.hash);
      if (kayitli) return karneOku(b, kayitli);
      const res = await this.fetchImpl(`${dataBase()}${market}/karne/karne.bin?h=${b.hash}`);
      if (!res.ok) throw new Error(`karne verisi indirilemedi (HTTP ${res.status})`);
      const buf = await res.arrayBuffer();
      const veri = karneOku(b, buf);
      await this.cache.put(prefix + b.hash, buf, prefix);
      return veri;
    })().catch((err) => {
      this.veriler.delete(market);
      throw err;
    });
    this.veriler.set(market, promise);
    return promise;
  }
}

export const karneClient = new KarneClient();

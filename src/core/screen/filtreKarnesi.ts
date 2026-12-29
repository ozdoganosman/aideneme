import type { Candles } from '../data/types';
import { DAY_SECONDS } from '../data/pack';
import { kesZaman } from '../data/kes';
import { ANLAMLILIK, PRATIK_ESIK, isaretTesti } from './anomaliKarnesi';
import { kuralMetrikleri, metricsFor, passes, type Rule, type ScreenRow } from './metrics';

/**
 * FİLTRE KARNESİ — "bu filtre geçmişte ne buldu, bulduğu ne yaptı?"
 *
 * Tarayıcıdaki paket 250 gün; "250 günün zirvesi" gibi bir ölçüt o veride
 * geçmişe kurulamaz. Bu yüzden ölçütler dağıtımda (scripts/build-karne.mjs) tam
 * geçmişten, BUGÜNKÜ TARAMAYLA AYNI kodla (`metricsFor`, son 250 bar)
 * hesaplanıp küçük bir dosyaya konuyor; tarayıcı kullanıcının kurallarını o
 * dosyada koşturuyor.
 *
 * GÜNLER 20 İŞLEM GÜNÜ ARALIKLI. 20 günlük getiriler üst üste binmiyor, yani
 * işaret testinin saydığı günler birbirinden bağımsız dönemler.
 *
 * KIYAS AYNI GÜNÜN GERİ KALANI. Filtreye uyanların medyan getirisi eksi
 * uymayanların medyan getirisi. Medyan "tipik hisse"yi söylüyor: birkaç büyük
 * kazananın taşıdığı ortalama daha iyi görünebilir.
 *
 * SONRADAN DA TUTTU MU. Filtreyi veri değil kullanıcı seçiyor, bu yüzden
 * anlamlılık bütün dönem üzerinden. İlk %60 ile son %40 ayrıca ölçülüyor: fark
 * yalnızca birinde varsa bulgu değil, tek bir dönemin havası.
 *
 * SINIRLAR (ekranda yazılı): masraf yok; yalnızca bugün işlem gören hisseler
 * var; bilanço ölçütleri sınanamıyor çünkü tablonun hangi gün bilindiği kayıtlı
 * değil. `last` da yok: seri bölünmeye göre düzeltilmiş, "fiyat 50'nin altında"
 * geçmişte aynı soru değil.
 */

export const KARNE_OLCUTLERI = [
  'chg1',
  'chg5',
  'chg21',
  'chg63',
  'rsi',
  'adx',
  'emaFastGap',
  'emaSlowGap',
  'volRatio',
  'turnover',
  'atrPct',
  'fromHigh',
] as const;

export const KARNE_UFUKLARI = [5, 20] as const;
export const KARNE_ARALIK = 20;
export const KARNE_GUN = 64;
/** Bugünkü taramanın gördüğü bar sayısı (paketin uzunluğu). */
const PENCERE = 250;
/** Bu kadar gündür işlem görmeyen hisse o gün evrende sayılmıyor. */
const BAYAT_GUN = 7;
/** Bu kadar hisse bulamadığı dönem sayılmıyor: tek hissenin getirisi filtrenin değil. */
export const EN_AZ_HISSE = 3;
/** İki dönem de bu kadar gün içermeli; altında hüküm yok. */
export const EN_AZ_DONEM = 8;
/** Yarım duyarlıklı sayının üst sınırı 65.504; TL işlem değeri milyon olarak saklanıyor. */
const OLCEK: Record<string, number> = { turnover: 1e6 };

export interface KarneBasligi {
  version: 1;
  generated: number;
  /** Değerlendirme günleri (epoch gün), eskiden yeniye. */
  gunler: number[];
  semboller: string[];
  olcutler: string[];
  ufuklar: number[];
  /** Hazır taramaların önceden hesaplanmış sonuçları (ada göre). */
  hazir: Record<string, FiltreSonucu>;
  hash: string;
  bytes: number;
}

/** Sütun düzeni: [gün][ölçüt… sonra ufuk getirisi…][sembol]. */
export interface KarneVerisi {
  gunler: number[];
  semboller: string[];
  olcutler: string[];
  ufuklar: number[];
  veri: Float32Array;
}

/** Bir dönemde filtreye uyanların, uymayanlara göre durumu. */
export interface DonemSonucu {
  /** Kaç ayrı dönem (20 işlem günü arayla) sayıldı. */
  gun: number;
  /** Uyanların önde bitirdiği dönemlerin payı (0–1). */
  isabet: number;
  /** Dönem farklarının medyanı (yüzde puan): uyanların medyanı − kalanların medyanı. */
  medyanFazla: number;
  /** İki yönlü işaret testi. */
  p: number;
}

export interface UfukKarnesi {
  tum: DonemSonucu;
  kesif: DonemSonucu;
  sinama: DonemSonucu;
}

export interface FiltreSonucu {
  /** Filtrenin en az `EN_AZ_HISSE` hisse bulduğu dönem sayısı (en uzun ufukta). */
  donem: number;
  ufuk: Record<number, UfukKarnesi>;
}

/** Tam geçmişten karne verisi (üretici tarafı). */
export function karneVerisi(
  seriler: ReadonlyMap<string, Candles>,
  secenek: { gun?: number; aralik?: number } = {},
): KarneVerisi {
  const aralik = secenek.aralik ?? KARNE_ARALIK;
  const semboller = [...seriler.keys()].sort();
  const ufuklar = [...KARNE_UFUKLARI];
  const enUzun = Math.max(...ufuklar);

  // İşlem günleri: hisselerin en az yarısının (o güne dek listelenmiş olanlar
  // içinde) işlem gördüğü günler. Tek tük barlı tatil günleri ekseni kaydırırdı.
  const sayim = new Map<number, number>();
  const ilkGun: number[] = [];
  for (const c of seriler.values()) {
    for (let i = 0; i < c.length; i++) {
      const g = Math.floor(c.time[i] / DAY_SECONDS);
      sayim.set(g, (sayim.get(g) ?? 0) + 1);
    }
    if (c.length) ilkGun.push(Math.floor(c.time[0] / DAY_SECONDS));
  }
  ilkGun.sort((a, b) => a - b);
  let listeli = 0;
  const eksen = [...sayim.keys()]
    .sort((a, b) => a - b)
    .filter((g) => {
      while (listeli < ilkGun.length && ilkGun[listeli] <= g) listeli++;
      return sayim.get(g)! * 2 >= listeli;
    });

  // Sondan geriye: en yeni gün, en uzun ufku tamamlanmış son gün.
  const idx: number[] = [];
  for (
    let i = eksen.length - 1 - enUzun;
    i >= PENCERE && idx.length < (secenek.gun ?? KARNE_GUN);
  ) {
    idx.push(i);
    i -= aralik;
  }
  idx.reverse();

  const olcutler = [...KARNE_OLCUTLERI];
  const K = olcutler.length + ufuklar.length;
  const S = semboller.length;
  const veri = new Float32Array(idx.length * K * S).fill(Number.NaN);
  semboller.forEach((sembol, si) => {
    const c = seriler.get(sembol)!;
    idx.forEach((ei, di) => {
      const gun = eksen[ei];
      const gecmis = kesZaman(c, gun * DAY_SECONDS);
      const n = gecmis.length;
      if (n < 2 || gecmis.time[n - 1] < (gun - BAYAT_GUN) * DAY_SECONDS) return;
      const satir = metricsFor(sembol, sonBarlar(gecmis, PENCERE));
      if (!satir) return;
      const taban = di * K * S + si;
      olcutler.forEach((m, k) => {
        veri[taban + k * S] = satir.values[m] / (OLCEK[m] ?? 1);
      });
      ufuklar.forEach((h, k) => {
        const son = kesZaman(c, eksen[ei + h] * DAY_SECONDS);
        // O günden sonra hiç işlem görmediyse getiri 0 değil, tanımsız.
        if (son.length > n && gecmis.close[n - 1] > 0)
          veri[taban + (olcutler.length + k) * S] =
            (son.close[son.length - 1] / gecmis.close[n - 1] - 1) * 100;
      });
    });
  });
  return { gunler: idx.map((i) => eksen[i]), semboller, olcutler, ufuklar, veri };
}

function sonBarlar(c: Candles, n: number): Candles {
  if (c.length <= n) return c;
  const b = c.length - n;
  return {
    time: c.time.subarray(b),
    open: c.open.subarray(b),
    high: c.high.subarray(b),
    low: c.low.subarray(b),
    close: c.close.subarray(b),
    volume: c.volume.subarray(b),
    length: n,
  };
}

/** Kuralların karnede olan ve olmayanları. */
export function sinanabilir(
  v: Pick<KarneVerisi, 'olcutler'>,
  rules: readonly Rule[],
): { var: Rule[]; yok: Rule[] } {
  const bilinen = new Set(v.olcutler);
  const out = { var: [] as Rule[], yok: [] as Rule[] };
  for (const r of rules)
    out[kuralMetrikleri(r).every((m) => bilinen.has(m)) ? 'var' : 'yok'].push(r);
  return out;
}

function medyan(d: number[]): number {
  if (d.length === 0) return Number.NaN;
  d.sort((a, b) => a - b);
  const m = d.length >> 1;
  return d.length % 2 ? d[m] : (d[m - 1] + d[m]) / 2;
}

/**
 * Filtrenin geçmişi. `rules` yalnızca karnedeki ölçütleri okumalı
 * (`sinanabilir`); `izin` verilirse ek kapsam süzgeci (sektör seçimi).
 */
export function filtreKarnesi(
  v: KarneVerisi,
  rules: Rule[],
  izin?: (sembol: string) => boolean,
): FiltreSonucu {
  const S = v.semboller.length;
  const M = v.olcutler.length;
  const K = M + v.ufuklar.length;
  const izinli = v.semboller.map((s) => (izin ? izin(s) : true));
  const gerekli = [...new Set(rules.flatMap(kuralMetrikleri))].map((m) => ({
    m,
    k: v.olcutler.indexOf(m),
    olcek: OLCEK[m] ?? 1,
  }));
  // Tek satır yeniden kullanılıyor: 36 bin hücrede nesne üretmek zayıf
  // makinede hissedilirdi.
  const satir: ScreenRow = { symbol: '', bars: PENCERE, spark: [], values: {} };

  const bol = Math.round(v.gunler.length * 0.6);
  const farklar = v.ufuklar.map(() => ({ kesif: [] as number[], sinama: [] as number[] }));
  v.gunler.forEach((_, di) => {
    const taban = di * K * S;
    const uyan: number[] = [];
    const kalan: number[] = [];
    for (let si = 0; si < S; si++) {
      for (const g of gerekli) satir.values[g.m] = v.veri[taban + g.k * S + si] * g.olcek;
      (izinli[si] && passes(satir, rules) ? uyan : kalan).push(si);
    }
    v.ufuklar.forEach((_h, hi) => {
      const getiri = (l: number[]) =>
        l.map((si) => v.veri[taban + (M + hi) * S + si]).filter(Number.isFinite);
      const a = getiri(uyan);
      const b = getiri(kalan);
      if (a.length < EN_AZ_HISSE || b.length < EN_AZ_HISSE) return;
      farklar[hi][di < bol ? 'kesif' : 'sinama'].push(medyan(a) - medyan(b));
    });
  });

  const ufuk: FiltreSonucu['ufuk'] = {};
  v.ufuklar.forEach((h, hi) => {
    const { kesif, sinama } = farklar[hi];
    ufuk[h] = { tum: ozet([...kesif, ...sinama]), kesif: ozet(kesif), sinama: ozet(sinama) };
  });
  const son = farklar[farklar.length - 1];
  return { donem: son.kesif.length + son.sinama.length, ufuk };
}

function ozet(f: number[]): DonemSonucu {
  const onde = f.filter((x) => x > 0).length;
  return {
    gun: f.length,
    isabet: f.length ? onde / f.length : Number.NaN,
    medyanFazla: medyan([...f]),
    p: isaretTesti(onde, f.filter((x) => x !== 0).length),
  };
}

/**
 *  - "onde" / "geride": bütün dönemde belirgin VE iki yarıda da aynı yönde.
 *  - "tekDonem": bütünde belirgin ama yarılardan biri taşımıyor.
 *  - "belirsiz": şanstan ayrılmıyor ya da fark önemsiz.
 *  - "az": yarılardan birinde yeterli dönem yok.
 */
export type FiltreHukmu = 'onde' | 'geride' | 'tekDonem' | 'belirsiz' | 'az';

export function filtreHukmu(u: UfukKarnesi): FiltreHukmu {
  if (Math.min(u.kesif.gun, u.sinama.gun) < EN_AZ_DONEM) return 'az';
  const yon = Math.sign(u.tum.medyanFazla);
  if (!(u.tum.p < ANLAMLILIK) || Math.abs(u.tum.medyanFazla) < PRATIK_ESIK) return 'belirsiz';
  if ([u.kesif, u.sinama].some((d) => d.medyanFazla * yon < PRATIK_ESIK)) return 'tekDonem';
  return yon > 0 ? 'onde' : 'geride';
}

/**
 * Hazır taramaların sırası: geçmişte önde bitirenler, sonra hüküm verilemeyen
 * ve sınanamayanlar (0), en sonda geride kalanlar.
 */
export function siraPuani(s: FiltreSonucu | undefined): number {
  if (!s) return 0;
  const u = s.ufuk[Math.max(...Object.keys(s.ufuk).map(Number))];
  const h = filtreHukmu(u);
  return h === 'onde' || h === 'geride' ? u.tum.medyanFazla : 0;
}

// ── dosya biçimi: yarım duyarlıklı (16 bit) sayılar ─────────────────────────
// 64 gün × 14 sütun × 559 hisse: 1 MB. Duyarlık ~%0,05; filtre eşiği için bol.

const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);

function yarimYaz(x: number): number {
  if (Number.isNaN(x)) return 0x7e00;
  f32[0] = x;
  const b = u32[0];
  const isaret = (b >>> 16) & 0x8000;
  const us = ((b >>> 23) & 0xff) - 112;
  if (us >= 31) return isaret | 0x7bff; // taşan değer en büyük sonlu sayıya
  if (us <= 0) {
    const adim = Math.round(Math.abs(x) * 2 ** 24);
    return isaret | adim;
  }
  // Yuvarlama taşması üsse geçiyor; bit düzeni bunu kendiliğinden doğru yapıyor.
  return isaret | Math.min(0x7bff, (us << 10) + Math.round((b & 0x7fffff) / 8192));
}

export function karneYaz(v: KarneVerisi): Uint8Array {
  const out = new Uint16Array(v.veri.length);
  for (let i = 0; i < out.length; i++) out[i] = yarimYaz(v.veri[i]);
  return new Uint8Array(out.buffer);
}

export function karneOku(
  baslik: Pick<KarneBasligi, 'gunler' | 'semboller' | 'olcutler' | 'ufuklar'>,
  buf: ArrayBuffer,
): KarneVerisi {
  const { gunler, semboller, olcutler, ufuklar } = baslik;
  const ham = new Uint16Array(buf);
  const beklenen = gunler.length * (olcutler.length + ufuklar.length) * semboller.length;
  if (ham.length !== beklenen) throw new Error('karne dosyası başlığıyla uyuşmuyor');
  const veri = new Float32Array(ham.length);
  for (let i = 0; i < ham.length; i++) {
    const h = ham[i];
    const us = (h >>> 10) & 31;
    const kesir = h & 0x3ff;
    const b =
      us === 0 ? kesir * 2 ** -24 : us === 31 ? Number.NaN : (1 + kesir / 1024) * 2 ** (us - 15);
    veri[i] = h & 0x8000 ? -b : b;
  }
  return { gunler, semboller, olcutler, ufuklar, veri };
}

export function isKarneBasligi(x: unknown): x is KarneBasligi {
  const d = x as KarneBasligi | null;
  return (
    !!d && d.version === 1 && Array.isArray(d.gunler) && Array.isArray(d.semboller) && !!d.hazir
  );
}

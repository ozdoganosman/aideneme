import type { Txn } from './ledger';

/**
 * Temettü ve bedelsizlerin portföye etkisi.
 *
 * Fiyat serisi bölünmeye göre DÜZELTİLMİŞ, kullanıcının girdiği işlem ise o
 * günkü gerçek adet ve fiyat. Bedelsiz sayılmayınca %100 bedelsiz alan hisse
 * yarı değerinde, yani %50 zararda görünüyordu; temettü de hiç sayılmıyordu.
 *
 * Veri: scripts/build_sermaye.py (İş Yatırım). Tutarlar o günkü adet başına.
 */
export interface SermayeKaydi {
  /** Alındığı an (unix sn). */
  t: number;
  /** [epoch gün, brüt TL/hisse, net TL/hisse] */
  temettu: [number, number, number][];
  /** [epoch gün, bedelsiz %, bedelli %] */
  artirim: [number, number, number][];
}

export interface SermayeDosyasi {
  generated: number;
  semboller: Record<string, SermayeKaydi>;
}

export function isSermaye(x: unknown): x is SermayeDosyasi {
  const d = x as SermayeDosyasi | null;
  return !!d && typeof d === 'object' && typeof d.semboller === 'object' && d.semboller !== null;
}

/** Deftere işlenen olay: hak kullanım gününde elde olan hisseye uygulanır. */
export interface Olay {
  symbol: string;
  /** Unix saniye (gün başı). */
  date: number;
  tur: 'temettu' | 'bedelsiz';
  /** Temettüde net TL/hisse, bedelsizde oran (1 = %100). */
  deger: number;
}

const GUN = 86400;

/**
 * Portföydeki sembollerin olayları.
 *
 * `sonGun` sembolün elimizdeki SON fiyat günü: ondan sonraki bedelsiz
 * uygulanmıyor, çünkü elimizdeki fiyat o bölünmeyi henüz yansıtmıyor.
 */
export function portfoyOlaylari(
  dosya: SermayeDosyasi | null,
  txns: readonly Txn[],
  sonGun: (symbol: string) => number,
): Olay[] {
  if (!dosya) return [];
  const out: Olay[] = [];
  for (const symbol of new Set(txns.map((t) => t.symbol))) {
    const k = dosya.semboller[symbol];
    if (!k) continue;
    const son = sonGun(symbol);
    for (const [g, , net] of k.temettu)
      if (g <= son && net > 0) out.push({ symbol, date: g * GUN, tur: 'temettu', deger: net });
    for (const [g, bedelsiz] of k.artirim)
      if (g <= son && bedelsiz > 0)
        out.push({ symbol, date: g * GUN, tur: 'bedelsiz', deger: bedelsiz / 100 });
  }
  return out;
}

/** Elde hisse varken yapılmış bedelli: katılıp katılmadığını kullanıcı biliyor. */
export function bedelliler(
  dosya: SermayeDosyasi | null,
  txns: readonly Txn[],
): { symbol: string; date: number; oran: number }[] {
  if (!dosya) return [];
  const ilk = new Map<string, number>();
  for (const t of txns) ilk.set(t.symbol, Math.min(ilk.get(t.symbol) ?? Infinity, t.date));
  return [...ilk].flatMap(([symbol, bas]) =>
    (dosya.semboller[symbol]?.artirim ?? [])
      .filter(([g, , bedelli]) => bedelli > 0 && g * GUN > bas)
      .map(([g, , oran]) => ({ symbol, date: g * GUN, oran })),
  );
}

/**
 * Bölünmeye göre düzeltilmiş fiyatla girilmiş görünen işlemler.
 *
 * Grafikteki eski fiyatı (düzeltilmiş) deftere yazan biri bedelsizi zaten
 * saymış olur; bir daha uygulamak adedi iki kez çoğaltır. İşaret: fiyat o günkü
 * düzeltilmiş kapanışa, olması gereken ham fiyattan daha yakın. Küçük
 * bölünmelerde ikisi ayırt edilemediği için %30'un altı yargılanmıyor.
 */
export function duzeltilmisGorunen(
  txns: readonly Txn[],
  olaylar: readonly Olay[],
  kapanis: (symbol: string, date: number) => number | undefined,
): Txn[] {
  return txns.filter((t) => {
    const carpan = olaylar
      .filter((o) => o.tur === 'bedelsiz' && o.symbol === t.symbol && o.date > t.date)
      .reduce((c, o) => c * (1 + o.deger), 1);
    if (carpan < 1.3) return false;
    const k = kapanis(t.symbol, t.date);
    if (!k || !(k > 0) || !(t.price > 0)) return false;
    return Math.abs(Math.log(t.price / k)) < Math.abs(Math.log(t.price / (k * carpan)));
  });
}

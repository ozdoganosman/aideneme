import { kuralMetrikleri, passes, type Rule, type ScreenRow } from './metrics';

/**
 * GÜNLÜK ÖZET — bir tarama son işlem gününde ne değişti?
 *
 * İki gün de AYNI KODLA, eldeki paketten kuruluyor (zaman makinesi: bugün ve bir
 * önceki işlem günü). Tarayıcı ekranındaki "geçen kaydına göre" farkından ayrı
 * bir soru: orada kullanıcının son işaretlediği an var, burada dün.
 *
 * Bilanço ölçütleri iki günde de bugünkü tabloyla hesaplanıyor; değişen yalnız
 * fiyat. Yeni gelen tablolar özetin kendi bölümünde.
 */
export interface TaramaFarki {
  /** Bugün uyan sembol sayısı. */
  uyan: number;
  giren: string[];
  cikan: string[];
  /** Dün uyuyordu, bugün ölçülemiyor: "çıktı" denemez. */
  olculemeyen: string[];
}

export function taramaFarki(
  tanim: { rules: Rule[]; sectors?: string[] },
  bugun: readonly ScreenRow[],
  dun: readonly ScreenRow[],
): TaramaFarki {
  const sektor = tanim.sectors?.length ? new Set(tanim.sectors) : null;
  const uyar = (r: ScreenRow) =>
    (!sektor || (r.sector !== undefined && sektor.has(r.sector))) && passes(r, tanim.rules);
  const once = new Set(dun.filter(uyar).map((r) => r.symbol));
  const simdi = new Map(bugun.map((r) => [r.symbol, r]));
  const out: TaramaFarki = { uyan: 0, giren: [], cikan: [], olculemeyen: [] };
  for (const r of bugun) {
    if (!uyar(r)) continue;
    out.uyan++;
    if (!once.has(r.symbol)) out.giren.push(r.symbol);
  }
  const olcutler = tanim.rules.flatMap(kuralMetrikleri);
  for (const s of once) {
    const r = simdi.get(s);
    if (r && uyar(r)) continue;
    const olculdu = r && olcutler.every((m) => Number.isFinite(r.values[m]));
    (olculdu ? out.cikan : out.olculemeyen).push(s);
  }
  const sirala = (l: string[]) => l.sort((a, b) => a.localeCompare(b, 'tr'));
  sirala(out.giren);
  sirala(out.cikan);
  sirala(out.olculemeyen);
  return out;
}

/**
 * Bilanço dönemi ne kadar güncel?
 *
 * Python eşi: scripts/build_fundamentals.py `beklenen_donem` — aynı kural.
 * İlk bilançolar çeyrek bittikten ~25 gün sonra geliyor; o güne kadar
 * "beklenen" hâlâ bir önceki çeyrektir.
 */
const GUN_MS = 86_400_000;
const ILK_ACIKLAMA_GUN = 25;

/** "2026/9" → sıralanabilir sayı. Tanınmayan biçimde NaN. */
export function donemSirasi(donem: string): number {
  const m = /^(\d{4})\/(\d{1,2})/.exec(donem);
  return m ? Number(m[1]) * 12 + Number(m[2]) : Number.NaN;
}

export function beklenenDonem(simdiMs: number): string {
  const t = new Date(simdiMs);
  const yil = t.getUTCFullYear();
  const ceyrek = Math.floor(t.getUTCMonth() / 3); // bu yıl biten çeyrek sayısı
  const yaz = (c: number) => (c > 0 ? `${yil}/${c * 3}` : `${yil - 1}/${12 + c * 3}`);
  const gecen = (simdiMs - Date.UTC(yil, ceyrek * 3, 1)) / GUN_MS;
  return yaz(gecen >= ILK_ACIKLAMA_GUN ? ceyrek : ceyrek - 1);
}

export function bilancoEski(donem: string, simdiMs: number): boolean {
  return donemSirasi(donem) < donemSirasi(beklenenDonem(simdiMs));
}

/** Kaç şirkette beklenen dönem var, kaçı daha eski? */
export function bilancoKapsami(
  semboller: Record<string, { period: string }>,
  simdiMs: number,
): { donem: string; guncel: number; eski: number } {
  const donem = beklenenDonem(simdiMs);
  let guncel = 0;
  let eski = 0;
  for (const s of Object.values(semboller)) {
    if (bilancoEski(s.period, simdiMs)) eski++;
    else guncel++;
  }
  return { donem, guncel, eski };
}

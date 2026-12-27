import tufe from './tufe.json';

/**
 * TÜFE — resmî aylık veriden (TÜİK, TCMB yayını; üretici: scripts/build_tufe.py).
 *
 * Önceden burada elle yazılmış YILLIK bir tablo vardı ve son iki satırı
 * tahmindi (2025: %32, 2026: %26). Resmî veri 2025 için %30,89; 2026'nın ilk 11
 * ayı tek başına %28,92. Reel getiriler bu tabloya dayanıyordu.
 *
 * İki uçta resmî aylık oran yok:
 *  - Son yayımlanan aydan sonrası: son 12 ayın ortalama hızı. TÜFE ertesi ayın
 *    başında açıklandığı için bu normalde birkaç hafta. Ekran bunu söylüyor
 *    (`TUFE_SON_AY`).
 *  - 2005 öncesi: yıl sonu oranı, yılın aylarına eşit dağıtılmış.
 */
const AYLAR = tufe.aylar as unknown as Record<string, [yillik: number, aylik: number]>;

const YILLIK_2005_ONCESI: Record<number, number> = {
  2000: 39.0,
  2001: 68.5,
  2002: 29.7,
  2003: 18.36,
  2004: 9.35,
};

const GUN = 86400;
const anahtar = (yil: number, ay0: number) => `${yil}-${String(ay0 + 1).padStart(2, '0')}`;

/** Resmî oranı yayımlanmış son ay: "2026-11". */
export const TUFE_SON_AY = Object.keys(AYLAR).sort().at(-1)!;

const SON_HIZ = 1 + AYLAR[TUFE_SON_AY][0] / 100;

/** Bir ayın fiyat çarpanı (1,0111 = o ay %1,11). */
export function aylikCarpan(yil: number, ay0: number): number {
  const resmi = AYLAR[anahtar(yil, ay0)];
  if (resmi) return 1 + resmi[1] / 100;
  const yillik = yil < 2005 ? 1 + YILLIK_2005_ONCESI[Math.max(2000, yil)] / 100 : SON_HIZ;
  return yillik ** (1 / 12);
}

/**
 * İki an arasındaki birikimli TÜFE çarpanı (1,42 = fiyatlar %42 arttı).
 * Ay içinde oran günlere eşit dağıtılıyor.
 */
export function inflationFactor(fromUnix: number, toUnix: number): number {
  if (!(toUnix > fromUnix)) return 1;
  let log = 0;
  const bas = new Date(fromUnix * 1000);
  let yil = bas.getUTCFullYear();
  let ay = bas.getUTCMonth();
  for (;;) {
    const ayBasi = Date.UTC(yil, ay, 1) / 1000;
    if (ayBasi >= toUnix) break;
    const ayGunu = new Date(Date.UTC(yil, ay + 1, 0)).getUTCDate();
    const sure = Math.min(toUnix, ayBasi + ayGunu * GUN) - Math.max(fromUnix, ayBasi);
    log += (Math.log(aylikCarpan(yil, ay)) * sure) / (ayGunu * GUN);
    if (++ay === 12) {
      ay = 0;
      yil++;
    }
  }
  return Math.exp(log);
}

/** Verilen ana kadarki hesapta resmî oranı henüz çıkmamış ay var mı? */
export function tufeTahminli(toUnix: number): boolean {
  const [y, a] = TUFE_SON_AY.split('-').map(Number);
  return toUnix > Date.UTC(y, a, 1) / 1000;
}

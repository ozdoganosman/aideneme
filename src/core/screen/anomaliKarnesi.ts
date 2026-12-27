import type { Bundle } from '../data/pack';
import {
  ANOMALI_VARSAYILAN,
  anomaliGunu,
  anomaliIzgarasi,
  type AnomaliAyar,
  type AnomaliSatiri,
  type AnomaliTuru,
} from './anomali';

/**
 * ANOMALİNİN KARNESİ — "olağandışı" işe yarıyor mu?
 *
 * Anomali radarı "bugün kim olağandışı" diyor ve "olağandışı ≠ fırsat" diye
 * uyarıyor. Uyarı doğru ama eksik: kullanıcı haklı olarak "peki GEÇMİŞTE bu
 * listeye düşenler sonra ne yaptı?" diye soruyor. Bu modül o soruyu veriyle
 * cevaplıyor: paketteki geçmiş her gün için radarı O GÜNE kuruyor (o güne
 * kadarki veriyle, sonrasına bakmadan), listeye düşen hisselerin sonraki
 * h gündeki getirisini aynı günün piyasa medyanıyla kıyaslıyor.
 *
 * YÖN AYRI. Yukarı boşluk ile aşağı boşluk aynı şey değil; tek kovada
 * toplansa birbirini götürür. Boşluk ve kopma işaretine göre ikiye bölünüyor.
 *
 * GİRİŞ O GÜNÜN KAPANIŞI. Sinyal gün sonunda görünür oluyor (kopma ve hacim
 * zaten kapanışta belli); daha erken giriş ileriye bakmak olurdu.
 *
 * FAZLA GETİRİ, HAM GETİRİ DEĞİL. Piyasanın yükseldiği bir dönemde her liste
 * "kazandırır". Olayın getirisinden aynı günün (aynı ufuktaki) piyasa medyanı
 * çıkarılıyor.
 *
 * ANLAMLILIK GÜN ÜZERİNDEN. Aynı günün olayları bağımsız değil (şok gününde
 * 30 hisse birlikte düşer); olay sayısıyla hesaplanan p-değeri sahte bir
 * kesinlik verirdi. İşaret testi, gün başına MEDYAN FARKIN işaretleri üzerinden;
 * fark = olayın fazla getirisi − aynı hissenin sıradan günlerinin medyanı.
 * Önce kontrol düşülmeden, gün ORTALAMASI sınanıyordu: getiriler sağa çarpık
 * olduğu için ortalama medyandan sistematik yüksek ve korelasyon kırılması,
 * sıradan günlerinden 0,03 puan farkla p = 0,001 alıyordu. Üst üste binen
 * pencereler yüzünden p hâlâ biraz iyimser — arayüz bunu söylüyor.
 *
 * SONRADAN DA TUTTU MU. On iki sonuç (6 kova × 2 ufuk) aynı veride sınanınca
 * birkaçı şansla "anlamlı" çıkar. Eylül 2026'da öne çıkan en güçlü bulgu (aşağı
 * boşluk, 20 gün: −3,1 puan, p < 0,001) sonraki 69 günde −1,9'a indi, p = 0,88.
 * Bu yüzden dönem ikiye bölünüyor: KEŞİF yalnızca ilk kısmı görüyor, SINAMA
 * sonrasını. Keşifteki olayın sonucu da bölme gününden önce bitmiş olmalı;
 * yoksa sınama döneminin getirisi keşfe sızardı.
 *
 * HAYATTA KALMA YANLILIĞI. Paket bugün işlem gören sembolleri taşıyor;
 * aradan kotasyondan çıkanlar yok. Arayüz bunu da söylüyor.
 *
 * YAYGIN SİNYAL SAYILMIYOR. Panelde olduğu gibi: o gün piyasanın ≥%10'unda
 * tetiklenen sinyal bir piyasa olayı; o günün o kovasına olay yazılmıyor.
 */

export type KarneKovasi =
  'hacim' | 'boslukYukari' | 'boslukAsagi' | 'kopmaYukari' | 'kopmaAsagi' | 'korelasyon';

export const KARNE_KOVALARI: readonly KarneKovasi[] = [
  'hacim',
  'boslukYukari',
  'boslukAsagi',
  'kopmaYukari',
  'kopmaAsagi',
  'korelasyon',
];

export interface UfukSonucu {
  /** Ölçülebilen olay sayısı (ileri getirisi hesaplanabilen). */
  n: number;
  /** Olayların fazla getirisinin medyanı (yüzde puan). */
  medyanFazla: number;
  /**
   * Olayların fazla getirisinin ORTALAMASI, piyasa ortalamasına göre. Medyan
   * "tipik hisse"yi, ortalama "hepsini eşit alsaydın"ı söylüyor; getiriler sağa
   * çarpık olduğu için ikisi ters işaretli olabiliyor.
   */
  ortalamaFazla: number;
  /** Fazla getirisi pozitif olan olayların payı (0–1). */
  isabet: number;
  /** Olay olan gün sayısı — anlamlılık bunun üzerinden. */
  gun: number;
  /** Gün başına medyan farkın (fazla − sıradan gün) işaret testi, iki yönlü. */
  p: number;
  /**
   * KONTROL: aynı hisselerin (olay ağırlığıyla) SIRADAN günlerdeki medyan
   * fazla getirisi. Olay medyanı bundan belirgin farklı değilse sonuç "bu
   * hisseler zaten böyle" demektir, sinyalin etkisi değil.
   */
  kontrolFazla: number;
}

export interface KarneSatiri {
  kova: KarneKovasi;
  /** Toplam olay (ufuktan bağımsız; ileri getirisi ölçülemeyenler dahil). */
  olay: number;
  /** Bütün dönem. */
  ufuk: Record<number, UfukSonucu>;
  /** Dönemin ilk kısmı: bulgu yalnızca buradan seçilir. */
  kesif: Record<number, UfukSonucu>;
  /** Kalan kısım: seçimde hiç kullanılmadı. */
  sinama: Record<number, UfukSonucu>;
}

/** Hüküm için gereken en az olay; altı "az örnek". */
export const EN_AZ_OLAY = 30;
export const ANLAMLILIK = 0.05;
/**
 * Pratik eşik (yüzde puan): olay medyanı, aynı hisselerin sıradan günlerinden
 * en az bu kadar ayrışmalı. p küçük ama fark sıfıra yakınsa bulgu değildir.
 */
export const PRATIK_ESIK = 0.5;

export function fark(u: UfukSonucu): number {
  return u.medyanFazla - u.kontrolFazla;
}

/** Keşif dönemi bu sonucu "belirgin" sayıyor mu? */
export function belirgin(u: UfukSonucu): boolean {
  return u.n >= EN_AZ_OLAY && u.p < ANLAMLILIK && Math.abs(fark(u)) >= PRATIK_ESIK;
}

/**
 * Keşifte belirgin çıkan sonuç sonradan da tuttu mu?
 *  - "tuttu": aynı yön, yine belirgin.
 *  - "zayif": aynı yön ve büyüklük, ama örnek ya da p yetmiyor — kanıt değil.
 *  - "tutmadi": yön döndü ya da fark pratik eşiğin altına indi.
 *  - "olculemedi": sınama döneminde olay yok.
 */
export type Hukum = 'tuttu' | 'zayif' | 'tutmadi' | 'olculemedi';

export function sinamaHukmu(kesif: UfukSonucu, sinama: UfukSonucu): Hukum {
  if (sinama.n === 0 || !Number.isFinite(fark(sinama))) return 'olculemedi';
  const ayniYon = Math.sign(fark(sinama)) === Math.sign(fark(kesif));
  if (!ayniYon || Math.abs(fark(sinama)) < PRATIK_ESIK) return 'tutmadi';
  return belirgin(sinama) ? 'tuttu' : 'zayif';
}

export interface AnomaliKarnesi {
  ufuklar: number[];
  /** Değerlendirilen ilk ve son gün (epoch gün). */
  basGun: number;
  sonGun: number;
  degerlendirilenGun: number;
  /** Keşif bu günde bitiyor, sınama ertesi gün başlıyor (epoch gün). */
  bolmeGunu: number;
  satirlar: KarneSatiri[];
}

export interface KarneSecenek {
  ufuklar?: number[];
  /** Keşfe ayrılan pay. */
  kesifPay?: number;
  ayar?: Partial<AnomaliAyar>;
}

/** Olayın hangi kovalara düştüğü (yaygın sinyaller hariç). */
function kovalar(s: AnomaliSatiri, yaygin: Record<AnomaliTuru, boolean>): KarneKovasi[] {
  const out: KarneKovasi[] = [];
  for (const t of s.tetikler) {
    if (yaygin[t]) continue;
    if (t === 'hacim') out.push('hacim');
    else if (t === 'korelasyon') out.push('korelasyon');
    else if (t === 'bosluk') out.push(s.bosluk >= 0 ? 'boslukYukari' : 'boslukAsagi');
    else out.push(s.kopma >= 0 ? 'kopmaYukari' : 'kopmaAsagi');
  }
  return out;
}

function medyan(d: number[]): number {
  if (d.length === 0) return Number.NaN;
  const s = [...d].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * İki yönlü işaret testi: n denemede k başarı, p = 0,5 altında.
 * Kesin binom — log uzayında, n birkaç yüzü geçmiyor.
 */
export function isaretTesti(k: number, n: number): number {
  if (n <= 0) return Number.NaN;
  const uc = Math.min(k, n - k);
  // log C(n, i) artımlı: C(n,i+1) = C(n,i)·(n−i)/(i+1)
  let logC = 0;
  let toplam = 0;
  const log2n = n * Math.LN2;
  for (let i = 0; i <= uc; i++) {
    toplam += Math.exp(logC - log2n);
    logC += Math.log(n - i) - Math.log(i + 1);
  }
  return Math.min(1, 2 * toplam);
}

export function anomaliKarnesi(
  paket: Bundle,
  sektorler: Record<string, string> | null,
  secenek: KarneSecenek = {},
): AnomaliKarnesi {
  const ufuklar = [...(secenek.ufuklar ?? [5, 20])].sort((a, b) => a - b);
  const ayar = { ...ANOMALI_VARSAYILAN, ...secenek.ayar };
  const bars = paket.bars;
  const S = paket.names.length;
  const iz = anomaliIzgarasi(paket, sektorler, ayar, 0);

  // Değerlendirme aralığı: z için en az `pencere` günlük geçmiş; en kısa
  // ufuk kadar gelecek. Uzun ufuk erken bitiyor — her ufuk kendi n'ini taşıyor.
  const ilk = Math.max(1, ayar.pencere);
  const sonD = bars - 1 - ufuklar[0];

  // İleri getiri: d kapanışından d+h'ye kadarki SON sonlu kapanışa.
  // (Sembol d+h'de işlem görmediyse o güne kadarki son fiyat.)
  const ileri = (si: number, d: number, h: number): number => {
    const k0 = paket.closeAt(si, d);
    if (!(k0 > 0) || d + h >= bars) return Number.NaN;
    for (let j = d + h; j > d; j--) {
      const k = paket.closeAt(si, j);
      if (k > 0) return (k / k0 - 1) * 100;
    }
    return Number.NaN;
  };

  // Piyasa ORTALAMASI (d, h) — ortalama sütununun tabanı; medyanla kıyaslansa
  // çarpıklık yüzünden her liste "kazandırır" görünürdü.
  const ortOnbellek = new Map<number, number>();
  const tabanOrt = (d: number, h: number): number => {
    const anahtar = d * 1000 + h;
    const var_ = ortOnbellek.get(anahtar);
    if (var_ !== undefined) return var_;
    let t = 0;
    let n = 0;
    for (let si = 0; si < S; si++) {
      const v = ileri(si, d, h);
      if (Number.isFinite(v)) {
        t += v;
        n++;
      }
    }
    const m = n ? t / n : Number.NaN;
    ortOnbellek.set(anahtar, m);
    return m;
  };

  // Piyasa medyanı (d, h) — o gün işlem görmüş herkes. Önbellekli.
  const tabanOnbellek = new Map<number, number>();
  const taban = (d: number, h: number): number => {
    const anahtar = d * 1000 + h;
    const var_ = tabanOnbellek.get(anahtar);
    if (var_ !== undefined) return var_;
    const r: number[] = [];
    for (let si = 0; si < S; si++) {
      const v = ileri(si, d, h);
      if (Number.isFinite(v)) r.push(v);
    }
    const m = medyan(r);
    tabanOnbellek.set(anahtar, m);
    return m;
  };

  const kesifSon = ilk + Math.floor((sonD - ilk + 1) * (secenek.kesifPay ?? 0.6)) - 1;

  // Olaylar bir kez toplanıyor; dönemler aynı listeden süzülüyor.
  const olaylar: { d: number; si: number; kova: KarneKovasi }[] = [];
  const indeks = new Map(paket.names.map((ad, i) => [ad, i]));
  let degerlendirilen = 0;
  for (let d = ilk; d <= sonD; d++) {
    degerlendirilen++;
    const r = anomaliGunu(iz, d, ayar);
    for (const satir of r.satirlar) {
      const si = indeks.get(satir.symbol)!;
      for (const kova of kovalar(satir, r.yaygin)) olaylar.push({ d, si, kova });
    }
  }

  /**
   * Bir dönemin sonuçları: giriş günü [bas, son] içinde ve `sonuc` verildiyse
   * getirisi o günde ya da önce tamamlanmış olaylar.
   *
   * KONTROL — aynı dönemde sembolün TÜM günlerindeki fazla getirisinin medyanı.
   * Gerçek veride ilk karnede altı kovanın altısı da negatif çıktı; ilk şüphe
   * "listeye oynak hisseler düşüyor, oynak hissenin medyanı düşük" idi. Bu
   * sütun o ayrımı kalıcı kılıyor.
   */
  const donem = (bas: number, son: number, sonuc = bars - 1) => {
    const kontrolOnbellek = new Map<number, number>();
    const kontrol = (si: number, h: number): number => {
      const anahtar = si * 1000 + h;
      const var_ = kontrolOnbellek.get(anahtar);
      if (var_ !== undefined) return var_;
      const r: number[] = [];
      for (let d = bas; d <= Math.min(son, sonuc - h); d++) {
        const g = ileri(si, d, h);
        if (!Number.isFinite(g)) continue;
        const t = taban(d, h);
        if (Number.isFinite(t)) r.push(g - t);
      }
      const m = medyan(r);
      kontrolOnbellek.set(anahtar, m);
      return m;
    };
    return (kova: KarneKovasi): Record<number, UfukSonucu> => {
      const out: Record<number, UfukSonucu> = {};
      for (const h of ufuklar) {
        const fazla: number[] = [];
        const kont: number[] = [];
        let ortToplam = 0;
        const gunluk = new Map<number, number[]>();
        for (const o of olaylar) {
          if (o.kova !== kova || o.d < bas || o.d > son || o.d + h > sonuc) continue;
          const g = ileri(o.si, o.d, h);
          const t = Number.isFinite(g) ? taban(o.d, h) : Number.NaN;
          const k = kontrol(o.si, h);
          if (!Number.isFinite(g) || !Number.isFinite(t) || !Number.isFinite(k)) continue;
          fazla.push(g - t);
          kont.push(k);
          ortToplam += g - tabanOrt(o.d, h);
          const liste = gunluk.get(o.d);
          if (liste) liste.push(g - t - k);
          else gunluk.set(o.d, [g - t - k]);
        }
        let yukari = 0;
        let isaretli = 0;
        for (const farklar of gunluk.values()) {
          const m = medyan(farklar);
          if (m > 0) yukari++;
          if (m !== 0) isaretli++;
        }
        out[h] = {
          n: fazla.length,
          medyanFazla: medyan(fazla),
          ortalamaFazla: fazla.length ? ortToplam / fazla.length : Number.NaN,
          isabet: fazla.length ? fazla.filter((x) => x > 0).length / fazla.length : Number.NaN,
          gun: gunluk.size,
          p: isaretTesti(yukari, isaretli),
          kontrolFazla: medyan(kont),
        };
      }
      return out;
    };
  };

  const tum = donem(ilk, sonD);
  const kesif = donem(ilk, kesifSon, kesifSon);
  const sinama = donem(kesifSon + 1, sonD);
  const satirlar: KarneSatiri[] = KARNE_KOVALARI.map((kova) => ({
    kova,
    olay: olaylar.filter((o) => o.kova === kova).length,
    ufuk: tum(kova),
    kesif: kesif(kova),
    sinama: sinama(kova),
  }));

  return {
    ufuklar,
    basGun: ilk <= sonD ? paket.days[ilk] : Number.NaN,
    sonGun: ilk <= sonD ? paket.days[sonD] : Number.NaN,
    degerlendirilenGun: degerlendirilen,
    bolmeGunu: kesifSon >= ilk ? paket.days[kesifSon] : Number.NaN,
    satirlar,
  };
}

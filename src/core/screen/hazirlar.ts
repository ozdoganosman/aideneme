import type { Rule } from './metrics';

/** Ölçüt → {en az, en çok}. Boş alan sınır KOYMUYOR. */
export type Araliklar = Record<string, { min?: number; max?: number }>;

/**
 * Hazır filtreler.
 *
 * Boş bir filtre paneli "ne arayacağım?" sorusunu cevaplamıyor; eşik bilmek
 * kullanıcının işi. Radar "bugün ne oluyor" diye bakılan bir yüzey; bir tıkla
 * kurulan üç dört soru onu kullanılır yapıyor.
 *
 * `core`'da, çünkü karneleri dağıtımda hesaplanıyor (scripts/build-karne.mjs).
 */
export const HAZIRLAR: { ad: string; aciklama: string; araliklar: Araliklar }[] = [
  {
    ad: 'Hacim patlaması',
    aciklama: 'Bugünkü hacmi son 20 barın ortalamasının iki katını geçenler',
    araliklar: { volRatio: { min: 2 } },
  },
  {
    ad: 'Yükselen trend',
    aciklama: 'Fiyat hızlı EMA üstünde ve trend gücü (ADX) 25 üzeri',
    araliklar: { emaFastGap: { min: 0 }, adx: { min: 25 } },
  },
  {
    ad: 'Zirveye yakın',
    aciklama: '250 barlık zirveden en çok %5 uzakta',
    araliklar: { fromHigh: { min: -5 } },
  },
  {
    ad: 'Ucuz ve kârlı',
    aciklama: 'F/K 10 altı ve özkaynak kârlılığı %15 üzeri',
    araliklar: { pe: { max: 10 }, roe: { min: 15 } },
  },
  {
    ad: 'Karne: sağlam',
    aciklama: 'Kârlılık ve borçluluk başlıklarının ikisi de %60 üzeri',
    araliklar: { karneKarlilik: { min: 60 }, karneBorc: { min: 60 } },
  },
];

/** Aralıkları tarama motorunun kural biçimine çevirir. */
export function araliklarKurallara(araliklar: Araliklar): Rule[] {
  const out: Rule[] = [];
  for (const [metric, { min, max }] of Object.entries(araliklar)) {
    const altVar = Number.isFinite(min as number);
    const ustVar = Number.isFinite(max as number);
    if (altVar && ustVar) out.push({ metric, op: 'between', a: min as number, b: max as number });
    else if (altVar) out.push({ metric, op: 'gt', a: min as number });
    else if (ustVar) out.push({ metric, op: 'lt', a: max as number });
  }
  return out;
}

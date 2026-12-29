import { describe, expect, it } from 'vitest';
import { DAY_SECONDS } from '../data/pack';
import { emptyCandles, type Candles } from '../data/types';
import {
  KARNE_OLCUTLERI,
  filtreHukmu,
  filtreKarnesi,
  isKarneBasligi,
  karneOku,
  karneVerisi,
  karneYaz,
  sinanabilir,
  siraPuani,
  type DonemSonucu,
  type KarneVerisi,
} from './filtreKarnesi';
import { metricsFor } from './metrics';

/** Elle kurulmuş karne: tek ölçüt (rsi), hisse × gün getirileri verilen işlevden. */
function kur(gun: number, hisse: number, getiri: (d: number, s: number) => number): KarneVerisi {
  const veri = new Float32Array(gun * 3 * hisse);
  for (let d = 0; d < gun; d++)
    for (let s = 0; s < hisse; s++) {
      veri[d * 3 * hisse + s] = s; // rsi = hisse sırası
      veri[(d * 3 + 1) * hisse + s] = getiri(d, s) / 2;
      veri[(d * 3 + 2) * hisse + s] = getiri(d, s);
    }
  return {
    gunler: Array.from({ length: gun }, (_, i) => 19000 + i * 28),
    semboller: Array.from({ length: hisse }, (_, i) => `H${i}`),
    olcutler: ['rsi'],
    ufuklar: [5, 20],
    veri,
  };
}
const ustYari = [{ metric: 'rsi', op: 'gt' as const, a: 4.5 }];

describe('filtre karnesi', () => {
  it('iki dönemde de önde bitiren filtre "onde"; fark aynı günün kalanına göre', () => {
    // Piyasa her gün farklı yönde; uyanlar her gün 3 puan önde.
    const v = kur(40, 10, (d, s) => (d % 7) * 10 - 30 + (s > 4 ? 3 : 0));
    const s = filtreKarnesi(v, ustYari);
    expect(s.donem).toBe(40);
    expect(s.ufuk[20].tum.medyanFazla).toBeCloseTo(3);
    expect(s.ufuk[5].tum.medyanFazla).toBeCloseTo(1.5);
    expect(s.ufuk[20].kesif.gun).toBe(24);
    expect(s.ufuk[20].sinama.gun).toBe(16);
    expect(filtreHukmu(s.ufuk[20])).toBe('onde');
    expect(siraPuani(s)).toBeCloseTo(3);
  });

  it('fark yalnızca ilk dönemdeyse "tekDonem", sıralamada öne geçmez', () => {
    const v = kur(40, 10, (d, s) => (s > 4 ? (d < 34 ? 3 : 3) * (d < 24 ? 1 : 0.05) : 0));
    const s = filtreKarnesi(v, ustYari);
    expect(filtreHukmu(s.ufuk[20])).toBe('tekDonem');
    expect(siraPuani(s)).toBe(0);
  });

  it('geride kalan, belirsiz ve az örnekli filtre', () => {
    const geride = filtreKarnesi(
      kur(40, 10, (_d, s) => (s > 4 ? -2 : 0)),
      ustYari,
    );
    expect(filtreHukmu(geride.ufuk[20])).toBe('geride');
    expect(siraPuani(geride)).toBeCloseTo(-2);
    const belirsiz = filtreKarnesi(
      kur(40, 10, (d, s) => (s > 4 ? (d % 2 ? 2 : -2) : 0)),
      ustYari,
    );
    expect(filtreHukmu(belirsiz.ufuk[20])).toBe('belirsiz');
    const az = filtreKarnesi(
      kur(10, 10, () => 1),
      ustYari,
    );
    expect(filtreHukmu(az.ufuk[20])).toBe('az');
    // Tek hisse bulan dönem sayılmıyor.
    const tek = filtreKarnesi(
      kur(40, 10, () => 1),
      [{ metric: 'rsi', op: 'gt', a: 8.5 }],
    );
    expect(tek.donem).toBe(0);
    expect(tek.ufuk[20].tum.medyanFazla).toBeNaN();
    expect(siraPuani(undefined)).toBe(0);
  });

  it('sektör süzgeci uyanları daraltır, kalanlar kıyasta kalır', () => {
    const v = kur(40, 10, (_d, s) => (s === 9 || s === 8 || s === 7 ? 5 : 0));
    const s = filtreKarnesi(v, [], (ad) => ['H7', 'H8', 'H9'].includes(ad));
    expect(s.ufuk[20].tum.medyanFazla).toBeCloseTo(5);
  });

  it('karnede olmayan ölçütler ayrılıyor; kıyasın iki tarafı da aranıyor', () => {
    const r = sinanabilir({ olcutler: [...KARNE_OLCUTLERI] }, [
      { metric: 'rsi', op: 'gt', a: 50 },
      { metric: 'pe', op: 'lt', a: 10 },
      { metric: 'chg5', op: 'gt', a: 0, karsiMetrik: 'last' },
      { metric: 'chg5', op: 'gt', a: 0, karsiMetrik: 'chg21' },
    ]);
    expect(r.var.map((x) => x.karsiMetrik ?? x.metric)).toEqual(['rsi', 'chg21']);
    expect(r.yok).toHaveLength(2);
  });

  it('hüküm eşikleri: anlamlı ama önemsiz fark bulgu değil', () => {
    const d = (medyanFazla: number, p = 0.001, gun = 20): DonemSonucu => ({
      gun,
      isabet: 0.8,
      medyanFazla,
      p,
    });
    expect(filtreHukmu({ tum: d(0.3), kesif: d(0.3), sinama: d(0.3) })).toBe('belirsiz');
    expect(filtreHukmu({ tum: d(2, 0.2), kesif: d(2), sinama: d(2) })).toBe('belirsiz');
    expect(filtreHukmu({ tum: d(-2), kesif: d(-2), sinama: d(1) })).toBe('tekDonem');
  });
});

describe('karne dosyası', () => {
  /** 400 iş günü, `hiz` günlük artış; `bas` gününde listelenmiş. */
  const seri = (hiz: number, bas = 0, son = 400): Candles => {
    const c = emptyCandles(son - bas);
    for (let i = bas; i < son; i++) {
      const j = i - bas;
      const g = 19000 + Math.floor(i / 5) * 7 + (i % 5);
      const k = 100 * (1 + hiz) ** i;
      c.time[j] = g * DAY_SECONDS;
      c.open[j] = c.high[j] = c.low[j] = c.close[j] = k;
      c.volume[j] = 1e7 + i;
    }
    return c;
  };

  it('ölçütler o günkü kesik seriden, getiriler sonraki 5/20 işlem gününden', () => {
    const a = seri(0.001);
    const v = karneVerisi(
      new Map([
        ['A', a],
        ['B', seri(-0.001)],
        // Yarı yolda işlemi durmuş: son günlerde ne ölçüt ne getiri olmalı.
        ['C', seri(0, 0, 330)],
        ['D', seri(0.002, 390)],
      ]),
    );
    expect(v.gunler).toHaveLength(7); // 379, 359, … 259
    const S = 4;
    const K = v.olcutler.length + 2;
    const son = 6 * K * S;
    const al = (k: number, s: number) => v.veri[son + k * S + s];
    const kesik = (() => {
      const c = seri(0.001, 130, 380);
      return metricsFor('A', c)!.values;
    })();
    v.olcutler.forEach((m, k) => {
      const beklenen = kesik[m as 'rsi'] / (m === 'turnover' ? 1e6 : 1);
      expect(al(k, 0)).toBeCloseTo(beklenen, 3);
    });
    expect(al(12, 0)).toBeCloseTo((1.001 ** 5 - 1) * 100, 3);
    expect(al(13, 1)).toBeCloseTo((0.999 ** 20 - 1) * 100, 3);
    expect(al(0, 2)).toBeNaN(); // işlemi durmuş
    expect(al(0, 3)).toBeNaN(); // henüz listelenmemiş
    expect(karneVerisi(new Map([['A', seri(0, 0, 100)]])).gunler).toEqual([]);
  });

  it('yarım duyarlıklı biçim: gidiş dönüş, NaN, sıfır, eksi, taşma', () => {
    const veri = Float32Array.of(0, -0.5, 70.03, Number.NaN, 1e9, 1e-6, -1234.5, 2047.9);
    const v: KarneVerisi = {
      gunler: [1],
      semboller: ['A', 'B'],
      olcutler: ['rsi', 'adx'],
      ufuklar: [5, 20],
      veri,
    };
    const bin = karneYaz(v);
    const geri = karneOku(v, bin.buffer as ArrayBuffer).veri;
    expect(geri[0]).toBe(0);
    expect(geri[1]).toBe(-0.5);
    expect(geri[2]).toBeCloseTo(70.03, 1);
    expect(geri[3]).toBeNaN();
    expect(geri[4]).toBe(65504);
    expect(geri[5]).toBeCloseTo(1e-6, 7);
    expect(geri[6]).toBe(-1235); // 1024 üstünde adım 1
    expect(geri[7]).toBe(2048);
    expect(() => karneOku({ ...v, gunler: [1, 2] }, bin.buffer as ArrayBuffer)).toThrow(
      'uyuşmuyor',
    );
  });

  it('başlık biçimi', () => {
    expect(isKarneBasligi({ version: 1, gunler: [], semboller: [], hazir: {} })).toBe(true);
    expect(isKarneBasligi({ version: 2 })).toBe(false);
    expect(isKarneBasligi(null)).toBe(false);
  });
});

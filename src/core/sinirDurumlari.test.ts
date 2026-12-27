import { describe, expect, it } from 'vitest';
import { emptyCandles } from './data/types';
import { TUFE_SON_AY, aylikCarpan, inflationFactor, tufeTahminli } from './data/inflation';
import { isSnapshot } from './fundamentals/types';
import { olcutTanimi, type GostergeOlcutu } from './screen/indikatorOlcut';
import { flowByCluster, summarizePulse, type PulseRow } from './screen/pulse';
import { compositeSeries, rotationBySector, UNCLASSIFIED } from './screen/sectors';
import { cagr, drawdown, realCagr, summarize } from './stats/summary';

/**
 * SINIR DURUMLARI — boş, bozuk ve sıfıra bölünen girdiler.
 *
 * Ürünün kuralı: ölçülemeyen değer NaN kalır, 0 ya da Infinity uydurulmaz.
 * Her modülün kendi testi asıl davranışı sınıyor; buradakiler o kuralın
 * unutulmaya en yatkın köşeleri.
 */
const satir = (ek: Partial<PulseRow>): PulseRow => ({
  symbol: 'A',
  last: 10,
  changePct: 0,
  value: 0,
  fromHigh: 0,
  fromLow: 0,
  newHigh: false,
  newLow: false,
  bars: 100,
  ...ek,
});

describe('boş ve bozuk girdi', () => {
  it('anlık görüntü doğrulaması: biçimi tutmayan her şey reddediliyor', () => {
    expect(isSnapshot({ version: 1, generated: 1, symbols: {} })).toBe(true);
    for (const bozuk of [
      null,
      'x',
      {},
      { version: 2, generated: 1, symbols: {} },
      { version: 1 },
    ]) {
      expect(isSnapshot(bozuk)).toBe(false);
    }
  });

  it('nabız özeti: satır yoksa ve herkes yataysa oranlar NaN', () => {
    expect(summarizePulse([]).medianChangePct).toBeNaN();
    const yatay = summarizePulse([satir({}), satir({ symbol: 'B', changePct: Number.NaN })]);
    expect(yatay.unchanged).toBe(1);
    expect(yatay.breadthPct).toBeNaN();
    expect(yatay.flowPct).toBeNaN();
  });

  it('nabız özeti: çift sayıda sembolde medyan ortadaki ikisinin ortalaması', () => {
    const r = summarizePulse([
      satir({ changePct: 1, value: 10, newHigh: true }),
      satir({ changePct: -3, value: 30, newLow: true }),
    ]);
    expect(r).toMatchObject({ medianChangePct: -1, breadthPct: 50, newHighs: 1, newLows: 1 });
    expect(r.flowPct).toBeCloseTo(-50, 10);
  });

  it('işlem değeri sıfır olan küme: ağırlıklı değişim NaN, 0 değil', () => {
    const [f] = flowByCluster(
      [satir({ changePct: 2 }), satir({ symbol: 'B', changePct: -1 })],
      new Map([
        ['A', 0],
        ['B', 0],
      ]),
    );
    expect(f.weightedChangePct).toBeNaN();
    expect(f.flowPct).toBeNaN();
  });

  it('rotasyon: sınıflandırılmamış grup işlem değeri en büyük olsa da SONDA', () => {
    const w = (symbol: string, value: number) => ({
      symbol,
      value,
      prevValue: value,
      returnPct: 1,
      bars: 5,
    });
    const r = rotationBySector([w('X', 900), w('A', 10), w('B', 50)], {
      of: { A: 'Küçük', B: 'Orta' },
      source: 't',
      generated: 1,
    });
    expect(r.map((s) => s.sector)).toEqual(['Orta', 'Küçük', UNCLASSIFIED]);
  });

  it('bileşik seri: tabanı geçersiz ve kısa sembol dışarıda; boş gün NaN', () => {
    expect(compositeSeries([], 3)).toEqual([]);
    expect(compositeSeries([[1, 2, 3]], 1)).toEqual([]);
    expect(
      compositeSeries(
        [
          [0, 2, 3],
          [1, 2],
        ],
        3,
      ),
    ).toEqual([]);
    const r = compositeSeries(
      [
        [10, Number.NaN, 12],
        [Number.NaN, 5, 6],
      ],
      3,
    );
    expect(r[1]).toBeNaN();
    expect(r[2]).toBeCloseTo(20, 10);
  });

  it('özet: tek bar, sıfır fiyat ve aynı güne sıkışmış seri', () => {
    expect(summarize(emptyCandles(1))).toEqual([]);
    const c = emptyCandles(2); // bütün fiyatlar 0
    expect(cagr(c)).toBeNaN();
    expect(realCagr(c)).toBeNaN();
    expect(drawdown(c)).toEqual({ max: 0, current: 0 });
  });

  it('enflasyon: resmî yıllık oranlar aylık zincirden çıkıyor', () => {
    const yil = (y: number) =>
      (inflationFactor(Date.UTC(y, 0, 1) / 1000, Date.UTC(y + 1, 0, 1) / 1000) - 1) * 100;
    // TÜİK yıl sonu oranları; elle yazılmış eski tablo 2025 için %32 diyordu.
    expect(yil(2022)).toBeCloseTo(64.27, 1);
    expect(yil(2024)).toBeCloseTo(44.38, 1);
    expect(yil(2025)).toBeCloseTo(30.89, 1);
    // 2005 öncesi yıllık tablodan, daha eskisi 2000'e kenetli.
    expect(yil(2003)).toBeCloseTo(18.36, 6);
    expect(yil(1990)).toBeCloseTo(39, 6);
  });

  it('enflasyon: ay içi parçalar bütünü veriyor, yayımlanmamış ay işaretleniyor', () => {
    const t = (y: number, a: number, g: number) => Date.UTC(y, a, g) / 1000;
    const butun = inflationFactor(t(2024, 0, 10), t(2025, 5, 20));
    const parca =
      inflationFactor(t(2024, 0, 10), t(2024, 7, 3)) *
      inflationFactor(t(2024, 7, 3), t(2025, 5, 20));
    expect(parca).toBeCloseTo(butun, 10);

    const [y, a] = TUFE_SON_AY.split('-').map(Number);
    expect(tufeTahminli(t(y, a, 1))).toBe(false);
    expect(tufeTahminli(t(y, a, 2))).toBe(true);
    expect(aylikCarpan(2900, 0)).toBeGreaterThan(1);
  });
});

describe('kayıtlı gösterge ölçütünün birimi', () => {
  it.each([
    ['fiyat', 'price', 2],
    ['fiyatFarki', 'price', 2],
    ['yuzde', 'pct', 2],
    ['yuzde0100', 'level', 2],
    ['para', 'money', 0],
    ['hacim', 'ratio', 0],
  ] as const)('%s → %s', (olcek, unit, decimals) => {
    const m = {
      id: 'x',
      etiket: 'X',
      gosterge: 'G',
      olcek,
      istek: { anahtar: 'x', id: 'x', parametreler: {} },
    } as unknown as GostergeOlcutu;
    const t = olcutTanimi(m);
    expect([t.unit, t.decimals]).toEqual([unit, decimals]);
    expect(t.formula({} as never)).toBe('G — son bar');
  });
});

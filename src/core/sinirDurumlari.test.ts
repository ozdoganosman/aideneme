import { describe, expect, it } from 'vitest';
import { emptyCandles } from './data/types';
import { inflationAnnualPct, inflationAvgAnnual, inflationDailyRates } from './data/inflation';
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

  it('enflasyon: tablo dışındaki yıllar uca kenetleniyor', () => {
    expect(inflationAnnualPct(1900)).toBe(inflationAnnualPct(1901));
    expect(inflationAnnualPct(2900)).toBe(inflationAnnualPct(2901));
    expect(inflationAvgAnnual([], 0)).toBe(0);
    const t = [Date.UTC(2020, 5, 1) / 1000, Date.UTC(2020, 5, 2) / 1000];
    const g = inflationDailyRates(t, 2);
    expect(g[0]).toBe(g[1]);
    expect(((1 + g[0]) ** 365.25 - 1) * 100).toBeCloseTo(inflationAnnualPct(2020), 6);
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

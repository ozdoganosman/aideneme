import { describe, expect, it } from 'vitest';
import { buildLedger, moneyWeightedReturn, valuePortfolio, type Txn } from './ledger';
import { realReturnOfLots } from './real';
import {
  bedelliler,
  duzeltilmisGorunen,
  isSermaye,
  portfoyOlaylari,
  type SermayeDosyasi,
} from './sermaye';

const GUN = 86400;
const t = (g: number) => g * GUN;
const alis = (g: number, shares: number, price: number, symbol = 'AAA'): Txn => ({
  id: `${symbol}-${g}-b`,
  symbol,
  date: t(g),
  side: 'buy',
  shares,
  price,
});
const dosya: SermayeDosyasi = {
  generated: 1,
  semboller: {
    AAA: {
      t: 1,
      temettu: [
        [20010, 2, 1.7],
        [20100, 5, 4],
      ],
      artirim: [
        [20020, 100, 0],
        [20030, 0, 50],
      ],
    },
  },
};
const hep = () => 99999;

describe('temettü ve bedelsiz', () => {
  it('%100 bedelsiz: adet ikiye katlanır, maliyet yarılanır, sahte zarar kalkar', () => {
    const islem = [alis(20000, 100, 50)];
    const fiyat = () => 30;
    expect(valuePortfolio(buildLedger(islem).positions, fiyat).rows[0].unrealizedPct).toBeCloseTo(
      -40,
    );
    const l = buildLedger(islem, portfoyOlaylari(dosya, islem, hep));
    expect(l.positions[0].shares).toBe(200);
    expect(l.positions[0].avgCost).toBeCloseTo(25);
    expect(valuePortfolio(l.positions, fiyat).rows[0].unrealizedPct).toBeCloseTo(20);
  });

  it('temettü bedelsizden önceki ve sonraki adetle ayrı ayrı sayılır, IRR akışına girer', () => {
    const islem = [alis(20000, 100, 50)];
    const l = buildLedger(islem, portfoyOlaylari(dosya, islem, hep));
    // 100 × 1,7 + 200 × 4
    expect(l.dividends).toBeCloseTo(970);
    expect(l.cashFlows.map((c) => c.amount)).toEqual([-5000, 170, 800]);
    const irr = moneyWeightedReturn(l.cashFlows, 5000, t(20365));
    expect(irr).toBeGreaterThan(19);
  });

  it('hak gününde ya da sonra alan pay almaz; elde hisse kalmadıysa da', () => {
    const gec = [alis(20020, 100, 25)];
    expect(
      buildLedger(
        gec,
        portfoyOlaylari(dosya, gec, () => 20050),
      ).positions[0].shares,
    ).toBe(100);
    const satti: Txn[] = [alis(20000, 100, 50), { ...alis(20005, 100, 55), id: 's', side: 'sell' }];
    const l = buildLedger(satti, portfoyOlaylari(dosya, satti, hep));
    expect(l.dividends).toBe(0);
    expect(l.olaylar).toEqual([]);
  });

  it('bedelsizden sonra gelen hisseler satılabilir; satış açık temettüyü orantılı azaltır', () => {
    const islem: Txn[] = [alis(20000, 100, 50), { ...alis(20050, 150, 30), id: 's', side: 'sell' }];
    const l = buildLedger(
      islem,
      portfoyOlaylari(dosya, islem, () => 20060),
    );
    expect(l.warnings).toEqual([]);
    expect(l.positions[0].shares).toBeCloseTo(50);
    expect(l.positions[0].acikTemettu[0].amount).toBeCloseTo(170 / 4);
    expect(l.positions[0].dividends).toBeCloseTo(170);
  });

  it('son fiyat gününden sonraki olay uygulanmaz: fiyat onu henüz yansıtmıyor', () => {
    const islem = [alis(20000, 100, 50)];
    expect(portfoyOlaylari(dosya, islem, () => 20019).map((o) => o.tur)).toEqual(['temettu']);
    expect(portfoyOlaylari(null, islem, hep)).toEqual([]);
    expect(portfoyOlaylari(dosya, [alis(20000, 1, 1, 'YOK')], hep)).toEqual([]);
  });

  it('aynı günde temettü eski adetle, sonra bedelsiz', () => {
    const l = buildLedger(
      [alis(20000, 10, 10)],
      [
        { symbol: 'AAA', date: t(20005), tur: 'bedelsiz', deger: 1 },
        { symbol: 'AAA', date: t(20005), tur: 'temettu', deger: 1 },
      ],
    );
    expect(l.dividends).toBe(10);
    expect(l.positions[0].shares).toBe(20);
  });

  it('bedelli uygulanmaz, yalnızca bildirilir', () => {
    expect(bedelliler(dosya, [alis(20000, 1, 1)])).toEqual([
      { symbol: 'AAA', date: t(20030), oran: 50 },
    ]);
    expect(bedelliler(dosya, [alis(20030, 1, 1)])).toEqual([]);
    expect(bedelliler(null, [])).toEqual([]);
  });

  it('düzeltilmiş fiyatla girilmiş işlem ayırt edilir', () => {
    const ham = alis(20000, 100, 50);
    const duzeltilmis = { ...alis(20001, 200, 25.5), id: 'd' };
    const olay = portfoyOlaylari(dosya, [ham], hep);
    expect(duzeltilmisGorunen([ham, duzeltilmis], olay, () => 25)).toEqual([duzeltilmis]);
    expect(duzeltilmisGorunen([duzeltilmis], olay, () => undefined)).toEqual([]);
    const kucuk = [{ symbol: 'AAA', date: t(20020), tur: 'bedelsiz' as const, deger: 0.1 }];
    expect(duzeltilmisGorunen([duzeltilmis], kucuk, () => 25)).toEqual([]);
  });

  it('reel getiri temettüyü kendi gününden bugünkü paraya çevirir', () => {
    const lot = [{ cost: 100, date: Date.UTC(2024, 0, 1) / 1000 }];
    const son = Date.UTC(2025, 0, 1) / 1000;
    const temettu = [{ date: Date.UTC(2024, 0, 1) / 1000, amount: 10 }];
    const fark = realReturnOfLots(100, lot, son, temettu) - realReturnOfLots(100, lot, son);
    expect(fark).toBeCloseTo(10, 6);
  });

  it('dosya biçimi', () => {
    expect(isSermaye(dosya)).toBe(true);
    expect(isSermaye(null)).toBe(false);
    expect(isSermaye({ semboller: null })).toBe(false);
  });
});

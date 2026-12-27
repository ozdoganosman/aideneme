import { describe, expect, it } from 'vitest';
import { taramaFarki } from './gunlukOzet';
import type { ScreenRow } from './metrics';

const satir = (symbol: string, rsi: number, sector?: string): ScreenRow => ({
  symbol,
  bars: 250,
  spark: [],
  values: { rsi },
  sector,
});
const kural = [{ metric: 'rsi', op: 'gt' as const, a: 50 }];

describe('taramaFarki', () => {
  it('giren, çıkan ve uyan sayısı', () => {
    const f = taramaFarki(
      { rules: kural },
      [satir('ÇA', 60), satir('CB', 40), satir('DA', 70), satir('BA', 55)],
      [satir('ÇA', 40), satir('CB', 60), satir('DA', 65), satir('BA', 45)],
    );
    expect(f).toEqual({ uyan: 3, giren: ['BA', 'ÇA'], cikan: ['CB'], olculemeyen: [] });
  });

  it('bugün ölçülemeyen ya da satırı olmayan sembol "çıktı" sayılmıyor', () => {
    const f = taramaFarki(
      { rules: kural },
      [satir('A', Number.NaN)],
      [satir('A', 60), satir('B', 60)],
    );
    expect(f.cikan).toEqual([]);
    expect(f.olculemeyen).toEqual(['A', 'B']);
  });

  it('sektör seçimi iki günde de uygulanıyor', () => {
    const f = taramaFarki(
      { rules: kural, sectors: ['Banka'] },
      [satir('A', 60, 'Banka'), satir('B', 60, 'Enerji'), satir('C', 60)],
      [satir('A', 40, 'Banka'), satir('B', 40, 'Enerji')],
    );
    expect(f.giren).toEqual(['A']);
    expect(f.uyan).toBe(1);
  });
});

import { describe, expect, it } from 'vitest';
import { beklenenDonem, bilancoEski, bilancoKapsami, donemSirasi } from './donem';

const an = (y: number, a: number, g: number) => Date.UTC(y, a - 1, g, 12);

describe('bilanço dönemi', () => {
  // Python tarafındaki self-test ile AYNI vakalar: iki kural ayrışmasın.
  it.each([
    [an(2026, 12, 27), '2026/9'],
    [an(2027, 1, 10), '2026/9'],
    [an(2027, 1, 27), '2026/12'],
    [an(2026, 4, 5), '2025/12'],
    [an(2026, 5, 20), '2026/3'],
  ])('%s → %s', (t, beklenen) => expect(beklenenDonem(t)).toBe(beklenen));

  it('27 Ara 2026 vakası: 2026/6 eski, 2026/9 güncel', () => {
    expect(bilancoEski('2026/6', an(2026, 12, 27))).toBe(true);
    expect(bilancoEski('2026/9', an(2026, 12, 27))).toBe(false);
    expect(
      bilancoKapsami({ A: { period: '2026/9' }, B: { period: '2024/12' } }, an(2026, 12, 27)),
    ).toEqual({
      donem: '2026/9',
      guncel: 1,
      eski: 1,
    });
  });

  it('tanınmayan dönem "eski" diye damgalanmıyor', () => {
    expect(donemSirasi('x')).toBeNaN();
    expect(bilancoEski('x', an(2026, 12, 27))).toBe(false);
  });
});

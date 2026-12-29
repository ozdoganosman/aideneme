import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ScreenRow } from '../../core/screen/metrics';

const zamanFn = vi.fn();
const anomaliFn = vi.fn();
const ANALIZ = {
  client: {
    zamanMakinesi: (...a: unknown[]) => zamanFn(...a),
    anomali: (...a: unknown[]) => anomaliFn(...a),
  },
  symbols: [],
  bars: 250,
  status: 'ready' as const,
  error: null,
  progress: null,
};
vi.mock('../useAnalysis', () => ({ useAnalysis: () => ANALIZ }));
const snapshotFn = vi.fn();
const hepsiFn = vi.fn();
vi.mock('../../data-client/fundamentals', () => ({
  fundamentalsClient: {
    snapshot: (...a: unknown[]) => snapshotFn(...a),
    allFinancials: (...a: unknown[]) => hepsiFn(...a),
  },
}));
vi.mock('../../data-client/sectors', () => ({
  sectorsClient: { map: () => Promise.resolve(null) },
}));

import Ozet from './Ozet';

const satir = (symbol: string, volRatio: number, rsi = 50): ScreenRow => ({
  symbol,
  bars: 250,
  spark: [],
  values: { last: 10, volRatio, rsi, emaFastGap: -1, adx: 10, fromHigh: -20 },
});
const push = vi.fn();
const STATE = { v: 'ozet', m: 'bist', s: '', tf: 'D', cmp: '' };

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  zamanFn.mockImplementation(async (_m: unknown, _p: unknown, geri: number) => ({
    rows: geri === 0 ? [satir('AAA', 3, 80), satir('BBB', 1)] : [satir('AAA', 1), satir('BBB', 3)],
    gun: 20447 - geri,
    ms: 1,
  }));
  anomaliFn.mockResolvedValue({
    satirlar: [{ symbol: 'CCC', tetikler: ['hacim'] }],
    yaygin: { hacim: false, bosluk: true, kopma: false, korelasyon: false },
    tetiklenen: { hacim: 1, bosluk: 90, kopma: 0, korelasyon: 0 },
  });
  snapshotFn.mockResolvedValue({
    version: 1,
    generated: 1,
    note: '',
    symbols: {},
    yeni: [
      ['AAA', '2026/12', Date.now() / 1000 - 86400],
      ['ESKI', '2026/9', Date.now() / 1000 - 10 * 86400],
    ],
  });
});

describe('Günlük özet', () => {
  it('hazır taramada giren ve çıkan; sembol masaya götürüyor', async () => {
    const user = userEvent.setup();
    render(<Ozet state={STATE} push={push} />);
    const satirEl = (await screen.findByRole('heading', { name: 'Hacim patlaması' })).closest(
      'li',
    )!;
    expect(satirEl).toHaveTextContent('Giren 1AAA');
    expect(satirEl).toHaveTextContent('Çıkan 1BBB');
    // Yalnızca bilançoyla değişen hazır tarama günlük listede yok.
    expect(screen.queryByRole('heading', { name: 'Karne: sağlam' })).toBeNull();
    expect(hepsiFn).not.toHaveBeenCalled();
    await user.click(within(satirEl).getByRole('button', { name: 'AAA, Hacim patlaması: giren' }));
    expect(push).toHaveBeenCalledWith({ v: 'sembol', s: 'AAA', m: 'bist' });
  });

  it('kayıtlı tarama en üstte ve kendi parametresiyle ölçülüyor', async () => {
    localStorage.setItem(
      'screener.saved',
      JSON.stringify([
        { name: 'Benim', rules: [{ metric: 'rsi', op: 'gt', a: 70 }], params: { rsiLength: 7 } },
      ]),
    );
    const user = userEvent.setup();
    render(<Ozet state={STATE} push={push} />);
    const basliklar = await screen.findAllByRole('heading', { level: 3 });
    expect(basliklar[0]).toHaveTextContent('Benim');
    expect(basliklar[0].closest('li')).toHaveTextContent('Giren 1AAA');
    expect(zamanFn.mock.calls.some(([, p]) => p.rsiLength === 7 && p.adxLength === 14)).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Kayıtlı Benim: tarayıcıda aç' }));
    expect(push.mock.calls[0][0]).toMatchObject({ v: 'tarayici', m: 'bist' });
    expect(push.mock.calls[0][0].f).toContain('rsi~g~70');
  });

  it('yalnızca son haftanın bilançoları; yaygın anomali tekil sayılmıyor', async () => {
    render(<Ozet state={STATE} push={push} />);
    const b = await screen.findByRole('region', { name: 'Yeni gelen bilançolar' });
    expect(b).toHaveTextContent('AAA 2026/12');
    expect(b).not.toHaveTextContent('ESKI');
    const a = screen.getByRole('region', { name: 'Olağandışı hareketler' });
    expect(
      await within(a).findByRole('button', { name: 'CCC, olağandışı: Hacim patlaması' }),
    ).toBeInTheDocument();
    expect(a).toHaveTextContent('Açılış boşluğu: piyasa geneline yayılmış (90 sembol)');
  });

  it('verisi olmayan tarama "değişen yok" demiyor; geliş kaydı yoksa söyleniyor', async () => {
    snapshotFn.mockResolvedValue({ version: 1, generated: 1, note: '', symbols: {} });
    render(<Ozet state={STATE} push={push} />);
    const li = (await screen.findByRole('heading', { name: 'Ucuz ve kârlı' })).closest('li')!;
    expect(li).toHaveTextContent('verisi yok');
    expect(screen.getByText(/henüz kaydedilmemiş/)).toBeInTheDocument();
  });

  it('hesap düşerse hata gösteriliyor', async () => {
    zamanFn.mockRejectedValue(new Error('worker düştü'));
    render(<Ozet state={STATE} push={push} />);
    expect(await screen.findByText('Özet hesaplanamadı')).toBeInTheDocument();
  });
});

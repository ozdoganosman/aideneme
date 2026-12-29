import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DAY_SECONDS } from '../../core/data/pack';
import { emptyCandles, type Candles } from '../../core/data/types';

const FAKE_ANALYSIS = {
  client: { size: 2 },
  symbols: ['THYAO', 'GARAN'],
  bars: 250,
  status: 'ready' as const,
  error: null,
};
vi.mock('../useAnalysis', () => ({ useAnalysis: () => FAKE_ANALYSIS }));

const fxFn = vi.fn();
vi.mock('../../data-client/fx', () => ({
  fxClient: { series: (...a: unknown[]) => fxFn(...a) },
}));

const sermayeFn = vi.fn();
vi.mock('../../data-client/sermaye', () => ({
  sermayeClient: { dosya: (...a: unknown[]) => sermayeFn(...a) },
}));

const seriesFn = vi.fn();
vi.mock('../../data-client/client', () => ({
  dataClient: { series: (...a: unknown[]) => seriesFn(...a) },
}));

import Portfolio from './Portfolio';

/** 2021-01-01'den başlayan, sonunda `last` fiyatına ulaşan seri. */
function series(last: number, n = 400): Candles {
  const startDay = Math.floor(Date.UTC(2021, 0, 4) / 1000 / DAY_SECONDS);
  const c = emptyCandles(n);
  for (let i = 0; i < n; i++) {
    const v = 10 + ((last - 10) * i) / (n - 1);
    c.time[i] = (startDay + i) * DAY_SECONDS;
    c.open[i] = v;
    c.high[i] = v;
    c.low[i] = v;
    c.close[i] = v;
    c.volume[i] = 1000;
  }
  return c;
}

const push = vi.fn();
const STATE = { v: 'portfoy', m: 'bist', s: '', tf: 'D', cmp: '' };

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sermayeFn.mockResolvedValue(null);
  fxFn.mockResolvedValue(null); // varsayılan: kur serisi yok
  seriesFn.mockImplementation((_market: string, symbol: string) =>
    Promise.resolve({ candles: series(symbol === 'THYAO' ? 30 : 20), entry: {}, fromCache: true }),
  );
});

async function addPosition(
  user: ReturnType<typeof userEvent.setup>,
  symbol: string,
  shares: number,
  price: number,
  date?: string,
) {
  const combo = screen.getByRole('combobox', { name: 'Sembol' });
  await user.click(combo);
  await user.type(combo, symbol);
  // DİKKAT: sayfadaki native <select>'lerin <option>'ları da 'option' rolündedir;
  // seçim listesine kapsam vermeden ilk seçeneği tıklamak piyasa kutusunu seçer.
  const listbox = screen.getByRole('listbox', { name: 'Sembol' });
  await user.click(within(listbox).getAllByRole('option')[0]);

  const sharesInput = screen.getByLabelText('Adet');
  await user.clear(sharesInput);
  await user.type(sharesInput, String(shares));

  const priceInput = screen.getByLabelText('Fiyat');
  await user.clear(priceInput);
  await user.type(priceInput, String(price));

  if (date) {
    const dateInput = screen.getByLabelText('Tarih');
    await user.clear(dateInput);
    await user.type(dateInput, date);
  }

  await user.click(screen.getByRole('button', { name: 'Ekle' }));
}

describe('Portföy', () => {
  it('işlem yokken ne yapılacağını söyler', () => {
    render(<Portfolio state={STATE} push={push} />);
    expect(screen.getByText('Henüz işlem yok')).toBeInTheDocument();
  });

  it('alış ekleyince pozisyon, değer ve K/Z hesaplanır', async () => {
    const user = userEvent.setup();
    render(<Portfolio state={STATE} push={push} />);
    await addPosition(user, 'THYAO', 100, 15);

    await waitFor(() => expect(screen.getByText('Portföy değeri')).toBeInTheDocument());
    // 100 adet, son fiyat 30 → 3.000; maliyet 1.500 → +%100
    // ("3.000" hem özet kartında hem pozisyon satırında görünür.)
    await waitFor(() => expect(screen.getAllByText('3.000').length).toBeGreaterThan(0));
    expect(screen.getByText(/maliyet 1\.500/)).toBeInTheDocument();
    expect(screen.getAllByText('+%100,0').length).toBeGreaterThan(0);
  });

  it('değerleme bitince ekran okuyucuya duyurulur', async () => {
    const user = userEvent.setup();
    render(<Portfolio state={STATE} push={push} />);
    await addPosition(user, 'THYAO', 100, 15);

    // WCAG 2.2 §4.1.3: odak değişmiyor, tablo sessizce doluyordu.
    await waitFor(
      () =>
        expect(screen.getByRole('status')).toHaveTextContent(
          'Portföy değerlemesi hazır: 1 pozisyon.',
        ),
      { timeout: 4000 },
    );
  });

  it('fiyatlar gelince "yükleniyor" rozeti KAYBOLUR', async () => {
    const user = userEvent.setup();
    render(<Portfolio state={STATE} push={push} />);
    await addPosition(user, 'THYAO', 100, 15);

    // Ölçülen kusur: efekt kendi setSeries'i yüzünden yeniden koşuyor, eski
    // koşunun temizliği `cancelled`'ı true yapıyor ve `setLoading(false)`
    // hiç çalışmıyordu. Rozet, tablo dolduktan sonra da duruyordu.
    await waitFor(() => expect(screen.getByText('Portföy değeri')).toBeInTheDocument());
    await waitFor(() => expect(screen.queryByText(/Fiyatlar yükleniyor/)).toBeNull(), {
      timeout: 4000,
    });
  });

  it('seri indirilemeyen sembol sonsuz yeniden istek açmaz', async () => {
    seriesFn.mockRejectedValue(new Error('404'));
    const user = userEvent.setup();
    render(<Portfolio state={STATE} push={push} />);
    await addPosition(user, 'THYAO', 10, 5);

    await waitFor(() => expect(seriesFn).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 400));
    const after = seriesFn.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 400));
    // Düzeltmeden önce bu sayı saniyede onlarca artıyordu.
    expect(seriesFn.mock.calls.length).toBe(after);
    expect(after).toBeLessThanOrEqual(2);
  });

  it('değerleme tarihi son fiyat günüdür, "bugün" değil', async () => {
    const user = userEvent.setup();
    render(<Portfolio state={STATE} push={push} />);
    await addPosition(user, 'THYAO', 10, 12);

    await waitFor(() => expect(screen.getByText(/değerleme 20\d\d-/)).toBeInTheDocument());
    const hint = screen.getByText(/değerleme 20\d\d-/).textContent ?? '';
    const shown = hint.match(/değerleme (\d{4}-\d{2}-\d{2})/)![1];
    expect(new Date(shown).getTime()).toBeLessThan(Date.now()); // veri geçmişte
    expect(shown.startsWith(String(new Date().getUTCFullYear()))).toBe(false);
  });

  it('maliyet yöntemini ve verinin nerede saklandığını açıkça yazar', () => {
    render(<Portfolio state={STATE} push={push} />);
    expect(screen.getByText(/ağırlıklı ortalama/)).toBeInTheDocument();
    expect(screen.getByText(/yalnızca bu tarayıcıda saklanır/)).toBeInTheDocument();
  });

  it('risk ve senaryo panelleri pozisyon gelince görünür', async () => {
    const user = userEvent.setup();
    render(<Portfolio state={STATE} push={push} />);
    await addPosition(user, 'THYAO', 100, 15);

    await waitFor(() => expect(screen.getByRole('region', { name: 'Risk' })).toBeInTheDocument());
    expect(screen.getByText('Günlük VaR %95')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Senaryolar' })).toBeInTheDocument();
    expect(screen.getByText('Mart 2020 pandemi satışı')).toBeInTheDocument();
  });

  it('işlemler tarayıcıda kalıcıdır (yeniden mount)', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Portfolio state={STATE} push={push} />);
    await addPosition(user, 'THYAO', 50, 11);
    await waitFor(() => expect(screen.getByText('Portföy değeri')).toBeInTheDocument());
    unmount();

    render(<Portfolio state={STATE} push={push} />);
    await waitFor(() => expect(screen.getByText('Portföy değeri')).toBeInTheDocument());
    expect(screen.queryByText('Henüz işlem yok')).toBeNull();
  });
});

describe('Portföy — döviz bazlı getiri', () => {
  const startDay = Math.floor(Date.UTC(2021, 0, 4) / 1000 / DAY_SECONDS);

  it('kur serisi yoksa sayı uydurmaz, nedenini yazar', async () => {
    const user = userEvent.setup();
    render(<Portfolio state={STATE} push={push} />);
    await addPosition(user, 'THYAO', 100, 10);

    await waitFor(() => expect(screen.getByText('Döviz bazında')).toBeInTheDocument());
    expect(screen.getByText('kur serisi yok')).toBeInTheDocument();
  });

  it('kur serisi varsa TL kazancını dövize çevirir ve kurları gösterir', async () => {
    // Maliyet 100×10 = 1000 TL @10 = 100 USD; değer 100×30 = 3000 TL @20 = 150 USD → +%50.
    fxFn.mockResolvedValue({
      source: 'Test kaynağı',
      generated: 1,
      currency: 'USD',
      days: [startDay, startDay + 399],
      rates: [10, 20],
    });
    const user = userEvent.setup();
    render(<Portfolio state={STATE} push={push} />);
    await addPosition(user, 'THYAO', 100, 10, '2021-01-04');

    await waitFor(() => expect(screen.getByText('USD bazında')).toBeInTheDocument());
    expect(screen.getByText('+%50,0')).toBeInTheDocument();
    expect(screen.getByText(/10.00 → 20.00 · Test kaynağı/)).toBeInTheDocument();
  });

  it('ilk işlem kur serisinden eskiyse hesap yapmaz', async () => {
    fxFn.mockResolvedValue({
      source: 'Test kaynağı',
      generated: 1,
      currency: 'USD',
      // Seri işlem tarihinden SONRA başlıyor: o gün kuru bilmiyoruz.
      days: [startDay + 300, startDay + 399],
      rates: [18, 20],
    });
    const user = userEvent.setup();
    render(<Portfolio state={STATE} push={push} />);
    await addPosition(user, 'THYAO', 100, 10, '2021-01-04');

    await waitFor(() =>
      expect(screen.getByText('ilk işlem kur serisinden eski')).toBeInTheDocument(),
    );
  });
});

describe('Portföy — temettü ve bölünme', () => {
  const gun = Math.floor(Date.UTC(2021, 0, 4) / 1000 / DAY_SECONDS);
  const dosya = {
    generated: 1,
    semboller: {
      THYAO: {
        t: 1,
        temettu: [[gun + 10, 2, 1.7]],
        artirim: [
          [gun + 20, 100, 0],
          [gun + 30, 0, 50],
        ],
      },
    },
  };

  it('bedelsiz adedi, temettü nakdi artırır; kapatınca ikisi de geri alınır', async () => {
    sermayeFn.mockResolvedValue(dosya);
    const user = userEvent.setup();
    render(<Portfolio state={STATE} push={push} />);
    await addPosition(user, 'THYAO', 100, 40, '2021-01-04');

    const panel = await screen.findByRole('region', { name: 'Temettü ve bölünmeler' });
    // 200 hisse × 30; bölünme sayılmasa 3.000 olurdu.
    await waitFor(() => expect(screen.getAllByText('6.000').length).toBeGreaterThan(0));
    expect(within(panel).getByText(/%100 bedelsiz: \+100 hisse/)).toBeInTheDocument();
    expect(within(panel).getByText(/net 1,70 TL temettü: \+170 TL/)).toBeInTheDocument();
    expect(within(panel).getByText(/Bedelli artırım/)).toHaveTextContent('%50');
    expect(within(panel).queryByRole('note')).toBeNull();

    await user.click(within(panel).getByRole('checkbox', { name: 'Hesaba kat' }));
    await waitFor(() => expect(screen.getAllByText('3.000').length).toBeGreaterThan(0));
    expect(screen.getByText('sayılmıyor')).toBeInTheDocument();
  });

  it('düzeltilmiş fiyatla girilmiş işlemde uyarır', async () => {
    sermayeFn.mockResolvedValue(dosya);
    const user = userEvent.setup();
    render(<Portfolio state={STATE} push={push} />);
    // O günkü düzeltilmiş kapanış 10; gerçek fiyat 20 olurdu.
    await addPosition(user, 'THYAO', 100, 10, '2021-01-04');
    const panel = await screen.findByRole('region', { name: 'Temettü ve bölünmeler' });
    expect(await within(panel).findByRole('note')).toHaveTextContent('iki kez');
  });
});

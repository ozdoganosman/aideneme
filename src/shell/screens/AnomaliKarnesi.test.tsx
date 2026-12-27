import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AnomaliKarnesi } from './AnomaliKarnesi';
import type {
  AnomaliKarnesi as Karne,
  KarneSatiri,
  UfukSonucu,
} from '../../core/screen/anomaliKarnesi';
import type { AnalysisClient } from '../../workers/analysisClient';

function ufuk(ek: Partial<UfukSonucu> = {}): UfukSonucu {
  return {
    n: 500,
    medyanFazla: -0.1,
    isabet: 0.49,
    gun: 150,
    p: 0.6,
    kontrolFazla: 0.05,
    ortalamaFazla: 0.2,
    ...ek,
  };
}

type Donemler = Pick<KarneSatiri, 'ufuk' | 'kesif' | 'sinama'>;

function karne(ek: Partial<Karne> = {}): Karne & { ms: number } {
  const bos = { 5: ufuk(), 20: ufuk() };
  const sakin: Donemler = { ufuk: bos, kesif: bos, sinama: bos };
  const yok = { 5: ufuk({ n: 0 }), 20: ufuk({ n: 0 }) };
  const guclu = (f: number, n = 200) =>
    ufuk({ n, medyanFazla: f, kontrolFazla: 0, isabet: 0.4, p: 0.001 });
  return {
    ufuklar: [5, 20],
    basGun: 20537,
    sonGun: 20805,
    bolmeGunu: 20700,
    degerlendirilenGun: 185,
    satirlar: [
      // İki dönemde de belirgin → tuttu.
      {
        kova: 'hacim',
        olay: 898,
        ufuk: {
          5: ufuk({
            n: 898,
            medyanFazla: -1.52,
            isabet: 0.39,
            p: 0.0002,
            kontrolFazla: -0.09,
            ortalamaFazla: -0.52,
          }),
          20: ufuk(),
        },
        kesif: { 5: guclu(-1.5), 20: ufuk() },
        sinama: { 5: guclu(-2.8), 20: ufuk() },
      },
      { kova: 'boslukYukari', olay: 1348, ...sakin },
      // Keşifte güçlü, sonra kayboldu → tutmadı.
      {
        kova: 'boslukAsagi',
        olay: 1116,
        ufuk: bos,
        kesif: { 5: ufuk(), 20: guclu(-3.1) },
        sinama: { 5: ufuk(), 20: ufuk({ medyanFazla: -0.2, kontrolFazla: 0, p: 0.88 }) },
      },
      { kova: 'kopmaYukari', olay: 1562, ...sakin },
      // Anlamlı ama AZ örnek: bulgu sayılmamalı.
      {
        kova: 'kopmaAsagi',
        olay: 12,
        ufuk: { 5: ufuk({ n: 12, medyanFazla: -5, p: 0.01 }), 20: ufuk({ n: 0 }) },
        kesif: { 5: guclu(-5, 12), 20: ufuk({ n: 0 }) },
        sinama: yok,
      },
      { kova: 'korelasyon', olay: 0, ufuk: yok, kesif: yok, sinama: yok },
    ],
    ms: 600,
    ...ek,
  };
}

function istemci(cevap: Promise<unknown>) {
  const anomaliKarne = vi.fn().mockReturnValue(cevap);
  return { client: { anomaliKarne } as unknown as AnalysisClient, anomaliKarne };
}

const SEKTORLER = { of: { GARAN: 'Bankacılık' }, source: 't', generated: 7 };

/** `<details>`i açar: jsdom özet tıklamasında `toggle` olayını güvenilir atmıyor. */
function ac() {
  const d = document.querySelector('details.anomali__karne') as HTMLDetailsElement;
  d.open = true;
  fireEvent(d, new Event('toggle'));
}

describe('Anomalinin karnesi', () => {
  it('AÇILMADAN hesaplanmıyor — ağır iş, kullanıcı istemeden ödenmez', () => {
    const { client, anomaliKarne } = istemci(Promise.resolve(karne()));
    render(<AnomaliKarnesi market="bist" client={client} sectors={SEKTORLER} />);
    expect(anomaliKarne).not.toHaveBeenCalled();
    expect(screen.getByText(/Bu sinyaller geçmişte ne yaptı/)).toBeInTheDocument();
  });

  it('açılınca bir kez istiyor; kapatıp açmak ikinci kez istemiyor', async () => {
    const { client, anomaliKarne } = istemci(Promise.resolve(karne()));
    render(<AnomaliKarnesi market="bist" client={client} sectors={SEKTORLER} />);
    ac();
    await screen.findByRole('table', { name: 'Anomali sinyallerinin geçmiş karnesi' });
    expect(anomaliKarne).toHaveBeenCalledWith('bist', SEKTORLER.of);
    ac();
    expect(anomaliKarne).toHaveBeenCalledTimes(1);
  });

  it('sektör dosyasına bakılmadan istemiyor', () => {
    const { client, anomaliKarne } = istemci(Promise.resolve(karne()));
    render(<AnomaliKarnesi market="bist" client={client} sectors={undefined} />);
    ac();
    expect(anomaliKarne).not.toHaveBeenCalled();
  });

  it('özet yalnızca SONRADAN DA tutanı öne çıkarıyor; tutmayanı adıyla ayırıyor', async () => {
    const { client } = istemci(Promise.resolve(karne()));
    render(<AnomaliKarnesi market="bist" client={client} sectors={SEKTORLER} />);
    ac();
    await screen.findByRole('table');
    const ozet = document.querySelector('.anomali__karne-ozet')!;
    expect(ozet).toHaveTextContent(/2 sonucun 1 tanesi sonradan da tuttu/);
    expect(ozet).toHaveTextContent(/Tutan: hacim patlaması \(5 gün -%2,8\)/);
    expect(ozet).toHaveTextContent(/Doğrulanmayan: aşağı açılış boşluğu \(20 gün -%0,2\)/);
    // 12 olaylı kova p küçük olsa da hiç anılmıyor.
    expect(ozet).not.toHaveTextContent(/kopma/);
  });

  it('tablo: Türkçe sayı, sıradan gün, ortalama ve hüküm; az örnek işaretli', async () => {
    const { client } = istemci(Promise.resolve(karne()));
    render(<AnomaliKarnesi market="bist" client={client} sectors={SEKTORLER} />);
    ac();
    const tablo = await screen.findByRole('table');
    const hacim = within(tablo).getByRole('row', { name: /Hacim patlaması/ });
    expect(hacim).toHaveTextContent('-%1,52 · isabet %39');
    expect(hacim).toHaveTextContent('sıradan günler -%0,09 · p <0,001');
    expect(hacim).toHaveTextContent('ortalama -%0,52');
    expect(hacim).toHaveTextContent('sonradan da tuttu');
    expect(within(tablo).getByRole('row', { name: /Aşağı açılış boşluğu/ })).toHaveTextContent(
      'sonradan tutmadı',
    );
    expect(within(tablo).getByRole('row', { name: /Sektörden aşağı kopma/ })).toHaveTextContent(
      /az örnek/,
    );
    expect(within(tablo).getByRole('row', { name: /Korelasyon kırılması/ })).toHaveTextContent(
      /olay yok/,
    );
  });

  it('ilk dönemde hiçbir şey belirgin değilse bunu açıkça söylüyor', async () => {
    const hic = karne();
    const bos = { 5: ufuk(), 20: ufuk() };
    hic.satirlar = hic.satirlar.map((s) => ({ ...s, ufuk: bos, kesif: bos, sinama: bos }));
    const { client } = istemci(Promise.resolve(hic));
    render(<AnomaliKarnesi market="bist" client={client} sectors={SEKTORLER} />);
    ac();
    await screen.findByRole('table');
    expect(document.querySelector('.anomali__karne-ozet')).toHaveTextContent(
      /hiçbir sinyal piyasadan belirgin biçimde ayrışmadı/,
    );
  });

  it('uyarılar her zaman görünür: hayatta kalma yanlılığı ve iyimser p', async () => {
    const { client } = istemci(Promise.resolve(karne()));
    render(<AnomaliKarnesi market="bist" client={client} sectors={SEKTORLER} />);
    ac();
    await screen.findByRole('table');
    expect(screen.getByText(/hayatta\s+kalma yanlılığı/)).toBeInTheDocument();
    expect(screen.getByText(/biraz iyimser/)).toBeInTheDocument();
  });

  it('hata: açık hata durumu', async () => {
    const { client } = istemci(Promise.reject(new Error('yok')));
    render(<AnomaliKarnesi market="bist" client={client} sectors={SEKTORLER} />);
    ac();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Karne hesaplanamadı'));
  });
});

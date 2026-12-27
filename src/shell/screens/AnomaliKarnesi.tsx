import { useState } from 'react';
import { EmptyState, Skeleton, trNum, trPct } from '../../ui';
import {
  ANLAMLILIK,
  EN_AZ_OLAY,
  PRATIK_ESIK,
  belirgin,
  fark,
  sinamaHukmu,
  type AnomaliKarnesi as Karne,
  type Hukum,
  type KarneKovasi,
} from '../../core/screen/anomaliKarnesi';
import type { SectorMap } from '../../core/screen/sectors';
import type { Market } from '../../data-client/markets';
import type { AnalysisClient } from '../../workers/analysisClient';
import { trDayIndex } from '../../core/format/date';

interface Props {
  market: Market;
  client: AnalysisClient | null;
  /** `undefined` = sektör dosyasına henüz bakılmadı; `null` = yok. */
  sectors: SectorMap | null | undefined;
}

const KOVA_ADI: Record<KarneKovasi, string> = {
  hacim: 'Hacim patlaması',
  boslukYukari: 'Yukarı açılış boşluğu',
  boslukAsagi: 'Aşağı açılış boşluğu',
  kopmaYukari: 'Sektörden yukarı kopma',
  kopmaAsagi: 'Sektörden aşağı kopma',
  korelasyon: 'Korelasyon kırılması',
};

const HUKUM_ADI: Record<Hukum, string> = {
  tuttu: 'sonradan da tuttu',
  zayif: 'yön aynı, kanıt zayıf',
  tutmadi: 'sonradan tutmadı',
  olculemedi: 'sonradan ölçülemedi',
};

function pYaz(p: number): string {
  if (!Number.isFinite(p)) return '—';
  return p < 0.001 ? '<0,001' : trNum(p, 3);
}

/**
 * ANOMALİNİN KARNESİ — "olağandışı" geçmişte işe yaradı mı?
 *
 * Radar bugünün listesini veriyor ve "olağandışı ≠ fırsat" diyor. Bu bölüm o
 * cümleyi veriyle sınıyor: geçmiş her gün radar o güne kurulmuş, listeye
 * düşenlerin sonraki 5 ve 20 günü piyasa medyanıyla kıyaslanmış (çekirdek:
 * core/screen/anomaliKarnesi.ts).
 *
 * AÇILINCA hesaplanıyor: gerçek veride ~0,6 sn (Node), zayıf makinede birkaç
 * saniye worker işi. Kullanıcının hiç açmayacağı bir tablo için ödenmemeli.
 *
 * Özet yalnızca KEŞİF döneminde belirgin çıkıp SINAMA döneminde de tutan
 * sonuçları söylüyor (bkz. çekirdekte "sonradan da tuttu mu"). Tutmayanlar da
 * adıyla yazılıyor: bir kez görünüp kaybolan sinyal de bilgidir.
 */
export function AnomaliKarnesi({ market, client, sectors }: Props) {
  const [karne, setKarne] = useState<(Karne & { ms: number }) | null>(null);
  const [durum, setDurum] = useState<'kapali' | 'yukleniyor' | 'hazir' | 'hata'>('kapali');
  const [istenen, setIstenen] = useState<string | null>(null);

  const anahtar = `${market}:${sectors ? sectors.generated : 'yok'}`;

  const iste = () => {
    if (!client || sectors === undefined || istenen === anahtar) return;
    setIstenen(anahtar);
    setDurum('yukleniyor');
    client
      .anomaliKarne(market, sectors ? sectors.of : null)
      .then((k) => {
        setKarne(k);
        setDurum('hazir');
      })
      .catch(() => setDurum('hata'));
  };

  const ufuklar = karne?.ufuklar ?? [];
  /** Keşifte belirgin çıkan sonuçlar ve sonradan ne oldukları (kova × ufuk). */
  const bulgular = karne
    ? karne.satirlar.flatMap((s) =>
        ufuklar
          .filter((h) => belirgin(s.kesif[h]))
          .map((h) => ({ s, h, hukum: sinamaHukmu(s.kesif[h], s.sinama[h]) })),
      )
    : [];
  /** "hacim patlaması (5 gün -%2,8)" — kova başına tek parça, sınama dönemi sayılarıyla. */
  const yaz = (secilen: typeof bulgular) => {
    const kovalar = new Map<KarneKovasi, string[]>();
    for (const b of secilen) {
      const l = kovalar.get(b.s.kova) ?? [];
      l.push(`${b.h} gün ${trPct(fark(b.s.sinama[b.h]), 1, true)}`);
      kovalar.set(b.s.kova, l);
    }
    return [...kovalar]
      .map(([k, l]) => `${KOVA_ADI[k].toLocaleLowerCase('tr')} (${l.join(', ')})`)
      .join('; ');
  };
  const tutan = bulgular.filter((b) => b.hukum === 'tuttu');
  const tutmayan = bulgular.filter((b) => b.hukum !== 'tuttu');

  return (
    <details
      className="anomali__karne"
      data-durum={durum}
      onToggle={(e) => {
        if ((e.currentTarget as HTMLDetailsElement).open) iste();
      }}
    >
      <summary>Bu sinyaller geçmişte ne yaptı? — karne</summary>

      {durum === 'yukleniyor' ? (
        <div aria-live="polite">
          <p className="desk__muted">Geçmiş her gün için radar yeniden kuruluyor…</p>
          <Skeleton count={4} />
        </div>
      ) : null}
      {durum === 'hata' ? <EmptyState tone="error" title="Karne hesaplanamadı" /> : null}

      {durum === 'hazir' && karne ? (
        <>
          <div className="anomali__karne-ozet" aria-live="polite">
            <p>
              Sinyaller {trDayIndex(karne.basGun)} – {trDayIndex(karne.bolmeGunu)} arasında arandı,
              sonrasında ({trDayIndex(karne.sonGun)} gününe kadar) sınandı.{' '}
              {bulgular.length === 0
                ? 'İlk dönemde hiçbir sinyal piyasadan belirgin biçimde ayrışmadı.'
                : `İlk dönemde belirgin çıkan ${bulgular.length} sonucun ${tutan.length} tanesi sonradan da tuttu.`}
            </p>
            {tutan.length > 0 ? (
              <p>
                <strong>Tutan:</strong> {yaz(tutan)}. Tipik hisse, kendi sıradan günlerine göre bu
                kadar {tutan.every((b) => fark(b.s.sinama[b.h]) < 0) ? 'geride kaldı' : 'ayrıştı'}.
              </p>
            ) : null}
            {tutmayan.length > 0 ? (
              <p className="desk__muted">
                <strong>Doğrulanmayan:</strong> {yaz(tutmayan)}. Bunlara dayanarak hareket etmeyin.
              </p>
            ) : null}
          </div>

          {/* Dar ekranda kendi içinde kayıyor: klavyeyle de kaydırılabilsin
              (VirtualTable ile aynı kalıp). */}
          <div
            className="anomali__karne-kaydir"
            tabIndex={0}
            role="region"
            aria-label="Karne tablosu"
          >
            <table className="anomali__tablo" aria-label="Anomali sinyallerinin geçmiş karnesi">
              <thead>
                <tr>
                  <th scope="col">Sinyal</th>
                  <th scope="col" className="num">
                    Olay
                  </th>
                  {ufuklar.map((h) => (
                    <th key={h} scope="col" className="num">
                      {h} gün sonra
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {karne.satirlar.map((s) => (
                  <tr key={s.kova}>
                    <th scope="row">{KOVA_ADI[s.kova]}</th>
                    <td className="num">{s.olay}</td>
                    {ufuklar.map((h) => {
                      const u = s.ufuk[h];
                      if (u.n === 0) {
                        return (
                          <td key={h} className="num desk__muted">
                            olay yok
                          </td>
                        );
                      }
                      return (
                        <td key={h} className="num">
                          <span className="anomali__karne-deger">
                            {trPct(u.medyanFazla, 2, true)} · isabet {trPct(u.isabet * 100, 0)}
                          </span>
                          <span className="anomali__karne-alt desk__muted">
                            sıradan günler {trPct(u.kontrolFazla, 2, true)} · p {pYaz(u.p)}
                            {u.n < EN_AZ_OLAY ? ' · az örnek' : ''}
                          </span>
                          <span className="anomali__karne-alt desk__muted">
                            ortalama {trPct(u.ortalamaFazla, 2, true)}
                          </span>
                          {belirgin(s.kesif[h]) ? (
                            <span className="anomali__karne-alt">
                              {HUKUM_ADI[sinamaHukmu(s.kesif[h], s.sinama[h])]}
                            </span>
                          ) : null}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="anomali__karne-notlar desk__muted">
            <li>
              Sayı: olay günü kapanışından {ufuklar.join(' / ')} gün sonrasına getiri, eksi aynı
              günün piyasa medyanı (fazla getiri). “İsabet”: fazla getirisi pozitif olayların payı.
            </li>
            <li>
              “Sıradan günler”: aynı hisselerin olay olmayan günlerdeki medyanı. Olay medyanı buna
              yakınsa sonuç sinyalden değil hissenin kendisinden geliyordur.
            </li>
            <li>
              “Ortalama”: aynı listeyi eşit parayla alsaydınız, piyasa ortalamasına göre. Medyan
              eksi, ortalama artı olabilir: tipik hisse geride kalırken birkaç büyük kazanan farkı
              kapatır.
            </li>
            <li>
              Tablo bütün dönemi gösteriyor. “Sonradan da tuttu”: ilk dönemde en az {EN_AZ_OLAY}{' '}
              olay, p &lt; {trNum(ANLAMLILIK, 2)} ve sıradan günlerden en az {trNum(PRATIK_ESIK, 1)}{' '}
              puan ayrışma; ikinci dönemde aynı yönde yine aynı koşullar. İkinci dönem seçimde hiç
              kullanılmadı.
            </li>
            <li>
              p, gün başına medyan farkın işaret testi (aynı günün olayları bağımsız değil).
              Pencereler üst üste bindiği için yine de biraz iyimser.
            </li>
            <li>
              Yalnızca bugün işlem gören hisseler var; aradan kotasyondan çıkanlar yok (hayatta
              kalma yanlılığı). Tek dönem: başka bir piyasa rejiminde sonuç farklı olabilir.
            </li>
          </ul>
        </>
      ) : null}
    </details>
  );
}

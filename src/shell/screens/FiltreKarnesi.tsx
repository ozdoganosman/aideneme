import { useEffect, useMemo, useState } from 'react';
import { Skeleton, trNum, trPct } from '../../ui';
import { trAy } from '../../core/format/date';
import {
  EN_AZ_DONEM,
  EN_AZ_HISSE,
  filtreHukmu,
  filtreKarnesi,
  sinanabilir,
  type DonemSonucu,
  type FiltreHukmu,
  type FiltreSonucu,
  type KarneVerisi,
  type UfukKarnesi,
} from '../../core/screen/filtreKarnesi';
import { kuralMetrikleri, type Rule } from '../../core/screen/metrics';
import { karneClient } from '../../data-client/karne';
import type { Market } from '../../data-client/markets';

interface Props {
  market: Market;
  /** Kullanıcının kurduğu bütün kurallar (sınanamayanlar dahil). */
  kurallar: Rule[];
  /** Sektör seçimi varsa kapsam süzgeci. */
  izin?: (sembol: string) => boolean;
  olcutAdi: (id: string) => string;
}

const ay = (gun: number) => trAy(new Date(gun * 86_400_000).toISOString().slice(0, 7));

const puan = (d: DonemSonucu) => (d.gun ? trPct(d.medyanFazla, 1, true) : '—');
const onde = (d: DonemSonucu) => Math.round(d.isabet * d.gun);

export const HUKUM_KISA: Record<FiltreHukmu, string> = {
  onde: 'geçmişte öndeydi, sonradan da tuttu',
  geride: 'geçmişte geride kaldı, sonradan da',
  tekDonem: 'fark tek dönemden, güvenilmez',
  belirsiz: 'geçmişte belirgin fark yok',
  az: 'geçmişte çok az örnek',
};

/** Hazır tarama satırındaki tek cümle. */
export function hazirKarneMetni(s: FiltreSonucu | undefined): string {
  if (!s) return 'Geçmişte sınanamıyor: bilançonun hangi gün bilindiği kayıtlı değildi.';
  const u = s.ufuk[20];
  const h = filtreHukmu(u);
  return h === 'az'
    ? 'Geçmişte çok az örnek.'
    : `20 günde diğerlerine göre ${puan(u.tum)}: ${HUKUM_KISA[h]}.`;
}

function hukumCumlesi(u: UfukKarnesi): string {
  const { tum, kesif, sinama } = u;
  switch (filtreHukmu(u)) {
    case 'onde':
      return `Uyan tipik hisse sonraki 20 günde diğerlerini geçmiş: fark ${puan(tum)}, ${tum.gun} dönemin ${onde(tum)} tanesinde önde. Fark sonradan da tutmuş.`;
    case 'geride':
      return `Uyan tipik hisse sonraki 20 günde diğerlerinin gerisinde kalmış: fark ${puan(tum)}, ${tum.gun} dönemin yalnızca ${onde(tum)} tanesinde önde. Sonradan da böyle sürmüş.`;
    case 'tekDonem':
      return `Fark tek dönemden geliyor: önce ${puan(kesif)}, sonra ${puan(sinama)}. Buna dayanarak hareket etmeyin.`;
    case 'belirsiz':
      return `Belirgin bir fark yok: 20 gün sonunda ${puan(tum)}, ${tum.gun} dönemin ${onde(tum)} tanesinde önde. Şanstan ayırt edilemiyor.`;
    case 'az':
      return `Hüküm için örnek yetmiyor: filtre yalnızca ${tum.gun} dönemde en az ${EN_AZ_HISSE} hisse bulmuş (her yarıda en az ${EN_AZ_DONEM} gerekli).`;
  }
}

/**
 * FİLTRE KARNESİ — kullanıcının kurduğu filtre geçmişte ne yapmış?
 *
 * Açılınca iniyor (~1 MB, sonra önbellekten); filtre değiştikçe yerinde
 * yeniden hesaplanıyor. Çekirdek: core/screen/filtreKarnesi.ts.
 */
export function FiltreKarnesi({ market, kurallar, izin, olcutAdi }: Props) {
  const [acik, setAcik] = useState(false);
  const [veri, setVeri] = useState<KarneVerisi | null | undefined>(undefined);
  const [hata, setHata] = useState(false);

  useEffect(() => {
    if (!acik) return;
    let iptal = false;
    setVeri(undefined);
    setHata(false);
    karneClient
      .veri(market)
      .then((v) => {
        if (!iptal) setVeri(v);
      })
      .catch(() => {
        if (!iptal) setHata(true);
      });
    return () => {
      iptal = true;
    };
  }, [acik, market]);

  const sonuc = useMemo(() => {
    if (!veri) return null;
    const s = sinanabilir(veri, kurallar);
    const yok = [...new Set(s.yok.flatMap(kuralMetrikleri))].filter(
      (m) => !veri.olcutler.includes(m),
    );
    // Yalnızca sektör seçiliyken de sınanabilir; hiç kural kalmadıysa sınanacak
    // bir şey yok.
    const karne = s.var.length > 0 || (izin && kurallar.length === 0);
    return { karne: karne ? filtreKarnesi(veri, s.var, izin) : null, yok };
  }, [veri, kurallar, izin]);

  const bol = veri ? Math.round(veri.gunler.length * 0.6) : 0;

  return (
    <details
      className="radar__karne"
      onToggle={(e) => setAcik((e.currentTarget as HTMLDetailsElement).open)}
    >
      <summary>Bu filtre geçmişte ne yaptı?</summary>
      {!acik ? null : hata ? (
        <p role="alert">Karne verisi indirilemedi.</p>
      ) : veri === undefined ? (
        <Skeleton count={3} />
      ) : veri === null ? (
        <p className="desk__muted">Bu piyasa için karne verisi üretilmemiş.</p>
      ) : (
        <>
          {sonuc && sonuc.yok.length > 0 ? (
            <p className="radar__karne-eksik" role="note">
              {sonuc.karne ? 'Şu ölçütler hariç sınandı' : 'Bu ölçütler geçmişe kurulamıyor'}:{' '}
              {sonuc.yok.map(olcutAdi).join(', ')}.
            </p>
          ) : null}
          {sonuc?.karne ? (
            <>
              <p aria-live="polite" className="radar__karne-hukum">
                {hukumCumlesi(sonuc.karne.ufuk[20])}
              </p>
              <table aria-label="Filtrenin geçmiş karnesi">
                <thead>
                  <tr>
                    <th scope="col">Sonraki</th>
                    <th scope="col" className="num">
                      Tümü
                    </th>
                    <th scope="col" className="num">
                      İlk dönem
                    </th>
                    <th scope="col" className="num">
                      Son dönem
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {veri.ufuklar.map((h) => {
                    const u = sonuc.karne!.ufuk[h];
                    return (
                      <tr key={h}>
                        <th scope="row">{h} gün</th>
                        {[u.tum, u.kesif, u.sinama].map((d, i) => (
                          <td key={i} className="num">
                            {puan(d)}
                            <span className="desk__muted">
                              {' '}
                              {onde(d) || 0}/{d.gun}
                            </span>
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <details className="radar__karne-not">
                <summary>Nasıl hesaplandı?</summary>
                <ul className="desk__muted">
                  <li>
                    {ay(veri.gunler[0])} – {ay(veri.gunler[veri.gunler.length - 1])} arasında her 20
                    işlem gününde filtre bütün piyasaya kuruldu. Fark: uyanların medyan getirisi
                    eksi kalanların medyan getirisi. Yanındaki sayı, önde bitirdiği dönem / sayılan
                    dönem. İlk dönem {ay(veri.gunler[bol - 1])} ayında bitiyor.
                  </li>
                  <li>
                    Masraf düşülmedi. Yalnızca bugün işlem gören hisseler var; borsadan çıkanlar
                    yok, bu yüzden sonuç biraz iyimser olabilir.
                  </li>
                  <li>
                    Eşikleri bu tabloya bakarak ayarlarsanız sonuç kanıt olmaktan çıkar: yeterince
                    deneme yapınca şansla iyi görünen bir filtre mutlaka bulunur. Eşik: p &lt;{' '}
                    {trNum(0.05, 2)}.
                  </li>
                </ul>
              </details>
            </>
          ) : null}
        </>
      )}
    </details>
  );
}

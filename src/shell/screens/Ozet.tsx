import { useEffect, useMemo, useState } from 'react';
import { Badge, Button, EmptyState, Select, Skeleton, trNum } from '../../ui';
import { trDay, trDayIndex } from '../../core/format/date';
import { ANOMALI_TURLERI, type AnomaliSonucu } from '../../core/screen/anomali';
import {
  FUNDAMENTAL_METRIC_DEFS,
  TABLO_ISTEYEN,
  withFundamentals,
} from '../../core/screen/fundamentalMetrics';
import { computeRatios } from '../../core/fundamentals/metrics';
import type { FundamentalsSnapshot } from '../../core/fundamentals/types';
import { taramaFarki, type TaramaFarki } from '../../core/screen/gunlukOzet';
import { HAZIRLAR, araliklarKurallara } from '../../core/screen/hazirlar';
import {
  DEFAULT_SCREEN_PARAMS,
  kuralMetrikleri,
  metricsWithoutData,
  type ScreenRow,
} from '../../core/screen/metrics';
import { withSectors, type SectorMap } from '../../core/screen/sectors';
import { encodeScreen, type SavedScreen } from '../../core/screen/share';
import { fundamentalsClient } from '../../data-client/fundamentals';
import { MARKETS, MARKET_LABEL, type Market } from '../../data-client/markets';
import { sectorsClient } from '../../data-client/sectors';
import { Announce } from '../Announce';
import { DataError } from '../DataError';
import { loadSaved } from '../kayitliTarama';
import { LoadNote } from '../LoadNote';
import type { UrlState } from '../urlState';
import { useAnalysis } from '../useAnalysis';
import { TUR_ADI } from './AnomaliRadari';

interface Props {
  state: UrlState;
  push: (patch: UrlState) => void;
}

/** Satırda adı yazılan en çok sembol; kalanı sayıyla. */
const EN_FAZLA = 12;
const TEMEL = new Set(FUNDAMENTAL_METRIC_DEFS.map((d) => d.id));

interface Tarama extends SavedScreen {
  hazir: boolean;
}

/** Yalnızca bilançoyla değişen hazır taramada günlük fark olmaz; listede yok. */
const HAZIR_TARAMALAR: Tarama[] = HAZIRLAR.map((h) => ({
  name: h.ad,
  rules: araliklarKurallara(h.araliklar),
  params: DEFAULT_SCREEN_PARAMS,
  sectors: [],
  hazir: true,
})).filter((t) => !t.rules.every((r) => TABLO_ISTEYEN.has(r.metric)));

/** Kayıtlı tarama hazırla aynı adı taşıyabilir. */
const ad = (t: Tarama) => (t.hazir ? t.name : `Kayıtlı ${t.name}`);

interface Sonuc {
  gun: number;
  dun: number;
  farklar: { tarama: Tarama; fark: TaramaFarki | null }[];
}

function Semboller({
  liste,
  nerede,
  onSelect,
}: {
  liste: string[];
  /** Aynı sembol birkaç listede olabiliyor; düğme adı hangisi olduğunu söylüyor. */
  nerede: string;
  onSelect: (s: string) => void;
}) {
  return (
    <span className="ozet__semboller">
      {liste.slice(0, EN_FAZLA).map((s) => (
        <button
          key={s}
          type="button"
          className="ozet__sembol"
          aria-label={`${s}, ${nerede}`}
          onClick={() => onSelect(s)}
        >
          {s}
        </button>
      ))}
      {liste.length > EN_FAZLA ? (
        <span className="desk__muted">ve {liste.length - EN_FAZLA} tane daha</span>
      ) : null}
    </span>
  );
}

/**
 * GÜNLÜK ÖZET — "dünden bugüne ne değişti?"
 *
 * Veri akşam yenileniyor; bu sayfa son işlem gününü bir öncekiyle kıyaslıyor.
 * Kayıtlı taramalar yalnızca bu tarayıcıda durduğu için hesap da burada: sunucu
 * onları görmüyor, dolayısıyla bildirim de gönderemiyor.
 */
export default function Ozet({ state, push }: Props) {
  const market = (MARKETS.includes(state.m as Market) ? state.m : 'bist') as Market;
  const analysis = useAnalysis(market);
  const [taramalar] = useState<Tarama[]>(() => [
    ...loadSaved().map((t) => ({ ...t, hazir: false })),
    ...HAZIR_TARAMALAR,
  ]);
  const [snapshot, setSnapshot] = useState<FundamentalsSnapshot | null>(null);
  const [sektorler, setSektorler] = useState<SectorMap | null | undefined>(undefined);
  const [sonuc, setSonuc] = useState<Sonuc | null>(null);
  const [anomali, setAnomali] = useState<AnomaliSonucu | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [fiyat, setFiyat] = useState<Map<string, number>>(() => new Map());

  const client = analysis.client;
  useEffect(() => {
    if (analysis.status !== 'ready' || !client) return;
    let iptal = false;
    setSonuc(null);
    setAnomali(null);
    setHata(null);
    setSektorler(undefined);
    (async () => {
      const tablo = taramalar.some((t) =>
        t.rules.some((r) => kuralMetrikleri(r).some((m) => TABLO_ISTEYEN.has(m))),
      );
      const [snap, sektor, tablolar] = await Promise.all([
        fundamentalsClient.snapshot(market).catch(() => null),
        sectorsClient.map(market).catch(() => null),
        // 3 MB: yalnızca kayıtlı bir tarama istiyorsa.
        tablo ? fundamentalsClient.allFinancials(market) : null,
      ]);
      if (iptal) return;
      setSnapshot(snap);
      setSektorler(sektor);

      const zengin = (rows: ScreenRow[]) =>
        withSectors(
          snap
            ? withFundamentals(rows, {
                snapshot: snap,
                financialsOf: tablolar ? (s) => tablolar.get(s) : undefined,
              })
            : rows,
          sektor,
        );
      // Aynı parametreyi paylaşan taramalar tek ölçümden okuyor.
      const olcum = new Map<string, Promise<{ bugun: ScreenRow[]; dun: ScreenRow[] }>>();
      let gun = 0;
      let dun = 0;
      const olc = (p: Tarama['params']) => {
        const params = { ...DEFAULT_SCREEN_PARAMS, ...p };
        const anahtar = JSON.stringify(params);
        const var_ = olcum.get(anahtar);
        if (var_) return var_;
        const is = Promise.all([
          client.zamanMakinesi(market, params, 0),
          client.zamanMakinesi(market, params, 1),
        ]).then(([b, d]) => {
          gun = b.gun;
          dun = d.gun;
          return { bugun: zengin(b.rows), dun: zengin(d.rows) };
        });
        olcum.set(anahtar, is);
        return is;
      };
      const farklar: Sonuc['farklar'] = [];
      for (const tarama of taramalar) {
        const r = await olc(tarama.params);
        if (iptal) return;
        // Ölçütün verisi bu piyasada hiç yoksa "sıfır hisse uydu" denemez.
        const verisiz = metricsWithoutData(r.bugun, tarama.rules).length > 0;
        farklar.push({ tarama, fark: verisiz ? null : taramaFarki(tarama, r.bugun, r.dun) });
        if (farklar.length === 1) setFiyat(new Map(r.bugun.map((x) => [x.symbol, x.values.last])));
      }
      setSonuc({ gun, dun, farklar });

      const a = await client.anomali(market, sektor ? sektor.of : null);
      if (!iptal) setAnomali(a);
    })().catch((e: unknown) => {
      if (!iptal) setHata(e instanceof Error ? e.message : String(e));
    });
    return () => {
      iptal = true;
    };
  }, [analysis.status, client, market, taramalar]);

  const sembolAc = (s: string) => push({ v: 'sembol', s, m: market });
  const kayitliVar = taramalar.some((t) => !t.hazir);
  const yeni = useMemo(() => {
    const sinir = Date.now() / 1000 - 7 * 86400;
    return (snapshot?.yeni ?? []).filter(([, , t]) => t >= sinir);
  }, [snapshot]);

  return (
    <div className="ozet" data-durum={sonuc && anomali ? 'hazir' : hata ? 'hata' : 'bekliyor'}>
      <div className="ozet__ust">
        <Select
          label="Piyasa"
          value={market}
          onChange={(m) => push({ m })}
          options={MARKETS.map((m) => ({ value: m, label: MARKET_LABEL[m] }))}
        />
        {sonuc ? (
          <p>
            <strong>{trDayIndex(sonuc.gun)}</strong> kapanışı, {trDayIndex(sonuc.dun)} gününe göre.
          </p>
        ) : null}
      </div>
      <Announce message={sonuc ? `Günlük özet hazır: ${trDayIndex(sonuc.gun)}.` : ''} />

      {analysis.status === 'error' ? (
        <DataError title="Piyasa verisi indirilemedi" detail={analysis.error} />
      ) : hata ? (
        <EmptyState tone="error" title="Özet hesaplanamadı" description={hata} />
      ) : !sonuc ? (
        <>
          <LoadNote progress={analysis.progress} />
          <Skeleton count={6} />
        </>
      ) : (
        <>
          <section className="pulse__panel" aria-label="Taramalarda değişenler">
            <header>
              <h2>Taramalarda değişenler</h2>
              {!kayitliVar ? (
                <span className="desk__muted">
                  Tarayıcıda kaydettiğiniz taramalar da burada görünür.
                </span>
              ) : null}
            </header>
            <ul className="ozet__liste">
              {sonuc.farklar.map(({ tarama, fark }) => (
                <li key={`${tarama.hazir}-${tarama.name}`}>
                  <div className="ozet__baslik">
                    <h3>{tarama.name}</h3>
                    {tarama.hazir ? null : <Badge tone="accent">Kayıtlı</Badge>}
                    {fark ? <span className="desk__muted">{fark.uyan} hisse uyuyor</span> : null}
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={`${ad(tarama)}: tarayıcıda aç`}
                      onClick={() =>
                        push({
                          v: 'tarayici',
                          m: market,
                          f: encodeScreen({
                            rules: tarama.rules,
                            params: tarama.params,
                            sectors: tarama.sectors ?? [],
                            sort: { metric: 'chg1', dir: 'desc' },
                          }),
                        })
                      }
                    >
                      Aç
                    </Button>
                  </div>
                  {!fark ? (
                    <p className="desk__muted">Bu piyasada ölçütlerinin verisi yok.</p>
                  ) : fark.giren.length + fark.cikan.length + fark.olculemeyen.length === 0 ? (
                    <p className="desk__muted">Değişen yok.</p>
                  ) : (
                    <>
                      {fark.giren.length > 0 ? (
                        <p>
                          <span className="ozet__etiket">Giren {fark.giren.length}</span>
                          <Semboller
                            liste={fark.giren}
                            nerede={`${ad(tarama)}: giren`}
                            onSelect={sembolAc}
                          />
                        </p>
                      ) : null}
                      {fark.cikan.length > 0 ? (
                        <p>
                          <span className="ozet__etiket">Çıkan {fark.cikan.length}</span>
                          <Semboller
                            liste={fark.cikan}
                            nerede={`${ad(tarama)}: çıkan`}
                            onSelect={sembolAc}
                          />
                        </p>
                      ) : null}
                      {fark.olculemeyen.length > 0 ? (
                        <p className="desk__muted">
                          Dün uyuyordu, bugün ölçülemiyor: {fark.olculemeyen.join(', ')}
                        </p>
                      ) : null}
                    </>
                  )}
                </li>
              ))}
            </ul>
            {sonuc.farklar.some(({ tarama }) =>
              tarama.rules.some((r) => kuralMetrikleri(r).some((m) => TEMEL.has(m))),
            ) ? (
              <p className="desk__muted">
                Bilanço ölçütleri iki günde de bugünkü tabloyla hesaplanır; değişen yalnızca fiyat.
              </p>
            ) : null}
          </section>

          {market === 'bist' ? (
            <section className="pulse__panel" aria-label="Yeni gelen bilançolar">
              <header>
                <h2>Yeni gelen bilançolar</h2>
                <span className="desk__muted">son 7 gün</span>
              </header>
              {!snapshot ? (
                <p className="desk__muted">Bilanço verisi indirilemedi.</p>
              ) : !snapshot.yeni ? (
                <p className="desk__muted">
                  Geliş günleri henüz kaydedilmemiş; ilk veri yenilemesinden sonra başlayacak.
                </p>
              ) : yeni.length === 0 ? (
                <p className="desk__muted">Bu hafta yeni bilanço gelmedi.</p>
              ) : (
                <ul className="ozet__bilanco">
                  {yeni.map(([s, donem, t]) => {
                    const row = snapshot.symbols[s];
                    const pe = row ? computeRatios({ row, price: fiyat.get(s) ?? NaN }).pe : NaN;
                    return (
                      <li key={`${s}-${donem}`}>
                        <button
                          type="button"
                          className="ozet__sembol"
                          aria-label={`${s}, yeni bilanço ${donem}`}
                          onClick={() => sembolAc(s)}
                        >
                          {s}
                        </button>{' '}
                        {donem}
                        <span className="desk__muted">
                          {' '}
                          {trDay(t)}
                          {Number.isFinite(pe) ? `, F/K ${trNum(pe as number, 1)}` : ''}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ) : null}

          <section className="pulse__panel" aria-label="Olağandışı hareketler">
            <header>
              <h2>Olağandışı hareketler</h2>
              <Button size="sm" variant="secondary" onClick={() => push({ v: 'nabiz', m: market })}>
                Ayrıntı Nabız’da
              </Button>
            </header>
            {!anomali ? (
              <Skeleton count={3} />
            ) : (
              <>
                {ANOMALI_TURLERI.map((t) => {
                  if (anomali.yaygin[t])
                    return (
                      <p key={t} className="desk__muted">
                        {TUR_ADI[t]}: piyasa geneline yayılmış ({anomali.tetiklenen[t]} sembol),
                        tekil olay değil.
                      </p>
                    );
                  const l = anomali.satirlar
                    .filter((s) => s.tetikler.includes(t))
                    .map((s) => s.symbol);
                  return l.length > 0 ? (
                    <p key={t}>
                      <span className="ozet__etiket">
                        {TUR_ADI[t]} {l.length}
                      </span>
                      <Semboller
                        liste={l}
                        nerede={`olağandışı: ${TUR_ADI[t]}`}
                        onSelect={sembolAc}
                      />
                    </p>
                  ) : null;
                })}
                {anomali.satirlar.length === 0 ? (
                  <p className="desk__muted">Kendi geçmişinin dışına çıkan hisse yok.</p>
                ) : null}
                {sektorler === null ? (
                  <p className="desk__muted">
                    Sektör dosyası yok; sektörden kopma ve korelasyon ölçülemedi.
                  </p>
                ) : null}
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}

# Borsa — Yüksek Performanslı Web Grafiği

Milyonlarca mumu **kasmadan** pan/zoom edebilen, web tabanlı borsa/trading grafiği.
**React + TypeScript + Vite** ve **TradingView Lightweight Charts** üzerine kurulu.
Veri: **API key gerektirmeyen, ücretsiz Binance public API** (gerçek piyasa, canlı
WebSocket) + offline stres testi için **sentetik üreteç**.

## Canlı demo

Her push'ta build alınıp `gh-pages` branch'ine yayınlanır:
**https://ozdoganosman.github.io/aideneme/**

**Tek seferlik kurulum:** Repo → **Settings → Pages → Build and deployment →
Source: "Deploy from a branch" → Branch: `gh-pages` / `(root)` → Save.**
Sonrasında her push siteyi otomatik günceller.

## Neden kasmıyor?

Performansın sırrı kütüphane değil, **viewport decimation + LOD**'dur
(`src/chart/lod.ts`):

- Tüm veri seti bellekte tutulur (kolon bazlı `Float64Array`'ler).
- Grafiğe **her zaman yalnızca görünen aralığın, ekran çözünürlüğüne indirgenmiş
  bir penceresi** beslenir (min/max OHLC kovaları, ~4000 nokta).
- Çizilen nokta sayısı **veri boyutundan bağımsız**; yakınlaştıkça detay artar
  (LOD adımları 2'nin katı stride ile).

Sonuç: 1m, 100k veya milyonlarca mum — pan/zoom hep akıcı.

## Yeni nesil sürüm (Faz 0–1 tamamlandı)

Bu repo, [`docs/plan/next-gen-finans-platformu.md`](docs/plan/next-gen-finans-platformu.md)
planına göre yeniden kuruluyor. İlk iki faz yayında:

- **`core/` katmanı** (`src/core/`): saf TypeScript analiz kodu — DOM, React ve
  I/O lint ile yasak; Node'da ve Worker'da aynı kodla çalışır.
- **Tasarım sistemi** (`src/ui/`): token tabanlı iki tema + 18 erişilebilir
  primitive. Canlı galeri: `next.html?v=kitaplik`.
- **Uygulama kabuğu** (`src/shell/`): 7 ekran, `Cmd/Ctrl+K` komut paleti,
  paylaşılabilir URL durumu, tek responsive ağaç (ayrı mobil bileşen yok).
- **Zayıf makine ölçümü**: `npm run perf -- 6 3` — CPU'yu 6× yavaşlatıp (düşük
  güçlü dizüstü) her ekranın ana thread bloklarını ölçer. Normal makinede
  hiçbir ekranda 50 ms'yi aşan görev yok; bulgular ve iyileştirmeler
  [`docs/plan/performans.md`](docs/plan/performans.md).
- **Kalite kapısı**: `npm run verify` → tip · lint · biçim · test · build ·
  performans bütçesi. CI'da da aynısı çalışır (`.github/workflows/verify.yml`).

- **Kolonsal veri hattı** (Faz 2): verbose JSON → `.bin` (bar başına 24 bayt,
  ~3,7× küçülme) + manifest + `latest-250` paketi. Üretici
  `scripts/pack_data.py`, saf çözücü `src/core/data/pack.ts`, hash tabanlı
  IndexedDB önbelleği `src/data-client/`. Format:
  [`docs/plan/veri-formati.md`](docs/plan/veri-formati.md).
- **Sembol Masası** (`next.html?v=sembol`): LOD grafik çekirdeği üzerinde mum +
  hacim + EMA, her metriğin formülünü/penceresini açan provenance katmanı ve
  veri sağlık paneli (eksik bar, bölünme benzeri sıçrama, bayatlık).

- **Tarayıcı ve Karşılaştır** (Faz 3): Worker havuzunda canlı parametreli tarama
  (200 sembol × 250 bar → 40 ms), NaN'ı "uygun" saymayan kural motoru, kayıtlı
  taramalar; korelasyon matrisi + ortalama bağlantılı hiyerarşik kümeleme ve
  bağımlılıksız canvas ile normalize getiri karşılaştırması.

- **Strateji Laboratuvarı** (Faz 4): JSON'a serileşen kural DSL'i, look-ahead'i
  yapısal olarak engelleyen olay güdümlü backtest (komisyon + slipaj + likidite
  tavanı, T+1 emir), Sortino/Calmar/Ulcer/MAE-MFE metrikleri ve **beş doğrulama
  rozeti**: maliyet · OOS (walk-forward) · parametre platosu · permütasyon
  p-değeri · deflated Sharpe. Her rozet tıklanınca gerekçesini gösterir.

- **Portföy** (Faz 5): ağırlıklı ortalama maliyetli defter, reel (TÜFE
  düzeltmeli) getiri, para ağırlıklı getiri (IRR), tarihsel VaR/CVaR,
  yoğunlaşma ve gerçekten yaşanmış stres pencereleri (2018 kur şoku, Mart 2020,
  Şubat 2023). İşlemler yalnızca tarayıcıda saklanır.

- **Temel analiz** (Faz 5): kompakt finansal tablo hattı (sembol başına ~14
  kalem + tüm piyasa için tek anlık görüntü), TTM çarpanlar (kümülatif çeyrek
  tuzağı kapalı), Piotroski benzeri kalite skoru ve **teknik + temel karışık
  filtreler** ("RSI 40–70 VE F/K < 10 VE ciro büyümesi %20+").

- **Rapor** (Faz 6): tek sayfalık, paylaşılabilir ve yazdırılabilir sembol
  özeti. Her metriğin yanında formülü ve hesaplandığı pencere yazılı; `@media
  print` kabuğu gizliyor, bölümler sayfa arasında bölünmüyor. Bağlantı tüm
  seçimi taşıdığı için karşı taraf aynı raporu açıyor.

- **Model** (Faz 6): dürüst tahmin katmanı. Üçlü bariyer etiketleme, nedensel
  özellikler, purged K-fold + embargo, L2 lojistik regresyon ve eğitim
  katmanından öğrenilen Platt kalibrasyonu. Kural kodda yazılı: **model kartı
  olmadan olasılık gösterilmez** — kart "kullanma" derse tahmin hiç
  hesaplanmaz. Kartta AUC, Brier, kalibrasyon hatası, güvenilirlik kovaları,
  "her zaman taban oranı söyle" modeliyle karşılaştırma ve özellik
  katsayılarının katmanlar arası kararlılığı var.

Kök adres (`index.html`) ve `next.html` aynı uygulamayı açar; ikincisi
paylaşılmış eski bağlantılar için duruyor. İlk arayüz Aralık 2026'da kaldırıldı.
Durum ve sapmalar: [`docs/plan/faz-0-1-durum.md`](docs/plan/faz-0-1-durum.md),
[`docs/plan/faz-2-durum.md`](docs/plan/faz-2-durum.md),
[`docs/plan/faz-3-durum.md`](docs/plan/faz-3-durum.md),
[`docs/plan/faz-4-durum.md`](docs/plan/faz-4-durum.md),
[`docs/plan/faz-5-durum.md`](docs/plan/faz-5-durum.md),
[`docs/plan/faz-6-durum.md`](docs/plan/faz-6-durum.md).

## Çalıştırma

Depoda veri YOK (`public/data` gitignore'da). Yeni bir klonda önce örnek veri
seti üretin — tohum sabit olduğu için herkeste aynı baytlar oluşur:

```bash
python scripts/make_sample_data.py          # 60 sembol × 1200 bar
python scripts/make_sample_data.py --symbols 200 --bars 3400   # daha büyük
```

Veri sentetiktir ve öyle etiketlenir (semboller `X000…`, sektör kaynağı
"Sentetik (yerel)"); gerçek piyasa verisiyle karışmaz.

```bash
npm install
npm run dev      # http://localhost:5173
# veya
npm run build && npm run preview
```

## Kullanım

- **Kaynak**: Sentetik (offline) veya Binance (canlı)
- **Sembol**: kutuya yaz → otomatik tamamlama önerir (Binance seçiliyken tüm
  pariteler ~2000+; offline'da yerleşik liste). Öneriden seç veya Enter.
- **Periyot**: 1m / 5m / 15m / 1h / 4h / 1d
- **Mum**: üretilecek/çekilecek bar sayısı (Sentetik'te milyonları dene)
- **Yükle** · **Canlı** (Binance'de WebSocket, sentetikte simülasyon)
- Grafik: sürükle = kaydır, tekerlek = zoom, çift tık = sığdır, üzerine gel = OHLCV

## Mimari

```
src/
├── main.tsx               React girişi
├── App.tsx                durum + toolbar + canlı feed
├── index.css             koyu tema / yerleşim
├── components/
│   ├── Chart.tsx          Lightweight Charts sarmalayıcı (mum + hacim)
│   └── SymbolSearch.tsx   otomatik tamamlamalı sembol arama
├── chart/
│   └── lod.ts             viewport decimation + LOD (performansın kalbi)
└── data/
    ├── types.ts           Candles (kolon bazlı tipli diziler), periyotlar
    ├── synthetic.ts       GBM ile milyonlarca mum (offline)
    └── binance.ts         ücretsiz/key'siz REST klines + exchangeInfo + WS
```

## Veri kaynakları

- **Binance** (ücretsiz, **API key YOK**): `klines` (geçmiş), `exchangeInfo`
  (sembol listesi), `@kline` WebSocket (canlı). Tarayıcıdan CORS ile çalışır.
- **Sentetik**: geometrik Brownian hareketi; internet gerekmez.
- **BIST (statik, key'siz, proxy'siz)**: Veri **CI'da sunucu tarafında**
  `scripts/build_bist.py` ile (`borsapy` paketi) çekilip `public/data/bist/*.json`
  olarak yazılır; uygulama bu JSON'ları **kendi origin'inden** okur — yani
  tarayıcıda CORS/key/proxy derdi yok. Günlük (1g) OHLCV. Veri her deploy'da ve
  hafta içi zamanlanmış çalışmada tazelenir (`.github/workflows/deploy.yml`).
  Sembol listesi `scripts/build_bist.py` içinden genişletilebilir.

## İndikatörler

İki özel indikatör (kullanıcının Pine script'lerinden) tüm veri üzerinde
hesaplanır (`src/indicators/calc.ts`) ve mumlarla aynı kovalara indirgenir:

- **Williams Paşa** — Williams %R(+100), length 260, EMA'sı, 98/50/5 çizgileri
- **NizamiCedid (3. Selim)** — MACD (EMA 120/260, signal 50), VWMA-185 "eMACD",
  fast EMA'ya normalize histogram/çizgiler + delta alanı, EMA 377/610 overlay

## Dağıtım

`.github/workflows/deploy.yml` her push'ta build alır ve GitHub Pages'e yayınlar.
`vite.config.ts` içinde `base: './'` olduğundan alt-yol (`/aideneme/`) altında sorunsuz çalışır.

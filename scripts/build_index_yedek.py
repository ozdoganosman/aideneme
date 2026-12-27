#!/usr/bin/env python3
"""
BIST endeks serileri için YEDEK kaynak.

    public/data/bist/<ENDEKS>.json        eksik günler eklenir
    public/data/bist/endeks-kaynak.json   {ENDEKS: {"k": "isyatirim"|"hisse", "bas": gün}}

NEDEN VAR: ana kaynak (TradingView) 30 Kasım 2026'dan sonra 52 endeksin
çoğuna "No data received" dönmeye başladı. Hisseler güncel kaldığı için hiçbir
şey kırmızı yanmadı; sektör paneli 23 endeksin 22'sini 30 Kasım'da biten
pencereyle, Banka'yı 25 Aralık'ta biten pencereyle AYNI listede sıraladı.

İKİ BASAMAK, sırayla:

1. İş Yatırım endeks geçmişi — bilançoları da aynı siteden alıyoruz. Yalnızca
   KAPANIŞ veriyor; açılış/yüksek/düşük kapanışa eşitleniyor. Bağlanmadan önce
   ÖRTÜŞME sınanıyor: ortak günlerde iki kaynak aynı seviyeyi vermiyorsa
   (tolerans %0,2) kullanılmıyor. Yanlış endeksi sessizce eklemek, eksik
   endeksten kötüdür. Zaman damgasının hangi güne düştüğü de tahmin edilmiyor:
   0 ve +1 günlük kayma denenip örtüşen seçiliyor.

2. Hisselerden hesap — yalnızca 23 ALT SEKTÖR endeksi için. Resmî son
   kapanıştan itibaren, sektörün hisselerinin piyasa değeriyle ağırlıklı günlük
   getirisi zincirleniyor. Resmî endeksin fiili dolaşım ağırlığı elimizde yok;
   bu bir TAHMİN ve kaynak dosyasında "hisse" diye işaretleniyor, arayüz de
   öyle yazıyor. Her turda resmî son günden BAŞTAN hesaplanıyor; tahminin
   üstüne tahmin zincirlenmiyor.

Çalıştırma: python scripts/build_index_yedek.py [--self-test]
"""
from __future__ import annotations

import json
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

GUN = 86400
KOK = Path(__file__).resolve().parent.parent
BIST = KOK / "public" / "data" / "bist"
KAYNAK_DOSYA = "endeks-kaynak.json"
URL = (
    "https://www.isyatirim.com.tr/_Layouts/15/IsYatirim.Website/Common/"
    "ChartData.aspx/IndexHistoricalAll"
)
TOLERANS = 0.002
EN_AZ_ORTAK = 10
# Bu kadar günden az geride kalan endekse dokunulmuyor (0 = aynı gün).
EN_AZ_HISSE = 3
# BIST günlük fiyat marjı %10; bunun dışındaki "getiri" bölünme/veri arızasıdır.
GETIRI_SINIRI = 0.12


def oku(yol: Path) -> list[dict]:
    try:
        d = json.loads(yol.read_text(encoding="utf-8"))
        return [r for r in d.get("data", []) if r.get("c")]
    except (OSError, json.JSONDecodeError, AttributeError):
        return []


def yaz(yol: Path, kayitlar: list[dict]) -> None:
    yol.write_text(json.dumps({"data": kayitlar}, separators=(",", ":")), encoding="utf-8")


def gun(r: dict) -> int:
    return int(r["t"]) // GUN


def duz_bar(g: int, kapanis: float) -> dict:
    """Yalnızca kapanışı bilinen gün. Sahte gövde ya da fitil çizilmez."""
    c = round(kapanis, 4)
    return {"t": g * GUN, "o": c, "h": c, "l": c, "c": c, "v": 0}


def isyatirim_cek(kod: str, bas_gun: int, son_gun: int) -> list[tuple[float, float]]:
    """[(epoch saniye, kapanış)] — ağ. TLS doğrulaması KAPATILMIYOR."""
    import requests

    try:
        import truststore

        truststore.inject_into_ssl()
    except ImportError:
        pass

    def damga(g: int, saat: str) -> str:
        return datetime.fromtimestamp(g * GUN, timezone.utc).strftime("%Y%m%d") + saat

    # Kaynak arada bir aralığı yok sayıp yalnızca son ~9 günü döndürüyor; hangi
    # endekste olacağı her koşuda değişiyor (ölçüldü). Kısa cevap yeniden
    # soruluyor, en uzunu tutuluyor.
    beklenen = (son_gun - bas_gun) * 5 / 7 * 0.6
    en_iyi: list[tuple[float, float]] = []
    for deneme in range(4):
        try:
            r = requests.get(
                URL,
                params={
                    "period": "1440",
                    "from": damga(bas_gun, "000000"),
                    "to": damga(son_gun, "235959"),
                    "endeks": kod,
                },
                headers={
                    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/125.0 Safari/537.36",
                    "Referer": "https://www.isyatirim.com.tr/tr-tr/analiz/Sayfalar/default.aspx",
                },
                timeout=15,
            )
            r.raise_for_status()
            govde = r.json()
            ham = govde.get("data", []) if isinstance(govde, dict) else govde
            satirlar = [(float(x[0]) / 1000, float(x[1])) for x in ham or [] if len(x) >= 2 and x[1]]
            if len(satirlar) > len(en_iyi):
                en_iyi = satirlar
            if len(en_iyi) >= beklenen:
                break
        except Exception as e:  # noqa: BLE001
            print(f"[endeks] {kod}: İş Yatırım denemesi {deneme + 1} ({e})", file=sys.stderr)
        time.sleep(1 + deneme)
    return en_iyi


def bagla(resmi: list[dict], yedek: list[tuple[float, float]], son_gun: int) -> list[dict] | None:
    """Örtüşme tutuyorsa resmî seri + yedeğin yeni günleri; tutmuyorsa None."""
    var = {gun(r): float(r["c"]) for r in resmi}
    resmi_son = max(var)
    for kayma in (0, 1):
        # +3 saat: kaynak gün damgasını Türkiye gece yarısıyla veriyor
        # (21:00 UTC, önceki gün); UTC gece yarısı olsa da sonuç değişmez.
        g = {int((t + 3 * 3600) // GUN) + kayma: c for t, c in yedek}
        ortak = [d for d in g if d in var]
        if len(ortak) < EN_AZ_ORTAK:
            continue
        tutan = sum(abs(g[d] / var[d] - 1) <= TOLERANS for d in ortak)
        if tutan / len(ortak) < 0.9:
            continue
        yeni = sorted(d for d in g if resmi_son < d <= son_gun)
        return resmi + [duz_bar(d, g[d]) for d in yeni] if yeni else None
    return None


def hisseden_hesapla(
    resmi: list[dict], hisseler: dict[str, dict[int, float]], sermaye: dict[str, float], son_gun: int
) -> list[dict] | None:
    """
    Resmî son kapanıştan, hisselerin piyasa değeri ağırlıklı getirisiyle ilerler.
    Bir gün hisselerin yarısından azı işlem gördüyse o gün atlanır.
    """
    resmi_son = max(gun(r) for r in resmi)
    seviye = float(resmi[-1]["c"])
    uyeler = {s: f for s, f in hisseler.items() if sermaye.get(s)}
    if len(uyeler) < EN_AZ_HISSE:
        return None
    onceki = {
        s: f[max(d for d in f if d <= resmi_son)] for s, f in uyeler.items() if any(d <= resmi_son for d in f)
    }
    gunler = sorted({d for f in uyeler.values() for d in f if resmi_son < d <= son_gun})
    ek = []
    for d in gunler:
        pay = payda = 0.0
        gorulen = 0
        for s, f in uyeler.items():
            c, o = f.get(d), onceki.get(s)
            if not c:
                continue
            gorulen += 1
            if o:
                r = c / o - 1
                if abs(r) <= GETIRI_SINIRI:
                    w = o * sermaye[s]
                    pay += w * r
                    payda += w
            onceki[s] = c
        if gorulen * 2 < len(uyeler) or payda <= 0:
            continue
        seviye *= 1 + pay / payda
        ek.append(duz_bar(d, seviye))
    return resmi + ek if ek else None


def agirliklar(sermaye: dict[str, float | None], bar: dict[str, list[dict]]) -> dict[str, float]:
    """
    Pay adedi yerine geçen ağırlık. Sigorta ve finansal kiralamada bilanço
    kaynağı hiç tablo vermiyor; orada ağırlık, ortalama günlük işlem
    değerinden türetiliyor. İki ölçü AYNI endekste karıştırılmıyor.
    """
    dolu = {s: float(v) for s, v in sermaye.items() if v}
    if len(dolu) * 2 >= len(sermaye) and len(dolu) >= EN_AZ_HISSE:
        return dolu
    out = {}
    for s, b in bar.items():
        son = [r for r in b[-60:] if r.get("v")]
        if son:
            # değer / fiyat: hisseden_hesapla ağırlığı fiyatla çarpıyor.
            out[s] = sum(r["c"] * r["v"] for r in son) / len(son) / son[-1]["c"]
    return out


def resmi_mi(kayitlar: list[dict]) -> bool:
    """Son bar ana kaynaktan mı: gerçek günde yüksek ≠ düşük."""
    return bool(kayitlar) and kayitlar[-1]["h"] != kayitlar[-1]["l"]


def tamamla(dizin: Path, endeksler: list[str], cek=isyatirim_cek) -> dict[str, dict]:
    from build_sectors import sektor_listesi

    try:
        kaynak = json.loads((dizin / KAYNAK_DOSYA).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        kaynak = {}

    # Piyasanın son günü: en çok işlem gören hisselerin son barı.
    gunler = [gun(oku(dizin / f"{s}.json")[-1]) for s in ("THYAO", "GARAN", "AKBNK", "EREGL", "TUPRS") if oku(dizin / f"{s}.json")]
    if not gunler:
        print("[endeks] piyasa günü bulunamadı, atlanıyor")
        return kaynak
    son_gun = max(gunler)

    try:
        sektor_of = json.loads((dizin / "sectors.json").read_text(encoding="utf-8"))["of"]
        anlik = json.loads((dizin / "fundamentals" / "snapshot.json").read_text(encoding="utf-8"))["symbols"]
    except (OSError, json.JSONDecodeError, KeyError):
        sektor_of, anlik = {}, {}
    sektor_adi = sektor_listesi()

    # Kaynak hiç yanıt vermiyorsa elli endeksin her birinde ayrı ayrı beklenmesin.
    ust_uste_bos = 0
    sayac = {"guncel": 0, "isyatirim": 0, "hisse": 0, "yok": 0}
    for kod in endeksler:
        yol = dizin / f"{kod}.json"
        seri = oku(yol)
        if not seri:
            continue
        if resmi_mi(seri):
            kaynak.pop(kod, None)  # ana kaynak geri geldi, dosya baştan yazılmış
        elif kaynak.get(kod, {}).get("k") == "hisse":
            # Tahmin edilen günler her turda atılıp resmî son günden kuruluyor.
            seri = [r for r in seri if gun(r) < kaynak[kod]["bas"]] or seri
        if gun(seri[-1]) >= son_gun:
            sayac["guncel"] += 1
            continue
        bas = gun(seri[-1]) + 1

        ham = cek(kod, gun(seri[-1]) - 60, son_gun) if ust_uste_bos < 3 else []
        ust_uste_bos = 0 if ham else ust_uste_bos + 1
        yeni = bagla(seri, ham, son_gun)
        if ham and not yeni:
            print(f"[endeks] {kod}: İş Yatırım {len(ham)} kapanış verdi ama seriye bağlanamadı")
        if yeni:
            yaz(yol, yeni)
            eski = kaynak.get(kod, {})
            kaynak[kod] = {"k": "isyatirim", "bas": eski["bas"] if eski.get("k") == "isyatirim" else bas}
            sayac["isyatirim"] += 1
            continue

        ad = sektor_adi.get(kod)
        uyeler = [s for s, a in sektor_of.items() if a == ad] if ad else []
        bar = {s: oku(dizin / f"{s}.json")[-120:] for s in uyeler}
        fiyat = {s: {gun(r): float(r["c"]) for r in b} for s, b in bar.items()}
        sermaye = agirliklar({s: (anlik.get(s) or {}).get("paidCapital") for s in uyeler}, bar)
        yeni = hisseden_hesapla(seri, fiyat, sermaye, son_gun) if uyeler else None
        if yeni:
            yaz(yol, yeni)
            kaynak[kod] = {"k": "hisse", "bas": bas}
            sayac["hisse"] += 1
        else:
            sayac["yok"] += 1
    (dizin / KAYNAK_DOSYA).write_text(json.dumps(kaynak, separators=(",", ":")), encoding="utf-8")
    print(
        f"[endeks] güncel {sayac['guncel']} · İş Yatırım'dan tamamlanan {sayac['isyatirim']} · "
        f"hisselerden hesaplanan {sayac['hisse']} · hâlâ eski {sayac['yok']}"
    )
    return kaynak


def self_test() -> None:
    from build_sectors import sektor_listesi

    b0 = 20000
    gercek = lambda g, c: {"t": g * GUN, "o": c, "h": c * 1.01, "l": c * 0.99, "c": c, "v": 0}  # noqa: E731
    resmi = [gercek(b0 + i, 100.0 + i) for i in range(20)]
    son = b0 + 24
    # Türkiye gece yarısı damgası (21:00 UTC, önceki gün).
    yedek = [((b0 + i) * GUN - 3 * 3600, 100.0 + i) for i in range(5, 25)]
    b = bagla(resmi, yedek, son)
    assert b and [gun(r) for r in b[-5:]] == list(range(b0 + 20, b0 + 25)), "eksik günler eklenmeli"
    assert b[-1]["c"] == 124.0 and b[-1]["h"] == b[-1]["l"], "yalnızca kapanış biliniyor"
    # Bir gün geri damgalı kaynak: kayma örtüşmeden bulunuyor.
    b = bagla(resmi, [(t - GUN, c) for t, c in yedek], son)
    assert b and gun(b[-1]) == son and b[-1]["c"] == 124.0
    # BAŞKA bir endeks: seviye tutmuyor, reddedilmeli.
    assert bagla(resmi, [(t, c * 1.5) for t, c in yedek], son) is None
    assert bagla(resmi, [], son) is None

    # Hisselerden: iki büyük +%10, bir küçük −%10 → ağırlıklı.
    f = {"A": {b0 + 19: 10.0, b0 + 20: 11.0}, "B": {b0 + 19: 10.0, b0 + 20: 11.0}, "C": {b0 + 19: 10.0, b0 + 20: 9.0}}
    h = hisseden_hesapla(resmi, f, {"A": 45.0, "B": 45.0, "C": 10.0}, son)
    assert h and abs(h[-1]["c"] - 119.0 * 1.08) < 1e-6, h[-1]
    # Bölünme (−%50) ağırlığa girmiyor.
    f["A"][b0 + 20] = 5.0
    h = hisseden_hesapla(resmi, f, {"A": 45.0, "B": 45.0, "C": 10.0}, son)
    assert h and abs(h[-1]["c"] - 119.0 * (1 + (45 * 0.1 - 10 * 0.1) / 55)) < 1e-3
    assert hisseden_hesapla(resmi, f, {"A": 1.0}, son) is None, "iki hisseyle endeks kurulmaz"

    # Sermaye yoksa ağırlık işlem değerinden.
    b = {s: [{"t": 0, "c": 10.0, "v": v}] for s, v in (("A", 100), ("B", 300))}
    assert agirliklar({"A": None, "B": None}, b) == {"A": 100.0, "B": 300.0}
    assert agirliklar({"A": 1.0, "B": 2.0, "C": 3.0}, b) == {"A": 1.0, "B": 2.0, "C": 3.0}

    # Uçtan uca: tahmin her turda resmî günden kuruluyor; resmî geri gelince iz siliniyor.
    kod, ad = next((k, a) for k, a in sektor_listesi().items() if k != "XBANK")
    with tempfile.TemporaryDirectory() as tmp:
        d = Path(tmp)
        (d / "fundamentals").mkdir()
        fiyat = [gercek(b0 + i, 10.0 * 1.01**i) for i in range(25)]
        for s in ("THYAO", "S1", "S2"):
            yaz(d / f"{s}.json", fiyat)
        yaz(d / f"{kod}.json", resmi)
        (d / "sectors.json").write_text(json.dumps({"of": {s: ad for s in ("THYAO", "S1", "S2")}}))
        (d / "fundamentals" / "snapshot.json").write_text(
            json.dumps({"symbols": {s: {"paidCapital": 1.0} for s in ("THYAO", "S1", "S2")}})
        )
        bos = lambda *_: []  # noqa: E731
        k = tamamla(d, [kod], bos)
        assert k[kod] == {"k": "hisse", "bas": b0 + 20}, k
        ilk = oku(d / f"{kod}.json")
        assert abs(ilk[-1]["c"] - 119.0 * 1.01**5) < 0.01
        assert tamamla(d, [kod], bos)[kod]["bas"] == b0 + 20
        assert oku(d / f"{kod}.json") == ilk, "tahminin üstüne tahmin zincirlenmemeli"
        # Kaynak düzeldi: İş Yatırım tahminin YERİNE geçiyor.
        k = tamamla(d, [kod], lambda *_: yedek)
        assert k[kod] == {"k": "isyatirim", "bas": b0 + 20} and oku(d / f"{kod}.json")[-1]["c"] == 124.0
        yaz(d / f"{kod}.json", resmi + [gercek(b0 + i, 100.0 + i) for i in range(20, 25)])
        assert kod not in tamamla(d, [kod], bos), "ana kaynak dönünce işaret kalkmalı"
    print("[endeks] self-test tamam")


def main() -> int:
    if "--self-test" in sys.argv:
        self_test()
        return 0
    from pack_data import endeks_kumesi

    tamamla(BIST, sorted(endeks_kumesi("bist")))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

#!/usr/bin/env python3
"""
Temettü ve sermaye artırımı üreticisi (İş Yatırım şirket kartı).

    public/data/bist/fundamentals/ek/sermaye.json
        {"generated", "semboller": {SEMBOL: {
            "t": alındığı an (unix sn),
            "temettu": [[gün, brüt TL/hisse, net TL/hisse], …],
            "artirim": [[gün, bedelsiz %, bedelli %], …]}}}

Gün = epoch gün (İstanbul tarihi). Tutarlar O GÜNKÜ hisse adedine göre: sonraki
bedelsizlere göre düzeltilmiş değil. Portföy işlemleri de o günkü adetle
girildiği için ikisi aynı birimde.

`fundamentals` klasöründe, çünkü o klasörü `finansallar` işi yayımlıyor ve
`deploy` yayından hemen önce en yeni hâlini alıyor; ikinci bir yayın yolu yok.
Alt klasörde, çünkü `build_fundamentals` üst klasördeki her JSON'u hisse sayıyor.

Çalıştırma: python scripts/build_sermaye.py [--self-test]
Ortam: SERMAYE_MAX_SECONDS (varsayılan 600)
"""
from __future__ import annotations

import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KLASOR = ROOT / "public" / "data" / "bist" / "fundamentals"
CIKTI = KLASOR / "ek" / "sermaye.json"
URL = "https://www.isyatirim.com.tr/_layouts/15/IsYatirim.Website/StockInfo/CompanyInfoAjax.aspx/GetSermayeArttirimlari"
GUN = 86400
TAZE_GUN = 3
BASLANGIC = 5479  # 1985: daha eskisi (0001 yılı gibi) boş tarih demek


def gun(ms: float) -> int:
    """Kaynak İstanbul gece yarısını veriyor; UTC'de bir önceki güne düşerdi."""
    return int((ms / 1000 + 3 * 3600) // GUN)


def ayikla(satirlar: list[dict]) -> dict:
    temettu: dict[int, list[float]] = {}
    artirim: dict[int, list[float]] = {}
    for s in satirlar:
        g = gun(float(s.get("SHHE_TARIH") or 0))
        if g < BASLANGIC:
            continue

        def say(alan: str) -> float:
            return float(s.get(alan) or 0)

        kod = s.get("SHT_KODU")
        if kod == "04" and say("SHHE_NAKIT_TM_ORAN") > 0:
            # Oran 1 TL nominalin yüzdesi: %344,2 = hisse başına 3,442 TL.
            t = temettu.setdefault(g, [0.0, 0.0])
            t[0] += say("SHHE_NAKIT_TM_ORAN") / 100
            t[1] += say("SHHE_NAKIT_TM_ORAN_NET") / 100
        elif kod in ("01", "02", "03", "09"):
            a = artirim.setdefault(g, [0.0, 0.0])
            a[0] += say("SHHE_BDSZ_IK_ORAN") + say("SHHE_BDSZ_TM_ORAN") + say("SHHE_BDSZ_BU_ORAN")
            a[1] += say("SHHE_BDLI_ORAN")
    return {
        "temettu": [[g, round(b, 6), round(n, 6)] for g, (b, n) in sorted(temettu.items())],
        "artirim": [[g, round(b, 4), round(p, 4)] for g, (b, p) in sorted(artirim.items()) if b > 0 or p > 0],
    }


def cek(sembol: str) -> dict | None:
    import requests

    for deneme in range(3):
        try:
            r = requests.post(
                URL,
                headers={
                    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/125.0 Safari/537.36",
                    "Content-Type": "application/json; charset=UTF-8",
                    "X-Requested-With": "XMLHttpRequest",
                    "Referer": "https://www.isyatirim.com.tr/",
                },
                data=json.dumps(
                    {"hisseKodu": sembol, "hisseTanimKodu": "", "yil": 0, "zaman": "HEPSI", "endeksKodu": "09", "sektorKodu": ""}
                ),
                timeout=20,
            )
            r.raise_for_status()
            d = r.json().get("d")
            return ayikla(json.loads(d) if isinstance(d, str) else d or [])
        except Exception as e:  # noqa: BLE001
            if deneme == 2:
                print(f"[sermaye] {sembol}: {e}", file=sys.stderr)
            time.sleep(1 + deneme)
    return None


def self_test() -> None:
    assert gun(1750021200000) == 20255, "2025-06-15T21:00Z = 16 Haziran İstanbul"
    s = [
        {"SHT_KODU": "04", "SHHE_TARIH": 1750021200000, "SHHE_NAKIT_TM_ORAN": 344.2, "SHHE_NAKIT_TM_ORAN_NET": 292.57},
        {"SHT_KODU": "02", "SHHE_TARIH": 1750021200000, "SHHE_BDSZ_IK_ORAN": 50.0, "SHHE_BDSZ_TM_ORAN": 50.0},
        {"SHT_KODU": "03", "SHHE_TARIH": 1700000000000, "SHHE_BDSZ_IK_ORAN": 100.0, "SHHE_BDLI_ORAN": 100.0},
        {"SHT_KODU": "07", "SHHE_TARIH": 1700000000000, "SHHE_RHK_ORAN": 13.0},  # tahsisli: hissedara bir şey gelmiyor
        {"SHT_KODU": "04", "SHHE_TARIH": -62135596800000, "SHHE_NAKIT_TM_ORAN": 10.0},  # boş tarih
        {"SHT_KODU": "04", "SHHE_TARIH": 1700000000000, "SHHE_NAKIT_TM_ORAN": None},
    ]
    r = ayikla(s)
    assert r["temettu"] == [[20255, 3.442, 2.9257]], r
    assert r["artirim"] == [[19676, 100.0, 100.0], [20255, 100.0, 0.0]], r
    print("[sermaye] self-test tamam")


def main() -> int:
    if "--self-test" in sys.argv:
        self_test()
        return 0
    try:
        eski = json.loads(CIKTI.read_text(encoding="utf-8"))["semboller"]
    except (OSError, ValueError, KeyError):
        eski = {}
    # Bilançosu olan semboller: endeks ve fonların şirket kartı yok.
    semboller = list(json.loads((KLASOR / "snapshot.json").read_text(encoding="utf-8"))["symbols"])
    simdi = time.time()
    bekleyen = sorted(
        (s for s in semboller if simdi - eski.get(s, {}).get("t", 0) > TAZE_GUN * GUN),
        key=lambda s: eski.get(s, {}).get("t", 0),
    )
    bitis = time.monotonic() + float(os.environ.get("SERMAYE_MAX_SECONDS", "600"))
    alinan = basarisiz = 0

    def is_(s: str):
        return s, (cek(s) if time.monotonic() < bitis else False)

    with ThreadPoolExecutor(4) as havuz:
        for s, v in havuz.map(is_, bekleyen):
            if v is False:
                continue  # süre doldu, sonraki tura
            if v is None:
                basarisiz += 1
                continue
            # Dolu geçmişi olan sembol boş dönerse kaynak susmuş demektir.
            if not v["temettu"] and not v["artirim"] and (eski.get(s, {}).get("temettu") or eski.get(s, {}).get("artirim")):
                basarisiz += 1
                continue
            eski[s] = {"t": int(simdi), **v}
            alinan += 1
    if alinan:
        CIKTI.parent.mkdir(parents=True, exist_ok=True)
        CIKTI.write_text(
            json.dumps({"generated": int(simdi), "semboller": dict(sorted(eski.items()))}, separators=(",", ":")),
            encoding="utf-8",
        )
    print(
        f"[sermaye] bekleyen {len(bekleyen)} · alınan {alinan} · başarısız {basarisiz} · dosyada {len(eski)} sembol, "
        f"{sum(len(v['temettu']) for v in eski.values())} temettü, {sum(len(v['artirim']) for v in eski.values())} artırım"
    )
    return 1 if bekleyen and not alinan else 0


if __name__ == "__main__":
    raise SystemExit(main())

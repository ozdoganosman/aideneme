#!/usr/bin/env python3
"""
VERİ BEKÇİSİ — yayındaki veri donmuş mu?

"Tarama yeşil bitti" ile "veri güncel" aynı iddia değil. 27 Ara 2026'da her iş
yeşildi; aynı anda 559 bilançonun hiçbirinde son çeyrek yoktu, 23 sektör
endeksinin 22'si 30 Kasım'da kalmıştı ve kripto serilerinin 51'i eskiydi.
Üretici betikler kısmi başarısızlıkta bilerek 0 dönüyor (bir sembol dağıtımı
düşürmesin); bu yüzden SONUCU ayrı bir yer ölçüyor.

Yayından SONRA koşuyor: eski veri, hiç veri olmamasından iyidir; dağıtım
durmasın ama iş kırmızı yansın.

Çalıştırma: python scripts/veri_bekcisi.py [--kok public/data] [--self-test]
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path

from build_fundamentals import beklenen_donem, ceyrek_sonu, donem_sirasi
from build_sectors import sektor_listesi

GUN = 86400
KOK = Path(__file__).resolve().parent.parent / "public" / "data"

# Bayram tatili 9 takvim gününe çıkabiliyor (Kurban + hafta sonları).
PIYASA_GUN = {"bist": 10, "us": 6, "crypto": 4}
GUNCEL_PAY = {"bist": 0.9, "us": 0.9, "crypto": 0.85}
ENDEKS_GECIKME_GUN = 7
# Yıl sonu tabloları daha geç: yasal süre konsolide yıllıkta ~10 hafta.
BILANCO_SURE_GUN = {12: 110}
BILANCO_SURE_VARSAYILAN = 70
BILANCO_PAY = 0.7


def gun_yaz(g: int) -> str:
    return time.strftime("%Y-%m-%d", time.gmtime(g * GUN))


def denetle(manifestler: dict[str, dict], anlik: dict | None, simdi: float) -> list[str]:
    """Sorunların listesi; boşsa veri sağlam. Ağ ve dosya yok."""
    bugun = int(simdi // GUN)
    sorun: list[str] = []
    for piyasa, sinir in PIYASA_GUN.items():
        m = manifestler.get(piyasa)
        if not m or not m.get("symbols"):
            sorun.append(f"{piyasa}: veri paketi yok")
            continue
        hisse = {s: v["d1"] for s, v in m["symbols"].items() if not v.get("e")}
        son = max(hisse.values())
        if bugun - son > sinir:
            sorun.append(f"{piyasa}: en yeni bar {gun_yaz(son)}, {bugun - son} gün önce")
        guncel = sum(son - d <= ENDEKS_GECIKME_GUN for d in hisse.values())
        if guncel / len(hisse) < GUNCEL_PAY[piyasa]:
            sorun.append(f"{piyasa}: {len(hisse)} serinin yalnızca {guncel} tanesi güncel")

    bist = (manifestler.get("bist") or {}).get("symbols") or {}
    if bist:
        son = max(v["d1"] for v in bist.values())
        eski = [k for k in sektor_listesi() if k not in bist or son - bist[k]["d1"] > ENDEKS_GECIKME_GUN]
        # Üç küçük endekste (iki üyeli İletişim gibi) yedek hesap kurulamayabiliyor.
        if len(eski) > 3:
            sorun.append(f"sektör endeksleri: {len(eski)} tanesi eski ({', '.join(eski[:8])})")
        elif eski:
            print(f"[bekçi] not: güncel olmayan sektör endeksi: {', '.join(eski)}")

    satirlar = (anlik or {}).get("symbols") or {}
    if not satirlar:
        sorun.append("bilanço: anlık görüntü yok")
    else:
        donem = beklenen_donem(simdi)
        gecen = (simdi - ceyrek_sonu(donem)) / GUN
        sure = BILANCO_SURE_GUN.get(int(donem.split("/")[1]), BILANCO_SURE_VARSAYILAN)
        var = sum(donem_sirasi(r["period"]) >= donem_sirasi(donem) for r in satirlar.values())
        print(f"[bekçi] bilanço {donem}: {var}/{len(satirlar)} şirkette var ({gecen:.0f}. gün, süre {sure})")
        if gecen > sure and var / len(satirlar) < BILANCO_PAY:
            sorun.append(f"bilanço: {donem} yalnızca {var}/{len(satirlar)} şirkette var")
    return sorun


def self_test() -> None:
    import calendar

    simdi = float(calendar.timegm((2026, 12, 27, 12, 0, 0)))
    b = int(simdi // GUN)
    sek = list(sektor_listesi())

    def kur(endeks_gecikme=2, bilanco="2026/9", kripto_eski=0, bist_son=2):
        bist = {f"H{i}": {"d1": b - bist_son} for i in range(100)}
        bist |= {k: {"d1": b - bist_son - endeks_gecikme, "e": 1} for k in sek}
        return (
            {
                "bist": {"symbols": bist},
                "us": {"symbols": {f"U{i}": {"d1": b - 3} for i in range(50)}},
                "crypto": {"symbols": {f"K{i}": {"d1": b - (900 if i < kripto_eski else 1)} for i in range(100)}},
            },
            {"symbols": {f"H{i}": {"period": bilanco} for i in range(100)}},
        )

    assert denetle(*kur(), simdi) == []
    # Yaşanan üç donma.
    assert any("sektör" in s for s in denetle(*kur(endeks_gecikme=25), simdi))
    assert any("bilanço" in s for s in denetle(*kur(bilanco="2026/6"), simdi))
    assert any("crypto" in s for s in denetle(*kur(kripto_eski=42), simdi))
    # Bayram: 9 gün kapalı borsa alarm değil, 11 gün alarm.
    assert not any("bist: en yeni" in s for s in denetle(*kur(bist_son=9), simdi))
    assert any("bist: en yeni" in s for s in denetle(*kur(bist_son=11), simdi))
    # Çeyrek yeni açıklanmaya başladı: eksik olması olağan.
    kasim = float(calendar.timegm((2026, 11, 5, 12, 0, 0)))
    assert not any("bilanço" in s for s in denetle({}, kur(bilanco="2026/6")[1], kasim))
    assert len(denetle({}, None, simdi)) == 4
    print("[bekçi] self-test tamam")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--kok", default=str(KOK))
    ap.add_argument("--self-test", action="store_true")
    a = ap.parse_args()
    if a.self_test:
        self_test()
        return 0

    def oku(yol: Path):
        try:
            return json.loads(yol.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return None

    kok = Path(a.kok)
    manifestler = {p: m for p in PIYASA_GUN if (m := oku(kok / p / "pack" / "manifest.json"))}
    sorun = denetle(manifestler, oku(kok / "bist" / "fundamentals" / "snapshot.json"), time.time())
    satirlar = [f"- {s}" for s in sorun] or ["Fiyatlar, endeksler ve bilançolar güncel."]
    ozet = os.environ.get("GITHUB_STEP_SUMMARY")
    if ozet:
        with open(ozet, "a", encoding="utf-8") as f:
            f.write("### " + ("✗ Veri donmuş" if sorun else "✓ Veri güncel") + "\n\n" + "\n".join(satirlar) + "\n")
    for s in sorun:
        print(f"::error::{s}")
    if not sorun:
        print("[bekçi] veri güncel")
    return 1 if sorun else 0


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""
Aylık TÜFE üreticisi (TCMB'nin yayımladığı TÜİK verisi).

    src/core/data/tufe.json        derlemeye giren kopya
    public/data/bist/tufe.json     yayında taşınan kopya (sonraki dağıtım okur)

Neden: reel getiri hesabı koda elle yazılmış yıllık tablodan geliyordu ve 2025
ile 2026 satırları TAHMİNDİ (%32 ve %26). Kasım 2026'da resmî yıllık oran %30,08.

Dosya derlemeye giriyor (çalışırken indirilmiyor): reel getiri senkron
hesaplanıyor ve oran geç gelince ekrandaki sayının değişmesi istenmiyor. Kaynak
alınamazsa eldeki en yeni kopya kalır; uygulama son resmî ayı ekranda söylüyor.

Çalıştırma: python scripts/build_tufe.py [--self-test]
"""
from __future__ import annotations

import json
import re
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DERLEME = ROOT / "src" / "core" / "data" / "tufe.json"
YAYIN = ROOT / "public" / "data" / "bist" / "tufe.json"
URL = "https://www.tcmb.gov.tr/wps/wcm/connect/tr/tcmb+tr/main+menu/istatistikler/enflasyon+verileri"


def ayikla(html: str) -> dict[str, list[float]]:
    """{"2026-11": [yıllık %, aylık %]} — satır biçimi: "11-2026 | 30.08 | 1.11"."""
    out: dict[str, list[float]] = {}
    for satir in re.findall(r"<tr[^>]*>(.*?)</tr>", html, re.S):
        h = [re.sub(r"<[^>]+>|&nbsp;|\s+", " ", x).strip() for x in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", satir, re.S)]
        if len(h) < 3 or not (m := re.fullmatch(r"(\d{1,2})-(\d{4})", h[0])):
            continue
        try:
            yillik, aylik = (float(x.replace(",", ".").replace("%", "")) for x in h[1:3])
        except ValueError:
            continue
        out[f"{m[2]}-{int(m[1]):02d}"] = [yillik, aylik]
    return out


def tutarli(aylar: dict[str, list[float]]) -> str | None:
    """
    Tablo kendi içinde tutuyor mu? Sorun yoksa None.

    Sütun sırası değişirse aylık oran yıllık sanılır ve bütün reel getiriler
    sessizce bozulur. Son 12 aylık oranın zinciri yayımlanan yıllık oranı vermeli.
    """
    s = sorted(aylar)
    if len(s) < 24:
        return f"yalnızca {len(s)} ay"
    bas, son = (int(a[:4]) * 12 + int(a[5:]) for a in (s[0], s[-1]))
    if son - bas + 1 != len(s):
        return "arada eksik ay var"
    z = 1.0
    for a in s[-12:]:
        z *= 1 + aylar[a][1] / 100
    if abs((z - 1) * 100 - aylar[s[-1]][0]) > 0.6:
        return f"12 aylık zincir %{(z - 1) * 100:.2f}, yayımlanan yıllık %{aylar[s[-1]][0]}"
    return None


def oku(yol: Path) -> dict[str, list[float]]:
    try:
        return json.loads(yol.read_text(encoding="utf-8"))["aylar"]
    except (OSError, ValueError, KeyError):
        return {}


def self_test() -> None:
    def tablo(aylik=2.0, yillik=26.82, n=24):
        s = "".join(f"<tr><td> {i % 12 + 1:02d}-{2024 + i // 12}</td><td>{yillik}</td><td>{aylik}&nbsp;</td></tr>" for i in range(n))
        return "<tr><th>Ay-Yıl</th><th>TÜFE (Yıllık)</th><th>Aylık</th></tr>" + s

    a = ayikla(tablo())
    assert len(a) == 24 and a["2025-12"] == [26.82, 2.0], a
    assert tutarli(a) is None, tutarli(a)
    assert "zincir" in (tutarli(ayikla(tablo(aylik=26.82, yillik=2.0))) or ""), "sütunlar yer değiştirmiş"
    uzun = ayikla(tablo(n=30))
    del uzun["2024-07"]
    assert tutarli(uzun) == "arada eksik ay var", tutarli(uzun)
    assert tutarli(ayikla(tablo(n=6))) == "yalnızca 6 ay"
    assert ayikla("<tr><td>ÜFE</td><td>1</td><td>2</td></tr>") == {}
    print("[tufe] self-test tamam")


def main() -> int:
    if "--self-test" in sys.argv:
        self_test()
        return 0
    eldeki = max(oku(DERLEME), oku(YAYIN), key=lambda a: max(a, default=""))
    kod = 0
    try:
        import requests

        r = requests.get(
            URL,
            headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/125.0 Safari/537.36",
                "Accept-Language": "tr-TR,tr;q=0.9",
            },
            timeout=30,
        )
        r.raise_for_status()
        yeni = ayikla(r.text)
        if sorun := tutarli(yeni):
            raise ValueError(sorun)
        eldeki = {**eldeki, **yeni}
    except Exception as e:  # noqa: BLE001 — eldeki kopya geçerli
        print(f"[tufe] alınamadı, eldeki kopya kalıyor: {e}", file=sys.stderr)
        kod = 1
    if not eldeki:
        return 1
    govde = json.dumps(
        {"kaynak": "TÜİK, TCMB yayını", "aylar": dict(sorted(eldeki.items()))},
        ensure_ascii=False,
        separators=(",", ":"),
    )
    for yol in (DERLEME, YAYIN):
        yol.parent.mkdir(parents=True, exist_ok=True)
        yol.write_text(govde + "\n", encoding="utf-8")
    son = max(eldeki)
    print(f"[tufe] {len(eldeki)} ay, son {son}: yıllık %{eldeki[son][0]} ({time.strftime('%Y-%m-%d')})")
    return kod


if __name__ == "__main__":
    raise SystemExit(main())

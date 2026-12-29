"""
BIST fiyat kaynağının denemesi — kaynak-denemesi.yml koşar, hiçbir şey yazmaz.

Üç soru: kaynak cevap veriyor mu, yayındaki seriyle aynı düzeltmeyi mi kullanıyor,
bütün liste gece dağıtımına sığacak hızda mı?
"""
from __future__ import annotations

import json
import statistics
import time
from concurrent.futures import ThreadPoolExecutor

# GEÇİCİ: eski sürüm artık yayımlanmayan bir paketi içe aktarıyor; fiyat
# geçmişi onu kullanmıyor. Yalnızca ölçüm için boş bir yer tutucu.
import sys
import types
if "--eski" in sys.argv:
    _bos = types.ModuleType("tradingview_screener")
    _bos.Query = _bos.col = None
    sys.modules["tradingview_screener"] = _bos

from build_bist import MAX_WORKERS, OUT, _fetch_one, load_symbols

ORNEK = ["THYAO", "GARAN", "ASELS", "BIMAS", "EREGL", "SASA", "KCHOL", "SISE", "ISCTR",
         "AKBNK", "TUPRS", "FROTO", "ISKUR", "DOCO", "GLDTR", "XU100", "XU030", "XBANK"]
# Gece dağıtımının 30 dakikası bütün piyasaları kapsıyor; BIST'e düşen pay.
SINIR_DK = 15


def main() -> int:
    basla = time.time()
    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as havuz:
        sonuc = dict(havuz.map(_fetch_one, ORNEK))
    sn = time.time() - basla
    kusur = []
    for sym, recs in sonuc.items():
        if not recs:
            kusur.append(f"{sym}: veri yok")
            continue
        for r in recs:
            r["t"] += 3 * 3600  # İstanbul günü
        gun = time.strftime("%Y-%m-%d", time.gmtime(recs[-1]["t"]))
        yol = OUT / f"{sym}.json"
        eski = {r["t"] // 86400: r["c"] for r in json.loads(yol.read_text())["data"]} if yol.exists() else {}
        oran_yil = [r["c"] / eski[r["t"] // 86400] for r in recs[-255:-1] if eski.get(r["t"] // 86400)]
        print(f"[dene] {sym}: son yıl eşleşen {len(oran_yil)}, %1'den fazla sapan {sum(abs(o - 1) > 0.01 for o in oran_yil)}")
        oran = [r["c"] / eski[r["t"] // 86400] for r in recs[:-5] if eski.get(r["t"] // 86400)]
        # Bölünme sonrası bütün seri aynı katsayıyla kayabilir; bakılan şey
        # eşleşen gün sayısı ve oranın seri boyunca aynı kalması.
        if eski and len(oran) < 0.9 * (len(eski) - 5):
            kusur.append(f"{sym}: {len(eski)} günün yalnız {len(oran)} tanesi eşleşti")
        orta = statistics.median(oran) if oran else float("nan")
        sapan = sum(abs(o / orta - 1) > 0.01 for o in oran)
        if oran and sapan > 0.02 * len(oran):
            kusur.append(f"{sym}: {sapan}/{len(oran)} gün yayındaki seriden %1'den fazla sapıyor")
        print(f"[dene] {sym}: {len(recs)} bar, son {gun} {recs[-1]['c']}, oran {orta:.4f}, sapan {sapan}/{len(oran)}, "
              f"boş açılış {sum(r['o'] != r['o'] for r in recs)}, sıfır hacim {sum(not r['v'] for r in recs)}")
    toplam = sn / len(ORNEK) * len(load_symbols()) / 60
    print(f"[dene] {sn:.0f} sn; bütün liste için tahmin {toplam:.1f} dk")
    if toplam > SINIR_DK:
        kusur.append(f"bütün liste ~{toplam:.0f} dk sürer, sınır {SINIR_DK}")
    for k in kusur:
        print("[dene] KUSUR", k)
    return 1 if kusur else 0


if __name__ == "__main__":
    raise SystemExit(main())

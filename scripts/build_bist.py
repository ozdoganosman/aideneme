"""
BIST veri üreticisi — borsapy ile sunucu tarafında (CI'da) OHLCV çeker ve
public/data/bist/ altına statik JSON yazar. Tarayıcı bunları kendi origin'inden
okur: proxy/key/CORS gerekmez.

Çalıştırma:
  bash scripts/bist-kur.sh
  python scripts/build_bist.py
"""
from __future__ import annotations

import json
import os
import random
import sys
import time
import types
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import timezone
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "public" / "data" / "bist"
SYMBOLS_FILE = Path(__file__).resolve().parent / "bist_symbols.json"


def load_symbols() -> list[str]:
    """Tüm BIST hisseleri (+ endeksleri) bist_symbols.json'dan."""
    try:
        with open(SYMBOLS_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
        syms = [s["name"] for s in data.get("stocks", [])]
        syms += [s["name"] for s in data.get("indices", [])]
        return syms
    except Exception as e:  # noqa
        print(f"[bist] sembol listesi okunamadı: {e}")
        return ["THYAO", "GARAN", "AKBNK", "ASELS", "SISE"]


MAX_WORKERS = 6


def _epoch(idx) -> int:
    """pandas Timestamp -> unix saniye (UTC)."""
    try:
        ts = idx.to_pydatetime()
    except Exception:
        import pandas as pd  # noqa
        ts = pd.Timestamp(idx).to_pydatetime()
    if ts.tzinfo is None:
        ts = ts.replace(tzinfo=timezone.utc)
    return int(ts.timestamp())


RETRIES = 4
# Bütün liste normalde ~4 dakika. Kaynak ağırlaşırsa ABD ve kriptonun da
# yayınını düşürmesin: süre dolunca kalan semboller yayındaki haliyle kalıyor.
SURE_SN = 15 * 60


def _borsapy():
    """borsapy 0.11.0, PyPI'dan kalkan tarama paketini içe aktarıyor. Fiyat geçmişi
    onu kullanmadığı için yokluğunda boş bir yer tutucu yetiyor."""
    try:
        import tradingview_screener  # noqa: F401
    except ImportError:
        bos = types.ModuleType("tradingview_screener")
        bos.Query = bos.col = None
        sys.modules["tradingview_screener"] = bos
    import borsapy
    return borsapy


def _fetch_one(sym: str):
    bp = _borsapy()
    last = ""
    for attempt in range(RETRIES):
        try:
            time.sleep(random.uniform(0.05, 0.35))  # jitter to ease rate limits
            df = bp.Ticker(sym).history(period="max", interval="1d")
            if df is None or df.empty or len(df) < 5:
                last = "empty"
                raise RuntimeError("empty")
            recs = []
            for idx, row in df.iterrows():
                v = row["Volume"]
                recs.append({
                    "t": _epoch(idx),
                    "o": round(float(row["Open"]), 4),
                    "h": round(float(row["High"]), 4),
                    "l": round(float(row["Low"]), 4),
                    "c": round(float(row["Close"]), 4),
                    "v": 0 if (v is None or v != v) else int(v),
                })
            return sym, recs
        except Exception as e:  # noqa
            last = str(e) or last
            if attempt < RETRIES - 1:
                time.sleep(1.0 + attempt * 1.5 + random.random())  # backoff
    print(f"[bist] {sym} FAIL: {last}")
    return sym, None


def _quote(recs: list) -> dict:
    last = recs[-1]["c"]
    prev = recs[-2]["c"] if len(recs) >= 2 else last
    return {"c": last, "pc": prev}


def _spark(recs: list) -> list:
    return [r["c"] for r in recs[-30:]]


def _mevcut(sym: str) -> list | None:
    """Yayından gelen kayıt; yoksa ya da bozuksa None."""
    try:
        with open(OUT / f"{sym}.json", encoding="utf-8") as f:
            return json.load(f)["data"] or None
    except Exception:  # noqa
        return None


def _sureli(pool, futs, sure: float):
    """Biten işler; süre dolunca başlamamış olanlar iptal edilir."""
    try:
        yield from as_completed(futs, timeout=sure)
    except TimeoutError:
        pool.shutdown(wait=False, cancel_futures=True)


def self_test() -> int:
    global OUT, SURE_SN, _fetch_one, load_symbols
    import tempfile

    def seri(c):
        return [{"t": i * 86400, "o": c, "h": c, "l": c, "c": c, "v": 1} for i in range(6)]

    def yavas(sym):
        time.sleep(0.2)
        return sym, seri(2)

    with tempfile.TemporaryDirectory() as d:
        OUT = Path(d)
        semboller = [f"S{i}" for i in range(30)]
        for s in semboller:
            (OUT / f"{s}.json").write_text(json.dumps({"data": seri(1)}))
        load_symbols = lambda: semboller  # noqa: E731
        os.environ["FORCE_ALL"] = "1"

        SURE_SN, _fetch_one = 0.5, yavas
        assert main() == 0
        fiyat = json.loads((OUT / "quotes.json").read_text())
        assert len(fiyat) == 30, "süre dolunca hiçbir sembol listeden düşmemeli"
        assert {q["c"] for q in fiyat.values()} == {1, 2}, "yenilenen yeni, kalan yayındaki haliyle"

        # Çekilemeyen sembol eskisi gibi listeden düşüyor; süre dolmasıyla karışmasın.
        SURE_SN, _fetch_one = 60, lambda s: (s, None if s == "S0" else seri(3))
        assert main() == 0
        fiyat = json.loads((OUT / "quotes.json").read_text())
        assert "S0" not in fiyat and len(fiyat) == 29
    print("[bist] self-test tamam")
    return 0


def load_names() -> dict:
    try:
        data = json.load(open(SYMBOLS_FILE, encoding="utf-8"))
        out = {}
        for s in data.get("stocks", []) + data.get("indices", []):
            out[s["name"]] = s.get("displayName", s["name"])
        return out
    except Exception:  # noqa
        return {}


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    symbols = load_symbols()
    total = len(symbols)
    force_all = os.environ.get("FORCE_ALL") == "1"

    ok: list[str] = []
    quotes: dict = {}
    spark: dict = {}
    to_fetch: list[str] = []

    # Incremental: keep symbols that already have a JSON, fetch only the missing
    # ones. FORCE_ALL=1 (scheduled run) re-fetches everything for fresh prices.
    for sym in symbols:
        recs = None if force_all else _mevcut(sym)
        if recs:
            ok.append(sym)
            quotes[sym] = _quote(recs)
            spark[sym] = _spark(recs)
            continue
        to_fetch.append(sym)

    print(f"[bist] {len(to_fetch)}/{total} cekilecek (mevcut {len(ok)} korunuyor, force={force_all})")
    done = 0
    denenen: set[str] = set()
    try:
        with ThreadPoolExecutor(max_workers=MAX_WORKERS) as pool:
            futs = {pool.submit(_fetch_one, s): s for s in to_fetch}
            for fut in _sureli(pool, futs, SURE_SN):
                done += 1
                sym, recs = fut.result()
                denenen.add(sym)
                if recs:
                    with open(OUT / f"{sym}.json", "w", encoding="utf-8") as f:
                        json.dump({"data": recs}, f, separators=(",", ":"))
                    ok.append(sym)
                    quotes[sym] = _quote(recs)
                    spark[sym] = _spark(recs)
                if to_fetch and (done % 50 == 0 or done == len(to_fetch)):
                    print(f"[bist] {done}/{len(to_fetch)}  ok_total={len(ok)}")
    except Exception as e:  # noqa
        print(f"[bist] toplu hata: {e}")

    kalan = [s for s in to_fetch if s not in denenen]
    for sym in kalan:
        recs = _mevcut(sym)
        if recs:
            ok.append(sym)
            quotes[sym] = _quote(recs)
            spark[sym] = _spark(recs)
    if kalan:
        print(f"[bist] SÜRE DOLDU: {len(kalan)} sembol yayındaki haliyle kaldı")

    ok.sort()
    # symbols.json'u her durumda yaz ki uygulama 404 almasın.
    with open(OUT / "symbols.json", "w", encoding="utf-8") as f:
        json.dump({"symbols": ok}, f)
    # quotes.json: izleme listesi/portföy için tüm son fiyatlar (tek dosya).
    with open(OUT / "quotes.json", "w", encoding="utf-8") as f:
        json.dump(quotes, f, separators=(",", ":"))
    # names.json: sembol -> şirket adı; spark.json: son 30 kapanış (sparkline).
    names = load_names()
    with open(OUT / "names.json", "w", encoding="utf-8") as f:
        json.dump({s: names.get(s, s) for s in ok}, f, ensure_ascii=False, separators=(",", ":"))
    with open(OUT / "spark.json", "w", encoding="utf-8") as f:
        json.dump(spark, f, separators=(",", ":"))
    print(f"[bist] bitti: {len(ok)}/{total} sembol")
    return 0  # kısmi başarısızlık deploy'u düşürmesin


if __name__ == "__main__":
    raise SystemExit(self_test() if "--self-test" in sys.argv else main())

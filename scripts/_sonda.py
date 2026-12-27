"""GEÇİCİ: kaynak biçimini görmek için; birleşmeden silinecek."""
import json, re, requests
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/125.0 Safari/537.36", "Accept-Language": "tr-TR,tr;q=0.9"}
for ad, u in {"ana": "https://www.tcmb.gov.tr/wps/wcm/connect/tr/tcmb+tr/main+menu/istatistikler/enflasyon+verileri",
              "tufe": "https://www.tcmb.gov.tr/wps/wcm/connect/TR/TCMB+TR/Main+Menu/Istatistikler/Enflasyon+Verileri/Tuketici+Fiyatlari"}.items():
    try:
        r = requests.get(u, headers=UA, timeout=30)
        satir = re.findall(r"<tr[^>]*>(.*?)</tr>", r.text, re.S)
        s = [[re.sub(r"<[^>]+>|&nbsp;|\s+", " ", h).strip() for h in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", x, re.S)] for x in satir]
        print("[sonda]", ad, r.status_code, len(r.text), "tablo", r.text.count("<table"), "satır", len(s), "BAŞ", s[:6], "SON", s[-3:])
    except Exception as e:
        print("[sonda]", ad, "HATA", e)
h = {**UA, "Accept": "application/json", "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest", "Referer": "https://www.isyatirim.com.tr/"}
for s in ("THYAO", "EREGL", "TUPRS", "BIMAS", "SASA"):
    try:
        r = requests.post("https://www.isyatirim.com.tr/_layouts/15/IsYatirim.Website/StockInfo/CompanyInfoAjax.aspx/GetSermayeArttirimlari",
            headers=h, data=json.dumps({"hisseKodu": s, "hisseTanimKodu": "", "yil": 0, "zaman": "HEPSI", "endeksKodu": "09", "sektorKodu": ""}), timeout=30)
        d = r.json().get("d"); d = json.loads(d) if isinstance(d, str) else d
        print("[sonda]", s, r.status_code, type(d).__name__, len(d), json.dumps(d[:7] if isinstance(d, list) else d, ensure_ascii=False)[:2600])
    except Exception as e:
        print("[sonda]", s, "HATA", e)
import borsapy as bp
for s in ("THYAO", "EREGL", "BIMAS", "SASA"):
    for alan in ("dividends", "splits"):
        try: print("[sonda]", s, alan, getattr(bp.Ticker(s), alan).head(8).to_string())
        except Exception as e: print("[sonda]", s, alan, "HATA", e)

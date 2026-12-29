#!/usr/bin/env bash
# BIST fiyat kütüphanesini kurar. SÜRÜM SABİT, iki sebeple:
#
# 1. 28 Aralık 2026'da çıkan 0.12+ fiyat kaynağını TradingView'dan Yahoo'ya
#    çevirdi ve her sembolü ayrıca İş Yatırım'a soruyor. Ölçüldü: bütün liste
#    ~45 dakika (sınır 30), bazı günlerin açılışı boş, ISKUR ve GLDTR yok.
#    O gece dağıtım zaman aşımına uğradı, günün verisi yayına girmedi.
# 2. 0.11.0'ın bağımlılığı `tradingview-screener` PyPI'dan kalktı; normal kurulum
#    artık mümkün değil. Fiyat geçmişi onu kullanmıyor (bkz. build_bist.py).
#
# Yükseltmeden önce kaynak-denemesi iş akışında denenmeli.
set -euo pipefail
cd "$(dirname "$0")"
python -m pip install --quiet -r gereksinim-bist.txt
python -m pip install --quiet --no-deps borsapy==0.11.0

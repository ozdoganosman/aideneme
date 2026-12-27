import type { Txn } from '../core/portfolio/ledger';
import { tercihOku } from './tercih';

/**
 * KALDIRILAN ESKİ ARAYÜZÜN KAYITLARI.
 *
 * Eski arayüz portföyü ve izleme listelerini kendi anahtarlarında tutuyordu.
 * Sayfa kaldırılınca o kayıtlar tarayıcıda duruyor ama hiçbir ekranda
 * görünmüyordu — kullanıcı için kaybolmuş demek. Burada yeni biçime
 * çevriliyorlar. Eski anahtarlar SİLİNMİYOR: çevirme yanlış çıkarsa asıl
 * kayıt duruyor olsun.
 */

interface EskiIslem {
  id?: unknown;
  t?: unknown;
  symbol?: unknown;
  side?: unknown;
  qty?: unknown;
  price?: unknown;
}

/** Eski portföy işlemleri, yeni defter biçiminde. Bozuk satır atlanır. */
export function eskiIslemler(): Txn[] {
  const ham = tercihOku<unknown>('borsaTxns', null);
  if (Array.isArray(ham)) {
    const out: Txn[] = [];
    (ham as EskiIslem[]).forEach((x, i) => {
      const shares = Number(x?.qty);
      const price = Number(x?.price);
      const date = Number(x?.t);
      if (typeof x?.symbol !== 'string' || !(shares > 0) || !(price >= 0) || !(date > 0)) return;
      if (x.side !== 'buy' && x.side !== 'sell') return;
      out.push({
        id: `eski-${typeof x.id === 'string' ? x.id : i}`,
        symbol: x.symbol,
        date,
        side: x.side,
        shares,
        price,
      });
    });
    return out;
  }
  return [];
}

/** Eski arayüzün kullanıcı dokunmadan yazdığı başlangıç listesi. */
const VARSAYILAN_LISTE = ['THYAO', 'GARAN', 'ASELS'];

/**
 * Eski izleme listelerinin birleşimi. Yalnızca varsayılan üçlü varsa BOŞ:
 * onu kullanıcı seçmedi, taşınırsa radar üç hisseyle açılırdı.
 */
export function eskiIzlemeListesi(): string[] {
  const listeler = tercihOku<unknown>('borsaWatchLists', null);
  const out: string[] = [];
  const ekle = (x: unknown) => {
    if (typeof x === 'string' && x && !out.includes(x)) out.push(x);
  };
  if (Array.isArray(listeler)) {
    for (const l of listeler as { items?: unknown }[]) {
      if (Array.isArray(l?.items)) l.items.forEach(ekle);
    }
  } else {
    const tek = tercihOku<unknown>('borsaWatch', null);
    if (Array.isArray(tek)) tek.forEach(ekle);
  }
  return out.length === VARSAYILAN_LISTE.length && VARSAYILAN_LISTE.every((s) => out.includes(s))
    ? []
    : out;
}

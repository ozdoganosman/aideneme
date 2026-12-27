import { beforeEach, describe, expect, it } from 'vitest';
import { eskiIslemler, eskiIzlemeListesi } from './eskiKayit';

beforeEach(() => localStorage.clear());

describe('eski arayüzün kayıtları', () => {
  it('işlemler yeni defter biçimine çevriliyor; bozuk satır atlanıyor', () => {
    localStorage.setItem(
      'borsaTxns',
      JSON.stringify([
        { id: 'a1', t: 1700000000, symbol: 'THYAO', side: 'buy', qty: 10, price: 250.5 },
        { id: 'a2', t: 1710000000, symbol: 'THYAO', side: 'sell', qty: 4, price: 300 },
        { id: 'a3', t: 1710000000, symbol: 'GARAN', side: 'buy', qty: 0, price: 300 },
        null,
      ]),
    );
    expect(eskiIslemler()).toEqual([
      { id: 'eski-a1', symbol: 'THYAO', date: 1700000000, side: 'buy', shares: 10, price: 250.5 },
      { id: 'eski-a2', symbol: 'THYAO', date: 1710000000, side: 'sell', shares: 4, price: 300 },
    ]);
    // Asıl kayıt duruyor.
    expect(localStorage.getItem('borsaTxns')).not.toBeNull();
  });

  it('kayıt yoksa ya da bozuksa boş', () => {
    expect(eskiIslemler()).toEqual([]);
    localStorage.setItem('borsaTxns', '{bozuk');
    expect(eskiIslemler()).toEqual([]);
  });

  it('izleme listeleri birleşiyor; dokunulmamış varsayılan üçlü taşınmıyor', () => {
    localStorage.setItem(
      'borsaWatchLists',
      JSON.stringify([{ id: 'default', name: 'Takip', items: ['THYAO', 'GARAN', 'ASELS'] }]),
    );
    expect(eskiIzlemeListesi()).toEqual([]);
    localStorage.setItem(
      'borsaWatchLists',
      JSON.stringify([
        { id: 'default', name: 'Takip', items: ['THYAO', 'GARAN'] },
        { id: 'x', name: 'Enerji', items: ['ENJSA', 'THYAO'] },
      ]),
    );
    expect(eskiIzlemeListesi()).toEqual(['THYAO', 'GARAN', 'ENJSA']);
  });
});

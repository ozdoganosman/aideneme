import { describe, expect, it } from 'vitest';
import { KITAPLIK, ciktiDogrula, cikisDogrula, kaynakTara, ustveriDogrula } from './kullanici';

/**
 * Kullanıcı göstergesi sözleşmesi.
 *
 * Doğrulama kullanıcıya ALANI söylemeli: "geçersiz gösterge" diyen bir hata,
 * kodunda nerede yanlış yaptığını aramakla baş başa bırakır.
 */
describe('kullanıcı göstergesi — üstveri', () => {
  const temel = {
    ad: 'Benim Göstergem',
    kisa: 'BG',
    parametreler: [{ ad: 'uzunluk', etiket: 'Uzunluk', varsayilan: 20, min: 2, max: 400 }],
    hesapla: () => [],
  };

  it('geçerli tanımı kabul ediyor', () => {
    const r = ustveriDogrula(temel);
    expect(r.tamam).toBe(true);
    if (!r.tamam) return;
    expect(r.deger.kisa).toBe('BG');
    expect(r.deger.panel).toBe('fiyat');
    expect(r.deger.parametreler[0].varsayilan).toBe(20);
  });

  it('eksik hesapla fonksiyonunu ALANIYLA reddediyor', () => {
    const r = ustveriDogrula({ ...temel, hesapla: undefined });
    expect(r.tamam).toBe(false);
    if (r.tamam) return;
    expect(r.hata).toContain('hesapla');
  });

  it('aynı parametre adını iki kez kabul etmiyor', () => {
    const r = ustveriDogrula({
      ...temel,
      parametreler: [
        { ad: 'n', varsayilan: 2, min: 1, max: 9 },
        { ad: 'n', varsayilan: 3, min: 1, max: 9 },
      ],
    });
    expect(r.tamam).toBe(false);
    if (!r.tamam) expect(r.hata).toContain('iki kez');
  });

  it('aralık dışı varsayılanı reddediyor', () => {
    const r = ustveriDogrula({
      ...temel,
      parametreler: [{ ad: 'n', varsayilan: 999, min: 1, max: 10 }],
    });
    expect(r.tamam).toBe(false);
    if (!r.tamam) expect(r.hata).toContain('aralığında');
  });

  it('nesne olmayan girdiyi reddediyor', () => {
    for (const ham of [null, 42, 'metin', undefined]) {
      expect(ustveriDogrula(ham).tamam, String(ham)).toBe(false);
    }
  });
});

describe('kullanıcı göstergesi — çıktı', () => {
  it('bar sayısıyla hizalanmayan diziyi reddediyor', () => {
    // Kayık bir çizgi YANLIŞ bir çizgidir: sessizce kabul edilemez.
    const r = ciktiDogrula([new Float64Array(99)], 100, 1);
    expect(r.tamam).toBe(false);
    if (!r.tamam) expect(r.hata).toContain('uzunluğu');
  });

  it('seri sayısı tanımla uyuşmalı', () => {
    const r = ciktiDogrula([new Float64Array(10), new Float64Array(10)], 10, 1);
    expect(r.tamam).toBe(false);
    if (!r.tamam) expect(r.hata).toContain('1 seri bekleniyordu');
  });

  it('düz dizi de kabul ediliyor ve dönüştürülüyor', () => {
    const r = ciktiDogrula([[1, 2, 3]], 3, 1);
    expect(r.tamam).toBe(true);
    if (r.tamam) expect(r.deger[0]).toBeInstanceOf(Float64Array);
  });

  it('çıktı tanımı verilmezse tek çizgi varsayılıyor', () => {
    const r = cikisDogrula(undefined, 'BG');
    expect(r.tamam).toBe(true);
    if (r.tamam)
      expect(r.deger).toEqual([{ ad: 'deger', etiket: 'BG', tur: 'cizgi', token: 'accent' }]);
  });

  it('bilinmeyen renk tokenı reddediliyor', () => {
    const r = cikisDogrula([{ ad: 'x', token: 'mor' }], 'BG');
    expect(r.tamam).toBe(false);
    if (!r.tamam) expect(r.hata).toContain('token');
  });
});

describe('kullanıcı göstergesi — kaynak taraması', () => {
  it('import ve require kalıplarını reddediyor', () => {
    for (const k of ['import("x")', "import x from 'y'", 'require("fs")']) {
      const r = kaynakTara(`({ hesapla(){ ${k} } })`);
      expect(r.tamam, k).toBe(false);
    }
  });

  it('sıradan koda dokunmuyor', () => {
    const r = kaynakTara(
      '({ ad: "x", parametreler: [], hesapla: (c, p, lib) => [lib.ema(c.close, 5)] })',
    );
    expect(r.tamam).toBe(true);
  });

  it('aşırı uzun kaynağı reddediyor', () => {
    expect(kaynakTara('x'.repeat(20_001)).tamam).toBe(false);
  });
});

describe('kullanıcı kitaplığı', () => {
  it('uygulamanın kendi fonksiyonlarını veriyor', () => {
    // Kullanıcının göstergesi ile barındırılan gösterge AYNI hesabı
    // paylaşmalı; ayrı bir kopya iki farklı sayı üretirdi.
    const kapanis = Float64Array.from({ length: 50 }, (_, i) => 100 + i);
    expect([...KITAPLIK.ema(kapanis, 10)]).toEqual([...KITAPLIK.ema(kapanis, 10)]);
    expect(KITAPLIK.sma(kapanis, 10)[49]).toBeCloseTo(144.5, 10);
    expect(Object.keys(KITAPLIK).length).toBeGreaterThan(15);
  });
});

describe('reddedilen her girdi ALANINI söylüyor', () => {
  const temel = { ad: 'A', parametreler: [], hesapla: () => [] };
  const p = (ek: object) => ({ ...temel, parametreler: [{ ad: 'n', ...ek }] });

  it.each<[string, unknown, RegExp]>([
    ['ad boş', { ...temel, ad: '' }, /ad/],
    ['kısa ad çok uzun', { ...temel, kisa: 'çok uzun bir kısa ad' }, /kisa/],
    ['tanınmayan panel', { ...temel, panel: 'yan' }, /panel/],
    ['parametreler dizi değil', { ...temel, parametreler: 3 }, /parametreler: dizi/],
    [
      'dokuz parametre',
      { ...temel, parametreler: Array.from({ length: 9 }, (_, i) => ({ ad: `p${i}` })) },
      /en çok 8/,
    ],
    ['parametre adı yok', { ...temel, parametreler: [{}] }, /parametreler\[0\]\.ad/],
    ['etiket metin değil', p({ etiket: 5 }), /etiket/],
    ['min sayı değil', p({ min: 'x' }), /min: sayı/],
    ['max ≤ min', p({ min: 5, max: 5 }), /max, min'den büyük/],
    ['ciktilar fonksiyon değil', { ...temel, ciktilar: [] }, /ciktilar: fonksiyon/],
  ])('üstveri — %s', (_ad, ham, hata) => {
    const r = ustveriDogrula(ham);
    expect(r.tamam).toBe(false);
    if (!r.tamam) expect(r.hata).toMatch(hata);
  });

  it('verilmeyen sınırlar varsayılana düşüyor; ayrı panel ve ondalık korunuyor', () => {
    const r = ustveriDogrula({ ...p({ ondalik: true }), panel: 'ayri' });
    expect(r.tamam && r.deger).toMatchObject({
      panel: 'ayri',
      parametreler: [{ min: 1, max: 1000, varsayilan: 1, ondalik: true, etiket: 'n' }],
    });
  });

  it.each<[string, unknown, RegExp]>([
    ['boş dizi', [], /boş olmayan/],
    ['yedi seri', Array.from({ length: 7 }, () => ({})), /en çok 6/],
    ['ad çok uzun', [{ ad: 'x'.repeat(30) }], /ciktilar\[0\]\.ad/],
    ['etiket metin değil', [{ etiket: 1 }], /etiket/],
    ['tanınmayan tür', [{ tur: 'pasta' }], /tur/],
    ['tanınmayan renk', [{ token: 'mor' }], /token/],
    ['taban sayı değil', [{ taban: 'x' }], /taban/],
    ['tanınmayan ölçek', [{ olcek: 'metre' }], /olcek/],
  ])('çıktı tanımı — %s', (_ad, ham, hata) => {
    const r = cikisDogrula(ham, 'K');
    expect(r.tamam).toBe(false);
    if (!r.tamam) expect(r.hata).toMatch(hata);
  });

  it.each<[string, unknown, number, RegExp]>([
    ['hiç dizi yok', [], 1, /en az bir/],
    [
      'seri sayısı tutmuyor',
      [
        [1, 2],
        [1, 2],
      ],
      1,
      /1 seri bekleniyordu, 2/,
    ],
    ['dizi değil', [5], 1, /dizi değil/],
    ['uzunluk kayık', [[1, 2, 3]], 1, /uzunluğu 3, bar sayısı 2/],
  ])('hesap sonucu — %s', (_ad, ham, seri, hata) => {
    const r = ciktiDogrula(ham, 2, seri);
    expect(r.tamam).toBe(false);
    if (!r.tamam) expect(r.hata).toMatch(hata);
  });

  it('aşırı uzun kaynak reddediliyor', () => {
    expect(kaynakTara('x'.repeat(20_001)).tamam).toBe(false);
  });
});

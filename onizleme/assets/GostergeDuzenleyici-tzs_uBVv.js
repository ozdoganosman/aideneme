import{F as e,M as t,P as n,w as r}from"./main-Vv9OEB9X.js";import{a,o}from"./SymbolDesk-Dvi4mpWN.js";var i=e(),s=n();function c({acik:e,duzenlenen:n,mumlar:c,onKapat:l,onKaydet:u}){let[d,f]=i.useState(n?.kaynak??`({
  ad: 'Benim Ortalamam',
  kisa: 'BO',
  // 'fiyat' → mumların üstüne çizilir, 'ayri' → kendi paneline.
  panel: 'fiyat',
  parametreler: [
    { ad: 'uzunluk', etiket: 'Uzunluk', varsayilan: 20, min: 2, max: 400 },
  ],
  // Çizgilerin adı, rengi ve türü. token: accent | warn | up | down | muted
  ciktilar: (p) => [
    { ad: 'orta', etiket: 'BO ' + p.uzunluk, tur: 'cizgi', token: 'accent' },
  ],
  // c: { open, high, low, close, volume, time, length } — hepsi Float64Array
  // lib: ema, sma, wma, rsi, atr, adx, roc, macd, vwma, vwap, stdev, stoch,
  //      obv, willr, supertrend, enYuksek, enDusuk, tipikFiyat, fark, bant
  hesapla: (c, p, lib) => [lib.sma(c.close, p.uzunluk)],
})`),[p,m]=i.useState({tur:`bos`}),[h,g]=i.useState(e);return e!==h&&(g(e),e&&(f(n?.kaynak??`({
  ad: 'Benim Ortalamam',
  kisa: 'BO',
  // 'fiyat' → mumların üstüne çizilir, 'ayri' → kendi paneline.
  panel: 'fiyat',
  parametreler: [
    { ad: 'uzunluk', etiket: 'Uzunluk', varsayilan: 20, min: 2, max: 400 },
  ],
  // Çizgilerin adı, rengi ve türü. token: accent | warn | up | down | muted
  ciktilar: (p) => [
    { ad: 'orta', etiket: 'BO ' + p.uzunluk, tur: 'cizgi', token: 'accent' },
  ],
  // c: { open, high, low, close, volume, time, length } — hepsi Float64Array
  // lib: ema, sma, wma, rsi, atr, adx, roc, macd, vwma, vwap, stdev, stoch,
  //      obv, willr, supertrend, enYuksek, enDusuk, tipikFiyat, fark, bant
  hesapla: (c, p, lib) => [lib.sma(c.close, p.uzunluk)],
})`),m({tur:`bos`}))),s.jsxs(r,{open:e,onClose:l,title:n?`${n.ad} — düzenle`:`Kendi göstergeni yaz`,description:`JavaScript. Kod yalıtılmış bir arka plan işçisinde çalışır: ağ, depolama ve sayfa erişimi yoktur.`,size:`lg`,footer:s.jsxs(s.Fragment,{children:[s.jsx(t,{variant:`ghost`,onClick:l,children:`Vazgeç`}),s.jsx(t,{variant:`secondary`,onClick:async()=>{if(!c||c.length===0){m({tur:`hata`,mesaj:`Denemek için önce bir sembolün verisi yüklenmeli.`});return}m({tur:`deneniyor`});let e=await o(d,c,{});if(!e.tamam){m({tur:`hata`,mesaj:e.hata});return}let t=e.deger.ustveri;m({tur:`tamam`,g:{id:n?.id??a(),ad:t.ad,kisa:t.kisa,panel:t.panel,parametreler:t.parametreler,kaynak:d}})},disabled:p.tur===`deneniyor`,children:p.tur===`deneniyor`?`Deneniyor…`:`Dene`}),s.jsx(t,{onClick:()=>{p.tur===`tamam`&&u(p.g)},disabled:p.tur!==`tamam`,children:`Kaydet`})]}),children:[s.jsxs(`div`,{className:`ui-field`,children:[s.jsx(`label`,{className:`ui-field__label`,htmlFor:`gosterge-kaynak`,children:`Gösterge kodu`}),s.jsx(`textarea`,{id:`gosterge-kaynak`,className:`ui-input gosterge__kod`,spellCheck:!1,rows:18,value:d,onChange:e=>{f(e.target.value),m({tur:`bos`})}})]}),s.jsxs(`p`,{className:`gosterge__durum`,role:`status`,children:[p.tur===`bos`?`Kaydetmeden önce "Dene" ile çalıştırın.`:null,p.tur===`deneniyor`?`Deneniyor…`:null,p.tur===`hata`?s.jsx(`span`,{className:`gosterge__hata`,children:p.mesaj}):null,p.tur===`tamam`?s.jsxs(`span`,{className:`gosterge__tamam`,children:[`Çalıştı: `,s.jsx(`b`,{children:p.g.ad}),` (`,p.g.kisa,`) ·`,` `,p.g.panel===`fiyat`?`fiyat üstünde`:`ayrı panel`,` ·`,` `,p.g.parametreler.length,` parametre`]}):null]})]})}export{c as GostergeDuzenleyici};
#!/usr/bin/env node
/**
 * Filtre karnesi üreticisi (bkz. src/core/screen/filtreKarnesi.ts).
 *
 *   public/data/<piyasa>/karne/ozet.json   günler, semboller, hazır taramaların karnesi
 *   public/data/<piyasa>/karne/karne.bin   geçmiş ölçütler ve sonraki getiriler
 *
 * Tarama kodunun KENDİSİ koşuyor (Vite ile TS'den yükleniyor); ölçütlerin
 * ikinci bir uygulaması yok. pack_data.py'den sonra, derlemeden önce çalışmalı.
 *
 *   node scripts/build-karne.mjs [piyasa…]
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runnerImport } from 'vite';

const KOK = join(import.meta.dirname, '..');
const yukle = async (yol) =>
  (await runnerImport(join(KOK, yol), { root: KOK, configFile: false, logLevel: 'error' })).module;

const { decodeBundle, decodeSeries } = await yukle('src/core/data/pack.ts');
const { karneVerisi, karneYaz, karneOku, filtreHukmu, filtreKarnesi, sinanabilir } = await yukle(
  'src/core/screen/filtreKarnesi.ts',
);
const { HAZIRLAR, araliklarKurallara } = await yukle('src/core/screen/hazirlar.ts');

const piyasalar = process.argv.length > 2 ? process.argv.slice(2) : ['bist', 'us', 'crypto'];
for (const piyasa of piyasalar) {
  const dizin = join(KOK, 'public', 'data', piyasa);
  const manifestYolu = join(dizin, 'pack', 'manifest.json');
  if (!existsSync(manifestYolu)) {
    console.log(`[karne] ${piyasa}: paket yok, atlandı`);
    continue;
  }
  const basla = performance.now();
  const manifest = JSON.parse(readFileSync(manifestYolu, 'utf8'));
  const oku = (ad) => {
    const b = readFileSync(join(dizin, 'pack', ad));
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  };
  // Evren radarınkiyle aynı: paketteki semboller (endeks ve fonlar pakette yok).
  const seriler = new Map();
  for (const sembol of decodeBundle(oku(manifest.bundle.file)).names) {
    const kayit = manifest.symbols[sembol];
    if (kayit) seriler.set(sembol, decodeSeries(oku(kayit.f)));
  }
  const ham = karneVerisi(seriler);
  if (ham.gunler.length === 0) {
    console.log(`[karne] ${piyasa}: geçmiş yetmiyor, atlandı`);
    continue;
  }
  const bin = karneYaz(ham);
  // Hazır taramalar tarayıcının okuyacağı YUVARLANMIŞ veriden: iki yerde iki
  // farklı sayı çıkmasın.
  const v = karneOku(ham, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
  const hazir = {};
  for (const h of HAZIRLAR) {
    const { var: kurallar, yok } = sinanabilir(v, araliklarKurallara(h.araliklar));
    if (yok.length === 0) hazir[h.ad] = filtreKarnesi(v, kurallar);
  }
  mkdirSync(join(dizin, 'karne'), { recursive: true });
  writeFileSync(join(dizin, 'karne', 'karne.bin'), bin);
  writeFileSync(
    join(dizin, 'karne', 'ozet.json'),
    JSON.stringify({
      version: 1,
      generated: Math.floor(Date.now() / 1000),
      gunler: v.gunler,
      semboller: v.semboller,
      olcutler: v.olcutler,
      ufuklar: v.ufuklar,
      hazir,
      hash: createHash('sha256').update(bin).digest('hex').slice(0, 12),
      bytes: bin.byteLength,
    }),
  );
  const gun = (g) => new Date(g * 864e5).toISOString().slice(0, 10);
  console.log(
    `[karne] ${piyasa}: ${v.semboller.length} sembol × ${v.gunler.length} gün ` +
      `(${gun(v.gunler[0])} – ${gun(v.gunler.at(-1))}), ${(bin.byteLength / 1024).toFixed(0)} KB, ` +
      `${((performance.now() - basla) / 1000).toFixed(1)} sn`,
  );
  for (const [ad, s] of Object.entries(hazir)) {
    const y = (u) => `${u.medyanFazla.toFixed(2)} (${Math.round(u.isabet * u.gun)}/${u.gun}, p ${u.p.toFixed(3)})`;
    for (const h of v.ufuklar) {
      const u = s.ufuk[h];
      console.log(`  ${ad} ${h}g: ${y(u.tum)} · ${y(u.kesif)} → ${y(u.sinama)} · ${filtreHukmu(u)}`);
    }
  }
}

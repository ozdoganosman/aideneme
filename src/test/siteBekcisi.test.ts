import { describe, expect, it } from 'vitest';
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/**
 * Canlı site bekçisi (scripts/site-bekcisi.mjs) — GERÇEK betik alt süreçte
 * koşuyor; CI'da da bu yoldan çağrılıyor.
 *
 * Yaşanan: iş akışı yeşilken site 404 veriyordu, çünkü eski bir dalın dağıtımı
 * gh-pages'i eski uygulamayla ezmişti. Bekçinin tek işi "yeşil ama bozuk"
 * durumunu kırmızıya çevirmek.
 */
const BETIK = resolve(__dirname, '../../scripts/site-bekcisi.mjs');

function kos(dizin: string): { kod: number; cikti: string } {
  try {
    const cikti = execFileSync('node', [BETIK, '--dizin', dizin], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, GITHUB_STEP_SUMMARY: '' },
    });
    return { kod: 0, cikti };
  } catch (e) {
    const h = e as { status: number; stdout: string; stderr: string };
    return { kod: h.status, cikti: `${h.stdout}${h.stderr}` };
  }
}

function yaz(kok: string, yol: string, icerik = 'x') {
  const tam = join(kok, yol);
  mkdirSync(join(tam, '..'), { recursive: true });
  writeFileSync(tam, icerik);
}

/** Sağlam bir yayın ağacı: iki sayfa, varlıkları ve paket. */
function saglamAgac(): string {
  const kok = mkdtempSync(join(tmpdir(), 'bekci-'));
  yaz(kok, '.nojekyll', '');
  yaz(
    kok,
    'index.html',
    '<script type="module" crossorigin src="./assets/index-A.js"></script><link rel="stylesheet" href="./assets/index-A.css">',
  );
  yaz(
    kok,
    'next.html',
    '<script type="module" src="./assets/next-B.js"></script><link rel="modulepreload" href="./assets/hooks-C.js">',
  );
  for (const v of ['index-A.js', 'index-A.css', 'next-B.js', 'hooks-C.js']) yaz(kok, `assets/${v}`);
  yaz(kok, 'data/bist/pack/manifest.json', '{}');
  yaz(kok, 'data/bist/pack/latest-250.bin');
  return kok;
}

describe('site bekçisi — dizin kipi', () => {
  it('sağlam ağaç: çıkış 0', () => {
    const kok = saglamAgac();
    try {
      const r = kos(kok);
      expect(r.kod).toBe(0);
      expect(r.cikti).toContain('site sağlam');
    } finally {
      rmSync(kok, { recursive: true, force: true });
    }
  });

  it('22 Eylül vakası: next.html yok → çıkış 1 ve adıyla söylüyor', () => {
    const kok = saglamAgac();
    try {
      rmSync(join(kok, 'next.html'));
      const r = kos(kok);
      expect(r.kod).toBe(1);
      expect(r.cikti).toContain('next.html');
    } finally {
      rmSync(kok, { recursive: true, force: true });
    }
  });

  it('sayfa var ama yüklediği varlık yok → bozuk (beyaz sayfa vakası)', () => {
    const kok = saglamAgac();
    try {
      rmSync(join(kok, 'assets/hooks-C.js'));
      const r = kos(kok);
      expect(r.kod).toBe(1);
      expect(r.cikti).toContain('assets/hooks-C.js (next.html yüklüyor)');
    } finally {
      rmSync(kok, { recursive: true, force: true });
    }
  });

  it('veri paketi yok → bozuk: uygulama açılır ama boş kalır', () => {
    const kok = saglamAgac();
    try {
      rmSync(join(kok, 'data/bist/pack/latest-250.bin'));
      const r = kos(kok);
      expect(r.kod).toBe(1);
      expect(r.cikti).toContain('latest-250.bin');
    } finally {
      rmSync(kok, { recursive: true, force: true });
    }
  });

  it('argümansız: kullanım hatası (2), sessiz geçmiyor', () => {
    let kod = 0;
    try {
      execFileSync('node', [BETIK], { stdio: 'ignore' });
    } catch (e) {
      kod = (e as { status: number }).status;
    }
    expect(kod).toBe(2);
  });
});

/**
 * URL kipi, yerel bir sunucuya karşı.
 *
 * 27 Aralık vakası: dağıtım biter bitmez koşan denetim, Pages yeni sürümü
 * açmadan ESKİ siteyi görüp yeşil yandı. Eski site sağlamdı; soru yanlıştı.
 */
describe('site bekçisi — canlı sürüm', () => {
  async function kosUrl(kok: string, ek: string[], istekte?: (n: number) => void) {
    let n = 0;
    const sunucu = createServer((istek, yanit) => {
      const yol = new URL(istek.url ?? '/', 'http://x').pathname;
      if (yol === '/surum.txt') istekte?.(++n);
      const dosya = join(kok, yol);
      if (!existsSync(dosya)) return void yanit.writeHead(404).end();
      yanit.writeHead(200).end(readFileSync(dosya));
    });
    await new Promise<void>((r) => sunucu.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(sunucu.address() as AddressInfo).port}/`;
    try {
      return await new Promise<{ kod: number; cikti: string }>((coz) =>
        execFile(
          'node',
          [BETIK, '--url', url, '--aralik', '0.05', ...ek],
          { env: { ...process.env, GITHUB_STEP_SUMMARY: '' } },
          (h, o, e) => coz({ kod: h ? Number(h.code) : 0, cikti: o + e }),
        ),
      );
    } finally {
      sunucu.close();
      rmSync(kok, { recursive: true, force: true });
    }
  }

  it('SAĞLAM ama eski site → çıkış 1, hangi sürümün göründüğünü söylüyor', async () => {
    const kok = saglamAgac();
    yaz(kok, 'surum.txt', 'eski-1\n');
    const r = await kosUrl(kok, ['--surum', 'yeni-2']);
    expect(r.kod).toBe(1);
    expect(r.cikti).toContain('beklenen yeni-2, canlıda eski-1');
  });

  it('damgasız eski site de yeni sayılmıyor', async () => {
    const r = await kosUrl(saglamAgac(), ['--surum', 'yeni-2']);
    expect(r.kod).toBe(1);
    expect(r.cikti).toContain('canlıda yok (404)');
  });

  it('yeni sürüm sonradan oturunca bekleyip yeşil yanıyor', async () => {
    const kok = saglamAgac();
    yaz(kok, 'surum.txt', 'eski-1\n');
    const r = await kosUrl(kok, ['--surum', 'yeni-2', '--bekle', '10'], (n) => {
      if (n === 3) yaz(kok, 'surum.txt', 'yeni-2\n');
    });
    expect(r.kod).toBe(0);
    expect(r.cikti).toContain('henüz oturmadı');
    expect(r.cikti).toContain('(sürüm yeni-2)');
  });

  it('doğru sürüm ama eksik varlık → yine bozuk', async () => {
    const kok = saglamAgac();
    yaz(kok, 'surum.txt', 'yeni-2\n');
    rmSync(join(kok, 'assets/hooks-C.js'));
    const r = await kosUrl(kok, ['--surum', 'yeni-2']);
    expect(r.kod).toBe(1);
    expect(r.cikti).toContain('assets/hooks-C.js');
  });

  it('boş damga kullanım hatası: denetim sessizce kapanmıyor', async () => {
    expect((await kosUrl(saglamAgac(), ['--surum', ''])).kod).toBe(2);
  });
});

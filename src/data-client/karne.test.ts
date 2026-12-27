import { describe, expect, it, vi } from 'vitest';
import { karneYaz } from '../core/screen/filtreKarnesi';
import { memoryCache } from './cache';
import { KarneClient } from './karne';
import { SermayeClient } from './sermaye';

const v = {
  gunler: [1],
  semboller: ['A'],
  olcutler: ['rsi'],
  ufuklar: [5, 20],
  veri: Float32Array.of(50, 1, 2),
};
const baslik = { ...v, veri: undefined, version: 1, hazir: {}, hash: 'abc' };

describe('KarneClient', () => {
  it('veri bir kez iniyor, sonra önbellekten', async () => {
    const bin = karneYaz(v).buffer;
    const ag = vi.fn(async (url: string) =>
      url.includes('ozet.json') ? Response.json(baslik) : new Response(bin as ArrayBuffer),
    );
    const cache = memoryCache();
    const ilk = await new KarneClient(ag as unknown as typeof fetch, cache).veri('bist');
    expect([...ilk!.veri]).toEqual([50, 1, 2]);
    await new KarneClient(ag as unknown as typeof fetch, cache).veri('bist');
    expect(ag.mock.calls.filter(([u]) => u.includes('karne.bin'))).toHaveLength(1);
  });

  it('özet yoksa null; bin inmezse hata ve yeniden denenebilir', async () => {
    const yok = vi.fn(async () => new Response('', { status: 404 }));
    expect(
      await new KarneClient(yok as unknown as typeof fetch, memoryCache()).veri('us'),
    ).toBeNull();
    let bozuk = true;
    const ag = vi.fn(async (url: string) =>
      url.includes('ozet.json')
        ? Response.json(baslik)
        : bozuk
          ? new Response('', { status: 500 })
          : new Response(karneYaz(v).buffer as ArrayBuffer),
    );
    const c = new KarneClient(ag as unknown as typeof fetch, memoryCache());
    await expect(c.veri('bist')).rejects.toThrow('500');
    bozuk = false;
    expect(await c.veri('bist')).not.toBeNull();
  });
});

describe('SermayeClient', () => {
  it('yalnızca BIST için istek atıyor; bozuk ya da eksik dosya null', async () => {
    const ag = vi.fn(async () => Response.json({ generated: 1, semboller: {} }));
    const c = new SermayeClient(ag as unknown as typeof fetch);
    expect(await c.dosya('us')).toBeNull();
    expect(ag).not.toHaveBeenCalled();
    expect(await c.dosya('bist')).toEqual({ generated: 1, semboller: {} });
    await c.dosya('bist');
    expect(ag).toHaveBeenCalledTimes(1);
    const hata = async () => {
      throw new Error('ağ');
    };
    expect(await new SermayeClient(hata as unknown as typeof fetch).dosya('bist')).toBeNull();
    const yok = async () => new Response('', { status: 404 });
    expect(await new SermayeClient(yok as unknown as typeof fetch).dosya('bist')).toBeNull();
  });
});

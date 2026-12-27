/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// base: './' so the built app works from any path (static hosting, CI artifact).
//
// İki giriş, AYNI uygulama: index.html kök adres; next.html paylaşılmış eski
// bağlantılar kırılmasın diye duruyor (rapor ve tarama bağlantıları onu taşıyor).
export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    rollupOptions: {
      input: {
        index: resolve(__dirname, 'index.html'),
        next: resolve(__dirname, 'next.html'),
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: false,
    coverage: {
      provider: 'v8',
      // Hedef ÇEKİRDEK katman: saf analiz kodu. Arayüz bileşenleri etkileşim
      // testleriyle ve uçtan uca akışlarla sınanıyor, satır kapsamıyla değil.
      include: ['src/core/**'],
      reporter: ['text', 'json-summary'],
      // Eşik, ölçülen değerin hemen altında: geriye gidişi yakalar, ileriye
      // gitmeyi engellemez.
      thresholds: { statements: 95, branches: 90, functions: 95 },
    },
  },
});

import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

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
        index: fileURLToPath(new URL('index.html', import.meta.url)),
        next: fileURLToPath(new URL('next.html', import.meta.url)),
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
      include: ['src/core/**/*.ts'],
      reporter: ['text', 'json-summary'],
      // Eşik, ölçülen değerin hemen altında: geriye gidişi yakalar, ileriye
      // gitmeyi engellemez.
      thresholds: { statements: 95, branches: 90, functions: 95 },
    },
  },
});

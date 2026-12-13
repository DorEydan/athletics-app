/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import type { ProxyOptions } from 'vite';

/**
 * Demo through a public tunnel (`npm run demo:tunnel`): the preview server forwards the
 * client API paths of the emulators. Emulator admin paths (/emulator/...) are not forwarded,
 * and the emulators' rules-bypass token ("Bearer owner") is refused.
 */
const noAdminToken: ProxyOptions['bypass'] = (req) =>
  /^bearer owner$/i.test(String(req.headers.authorization ?? '').trim()) ? false : undefined;
const toFirestore: ProxyOptions = { target: 'http://127.0.0.1:8080', changeOrigin: true, ws: true, bypass: noAdminToken };
const toAuth: ProxyOptions = { target: 'http://127.0.0.1:9099', changeOrigin: true, bypass: noAdminToken };
const emulatorProxy: Record<string, ProxyOptions> = {
  '/google.firestore.v1.Firestore': toFirestore,
  '/v1/projects': toFirestore,
  '/identitytoolkit.googleapis.com': toAuth,
  '/securetoken.googleapis.com': toAuth,
};

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'אליפות אתלטיקה קלה',
        short_name: 'אתלטיקה',
        lang: 'he',
        dir: 'rtl',
        start_url: '/',
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#1e3a8a',
        icons: [
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Excel export is admin-only and large; never precache it on judges'/parents' phones
        globIgnores: ['**/exceljs*.js'],
        navigateFallback: '/index.html',
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
      },
    }),
  ],
  preview: {
    proxy: emulatorProxy,
    allowedHosts: ['.trycloudflare.com'],
  },
  test: {
    environment: 'node',
    coverage: { include: ['src/domain/**'] },
  },
});

import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import type { Plugin } from 'vite';

// GitHub Pages project sites are served from /<repo>/. Set VITE_BASE_PATH in CI.
const base = process.env.VITE_BASE_PATH ?? '/';

const PRODUCTION_CSP = [
  "default-src 'self'",
  "script-src 'self' https://accounts.google.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self' https://accounts.google.com https://www.googleapis.com https://oauth2.googleapis.com https://*.ingest.sentry.io",
  'frame-src https://accounts.google.com',
  "object-src 'none'",
  "frame-ancestors 'none'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

/** Inject the restrictive CSP into the production HTML only; Vite dev needs HMR. */
function cspPlugin(): Plugin {
  return {
    name: 'masba-csp',
    transformIndexHtml(html, ctx) {
      if (ctx.server) return html;
      return html.replace(
        '<!-- CSP -->',
        `<meta http-equiv="Content-Security-Policy" content="${PRODUCTION_CSP}" />`,
      );
    },
  };
}

export default defineConfig({
  base,
  plugins: [
    react(),
    tailwindcss(),
    cspPlugin(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        name: 'MaSBA',
        short_name: 'MaSBA',
        description: 'Assessment management for teachers, by BloomCore Technologies.',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#111318',
        theme_color: '#111318',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
      },
      devOptions: { enabled: false },
    }),
  ],
  // Dev-only host for the authorised local ZAP baseline scan.
  server: {
    allowedHosts: ['host.docker.internal'],
  },
  build: {
    sourcemap: false,
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks: {
          spreadsheet: ['xlsx'],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}', 'convex/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['src/domain/**', 'src/import/**', 'src/data/**'],
    },
  },
});

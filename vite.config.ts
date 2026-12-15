import { defineConfig } from 'vitest/config';
import { loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { productionCsp } from './src/lib/csp';

/** Inject the restrictive CSP into the production HTML only; Vite dev needs HMR. */
function cspPlugin(csp: string): Plugin {
  return {
    name: 'masba-csp',
    transformIndexHtml(html, ctx) {
      if (ctx.server) return html;
      return html.replace(
        '<!-- CSP -->',
        `<meta http-equiv="Content-Security-Policy" content="${csp}" />`,
      );
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  // GitHub Pages project sites are served from /<repo>/. Set VITE_BASE_PATH in CI.
  const base = process.env.VITE_BASE_PATH ?? env.VITE_BASE_PATH ?? '/';
  const convexUrl = process.env.VITE_CONVEX_URL ?? env.VITE_CONVEX_URL;
  const csp = productionCsp(convexUrl);
  return {
    base,
    plugins: [
      react(),
      tailwindcss(),
      cspPlugin(csp),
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
    // Hosts for the authorised local ZAP baseline scan (dev and preview).
    server: {
      allowedHosts: ['host.docker.internal'],
    },
    preview: {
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
  };
});

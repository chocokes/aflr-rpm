import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath, URL } from 'node:url';

/**
 * Dev/preview only: serves the Netlify AI gateway at /api/ai so the whole app can be exercised
 * locally (`npm run dev` / `npm run preview`) without the Netlify CLI. Production uses
 * netlify/functions/ai.mts, which wraps the exact same handler.
 */
function localAiGateway(): Plugin {
  const mount = async (server: { config: { mode: string }; middlewares: { use: (path: string, fn: (req: any, res: any) => void) => void } }) => {
    const { handleAiRequest } = await import('./netlify/functions/lib/gateway.ts');
    // Server-only variables from .env (no VITE_ prefix, so they never reach the browser bundle).
    const env = { ...loadEnv(server.config.mode, process.cwd(), ''), ...process.env };
    server.middlewares.use('/api/ai', async (req: any, res: any) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const url = `http://localhost${req.originalUrl ?? req.url}`;
      const request = new Request(url, {
        method: req.method,
        headers: req.headers as Record<string, string>,
        body: req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks),
      });
      const response = await handleAiRequest(request, { env, clientIp: req.socket?.remoteAddress ?? 'local' });
      res.statusCode = response.status;
      response.headers.forEach((v, k) => res.setHeader(k, v));
      res.end(Buffer.from(await response.arrayBuffer()));
    });
    // HIMMEL's cloud voice (netlify/functions/tts.mts in production).
    const { handleTtsRequest } = await import('./netlify/functions/lib/tts.ts');
    server.middlewares.use('/api/kyle-tts', async (req: any, res: any) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const request = new Request(`http://localhost${req.originalUrl ?? req.url}`, {
        method: req.method,
        headers: req.headers as Record<string, string>,
        body: req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks),
      });
      const response = await handleTtsRequest(request, { env, clientIp: req.socket?.remoteAddress ?? 'local' });
      res.statusCode = response.status;
      response.headers.forEach((v, k) => res.setHeader(k, v));
      res.end(Buffer.from(await response.arrayBuffer()));
    });
  };
  return {
    name: 'aflr-local-ai-gateway',
    configureServer: (server) => { void mount(server); },
    configurePreviewServer: (server) => { void mount(server); },
  };
}

/**
 * Preview only: sends the same response headers as production (netlify.toml), so `npm run
 * preview` and the end-to-end tests run under the real Content-Security-Policy and
 * cross-origin isolation. A policy that breaks a feature then fails the tests, not users.
 */
function netlifyHeadersInPreview(): Plugin {
  return {
    name: 'aflr-netlify-headers-preview',
    async configurePreviewServer(server) {
      const { readNetlifyHeaders, headersFor } = await import('./scripts/lib/netlify-headers.mjs');
      const rules = readNetlifyHeaders();
      server.middlewares.use((req, res, next) => {
        const path = new URL(req.url ?? '/', 'http://localhost').pathname;
        // Netlify serves the SPA fallback for unknown paths; its headers are those of the path asked for.
        for (const [k, v] of Object.entries(headersFor(path, rules))) {
          // HSTS and upgrade-insecure-requests are meaningless (and harmful) on http://localhost.
          if (k === 'Strict-Transport-Security') continue;
          res.setHeader(k, k === 'Content-Security-Policy' ? String(v).replace(/;\s*upgrade-insecure-requests/, '') : String(v));
        }
        next();
      });
    },
  };
}

/**
 * onnxruntime-web references its 27 MB WebAssembly binary via import.meta.url, so Vite would emit
 * it into /assets. The app never loads that copy: the local-AI worker points ONNX Runtime at the
 * verified, self-hosted files in /ort (see scripts/copy-runtime-assets.mjs). Drop the duplicate.
 */
function dropBundledOrtWasm(): Plugin {
  return {
    name: 'aflr-drop-bundled-ort-wasm',
    apply: 'build',
    generateBundle(_opts, bundle) {
      for (const name of Object.keys(bundle)) if (/(^|\/)ort-wasm[^/]*\.wasm$/.test(name)) delete bundle[name];
    },
  };
}

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  plugins: [
    react(),
    tailwindcss(),
    localAiGateway(),
    netlifyHeadersInPreview(),
    dropBundledOrtWasm(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      // Everything needed offline is matched by workbox.globPatterns below (no duplicates).
      includeManifestIcons: false,
      manifest: {
        id: '/',
        name: 'AFLR RPm — The RPm Journey',
        short_name: 'AFLR RPm',
        description: 'Your journey to becoming a Registered Psychometrician. Local-first review with HIMMEL, your AI Psychology Study Companion.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        display_override: ['window-controls-overlay', 'standalone'],
        // 'any' rather than 'portrait-primary': the app must work on iPad and Windows, where
        // landscape is the normal way to hold or use the device (tablet landscape is tested).
        orientation: 'any',
        // Matches the top of the launch screen, so the system splash flows into it.
        background_color: '#24186B',
        theme_color: '#071B49',
        categories: ['education', 'productivity'],
        lang: 'en-PH',
        // Official AFLR RPm app icon (public/assets/aflr-app-icon-master.png, resized by
        // scripts/generate-icons.mjs). Maskable variants keep the artwork inside the safe zone.
        icons: [
          ...[72, 96, 128, 144, 152, 167, 180, 192, 384, 512].map((s) => ({ src: `/icons/icon-${s}.png`, sizes: `${s}x${s}`, type: 'image/png', purpose: 'any' })),
          { src: '/icons/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'Start an exam', url: '/exams', icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }] },
          { name: 'Ask HIMMEL', url: '/himmel', icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }] },
        ],
      },
      workbox: {
        // App shell + study content are precached so the core app works offline.
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,webp,ico,woff2}', 'data/*.json'],
        globIgnores: [
          // The 2 MB master artwork, and icons only the OS reads when installing (not needed offline).
          'assets/aflr-app-icon-master.png', 'icons/icon-maskable-*.png', 'icons/icon-{72,128,152,167,180}.png', 'apple-touch-icon.png',
          'ort/**', 'tesseract/**', 'pdfjs/**', '**/*.map', '**/*-ext-*.woff2', '**/*-cyrillic*.woff2', '**/*-greek*.woff2', '**/*-vietnamese*.woff2'],
        // Content files are requested as /data/x.json?v=<version>; match them to the precache.
        ignoreURLParametersMatching: [/^v$/, /^utm_/, /^fbclid$/],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/\.netlify\//],
        cleanupOutdatedCaches: true,
        clientsClaim: false,
        skipWaiting: false,
        runtimeCaching: [
          {
            // HIMMEL's 3D model is not precached (it is downloaded only when allowed, never
            // automatically on mobile data); once downloaded it is kept for offline use.
            urlPattern: ({ url }) => url.pathname.startsWith('/kyle/model/') && url.pathname.endsWith('.glb'),
            handler: 'CacheFirst',
            options: { cacheName: 'aflr-kyle-model', expiration: { maxEntries: 4 }, cacheableResponse: { statuses: [200] } },
          },
          {
            urlPattern: ({ url }) => url.pathname === '/kyle/model/manifest.json',
            handler: 'NetworkFirst',
            options: { cacheName: 'aflr-kyle-model-manifest', networkTimeoutSeconds: 4, cacheableResponse: { statuses: [200] } },
          },
          {
            // Large on-demand engines (local AI runtime, OCR, PDF support data) cached on first use.
            urlPattern: ({ url }) => url.pathname.startsWith('/ort/') || url.pathname.startsWith('/tesseract/') || url.pathname.startsWith('/pdfjs/'),
            handler: 'CacheFirst',
            options: { cacheName: 'aflr-engines', expiration: { maxEntries: 400 }, cacheableResponse: { statuses: [200] } },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2500,
    sourcemap: false,
  },
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['@huggingface/transformers'] },
  // Cross-origin isolation enables multi-threaded WebAssembly for the offline AI model.
  // Production sends the same headers from netlify.toml.
  server: { port: 5173, headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' } },
  preview: { port: 4173 },
});

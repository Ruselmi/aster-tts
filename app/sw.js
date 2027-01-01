'use strict';

/* Aster TTS service worker — 3 mesin.
   Shell aplikasi + runtime Arbo (vendor/arbo: JS/G2P/WASM) cache-first,
   supaya Arbo benar-benar offline setelah model .pdn terunduh.
   Model disimpan terpisah dan tidak disentuh di sini:
   - Arbo .pdn di IndexedDB (ArboTTS_Cache_v6, dikelola runtime vendor)
   - Tutur Nina/Omar + Supertonic 3 Plus di Cache Storage 'aster-tts-model-v1' (dikelola app.js)
   Runtime ONNX dari CDN juga di-cache saat pertama dipakai. */

const SHELL_CACHE = 'aster-tts-shell-v4';
const MODEL_CACHE = 'aster-tts-model-v1';
const SHELL_FILES = [
  './',
  './index.html',
  './app.js',
  './manifest.webmanifest',
  './icon.svg',
  './vendor/arbo/arbo_runtime.js',
  './vendor/arbo/g2p/arbo_g2p.mjs',
  './vendor/arbo/g2p/arbo_g2p_data.json',
  './vendor/arbo/g2p/tokenizer.json',
  './vendor/arbo/wasm/arbo_wasm_loader.mjs',
  './vendor/arbo/wasm/arbo_wasm_simd128.wasm',
  './vendor/arbo/wasm/arbo_wasm_relaxed.wasm',
  './vendor/arbo/LICENSE',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_FILES))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((k) => k !== SHELL_CACHE && k !== MODEL_CACHE)
          .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return; // POST /api/edge-tts: teruskan

  const url = new URL(req.url);

  // Endpoint cadangan online tidak pernah di-cache.
  if (url.origin === self.location.origin && url.pathname.includes('/api/')) return;

  const isShell = url.origin === self.location.origin;
  const isOrtRuntime =
    url.hostname === 'cdn.jsdelivr.net' &&
    url.pathname.includes('/onnxruntime-web@1.23.2/');

  // Berkas model (Hugging Face) dikelola app.js/runtime Arbo; lewati.
  if (!isShell && !isOrtRuntime) return;

  event.respondWith(
    caches.open(SHELL_CACHE).then(async (cache) => {
      const cached = await cache.match(req, { ignoreSearch: isShell });
      if (cached) {
        if (isShell) {
          fetch(req).then((res) => {
            if (res && res.ok) cache.put(req, res.clone());
          }).catch(() => { /* offline: pakai cache saja */ });
        }
        return cached;
      }
      try {
        const res = await fetch(req);
        if (res && (res.ok || res.type === 'opaque')) {
          cache.put(req, res.clone());
        }
        return res;
      } catch (err) {
        if (req.mode === 'navigate') {
          const fallback = await cache.match('./index.html');
          if (fallback) return fallback;
        }
        throw err;
      }
    })
  );
});

/*
 * Service worker de LinguaCap (application installable sur Android et iPhone).
 *
 * - Pages : toujours demandées au réseau (jamais une version périmée de l'application) ; hors connexion, page
 *   « Vous êtes hors connexion ».
 * - Fichiers de /assets/ (nom haché, contenu immuable) : gardés après le premier chargement, servis depuis le cache,
 *   ce qui accélère l'ouverture de l'appli. Les plus anciens sont retirés au-delà de MAX_ASSETS.
 * - API, médias signés, Supabase, YouTube et tout autre domaine : jamais interceptés ni gardés.
 */
const VERSION = 'v2';
const SHELL = `linguacap-shell-${VERSION}`;
const ASSETS = `linguacap-assets-${VERSION}`;
const OFFLINE = '/offline.html';
const MAX_ASSETS = 160;

/**
 * Page hors connexion gardée sous forme de copie : l'hébergeur redirige /offline.html vers /offline, et une réponse
 * redirigée ne peut pas répondre à une navigation (Chrome afficherait une erreur au lieu de la page).
 */
async function keepOfflinePage(cache) {
  const response = await fetch(OFFLINE, { cache: 'reload' });
  if (!response.ok) throw new Error(`Page hors connexion indisponible (${response.status}).`);
  const body = await response.blob();
  await cache.put(OFFLINE, new Response(body, { headers: { 'content-type': response.headers.get('content-type') ?? 'text/html; charset=utf-8' } }));
}

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL)
    .then((cache) => Promise.all([keepOfflinePage(cache), cache.addAll(['/icons/icon-192.png', '/favicon.svg'])]))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((key) => key.startsWith('linguacap-') && key !== SHELL && key !== ASSETS)
      .map((key) => caches.delete(key))))
    .then(() => self.clients.claim()));
});

/** Retire les fichiers les plus anciens (ordre d'insertion) au-delà de la limite. */
async function trim(cache) {
  const keys = await cache.keys();
  for (const request of keys.slice(0, Math.max(0, keys.length - MAX_ASSETS))) await cache.delete(request);
}

async function asset(request) {
  const cache = await caches.open(ASSETS);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  const type = response.headers.get('content-type') ?? '';
  // Une adresse /assets/ inconnue reçoit la page de l'application : elle n'est jamais gardée.
  if (response.ok && response.type === 'basic' && !type.includes('text/html')) {
    await cache.put(request, response.clone());
    void trim(cache);
  }
  return response;
}

async function page(request) {
  try {
    return await fetch(request);
  } catch {
    const offline = await caches.match(OFFLINE);
    return offline ?? new Response('Hors connexion', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') { event.respondWith(page(request)); return; }
  if (url.pathname.startsWith('/assets/')) event.respondWith(asset(request));
});

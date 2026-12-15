/*
 * Service worker de LinguaCap (application installable sur Android et iPhone).
 *
 * - Pages : toujours demandées au réseau (jamais une version périmée de l'application) ; hors connexion, page
 *   « Vous êtes hors connexion ».
 * - Fichiers de /assets/ (nom haché, contenu immuable) : gardés après le premier chargement, servis depuis le cache,
 *   ce qui accélère l'ouverture de l'appli. Les plus anciens sont retirés au-delà de MAX_ASSETS.
 * - API, médias signés, Supabase, YouTube et tout autre domaine : jamais interceptés ni gardés.
 * - Notifications push (EVO-063) : contenu chiffré par Suivi `{ title, body, link, tag }`, affiché par le système ; un
 *   clic ouvre le lien (toujours sous /espace) dans la fenêtre de l'application, ou dans une nouvelle.
 */
const VERSION = 'v4';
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

/** Lien d'une notification : une page de l'espace seulement, sinon la liste des notifications. */
function notificationLink(value) {
  return typeof value === 'string' && /^\/espace(\/[A-Za-z0-9._?=&#/-]*)?$/.test(value) ? value : '/espace/notifications';
}

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === 'string' && data.title ? data.title : 'LinguaCap';
  const tag = typeof data.tag === 'string' && data.tag ? data.tag : undefined;
  event.waitUntil(self.registration.showNotification(title, {
    body: typeof data.body === 'string' ? data.body : '',
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    lang: 'fr',
    tag,
    renotify: Boolean(tag),
    data: { link: notificationLink(data.link) },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(notificationLink(event.notification.data?.link), self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = windows.find((client) => new URL(client.url).origin === self.location.origin);
    if (open) {
      try {
        const focused = await open.focus();
        if (await focused.navigate(target)) return;
      } catch {
        // Fenêtre non contrôlée par ce service worker : une nouvelle fenêtre prend le relais.
      }
    }
    await self.clients.openWindow(target);
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') { event.respondWith(page(request)); return; }
  if (url.pathname.startsWith('/assets/')) event.respondWith(asset(request));
});

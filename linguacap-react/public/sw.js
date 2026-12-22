/*
 * Service worker de LinguaKarl (application installable sur Android et iPhone).
 *
 * - Pages : toujours demandées au réseau (jamais une version périmée de l'application). La dernière page de
 *   l'application reçue est gardée (APP_SHELL) : hors connexion (EVO-067), l'application se rouvre avec elle et affiche
 *   les données gardées sur l'appareil ; à défaut, page « Vous êtes hors connexion ».
 * - Fichiers de /assets/ (nom haché, contenu immuable) : gardés après le premier chargement, servis depuis le cache,
 *   ce qui accélère l'ouverture de l'appli. Les plus anciens sont retirés au-delà de MAX_ASSETS. Une fois l'espace
 *   ouvert, l'application demande d'en garder tous les fichiers (message `warm`, liste publiée par le build) pour que
 *   chaque écran s'ouvre hors connexion ; jamais en mode économie de données ni sur une connexion lente.
 * - API, médias signés, Supabase, YouTube et tout autre domaine : jamais interceptés ni gardés.
 * - Notifications push (EVO-063, EVO-078) : contenu chiffré par Suivi `{ title, body, link, tag }`, affiché par le système
 *   avec le son et la vibration du téléphone, sauf quand LinguaKarl est au premier plan (l'écran se tient déjà à jour) ;
 *   un clic ouvre le lien (toujours sous /espace) dans la fenêtre de l'application, ou dans une nouvelle.
 */
const VERSION = 'v5';
const SHELL = `linguacap-shell-${VERSION}`;
const ASSETS = `linguacap-assets-${VERSION}`;
const OFFLINE = '/offline.html';
const MAX_ASSETS = 400;
/** Copie de la dernière page de l'application reçue (clé interne du cache, jamais une adresse du site). */
const APP_SHELL = '/__linguacap-app-shell';
/** Liste des fichiers du build (plugin `linguacap-asset-list` de vite.config.ts). */
const ASSET_LIST = '/asset-list.json';

/**
 * Ancien domaine du site, anciennement LinguaCap (jusqu'au 21/12/2026) : le site a déménagé sur linguakarl.emichfer.org et l'ancien domaine
 * redirige ses pages. Cette version du service worker, servie sur place à l'ancien domaine, s'y retire : onglets ouverts
 * renvoyés à la même adresse du nouveau domaine, abonnement aux notifications résilié (à réactiver sur le nouveau
 * domaine, sans doublon), caches vidés, enregistrement retiré.
 */
const NEW_ORIGIN = 'https://linguakarl.emichfer.org';
const LEGACY_HOST = self.location.hostname === 'linguacap.emichfer.org';

async function retireFromLegacyHost() {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  await Promise.all(windows.map((client) => {
    const url = new URL(client.url);
    return client.navigate(`${NEW_ORIGIN}${url.pathname}${url.search}`).catch(() => undefined);
  }));
  const subscription = await self.registration.pushManager.getSubscription().catch(() => null);
  if (subscription) await subscription.unsubscribe().catch(() => false);
  await Promise.all((await caches.keys()).map((key) => caches.delete(key)));
  await self.registration.unregister();
}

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
  if (LEGACY_HOST) { event.waitUntil(self.skipWaiting()); return; }
  event.waitUntil(caches.open(SHELL)
    .then((cache) => Promise.all([keepOfflinePage(cache), cache.addAll(['/icons/icon-192.png', '/favicon.svg'])]))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  if (LEGACY_HOST) { event.waitUntil(retireFromLegacyHost()); return; }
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

/**
 * Page de l'application (et non une page statique, une page publique prérendue, une redirection ou une erreur) : gardée
 * pour l'ouverture hors connexion. Une page prérendue (EVO-107) porte le contenu de la vitrine ou d'une fiche : ce n'est
 * pas la coquille de l'espace.
 */
async function keepAppShell(response) {
  const type = response.headers.get('content-type') ?? '';
  if (!response.ok || response.redirected || response.type !== 'basic' || !type.includes('text/html')) return;
  const body = await response.clone().text();
  if (!body.includes('id="root"') || body.includes('data-prerendered=')) return;
  const cache = await caches.open(SHELL);
  await cache.put(APP_SHELL, new Response(body, { headers: { 'content-type': type } }));
}

async function page(event) {
  try {
    const response = await fetch(event.request);
    event.waitUntil(keepAppShell(response).catch(() => undefined));
    return response;
  } catch {
    const cache = await caches.open(SHELL);
    const shell = await cache.match(APP_SHELL);
    if (shell) return shell;
    const offline = await cache.match(OFFLINE);
    return offline ?? new Response('Hors connexion', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
}

/**
 * Garde tous les fichiers du build en cours (écrans ouverts hors connexion même jamais visités) et retire ceux des
 * versions précédentes, qui ne sont plus publiés.
 */
async function warm() {
  const response = await fetch(ASSET_LIST, { cache: 'no-store' });
  if (!response.ok) return;
  const list = await response.json();
  if (!Array.isArray(list)) return;
  const files = list.filter((path) => typeof path === 'string' && /^\/assets\/[\w.-]+$/.test(path));
  if (files.length === 0) return;
  const cache = await caches.open(ASSETS);
  const kept = new Set((await cache.keys()).map((request) => new URL(request.url).pathname));
  for (const path of files) {
    if (kept.has(path)) continue;
    try {
      const file = await fetch(path);
      const type = file.headers.get('content-type') ?? '';
      if (file.ok && !type.includes('text/html')) await cache.put(path, file);
    } catch {
      return; // Réseau perdu : la suite au prochain message.
    }
  }
  const current = new Set(files);
  for (const request of await cache.keys()) {
    if (!current.has(new URL(request.url).pathname)) await cache.delete(request);
  }
}

let warming = null;
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'warm' || event.origin !== self.location.origin) return;
  warming ??= warm().catch(() => undefined).finally(() => { warming = null; });
  event.waitUntil(warming);
});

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
  const title = typeof data.title === 'string' && data.title ? data.title : 'LinguaKarl';
  const tag = typeof data.tag === 'string' && data.tag ? data.tag : undefined;
  event.waitUntil((async () => {
    // LinguaKarl au premier plan (EVO-078) : l'écran se met déjà à jour en temps réel, pas de doublon du système.
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (windows.some((client) => client.focused && client.visibilityState === 'visible')) return;
    await self.registration.showNotification(title, {
      body: typeof data.body === 'string' ? data.body : '',
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      lang: 'fr',
      tag,
      // EVO-135 : un envoi de la même rafale remplace la notification sans sonner de nouveau (renotify: false).
      renotify: Boolean(tag) && data.renotify !== false,
      silent: false,
      vibrate: [120, 60, 120],
      timestamp: Date.now(),
      data: { link: notificationLink(data.link) },
    });
  })());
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
  if (LEGACY_HOST) return;
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') { event.respondWith(page(event)); return; }
  if (url.pathname.startsWith('/assets/')) event.respondWith(asset(request));
});

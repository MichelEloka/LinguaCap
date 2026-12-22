import { expect, test } from '@playwright/test';
import worker, { androidPackage, hashedAssetCache, servedOnLegacyHost, siteOrigin, keepWarm, upstreamTimeoutMs, vitrinePath } from '../../workers/web-proxy/src/index';
import { pageFile } from '../prerender';

const site = 'https://app.example.test';
const assets = { fetch: async () => new Response('asset') };

test('le proxy distingue le site, une route inconnue et une API non configurée', async () => {
  const page = await worker.fetch(new Request(`${site}/eleve`), { ASSETS: assets });
  expect(await page.text()).toBe('asset');

  const unknown = await worker.fetch(new Request(`${site}/api/v2/health`), { ASSETS: assets });
  expect(unknown.status).toBe(404);

  const missing = await worker.fetch(new Request(`${site}/api/v1/health`), { ASSETS: assets });
  expect(missing.status).toBe(503);
  expect(await missing.json()).toMatchObject({ code: 'API_UNCONFIGURED' });
});

test('la vitrine est servie à tout navigateur, téléphone et tablette compris (EVO-084)', async () => {
  const android = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
  const ipad = 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
  const desktop = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const requests: Record<string, string>[] = [{ 'user-agent': android }, { 'user-agent': ipad }, { 'user-agent': desktop }, { 'user-agent': desktop, 'sec-ch-ua-mobile': '?1' }];
  for (const headers of requests) {
    const response = await worker.fetch(new Request(`${site}/`, { headers }), { ASSETS: assets });
    expect(response.status, headers['user-agent']).toBe(200);
    expect(await response.text()).toBe('asset');
  }
  // L'application installée se reconnaît dans la page elle-même et y mène à la connexion.
});

test('vitrine prérendue servie à l’adresse « / », une seule adresse pour l’accueil (EVO-107)', async () => {
  // Le fichier écrit par la construction est celui que le Worker demande (Cloudflare sert /accueil depuis accueil.html).
  expect(`${vitrinePath}.html`).toBe(`/${pageFile('/')}`);
  const asked: string[] = [];
  const files = {
    fetch: async (request: Request) => {
      const url = new URL(request.url);
      asked.push(`${url.pathname}${url.search}`);
      return new Response('vitrine', { headers: { 'content-type': 'text/html' } });
    },
  };
  const home = await worker.fetch(new Request(`${site}/?utm_source=x`), { ASSETS: files });
  expect(home.status).toBe(200);
  expect(await home.text()).toBe('vitrine');
  expect(asked).toEqual(['/accueil?utm_source=x']);
  // Les autres adresses sont demandées telles quelles : pages prérendues (apprendre.html…) ou coquille de l'application.
  asked.length = 0;
  for (const path of ['/apprendre', '/apprendre/genre-des-noms', '/espace', '/allemand-debutant']) await worker.fetch(new Request(`${site}${path}`), { ASSETS: files });
  expect(asked).toEqual(['/apprendre', '/apprendre/genre-des-noms', '/espace', '/allemand-debutant']);
  // Le fichier de la vitrine demandé directement renvoie à « / » (aucun contenu en double pour les moteurs).
  for (const path of ['/accueil', '/accueil.html', '/accueil?x=1']) {
    const response = await worker.fetch(new Request(`${site}${path}`), { ASSETS: files });
    expect(response.status, path).toBe(301);
    expect(response.headers.get('location'), path).toBe(`${site}/${path.includes('?') ? '?x=1' : ''}`);
  }
});

test('ancien domaine linguacap.emichfer.org : pages redirigées vers LinguaKlar, API, service worker et fichiers techniques servis sur place', async () => {
  for (const url of ['https://linguacap.emichfer.org/', 'https://linguacap.emichfer.org/espace?onglet=historique', 'https://linguacap.emichfer.org/apprendre/genre-des-noms', 'https://linguacap.emichfer.org/activer-compte']) {
    const response = await worker.fetch(new Request(url), { ASSETS: assets });
    const target = new URL(url);
    expect(response.status, url).toBe(301);
    expect(response.headers.get('location'), url).toBe(`https://linguaklar.emichfer.org${target.pathname}${target.search}`);
  }
  for (const path of ['/sw.js', '/asset-list.json', '/offline.html', '/manifest.webmanifest', '/assets/index-abc.js', '/.well-known/assetlinks.json']) {
    expect(servedOnLegacyHost(path), path).toBe(true);
    const response = await worker.fetch(new Request(`https://linguacap.emichfer.org${path}`), { ASSETS: assets, ANDROID_CERT_FINGERPRINTS: 'AA:BB' });
    expect(response.status, path).not.toBe(301);
  }
  expect(servedOnLegacyHost('/api/v1/health')).toBe(true);
  expect(servedOnLegacyHost('/connexion')).toBe(false);
});

test('domaine racine redirigé vers LinguaKlar sauf ads.txt, servi sur place en texte, jamais remplacé par la page (EVO-085)', async () => {
  for (const url of ['https://emichfer.org/', 'https://emichfer.org/espace?x=1', 'https://www.emichfer.org/conditions']) {
    const response = await worker.fetch(new Request(url), { ASSETS: assets });
    const target = new URL(url);
    expect(response.status, url).toBe(301);
    expect(response.headers.get('location')).toBe(`${siteOrigin}${target.pathname}${target.search}`);
  }
  expect(siteOrigin).toBe('https://linguaklar.emichfer.org');
  // En http, d'abord le passage en https sur le même domaine.
  const plain = await worker.fetch(new Request('http://emichfer.org/ads.txt'), { ASSETS: assets });
  expect(plain.status).toBe(301);
  expect(plain.headers.get('location')).toBe('https://emichfer.org/ads.txt');
  for (const host of ['emichfer.org', 'www.emichfer.org']) {
    const sellers = { fetch: async () => new Response('google.com, pub-0000000000000000, DIRECT, f08c47fec0942fa0') };
    const direct = await worker.fetch(new Request(`https://${host}/ads.txt`), { ASSETS: sellers });
    expect(direct.status, host).toBe(200);
    expect(direct.headers.get('content-type')).toBe('text/plain; charset=utf-8');
  }

  // Sans fichier publié, l'application monopage répondrait par sa page : 404 en texte à la place.
  const spa = { fetch: async () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }) };
  const missing = await worker.fetch(new Request(`${site}/ads.txt`), { ASSETS: spa });
  expect(missing.status).toBe(404);
  expect(missing.headers.get('content-type')).toContain('text/plain');
  const line = 'google.com, pub-0000000000000000, DIRECT, f08c47fec0942fa0';
  const published = { fetch: async () => new Response(line, { headers: { 'content-type': 'application/octet-stream' } }) };
  const file = await worker.fetch(new Request(`${site}/ads.txt`), { ASSETS: published });
  expect(file.status).toBe(200);
  expect(file.headers.get('content-type')).toBe('text/plain; charset=utf-8');
  expect(await file.text()).toBe(line);
});

test('les fichiers hachés du site sont gardés un an, la page et une adresse inconnue jamais', async () => {
  const files = {
    fetch: async (request: Request) => {
      const path = new URL(request.url).pathname;
      if (path === '/assets/index-CnCzNUiv.js') {
        return new Response('code', { headers: { 'content-type': 'text/javascript', 'cache-control': 'public, max-age=0, must-revalidate' } });
      }
      // Application monopage : toute autre adresse reçoit la page.
      return new Response('<!doctype html>', { headers: { 'content-type': 'text/html', 'cache-control': 'public, max-age=0, must-revalidate' } });
    },
  };
  const script = await worker.fetch(new Request(`${site}/assets/index-CnCzNUiv.js`), { ASSETS: files });
  expect(script.headers.get('cache-control')).toBe(hashedAssetCache);
  expect(await script.text()).toBe('code');
  expect(script.headers.get('x-content-type-options')).toBe('nosniff');

  for (const path of ['/', '/espace', '/assets/ancien-AbCdEfGh.js']) {
    const response = await worker.fetch(new Request(`${site}${path}`), { ASSETS: files });
    expect(response.headers.get('cache-control'), path).toBe('public, max-age=0, must-revalidate');
  }
});

test('le proxy contrôle les en-têtes internes et désactive le cache de l’API', async () => {
  const originalFetch = globalThis.fetch;
  const requests: { url: string; headers: Headers; redirect?: RequestRedirect }[] = [];
  globalThis.fetch = async (url, init) => {
    requests.push({ url: String(url), headers: new Headers(init?.headers), redirect: init?.redirect });
    return Response.json({ status: 'ok' }, { headers: { 'set-cookie': 'upstream=private', 'cache-control': 'public',
      'content-disposition': 'attachment; filename="linguaklar-mes-donnees-2026-12-09.json"', 'x-internal': 'secret' } });
  };
  try {
    const response = await worker.fetch(new Request(`${site}/api/v1/health?detail=1`, {
      headers: { 'x-linguacap-origin': 'valeur-client', 'x-serverless-authorization': 'valeur-client', authorization: 'Bearer exemple' },
    }), { ASSETS: assets, API_UPSTREAM: 'https://api.example.test', API_ORIGIN_SECRET: 'exemple-normalise' });
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe('https://api.example.test/api/v1/health?detail=1');
    expect(requests[0].redirect).toBe('manual');
    expect(requests[0].headers.get('x-linguacap-origin')).toBe('exemple-normalise');
    expect(requests[0].headers.get('x-serverless-authorization')).toBeNull();
    expect(requests[0].headers.get('authorization')).toBe('Bearer exemple');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('set-cookie')).toBeNull();
    // L'export des données se télécharge sous son nom ; aucun autre en-tête du service n'est renvoyé.
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="linguaklar-mes-donnees-2026-12-09.json"');
    expect(response.headers.get('x-internal')).toBeNull();
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('le réveil périodique interroge la santé de la passerelle avec le secret de liaison, rien sans configuration', async () => {
  const originalFetch = globalThis.fetch;
  const requests: { url: string; headers: Headers; method?: string }[] = [];
  globalThis.fetch = async (url, init) => {
    requests.push({ url: String(url), headers: new Headers(init?.headers), method: init?.method });
    return Response.json({ status: 'ok' });
  };
  try {
    expect(await keepWarm({ ASSETS: assets })).toBe(0);
    expect(requests).toHaveLength(0);

    const status = await keepWarm({ ASSETS: assets, API_UPSTREAM: 'https://api.example.test/autre?x=1', API_ORIGIN_SECRET: 'exemple-normalise' });
    expect(status).toBe(200);
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe('https://api.example.test/api/v1/health');
    expect(requests[0].method ?? 'GET').toBe('GET');
    expect(requests[0].headers.get('x-linguacap-origin')).toBe('exemple-normalise');
    expect(requests[0].headers.get('authorization')).toBeNull();
  } finally {
    globalThis.fetch = originalFetch;
  }
  // Une action lourde (planning entier) ou un service qui démarre ne doit pas être coupée avant la passerelle (25 s).
  expect(upstreamTimeoutMs).toBeGreaterThanOrEqual(30000);
});

test('le proxy impose HTTPS et ajoute les en-têtes de sécurité au site comme à l’API', async () => {
  const insecure = await worker.fetch(new Request('http://app.example.test/espace?x=1'), { ASSETS: assets });
  expect(insecure.status).toBe(301);
  expect(insecure.headers.get('location')).toBe('https://app.example.test/espace?x=1');

  for (const path of ['/espace', '/api/v1/health']) {
    const response = await worker.fetch(new Request(`${site}${path}`), { ASSETS: assets });
    expect(response.headers.get('strict-transport-security')).toBe('max-age=31536000');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
    expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    // Seuls le lecteur YouTube sans cookie (Ciné-club), le contrôle anti-robot Turnstile (inscription publique) et les
    // annonces Google AdSense (EVO-085) peuvent être intégrés ; aucune autre origine de cadre, jamais youtube.com.
    const policy = response.headers.get('content-security-policy') ?? '';
    const frames = /frame-src ([^;]+)/.exec(policy)?.[1].trim().split(/\s+/);
    expect(frames).toEqual(['https://www.youtube-nocookie.com', 'https://challenges.cloudflare.com', 'https://*.googlesyndication.com',
      'https://*.doubleclick.net', 'https://*.google.com', 'https://*.adtrafficquality.google']);
    expect(policy).not.toMatch(/youtube\.com(?!-)|default-src|script-src/);
    expect(response.headers.get('permissions-policy')).toContain('microphone=(self)');
  }
});

test('appli Android : lien du site (assetlinks) absent sans empreinte, puis servi avec les seules empreintes valides', async () => {
  const none = await worker.fetch(new Request(`${site}/.well-known/assetlinks.json`), { ASSETS: assets });
  expect(none.status).toBe(404);
  expect(await none.json()).toMatchObject({ code: 'ASSET_LINKS_UNCONFIGURED' });

  const print = Array.from({ length: 32 }, (_, index) => index.toString(16).padStart(2, '0')).join(':');
  const response = await worker.fetch(new Request(`${site}/.well-known/assetlinks.json`), {
    ASSETS: assets, ANDROID_CERT_FINGERPRINTS: ` ${print} , pas-une-empreinte, ${print.toUpperCase()}`,
  });
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toContain('application/json');
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  expect(await response.json()).toEqual([{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: { namespace: 'android_app', package_name: androidPackage, sha256_cert_fingerprints: [print.toUpperCase()] },
  }]);
});

test('application installable : service worker toujours revalidé, manifeste servi avec son type', async () => {
  const files = {
    fetch: async (request: Request) => {
      const path = new URL(request.url).pathname;
      if (path === '/sw.js') return new Response('self.addEventListener', { headers: { 'content-type': 'text/javascript', 'cache-control': 'public, max-age=14400' } });
      if (path === '/manifest.webmanifest') return new Response('{}', { headers: { 'content-type': 'application/octet-stream' } });
      return new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } });
    },
  };
  const script = await worker.fetch(new Request(`${site}/sw.js`), { ASSETS: files });
  expect(script.headers.get('cache-control')).toBe('no-cache');
  expect(await script.text()).toBe('self.addEventListener');
  const manifest = await worker.fetch(new Request(`${site}/manifest.webmanifest`), { ASSETS: files });
  expect(manifest.headers.get('content-type')).toBe('application/manifest+json; charset=utf-8');
  expect(manifest.headers.get('cache-control')).toBe('no-cache');
});

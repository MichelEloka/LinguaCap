interface Environment {
  ASSETS: { fetch(request: Request): Promise<Response> };
  API_UPSTREAM?: string;
  API_ORIGIN_SECRET?: string;
  /** Empreintes SHA-256 supplémentaires des certificats de l'appli Android, séparées par des virgules. */
  ANDROID_CERT_FINGERPRINTS?: string;
}

const forwardedHeaders = ['accept', 'authorization', 'content-type', 'idempotency-key'] as const;
// content-disposition : export des données personnelles, téléchargé comme un fichier (vague 3, EVO-049).
const returnedHeaders = ['content-disposition', 'content-type', 'retry-after', 'x-request-id'] as const;

// En-têtes de sécurité de toutes les réponses : HTTPS imposé, type de contenu respecté, pas d'intégration dans un
// cadre tiers. La politique de contenu reste minimale pour ne pas gêner Supabase, les médias signés ni le micro ; seuls
// le lecteur YouTube sans cookie (Ciné-club, chargé après l'accord de l'élève), le contrôle anti-robot Turnstile de
// Cloudflare (inscription publique, vague 3) et les annonces Google AdSense avec leur message de consentement (EVO-085,
// comptes qui voient les publicités) peuvent être intégrés dans un cadre.
const adFrames = ['https://*.googlesyndication.com', 'https://*.doubleclick.net', 'https://*.google.com', 'https://*.adtrafficquality.google'];
const securityHeaders: Record<string, string> = {
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  'content-security-policy': `frame-ancestors 'none'; frame-src https://www.youtube-nocookie.com https://challenges.cloudflare.com ${adFrames.join(' ')}; object-src 'none'; base-uri 'self'`,
  'permissions-policy': 'camera=(), geolocation=(), payment=(), microphone=(self)',
};

function secured(response: Response): Response {
  const result = new Response(response.body, response);
  for (const [name, value] of Object.entries(securityHeaders)) result.headers.set(name, value);
  return result;
}

function errorResponse(status: number, code: string, message: string): Response {
  return Response.json({ code, message }, { status, headers: { 'cache-control': 'no-store' } });
}

/**
 * Attente de la passerelle : assez longue pour un service qui démarre ou une écriture lourde (un planning entier), pour
 * qu'une action réussie ne soit jamais annoncée « inaccessible » parce que la réponse a tardé.
 */
export const upstreamTimeoutMs = 30000;

/** Adresse de la passerelle, ou null si l'environnement n'est pas configuré. */
function upstream(env: Environment): URL | null {
  try {
    if (!env.API_UPSTREAM || !env.API_ORIGIN_SECRET) return null;
    const target = new URL(env.API_UPSTREAM);
    return target.protocol === 'https:' && !target.username && !target.password ? target : null;
  } catch {
    return null;
  }
}

/**
 * Réveil périodique (déclencheur cron du Worker, toutes les 5 minutes) : la sonde de santé de la passerelle interroge
 * chaque service, ce qui garde les instances Cloud Run chaudes et épargne aux élèves l'attente d'un démarrage à froid.
 */
export async function keepWarm(env: Environment): Promise<number> {
  const target = upstream(env);
  if (!target || !env.API_ORIGIN_SECRET) return 0;
  target.pathname = '/api/v1/health';
  target.search = '';
  try {
    const response = await fetch(target, {
      headers: { 'x-linguacap-origin': env.API_ORIGIN_SECRET, accept: 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(upstreamTimeoutMs),
    });
    return response.status;
  } catch {
    return 0;
  }
}

/**
 * Domaine racine (EVO-085) : Google AdSense examine `emichfer.org` et y lit `ads.txt`, servi tel quel sur place (sans
 * redirection, que tout robot lit sans détour). Toute autre adresse du domaine racine est redirigée vers la même adresse
 * de LinguaKlar.
 */
export const rootHosts: ReadonlySet<string> = new Set(['emichfer.org', 'www.emichfer.org']);
export const siteOrigin = 'https://linguaklar.emichfer.org';

/**
 * Ancien domaine du site, anciennement LinguaCap (jusqu'au 21/12/2026) : ses pages redirigent définitivement (301) vers la même adresse de
 * LinguaKlar, ce qui transmet aussi le référencement. Restent servis sur place, sans redirection : l'API (onglets encore
 * ouverts), le service worker et ses fichiers (sa nouvelle version se retire de l'ancien domaine, public/sw.js), les
 * fichiers du build et `/.well-known/` (vérification de l'application Android déjà installée).
 */
export const legacyHosts: ReadonlySet<string> = new Set(['linguacap.emichfer.org']);
export function servedOnLegacyHost(pathname: string): boolean {
  return pathname === '/api' || pathname.startsWith('/api/') || pathname.startsWith('/.well-known/')
    || pathname.startsWith('/assets/') || ['/sw.js', '/asset-list.json', '/offline.html', '/manifest.webmanifest'].includes(pathname);
}

export default {
  async fetch(request: Request, env: Environment): Promise<Response> {
    const incoming = new URL(request.url);
    if (rootHosts.has(incoming.hostname) && incoming.pathname !== '/ads.txt') {
      return Response.redirect(`${siteOrigin}${incoming.pathname}${incoming.search}`, 301);
    }
    if (legacyHosts.has(incoming.hostname) && !servedOnLegacyHost(incoming.pathname)) {
      return Response.redirect(`${siteOrigin}${incoming.pathname}${incoming.search}`, 301);
    }
    // Le site n'est servi qu'en HTTPS : une adresse http est redirigée définitivement.
    if (incoming.protocol === 'http:') {
      incoming.protocol = 'https:';
      return Response.redirect(incoming.toString(), 301);
    }
    return secured(await handle(request, incoming, env));
  },
  async scheduled(_controller: unknown, env: Environment, context: { waitUntil(promise: Promise<unknown>): void }): Promise<void> {
    context.waitUntil(keepWarm(env));
  },
};

/** Cache des fichiers produits par la construction (nom haché) : leur contenu ne change jamais. */
export const hashedAssetCache = 'public, max-age=31536000, immutable';

/**
 * Vitrine prérendue (EVO-107) : la construction l'écrit dans `accueil.html` (linguacap-react/prerender.ts), servi ici à
 * l'adresse `/`. `index.html` reste la coquille de l'application (espaces connectés, adresses inconnues), sans contenu
 * de vitrine et non indexée. Les autres pages publiques sont servies par Cloudflare depuis leur fichier
 * (`/apprendre` → `apprendre.html`, sans redirection).
 */
export const vitrinePath = '/accueil';

/**
 * Fichiers du site. Ceux de /assets/ portent l'empreinte de leur contenu dans leur nom : le navigateur les garde un an
 * sans revalider (une nouvelle version du site change leur nom). La page elle-même reste revalidée à chaque visite, et
 * une adresse /assets/ inconnue (servie par la page de l'application) n'est jamais gardée.
 */
async function siteFile(request: Request, incoming: URL, env: Environment): Promise<Response> {
  const response = await env.ASSETS.fetch(incoming.pathname === '/' ? new Request(new URL(`${vitrinePath}${incoming.search}`, incoming), request) : request);
  const html = (response.headers.get('content-type') ?? '').includes('text/html');
  // Vendeurs autorisés (AdSense, EVO-085) : le fichier publié, jamais la page de l'application à sa place.
  if (incoming.pathname === '/ads.txt' && response.status !== 304) {
    if (response.status !== 200 || html) {
      return new Response('Aucun vendeur publicitaire déclaré.\n', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
    }
    const result = new Response(response.body, response);
    result.headers.set('content-type', 'text/plain; charset=utf-8');
    result.headers.set('cache-control', 'public, max-age=3600');
    return result;
  }
  // Service worker relu à chaque ouverture (une nouvelle version s'installe aussitôt) ; manifeste au bon type.
  if (response.status === 200 && !html && (incoming.pathname === '/sw.js' || incoming.pathname === '/manifest.webmanifest')) {
    const result = new Response(response.body, response);
    result.headers.set('cache-control', 'no-cache');
    if (incoming.pathname === '/manifest.webmanifest') result.headers.set('content-type', 'application/manifest+json; charset=utf-8');
    return result;
  }
  const hashed = incoming.pathname.startsWith('/assets/') && (response.status === 304 || (response.status === 200 && !html));
  if (!hashed) return response;
  const result = new Response(response.body, response);
  result.headers.set('cache-control', hashedAssetCache);
  return result;
}

/** Appli Android du Play Store (Trusted Web Activity) : paquet et empreintes des certificats qui la signent. */
export const androidPackage = 'org.linguacap.app';
/**
 * Empreintes SHA-256 de la clé de signature Google Play (Intégrité de l'application) et de la clé d'envoi : publiques,
 * elles prouvent que l'appli et le site vont ensemble (sans elles, l'appli affiche une barre d'adresse).
 */
export const androidFingerprints: string[] = [];
const fingerprintFormat = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/;

/** Lien entre le site et l'appli Android (Digital Asset Links) ; 404 tant qu'aucune empreinte n'est connue. */
function assetLinks(env: Environment): Response {
  const fingerprints = [...new Set([...androidFingerprints, ...(env.ANDROID_CERT_FINGERPRINTS ?? '').split(',')]
    .map((value) => value.trim().toUpperCase()).filter((value) => fingerprintFormat.test(value)))];
  if (!fingerprints.length) return errorResponse(404, 'ASSET_LINKS_UNCONFIGURED', 'L’appli Android n’est pas encore publiée.');
  return Response.json([{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: { namespace: 'android_app', package_name: androidPackage, sha256_cert_fingerprints: fingerprints },
  }], { headers: { 'cache-control': 'public, max-age=3600' } });
}

async function handle(request: Request, incoming: URL, env: Environment): Promise<Response> {
  if (incoming.pathname === '/.well-known/assetlinks.json') return assetLinks(env);
  // Une seule adresse pour l'accueil : le fichier de la vitrine, demandé directement, renvoie à `/`.
  if (incoming.pathname === vitrinePath || incoming.pathname === `${vitrinePath}.html`) {
    return Response.redirect(`${incoming.origin}/${incoming.search}`, 301);
  }
  // La vitrine reste servie à tout navigateur, téléphone compris (EVO-084) : seule l'application installée, qui ne se
  // reconnaît que dans la page (mode d'affichage, provenance de l'appli Android), mène de « / » à la connexion.
  const isApi = incoming.pathname === '/api' || incoming.pathname.startsWith('/api/');
  if (!isApi) return siteFile(request, incoming, env);
  if (incoming.pathname !== '/api/v1' && !incoming.pathname.startsWith('/api/v1/')) {
    return errorResponse(404, 'API_ROUTE_NOT_FOUND', 'Cette route API est inconnue.');
  }

  const target = upstream(env);
  if (!target || !env.API_ORIGIN_SECRET) {
    return errorResponse(503, 'API_UNCONFIGURED', 'La passerelle API est à configurer pour cet environnement.');
  }

  target.pathname = incoming.pathname;
  target.search = incoming.search;
  const headers = new Headers();
  for (const name of forwardedHeaders) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  headers.set('x-linguacap-origin', env.API_ORIGIN_SECRET);

  try {
    const response = await fetch(target, {
      method: request.method,
      headers,
      body: request.body,
      redirect: 'manual',
      signal: AbortSignal.timeout(upstreamTimeoutMs),
    });
    if (response.status >= 300 && response.status < 400) {
      return errorResponse(502, 'INVALID_UPSTREAM_REDIRECT', 'La passerelle API a renvoyé une redirection inattendue.');
    }

    const responseHeaders = new Headers({ 'cache-control': 'no-store' });
    for (const name of returnedHeaders) {
      const value = response.headers.get(name);
      if (value) responseHeaders.set(name, value);
    }
    return new Response(response.body, { status: response.status, headers: responseHeaders });
  } catch {
    return errorResponse(502, 'API_UNREACHABLE', 'La passerelle API est momentanément inaccessible.');
  }
}

/**
 * Version de l'application (EVO-125), fixée à la construction par vite.config.ts (`__APP_VERSION__`) : date de
 * construction et commit court, « AAAA.MM.JJ-abc1234 » (commit de la CI, GITHUB_SHA, sinon celui du dépôt) ; « dev »
 * pendant le développement, les tests et sans commit connu. Hors de Vite (tests Node), « dev ».
 */
declare const __APP_VERSION__: string | undefined;

export const appVersion: string = typeof __APP_VERSION__ === 'string' && __APP_VERSION__ ? __APP_VERSION__ : 'dev';

/** Version lisible : « 2026.12.22 · 3a1227e » ; toute autre forme telle quelle (« dev »). */
export function versionLabel(version: string = appVersion): string {
  const parts = /^(\d{4}\.\d{2}\.\d{2})-([0-9a-f]{7,12})$/.exec(version);
  return parts ? `${parts[1]} · ${parts[2]}` : version;
}

/** Dernière version ouverte sur cet appareil (navigateur). */
const SEEN_KEY = 'linguacap.app-version';

/**
 * Version annoncée à l'ouverture : la version courante si elle diffère de la dernière ouverte sur cet appareil, null à
 * la toute première visite (rien n'est annoncé) ou sans changement. La version courante est retenue dans tous les cas :
 * l'annonce ne revient pas au rechargement.
 */
export function takeUpdatedVersion(current: string = appVersion): string | null {
  try {
    const seen = localStorage.getItem(SEEN_KEY);
    localStorage.setItem(SEEN_KEY, current);
    return seen !== null && seen !== current ? current : null;
  } catch {
    return null;
  }
}

/** Version publiée sur le site (fichier version.json écrit par le build), ou null s'il ne répond pas. */
export async function publishedVersion(signal?: AbortSignal): Promise<string | null> {
  try {
    const response = await fetch('/version.json', { cache: 'no-store', signal });
    if (!response.ok) return null;
    const data = await response.json() as { version?: unknown };
    return typeof data.version === 'string' && data.version ? data.version : null;
  } catch {
    return null;
  }
}

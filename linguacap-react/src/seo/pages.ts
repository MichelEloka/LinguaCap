/**
 * Pages publiques (EVO-107) : liste unique des pages prérendues à la construction et du plan du site (`sitemap.xml`).
 * Une nouvelle page publique s'ajoute ici, à `isPublicPath` (site.ts) et aux routes de l'application (App.tsx) ;
 * tests/seo.spec.ts vérifie que les trois concordent.
 */
import { homeHead } from '../features/home/home-seo';
import { landingHeads } from '../features/landing/landing-pages';
import { guideHeads, learnHubHead } from '../features/learn/learn-seo';
import { legalHeads } from '../features/legal/legal-seo';
import { installHead, signInHead, signupHead } from './app-heads';
import { absoluteUrl, type PageHead } from './site';

export interface PublicPage {
  head: PageHead;
  /** Module de l'écran chargé à la demande : son code et son style sont annoncés dans la page (aucun pour l'accueil). */
  screen: string | null;
  /** Page entièrement prérendue ; sinon seule sa tête l'est (formulaires de connexion et d'inscription). */
  body: boolean;
}

const learn = 'src/features/learn/LearnPages.tsx';
const landing = 'src/features/landing/LandingPages.tsx';
const legal = 'src/features/legal/LegalPage.tsx';

export function publicPages(): PublicPage[] {
  return [
    { head: homeHead, screen: null, body: true },
    { head: learnHubHead, screen: learn, body: true },
    ...guideHeads().map((head) => ({ head, screen: learn, body: true })),
    ...landingHeads().map((head) => ({ head, screen: landing, body: true })),
    { head: installHead, screen: 'src/features/install/InstallGuide.tsx', body: true },
    { head: legalHeads.terms, screen: legal, body: true },
    { head: legalHeads.privacy, screen: legal, body: true },
    { head: signupHead, screen: 'src/features/account/SignupPage.tsx', body: false },
    { head: signInHead, screen: 'src/features/access/AccessPages.tsx', body: false },
  ];
}

/** Plan du site : chaque page publique avec la date de sa dernière modification. */
export function sitemapXml(pages: PublicPage[] = publicPages()): string {
  const urls = pages.map(({ head }) => `  <url><loc>${absoluteUrl(head.path)}</loc><lastmod>${head.updated}</lastmod></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

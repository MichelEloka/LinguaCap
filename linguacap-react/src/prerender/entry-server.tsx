/**
 * Prérendu des pages publiques (EVO-107) : module construit par Vite pour Node à la fin de `vite build`
 * (`prerender.ts`). Il rend l'application à une adresse donnée, écrans chargés à la demande compris, et fournit la
 * liste des pages publiques et le plan du site.
 */
import { StrictMode } from 'react';
import { prerenderToNodeStream } from 'react-dom/static';
import { StaticRouter } from 'react-router-dom';
import App from '../app/App';
import { BootReveal } from '../app/hydration';

export { publicPages, sitemapXml } from '../seo/pages';
export { headTags } from '../seo/site';

/** HTML de l'application à l'adresse `path`, tel que le navigateur le reprendra (même arbre que src/main.tsx). */
export async function renderPage(path: string): Promise<string> {
  const errors: unknown[] = [];
  const { prelude } = await prerenderToNodeStream(
    <StrictMode>
      <StaticRouter location={path}>
        <BootReveal><App /></BootReveal>
      </StaticRouter>
    </StrictMode>,
    // Aucun découpage progressif : tout le contenu est écrit à sa place, lisible sans JavaScript (robots, aperçus de
    // liens), sans bloc caché que des scripts déplaceraient ensuite.
    { onError: (error) => { errors.push(error); }, progressiveChunkSize: Number.POSITIVE_INFINITY },
  );
  const chunks: Buffer[] = [];
  for await (const chunk of prelude) chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk as Buffer);
  // Une erreur de rendu laisserait une page à moitié vide : la construction échoue plutôt que de la publier.
  if (errors.length) throw new Error(`Prérendu de ${path} impossible : ${String(errors[0] instanceof Error ? errors[0].stack : errors[0])}`);
  return Buffer.concat(chunks).toString('utf8');
}

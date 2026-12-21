/**
 * Tête d'une page publique dans le navigateur (EVO-107) : titre, description et balises `data-seo` (canonique, partage,
 * données structurées) posés à l'arrivée sur la page, retirés en la quittant. La page prérendue arrive déjà avec les
 * mêmes balises (`prerender.ts`) : elles sont seulement remplacées par leurs copies. La consigne `noindex` de la coquille
 * de l'application (balise `data-seo` elle aussi) disparaît sur une page publique.
 */
import { useEffect } from 'react';
import { defaultDescription, headTags, type PageHead } from './site';

function descriptionMeta(): HTMLMetaElement {
  const known = document.head.querySelector<HTMLMetaElement>('meta[name="description"]');
  if (known) return known;
  const meta = document.createElement('meta');
  meta.name = 'description';
  document.head.appendChild(meta);
  return meta;
}

/** Pose la tête de la page ; rend la description générale et retire ses balises en la quittant. */
export function applyPageHead(head: PageHead): () => void {
  document.title = head.title;
  descriptionMeta().content = head.description;
  document.head.querySelectorAll('[data-seo]').forEach((element) => element.remove());
  const added = headTags(head).map(({ name, attributes, text }) => {
    const element = document.createElement(name);
    for (const [attribute, value] of Object.entries(attributes)) element.setAttribute(attribute, value);
    element.setAttribute('data-seo', '');
    if (text !== undefined) element.textContent = text;
    document.head.appendChild(element);
    return element;
  });
  return () => {
    added.forEach((element) => element.remove());
    descriptionMeta().content = defaultDescription;
  };
}

/** Tête de la page publique affichée (`head` stable : constante ou mémorisée). */
export function usePageHead(head: PageHead) {
  useEffect(() => applyPageHead(head), [head]);
}

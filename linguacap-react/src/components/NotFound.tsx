import { useEffect } from 'react';
import { Link } from 'react-router-dom';

/**
 * Page introuvable. Le site est une application d'une seule page, servie avec le code 200 pour toute adresse : la page
 * demande aux moteurs de recherche de ne pas l'indexer (`noindex`), pour qu'une adresse inconnue ne passe pas pour du
 * contenu.
 */
export function NotFound() {
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);
  return (
    <div className="container workspace-body not-found">
      <section className="panel stack lc-enter"><p className="eyebrow">Erreur 404</p><h1>Page introuvable</h1>
        <p className="muted">Cette adresse ne correspond à aucune page LinguaKlar.</p><Link className="btn btn-primary" to="/">Revenir à l’accueil</Link></section>
    </div>
  );
}

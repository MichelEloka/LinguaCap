/**
 * Appel vers le parcours complet (EVO-090), en bas des pages publiques (fiches, pages de destination) : les fiches ne
 * sont qu'un avant-goût. Visiteur : « Créer un compte » (inscriptions ouvertes) et « Se connecter » ; compte déjà
 * connecté sur l'appareil : son espace. La page prérendue montre la version du visiteur ; la session de l'appareil est
 * lue juste après, sans écart au moment où l'application reprend la page (EVO-107).
 */
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, LogIn, UserPlus } from 'lucide-react';
import { useClientValue } from '../../app/hydration';
import { hasLocalSession } from '../../integration/api';
import { useSignupAvailable } from '../../integration/account';
import './learn.css';

/** Compte connecté sur cet appareil (lu sans appel réseau) ; faux sur la page prérendue. */
export function useLocalSession(): boolean {
  return useClientValue(hasLocalSession, false);
}

export function LearnInvite({ kicker = 'Ces fiches ne sont qu’un avant-goût' }: { kicker?: string }) {
  const signedIn = useLocalSession();
  const signupAvailable = useSignupAvailable();
  return (
    <aside className="ln-invite" aria-label="Aller plus loin avec LinguaKarl">
      <div className="ln-invite-text">
        <p className="ln-invite-kicker">{kicker}</p>
        <h2>Le parcours complet vous attend dans LinguaKarl</h2>
        <ul className="ln-invite-list">
          <li><CheckCircle2 size={16} aria-hidden="true" />Un planning sur mesure jusqu’à votre objectif, du niveau A1 au B2</li>
          <li><CheckCircle2 size={16} aria-hidden="true" />Des leçons avec voix natives et des exercices corrigés à chaque séance</li>
          <li><CheckCircle2 size={16} aria-hidden="true" />L’oral au micro, les cartes de révision et le Ciné-club</li>
          <li><CheckCircle2 size={16} aria-hidden="true" />Des examens blancs et, si vous le souhaitez, un professeur qui suit vos progrès</li>
        </ul>
        <p><Link className="text-link" to="/#parcours">Découvrir le parcours</Link></p>
      </div>
      <div className="ln-invite-actions">
        {signedIn ? (
          <Link className="btn btn-primary" to="/espace">Retrouver mon espace <ArrowRight size={16} aria-hidden="true" /></Link>
        ) : (
          <>
            {signupAvailable && <Link className="btn btn-primary" to="/inscription"><UserPlus size={16} aria-hidden="true" />Créer un compte</Link>}
            <Link className={`btn ${signupAvailable ? 'btn-outline' : 'btn-primary'}`} to="/connexion"><LogIn size={16} aria-hidden="true" />Se connecter</Link>
          </>
        )}
      </div>
    </aside>
  );
}

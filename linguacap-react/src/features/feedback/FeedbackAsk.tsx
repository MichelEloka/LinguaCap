/**
 * Hôte des demandes d'avis facultatives qui ne suivent pas une fin d'activité (EVO-127) : une fois après la première
 * utilisation de chaque fonctionnalité (cartes, Ciné-club, messagerie, calendrier, examens blancs, certificats, jeux…),
 * et les demandes remises à plus tard ou écartées un jour où une autre avait déjà eu lieu (fin de module comprise).
 *
 * Bulle non modale, à un moment calme seulement (jamais pendant une séance, un exercice, un examen, un exercice au micro,
 * une vidéo du Ciné-club, un jeu ni une fenêtre ouverte : features/help/calm.ts), une seule bulle à la fois avec l'aide
 * contextuelle. Le service décide (une fois par fonctionnalité, jamais deux demandes le même jour) ; l'usage est relevé sur
 * cet appareil (une page vue 10 s, voir ContextualHelp).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import type { Profile } from '../../integration/api';
import { areaTitle, canRate, featureTarget, type FeedbackOccasion, type RatingTarget } from '../../integration/feedback';
import { automatedBrowser, claimBubble, isBusyRoute, releaseBubble, useBubbleOwner, useCalmMoment, usageAreaOf, usageOf } from '../help/calm';
import { deferredPrompts, deferPrompt, forgetDeferred, promptDecision, type DeferredPrompt } from './store';
import { RatingPrompt } from './ratings';
import '../help/help.css';

/** Fonctionnalités demandées après leur première utilisation, par profil. */
export const firstUseAreas: Record<'learner' | 'teacher' | 'follower' | 'admin', readonly string[]> = {
  learner: ['learner.cartes', 'learner.cine', 'learner.messages', 'learner.planning', 'learner.examens-blancs', 'learner.certificats',
    'learner.jeux', 'learner.statistiques', 'learner.mots', 'learner.exercices'],
  teacher: ['teacher.messages', 'teacher.corrections', 'teacher.ressources'],
  follower: ['follower.messages', 'follower.synthese'],
  admin: [],
};

const CALM_DELAY_MS = 6_000;
/** Une demande au service au plus par minute (et jamais deux demandes montrées le même jour : le service y veille). */
const ASK_GAP_MS = 60_000;
/** Une fonctionnalité utilisée il y a moins de 30 s n'est pas encore « essayée ». */
const TRIED_AFTER_MS = 30_000;
const askedKey = (userId: string) => `linguacap-avis-premiere:${userId}`;

function settledAreas(userId: string): string[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(askedKey(userId)) ?? '[]') as unknown;
    return Array.isArray(raw) ? raw.filter((item): item is string => typeof item === 'string') : [];
  } catch { return []; }
}
function settleArea(userId: string, area: string) {
  const list = settledAreas(userId);
  if (list.includes(area)) return;
  try { window.localStorage.setItem(askedKey(userId), JSON.stringify([...list, area])); } catch { /* stockage plein */ }
}

interface Shown { target: RatingTarget; occasion?: FeedbackOccasion; game?: string; question?: string; promptKey: string }

const profileOf = (profile: Profile) => (profile.role === 'staff' ? 'admin' : profile.role);
const firstUseQuestion = (title: string) => `Vous avez essayé « ${title} » : qu’en pensez-vous ?`;

/** Prochaine demande à poser : une demande reportée arrivée à sa date, sinon une fonctionnalité essayée. */
function nextCandidate(profile: Profile, pathname: string, search: string): { item: DeferredPrompt; firstUse?: string } | null {
  const now = Date.now();
  const deferred = deferredPrompts(profile.id).find((item) => Date.parse(item.retryAfter) <= now);
  if (deferred) return { item: deferred };
  const kind = profileOf(profile);
  const here = usageAreaOf(pathname, search, kind);
  const usage = usageOf(profile.id);
  const settled = new Set(settledAreas(profile.id));
  const area = firstUseAreas[kind].find((id) => usage[id] && !settled.has(id) && id !== here
    && now - Date.parse(usage[id].first) >= TRIED_AFTER_MS && canRate(profile.role, 'feature'));
  if (!area) return null;
  const title = areaTitle(area);
  return { item: { target: featureTarget(area, title), occasion: 'first_use', question: firstUseQuestion(title), retryAfter: new Date(now).toISOString() }, firstUse: area };
}

export function FeedbackAsk({ token, profile }: { token: string; profile: Profile }) {
  const { pathname, search } = useLocation();
  const owner = useBubbleOwner();
  const [shown, setShown] = useState<Shown | null>(null);
  const lastAsk = useRef(0);
  const asking = useRef(false);
  const wanted = !shown && !automatedBrowser('avis') && owner === null;
  const calm = useCalmMoment(pathname, CALM_DELAY_MS, wanted);

  useEffect(() => {
    if (!wanted || !calm || asking.current || Date.now() - lastAsk.current < ASK_GAP_MS) return;
    const candidate = nextCandidate(profile, pathname, search);
    if (!candidate || !claimBubble('feedback')) return;
    asking.current = true;
    lastAsk.current = Date.now();
    const { item, firstUse } = candidate;
    promptDecision(token, { kind: item.target.kind, ref: item.target.ref, occasion: item.occasion, game: item.game }).then((decision) => {
      asking.current = false;
      if (decision.ask && decision.promptKey) {
        if (firstUse) settleArea(profile.id, firstUse);
        forgetDeferred(profile.id, item);
        setShown({ target: item.target, occasion: item.occasion, game: item.game, question: item.question, promptKey: decision.promptKey });
        return;
      }
      releaseBubble('feedback', false);
      // Pas aujourd'hui : redemandée à sa date ; jamais plus : oubliée.
      if (decision.retryAfter) deferPrompt(profile.id, { ...item, retryAfter: decision.retryAfter });
      else forgetDeferred(profile.id, item);
      if (firstUse) settleArea(profile.id, firstUse);
    });
  }, [wanted, calm, profile, pathname, search, token]);

  const close = useCallback(() => {
    setShown(null);
    releaseBubble('feedback');
  }, []);
  useEffect(() => () => releaseBubble('feedback'), []);
  // Une activité commence (séance, exercice, examen, vidéo, jeu) : la bulle se retire sans réponse.
  useEffect(() => { if (shown && isBusyRoute(pathname)) close(); }, [shown, pathname, close]);

  if (!shown) return null;
  return createPortal(
    <aside className="hp-bubble is-feedback fb-float" aria-label="Votre avis">
      <p className="sr-only" role="status">Demande d’avis : {shown.question ?? shown.target.title}</p>
      <RatingPrompt token={token} target={shown.target} occasion={shown.occasion} game={shown.game} question={shown.question}
        decided={shown.promptKey} floating onDone={close} />
    </aside>,
    document.body,
  );
}

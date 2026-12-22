/**
 * Invitations à noter placées dans les écrans de l'élève (EVO-091, EVO-127) : fin d'un module (dernière séance du module
 * terminée ; titre et version du module relus dans la bibliothèque), fin d'une séance, fin d'un jeu. Les autres fins
 * (série d'exercices, examens, cartes) appellent directement `RatingPrompt` avec leur contenu ; les premières utilisations
 * sont demandées par l'hôte des demandes (FeedbackAsk), aux moments calmes.
 */
import { useEffect, useState } from 'react';
import { requestApi } from '../../integration/api';
import { featureTarget, GAME_AREA, moduleTarget, SESSION_AREA, type RatingTarget } from '../../integration/feedback';
import type { Library } from '../../integration/v2';
import { RatingPrompt } from './ratings';

/** Module de la bibliothèque de l'élève (titre, niveau, version), cherché d'abord dans le niveau donné. */
export function useLibraryModule(token: string, moduleId: string | null | undefined, levelCode?: string | null, enabled = true): RatingTarget | null {
  const [target, setTarget] = useState<RatingTarget | null>(null);
  useEffect(() => {
    if (!enabled || !moduleId) return;
    let active = true;
    requestApi<Library>('/learning/library', token).then((library) => {
      if (!active) return;
      const levels = [...library.levels].sort((a, b) => Number(b.levelCode === levelCode) - Number(a.levelCode === levelCode));
      for (const level of levels) {
        const found = level.modules.find((item) => item.id === moduleId);
        if (found) { setTarget(moduleTarget(found, level, library.languageId)); return; }
      }
    }, () => undefined);
    return () => { active = false; };
  }, [token, moduleId, levelCode, enabled]);
  return target;
}

/** Vrai dès que l'évènement a eu lieu pendant que l'écran est monté. */
export function useEventFlag(event: string) {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const on = () => setSeen(true);
    window.addEventListener(event, on);
    return () => window.removeEventListener(event, on);
  }, [event]);
  return seen;
}

const SHEETS_KEY = 'linguacap-fiches-ouvertes';
/**
 * Fiches d'élèves ouvertes par le professeur sur cet appareil (au plus 10 identifiants gardés) : l'invitation à noter la
 * fiche de suivi attend qu'il en ait ouvert trois, pour juger l'outil à l'usage.
 */
export function useSheetVisits(learnerId: string, enabled: boolean): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    try {
      const seen = JSON.parse(window.localStorage.getItem(SHEETS_KEY) ?? '[]') as unknown;
      const list = Array.isArray(seen) ? seen.filter((item): item is string => typeof item === 'string') : [];
      const next = [learnerId, ...list.filter((item) => item !== learnerId)].slice(0, 10);
      window.localStorage.setItem(SHEETS_KEY, JSON.stringify(next));
      setCount(next.length);
    } catch { setCount(0); }
  }, [learnerId, enabled]);
  return count;
}

/** Fiche de suivi d'un élève (professeur) : invitation discrète à noter l'outil, après trois fiches ouvertes. */
export function LearnerSheetPrompt({ token, learnerId }: { token: string; learnerId: string }) {
  const visits = useSheetVisits(learnerId, true);
  if (visits < 3) return null;
  return <RatingPrompt token={token} target={featureTarget('teacher.fiche-eleve', 'Fiche d’un élève')} question="Que pensez-vous de la fiche de suivi d’un élève ?" />;
}

/**
 * Fin de module : « Qu'avez-vous pensé de ce module ? », toujours (EVO-127), sauf module déjà noté ou retiré ; un jour où
 * une autre demande a déjà eu lieu, elle est gardée pour le lendemain (hôte des demandes).
 */
export function ModuleEndPrompt({ token, moduleId, levelCode }: { token: string; moduleId: string; levelCode?: string | null }) {
  const target = useLibraryModule(token, moduleId, levelCode);
  if (!target) return null;
  return <RatingPrompt token={token} target={target} occasion="module_end" />;
}

/** Fin d'une séance (EVO-127) : « Comment s'est passée cette séance ? », une fois par jour au plus. */
export function SessionEndPrompt({ token }: { token: string }) {
  return <RatingPrompt token={token} target={featureTarget(SESSION_AREA, 'Séances')} occasion="session_end"
    question="Comment s’est passée cette séance ?" />;
}

/**
 * Fin d'un jeu (EVO-127) : « Ce jeu vous a-t-il plu ? », une fois par jour au plus (avec les séances) ; « Ne plus demander
 * pour ceci » retire ce jeu seulement. À placer sous le score final d'un jeu (`game` : identifiant du jeu, en minuscules et
 * tirets ; `title` : son nom affiché).
 */
export function GameEndPrompt({ token, game, title }: { token: string; game: string; title: string }) {
  return <RatingPrompt token={token} target={featureTarget(GAME_AREA, title)} occasion="game_end" game={game}
    question="Ce jeu vous a-t-il plu ?" />;
}

/**
 * Invitations à noter placées dans les écrans de l'élève (EVO-091) : fin d'un module (dernière séance du module terminée),
 * le titre et la version du module relus dans la bibliothèque. Les autres fins (série d'exercices, examens, cartes)
 * appellent directement `RatingPrompt` avec leur contenu.
 */
import { useEffect, useState } from 'react';
import { requestApi } from '../../integration/api';
import { featureTarget, moduleTarget, type RatingTarget } from '../../integration/feedback';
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

/** Fin de module : « Qu'avez-vous pensé de ce module ? », une fois, si le service le propose. */
export function ModuleEndPrompt({ token, moduleId, levelCode }: { token: string; moduleId: string; levelCode?: string | null }) {
  const target = useLibraryModule(token, moduleId, levelCode);
  if (!target) return null;
  return <RatingPrompt token={token} target={target} />;
}

/**
 * Titre du professeur vu par ses élèves (EVO-142, décisions du 22/12/2026) : tant qu'un professeur n'a ni certificat
 * vérifié ni exemption, la mention sobre « Professeur en attente de certificat » suit son nom partout où l'élève le voit
 * (accueil, messagerie, annuaire et fiche, contrat) et chez le suiveur de l'élève. Elle disparaît dès que le titre est
 * acquis ; l'élève en est prévenu par un avis.
 *
 * `useMyTeacherTitle` lit `GET /me/teacher` (`certificatePending`) une fois pour tous les écrans ouverts (lecture
 * partagée de 30 secondes), et la relit à chaque avis ou changement de professeur.
 */
import { useEffect, useState } from 'react';
import { Hourglass } from 'lucide-react';
import { requestApi } from '../../integration/api';
import { useLiveTick } from '../../integration/live';
import type { Thread } from '../../integration/exchanges';
import type { TeacherCard } from '../../integration/v2';
import './language-certificates.css';

export const TITLE_PENDING_LABEL = 'Professeur en attente de certificat';

/** Mention sobre à côté du nom du professeur. */
export function TitlePendingMention({ className }: { className?: string }) {
  return (
    <span className={`lcert-title-pending${className ? ` ${className}` : ''}`}>
      <Hourglass size={12} aria-hidden="true" />Professeur en attente de certificat
    </span>
  );
}

/** Professeur référent de l'élève connecté et son titre ; pending faux sans professeur ou en cas de doute. */
export interface MyTeacherTitle { teacherId: string | null; displayName: string | null; pending: boolean }
const NONE: MyTeacherTitle = { teacherId: null, displayName: null, pending: false };

const FRESH_MS = 30_000;
/** Relecture demandée par un signal : une seule lecture pour tous les écrans qui la reçoivent en même temps. */
const BURST_MS = 1_500;
const shared = new Map<string, { at: number; value: Promise<MyTeacherTitle> }>();

function titleOf(card: (TeacherCard & { certificatePending?: unknown }) | null): MyTeacherTitle {
  if (!card || typeof card.id !== 'string') return NONE;
  return { teacherId: card.id, displayName: typeof card.displayName === 'string' ? card.displayName : null,
    pending: card.certificatePending === true };
}

function readTitle(token: string, refresh: boolean): Promise<MyTeacherTitle> {
  const entry = shared.get(token);
  const age = entry ? Date.now() - entry.at : Infinity;
  if (entry && age < (refresh ? BURST_MS : FRESH_MS)) return entry.value;
  const value = requestApi<TeacherCard | null>('/me/teacher', token).then(titleOf, () => NONE);
  shared.set(token, { at: Date.now(), value });
  if (shared.size > 4) shared.delete(shared.keys().next().value as string);
  return value;
}

/** `enabled` : élève seulement (un autre compte n'a pas de professeur référent). */
export function useMyTeacherTitle(token: string | null | undefined, enabled = true): MyTeacherTitle {
  const live = useLiveTick(['notifications', 'assignments', 'directory'], { enabled: Boolean(token) && enabled, minGapMs: 2000 });
  const [title, setTitle] = useState<MyTeacherTitle>(NONE);
  useEffect(() => {
    if (!token || !enabled) { setTitle(NONE); return undefined; }
    let active = true;
    void readTitle(token, live > 0).then((next) => { if (active) setTitle(next); });
    return () => { active = false; };
  }, [token, enabled, live]);
  return title;
}

/** Le fil de l'élève avec son professeur référent sans titre : la mention suit le nom de l'interlocuteur. */
export function threadTitlePending(thread: Pick<Thread, 'channel' | 'counterpart'> | null | undefined, title: MyTeacherTitle): boolean {
  if (!thread || !title.pending || thread.channel !== 'teacher') return false;
  return !thread.counterpart?.id || thread.counterpart.id === title.teacherId;
}

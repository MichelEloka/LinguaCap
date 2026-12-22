/**
 * EVO-143 : bandeau permanent de l'accueil du professeur, tant qu'au moins un de ses élèves accompagnés n'a aucune
 * rencontre en visio prévue dans les sept prochains jours (GET /learning/meetings/to-plan, mêmes règles que l'avis du
 * lundi). Il n'a pas de bouton de fermeture : il disparaît de lui-même quand chaque élève a une rencontre prévue.
 * Le nombre et les noms ; pour chacun, « Programmer » ouvre l'onglet « Rencontres » de sa fiche, la proposition prête
 * quand il n'a aucune série en cours (?programmer=1, voir MeetingsPanel). Au-delà de quatre élèves, la liste se replie.
 * Ton encourageant et sobre : recommandé, au moins une fois par semaine, jamais obligatoire.
 */
import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CalendarClock, CalendarPlus, ChevronDown, ChevronUp } from 'lucide-react';
import { Avatar } from '../../design/kit';
import { useLive } from '../../integration/live';
import { meetingDay, meetingsApi, type MeetingsToPlan, type MeetingToPlan } from '../../integration/meetings';
import './meetings.css';

/** Jusqu'à quatre élèves, tous visibles ; au-delà, les trois premiers et « Voir les N autres élèves ». */
const FOLD_AFTER = 4;
const SHOWN_FOLDED = 3;

export function planHint(item: MeetingToPlan): string {
  switch (item.state) {
    case 'learner_proposal': return 'Sa proposition attend votre réponse';
    case 'teacher_proposal': return 'Votre proposition attend sa réponse';
    case 'paused': return 'Rencontres suspendues';
    case 'active': return item.nextAt ? `Prochaine rencontre le ${meetingDay(item.nextAt)}` : 'Aucune rencontre prévue';
    default: return 'Aucune rencontre fixée';
  }
}

export function TeacherMeetingBanner({ token }: { token: string }) {
  const live = useLive<MeetingsToPlan>('meetings:to-plan', () => meetingsApi.toPlan(token), { kinds: ['meetings', 'learner'], minGapMs: 1500 });
  const titleId = useId();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const { reload } = live;
  const cached = live.data !== undefined;

  // Retour sur l'accueil après une action dans une fiche : la lecture gardée est relue.
  useEffect(() => {
    if (cached) void reload();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const learners = live.data?.learners ?? [];
  if (!learners.length) return null;
  const count = learners.length;
  const folded = count > FOLD_AFTER;
  const shown = folded && !open ? learners.slice(0, SHOWN_FOLDED) : learners;
  const hidden = count - SHOWN_FOLDED;

  return (
    <section className="mt-banner mt-reminder lc-enter" aria-labelledby={titleId}>
      <span className="mt-invite-icon" aria-hidden="true"><CalendarClock size={22} /></span>
      <div className="mt-banner-text">
        <p className="mt-kicker">Rencontres en visio · recommandées chaque semaine</p>
        <h2 id={titleId}>{count === 1 ? '1 élève sans rencontre prévue dans les 7 jours' : `${count} élèves sans rencontre prévue dans les 7 jours`}</h2>
        <p>{count === 1 ? 'Une courte visio au moins une fois par semaine aide votre élève à garder le rythme. C’est recommandé, jamais obligatoire.'
          : 'Une courte visio au moins une fois par semaine aide vos élèves à garder le rythme. C’est recommandé, jamais obligatoire.'}</p>
      </div>
      <Link className="btn btn-ghost mt-banner-action" to="/espace/rencontres">Voir l’agenda <ArrowRight size={16} aria-hidden="true" /></Link>
      <ul className="mt-reminder-list" id={listId} aria-label="Élèves sans rencontre prévue">
        {shown.map((item) => (
          <li key={item.learnerId} className="mt-reminder-item">
            <Avatar name={item.learnerName} id={item.learnerId} size={36} />
            <div className="mt-reminder-who">
              <strong>{item.learnerName}</strong>
              <span>{planHint(item)}</span>
            </div>
            <Link className="btn btn-outline btn-sm" to={`/espace/eleves/${encodeURIComponent(item.learnerId)}?onglet=rencontres&programmer=1`}
              aria-label={`Programmer une rencontre avec ${item.learnerName}`}>
              <CalendarPlus size={15} aria-hidden="true" /> Programmer
            </Link>
          </li>
        ))}
      </ul>
      {folded && (
        <button type="button" className="btn btn-ghost btn-sm mt-reminder-more" aria-expanded={open} aria-controls={listId} onClick={() => setOpen((value) => !value)}>
          {open ? <><ChevronUp size={15} aria-hidden="true" /> Replier la liste</>
            : <><ChevronDown size={15} aria-hidden="true" /> {`Voir les ${hidden} autres élèves`}</>}
        </button>
      )}
    </section>
  );
}

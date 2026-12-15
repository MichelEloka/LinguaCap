/**
 * Série de jours (EVO-066) : flamme, carte de l'accueil, pastille et semaine. La série est une lecture gardée (EVO-065),
 * relue quand une séance est faite, que le parcours change ou qu'un palier est fêté.
 */
import { useId } from 'react';
import { Flame, Moon } from 'lucide-react';
import { Card } from '../../design/kit';
import { useLive } from '../../integration/live';
import { flameLevel, readStreak, streakDays, type LearningStreak, type StreakDay } from '../../integration/streak';
import { weekdayInitials } from '../../i18n/locale';
import './streak.css';

/** Série de l'élève connecté (`learnerId` absent) ou d'un élève suivi. `null` : service antérieur ou indisponible. */
export function useStreak(token: string, learnerId?: string | null, enabled = true) {
  const live = useLive<LearningStreak | null>(enabled ? (learnerId ? `streak:${learnerId}` : 'streak') : null,
    () => readStreak(token, learnerId ?? undefined).catch(() => null),
    { kinds: ['streak', 'learner', 'path'], learner: learnerId ?? null, minGapMs: 1_500 });
  return live.data ?? null;
}

/** Flamme dessinée : éteinte (0) à grande (3), qui ondule doucement (immobile si l'utilisateur limite les animations). */
export function StreakFlame({ current, size = 56 }: { current: number; size?: number }) {
  const level = flameLevel(current);
  const gradient = useId();
  const core = useId();
  return (
    <span className={`sk-flame is-level-${level}`} style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 64 64" width={size} height={size}>
        <defs>
          <linearGradient id={gradient} x1="0" y1="1" x2="0" y2="0">
            <stop offset="0" stopColor={level ? '#e5481c' : '#9aa3ad'} />
            <stop offset=".55" stopColor={level ? '#f97316' : '#b8c0c8'} />
            <stop offset="1" stopColor={level ? '#fbbf24' : '#d5dbe1'} />
          </linearGradient>
          <linearGradient id={core} x1="0" y1="1" x2="0" y2="0">
            <stop offset="0" stopColor={level ? '#fde047' : '#e6eaee'} />
            <stop offset="1" stopColor={level ? '#fff7d6' : '#f4f6f8'} />
          </linearGradient>
        </defs>
        <path className="sk-flame-outer" fill={`url(#${gradient})`}
          d="M32 4c2 9-3 14-7 19-4 5-9 10-9 19 0 11 7 18 16 18s16-7 16-18c0-7-3-11-6-15 0 5-2 8-5 9 2-8 0-18-5-32Z" />
        <path className="sk-flame-inner" fill={`url(#${core})`}
          d="M32 30c1 5-2 8-4 11-2 3-3 5-3 8 0 5 3 8 7 8s7-3 7-8c0-3-1-5-3-7 0 2-1 4-3 4 1-4 0-10-1-16Z" />
      </svg>
    </span>
  );
}

const dayInitials = weekdayInitials();
const weekdayNames = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const statusText: Record<StreakDay['status'], string> = {
  kept: 'tenu', missed: 'manqué', pending: 'séance à faire aujourd’hui', planned: 'séance prévue', rest: 'repos',
};

/** Lundi à dimanche : flamme pour un jour tenu, cercle pour un jour prévu, croix discrète pour un jour manqué. */
export function StreakWeek({ week }: { week: StreakDay[] }) {
  return (
    <ol className="sk-week" aria-label="Cette semaine">
      {week.map((day, index) => (
        <li key={day.date} className={`sk-day is-${day.status}`}>
          <span className="sk-day-mark" aria-hidden="true">
            {day.status === 'kept' ? <Flame size={16} strokeWidth={2.2} /> : day.status === 'rest' ? <Moon size={12} /> : null}
          </span>
          <span className="sk-day-name" aria-hidden="true">{dayInitials[index]}</span>
          <span className="sr-only">{`${weekdayNames[index]} : ${statusText[day.status]}`}</span>
        </li>
      ))}
    </ol>
  );
}

function todayLine(streak: LearningStreak): string {
  if (streak.today === 'kept') return 'Séance du jour faite : la série continue.';
  if (streak.today === 'pending') {
    return streak.current
      ? `Terminez la séance du jour pour passer à ${streakDays(streak.current + 1)}.`
      : 'Terminez la séance du jour pour allumer la flamme.';
  }
  return streak.current ? 'Jour de repos : votre série est préservée.' : 'Jour de repos. La flamme s’allumera à votre prochaine séance.';
}

/** Carte « Ma série » de l'accueil de l'élève. */
export function StreakCard({ token }: { token: string }) {
  const streak = useStreak(token);
  if (!streak) return null;
  const { current, best, nextMilestone } = streak;
  const progress = Math.min(100, Math.round((current / nextMilestone) * 100));
  return (
    <Card className="ld-area-streak sk-card" title="Ma série" icon={<Flame size={19} />}
      action={best > current ? <span className="sk-best">Record : {streakDays(best)}</span> : current > 0 ? <span className="sk-best is-record">Record</span> : undefined}>
      <div className="sk-card-head">
        <StreakFlame current={current} />
        <p className="sk-count"><strong>{current}</strong><span>{current > 1 ? 'jours prévus tenus d’affilée' : 'jour prévu tenu d’affilée'}</span></p>
      </div>
      <p className="sk-today">{todayLine(streak)}</p>
      <StreakWeek week={streak.week} />
      <div className="sk-next">
        <span>Prochain palier : <strong>{streakDays(nextMilestone)}</strong></span>
        <span className="sk-next-bar" role="progressbar" aria-label={`Vers ${streakDays(nextMilestone)}`} aria-valuemin={0}
          aria-valuemax={nextMilestone} aria-valuenow={current}><span style={{ width: `${progress}%` }} /></span>
      </div>
    </Card>
  );
}

/** Pastille « 🔥 5 » : série d'un élève (fiche du personnel, synthèse du suiveur, en-tête de l'accueil). */
export function StreakChip({ current, best, compact = false }: { current: number; best?: number; compact?: boolean }) {
  const label = current
    ? `Série : ${streakDays(current)} prévus tenus d’affilée${best && best > current ? `, record ${streakDays(best)}` : ''}`
    : `Pas de série en cours${best ? `, record ${streakDays(best)}` : ''}`;
  return (
    <span className={`sk-chip${current ? '' : ' is-off'}`} title={label}>
      <Flame size={compact ? 13 : 15} strokeWidth={2.2} aria-hidden="true" />
      <span aria-hidden="true">{compact ? current : streakDays(current)}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

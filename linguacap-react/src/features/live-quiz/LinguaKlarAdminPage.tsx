/**
 * Quiz LinguaKlar côté administration (EVO-140), `/espace/quiz-linguaklar` (droit « Quiz LinguaKlar », supra et chef
 * d'office, délégable) : calendrier automatique (lundi, mercredi, vendredi à 19 h, un quiz par niveau), quiz programmé à
 * la main pour tout un niveau (questions proposées par LinguaKlar à partir de la banque de questions du niveau et du cours
 * publié, EVO-156, aperçu avant programmation), liste des 30 derniers jours avec classements et annulation tant que le
 * quiz n'a pas commencé. Lien vers les banques de questions (QuizBanksPage).
 */
import { useId, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { BookA, CalendarClock, CalendarPlus, Eye, Library, ListOrdered, Trophy, X } from 'lucide-react';
import { Badge, PageHeading } from '../../components/ui';
import { Callout, Card, SkeletonCard, useToast } from '../../design/kit';
import { LogoMark } from '../../components/Logo';
import { useLive } from '../../integration/live';
import type { LiveQuestion } from '../../integration/live-quiz';
import {
  cancelLinguaKlarQuiz, levelStatusLabels, linguaKlarAdmin, parisDate, parisToIso, parisWhen, previewLinguaKlarQuiz,
  scheduleDays, scheduleHour, scheduleLinguaKlarQuiz, type LevelAdminGame,
} from '../../integration/live-linguaklar';
import { quizBanksPath } from '../../integration/quiz-banks';
import { dailyAdminPath } from '../../integration/daily-challenges';
import { lexiconAdminPath } from '../../integration/lexicon';
import { ConfirmDialog } from '../pilot/editor-parts';
import { errorText, newClientId } from '../exchanges/common';
import { levelStatusTones, RankingsDrawer } from './LinguaKlarQuizPage';
import '../games/games.css';
import './live-quiz.css';

const tomorrow = () => parisDate(Date.now() + 86_400_000);

export function LinguaKlarAdminPage({ token }: { token: string }) {
  const toast = useToast();
  const live = useLive('live-linguaklar-admin', () => linguaKlarAdmin(token), { kinds: ['live'] });
  const [rankingsOf, setRankingsOf] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<LevelAdminGame | null>(null);
  const [problem, setProblem] = useState('');
  const data = live.data;

  async function cancel(game: LevelAdminGame) {
    setProblem('');
    try {
      await cancelLinguaKlarQuiz(token, game.id);
      toast('Quiz annulé : il apparaît comme annulé sur la page des quiz du niveau.');
      void live.reload();
    } catch (failure) {
      setProblem(errorText(failure));
    }
  }

  return (
    <div className="staff-page lq-lk-page lq-lk-admin">
      <PageHeading eyebrow="Jeux" title="Quiz LinguaKlar"
        description="Quiz en direct ouverts à tous les élèves d’un niveau, animés au nom de LinguaKlar : les questions avancent seules."
        action={(
          <span className="lq-lk-actions">
            <Link className="btn btn-outline" to={dailyAdminPath}><Trophy size={17} aria-hidden="true" /> Défis LinguaKlar</Link>
            <Link className="btn btn-outline" to={quizBanksPath}><Library size={17} aria-hidden="true" /> Banques de questions</Link>
            <Link className="btn btn-outline" to={lexiconAdminPath}><BookA size={17} aria-hidden="true" /> Lexique des jeux</Link>
          </span>
        )} />
      {problem && <p className="inline-message warning" role="alert">{problem}</p>}
      {live.loading ? <SkeletonCard lines={5} label="Chargement des quiz LinguaKlar…" /> : !data ? (
        <div role="alert"><Callout tone="warning" title="Quiz LinguaKlar indisponibles"><p>{live.error ? errorText(live.error) : 'Réessayez dans un instant.'}</p></Callout></div>
      ) : (
        <>
          <div className="lq-lk-grid">
            <Card icon={<CalendarClock size={18} />} title="Calendrier automatique">
              <p>{`Le ${scheduleDays(data.schedule)} à ${scheduleHour(data.schedule)} (heure de Paris), un quiz par niveau : ${data.schedule.questionCount} questions de ${data.schedule.questionSeconds} secondes tirées de la banque de questions du niveau et des cours publiés.`}</p>
              <ul className="lq-lk-facts">
                <li>{`Salle ouverte et invitations ${data.schedule.opensMinutesBefore} minutes avant le début.`}</li>
                <li>{`Rejouable seul pendant ${data.schedule.replayDays} jours, avec un classement à part.`}</li>
                <li>{`Prochain quiz : ${parisWhen(data.nextSlotAt)}.`}</li>
              </ul>
            </Card>
            <ScheduleForm token={token} levels={data.levels} onScheduled={(game) => {
              toast(`Quiz programmé : ${game.title}, ${parisWhen(game.startsAt)}.`);
              void live.reload();
            }} />
          </div>

          <section className="gm-section" aria-labelledby="lk-admin-list">
            <h2 id="lk-admin-list">Quiz des 30 derniers jours et à venir</h2>
            {data.games.length === 0 ? <p className="gm-muted">Aucun quiz LinguaKlar pour l’instant : le prochain sera créé à l’heure du calendrier.</p> : (
              <ul className="lq-lk-list lq-lk-admin-list">
                {data.games.map((game) => (
                  <li key={game.id}>
                    <span className="lq-lk-mark" aria-hidden="true"><LogoMark size={28} /></span>
                    <span>
                      <strong>{game.title}</strong>
                      <small className="muted">{`${capitalize(parisWhen(game.startsAt))} · niveau ${game.levelCode} · ${game.scheduled ? 'calendrier' : 'programmé à la main'} · ${game.questionCount} questions de ${game.questionSeconds} s`}</small>
                      {(game.status === 'finished' || game.status === 'running') && (
                        <small className="muted">{`${game.players} joueur${game.players > 1 ? 's' : ''} en direct · ${game.replays} ${game.replays > 1 ? 'rejeux' : 'rejeu'}`}</small>
                      )}
                    </span>
                    <Badge tone={levelStatusTones[game.status]}>{levelStatusLabels[game.status]}</Badge>
                    <span className="lq-lk-actions">
                      {game.status !== 'scheduled' && game.status !== 'cancelled' && (
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => setRankingsOf(game.id)}>
                          <ListOrdered size={15} aria-hidden="true" /> Classements
                        </button>
                      )}
                      {game.canCancel && (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCancelling(game)}>
                          <X size={15} aria-hidden="true" /> Annuler
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
      {cancelling && (
        <ConfirmDialog title="Annuler ce quiz ?" confirm="Annuler le quiz" tone="danger" onConfirm={() => { void cancel(cancelling); }}
          onClose={() => setCancelling(null)}>
          <p>{`« ${cancelling.title} », ${parisWhen(cancelling.startsAt)}, n’aura pas lieu. Les élèves du niveau ${cancelling.levelCode} le verront annulé sur la page des quiz.`}</p>
        </ConfirmDialog>
      )}
      {rankingsOf && <RankingsDrawer token={token} gameId={rankingsOf} onClose={() => setRankingsOf(null)} />}
    </div>
  );
}

function ScheduleForm({ token, levels, onScheduled }: { token: string; levels: string[]; onScheduled: (game: LevelAdminGame) => void }) {
  const id = useId();
  const [level, setLevel] = useState(levels[0] ?? '');
  const [date, setDate] = useState(tomorrow);
  const [time, setTime] = useState('18:00');
  const [title, setTitle] = useState('');
  const [count, setCount] = useState(10);
  const [seconds, setSeconds] = useState(20);
  const [preview, setPreview] = useState<{ key: string; questions: LiveQuestion[] } | null>(null);
  const [busy, setBusy] = useState<'preview' | 'schedule' | null>(null);
  const [problem, setProblem] = useState('');
  const [clientId, setClientId] = useState(newClientId);
  const key = `${level}:${count}`;
  const shown = preview?.key === key ? preview.questions : null;
  const startsAt = useMemo(() => parisToIso(date, time), [date, time]);

  if (levels.length === 0) {
    return (
      <Card icon={<CalendarPlus size={18} />} title="Programmer un quiz">
        <p className="gm-muted">Aucun cours publié pour l’instant : publiez un niveau dans le catalogue pour y programmer un quiz.</p>
      </Card>
    );
  }

  async function showPreview() {
    setBusy('preview');
    setProblem('');
    try {
      const result = await previewLinguaKlarQuiz(token, { levelCode: level, questionCount: count, questionSeconds: seconds });
      setPreview({ key, questions: result.questions });
    } catch (failure) {
      setProblem(errorText(failure));
    } finally {
      setBusy(null);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!startsAt) { setProblem('Indiquez la date et l’heure du quiz.'); return; }
    setBusy('schedule');
    setProblem('');
    try {
      const game = await scheduleLinguaKlarQuiz(token, {
        levelCode: level, startsAt, title: title.trim() || undefined, questionCount: count, questionSeconds: seconds,
        questions: shown ?? undefined, clientId,
      });
      setPreview(null);
      setTitle('');
      setClientId(newClientId());
      onScheduled(game);
    } catch (failure) {
      setProblem(errorText(failure));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card icon={<CalendarPlus size={18} />} title="Programmer un quiz"
      description="Pour tous les élèves d’un niveau, en plus du calendrier : invitations 15 minutes avant le début.">
      <form className="lq-lk-form" onSubmit={submit}>
        <div className="lq-lk-fields">
          <label htmlFor={`${id}-level`}>Niveau
            <select id={`${id}-level`} value={level} onChange={(event) => setLevel(event.target.value)}>
              {levels.map((code) => <option key={code} value={code}>{code}</option>)}
            </select>
          </label>
          <label htmlFor={`${id}-date`}>Date
            <input id={`${id}-date`} type="date" required value={date} min={parisDate(Date.now())} onChange={(event) => setDate(event.target.value)} />
          </label>
          <label htmlFor={`${id}-time`}>Heure (Paris)
            <input id={`${id}-time`} type="time" required step={300} value={time} onChange={(event) => setTime(event.target.value)} />
          </label>
          <label htmlFor={`${id}-count`}>Questions
            <input id={`${id}-count`} type="number" min={5} max={20} required value={count} onChange={(event) => setCount(Number(event.target.value))} />
          </label>
          <label htmlFor={`${id}-seconds`}>Secondes par question
            <input id={`${id}-seconds`} type="number" min={10} max={60} step={5} required value={seconds} onChange={(event) => setSeconds(Number(event.target.value))} />
          </label>
        </div>
        <label htmlFor={`${id}-title`}>Titre (facultatif)
          <input id={`${id}-title`} maxLength={80} value={title} placeholder={`Quiz LinguaKlar · ${level}`} onChange={(event) => setTitle(event.target.value)} />
        </label>
        {problem && <p className="inline-message warning" role="alert">{problem}</p>}
        {shown && (
          <section className="lq-lk-preview" aria-label="Questions proposées">
            <h3>{`Questions proposées (${shown.length})`}</h3>
            <ol>
              {shown.map((question, index) => (
                <li key={`${index}-${question.prompt}`}>
                  <span>{question.prompt}</span>
                  <small className="muted">
                    {question.sourceRef?.startsWith('bank:') ? 'Banque de questions' : 'Cours publié'}
                    {' · Réponse : '}{question.options.filter((option) => question.correctIds.includes(option.id)).map((option) => option.label).join(', ')}
                  </small>
                </li>
              ))}
            </ol>
            <p className="muted">Ces questions seront jouées telles quelles. Changez le niveau ou le nombre de questions pour en tirer d’autres.</p>
          </section>
        )}
        <div className="lq-lk-actions">
          <button type="button" className="btn btn-outline" disabled={busy !== null} onClick={() => { void showPreview(); }}>
            <Eye size={16} aria-hidden="true" /> {busy === 'preview' ? 'Tirage…' : shown ? 'Tirer d’autres questions' : 'Voir les questions proposées'}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy !== null}>
            <CalendarPlus size={16} aria-hidden="true" /> {busy === 'schedule' ? 'Programmation…' : 'Programmer le quiz'}
          </button>
        </div>
      </form>
    </Card>
  );
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

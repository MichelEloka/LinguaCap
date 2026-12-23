/**
 * Défis LinguaKlar côté administration (EVO-161), `/espace/quiz-linguaklar/defis` (droit « Quiz LinguaKlar », celui des
 * quiz LinguaKlar étendu aux jeux) :
 *
 * - défi du jour automatique : 17 h (heure de Paris), un par niveau publié, ouvert 24 heures ;
 * - réservoirs des niveaux (EVO-157) : mots, noms, verbes, phrases et jeux possibles, recalculés à chaque publication ;
 * - envoi d'un défi de l'équipe : niveaux, jeu (ou le quiz, ou « au hasard »), longueur, ouverture (tout de suite ou à
 *   une date), durée de 1 heure à 7 jours ; tirage à vérifier, corrigé compris, élément par élément (retirer ce qui ne
 *   convient pas, en gardant le minimum du jeu) ; les élèves du niveau reçoivent un avis, une vignette et une
 *   notification (jamais entre 21 h et 8 h : l'annonce attend 8 h) ;
 * - défis des 30 derniers jours et à venir, avec leurs trois premiers ; annulation tant que le défi n'est pas fermé.
 */
import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CalendarClock, Database, Eye, RefreshCw, Send, X } from 'lucide-react';
import { Badge, PageHeading } from '../../components/ui';
import { Callout, Card, Segmented, SkeletonCard, useToast } from '../../design/kit';
import {
  Checkbox, DateField, FormActions, FormSection, RadioList, SegmentedField, SelectField, SubmitButton, TimeField,
} from '../../design/kit-form';
import { LogoMark } from '../../components/Logo';
import { useLive } from '../../integration/live';
import { gameLabels } from '../../integration/games';
import { parisDate, parisToIso, parisWhen } from '../../integration/live-linguaklar';
import {
  cancelDaily, dailyCount, dailyGameLine, dailyGames, dailyStatusLabels, dailyStatusTones, durationChoices, fetchDailyAdmin,
  lengthLabels, previewDaily, scheduleDaily, type DailyAdminChallenge, type DailyAdminLevel, type DailyGame, type DailyLength,
  type DailyPreview, type DailyPreviewDraft,
} from '../../integration/daily-challenges';
import { ConfirmDialog } from '../pilot/editor-parts';
import { errorText, plural } from '../exchanges/common';
import { rankText } from './live-ui';
import '../games/games.css';
import './live-quiz.css';
import './quiz-banks.css';
import '../games/daily.css';

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const tomorrow = () => parisDate(Date.now() + 86_400_000);
const playersText = (count: number) => `${count} joueur${count > 1 ? 's' : ''} classé${count > 1 ? 's' : ''}`;
const gamesText = (count: number) => `${count} jeu${count > 1 ? 'x' : ''} possible${count > 1 ? 's' : ''}`;
/** Nom d'un défi avec son jeu, sans le répéter quand le titre le porte déjà (« Défi LinguaKlar · Paires cachées »). */
const named = (challenge: DailyAdminChallenge) => {
  const label = gameLabels[challenge.game].label;
  return challenge.title.includes(label) ? challenge.title : `${challenge.title} (${label})`;
};

export function DailyAdminPage({ token }: { token: string }) {
  const toast = useToast();
  const live = useLive('daily-challenges-admin', () => fetchDailyAdmin(token), { kinds: ['games'] });
  const [cancelling, setCancelling] = useState<DailyAdminChallenge | null>(null);
  const [filter, setFilter] = useState<'all' | 'team' | 'daily'>('all');
  const [problem, setProblem] = useState('');
  const data = live.data;
  const shown = (data?.challenges ?? []).filter((challenge) => filter === 'all' || challenge.kind === filter);

  async function cancel(challenge: DailyAdminChallenge) {
    setProblem('');
    try {
      await cancelDaily(token, challenge.id);
      toast(challenge.announced ? 'Défi annulé : les élèves prévenus reçoivent un avis d’annulation.' : 'Défi annulé : il ne sera pas annoncé.');
      void live.reload();
    } catch (failure) {
      setProblem(errorText(failure));
    }
  }

  return (
    <div className="staff-page lq-lk-page lq-lk-admin dc-admin">
      <Link className="study-back qb-back" to="/espace/quiz-linguaklar"><ArrowLeft size={16} aria-hidden="true" /> Quiz LinguaKlar</Link>
      <PageHeading eyebrow="Quiz LinguaKlar" title="Défis LinguaKlar"
        description="Un défi du jour pour chaque niveau publié, et les défis que vous envoyez aux élèves d’un niveau : un jeu ou un quiz court tiré des cours publiés, avec le classement du niveau." />
      {problem && <p className="inline-message warning" role="alert">{problem}</p>}
      {live.loading ? <SkeletonCard lines={5} label="Chargement des défis LinguaKlar…" /> : !data ? (
        <div role="alert"><Callout tone="warning" title="Défis LinguaKlar indisponibles"><p>{live.error ? errorText(live.error) : 'Réessayez dans un instant.'}</p></Callout></div>
      ) : (
        <>
          <div className="lq-lk-grid">
            <Card icon={<CalendarClock size={18} />} title="Défi du jour automatique">
              <p>Chaque jour à 17 h (heure de Paris), un défi par niveau publié, ouvert 24 heures : un jeu que le cours du niveau permet ou le quiz court, tiré au hasard, jamais le même jeu que la veille.</p>
              <ul className="lq-lk-facts">
                <li>Annonce par un avis, une vignette et une notification ; jamais de notification entre 21 h et 8 h.</li>
                <li>Une seule partie par élève ; classement du niveau avec le prénom et l’initiale du nom.</li>
                <li>{`Prochain défi du jour : ${parisWhen(data.nextDailyAt)}.`}</li>
              </ul>
            </Card>
            <PoolsCard levels={data.levels} />
          </div>

          <SendForm token={token} levels={data.levels} onScheduled={(count, opensAt) => {
            toast(count > 1 ? `${count} défis programmés : ouverture ${opensAt}.` : `Défi programmé : ouverture ${opensAt}.`);
            void live.reload();
          }} />

          <section className="gm-section" aria-labelledby="dc-admin-list">
            <div className="dc-list-head">
              <h2 id="dc-admin-list">Défis des 30 derniers jours et à venir</h2>
              <Segmented label="Défis montrés" value={filter} onChange={setFilter}
                options={[{ value: 'all', label: 'Tous' }, { value: 'team', label: 'De l’équipe' }, { value: 'daily', label: 'Du jour' }]} />
            </div>
            {shown.length === 0 ? <p className="gm-muted">Aucun défi pour l’instant : le prochain défi du jour sera créé à 17 h.</p> : (
              <ul className="lq-lk-list lq-lk-admin-list">
                {shown.map((challenge) => (
                  <li key={challenge.id}>
                    <span className="lq-lk-mark" aria-hidden="true"><LogoMark size={28} /></span>
                    <span>
                      <strong>{`${challenge.title} · niveau ${challenge.levelCode}`}</strong>
                      <small className="muted">{`${dailyGameLine(challenge)} · ${challenge.kind === 'daily' ? 'défi du jour' : 'envoyé par l’équipe'}`}</small>
                      <small className="muted">{`${capitalize(parisWhen(challenge.opensAt))} → ${parisWhen(challenge.closesAt)}${challenge.status === 'cancelled' ? '' : challenge.announced ? ' · annoncé' : ` · annonce ${parisWhen(challenge.announceAt)}`}`}</small>
                      {challenge.status !== 'upcoming' && challenge.status !== 'cancelled' && (
                        <small className="muted">{`${playersText(challenge.players)}${challenge.top.length ? ` · ${challenge.top.map((row) => `${rankText(row.rank)} ${row.name} (${row.score.toLocaleString('fr-FR')})`).join(', ')}` : ''}`}</small>
                      )}
                    </span>
                    <Badge tone={dailyStatusTones[challenge.status]}>{dailyStatusLabels[challenge.status]}</Badge>
                    {(challenge.status === 'upcoming' || challenge.status === 'open') && (
                      <span className="lq-lk-actions">
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCancelling(challenge)} aria-label={`Annuler : ${challenge.title}, niveau ${challenge.levelCode}`}>
                          <X size={15} aria-hidden="true" /> Annuler
                        </button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
      {cancelling && (
        <ConfirmDialog title="Annuler ce défi ?" confirm="Annuler le défi" tone="danger" onConfirm={() => { void cancel(cancelling); }}
          onClose={() => setCancelling(null)}>
          <p>{`« ${named(cancelling)} » du niveau ${cancelling.levelCode} ne pourra plus être joué. `}
            {cancelling.announced ? 'Les élèves déjà prévenus reçoivent un avis d’annulation ; les parties terminées ne sont pas classées.' : 'Il n’a pas encore été annoncé : personne n’est prévenu.'}</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

/** Réservoirs des niveaux publiés : contenu et jeux possibles. */
function PoolsCard({ levels }: { levels: DailyAdminLevel[] }) {
  return (
    <Card icon={<Database size={18} />} title="Réservoirs des niveaux"
      description="Tirés des cours publiés et recalculés à chaque nouvelle version : ils nourrissent les jeux du niveau et les défis.">
      {levels.length === 0 ? <p className="gm-muted">Aucun cours publié pour l’instant.</p> : (
        <ul className="lq-lk-list dc-pools">
          {levels.map((level) => (
            <li key={level.levelCode}>
              <span>
                <strong>{`Niveau ${level.levelCode}`}</strong>
                <small className="muted">{level.counts
                  ? `${plural(level.counts.modules, 'module', 'modules')} · ${plural(level.counts.words, 'mot', 'mots')} dont ${plural(level.counts.nouns, 'nom', 'noms')} et ${plural(level.counts.verbs, 'verbe', 'verbes')} · ${plural(level.counts.sentences + level.counts.exerciseSentences, 'phrase', 'phrases')}`
                  : 'Réservoir en préparation.'}</small>
                <small className="muted">{`${gamesText(level.games.length)}${level.builtAt ? ` · mis à jour ${parisWhen(level.builtAt)}` : ''}`}</small>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function SendForm({ token, levels, onScheduled }: {
  token: string; levels: DailyAdminLevel[]; onScheduled: (count: number, opensAt: string) => void;
}) {
  const [chosen, setChosen] = useState<string[]>(() => levels.slice(0, 1).map((level) => level.levelCode));
  const [game, setGame] = useState<DailyGame | 'random'>('random');
  const [length, setLength] = useState<DailyLength>('normal');
  const [when, setWhen] = useState<'now' | 'later'>('now');
  const [date, setDate] = useState(tomorrow);
  const [time, setTime] = useState('17:00');
  const [duration, setDuration] = useState('1440');
  const [preview, setPreview] = useState<{ key: string; data: DailyPreview } | null>(null);
  const [removed, setRemoved] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState<'preview' | 'schedule' | null>(null);
  const [problem, setProblem] = useState('');
  const key = `${[...chosen].sort().join(',')}|${game}|${length}`;
  const shown = preview?.key === key ? preview.data : null;
  const opensAt = useMemo(() => (when === 'now' ? null : parisToIso(date, time)), [when, date, time]);
  const sendable = shown?.drafts.filter((draft) => draft.id) ?? [];
  const short = sendable.filter((draft) => keptOf(draft, removed[draft.id as string] ?? []) < draft.minimum);

  if (levels.length === 0) {
    return (
      <Card icon={<Send size={18} />} title="Envoyer un défi">
        <p className="gm-muted">Aucun cours publié pour l’instant : publiez un niveau dans le catalogue pour y envoyer un défi.</p>
      </Card>
    );
  }

  const toggleLevel = (code: string, on: boolean) => setChosen((current) => (on ? [...new Set([...current, code])] : current.filter((value) => value !== code)));
  const toggleItem = (draftId: string, itemKey: string, keep: boolean) => setRemoved((current) => {
    const list = current[draftId] ?? [];
    return { ...current, [draftId]: keep ? list.filter((value) => value !== itemKey) : [...list, itemKey] };
  });

  async function draw() {
    if (!chosen.length) { setProblem('Choisissez au moins un niveau.'); return; }
    setBusy('preview');
    setProblem('');
    try {
      const data = await previewDaily(token, { levels: chosen, game, length });
      setPreview({ key, data });
      setRemoved({});
    } catch (failure) {
      setProblem(errorText(failure));
    } finally {
      setBusy(null);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!shown) { setProblem('Voyez d’abord le tirage : vous envoyez ce que vous avez vérifié.'); return; }
    if (!sendable.length) { setProblem('Aucun niveau n’a de quoi tirer ce défi : changez de jeu ou de longueur.'); return; }
    if (short.length) { setProblem(`Gardez au moins ${unitsText(short[0].game, short[0].minimum)} au niveau ${short[0].levelCode}.`); return; }
    if (when === 'later' && !opensAt) { setProblem('Indiquez la date et l’heure d’ouverture.'); return; }
    setBusy('schedule');
    setProblem('');
    try {
      const result = await scheduleDaily(token, {
        batchId: shown.batchId, drafts: sendable.map((draft) => ({ id: draft.id as string, removed: removed[draft.id as string] ?? [] })),
        opensAt, durationMinutes: Number(duration),
      });
      setPreview(null);
      setRemoved({});
      onScheduled(result.challenges.length, opensAt ? parisWhen(opensAt) : 'tout de suite');
    } catch (failure) {
      setProblem(errorText(failure));
    } finally {
      setBusy(null);
    }
  }

  const levelOf = (code: string) => levels.find((level) => level.levelCode === code);
  return (
    <Card icon={<Send size={18} />} title="Envoyer un défi"
      description="Aux élèves d’un ou plusieurs niveaux, au nom de LinguaKlar, en plus du défi du jour. Vérifiez le tirage avant de l’envoyer.">
      <form className="dc-form" onSubmit={submit} noValidate>
        <FormSection title="Niveaux" description="Un tirage par niveau, dans les cours publiés de ce niveau.">
          <div className="dc-levels">
            {levels.map((level) => (
              <Checkbox key={level.levelCode} card label={`Niveau ${level.levelCode}`} checked={chosen.includes(level.levelCode)}
                onChange={(on) => toggleLevel(level.levelCode, on)}
                description={level.counts ? `${plural(level.counts.words, 'mot', 'mots')} · ${gamesText(level.games.length)}` : 'Réservoir en préparation'} />
            ))}
          </div>
        </FormSection>
        <FormSection title="Défi">
          <div className="lq-lk-fields dc-fields">
            <SelectField label="Jeu" value={game} onChange={(event) => setGame(event.target.value as DailyGame | 'random')}
              options={[{ value: 'random', label: 'Au hasard (un jeu ou le quiz)' },
                ...dailyGames.map((value) => ({ value, label: value === 'quiz' ? 'Quiz court' : gameLabels[value].label }))]}
              hint={game === 'random' ? 'Un jeu possible au niveau, tiré pour chaque niveau.' : chosen.some((code) => levelOf(code) && !levelOf(code)?.games.includes(game))
                ? 'Un des niveaux choisis n’a pas assez de contenu pour ce jeu : le tirage le dira.' : gameLabels[game].description} />
            <SegmentedField label="Longueur" value={length} onChange={setLength}
              options={(['short', 'normal', 'long'] as DailyLength[]).map((value) => ({ value, label: lengthLabels[value] }))}
              hint={game === 'random' ? 'Celle du jeu tiré : 10 questions pour un quiz normal, 6 paires…' : capitalize(dailyCount(game, length))} />
          </div>
        </FormSection>
        <FormSection title="Ouverture et durée" description="Heure de Paris. Un défi qui ouvre entre 21 h et 8 h est annoncé à 8 h.">
          <RadioList legend="Ouverture" inline value={when} onChange={setWhen}
            options={[{ value: 'now', label: 'Tout de suite' }, { value: 'later', label: 'À une date et une heure' }]} />
          <div className="lq-lk-fields dc-fields dc-when">
            {when === 'later' && (
              <>
                <DateField label="Date" value={date} min={parisDate(Date.now())} onChange={(event) => setDate(event.target.value)} required />
                <TimeField label="Heure" value={time} step={300} onChange={(event) => setTime(event.target.value)} required />
              </>
            )}
            <SelectField label="Durée" value={duration} onChange={(event) => setDuration(event.target.value)} options={durationChoices}
              hint="De 1 heure à 7 jours." />
          </div>
        </FormSection>

        {shown && (
          <section className="dc-preview" aria-label="Tirage du défi">
            <h3>Tirage à vérifier</h3>
            <p className="muted">Décochez ce qui ne convient pas : les élèves joueront exactement ces éléments. Le corrigé n’est visible qu’ici.</p>
            {shown.drafts.map((draft) => (
              <DraftPreview key={draft.levelCode} draft={draft} removed={draft.id ? removed[draft.id] ?? [] : []}
                onToggle={(itemKey, keep) => draft.id && toggleItem(draft.id, itemKey, keep)} />
            ))}
          </section>
        )}
        {problem && <p className="inline-message warning" role="alert">{problem}</p>}
        <FormActions>
          <button type="button" className="btn btn-outline" disabled={busy !== null} onClick={() => { void draw(); }}>
            {shown ? <RefreshCw size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
            {busy === 'preview' ? 'Tirage…' : shown ? 'Tirer à nouveau' : 'Voir le tirage'}
          </button>
          <SubmitButton busy={busy === 'schedule'} busyLabel="Envoi…" icon={<Send size={16} aria-hidden="true" />}
            disabled={!shown || !sendable.length || short.length > 0 || busy !== null}>
            Envoyer le défi
          </SubmitButton>
        </FormActions>
      </form>
    </Card>
  );
}

/** Éléments gardés d'un tirage (paires pour Paires cachées : la clé est la paire). */
const keptOf = (draft: DailyPreviewDraft, removed: string[]) => draft.items.filter((item) => !removed.includes(item.key)).length;
/** « 5 paires », « 1 question », « 3 phrases », « 10 éléments » : ce que compte un tirage. */
const unitsText = (game: DailyGame | null, count: number) => (game === 'memory' ? plural(count, 'paire', 'paires')
  : game === 'quiz' ? plural(count, 'question', 'questions') : game === 'sentence' ? plural(count, 'phrase', 'phrases')
    : game === 'letters' || game === 'longest' ? plural(count, 'tirage', 'tirages') : game === 'anagrams' ? plural(count, 'mot', 'mots')
      : plural(count, 'élément', 'éléments'));

function DraftPreview({ draft, removed, onToggle }: { draft: DailyPreviewDraft; removed: string[]; onToggle: (key: string, keep: boolean) => void }) {
  const kept = keptOf(draft, removed);
  const counted = unitsText(draft.game, kept);
  return (
    <section className="dc-draft" aria-label={`Tirage du niveau ${draft.levelCode}`}>
      <header>
        <h4>{`Niveau ${draft.levelCode}${draft.game ? ` · ${gameLabels[draft.game].label}` : ''}`}</h4>
        {!draft.lacking && <span className={`dc-draft-count${kept < draft.minimum ? ' is-short' : ''}`}>{`À jouer : ${counted} sur ${draft.items.length} · au moins ${draft.minimum}`}</span>}
      </header>
      {draft.lacking ? <Callout tone="warning" title="Rien à tirer à ce niveau"><p>{draft.lacking}</p></Callout> : (
        <ul className="dc-draft-items">
          {draft.items.map((item) => (
            <li key={item.key}>
              <Checkbox label={item.label} description={item.detail ?? undefined} checked={!removed.includes(item.key)}
                onChange={(keep) => onToggle(item.key, keep)} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

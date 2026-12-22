/**
 * Examen de passage côté élève (EVO-017, règle `passage`) : présentation des quatre épreuves, épreuve en cours au
 * chronomètre du serveur (bandeau de temps, une partie à la fois, écoutes comptées, enregistrement de l'oral, remise
 * automatique à zéro), fin d'épreuve, copie remise et résultat par épreuve.
 *
 * Le serveur tient l'échéance de chaque épreuve (`sections[].deadline`) et la limite pour commencer une épreuve prête
 * (`startBy`) : l'écran les affiche, enregistre les réponses au fil de l'eau et remet l'épreuve à zéro. Fermer la page
 * n'arrête rien : après la pause de 10 minutes, Hören ou Schreiben commence seule (l'écran se recharge à l'heure dite).
 * Une épreuve rouverte par le professeur repasse « prête » : l'élève la relance avec les minutes accordées.
 *
 * Les examens blancs (EVO-018, features/practice) réutilisent l'épreuve en cours (`TimedSectionRunner`), le compte à rebours
 * et les écoutes comptées : tentative d'examen blanc (`mock`, routes /assessments/mock-exams), nom de l'examen dans les
 * signalements et actions propres (« Abandonner ») sont passés en paramètres ; le passage garde ses valeurs par défaut.
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import {
  AlarmClock, ArrowLeft, ArrowRight, CalendarClock, Check, CheckCircle2, CircleAlert, ClipboardCheck, Flag, Headphones, Hourglass, ListChecks,
  LoaderCircle, Lock, Play, RotateCcw, Send, ShieldCheck, Timer, Volume2,
} from 'lucide-react';
import { Badge, Dialog } from '../../components/ui';
import { CertificateEquivalences } from '../../components/CertificateEquivalences';
import { Callout, Card, Timeline, useToast, type TimelineEntry } from '../../design/kit';
import { requestApi } from '../../integration/api';
import type { LevelCertificate } from '../../integration/languages';
import { ReportDialog, type ReportDialogTarget } from '../reports/ReportDialog';
import { LessonContent } from './LessonContent';
import { ConsigneText } from './consignes';
import { OralRecorder } from './exams-recorder';
import {
  AttemptHistory, CompetenceIcon, MAX_LISTENS, PASSAGE_NAME, QuestionCard, ResultSummary, SaveIndicator, WordBankPart, WritingPad, competenceTone, dateTime,
  getError, longDay, minutesText, partState, passageMention, passageSections, plural, sectionCompetence, sectionNames, timeOnly,
  type ExamPart, type ExamSummary, type ExamView, type PassageSection, type SaveState,
} from './exams-shared';

/** Délai de dépôt d'un enregistrement après l'échéance de Sprechen (accepté par le serveur). */
const RECORDING_GRACE_SECONDS = 5 * 60;
const WARNINGS = [{ at: 5 * 60, text: 'Plus que 5 minutes' }, { at: 60, text: 'Plus qu’une minute' }];

export const clock = (seconds: number) => {
  const value = Math.max(0, seconds);
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor((value % 3600) / 60);
  const rest = String(value % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${String(minutes).padStart(2, '0')}:${rest}`;
};
export const spokenClock = (seconds: number) => {
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  return minutes >= 1 ? `${plural(minutes, 'minute', 'minutes')} restantes` : 'moins d’une minute restante';
};

/** Secondes avant l'échéance (négatives une fois passée). */
export function useCountdown(deadline: string | null) {
  const compute = useCallback(() => (deadline ? Math.ceil((Date.parse(deadline) - Date.now()) / 1000) : 0), [deadline]);
  const [seconds, setSeconds] = useState(compute);
  useEffect(() => {
    setSeconds(compute());
    const id = window.setInterval(() => setSeconds(compute()), 1000);
    return () => window.clearInterval(id);
  }, [compute]);
  return seconds;
}

// ---------------------------------------------------------------------------------------------------------------------
// Écoutes comptées
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Écoutes comptées par document sonore (média et version) dans la tentative, pas par placement : un même son placé sur
 * deux questions (Hören Teil 1 de B1 et B2) partage ses deux écoutes. Gardées dans le navigateur (rechargement compris).
 */
const listensKey = (examId: string, placement: { assetId: string; assetVersion: number }) =>
  `linguacap.exam-listens.${examId}.${placement.assetId}@${placement.assetVersion}`;
const listenMemory = new Map<string, number>();
const listenSubscribers = new Set<() => void>();
function readListens(key: string) {
  try { return Math.max(0, Number(window.localStorage.getItem(key)) || 0, listenMemory.get(key) ?? 0); } catch { return listenMemory.get(key) ?? 0; }
}
function writeListens(key: string, count: number) {
  listenMemory.set(key, count);
  try { window.localStorage.setItem(key, String(count)); } catch { /* stockage indisponible : le compteur reste en mémoire */ }
  listenSubscribers.forEach((notify) => notify());
}
function useListens(key: string) {
  return useSyncExternalStore((notify) => { listenSubscribers.add(notify); return () => { listenSubscribers.delete(notify); }; }, () => readListens(key));
}

/**
 * Document sonore d'une épreuve : deux écoutes au plus, sans retour en arrière ni pause. Une écoute commencée compte,
 * même si la page est rechargée (compteur gardé dans le navigateur).
 */
function ListeningPlayer({ src, title, storageKey, max }: { src: string; title: string; storageKey: string; max: number }) {
  const audio = useRef<HTMLAudioElement>(null);
  const count = useListens(storageKey);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [failed, setFailed] = useState(false);
  const left = max - count;

  async function listen() {
    const element = audio.current;
    if (!element || playing || left <= 0) return;
    element.currentTime = 0;
    setFailed(false);
    try {
      await element.play();
      writeListens(storageKey, readListens(storageKey) + 1);
    } catch {
      setFailed(true);
    }
  }

  const label = playing ? 'Écoute en cours…' : left <= 0 ? 'Écoutes terminées' : count === 0 ? 'Écouter le document' : left === 1 ? 'Dernière écoute' : 'Écouter à nouveau';
  return (
    <div className={`ev-listen${playing ? ' is-playing' : ''}${left <= 0 && !playing ? ' is-spent' : ''}`}>
      <audio ref={audio} src={src} preload="auto" onPlay={() => setPlaying(true)}
        onEnded={() => { setPlaying(false); setProgress(100); }} onPause={() => setPlaying(false)} onError={() => setFailed(true)}
        onTimeUpdate={(event) => { const { currentTime, duration } = event.currentTarget; setProgress(duration ? (currentTime / duration) * 100 : 0); }} />
      <span className="ev-listen-icon" aria-hidden="true">{playing ? <Volume2 size={20} /> : <Headphones size={20} />}</span>
      <div className="ev-listen-main">
        <strong lang="de">{title}</strong>
        <div className="ev-listen-track" aria-hidden="true"><span style={{ ['--p' as string]: `${playing ? progress : 0}%` }} /></div>
        <span className="ev-listen-count" aria-live="polite">
          {Array.from({ length: max }, (_, index) => <i key={index} className={index < count ? 'is-used' : ''} aria-hidden="true" />)}
          {count === 0 ? `${plural(max, 'écoute possible', 'écoutes possibles')}` : `Écoute ${Math.min(count, max)} sur ${max}`}
        </span>
      </div>
      <button type="button" className="btn btn-outline ev-listen-play" disabled={playing || left <= 0} onClick={() => void listen()}>
        {playing ? <LoaderCircle size={17} className="ev-spin" aria-hidden="true" /> : <Play size={17} aria-hidden="true" />} {label}
      </button>
      {failed && <p className="ev-listen-error" role="alert">Le son n’a pas pu être lu : vérifiez le volume ou rechargez la page. L’écoute n’a pas été comptée.</p>}
    </div>
  );
}

/**
 * Première place d'un document sonore dans la partie (consigne, puis questions dans l'ordre) : le lecteur n'y paraît qu'une
 * fois ; les questions suivantes qui le reprennent renvoient à cette question.
 */
function firstAudioPlace(part: ExamPart, media: string): string | null | undefined {
  const order = [null, ...part.questions.map((question) => question.id)];
  return order.find((questionId) => part.placements.some((placement) => placement.usage === 'audio' && !placement.optionId
    && (placement.questionId ?? null) === questionId && `${placement.assetId}@${placement.assetVersion}` === media));
}

/** Images et documents sonores d'une partie ou d'une question, avec les écoutes comptées (`maxPlays` servi pour Hören). */
function PassageMedia({ part, exam, questionId = null }: { part: ExamPart; exam: ExamView; questionId?: string | null }) {
  const placements = part.placements.filter((placement) => (placement.questionId ?? null) === questionId && !placement.optionId);
  if (!placements.length) return null;
  const max = part.maxPlays ?? MAX_LISTENS;
  return (
    <div className="ev-media">
      {placements.map((placement, index) => {
        const media = `${placement.assetId}@${placement.assetVersion}`;
        const url = exam.media[media];
        if (placement.usage === 'audio') {
          const first = firstAudioPlace(part, media);
          if (first !== questionId) {
            const number = part.questions.findIndex((question) => question.id === first) + 1;
            return <p key={index} className="ev-listen-shared"><Headphones size={16} aria-hidden="true" /> Même document sonore {number ? `qu’à la question ${number}` : 'qu’en début de partie'} : {max === 2 ? 'ses deux écoutes sont communes' : `ses ${max} écoutes sont communes`}.</p>;
          }
        }
        if (!url) return <p key={index} className="ev-media-missing"><CircleAlert size={16} aria-hidden="true" /> Support indisponible : signalez-le.</p>;
        return placement.usage === 'audio'
          ? <div key={index} className="ev-media-audio"><ListeningPlayer src={url} title={placement.caption ?? 'Document sonore'} storageKey={listensKey(exam.id, placement)} max={max} /></div>
          : (
            <figure key={index} className="ev-figure">
              <img src={url} alt={placement.decorative ? '' : placement.alt ?? ''} />
              {placement.caption && <figcaption lang="de">{placement.caption}</figcaption>}
            </figure>
          );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Présentation
// ---------------------------------------------------------------------------------------------------------------------

const RULES = [
  { icon: <Timer size={18} />, title: 'Un chronomètre strict par épreuve', text: 'Il démarre quand vous lancez l’épreuve et continue si vous fermez la page. À zéro, vos réponses enregistrées sont remises.' },
  { icon: <ListChecks size={18} />, title: 'Dans l’ordre', text: 'Lesen, Hören et Schreiben d’une traite : après 10 minutes de pause au plus, l’épreuve suivante commence seule. Sprechen dans les sept jours.' },
  { icon: <Headphones size={18} />, title: 'Deux écoutes par document', text: 'Chaque document sonore s’écoute deux fois au plus, sans retour en arrière.' },
  { icon: <ShieldCheck size={18} />, title: 'Ni aide ni corrigé', text: 'Pas de traduction, d’indice ni de question sur le cours pendant l’examen. Le signalement d’un problème reste possible.' },
];

/** Épreuve rouverte (par le professeur, après un incident) : minutes accordées pour la reprise. */
const reopened = (section: PassageSection) => Boolean(section.reopenedAt);
/** Durée annoncée d'une épreuve prête : les minutes accordées si elle est rouverte. */
const sectionMinutes = (section: PassageSection) => (reopened(section) ? section.extraMinutes : section.minutes);
/** Épreuve écrite enchaînée (Hören, Schreiben) : elle commence seule à la fin de la pause. */
const chained = (section: PassageSection, index: number) => index > 0 && section.section !== 'sprechen' && !reopened(section);

/** Échéance pour commencer une épreuve prête : heure (fin de la pause) ou jour (7 jours). */
function startByText(section: PassageSection, index: number) {
  if (!section.startBy) return '';
  const at = new Date(section.startBy);
  if (chained(section, index)) return `Commence seule à ${timeOnly.format(at)}`;
  return `${reopened(section) ? 'À reprendre' : 'À commencer'} avant le ${longDay.format(at)}`;
}

function SectionState({ section, index, previous }: { section: PassageSection; index: number; previous: PassageSection | undefined }) {
  const extra = reopened(section) ? ` · rouverte (+${section.extraMinutes} min)` : '';
  if (section.status === 'done') {
    const at = section.submittedAt ?? section.closedAt;
    return (
      <span className="ev-section-state is-done">
        <Badge tone="green"><Check size={13} strokeWidth={3} aria-hidden="true" /> Terminée</Badge>
        {!section.startedAt
          ? <small>Non passée</small>
          : at && <small>Remise à {timeOnly.format(new Date(at))}{extra}{section.closedAt && reopened(section) ? ' · reprise non faite' : ''}</small>}
      </span>
    );
  }
  if (section.status === 'running') return <span className="ev-section-state"><Badge tone="blue">En cours</Badge></span>;
  if (section.status === 'ready') {
    return (
      <span className="ev-section-state">
        {reopened(section) ? <Badge tone="violet">Rouverte · {section.extraMinutes} min</Badge> : <Badge tone="blue">À passer</Badge>}
        {section.startBy && <small>{startByText(section, index)}</small>}
      </span>
    );
  }
  return (
    <span className="ev-section-state is-locked">
      <Badge tone="neutral"><Lock size={12} aria-hidden="true" /> Verrouillée</Badge>
      {previous && <small>Après {sectionNames[previous.section].de}</small>}
    </span>
  );
}

/** Pause avant une épreuve écrite enchaînée : temps restant avant qu'elle commence seule. */
export function BreakClock({ startBy }: { startBy: string }) {
  const left = useCountdown(startBy);
  return <span className="ev-break-clock">{clock(left)}</span>;
}

function PassageOverview({ exam, certificates, lastClosed, busy, onStart }: {
  exam: ExamView; certificates: readonly LevelCertificate[]; lastClosed: { section: PassageSection['section']; expired: boolean } | null;
  busy: boolean; onStart: (section: PassageSection) => void;
}) {
  const sections = passageSections(exam);
  const nextIndex = sections.findIndex((section) => section.status === 'ready');
  const next = nextIndex >= 0 ? sections[nextIndex] : undefined;
  const closed = lastClosed ? sections.find((section) => section.section === lastClosed.section) : undefined;
  const level = exam.definition.levelCode;
  const pause = next && next.startBy && chained(next, nextIndex) ? next.startBy : null;
  return (
    <div className="ev-overview">
      {closed && (
        <div className="ev-closed lc-enter" role="status">
          <Callout tone={lastClosed?.expired ? 'warning' : 'success'} title={`Épreuve ${sectionNames[closed.section].de} terminée`}>
            {lastClosed?.expired ? 'Le temps est écoulé : vos réponses enregistrées ont été remises.' : 'Vos réponses sont remises.'}
            {next ? ` Prochaine épreuve : ${sectionNames[next.section].de}, ${minutesText(sectionMinutes(next))}.` : ''}
            {pause ? ` Elle commence seule à ${timeOnly.format(new Date(pause))} si vous ne la lancez pas avant.` : ''}
          </Callout>
        </div>
      )}

      <Card className="ev-sections-card" title="Les quatre épreuves" icon={<ClipboardCheck size={18} />}
        description="Chaque épreuve doit atteindre son seuil de réussite pour valider le niveau.">
        <ol className="ev-sections lc-stagger">
          {sections.map((section, index) => {
            const competence = sectionCompetence(section.section);
            return (
              <li key={section.section} className={`ev-section-item is-${section.status}`}>
                <span className={`ev-icon-tile is-${competenceTone(competence)}`}><CompetenceIcon competence={competence} size={18} /></span>
                <div className="ev-section-name">
                  <strong><span lang="de">{sectionNames[section.section].de}</span></strong>
                  <small>{sectionNames[section.section].fr}</small>
                </div>
                <dl className="ev-section-meta">
                  <div><dt>Durée</dt><dd>{minutesText(section.minutes)}</dd></div>
                  <div><dt>Points</dt><dd>{section.maxPoints}</dd></div>
                  <div><dt>Réussite</dt><dd>{section.passPercent} %</dd></div>
                </dl>
                <SectionState section={section} index={index} previous={sections[index - 1]} />
              </li>
            );
          })}
        </ol>
        {next && (
          <div className="ev-next">
            <div className="ev-next-text">
              <strong>{reopened(next) ? `Épreuve ${sectionNames[next.section].de} rouverte`
                : next.section === 'sprechen' ? 'Dernière épreuve : l’oral'
                  : pause ? <>Pause : {sectionNames[next.section].de} commence dans <BreakClock startBy={pause} /></>
                    : sections.some((section) => section.status === 'done') ? 'Épreuve suivante' : 'Prêt à commencer ?'}</strong>
              <small>{reopened(next)
                ? `Votre professeur l’a rouverte après un incident : ${minutesText(next.extraMinutes)} pour la reprendre, vos réponses enregistrées sont gardées.${next.startBy ? ` À faire avant le ${longDay.format(new Date(next.startBy))}.` : ''}`
                : next.section === 'sprechen'
                  ? `Faites une pause si besoin : Sprechen se passe ${next.startBy ? `avant le ${longDay.format(new Date(next.startBy))}` : 'dans les sept jours'}. Prévoyez un endroit calme et un micro.`
                  : pause
                    ? `À ${timeOnly.format(new Date(pause))}, l’épreuve commence seule et son chronomètre de ${minutesText(next.minutes)} part. Vous pouvez la lancer avant.`
                    : `Le chronomètre de ${minutesText(next.minutes)} démarre au clic et ne s’arrête plus.`}</small>
            </div>
            <button type="button" className="btn btn-primary btn-lg" disabled={busy} onClick={() => onStart(next)}>
              {busy ? <LoaderCircle size={18} className="ev-spin" aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}
              {reopened(next) ? 'Reprendre' : 'Commencer'} l’épreuve {sectionNames[next.section].de} · {minutesText(sectionMinutes(next))}
            </button>
          </div>
        )}
      </Card>

      <Card className="ev-rules" title="Règles de l’examen" icon={<ShieldCheck size={18} />}>
        <ul className="ev-tips lc-stagger">
          {RULES.map((rule) => (
            <li key={rule.title}><span className="ev-icon-tile is-brand" aria-hidden="true">{rule.icon}</span><div><strong>{rule.title}</strong><small>{rule.text}</small></div></li>
          ))}
        </ul>
      </Card>

      <section className="ev-mention" aria-label="Format de l’examen">
        <p>{passageMention}</p>
        {certificates.length > 0 && (
          <CertificateEquivalences certificates={certificates} levelCode={level} variant="list" title={`Niveau ${level} visé par les examens`} disclaimer="indicative" />
        )}
      </section>
    </div>
  );
}

/** Confirmation avant de lancer le chronomètre d'une épreuve, avec ses conseils. */
function StartSectionDialog({ section, busy, onConfirm, onClose }: {
  section: PassageSection; busy: boolean; onConfirm: () => void; onClose: () => void;
}) {
  const name = sectionNames[section.section].de;
  return (
    <Dialog title={reopened(section) ? `Reprendre l’épreuve ${name} ?` : `Commencer l’épreuve ${name} ?`} onClose={onClose}>
      <div className="ev-confirm">
        <Callout tone="warning" title={`${minutesText(sectionMinutes(section))} à partir de maintenant`}>
          {reopened(section) ? 'Vos réponses déjà enregistrées sont gardées. ' : ''}Le chronomètre ne s’arrête plus, même si vous fermez la page. À zéro, vos réponses enregistrées sont remises.
        </Callout>
        {section.strategies && (
          <div className="ev-strategies">
            <p className="ev-part-kicker">Conseils pour {name}</p>
            <LessonContent text={section.strategies} compact />
          </div>
        )}
        <div className="ev-confirm-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Pas maintenant</button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={onConfirm}>
            {busy ? <LoaderCircle size={17} className="ev-spin" aria-hidden="true" /> : <Timer size={17} aria-hidden="true" />} Démarrer le chronomètre
          </button>
        </div>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Épreuve en cours
// ---------------------------------------------------------------------------------------------------------------------

/** Réponses et textes saisis pendant l'épreuve en cours. */
type LocalEdits = { answers: ExamView['answers']; texts: ExamView['texts'] };

/** Vue du serveur complétée par les saisies de l'élève : elles priment sur toute vue arrivée depuis (relecture, dépôt oral). */
function withEdits(exam: ExamView, edits: LocalEdits): ExamView {
  if (!Object.keys(edits.answers).length && !Object.keys(edits.texts).length) return exam;
  const answers = { ...exam.answers };
  for (const [partId, values] of Object.entries(edits.answers)) answers[partId] = { ...answers[partId], ...values };
  return { ...exam, answers, texts: { ...exam.texts, ...edits.texts } };
}

/**
 * Épreuve en cours, au chronomètre du serveur. `mock` : tentative d'examen blanc (défaut : examen de passage) ;
 * `examLabel` : nom de l'examen dans les signalements ; `asideExtra` : action sous le sommaire des parties. Les réponses
 * du serveur (dépôt oral, remise) sont transmises telles quelles à `onExam` et `onClosed`.
 *
 * Saisies de l'élève : gardées par le composant pendant toute l'épreuve et réappliquées sur chaque vue reçue en prop. Une
 * relecture de la tentative ou un dépôt oral arrivé après un choix ne l'efface donc pas, même avant son enregistrement.
 * Les enregistrements partent un par un, dans l'ordre : sur une connexion lente, une sauvegarde plus ancienne ne peut pas
 * atteindre le serveur après une plus récente, et la réponse du PUT n'est jamais réappliquée à l'écran.
 */
function SectionRunner({ token, exam: served, section, onExam, onClosed, onReload, mock = false, examLabel, asideExtra }: {
  token: string; exam: ExamView; section: PassageSection;
  onExam: (exam: ExamView) => void; onClosed: (view: ExamView, expired: boolean) => void; onReload: () => void;
  mock?: boolean; examLabel?: string; asideExtra?: ReactNode;
}) {
  const { pathname } = useLocation();
  const name = sectionNames[section.section].de;
  const [index, setIndex] = useState(0);
  const [save, setSave] = useState<SaveState>({ status: 'idle', at: null });
  const [confirming, setConfirming] = useState(false);
  const [closing, setClosing] = useState(false);
  const [error, setError] = useState('');
  const [report, setReport] = useState<ReportDialogTarget | null>(null);
  const [warning, setWarning] = useState('');
  const edits = useRef<LocalEdits>({ answers: {}, texts: {} });
  const [revision, setRevision] = useState(0);
  const exam = useMemo(() => withEdits(served, edits.current), [served, revision]); // eslint-disable-line react-hooks/exhaustive-deps
  const parts = exam.definition.parts.filter((part) => !part.section || part.section === section.section);
  const latest = useRef(exam);
  const dirty = useRef(false);
  const saveTimer = useRef<number | undefined>(undefined);
  const saving = useRef<Promise<void>>(Promise.resolve());
  const closed = useRef(false);
  const remaining = useCountdown(section.deadline);
  const total = Math.max(1, (section.reopenedAt ? section.extraMinutes : section.minutes) * 60);
  const warned = useRef(WARNINGS.map((item) => remaining <= item.at));
  const speaking = section.section === 'sprechen';
  latest.current = exam;

  const send = useCallback(async () => {
    if (!dirty.current) return;
    dirty.current = false;
    setSave((current) => ({ ...current, status: 'saving' }));
    const current = latest.current;
    try {
      const body = { answers: current.answers, texts: current.texts };
      // Chemins écrits en entier (tests/contract.spec.ts les compare au contrat). Réponse ignorée : l'écran garde ses saisies.
      if (mock) await requestApi<ExamView>(`/assessments/mock-exams/${encodeURIComponent(current.id)}/answers`, token, { method: 'PUT', body });
      else await requestApi<ExamView>(`/assessments/exams/${encodeURIComponent(current.id)}/answers`, token, { method: 'PUT', body });
      // Saisie faite pendant l'envoi : elle reste à enregistrer (la minuterie ou la sauvegarde suivante l'envoie).
      setSave({ status: dirty.current ? 'pending' : 'saved', at: new Date() });
      setError('');
    } catch (failure) {
      setSave((value) => ({ ...value, status: 'error' }));
      setError(getError(failure));
      if ((failure as { status?: number }).status !== 409) dirty.current = true;
    }
  }, [mock, token]);

  /** Enregistre les saisies après les sauvegardes déjà parties (file d'attente : jamais deux PUT en même temps). */
  const flush = useCallback(() => {
    window.clearTimeout(saveTimer.current);
    const next = saving.current.then(send);
    saving.current = next;
    return next;
  }, [send]);

  useEffect(() => () => window.clearTimeout(saveTimer.current), []);

  function update(change: (current: LocalEdits) => LocalEdits) {
    edits.current = change(edits.current);
    const next = withEdits(latest.current, edits.current);
    latest.current = next;
    setRevision((value) => value + 1);
    onExam(next);
    dirty.current = true;
    setSave((current) => ({ ...current, status: 'pending' }));
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => void flush(), 600);
  }
  const answer = (partId: string, questionId: string, optionId: string) =>
    update((current) => ({ ...current, answers: { ...current.answers, [partId]: { ...current.answers[partId], [questionId]: optionId } } }));
  const write = (partId: string, text: string) => update((current) => ({ ...current, texts: { ...current.texts, [partId]: text } }));

  const close = useCallback(async (expired: boolean) => {
    if (closed.current) return;
    closed.current = true;
    setClosing(true);
    setConfirming(false);
    await flush();
    try {
      const id = encodeURIComponent(exam.id);
      // Examen blanc : clé d'idempotence (remise rejouée après une coupure : même réponse).
      const view = mock
        ? await requestApi<ExamView>(`/assessments/mock-exams/${id}/sections/${section.section}/submit`, token, { method: 'POST', idempotencyKey: `${exam.id}-${section.section}-submit` })
        : await requestApi<ExamView>(`/assessments/exams/${id}/sections/${section.section}/submit`, token, { method: 'POST' });
      onClosed(view, expired);
    } catch (failure) {
      // Remise manuelle : on peut réessayer ; remise automatique : la page se recharge (le serveur ferme l'épreuve échue).
      if (!expired) closed.current = false;
      setClosing(false);
      setError(getError(failure));
      if (expired || (failure as { status?: number }).status === 409) onReload();
    }
  }, [exam.id, flush, mock, onClosed, onReload, section.section, token]);

  // Avertissements à 5 min et 1 min, puis remise automatique (Sprechen : après le délai de dépôt).
  useEffect(() => {
    WARNINGS.forEach((item, position) => {
      if (remaining <= item.at && remaining > 0 && !warned.current[position]) {
        warned.current[position] = true;
        setWarning(`${item.text}.`);
      }
    });
    if (remaining <= 0 && !speaking) void close(true);
    if (speaking && remaining <= -RECORDING_GRACE_SECONDS) void close(true);
  }, [remaining, name, speaking, close]);

  const part = parts[Math.min(index, parts.length - 1)];
  const states = parts.map((item) => partState(item, exam));
  const done = states.filter((state) => state.done).length;
  const tone = remaining <= 60 ? 'danger' : remaining <= 5 * 60 ? 'warning' : 'calm';
  const competence = sectionCompetence(section.section);
  // Partie d'examen : signalée sans version de parcours (le service ne la cherche pas dans le catalogue), par son identifiant.
  const reportTarget = (item: ExamPart): ReportDialogTarget => (/^[a-z0-9]+(-[a-z0-9]+)*$/.test(item.id)
    ? { kind: 'activity', context: 'exam',
      activity: { activityId: item.id, title: `${examLabel ?? `${PASSAGE_NAME} ${exam.definition.levelCode}`} · ${name}${item.teil ? ` · Teil ${item.teil}` : ''} · ${item.title}` } }
    : { kind: 'screen', screen: pathname });

  function go(position: number) {
    setIndex(position);
    void flush();
    document.getElementById('exam-runner')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  if (!part) {
    return (
      <div className="ev-runner" id="exam-runner">
        <Callout tone="warning" title="Les parties de l’épreuve n’ont pas pu être chargées">Rechargez la page : le chronomètre continue.</Callout>
        <button type="button" className="btn btn-outline" onClick={onReload}>Recharger</button>
      </div>
    );
  }

  return (
    <div className="ev-runner" id="exam-runner">
      <div className={`ev-timerbar is-${tone}`}>
        <span className={`ev-timer-icon is-${competenceTone(competence)}`} aria-hidden="true"><CompetenceIcon competence={competence} size={17} /></span>
        <span className="ev-timer-section"><strong lang="de">{name}</strong><small>Partie {Math.min(index, parts.length - 1) + 1} sur {parts.length}</small></span>
        <span className="ev-timer-warning" role="alert">{warning && remaining > 0 ? <><AlarmClock size={15} aria-hidden="true" /> {warning}</> : null}</span>
        <span className="ev-timer-clock" role="timer" aria-label={`Temps restant : ${spokenClock(remaining)}`}>
          <Hourglass size={16} aria-hidden="true" />{clock(remaining)}
        </span>
        <span className="ev-timer-track" aria-hidden="true"><span style={{ ['--p' as string]: `${Math.max(0, Math.min(100, (remaining / total) * 100))}%` }} /></span>
      </div>

      {speaking && remaining <= 0 && (
        <div role="alert"><Callout tone="warning" title="Le temps de Sprechen est écoulé">
          Un enregistrement prêt peut encore être envoyé pendant quelques minutes, puis l’épreuve est remise.</Callout></div>
      )}

      <div className="ev-sheet">
        <aside className="ev-aside" aria-label={`Parties de l’épreuve ${name}`}>
          <div className="ev-progress">
            <div><strong>{plural(done, 'partie complète', 'parties complètes')}</strong><small>sur {parts.length} · fin à {section.deadline ? timeOnly.format(new Date(section.deadline)) : '—'}</small></div>
          </div>
          <nav className="ev-partnav" aria-label="Parties">
            <ol>
              {parts.map((item, position) => (
                <li key={item.id}>
                  <button type="button" className={`ev-navitem${states[position].done ? ' is-done' : ''}`} aria-current={item.id === part.id ? 'step' : undefined}
                    onClick={() => go(position)}>
                    <span className="ev-navdot" aria-hidden="true">{states[position].done ? <Check size={14} strokeWidth={3} /> : position + 1}</span>
                    <span className="ev-navtext"><strong>{item.teil ? `Teil ${item.teil} · ` : ''}{item.title}</strong><small>{states[position].label}</small></span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>
          {asideExtra}
        </aside>

        <div className="ev-main">
          <form className="ev-form" onSubmit={(event: FormEvent<HTMLFormElement>) => { event.preventDefault(); if (!closing) setConfirming(true); }}>
            <section className="ev-part lc-enter" key={part.id} aria-labelledby={`part-${part.id}`}>
              <header className="ev-part-head">
                <span className={`ev-part-icon is-${competenceTone(part.competence)}`}><CompetenceIcon competence={part.competence} size={20} /></span>
                <div>
                  <p className="ev-part-kicker">{part.teil ? <span lang="de">{name} · Teil {part.teil}</span> : <><span lang="de">{name}</span> · partie {parts.indexOf(part) + 1}</>} sur {parts.length}</p>
                  <h2 id={`part-${part.id}`} lang="de">{part.title}</h2>
                </div>
                <button type="button" className="btn btn-ghost btn-sm ev-report" onClick={() => setReport(reportTarget(part))}>
                  <Flag size={15} aria-hidden="true" /> Signaler un problème
                </button>
              </header>
              {part.instructions && (
                <div className="ev-instructions">
                  <ConsigneText fr={part.instructions} de={part.instructionsDe} render={(text) => <LessonContent text={text} compact />} />
                </div>
              )}
              <PassageMedia part={part} exam={exam} />
              {part.mode === 'closed' && (part.sharedOptions?.length ? (
                <WordBankPart part={part} exam={exam} onAnswer={(questionId, optionId) => answer(part.id, questionId, optionId)} />
              ) : (
                <div className="ev-questions">
                  {part.questions.map((question, position) => (
                    <QuestionCard key={question.id} part={part} exam={exam} index={position}
                      media={(questionId) => <PassageMedia part={part} exam={exam} questionId={questionId} />}
                      onAnswer={(questionId, optionId) => answer(part.id, questionId, optionId)} />
                  ))}
                </div>
              ))}
              {part.mode === 'written' && (
                <WritingPad value={exam.texts[part.id] ?? ''} save={save} onChange={(text) => write(part.id, text)} />
              )}
              {part.mode === 'oral' && <OralRecorder part={part} exam={exam} token={token} onSaved={onExam} mock={mock} quiet />}
            </section>

            <div className="ev-actionbar ev-runbar">
              {error && <div role="alert"><Callout tone="warning" title="Une action n’a pas abouti">{error}</Callout></div>}
              <div className="ev-actionbar-row">
                <div className="ev-actionbar-info">
                  <strong>{done}/{parts.length} parties complètes</strong>
                  {speaking ? <span className="ev-save"><span>Chaque enregistrement s’envoie à part</span></span> : <SaveIndicator state={save} />}
                </div>
                <div className="ev-runbar-actions">
                  {index > 0 && (
                    <button key="previous" type="button" className="btn btn-ghost" onClick={() => go(index - 1)}><ArrowLeft size={17} aria-hidden="true" /> Partie précédente</button>
                  )}
                  {/* Clés distinctes : le bouton « suivante » ne doit pas devenir le bouton de remise pendant le clic. */}
                  {index < parts.length - 1
                    ? <button key="next" type="button" className="btn btn-primary" onClick={() => go(index + 1)}>Partie suivante <ArrowRight size={17} aria-hidden="true" /></button>
                    : (
                      <button key="finish" type="submit" className="btn btn-primary" disabled={closing}>
                        {closing ? <LoaderCircle size={17} className="ev-spin" aria-hidden="true" /> : <Send size={17} aria-hidden="true" />}
                        {closing ? 'Remise…' : `Terminer l’épreuve ${name}`}
                      </button>
                    )}
                </div>
              </div>
            </div>
          </form>
        </div>
      </div>

      {confirming && (
        <Dialog title={`Terminer l’épreuve ${name} ?`} onClose={() => setConfirming(false)}>
          <div className="ev-confirm">
            <ul className="ev-confirm-list">
              {parts.map((item, position) => (
                <li key={item.id} className={states[position].done ? 'is-done' : 'is-todo'}>
                  {states[position].done ? <CheckCircle2 size={18} aria-hidden="true" /> : <CircleAlert size={18} aria-hidden="true" />}
                  <span><strong lang="de">{item.teil ? `Teil ${item.teil} · ` : ''}{item.title}</strong><small>{states[position].label}</small></span>
                </li>
              ))}
            </ul>
            {done < parts.length
              ? <Callout tone="warning" title={plural(parts.length - done, 'partie incomplète', 'parties incomplètes')}>Une question sans réponse ou une production absente ne rapporte pas de point.</Callout>
              : <Callout tone="success" title="Toutes les parties sont complètes">Votre épreuve est prête à être remise.</Callout>}
            <p className="muted">Temps restant : {clock(remaining)}. Après la remise, vous ne pourrez plus revenir sur cette épreuve et le temps restant n’est pas reporté.</p>
            <div className="ev-confirm-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setConfirming(false)}>Continuer l’épreuve</button>
              <button type="button" className="btn btn-primary" disabled={closing} onClick={() => void close(false)}>
                <Send size={17} aria-hidden="true" /> Remettre l’épreuve</button>
            </div>
          </div>
        </Dialog>
      )}
      {report && <ReportDialog token={token} target={report} onClose={() => setReport(null)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Copie remise et résultat
// ---------------------------------------------------------------------------------------------------------------------

function PassageSubmitted({ exam }: { exam: ExamView }) {
  const items: TimelineEntry[] = passageSections(exam).map((section) => ({
    id: section.section, tone: section.startedAt ? 'success' : 'warning', icon: section.startedAt ? <Check size={14} /> : <CircleAlert size={14} />,
    title: <span><span lang="de">{sectionNames[section.section].de}</span> · {sectionNames[section.section].fr}</span>,
    meta: section.startedAt
      ? `Remise ${section.submittedAt ? `le ${dateTime.format(new Date(section.submittedAt))}` : ''}${section.reopenedAt ? ` · rouverte (+${section.extraMinutes} min)` : ''}`
      : 'Non passée : 0 point',
  }));
  return (
    <div className="ev-submitted is-passage">
      <Card className="ev-waiting" title="Examen remis, correction en cours" icon={<Hourglass size={18} />}
        description="Votre professeur corrige Schreiben et Sprechen ; Lesen et Hören sont déjà notés. Le résultat par épreuve s’affichera ici.">
        <Timeline items={[
          ...items,
          { id: 'grading', title: 'Correction de l’écrit et de l’oral', meta: 'Par votre professeur ou votre correcteur', tone: 'brand', icon: <Hourglass size={14} /> },
          { id: 'result', title: 'Résultat par épreuve', meta: 'Chaque épreuve doit atteindre son seuil', icon: <Flag size={14} /> },
        ]} />
      </Card>
      <Card className="ev-recap" title="Après la correction" icon={<CalendarClock size={18} />}>
        <ul className="ev-tips">
          <li><span className="ev-icon-tile is-brand" aria-hidden="true"><CheckCircle2 size={18} /></span><div><strong>Niveau validé</strong><small>Le niveau suivant de votre parcours s’ouvre.</small></div></li>
          <li><span className="ev-icon-tile is-accent" aria-hidden="true"><RotateCcw size={18} /></span><div><strong>Une épreuve sous le seuil</strong><small>Vous reprenez les activités conseillées, puis vous repassez l’examen avec un autre sujet, sept jours plus tard.</small></div></li>
        </ul>
      </Card>
    </div>
  );
}

/**
 * Tentative d'examen de passage : présentation, épreuve en cours, copie remise ou résultat. `onRetake` ouvre une nouvelle
 * tentative (autre sujet) quand le délai est passé.
 */
export function PassageExam({ token, exam, history, certificates, busy, reviewHref, onExam, onReload, onRetake }: {
  token: string; exam: ExamView; history: ExamSummary[] | null; certificates: readonly LevelCertificate[]; busy: boolean;
  reviewHref: (activityId: string) => string; onExam: (exam: ExamView) => void; onReload: () => void; onRetake: () => void;
}) {
  const toast = useToast();
  const [starting, setStarting] = useState<PassageSection | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [lastClosed, setLastClosed] = useState<{ section: PassageSection['section']; expired: boolean } | null>(null);
  const sections = passageSections(exam);
  const running = sections.find((section) => section.status === 'running');
  // Fin de la pause : le serveur fait commencer l'épreuve écrite suivante ; l'écran se recharge pour l'afficher.
  const readyIndex = sections.findIndex((section) => section.status === 'ready');
  const breakEnd = exam.status === 'in_progress' && !running && readyIndex >= 0 && chained(sections[readyIndex], readyIndex) ? sections[readyIndex].startBy : null;
  // Un seul rechargement par fin de pause (la fonction du parent change à chaque rendu : gardée dans une référence).
  const reload = useRef(onReload);
  useEffect(() => { reload.current = onReload; });
  useEffect(() => {
    if (!breakEnd) return undefined;
    const delay = Date.parse(breakEnd) - Date.now() + 1500;
    if (delay > 24 * 3_600_000) return undefined;
    const id = window.setTimeout(() => reload.current(), Math.max(0, delay));
    return () => window.clearTimeout(id);
  }, [breakEnd]);
  const historyCard = history && history.length > 1 ? <AttemptHistory history={history} currentId={exam.id} /> : null;
  const errorBox = error && <div role="alert"><Callout tone="warning" title="Une action n’a pas abouti">{error}</Callout></div>;

  async function start(section: PassageSection) {
    setPending(true);
    setError('');
    try {
      const view = await requestApi<ExamView>(`/assessments/exams/${encodeURIComponent(exam.id)}/sections/${section.section}/start`, token, { method: 'POST' });
      setStarting(null);
      setLastClosed(null);
      onExam(view);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (failure) {
      setStarting(null);
      setError(getError(failure));
      onReload();
    } finally {
      setPending(false);
    }
  }

  const closed = useCallback((view: ExamView, expired: boolean) => {
    const done = passageSections(view).filter((section) => section.status === 'done').map((section) => section.section);
    const last = done[done.length - 1] ?? null;
    setLastClosed(last ? { section: last, expired } : null);
    setError('');
    onExam(view);
    toast(view.status === 'submitted' ? 'Examen remis. Votre résultat arrivera après la correction.'
      : expired ? 'Temps écoulé : l’épreuve est remise.' : 'Épreuve remise.', expired ? 'warning' : 'success');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [onExam, toast]);

  if (exam.status === 'graded') {
    const latest = history?.[0];
    const isLatest = !latest || latest.id === exam.id;
    const failed = exam.result?.decision === 'to_consolidate';
    const open = !exam.retakeAfter || Date.now() >= Date.parse(exam.retakeAfter);
    return (
      <>
        {errorBox}
        <ResultSummary exam={exam} extra={historyCard} certificates={certificates} reviewHref={reviewHref}
          action={failed && isLatest ? (
            <button type="button" className="btn btn-primary" disabled={busy || !open} onClick={onRetake}>
              {busy ? <LoaderCircle size={17} className="ev-spin" aria-hidden="true" /> : <RotateCcw size={17} aria-hidden="true" />}
              {open ? 'Repasser l’examen avec un autre sujet' : 'Repasser l’examen'}
            </button>
          ) : undefined} />
      </>
    );
  }
  if (exam.status === 'submitted') return <>{errorBox}<PassageSubmitted exam={exam} />{historyCard}</>;
  if (running) {
    return <SectionRunner key={`${running.section}-${running.deadline}`} token={token} exam={exam} section={running} onExam={onExam} onClosed={closed} onReload={onReload} />;
  }
  return (
    <>
      {errorBox}
      <PassageOverview exam={exam} certificates={certificates} lastClosed={lastClosed} busy={pending} onStart={setStarting} />
      {historyCard}
      {starting && <StartSectionDialog section={starting} busy={pending} onConfirm={() => void start(starting)} onClose={() => setStarting(null)} />}
    </>
  );
}

/** Repères de l'en-tête d'un examen de passage (durée des épreuves, seuil, échéance de Sprechen). */
export function passageFacts(exam: ExamView): { label: string; value: ReactNode }[] {
  const sections = passageSections(exam);
  const minutes = sections.reduce((sum, section) => sum + section.minutes, 0);
  const speaking = sections.find((section) => section.section === 'sprechen');
  const speakingBy = speaking?.status === 'ready' && !speaking.reopenedAt ? speaking.startBy ?? exam.dueAt : null;
  return [
    { label: 'Durée des épreuves', value: minutesText(minutes) },
    { label: 'Réussite', value: `${exam.definition.passPercent} % par épreuve` },
    exam.status === 'in_progress' && speakingBy
      ? { label: 'Sprechen avant le', value: longDay.format(new Date(speakingBy)) }
      : { label: 'Épreuves', value: sections.length },
    exam.submittedAt
      ? { label: 'Remis', value: dateTime.format(new Date(exam.submittedAt)) }
      : { label: 'Ouvert le', value: dateTime.format(new Date(exam.startedAt)) },
  ];
}

/** Épreuve en cours au chronomètre du serveur, partagée avec les examens blancs (EVO-018). */
export { SectionRunner as TimedSectionRunner, PassageMedia };

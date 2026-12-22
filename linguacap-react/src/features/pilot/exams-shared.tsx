/**
 * Évaluations (bilan intermédiaire, examen de fin de niveau du cours, examen de passage) : types de l'API, libellés et
 * composants communs à l'élève et à la correction (supports de l'épreuve, copie écrite, réponses fermées, banque de mots,
 * résultat détaillé, historique). Les examens blancs (EVO-018, features/practice) réutilisent ces composants.
 *
 * Examen de passage (EVO-017, règle `passage`) : une variante scellée tirée à l'ouverture (« Sujet B »), quatre épreuves
 * (Lesen, Hören, Schreiben, Sprechen) au chronomètre tenu par le serveur (`sections` : échéance, état, minutes ajoutées
 * après un incident), seuil de réussite par épreuve, nouvel essai après `retakeAfter`. Les champs sont facultatifs : une
 * tentative de la règle `course` (examen de fin de niveau du cours, repli) ne les porte pas.
 */
import { useId, useRef, type ReactNode } from 'react';
import type { CertificationSection } from '../../integration/practice';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, BarChart3, BookOpen, CalendarClock, Check, CheckCircle2, ChevronRight, CircleX, CloudCheck, Headphones, History, Hourglass,
  ImageOff, LoaderCircle, MessageSquareQuote, Mic, PenLine, RotateCcw, Trophy, type LucideIcon,
} from 'lucide-react';
import { Badge, EmptyState, type BadgeTone } from '../../components/ui';
import { AudioPlayer, Card, ProgressRing, Timeline, type TimelineEntry } from '../../design/kit';
import { CertificateEquivalences } from '../../components/CertificateEquivalences';
import type { LevelCertificate } from '../../integration/languages';
import { Consigne } from './consignes';

export type ExamKind = 'midterm' | 'final';
export type Mode = 'closed' | 'written' | 'oral';
export interface ExamOption { id: string; label: string }
/** promptDe (EVO-128) : énoncé en allemand, absent sans version allemande. */
export interface ExamQuestion { id: string; prompt: string; promptDe?: string | null; options: ExamOption[] }
export interface ExamPlacement { assetId: string; assetVersion: number; usage: 'illustration' | 'audio'; alt: string | null; caption: string | null; decorative: boolean; questionId: string | null; optionId: string | null }
export interface ExamPart {
  id: string; competence: string; mode: Mode; title: string; instructions: string;
  /** EVO-128 : paragraphes de tête de la consigne en allemand (absents sans version allemande). */
  instructionsDe?: string | null;
  questions: ExamQuestion[]; criteria: { id: string; label: string; maxPoints: number }[]; placements: ExamPlacement[];
  /** Examen de passage : épreuve, numéro de partie (« Teil 2 ») et points de la partie. */
  section?: CertificationSection; teil?: number; maxPoints?: number;
  /** Examen blanc (EVO-020) : compétence notée de la partie (Leseverstehen, Sprachbausteine…). */
  skill?: string;
  /** Examen blanc, Sprachbausteine : banque de mots commune (15 au plus) ; chaque question y choisit sa réponse. */
  sharedOptions?: ExamOption[];
  /**
   * Hören : écoutes permises de chaque son de la partie (2), comptées par média (assetId et version), pas par placement.
   * Les bornes des productions (mots, caractères, secondes) ne sont que dans `instructions`.
   */
  maxPlays?: number;
}
export interface Score { points: number; max: number; percent: number }
/** Règle de décision : `course` (examen de fin de niveau du cours, seuil global) ou `passage` (variante scellée, seuil par épreuve). */
export type ExamRule = 'course' | 'passage';
export type SectionStatus = 'locked' | 'ready' | 'running' | 'done';
/** Épreuve d'une variante d'examen de passage (structure identique entre variantes d'un niveau). */
export interface ExamSectionDef {
  section: CertificationSection; label: string; minutes: number; maxPoints: number; passPercent: number;
  /** Conseils de l'épreuve, texte balisé comme une consigne. */
  strategies: string;
}
/**
 * Chronomètre d'une épreuve, tenu par le serveur : `deadline` fixée au début (durée, ou `extraMinutes` après une
 * réouverture). `startBy` : limite pour commencer une épreuve prête (Lesen et Sprechen : 7 jours ; Hören et Schreiben :
 * fin de la pause de 10 minutes, après quoi l'épreuve commence seule ; épreuve rouverte : 7 jours). `closedAt` : fermeture
 * d'une épreuve rouverte non reprise. `reopenReason` n'est servi qu'au personnel. Points, pourcentage et réussite
 * n'apparaissent qu'après la correction.
 */
export interface ExamSectionState {
  section: CertificationSection; minutes: number; status: SectionStatus; startedAt: string | null; deadline: string | null;
  submittedAt: string | null; extraMinutes: number;
  startBy?: string | null; reopenedAt?: string | null; reopenReason?: string | null; closedAt?: string | null;
  /** Libellé, points et seuil de l'épreuve portés aussi par l'état (la définition servie à l'élève peut ne pas les donner). */
  label?: string; maxPoints?: number | null; passPercent?: number | null;
  points?: number; max?: number; percent?: number; passed?: boolean;
}
/** Points d'une partie dans le résultat d'une épreuve (`id` côté service ; `partId` accepté). */
export interface SectionScorePart { id?: string; partId?: string; title: string; teil: number | null; points: number; max: number; percent?: number }
export const scorePartId = (part: SectionScorePart) => part.id ?? part.partId ?? '';
/** Résultat d'une épreuve (points de la grille et des questions fermées), et de chacune de ses parties. */
export interface SectionScore {
  section: CertificationSection; points: number; max: number; percent: number; passed: boolean;
  parts?: SectionScorePart[];
}
export interface ExamView {
  id: string; enrollmentId: string; learnerId: string; kind: ExamKind; number: number; status: 'in_progress' | 'submitted' | 'graded';
  definition: {
    title: string; description: string; passPercent: number; levelCode: string; parts: ExamPart[];
    /** Examen de passage : les quatre épreuves de la variante, dans l'ordre. */
    sections?: ExamSectionDef[];
  };
  answers: Record<string, Record<string, string>>; texts: Record<string, string>;
  recordings: { partId: string; productionId: string; mimeType: string; url: string | null }[];
  media: Record<string, string>; closedScores: Record<string, Score> | null; dueAt: string | null; startedAt: string;
  submittedAt: string | null; onTime: boolean; canGrade: boolean;
  result: null | {
    scores: Record<string, Score>; percent: number; decision: 'validated' | 'to_consolidate' | 'completed';
    review: { activityId: string; title: string; moduleTitle: string }[] | null; feedback: string | null;
    comments: Record<string, string>; gradedAt: string | null;
    /** Examen de passage : points et pourcentage par épreuve (réussite si chacune atteint son seuil). */
    sectionScores?: SectionScore[];
  };
  /** Absent = `course`. */
  rule?: ExamRule;
  /** « Sujet B » : variante tirée à l'ouverture (jamais le contenu des autres). */
  variantLabel?: string | null;
  /** Chronomètres des épreuves, dans l'ordre Lesen, Hören, Schreiben, Sprechen. */
  sections?: ExamSectionState[];
  /** Échec : nouvel essai possible à partir de cette date (7 jours après la correction). */
  retakeAfter?: string | null;
}
export interface ExamSummary {
  id: string; kind: ExamKind; number: number; status: ExamView['status']; title: string; startedAt: string;
  submittedAt: string | null; dueAt: string | null; gradedAt: string | null; onTime: boolean; percent: number | null;
  decision: 'validated' | 'to_consolidate' | 'completed' | null;
  rule?: ExamRule; variantLabel?: string | null; retakeAfter?: string | null;
  /** Examen de passage corrigé : résultat par épreuve (null sinon). */
  sectionScores?: SectionScore[] | null;
}
export interface Reservation { id: string; uploadUrl: string | null; maxBytes: number }
export interface QueueItem {
  id: string; learnerId: string; learnerName: string; kind: ExamKind; number: number; levelCode: string | null; title: string;
  submittedAt: string; dueAt: string | null; onTime: boolean;
  rule?: ExamRule; variantLabel?: string | null;
}

/** « Examen blanc » désigne désormais les examens libres de l'espace exercices (EVO-018, décision 11 du plan vague 4). */
export const examNames: Record<ExamKind, string> = { midterm: 'Bilan intermédiaire', final: 'Examen de fin de niveau' };
export const PASSAGE_NAME = 'Examen de passage';
/** Mention des formats imités (décision Q18 de P2), sur la présentation de l'examen de passage. */
export const passageMention = 'Format de type Goethe-Zertifikat, telc, ÖSD. LinguaKlar n’est affilié à aucun organisme certificateur.';
/** Délai entre deux essais et fenêtre de Sprechen (Q10, Q13). */
export const RETAKE_DAYS = 7;
/** Écoutes permises par document sonore pendant une épreuve (Q13). */
export const MAX_LISTENS = 2;
/** Réouverture sur incident : de 1 à 30 minutes, une fois par épreuve (Q13). */
export const REOPEN_LIMITS = { min: 1, max: 30 } as const;

export const isPassage = (exam: { rule?: ExamRule } | null | undefined) => exam?.rule === 'passage';
/** Nom de l'évaluation : « Examen de passage » (règle `passage`), sinon le bilan ou l'examen de fin de niveau. */
export const examName = (exam: { kind: ExamKind; rule?: ExamRule }) => (exam.rule === 'passage' ? PASSAGE_NAME : examNames[exam.kind]);
/** Ordre des épreuves (Lesen, Hören, Schreiben, Sprechen). */
export const SECTION_ORDER: readonly CertificationSection[] = ['lesen', 'hoeren', 'schreiben', 'sprechen'];
export const sectionNames: Record<CertificationSection, { de: string; fr: string }> = {
  lesen: { de: 'Lesen', fr: 'Compréhension écrite' },
  hoeren: { de: 'Hören', fr: 'Compréhension orale' },
  schreiben: { de: 'Schreiben', fr: 'Production écrite' },
  sprechen: { de: 'Sprechen', fr: 'Production orale' },
};
const sectionCompetences: Record<CertificationSection, string> = {
  lesen: 'lecture', hoeren: 'ecoute', schreiben: 'expression-ecrite', sprechen: 'expression-orale',
};
/** Compétence d'une épreuve (icône et teinte partagées avec les parties). */
export const sectionCompetence = (section: CertificationSection) => sectionCompetences[section];
export const longDay = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
/** « 1 h 05 », « 40 min ». */
export function minutesText(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? ` ${String(rest).padStart(2, '0')}` : ''}`;
}
/** Épreuves d'une tentative de passage, structure et chronomètre réunis, dans l'ordre. */
export function passageSections(exam: ExamView) {
  const states = exam.sections ?? [];
  const defs = exam.definition.sections ?? [];
  return SECTION_ORDER.flatMap((section) => {
    const state = states.find((item) => item.section === section);
    const def = defs.find((item) => item.section === section);
    if (!state && !def) return [];
    return [{
      section, label: def?.label ?? state?.label ?? `${sectionNames[section].de} · ${sectionNames[section].fr}`, minutes: state?.minutes ?? def?.minutes ?? 0,
      maxPoints: def?.maxPoints ?? state?.maxPoints ?? 0, passPercent: def?.passPercent ?? state?.passPercent ?? exam.definition.passPercent,
      strategies: def?.strategies ?? '',
      status: state?.status ?? 'locked', startedAt: state?.startedAt ?? null, deadline: state?.deadline ?? null,
      submittedAt: state?.submittedAt ?? null, extraMinutes: state?.extraMinutes ?? 0,
      startBy: state?.startBy ?? null, reopenedAt: state?.reopenedAt ?? null, reopenReason: state?.reopenReason ?? null, closedAt: state?.closedAt ?? null,
    }];
  });
}
export type PassageSection = ReturnType<typeof passageSections>[number];
export const competenceNames: Record<string, string> = {
  lecture: 'Lecture', ecoute: 'Écoute', 'expression-ecrite': 'Expression écrite', 'expression-orale': 'Expression orale',
};
const competenceIcons: Record<string, LucideIcon> = { lecture: BookOpen, ecoute: Headphones, 'expression-ecrite': PenLine, 'expression-orale': Mic };
const competenceTones: Record<string, string> = { lecture: 'brand', ecoute: 'violet', 'expression-ecrite': 'accent', 'expression-orale': 'success' };
export const decisions = {
  validated: { label: 'Validé dans LinguaKlar', tone: 'green' as BadgeTone, color: 'var(--brand)', icon: Trophy, kind: 'success' },
  to_consolidate: { label: 'À consolider', tone: 'amber' as BadgeTone, color: 'var(--warning)', icon: RotateCcw, kind: 'warning' },
  completed: { label: 'Bilan corrigé', tone: 'neutral' as BadgeTone, color: 'var(--ink-2)', icon: CheckCircle2, kind: 'brand' },
};
export const dateTime = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
export const shortDate = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
export const timeOnly = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
const relative = new Intl.RelativeTimeFormat('fr-FR', { numeric: 'auto' });

export function getError(error: unknown) {
  return error instanceof Error && error.name !== 'TimeoutError' ? error.message : 'Le service est momentanément indisponible. Réessayez.';
}

/** « hier », « dans 3 jours », « il y a 2 heures » : délai lisible avant une échéance ou depuis une remise. */
export function fromNow(iso: string) {
  const minutes = Math.round((new Date(iso).getTime() - Date.now()) / 60000);
  if (Math.abs(minutes) < 60) return relative.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return relative.format(hours, 'hour');
  return relative.format(Math.round(hours / 24), 'day');
}

export const countWords = (text: string) => (text.trim() ? text.trim().split(/\s+/).length : 0);
export const plural = (count: number, one: string, many: string) => `${count} ${count > 1 ? many : one}`;

export function CompetenceIcon({ competence, size = 18 }: { competence: string; size?: number }) {
  const Icon = competenceIcons[competence] ?? BookOpen;
  return <Icon size={size} aria-hidden="true" />;
}

export const competenceTone = (competence: string) => competenceTones[competence] ?? 'brand';

/** Avancement d'une partie pendant la tentative (réponses, nombre de mots, enregistrement déposé). */
export function partState(part: ExamPart, exam: ExamView) {
  if (part.mode === 'closed') {
    const answered = part.questions.filter((question) => exam.answers[part.id]?.[question.id]).length;
    const total = part.questions.length;
    return { done: answered === total, started: answered > 0, label: total ? `${answered}/${total} ${total > 1 ? 'réponses' : 'réponse'}` : 'Aucune question' };
  }
  if (part.mode === 'written') {
    const words = countWords(exam.texts[part.id] ?? '');
    return { done: words > 0, started: words > 0, label: words ? plural(words, 'mot', 'mots') : 'À rédiger' };
  }
  const saved = exam.recordings.some((recording) => recording.partId === part.id);
  return { done: saved, started: saved, label: saved ? 'Enregistrement envoyé' : 'À enregistrer' };
}

export function statusBadge(exam: { status: ExamView['status']; decision?: ExamSummary['decision']; rule?: ExamRule }) {
  if (exam.status === 'in_progress') return <Badge tone="blue">En cours</Badge>;
  if (exam.status === 'submitted') return <Badge tone="amber">En attente de correction</Badge>;
  if (exam.rule === 'passage' && exam.decision === 'validated') return <Badge tone="green">Niveau validé</Badge>;
  if (exam.rule === 'passage' && exam.decision === 'to_consolidate') return <Badge tone="amber">À repasser</Badge>;
  const decision = exam.decision ? decisions[exam.decision] : decisions.completed;
  return <Badge tone={decision.tone}>{decision.label}</Badge>;
}

/** Images et sons d'une partie, d'une question ou d'un choix de réponse. */
export function ExamMedia({ part, exam, questionId = null }: { part: ExamPart; exam: ExamView; questionId?: string | null }) {
  const placements = part.placements.filter((placement) => (placement.questionId ?? null) === questionId && !placement.optionId);
  if (!placements.length) return null;
  return (
    <div className="ev-media">
      {placements.map((placement, index) => {
        const url = exam.media[`${placement.assetId}@${placement.assetVersion}`];
        if (!url) return <p key={index} className="ev-media-missing"><ImageOff size={16} aria-hidden="true" /> Support disponible pendant la tentative.</p>;
        return placement.usage === 'audio'
          ? <div key={index} className="ev-media-audio ev-audio"><AudioPlayer src={url} title={placement.caption ?? 'Document sonore'} /></div>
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

// Saisie pendant une tentative ----------------------------------------------------------------------------------------

export type SaveState = { status: 'idle' | 'pending' | 'saving' | 'saved' | 'error'; at: Date | null };
const UMLAUTS = ['ä', 'ö', 'ü', 'ß', 'Ä', 'Ö', 'Ü'];
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** État de l'enregistrement automatique des réponses. */
export function SaveIndicator({ state }: { state: SaveState }) {
  const busy = state.status === 'pending' || state.status === 'saving';
  const text = busy ? 'Enregistrement…'
    : state.status === 'saved' && state.at ? `Enregistré à ${timeOnly.format(state.at)}`
    : state.status === 'error' ? 'Échec de l’enregistrement'
    : 'Enregistrement automatique';
  const Icon = busy ? LoaderCircle : state.status === 'error' ? AlertTriangle : CloudCheck;
  return (
    <span className={`ev-save is-${state.status}`}>
      <Icon size={15} aria-hidden="true" /><span>{text}</span>
    </span>
  );
}

/** Question fermée : carte avec la consigne, ses supports et des choix en tuiles. */
export function QuestionCard({ part, exam, index, onAnswer, media }: {
  part: ExamPart; exam: ExamView; index: number; onAnswer: (questionId: string, optionId: string) => void;
  /** Supports de la question (examen de passage : écoutes comptées). */
  media?: (questionId: string) => ReactNode;
}) {
  const question = part.questions[index];
  const chosen = exam.answers[part.id]?.[question.id];
  return (
    <div className={`ev-question${chosen ? ' is-answered' : ''}`}>
      <fieldset>
        <legend><span className="ev-q-head"><span className="ev-q-num">{index + 1}</span><span className="ev-q-prompt"><Consigne fr={question.prompt} de={question.promptDe} /></span></span></legend>
        {media ? media(question.id) : <ExamMedia part={part} exam={exam} questionId={question.id} />}
        <div className="ev-choices">
          {question.options.map((option, position) => {
            const picture = part.placements.find((placement) => placement.questionId === question.id && placement.optionId === option.id && placement.usage === 'illustration');
            const url = picture ? exam.media[`${picture.assetId}@${picture.assetVersion}`] : undefined;
            return (
              <label key={option.id} className={`ev-choice${url ? ' has-picture' : ''}`}>
                <input type="radio" name={`${part.id}-${question.id}`} checked={chosen === option.id} onChange={() => onAnswer(question.id, option.id)} />
                {url && <img src={url} alt={picture?.decorative ? '' : picture?.alt ?? ''} />}
                <span className="ev-choice-key" aria-hidden="true">{LETTERS[position] ?? position + 1}</span>
                <span className="ev-choice-text">{option.label}</span>
                <span className="ev-choice-check" aria-hidden="true"><Check size={14} strokeWidth={3} /></span>
              </label>
            );
          })}
        </div>
      </fieldset>
    </div>
  );
}

/**
 * Banque de mots partagée (Sprachbausteine, examens blancs EVO-020) : la liste commune s'affiche une fois au-dessus des trous
 * (collante pendant le défilement), chaque trou a sa liste déroulante ; un mot déjà placé reste choisissable, mais il est
 * barré dans la banque et signalé dans les autres listes.
 */
export function WordBankPart({ part, exam, onAnswer }: { part: ExamPart; exam: ExamView; onAnswer: (questionId: string, optionId: string) => void }) {
  const options = part.sharedOptions ?? [];
  const chosen = exam.answers[part.id] ?? {};
  const used = new Map<string, number>();
  for (const value of Object.values(chosen)) if (value) used.set(value, (used.get(value) ?? 0) + 1);
  const answered = part.questions.filter((question) => chosen[question.id]).length;
  return (
    <div className="ev-wordbank-part">
      <div className="ev-wordbank" role="group" aria-label={`Banque de mots : ${options.length} mots pour ${part.questions.length} trous`}>
        <p className="ev-wordbank-head"><strong lang="de">Wörter</strong><span>{answered}/{part.questions.length} trous remplis</span></p>
        <ul className="ev-wordbank-list" lang="de">
          {options.map((option, position) => (
            <li key={option.id} className={used.has(option.id) ? 'is-used' : undefined}>
              <span className="ev-wordbank-key" aria-hidden="true">{LETTERS[position] ?? position + 1}</span>{option.label}
              {used.has(option.id) && <span className="sr-only"> (déjà placé)</span>}
            </li>
          ))}
        </ul>
      </div>
      <ol className="ev-gaps">
        {part.questions.map((question, index) => {
          const value = chosen[question.id] ?? '';
          const id = `${part.id}-${question.id}`;
          return (
            <li key={question.id} className={`ev-gap${value ? ' is-answered' : ''}`}>
              <label htmlFor={id}><span className="ev-q-num">{index + 1}</span><span className="ev-gap-prompt"><Consigne fr={question.prompt} de={question.promptDe} /></span></label>
              <select id={id} lang="de" value={value} onChange={(event) => onAnswer(question.id, event.target.value)}>
                <option value="">Choisir un mot…</option>
                {options.map((option, position) => {
                  const elsewhere = (used.get(option.id) ?? 0) - (value === option.id ? 1 : 0) > 0;
                  return <option key={option.id} value={option.id}>{LETTERS[position] ?? position + 1}. {option.label}{elsewhere ? ' · déjà placé' : ''}</option>;
                })}
              </select>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Zone d'écriture : grand champ, caractères allemands, compteur de mots et enregistrement automatique visible. */
export function WritingPad({ value, onChange, save }: { value: string; onChange: (text: string) => void; save: SaveState }) {
  const id = useId();
  const area = useRef<HTMLTextAreaElement>(null);
  const words = countWords(value);
  function insert(character: string) {
    const field = area.current;
    if (!field) return;
    const start = field.selectionStart ?? value.length;
    const end = field.selectionEnd ?? value.length;
    onChange(`${value.slice(0, start)}${character}${value.slice(end)}`.slice(0, 8000));
    requestAnimationFrame(() => { field.focus(); field.setSelectionRange(start + 1, start + 1); });
  }
  return (
    <div className="ev-writer">
      <div className="ev-writer-head">
        <label htmlFor={id}>Votre texte</label>
        <div className="ev-umlauts" role="group" aria-label="Caractères allemands">
          {UMLAUTS.map((character) => (
            <button key={character} type="button" lang="de" onMouseDown={(event) => event.preventDefault()} onClick={() => insert(character)}
              aria-label={`Insérer ${character}`}>{character}</button>
          ))}
        </div>
      </div>
      <textarea ref={area} id={id} rows={10} maxLength={8000} lang="de" value={value} aria-describedby={`${id}-count`}
        placeholder="Schreiben Sie hier …" onChange={(event) => onChange(event.target.value)} />
      <div className="ev-writer-foot" id={`${id}-count`}>
        <span className="ev-words"><b>{words}</b> {words > 1 ? 'mots' : 'mot'}</span>
        <span className="ev-chars">{value.length} / 8000 caractères</span>
        <SaveIndicator state={save} />
      </div>
    </div>
  );
}

/** Production écrite de l'élève, présentée comme une copie (une ligne de texte par paragraphe). */
export function ProductionText({ text, empty = 'Aucun texte remis.' }: { text: string; empty?: string }) {
  const lines = text.replace(/\r/g, '').split('\n');
  if (!text.trim()) return <p className="ev-paper-empty">{empty}</p>;
  return <div className="ev-paper-text" lang="de">{lines.map((line, index) => (line.trim() ? <p key={index}>{line}</p> : <span key={index} className="ev-paper-gap" />))}</div>;
}

/** Réponses choisies aux questions fermées (lecture seule). */
export function ClosedAnswers({ part, exam }: { part: ExamPart; exam: ExamView }) {
  return (
    <ol className="ev-answers">
      {part.questions.map((question, index) => {
        const chosen = (question.options.length ? question.options : part.sharedOptions ?? []).find((option) => option.id === exam.answers[part.id]?.[question.id]);
        return (
          <li key={question.id}>
            <span className="ev-q-num" aria-hidden="true">{index + 1}</span>
            <div><p><Consigne fr={question.prompt} de={question.promptDe} /></p>{chosen ? <strong>{chosen.label}</strong> : <em>Sans réponse</em>}</div>
          </li>
        );
      })}
    </ol>
  );
}

/** Scores par compétence en barres horizontales, avec le seuil de réussite. */
function ScoreBars({ scores, passPercent }: { scores: Record<string, Score>; passPercent: number }) {
  const entries = Object.entries(scores);
  if (!entries.length) return <p className="muted">Aucun score détaillé.</p>;
  return (
    <div className="ev-scores-wrap">
      <ul className="ev-scores lc-stagger">
        {entries.map(([competence, score]) => (
          <li key={competence} className={score.percent >= passPercent ? 'is-pass' : 'is-low'}>
            <span className={`ev-icon-tile is-${competenceTone(competence)}`}><CompetenceIcon competence={competence} size={17} /></span>
            <div className="ev-score-main">
              <div className="ev-score-head">
                <strong>{competenceNames[competence] ?? competence}</strong>
                <span>{score.points} / {score.max} pts · <b>{score.percent} %</b></span>
              </div>
              <div className="ev-score-track" aria-hidden="true">
                <span style={{ ['--v' as string]: `${Math.max(2, Math.min(100, score.percent))}%` }} />
                <i style={{ ['--t' as string]: `${passPercent}%` }} />
              </div>
            </div>
          </li>
        ))}
      </ul>
      <p className="ev-scores-legend"><i aria-hidden="true" /> Seuil de réussite : {passPercent} %</p>
    </div>
  );
}

/** Examen de passage : points et pourcentage par épreuve, puis par partie, avec le seuil de chaque épreuve. */
export function SectionScores({ exam }: { exam: ExamView }) {
  const scores = exam.result?.sectionScores ?? [];
  const defs = exam.definition.sections ?? [];
  if (!scores.length) return <p className="muted">Aucun score détaillé.</p>;
  return (
    <div className="ev-scores-wrap">
      <ul className="ev-scores ev-section-scores lc-stagger">
        {SECTION_ORDER.flatMap((section) => scores.filter((score) => score.section === section)).map((score) => {
          const pass = defs.find((item) => item.section === score.section)?.passPercent
            ?? exam.sections?.find((item) => item.section === score.section)?.passPercent ?? exam.definition.passPercent;
          const competence = sectionCompetence(score.section);
          return (
            <li key={score.section} className={score.passed ? 'is-pass' : 'is-low'}>
              <span className={`ev-icon-tile is-${competenceTone(competence)}`}><CompetenceIcon competence={competence} size={17} /></span>
              <div className="ev-score-main">
                <div className="ev-score-head">
                  <strong lang="de">{sectionNames[score.section].de}<small className="ev-score-fr" lang="fr">{sectionNames[score.section].fr}</small></strong>
                  <span>{score.points} / {score.max} pts · <b>{score.percent} %</b></span>
                </div>
                <div className="ev-score-track" aria-hidden="true">
                  <span style={{ ['--v' as string]: `${Math.max(2, Math.min(100, score.percent))}%` }} />
                  <i style={{ ['--t' as string]: `${pass}%` }} />
                </div>
                <p className={`ev-section-verdict ${score.passed ? 'is-pass' : 'is-low'}`}>
                  {score.passed ? <CheckCircle2 size={14} aria-hidden="true" /> : <CircleX size={14} aria-hidden="true" />}
                  {score.passed ? `Épreuve réussie (seuil ${pass} %)` : `Sous le seuil de ${pass} %`}
                </p>
                {score.parts && score.parts.length > 0 && (
                  <ul className="ev-part-scores">
                    {score.parts.map((part) => (
                      <li key={scorePartId(part)}><span>{part.teil ? `Teil ${part.teil} · ` : ''}{part.title}</span><b>{part.points} / {part.max}</b></li>
                    ))}
                  </ul>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="ev-scores-legend"><i aria-hidden="true" /> Seuil de réussite de chaque épreuve</p>
    </div>
  );
}

function Paragraphs({ text }: { text: string }) {
  return <>{text.split(/\n+/).filter((line) => line.trim()).map((line, index) => <p key={index}>{line}</p>)}</>;
}

/**
 * Résultat d'une tentative corrigée : décision mise en avant, score global, scores par compétence, retours du correcteur
 * et activités à revoir. `extra` s'ajoute à la grille (historique des tentatives, par exemple).
 */
export function ResultSummary({ exam, action, reviewHref, extra, certificates, audience = 'learner' }: {
  exam: ExamView; action?: ReactNode; reviewHref?: (activityId: string) => string; extra?: ReactNode;
  /** Examen de passage validé : équivalences indicatives du niveau (EVO-019). */
  certificates?: readonly LevelCertificate[];
  /** `staff` : phrases à la troisième personne (correction, fiche élève). */
  audience?: 'learner' | 'staff';
}) {
  if (!exam.result) return null;
  const result = exam.result;
  const passage = isPassage(exam);
  const decision = decisions[result.decision];
  const DecisionIcon = decision.icon;
  const pass = exam.definition.passPercent;
  const level = exam.definition.levelCode;
  const failed = (result.sectionScores ?? []).filter((score) => !score.passed);
  const failedText = failed.map((score) => `${sectionNames[score.section].de} (${score.percent} %)`).join(', ');
  const retake = exam.retakeAfter ? longDay.format(new Date(exam.retakeAfter)) : null;
  const staff = audience === 'staff';
  const sentence = passage
    ? result.decision === 'validated'
      ? staff ? `Chaque épreuve atteint son seuil : le niveau ${level} de LinguaKlar est validé.`
        : `Vous avez validé le niveau ${level} de LinguaKlar : chaque épreuve atteint son seuil de réussite. Bravo !`
      : `${failed.length > 1 ? 'Épreuves sous le seuil' : 'Épreuve sous le seuil'} : ${failedText || 'au moins une épreuve'}.${retake
        ? ` ${staff ? 'Nouvel essai possible' : 'Vous pourrez repasser l’examen, avec un autre sujet,'} à partir du ${retake}.` : ''}`
    : result.decision === 'validated'
      ? `Vous avez obtenu ${result.percent} %, au-dessus du seuil de ${pass} %. Bravo, cette étape est validée.`
      : result.decision === 'to_consolidate'
        ? `Vous avez obtenu ${result.percent} % pour un seuil de ${pass} %. Reprenez les activités conseillées, puis tentez à nouveau.`
        : `Votre bilan est corrigé : ${result.percent} %. Il sert à ajuster la suite de votre parcours.`;
  const title = passage ? (result.decision === 'validated' ? `Niveau ${level} validé` : 'Examen à repasser') : decision.label;
  const passedCount = (result.sectionScores ?? []).filter((score) => score.passed).length;
  const sectionCount = result.sectionScores?.length ?? 0;
  const partTitles = new Map<string, string>([
    ...exam.definition.parts.map((part): [string, string] => [part.id, part.title]),
    ...(result.sectionScores ?? []).flatMap((score) => (score.parts ?? []).map((part): [string, string] => [scorePartId(part), `${sectionNames[score.section].de}${part.teil ? ` · Teil ${part.teil}` : ''} · ${part.title}`])),
  ]);
  const partCompetence = (partId: string) => {
    const part = exam.definition.parts.find((item) => item.id === partId);
    if (part) return part.competence;
    const section = (result.sectionScores ?? []).find((score) => score.parts?.some((item) => scorePartId(item) === partId))?.section;
    return section ? sectionCompetence(section) : '';
  };
  const comments = Object.entries(result.comments).filter(([, comment]) => comment?.trim());
  const review = result.review ?? [];
  return (
    <div className="ev-result">
      <section className={`ev-decision is-${decision.kind}`} aria-labelledby="exam-result">
        {passage && sectionCount ? (
          <ProgressRing value={(passedCount / sectionCount) * 100} size={132} stroke={12} color={decision.color}
            label={`${passedCount} épreuves réussies sur ${sectionCount}`}>
            <span className="ev-ring-label"><strong>{passedCount}<small>/{sectionCount}</small></strong><span>épreuves réussies</span></span>
          </ProgressRing>
        ) : (
          <ProgressRing value={result.percent} size={132} stroke={12} color={decision.color} label={`Score global : ${result.percent} %`}>
            <span className="ev-ring-label"><strong>{result.percent}<small>%</small></strong><span>score global</span></span>
          </ProgressRing>
        )}
        <div className="ev-decision-text">
          <p className="ev-decision-kicker"><DecisionIcon size={16} aria-hidden="true" /> {passage ? `Décision · ${exam.variantLabel ?? PASSAGE_NAME}` : 'Décision'}</p>
          <h2 id="exam-result">{title}</h2>
          <p>{sentence}</p>
          <p className="ev-decision-meta">
            {exam.submittedAt && <span>Remise le {dateTime.format(new Date(exam.submittedAt))}{passage ? '' : exam.onTime ? ' · dans les délais' : ' · après l’échéance'}</span>}
            {result.gradedAt && <span>Corrigée le {dateTime.format(new Date(result.gradedAt))}</span>}
            {passage && <span>Score global {result.percent} %</span>}
          </p>
          {passage && result.decision === 'to_consolidate' && retake && (
            <p className="ev-retake-note"><CalendarClock size={16} aria-hidden="true" /> Nouvel essai possible à partir du {retake}</p>
          )}
          {action && <div className="ev-decision-action">{action}</div>}
        </div>
      </section>

      {passage && result.decision === 'validated' && certificates && certificates.length > 0 && (
        <div className="ev-equivalences">
          <CertificateEquivalences certificates={certificates} levelCode={level} variant="list" title="Ce niveau correspond à celui des examens" />
        </div>
      )}

      <div className="ev-result-grid">
        <Card title={passage ? 'Scores par épreuve' : 'Scores par compétence'} icon={<BarChart3 size={18} />}>
          {passage ? <SectionScores exam={exam} /> : <ScoreBars scores={result.scores} passPercent={pass} />}
        </Card>
        <Card title="Retour du correcteur" icon={<MessageSquareQuote size={18} />}>
          {!result.feedback?.trim() && !comments.length
            ? <EmptyState icon={<MessageSquareQuote size={24} />} title="Pas de commentaire" description="Le correcteur n’a pas laissé de remarque écrite." />
            : (
              <div className="ev-feedback">
                {result.feedback?.trim() && <blockquote className="ev-quote"><Paragraphs text={result.feedback} /></blockquote>}
                {comments.length > 0 && (
                  <ul className="ev-comments">
                    {comments.map(([partId, comment]) => {
                      const competence = partCompetence(partId);
                      return (
                        <li key={partId}>
                          <span className={`ev-icon-tile is-${competenceTone(competence)}`}><CompetenceIcon competence={competence} size={16} /></span>
                          <div><strong>{partTitles.get(partId) ?? 'Partie'}</strong><div translate="no"><Paragraphs text={comment} /></div></div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
        </Card>
        {review.length > 0 && (
          <Card title="Activités à revoir" description={passage ? 'Reprenez-les avant votre nouvel essai.' : 'Reprenez-les avant une nouvelle tentative.'} icon={<RotateCcw size={18} />} flush>
            <ul className="kit-list ev-review lc-stagger">
              {review.map((item) => {
                const content = (
                  <>
                    <span className="ev-icon-tile is-accent"><RotateCcw size={16} aria-hidden="true" /></span>
                    <span className="kit-list-main"><strong>{item.title}</strong><small>{item.moduleTitle}</small></span>
                    {reviewHref && <span className="kit-list-end"><ChevronRight size={18} aria-hidden="true" /></span>}
                  </>
                );
                return <li key={item.activityId}>{reviewHref ? <Link className="kit-list-item" to={reviewHref(item.activityId)}>{content}</Link> : <div className="kit-list-item">{content}</div>}</li>;
              })}
            </ul>
          </Card>
        )}
        {extra}
      </div>
    </div>
  );
}

/** Historique des tentatives d'une même évaluation, de la plus récente à la plus ancienne. */
export function AttemptHistory({ history, currentId }: { history: ExamSummary[]; currentId?: string }) {
  const items: TimelineEntry[] = history.map((item) => {
    const decision = item.decision ? decisions[item.decision] : null;
    const tone: TimelineEntry['tone'] = item.status === 'graded' ? (item.decision === 'to_consolidate' ? 'warning' : 'success') : 'brand';
    const Icon = item.status === 'in_progress' ? PenLine : item.status === 'submitted' ? Hourglass : decision?.icon ?? CheckCircle2;
    const when = item.gradedAt ? `Corrigée le ${shortDate.format(new Date(item.gradedAt))}`
      : item.submittedAt ? `Remise le ${shortDate.format(new Date(item.submittedAt))}`
      : `Commencée le ${shortDate.format(new Date(item.startedAt))}`;
    return {
      id: item.id, tone, icon: <Icon size={14} />,
      title: <span className="ev-attempt-title">Tentative {item.number}{item.variantLabel ? ` · ${item.variantLabel}` : ''}{item.id === currentId && <span className="ev-attempt-current">affichée</span>}</span>,
      meta: (
        <span className="ev-attempt-meta">
          <span>{when}</span>
          {item.percent !== null && <span className="ev-attempt-score">{item.percent} %</span>}
          {statusBadge(item)}
        </span>
      ),
    };
  });
  return (
    <Card title="Historique des tentatives" description={plural(history.length, 'tentative', 'tentatives')} icon={<History size={18} />} className="ev-history">
      <Timeline items={items} />
    </Card>
  );
}

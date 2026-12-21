/**
 * Écoute suivie (leçons, corrigés d'exercices) : pendant la lecture d'un son, la lettre, le mot ou la réplique prononcé
 * s'allume, et un clic le fait réécouter. Les repères viennent du son lui-même, décodé dans le navigateur
 * (follow-timing.ts) : rien n'est stocké au catalogue. Sans correspondance sûre, la transcription reste affichée telle
 * quelle, repliée sous le lecteur.
 *
 * « À vous » : l'élève prononce chaque lettre de l'alphabet, ou répète chaque élément après le modèle. Le modèle est joué,
 * puis le micro écoute (reconnaissance vocale du navigateur ; à défaut, simple détection de la voix). Dans une leçon qui
 * demande de répéter, et toujours pour l'alphabet, « J'ai terminé la leçon » attend la fin de cet entraînement (ou le
 * choix explicite de continuer sans micro).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import {
  AudioLines, Check, CheckCircle2, ChevronDown, FileText, Flag, Info, Mic, MicOff, Pause, Play, RotateCcw, Volume2,
} from 'lucide-react';
import { AudioPlayer } from '../../design/kit';
import { AnchorSlot } from '../exchanges/QuestionAnchors';
import { speechRecognitionNotice } from '../../integration/v4';
import {
  activeUnit, alignUnits, envelope, followScript, speechRegions, type FollowMode, type FollowScript, type FollowUnit, type Segment,
} from './follow-timing';
import { checkLine, letterHeard } from './follow-speech';
import { spokenClass } from '../speech/speech-match';
import { SpeechCheckError, useSpeechCheck, useVoiceCheck } from './use-speech-check';
import { mediaAnchor, Transcript, Unavailable } from './study-media';
import type { ActivityDetail, Placement } from './LearnerSession';
import './study-follow.css';

// ---------------------------------------------------------------------------------------------------------------------
// Transcription de chaque son et repères calculés dans le navigateur
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Transcription propre à chaque son de l'activité (clé : identifiant du support). L'import compose la transcription de
 * l'activité avec celles de ses sons (hors dictées et répétitions, sans doublon, dans l'ordre), séparées par une ligne
 * vide : le découpage n'est retenu que s'il donne exactement un bloc par son. Null sinon.
 */
export function transcriptBlocks(activity: FollowActivity): Map<string, string> | null {
  if (!activity.transcript) return null;
  const hidden = new Set((activity.questions ?? []).filter((question) => question.type === 'dictation' || question.type === 'speak').map((question) => question.id));
  const keys = [...new Set([...(activity.placements ?? [])].sort((a, b) => a.position - b.position)
    .filter((placement) => placement.usage === 'audio' && !(placement.questionId && hidden.has(placement.questionId)))
    .map((placement) => placement.assetId))];
  if (!keys.length) return null;
  const blocks = activity.transcript.replace(/\r/g, '').split(/\n[ \t]*\n/).map((block) => block.trim()).filter(Boolean);
  return blocks.length === keys.length ? new Map(keys.map((key, index) => [key, blocks[index]])) : null;
}

/** Ce que l'écoute suivie lit d'une activité (leçon, exercice, mission). */
export interface FollowActivity {
  id: string;
  transcript?: string | null;
  placements?: Placement[];
  questions?: ActivityDetail['questions'];
  lesson?: { id?: string; description?: string } | null;
  contentActivityId?: string | null;
}

/** Enveloppes décodées, par support (l'adresse de lecture change à chaque séance, pas le son). */
const envelopes = new Map<string, Promise<Float32Array | null>>();

async function decodeEnvelope(url: string): Promise<Float32Array | null> {
  const scope = window as unknown as { OfflineAudioContext?: typeof OfflineAudioContext; webkitOfflineAudioContext?: typeof OfflineAudioContext };
  const Offline = scope.OfflineAudioContext ?? scope.webkitOfflineAudioContext;
  if (!Offline) return null;
  const response = await fetch(url);
  if (!response.ok) return null;
  // 16 kHz suffisent pour repérer les silences ; le décodage rééchantillonne.
  const buffer = await new Offline(1, 1, 16_000).decodeAudioData(await response.arrayBuffer());
  const mono = new Float32Array(buffer.length);
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    for (let index = 0; index < data.length; index++) mono[index] += data[index] / buffer.numberOfChannels;
  }
  return envelope(mono, buffer.sampleRate);
}

function envelopeOf(placement: Placement): Promise<Float32Array | null> {
  const key = `${placement.assetId}@${placement.assetVersion}`;
  let pending = envelopes.get(key);
  if (!pending) {
    pending = decodeEnvelope(placement.url as string).catch(() => null);
    envelopes.set(key, pending);
    // Échec (réseau, adresse expirée) : une prochaine adresse réessaiera.
    void pending.then((value) => { if (!value) envelopes.delete(key); });
  }
  return pending;
}

interface Follow { script: FollowScript; segments: Segment[] }

/** Unités et repères : élément par élément si le son s'y prête, sinon ligne par ligne, sinon rien. */
function align(env: Float32Array, transcript: string): Follow | null {
  const regions = speechRegions(env);
  for (const granular of [true, false]) {
    const script = followScript(transcript, granular);
    if (!script) return null;
    const segments = alignUnits(regions, script.units.map((unit) => unit.weight));
    if (segments) return { script, segments };
    if (script.mode === 'lines') return null;
  }
  return null;
}

type FollowState = { status: 'loading'; script: FollowScript } | ({ status: 'ready' } & Follow) | { status: 'none' };

function useFollow(placement: Placement, transcript: string): FollowState {
  const draft = useMemo(() => followScript(transcript), [transcript]);
  const [state, setState] = useState<FollowState>(() => (draft && placement.url ? { status: 'loading', script: draft } : { status: 'none' }));
  useEffect(() => {
    if (!draft || !placement.url) { setState({ status: 'none' }); return; }
    let active = true;
    setState((current) => (current.status === 'ready' ? current : { status: 'loading', script: draft }));
    void envelopeOf(placement).then((env) => {
      if (!active) return;
      const result = env ? align(env, transcript) : null;
      setState(result ? { status: 'ready', ...result } : { status: 'none' });
    });
    return () => { active = false; };
  // Le son est identifié par son support et sa version ; une nouvelle adresse du même son réutilise les repères.
  }, [placement.assetId, placement.assetVersion, placement.url, transcript, draft]);
  return state;
}

// ---------------------------------------------------------------------------------------------------------------------
// Lecture suivie : unité en cours et lecture d'un passage
// ---------------------------------------------------------------------------------------------------------------------

interface Clip { index: number; start: number; end: number; resolve: (done: boolean) => void }

/**
 * Suit la position du lecteur (unité allumée) et joue un passage : `playUnit` résout true à la fin du passage, false
 * s'il est interrompu (pause, autre passage, déplacement dans le son).
 */
function useFollowPlayer(audio: RefObject<HTMLAudioElement | null>, segments: Segment[] | null) {
  const [active, setActive] = useState(-1);
  const [clip, setClip] = useState<number | null>(null);
  const current = useRef<Clip | null>(null);
  const frame = useRef(0);

  const finish = useCallback((done: boolean) => {
    const playing = current.current;
    if (!playing) return;
    current.current = null;
    setClip(null);
    playing.resolve(done);
  }, []);

  useEffect(() => {
    const element = audio.current;
    if (!element || !segments) return;
    const update = () => {
      const playing = current.current;
      const time = element.currentTime;
      if (playing && time >= playing.end && !element.paused) element.pause();
      const index = playing ? playing.index : activeUnit(segments, time);
      setActive((value) => (value === index ? value : index));
    };
    const tick = () => {
      update();
      if (!element.paused) frame.current = requestAnimationFrame(tick);
    };
    const onPlay = () => { cancelAnimationFrame(frame.current); frame.current = requestAnimationFrame(tick); };
    const onPause = () => {
      cancelAnimationFrame(frame.current);
      const playing = current.current;
      if (playing) finish(element.currentTime >= playing.end - 0.05);
    };
    const onEnded = () => { onPause(); setActive(-1); };
    const onSeeking = () => {
      const playing = current.current;
      if (playing && (element.currentTime < playing.start - 0.3 || element.currentTime > playing.end)) finish(false);
      if (element.paused) update();
    };
    element.addEventListener('play', onPlay);
    element.addEventListener('pause', onPause);
    element.addEventListener('ended', onEnded);
    element.addEventListener('seeking', onSeeking);
    return () => {
      cancelAnimationFrame(frame.current);
      element.removeEventListener('play', onPlay);
      element.removeEventListener('pause', onPause);
      element.removeEventListener('ended', onEnded);
      element.removeEventListener('seeking', onSeeking);
    };
  }, [audio, segments, finish]);

  useEffect(() => () => { audio.current?.pause(); finish(false); }, [audio, finish]);

  const playUnit = useCallback((index: number): Promise<boolean> => {
    const element = audio.current;
    const segment = segments?.[index];
    if (!element || !segment) return Promise.resolve(false);
    finish(false);
    return new Promise<boolean>((resolve) => {
      const start = Math.max(0, segment.start - 0.06);
      current.current = { index, start, end: segment.end + 0.12, resolve };
      setClip(index);
      setActive(index);
      const begin = () => {
        if (current.current?.resolve !== resolve) return;
        element.currentTime = start;
        element.play().catch(() => { if (current.current?.resolve === resolve) finish(false); });
      };
      if (element.readyState >= 1) begin();
      else element.addEventListener('loadedmetadata', begin, { once: true });
    });
  }, [audio, segments, finish]);

  const stop = useCallback(() => { audio.current?.pause(); finish(false); }, [audio, finish]);

  return { active, clip, playUnit, stop };
}

// ---------------------------------------------------------------------------------------------------------------------
// Affichage : grille de lettres et texte suivi
// ---------------------------------------------------------------------------------------------------------------------

type Result = 'ok' | 'review';
interface UnitMarks { active: number; turn: number | null; results: Record<number, Result> }

const unitClass = (base: string, index: number, marks: UnitMarks) => [
  base,
  index === marks.active && 'is-active',
  index === marks.turn && 'is-turn',
  marks.results[index] === 'ok' && 'is-ok',
  marks.results[index] === 'review' && 'is-review',
].filter(Boolean).join(' ');

const rowsOf = (script: FollowScript) => {
  const rows: FollowUnit[][] = [];
  for (const unit of script.units) (rows[unit.row] ??= []).push(unit);
  return rows.filter(Boolean);
};

/** Fait défiler le cadre (jamais la page) pour garder l'unité allumée en vue. */
function useKeepInView(box: RefObject<HTMLElement | null>, index: number) {
  useEffect(() => {
    const frame = box.current;
    if (!frame || index < 0 || frame.scrollHeight <= frame.clientHeight + 4) return;
    const item = frame.querySelector<HTMLElement>(`[data-unit="${index}"]`);
    if (!item) return;
    const top = item.offsetTop - frame.clientHeight / 2 + item.offsetHeight / 2;
    frame.scrollTo({ top: Math.max(0, top), behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [box, index]);
}

function LetterGrid({ script, marks, ready, onPick }: { script: FollowScript; marks: UnitMarks; ready: boolean; onPick: (index: number) => void }) {
  return (
    <div className="fl-letters" lang="de">
      {rowsOf(script).map((row) => (
        <div key={row[0].row} className="fl-letters-row">
          {row.map((unit) => (
            <button key={unit.index} type="button" data-unit={unit.index} className={unitClass('fl-letter', unit.index, marks)} disabled={!ready}
              onClick={() => onPick(unit.index)} aria-current={unit.index === marks.active ? 'true' : undefined}
              aria-label={`Réécouter la lettre ${unit.text}${marks.results[unit.index] === 'ok' ? ', bien prononcée' : marks.results[unit.index] === 'review' ? ', à revoir' : ''}`}>
              <b>{unit.text}</b>
              {unit.text !== 'ß' && <small>{unit.text.toLocaleLowerCase('de')}</small>}
              {marks.results[unit.index] === 'ok' && <span className="fl-badge" aria-hidden="true"><Check size={11} strokeWidth={3.4} /></span>}
              {marks.results[unit.index] === 'review' && <span className="fl-badge is-review" aria-hidden="true"><Flag size={10} strokeWidth={3} /></span>}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

function FollowText({ script, marks, ready, onPick }: { script: FollowScript; marks: UnitMarks; ready: boolean; onPick: (index: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useKeepInView(box, marks.active);
  // Bulles : la première personne à gauche, la suivante à droite, puis en alternance.
  const sides = useMemo(() => {
    const order: string[] = [];
    for (const unit of script.units) if (unit.speaker && !order.includes(unit.speaker)) order.push(unit.speaker);
    return new Map(order.map((speaker, index) => [speaker, index % 2 ? 'right' : 'left']));
  }, [script]);
  const label = (unit: FollowUnit) => `Réécouter : ${unit.speaker ? `${unit.speaker}, ` : ''}${unit.text}`;
  const rows = isWordList(script) ? [script.units] : rowsOf(script);
  return (
    <div className="fl-text" ref={box} lang="de">
      {rows.map((row) => {
        const first = row[0];
        if (row.length > 1) {
          return (
            <div key={first.row} className="fl-chips">
              {row.map((unit) => (
                <button key={unit.index} type="button" data-unit={unit.index} className={unitClass('fl-chip', unit.index, marks)} disabled={!ready}
                  onClick={() => onPick(unit.index)} aria-current={unit.index === marks.active ? 'true' : undefined} aria-label={label(unit)}>
                  {unit.text}
                  {marks.results[unit.index] === 'ok' && <Check className="fl-chip-mark" size={13} strokeWidth={3} aria-hidden="true" />}
                </button>
              ))}
            </div>
          );
        }
        const side = first.speaker ? sides.get(first.speaker) : null;
        const previous = script.units[first.index - 1];
        return (
          <div key={first.row} className={`fl-row${side ? ` is-chat is-${side}` : ''}`}>
            <button type="button" data-unit={first.index} className={unitClass(side ? 'fl-unit fl-bubble' : 'fl-unit', first.index, marks)} disabled={!ready}
              onClick={() => onPick(first.index)} aria-current={first.index === marks.active ? 'true' : undefined} aria-label={label(first)}>
              {first.speaker && previous?.speaker !== first.speaker && <span className="fl-speaker">{first.speaker}</span>}
              <span className="fl-line">{first.text}</span>
              {first.gloss && <span className="fl-gloss" lang="fr">{first.gloss}</span>}
              <span className="fl-unit-play" aria-hidden="true">
                {marks.results[first.index] === 'ok' ? <Check size={14} strokeWidth={3} /> : marks.results[first.index] === 'review' ? <Flag size={13} /> : <Play size={12} fill="currentColor" />}
              </span>
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** Liste de mots ou d'expressions courtes, un par ligne : affichée en pastilles, comme une liste sur une ligne. */
const isWordList = (script: FollowScript) => script.mode === 'lines' && script.units.length >= 3
  && script.units.every((unit) => !unit.speaker && !unit.gloss && wordCount(unit.text) <= 3);

const hints: Record<FollowMode, string> = {
  letters: 'Chaque lettre s’allume quand elle est prononcée. Touchez-en une pour la réécouter.',
  items: 'Chaque mot s’allume quand il est prononcé. Touchez-en un pour le réécouter.',
  lines: 'Le texte suit le son. Touchez une ligne pour la réécouter.',
};

// ---------------------------------------------------------------------------------------------------------------------
// « À vous » : prononcer chaque lettre, répéter chaque élément
// ---------------------------------------------------------------------------------------------------------------------

/** Au-delà, une ligne est un texte à écouter, pas une phrase à répéter d'une traite. */
const MAX_REPEAT_WORDS = 14;
const wordCount = (text: string) => text.split(/\s+/).filter((word) => /\p{L}/u.test(word)).length;
/** Consigne qui demande de répéter, de dire, de prononcer, d'épeler ou de lire à voix haute. */
const REPEAT = /r[ée]p[ée]t(?:ez|er|ition)|nachsprechen|sprechen sie nach|wiederholen sie|prononcez|à voix haute|laut (?:vor)?lesen|épelez|\bdites\b/i;
export const asksRepetition = (description: string | null | undefined) => REPEAT.test(description ?? '');

/** Échecs avant de pouvoir passer un élément (il est alors « à revoir »). */
const FAILURES_BEFORE_SKIP = 2;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface PracticeReport { required: boolean; mode: FollowMode; total: number; done: number; finished: boolean }
interface SavedPractice { count: number; results: Record<number, Result> }

function readSaved(key: string, count: number): Record<number, Result> {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as SavedPractice | null;
    return saved && saved.count === count ? saved.results : {};
  } catch {
    return {};
  }
}

const noResults: Record<number, Result> = {};
/** Reconnaissance vocale hors service : l'entraînement se poursuit avec la simple détection de la voix. */
const UNAVAILABLE = new Set(['network', 'service-not-allowed', 'language-not-supported', 'unsupported', 'start-failed']);

type Phase = 'idle' | 'model' | 'listen' | 'ok' | 'retry' | 'nomic' | 'done';

interface PracticeHandle { pause: () => void }

function Practice({ follow, mode, units, required, playUnit, stopAudio, results, setResults, setTurn, handle, onWaive, onReport }: {
  follow: Follow; mode: FollowMode; units: FollowUnit[]; required: boolean;
  playUnit: (index: number) => Promise<boolean>; stopAudio: () => void;
  results: Record<number, Result>; setResults: (update: (current: Record<number, Result>) => Record<number, Result>) => void;
  setTurn: (index: number | null) => void; handle: RefObject<PracticeHandle | null>;
  onWaive?: () => void; onReport?: (report: PracticeReport) => void;
}) {
  const speech = useSpeechCheck();
  const voice = useVoiceCheck();
  const [phase, setPhase] = useState<Phase>('idle');
  const [position, setPosition] = useState(0);
  const [failures, setFailures] = useState<Record<number, number>>({});
  const [heard, setHeard] = useState<{ text: string; words: ReturnType<typeof checkLine>['words'] | null; voice: boolean } | null>(null);
  const [voiceOnly, setVoiceOnly] = useState(!speech.supported);
  const [problem, setProblem] = useState('');
  const run = useRef(0);
  const stage = useRef<HTMLDivElement>(null);
  const letters = mode === 'letters';
  const done = units.filter((unit) => results[unit.index]).length;
  const finished = done === units.length;
  const unit = units[position] ?? units[0];

  useEffect(() => { onReport?.({ required, mode, total: units.length, done, finished }); }, [onReport, required, mode, units.length, done, finished]);

  const pause = useCallback(() => {
    run.current += 1;
    speech.abort();
    voice.stop();
    stopAudio();
    setPhase((value) => (value === 'done' || value === 'nomic' ? value : 'idle'));
  }, [speech, voice, stopAudio]);
  useEffect(() => { handle.current = { pause }; return () => { handle.current = null; }; }, [handle, pause]);
  useEffect(() => () => { run.current += 1; }, []);
  useEffect(() => { setTurn(phase === 'idle' || phase === 'done' || phase === 'nomic' ? null : unit?.index ?? null); }, [phase, unit, setTurn]);

  const nextAfter = (from: number, marks: Record<number, Result>) => {
    for (let step = 1; step <= units.length; step++) {
      const candidate = (from + step) % units.length;
      if (!marks[units[candidate].index]) return candidate;
    }
    return -1;
  };

  async function attempt(at: number, marks: Record<number, Result> = results) {
    const target = units[at];
    if (!target) return;
    const token = ++run.current;
    // Le bouton qui a lancé l'essai disparaît : le focus reste dans l'entraînement.
    requestAnimationFrame(() => { if (stage.current && !stage.current.contains(document.activeElement)) stage.current.focus({ preventScroll: true }); });
    setPosition(at);
    setHeard(null);
    setProblem('');
    setPhase('model');
    const played = await playUnit(target.index);
    if (token !== run.current) return;
    if (!played) { setPhase('idle'); return; }
    setPhase('listen');
    const segment = follow.segments[target.index];
    // Temps d'écoute large (attente du micro et de l'élève comprise) : l'écoute se termine d'elle-même au silence.
    const seconds = letters ? 6 : Math.min(18, Math.max(7, (segment.end - segment.start) * 2 + 4));
    let passed = false;
    try {
      if (!voiceOnly) {
        const enough = letters
          ? (candidates: string[]) => letterHeard(target.text, candidates)
          : (candidates: string[]) => checkLine(target.text, candidates).score >= 1;
        const transcripts = await speech.listen({ maxSeconds: seconds, enough });
        if (token !== run.current || transcripts === null) return;
        const check = letters ? null : checkLine(target.text, transcripts);
        passed = letters ? letterHeard(target.text, transcripts) : Boolean(check?.passed);
        setHeard({ text: transcripts[0] ?? '', words: check?.words ?? null, voice: speech.heardVoice() });
      } else {
        passed = await voice.listen(seconds);
        if (token !== run.current) return;
      }
    } catch (failure) {
      if (token !== run.current) return;
      const code = failure instanceof SpeechCheckError ? failure.code : '';
      const text = failure instanceof Error ? failure.message : '';
      if (voiceOnly || code === 'not-allowed' || code === 'audio-capture') { setProblem(text || 'Le micro est indisponible.'); setPhase('nomic'); return; }
      if (UNAVAILABLE.has(code)) {
        // Service de reconnaissance absent ou refusé : on vérifie seulement que l'élève parle.
        setVoiceOnly(true);
        setProblem('La reconnaissance vocale ne répond pas : nous vérifions désormais seulement que vous répétez à voix haute.');
      } else {
        setProblem(text);
      }
      setPhase('retry');
      return;
    }
    if (!passed) {
      setFailures((current) => ({ ...current, [target.index]: (current[target.index] ?? 0) + 1 }));
      setPhase('retry');
      return;
    }
    const after = { ...marks, [target.index]: 'ok' as const };
    setResults(() => after);
    setPhase('ok');
    await wait(letters ? 550 : 800);
    if (token !== run.current) return;
    const next = nextAfter(at, after);
    if (next < 0) setPhase('done'); else void attempt(next, after);
  }

  function skip() {
    const target = units[position];
    const after = { ...results, [target.index]: 'review' as const };
    setResults(() => after);
    const next = nextAfter(position, after);
    if (next < 0) setPhase('done'); else void attempt(next, after);
  }

  function start(only?: Result) {
    let marks = results;
    if (only) {
      marks = Object.fromEntries(Object.entries(results).filter(([, value]) => value !== only)) as Record<number, Result>;
      setResults(() => marks);
    } else if (finished) {
      marks = {};
      setResults(() => marks);
    }
    const first = units.findIndex((item) => !marks[item.index]);
    if (first >= 0) void attempt(first, marks);
  }

  const reviews = units.filter((item) => results[item.index] === 'review').length;
  const running = phase === 'model' || phase === 'listen' || phase === 'ok' || phase === 'retry';
  const title = letters ? 'À vous : prononcez chaque lettre' : 'À vous : répétez après le modèle';
  const subtitle = voiceOnly
    ? 'Votre navigateur ne reconnaît pas la parole : nous vérifions que vous répétez à voix haute.'
    : letters ? 'Chaque lettre est jouée, puis le micro vous écoute : dites son nom allemand.'
      : 'Chaque élément est joué, puis le micro vous écoute : répétez-le.';
  const failed = failures[unit?.index ?? -1] ?? 0;

  return (
    <section className={`fl-practice is-${phase}${running ? ' is-running' : ''}`} aria-label={title}>
      <header className="fl-practice-head">
        <span className="fl-practice-icon" aria-hidden="true">{finished ? <CheckCircle2 size={19} /> : <Mic size={19} />}</span>
        <div className="fl-practice-title">
          <strong>{title}</strong>
          <small>{subtitle}</small>
        </div>
        <span className="fl-practice-count" aria-label={`${done} sur ${units.length}`}>{done}<small>/{units.length}</small></span>
        {!running && phase !== 'nomic' && !finished && (
          <button type="button" className="btn btn-primary btn-sm fl-practice-start" onClick={() => start()}>
            <Mic size={15} aria-hidden="true" /> {done ? 'Reprendre' : 'Commencer'}
          </button>
        )}
      </header>
      {(done > 0 || running) && <div className="fl-practice-bar" aria-hidden="true"><i style={{ width: `${(done / units.length) * 100}%` }} /></div>}

      {running && unit && (
        <div className="fl-stage" ref={stage} tabIndex={-1} aria-live="polite">
          <div className={`fl-target${letters ? ' is-letter' : ''}`} lang="de">
            {letters ? <b>{unit.text}</b> : heard?.words
              ? <span>{heard.words.map((word, index) => <span key={index} className={spokenClass(word.status)}>{word.part}</span>)}</span>
              : <span>{unit.text}</span>}
            {!letters && unit.gloss && <small lang="fr">{unit.gloss}</small>}
          </div>
          <p className={`fl-status is-${phase}`}>
            <span className="fl-status-icon" aria-hidden="true">
              {phase === 'model' ? <Volume2 size={17} /> : phase === 'listen' ? <Mic size={17} /> : phase === 'ok' ? <Check size={17} strokeWidth={3} /> : <RotateCcw size={16} />}
              {phase === 'listen' && (voiceOnly || speech.level > 0) && (
                <i className="fl-level" style={{ transform: `scaleY(${0.2 + (voiceOnly ? voice.level : speech.level) * 0.8})` }} />
              )}
            </span>
            <span>
              {phase === 'model' ? 'Écoutez le modèle…'
                : phase === 'listen' && !voiceOnly && speech.phase === 'opening' ? 'Un instant, le micro s’ouvre…'
                : phase === 'listen' ? (letters ? 'À vous ! Dites la lettre.' : 'À vous ! Répétez.')
                  : phase === 'ok' ? (letters ? 'Bien prononcé !' : 'Bien répété !')
                    : voiceOnly ? 'Nous ne vous avons pas entendu. Rapprochez-vous du micro et réessayez, d’une voix normale.'
                      : heard?.text ? 'Pas tout à fait. Réécoutez le modèle et réessayez.'
                        : heard?.voice ? 'Nous vous avons entendu, mais sans reconnaître les mots. Réessayez en articulant.'
                          : 'Nous n’avons rien entendu. Réessayez d’une voix normale : inutile de parler fort.'}
            </span>
          </p>
          {phase === 'listen' && !voiceOnly && speech.interim && <p className="fl-heard"><span>J’entends :</span> <q lang="de">{speech.interim}</q></p>}
          {phase === 'retry' && heard?.text && <p className="fl-heard"><span>Entendu :</span> <q lang="de">{heard.text}</q></p>}
          {problem && <p className="fl-problem" role="status"><Info size={15} aria-hidden="true" /> {problem}</p>}
          <div className="fl-practice-actions">
            {phase === 'retry' && (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void attempt(position)}>
                <RotateCcw size={15} aria-hidden="true" /> Réessayer
              </button>
            )}
            {phase === 'retry' && failed >= FAILURES_BEFORE_SKIP && (
              <button type="button" className="btn btn-outline btn-sm" onClick={skip}>
                <Flag size={15} aria-hidden="true" /> Passer, à revoir
              </button>
            )}
            <button type="button" className="btn btn-ghost btn-sm" onClick={pause}>
              <Pause size={15} aria-hidden="true" /> Pause
            </button>
          </div>
          {!voiceOnly && (
            <details className="fl-notice">
              <summary><Info size={13} aria-hidden="true" /> La reconnaissance vocale de votre navigateur est utilisée.</summary>
              <p>{speechRecognitionNotice}</p>
            </details>
          )}
        </div>
      )}

      {phase === 'nomic' && (
        <div className="fl-stage is-nomic">
          <p className="fl-problem" role="alert"><MicOff size={16} aria-hidden="true" /> {problem || 'Le micro est indisponible.'}</p>
          <div className="fl-practice-actions">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => { setProblem(''); void attempt(position); }}>
              <RotateCcw size={15} aria-hidden="true" /> Réessayer avec le micro
            </button>
            {onWaive && <button type="button" className="btn btn-ghost btn-sm" onClick={onWaive}>Continuer sans micro</button>}
          </div>
        </div>
      )}

      {!running && phase !== 'nomic' && finished && (
        <div className="fl-practice-actions">
          <p className="fl-summary" role="status">
            <CheckCircle2 size={17} aria-hidden="true" />
            {reviews ? `Terminé : ${done - reviews} réussi${done - reviews > 1 ? 's' : ''}, ${reviews} à revoir.` : 'Terminé : tout est bien prononcé. Bravo !'}
          </p>
          {reviews > 0 && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => start('review')}>
              <Flag size={15} aria-hidden="true" /> Reprendre les {reviews} à revoir
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => start()}>
            <RotateCcw size={15} aria-hidden="true" /> Tout recommencer
          </button>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Son suivi : lecteur, texte ou grille, entraînement
// ---------------------------------------------------------------------------------------------------------------------

/** `required` : l'entraînement conditionne la fin de la leçon ; `optional` : proposé ; `off` : pas d'entraînement. */
export type PracticeLevel = 'required' | 'optional' | 'off';

export function FollowAudio({ placement, transcript, onRenew, reveal = 'open', practice = 'off', scope, onWaive, onReport }: {
  placement: Placement; transcript: string; onRenew: () => void;
  /** `collapsed` : texte replié sous le lecteur (compréhension orale d'un exercice). */
  reveal?: 'open' | 'collapsed';
  practice?: PracticeLevel;
  /** Leçon (ou activité) : clé de l'avancement de l'entraînement gardé dans le navigateur. */
  scope: string;
  onWaive?: () => void;
  onReport?: (key: string, report: PracticeReport | null) => void;
}) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [failed, setFailed] = useState(false);
  const state = useFollow(placement, transcript);
  const follow = state.status === 'ready' ? state : null;
  const player = useFollowPlayer(audio, follow?.segments ?? null);
  const script = state.status === 'none' ? null : state.script;
  const mode = script?.mode ?? 'lines';
  const units = useMemo(() => (follow ? follow.script.units.filter((unit) => mode === 'letters' || wordCount(unit.text) <= MAX_REPEAT_WORDS) : []), [follow, mode]);
  const level: PracticeLevel = practice === 'off' || !units.length ? 'off' : mode === 'letters' && practice === 'optional' ? 'required' : practice;
  const key = `${placement.assetId}@${placement.assetVersion}`;
  const storageKey = `linguacap.follow.v1:${scope}:${key}`;
  // Avancement gardé dans le navigateur, relu dès que les unités sont connues (avant le premier enregistrement).
  const [progress, setProgress] = useState<{ of: string; results: Record<number, Result> } | null>(null);
  const progressOf = follow ? `${storageKey}#${follow.script.units.length}` : null;
  if (follow && progressOf && progress?.of !== progressOf) setProgress({ of: progressOf, results: readSaved(storageKey, follow.script.units.length) });
  const results = progress && progress.of === progressOf ? progress.results : noResults;
  const setResults = useCallback((update: (current: Record<number, Result>) => Record<number, Result>) =>
    setProgress((current) => (current ? { ...current, results: update(current.results) } : current)), []);
  useEffect(() => {
    if (!progress || !follow) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify({ count: follow.script.units.length, results: progress.results } satisfies SavedPractice));
    } catch { /* navigation privée : l'avancement vaut pour cette page */ }
  }, [progress, follow, storageKey]);
  const [turn, setTurn] = useState<number | null>(null);
  const [practicing, setPracticing] = useState(false);
  const handle = useRef<PracticeHandle | null>(null);

  const report = useCallback((value: PracticeReport) => onReport?.(key, value), [onReport, key]);
  useEffect(() => { if (level === 'off') onReport?.(key, null); }, [level, onReport, key]);
  useEffect(() => () => onReport?.(key, null), [onReport, key]);

  if (!placement.url || failed) return <Unavailable usage="audio" onRenew={onRenew} />;

  const pick = (index: number) => {
    handle.current?.pause();
    if (player.clip === index) player.stop(); else void player.playUnit(index);
  };
  const marks: UnitMarks = { active: player.active, turn, results };
  const ready = Boolean(follow);
  const open = reveal === 'open' || mode === 'letters';
  const body = script && (mode === 'letters'
    ? <LetterGrid script={script} marks={marks} ready={ready} onPick={pick} />
    : <FollowText script={script} marks={marks} ready={ready} onPick={pick} />);
  const showPractice = follow && level !== 'off' && (level === 'required' || practicing);

  return (
    <section className={`fl-card is-${mode}${ready ? ' is-ready' : ''}`} aria-label={placement.caption ?? 'Écoute suivie'}>
      <AudioPlayer src={placement.url} title={placement.caption ?? (mode === 'letters' ? 'Écouter l’alphabet' : 'Écouter l’enregistrement')}
        audioRef={audio} onError={() => setFailed(true)} />
      {state.status === 'none' ? <div className="fl-plain"><Transcript text={transcript} /></div> : open ? (
        <div className="fl-panel">
          <p className="fl-hint">
            <span className="fl-hint-icon" aria-hidden="true">{ready ? <Volume2 size={14} /> : <AudioLines size={14} />}</span>
            {ready ? hints[script && isWordList(script) ? 'items' : mode] : 'Synchronisation du texte avec le son…'}
          </p>
          {body}
        </div>
      ) : (
        <details className="study-transcript fl-details">
          <summary>
            <span className="study-transcript-icon" aria-hidden="true"><FileText size={16} /></span>
            <span>Lire la transcription</span>
            {ready && <span className="fl-sync-tag">suit le son</span>}
            <ChevronDown className="study-transcript-chevron" size={18} aria-hidden="true" />
          </summary>
          <div className="study-transcript-body">{body}</div>
        </details>
      )}
      {showPractice && follow && (
        <Practice follow={follow} mode={mode} units={units} required={level === 'required'}
          playUnit={player.playUnit} stopAudio={player.stop} results={results} setResults={setResults} setTurn={setTurn} handle={handle}
          onWaive={level === 'required' ? onWaive : undefined} onReport={report} />
      )}
      {follow && level === 'optional' && !practicing && (
        <button type="button" className="fl-practice-open" onClick={() => setPracticing(true)}>
          <Mic size={16} aria-hidden="true" /> S’entraîner à répéter après le modèle
        </button>
      )}
      <div className="fl-anchor"><AnchorSlot anchor={mediaAnchor(placement)} /></div>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Branchement dans une activité
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Écoute suivie des sons d'une activité. `renderAudio` (pour MediaSequence) remplace chaque son transcrit ; `transcript`
 * vaut true quand les transcriptions sont déjà affichées avec leurs sons (ne plus afficher celle de l'activité) ; `gate`
 * dit si l'entraînement exigé reste à faire.
 */
export function useActivityFollow(activity: FollowActivity, { onRenew, practice, reveal = 'open' }: {
  onRenew: () => void; practice: 'lesson' | 'optional' | 'off'; reveal?: 'open' | 'collapsed';
}) {
  const blocks = useMemo(() => transcriptBlocks(activity), [activity]);
  const scope = activity.lesson?.id ?? activity.contentActivityId ?? activity.id;
  const waiveKey = `linguacap.follow.v1:${scope}:sans-micro`;
  const [reports, setReports] = useState<Record<string, PracticeReport>>({});
  const [waived, setWaived] = useState(() => {
    try { return localStorage.getItem(waiveKey) === '1'; } catch { return false; }
  });
  const level: PracticeLevel = practice === 'off' ? 'off'
    : practice === 'lesson' && asksRepetition(activity.lesson?.description) ? 'required' : 'optional';
  const onReport = useCallback((key: string, report: PracticeReport | null) => setReports((current) => {
    const previous = current[key];
    if (!report) {
      if (!previous) return current;
      const next = { ...current };
      delete next[key];
      return next;
    }
    if (previous && previous.done === report.done && previous.finished === report.finished && previous.required === report.required
      && previous.total === report.total && previous.mode === report.mode) return current;
    return { ...current, [key]: report };
  }), []);
  // L'alphabet se prononce toujours ; une leçon de répétition se répète ; sinon l'entraînement est facultatif.
  const enforce = practice === 'lesson';
  const onWaive = useCallback(() => {
    setWaived(true);
    try { localStorage.setItem(waiveKey, '1'); } catch { /* navigation privée : le choix vaut pour cette page */ }
  }, [waiveKey]);
  const renderAudio = useCallback((placement: Placement): ReactNode => {
    const text = blocks?.get(placement.assetId);
    if (!text) return null;
    return (
      <FollowAudio key={`${placement.assetId}@${placement.assetVersion}`} placement={placement} transcript={text} onRenew={onRenew} reveal={reveal}
        practice={level} scope={scope} onWaive={enforce ? onWaive : undefined} onReport={onReport} />
    );
  }, [blocks, onRenew, reveal, level, scope, enforce, onWaive, onReport]);
  const pending = Object.values(reports).filter((report) => report.required && !report.finished);
  return {
    renderAudio: blocks ? renderAudio : undefined,
    transcript: Boolean(blocks),
    gate: {
      blocked: enforce && !waived && pending.length > 0,
      letters: pending.some((report) => report.mode === 'letters'),
      others: pending.some((report) => report.mode !== 'letters'),
      left: pending.reduce((sum, report) => sum + report.total - report.done, 0),
      waive: onWaive,
    },
  };
}

/**
 * Écoute au micro avec la reconnaissance vocale du navigateur (allemand), commune à tous les exercices oraux :
 * répétition des modules (`SpeakField`), écoute suivie (lettres et répliques), face « prononciation » des cartes.
 *
 * Ce qui obligeait les élèves à répéter, et sa correction :
 * - le micro s'ouvre avec un temps de retard : `phase` vaut « opening » jusqu'à ce que le navigateur capte vraiment
 *   le son (audiostart), l'écran ne dit « Parlez » qu'à ce moment-là et le début de la phrase n'est plus perdu ;
 * - une pause dans la phrase coupait l'écoute : l'écoute est continue et se termine sur notre propre délai de silence,
 *   plus court quand ce qui est entendu suffit déjà (`enough`) ; sur Android, où l'écoute continue répète les résultats,
 *   l'écoute courte est relancée tant que la phrase n'est pas complète ;
 * - un « rien entendu » (voix faible, élève qui commence tard) relance l'écoute tant que le temps n'est pas écoulé ;
 * - le texte provisoire compte quand le navigateur ne rend pas de texte final (fréquent sur Android) ;
 * - jusqu'à cinq transcriptions possibles sont gardées (le serveur ou le repère retient la meilleure) ;
 * - le son en cours sur la page (le modèle) est coupé avant d'écouter : le micro ne doit pas transcrire le haut-parleur.
 *
 * Le navigateur ne permet pas de régler la sensibilité de son micro : ces règles compensent à l'écoute, et la
 * comparaison tolérante (`speech-match.ts`, même règle au serveur) compense à la notation.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

// ---------------------------------------------------------------------------------------------------------------------
// Reconnaissance vocale du navigateur (Web Speech API), types minimaux
// ---------------------------------------------------------------------------------------------------------------------

interface RecognitionAlternative { transcript: string }
export interface RecognitionResult { readonly length: number; readonly isFinal: boolean; [index: number]: RecognitionAlternative }
interface RecognitionEvent { readonly resultIndex: number; readonly results: { readonly length: number; [index: number]: RecognitionResult } }
export interface Recognition {
  lang: string; interimResults: boolean; maxAlternatives: number; continuous: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  onstart?: (() => void) | null;
  onaudiostart?: (() => void) | null;
  onspeechstart?: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}
type RecognitionConstructor = new () => Recognition;

/** Constructeur de la reconnaissance vocale du navigateur (Chrome, Edge, Safari), ou null (Firefox…). */
export function speechRecognition(): RecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const scope = window as unknown as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

/** Messages des erreurs du navigateur ; `fallback` : réessayer ne servira à rien (proposer l'enregistrement). */
export const recognitionErrors: Record<string, { text: string; fallback: boolean }> = {
  'no-speech': { text: 'Nous n’avons rien entendu. Attendez « Parlez », puis dites la phrase près du micro, d’une voix normale.', fallback: false },
  aborted: { text: 'L’écoute a été interrompue. Réessayez.', fallback: false },
  'audio-capture': { text: 'Aucun micro n’a été trouvé. Branchez-en un ou enregistrez-vous avec votre téléphone.', fallback: true },
  'not-allowed': { text: 'Le micro est refusé : autorisez-le dans votre navigateur, ou enregistrez-vous pour votre professeur.', fallback: true },
  'service-not-allowed': { text: 'La reconnaissance vocale est désactivée dans ce navigateur. Enregistrez-vous pour votre professeur.', fallback: true },
  network: { text: 'Le service de reconnaissance vocale ne répond pas. Réessayez ou enregistrez-vous pour votre professeur.', fallback: true },
  'language-not-supported': { text: 'Ce navigateur ne reconnaît pas l’allemand. Enregistrez-vous pour votre professeur.', fallback: true },
};

/** Erreur d'écoute : `code` d'origine (« not-allowed », « audio-capture », « network »…), `message` en français. */
export class SpeechCheckError extends Error {
  readonly code: string;
  /** Vrai si la reconnaissance ne marchera pas en réessayant (micro refusé ou absent, service indisponible). */
  readonly fallback: boolean;

  constructor(code: string, message: string, fallback = true) {
    super(message);
    this.name = 'SpeechCheckError';
    this.code = code;
    this.fallback = fallback;
  }

  /** Texte à afficher (le message). */
  get text() { return this.message; }
}

const knownError = (code: string) => {
  const known = recognitionErrors[code];
  return new SpeechCheckError(code, known?.text ?? 'La reconnaissance vocale a rencontré un problème. Réessayez.', known?.fallback ?? true);
};

// ---------------------------------------------------------------------------------------------------------------------
// Écoute
// ---------------------------------------------------------------------------------------------------------------------

/** idle : rien ; opening : micro en ouverture ; listening : parlez ; hearing : voix captée ; finishing : derniers mots. */
export type ListenPhase = 'idle' | 'opening' | 'listening' | 'hearing' | 'finishing';

export interface ListenOptions {
  /** Durée maximale de l'écoute, attente du début de la parole comprise (secondes). */
  maxSeconds: number;
  /** Silence qui termine l'écoute après la parole (ms). */
  silenceMs?: number;
  /** Silence plus court quand `enough` est vrai (ms). */
  quickSilenceMs?: number;
  /** Vrai quand ce qui est entendu suffit (phrase complète, lettre attendue) : fin rapide, pas de relance. */
  enough?: (transcripts: string[]) => boolean;
}

export const LISTEN_ALTERNATIVES = 5;
const SILENCE_MS = 1300;
const QUICK_SILENCE_MS = 500;
/** Ouverture du micro sans signal du navigateur : on considère qu'il écoute. */
const OPEN_FALLBACK_MS = 1500;
/** Après l'arrêt, délai laissé au navigateur pour rendre le texte final. */
const FINISH_GRACE_MS = 2000;
/** Relance après une phrase incomplète (Android) : fin si rien de nouveau n'arrive. */
const CONTINUE_MS = 1600;
/** Écoutes successives au plus (relances comprises). */
const MAX_SESSIONS = 6;

const isAndroid = () => typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
const clean = (text: string) => text.replace(/\s+/g, ' ').trim();
const same = (first: string, second: string) => first.toLocaleLowerCase('de') === second.toLocaleLowerCase('de');

/** Résultat d'une écoute du navigateur : texte de chaque segment et ses alternatives (finales ou provisoire). */
interface Segment { alternatives: string[]; final: boolean }

/**
 * Segments d'une écoute, nettoyés : sur certains Android, chaque résultat répète le précédent en le prolongeant
 * (« ich », « ich habe », « ich habe Kopfschmerzen ») ; seul le plus long est gardé.
 */
function merged(segments: Segment[]): Segment[] {
  const kept: Segment[] = [];
  for (const segment of segments) {
    const text = clean(segment.alternatives[0] ?? '');
    if (!text) continue;
    const previous = kept[kept.length - 1];
    const before = previous ? clean(previous.alternatives[0] ?? '') : '';
    if (previous && text.toLocaleLowerCase('de').startsWith(before.toLocaleLowerCase('de'))) kept[kept.length - 1] = segment;
    else kept.push(segment);
  }
  return kept;
}

/**
 * Transcriptions candidates, la plus probable d'abord : toutes les écoutes mises bout à bout (une écoute qui répète
 * la précédente n'est comptée qu'une fois), puis chaque écoute seule, puis les alternatives de chaque segment.
 */
function candidates(sessions: Segment[][]): string[] {
  const lists = sessions.map(merged).filter((segments) => segments.length > 0);
  const best = (segments: Segment[]) => clean(segments.map((segment) => segment.alternatives[0] ?? '').join(' '));
  const texts: string[] = [];
  const add = (text: string) => { const value = clean(text); if (value && !texts.some((known) => same(known, value))) texts.push(value); };
  const whole: string[] = [];
  for (const segments of lists) {
    const text = best(segments);
    if (!whole.length || !same(whole[whole.length - 1], text)) whole.push(text);
  }
  add(whole.join(' '));
  if (lists.length > 1) lists.forEach((segments) => add(best(segments)));
  lists.forEach((segments, at) => segments.forEach((segment, index) => {
    for (let alternative = 1; alternative < segment.alternatives.length; alternative++) {
      const variant = segments.map((other, position) => (position === index ? segment.alternatives[alternative] : other.alternatives[0] ?? '')).join(' ');
      add([...lists.slice(0, at).map(best), variant, ...lists.slice(at + 1).map(best)].join(' '));
    }
  }));
  return texts.slice(0, LISTEN_ALTERNATIVES);
}

/** Coupe le son en cours sur la page (modèle, vidéo) : le micro ne doit pas l'entendre. */
function silencePage() {
  if (typeof document === 'undefined') return;
  document.querySelectorAll('audio, video').forEach((element) => {
    const media = element as HTMLMediaElement;
    if (!media.paused) media.pause();
  });
}

interface Run { stop(): void; cancel(): void }

/**
 * Écoute partagée : `listen` résout les transcriptions candidates (au plus cinq, `[]` si rien n'a été entendu), `null`
 * si l'écoute est interrompue (`cancel`, nouvel appel, fermeture de l'écran), et rejette une `SpeechCheckError` si le
 * micro ou le service manque sans qu'aucun mot n'ait été entendu. `stop` termine l'écoute et garde ce qui a été dit.
 * `text` : ce que le navigateur entend en direct. `listen`, `stop` et `cancel` sont stables.
 */
export function useListening() {
  const supported = useRef(speechRecognition() !== null).current;
  const [phase, setPhase] = useState<ListenPhase>('idle');
  const [text, setText] = useState('');
  const run = useRef<Run | null>(null);

  useEffect(() => () => run.current?.cancel(), []);

  const stop = useCallback(() => run.current?.stop(), []);
  const cancel = useCallback(() => run.current?.cancel(), []);

  const listen = useCallback((options: ListenOptions) => new Promise<string[] | null>((resolve, reject) => {
    run.current?.cancel();
    const Constructor = speechRecognition();
    if (!Constructor) {
      reject(new SpeechCheckError('unsupported', 'Votre navigateur ne propose pas la reconnaissance vocale (elle existe dans Chrome, Edge et Safari).'));
      return;
    }
    silencePage();
    const continuous = !isAndroid();
    const started = Date.now();
    const deadline = started + options.maxSeconds * 1000;
    const sessions: Segment[][] = [];
    let engine: Recognition | null = null;
    let done = false;
    let ending = false;
    let failure: SpeechCheckError | null = null;
    let heardSomething = false;
    let silenceTimer = 0;
    let deadlineTimer = 0;
    let graceTimer = 0;
    let openTimer = 0;
    let continueTimer = 0;

    const show = (next: ListenPhase) => { if (run.current === self) setPhase(next); };
    const enough = () => Boolean(options.enough?.(candidates(sessions)));
    const clearTimers = () => [silenceTimer, deadlineTimer, graceTimer, openTimer, continueTimer].forEach((timer) => window.clearTimeout(timer));

    const finish = (outcome: string[] | null | SpeechCheckError) => {
      if (done) return;
      done = true;
      clearTimers();
      const current = engine;
      engine = null;
      if (current) { current.onresult = null; current.onerror = null; current.onend = null; try { current.abort(); } catch { /* déjà arrêtée */ } }
      if (run.current === self) { run.current = null; setPhase('idle'); setText(''); }
      if (outcome instanceof SpeechCheckError) reject(outcome); else resolve(outcome);
    };
    const conclude = () => {
      const heard = candidates(sessions);
      if (heard.length) finish(heard);
      else finish(failure ?? []);
    };
    /** Fin demandée (silence, durée, bouton) : le navigateur rend son texte final, puis `onend`. */
    const end = () => {
      if (done || ending) return;
      ending = true;
      clearTimers();
      show('finishing');
      try { engine?.stop(); } catch { conclude(); return; }
      graceTimer = window.setTimeout(conclude, FINISH_GRACE_MS);
    };
    const armSilence = () => {
      window.clearTimeout(silenceTimer);
      if (!continuous || ending) return;
      silenceTimer = window.setTimeout(end, enough() ? options.quickSilenceMs ?? QUICK_SILENCE_MS : options.silenceMs ?? SILENCE_MS);
    };

    const open = () => {
      const recognition = new Constructor();
      recognition.lang = 'de-DE';
      recognition.interimResults = true;
      recognition.maxAlternatives = LISTEN_ALTERNATIVES;
      recognition.continuous = continuous;
      const session: Segment[] = [];
      sessions.push(session);
      const ready = () => { window.clearTimeout(openTimer); if (!ending) show(heardSomething ? 'hearing' : 'listening'); };
      recognition.onstart = ready;
      recognition.onaudiostart = ready;
      recognition.onspeechstart = () => { if (!ending) show('hearing'); };
      recognition.onresult = (event) => {
        if (done || engine !== recognition) return;
        session.length = 0;
        for (let index = 0; index < event.results.length; index++) {
          const result = event.results[index];
          const alternatives = Array.from({ length: result.length }, (_, position) => clean(result[position]?.transcript ?? '')).filter(Boolean);
          if (alternatives.length) session.push({ alternatives, final: result.isFinal });
        }
        const live = candidates(sessions)[0] ?? '';
        if (live) {
          heardSomething = true;
          window.clearTimeout(continueTimer);
          window.clearTimeout(openTimer);
          if (!ending) show('hearing');
        }
        if (run.current === self) setText(live);
        armSilence();
      };
      recognition.onerror = (event) => {
        if (done || engine !== recognition) return;
        // « no-speech » et « aborted » ne sont pas des pannes : la fin de l'écoute décide (relance ou résultat).
        if (event.error === 'no-speech' || event.error === 'aborted') return;
        failure = knownError(event.error);
      };
      recognition.onend = () => {
        if (done || engine !== recognition) return;
        if (ending) { conclude(); return; }
        if (failure) { conclude(); return; }
        const remaining = deadline - Date.now();
        const complete = heardSomething && enough();
        if (!complete && remaining > 1000 && sessions.length < MAX_SESSIONS) {
          // Rien entendu (voix faible, élève en retard) ou phrase incomplète : on écoute encore.
          try {
            open();
            if (heardSomething) continueTimer = window.setTimeout(end, CONTINUE_MS);
            return;
          } catch { /* relance impossible : on garde ce qui a été entendu */ }
        }
        conclude();
      };
      engine = recognition;
      recognition.start();
    };

    const self: Run = {
      stop: () => { if (!done) end(); },
      cancel: () => finish(null),
    };
    run.current = self;
    setText('');
    setPhase('opening');
    try {
      open();
    } catch {
      finish(new SpeechCheckError('start-failed', 'La reconnaissance vocale n’a pas pu démarrer. Réessayez.'));
      return;
    }
    openTimer = window.setTimeout(() => { if (!done && !ending) show(heardSomething ? 'hearing' : 'listening'); }, OPEN_FALLBACK_MS);
    deadlineTimer = window.setTimeout(end, Math.max(1000, deadline - started));
  }), []);

  return { supported, phase, listening: phase !== 'idle', text, listen, stop, cancel };
}

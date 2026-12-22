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
 * - le son en cours sur la page (le modèle) est coupé avant d'écouter : le micro ne doit pas transcrire le haut-parleur ;
 * - il fallait parler fort : la reconnaissance du navigateur ouvre le micro sans gain automatique ni réduction du bruit.
 *   Sur ordinateur (Chromium 135 et plus), l'application ouvre elle-même le micro, amplifie la voix faible et donne ce
 *   son à la reconnaissance (`speech/capture.ts`) ; la voix mesurée évite aussi de couper un élève qui parle encore
 *   (silence, durée maximale) et distingue « rien entendu » de « entendu mais pas compris » (`heardVoice`). Hors de
 *   Google Chrome, où elle est vérifiée, la piste est surveillée : si elle ne donne aucun texte alors que l'élève
 *   parle, la même écoute reprend par le micro du navigateur ; si celui-ci reconnaît alors la suite, la piste est
 *   écartée sur cet appareil jusqu'à la prochaine version du navigateur (un bruit de fond, lui, ne l'écarte pas).
 *   Sur Android, iPhone et iPad, la reconnaissance est celle du système : elle ouvre seule le micro, rien ne change.
 *
 * La comparaison tolérante (`speech-match.ts`, même règle au serveur) compense le reste à la notation.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusMode } from '../exchanges/focus';
import {
  openVoiceCapture, rememberTrackFails, rememberTrackWorks, shouldCaptureForRecognition, trackKnowledge, type VoiceCapture,
} from './capture';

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
  start(track?: MediaStreamTrack): void; stop(): void; abort(): void;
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
  'no-speech': { text: 'Nous n’avons rien entendu. Attendez « Parlez », puis dites la phrase d’une voix normale : inutile de parler fort.', fallback: false },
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

/** Voix captée par l'application, mais aucun mot reconnu : l'élève n'a pas à parler plus fort, seulement plus distinctement. */
export const UNCLEAR_SPEECH = 'Nous vous avons entendu, mais sans reconnaître les mots. Réessayez en articulant, un peu plus près du micro.';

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
/** Mesure de la voix captée par l'application (vumètre, élève qui parle encore, garde-fou de la piste). */
const WATCH_MS = 100;
/** Voix captée depuis moins longtemps que cela : l'élève parle encore. */
const SPEAKING_MS = 500;
/** L'élève parle encore à la durée maximale : prolongations d'une seconde et demie, trois au plus. */
const EXTEND_MS = 1500;
const MAX_EXTENSIONS = 3;
/**
 * Garde-fou de la piste là où elle n'est pas encore confirmée : une seconde et demie de voix captée, trois secondes
 * après la première voix, et toujours aucun texte → la même écoute reprend par le micro du navigateur.
 */
const TRACK_VOICE_SECONDS = 1.5;
const TRACK_PATIENCE_MS = 3000;
/** Écoute par la piste refermée d'elle-même plus vite que cela, sans texte : deux fois de suite, la piste est abandonnée. */
const SHORT_SESSION_MS = 1200;
/** Erreurs de la reconnaissance qui peuvent venir de la piste : nouvel essai par le micro du navigateur. */
const TRACK_ERRORS = new Set(['audio-capture', 'network', 'service-not-allowed', 'language-not-supported']);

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
 * `text` : ce que le navigateur entend en direct ; `level` : niveau de la voix de 0 à 1 quand l'application capte
 * elle-même le micro (0 sinon) ; `heardVoice()` : la dernière écoute a capté une voix. `listen`, `stop`, `cancel` et
 * `heardVoice` sont stables.
 */
export function useListening() {
  const supported = useRef(speechRecognition() !== null).current;
  const [phase, setPhase] = useState<ListenPhase>('idle');
  // EVO-146 : exercice au micro, écran concentré tant que le micro écoute.
  useFocusMode('micro', phase !== 'idle');
  const [text, setText] = useState('');
  const [level, setLevel] = useState(0);
  const run = useRef<Run | null>(null);
  const voice = useRef(false);
  /** Vrai si la dernière écoute a capté une voix (mesurée par l'application) : « entendu mais pas compris ». */
  const heardVoice = useCallback(() => voice.current, []);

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
    voice.current = false;
    const continuous = !isAndroid();
    let deadline = Date.now() + options.maxSeconds * 1000;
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
    let reopenTimer = 0;
    let watchTimer = 0;
    /** Capture de l'application (ordinateur) ; null : la reconnaissance ouvre elle-même le micro. */
    let capture: VoiceCapture | null = null;
    /** La session en cours écoute la piste de l'application ; un texte est déjà venu par elle. */
    let viaTrack = false;
    let trackHeard = false;
    let firstVoice = 0;
    let extensions = 0;
    let sessionStart = 0;
    let shortSessions = 0;
    /** La piste vient d'être quittée faute de texte : si le micro du navigateur reconnaît la suite, elle est écartée. */
    let suspect = false;
    let shown: ListenPhase = 'opening';

    const show = (next: ListenPhase) => { shown = next; if (run.current === self) setPhase(next); };
    const enough = () => Boolean(options.enough?.(candidates(sessions)));
    const clearTimers = () => [silenceTimer, deadlineTimer, graceTimer, openTimer, continueTimer, reopenTimer].forEach((timer) => window.clearTimeout(timer));
    /** L'élève parle encore, d'après la voix mesurée par l'application. */
    const speaking = () => Boolean(capture?.measured) && capture!.sinceVoice() < SPEAKING_MS;
    const dropCapture = () => {
      window.clearInterval(watchTimer);
      capture?.close();
      capture = null;
      viaTrack = false;
      if (run.current === self) setLevel(0);
    };
    const detach = () => {
      const current = engine;
      engine = null;
      if (current) { current.onresult = null; current.onerror = null; current.onend = null; try { current.abort(); } catch { /* déjà arrêtée */ } }
    };

    const finish = (outcome: string[] | null | SpeechCheckError) => {
      if (done) return;
      done = true;
      clearTimers();
      detach();
      dropCapture();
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
      // Arrêt demandé avant que l'écoute ait commencé (micro en ouverture) : écoute interrompue, sans « rien entendu ».
      if (!engine) { finish(null); return; }
      show('finishing');
      try { engine.stop(); } catch { conclude(); return; }
      graceTimer = window.setTimeout(conclude, FINISH_GRACE_MS);
    };
    const armSilence = () => {
      window.clearTimeout(silenceTimer);
      if (!continuous || ending) return;
      silenceTimer = window.setTimeout(() => {
        // La reconnaissance tarde à rendre les derniers mots alors que l'élève parle encore : on ne le coupe pas.
        if (!enough() && speaking() && Date.now() < deadline) { armSilence(); return; }
        end();
      }, enough() ? options.quickSilenceMs ?? QUICK_SILENCE_MS : options.silenceMs ?? SILENCE_MS);
    };
    /** Durée maximale atteinte : prolongée tant que l'élève parle encore (trois fois au plus). */
    const onDeadline = () => {
      if (done || ending) return;
      if (speaking() && extensions < MAX_EXTENSIONS) {
        extensions += 1;
        deadline = Date.now() + EXTEND_MS;
        deadlineTimer = window.setTimeout(onDeadline, EXTEND_MS);
        return;
      }
      end();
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
          if (viaTrack && !trackHeard) { trackHeard = true; rememberTrackWorks(); }
          if (suspect && !viaTrack) { suspect = false; rememberTrackFails(); }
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
        // Panne qui peut venir de la piste, avant tout texte : même écoute par le micro du navigateur.
        if (viaTrack && !trackHeard && !ending && TRACK_ERRORS.has(event.error) && trackKnowledge() !== 'ok') {
          leaveTrack(event.error !== 'network');
          return;
        }
        failure = knownError(event.error);
      };
      recognition.onend = () => {
        if (done || engine !== recognition) return;
        if (ending) { conclude(); return; }
        if (failure) { conclude(); return; }
        // Piste jamais confirmée et écoutes qui se referment aussitôt, sans texte : le navigateur ne la prend pas.
        if (viaTrack && !trackHeard && Date.now() - sessionStart < SHORT_SESSION_MS && trackKnowledge() !== 'ok') {
          shortSessions += 1;
          if (shortSessions >= 2) { leaveTrack(true); return; }
        }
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
      viaTrack = false;
      sessionStart = Date.now();
      if (capture) {
        try {
          recognition.start(capture.track);
          viaTrack = true;
          return;
        } catch {
          // Piste refusée par ce navigateur : son propre micro.
          dropCapture();
        }
      }
      recognition.start();
    };

    const startFailed = () => finish(new SpeechCheckError('start-failed', 'La reconnaissance vocale n’a pas pu démarrer. Réessayez.'));
    /** Durée maximale et ouverture du micro, comptées à partir du moment où l'écoute commence vraiment. */
    const arm = () => {
      window.clearTimeout(openTimer);
      window.clearTimeout(deadlineTimer);
      deadline = Date.now() + options.maxSeconds * 1000;
      openTimer = window.setTimeout(() => { if (!done && !ending) show(heardSomething ? 'hearing' : 'listening'); }, OPEN_FALLBACK_MS);
      deadlineTimer = window.setTimeout(onDeadline, Math.max(1000, options.maxSeconds * 1000));
    };
    /**
     * La piste de l'application ne donne rien (aucun texte alors que l'élève parle, ou panne) : la même écoute reprend
     * par le micro du navigateur, avec toute sa durée. `suspected` : si ce micro reconnaît la suite, la piste est écartée
     * sur cet appareil (une panne de réseau n'accuse pas la piste).
     */
    function leaveTrack(suspected: boolean) {
      if (done || ending) return;
      suspect = suspected;
      detach();
      dropCapture();
      sessions.length = 0;
      show('opening');
      // Le navigateur finit d'arrêter l'écoute précédente avant d'en ouvrir une autre.
      reopenTimer = window.setTimeout(() => {
        if (done || ending) return;
        try { open(); } catch { startFailed(); return; }
        arm();
      }, 150);
    }
    /** Toutes les 100 ms : vumètre, « Je vous écoute » dès que la voix est captée, garde-fou de la piste. */
    const watch = () => {
      if (done || !capture) return;
      if (run.current === self) setLevel(capture.level());
      const voiced = capture.voicedSeconds();
      if (voiced > 0) {
        voice.current = true;
        if (!firstVoice) firstVoice = Date.now();
        if (shown === 'listening' && !ending && capture.sinceVoice() < SPEAKING_MS) show('hearing');
      }
      if (viaTrack && !trackHeard && !heardSomething && !ending && firstVoice && voiced >= TRACK_VOICE_SECONDS
        && Date.now() - firstVoice >= TRACK_PATIENCE_MS && trackKnowledge() !== 'ok') leaveTrack(true);
    };
    const begin = () => {
      if (done || ending) return;
      try { open(); } catch { startFailed(); return; }
      arm();
      if (capture?.measured) watchTimer = window.setInterval(watch, WATCH_MS);
    };

    const self: Run = {
      stop: () => { if (!done) end(); },
      cancel: () => finish(null),
    };
    run.current = self;
    setText('');
    setLevel(0);
    setPhase('opening');
    if (shouldCaptureForRecognition()) {
      // Micro refusé, absent ou occupé : la reconnaissance du navigateur ouvre le sien et dit elle-même ce qui manque.
      openVoiceCapture().then((opened) => {
        if (done || ending) { opened.close(); return; }
        capture = opened;
        begin();
      }, () => begin());
    } else {
      begin();
    }
  }), []);

  return { supported, phase, listening: phase !== 'idle', text, level, heardVoice, listen, stop, cancel };
}

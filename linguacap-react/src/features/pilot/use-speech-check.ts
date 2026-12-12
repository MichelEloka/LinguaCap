/**
 * Micro de l'écoute suivie : l'élève prononce une lettre ou répète une réplique.
 * - `useSpeechCheck` : reconnaissance vocale du navigateur (Chrome, Edge, Safari), en allemand ; les alternatives
 *   reconnues se vérifient avec `letterHeard` ou `checkLine` (follow-speech.ts).
 * - `useVoiceCheck` : repli sans reconnaissance (Firefox…) ou quand son service ne répond pas ; le micro vérifie
 *   seulement que l'élève a parlé.
 *
 * Le micro ne doit jamais écouter pendant que le modèle joue : la reconnaissance transcrirait le haut-parleur (et
 * validerait le modèle à la place de l'élève), la détection compterait le son du modèle comme sa voix. Appeler `listen`
 * après la fin du segment, et `abort` si l'élève relance le son pendant l'écoute.
 *
 * `listen` résout le résultat, ou `null` / `false` si l'écoute est interrompue (`abort`, `stop` pour la détection, nouvel
 * appel, fermeture de l'écran), et rejette avec une `SpeechCheckError` pour toute autre erreur, gardée aussi dans
 * `error` pour l'affichage. `listen`, `stop` et `abort` sont stables.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { recognitionErrors, speechRecognition, type RecognitionResult } from './study-speak';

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

/** Écoute en cours : `stop` la termine normalement, `cancel` l'interrompt. */
interface Run { stop(): void; cancel(): void }

function useRun() {
  const run = useRef<Run | null>(null);
  useEffect(() => () => run.current?.cancel(), []);
  return run;
}

const SPEECH_SECONDS = 6;
const ALTERNATIVES = 5;
/** Délai laissé au navigateur pour rendre le texte après l'arrêt automatique. */
const END_GRACE = 3000;

/**
 * Reconnaissance vocale de-DE. `listen` résout les alternatives finales (sans doublon, au plus cinq ; `[]` si rien
 * n'a été entendu, erreur « no-speech » comprise) ; l'écoute s'arrête d'elle-même au silence ou après `maxSeconds`.
 * `stop` termine l'écoute et garde ce qui a été entendu, `abort` l'interrompt (`null`). `interim` : texte provisoire.
 */
export function useSpeechCheck() {
  const supported = useRef(speechRecognition() !== null).current;
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState<SpeechCheckError | null>(null);
  const run = useRun();

  const stop = useCallback(() => run.current?.stop(), [run]);
  const abort = useCallback(() => run.current?.cancel(), [run]);

  const listen = useCallback((options: { maxSeconds?: number } = {}) => new Promise<string[] | null>((resolve, reject) => {
    run.current?.cancel();
    setInterim('');
    const Constructor = speechRecognition();
    if (!Constructor) {
      const failure = new SpeechCheckError('unsupported', 'Votre navigateur ne propose pas la reconnaissance vocale (elle existe dans Chrome et Edge).');
      setError(failure);
      reject(failure);
      return;
    }
    setError(null);
    const engine = new Constructor();
    engine.lang = 'de-DE';
    engine.interimResults = true;
    engine.maxAlternatives = ALTERNATIVES;
    engine.continuous = false;
    let finals: string[] = [];
    let failure: SpeechCheckError | null = null;
    let done = false;
    let timer = 0;
    const finish = (outcome: string[] | null | SpeechCheckError) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      if (run.current === self) {
        run.current = null;
        setListening(false);
        setInterim('');
      }
      if (outcome instanceof SpeechCheckError) {
        setError(outcome);
        reject(outcome);
      } else {
        resolve(outcome);
      }
    };
    const end = () => finish(failure ?? [...new Set(finals.map((text) => text.trim()).filter(Boolean))].slice(0, ALTERNATIVES));
    const self: Run = { stop: () => engine.stop(), cancel: () => { finish(null); engine.abort(); } };

    engine.onresult = (event) => {
      if (done) return;
      const results: RecognitionResult[] = Array.from({ length: event.results.length }, (_, index) => event.results[index]);
      const finished = results.filter((result) => result.isFinal);
      if (finished.length === 1) {
        finals = Array.from({ length: finished[0].length }, (_, index) => finished[0][index].transcript);
      } else if (finished.length > 1) {
        finals = [finished.map((result) => result[0]?.transcript ?? '').join(' ')];
      }
      setInterim(results.map((result) => result[0]?.transcript ?? '').join(' ').replace(/\s+/g, ' ').trim());
    };
    // « no-speech » n'est pas une erreur ici : la fin de l'écoute résout alors [].
    engine.onerror = (event) => {
      if (done || event.error === 'no-speech') return;
      const known = recognitionErrors[event.error];
      failure = new SpeechCheckError(event.error, known?.text ?? 'La reconnaissance vocale a rencontré un problème. Réessayez.', known?.fallback ?? true);
    };
    engine.onend = end;

    run.current = self;
    try {
      engine.start();
      setListening(true);
      // Arrêt automatique, puis fin forcée si le navigateur ne signale pas la fin de l'écoute.
      timer = window.setTimeout(() => {
        engine.stop();
        timer = window.setTimeout(() => { end(); engine.abort(); }, END_GRACE);
      }, (options.maxSeconds ?? SPEECH_SECONDS) * 1000);
    } catch {
      finish(new SpeechCheckError('start-failed', 'La reconnaissance vocale n’a pas pu démarrer. Réessayez.'));
    }
  }), [run]);

  return { supported, listening, interim, error, listen, stop, abort };
}

// ---------------------------------------------------------------------------------------------------------------------
// Détection de voix (sans reconnaissance)
// ---------------------------------------------------------------------------------------------------------------------

/** Mesure du niveau toutes les 50 ms. */
const TICK = 50;
/** Bruit ambiant mesuré pendant les 300 premières ms (l'élève commence à parler après). */
const CALIBRATION = 0.3;
/** Secondes de voix cumulées : réussite immédiate. */
const ENOUGH = 0.4;
/** Secondes de voix suffisantes quand l'élève s'arrête : une lettre isolée est brève. */
const SHORT = 0.2;
/** Secondes de silence après la voix qui terminent l'essai. */
const PAUSE = 0.7;
/** Moyenne quadratique qui remplit le vumètre. */
const FULL_SCALE = 0.25;

/** Seuil de voix : trois fois le bruit ambiant (médiane), borné pour un micro très silencieux ou une voix dès le départ. */
function voiceThreshold(noise: number[]) {
  const sorted = [...noise].sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
  return Math.min(0.08, Math.max(0.015, median * 3));
}

function micError(failure: unknown): SpeechCheckError {
  const name = typeof failure === 'object' && failure !== null && 'name' in failure ? String(failure.name) : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return new SpeechCheckError('not-allowed', 'Le micro est refusé : autorisez-le dans votre navigateur, ou continuez sans micro.');
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return new SpeechCheckError('audio-capture', 'Aucun micro n’a été trouvé. Branchez-en un, ou continuez sans micro.');
  }
  if (name === 'NotReadableError' || name === 'AbortError') {
    return new SpeechCheckError('audio-capture', 'Le micro ne répond pas : il est peut-être utilisé par une autre application.');
  }
  return new SpeechCheckError('start-failed', 'Le micro n’a pas pu être ouvert. Réessayez.');
}

/**
 * Détection de voix au micro : `listen` résout `true` dès que l'élève a parlé assez (0,4 s de voix cumulée au-dessus d'un
 * seuil tiré du bruit ambiant, ou 0,2 s suivies d'un silence), `false` au bout de `maxSeconds` (6 par défaut) ou si
 * l'écoute est interrompue (`stop`, `abort`, nouvel appel). `level` (0 à 1) anime un vumètre. Le micro est toujours
 * libéré à la fin (pistes arrêtées, contexte audio fermé), y compris à la fermeture de l'écran.
 */
export function useVoiceCheck() {
  const supported = useRef(typeof window !== 'undefined' && 'AudioContext' in window && Boolean(navigator.mediaDevices?.getUserMedia)).current;
  const [listening, setListening] = useState(false);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<SpeechCheckError | null>(null);
  const run = useRun();

  const stop = useCallback(() => run.current?.cancel(), [run]);

  const listen = useCallback((maxSeconds = SPEECH_SECONDS) => new Promise<boolean>((resolve, reject) => {
    run.current?.cancel();
    if (!supported) {
      const failure = new SpeechCheckError('unsupported', 'Votre navigateur ne permet pas d’utiliser le micro.');
      setError(failure);
      reject(failure);
      return;
    }
    setError(null);
    let done = false;
    let stream: MediaStream | null = null;
    let context: AudioContext | null = null;
    let timer = 0;
    const finish = (outcome: boolean | SpeechCheckError) => {
      if (done) return;
      done = true;
      window.clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
      context?.close().catch(() => undefined);
      if (run.current === self) {
        run.current = null;
        setListening(false);
        setLevel(0);
      }
      if (outcome instanceof SpeechCheckError) {
        setError(outcome);
        reject(outcome);
      } else {
        resolve(outcome);
      }
    };
    const self: Run = { stop: () => finish(false), cancel: () => finish(false) };
    run.current = self;
    setListening(true);

    navigator.mediaDevices.getUserMedia({ audio: true }).then(async (media) => {
      if (done) { media.getTracks().forEach((track) => track.stop()); return; }
      stream = media;
      const audio = new AudioContext();
      context = audio;
      await audio.resume().catch(() => undefined);
      if (done) return;
      const analyser = audio.createAnalyser();
      analyser.fftSize = 2048;
      audio.createMediaStreamSource(media).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const noise: number[] = [];
      const started = performance.now();
      let last = started;
      let threshold = 0;
      let voiced = 0;
      let silence = 0;
      timer = window.setInterval(() => {
        const now = performance.now();
        const step = (now - last) / 1000;
        last = now;
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const sample of samples) sum += sample * sample;
        const rms = Math.sqrt(sum / samples.length);
        setLevel(Math.round(Math.min(1, Math.sqrt(rms / FULL_SCALE)) * 50) / 50);
        const elapsed = (now - started) / 1000;
        if (elapsed < CALIBRATION) { noise.push(rms); return; }
        threshold ||= voiceThreshold(noise);
        if (rms >= threshold) { voiced += step; silence = 0; } else if (voiced > 0) silence += step;
        if (voiced >= ENOUGH || (voiced >= SHORT && silence >= PAUSE)) finish(true);
        else if (elapsed >= maxSeconds) finish(voiced >= SHORT);
      }, TICK);
    }).catch((failure: unknown) => finish(micError(failure)));
  }), [run, supported]);

  return { supported, listening, level, error, listen, stop, abort: stop };
}

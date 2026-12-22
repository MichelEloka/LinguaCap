/**
 * Micro de l'écoute suivie : l'élève prononce une lettre ou répète une réplique.
 * - `useSpeechCheck` : reconnaissance vocale du navigateur, en allemand, par l'écoute commune (`speech/listen.ts` :
 *   micro ouvert avant « À vous », pauses tolérées, relance si rien n'est entendu) ; les transcriptions se vérifient avec
 *   `letterHeard` ou `checkLine` (follow-speech.ts), qui disent aussi quand la réponse suffit pour finir plus vite.
 * - `useVoiceCheck` : repli sans reconnaissance (Firefox…) ou quand son service ne répond pas ; le micro vérifie
 *   seulement que l'élève a parlé, même à voix basse (`speech/capture.ts`).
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
import { useFocusMode } from '../exchanges/focus';
import { canCaptureVoice, openVoiceCapture, type VoiceCapture } from '../speech/capture';
import { SpeechCheckError, useListening } from '../speech/listen';

export { SpeechCheckError };

/** Écoute en cours : `stop` la termine normalement, `cancel` l'interrompt. */
interface Run { stop(): void; cancel(): void }

function useRun() {
  const run = useRef<Run | null>(null);
  useEffect(() => () => run.current?.cancel(), []);
  return run;
}

const SPEECH_SECONDS = 6;

/**
 * Reconnaissance vocale de-DE. `listen` résout les transcriptions candidates (au plus cinq ; `[]` si rien n'a été
 * entendu) ; l'écoute s'arrête au silence qui suit la parole (plus vite quand `enough` est vrai) ou après `maxSeconds`.
 * `stop` termine l'écoute et garde ce qui a été entendu, `abort` l'interrompt (`null`). `interim` : texte entendu en
 * direct ; `phase` : « opening » tant que le micro s'ouvre ; `level` : niveau de la voix captée (vumètre) ;
 * `heardVoice()` : la dernière écoute a capté une voix.
 */
export function useSpeechCheck() {
  const ear = useListening();
  const [error, setError] = useState<SpeechCheckError | null>(null);
  const { listen: start } = ear;

  const listen = useCallback(async (options: { maxSeconds?: number; enough?: (transcripts: string[]) => boolean } = {}) => {
    setError(null);
    try {
      return await start({ maxSeconds: options.maxSeconds ?? SPEECH_SECONDS, enough: options.enough });
    } catch (failure) {
      const value = failure instanceof SpeechCheckError ? failure : new SpeechCheckError('start-failed', 'La reconnaissance vocale n’a pas pu démarrer. Réessayez.');
      setError(value);
      throw value;
    }
  }, [start]);

  return {
    supported: ear.supported, listening: ear.listening, phase: ear.phase, interim: ear.text, level: ear.level, heardVoice: ear.heardVoice, error,
    listen, stop: ear.stop, abort: ear.cancel,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Détection de voix (sans reconnaissance)
// ---------------------------------------------------------------------------------------------------------------------

/** Mesure toutes les 50 ms. */
const TICK = 50;
/** Secondes de voix cumulées : réussite immédiate. */
const ENOUGH = 0.35;
/** Secondes de voix suffisantes quand l'élève s'arrête : une lettre isolée est brève. */
const SHORT = 0.15;
/** Secondes de silence après la voix qui terminent l'essai. */
const PAUSE = 0.7;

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
 * Détection de voix au micro : `listen` résout `true` dès que l'élève a parlé assez (0,35 s de voix cumulée, ou 0,15 s
 * suivies d'un silence), `false` au bout de `maxSeconds` (6 par défaut) ou si l'écoute est interrompue (`stop`, `abort`,
 * nouvel appel). La voix est mesurée par la capture de l'application (`speech/capture.ts` : gain automatique, réduction
 * du bruit, voix repérée au-dessus du bruit ambiant suivi en continu) : une voix faible ou un élève loin de l'appareil
 * est entendu, sans avoir à parler fort. `level` (0 à 1) anime un vumètre. Le micro est toujours libéré à la fin, y
 * compris à la fermeture de l'écran.
 */
export function useVoiceCheck() {
  const supported = useRef(canCaptureVoice()).current;
  const [listening, setListening] = useState(false);
  // EVO-146 : exercice au micro, écran concentré tant que le micro écoute.
  useFocusMode('micro', listening);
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
    let capture: VoiceCapture | null = null;
    let timer = 0;
    const finish = (outcome: boolean | SpeechCheckError) => {
      if (done) return;
      done = true;
      window.clearInterval(timer);
      capture?.close();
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

    openVoiceCapture().then((opened) => {
      if (done) { opened.close(); return; }
      capture = opened;
      if (!opened.measured) { finish(new SpeechCheckError('start-failed', 'Le micro n’a pas pu être ouvert. Réessayez.')); return; }
      const started = performance.now();
      timer = window.setInterval(() => {
        setLevel(opened.level());
        const voiced = opened.voicedSeconds();
        const elapsed = (performance.now() - started) / 1000;
        if (voiced >= ENOUGH || (voiced >= SHORT && opened.sinceVoice() >= PAUSE * 1000)) finish(true);
        else if (elapsed >= maxSeconds) finish(voiced >= SHORT);
      }, TICK);
    }).catch((failure: unknown) => finish(micError(failure)));
  }), [run, supported]);

  return { supported, listening, level, error, listen, stop, abort: stop };
}

/**
 * Son et micro des cartes : lecture du segment d'un mot dans le son du lexique du module (début et fin en secondes),
 * reconnaissance vocale du navigateur (allemand) pour la face « prononciation » par l'écoute commune
 * (`speech/listen.ts`), avec le repère des mots reconnus et la tolérance de la parole des répétitions notées.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CardAudio } from '../../integration/cards';
import { SpeechCheckError, UNCLEAR_SPEECH, useListening } from '../speech/listen';
import { spokenParts, type SpokenPart } from '../speech/speech-match';

/**
 * Lecteur partagé : un seul élément audio ; `play` lit un segment et s'arrête à sa fin (contrôle à chaque image), un
 * second appel sur la même clé l'interrompt. `onError` : son illisible (adresse expirée, réseau). `rate` (EVO-147,
 * écoute lente d'Écoute) : vitesse de lecture, 1 par défaut, hauteur de la voix gardée.
 */
export function useSegmentAudio(onError: () => void) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const source = useRef('');
  const frame = useRef(0);
  const ticket = useRef(0);
  const [playing, setPlaying] = useState<string | null>(null);
  const failed = useRef(onError);
  failed.current = onError;

  const stop = useCallback(() => {
    ticket.current += 1;
    cancelAnimationFrame(frame.current);
    audio.current?.pause();
    setPlaying(null);
  }, []);

  useEffect(() => () => { ticket.current += 1; cancelAnimationFrame(frame.current); audio.current?.pause(); }, []);

  const play = useCallback((key: string, segment: CardAudio | null, toggle = true, rate = 1) => {
    if (!segment?.url) return;
    if (toggle && playing === key) { stop(); return; }
    cancelAnimationFrame(frame.current);
    const current = ++ticket.current;
    const element = audio.current ?? new Audio();
    audio.current = element;
    element.pause();
    if (source.current !== segment.url) { source.current = segment.url; element.preload = 'auto'; element.src = segment.url; }
    const watch = () => {
      if (ticket.current !== current) return;
      if (element.paused || element.ended || element.currentTime >= segment.end) {
        if (!element.paused) element.pause();
        setPlaying((value) => (value === key ? null : value));
        return;
      }
      frame.current = requestAnimationFrame(watch);
    };
    const start = () => {
      if (ticket.current !== current) return;
      element.currentTime = segment.start;
      element.playbackRate = rate;
      element.play().then(() => {
        if (ticket.current !== current) return;
        setPlaying(key);
        frame.current = requestAnimationFrame(watch);
      }).catch((failure: unknown) => {
        if (ticket.current !== current || (failure instanceof DOMException && (failure.name === 'AbortError' || failure.name === 'NotAllowedError'))) return;
        setPlaying(null);
        failed.current();
      });
    };
    element.onerror = () => { source.current = ''; setPlaying(null); failed.current(); };
    if (element.readyState >= 1) start();
    else element.addEventListener('loadedmetadata', start, { once: true });
  }, [playing, stop]);

  return { playing, play, stop };
}

/** Avancement de l'essai au micro : « listening » couvre l'ouverture du micro et l'écoute. */
export type SpeechPhase = 'idle' | 'listening' | 'done';

/**
 * Essai au micro (Chrome, Edge, Safari) : écoute le mot ou la phrase en allemand, garde la meilleure transcription et la
 * part du modèle bien dite (tolérance de la parole). `supported` faux (Firefox…) : la face se fait à l'écoute et à
 * l'auto-évaluation. `beforeListen` coupe le son du modèle : le micro ne doit pas l'entendre.
 */
export function useSpeechAttempt(target: string, resetKey: unknown = null, beforeListen?: () => void) {
  const ear = useListening();
  const supported = ear.supported;
  const [result, setResult] = useState<{ transcript: string; words: SpokenPart[]; score: number } | null>(null);
  const [error, setError] = useState('');
  const quiet = useRef(beforeListen);
  quiet.current = beforeListen;
  const { cancel, stop, listen: start, heardVoice } = ear;

  useEffect(() => { cancel(); setResult(null); setError(''); }, [target, resetKey, cancel]);

  const listen = useCallback(() => {
    if (!supported || !target) return;
    if (ear.listening) { stop(); return; }
    setError('');
    setResult(null);
    quiet.current?.();
    start({ maxSeconds: 8, silenceMs: 1100, enough: (texts) => spokenParts(target, texts).score === 100 })
      .then((candidates) => {
        if (candidates === null) return;
        if (!candidates.length) {
          setError(heardVoice() ? UNCLEAR_SPEECH : 'Nous n’avons rien entendu. Attendez « Parlez », puis dites le mot d’une voix normale : inutile de parler fort.');
          return;
        }
        const { parts, score, transcript } = spokenParts(target, candidates);
        setResult({ transcript, words: parts, score });
      })
      .catch((failure: unknown) => {
        const code = failure instanceof SpeechCheckError ? failure.code : '';
        setError(code === 'not-allowed' || code === 'service-not-allowed'
          ? 'Le micro est refusé : autorisez-le dans votre navigateur, ou répétez à voix haute puis notez-vous.'
          : 'La reconnaissance vocale n’a pas fonctionné. Réessayez ou notez-vous vous-même.');
      });
  }, [supported, target, ear.listening, stop, start, heardVoice]);

  const phase: SpeechPhase = ear.listening ? 'listening' : result ? 'done' : 'idle';
  return {
    supported, phase, opening: ear.phase === 'opening', live: ear.text, transcript: result?.transcript ?? '', error,
    words: phase === 'done' ? result?.words ?? null : null,
    share: phase === 'done' && result ? result.score / 100 : null,
    listen,
  };
}

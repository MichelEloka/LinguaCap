/**
 * Son et micro des cartes : lecture du segment d'un mot dans le son du lexique du module (début et fin en secondes),
 * reconnaissance vocale du navigateur (allemand) pour la face « prononciation », avec le repère des mots reconnus.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CardAudio } from '../../integration/cards';
import { speechRecognition } from '../pilot/study-speak';

/**
 * Lecteur partagé : un seul élément audio ; `play` lit un segment et s'arrête à sa fin (contrôle à chaque image), un
 * second appel sur la même clé l'interrompt. `onError` : son illisible (adresse expirée, réseau).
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

  const play = useCallback((key: string, segment: CardAudio | null, toggle = true) => {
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

const normalize = (value: string) => value.toLocaleLowerCase('de').normalize('NFC').replace(/[.,;:!?¿¡"“”„«»()[\]…–—/]/g, ' ').replace(/\s+/g, ' ').trim();

/** Mots du modèle retrouvés dans le texte reconnu (repère visuel ; l'élève décide de sa note). */
export function matchWords(target: string, transcript: string) {
  const pool = new Map<string, number>();
  for (const word of normalize(transcript).split(' ')) if (word) pool.set(word, (pool.get(word) ?? 0) + 1);
  return target.split(/(\s+)/).map((part) => {
    const key = normalize(part);
    if (!key) return { part, heard: null as boolean | null };
    const left = pool.get(key) ?? 0;
    if (left > 0) pool.set(key, left - 1);
    return { part, heard: left > 0 };
  });
}

export type SpeechPhase = 'idle' | 'listening' | 'done';

/**
 * Essai au micro (Chrome, Edge, Safari) : écoute une phrase en allemand, garde la meilleure transcription et la part des
 * mots du modèle reconnus. `supported` faux (Firefox…) : la face se fait à l'écoute et à l'auto-évaluation.
 */
export function useSpeechAttempt(target: string, resetKey: unknown = null) {
  const supported = useRef(speechRecognition() !== null).current;
  const [phase, setPhase] = useState<SpeechPhase>('idle');
  const [transcript, setTranscript] = useState('');
  const [error, setError] = useState('');
  const engine = useRef<{ stop(): void; abort(): void } | null>(null);

  useEffect(() => () => engine.current?.abort(), []);
  useEffect(() => { engine.current?.abort(); engine.current = null; setPhase('idle'); setTranscript(''); setError(''); }, [target, resetKey]);

  const listen = useCallback(() => {
    const Constructor = speechRecognition();
    if (!Constructor) return;
    if (engine.current) { engine.current.stop(); return; }
    setError('');
    setTranscript('');
    const recognition = new Constructor();
    recognition.lang = 'de-DE';
    recognition.interimResults = true;
    recognition.maxAlternatives = 3;
    recognition.continuous = false;
    let best = '';
    let failed = false;
    recognition.onresult = (event) => {
      let text = '';
      for (let index = 0; index < event.results.length; index++) text += event.results[index][0]?.transcript ?? '';
      best = text.trim();
      setTranscript(best);
    };
    recognition.onerror = (event) => {
      failed = true;
      setError(event.error === 'not-allowed' || event.error === 'service-not-allowed'
        ? 'Le micro est refusé : autorisez-le dans votre navigateur, ou répétez à voix haute puis notez-vous.'
        : event.error === 'no-speech' ? 'Nous n’avons rien entendu. Approchez-vous du micro et réessayez.'
        : 'La reconnaissance vocale n’a pas fonctionné. Réessayez ou notez-vous vous-même.');
    };
    recognition.onend = () => {
      engine.current = null;
      setPhase(best ? 'done' : 'idle');
      if (!best && !failed) setError('Nous n’avons rien entendu. Approchez-vous du micro et réessayez.');
    };
    engine.current = recognition;
    try {
      recognition.start();
      setPhase('listening');
    } catch {
      engine.current = null;
      setError('La reconnaissance vocale n’a pas pu démarrer. Répétez à voix haute puis notez-vous.');
    }
  }, []);

  const words = transcript && phase === 'done' ? matchWords(target, transcript) : null;
  const counted = words?.filter((word) => word.heard !== null) ?? [];
  const share = counted.length ? counted.filter((word) => word.heard).length / counted.length : null;
  return { supported, phase, transcript, error, words, share, listen };
}

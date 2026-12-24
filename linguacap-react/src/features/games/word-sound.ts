/**
 * Son des mots allemands des jeux (EVO-147) : Paires cachées (carte retournée, liste des paires) et Der, die, das chrono
 * (liste des noms de la fin). Segment du son du cours quand le mot en a un, sinon voix allemande du navigateur s'il en a
 * une ; jamais une voix d'une autre langue.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CardAudio } from '../../integration/cards';
import type { LexiconAudio } from '../../integration/v4';
import { useSegmentAudio } from '../cards/card-media';

/** Mot à dire : nom (avec son article) et segment du son du cours s'il existe. */
export interface SpokenItem { id: string; word: string | null; article: 'der' | 'die' | 'das' | null; audio?: LexiconAudio | null }

const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function';
const germanVoice = () => (canSpeak() ? window.speechSynthesis.getVoices().find((voice) => voice.lang?.toLowerCase().startsWith('de')) ?? null : null);

/** Mot dit à voix haute : l'article avec le nom. */
export const spokenWord = (item: Pick<SpokenItem, 'word' | 'article'>) => `${item.article ? `${item.article} ` : ''}${item.word ?? ''}`.trim();

function speak(text: string) {
  const voice = germanVoice();
  if (!voice || !text) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = voice.lang || 'de-DE';
  utterance.voice = voice;
  utterance.rate = .9;
  synth.speak(utterance);
}

/** Voix allemande du navigateur (les voix se chargent parfois après la page). */
function useGermanVoice(): boolean {
  const [ready, setReady] = useState(() => Boolean(germanVoice()));
  useEffect(() => {
    if (!canSpeak()) return undefined;
    const synth = window.speechSynthesis;
    const update = () => setReady(Boolean(germanVoice()));
    synth.addEventListener?.('voiceschanged', update);
    update();
    return () => synth.removeEventListener?.('voiceschanged', update);
  }, []);
  return ready;
}

/**
 * Prononciation d'un mot allemand : segment du son du cours, sinon voix allemande du navigateur. `items` : les mots qui
 * peuvent se dire (allemands) ; `available` : au moins un peut se dire ; `canSay` : ce mot-là peut se dire (son du cours
 * ou voix) ; `playing` : clé `${prefix}:${id}` du mot joué.
 */
export function useWordSound(items: readonly SpokenItem[], prefix: string) {
  const voice = useGermanVoice();
  const fallback = useRef<SpokenItem | null>(null);
  const segment = useSegmentAudio(useCallback(() => {
    if (fallback.current) speak(spokenWord(fallback.current));
  }, []));
  const { play, stop: stopSegment } = segment;
  const say = useCallback((item: SpokenItem) => {
    fallback.current = item;
    if (item.audio?.url) play(`${prefix}:${item.id}`, item.audio as CardAudio, false);
    else speak(spokenWord(item));
  }, [play, prefix]);
  const stop = useCallback(() => { stopSegment(); if (canSpeak()) window.speechSynthesis.cancel(); }, [stopSegment]);
  useEffect(() => stop, [stop]);
  const available = voice || items.some((item) => Boolean(item.audio?.url));
  const canSay = useCallback((item: SpokenItem) => voice || Boolean(item.audio?.url), [voice]);
  return { say, stop, available, canSay, playing: segment.playing };
}

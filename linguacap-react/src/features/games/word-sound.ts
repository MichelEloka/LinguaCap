/**
 * Son des mots allemands des jeux (EVO-147) : Paires cachées (carte retournée, liste des paires), Der, die, das chrono et
 * jeux de cartes (listes des mots de la fin), Écoute et Écrire le mot (pendant la partie). Segment du son du cours quand
 * le mot en a un, sinon voix allemande du navigateur s'il en a une ; jamais une voix d'une autre langue. Écoute : écoute
 * lente (`say(item, { slow: true })`) et `onFail` quand aucun son n'a pu être lu (ni le cours, ni une voix allemande).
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

/** Vitesse de l'écoute lente : son du cours, voix du navigateur. */
const SLOW_SEGMENT = .7;
const SLOW_VOICE = .6;

function speak(text: string, rate = .9, events: { start?: () => void; end?: () => void } = {}): boolean {
  const voice = germanVoice();
  if (!voice || !text) return false;
  const synth = window.speechSynthesis;
  synth.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = voice.lang || 'de-DE';
  utterance.voice = voice;
  utterance.rate = rate;
  if (events.start) utterance.onstart = events.start;
  if (events.end) { utterance.onend = events.end; utterance.onerror = events.end; }
  synth.speak(utterance);
  return true;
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
 * ou voix) ; `playing` : clé `${prefix}:${id}` du mot joué (son du cours ou voix). EVO-147 : `say(item, { slow })` lit
 * plus lentement ; `onFail` : rien n'a pu être lu (son du cours illisible et pas de voix allemande).
 */
export function useWordSound(items: readonly SpokenItem[], prefix: string, onFail?: () => void) {
  const voice = useGermanVoice();
  const fallback = useRef<{ item: SpokenItem; slow: boolean } | null>(null);
  const failed = useRef(onFail);
  failed.current = onFail;
  const [speaking, setSpeaking] = useState<string | null>(null);
  const voiceSay = useCallback((item: SpokenItem, slow: boolean) => {
    const key = `${prefix}:${item.id}`;
    const spoken = speak(spokenWord(item), slow ? SLOW_VOICE : .9, {
      start: () => setSpeaking(key), end: () => setSpeaking((value) => (value === key ? null : value)),
    });
    if (!spoken) failed.current?.();
  }, [prefix]);
  const segment = useSegmentAudio(useCallback(() => {
    if (fallback.current) voiceSay(fallback.current.item, fallback.current.slow);
  }, [voiceSay]));
  const { play, stop: stopSegment } = segment;
  const say = useCallback((item: SpokenItem, options: { slow?: boolean } = {}) => {
    const slow = Boolean(options.slow);
    fallback.current = { item, slow };
    if (item.audio?.url) play(`${prefix}:${item.id}`, item.audio as CardAudio, false, slow ? SLOW_SEGMENT : 1);
    else voiceSay(item, slow);
  }, [play, prefix, voiceSay]);
  const stop = useCallback(() => { stopSegment(); setSpeaking(null); if (canSpeak()) window.speechSynthesis.cancel(); }, [stopSegment]);
  useEffect(() => stop, [stop]);
  const available = voice || items.some((item) => Boolean(item.audio?.url));
  const canSay = useCallback((item: SpokenItem) => voice || Boolean(item.audio?.url), [voice]);
  return { say, stop, available, canSay, playing: segment.playing ?? speaking };
}

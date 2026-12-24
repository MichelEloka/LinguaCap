/**
 * Parties communes des plateaux des jeux de cartes (EVO-068, EVO-154 ; réparties par jeu à EVO-147) : voix d'un mot,
 * file d'un jeu (une carte manquée revient une fois en fin de file, jamais en direct), raccourcis clavier et propriétés
 * d'un plateau. Chaque jeu a son fichier : MatchGame (Relier les mots), TypingGame (Écrire le mot), ListeningGame
 * (Écoute), SpeedGame (Contre-la-montre) ; la séance seule avec les cartes du jour est dans CardGames.tsx.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useToast } from '../../design/kit';
import type { GameAnswer } from '../../integration/games';
import { cardHeadword, type CardGrade, type ReviewCard } from '../../integration/cards';
import { useSegmentAudio } from './card-media';

// ---------------------------------------------------------------------------------------------------------------------
// Voix : son du lexique si la carte en a un, sinon voix allemande du navigateur
// ---------------------------------------------------------------------------------------------------------------------

export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function';
export const canHear = (card: ReviewCard) => Boolean(card.audio?.url) || canSpeak();

function speakGerman(text: string) {
  if (!canSpeak()) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'de-DE';
  utterance.rate = .9;
  const voice = synth.getVoices().find((item) => item.lang?.toLowerCase().startsWith('de'));
  if (voice) utterance.voice = voice;
  synth.speak(utterance);
}

/** Lecture d'un mot : segment du son du module, voix du navigateur si le son manque ou ne se lit pas. */
export function useWordVoice() {
  const toast = useToast();
  const fallback = useRef<ReviewCard | null>(null);
  const segment = useSegmentAudio(useCallback(() => {
    const card = fallback.current;
    if (card && canSpeak()) speakGerman(cardHeadword(card));
    else toast('Le son n’a pas pu être lu. Réessayez dans un instant.', 'warning');
  }, [toast]));
  const say = useCallback((card: ReviewCard) => {
    fallback.current = card;
    if (card.audio?.url) segment.play(`${card.id}:game`, card.audio, false);
    else speakGerman(cardHeadword(card));
  }, [segment]);
  const stop = useCallback(() => { segment.stop(); if (canSpeak()) window.speechSynthesis.cancel(); }, [segment]);
  return { say, stop, playing: segment.playing };
}

// ---------------------------------------------------------------------------------------------------------------------
// Réponses, file, clavier
// ---------------------------------------------------------------------------------------------------------------------

/** Révision d'une carte (POST …/review), sans effet en direct ni sur tout le niveau (mots du niveau). */
export type RecordAnswer = (card: ReviewCard, grade: CardGrade, ms: number) => void;

/**
 * File d'Écrire le mot et d'Écoute : une carte manquée revient une seule fois, en fin de file, s'il reste d'autres cartes
 * (EVO-147 : jamais tout de suite, le serveur ne compte un retour qu'après une autre réponse ; jamais en direct : `retry`
 * faux). `back` : la carte montrée est un retour (deuxième chance). La mise à jour reste pure (un retour ne revient pas :
 * c'est l'entrée qui le dit, pas un état à côté), car React peut la rejouer (mode strict).
 */
export function useQueue(cards: readonly ReviewCard[], retry = true) {
  const [queue, setQueue] = useState<{ card: ReviewCard; back: boolean }[]>(() => cards.map((card) => ({ card, back: false })));
  const [key, setKey] = useState(0);
  const advance = useCallback((card: ReviewCard, missed: boolean) => {
    setQueue((list) => {
      const head = list[0];
      if (!head || head.card.id !== card.id) return list;
      const rest = list.slice(1);
      return retry && missed && !head.back && rest.length ? [...rest, { card, back: true }] : rest;
    });
    setKey((value) => value + 1);
  }, [retry]);
  return { current: queue[0]?.card ?? null, back: queue[0]?.back ?? false, left: queue.length, advance, key };
}

export const missed = (grade: CardGrade) => grade === 'again';

export interface SpeedScore { right: number; answered: number }

/**
 * onAnswer : réponse de la manche notée par le serveur (lot B). EVO-154, partie en direct, tout le niveau, défi du jour :
 * `live` (mots du niveau, une carte manquée ne revient pas, pas de révision de l'appareil) et, pour Contre-la-montre,
 * `deadline` (fin commune de la manche, horloge de l'appareil ; le chrono est celui du cadre).
 */
export interface GameProps {
  cards: ReviewCard[]; pool: ReviewCard[]; record: RecordAnswer; onDone: (score?: SpeedScore) => void; onProgress: (done: number, left: number) => void;
  onAnswer: (answer: Omit<GameAnswer, 'atMs'>) => void; live?: boolean; deadline?: number;
}

/** Raccourcis clavier d'un jeu, inactifs dans un champ de saisie (sauf `inFields`) et dans une fenêtre. */
export function useKeys(handler: (event: KeyboardEvent) => void, enabled = true, inFields = false) {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('dialog')) return;
      if (!inFields && target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      latest.current(event);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled, inFields]);
}

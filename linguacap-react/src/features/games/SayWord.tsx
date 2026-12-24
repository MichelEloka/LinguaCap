/**
 * « Écouter » d'un mot allemand montré seul à la fin d'une partie (EVO-147 : corrections des jeux de classement, mot de
 * Lettres mêlées, plus long mot de Mot-fleuve) : son du cours s'il y en a un, sinon voix allemande de l'appareil ; rien
 * quand ce mot ne peut pas se dire. Les listes de mots (fiche commune word-list.css) ont leur propre colonne du son.
 */
import { useMemo } from 'react';
import { Volume2 } from 'lucide-react';
import type { LexiconAudio } from '../../integration/v4';
import { spokenWord, useWordSound, type SpokenItem } from './word-sound';

export function SayWord({ id, word, article = null, audio = null }: { id: string; word: string; article?: SpokenItem['article']; audio?: LexiconAudio | null }) {
  const item = useMemo<SpokenItem>(() => ({ id, word, article, audio }), [article, audio, id, word]);
  const items = useMemo(() => [item], [item]);
  const voice = useWordSound(items, 'say');
  if (!word || !voice.canSay(item)) return null;
  return (
    <button type="button" className="icon-button gm-say" onClick={() => voice.say(item)} aria-label={`Écouter : ${spokenWord(item)}`}
      aria-pressed={voice.playing === `say:${id}` || undefined}>
      <Volume2 size={16} aria-hidden="true" />
    </button>
  );
}

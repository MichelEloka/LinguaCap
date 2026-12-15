/**
 * Carte retournable : recto (question de la face) et verso (réponse), retournement en 3D de 240 ms (réduit à rien si
 * l'élève a demandé moins d'animations). La couleur du genre (der, die, das) marque le bandeau et l'article.
 * Faces : sens (allemand → français), rappel (français → allemand), genre (trois boutons der/die/das, corrigé aussitôt),
 * prononciation (écouter le mot, le répéter au micro si possible, voir les mots reconnus).
 */
import type { ReactNode } from 'react';
import { BookOpen, Check, Ear, Languages, Mic, NotebookPen, Pause, Shapes, Square, Volume2, X } from 'lucide-react';
import { cardHeadword, facetLabels, type CardFacet, type ReviewCard } from '../../integration/cards';
import { partOfSpeechLabels, type GermanArticle } from '../../integration/v4';
import type { useSpeechAttempt } from './card-media';
import { spokenClass, type SpokenPart } from '../speech/speech-match';

export const genderArticles: readonly GermanArticle[] = ['der', 'die', 'das'];

const facetIcons: Record<CardFacet, ReactNode> = {
  meaning: <BookOpen size={14} aria-hidden="true" />,
  recall: <Languages size={14} aria-hidden="true" />,
  gender: <Shapes size={14} aria-hidden="true" />,
  pronunciation: <Ear size={14} aria-hidden="true" />,
};

/** Origine lisible : « A1 · Hallo ! Se saluer… » ou « Mon carnet ». */
export function cardOrigin(card: ReviewCard) {
  if (card.source.kind === 'word') return 'Mon carnet';
  const title = card.source.moduleTitle ?? card.source.moduleId ?? 'Lexique';
  return card.source.levelCode ? `${card.source.levelCode} · ${title}` : title;
}

export interface CardAudioControl { playing: string | null; play: (key: string, segment: ReviewCard['audio'], toggle?: boolean) => void }

function SoundButton({ card, audio, size = 'md', label }: { card: ReviewCard; audio: CardAudioControl; size?: 'md' | 'lg'; label?: string }) {
  if (!card.audio?.url) return null;
  const key = `${card.id}:word`;
  const playing = audio.playing === key;
  const headword = cardHeadword(card);
  return (
    <button type="button" className={`rc-sound is-${size}${playing ? ' is-playing' : ''}`} onClick={() => audio.play(key, card.audio)}
      aria-pressed={playing} aria-label={playing ? `Arrêter : ${headword}` : `Écouter : ${headword}`}>
      {playing ? <Pause size={size === 'lg' ? 22 : 18} fill="currentColor" aria-hidden="true" /> : <Volume2 size={size === 'lg' ? 24 : 19} aria-hidden="true" />}
      {label && <span>{playing ? 'Arrêter' : label}</span>}
    </button>
  );
}

export function Article({ article, hidden = false }: { article: GermanArticle | null; hidden?: boolean }) {
  if (hidden) return <span className="rc-article is-blank" aria-label="article à trouver">?</span>;
  if (!article) return null;
  return <span className={`rc-article is-${article}`} lang="de">{article}</span>;
}

/** Mot allemand : article coloré, mot, et pluriel sur demande. */
export function GermanWord({ card, size = 'lg', hideArticle = false, plural = false }: { card: ReviewCard; size?: 'lg' | 'md'; hideArticle?: boolean; plural?: boolean }) {
  return (
    <div className={`rc-word is-${size}`}>
      <p className="rc-word-line"><Article article={card.article} hidden={hideArticle} /><strong lang="de">{card.word}</strong></p>
      {plural && card.plural && <p className="rc-plural"><span className="sr-only">pluriel : </span><span aria-hidden="true">pl. </span><span lang="de">die {card.plural}</span></p>}
    </div>
  );
}

function FaceHead({ card }: { card: ReviewCard }) {
  return (
    <header className="rc-face-head">
      <span className="rc-facet">{facetIcons[card.facet]}{facetLabels[card.facet].short}</span>
      <span className="rc-origin" title={cardOrigin(card)}>{card.source.kind === 'word' && <NotebookPen size={13} aria-hidden="true" />}{cardOrigin(card)}</span>
    </header>
  );
}

function Example({ card }: { card: ReviewCard }) {
  if (!card.example) return null;
  return <p className="rc-example" lang="de">{card.example}</p>;
}

/** Mots du modèle bien dits (vert), approchés (orange) ou manqués (barrés), comme la répétition validée. */
export function HeardWords({ words }: { words: SpokenPart[] }) {
  return (
    <span className="rc-heard" lang="de">
      {words.map((word, index) => <span key={index} className={spokenClass(word.status)}>{word.part}</span>)}
    </span>
  );
}

function SpeechPanel({ speech, target }: { speech: ReturnType<typeof useSpeechAttempt>; target: string }) {
  if (!speech.supported) {
    return <p className="rc-speech-note">Répétez le mot à voix haute, puis retournez la carte pour vous noter.</p>;
  }
  const listening = speech.phase === 'listening';
  return (
    <div className={`rc-speech${listening ? ' is-listening' : ''}`}>
      <button type="button" className="rc-mic" onClick={speech.listen} aria-pressed={listening}
        aria-label={listening ? 'Arrêter l’écoute' : speech.phase === 'done' ? 'Répéter encore au micro' : `Répéter au micro : ${target}`}>
        <span className="rc-mic-wave" aria-hidden="true" />
        {listening ? <Square size={18} fill="currentColor" aria-hidden="true" /> : <Mic size={22} aria-hidden="true" />}
      </button>
      <div className="rc-speech-text" aria-live="polite">
        {listening ? (speech.opening ? <><strong>Ouverture du micro…</strong><small>Attendez « Parlez ! ».</small></>
          : <><strong>Parlez !</strong>{speech.live ? <small lang="de">{speech.live}</small> : <small>Dites le mot d’une voix normale.</small>}</>)
          : speech.words ? <><small>Reconnu</small><HeardWords words={speech.words} /></>
          : <><strong>Répéter au micro</strong><small>Facultatif : vous pouvez aussi répéter sans micro.</small></>}
        {speech.error && <small className="rc-speech-error" role="alert">{speech.error}</small>}
      </div>
    </div>
  );
}

function Front({ card, audio, speech, gender, onGender, onFlip }: FlashcardProps) {
  switch (card.facet) {
    case 'recall':
      return (
        <div className="rc-face-body" onClick={(event) => { if (!(event.target as HTMLElement).closest('button')) onFlip(); }}>
          <p className="rc-prompt">Comment dit-on en allemand ?</p>
          <p className="rc-translation is-lg">{card.translation}</p>
          {card.partOfSpeech && <p className="rc-pos">{partOfSpeechLabels[card.partOfSpeech]}{card.partOfSpeech === 'noun' && card.article ? ' · avec son article' : ''}</p>}
        </div>
      );
    case 'gender':
      return (
        <div className="rc-face-body">
          <p className="rc-prompt">Der, die ou das ?</p>
          <GermanWord card={card} hideArticle />
          <p className="rc-hint">{card.translation}</p>
          <div className="rc-genders" role="group" aria-label="Choisir l’article">
            {genderArticles.map((article, index) => (
              <button key={article} type="button" className={`rc-gender is-${article}`} onClick={() => onGender(article)} disabled={gender !== null}
                aria-keyshortcuts={String(index + 1)} lang="de">
                {article}<kbd aria-hidden="true">{index + 1}</kbd>
              </button>
            ))}
          </div>
        </div>
      );
    case 'pronunciation':
      return (
        <div className="rc-face-body">
          <p className="rc-prompt">Écoutez, puis répétez à voix haute</p>
          <GermanWord card={card} />
          <SoundButton card={card} audio={audio} size="lg" label="Écouter" />
          <SpeechPanel speech={speech} target={cardHeadword(card)} />
        </div>
      );
    default:
      return (
        <div className="rc-face-body" onClick={(event) => { if (!(event.target as HTMLElement).closest('button')) onFlip(); }}>
          <p className="rc-prompt">Que veut dire ce mot ?</p>
          <GermanWord card={card} />
          {card.partOfSpeech && <p className="rc-pos">{partOfSpeechLabels[card.partOfSpeech]}</p>}
          <SoundButton card={card} audio={audio} />
        </div>
      );
  }
}

function Back({ card, audio, speech, gender }: FlashcardProps) {
  if (card.facet === 'gender') {
    const right = gender === card.article;
    return (
      <div className="rc-face-body">
        {gender && (
          <p className={`rc-verdict ${right ? 'is-right' : 'is-wrong'}`}>
            {right ? <Check size={18} strokeWidth={2.25} aria-hidden="true" /> : <X size={18} strokeWidth={2.25} aria-hidden="true" />}
            {right ? 'Richtig !' : <>Pas tout à fait : c’est <b lang="de">{card.article}</b></>}
          </p>
        )}
        <GermanWord card={card} plural />
        <p className="rc-translation">{card.translation}</p>
        <SoundButton card={card} audio={audio} />
      </div>
    );
  }
  if (card.facet === 'recall') {
    return (
      <div className="rc-face-body">
        <p className="rc-hint">{card.translation}</p>
        <GermanWord card={card} plural />
        <SoundButton card={card} audio={audio} />
        <Example card={card} />
      </div>
    );
  }
  return (
    <div className="rc-face-body">
      <div className="rc-back-word">
        <GermanWord card={card} size="md" plural={card.facet === 'meaning'} />
        <SoundButton card={card} audio={audio} />
      </div>
      <p className="rc-translation is-lg">{card.translation}</p>
      {card.facet === 'pronunciation' && speech.words && <p className="rc-heard-line"><small>Reconnu :</small> <HeardWords words={speech.words} /></p>}
      <Example card={card} />
    </div>
  );
}

export interface FlashcardProps {
  card: ReviewCard;
  flipped: boolean;
  onFlip: () => void;
  gender: GermanArticle | null;
  onGender: (article: GermanArticle) => void;
  audio: CardAudioControl;
  speech: ReturnType<typeof useSpeechAttempt>;
}

export function Flashcard(props: FlashcardProps) {
  const { card, flipped } = props;
  const tone = card.article ?? 'none';
  return (
    <div className={`rc-card is-${tone} is-${card.facet}${flipped ? ' is-flipped' : ''}`}>
      <div className="rc-card-inner">
        <section className="rc-face rc-front" aria-hidden={flipped} inert={flipped} aria-label={`Recto · ${facetLabels[card.facet].label}`}>
          <FaceHead card={card} />
          <Front {...props} />
        </section>
        <section className="rc-face rc-back" aria-hidden={!flipped} inert={!flipped} aria-label={`Verso · ${facetLabels[card.facet].label}`}>
          <FaceHead card={card} />
          <Back {...props} />
        </section>
      </div>
    </div>
  );
}

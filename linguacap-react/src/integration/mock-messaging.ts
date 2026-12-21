/*
 * Simulateur · messagerie complétée (EVO-129), commune aux fils à deux et aux groupes : réactions par émoji (une par
 * personne et par message), suppression d'un message par son auteur et « en train d'écrire » (sans effet : le simulateur
 * n'a qu'un compte à l'écran ; un essai émet le signal par `window.linguacapRealtime.emit({ kind: 'typing', … })`).
 *
 * Chaque module qui tient des messages (mock-exchanges pour les fils, mock-groups pour les groupes) déclare sa source :
 * retrouver un message par son identifiant, dire si le compte peut y écrire, le supprimer.
 */
import type { Route, UserRec } from './mock-api';
import { extensionState, forbidden, invalid, notFound, now, userById, UUID } from './mock-api';
import type { MessageReaction } from './exchanges';

/** Message retrouvé pour un compte : `null` si la conversation lui est fermée (404). */
export interface MessageHandle {
  authorId: string;
  deleted: boolean;
  hidden: boolean;
  /** Le compte peut écrire dans la conversation (réagir, répondre). */
  canWrite: boolean;
  /** Supprime le message (texte vidé, pièces jointes retirées). */
  remove: () => void;
}
type Source = (id: string, actor: UserRec) => MessageHandle | null;
const sources: Source[] = [];
export function registerMessageSource(source: Source) { sources.push(source); }

interface ReactionRecord { messageId: string; userId: string; emoji: string; at: string }
interface MessagingData { reactions: ReactionRecord[] }
const data = () => extensionState<MessagingData>('messaging', () => ({ reactions: [] }));

const TEAM = 'L’équipe LinguaKarl';
const short = (name: string) => {
  const words = name.trim().split(/\s+/);
  return words.length > 1 ? `${words[0]} ${words.at(-1)?.[0]?.toUpperCase()}.` : name;
};

/** Réactions d'un message vues par `actor` (comme Suivi : un élève lit les autres élèves « Prénom N. », l'administration « L'équipe »). */
export function reactionsOf(messageId: string, actor: UserRec): MessageReaction[] {
  const learnerViewer = actor.role === 'learner' || (actor.role as string) === 'follower';
  const groups = new Map<string, ReactionRecord[]>();
  for (const reaction of data().reactions.filter((item) => item.messageId === messageId).sort((a, b) => a.at.localeCompare(b.at))) {
    groups.set(reaction.emoji, [...(groups.get(reaction.emoji) ?? []), reaction]);
  }
  return [...groups].map(([emoji, list]) => ({
    emoji, count: list.length, mine: list.some((item) => item.userId === actor.id),
    people: list.filter((item) => item.userId !== actor.id).slice(0, 12).map((item) => {
      const user = userById(item.userId);
      if (!user) return 'Compte supprimé';
      if (learnerViewer && user.role === 'admin') return TEAM;
      return learnerViewer && user.role === 'learner' ? short(user.displayName) : user.displayName;
    }),
  }));
}
export function dropReactions(messageId: string) {
  const store = data();
  store.reactions = store.reactions.filter((item) => item.messageId !== messageId);
}

function find(id: string, actor: UserRec): MessageHandle {
  for (const source of sources) {
    const found = source(id, actor);
    if (found) return found;
  }
  throw notFound('Ce message est introuvable.');
}

/** Un seul émoji (composé admis), comme Suivi. */
function emojiOf(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== 'string' || !value || value.length > 16 || !/\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u.test(value)
    || /[\p{L}\p{N}\s]/u.test(value.replace(/[#*0-9]️?⃣/gu, ''))) {
    throw invalid('Choisissez un émoji pour réagir.');
  }
  return value;
}

const uuid = /^[0-9a-fA-F-]{36}$/;

export const routes: Route[] = [
  ['POST', /^\/messages\/typing$/, ({ body }) => {
    const groupId = body.groupId;
    if (typeof groupId === 'string') {
      if (!uuid.test(groupId)) throw invalid('Groupe invalide.');
      return undefined;
    }
    if (typeof body.learnerId !== 'string' || !uuid.test(body.learnerId)) throw invalid('Sélectionnez un élève avec un identifiant valide.');
    if (!['teacher', 'reviewer', 'team', 'follower'].includes(String(body.channel))) {
      throw invalid('Canal inconnu : choisissez teacher, reviewer, team ou follower.');
    }
    return undefined;
  }],
  ['PUT', new RegExp(`^/messages/${UUID}/reaction$`), ({ actor, params, body }) => {
    const emoji = emojiOf(body.emoji ?? null);
    const message = find(params[0], actor);
    if (message.deleted || message.hidden) throw notFound('Ce message est introuvable.');
    if (!message.canWrite) throw forbidden('Vous ne pouvez pas écrire dans cette conversation.');
    const store = data();
    store.reactions = store.reactions.filter((item) => !(item.messageId === params[0] && item.userId === actor.id));
    if (emoji) store.reactions.push({ messageId: params[0], userId: actor.id, emoji, at: now() });
    return { messageId: params[0], reactions: reactionsOf(params[0], actor) };
  }],
  ['POST', new RegExp(`^/messages/${UUID}/delete$`), ({ actor, params }) => {
    const message = find(params[0], actor);
    if (message.authorId !== actor.id) throw notFound('Ce message est introuvable.');
    if (!message.deleted) {
      message.remove();
      dropReactions(params[0]);
    }
    return { id: params[0], deleted: true };
  }],
];

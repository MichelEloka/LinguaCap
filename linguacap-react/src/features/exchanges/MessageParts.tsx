/**
 * Briques communes des fils à deux et des groupes (EVO-129) : choix d'émojis (insertion au curseur), réactions par
 * émoji (compteur, noms au survol ou à l'appui long), menu d'un message (réagir, répondre, supprimer, signaler),
 * citation d'une réponse (clic : retour au message cité), bandeau « Réponse à … » du compositeur et mention « … est en
 * train d'écrire » (signal temps réel `typing`, effacée quelques secondes après la dernière frappe).
 */
import {
  useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MutableRefObject,
  type PointerEvent as ReactPointerEvent, type ReactNode,
} from 'react';
import { CornerUpLeft, Flag, MoreHorizontal, Smile, SmilePlus, Trash2, X } from 'lucide-react';
import { Dialog } from '../../components/ui';
import { requestApi } from '../../integration/api';
import { quickReactions, typingTiming, type MessageReaction, type ReplyPreview, type TypingRequest } from '../../integration/exchanges';
import { onRealtimeSignal } from '../../integration/realtime';
import { ReportDialog, type ReportDialogTarget } from '../reports/ReportDialog';
import { emojiCategories, recentEmojis, rememberEmoji } from './emoji';
import { firstNameOf } from './common';
import './message-parts.css';

// ---------------------------------------------------------------------------------------------------------------------
// Choix d'émojis
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Panneau d'émojis (fenêtre non modale ancrée au bouton qui l'ouvre) : « Récents » puis les catégories ; flèches pour se
 * déplacer, Entrée pour choisir, Échap pour fermer (le focus revient au bouton).
 */
export function EmojiPicker({ onPick, onClose, label = 'Choisir un émoji', align = 'start' }: {
  onPick: (emoji: string) => void; onClose: () => void; label?: string; align?: 'start' | 'end';
}) {
  const box = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [recent] = useState(recentEmojis);
  const categories = useMemo(() => [
    ...(recent.length ? [{ id: 'recent', label: 'Récents', icon: '🕘', emojis: recent }] : []), ...emojiCategories,
  ], [recent]);
  const [active, setActive] = useState(categories[0].id);

  useEffect(() => {
    const first = box.current?.querySelector<HTMLButtonElement>('.ex-emoji-grid button');
    first?.focus({ preventScroll: true });
    const away = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) onClose(); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [onClose]);

  function keys(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); return; }
    const buttons = [...(body.current?.querySelectorAll<HTMLButtonElement>('.ex-emoji-grid button') ?? [])];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0) return;
    const width = body.current?.querySelector('.ex-emoji-grid')?.clientWidth ?? 320;
    const columns = Math.max(1, Math.round(width / (buttons[0]?.offsetWidth || 40)));
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns, Home: -index, End: buttons.length - 1 - index }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const next = buttons[Math.min(buttons.length - 1, Math.max(0, index + step))];
    next?.focus();
    next?.scrollIntoView({ block: 'nearest' });
  }

  function jump(id: string) {
    setActive(id);
    const section = body.current?.querySelector<HTMLElement>(`[data-category="${id}"]`);
    if (section && body.current) body.current.scrollTop = section.offsetTop - body.current.offsetTop;
    section?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
  }

  function scrolled() {
    const container = body.current;
    if (!container) return;
    let current = categories[0].id;
    for (const section of container.querySelectorAll<HTMLElement>('[data-category]')) {
      if (section.offsetTop - container.offsetTop <= container.scrollTop + 8) current = section.dataset.category ?? current;
    }
    setActive(current);
  }

  return (
    <div ref={box} className={`ex-emoji${align === 'end' ? ' is-end' : ''}`} role="dialog" aria-labelledby={titleId} onKeyDown={keys}>
      <p id={titleId} className="sr-only">{label}</p>
      <div className="ex-emoji-tabs" role="toolbar" aria-label="Catégories d’émojis">
        {categories.map((category) => (
          <button key={category.id} type="button" tabIndex={-1} aria-label={category.label} title={category.label}
            aria-pressed={active === category.id} onClick={() => jump(category.id)}>
            <span aria-hidden="true">{category.icon}</span>
          </button>
        ))}
      </div>
      <div className="ex-emoji-body" ref={body} onScroll={scrolled}>
        {categories.map((category) => (
          <section key={category.id} data-category={category.id} aria-label={category.label}>
            <h3>{category.label}</h3>
            <div className="ex-emoji-grid">
              {category.emojis.map((emoji, index) => (
                <button key={`${emoji}-${index}`} type="button" translate="no"
                  onClick={() => { rememberEmoji(emoji); onPick(emoji); }}>{emoji}</button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

/** Bouton « Émojis » du compositeur et son panneau. */
export function EmojiButton({ onPick, disabled }: { onPick: (emoji: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => { setOpen(false); button.current?.focus({ preventScroll: true }); }, []);
  return (
    <span className="ex-emoji-anchor">
      <button ref={button} type="button" className="icon-button ex-tool" aria-label="Émojis" title="Émojis" aria-haspopup="dialog"
        aria-expanded={open} disabled={disabled} onClick={() => setOpen(!open)}>
        <Smile size={20} aria-hidden="true" />
      </button>
      {open && <EmojiPicker onPick={(emoji) => onPick(emoji)} onClose={close} />}
    </span>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Réactions
// ---------------------------------------------------------------------------------------------------------------------

/** « Vous, Marie Weber et Léo D. » : qui a réagi, l'appelant d'abord. */
export function reactorsText(reaction: MessageReaction) {
  const names = [...(reaction.mine ? ['Vous'] : []), ...reaction.people];
  const hidden = reaction.count - names.length;
  if (hidden > 0) names.push(hidden > 1 ? `${hidden} autres personnes` : '1 autre personne');
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} et ${names.at(-1)}`;
}

/**
 * Réactions sous une bulle : un bouton par émoji (son nombre ; appuyé : la sienne). Clic : ajoute ou retire sa réaction ;
 * survol (titre) ou appui long (bulle d'aide) : qui a réagi.
 */
export function ReactionBar({ reactions, onToggle, disabled, busy = false }: {
  reactions: MessageReaction[]; onToggle?: (emoji: string) => void; disabled?: boolean; busy?: boolean;
}) {
  const [shown, setShown] = useState<string | null>(null);
  const timer = useRef(0);
  const pressed = useRef(false);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  if (!reactions.length) return null;
  return (
    <div className="ex-reactions" role="group" aria-label="Réactions" aria-busy={busy}>
      {reactions.map((reaction) => {
        const who = reactorsText(reaction);
        return (
          <span key={reaction.emoji} className="ex-reaction-wrap">
            <button type="button" className={`ex-reaction${reaction.mine ? ' is-mine' : ''}`} aria-pressed={reaction.mine}
              aria-label={`${reaction.emoji} ${reaction.count} : ${who}`} title={who} disabled={disabled || !onToggle}
              onPointerDown={(event) => {
                if (event.pointerType === 'mouse') return;
                pressed.current = false;
                window.clearTimeout(timer.current);
                timer.current = window.setTimeout(() => { pressed.current = true; setShown(reaction.emoji); }, 450);
              }}
              onPointerUp={() => window.clearTimeout(timer.current)} onPointerLeave={() => window.clearTimeout(timer.current)}
              onContextMenu={(event) => { event.preventDefault(); setShown(reaction.emoji); }}
              onClick={() => {
                if (pressed.current) { pressed.current = false; return; }
                onToggle?.(reaction.emoji);
              }}>
              <span aria-hidden="true" translate="no">{reaction.emoji}</span><b aria-hidden="true">{reaction.count}</b>
            </button>
            {shown === reaction.emoji && (
              <span className="ex-reaction-tip" role="tooltip" onClick={() => setShown(null)}>
                {who}
                <AutoHide onDone={() => setShown(null)} />
              </span>
            )}
          </span>
        );
      })}
    </div>
  );
}

function AutoHide({ onDone, after = 3_000 }: { onDone: () => void; after?: number }) {
  useEffect(() => {
    const timer = window.setTimeout(onDone, after);
    return () => window.clearTimeout(timer);
  }, [onDone, after]);
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Menu d'un message
// ---------------------------------------------------------------------------------------------------------------------

export interface MessageActionsProps {
  token: string;
  authorName: string;
  /** Réactions possibles (droit d'écrire) ; `mineEmoji` : la réaction actuelle de l'appelant. */
  onReact?: (emoji: string) => void;
  mineEmoji?: string | null;
  onReply?: () => void;
  /** Son propre message : « Supprimer le message » (après confirmation). */
  onDelete?: () => Promise<void> | void;
  /** Message d'un autre : « Signaler ce message ». */
  report?: ReportDialogTarget | null;
}

/**
 * Menu « ⋯ » d'une bulle (survol, focus ou appui long sur la bulle) : réactions rapides et autre émoji, « Répondre »,
 * « Supprimer le message » (le sien) ou « Signaler ce message » (celui d'un autre).
 */
export function MessageActions({ token, authorName, onReact, mineEmoji, onReply, onDelete, report, openRef }: MessageActionsProps & {
  openRef?: MutableRefObject<(() => void) | null>;
}) {
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [up, setUp] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  if (openRef) openRef.current = () => setOpen(true);

  useLayoutEffect(() => {
    if (!open) return;
    const rect = box.current?.getBoundingClientRect();
    setUp(Boolean(rect && rect.bottom + 260 > window.innerHeight && rect.top > 280));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLButtonElement>('.rp-menu button')?.focus({ preventScroll: true });
    const away = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) { setOpen(false); setPicking(false); } };
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || picking) return;
      setOpen(false);
      more.current?.focus();
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key); };
  }, [open, picking]);

  const react = (emoji: string) => { setOpen(false); setPicking(false); onReact?.(emoji); more.current?.focus({ preventScroll: true }); };
  const nothing = !onReact && !onReply && !onDelete && !report;
  if (nothing) return null;

  return (
    <div className={`rp-msg-menu${open ? ' is-open' : ''}`} ref={box}>
      <button ref={more} type="button" className="rp-more" aria-haspopup="menu" aria-expanded={open}
        aria-label={`Actions sur le message de ${authorName}`} title="Actions" onClick={() => { setOpen(!open); setPicking(false); }}>
        <MoreHorizontal size={17} aria-hidden="true" />
      </button>
      {open && !picking && (
        <div className={`rp-menu ex-actions${up ? ' is-up' : ''}`} role="menu" aria-label="Actions sur le message">
          {onReact && (
            <div className="ex-quick" role="group" aria-label="Réagir">
              {quickReactions.map((emoji) => (
                <button key={emoji} type="button" role="menuitemcheckbox" aria-checked={mineEmoji === emoji}
                  aria-label={`Réagir ${emoji}`} onClick={() => react(emoji)}><span aria-hidden="true">{emoji}</span></button>
              ))}
              <button type="button" role="menuitem" aria-label="Autre émoji" title="Autre émoji" onClick={() => setPicking(true)}>
                <SmilePlus size={18} aria-hidden="true" />
              </button>
            </div>
          )}
          {onReply && (
            <button type="button" role="menuitem" onClick={() => { setOpen(false); onReply(); }}>
              <CornerUpLeft size={15} aria-hidden="true" /> Répondre
            </button>
          )}
          {onDelete && (
            <button type="button" role="menuitem" className="is-danger" onClick={() => { setOpen(false); setConfirming(true); }}>
              <Trash2 size={15} aria-hidden="true" /> Supprimer le message
            </button>
          )}
          {report && (
            <button type="button" role="menuitem" onClick={() => { setOpen(false); setReporting(true); }}>
              <Flag size={15} aria-hidden="true" /> Signaler ce message
            </button>
          )}
        </div>
      )}
      {open && picking && (
        <EmojiPicker label="Réagir avec un émoji" align="end" onPick={react}
          onClose={() => { setPicking(false); setOpen(false); more.current?.focus({ preventScroll: true }); }} />
      )}
      {reporting && report && <ReportDialog token={token} target={report} onClose={() => setReporting(false)} />}
      {confirming && onDelete && (
        <Dialog title="Supprimer ce message ?" onClose={() => setConfirming(false)}>
          <p className="ex-confirm-text">Il sera remplacé par « Message supprimé » pour tous les participants, avec ses réactions et ses pièces jointes.</p>
          <div className="ex-confirm-actions">
            <button type="button" className="btn btn-outline" onClick={() => setConfirming(false)}>Annuler</button>
            <button type="button" className="btn btn-danger" onClick={() => { setConfirming(false); void onDelete(); }}>
              <Trash2 size={16} aria-hidden="true" /> Supprimer
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

/**
 * Appui long sur une bulle (téléphone, tablette) : ouvre le menu du message. Renvoie les gestionnaires à poser sur la
 * bulle et la référence à donner au menu.
 */
export function useLongPress() {
  const openRef = useRef<(() => void) | null>(null);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const handlers = {
    onPointerDown: (event: ReactPointerEvent) => {
      if (event.pointerType === 'mouse' || (event.target as HTMLElement).closest('button, a, audio, video')) return;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => openRef.current?.(), 500);
    },
    onPointerUp: () => window.clearTimeout(timer.current),
    onPointerMove: () => window.clearTimeout(timer.current),
    onPointerCancel: () => window.clearTimeout(timer.current),
  };
  return { openRef, handlers };
}

// ---------------------------------------------------------------------------------------------------------------------
// Réponse à un message
// ---------------------------------------------------------------------------------------------------------------------

/** Citation dans une bulle : auteur et extrait ; clic : ramène au message cité. « Message supprimé » s'il n'existe plus. */
export function ReplyQuote({ reply, onJump }: { reply: ReplyPreview; onJump?: (id: string) => void }) {
  if (reply.deleted) {
    return <span className="ex-quote is-deleted"><CornerUpLeft size={13} aria-hidden="true" /> Message supprimé</span>;
  }
  return (
    <button type="button" className="ex-quote" onClick={() => onJump?.(reply.id)}
      aria-label={`Réponse à ${reply.authorName ?? ''} : ${reply.preview}. Afficher le message cité`}>
      <strong translate="no">{reply.authorName}</strong>
      <span translate="no">{reply.preview}</span>
    </button>
  );
}

/** Bandeau du compositeur : « Réponse à Marie Weber », l'extrait et « Annuler la réponse ». */
export function ReplyBanner({ authorName, preview, onCancel }: { authorName: string; preview: string; onCancel: () => void }) {
  return (
    <div className="ex-reply-banner" role="status">
      <CornerUpLeft size={16} aria-hidden="true" />
      <p><strong>Réponse à <span translate="no">{authorName}</span></strong><span translate="no">{preview}</span></p>
      <button type="button" className="icon-button" aria-label="Annuler la réponse" title="Annuler la réponse" onClick={onCancel}>
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

/** Extrait d'un message pour une citation : espaces réduits, 140 caractères au plus. */
export function excerptOf(text: string, max = 140) {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

/**
 * Amène un message à l'écran et le met en évidence un instant ; `loadOlder` charge une page plus ancienne (le message
 * cité peut être loin dans le fil). Renvoie faux s'il reste introuvable.
 */
export async function jumpToMessage(container: HTMLElement | null, id: string, loadOlder: () => Promise<boolean>) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const target = container?.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(id)}"]`);
    if (target) {
      target.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      target.classList.remove('is-flash');
      void target.offsetWidth;
      target.classList.add('is-flash');
      target.querySelector<HTMLElement>('.ex-bubble')?.focus({ preventScroll: true });
      window.setTimeout(() => target.classList.remove('is-flash'), 1_800);
      return true;
    }
    if (!await loadOlder()) return false;
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
  return false;
}

// ---------------------------------------------------------------------------------------------------------------------
// « En train d'écrire »
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Personnes en train d'écrire dans une conversation (`conversation` : clé du fil ou `group:<id>`), d'après les signaux
 * temps réel ; chacune disparaît {@link typingTiming.showForMs} ms après son dernier signal, ou dès `clear(id)` (message
 * reçu de sa part).
 */
export function useTypingPeople(conversation: string | null, self: string | null) {
  const [people, setPeople] = useState<Map<string, number>>(() => new Map());
  useEffect(() => {
    setPeople(new Map());
    if (!conversation) return undefined;
    const off = onRealtimeSignal((signal) => {
      if (signal.kind !== 'typing' || signal.conversation !== conversation || !signal.user || signal.user === self) return;
      const user = signal.user;
      setPeople((current) => new Map(current).set(user, Date.now() + typingTiming.showForMs));
    });
    const timer = window.setInterval(() => {
      setPeople((current) => {
        const now = Date.now();
        if (![...current.values()].some((until) => until <= now)) return current;
        return new Map([...current].filter(([, until]) => until > now));
      });
    }, 1_000);
    return () => { off(); window.clearInterval(timer); };
  }, [conversation, self]);
  const clear = useCallback((user: string) => {
    setPeople((current) => {
      if (!current.has(user)) return current;
      const next = new Map(current);
      next.delete(user);
      return next;
    });
  }, []);
  return { typing: [...people.keys()], clear };
}

/**
 * EVO-145 : personnes en train d'écrire dans chaque conversation de la liste (clé du fil, `group:<id>`, `peer:<camarade>`),
 * pour la mention à droite des conversations. `typingIn(clé)` : leurs identifiants ; `clearConversation(clé)` : message
 * reçu, la mention s'efface aussitôt. `self` n'est jamais compté.
 */
export function useTypingByConversation(self: string | null) {
  const [map, setMap] = useState<ReadonlyMap<string, ReadonlyMap<string, number>>>(() => new Map());
  useEffect(() => {
    const off = onRealtimeSignal((signal) => {
      const { conversation, user } = signal;
      if (signal.kind !== 'typing' || !conversation || !user || user === self) return;
      setMap((current) => new Map(current).set(conversation, new Map(current.get(conversation) ?? []).set(user, Date.now() + typingTiming.showForMs)));
    });
    const timer = window.setInterval(() => {
      setMap((current) => {
        const now = Date.now();
        if (![...current.values()].some((people) => [...people.values()].some((until) => until <= now))) return current;
        const next = new Map<string, ReadonlyMap<string, number>>();
        for (const [conversation, people] of current) {
          const kept = new Map([...people].filter(([, until]) => until > now));
          if (kept.size) next.set(conversation, kept);
        }
        return next;
      });
    }, 1_000);
    return () => { off(); window.clearInterval(timer); };
  }, [self]);
  const typingIn = useCallback((conversation: string) => [...(map.get(conversation)?.keys() ?? [])], [map]);
  const clearConversation = useCallback((conversation: string) => {
    setMap((current) => {
      if (!current.has(conversation)) return current;
      const next = new Map(current);
      next.delete(conversation);
      return next;
    });
  }, []);
  return { typingIn, clearConversation };
}

/**
 * EVO-145 : mention discrète à droite d'une conversation de la liste, à la place de l'heure : « est en train d'écrire… »
 * (fil à deux, à la suite du nom) ou « Prénom écrit… » (groupe) ; points animés, immobiles si l'animation est réduite.
 */
export function RowTyping({ group = null }: {
  /** Groupe : nombre de personnes qui écrivent et nom de la seule qui écrit (null tant qu'il n'est pas connu). */
  group?: { count: number; name: string | null } | null;
}) {
  return (
    <span className="ex-row-typing">
      <span className="ex-typing-dots" aria-hidden="true"><i /><i /><i /></span>
      {!group ? <span>est en train d’écrire…</span>
        : group.count > 1 ? <span>{`${group.count} personnes écrivent…`}</span>
        : group.name ? <span><span translate="no">{firstNameOf(group.name)}</span> écrit…</span>
        : <span>Quelqu’un écrit…</span>}
    </span>
  );
}

/** Mention « en train d'écrire » d'une conversation de groupe, pour le nom accessible de sa ligne. */
export function rowTypingLabel(group: { count: number; name: string | null }) {
  return group.count > 1 ? `${group.count} personnes écrivent` : group.name ? `${firstNameOf(group.name)} écrit` : 'quelqu’un écrit';
}

/** Signal « en train d'écrire » pendant la frappe : au plus une fois toutes les 3 s, au mieux (aucune erreur affichée). */
export function useTypingSender(token: string, target: TypingRequest | null) {
  const last = useRef(0);
  const key = target ? JSON.stringify(target) : '';
  useEffect(() => { last.current = 0; }, [key]);
  return useCallback(() => {
    if (!key || Date.now() - last.current < typingTiming.sendEveryMs) return;
    last.current = Date.now();
    void requestApi('/messages/typing', token, { method: 'POST', body: JSON.parse(key) as TypingRequest }).catch(() => undefined);
  }, [token, key]);
}

/** « Marie est en train d'écrire… », « Marie et Léo écrivent… », « 3 personnes écrivent… ». */
export function TypingIndicator({ names }: { names: string[] }) {
  const firsts = names.map(firstNameOf);
  const text = firsts.length === 0 ? '' : firsts.length === 1 ? `${firsts[0]} est en train d’écrire…`
    : firsts.length === 2 ? `${firsts[0]} et ${firsts[1]} écrivent…` : `${firsts.length} personnes écrivent…`;
  return (
    <p className={`ex-typing${text ? ' is-on' : ''}`} role="status" aria-live="polite">
      {text && <><span className="ex-typing-dots" aria-hidden="true"><i /><i /><i /></span><span translate="no">{text}</span></>}
    </p>
  );
}

/** Mention discrète d'un message supprimé, dans sa bulle. */
export function DeletedText({ children = 'Message supprimé' }: { children?: ReactNode }) {
  return <p className="ex-deleted"><Trash2 size={13} aria-hidden="true" /> {children}</p>;
}

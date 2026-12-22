/**
 * Petites briques de signalement insérées dans les échanges (EVO-048) : menu d'une bulle de message (« Signaler ce
 * message »), lien « Signaler » sous une réponse à une question, et texte d'un message masqué par la modération.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { EyeOff, Flag, MoreHorizontal } from 'lucide-react';
import { hiddenMessageText } from '../../integration/reports';
import { ReportDialog, type ReportDialogTarget } from './ReportDialog';
import './reports.css';

/** Menu « ⋯ » d'une bulle de l'interlocuteur : « Signaler ce message ». */
export function MessageMenu({ token, messageId, excerpt, authorName }: { token: string; messageId: string; excerpt: string; authorName: string }) {
  const [open, setOpen] = useState(false);
  const [reporting, setReporting] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const item = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    item.current?.focus();
    const away = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); box.current?.querySelector<HTMLButtonElement>('.rp-more')?.focus(); } };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key); };
  }, [open]);

  return (
    <div className={`rp-msg-menu${open ? ' is-open' : ''}`} ref={box}>
      <button type="button" className="rp-more" aria-haspopup="menu" aria-expanded={open} aria-label={`Actions sur le message de ${authorName}`}
        title="Actions" onClick={() => setOpen(!open)}>
        <MoreHorizontal size={17} aria-hidden="true" />
      </button>
      {open && (
        <div className="rp-menu" role="menu" aria-label="Actions sur le message">
          <button ref={item} type="button" role="menuitem" onClick={() => { setOpen(false); setReporting(true); }}>
            <Flag size={15} aria-hidden="true" /> Signaler ce message
          </button>
        </div>
      )}
      {reporting && (
        <ReportDialog token={token} target={{ kind: 'message', messageId, excerpt, authorName }} onClose={() => setReporting(false)} />
      )}
    </div>
  );
}

/** Lien discret « Signaler » sous une réponse (ou une question) : ouvre le formulaire sur ce message. */
export function ReportLink({ token, target, label = 'Signaler', description }: {
  token: string; target: Extract<ReportDialogTarget, { kind: 'question_message' | 'message' | 'peer_message' | 'wall_post' }>; label?: string; description: string;
}) {
  const [reporting, setReporting] = useState(false);
  return (
    <>
      <button type="button" className="rp-link" onClick={() => setReporting(true)} aria-label={description} title={description}>
        <Flag size={13} aria-hidden="true" /> {label}
      </button>
      {reporting && <ReportDialog token={token} target={target} onClose={() => setReporting(false)} />}
    </>
  );
}

/** Adresses web d'un texte : http(s) seulement, sans la ponctuation qui les suit dans la phrase. */
const WEB_ADDRESS = /\bhttps?:\/\/[^\s<>"«»]+/gi;
const TRAILING = /[.,;:!?…)\]}'’"»]+$/;

/**
 * Texte d'une personne dont les adresses web deviennent des liens (EVO-145) : nouvel onglet, sans transmettre la page
 * d'origine ; le texte reste du texte (aucun HTML interprété).
 */
export function LinkedText({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let from = 0;
  for (const match of text.matchAll(WEB_ADDRESS)) {
    const start = match.index ?? 0;
    const address = match[0].replace(TRAILING, '');
    let valid = false;
    try {
      valid = ['http:', 'https:'].includes(new URL(address).protocol);
    } catch {
      valid = false;
    }
    if (!valid) continue;
    if (start > from) parts.push(text.slice(from, start));
    parts.push(<a key={start} href={address} target="_blank" rel="noopener noreferrer nofollow ugc" className="rp-web-link">{address}</a>);
    from = start + address.length;
  }
  if (from < text.length) parts.push(text.slice(from));
  return <>{parts}</>;
}

/**
 * Texte d'un message après modération : masqué, texte de remplacement (élève, professeur) → « Message masqué par la modération » ;
 * masqué avec texte (administration) → le texte, atténué, avec la mention.
 */
export function ModeratedText({ text, hidden }: { text: string; hidden: boolean }) {
  // Texte d'une personne : jamais traduit par l'interface anglaise (EVO-070).
  if (!hidden) return <p translate="no"><LinkedText text={text} /></p>;
  // Hors administration, le serveur sert `hiddenMessageText` à la place du texte (vide pour un service plus ancien).
  if (!text.trim() || text.trim() === hiddenMessageText) {
    return <p className="rp-hidden-text"><EyeOff size={14} aria-hidden="true" /> Message masqué par la modération</p>;
  }
  return (
    <>
      <p className="rp-hidden-original" translate="no">{text}</p>
      <span className="rp-hidden-flag"><EyeOff size={12} aria-hidden="true" /> Masqué par la modération</span>
    </>
  );
}

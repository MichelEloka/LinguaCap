/**
 * Briques partagées des suiveurs (EVO-022) : ligne d'un lien de suivi, formulaire d'invitation et dates. Utilisées par
 * « Mes suiveurs » (profil de l'élève), la gestion par le professeur référent ou l'administration et la fiche d'un compte.
 */
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Lock, Send } from 'lucide-react';
import { Badge } from '../../components/ui';
import { FORMER_FOLLOWER } from '../../integration/exchanges';
import {
  followerLimits, followerRelations, linkStatusLabels, looksLikeEmail, relationLabels,
  type FollowerInviteRequest, type FollowerLink, type FollowerRelation,
} from '../../integration/followers';
import { errorText, PersonAvatar } from '../exchanges/common';
import { TesterInviteNote, useTester } from '../testing/tester-context';
import { OnlineBadge } from '../presence/OnlineBadge';
import { IdentityVerifiedBadge } from '../minors/minor-parts';

const longDay = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
/** « 3 novembre 2026 » ; vide sans date. */
export const dayText = (value: string | null | undefined) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? longDay.format(date) : '';
};

export type LinkViewer = 'learner' | 'staff';

/** Auteur de l'invitation, vu par l'élève (« par vous ») ou par le personnel (« par l'élève »). */
function inviterText(link: FollowerLink, viewer: LinkViewer) {
  if (link.invitedByRole === 'learner') return viewer === 'learner' ? 'par vous' : 'par l’élève';
  if (link.invitedByName) return `par ${link.invitedByName}`;
  return link.invitedByRole === 'admin' ? 'par l’équipe LinguaKarl' : 'par le professeur';
}
const endedBy: Record<string, Record<LinkViewer, string>> = {
  learner: { learner: 'par vous', staff: 'par l’élève' },
  follower: { learner: 'par le suiveur', staff: 'par le suiveur' },
  staff: { learner: 'par votre professeur ou l’équipe', staff: 'par le professeur ou l’équipe' },
  erasure: { learner: 'à la suppression d’un compte', staff: 'à la suppression d’un compte' },
};

/** Phrase d'état d'un lien : « Suit vos progrès depuis le 3 novembre 2026 », « Invité par vous le … », etc. */
export function linkMeta(link: FollowerLink, viewer: LinkViewer): string {
  const reason = link.endedReason && endedBy[link.endedReason] ? ` ${endedBy[link.endedReason][viewer]}` : '';
  switch (link.status) {
    case 'active': return `${viewer === 'learner' ? 'Suit vos progrès' : 'Suit ses progrès'} depuis le ${dayText(link.acceptedAt ?? link.createdAt)}`;
    case 'suspended': return 'L’un des deux comptes n’est plus actif : le suiveur n’a plus accès aux progrès, le fil est en lecture seule';
    case 'invited': return `Invité ${inviterText(link, viewer)} le ${dayText(link.createdAt)}${link.expiresAt ? `, valable jusqu’au ${dayText(link.expiresAt)}` : ''}`;
    case 'pending_learner': return `Proposé ${inviterText(link, viewer)} le ${dayText(link.createdAt)}`;
    case 'declined': return `Proposition refusée${link.endedAt ? ` le ${dayText(link.endedAt)}` : ''}`;
    case 'revoked': return `Suivi arrêté${reason}${link.endedAt ? ` le ${dayText(link.endedAt)}` : ''}`;
    case 'expired': return `Invitation expirée${link.endedAt ? ` le ${dayText(link.endedAt)}` : ''}`;
  }
}

/** Lien de suivi : avatar, nom, lien déclaré, état, phrase d'état et actions (sous le texte sur mobile). */
export function FollowerLinkRow({ link, viewer, actions, children }: { link: FollowerLink; viewer: LinkViewer; actions?: ReactNode; children?: ReactNode }) {
  const status = linkStatusLabels[link.status];
  const name = link.displayName || FORMER_FOLLOWER;
  return (
    <li className={`fl-link is-${link.status}`}>
      <PersonAvatar name={name} photoUrl={link.photoUrl} id={link.followerId ?? undefined} size={44} />
      <div className="fl-link-main">
        <div className="fl-link-top">
          <strong>{name}</strong>
          <OnlineBadge id={link.status === 'active' ? link.followerId : null} />
          <Badge tone={status.tone}>{status[viewer]}</Badge>
          {/* Pièce d'identité vérifiée par l'administration (EVO-102), après l'accord du suiveur. */}
          {link.identityVerified && link.status === 'active' && <IdentityVerifiedBadge />}
          {/* EVO-134 : compte du suiveur ouvert par l'invitation, en attente de la validation de l'équipe. */}
          {link.awaitingApproval && link.status === 'invited' && <Badge tone="neutral">Compte à valider par l’équipe</Badge>}
        </div>
        <span className="fl-link-relation">
          {relationLabels[link.relation].label}
          {/* L'élève lit la phrase complète sous la ligne (« Ce suivi a été mis en place par votre professeur ») ; le personnel, la mention. */}
          {link.imposed && viewer === 'staff' && (
            <span className="fl-imposed"><Lock size={12} aria-hidden="true" />Imposé, élève de moins de 15 ans</span>
          )}
        </span>
        <small className="fl-link-meta">{linkMeta(link, viewer)}</small>
        {children}
      </div>
      {actions && <div className="fl-link-actions">{actions}</div>}
    </li>
  );
}

const relationOptions: Record<FollowerRelation, string> = { parent: 'Parent', tutor: 'Tuteur, tutrice', other: 'Autre proche' };

/**
 * Formulaire d'invitation d'un suiveur : nom, adresse électronique et lien déclaré. La réponse du service est toujours la
 * même (aucune information sur l'adresse) ; `onSubmit` rejette avec le message à afficher.
 */
export function InviteFollowerForm({ onSubmit, onCancel, intro, submitLabel = 'Envoyer l’invitation', viewer = 'staff' }: {
  onSubmit: (request: FollowerInviteRequest) => Promise<void>; onCancel?: () => void; intro?: ReactNode; submitLabel?: string;
  /** `learner` : l'élève invite lui-même (« vos messages », « votre lien »). */
  viewer?: LinkViewer;
}) {
  const nameId = useId();
  const emailId = useId();
  const relationId = useId();
  // Recette (EVO-058) : l'invitation d'un testeur crée un compte de test, testeur lui aussi.
  const { tester } = useTester();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [relation, setRelation] = useState<FollowerRelation>('parent');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cleanName = name.trim().replace(/\s+/g, ' ');
  const nameError = !cleanName ? 'Indiquez le prénom et le nom de la personne.'
    : [...cleanName].length > followerLimits.displayName ? `Le nom ne doit pas dépasser ${followerLimits.displayName} caractères.` : '';
  const emailError = !looksLikeEmail(email) ? 'Indiquez une adresse électronique valide.' : '';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTouched(true);
    if (nameError || emailError || busy) return;
    setBusy(true);
    setError('');
    try {
      await onSubmit({ displayName: cleanName, email: email.trim(), relation });
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  }

  return (
    <form className="fl-form" onSubmit={submit} noValidate aria-label="Inviter un suiveur">
      {intro}
      <div className="fl-field">
        <label htmlFor={nameId}>Prénom et nom</label>
        <input id={nameId} value={name} autoComplete="off" maxLength={followerLimits.displayName + 20} placeholder="Claire Durand"
          onChange={(event) => setName(event.target.value)} aria-invalid={Boolean(touched && nameError)} aria-describedby={`${nameId}-help`} />
        <small id={`${nameId}-help`} className={touched && nameError ? 'fl-field-error' : undefined}>
          {touched && nameError ? nameError : viewer === 'learner' ? 'Le nom affiché dans vos messages.' : 'Le nom que l’élève verra dans ses messages.'}
        </small>
      </div>
      <div className="fl-field">
        <label htmlFor={emailId}>Adresse électronique</label>
        <input id={emailId} type="email" inputMode="email" value={email} autoComplete="off" maxLength={followerLimits.email} placeholder="claire@exemple.fr"
          onChange={(event) => setEmail(event.target.value)} aria-invalid={Boolean(touched && emailError)} aria-describedby={`${emailId}-help`} />
        <small id={`${emailId}-help`} className={touched && emailError ? 'fl-field-error' : undefined}>
          {touched && emailError ? emailError : 'L’invitation part à cette adresse ; elle n’est jamais affichée.'}
        </small>
      </div>
      <fieldset className="fl-field fl-relations">
        <legend id={relationId}>{viewer === 'learner' ? 'Son lien avec vous' : 'Lien avec l’élève'}</legend>
        <div className="fl-relation-options" role="radiogroup" aria-labelledby={relationId}>
          {followerRelations.map((value) => (
            <button key={value} type="button" role="radio" aria-checked={relation === value} className="fl-relation" onClick={() => setRelation(value)}>
              {relationOptions[value]}
            </button>
          ))}
        </div>
      </fieldset>
      {tester && <TesterInviteNote />}
      {error && <p className="inline-message warning" role="alert">{error}</p>}
      <div className="fl-form-actions">
        {onCancel && <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>Annuler</button>}
        <button type="submit" className="btn btn-primary" disabled={busy}>
          <Send size={16} aria-hidden="true" />{busy ? 'Envoi…' : submitLabel}
        </button>
      </div>
    </form>
  );
}

/** Rôle d'un lien affiché en clair : « parent », « tuteur ou tutrice », « proche ». */
export const relationShort = (relation: FollowerRelation) => relationLabels[relation].short;

/**
 * Sans école (EVO-098) : un professeur crée une école ou demande à en rejoindre une ; un élève entre avec un code
 * d'invitation ou demande à rejoindre une école trouvée par la recherche. Une demande en attente se retire à tout moment.
 * Vague 2 (EVO-103, EVO-104) : avant de créer une école, d'en demander une ou d'accepter une invitation, le professeur est
 * averti que ses élèves l'y suivent (`GET /schools/join-impact`) ; les invitations reçues d'un principal s'affichent en tête
 * de la page, avec l'école, son principal, qui invite et l'échéance.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { Check, Hourglass, KeyRound, MailPlus, Plus, Search, Send, X } from 'lucide-react';
import { Card, Callout, useToast } from '../../design/kit';
import { FormActions, SubmitButton, TextAreaField, TextField } from '../../design/kit-form';
import { useLive } from '../../integration/live';
import {
  acceptSchoolInvitation, cancelSchoolRequest, createSchool, declineSchoolInvitation, fetchMySchoolInvitations, joinWithCode, normalizeInviteCode,
  requestToJoin, searchSchools, type ReceivedSchoolInvitation, type SchoolCard, type SchoolDetail,
} from '../../integration/schools';
import { notifyAttentionChanged } from '../exchanges/attention';
import { errorText, sinceMoment } from '../exchanges/common';
import { ConfirmDialog, JoinImpactNotice, memberCounts, MessageDialog, refreshProfile, SchoolMark, useJoinImpact } from './school-parts';

type Done = (detail: SchoolDetail | null) => void;

const dueDate = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' });
/** « Répondre avant le 30 décembre ». */
const dueLabel = (iso: string | null) => (iso && !Number.isNaN(Date.parse(iso)) ? `Répondre avant le ${dueDate.format(new Date(iso))}` : null);

/** Demande d'adhésion : pour un professeur, l'avertissement sur ses élèves précède l'envoi. */
function RequestDialog({ token, school, teacher, onClose, onDone }: { token: string; school: SchoolCard; teacher: boolean; onClose: () => void; onDone: Done }) {
  const toast = useToast();
  const impact = useJoinImpact(token, teacher);
  return (
    <MessageDialog title={`Rejoindre ${school.name}`} confirm={teacher ? 'Confirmer et envoyer la demande' : 'Envoyer la demande'} onClose={onClose}
      disabled={teacher && impact === undefined}
      placeholder="Quelques mots pour vous présenter (facultatif)."
      intro={<>
        <p className="sc-hint">Votre demande part aux professeurs de l’école. Vous pourrez la retirer tant qu’elle attend une réponse.</p>
        {teacher && <JoinImpactNotice impact={impact} />}
      </>}
      onSend={async (message) => {
        const detail = await requestToJoin(token, school.id, message);
        toast('Demande envoyée.');
        refreshProfile();
        onDone(detail);
      }} />
  );
}

/** Recherche d'une école listée (2 caractères au moins) et demande d'adhésion, avec un message facultatif. */
function SchoolSearch({ token, teacher, onDone }: { token: string; teacher: boolean; onDone: Done }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SchoolCard[] | null>(null);
  const [error, setError] = useState('');
  const [asking, setAsking] = useState<SchoolCard | null>(null);
  const text = query.trim();

  useEffect(() => {
    if ([...text].length < 2) { setResults(null); setError(''); return undefined; }
    let active = true;
    const timer = window.setTimeout(() => {
      searchSchools(token, text)
        .then((found) => { if (active) { setResults(found); setError(''); } })
        .catch((failure: unknown) => { if (active) setError(errorText(failure)); });
    }, 300);
    return () => { active = false; window.clearTimeout(timer); };
  }, [text, token]);

  return (
    <Card title="Rejoindre une école" icon={<Search size={18} />}
      description="Cherchez votre école par son nom, puis envoyez votre demande : un professeur de l’école l’accepte ou la refuse.">
      <TextField label="Nom de l’école" type="search" value={query} maxLength={80} placeholder="Par exemple : École des Tilleuls"
        icon={<Search size={17} />} hint="Deux lettres au moins." onChange={(event) => setQuery(event.target.value)} />
      {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
      {results && !results.length && <p className="sc-hint" role="status">Aucune école ne correspond à cette recherche.</p>}
      {results && results.length > 0 && (
        <ul className="sc-results" aria-label="Écoles trouvées">
          {results.map((school) => (
            <li key={school.id} className="sc-result">
              <div className="sc-identity">
                <SchoolMark school={school} size={40} color={school.color} />
                <span className="sc-identity-text">
                  <strong>{school.name}</strong>
                  <p>{memberCounts(school)}</p>
                  {school.description && <p translate="no">{school.description}</p>}
                </span>
              </div>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setAsking(school)}>
                <Send size={15} aria-hidden="true" /> Demander à rejoindre
              </button>
            </li>
          ))}
        </ul>
      )}
      {asking && <RequestDialog token={token} school={asking} teacher={teacher} onClose={() => setAsking(null)} onDone={onDone} />}
    </Card>
  );
}

/** Création confirmée après l'avertissement : les élèves du professeur entrent avec lui dans l'école. */
function CreateConfirm({ token, name, description, onClose, onDone }: {
  token: string; name: string; description: string; onClose: () => void; onDone: Done;
}) {
  const toast = useToast();
  const impact = useJoinImpact(token);
  return (
    <ConfirmDialog title="Créer l’école" confirm="Confirmer la création" disabled={impact === undefined} onClose={onClose}
      onConfirm={async () => {
        const detail = await createSchool(token, name, description);
        toast('École créée : vous en êtes le principal.');
        refreshProfile();
        onDone(detail);
      }}>
      <p>{`Vous serez le principal de ${name.replace(/\s+/g, ' ').trim()}.`}</p>
      <JoinImpactNotice impact={impact} />
    </ConfirmDialog>
  );
}

/** Professeur sans école : créer une école (il en devient le principal), après l'avertissement sur ses élèves. */
function CreateSchool({ token, onDone }: { token: string; onDone: Done }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    if ([...name.trim()].length < 3) { setError('Le nom de l’école doit contenir entre 3 et 80 caractères.'); return; }
    setError('');
    setConfirming(true);
  }

  return (
    <Card title="Créer une école" icon={<Plus size={18} />}
      description="Vous en devenez le principal : vous invitez des professeurs et des élèves, choisissez la couleur et le logo, et réglez la vie de l’école.">
      <form className="sc-form" onSubmit={submit}>
        <TextField label="Nom de l’école" value={name} required minLength={3} maxLength={80} autoComplete="organization"
          placeholder="Par exemple : École des Tilleuls" onChange={(event) => setName(event.target.value)} />
        <TextAreaField label="Présentation" optional value={description} maxLength={1000} rows={4} showCount
          placeholder="Ce qui fait votre école : public, niveaux, façon de travailler." onChange={(event) => setDescription(event.target.value)} />
        {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
        <FormActions align="start">
          <button type="submit" className="btn btn-primary"><Plus size={17} aria-hidden="true" /> Créer l’école</button>
        </FormActions>
      </form>
      {confirming && <CreateConfirm token={token} name={name} description={description} onClose={() => setConfirming(false)} onDone={onDone} />}
    </Card>
  );
}

/** Élève sans école : entrer avec le code d'invitation donné par l'école (8 caractères, tirets et espaces ignorés). */
function JoinByCode({ token, onDone }: { token: string; onDone: Done }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const toast = useToast();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (normalizeInviteCode(code).length !== 8) { setError('Le code d’invitation compte 8 caractères (lettres et chiffres).'); return; }
    setBusy(true);
    setError('');
    try {
      const detail = await joinWithCode(token, code);
      toast(`Bienvenue à ${detail.name} !`);
      refreshProfile();
      onDone(detail);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="J’ai un code d’invitation" icon={<KeyRound size={18} />}
      description="Votre école vous a donné un code : saisissez-le pour la rejoindre tout de suite.">
      <form className="sc-form" onSubmit={(event) => void submit(event)}>
        <TextField label="Code d’invitation" value={code} maxLength={20} autoCapitalize="characters" autoComplete="off" spellCheck={false}
          placeholder="ABCD-2345" inputClassName="sc-code-input" hint="8 lettres et chiffres ; tirets et espaces ne comptent pas."
          onChange={(event) => setCode(event.target.value)} />
        {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
        <FormActions align="start">
          <SubmitButton busy={busy} busyLabel="Vérification…" icon={<KeyRound size={17} aria-hidden="true" />}>Rejoindre l’école</SubmitButton>
        </FormActions>
      </form>
    </Card>
  );
}

/** Acceptation d'une invitation, après l'avertissement sur les élèves du professeur. */
function AcceptInvitation({ token, invitation, onClose, onDone }: { token: string; invitation: ReceivedSchoolInvitation; onClose: () => void; onDone: Done }) {
  const toast = useToast();
  const impact = useJoinImpact(token);
  return (
    <ConfirmDialog title={`Rejoindre ${invitation.school.name}`} confirm="Confirmer et rejoindre l’école" disabled={impact === undefined} onClose={onClose}
      onConfirm={async () => {
        const detail = await acceptSchoolInvitation(token, invitation.id);
        toast(`Bienvenue à ${detail.name || invitation.school.name} !`);
        refreshProfile();
        notifyAttentionChanged();
        onDone(detail);
      }}>
      <p>{invitation.school.principal
        ? `Vous entrez dans l’école comme professeur ; ${invitation.school.principal.displayName} en est le principal.`
        : 'Vous entrez dans l’école comme professeur.'}</p>
      <JoinImpactNotice impact={impact} />
    </ConfirmDialog>
  );
}

/**
 * Invitations reçues par un professeur sans école (EVO-104) : école (logo, nom, principal), qui invite, échéance ; accepter
 * (avec l'avertissement sur ses élèves) ou refuser. Rien sans invitation en attente.
 */
export function ReceivedInvitations({ token, viewerId, onDone }: { token: string; viewerId: string; onDone: Done }) {
  const live = useLive<ReceivedSchoolInvitation[]>(`school:invitations:${viewerId}`, () => fetchMySchoolInvitations(token), { kinds: ['school', 'notifications'] });
  const [accepting, setAccepting] = useState<ReceivedSchoolInvitation | null>(null);
  const [declining, setDeclining] = useState<ReceivedSchoolInvitation | null>(null);
  const toast = useToast();
  const invitations = live.data ?? [];
  if (!invitations.length) return null;
  return (
    <Card title={invitations.length > 1 ? 'Invitations à rejoindre une école' : 'Invitation à rejoindre une école'} icon={<MailPlus size={18} />}
      description="Un principal vous invite dans son école. Acceptez pour y entrer comme professeur, ou refusez : le principal est prévenu.">
      <ul className="sc-results" aria-label="Invitations reçues">
        {invitations.map((invitation) => {
          const due = dueLabel(invitation.expiresAt);
          return (
            <li key={invitation.id} className="sc-result sc-invitation">
              <div className="sc-identity">
                <SchoolMark school={invitation.school} size={48} color={invitation.school.color} />
                <span className="sc-identity-text">
                  <strong translate="no">{invitation.school.name}</strong>
                  {invitation.school.principal && <p>Principal : <span translate="no">{invitation.school.principal.displayName}</span></p>}
                  <p>
                    {invitation.invitedBy ? <>Invitation de <span translate="no">{invitation.invitedBy.displayName}</span></> : 'Invitation'}
                    {invitation.invitedAt && <> · <time dateTime={invitation.invitedAt}>{sinceMoment(invitation.invitedAt)}</time></>}
                  </p>
                  {due && <p className="sc-due"><Hourglass size={13} aria-hidden="true" /> {due}</p>}
                </span>
              </div>
              <div className="sc-row">
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setAccepting(invitation)}
                  aria-label={`Accepter l’invitation de ${invitation.school.name}`}><Check size={15} aria-hidden="true" /> Accepter</button>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setDeclining(invitation)}
                  aria-label={`Refuser l’invitation de ${invitation.school.name}`}><X size={15} aria-hidden="true" /> Refuser</button>
              </div>
            </li>
          );
        })}
      </ul>
      {accepting && <AcceptInvitation token={token} invitation={accepting} onClose={() => setAccepting(null)} onDone={(detail) => { live.mutate([]); onDone(detail); }} />}
      {declining && (
        <ConfirmDialog title="Refuser l’invitation" confirm="Refuser l’invitation" danger onClose={() => setDeclining(null)}
          onConfirm={async () => {
            await declineSchoolInvitation(token, declining.id);
            live.mutate(invitations.filter((item) => item.id !== declining.id));
            notifyAttentionChanged();
            toast('Invitation refusée.');
          }}>
          <p>{`${declining.school.name} sera prévenue de votre refus. Vous pourrez toujours demander à rejoindre une école plus tard.`}</p>
        </ConfirmDialog>
      )}
    </Card>
  );
}

export function NoSchool({ token, teacher, viewerId, onDone }: { token: string; teacher: boolean; viewerId: string; onDone: Done }) {
  return (
    <>
      {teacher && <ReceivedInvitations token={token} viewerId={viewerId} onDone={onDone} />}
      <div className="sc-grid">
        <div className="sc-col">{teacher ? <CreateSchool token={token} onDone={onDone} /> : <JoinByCode token={token} onDone={onDone} />}</div>
        <div className="sc-col"><SchoolSearch token={token} teacher={teacher} onDone={onDone} /></div>
      </div>
    </>
  );
}

/** Demande en attente : école demandée, date, message envoyé ; retrait possible. */
export function PendingSchool({ token, school, onDone }: { token: string; school: SchoolDetail; onDone: Done }) {
  const [cancelling, setCancelling] = useState(false);
  const toast = useToast();
  return (
    <Card title="Demande en attente" icon={<Hourglass size={18} />}
      description="Un professeur de l’école va répondre à votre demande. Vous serez prévenu dans la cloche.">
      <div className="sc-identity">
        <SchoolMark school={school} size={52} />
        <span className="sc-identity-text">
          <h2>{school.name}</h2>
          <p>{memberCounts(school)}</p>
          {school.me?.requestedAt && <p>Demande envoyée · <time dateTime={school.me.requestedAt}>{sinceMoment(school.me.requestedAt)}</time></p>}
        </span>
      </div>
      {school.me?.message && <p className="sc-message" translate="no">{school.me.message}</p>}
      <div className="sc-row">
        <button type="button" className="btn btn-outline" onClick={() => setCancelling(true)}><X size={16} aria-hidden="true" /> Retirer ma demande</button>
      </div>
      {cancelling && (
        <ConfirmDialog title="Retirer la demande" confirm="Retirer la demande" danger onClose={() => setCancelling(false)}
          onConfirm={async () => {
            await cancelSchoolRequest(token);
            toast('Demande retirée.');
            refreshProfile();
            onDone(null);
          }}>
          <p>{`Votre demande pour rejoindre ${school.name} sera retirée. Vous pourrez en envoyer une autre ensuite.`}</p>
        </ConfirmDialog>
      )}
    </Card>
  );
}

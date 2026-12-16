/**
 * Sans école (EVO-098) : un professeur crée une école ou demande à en rejoindre une ; un élève entre avec un code
 * d'invitation ou demande à rejoindre une école trouvée par la recherche. Une demande en attente se retire à tout moment.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { Hourglass, KeyRound, Plus, Search, Send, X } from 'lucide-react';
import { Card, Callout, useToast } from '../../design/kit';
import {
  cancelSchoolRequest, createSchool, joinWithCode, normalizeInviteCode, requestToJoin, searchSchools, type SchoolCard, type SchoolDetail,
} from '../../integration/schools';
import { errorText, sinceMoment } from '../exchanges/common';
import { ConfirmDialog, memberCounts, MessageDialog, refreshProfile, SchoolMark } from './school-parts';

type Done = (detail: SchoolDetail | null) => void;

/** Recherche d'une école listée (2 caractères au moins) et demande d'adhésion, avec un message facultatif. */
function SchoolSearch({ token, onDone }: { token: string; onDone: Done }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SchoolCard[] | null>(null);
  const [error, setError] = useState('');
  const [asking, setAsking] = useState<SchoolCard | null>(null);
  const toast = useToast();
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
      <label>Nom de l’école
        <input type="search" value={query} maxLength={80} placeholder="Par exemple : École des Tilleuls" onChange={(event) => setQuery(event.target.value)} />
      </label>
      {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
      {results && !results.length && <p className="sc-hint" role="status">Aucune école ne correspond à cette recherche.</p>}
      {results && results.length > 0 && (
        <ul className="sc-results" aria-label="Écoles trouvées">
          {results.map((school) => (
            <li key={school.id} className="sc-result">
              <div className="sc-identity">
                <SchoolMark school={school} size={40} />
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
      {asking && (
        <MessageDialog title={`Rejoindre ${asking.name}`} confirm="Envoyer la demande" onClose={() => setAsking(null)}
          placeholder="Quelques mots pour vous présenter (facultatif)."
          intro="Votre demande part aux professeurs de l’école. Vous pourrez la retirer tant qu’elle attend une réponse."
          onSend={async (message) => {
            const detail = await requestToJoin(token, asking.id, message);
            toast('Demande envoyée.');
            refreshProfile();
            onDone(detail);
          }} />
      )}
    </Card>
  );
}

/** Professeur sans école : créer une école (il en devient le principal). */
function CreateSchool({ token, onDone }: { token: string; onDone: Done }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const toast = useToast();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if ([...name.trim()].length < 3) { setError('Le nom de l’école doit contenir entre 3 et 80 caractères.'); return; }
    setBusy(true);
    setError('');
    try {
      const detail = await createSchool(token, name, description);
      toast('École créée : vous en êtes le principal.');
      refreshProfile();
      onDone(detail);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Créer une école" icon={<Plus size={18} />}
      description="Vous en devenez le principal : vous invitez des professeurs et des élèves, choisissez la couleur et le logo, et réglez la vie de l’école.">
      <form className="sc-form" onSubmit={(event) => void submit(event)}>
        <label>Nom de l’école
          <input value={name} required minLength={3} maxLength={80} autoComplete="organization" placeholder="Par exemple : École des Tilleuls"
            onChange={(event) => setName(event.target.value)} />
        </label>
        <label>Présentation (facultatif)
          <textarea value={description} maxLength={1000} rows={4} placeholder="Ce qui fait votre école : public, niveaux, façon de travailler."
            onChange={(event) => setDescription(event.target.value)} />
        </label>
        <span className="sc-count" aria-hidden="true">{`${[...description].length} / 1000`}</span>
        {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
        <div className="sc-row">
          <button type="submit" className="btn btn-primary" disabled={busy}><Plus size={17} aria-hidden="true" /> {busy ? 'Création…' : 'Créer l’école'}</button>
        </div>
      </form>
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
        <label>Code d’invitation
          <input value={code} maxLength={20} autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="ABCD-2345"
            onChange={(event) => setCode(event.target.value)} />
        </label>
        {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
        <div className="sc-row">
          <button type="submit" className="btn btn-primary" disabled={busy}><KeyRound size={17} aria-hidden="true" /> {busy ? 'Vérification…' : 'Rejoindre l’école'}</button>
        </div>
      </form>
    </Card>
  );
}

export function NoSchool({ token, teacher, onDone }: { token: string; teacher: boolean; onDone: Done }) {
  return (
    <div className="sc-grid">
      <div className="sc-col">{teacher ? <CreateSchool token={token} onDone={onDone} /> : <JoinByCode token={token} onDone={onDone} />}</div>
      <div className="sc-col"><SchoolSearch token={token} onDone={onDone} /></div>
    </div>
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

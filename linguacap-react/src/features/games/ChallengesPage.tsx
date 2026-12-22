/**
 * Défis (/espace/jeux/defis, lot B, EVO-121) : défis reçus et envoyés, en cours ou terminés ; relever (lien vers le jeu),
 * refuser, annuler tant que personne n'a joué ; détail avec les participants (« Prénom I. ») ; « Lancer un défi ».
 * L'avis d'un défi mène ici avec `?defi=<id>` (détail ouvert) ; la page d'une classe (lot A) avec `?classe=<id>`. Professeur :
 * défis envoyés à ses classes ou à son école.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Play, Swords } from 'lucide-react';
import { EmptyState, PageHeading } from '../../components/ui';
import { Callout, Drawer, Segmented, SkeletonCard, TabPanel, Tabs, useToast } from '../../design/kit';
import { useLive } from '../../integration/live';
import { errorText } from '../cards/cards-data';
import {
  cancelChallenge, declineChallenge, entryStatusLabels, fetchChallenge, fetchChallenges, gameHref, gameLabels, notifyGamesChanged,
  scoreText, type Challenge,
} from '../../integration/games';
import { ChallengeDialog } from './ChallengeDialog';
import './games.css';

const dateText = (iso: string) => new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' }).format(new Date(iso));

function summary(challenge: Challenge) {
  const target = challenge.targetScore !== null ? `battre ${scoreText(challenge.targetScore)}` : 'faire de son mieux';
  const due = challenge.status === 'open' ? ` · jusqu’à ${dateText(challenge.dueAt)}` : '';
  return `${target}${due}`;
}
function title(challenge: Challenge) {
  const game = gameLabels[challenge.game].label;
  if (challenge.me.role === 'author') {
    return `${game} · ${challenge.scope.kind === 'school' ? 'toute l’école' : challenge.scope.kind === 'class' ? `classe ${challenge.scope.name}` : challenge.scope.name}`;
  }
  return `${game} · défi de ${challenge.author.name}`;
}

function ChallengeActions({ token, challenge, onChange }: { token: string; challenge: Challenge; onChange: (next: Challenge) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function run(action: 'decline' | 'cancel') {
    setBusy(true);
    try {
      const next = action === 'decline' ? await declineChallenge(token, challenge.id) : await cancelChallenge(token, challenge.id);
      toast(action === 'decline' ? 'Défi refusé.' : 'Défi annulé.');
      notifyGamesChanged();
      onChange(next);
    } catch (error) {
      toast(errorText(error), 'warning');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {challenge.me.canPlay && <Link className="btn btn-primary btn-sm" to={gameHref(challenge.game, challenge.id)}><Play size={15} aria-hidden="true" /> Relever le défi</Link>}
      {challenge.me.canDecline && <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void run('decline')}>Refuser</button>}
      {challenge.me.canCancel && <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void run('cancel')}>Annuler le défi</button>}
    </>
  );
}

function ChallengeDetail({ token, id, onClose }: { token: string; id: string; onClose: () => void }) {
  const live = useLive<Challenge>(`games:challenge:${id}`, () => fetchChallenge(token, id), { kinds: ['games'] });
  const challenge = live.data;
  return (
    <Drawer title={challenge ? title(challenge) : 'Défi'} description={challenge ? summary(challenge) : undefined} onClose={onClose}
      footer={challenge ? <div className="rc-drawer-actions"><ChallengeActions token={token} challenge={challenge} onChange={() => void live.reload()} /></div> : undefined}>
      {live.loading ? <SkeletonCard lines={4} label="Chargement du défi…" /> : !challenge ? (
        <Callout tone="warning">{live.error ? errorText(live.error) : 'Défi introuvable.'}</Callout>
      ) : (
        <div className="gm-section">
          <p className="gm-muted">{challenge.status === 'open' ? 'En cours' : challenge.status === 'cancelled' ? 'Annulé' : 'Terminé'} · {challenge.counts.played} sur {challenge.counts.participants || 'tous les'} participant{challenge.counts.participants > 1 ? 's' : ''} ont joué · {challenge.counts.won} ont battu le score</p>
          {challenge.participants?.length ? (
            <ol className="sc-ranks" aria-label="Participants">
              {challenge.participants.map((person) => (
                <li key={person.learnerId} className={`sc-rank${person.me ? ' is-me' : ''}`}>
                  <span className="sc-rank-name"><span translate="no">{person.name}</span>{person.me && <> (vous)</>}</span>
                  <span className="sc-rank-value">{person.bestScore !== null ? scoreText(person.bestScore) : entryStatusLabels[person.status]}</span>
                </li>
              ))}
            </ol>
          ) : <p className="gm-muted">Personne n’a encore joué.</p>}
        </div>
      )}
    </Drawer>
  );
}

export function ChallengesPage({ token, teacher = false }: { token: string; teacher?: boolean }) {
  const [search, setSearch] = useSearchParams();
  // Page d'une classe (lot A) : ?classe=<id> ; le défi lancé d'ici vise cette classe (le professeur l'ouvre aussitôt).
  const classParam = search.get('classe');
  const classTarget = useMemo(() => (classParam && /^[0-9a-f-]{36}$/i.test(classParam) ? { kind: 'class' as const, id: classParam } : undefined),
    [classParam]);
  const [box, setBox] = useState<'received' | 'sent'>(teacher ? 'sent' : 'received');
  const [status, setStatus] = useState<'open' | 'closed'>('open');
  const [creating, setCreating] = useState(teacher && Boolean(classTarget));
  const live = useLive<{ challenges: Challenge[] }>(`games:challenges:${box}:${status}`, () => fetchChallenges(token, box, status), { kinds: ['games'] });
  const opened = search.get('defi');
  const close = () => { const next = new URLSearchParams(search); next.delete('defi'); setSearch(next, { replace: true }); };
  const open = (id: string) => { const next = new URLSearchParams(search); next.set('defi', id); setSearch(next); };

  const body: ReactNode = (
    <>
      <Segmented<'open' | 'closed'> label="État des défis" value={status} onChange={setStatus}
        options={[{ value: 'open', label: 'En cours' }, { value: 'closed', label: 'Terminés' }]} />
      {live.loading ? <SkeletonCard lines={4} label="Chargement des défis…" /> : !live.data ? (
        <Callout tone="warning">{live.error ? errorText(live.error) : 'Les défis sont momentanément indisponibles.'}</Callout>
      ) : live.data.challenges.length ? (
        <ul className="gm-list" aria-label="Défis">
          {live.data.challenges.map((challenge) => (
            <li key={challenge.id} className={`gm-challenge${opened === challenge.id ? ' is-current' : ''}`}>
              <div className="gm-challenge-main">
                <h3>{title(challenge)}</h3>
                <p>{summary(challenge)}{challenge.me.status ? ` · ${entryStatusLabels[challenge.me.status]}` : ''}
                  {challenge.me.role === 'author' ? ` · ${challenge.counts.played} ont joué` : ''}</p>
              </div>
              <div className="gm-card-actions">
                <ChallengeActions token={token} challenge={challenge} onChange={() => void live.reload()} />
                <button type="button" className="btn btn-soft btn-sm" onClick={() => open(challenge.id)}>Détails</button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={<Swords size={26} />} title={status === 'open' ? 'Aucun défi en cours' : 'Aucun défi terminé'}
          description={box === 'received' ? 'Quand un camarade vous défie, son défi apparaît ici.' : 'Lancez un défi depuis la fin d’une partie ou avec le bouton ci-dessus.'} />
      )}
    </>
  );

  return (
    <div className="gm-page lc-enter">
      <PageHeading eyebrow="Jeux" title="Défis"
        description={teacher ? 'Lancez un défi à une classe ou à toute l’école : chaque élève joue quand il veut avant l’échéance.'
          : 'Battez le score d’un camarade avant l’échéance, ou lancez-lui un défi à votre tour.'}
        action={<button type="button" className="btn btn-primary" onClick={() => setCreating(true)}><Swords size={17} aria-hidden="true" /> Lancer un défi</button>} />
      {!teacher && (
        <Tabs tabs={[{ id: 'received', label: 'Reçus' }, { id: 'sent', label: 'Envoyés' }]} value={box} onChange={(id) => setBox(id as 'received' | 'sent')}
          label="Boîte des défis" idPrefix="gm-box" />
      )}
      {teacher ? body : <TabPanel id={box} idPrefix="gm-box">{body}</TabPanel>}
      {opened && <ChallengeDetail token={token} id={opened} onClose={close} />}
      {creating && <ChallengeDialog token={token} defaultTo={classTarget} onClose={() => setCreating(false)}
        onCreated={() => { setBox('sent'); void live.reload(); }} />}
    </div>
  );
}

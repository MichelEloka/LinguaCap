/**
 * Panneau « Annuaire » de la fiche d'un professeur, côté administration (EVO-023, plan vague 4 §8.2, §8.7), inséré par le
 * lot F11 dans `admin-user-sheet.tsx`.
 *
 * Signature partagée (§11.4) : `DirectoryAdminPanel({ token, teacherId })`. État de la fiche dans l'annuaire (proposée ou
 * non, raisons), demandes de suivi en attente, « Masquer de l'annuaire » avec un motif (modération) et « Réafficher ».
 * Routes : `GET|PUT /admin/teachers/{id}/directory`, `GET /teacher-requests?status=pending`.
 */
import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { Eye, EyeOff, Inbox, ShieldAlert, TriangleAlert, Users } from 'lucide-react';
import { Badge } from '../../components/ui';
import { Callout, Skeleton, useToast } from '../../design/kit';
import { SubmitButton, TextAreaField } from '../../design/kit-form';
import { requestApi } from '../../integration/api';
import {
  directoryLimits, directoryReasonLabels, parseDirectoryCard, parseRequestList, type DirectoryCardView, type DirectoryHideRequest,
} from '../../integration/directory';
import { SheetSection, formatDate, getError } from '../pilot/admin-common';
import { AvailabilityPill } from './directory-parts';
import { REQUESTS_PATH } from './directory-navigation';
import './directory.css';
import { useLiveTick } from '../../integration/live';

export function DirectoryAdminPanel({ token, teacherId }: { token: string; teacherId: string }) {
  const toast = useToast();
  const reasonId = useId();
  const [view, setView] = useState<DirectoryCardView | null>(null);
  const [pending, setPending] = useState<number | null>(null);
  const [failure, setFailure] = useState('');
  const [hiding, setHiding] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // EVO-080 : fiche du professeur, demandes ou rattachements changés ailleurs : relus en direct (jamais pendant un
  // enregistrement).
  const live = useLiveTick(['accounts', 'directory', 'assignments'], { enabled: !busy, minGapMs: 2000 });

  useEffect(() => { setView(null); }, [teacherId]);
  useEffect(() => {
    let active = true;
    setFailure('');
    requestApi(`/admin/teachers/${encodeURIComponent(teacherId)}/directory`, token)
      .then((value) => { if (active) setView(parseDirectoryCard(value)); },
        (problem: unknown) => { if (active) setFailure(getError(problem, 'L’état de l’annuaire est indisponible pour le moment.')); });
    requestApi('/teacher-requests?status=pending', token)
      .then((value) => { if (active) setPending(parseRequestList(value).filter((request) => request.teacher.id === teacherId).length); }, () => undefined);
    return () => { active = false; };
  }, [teacherId, token, live]);

  async function save(hidden: boolean) {
    if (busy) return;
    const trimmed = reason.trim();
    if (hidden && [...trimmed].length > directoryLimits.hideReason) { setError(`Le motif ne doit pas dépasser ${directoryLimits.hideReason} caractères.`); return; }
    setBusy(true);
    setError('');
    try {
      const body: DirectoryHideRequest = hidden ? { hidden, ...(trimmed ? { reason: trimmed } : {}) } : { hidden };
      setView(parseDirectoryCard(await requestApi(`/admin/teachers/${encodeURIComponent(teacherId)}/directory`, token, { method: 'PUT', body })));
      setHiding(false);
      setReason('');
      toast(hidden ? 'La fiche est masquée de l’annuaire.' : 'La fiche peut de nouveau être proposée aux élèves.');
    } catch (problem) {
      setError(getError(problem));
    } finally {
      setBusy(false);
    }
  }

  const others = view?.reasons.filter((item) => item !== 'hidden') ?? [];
  return (
    <SheetSection icon={<Users size={18} />} title="Annuaire des professeurs"
      description="Fiche proposée aux élèves sans professeur : présentation, niveaux, délai de correction, disponibilité, élèves suivis et avis. Sans tarif.">
      {failure ? <Callout tone="warning">{failure}</Callout> : !view ? (
        <div className="dir-admin" role="status" aria-label="Chargement de l’état de l’annuaire"><Skeleton width="55%" height={22} radius={12} /><Skeleton width="80%" /></div>
      ) : (
        <div className="dir-admin">
          <div className="dir-admin-state">
            {view.hidden ? <Badge tone="red"><EyeOff size={12} aria-hidden="true" /> Masquée par l’administration</Badge>
              : view.listed ? <Badge tone="green"><Eye size={12} aria-hidden="true" /> Proposée aux élèves</Badge>
              : <Badge tone="amber">Non proposée</Badge>}
            {view.listed && <AvailabilityPill availability={view.card.availability} />}
            {pending !== null && pending > 0 && (
              <Link className="text-link" to={REQUESTS_PATH}><Inbox size={14} aria-hidden="true" /> {pending} demande{pending > 1 ? 's' : ''} en attente</Link>
            )}
          </div>
          {view.hidden && (
            <p className="dir-note"><ShieldAlert size={15} aria-hidden="true" />
              Masquée le {formatDate(view.hidden.at)}{view.hidden.reason ? ` : « ${view.hidden.reason} »` : ' (sans motif).'}</p>
          )}
          {others.length > 0 && (
            <ul className="dir-checks" aria-label="Raisons pour lesquelles la fiche n’est pas proposée">
              {others.map((item) => (
                <li key={item} className="dir-check">
                  <span aria-hidden="true"><TriangleAlert size={15} /></span>
                  <strong>{directoryReasonLabels[item].title}</strong>
                </li>
              ))}
            </ul>
          )}
          {hiding ? (
            <div className="dir-admin-form">
              <TextAreaField label="Motif du masquage" optional hint="Réservé à l’équipe." id={reasonId} rows={3} value={reason}
                maxLength={directoryLimits.hideReason + 50} counter={{ value: [...reason.trim()].length, max: directoryLimits.hideReason }}
                onChange={(event) => setReason(event.target.value)}
                placeholder="Par exemple : présentation à reprendre, coordonnées personnelles dans le texte…" />
              {error && <p className="inline-message warning" role="alert">{error}</p>}
              <div className="dir-admin-actions">
                <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => { setHiding(false); setError(''); }}>Annuler</button>
                <SubmitButton type="button" variant="danger" busy={busy} busyLabel="Masquage…" onClick={() => void save(true)}
                  icon={<EyeOff size={17} aria-hidden="true" />}>Masquer la fiche</SubmitButton>
              </div>
            </div>
          ) : (
            <>
              {error && <p className="inline-message warning" role="alert">{error}</p>}
              {view.hidden ? (
                <button type="button" className="btn btn-outline" disabled={busy} onClick={() => void save(false)}>
                  <Eye size={17} aria-hidden="true" /> {busy ? 'Enregistrement…' : 'Réafficher dans l’annuaire'}
                </button>
              ) : (
                <button type="button" className="btn btn-outline admin-danger-button" onClick={() => setHiding(true)}>
                  <EyeOff size={17} aria-hidden="true" /> Masquer de l’annuaire
                </button>
              )}
            </>
          )}
        </div>
      )}
    </SheetSection>
  );
}

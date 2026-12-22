/**
 * « Trouver un professeur » (/espace/professeurs) : annuaire des professeurs disponibles pour l'élève autonome connecté
 * (EVO-023, décisions Q3 et Q4). Fiches factuelles sans tarif, filtre de niveau, fiche complète en panneau
 * (feuille du bas sur mobile), demande de suivi avec un message facultatif et le récapitulatif de ce que le professeur
 * verra ; une demande à la fois, état de la demande en bandeau (« Annuler ma demande »), réponse sous 7 jours. Après une
 * acceptation, l'écran l'annonce et le profil est relu (la navigation perd « Professeurs »). Depuis EVO-073, chaque fiche
 * montre les élèves suivis et la moyenne des avis de ses élèves ; la fiche complète liste ces avis.
 */
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDown, ArrowLeft, ArrowRight, BookOpenCheck, CalendarClock, CalendarHeart, GraduationCap, Handshake, Hourglass, Info, Languages, MessageSquareText, Quote, RefreshCw,
  Search, Send, Target, UserRound, X,
} from 'lucide-react';
import { Dialog, EmptyState, PageHeading, ProgressBar } from '../../components/ui';
import { LanguageFlag } from '../../components/LanguagePicker';
import { Avatar, Callout, Drawer, Segmented, SkeletonCard, useToast } from '../../design/kit';
import { languageName } from '../../domain/languages';
import { parseProfile, requestApi, type Profile, type ProfileV2 } from '../../integration/api';
import {
  courseModeLabels, daysLeft, declineReasonForLearner, directoryLimits, parseDirectoryTeacher, parseRequestList, parseTeacherRequest,
  sinceLabel, type DirectoryTeacher, type TeacherRequest, type TeacherRequestCreate,
} from '../../integration/directory';
import { levelCodes, levelLabel, type LevelCode, type PathView, type TeacherCard } from '../../integration/v2';
import { notifyAttentionChanged } from '../exchanges/attention';
import { seesDirectory } from './directory-navigation';
import { AvailabilityPill, CertificationTag, DirectorySchoolTag, DirectoryTeacherCard, dayLabel, delayText, teacherTitle, weeklyLabel } from './directory-parts';
import { TitlePendingMention } from '../certificates/teacher-title';
import { UserCertificates } from '../certificates/UserCertificates';
import { LeaveTeacherButton } from './LeaveTeacher';
import { DirectoryTeacherReviews } from './teacher-reviews';
import './directory.css';
import { useLiveTick } from '../../integration/live';

type Load = { status: 'loading' } | { status: 'ready'; teachers: DirectoryTeacher[] } | { status: 'closed' } | { status: 'error'; message: string };

const RECENT_OUTCOME_DAYS = 14;
const errorText = (problem: unknown, fallback: string) => (problem instanceof Error && problem.message ? problem.message : fallback);
const statusOf = (problem: unknown) => (typeof problem === 'object' && problem !== null && 'status' in problem ? (problem as { status: unknown }).status : null);

const steps = [
  { icon: Search, title: 'Choisissez un professeur', text: 'Fiches factuelles : présentation, niveaux, délai de correction.' },
  { icon: Send, title: 'Envoyez votre demande', text: 'Un message facultatif ; une seule demande à la fois.' },
  { icon: Handshake, title: 'Réponse sous 7 jours', text: 'En cas d’accord, votre contrat lui est soumis pour validation.' },
];

/** Niveau en cours d'un parcours : étape active, sinon niveau de départ. */
function currentLevelOf(path: PathView | null | undefined) {
  if (!path) return null;
  return path.steps.find((step) => step.status === 'active')?.levelCode ?? path.startLevel;
}
/** Intitulé du certificat visé (EVO-021), lu sans dépendre de la forme exacte du champ. */
function certificateOf(path: PathView | null | undefined): string | null {
  const value = (path as unknown as { targetCertificate?: unknown } | null | undefined)?.targetCertificate;
  if (typeof value === 'string') return value || null;
  if (typeof value === 'object' && value !== null && typeof (value as { name?: unknown }).name === 'string') return (value as { name: string }).name;
  return null;
}

/** Ce que le professeur verra : nom, niveau, objectif, rythme et message (jamais la fiche élève). */
function Recap({ name, path, message }: { name: string; path: PathView | null | undefined; message: string }) {
  const level = currentLevelOf(path);
  const certificate = certificateOf(path);
  const rows: { icon: typeof UserRound; label: string; value: string | null; empty: string }[] = [
    { icon: UserRound, label: 'Votre nom', value: name, empty: '' },
    { icon: GraduationCap, label: 'Votre niveau', value: level ? `${levelLabel(level)}${path?.status === 'active' ? ', en cours' : ''}` : null, empty: 'Pas encore de parcours' },
    { icon: Target, label: 'Votre objectif', value: path ? `${certificate ?? `Niveau ${path.targetLevel}`} pour le ${dayLabel(path.targetDate)}` : null, empty: 'Objectif à définir' },
    { icon: CalendarClock, label: 'Votre rythme', value: path ? weeklyLabel(path.weeklyMinutes) : null, empty: 'Rythme à définir' },
    { icon: MessageSquareText, label: 'Votre message', value: message.trim() || null, empty: 'Aucun message' },
  ];
  return (
    <dl className="dir-recap">
      {rows.map(({ icon: Icon, label, value, empty }) => (
        <div key={label}><Icon size={17} aria-hidden="true" /><dt>{label}</dt>
          <dd className={value ? (label === 'Votre message' ? 'is-message' : undefined) : 'is-empty'}>{value ?? empty}</dd></div>
      ))}
    </dl>
  );
}

/** Fiche complète d'un professeur puis formulaire de demande, dans le même panneau (feuille du bas sur mobile). */
/**
 * Professeur d'une école (EVO-105) : l'élève qui le choisit rejoint cette école, avec ce professeur pour référent ; il
 * quitte l'école où il était.
 */
function SchoolNotice({ teacher, me }: { teacher: DirectoryTeacher; me: Pick<Profile, 'school'> }) {
  if (!teacher.school) return null;
  const current = me.school?.status === 'active' && me.school.id !== teacher.school.id ? me.school.name : null;
  const name = teacher.displayName;
  return (
    <Callout tone="info" title="Vous rejoignez aussi son école">
      <p>{`En choisissant ${name}, vous rejoignez son école, ${teacher.school.name} : ${name} sera votre professeur principal dans cette école.`}</p>
      {current && <p>{`Vous quitterez alors ${current}.`}</p>}
    </Callout>
  );
}

function TeacherSheet({ token, teacher, me, path, pending, onClose, onSent }: {
  token: string; teacher: DirectoryTeacher; me: Pick<Profile, 'displayName' | 'school'>; path: PathView | null | undefined; pending: TeacherRequest | null;
  onClose: () => void; onSent: (request: TeacherRequest) => void;
}) {
  const messageId = useId();
  const [step, setStep] = useState<'sheet' | 'form'>('sheet');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const length = [...message.trim()].length;
  const tooLong = length > directoryLimits.message;
  const since = sinceLabel(teacher.since);

  async function send() {
    if (busy || tooLong) return;
    setBusy(true);
    setError('');
    try {
      const body: TeacherRequestCreate = { teacherId: teacher.id, message: message.trim() };
      onSent(parseTeacherRequest(await requestApi('/teacher-requests', token, { method: 'POST', body })));
    } catch (problem) {
      setError(errorText(problem, 'La demande n’a pas pu être envoyée. Réessayez dans un instant.'));
      setBusy(false);
    }
  }

  const blocked = pending ? (pending.teacher.id === teacher.id
    ? `Votre demande à ${teacher.displayName} attend sa réponse.`
    : `Une demande attend déjà la réponse de ${pending.teacher.displayName}\u00a0: annulez-la pour en envoyer une autre.`) : '';

  if (step === 'form') {
    return (
      <Drawer title="Demander un suivi" description={<>À {teacher.displayName} · réponse sous {directoryLimits.responseDays} jours</>} onClose={onClose}
        footer={<div className="dir-sheet-foot">
          <button type="button" className="btn btn-ghost" onClick={() => { setStep('sheet'); setError(''); }} disabled={busy}>
            <ArrowLeft size={17} aria-hidden="true" /> Retour à la fiche
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void send()} disabled={busy || tooLong}>
            <Send size={17} aria-hidden="true" /> {busy ? 'Envoi…' : 'Envoyer la demande'}
          </button>
        </div>}>
        <div className="dir-form lc-enter">
          <div className="dir-field">
            <label htmlFor={messageId}>Votre message <span className="dir-optional">facultatif</span></label>
            <textarea id={messageId} rows={5} value={message} maxLength={directoryLimits.message + 50} onChange={(event) => setMessage(event.target.value)}
              aria-invalid={tooLong} aria-describedby={`${messageId}-help`}
              placeholder="Présentez-vous en quelques mots : votre projet, vos disponibilités, ce que vous attendez d’un professeur…" />
            <div className="dir-field-foot">
              <small id={`${messageId}-help`} className={tooLong ? 'pf-field-error' : undefined}>
                {tooLong ? `Le message ne doit pas dépasser ${directoryLimits.message} caractères.` : 'Pas d’adresse ni de numéro : les échanges passent par la messagerie de LinguaKlar.'}
              </small>
              <span className={`dir-counter${length > directoryLimits.message - 40 ? ' is-near' : ''}`} aria-hidden="true">{length} / {directoryLimits.message}</span>
            </div>
          </div>
          <section className="dir-sheet-section" aria-label={`Ce que ${teacher.displayName} verra`}>
            <h3>Ce que {teacher.displayName} verra</h3>
            <Recap name={me.displayName} path={path} message={message} />
            <p className="dir-note"><Info size={15} aria-hidden="true" />Jamais vos réponses, vos corrections ni vos messages : seulement ce résumé, jusqu’à son accord.</p>
          </section>
          <SchoolNotice teacher={teacher} me={me} />
          <Callout tone="info" title="Si la demande est acceptée">
            {teacher.displayName} devient votre professeur référent et votre contrat en vigueur lui est soumis pour validation ; d’ici là, il continue de s’appliquer.
          </Callout>
          {error && <p className="inline-message warning" role="alert">{error}</p>}
        </div>
      </Drawer>
    );
  }

  return (
    <Drawer title={teacher.displayName} description={teacherTitle(teacher.languages)} onClose={onClose}
      footer={<div className="dir-sheet-foot">
        {blocked && <small>{blocked}</small>}
        <button type="button" className="btn btn-primary" disabled={Boolean(pending)} onClick={() => setStep('form')}>
          <Send size={17} aria-hidden="true" /> Demander un suivi
        </button>
      </div>}>
      <div className="dir-sheet lc-enter">
        <div className="dir-sheet-head">
          <Avatar name={teacher.displayName} src={teacher.photoUrl} size={76} />
          <div>
            <AvailabilityPill availability={teacher.availability} />
            <span className="dir-card-title">
              <span className="dir-flags">{teacher.languages.slice(0, 3).map((id) => <LanguageFlag key={id} languageId={id} />)}</span>
              {teacher.languages.map(languageName).join(', ')}
            </span>
            {teacher.levels.length > 0 && (
              <ul className="dir-levels" aria-label="Niveaux enseignés">{teacher.levels.map((level) => <li key={level} className="dir-level">{level}</li>)}</ul>
            )}
            {teacher.certificatePending ? <TitlePendingMention />
              : teacher.certification && <CertificationTag certification={teacher.certification} />}
            {teacher.school && <DirectorySchoolTag school={teacher.school} large />}
          </div>
        </div>
        <dl className="dir-sheet-facts">
          <div><span><Hourglass size={17} aria-hidden="true" /></span><dt>Correction des productions</dt><dd>{delayText(teacher)}</dd></div>
          <div><span><BookOpenCheck size={17} aria-hidden="true" /></span><dt>Construction des cours</dt>
            <dd>{teacher.courseCreationMode ? courseModeLabels[teacher.courseCreationMode] : 'À préciser'}</dd></div>
          {since && <div><span><CalendarHeart size={17} aria-hidden="true" /></span><dt>Ancienneté</dt><dd>{since}</dd></div>}
        </dl>
        <section className="dir-sheet-section" aria-label="Présentation">
          <h3>Présentation</h3>
          <p className="dir-sheet-bio" translate="no">{teacher.bio}</p>
        </section>
        <section className="dir-sheet-section" aria-label="Certificats">
          <h3>Certificats</h3>
          <UserCertificates token={token} userId={teacher.id} name={teacher.displayName}
            empty="Certificat de langue vérifié par LinguaKlar avant toute inscription dans l’annuaire." />
        </section>
        <DirectoryTeacherReviews token={token} teacherId={teacher.id} teacherName={teacher.displayName} />
        <p className="dir-note"><Info size={15} aria-hidden="true" />LinguaKlar présente chaque professeur de la même façon, sans tarif ni classement. Les avis viennent de ses élèves, actuels ou anciens.</p>
      </div>
    </Drawer>
  );
}

function PendingBanner({ request, onCancel }: { request: TeacherRequest; onCancel: () => void }) {
  const left = daysLeft(request);
  const elapsed = Math.round(((directoryLimits.responseDays - Math.min(left, directoryLimits.responseDays)) / directoryLimits.responseDays) * 100);
  return (
    <section className="dir-banner lc-enter" aria-label="Ma demande de suivi">
      <span className="dir-pulse"><Avatar name={request.teacher.displayName} src={request.teacher.photoUrl} size={52} /></span>
      <div className="dir-banner-text">
        <strong>Demande envoyée à {request.teacher.displayName}</strong>
        <small>Envoyée le {dayLabel(request.createdAt)}. Réponse attendue d’ici le {dayLabel(request.expiresAt)} : un avis vous préviendra.</small>
        <div className="dir-banner-progress">
          <ProgressBar value={Math.max(4, elapsed)} label="Délai de réponse écoulé" />
          <small>{left > 1 ? `Encore ${left} jours` : left === 1 ? 'Dernier jour' : 'Expire aujourd’hui'}</small>
        </div>
      </div>
      <div className="dir-banner-actions">
        <button type="button" className="btn btn-outline" onClick={onCancel}><X size={17} aria-hidden="true" /> Annuler ma demande</button>
      </div>
    </section>
  );
}

/** Dernière réponse récente : refus (motif et message), expiration ou retrait par l'équipe. */
function Outcome({ request }: { request: TeacherRequest }) {
  const name = request.teacher.displayName;
  if (request.status === 'declined') {
    return (
      <section className="dir-outcome lc-enter" aria-label="Réponse à votre demande">
        <Avatar name={name} src={request.teacher.photoUrl} size={46} />
        <div className="dir-outcome-text">
          <strong>{name} ne peut pas vous accompagner</strong>
          <small>{request.declineReason ? declineReasonForLearner[request.declineReason] : declineReasonForLearner.other}</small>
          {request.declineMessage && (
            <blockquote className="dir-quote" aria-label={`Message de ${name}`}><Quote size={14} aria-hidden="true" />{request.declineMessage}</blockquote>
          )}
          <small className="dir-outcome-next"><ArrowDown size={15} aria-hidden="true" />Vous pouvez choisir un autre professeur ci-dessous.</small>
        </div>
      </section>
    );
  }
  if (request.status === 'expired') {
    return <Callout tone="info" title={`Votre demande à ${name} est restée sans réponse`}>
      Elle a expiré le {dayLabel(request.decidedAt ?? request.expiresAt)}. Vous pouvez en envoyer une autre.</Callout>;
  }
  return <Callout tone="info" title={`Votre demande à ${name} a été retirée`}>
    L’équipe LinguaKlar l’a retirée, ce professeur n’étant plus disponible. Vous pouvez en envoyer une autre.</Callout>;
}

export function DirectoryPage({ token, profile, onProfileChange }: {
  token: string; profile?: Profile; onProfileChange?: (profile: ProfileV2) => void;
}) {
  const toast = useToast();
  const [me, setMe] = useState<Profile | null>(profile ?? null);
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [requests, setRequests] = useState<TeacherRequest[] | null>(null);
  const [path, setPath] = useState<PathView | null | undefined>(undefined);
  const [teacherCard, setTeacherCard] = useState<TeacherCard | null>(null);
  const [level, setLevel] = useState<'tous' | LevelCode>('tous');
  const [open, setOpen] = useState<DirectoryTeacher | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  // Demande acceptée dont le profil a déjà été relu : quittée ensuite (EVO-072), elle ne rend plus l'élève accompagné.
  const [rereadId, setRereadId] = useState<string | null>(null);

  // EVO-080 : demandes, rattachement, fiches et avis des professeurs changés ailleurs : relus en direct.
  const live = useLiveTick(['directory', 'assignments', 'learner', 'accounts'], { minGapMs: 1500 });

  // Profil relu à l'ouverture : la langue a pu être choisie depuis l'ouverture de l'espace (et en direct, EVO-080).
  useEffect(() => {
    let active = true;
    requestApi('/me', token).then((value) => {
      if (!active) return;
      const next = parseProfile(value);
      setMe((current) => (current && JSON.stringify(current) === JSON.stringify(next) ? current : next));
    }, () => undefined);
    return () => { active = false; };
  }, [token, live]);

  const reloadRequests = useCallback(async () => {
    try {
      const list = parseRequestList(await requestApi('/teacher-requests', token));
      setRequests(list.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    } catch {
      setRequests([]);
    }
  }, [token]);

  const languageId = me?.languageId ?? null;
  const autonomous = me ? seesDirectory(me) : true;
  useEffect(() => {
    if (!me) return;
    let active = true;
    void reloadRequests();
    requestApi<PathView | null>('/learning/path', token).then((value) => { if (active) setPath(value); }, () => { if (active) setPath(null); });
    if (!autonomous) {
      setLoad({ status: 'closed' });
      requestApi<TeacherCard | null>('/me/teacher', token).then((card) => { if (active) setTeacherCard(card); }, () => undefined);
      return () => { active = false; };
    }
    if (!languageId) return () => { active = false; };
    // Relecture en direct : la liste affichée reste en place.
    setLoad((current) => (current.status === 'ready' ? current : { status: 'loading' }));
    requestApi<{ teachers?: unknown[] }>(`/teachers?languageId=${encodeURIComponent(languageId)}`, token).then((value) => {
      if (!active) return;
      const teachers = Array.isArray(value?.teachers) ? value.teachers.map(parseDirectoryTeacher).filter((teacher) => teacher.id) : [];
      setLoad({ status: 'ready', teachers });
    }, (problem: unknown) => {
      if (!active) return;
      // 403 : l'élève a été rattaché entre-temps (acceptation, administration).
      setLoad(statusOf(problem) === 403 ? { status: 'closed' } : { status: 'error', message: errorText(problem, 'L’annuaire ne répond pas pour le moment.') });
    });
    return () => { active = false; };
  }, [me, autonomous, languageId, token, reloadRequests, retry, live]);

  const pending = requests?.find((request) => request.status === 'pending') ?? null;
  const latest = requests?.[0] ?? null;
  const acceptedLatest = latest?.status === 'accepted' ? latest : null;
  const accepted = acceptedLatest && (me?.teacherId === acceptedLatest.teacher.id || rereadId !== acceptedLatest.id) ? acceptedLatest : null;
  const outcome = !pending && latest && ['declined', 'expired', 'withdrawn'].includes(latest.status)
    && Date.now() - Date.parse(latest.decidedAt ?? latest.createdAt) < RECENT_OUTCOME_DAYS * 86_400_000 ? latest : null;

  // Demande acceptée : le profil est relu pour que l'espace sache l'élève accompagné (navigation, carte du référent).
  // Relu une fois par demande : un élève parti ensuite de chez ce professeur (EVO-072) n'est pas relu en boucle.
  useEffect(() => {
    if (!accepted || !me || me.teacherId || rereadId === accepted.id) return;
    let active = true;
    requestApi('/me', token).then((value) => {
      if (!active) return;
      setRereadId(accepted.id);
      const next = parseProfile(value);
      setMe(next);
      onProfileChange?.(next);
    }, () => undefined);
    return () => { active = false; };
  }, [accepted, me, token, onProfileChange, rereadId]);

  const teachers = load.status === 'ready' ? load.teachers : [];
  const levels = useMemo(() => levelCodes.filter((code) => teachers.some((teacher) => teacher.levels.includes(code))), [teachers]);
  const visible = level === 'tous' ? teachers : teachers.filter((teacher) => teacher.levels.includes(level));

  async function cancel() {
    if (!pending || busy) return;
    setBusy(true);
    try {
      await requestApi(`/teacher-requests/${pending.id}/cancel`, token, { method: 'POST' });
      toast(`Votre demande à ${pending.teacher.displayName} est annulée.`);
      setCancelling(false);
      await reloadRequests();
      notifyAttentionChanged();
    } catch (problem) {
      toast(errorText(problem, 'La demande n’a pas pu être annulée.'), 'warning');
    } finally {
      setBusy(false);
    }
  }

  const heading = <PageHeading title="Trouver un professeur"
    description={`Des professeurs ${languageId ? `d’${languageName(languageId).toLowerCase()} ` : ''}disponibles pour vous accompagner, notés par leurs élèves. Sans tarif ni classement.`} />;

  // Élève accompagné : par une demande acceptée, ou rattaché par l'administration.
  if (accepted || load.status === 'closed') {
    const name = accepted?.teacher.displayName ?? teacherCard?.displayName ?? null;
    return (
      <div className="dir-page">
        <PageHeading title="Mon professeur" description="Votre accompagnement sur LinguaKlar." />
        <section className="dir-banner is-success lc-enter" aria-label="Mon accompagnement">
          <span className="dir-pulse"><Avatar name={name ?? 'Professeur'} src={accepted?.teacher.photoUrl} size={56} /></span>
          <div className="dir-banner-text">
            <strong>{accepted ? `${name} vous accompagne désormais` : name ? `${name} vous accompagne` : 'Un professeur vous accompagne'}</strong>
            {teacherCard?.certificatePending && <TitlePendingMention className="dir-banner-title-pending" />}
            <small>{accepted
              ? `Demande acceptée le ${dayLabel(accepted.decidedAt ?? accepted.createdAt)}. Votre contrat en vigueur lui est soumis : il continue de s’appliquer jusqu’à sa réponse.`
              : 'Votre professeur référent suit votre parcours, corrige vos productions et valide votre contrat avec vous.'}</small>
          </div>
          <div className="dir-banner-actions">
            <Link className="btn btn-primary" to="/espace/contrat">Voir mon contrat</Link>
            <Link className="btn btn-outline" to="/espace/messages">{name ? `Écrire à ${name}` : 'Mes messages'}</Link>
            {me?.teacherId && (
              <LeaveTeacherButton token={token} teacherName={name} teacherId={me.teacherId} onLeft={(next) => {
                setRereadId(acceptedLatest?.id ?? null);
                setTeacherCard(null);
                setMe(next);
                onProfileChange?.(next);
              }} />
            )}
          </div>
        </section>
        <ul className="dir-steps lc-stagger" aria-label="Et maintenant">
          {[
            { icon: Handshake, title: accepted ? 'Votre contrat lui est soumis' : 'Votre contrat',
              text: accepted ? `${name} le valide ou propose un ajustement ; vous en êtes averti.` : 'Vous le validez ensemble : il fixe votre rythme et votre objectif.' },
            { icon: GraduationCap, title: 'Votre parcours continue', text: 'Mêmes séances ; vos productions sont désormais corrigées par votre professeur.' },
            { icon: MessageSquareText, title: 'Une question ?', text: 'Écrivez-lui dans la messagerie de LinguaKlar.' },
          ].map(({ icon: Icon, title, text }) => (
            <li key={title} className="dir-step">
              <span className="dir-step-icon" aria-hidden="true"><Icon size={17} /></span>
              <span><strong>{title}</strong><small>{text}</small></span>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="dir-page">
      {heading}
      {me && !languageId ? (
        <EmptyState icon={<Languages size={26} />} title="Choisissez d’abord la langue que vous apprenez"
          description="L’annuaire présente les professeurs de votre langue."
          action={<Link className="btn btn-primary" to="/espace/accueil">Choisir ma langue <ArrowRight size={17} aria-hidden="true" /></Link>} />
      ) : (
        <>
          {pending ? <PendingBanner request={pending} onCancel={() => setCancelling(true)} /> : outcome && <Outcome request={outcome} />}
          {!pending && requests !== null && (
            <ol className="dir-steps lc-stagger" aria-label="Fonctionnement d’une demande de suivi">
              {steps.map(({ icon: Icon, title, text }, index) => (
                <li key={title} className="dir-step">
                  <span className="dir-step-icon" aria-hidden="true"><Icon size={17} /></span>
                  <span><strong>{index + 1}. {title}</strong><small>{text}</small></span>
                </li>
              ))}
            </ol>
          )}
          {load.status === 'loading' || !me ? <SkeletonCard lines={5} label="Chargement des professeurs…" />
            : load.status === 'error' ? (
              <Callout tone="warning" title="Annuaire indisponible">
                <p>{load.message}</p>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setRetry((value) => value + 1)}><RefreshCw size={15} aria-hidden="true" /> Réessayer</button>
              </Callout>
            ) : !teachers.length ? (
              <EmptyState icon={<GraduationCap size={26} />} title="Aucun professeur disponible pour le moment"
                description="De nouveaux professeurs rejoignent LinguaKlar régulièrement : revenez bientôt. Votre parcours continue en autonomie."
                action={<Link className="btn btn-outline" to="/espace">Retour à l’accueil</Link>} />
            ) : (
              <>
                <div className="dir-filter">
                  <p>{level === 'tous'
                    ? `${teachers.length} professeur${teachers.length > 1 ? 's' : ''} disponible${teachers.length > 1 ? 's' : ''}`
                    : `${visible.length} professeur${visible.length > 1 ? 's' : ''} pour le niveau ${level}`}</p>
                  {levels.length > 1 && (
                    <Segmented<'tous' | LevelCode> label="Niveau enseigné" value={level} onChange={setLevel}
                      options={[{ value: 'tous', label: 'Tous niveaux' }, ...levels.map((code) => ({ value: code, label: code }))]} />
                  )}
                </div>
                {visible.length ? (
                  <ul className="dir-grid lc-stagger" aria-label="Professeurs disponibles">
                    {visible.map((teacher) => (
                      <li key={teacher.id}>
                        <DirectoryTeacherCard teacher={teacher} highlight={level === 'tous' ? null : level} onOpen={() => setOpen(teacher)}
                          requested={pending?.teacher.id === teacher.id} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState icon={<Search size={26} />} title={`Aucun professeur pour le niveau ${level}`}
                    action={<button type="button" className="btn btn-outline" onClick={() => setLevel('tous')}>Voir tous les niveaux</button>} />
                )}
              </>
            )}
        </>
      )}

      {open && me && (
        <TeacherSheet key={open.id} token={token} teacher={open} me={me} path={path} pending={pending} onClose={() => setOpen(null)}
          onSent={(request) => {
            setOpen(null);
            setRequests((list) => [request, ...(list ?? []).filter((item) => item.id !== request.id)]);
            toast(`Demande envoyée à ${request.teacher.displayName || open.displayName}.`);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }} />
      )}
      {cancelling && pending && (
        <Dialog title="Annuler votre demande ?" onClose={() => setCancelling(false)}>
          <div className="dir-confirm">
            <p>{pending.teacher.displayName} ne la verra plus. Vous pourrez ensuite en envoyer une autre (trois demandes au plus sur trente jours).</p>
            <div className="dir-confirm-actions">
              <button type="button" className="btn btn-outline" onClick={() => setCancelling(false)} disabled={busy}>Garder ma demande</button>
              <button type="button" className="btn btn-danger" onClick={() => void cancel()} disabled={busy}>{busy ? 'Annulation…' : 'Annuler la demande'}</button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}


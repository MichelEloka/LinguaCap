import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { hasRight } from '../../integration/admin-rights';
import { useSearchParams } from 'react-router-dom';
import { Award, Bell, Camera, ChartColumn, ChartNoAxesColumn, Eye, Hourglass, IdCard, ImagePlus, Languages, Mail, Palette, PencilLine, ShieldCheck, SlidersHorizontal, Smartphone, Star, Trash2, UserRound, Users, UsersRound } from 'lucide-react';
import { Dialog, PageHeading } from '../../components/ui';
import { LanguageFlag } from '../../components/LanguagePicker';
import { Avatar, Card, TabPanel, Tabs, useToast } from '../../design/kit';
import { DevicePermissionList } from '../device/DeviceSetup';
import { ThemePicker } from '../../design/ThemePicker';
import { LocalePicker } from '../../i18n/LocaleSwitch';
import { activeLocale, type Locale } from '../../i18n/locale';
import { chooseNativeLanguage, updateAnalyticsConsent } from '../../integration/account';
import { roleNames, type AnalyticsConsent, type Profile, type ProfileV2 } from '../../integration/api';
import { gradingDelayLabels } from '../../integration/v2';
import { languageName } from '../../domain/languages';
import { NotificationsPanel } from './NotificationsPanel';
import { PhotoEditor } from './PhotoEditor';
import {
  bioLimit, bioProblem, cleanName, NAME_MAX, nameProblem, profileErrorText, readProfile, saveProfile, visibilityText, type ProfileChange,
} from './profile-model';
import { isEmailLinkReturn, SecurityPanel } from './SecurityPanel';
import { MyFollowersPanel } from '../follower/MyFollowersPanel';
import { IdentityPanel } from '../minors/IdentityPanel';
import { MyCertificatesPanel } from '../certificates/MyCertificatesPanel';
import { TeacherReviewsPanel } from '../directory/teacher-reviews';
import { TeachingCard, teachingDraftOf, type TeachingDraft } from './TeachingCard';
import { InstructionLanguageCard } from '../pilot/consignes';
import './profile.css';
import { useLiveSignal } from '../../integration/live';
import { RankingPreference } from '../school/RankingPreference';
import { HelpPreferences } from '../help/HelpPreferences';
import { VersionLine } from '../update/UpdateNotice';

type TabId = 'profil' | 'certificats' | 'suiveurs' | 'identite' | 'avis' | 'preferences' | 'securite' | 'notifications';
const tabIds: readonly TabId[] = ['profil', 'certificats', 'suiveurs', 'identite', 'avis', 'preferences', 'securite', 'notifications'];

/** Profil complet : les champs absents d'une passerelle antérieure prennent leur valeur par défaut. */
function complete(profile: Profile): ProfileV2 {
  return {
    ...profile, languageId: profile.languageId ?? null, teacherId: profile.teacherId ?? null, teacherProfile: profile.teacherProfile ?? null,
    email: profile.email ?? null, bio: profile.bio ?? '', photoId: profile.photoId ?? null, photoUrl: profile.photoUrl ?? null,
  };
}
const sameProfile = (a: ProfileV2, b: ProfileV2) => JSON.stringify(a) === JSON.stringify(b);

/** Onglet demandé par l'adresse : `?onglet=`, `?section=` ou `#…` ; le retour d'un lien d'adresse ouvre la sécurité. */
function requestedTab(search: URLSearchParams, hash: string, role: Profile['role']): TabId {
  if (isEmailLinkReturn(search)) return 'securite';
  const asked = (search.get('onglet') ?? search.get('section') ?? hash.replace(/^#/, '')).toLowerCase();
  // « Mes suiveurs » n'existe que pour l'élève (EVO-022).
  if (asked === 'suiveurs' && role !== 'learner') return 'profil';
  // « Identité » (pièce d'identité facultative) n'existe que pour le suiveur (EVO-102).
  if (asked === 'identite' && role !== 'follower') return 'profil';
  // « Certificats » : élève et professeur (EVO-108 à EVO-111).
  if (asked === 'certificats' && role !== 'learner' && role !== 'teacher') return 'profil';
  // « Mes avis » n'existe que pour le professeur (EVO-074).
  if (asked === 'avis' && role !== 'teacher') return 'profil';
  return (tabIds as readonly string[]).includes(asked) ? asked as TabId : 'profil';
}

/**
 * Page « Mon profil » (`/espace/profil`, EVO-015), pour chaque rôle : profil (photo, nom, présentation, et pour le
 * professeur ses préférences d'enseignement), connexion et sécurité (adresse et mot de passe par Supabase Auth seulement)
 * et notifications (catégories d'avis affichées ou masquées) ; pour l'élève, « Mes suiveurs » (EVO-022, `?onglet=suiveurs`) ;
 * pour le professeur, « Mes avis » (EVO-074, `?onglet=avis` ou `#avis`) ; pour le suiveur, « Identité » (EVO-102,
 * `?onglet=identite` : pièce d'identité facultative vérifiée par l'administration) ; pour l'élève et le professeur,
 * « Certificats » (EVO-108 à EVO-111, `?onglet=certificats` : certificats LinguaKlar, certificats d'autres organismes,
 * qualification du professeur, « Devenir professeur »).
 * Le profil est relu à l'ouverture ; chaque changement
 * enregistré remonte par `onProfileChange` (cadre de l'espace : nom et photo).
 */
export function ProfilePage({ profile, token, onProfileChange }: {
  profile: Profile; token: string; onProfileChange?: (profile: ProfileV2) => void;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [me, setMe] = useState<ProfileV2>(() => complete(profile));
  const [tab, setTab] = useState<TabId>(() => requestedTab(searchParams, window.location.hash, profile.role));
  // Un avis « suiveur » ouvre l'onglet même si la page est déjà affichée.
  const asked = searchParams.get('onglet');
  useEffect(() => {
    if (asked) setTab(requestedTab(searchParams, '', profile.role));
  }, [asked]); // eslint-disable-line react-hooks/exhaustive-deps
  const [editingPhoto, setEditingPhoto] = useState(false);
  const latest = useRef(me);
  const notify = useRef(onProfileChange);
  notify.current = onProfileChange;

  const update = (next: ProfileV2) => {
    if (sameProfile(latest.current, next)) return;
    latest.current = next;
    setMe(next);
    notify.current?.(next);
  };
  const refresh = () => readProfile(token).then(update, () => { /* profil reçu gardé : la page reste utilisable */ });

  // Relu à l'ouverture : un retrait de photo par l'administration ou une adresse confirmée ailleurs apparaissent aussitôt.
  useEffect(() => { void refresh(); }, [token]); // eslint-disable-line react-hooks/exhaustive-deps
  // EVO-080 : profil changé ailleurs (administration, autre appareil) : relu en direct.
  useLiveSignal(['accounts', 'learner', 'assignments'], () => { void refresh(); }, { learner: me.id, minGapMs: 2000 });

  function choose(next: string) {
    const id = next as TabId;
    setTab(id);
    setSearchParams((params) => {
      const copy = new URLSearchParams(params);
      copy.delete('section');
      if (id === 'profil') copy.delete('onglet'); else copy.set('onglet', id);
      return copy;
    }, { replace: true });
  }

  const tabs = [
    { id: 'profil', label: 'Profil', icon: <UserRound size={17} aria-hidden="true" /> },
    ...(me.role === 'learner' || me.role === 'teacher' ? [{ id: 'certificats', label: 'Certificats', icon: <Award size={17} aria-hidden="true" /> }] : []),
    ...(me.role === 'learner' ? [{ id: 'suiveurs', label: 'Mes suiveurs', icon: <UsersRound size={17} aria-hidden="true" /> }] : []),
    ...(me.role === 'teacher' ? [{ id: 'avis', label: 'Mes avis', icon: <Star size={17} aria-hidden="true" /> }] : []),
    ...(me.role === 'follower' ? [{ id: 'identite', label: 'Identité', icon: <IdCard size={17} aria-hidden="true" /> }] : []),
    { id: 'preferences', label: 'Préférences', icon: <SlidersHorizontal size={17} aria-hidden="true" /> },
    { id: 'securite', label: 'Sécurité', icon: <ShieldCheck size={17} aria-hidden="true" /> },
    { id: 'notifications', label: 'Notifications', icon: <Bell size={17} aria-hidden="true" /> },
  ];

  return (
    <div className="pf-page">
      <PageHeading title="Mon profil" description={me.role === 'learner'
        ? 'Votre identité sur LinguaKlar, vos suiveurs, la sécurité de votre compte et vos notifications.'
        : me.role === 'teacher' ? 'Votre identité sur LinguaKlar, les avis de vos élèves, la sécurité de votre compte et vos notifications.'
        : me.role === 'follower' ? 'Votre identité sur LinguaKlar, votre pièce d’identité, la sécurité de votre compte et vos notifications.'
        : 'Votre identité sur LinguaKlar, la sécurité de votre compte et vos notifications.'} />
      <ProfileHero me={me} onPhoto={() => setEditingPhoto(true)} />
      <Tabs tabs={tabs} value={tab} onChange={choose} label="Sections du profil" idPrefix="profil" />
      <TabPanel id={tab} idPrefix="profil">
        {tab === 'profil' && <ProfileTab me={me} token={token} onChange={update} onPhoto={() => setEditingPhoto(true)} />}
        {tab === 'certificats' && (me.role === 'learner' || me.role === 'teacher') && <MyCertificatesPanel token={token} role={me.role} />}
        {tab === 'suiveurs' && me.role === 'learner' && <MyFollowersPanel token={token} canInvite={hasRight(me, 'invite')} />}
        {tab === 'avis' && me.role === 'teacher' && <TeacherReviewsPanel token={token} teacherId={me.id} />}
        {tab === 'identite' && me.role === 'follower' && <IdentityPanel token={token} />}
        {tab === 'preferences' && <PreferencesPanel me={me} token={token} onChange={update} />}
        {tab === 'securite' && <SecurityPanel me={me} token={token} onRefresh={refresh} />}
        {tab === 'notifications' && <NotificationsPanel role={me.role} token={token} userId={me.id} />}
      </TabPanel>
      {/* Version de l'application (EVO-125), utile pour signaler un problème. */}
      <VersionLine className="pf-version" />
      {editingPhoto && <PhotoEditor token={token} role={me.role} onClose={() => setEditingPhoto(false)} onSaved={update} />}
    </div>
  );
}

const narrowQuery = '(max-width: 620px)';
const subscribeNarrow = (listener: () => void) => {
  const query = window.matchMedia(narrowQuery);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
};

/** Carte d'identité : photo (bouton d'ajout ou de changement), nom, rôle et adresse ; plus compacte sur mobile. */
function ProfileHero({ me, onPhoto }: { me: ProfileV2; onPhoto: () => void }) {
  const narrow = useSyncExternalStore(subscribeNarrow, () => window.matchMedia(narrowQuery).matches, () => false);
  return (
    <section className="pf-hero lc-enter" aria-label="Votre carte de profil">
      <div className="pf-hero-main">
        <button type="button" className="pf-hero-photo" onClick={onPhoto} aria-label={me.photoUrl ? 'Changer ma photo' : 'Ajouter une photo'}>
          <Avatar name={me.displayName} src={me.photoUrl ?? null} size={narrow ? 76 : 96} />
          <span className="pf-hero-camera" aria-hidden="true"><Camera size={16} /></span>
        </button>
        <div className="pf-hero-text">
          <strong className="pf-hero-name">{me.displayName}</strong>
          <span className="pf-hero-meta">
            <span className={`badge pf-role is-${me.role}`}>{roleNames[me.role]}</span>
            {me.email && <span className="pf-hero-email"><Mail size={15} aria-hidden="true" />{me.email}</span>}
          </span>
        </div>
      </div>
    </section>
  );
}

/** Onglet « Profil » : photo, identité, enseignement (professeur) et aperçu en direct de ce que voient les autres. */
function ProfileTab({ me, token, onChange, onPhoto }: { me: ProfileV2; token: string; onChange: (profile: ProfileV2) => void; onPhoto: () => void }) {
  const toast = useToast();
  const nameId = useId();
  const bioId = useId();
  const [name, setName] = useState(me.displayName);
  const [bio, setBio] = useState(me.bio ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [touched, setTouched] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [teaching, setTeaching] = useState<TeachingDraft | null>(() => (me.role === 'teacher' ? teachingDraftOf(me.teacherProfile ?? null) : null));
  const savedBio = me.bio ?? '';
  const limit = bioLimit(me.role);
  const nameError = nameProblem(name);
  const bioError = bioProblem(bio, me.role);
  const change: ProfileChange = {};
  if (cleanName(name) !== me.displayName) change.displayName = cleanName(name);
  if (bio.trim() !== savedBio.trim()) change.bio = bio.trim();
  const dirty = Object.keys(change).length > 0;

  // Le profil relu (ou enregistré ailleurs) remplace un champ que l'utilisateur n'a pas modifié.
  const previous = useRef(me);
  useEffect(() => {
    if (previous.current.displayName !== me.displayName && cleanName(name) === previous.current.displayName) setName(me.displayName);
    if ((previous.current.bio ?? '') !== savedBio && bio.trim() === (previous.current.bio ?? '').trim()) setBio(savedBio);
    previous.current = me;
  }, [me]); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTouched(true);
    if (!dirty || nameError || bioError || busy) return;
    setBusy(true);
    setError('');
    try {
      const saved = await saveProfile(token, change);
      setName(saved.displayName);
      setBio(saved.bio ?? '');
      onChange(saved);
      toast('Votre profil est enregistré.');
    } catch (failure) {
      setError(profileErrorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function removePhoto() {
    setBusy(true);
    setError('');
    try {
      onChange(await saveProfile(token, { photoId: null }));
      setRemoving(false);
      toast('Votre photo est retirée.');
    } catch (failure) {
      setRemoving(false);
      setError(profileErrorText(failure));
    } finally {
      setBusy(false);
    }
  }

  const visibleName = cleanName(name) || me.displayName;
  return (
    <div className="pf-grid">
      <div className="pf-main lc-stagger">
        <Card title="Photo" icon={<Camera size={18} />} description={visibilityText(me.role, 'photo')}>
          <div className="pf-photo-row">
            <Avatar name={visibleName} src={me.photoUrl ?? null} size={72} />
            <p>{me.photoUrl ? 'Votre photo apparaît dans votre espace et partout où l’on voit votre nom.'
              : 'Ajoutez une photo : vos interlocuteurs vous reconnaîtront plus facilement. Sans photo, vos initiales s’affichent.'}</p>
            <div className="pf-photo-actions">
              <button type="button" className="btn btn-soft" onClick={onPhoto} disabled={busy}>
                {me.photoUrl ? <PencilLine size={17} aria-hidden="true" /> : <ImagePlus size={17} aria-hidden="true" />}
                {me.photoUrl ? 'Changer la photo' : 'Ajouter une photo'}
              </button>
              {me.photoUrl && (
                <button type="button" className="btn btn-ghost pf-danger-text" onClick={() => setRemoving(true)} disabled={busy}>
                  <Trash2 size={17} aria-hidden="true" /> Retirer
                </button>
              )}
            </div>
          </div>
        </Card>

        <Card title="Identité" icon={<IdCard size={18} />} description={visibilityText(me.role, 'identity')}>
          <form className="pf-form" onSubmit={submit} noValidate>
            <div className="pf-field">
              <label htmlFor={nameId}>Nom affiché</label>
              <input id={nameId} value={name} maxLength={NAME_MAX + 20} autoComplete="name" onChange={(event) => setName(event.target.value)}
                onBlur={() => setTouched(true)} aria-invalid={Boolean(touched && nameError)} aria-describedby={`${nameId}-help`} />
              <small id={`${nameId}-help`} className={touched && nameError ? 'pf-field-error' : undefined}>
                {touched && nameError ? nameError : 'Votre prénom et votre nom, tels que les autres les verront.'}
              </small>
            </div>
            <div className="pf-field">
              <label htmlFor={bioId}>Présentation <span className="pf-optional">facultative</span></label>
              <textarea id={bioId} rows={me.role === 'learner' ? 4 : 6} value={bio} maxLength={limit + 50}
                onChange={(event) => setBio(event.target.value)} aria-invalid={Boolean(bioError)} aria-describedby={`${bioId}-help`}
                placeholder={me.role === 'learner'
                  ? 'Pourquoi apprenez-vous l’allemand ? Un projet, un voyage, une famille…'
                  : me.role === 'follower' ? 'Quelques mots pour l’élève que vous suivez…'
                  : 'Votre parcours, votre façon d’enseigner, ce qui vous plaît dans la langue…'} />
              <span className={`pf-counter${[...bio.trim()].length > limit - 30 ? ' is-near' : ''}${bioError ? ' is-over' : ''}`} aria-hidden="true">
                {[...bio.trim()].length} / {limit}
              </span>
              <small id={`${bioId}-help`} className={bioError ? 'pf-field-error' : undefined}>
                {bioError || (me.role === 'learner' ? 'Quelques mots pour que votre professeur et votre correcteur vous connaissent mieux.'
                  : me.role === 'teacher' ? 'Elle figure sur votre carte de professeur, vue par vos élèves.'
                  : me.role === 'follower' ? 'Visible par les élèves que vous suivez.' : 'Quelques mots sur votre rôle dans l’équipe.')}
              </small>
            </div>
            {error && <p className="inline-message warning" role="alert">{error}</p>}
            <div className="pf-form-actions">
              {dirty && <button type="button" className="btn btn-ghost" disabled={busy}
                onClick={() => { setName(me.displayName); setBio(savedBio); setTouched(false); setError(''); }}>Annuler les modifications</button>}
              <button type="submit" className="btn btn-primary" disabled={!dirty || busy}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
            </div>
          </form>
        </Card>

        {me.role === 'teacher' && teaching && (
          <TeachingCard token={token} profile={me} draft={teaching} onDraft={setTeaching} onSaved={onChange} />
        )}
      </div>

      <aside className="pf-aside" aria-label="Aperçu de votre profil">
        <PreviewCard me={me} name={visibleName} bio={bio.trim()} teaching={teaching} />
      </aside>

      {removing && (
        <Dialog title="Retirer votre photo ?" onClose={() => setRemoving(false)}>
          <div className="pf-confirm">
            <p>Vos initiales la remplaceront partout. Vous pourrez ajouter une nouvelle photo quand vous le souhaitez.</p>
            <div className="pf-confirm-actions">
              <button type="button" className="btn btn-outline" onClick={() => setRemoving(false)}>Annuler</button>
              <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void removePhoto()}>
                <Trash2 size={17} aria-hidden="true" /> Retirer la photo
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}

/** « Professeur d’allemand et d’anglais » (élision devant une voyelle). */
function teacherTitle(languageIds: readonly string[]) {
  const names = languageIds.map((id) => {
    const name = languageName(id).toLowerCase();
    return `${/^[aeiouyéèêh]/i.test(name) ? 'd’' : 'de '}${name}`;
  });
  return names.length ? `Professeur ${names.length > 1 ? `${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}` : names[0]}` : 'Professeur';
}

/** Ce que voient les autres, mis à jour pendant la saisie : carte de professeur pour les élèves, fiche pour le personnel. */
/**
 * Onglet « Préférences » : langue de l'interface (EVO-070, enregistrée sur le compte), apparence (EVO-075), cet appareil
 * et accord d'analyse de l'utilisation (décision du 16/12/2026).
 */
function PreferencesPanel({ me, token, onChange }: { me: ProfileV2; token: string; onChange: (profile: ProfileV2) => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const language: Locale = me.nativeLanguage ?? activeLocale();

  async function chooseLanguage(locale: Locale) {
    setSaving(true);
    setError('');
    try {
      // Le profil reçu porte la nouvelle langue : l'espace se recharge aussitôt dans cette langue.
      onChange(await chooseNativeLanguage(token, locale));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'La langue n’a pas pu être enregistrée. Réessayez.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="pf-prefs">
      <Card title="Langue" icon={<Languages size={18} />}
        description="Langue de l’interface et des traductions des mots allemands. Les leçons restent en français. Modifiable à tout moment, sur tous vos appareils.">
        <LocalePicker value={language} busy={saving} onChange={(locale) => void chooseLanguage(locale)} />
        {error && <p className="inline-message warning" role="alert">{error}</p>}
      </Card>
      {me.role === 'learner' && <InstructionLanguageCard token={token} />}
      <Card title="Apparence" icon={<Palette size={18} />}
        description="Thème clair ou sombre. « Comme l’appareil » suit le réglage de votre téléphone ou de votre ordinateur ; le choix vaut pour ce navigateur.">
        <ThemePicker />
      </Card>
      <Card title="Cet appareil" icon={<Smartphone size={18} />}
        description="Autorisations de LinguaKlar sur ce téléphone ou cet ordinateur, et déverrouillage par empreinte. Elles valent pour cet appareil seulement.">
        <DevicePermissionList token={token} profile={me} showUnavailable />
      </Card>
      <AnalyticsConsentCard me={me} token={token} onChange={(analyticsConsent) => onChange({ ...me, analyticsConsent })} />
      {/* EVO-119 : aide contextuelle activée ou coupée, toutes les aides à revoir. */}
      <HelpPreferences token={token} />
      {me.role === 'learner' && <RankingPreference token={token} />}
    </div>
  );
}

const consentDate = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long' });

/**
 * Accord d'analyse de l'utilisation : facultatif, retirable à tout moment (`PUT /me/analytics-consent`). Sans accord, le
 * compte est exclu des statistiques et indicateurs de l'administration, comme un compte de test.
 */
function AnalyticsConsentCard({ me, token, onChange }: { me: ProfileV2; token: string; onChange: (consent: AnalyticsConsent) => void }) {
  const toast = useToast();
  const [consent, setConsent] = useState<AnalyticsConsent | null>(me.analyticsConsent ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Profil reçu sans l'accord (passerelle antérieure, réponse d'une autre route) : relu une fois.
  useEffect(() => {
    if (me.analyticsConsent) { setConsent(me.analyticsConsent); return; }
    let active = true;
    readProfile(token).then((profile) => { if (active && profile.analyticsConsent) setConsent(profile.analyticsConsent); }, () => undefined);
    return () => { active = false; };
  }, [me.analyticsConsent, token]);

  async function toggle(granted: boolean) {
    setBusy(true);
    setError('');
    try {
      const saved = await updateAnalyticsConsent(token, granted);
      setConsent(saved);
      onChange(saved);
      toast(saved.granted ? 'Merci : votre utilisation aidera à améliorer LinguaKlar.' : 'Accord retiré : votre compte est exclu des statistiques.');
    } catch (failure) {
      setError(failure instanceof Error && failure.message ? failure.message : 'Votre choix n’a pas pu être enregistré. Réessayez.');
    } finally {
      setBusy(false);
    }
  }

  const granted = consent?.granted === true;
  return (
    <Card title="Amélioration de LinguaKlar" icon={<ChartColumn size={18} />}
      description="Facultatif et retirable à tout moment. Nous mesurons l’usage des écrans pour corriger ce qui gêne et améliorer les parcours ; jamais le contenu de vos messages ni de vos travaux.">
      <label className={`pf-toggle${granted ? ' is-on' : ''}`}>
        <span className="pf-toggle-icon" aria-hidden="true">{granted ? <ChartColumn size={18} /> : <ChartNoAxesColumn size={18} />}</span>
        <span className="pf-toggle-text">
          <strong>J’accepte que mon utilisation soit analysée pour améliorer LinguaKlar</strong>
          <small>{granted
            ? 'Votre utilisation compte dans les statistiques de LinguaKlar.'
            : 'Sans votre accord, votre compte est exclu des statistiques de LinguaKlar.'}</small>
        </span>
        <input type="checkbox" role="switch" className="pf-switch" checked={granted} disabled={busy || consent === null}
          onChange={(event) => void toggle(event.target.checked)} />
      </label>
      {consent?.decidedAt && (
        <p className="pf-muted-note">{consent.granted
          ? `Accord donné le ${consentDate.format(new Date(consent.decidedAt))}.`
          : `Sans accord depuis le ${consentDate.format(new Date(consent.decidedAt))}.`}</p>
      )}
      {error && <p className="inline-message warning" role="alert">{error}</p>}
    </Card>
  );
}

function PreviewCard({ me, name, bio, teaching }: { me: ProfileV2; name: string; bio: string; teaching: TeachingDraft | null }) {
  const teacher = me.role === 'teacher' && teaching;
  const audience = me.role === 'learner' ? 'Ainsi vous voient votre professeur et votre correcteur'
    : me.role === 'teacher' ? 'Ainsi vous voient vos élèves'
    : me.role === 'follower' ? 'Ainsi vous voient les élèves que vous suivez' : 'Ainsi vous voient les élèves et l’équipe';
  return (
    <section className="pf-preview-card" aria-label="Aperçu">
      <p className="pf-preview-caption">Aperçu en direct</p>
      <div className="pf-preview-body">
        <Avatar name={name} src={me.photoUrl ?? null} size={68} />
        <strong className="pf-preview-name">{name}</strong>
        {teacher ? (
          <>
            <span className="pf-preview-role">
              <span className="pf-preview-flags">{teaching.languages.slice(0, 3).map((id) => <LanguageFlag key={id} languageId={id} />)}</span>
              {teacherTitle(teaching.languages)}
            </span>
            {teaching.levels.length > 0 && <span className="pf-preview-levels">{teaching.levels.map((level) => <span key={level}>{level}</span>)}</span>}
            <ul className="pf-preview-facts">
              {teaching.gradingDelayHours && <li><Hourglass size={14} aria-hidden="true" />Corrige {gradingDelayLabels[teaching.gradingDelayHours].toLowerCase()}</li>}
              {teaching.acceptingNewStudents !== null && <li><Users size={14} aria-hidden="true" />{teaching.acceptingNewStudents ? 'Accueille de nouveaux élèves' : 'Élèves déjà suivis'}</li>}
            </ul>
          </>
        ) : <span className="pf-preview-role">{roleNames[me.role]}</span>}
        <p className={`pf-preview-bio${bio ? '' : ' is-empty'}`}>{bio || 'Votre présentation apparaîtra ici.'}</p>
      </div>
      <p className="pf-preview-foot"><Eye size={14} aria-hidden="true" />{audience}</p>
    </section>
  );
}

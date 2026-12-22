/*
 * Comptes : inscription publique (EVO-016), suppression d'un compte et export des données (EVO-049), formes du contrat 1.15.0
 * (plan vague 3, §2, §5 et §7). L'état d'accès du compte connecté (`Profile.access`) est lu par api.ts ; ce module porte
 * les appels et la lecture prudente des réponses (un champ absent d'un service antérieur prend une valeur sûre).
 */
import { useEffect, useState } from 'react';
import { apiBase, isApiMode } from '../app/config';
import { LEGAL_TEXTS_VALIDATED } from '../features/legal/legal-texts';
import {
  currentToken, isMockMode, parseAnalyticsConsent, parseInvitedBy, parseProfile, requestApi, sessionExpiredEvent, supabase, type AccountRole,
  type AnalyticsConsent, type InvitedBy, type NativeLanguage, type ProfileV2,
} from './api';
import type { SchoolIntent } from './public-schools';
import { isSchoolColor, type SchoolColor } from '../design/palette';

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown, fallback = '') => (typeof value === 'string' ? value : fallback);
const textOrNull = (value: unknown) => (typeof value === 'string' && value.trim() ? value : null);
const strings = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);
const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

// ---------------------------------------------------------------------------------------------------------------------
// Règles partagées avec Identités (§7.2, §7.4)
// ---------------------------------------------------------------------------------------------------------------------

export const SIGNUP_LIMITS = {
  nameMin: 2, nameMax: 80, emailMax: 254, motivationMax: 1000, linkMax: 300, teacherLanguagesMax: 5,
  reasonMax: 500, messageMax: 1000, minimumAge: 15,
} as const;
/** Délai de grâce d'une suppression demandée par l'utilisateur (Q2) et validité d'un lien d'activation. */
export const DELETION_GRACE_DAYS = 14;
export const ACTIVATION_LINK_DAYS = 7;
export const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const linkPattern = /^https:\/\/[^\s]{4,300}$/;

/**
 * Inscriptions ouvertes dans l'interface. Le service fait foi (réglage `SIGNUP_OPEN` d'Identités, 409 « Les inscriptions
 * ouvriront bientôt ») ; l'interface évite seulement de faire remplir un formulaire qui serait refusé. `VITE_SIGNUP_OPEN`
 * (`true` ou `false`) décide ; sans valeur : ouvert sur un serveur de développement (simulateur, pile locale, recette),
 * fermé dans un build. Un build reste fermé tant que les textes juridiques ne sont pas validés (`LEGAL_TEXTS_VALIDATED`,
 * Q9), même avec `VITE_SIGNUP_OPEN=true`.
 */
const signupSetting = import.meta.env.VITE_SIGNUP_OPEN?.trim();
export const signupOpen = isApiMode && (signupSetting ? signupSetting === 'true' : import.meta.env.DEV)
  && (LEGAL_TEXTS_VALIDATED || import.meta.env.DEV);

// ---------------------------------------------------------------------------------------------------------------------
// Inscription publique (POST /public/signup, sans session)
// ---------------------------------------------------------------------------------------------------------------------

export type SignupRole = 'learner' | 'teacher';

export interface SignupForm {
  role: SignupRole;
  displayName: string;
  email: string;
  /** Élève : langue apprise. Plus demandée à l'inscription (EVO-149) : choisie à l'accueil de l'élève. */
  languageId?: string;
  /** Professeur : langues enseignées (5 au plus). Plus demandées à l'inscription (EVO-149) : questionnaire du professeur. */
  languages?: string[];
  /** Professeur : présentation (1 000 caractères au plus). Plus demandée à l'inscription (EVO-149) : questionnaire du professeur. */
  motivation?: string;
  /** Professeur : lien professionnel facultatif (`https://`). */
  link?: string;
  termsVersion: string;
  privacyVersion: string;
  /** « J'ai au moins 15 ans » (Q9). */
  adult: true;
  captchaToken: string;
  /** Intention d'école facultative (EVO-098) : créer son école, en rejoindre une, y entrer par son code. */
  school?: SchoolIntent;
  /** Accord facultatif à l'analyse de l'utilisation (décision du 16/12/2026) : faux sans case cochée. */
  analyticsConsent: boolean;
}

/** Réponse toujours identique (202), qu'un compte existe ou non (aucune énumération des adresses). */
export const SIGNUP_SENT_TEXT = 'Si cette adresse peut être utilisée, vous allez recevoir un e-mail pour confirmer votre adresse et choisir votre mot de passe.';

/** Erreur d'un appel : message du service et statut HTTP (400 champ, 403 anti-robot, 409 fermé ou plafond, 503…). */
export function failureStatus(error: unknown): number | null {
  return isObject(error) && typeof error.status === 'number' ? error.status : null;
}

/** Envoie la demande sans session (route publique, comme `GET /public/languages`) ; renvoie le message du service. */
export async function submitSignup(form: SignupForm): Promise<string> {
  const result = await requestApi<unknown>('/public/signup', undefined, { method: 'POST', body: form });
  return isObject(result) && typeof result.message === 'string' && result.message.trim() ? result.message : SIGNUP_SENT_TEXT;
}

// ---------------------------------------------------------------------------------------------------------------------
// Réglages des inscriptions : ouverture par rôle (EVO-092, contrat 1.32.0), accès immédiat (EVO-095) et téléphone
// exigé (EVO-096, contrat 1.33.0)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Réglages lus par la page d'inscription : rôles ouverts (réglage de l'administration et `SIGNUP_OPEN` du service) et
 * accès immédiat (le compte s'ouvre dès l'adresse vérifiée, sans attendre l'administration).
 */
export interface PublicSignupSettings { learner: boolean; teacher: boolean; immediateAccess: boolean }
/**
 * Réglages lus par l'administration ; `phoneRequired` : téléphone exigé de chaque compte ; `phoneAvailable` : envoi des
 * SMS configuré ; `available` : inscription publique en service (`SIGNUP_OPEN`).
 */
export interface SignupSettings extends PublicSignupSettings {
  phoneRequired: boolean; phoneAvailable: boolean; available: boolean; updatedAt: string | null;
}
export type SignupSettingsChange = Partial<Pick<SignupSettings, 'learner' | 'teacher' | 'immediateAccess' | 'phoneRequired'>>;

/** Réglages supposés quand la lecture échoue : le service refuse de toute façon un rôle fermé (409). */
const bothOpen: PublicSignupSettings = { learner: true, teacher: true, immediateAccess: true };
let publicSignup: Promise<PublicSignupSettings> | null = null;

/** GET /public/signup-settings, lu une fois par page (ou à nouveau avec `fresh`, après un refus 409). */
export function readPublicSignupSettings(fresh = false): Promise<PublicSignupSettings> {
  if (fresh || !publicSignup) {
    publicSignup = requestApi<unknown>('/public/signup-settings').then((value) => (isObject(value)
      ? { learner: value.learner !== false, teacher: value.teacher !== false, immediateAccess: value.immediateAccess !== false }
      : bothOpen), () => bothOpen);
  }
  return publicSignup;
}

/** Rôles ouverts (null pendant la lecture) ; rien n'est lu quand l'inscription publique est fermée dans l'interface. */
export function usePublicSignupSettings(): PublicSignupSettings | null {
  const [settings, setSettings] = useState<PublicSignupSettings | null>(null);
  useEffect(() => {
    if (!signupOpen) return;
    let active = true;
    void readPublicSignupSettings().then((value) => { if (active) setSettings(value); });
    return () => { active = false; };
  }, []);
  return signupOpen ? settings : { learner: false, teacher: false, immediateAccess: false };
}

/** « Créer un compte » est-il proposé ? Oui tant qu'un rôle au moins est ouvert (ou pendant la lecture). */
export function useSignupAvailable(): boolean {
  const settings = usePublicSignupSettings();
  return signupOpen && (settings === null || settings.learner || settings.teacher);
}

/** Réglage de l'administration (tout administrateur le lit ; le droit « signups.open » le change). */
export const fetchSignupSettings = (token: string) => requestApi<SignupSettings>('/admin/signup-settings', token);
export const updateSignupSettings = (token: string, change: SignupSettingsChange) =>
  requestApi<SignupSettings>('/admin/signup-settings', token, { method: 'PUT', body: change });

// ---------------------------------------------------------------------------------------------------------------------
// Connexion et inscription avec Google (EVO-097, contrat 1.33.0)
// ---------------------------------------------------------------------------------------------------------------------

/** Code d'erreur de `GET /me` pour une session reconnue (Google) qui n'a pas encore de compte LinguaKlar. */
export const SIGNUP_REQUIRED = 'SIGNUP_REQUIRED';
export const isSignupRequired = (error: unknown) => isObject(error) && error.code === SIGNUP_REQUIRED;

/** Inscription terminée par la session (POST /signup/completion) : mêmes champs que la demande publique, sans adresse ni anti-robot. */
export type SignupCompletion = Omit<SignupForm, 'email' | 'captchaToken'>;
export const completeSignup = (token: string, form: SignupCompletion) =>
  requestApi<void>('/signup/completion', token, { method: 'POST', body: form });

// ---------------------------------------------------------------------------------------------------------------------
// Accord d'analyse de l'utilisation (décision du 16/12/2026) : `PUT /me/analytics-consent` { granted } → { granted, decidedAt }
// ---------------------------------------------------------------------------------------------------------------------

export async function updateAnalyticsConsent(token: string, granted: boolean): Promise<AnalyticsConsent> {
  const result = parseAnalyticsConsent(await requestApi<unknown>('/me/analytics-consent', token, { method: 'PUT', body: { granted } }));
  return result ?? { granted, decidedAt: new Date().toISOString() };
}

/**
 * Ouvre la connexion Google (fournisseur de Supabase Auth). Le retour se fait sur la page de connexion, qui ouvre
 * l'espace dès que la session est reconnue ; un refus de Google ou de Supabase y est expliqué (voir `oauthFailure`).
 * Renvoie un message d'erreur si la redirection n'a pas pu partir.
 */
export async function signInWithGoogle(): Promise<string | null> {
  if (!supabase) return 'La connexion est indisponible dans cet environnement.';
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google', options: { redirectTo: `${window.location.origin}/connexion?retour=google` },
  });
  return error ? 'La connexion avec Google n’a pas pu démarrer. Réessayez dans un instant.' : null;
}

/**
 * Refus rapporté dans l'adresse de retour de Google ou de Supabase (`error`, `error_code`, `error_description`, dans la
 * requête ou le fragment) : message à afficher, ou null. Les inscriptions fermées côté Supabase (« Allow new users to
 * sign up ») donnent `signup_disabled`.
 */
export function oauthFailure(location: Pick<Location, 'search' | 'hash'>): string | null {
  const params = new URLSearchParams(location.search);
  const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
  const error = params.get('error') ?? hash.get('error');
  if (!error) return null;
  const code = params.get('error_code') ?? hash.get('error_code') ?? '';
  const description = params.get('error_description') ?? hash.get('error_description') ?? '';
  if (code === 'signup_disabled' || /signups? not allowed/i.test(description)) {
    return 'Ce compte Google n’est pas encore inscrit à LinguaKlar : créez votre compte avec votre adresse e-mail.';
  }
  if (error === 'access_denied') return 'La connexion avec Google a été annulée.';
  return 'La connexion avec Google n’a pas abouti. Réessayez, ou connectez-vous avec votre adresse e-mail.';
}

// ---------------------------------------------------------------------------------------------------------------------
// Téléphone vérifié par SMS (EVO-096, contrat 1.33.0)
// ---------------------------------------------------------------------------------------------------------------------

/** Demande un code pour ce numéro (forme libre : espaces, points, 00 ou + avec l'indicatif du pays). */
export const requestPhoneCode = (token: string, phone: string) =>
  requestApi<void>('/me/phone/code', token, { method: 'POST', body: { phone } });

/** Saisit le code reçu : le numéro devient celui du compte ; renvoie le profil. */
export async function verifyPhoneCode(token: string, code: string): Promise<ProfileV2> {
  return parseProfile(await requestApi('/me/phone/verification', token, { method: 'POST', body: { code: code.replace(/\s+/g, '') } }));
}

/** Numéro affiché lisiblement : « +33 6 12 34 56 78 » pour la France, groupes de trois chiffres ailleurs. */
export function formatPhone(number: string): string {
  if (/^\+33[1-9]\d{8}$/.test(number)) return `+33 ${number[3]} ${number.slice(4).replace(/(\d{2})(?=\d)/g, '$1 ')}`;
  return number.replace(/^(\+\d{1,3})(\d+)$/, (_, country: string, rest: string) => `${country} ${rest.replace(/(\d{3})(?=\d)/g, '$1 ')}`);
}

/** Retire la demande d'un compte en attente : le compte est effacé tout de suite (§7.5). */
export function withdrawSignup(token: string) {
  return requestApi('/me/signup/withdraw', token, { method: 'POST', body: {} });
}

// ---------------------------------------------------------------------------------------------------------------------
// Textes juridiques des comptes existants (§7.6, Q9)
// ---------------------------------------------------------------------------------------------------------------------

const legalPreviewKey = 'linguacap-textes-valides';

/**
 * Textes juridiques validés. En production, seul le réglage de legal-texts.ts compte. Sur un serveur de développement
 * (simulateur, pile locale), `?textes-valides` fait comme s'ils l'étaient pour l'onglet : de quoi essayer la fenêtre
 * d'acceptation ; ce chemin disparaît d'un build (`import.meta.env.DEV` y vaut false).
 */
export function legalTextsValidated(): boolean {
  if (LEGAL_TEXTS_VALIDATED) return true;
  if (!import.meta.env.DEV || typeof window === 'undefined') return false;
  try {
    if (new URLSearchParams(window.location.search).has('textes-valides')) window.sessionStorage.setItem(legalPreviewKey, '1');
    return window.sessionStorage.getItem(legalPreviewKey) === '1';
  } catch {
    return false;
  }
}


/** Accepte les versions en vigueur (`POST /me/terms` ; 400 si l'une n'est plus la courante). */
export function acceptCurrentTerms(token: string, termsVersion: string, privacyVersion: string) {
  return requestApi<{ termsPending?: boolean }>('/me/terms', token, { method: 'POST', body: { termsVersion, privacyVersion } });
}

// ---------------------------------------------------------------------------------------------------------------------
// Demandes d'inscription (administration)
// ---------------------------------------------------------------------------------------------------------------------

export type SignupStatus = 'email_pending' | 'awaiting_approval' | 'approved' | 'rejected' | 'expired' | 'withdrawn';
const signupStatuses = new Set<string>(['email_pending', 'awaiting_approval', 'approved', 'rejected', 'expired', 'withdrawn']);

export interface SignupRequest {
  id: string;
  email: string;
  displayName: string;
  /** `follower` : suiveur invité qui attend la validation de son compte (EVO-134). */
  role: SignupRole | 'follower';
  languageId: string | null;
  languages: string[];
  motivation: string;
  link: string | null;
  termsVersion: string;
  privacyVersion: string;
  acceptedAt: string | null;
  status: SignupStatus;
  /** Adresse confirmée (lien ouvert) ; `emailVerifiedAt` en donne la date quand le service la fournit. */
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  userId: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  updatedAt: string | null;
  /** Compte déjà ouvert par l'accès immédiat (EVO-095, contrat 1.33.0) : la demande reste à examiner. */
  accessOpened: boolean;
  /**
   * Origine (EVO-097) : formulaire et lien d'activation, ou première connexion avec Google ; `invitation` (EVO-134) :
   * compte ouvert par l'invitation d'un professeur, d'une école, d'un élève ou d'un testeur, qui attend sa validation.
   */
  source: 'email' | 'google' | 'invitation';
  /** Qui a invité (EVO-134, source `invitation`) ; null pour une inscription. */
  invitedBy: InvitedBy | null;
}

/** École d'une invitation (EVO-117) : la page d'activation et la page d'attente s'affichent à son image. */
export interface InvitationSchool { id: string; name: string; logoUrl: string | null; color: SchoolColor }

/** Invitation qui a ouvert le compte (`GET /me/invitation`, EVO-117) : rôle, auteur, école éventuelle, attente (EVO-134). */
export interface InvitationOrigin {
  role: string;
  inviterName: string | null;
  school: InvitationSchool | null;
  awaitingApproval: boolean;
}

/**
 * Invitation du compte connecté, au mieux : null si le compte n'a pas été ouvert par une invitation (404), si le service
 * ne la connaît pas encore ou si la réponse est mal formée (la page garde alors l'image de LinguaKlar).
 */
export async function fetchMyInvitation(token: string): Promise<InvitationOrigin | null> {
  try {
    const raw = await requestApi<unknown>('/me/invitation', token);
    if (!isObject(raw) || typeof raw.role !== 'string') return null;
    const school = isObject(raw.school) && typeof raw.school.id === 'string' && typeof raw.school.name === 'string' && raw.school.name.trim()
      ? { id: raw.school.id, name: raw.school.name, logoUrl: textOrNull(raw.school.logoUrl),
        color: isSchoolColor(raw.school.color) ? raw.school.color : 'sapin' as SchoolColor }
      : null;
    return { role: raw.role, inviterName: textOrNull(raw.inviterName), school, awaitingApproval: raw.awaitingApproval === true };
  } catch {
    return null;
  }
}

/** Qui a invité un compte en attente de validation (EVO-134), en une phrase (liste de l'administration, page d'attente). */
export function invitedByLabel(invitedBy: InvitedBy): string {
  const { name, schoolName } = invitedBy;
  switch (invitedBy.kind) {
    case 'school':
      if (!schoolName) return name ? `Invité par une école (${name})` : 'Invité par une école';
      return name ? `Invité par l’école « ${schoolName} » (${name})` : `Invité par l’école « ${schoolName} »`;
    case 'follower':
      if (!name) return 'Invité par un élève';
      return invitedBy.role === 'teacher' ? `Invité par le professeur ${name}` : `Invité par l’élève ${name}`;
    case 'tester':
      return name ? `Compte de test invité par ${name}` : 'Compte de test invité par un testeur';
    default:
      return name ? `Invité par le professeur ${name}` : 'Invité par un professeur';
  }
}

export function parseSignup(raw: unknown): SignupRequest | null {
  if (!isObject(raw) || typeof raw.id !== 'string' || typeof raw.email !== 'string') return null;
  const role: SignupRequest['role'] = raw.role === 'teacher' ? 'teacher' : raw.role === 'follower' ? 'follower' : 'learner';
  return {
    id: raw.id, email: raw.email, displayName: text(raw.displayName, raw.email), role,
    languageId: textOrNull(raw.languageId), languages: strings(raw.languages), motivation: text(raw.motivation),
    link: textOrNull(raw.link), termsVersion: text(raw.termsVersion), privacyVersion: text(raw.privacyVersion),
    acceptedAt: textOrNull(raw.acceptedAt),
    status: signupStatuses.has(text(raw.status)) ? raw.status as SignupStatus : 'awaiting_approval',
    emailVerified: raw.emailVerified === true || Boolean(textOrNull(raw.emailVerifiedAt)),
    emailVerifiedAt: textOrNull(raw.emailVerifiedAt), userId: textOrNull(raw.userId),
    decidedByName: textOrNull(raw.decidedByName) ?? (isObject(raw.decidedBy) ? textOrNull(raw.decidedBy.name) : null), decidedAt: textOrNull(raw.decidedAt), decisionNote: textOrNull(raw.decisionNote),
    createdAt: text(raw.createdAt, new Date(0).toISOString()), updatedAt: textOrNull(raw.updatedAt),
    accessOpened: raw.accessOpened === true,
    source: raw.source === 'google' ? 'google' : raw.source === 'invitation' ? 'invitation' : 'email',
    invitedBy: parseInvitedBy(raw.invitedBy),
  };
}

/** Liste servie seule (`[…]`) ou dans un objet (`{ signups: […] }`). */
function listOf<T>(raw: unknown, key: string, parse: (item: unknown) => T | null): T[] {
  const list = Array.isArray(raw) ? raw : isObject(raw) && Array.isArray(raw[key]) ? raw[key] as unknown[] : [];
  return list.map(parse).filter((item): item is T => item !== null);
}

export async function fetchSignups(token: string, status?: SignupStatus): Promise<SignupRequest[]> {
  return listOf(await requestApi(`/admin/signups${status ? `?status=${status}` : ''}`, token), 'signups', parseSignup);
}

export async function fetchSignup(token: string, id: string): Promise<SignupRequest> {
  const raw = await requestApi(`/admin/signups/${encodeURIComponent(id)}`, token);
  const signup = parseSignup(isObject(raw) && isObject(raw.signup) ? raw.signup : raw);
  if (!signup) throw new Error('La demande d’inscription ne correspond pas au contrat attendu.');
  return signup;
}

export function approveSignup(token: string, id: string, body: { teacherId?: string | null; note?: string }) {
  return requestApi(`/admin/signups/${encodeURIComponent(id)}/approve`, token, { method: 'POST', body });
}

export function rejectSignup(token: string, id: string, body: { note: string; message?: string }) {
  return requestApi(`/admin/signups/${encodeURIComponent(id)}/reject`, token, { method: 'POST', body });
}

// ---------------------------------------------------------------------------------------------------------------------
// Suppression d'un compte (EVO-049)
// ---------------------------------------------------------------------------------------------------------------------

export type DeletionStatus = 'scheduled' | 'cancelled' | 'waiting' | 'processing' | 'failed' | 'done';
const deletionStatuses = new Set<string>(['scheduled', 'cancelled', 'waiting', 'processing', 'failed', 'done']);

export interface AccountDeletion {
  id: string;
  userId: string;
  /** Nom affiché tant que le compte existe ; « Compte supprimé » une fois l'effacement fait. */
  userName: string | null;
  role: AccountRole | null;
  /**
   * `system` (EVO-102) : élève de moins de 15 ans sans suiveur accepté à l'échéance, supprimé par le traitement quotidien
   * (motif dans `reason`, jamais annulable par l'élève).
   */
  requestedBy: 'self' | 'admin' | 'system';
  requestedByName: string | null;
  reason: string;
  requestedAt: string;
  scheduledFor: string;
  status: DeletionStatus;
  /** Annulable par la personne (ou l'administration) : le service le dit ; sinon déduit de l'état. */
  cancellable: boolean;
  /** Étapes de l'exécution, par service : `done`, `pending`, `failed` (comptes rendus sans donnée personnelle). */
  steps: Record<string, string>;
  lastError: string | null;
  cancelledAt: string | null;
  completedAt: string | null;
  /** Professeur : élèves encore à confier avant l'exécution (`waiting`). */
  learnersToReassign: number | null;
}

export function parseDeletion(raw: unknown): AccountDeletion | null {
  if (!isObject(raw) || typeof raw.id !== 'string' || typeof raw.scheduledFor !== 'string') return null;
  const steps: Record<string, string> = {};
  if (isObject(raw.steps)) {
    for (const [key, value] of Object.entries(raw.steps)) {
      const state = typeof value === 'string' ? value : isObject(value) && typeof value.status === 'string' ? value.status : null;
      if (state) steps[key] = state;
    }
  }
  const requester = raw.requestedBy ?? raw.requestedByRole;
  const role = text(raw.role);
  return {
    id: raw.id, userId: text(raw.userId), userName: textOrNull(raw.userName) ?? textOrNull(raw.displayName),
    role: role === 'learner' || role === 'teacher' || role === 'admin' || role === 'staff' ? role : null,
    requestedBy: requester === 'admin' || requester === 'system' ? requester : 'self', requestedByName: textOrNull(raw.requestedByName),
    reason: text(raw.reason), requestedAt: text(raw.requestedAt, raw.scheduledFor), scheduledFor: raw.scheduledFor,
    status: deletionStatuses.has(text(raw.status)) ? raw.status as DeletionStatus : 'scheduled',
    cancellable: typeof raw.cancellable === 'boolean' ? raw.cancellable : raw.status === 'scheduled' || raw.status === 'waiting',
    steps, lastError: textOrNull(raw.lastError), cancelledAt: textOrNull(raw.cancelledAt), completedAt: textOrNull(raw.completedAt),
    learnersToReassign: count(raw.learnersToReassign) ?? count(raw.waitingLearners),
  };
}

/** Réponse d'une route de suppression : `{ deletion }`, la suppression seule ou `null`. */
export function deletionOf(raw: unknown): AccountDeletion | null {
  return isObject(raw) && 'deletion' in raw ? parseDeletion(raw.deletion) : parseDeletion(raw);
}

export async function fetchMyDeletion(token: string): Promise<AccountDeletion | null> {
  return deletionOf(await requestApi('/me/deletion', token));
}

/** Programme la suppression du compte connecté (J+14) ; `confirmEmail` doit être l'adresse du compte (400 sinon). */
export async function requestMyDeletion(token: string, confirmEmail: string): Promise<AccountDeletion | null> {
  return deletionOf(await requestApi('/me/deletion', token, { method: 'POST', body: { confirmEmail } }));
}

export function cancelMyDeletion(token: string) {
  return requestApi('/me/deletion/cancel', token, { method: 'POST', body: {} });
}

/**
 * Désactive son propre compte (EVO-071) : plus personne ne le voit, les données sont gardées ; le profil renvoyé est
 * dans l'état `deactivated` et la personne le réactive en se reconnectant.
 */
export async function deactivateMyAccount(token: string): Promise<ProfileV2> {
  return parseProfile(await requestApi('/me/deactivation', token, { method: 'POST', body: {} }));
}

/** Langue de l'interface choisie par la personne (EVO-070) : à la première connexion, puis dans ses préférences. */
export async function chooseNativeLanguage(token: string, nativeLanguage: NativeLanguage): Promise<ProfileV2> {
  return parseProfile(await requestApi('/me/native-language', token, { method: 'PUT', body: { nativeLanguage } }));
}

/** Réactive un compte désactivé par la personne elle-même (état `deactivated`) : le profil revient à `open`. */
export async function reactivateMyAccount(token: string): Promise<ProfileV2> {
  return parseProfile(await requestApi('/me/reactivation', token, { method: 'POST', body: {} }));
}

export type DeletionWhen = 'grace' | 'now';

export async function scheduleUserDeletion(token: string, userId: string, body: { when: DeletionWhen; reason: string }) {
  return deletionOf(await requestApi(`/admin/users/${encodeURIComponent(userId)}/deletion`, token, { method: 'POST', body }));
}

export function cancelUserDeletion(token: string, userId: string) {
  return requestApi(`/admin/users/${encodeURIComponent(userId)}/deletion/cancel`, token, { method: 'POST', body: {} });
}

export async function fetchDeletions(token: string, status?: DeletionStatus): Promise<AccountDeletion[]> {
  return listOf(await requestApi(`/admin/deletions${status ? `?status=${status}` : ''}`, token), 'deletions', parseDeletion);
}

/** Suppressions encore ouvertes (annulables tant que l'exécution n'a pas commencé). */
export const openDeletion = (deletion: AccountDeletion) => deletion.status === 'scheduled' || deletion.status === 'waiting' || deletion.status === 'failed';
export const cancellableDeletion = (deletion: AccountDeletion) => deletion.cancellable && (deletion.status === 'scheduled' || deletion.status === 'waiting');

// ---------------------------------------------------------------------------------------------------------------------
// Export des données (GET /me/export, Q3)
// ---------------------------------------------------------------------------------------------------------------------

/** « linguaklar-mes-donnees-2026-12-09.json » (nom proposé par le service, sinon celui-ci). */
export const exportFileName = (date = new Date()) => `linguaklar-mes-donnees-${date.toISOString().slice(0, 10)}.json`;

function fileNameOf(disposition: string | null): string | null {
  const match = disposition ? /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition) : null;
  const name = match ? decodeURIComponent(match[1]).trim() : '';
  return /^[\w.-]{1,120}\.json$/.test(name) ? name : null;
}

/**
 * Lit le document JSON de ses données (5 Mo au plus, 3 par jour) et le propose au téléchargement. Délai plus long que les
 * autres appels : le service assemble les parts de chaque service. Renvoie le nom du fichier.
 */
export async function downloadMyData(token: string): Promise<string> {
  let blob: Blob;
  let name = exportFileName();
  if (isMockMode) {
    const document = await requestApi('/me/export', token);
    blob = new Blob([JSON.stringify(document, null, 2)], { type: 'application/json' });
  } else {
    const response = await fetch(`${apiBase}/me/export`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${await currentToken(token)}` },
      credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(30_000),
    });
    if (response.status === 401) window.dispatchEvent(new Event(sessionExpiredEvent));
    if (!response.ok) {
      const details: unknown = await response.json().catch(() => null);
      const message = isObject(details) && typeof details.message === 'string' ? details.message : '';
      throw Object.assign(new Error(message || 'L’export de vos données a échoué. Réessayez dans quelques minutes.'), { status: response.status });
    }
    name = fileNameOf(response.headers.get('content-disposition')) ?? name;
    blob = await response.blob();
  }
  const url = URL.createObjectURL(blob.type ? blob : new Blob([blob], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return name;
}

// ---------------------------------------------------------------------------------------------------------------------
// Textes
// ---------------------------------------------------------------------------------------------------------------------

const longDate = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' });
const shortDate = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' });

/** « mercredi 23 décembre 2026 ». */
export const formatLongDate = (iso: string) => longDate.format(new Date(iso));
/** « 23 décembre 2026 ». */
export const formatShortDate = (iso: string) => shortDate.format(new Date(iso));

/** Jours entiers restants avant une date (0 le jour même, jamais négatif). */
export function daysUntil(iso: string, now = Date.now()) {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - now) / 86_400_000));
}

/** Jours écoulés depuis une date. */
export function daysSince(iso: string, now = Date.now()) {
  return Math.max(0, Math.floor((now - new Date(iso).getTime()) / 86_400_000));
}

/**
 * Modèle de route d'un écran, sans identifiant ni paramètre (signalement d'un écran, `screen`, §4.3) :
 * `/espace/eleves/3f2a…` → `/espace/eleves/:id`. Jamais de donnée personnelle dans ce qui est envoyé.
 */
export function screenPattern(pathname: string): string {
  const pattern = pathname.split('/').map((segment) => {
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(segment)) return ':id';
    if (/^\d+$/.test(segment)) return ':n';
    return /^[A-Za-z0-9._-]{1,60}$/.test(segment) ? segment : ':x';
  }).join('/');
  return (pattern.startsWith('/') ? pattern : `/${pattern}`).slice(0, 120);
}

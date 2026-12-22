import { useEffect, useState } from 'react';
import { createClient, type Session } from '@supabase/supabase-js';
import { apiBase, isApiMode, supabaseKey, supabaseUrl } from '../app/config';
import { forgetAvatarPhotos, rememberAvatarPhotos } from '../design/kit';
import { mockAuthAccounts, mockAuthEmail, mockPassword, resetMockAuthAccounts, saveMockAuthAccount } from './mock-auth';
import {
  deviceOffline, flushOutbox, isNetworkFailure, noteOffline, noteOnline, OfflineError, OfflineQueuedError, queueWrite, recallRead, rememberRead,
  type QueuedWrite,
} from './offline';
import { levelCodes, type CurrentProfileV2, type LevelCode, type TeacherProfile } from './v2';
import { adminRights, type AdminRank, type AdminRight } from './admin-rights';
import { accountAdPlacements, type AdPlacement } from '../features/ads/ads-config';
import { isSchoolColor, type SchoolColor } from '../design/palette';
import { parseTeachingQualification, type TeachingQualification } from './language-certificates';

/**
 * Simulateur (`npm run dev:mock`) : en développement seulement, l'API et Supabase Auth sont remplacés par un simulateur
 * en mémoire (mock-api.ts, chargé à la demande). Jamais actif dans un build : import.meta.env.DEV y vaut false.
 */
export const isMockMode = import.meta.env.DEV && isApiMode && import.meta.env.VITE_LINGUACAP_MOCK === '1';

type AuthClient = ReturnType<typeof createClient>;

function createAuthClient(): AuthClient | null {
  if (isMockMode) return createMockAuth();
  if (!isApiMode || !supabaseUrl || !supabaseKey) return null;
  try {
    return createClient(supabaseUrl, supabaseKey);
  } catch {
    return null;
  }
}

/** Rôles du simulateur, choisis par ?as=… ou d'après l'adresse saisie à la connexion. */
/** `eleve-parcours` : élève suivie avec un parcours A1 → A2 en cours (séances V4 : exercices typés, mission, lexique). */
/**
 * Vague 3 (mock-account.ts) : `inscription-attente` (Camille Martin, inscription publique d'élève en attente de validation)
 * et `suppression-programmee` (Théo Garnier, élève dont la suppression est programmée) ; EVO-134 : `invitation-attente` (Inès
 * Bernard, élève invitée par Marie Weber, compte en attente de la validation de l'administration).
 */
/**
 * EVO-058 (mock-testing.ts) : `eleve-testeur` (Awa Diallo, élève suivie par Marie Weber, marquée testeuse par
 * l'administration) et `admin-testeur` (Sarah Lemoine, administratrice testeuse) ; `admin` (Inès Morel) n'est pas testeuse.
 */
/** EVO-069 (mock-admins.ts) : `supra-admin` (Hélène Vasseur, supra administratrice, invisible des autres comptes). */
/**
 * EVO-097 (mock-account.ts) : `google-nouveau` (Zoé Bernard), session Google sans compte LinguaKlar : `GET /me` répond
 * 403 SIGNUP_REQUIRED jusqu'à `POST /signup/completion`. Choisie par les boutons Google du simulateur.
 */
/**
 * EVO-108 à EVO-111 (mock-certificates.ts) : `professeur-a-verifier` (Olivier Marchand, certificat telc B1 en attente),
 * `professeur-sans-certificat` (Élodie Faure, certificat ÖSD refusé, échéance dans 6 jours) et `professeur-expire`
 * (Bruno Lefort, échéance passée : hors de l'annuaire, plus de nouvel élève).
 */
/**
 * EVO-102 (mock-minors.ts) : `eleve-mineur` (Yanis Benali, élève de Marie Weber, moins de 15 ans, sans suiveur accepté :
 * échéance dans quatre jours, invitation d'Anne Rousseau encore ouverte).
 */
export const mockRoles = ['eleve-autonome', 'eleve-suivi', 'eleve-parcours', 'professeur', 'professeur-nouveau', 'admin', 'equipe',
  'inscription-attente', 'suppression-programmee', 'suiveur', 'suiveur-tutrice', 'eleve-testeur', 'admin-testeur', 'supra-admin',
  'google-nouveau', 'eleve-mineur', 'professeur-a-verifier', 'professeur-sans-certificat', 'professeur-expire', 'invitation-attente',
  'inscription-ouverte', 'professeur-a-valider'] as const;
const mockRoleKey = 'linguacap-mock-role';
const mockSignedOutKey = 'linguacap-mock-sortie';

function mockRoleFromEmail(email: string): (typeof mockRoles)[number] {
  const value = email.toLowerCase();
  // EVO-149 : comptes ouverts par l'accès immédiat, encore à valider (Léon Petit, élève ; Mathis Roche, professeur).
  if (value.includes('inscription-ouverte') || value.includes('leon') || value.includes('léon')) return 'inscription-ouverte';
  if (value.includes('professeur-a-valider') || value.includes('mathis')) return 'professeur-a-valider';
  if (value.includes('inscription') || value.includes('camille')) return 'inscription-attente';
  // EVO-134 : Inès Bernard, élève invitée par Marie Weber, compte en attente de validation.
  if (value.includes('invitation-attente') || value.includes('ines.bernard')) return 'invitation-attente';
  if (value.includes('suppression') || value.includes('theo')) return 'suppression-programmee';
  // Suiveurs (EVO-022) : Claire Durand suit Léa ; Anne Rousseau, tutrice, suit Hugo et Nora.
  if (value.includes('tutrice') || value.includes('anne')) return 'suiveur-tutrice';
  if (value.includes('suiveur') || value.includes('claire')) return 'suiveur';
  // Testeurs (EVO-058) : Sarah Lemoine, administratrice testeuse ; Awa Diallo, élève testeuse.
  if (value.includes('sarah') || (value.includes('testeur') && value.includes('admin'))) return 'admin-testeur';
  if (value.includes('testeur') || value.includes('awa')) return 'eleve-testeur';
  if (value.includes('supra') || value.includes('helene') || value.includes('hélène')) return 'supra-admin';
  // Mineur (EVO-102) : Yanis Benali, moins de 15 ans, sans suiveur accepté.
  if (value.includes('mineur') || value.includes('yanis')) return 'eleve-mineur';
  // Certificats (EVO-108 à EVO-111) : Olivier Marchand (certificat en attente), Élodie Faure (refusé), Bruno Lefort (échéance passée).
  if (value.includes('a-verifier') || value.includes('olivier')) return 'professeur-a-verifier';
  if (value.includes('sans-certificat') || value.includes('elodie') || value.includes('élodie')) return 'professeur-sans-certificat';
  if (value.includes('professeur-expire') || value.includes('bruno')) return 'professeur-expire';
  if (value.includes('nouveau')) return 'professeur-nouveau';
  if (value.includes('prof')) return 'professeur';
  if (value.includes('admin')) return 'admin';
  if (value.includes('equipe') || value.includes('équipe')) return 'equipe';
  if (value.includes('parcours')) return 'eleve-parcours';
  if (value.includes('suivi')) return 'eleve-suivi';
  return 'eleve-autonome';
}

const mockAuthError = (code: string, message: string, status = 400) => ({ name: 'AuthApiError', code, message, status });

/**
 * Session Supabase simulée : jeton « mock-<rôle> », lu par le simulateur pour retrouver le compte. Comptes Auth (adresses,
 * mots de passe) : mock-auth.ts, sans dépendance, pour que mock-api.ts reste constructible hors de l'application.
 * Profil (EVO-015) : `updateUser({ email })` met l'adresse en attente (`new_email`) jusqu'à la visite du lien de retour
 * simulé `/espace/profil?adresse=confirmee` (les deux confirmations à la fois ; Supabase, lui, revient sur `/espace/profil`) ; `updateUser({ password })` applique la règle du
 * projet (10 caractères, lettres et chiffres). `detached` : client sans session propre, pour vérifier le mot de passe
 * actuel (voir createReauthClient).
 */
function createMockAuth(detached = false): AuthClient {
  const listeners = new Set<(event: string, session: Session | null) => void>();
  const params = new URLSearchParams(window.location.search);
  // `?reset` repart des données initiales du simulateur : adresses et mots de passe changés compris.
  if (!detached && params.has('reset')) resetMockAuthAccounts();
  const asked = params.get('as');
  if (!detached && asked && (mockRoles as readonly string[]).includes(asked)) {
    window.sessionStorage.setItem(mockRoleKey, asked);
    window.sessionStorage.removeItem(mockSignedOutKey);
  }
  const sessionOf = (role: string | null): Session | null => (role ? {
    access_token: `mock-${role}`, refresh_token: 'simulateur', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
    token_type: 'bearer', user: { id: role, aud: 'authenticated', role: 'authenticated', email: mockAuthEmail(role),
      ...(mockAuthAccounts()[role]?.newEmail ? { new_email: mockAuthAccounts()[role]?.newEmail } : {}),
      app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
  } as Session : null);
  const signedOut = window.sessionStorage.getItem(mockSignedOutKey) === '1';
  const activeRole = () => window.sessionStorage.getItem(mockRoleKey);
  let session = detached ? null : sessionOf(signedOut ? null : activeRole() ?? 'eleve-autonome');
  const emit = (event: string) => listeners.forEach((listener) => listener(event, session));
  const role = () => (session ? session.access_token.slice(5) : null);
  /** Lien de retour visité : les deux confirmations sont faites, l'adresse change. */
  const confirmPendingEmail = () => {
    const current = role();
    const account = current ? mockAuthAccounts()[current] : undefined;
    if (!current || !account?.newEmail || new URLSearchParams(window.location.search).get('adresse') !== 'confirmee') return;
    saveMockAuthAccount(current, { ...account, email: account.newEmail, newEmail: undefined });
    session = sessionOf(current);
    emit('USER_UPDATED');
  };
  const takenEmails = (except: string) => mockRoles.filter((item) => item !== except).map(mockAuthEmail);
  const auth = {
    onAuthStateChange(listener: (event: string, current: Session | null) => void) {
      listeners.add(listener);
      setTimeout(() => listener('INITIAL_SESSION', session), 0);
      return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } };
    },
    async getSession() { return { data: { session }, error: null }; },
    async getUser() {
      confirmPendingEmail();
      return session ? { data: { user: session.user }, error: null } : { data: { user: null }, error: mockAuthError('session_not_found', 'Auth session missing!', 401) };
    },
    async refreshSession() {
      confirmPendingEmail();
      return { data: { session, user: session?.user ?? null }, error: null };
    },
    async signInWithPassword({ email, password }: { email: string; password: string }) {
      if (detached) {
        // Vérification du mot de passe actuel : seule l'adresse du compte connecté, avec son mot de passe, est acceptée.
        const current = activeRole();
        const account = current ? mockAuthAccounts()[current] : undefined;
        if (!current || email.trim().toLowerCase() !== mockAuthEmail(current) || password !== (account?.password ?? mockPassword)) {
          return { data: { session: null, user: null }, error: mockAuthError('invalid_credentials', 'Invalid login credentials') };
        }
        session = sessionOf(current);
        return { data: { session, user: session?.user ?? null }, error: null };
      }
      const chosen = mockRoleFromEmail(email);
      window.sessionStorage.setItem(mockRoleKey, chosen);
      window.sessionStorage.removeItem(mockSignedOutKey);
      session = sessionOf(chosen);
      emit('SIGNED_IN');
      return { data: { session, user: session?.user ?? null }, error: null };
    },
    async signOut(options?: { scope?: 'global' | 'local' | 'others' }) {
      if (detached || options?.scope === 'others') {
        if (detached) session = null;
        return { error: null };
      }
      window.sessionStorage.removeItem(mockRoleKey);
      window.sessionStorage.setItem(mockSignedOutKey, '1');
      session = null;
      emit('SIGNED_OUT');
      return { error: null };
    },
    /** Connexion Google simulée (EVO-097) : session `google-nouveau`, sans compte LinguaKlar tant que l'inscription n'est pas terminée. */
    async signInWithOAuth({ provider }: { provider: string }) {
      if (detached || provider !== 'google') return { data: { provider, url: null }, error: mockAuthError('provider_disabled', 'Unsupported provider') };
      window.sessionStorage.setItem(mockRoleKey, 'google-nouveau');
      window.sessionStorage.removeItem(mockSignedOutKey);
      session = sessionOf('google-nouveau');
      emit('SIGNED_IN');
      return { data: { provider, url: null }, error: null };
    },
    async resetPasswordForEmail() { return { data: {}, error: null }; },
    async reauthenticate() { return { data: { user: session?.user ?? null, session }, error: null }; },
    async updateUser(attributes: { email?: string; password?: string; nonce?: string } = {}) {
      const current = role();
      if (!current) return { data: { user: null }, error: mockAuthError('session_not_found', 'Auth session missing!', 401) };
      const account = mockAuthAccounts()[current] ?? {};
      if (typeof attributes.email === 'string') {
        const email = attributes.email.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
          return { data: { user: null }, error: mockAuthError('email_address_invalid', 'Unable to validate email address: invalid format') };
        }
        if (takenEmails(current).includes(email)) {
          return { data: { user: null }, error: mockAuthError('email_exists', 'A user with this email address has already been registered', 422) };
        }
        saveMockAuthAccount(current, { ...account, newEmail: email === mockAuthEmail(current) ? undefined : email });
      }
      if (typeof attributes.password === 'string') {
        const password = attributes.password;
        if (password.length < 10 || !/\p{L}/u.test(password) || !/\d/.test(password)) {
          return { data: { user: null }, error: mockAuthError('weak_password', 'Password should be at least 10 characters and contain letters and digits.', 422) };
        }
        if (password === (account.password ?? mockPassword)) {
          return { data: { user: null }, error: mockAuthError('same_password', 'New password should be different from the old password.', 422) };
        }
        saveMockAuthAccount(current, { ...(mockAuthAccounts()[current] ?? {}), password });
      }
      session = sessionOf(current);
      if (!detached) emit('USER_UPDATED');
      return { data: { user: session?.user ?? null }, error: null };
    },
  };
  return { auth } as unknown as AuthClient;
}

export const supabase = createAuthClient();

/**
 * Client Auth sans persistance ni rafraîchissement, pour vérifier le mot de passe actuel et le changer (page profil) sans
 * toucher à la session de l'espace : une nouvelle connexion du client principal rechargerait l'espace entier. Sa session,
 * toute récente, satisfait aussi `secure_password_change` ; la page la ferme aussitôt (signOut, portée locale).
 */
export function createReauthClient(): AuthClient | null {
  if (isMockMode) return createMockAuth(true);
  if (!isApiMode || !supabaseUrl || !supabaseKey) return null;
  try {
    return createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'linguacap-verification' },
    });
  } catch {
    return null;
  }
}

/**
 * Session gardée par Supabase sur cet appareil (EVO-067). Hors ligne, un jeton expiré ne peut pas être renouvelé :
 * Supabase annonce « aucune session » tout en la gardant (il ne l'efface que si le service la refuse). L'espace s'ouvre
 * quand même avec elle, sur les données gardées ; Supabase renouvelle le jeton au retour d'Internet.
 */
/**
 * Un compte est-il connecté sur cet appareil ? Lu sans appel réseau, pour les pages publiques (annonces des fiches,
 * EVO-090). Simulateur : vrai sauf après « Se déconnecter ».
 */
export function hasLocalSession(): boolean {
  if (isMockMode) {
    try {
      return window.sessionStorage.getItem(mockSignedOutKey) !== '1';
    } catch {
      return false;
    }
  }
  return storedSession() !== null;
}

export function storedSession(): Session | null {
  if (isMockMode || !supabase || !supabaseUrl) return null;
  try {
    const raw = window.localStorage.getItem(`sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`);
    const value: unknown = raw ? JSON.parse(raw) : null;
    if (typeof value !== 'object' || value === null) return null;
    const session = value as Partial<Session>;
    return typeof session.access_token === 'string' && typeof session.refresh_token === 'string' && typeof session.user?.id === 'string'
      ? session as Session : null;
  } catch {
    return null;
  }
}

// Les photos connues d'une session ne survivent pas à la déconnexion (un autre compte peut se connecter ensuite).
supabase?.auth.onAuthStateChange((event) => { if (event === 'SIGNED_OUT') forgetAvatarPhotos(); });

/**
 * Rôles des comptes réels. staff : membre de l'équipe (« Équipe »), sans élèves. follower : suiveur d'un ou de plusieurs
 * élèves (EVO-022, contrat 1.16.0), **jamais du personnel** : il ne lit que la synthèse de ses élèves et ses propres fils.
 */
export type AccountRole = 'learner' | 'teacher' | 'admin' | 'staff' | 'follower';
export type Permission = 'catalogue' | 'correction';

export interface Profile {
  id: string;
  displayName: string;
  role: AccountRole;
  permissions: Permission[];
  /** Incrément « Parcours » : langue étudiée (élève), professeur référent et profil du professeur. */
  languageId?: string | null;
  teacherId?: string | null;
  teacherProfile?: TeacherProfile | null;
  /**
   * Profil modifiable (EVO-015, contrat 1.14.0) : adresse vérifiée (copie d'Identités, null si inconnue), présentation
   * (vide par défaut ; unique pour un professeur, celle de sa carte), photo (identifiant et adresse publique, ou null).
   * Absents d'une passerelle antérieure : null et chaîne vide.
   */
  email?: string | null;
  bio?: string;
  photoId?: string | null;
  photoUrl?: string | null;
  /**
   * État d'accès du compte (vague 3, §2.1, contrat 1.15.0) : `open` hors restriction. Toujours rempli par `parseProfile`
   * (`{ state: 'open' }` pour une passerelle antérieure) ; absent seulement d'un profil construit à la main.
   */
  access?: AccountAccess;
  /**
   * Textes juridiques en vigueur pas encore acceptés par ce compte (§7.6, Q9) : l'espace propose de les accepter, sans
   * bloquer le compte. Absent d'une passerelle antérieure : false.
   */
  termsPending?: boolean;
  /**
   * Testeur (EVO-058, contrat 1.17.0) : espace « Tests » en plus, indépendant du rôle ; compte de test : créé par
   * l'invitation d'un testeur, masqué des vrais comptes. Absents d'une passerelle antérieure : false.
   */
  tester?: boolean;
  testAccount?: boolean;
  /**
   * Administration (EVO-069, contrat 1.21.0) : rang (super : supra administrateur, chief : chef administrateur, null sinon)
   * et droits effectifs du compte ; absents d'une passerelle antérieure (droits par défaut du rôle, voir admin-rights.ts).
   */
  adminRank?: AdminRank | null;
  rights?: AdminRight[];
  /**
   * Langue de l'interface (EVO-070, contrat 1.26.0) : français ou anglais ; null tant que la personne ne l'a pas choisie
   * (la question lui est posée à l'ouverture de l'espace). Absente d'une passerelle antérieure : français.
   */
  nativeLanguage?: NativeLanguage | null;
  /**
   * Publicités (EVO-085, contrat 1.29.0) : montrées à ce compte (jamais au supra ni au chef administrateur), et demandées
   * avec le traitement des enfants pour un élève de moins de 15 ans. Absentes d'une passerelle antérieure : aucune.
   */
  ads?: AccountAds;
  /**
   * Téléphone (EVO-096, contrat 1.33.0) : numéro vérifié, numéro en attente d'un code, vérification exigée de ce compte
   * (`required`) et envoi des SMS en service (`available`). Absent d'une passerelle antérieure : en sommeil.
   */
  phone?: AccountPhone;
  /**
   * École du compte (EVO-098, contrat 1.34.0) : rôle dans l'école (principal, professeur, élève), adhésion active ou
   * demande en attente, couleur principale choisie par l'école. null sans école ; absent d'une passerelle antérieure.
   */
  school?: AccountSchool | null;
  /**
   * Accord d'analyse de l'utilisation (décision du 16/12/2026) : facultatif, retirable à tout moment ; sans accord, le
   * compte est exclu des statistiques et indicateurs de l'administration. Absent d'une passerelle antérieure : inconnu.
   */
  analyticsConsent?: AnalyticsConsent;
  /**
   * Élève de moins de 15 ans (EVO-102, contrat 1.35.0) : échéance du suiveur accepté. Absent pour tout autre compte et
   * d'une passerelle antérieure.
   */
  minor?: MinorStatus;
  /**
   * Professeur (EVO-108 à EVO-111) : qualification pour enseigner (niveau certifié, niveaux enseignables, état et échéance
   * des 30 jours). Absente pour tout autre compte et d'une passerelle antérieure.
   */
  teaching?: TeachingQualification | null;
  /**
   * Classes actives du compte (EVO-120) : l'élève voit « Mes classes » dès sa première classe. Absent d'une passerelle
   * antérieure : 0.
   */
  classCount?: number;
  /**
   * Inscription encore à examiner d'un compte déjà ouvert par l'accès immédiat (EVO-149) : l'équipe LinguaKlar peut
   * encore la refuser, le compte est alors supprimé avec ses données. Absente sinon et d'une passerelle antérieure.
   */
  pendingValidation?: PendingValidation | null;
}

/** Inscription encore à examiner (EVO-149) : date de la demande et origine (formulaire, ou Google). Aucun délai. */
export interface PendingValidation { submittedAt: string; source: 'email' | 'google' }

/**
 * Échéance d'un élève de moins de 15 ans : sans suiveur qui a accepté le lien à cette date (`deadline`), le compte est
 * supprimé entièrement ; null dès qu'un suiveur a accepté. `daysLeft` : jours civils restants (Paris), null sans échéance.
 * L'accès n'est jamais bloqué.
 */
export interface MinorStatus { deadline: string | null; followerAccepted: boolean; daysLeft: number | null }
export function parseMinorStatus(value: unknown): MinorStatus | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const data = value as Record<string, unknown>;
  const deadline = typeof data.deadline === 'string' && data.deadline ? data.deadline : null;
  const days = typeof data.daysLeft === 'number' && Number.isFinite(data.daysLeft) ? Math.max(0, Math.round(data.daysLeft)) : null;
  return { deadline, followerAccepted: data.followerAccepted === true, daysLeft: deadline ? days : null };
}

/** Accord d'analyse : donné ou non, avec la date de la dernière décision (null : jamais décidé, donc pas d'accord). */
export interface AnalyticsConsent { granted: boolean; decidedAt: string | null }
export function parseAnalyticsConsent(value: unknown): AnalyticsConsent | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const data = value as Record<string, unknown>;
  return { granted: data.granted === true, decidedAt: typeof data.decidedAt === 'string' && data.decidedAt ? data.decidedAt : null };
}

export type SchoolRole = 'principal' | 'teacher' | 'learner';
/** École du compte ; `logoUrl` : logo choisi par le principal (montré à côté de « LinguaKlar » pour les membres actifs). */
export interface AccountSchool { id: string; name: string; role: SchoolRole; status: 'active' | 'pending'; color: SchoolColor; logoUrl: string | null }
export function parseAccountSchool(value: unknown): AccountSchool | null {
  if (typeof value !== 'object' || value === null) return null;
  const data = value as Record<string, unknown>;
  if (typeof data.id !== 'string' || typeof data.name !== 'string') return null;
  const role: SchoolRole = data.role === 'principal' || data.role === 'teacher' ? data.role : 'learner';
  return { id: data.id, name: data.name, role, status: data.status === 'pending' ? 'pending' : 'active',
    color: isSchoolColor(data.color) ? data.color : 'sapin', logoUrl: safePhotoUrl(data.logoUrl) };
}

/** Téléphone du compte connecté (EVO-096) ; seuls ce compte et l'administration lisent le numéro. */
export interface AccountPhone { number: string | null; pending: string | null; verified: boolean; required: boolean; available: boolean }
const dormantPhone: AccountPhone = { number: null, pending: null, verified: false, required: false, available: false };
export function parsePhone(value: unknown): AccountPhone {
  if (typeof value !== 'object' || value === null) return dormantPhone;
  const data = value as Record<string, unknown>;
  const text = (item: unknown) => (typeof item === 'string' && /^\+[1-9][0-9]{7,14}$/.test(item) ? item : null);
  return { number: text(data.number), pending: text(data.pending), verified: data.verified === true,
    required: data.required === true && data.available === true, available: data.available === true };
}

export type NativeLanguage = 'fr' | 'en';
/** Publicités du compte (EVO-085) : `placements`, emplacements où il voit des annonces (vide quand `shown` est faux). */
export interface AccountAds { shown: boolean; child: boolean; placements: AdPlacement[] }

/**
 * États d'accès (vague 3, §2.1) : `open` (espace complet), `pending_approval` (inscription publique vérifiée, en attente de
 * l'administration, EVO-016), `deletion_scheduled` (suppression programmée, EVO-049), `deactivated` (compte désactivé par
 * la personne, EVO-071). Liste prévue pour s'étendre : un état inconnu de cette version de l'interface est lu comme
 * restreint (`restricted`), jamais comme ouvert.
 */
export type AccessState = 'open' | 'pending_approval' | 'deletion_scheduled' | 'deactivated';

/**
 * Auteur de l'invitation d'un compte invité qui attend la validation de l'administration (EVO-134) : professeur, école,
 * élève (suiveur) ou testeur ; `text` est la phrase prête à afficher (« Invité par le professeur … »).
 */
export interface InvitedBy {
  id: string | null;
  name: string | null;
  role: string | null;
  kind: 'teacher' | 'school' | 'follower' | 'tester';
  schoolName: string | null;
  learnerName: string | null;
  text: string;
}

const invitedByKinds = new Set(['teacher', 'school', 'follower', 'tester']);

/** Lit `invitedBy` (EVO-134) : null s'il est absent ou mal formé. */
export function parseInvitedBy(value: unknown): InvitedBy | null {
  if (typeof value !== 'object' || value === null) return null;
  const data = value as Record<string, unknown>;
  if (typeof data.kind !== 'string' || !invitedByKinds.has(data.kind) || typeof data.text !== 'string') return null;
  const textOf = (item: unknown) => (typeof item === 'string' && item.trim() ? item : null);
  return {
    id: textOf(data.id), name: textOf(data.name), role: textOf(data.role), kind: data.kind as InvitedBy['kind'],
    schoolName: textOf(data.schoolName), learnerName: textOf(data.learnerName), text: data.text,
  };
}

/** Demande d'inscription en attente (`pending_approval`) ; compte invité en attente de validation (EVO-134). */
export interface AccessSignup {
  role: 'learner' | 'teacher' | 'follower';
  submittedAt: string;
  /** Compte invité (EVO-134) : qui l'a invité ; null pour une inscription publique. */
  invitedBy?: InvitedBy | null;
}

/** Suppression programmée (`deletion_scheduled`) : date d'exécution, auteur de la demande, annulation encore possible. */
export interface AccessDeletion {
  scheduledFor: string;
  requestedBy: 'self' | 'admin';
  cancellable: boolean;
}

export interface AccountAccess {
  state: AccessState | 'restricted';
  signup: AccessSignup | null;
  deletion: AccessDeletion | null;
  /** Compte désactivé par la personne (`deactivated`, contrat 1.22.0) : date de la désactivation. */
  deactivation?: { since: string } | null;
}

/** Compte restreint : l'interface n'ouvre pas l'espace (`AccessGate`) et la passerelle refuse tout hors des routes permises. */
export const isRestricted = (profile: Pick<Profile, 'access'>) => Boolean(profile.access && profile.access.state !== 'open');

/** Profil v2 (GET /me, PUT /me/language, PUT /me/teacher-profile) : les champs de l'incrément valent null s'ils manquent. */
export type ProfileV2 = Profile & Pick<CurrentProfileV2, 'languageId' | 'teacherId' | 'teacherProfile'>;

export const roleNames: Record<AccountRole, string> = {
  learner: 'Élève', teacher: 'Professeur', admin: 'Administration', staff: 'Équipe', follower: 'Suiveur',
};

/** Personnel (administration, professeurs, équipe) : jamais l'élève ni le suiveur (EVO-022, §7.8). */
export const isStaffRole = (role: AccountRole) => role === 'admin' || role === 'teacher' || role === 'staff';

const roles = new Set<string>(['learner', 'teacher', 'admin', 'staff', 'follower']);
const permissions = new Set<string>(['catalogue', 'correction']);

/** Émis quand l'API refuse une session expirée : l'espace connecté renvoie alors vers la connexion. */
export const sessionExpiredEvent = 'linguacap:session-expired';
/**
 * Émis quand la passerelle refuse une route à un compte restreint (403 `ACCOUNT_RESTRICTED`, vague 3 §2.1) : l'espace
 * relit le profil et la garde d'accès affiche la page d'état du compte.
 */
export const accessRestrictedEvent = 'linguacap:access-restricted';
/** Émis quand le rang ou les droits de l'appelant changent (transfert du rôle de supra administrateur) : l'espace relit le profil. */
export const profileChangedEvent = 'linguacap:profile-changed';

export function canEditCatalogue(profile: Profile) {
  return profile.role === 'admin' || profile.permissions.includes('catalogue');
}

/** Sujet (`sub`) d'un jeton de session Supabase, ou null s'il est illisible. */
function tokenSubject(token: string): string | null {
  const payload = token.split('.')[1];
  if (!payload) return null;
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const claims: unknown = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')));
    return typeof claims === 'object' && claims !== null && 'sub' in claims && typeof claims.sub === 'string' ? claims.sub : null;
  } catch {
    return null;
  }
}

/**
 * Jeton à envoyer : le plus récent de la session Supabase s'il appartient au même compte que celui reçu de l'écran.
 * L'espace garde un jeton stable pendant toute la session (aucun écran ne se recharge quand Supabase le renouvelle,
 * environ toutes les heures) ; chaque appel part avec le jeton valide du moment, renouvelé au besoin.
 */
export async function currentToken(token: string): Promise<string> {
  if (isMockMode || !supabase || !token) return token;
  try {
    const { data } = await supabase.auth.getSession();
    const latest = data.session?.access_token;
    if (!latest || latest === token) return token;
    const subject = tokenSubject(token);
    return subject !== null && subject === tokenSubject(latest) ? latest : token;
  } catch {
    return token;
  }
}

/**
 * Attente d'une réponse : au-delà de celle du proxy (30 s) et de la passerelle (25 s), pour lire leur message plutôt
 * qu'un délai dépassé ; une action lourde (un planning entier) n'est jamais annoncée en échec alors qu'elle aboutit.
 */
export const requestTimeoutMs = 35_000;
/** Réponses passagères (service qui redémarre, passerelle momentanément injoignable) : une lecture est retentée. */
const transientStatuses = new Set([502, 503, 504]);
/** Pauses avant chaque nouvelle tentative d'une lecture (GET), en millisecondes. */
export const readRetryDelaysMs = [700, 2000];

const pause = (milliseconds: number) => new Promise<void>((resolve) => { setTimeout(resolve, milliseconds); });

/** Échec réseau d'une lecture qui mérite une nouvelle tentative (jamais un délai dépassé ni un abandon volontaire). */
function retryableFailure(error: unknown): boolean {
  return !(error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError'));
}

/** Écriture rejouable hors ligne (EVO-067) : gardée sur l'appareil puis envoyée au retour d'Internet. */
export interface OfflineWrite {
  /** Libellé lisible de l'écriture (« Révision de carte »). */
  label: string;
  /** Seule la dernière écriture de la même adresse compte (avancement d'une activité). */
  replace?: boolean;
}

export interface RequestOptions {
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  idempotencyKey?: string;
  keepalive?: boolean;
  /** Écriture sûre à rejouer (idempotente) : hors ligne, elle part dans la file d'attente au lieu d'échouer. */
  offline?: OfflineWrite;
}

/** Écoute des écritures réussies (EVO-078 : l'espace demande alors l'envoi immédiat des notifications push). */
type WriteListener = (token: string, path: string) => void;
let writeListener: WriteListener | null = null;

/** Branche (ou retire, avec null) l'écoute des écritures réussies ; une seule à la fois. */
export function onApiWrite(listener: WriteListener | null) {
  writeListener = listener;
}

function noteWrite(token: string | undefined, path: string) {
  if (!token || !writeListener) return;
  try { writeListener(token, path); } catch { /* l'écoute ne fait jamais échouer l'écriture */ }
}

/** Compte d'un jeton (mémoire hors ligne) : son sujet, ou le jeton simulé lui-même. */
export function tokenOwner(token: string): string | null {
  return tokenSubject(token) ?? (isMockMode && token.startsWith('mock-') ? token : null);
}

/** Lectures jamais gardées sur l'appareil (exports de données, gros volumes ponctuels, parties de quiz en direct). */
const unkeptReads = /\/export(\b|\/|\?)|\/me\/data|^\/live\/games/;

/**
 * Appel de la passerelle. Hors ligne (EVO-067) : une lecture déjà faite sur cet appareil est resservie depuis sa
 * mémoire ; une écriture déclarée rejouable (`offline`) est gardée puis envoyée au retour d'Internet (erreur
 * `OFFLINE_QUEUED`, que l'écran traite comme une réussite) ; toute autre action échoue avec un message clair (`OFFLINE`).
 */
export async function requestApi<T = unknown>(path: string, token?: string, options?: RequestOptions): Promise<T> {
  const owner = token ? tokenOwner(token) : null;
  const method = options?.method ?? 'GET';
  if (owner && deviceOffline()) return offlineAnswer<T>(owner, path, options);
  try {
    const result = await sendRequest<T>(path, token, options);
    noteOnline();
    if (owner && method === 'GET' && !unkeptReads.test(path)) void rememberRead(owner, path, result);
    if (method !== 'GET') noteWrite(token, path);
    return result;
  } catch (error) {
    if (!owner || !isNetworkFailure(error)) throw error;
    noteOffline();
    // Une lecture repart de la mémoire ; une écriture n'est mise en file que si elle est rejouable sans risque.
    return offlineAnswer<T>(owner, path, options);
  }
}

async function offlineAnswer<T>(owner: string, path: string, options?: RequestOptions): Promise<T> {
  if (!options) {
    const kept = await recallRead(owner, path);
    if (kept) return rememberPeople(kept.body as T);
    throw new OfflineError('Hors ligne : cet écran n’a pas encore été ouvert sur cet appareil. Il s’affichera au retour d’Internet.');
  }
  if (!options.offline) throw new OfflineError();
  await queueWrite({
    owner, path, method: options.method, body: options.body, idempotencyKey: options.idempotencyKey,
    label: options.offline.label, replace: options.offline.replace,
  });
  throw new OfflineQueuedError(options.offline.label);
}

/** Envoie les écritures gardées hors ligne du compte de `token` (retour d'Internet, ouverture de l'espace). */
export async function syncOfflineWrites(token: string) {
  const owner = tokenOwner(token);
  if (!owner || deviceOffline()) return { sent: 0, failed: 0 };
  const result = await flushOutbox(owner, async (item: QueuedWrite) => {
    try {
      await sendRequest(item.path, token, { method: item.method, body: item.body, idempotencyKey: item.idempotencyKey });
      noteOnline();
      noteWrite(token, item.path);
    } catch (error) {
      if (isNetworkFailure(error)) noteOffline();
      throw error;
    }
  });
  return result;
}

async function sendRequest<T = unknown>(path: string, token?: string, options?: RequestOptions): Promise<T> {
  if (isMockMode) {
    const { mockRequest } = await import('./mock-api');
    try {
      return rememberPeople(await mockRequest<T>(path, token, options));
    } catch (error) {
      // Comme la passerelle : un compte devenu restreint relit son profil (garde d'accès de l'espace).
      const failure = error as { status?: unknown; code?: unknown };
      if (token && failure.status === 403 && failure.code === 'ACCOUNT_RESTRICTED') window.dispatchEvent(new Event(accessRestrictedEvent));
      throw error;
    }
  }
  // Une suppression part sans corps (sauf corps fourni) ; les autres écritures envoient toujours un objet JSON.
  const hasBody = Boolean(options) && (options?.method !== 'DELETE' || options.body !== undefined);
  const method = options?.method ?? 'GET';
  let response: Response;
  // Une lecture (GET) qui échoue un instant (réseau, 502, 503, 504) est retentée deux fois avant d'afficher une erreur ;
  // une écriture n'est jamais rejouée ici (elle a pu aboutir).
  for (let attempt = 0; ; attempt += 1) {
    const mayRetry = method === 'GET' && attempt < readRetryDelaysMs.length;
    const sent = token ? await currentToken(token) : undefined;
    try {
      response = await fetch(`${apiBase}${path}`, {
        method,
        headers: {
          Accept: 'application/json',
          ...(sent ? { Authorization: `Bearer ${sent}` } : {}),
          ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
          ...(options?.idempotencyKey ? { 'Idempotency-Key': options.idempotencyKey } : {}),
        },
        body: hasBody ? JSON.stringify(options?.body ?? {}) : undefined,
        credentials: 'same-origin',
        cache: 'no-store',
        // `keepalive` : la requête survit à la fermeture ou au rechargement de la page (sauvegardes de dernière seconde).
        keepalive: options?.keepalive ?? false,
        signal: AbortSignal.timeout(requestTimeoutMs),
      });
    } catch (error) {
      if (mayRetry && retryableFailure(error)) {
        await pause(readRetryDelaysMs[attempt]);
        continue;
      }
      throw error;
    }
    if (mayRetry && transientStatuses.has(response.status)) {
      void response.body?.cancel().catch(() => undefined);
      await pause(readRetryDelaysMs[attempt]);
      continue;
    }
    break;
  }
  const isJson = response.headers.get('content-type')?.includes('application/json');
  if (response.status === 401 && token) window.dispatchEvent(new Event(sessionExpiredEvent));
  if (!response.ok) {
    const details: unknown = isJson ? await response.json().catch(() => null) : null;
    const message = typeof details === 'object' && details !== null &&
      'message' in details && typeof details.message === 'string' ? details.message : '';
    const code = typeof details === 'object' && details !== null && 'code' in details && typeof details.code === 'string' ? details.code : undefined;
    if (response.status === 403 && code === 'ACCOUNT_RESTRICTED' && token) window.dispatchEvent(new Event(accessRestrictedEvent));
    // Le statut (et le code d'erreur) accompagnent le message : un écran peut nuancer son texte (409, 422…) sans analyser la phrase.
    throw Object.assign(new Error(message || `La passerelle API a répondu avec le statut HTTP ${response.status}.`), { status: response.status, code });
  }
  // Suppression sans contenu (204) : rien à lire.
  if (response.status === 204) return undefined as T;
  if (!isJson) {
    throw new Error('La route est accessible, mais elle ne renvoie pas le contrat JSON attendu.');
  }
  return rememberPeople(await response.json() as T);
}

/**
 * Adresse de photo acceptée pour un avatar : Storage public (https), pile locale (http://127.0.0.1) ou image en ligne du
 * simulateur ; toute autre valeur est ignorée (initiales).
 */
export function safePhotoUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 4096 && !value.startsWith('data:')) return null;
  return /^https:\/\/[^\s]+$/.test(value) || /^http:\/\/127\.0\.0\.1[^\s]*$/.test(value)
    || /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(value) ? value : null;
}

const personPhotoKey = /^([a-z][A-Za-z]*)PhotoUrl$/;
const textOf = (value: unknown) => (typeof value === 'string' && value.trim() ? value : undefined);

/**
 * Photos des personnes présentes dans une réponse, retenues pour les avatars de tout l'espace (`Avatar` du kit) : la photo
 * n'est connue que si le serveur l'a renvoyée à ce compte, donc seulement des personnes dont il voit déjà le profil.
 * Formes reconnues : `{ id, displayName|name, photoUrl }` (profils, fiches, interlocuteur d'un fil) et
 * `{ <x>Id, <x>Name, <x>PhotoUrl }` (`learnerPhotoUrl` d'un fil…). Parcours borné : un gros document coûte peu.
 */
function rememberPeople<T>(result: T): T {
  try {
    const people: { id: string; name?: string; photoUrl: string | null }[] = [];
    let budget = 20_000;
    const visit = (node: unknown, depth: number) => {
      if (node === null || typeof node !== 'object' || depth > 8 || --budget < 0) return;
      if (Array.isArray(node)) {
        for (const item of node) visit(item, depth + 1);
        return;
      }
      const record = node as Record<string, unknown>;
      for (const [key, value] of Object.entries(record)) {
        if (key === 'photoUrl') {
          if (typeof record.id === 'string') people.push({ id: record.id, name: textOf(record.displayName) ?? textOf(record.name), photoUrl: safePhotoUrl(value) });
        } else {
          const prefix = personPhotoKey.exec(key)?.[1];
          const id = prefix ? record[`${prefix}Id`] : undefined;
          if (typeof id === 'string') people.push({ id, name: textOf(record[`${prefix}Name`]), photoUrl: safePhotoUrl(value) });
        }
        if (typeof value === 'object') visit(value, depth + 1);
      }
    };
    visit(result, 0);
    if (people.length) rememberAvatarPhotos(people);
  } catch { /* une réponse inattendue ne bloque jamais l'écran */ }
  return result;
}

/**
 * Simulateur seulement : dépôt d'une photo de profil réservée sans adresse de stockage (`uploadUrl` null). Ne fait rien
 * hors du simulateur ; le module du simulateur n'entre jamais dans un build (même règle que `mockRequest`).
 */
export async function mockProfilePhotoUpload(id: string, file: Blob): Promise<void> {
  if (!isMockMode) return;
  const { mockUploadProfilePhoto } = await import('./mock-profile');
  await mockUploadProfilePhoto(id, file);
}

/** Simulateur seulement : dépôt du scan d'un certificat de langue réservé sans adresse de stockage, même règle. */
export async function mockCertificateFileUpload(id: string, file: Blob): Promise<void> {
  if (!isMockMode) return;
  const { mockUploadCertificateFile } = await import('./mock-certificates');
  await mockUploadCertificateFile(id, file);
}

/** Simulateur seulement : dépôt d'une pièce jointe de la messagerie réservée sans adresse de stockage (EVO-129). */
export async function mockMessageFileUpload(id: string, file: Blob): Promise<void> {
  if (!isMockMode) return;
  const { mockUploadMessageFile } = await import('./mock-messaging');
  await mockUploadMessageFile(id, file);
}

/** Simulateur seulement : dépôt d'une pièce d'identité réservée sans adresse de stockage (EVO-102), même règle. */
export async function mockIdentityDocumentUpload(id: string, file: Blob): Promise<void> {
  if (!isMockMode) return;
  const { mockUploadIdentityDocument } = await import('./mock-minors');
  await mockUploadIdentityDocument(id, file);
}

/**
 * Envoie un fichier directement dans Supabase Storage, au chemin réservé par Médias, avec la progression.
 * La politique de stockage n'accepte que l'auteur du dépôt, avant son expiration.
 */
export async function uploadToStorage(url: string, file: File, contentType: string, token: string,
  onProgress: (percent: number) => void, signal: AbortSignal): Promise<void> {
  const sent = await currentToken(token);
  // Annulé pendant la lecture du jeton : rien ne part.
  if (signal.aborted) throw new DOMException('Envoi annulé.', 'AbortError');
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', url);
    request.setRequestHeader('Authorization', `Bearer ${sent}`);
    if (supabaseKey) request.setRequestHeader('apikey', supabaseKey);
    request.setRequestHeader('Content-Type', contentType);
    request.setRequestHeader('x-upsert', 'false');
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    request.onload = () => {
      // Un fichier déjà reçu lors d'un essai précédent est signalé en doublon : la finalisation le contrôlera.
      if (request.status >= 200 && request.status < 300 || /Duplicate|already exists/i.test(request.responseText)) {
        onProgress(100);
        resolve();
      } else {
        reject(new Error('Le stockage a refusé le fichier. Réessayez ou recommencez le dépôt.'));
      }
    };
    request.onerror = () => reject(new Error('L’envoi a été interrompu : vérifiez la connexion puis réessayez.'));
    request.onabort = () => reject(new DOMException('Envoi annulé.', 'AbortError'));
    signal.addEventListener('abort', () => request.abort(), { once: true });
    request.send(file);
  });
}

export async function checkHealth(): Promise<'ok' | 'degraded'> {
  const result = await requestApi('/health');
  if (typeof result === 'object' && result !== null && 'status' in result &&
      (result.status === 'ok' || result.status === 'degraded')) {
    return result.status;
  }
  throw new Error('La réponse de santé ne correspond pas au contrat attendu.');
}

/** Échelle CECRL : sert seulement à valider un code déclaré par un professeur (un niveau non publié reste déclarable). */
const levelSet = new Set<string>(levelCodes);
const nullableString = (value: unknown) => (typeof value === 'string' ? value : null);
const strings = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);

function parseTeacherProfile(value: unknown): TeacherProfile | null {
  if (typeof value !== 'object' || value === null) return null;
  const data = value as Record<string, unknown>;
  const delay = data.gradingDelayHours;
  return {
    languages: strings(data.languages),
    levels: strings(data.levels).filter((code): code is LevelCode => levelSet.has(code)),
    maxLearners: typeof data.maxLearners === 'number' ? data.maxLearners : null,
    gradingDelayHours: delay === 24 || delay === 48 || delay === 72 || delay === 168 ? delay : null,
    acceptingNewStudents: typeof data.acceptingNewStudents === 'boolean' ? data.acceptingNewStudents : null,
    courseCreationMode: data.courseCreationMode === 'self' || data.courseCreationMode === 'linguacap' ? data.courseCreationMode : null,
    bio: typeof data.bio === 'string' ? data.bio : '',
    onboardedAt: nullableString(data.onboardedAt),
    // Vrai par défaut (EVO-105) : un service antérieur ne connaît pas le réglage.
    directoryListed: data.directoryListed !== false,
  };
}

const isoOrNull = (value: unknown) => (typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null);

/**
 * Lit `access` (§2.1). Absent (passerelle antérieure) : `open`. Un état inconnu devient `restricted` (prudence : l'espace
 * resterait fermé côté serveur, l'interface n'y conduit pas) ; les détails mal formés sont ignorés.
 */
export function parseAccess(value: unknown): AccountAccess {
  if (typeof value !== 'object' || value === null) return { state: 'open', signup: null, deletion: null };
  const data = value as Record<string, unknown>;
  const known = data.state === 'open' || data.state === 'pending_approval' || data.state === 'deletion_scheduled'
    || data.state === 'deactivated';
  const state: AccountAccess['state'] = known ? data.state as AccessState : data.state === undefined ? 'open' : 'restricted';
  const rawSignup = typeof data.signup === 'object' && data.signup !== null ? data.signup as Record<string, unknown> : null;
  const rawDeletion = typeof data.deletion === 'object' && data.deletion !== null ? data.deletion as Record<string, unknown> : null;
  const submittedAt = isoOrNull(rawSignup?.submittedAt);
  const scheduledFor = isoOrNull(rawDeletion?.scheduledFor);
  const since = typeof data.deactivation === 'object' && data.deactivation !== null
    ? isoOrNull((data.deactivation as Record<string, unknown>).since) : null;
  return {
    state,
    signup: rawSignup && submittedAt && (rawSignup.role === 'learner' || rawSignup.role === 'teacher' || rawSignup.role === 'follower')
      ? { role: rawSignup.role, submittedAt, invitedBy: parseInvitedBy(rawSignup.invitedBy) } : null,
    deletion: rawDeletion && scheduledFor ? {
      scheduledFor, requestedBy: rawDeletion.requestedBy === 'admin' ? 'admin' : 'self', cancellable: rawDeletion.cancellable !== false,
    } : null,
    deactivation: since ? { since } : null,
  };
}

/** Publicités du compte (EVO-085) : sans réponse claire du serveur, aucune. */
function parseAds(value: unknown): AccountAds {
  const ads = typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
  const shown = ads.shown === true;
  // Passerelle antérieure au réglage général : tous les emplacements quand le compte voit des annonces.
  const placements = Array.isArray(ads.placements)
    ? accountAdPlacements.filter((placement) => (ads.placements as unknown[]).includes(placement))
    : shown ? [...accountAdPlacements] : [];
  return { shown: shown && placements.length > 0, child: ads.child === true, placements: shown ? placements : [] };
}

function parsePendingValidation(value: unknown): PendingValidation | null {
  if (typeof value !== 'object' || value === null) return null;
  const item = value as Record<string, unknown>;
  if (typeof item.submittedAt !== 'string' || Number.isNaN(Date.parse(item.submittedAt))) return null;
  return { submittedAt: item.submittedAt, source: item.source === 'google' ? 'google' : 'email' };
}

/** Lit un profil renvoyé par Identités (GET /me, PUT /me/language, PUT /me/teacher-profile). */
export function parseProfile(result: unknown): ProfileV2 {
  if (typeof result === 'object' && result !== null && 'id' in result &&
      typeof result.id === 'string' && 'displayName' in result && typeof result.displayName === 'string' &&
      'role' in result && typeof result.role === 'string' && roles.has(result.role)) {
    const data = result as Record<string, unknown>;
    // Une passerelle antérieure à l'incrément 2 ne renvoie pas les permissions ; antérieure aux parcours, ni la langue ni le profil.
    return {
      id: result.id, displayName: result.displayName, role: result.role as AccountRole,
      permissions: strings(data.permissions).filter((item): item is Permission => permissions.has(item)),
      languageId: nullableString(data.languageId), teacherId: nullableString(data.teacherId),
      teacherProfile: parseTeacherProfile(data.teacherProfile),
      email: nullableString(data.email), bio: typeof data.bio === 'string' ? data.bio : '',
      photoId: nullableString(data.photoId), photoUrl: safePhotoUrl(data.photoUrl),
      access: parseAccess(data.access), termsPending: data.termsPending === true,
      tester: data.tester === true, testAccount: data.testAccount === true,
      adminRank: data.adminRank === 'super' || data.adminRank === 'chief' ? data.adminRank : null,
      rights: Array.isArray(data.rights) ? strings(data.rights).filter((item): item is AdminRight => adminRights.includes(item as AdminRight)) : undefined,
      nativeLanguage: data.nativeLanguage === 'fr' || data.nativeLanguage === 'en' ? data.nativeLanguage : 'nativeLanguage' in data ? null : 'fr',
      ads: parseAds(data.ads), phone: parsePhone(data.phone), school: parseAccountSchool(data.school),
      analyticsConsent: parseAnalyticsConsent(data.analyticsConsent), minor: parseMinorStatus(data.minor),
      ...(result.role === 'teacher' && 'teaching' in data ? { teaching: parseTeachingQualification(data.teaching) } : {}),
      // EVO-120 : classes actives.
      classCount: typeof data.classCount === 'number' && data.classCount > 0 ? Math.floor(data.classCount) : 0,
      // EVO-149 : inscription à accès immédiat encore à examiner.
      pendingValidation: parsePendingValidation(data.pendingValidation),
    };
  }
  throw new Error('Le profil renvoyé par Identités ne correspond pas au contrat attendu.');
}

export async function fetchProfile(token: string): Promise<ProfileV2> {
  const profile = parseProfile(await requestApi('/me', token));
  warmAvatarPhotos(profile, token);
  return profile;
}

/**
 * À l'ouverture de l'espace, lit en arrière-plan les profils que ce compte voit déjà (élèves suivis, professeur référent,
 * comptes pour l'administration) : leurs photos remplacent aussitôt les initiales dans toutes les listes, y compris celles
 * dont les réponses ne portent pas de photo (files de corrections, contrats, suivi). Une erreur est sans effet.
 */
function warmAvatarPhotos(profile: ProfileV2, token: string) {
  // Le suiveur n'a aucune liste de personnel : ses élèves portent leur photo dans ses propres réponses.
  const path = profile.role === 'learner' ? (profile.teacherId ? '/me/teacher' : null) : profile.role === 'admin' ? '/admin/users'
    : profile.role === 'follower' ? null : '/learners';
  if (path) void requestApi(path, token).catch(() => undefined);
}

/** Session Supabase en cours : chargement, puis connecté ou non. Sans Supabase (démonstration), jamais connecté. */
export function useSignedIn() {
  const [state, setState] = useState({ loading: Boolean(supabase), signedIn: false });
  useEffect(() => {
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((_event, session) => setState({ loading: false, signedIn: Boolean(session) }));
    return () => data.subscription.unsubscribe();
  }, []);
  return state;
}

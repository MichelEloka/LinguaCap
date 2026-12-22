/*
 * Simulateur · supra administrateur, chef administrateur et droits par compte (EVO-069), aux formes d'admin-rights.ts et
 * du contrat 1.21.0. Branché par mock-api.ts en tête des modules d'extension : ses gardes passent avant les autres
 * routes, qu'il complète par `next()`. Données dans `extensionState('admins')` (`?reset` les efface).
 *
 * - `GET /me` (et les profils renvoyés par `PUT /me/…`) : `adminRank`, `rights`.
 * - `GET /admin/users` : sans le supra administrateur (sauf pour lui-même), `adminRank` et `rights` sur chaque compte ;
 *   `GET /admin/users/{id}` : 404 sur le supra pour les autres.
 * - Gardes des actions (statut, rôle, permissions, rattachements, testeurs, photo, suppression), des invitations
 *   (`invite`) et des inscriptions (`signups.decide`) ; `POST /me/deletion` refusé au supra administrateur.
 * - `PUT /admin/users/{id}/rights`, `PUT /admin/users/{id}/rank`, `POST /admin/users/{id}/super-admin`.
 * - Compte simulé : `?as=supra-admin` (Hélène Vasseur, supra administratrice).
 */
import {
  adjustableRights, adminRights, actOnRefusal, defaultRights, effectiveRights, isChiefAdmin, isSuperAdmin, rightDetails,
  rightsChangeRefusal, type AdminRank, type AdminRight,
} from './admin-rights';
import {
  conflict, extensionState, fixedId, forbidden, HttpError, IDS, invalid, mockAccounts, notFound, state, userById, UUID,
  type Context, type Json, type Route, type UserRec,
} from './mock-api';

export const ADMIN_IDS = { helene: fixedId(0xd01) } as const;

interface AdminsData { ranks: Record<string, AdminRank>; overrides: Record<string, Partial<Record<AdminRight, boolean>>> }

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

function ensureAccounts() {
  const users = state().users;
  if (!users.some((user) => user.id === ADMIN_IDS.helene)) {
    users.push({ id: ADMIN_IDS.helene, displayName: 'Hélène Vasseur', email: 'helene.vasseur@exemple.fr', role: 'admin', permissions: [],
      teacherId: null, reviewerId: null, languageId: null, teacherProfile: null, status: 'active', createdAt: daysAgo(120), lastSeenAt: daysAgo(0) });
  }
  mockAccounts['supra-admin'] = ADMIN_IDS.helene;
}
ensureAccounts();

// Inès Morel (`?as=admin`) a reçu « Écrire aux utilisateurs » (EVO-144) ; Sarah Lemoine (`?as=admin-testeur`) a les
// droits par défaut d'un administrateur, sans lui.
const admins = () => extensionState<AdminsData>('admins', () => {
  ensureAccounts();
  return { ranks: { [ADMIN_IDS.helene]: 'super' }, overrides: { [IDS.morel]: { 'messages.team': true } } };
});

const rankOf = (id: string): AdminRank | null => admins().ranks[id] ?? null;
/** Rang d'un administrateur du simulateur (EVO-069), pour les publicités (EVO-085). */
export const adminRankOf = rankOf;
function holder(user: UserRec) {
  const rank = user.role === 'admin' ? rankOf(user.id) : null;
  return { id: user.id, role: user.role, status: user.status, adminRank: rank,
    rights: effectiveRights(user.role, rank, admins().overrides[user.id] ?? {}) };
}
/** Droits effectifs d'un compte actif du simulateur (EVO-069), pour le droit « Régler les publicités » (EVO-085). */
export function activeRightsOf(id: string): AdminRight[] {
  const user = state().users.find((item) => item.id === id);
  return user && user.status === 'active' ? holder(user).rights : [];
}

async function mapNext<T>(context: Context, change: (payload: T) => T | void) {
  const result = await context.next();
  const wrapped = typeof result === 'object' && result !== null && 'status' in result && 'body' in result && Object.keys(result).length === 2;
  const payload = (wrapped ? (result as { body: unknown }).body : result) as T;
  if (!payload) return result;
  const changed = change(payload) ?? payload;
  return wrapped ? { ...(result as { status: number }), body: changed } : changed;
}

/** Champs EVO-069 d'un compte de l'administration. */
function withRank(row: Json): Json {
  const user = typeof row?.id === 'string' ? userById(row.id) : undefined;
  if (!user) return row;
  const { adminRank, rights } = holder(user);
  return { ...row, adminRank, rights };
}

/** Compte visé tel que l'appelant le voit : le supra administrateur n'existe que pour lui-même. */
function target(actor: UserRec, id: string): UserRec {
  const user = userById(id);
  if (!user || (isSuperAdmin(holder(user)) && user.id !== actor.id)) throw notFound('Compte introuvable.');
  return user;
}

function requireAdmin(actor: UserRec) {
  if (actor.role !== 'admin') throw forbidden('Cette action est réservée à l’administration.');
}

function requireRight(actor: UserRec, right: AdminRight, message?: string) {
  if (!holder(actor).rights.includes(right)) {
    throw forbidden(message ?? (right === 'invite' ? 'Votre droit d’inviter a été retiré. Contactez l’administration de LinguaKlar.'
      : `Il vous faut le droit « ${rightDetails[right].title} ».`));
  }
}

/** Garde d'une action sur un compte : 409 sur le supra administrateur, 403 sans le droit. */
function checkActOn(actor: UserRec, user: UserRec, accountsRight: AdminRight, adminsRight?: AdminRight) {
  const refusal = actOnRefusal(holder(actor), holder(user), accountsRight, adminsRight);
  if (refusal) throw isSuperAdmin(holder(user)) ? conflict(refusal) : forbidden(refusal);
}

/** Garde d'une action sur un compte (droit « accounts » ou « admins »), puis la route suivante complétée du rang. */
function guarded(accountsRight: AdminRight, adminsRight?: AdminRight) {
  return (context: Context) => {
    requireAdmin(context.actor);
    checkActOn(context.actor, target(context.actor, context.params[0]), accountsRight, adminsRight);
    return mapNext<Json>(context, (detail) => (detail?.user ? { ...detail, user: withRank(detail.user as Json) } : detail));
  };
}

function detail(context: Context, id: string) {
  return context.request<Json>(`/admin/users/${id}`);
}

function setRights(context: Context) {
  const { actor, params, body } = context;
  requireAdmin(actor);
  const user = target(actor, params[0]);
  if (!Array.isArray(body?.rights)) throw invalid('rights est obligatoire (liste, éventuellement vide).');
  const caller = holder(actor);
  const current = holder(user);
  const refusal = rightsChangeRefusal(caller, current);
  if (refusal) throw refusal.startsWith('Il vous faut') || refusal.startsWith('Seul') ? forbidden(refusal) : conflict(refusal);
  const adjustable = adjustableRights(user.role);
  const wanted = new Set<AdminRight>();
  for (const right of body.rights as unknown[]) {
    if (typeof right !== 'string' || !adminRights.includes(right as AdminRight)) throw invalid(`Droit inconnu : ${String(right)}.`);
    if (!adjustable.includes(right as AdminRight)) throw invalid(`Ce compte ne peut pas recevoir le droit ${right}.`);
    wanted.add(right as AdminRight);
  }
  for (const right of adjustable) {
    if (wanted.has(right) !== current.rights.includes(right) && !caller.rights.includes(right)) {
      throw forbidden('Vous ne pouvez pas donner ou retirer un droit que vous n’avez pas vous-même.');
    }
  }
  const defaults = defaultRights(user.role, current.adminRank);
  const overrides: Partial<Record<AdminRight, boolean>> = {};
  for (const right of adjustable) if (wanted.has(right) !== defaults.includes(right)) overrides[right] = wanted.has(right);
  admins().overrides[user.id] = overrides;
  return detail(context, user.id);
}

function setRank(context: Context) {
  const { actor, params, body } = context;
  requireAdmin(actor);
  if (!isSuperAdmin(holder(actor))) throw forbidden('Seul le supra administrateur nomme ou destitue le chef administrateur.');
  const user = target(actor, params[0]);
  const rank = body?.rank;
  if (rank !== 'chief' && rank !== 'admin') throw invalid('Rang inconnu : chief ou admin.');
  if (user.id === actor.id) throw conflict('Transférez le rôle de supra administrateur pour changer de rang.');
  if (user.role !== 'admin') throw conflict('Seul un administrateur peut être nommé chef administrateur.');
  if (user.status !== 'active') throw conflict('Seul un administrateur actif, sans suppression en cours, peut être nommé.');
  const data = admins();
  if (rank === 'chief') {
    for (const [id, value] of Object.entries(data.ranks)) {
      if (value === 'chief' && id !== user.id) { delete data.ranks[id]; delete data.overrides[id]; }
    }
    data.ranks[user.id] = 'chief';
  } else {
    delete data.ranks[user.id];
  }
  delete data.overrides[user.id];
  return detail(context, user.id);
}

async function transfer(context: Context) {
  const { actor, params, body } = context;
  requireAdmin(actor);
  if (!isSuperAdmin(holder(actor))) throw forbidden('Seul le supra administrateur peut transférer son rôle.');
  const user = target(actor, params[0]);
  if (user.id === actor.id) throw conflict('Vous êtes déjà le supra administrateur.');
  if (user.role !== 'admin' || user.status !== 'active') {
    throw conflict('Le rôle se transfère à un administrateur actif, sans suppression en cours.');
  }
  const typed = typeof body?.confirmEmail === 'string' ? body.confirmEmail.trim().toLowerCase() : '';
  if (!typed || typed !== actor.email.toLowerCase()) throw invalid('Saisissez votre adresse électronique pour confirmer le transfert.');
  // Fiche lue avant le transfert : le nouveau supra devient ensuite invisible de l'appelant (comme la réponse du service).
  const before = await detail(context, user.id);
  const data = admins();
  for (const [id, value] of Object.entries(data.ranks)) if (value === 'chief') delete data.ranks[id];
  data.ranks[user.id] = 'super';
  data.ranks[actor.id] = 'chief';
  delete data.overrides[user.id];
  delete data.overrides[actor.id];
  return before?.user ? { ...before, user: withRank(before.user as Json) } : before;
}

const withProfile = (context: Context) => mapNext<Json>(context, (profile) => {
  if (typeof profile?.id !== 'string') return profile;
  const user = userById(profile.id);
  if (!user) return profile;
  const { adminRank, rights } = holder(user);
  return { ...profile, adminRank: isSuperAdmin({ role: user.role, adminRank }) || isChiefAdmin({ role: user.role, adminRank }) ? adminRank : null, rights };
});

const needs = (right: AdminRight) => (context: Context) => {
  requireRight(context.actor, right);
  return context.next();
};

export const routes: Route[] = [
  ['GET', /^\/me$/, withProfile],
  ['PUT', /^\/me\/(profile|teacher-profile|language)$/, withProfile],
  ['POST', /^\/me\/deactivation$/, (context) => {
    if (isSuperAdmin(holder(context.actor))) {
      throw new HttpError(409, 'CONFLICT', 'Le supra administrateur ne peut pas désactiver son compte : transférez d’abord ce rôle.');
    }
    return context.next();
  }],
  ['POST', /^\/me\/deletion$/, (context) => {
    if (isSuperAdmin(holder(context.actor))) {
      throw new HttpError(409, 'CONFLICT', 'Le supra administrateur ne peut pas supprimer son compte : transférez d’abord ce rôle.');
    }
    return context.next();
  }],

  ['GET', /^\/admin\/users$/, (context) => {
    requireAdmin(context.actor);
    return mapNext<Json[]>(context, (rows) => Array.isArray(rows)
      ? rows.filter((row) => row?.id === context.actor.id || rankOf(String(row?.id)) !== 'super').map(withRank) : rows);
  }],
  ['GET', new RegExp(`^/admin/users/${UUID}$`), (context) => {
    requireAdmin(context.actor);
    target(context.actor, context.params[0]);
    return mapNext<Json>(context, (value) => (value?.user ? { ...value, user: withRank(value.user as Json) } : value));
  }],
  ['PUT', new RegExp(`^/admin/users/${UUID}/status$`), guarded('accounts.disable', 'admins.disable')],
  ['PUT', new RegExp(`^/admin/users/${UUID}/role$`), (context) => {
    requireAdmin(context.actor);
    const user = target(context.actor, context.params[0]);
    // Nommer ou destituer un administrateur : droit « admins.appoint » ; le chef doit d'abord être destitué.
    const right: AdminRight = user.role === 'admin' || context.body?.role === 'admin' ? 'admins.appoint' : 'accounts.role';
    checkActOn(context.actor, user, right, right);
    if (isChiefAdmin(holder(user)) && context.body?.role !== 'admin') {
      throw conflict('Destituez d’abord le chef administrateur avant de changer son rôle.');
    }
    return mapNext<Json>(context, (value) => (value?.user ? { ...value, user: withRank(value.user as Json) } : value));
  }],
  ['PUT', new RegExp(`^/admin/users/${UUID}/(permissions|teacher|reviewer|testing)$`), guarded('accounts.edit')],
  ['DELETE', new RegExp(`^/admin/users/${UUID}/photo$`), guarded('accounts.edit')],
  ['POST', new RegExp(`^/admin/users/${UUID}/deletion(?:/cancel)?$`), (context) => {
    requireAdmin(context.actor);
    checkActOn(context.actor, target(context.actor, context.params[0]), 'accounts.delete', 'admins.delete');
    return context.next();
  }],
  ['PUT', new RegExp(`^/admin/users/${UUID}/rights$`), setRights],
  ['PUT', new RegExp(`^/admin/users/${UUID}/rank$`), setRank],
  ['POST', new RegExp(`^/admin/users/${UUID}/super-admin$`), transfer],

  // Invitations et inscriptions
  ['POST', /^\/invitations$/, needs('invite')],
  ['POST', /^\/invitations\/([^/]+)\/resend$/, needs('invite')],
  ['POST', /^\/me\/followers$/, needs('invite')],
  ['POST', new RegExp(`^/learners/${UUID}/followers$`), needs('invite')],
  ['POST', new RegExp(`^/admin/signups/${UUID}/(approve|reject)$`), needs('signups.decide')],
  ['PUT', new RegExp(`^/admin/teachers/${UUID}/directory$`), needs('accounts.edit')],
];

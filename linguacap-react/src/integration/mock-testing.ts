/*
 * Simulateur · testeurs et comptes de test (EVO-058), aux formes de testing.ts et du contrat 1.17.0. Branché par
 * mock-api.ts juste après mock-account (avant mock-reports) : ses compléments de `GET /me`, des comptes de
 * l'administration, des invitations, de l'annuaire, des indicateurs et de la cloche passent par `next()`. Données dans
 * `extensionState('testing')`, recopiées avec l'état (`?reset` les efface).
 *
 * - Drapeaux d'un compte : `tester` (espace « Tests »), `testAccount` (masqué des vrais comptes, exclu des indicateurs),
 *   `testerSince` ; servis par `GET /me` (et les profils renvoyés par `PUT /me/…`), `GET /admin/users`,
 *   `GET /admin/users/{id}` et les modifications de la fiche ; `PUT /admin/users/{id}/testing` `{ tester, testAccount }`
 *   (avis `tester_granted` au compte qui devient testeur).
 * - Invitations : `testAccount` = l'inviteur est testeur ; l'administration testeuse choisit (vrai par défaut).
 * - Espace Tests : `GET /tests/me`, `PUT /tests/results` (un « ne marche pas » ouvre un retour par mock-reports),
 *   `POST /tests/ideas`, `PUT /tests/module-reviews/{moduleId}` ; administration : `GET /tests/overview`,
 *   `GET /tests/module-reviews[?moduleId=]`, `POST /tests/module-reviews/{id}/handle`.
 * - Annuaire : `testAccount` sur chaque fiche, professeurs comptes de test cachés aux vrais comptes ; indicateurs :
 *   `testAccountsExcluded` ; cloche de l'administration : élément `tests` (retours nouveaux, avis à lire).
 * - Comptes simulés : `?as=eleve-testeur` (Awa Diallo, élève suivie par Marie Weber, testeuse), `?as=admin-testeur`
 *   (Sarah Lemoine, administratrice testeuse) ; Tom Mercier, élève autonome invité par Sarah (compte de test, testeur).
 *   `?as=admin` (Inès Morel) n'est pas testeuse. Verdicts, retours (dont un pris en compte avec une réponse et un corrigé
 *   « à retester » pas encore vu), idées et avis sur les modules d'exemple.
 */
import commonCatalog from '../features/testing/catalogue/common.json';
import learnerCatalog from '../features/testing/catalogue/learner.json';
import adminCatalog from '../features/testing/catalogue/admin.json';
import {
  extensionState, fixedId, forbidden, IDS, invalid, mockAccounts, newId, notFound, now, state, userById, UUID,
  type Context, type InvitationRec, type Json, type Route, type UserRec,
} from './mock-api';
import { createFeatureReport, featureReports, seedFeatureReport } from './mock-reports';
import type { ReportRole } from './reports';
import type { ModuleReview, MyTests, TestFeatureResults, TesterVerdict, TestOverview, TestResult, TestVerdict } from './testing';

export const TESTER_IDS = { sarah: fixedId(0xe01), tom: fixedId(0xe02) } as const;

interface Flags { tester: boolean; testAccount: boolean; testerSince: string | null }
interface ResultRec { userId: string; featureId: string; verdict: TestVerdict; updatedAt: string }
interface ReviewRec {
  id: string; userId: string; moduleId: string; moduleTitle: string; levelCode: string | null; languageId: string | null; trackVersionId: string | null;
  rating: number; opinion: string; improvements: string; createdAt: string; updatedAt: string; handledAt: string | null; handledBy: string | null;
}
/** Marque ou changement d'état d'un verdict (EVO-133) ; changedBy : le testeur, ou l'administrateur d'un « à retester ». */
interface VerdictEventRec { userId: string; featureId: string; verdict: TestVerdict; at: string; changedBy: string | null }
interface TestingData {
  flags: Record<string, Flags>; results: ResultRec[]; reviews: ReviewRec[]; invitations: Record<string, boolean>;
  /** Historique des verdicts (EVO-133), absent d'un état enregistré avant lui. */
  history?: VerdictEventRec[];
}

const FEATURE_ID = /^(learner|teacher|follower|admin|common)(\.[a-z0-9]+(-[a-z0-9]+)*){2}$/;
const MODULE_ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
const daysAgo = (days: number) => hoursAgo(days * 24);
const isUuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-fA-F-]{36}$/.test(value);
const isAdmin = (actor: UserRec) => actor.role === 'admin';
const NO_FLAGS: Flags = { tester: false, testAccount: false, testerSince: null };

// ---------------------------------------------------------------------------------------------------------------------
// Comptes et données d'exemple
// ---------------------------------------------------------------------------------------------------------------------

/** Ajoute Sarah (administratrice testeuse) et Tom (compte de test) à l'état du simulateur, et les comptes simulés. */
function ensureAccounts() {
  const users = state().users;
  const add = (user: Pick<UserRec, 'id' | 'displayName' | 'email' | 'role'> & Partial<UserRec>) => {
    if (users.some((item) => item.id === user.id)) return;
    users.push({ permissions: [], teacherId: null, reviewerId: null, languageId: null, teacherProfile: null, status: 'active', createdAt: daysAgo(40),
      lastSeenAt: hoursAgo(2), ...user });
  };
  add({ id: TESTER_IDS.sarah, displayName: 'Sarah Lemoine', email: 'sarah.lemoine@exemple.fr', role: 'admin', createdAt: daysAgo(60) });
  add({ id: TESTER_IDS.tom, displayName: 'Tom Mercier', email: 'tom.mercier@exemple.fr', role: 'learner', languageId: 'de', createdAt: daysAgo(6), lastSeenAt: hoursAgo(20) });
  mockAccounts['eleve-testeur'] = IDS.awa;
  mockAccounts['admin-testeur'] = TESTER_IDS.sarah;
}
ensureAccounts();

/** Identifiants d'un catalogue (fichiers de l'équipe produit), avec un repli quand le fichier est encore vide. */
function featureIds(file: unknown, keep: (only: unknown) => boolean = () => true): string[] {
  const features = (file as { features?: { id?: unknown; only?: unknown }[] } | null)?.features ?? [];
  return features.filter((feature) => typeof feature.id === 'string' && FEATURE_ID.test(feature.id) && keep(feature.only)).map((feature) => feature.id as string);
}
const pick = (list: string[], index: number, fallback: string) => list[index] ?? fallback;

function seed(): TestingData {
  ensureAccounts();
  const common = featureIds(commonCatalog);
  // Awa a un professeur : fonctionnalités « suivi » et communes à tous les élèves.
  const learner = featureIds(learnerCatalog, (only) => only !== 'autonome');
  const admin = featureIds(adminCatalog, (only) => only === undefined);
  const c = (index: number) => pick(common, index, `common.exemple.fonction-${index + 1}`);
  const l = (index: number) => pick(learner, index, `learner.exemple.fonction-${index + 1}`);
  const a = (index: number) => pick(admin, index, `admin.exemple.fonction-${index + 1}`);
  const data: TestingData = {
    flags: {
      [IDS.awa]: { tester: true, testAccount: false, testerSince: daysAgo(12) },
      [TESTER_IDS.sarah]: { tester: true, testAccount: false, testerSince: daysAgo(30) },
      [TESTER_IDS.tom]: { tester: true, testAccount: true, testerSince: daysAgo(6) },
    },
    results: [], reviews: [], invitations: {}, history: [],
  };
  // Chaque verdict d'exemple entre aussi dans l'historique (EVO-133) : marqué par le testeur, ou « à retester » par
  // Inès Morel, qui a corrigé.
  const result = (userId: string, featureId: string, verdict: TestVerdict, at: string) => {
    data.results.push({ userId, featureId, verdict, updatedAt: at });
    data.history?.push({ userId, featureId, verdict, at, changedBy: verdict === 'retest' ? IDS.morel : userId });
  };
  const marked = (userId: string, featureId: string, verdict: TestVerdict, at: string) =>
    data.history?.push({ userId, featureId, verdict, at, changedBy: userId });

  // Awa : deux « ça marche », un « ne marche pas » pris en compte avec une réponse, un corrigé à retester (réponse pas
  // encore vue), un « ne marche pas » nouveau, une idée.
  result(IDS.awa, c(0), 'ok', daysAgo(5));
  result(IDS.awa, c(1), 'ok', daysAgo(4));
  result(IDS.awa, l(0), 'ok', daysAgo(3));
  result(IDS.awa, l(1), 'ko', daysAgo(3));
  seedFeatureReport({ reporterId: IDS.awa, reporterRole: 'learner', category: 'bug', featureId: l(1), createdAt: daysAgo(3), status: 'in_progress',
    assigneeId: IDS.morel, reporterSeenAt: daysAgo(1),
    text: 'Le bouton ne réagit pas au premier appui sur mon téléphone : il faut toucher deux fois.',
    events: [
      { kind: 'status', status: 'in_progress', createdAt: daysAgo(2) },
      { kind: 'reply', text: 'Merci Awa ! Nous reproduisons le souci sur Android et préparons une correction.', createdAt: hoursAgo(36) },
    ] });
  marked(IDS.awa, l(2), 'ko', daysAgo(6));
  result(IDS.awa, l(2), 'retest', hoursAgo(5));
  seedFeatureReport({ reporterId: IDS.awa, reporterRole: 'learner', category: 'bug', featureId: l(2), createdAt: daysAgo(6), status: 'resolved',
    resolution: 'fixed', assigneeId: IDS.morel, reporterSeenAt: daysAgo(6),
    text: 'Le compteur affiché ne correspond pas au nombre réel après avoir terminé l’étape.',
    events: [
      { kind: 'status', status: 'in_progress', createdAt: daysAgo(5) },
      { kind: 'status', status: 'resolved', resolution: 'fixed', createdAt: hoursAgo(5),
        text: 'C’est corrigé : le compteur se met à jour dès la fin de l’étape. Pouvez-vous retester ?' },
    ] });
  result(IDS.awa, l(3), 'ko', hoursAgo(20));
  seedFeatureReport({ reporterId: IDS.awa, reporterRole: 'learner', category: 'bug', featureId: l(3), createdAt: hoursAgo(20),
    text: 'Le texte déborde de la carte sur un petit écran et la fin de la phrase est coupée.' });
  result(IDS.awa, c(2), 'ok', daysAgo(2));
  seedFeatureReport({ reporterId: IDS.awa, reporterRole: 'learner', category: 'idea', featureId: c(2), createdAt: daysAgo(2),
    text: 'Ce serait pratique de retrouver ici un lien direct vers la dernière séance commencée.' });

  // Sarah (administration) et Tom (compte de test).
  result(TESTER_IDS.sarah, a(0), 'ok', daysAgo(8));
  result(TESTER_IDS.sarah, a(1), 'ko', daysAgo(1));
  seedFeatureReport({ reporterId: TESTER_IDS.sarah, reporterRole: 'admin', category: 'bug', featureId: a(1), createdAt: daysAgo(1),
    text: 'Le filtre se réinitialise quand on revient sur la page après avoir ouvert une fiche.' });
  result(TESTER_IDS.tom, c(0), 'ok', daysAgo(5));
  result(TESTER_IDS.tom, c(3), 'ko', hoursAgo(30));
  seedFeatureReport({ reporterId: TESTER_IDS.tom, reporterRole: 'learner', category: 'bug', featureId: c(3), createdAt: hoursAgo(30),
    text: 'La page met longtemps à s’afficher et reste blanche plusieurs secondes en 4G.' });

  // Avis sur les modules : Awa (un lu par l'équipe), Tom.
  const review = (userId: string, moduleId: string, moduleTitle: string, rating: number, opinion: string, improvements: string, at: string, handled = false): ReviewRec => ({
    id: newId(), userId, moduleId, moduleTitle, levelCode: 'A1', languageId: 'de', trackVersionId: null, rating, opinion, improvements,
    createdAt: at, updatedAt: at, handledAt: handled ? hoursAgo(10) : null, handledBy: handled ? IDS.morel : null,
  });
  data.reviews.push(
    review(IDS.awa, 'a1-hallo', 'Hallo ! Se saluer et se présenter', 4, 'Des dialogues vivants et des voix agréables ; le jeu de rôle donne envie de parler.',
      'Ajouter une ou deux phrases de plus sur « du » et « Sie » avant les exercices.', daysAgo(4)),
    review(IDS.awa, 'a1-zahlen', 'Nombres, couleurs et coordonnées', 3, 'Utile mais un peu long : la dictée des prix est difficile au début.',
      'Découper la dictée en deux parties et proposer une réécoute plus lente.', daysAgo(9), true),
    review(TESTER_IDS.tom, 'a1-hallo', 'Hallo ! Se saluer et se présenter', 5, 'Très clair, on progresse vite.', '', daysAgo(2)),
  );

  // Invitation envoyée par Sarah (testeuse) : compte de test.
  const invitation: InvitationRec = {
    id: newId(), email: 'lina.martin@exemple.fr', displayName: 'Lina Martin', role: 'learner', teacherId: null, languageId: 'de', invitedBy: TESTER_IDS.sarah,
    status: 'pending', sendCount: 1, createdAt: daysAgo(1), lastSentAt: daysAgo(1), expiresAt: new Date(Date.now() + 6 * 86_400_000).toISOString(),
    acceptedAt: null, cancelledAt: null,
  };
  state().invitations.unshift(invitation);
  data.invitations[invitation.id] = true;
  return data;
}

const testing = () => extensionState<TestingData>('testing', seed);

/** Données de recette prêtes (lues par mock-reports avant ses retours). */
export function ensureTesting() { testing(); }
export const flagsOf = (userId: string | null | undefined): Flags => (userId && testing().flags[userId]) || NO_FLAGS;
export const isTester = (userId: string) => flagsOf(userId).tester;
/** Historique des verdicts (EVO-133), créé pour un état enregistré avant lui. */
const historyOf = () => (testing().history ??= []);

/**
 * « Corrigé, à retester » (mock-reports) : le verdict du testeur repasse à `retest` ; comme TestStore.retest, seulement
 * s'il existe encore et n'est pas déjà à retester, et l'historique retient l'administrateur `changedBy`.
 */
export function markRetest(userId: string, featureId: string, changedBy: string | null = null) {
  const found = testing().results.find((item) => item.userId === userId && item.featureId === featureId);
  if (!found || found.verdict === 'retest') return;
  Object.assign(found, { verdict: 'retest', updatedAt: now() });
  historyOf().push({ userId, featureId, verdict: 'retest', at: found.updatedAt, changedBy });
}

// ---------------------------------------------------------------------------------------------------------------------
// Vues
// ---------------------------------------------------------------------------------------------------------------------

const resultView = (result: ResultRec): TestResult => ({ featureId: result.featureId, verdict: result.verdict, updatedAt: result.updatedAt });
function reviewView(review: ReviewRec, staff: boolean): ModuleReview {
  const user = userById(review.userId);
  return {
    id: review.id, moduleId: review.moduleId, moduleTitle: review.moduleTitle, levelCode: review.levelCode, languageId: review.languageId,
    trackVersionId: review.trackVersionId, rating: review.rating, opinion: review.opinion, improvements: review.improvements,
    createdAt: review.createdAt, updatedAt: review.updatedAt, handledAt: review.handledAt,
    reviewer: staff ? { id: review.userId, name: user?.displayName ?? 'Compte supprimé', role: (user?.role ?? null) as ReportRole | null } : null,
  };
}

function requireTester(actor: UserRec) {
  if (!isTester(actor.id)) throw forbidden('L’espace « Tests » est réservé aux testeurs.');
}
function requireAdmin(actor: UserRec) {
  if (!isAdmin(actor)) throw forbidden('Réservé à l’administration.');
}

function myTests(actor: UserRec): MyTests {
  requireTester(actor);
  const data = testing();
  return {
    results: data.results.filter((item) => item.userId === actor.id).sort((x, y) => y.updatedAt.localeCompare(x.updatedAt)).map(resultView),
    reviews: data.reviews.filter((item) => item.userId === actor.id).sort((x, y) => y.updatedAt.localeCompare(x.updatedAt)).map((item) => reviewView(item, false)),
  };
}

function setResult(userId: string, featureId: string, verdict: TestVerdict) {
  const results = testing().results;
  const found = results.find((item) => item.userId === userId && item.featureId === featureId);
  if (found) Object.assign(found, { verdict, updatedAt: now() });
  else results.push({ userId, featureId, verdict, updatedAt: now() });
  const saved = results.find((item) => item.userId === userId && item.featureId === featureId) as ResultRec;
  historyOf().push({ userId, featureId, verdict, at: saved.updatedAt, changedBy: userId });
  return saved;
}

/** Personne servie à l'administration (forme ReportPerson) : nom, ou « Compte supprimé ». */
function personOf(id: string | null, role: ReportRole | null = null) {
  if (!id) return null;
  const user = userById(id);
  return { id, name: user?.displayName ?? 'Compte supprimé', role: (role ?? user?.role ?? null) as ReportRole | null };
}

/** GET /tests/features/{featureId}/results (EVO-133) : verdict de chaque testeur et historique, plus récents d'abord. */
function featureResults({ actor, params }: Context): TestFeatureResults {
  requireAdmin(actor);
  const featureId = decodeURIComponent(params[0]);
  if (!FEATURE_ID.test(featureId)) throw invalid('Fonctionnalité inconnue.');
  const roleOf = (userId: string) => (userById(userId)?.role ?? null) as ReportRole | null;
  const tester = (userId: string) => personOf(userId, roleOf(userId)) as TesterVerdict['tester'];
  return {
    featureId,
    results: testing().results.filter((item) => item.featureId === featureId).sort((x, y) => y.updatedAt.localeCompare(x.updatedAt))
      .map((item) => ({ tester: tester(item.userId), verdict: item.verdict, updatedAt: item.updatedAt })),
    history: historyOf().filter((item) => item.featureId === featureId).sort((x, y) => y.at.localeCompare(x.at)).slice(0, 200)
      .map((item) => ({ tester: tester(item.userId), verdict: item.verdict, at: item.at, changedBy: personOf(item.changedBy) })),
  };
}

function onlyKeys(body: Json, keys: string[]) {
  const extra = Object.keys(body).filter((key) => !keys.includes(key));
  if (extra.length) throw invalid(`Champ inconnu : ${extra.join(', ')}.`);
}

function saveResult({ actor, body }: Context) {
  requireTester(actor);
  onlyKeys(body, ['featureId', 'verdict', 'text', 'clientId']);
  if (typeof body.featureId !== 'string' || body.featureId.length > 120 || !FEATURE_ID.test(body.featureId)) throw invalid('Fonctionnalité invalide.');
  if (body.verdict !== 'ok' && body.verdict !== 'ko') throw invalid('Verdict inconnu : ok (ça marche) ou ko (ne marche pas).');
  if (!isUuid(body.clientId)) throw invalid('Identifiant d’envoi (clientId) attendu.');
  if (body.verdict === 'ok') return { result: resultView(setResult(actor.id, body.featureId, 'ok')), report: null };
  if (typeof body.text !== 'string' || !body.text.trim()) throw invalid('Décrivez ce qui ne va pas.');
  const created = createFeatureReport(actor, { category: 'bug', featureId: body.featureId, text: body.text, clientId: body.clientId });
  return { result: resultView(setResult(actor.id, body.featureId, 'ko')), report: created.body };
}

function sendIdea({ actor, body }: Context) {
  requireTester(actor);
  onlyKeys(body, ['featureId', 'text', 'clientId']);
  return createFeatureReport(actor, { category: 'idea', featureId: body.featureId, text: body.text, clientId: body.clientId });
}

function optionalText(value: unknown, max: number, what: string): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' || [...value.trim()].length > max) throw invalid(`${what} : ${max.toLocaleString('fr-FR')} caractères au plus.`);
  return value.trim();
}

function saveReview({ actor, body, params }: Context) {
  requireTester(actor);
  onlyKeys(body, ['moduleTitle', 'levelCode', 'languageId', 'trackVersionId', 'rating', 'opinion', 'improvements']);
  const moduleId = decodeURIComponent(params[0]);
  if (!MODULE_ID.test(moduleId)) throw invalid('Module invalide.');
  const moduleTitle = typeof body.moduleTitle === 'string' ? body.moduleTitle.trim() : '';
  if (!moduleTitle || [...moduleTitle].length > 160) throw invalid('Titre du module attendu (160 caractères au plus).');
  if (typeof body.rating !== 'number' || !Number.isInteger(body.rating) || body.rating < 1 || body.rating > 5) throw invalid('Note attendue : un entier de 1 à 5.');
  const levelCode = typeof body.levelCode === 'string' && /^(A0|[ABC][12])$/.test(body.levelCode) ? body.levelCode : null;
  const languageId = typeof body.languageId === 'string' && /^[a-z]{2,3}$/.test(body.languageId) ? body.languageId : null;
  const trackVersionId = isUuid(body.trackVersionId) ? body.trackVersionId : null;
  const fields = {
    moduleTitle, levelCode, languageId, trackVersionId, rating: body.rating,
    opinion: optionalText(body.opinion, 2000, 'L’avis'), improvements: optionalText(body.improvements, 2000, 'Les axes d’amélioration'),
  };
  const reviews = testing().reviews;
  const found = reviews.find((item) => item.userId === actor.id && item.moduleId === moduleId);
  const at = now();
  if (found) Object.assign(found, fields, { updatedAt: at, handledAt: null, handledBy: null });
  else reviews.push({ id: newId(), userId: actor.id, moduleId, ...fields, createdAt: at, updatedAt: at, handledAt: null, handledBy: null });
  return reviewView(reviews.find((item) => item.userId === actor.id && item.moduleId === moduleId) as ReviewRec, false);
}

function overview(actor: UserRec): TestOverview {
  requireAdmin(actor);
  const data = testing();
  const reports = featureReports();
  const open = (status: string) => status === 'new' || status === 'in_progress';
  const features = new Map<string, TestOverview['features'][number]>();
  const entry = (featureId: string) => {
    if (!features.has(featureId)) features.set(featureId, { featureId, ok: 0, ko: 0, retest: 0, feedbackOpen: 0, ideasOpen: 0, lastAt: null });
    return features.get(featureId) as TestOverview['features'][number];
  };
  const later = (a: string | null, b: string) => !a || b > a ? b : a;
  for (const result of data.results) {
    const item = entry(result.featureId);
    item[result.verdict] += 1;
    item.lastAt = later(item.lastAt, result.updatedAt);
  }
  for (const report of reports) {
    if (!report.featureId) continue;
    const item = entry(report.featureId);
    if (open(report.status)) { if (report.category === 'idea') item.ideasOpen += 1; else item.feedbackOpen += 1; }
    item.lastAt = later(item.lastAt, report.createdAt);
  }
  const testers = Object.entries(data.flags).filter(([, flags]) => flags.tester).flatMap(([testerId]) => {
    const user = userById(testerId);
    if (!user) return [];
    const mine = data.results.filter((item) => item.userId === testerId);
    const moments = [...mine.map((item) => item.updatedAt), ...reports.filter((item) => item.reporterId === testerId).map((item) => item.createdAt),
      ...data.reviews.filter((item) => item.userId === testerId).map((item) => item.updatedAt)].sort();
    return [{
      testerId, role: user.role, ok: mine.filter((item) => item.verdict === 'ok').length, ko: mine.filter((item) => item.verdict === 'ko').length,
      retest: mine.filter((item) => item.verdict === 'retest').length, ideas: reports.filter((item) => item.reporterId === testerId && item.category === 'idea').length,
      reviews: data.reviews.filter((item) => item.userId === testerId).length, lastActivityAt: moments.at(-1) ?? null,
    }];
  });
  const modules = new Map<string, ReviewRec[]>();
  for (const review of data.reviews) modules.set(review.moduleId, [...(modules.get(review.moduleId) ?? []), review]);
  return {
    features: [...features.values()],
    testers,
    modules: [...modules.entries()].map(([moduleId, list]) => ({
      moduleId, moduleTitle: list[0].moduleTitle, levelCode: list[0].levelCode, reviews: list.length,
      average: Math.round((list.reduce((sum, item) => sum + item.rating, 0) / list.length) * 10) / 10,
      unhandled: list.filter((item) => !item.handledAt).length,
    })),
    todo: todoOf(),
  };
}

function todoOf() {
  return {
    feedback: featureReports().filter((report) => report.status === 'new').length,
    reviews: testing().reviews.filter((review) => !review.handledAt).length,
  };
}

function listReviews({ actor, query }: Context) {
  requireAdmin(actor);
  const moduleId = query.get('moduleId');
  return {
    reviews: testing().reviews.filter((review) => !moduleId || review.moduleId === moduleId)
      .sort((x, y) => Number(Boolean(x.handledAt)) - Number(Boolean(y.handledAt)) || y.updatedAt.localeCompare(x.updatedAt))
      .map((review) => reviewView(review, true)),
  };
}

function handleReview({ actor, params }: Context) {
  requireAdmin(actor);
  const review = testing().reviews.find((item) => item.id === params[0]);
  if (!review) throw notFound('Avis introuvable.');
  if (!review.handledAt) Object.assign(review, { handledAt: now(), handledBy: actor.id });
  return reviewView(review, true);
}

/** Avis « Vous êtes testeur de LinguaKarl », rangé avec ceux de mock-exchanges (créés par sa première lecture). */
async function notifyTester(userId: string, request: Context['request']) {
  try {
    await request('/notifications/settings');
    const store = extensionState<{ notifications: Json[] }>('exchanges', () => { throw new Error('Échanges non initialisés.'); });
    store.notifications.push({
      id: newId(), recipientId: userId, kind: 'tester_granted', title: 'Vous êtes testeur de LinguaKarl',
      body: 'Un espace « Tests » s’ajoute à votre menu : vérifiez chaque fonctionnalité et donnez votre avis.', link: '/espace/tests',
      learnerId: null, createdAt: now(), readAt: null,
    });
  } catch (error) {
    console.info('[simulateur] avis de testeur non créé', error);
  }
}

async function setTesting({ actor, body, params, request }: Context) {
  requireAdmin(actor);
  const user = userById(params[0]);
  if (!user) throw notFound('Compte introuvable.');
  if (typeof body.tester !== 'boolean' || typeof body.testAccount !== 'boolean') throw invalid('Indiquez « tester » et « testAccount » (vrai ou faux).');
  const before = flagsOf(user.id);
  testing().flags[user.id] = { tester: body.tester, testAccount: body.testAccount, testerSince: body.tester ? before.testerSince ?? now() : null };
  if (body.tester && !before.tester) await notifyTester(user.id, request);
  return request(`/admin/users/${user.id}`);
}

// ---------------------------------------------------------------------------------------------------------------------
// Compléments des autres routes
// ---------------------------------------------------------------------------------------------------------------------

/** Réponse d'une route suivante (corps simple ou `{ status, body }`), transformée. */
async function mapNext<T>(context: Context, change: (payload: T) => T | void) {
  const result = await context.next();
  const wrapped = typeof result === 'object' && result !== null && 'status' in result && 'body' in result && Object.keys(result).length === 2;
  const payload = (wrapped ? (result as { body: unknown }).body : result) as T;
  if (!payload) return result;
  const changed = change(payload) ?? payload;
  return wrapped ? { ...(result as { status: number }), body: changed } : changed;
}

const withProfileFlags = (context: Context) => mapNext<Json>(context, (profile) => {
  if (profile.id !== context.actor.id) return;
  const flags = flagsOf(context.actor.id);
  return { ...profile, tester: flags.tester, testAccount: flags.testAccount };
});
const adminFields = (row: Json) => {
  const flags = flagsOf(typeof row.id === 'string' ? row.id : null);
  return { ...row, tester: flags.tester, testAccount: flags.testAccount, testerSince: flags.testerSince };
};
const withDetailFlags = (context: Context) => mapNext<Json>(context, (detail) => (
  detail.user && typeof detail.user === 'object' ? { ...detail, user: adminFields(detail.user as Json) } : detail
));
const invitationFields = (invitation: Json) => ({ ...invitation, testAccount: testing().invitations[String(invitation.id)] === true });

/** Invitation : compte de test quand l'inviteur est testeur ; l'administration testeuse choisit (vrai par défaut). */
async function invite(context: Context) {
  const { actor, body } = context;
  const inviter = flagsOf(actor.id);
  const testAccount = inviter.tester && (isAdmin(actor) && typeof body.testAccount === 'boolean' ? body.testAccount : true);
  return mapNext<Json>(context, (invitation) => {
    if (typeof invitation.id === 'string') testing().invitations[invitation.id] = testAccount;
    return invitationFields(invitation);
  });
}

/** Annuaire : `testAccount` sur chaque fiche ; les professeurs comptes de test restent cachés aux vrais comptes. */
const withDirectoryFlags = (context: Context) => mapNext<{ teachers?: Json[] }>(context, (list) => {
  if (!Array.isArray(list.teachers)) return;
  const seesTests = isAdmin(context.actor) || flagsOf(context.actor.id).testAccount;
  return { ...list, teachers: list.teachers.map((card) => ({ ...card, testAccount: flagsOf(String(card.id)).testAccount }))
    .filter((card) => seesTests || !card.testAccount) };
});
const withCardFlag = (context: Context) => mapNext<{ card?: Json }>(context, (view) => (
  view.card ? { ...view, card: { ...view.card, testAccount: flagsOf(String(view.card.id)).testAccount } } : view
));

const withTestsTodo = (context: Context) => mapNext<{ todo: Json[]; total: number }>(context, (summary) => {
  if (!isAdmin(context.actor) || !Array.isArray(summary.todo)) return;
  const todo = todoOf();
  const count = todo.feedback + todo.reviews;
  summary.todo = summary.todo.filter((item) => item.kind !== 'tests');
  if (count > 0) {
    summary.todo.push({ kind: 'tests', count, link: '/espace/tests?onglet=retours', detail: { feedback: todo.feedback, reviews: todo.reviews } });
    summary.total += count;
  }
});

export const routes: Route[] = [
  // Espace Tests
  ['GET', /^\/tests\/me$/, ({ actor }) => myTests(actor)],
  ['PUT', /^\/tests\/results$/, saveResult],
  ['POST', /^\/tests\/ideas$/, sendIdea],
  ['PUT', /^\/tests\/module-reviews\/([^/]+)$/, saveReview],
  ['GET', /^\/tests\/overview$/, ({ actor }) => overview(actor)],
  ['GET', /^\/tests\/features\/([^/]+)\/results$/, featureResults],
  ['GET', /^\/tests\/module-reviews$/, listReviews],
  ['POST', new RegExp(`^/tests/module-reviews/${UUID}/handle$`), handleReview],
  ['PUT', new RegExp(`^/admin/users/${UUID}/testing$`), setTesting],

  // Drapeaux du profil courant et des comptes
  ['GET', /^\/me$/, withProfileFlags],
  ['PUT', /^\/me\/(profile|teacher-profile|language)$/, withProfileFlags],
  ['GET', /^\/admin\/users$/, (context) => mapNext<Json[]>(context, (rows) => Array.isArray(rows) ? rows.map(adminFields) : rows)],
  ['GET', new RegExp(`^/admin/users/${UUID}$`), withDetailFlags],
  ['PUT', new RegExp(`^/admin/users/${UUID}/(status|role|permissions|teacher|reviewer)$`), withDetailFlags],
  ['DELETE', new RegExp(`^/admin/users/${UUID}/photo$`), withDetailFlags],

  // Invitations
  ['GET', /^\/invitations$/, (context) => mapNext<Json[]>(context, (list) => Array.isArray(list) ? list.map(invitationFields) : list)],
  ['POST', /^\/invitations$/, invite],
  ['POST', /^\/invitations\/([^/]+)\/(resend|cancel)$/, (context) => mapNext<Json>(context, invitationFields)],

  // Annuaire, indicateurs, cloche
  ['GET', /^\/teachers$/, withDirectoryFlags],
  ['GET', /^\/me\/directory-card$/, withCardFlag],
  ['GET', new RegExp(`^/admin/teachers/${UUID}/directory$`), withCardFlag],
  ['PUT', new RegExp(`^/admin/teachers/${UUID}/directory$`), withCardFlag],
  ['GET', /^\/tracking\/kpis$/, (context) => mapNext<Json>(context, (kpis) => ({
    ...kpis, testAccountsExcluded: state().users.filter((user) => flagsOf(user.id).testAccount).length,
  }))],
  ['GET', /^\/notifications\/summary$/, withTestsTodo],
];

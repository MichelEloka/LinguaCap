import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { localQuery, localSql, localSupabase } from './local.mjs';
import { answerActivity, assertAllRight, completeMission, isTyped, leaks, sendMission, submitExercise } from './smoke-answers.mjs';

const local = localSupabase();
const suffix = randomBytes(6).toString('hex');
const password = randomBytes(24).toString('hex') + 'Aa1!';
const gateway = process.env.LINGUACAP_SMOKE_GATEWAY ?? 'http://127.0.0.1:8080';
assert.ok(['localhost', '127.0.0.1'].includes(new URL(gateway).hostname), 'Utiliser la recette locale.');

async function json(url, { method = 'GET', headers = {}, body, status = 200 } = {}) {
  const result = await fetch(url, {
    method, headers: { ...headers, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(12_000),
  });
  if (result.status !== status) {
    const details = await result.json().catch(() => ({}));
    assert.equal(result.status, status, `${method} ${new URL(url).pathname} · ${details.code ?? details.error_code ?? ''} ${details.message ?? ''}`);
  }
  // Réponse sans contenu (204) : rien à lire.
  if (result.status === 204) return null;
  return result.json();
}

const api = (path, token, options = {}) => json(gateway + '/api/v1' + path, {
  ...options, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers },
});
const post = (path, token, body = {}, status = 200) => api(path, token, { method: 'POST', body, status });
const put = (path, token, body, status = 200) => api(path, token, { method: 'PUT', body, status });
const auth = (path, options = {}) => json(local.api + '/auth/v1' + path, {
  ...options, headers: { apikey: local.publishable, ...options.headers },
});

async function login(email) {
  const session = await auth('/token?grant_type=password', { method: 'POST', body: { email, password } });
  assert.ok(session.access_token);
  return session.access_token;
}

/**
 * Professeur créé en base (EVO-109) : délai de 30 jours pour ajouter son certificat de langue, comme les professeurs déjà
 * inscrits à la mise en production ; sans délai ni certificat, il ne prendrait aucun nouvel élève.
 */
const certificateDeadline = (role) => (role === 'teacher' ? "now() + interval '30 days'" : 'null');

async function createAccount(label, role, teacherId) {
  const email = `${label}-${suffix}@example.org`;
  const user = await auth('/admin/users', {
    method: 'POST', headers: {
      apikey: local.secret,
      ...(!local.secret.startsWith('sb_secret_') ? { Authorization: `Bearer ${local.secret}` } : {}),
    },
    body: { email, password, email_confirm: true },
  });
  // Langue de l'interface déjà choisie (EVO-070) : seuls les comptes invités passent par la question.
  localSql(local.container, `insert into identity.profiles(id,display_name,role,teacher_id,native_language,certificate_deadline_at)
    values ('${user.id}', 'Recette ${label}', '${role}', ${teacherId ? `'${teacherId}'` : 'null'}, 'fr', ${certificateDeadline(role)});`);
  return { id: user.id, email, token: await login(email) };
}

async function createStaff(label, role) {
  const email = `${label}-${suffix}@example.org`;
  const user = await auth('/admin/users', {
    method: 'POST', headers: {
      apikey: local.secret,
      ...(!local.secret.startsWith('sb_secret_') ? { Authorization: `Bearer ${local.secret}` } : {}),
    },
    body: { email, password, email_confirm: true },
  });
  assert.match(user.id, /^[a-f0-9-]{36}$/i);
  localSql(local.container, `insert into identity.profiles(id,display_name,role,native_language,certificate_deadline_at)
    values ('${user.id}', 'Recette ${label}', '${role}', 'fr', ${certificateDeadline(role)});`);
  return { id: user.id, email, token: await login(email) };
}

async function inbox(email) {
  const messages = await json(local.mail + '/api/v1/messages');
  return messages.messages.filter((item) => item.To.some((address) => address.Address === email));
}

/** Ouvre le dernier lien d'invitation reçu et renvoie la session obtenue à l'activation. */
async function openInvitation(email) {
  let entry;
  for (let attempt = 0; attempt < 15 && !entry; attempt++) {
    entry = (await inbox(email))[0];
    if (!entry) await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.ok(entry, 'Invitation reçue dans Mailpit');
  const mail = await json(local.mail + '/api/v1/message/' + encodeURIComponent(entry.ID));
  const link = (mail.HTML ?? '').match(/https?:[^"<>\s]+\/auth\/v1\/verify[^"<>\s]*/)?.[0]?.replaceAll('&amp;', '&');
  assert.ok(link, 'Lien d’activation Supabase présent');
  assert.equal(new URL(link).origin, local.api);
  const verified = await fetch(link, { redirect: 'manual', signal: AbortSignal.timeout(8_000) });
  assert.equal(verified.status, 303);
  const redirect = new URL(verified.headers.get('location'));
  assert.equal(redirect.origin, 'http://127.0.0.1:5186');
  assert.equal(redirect.pathname, '/activer-compte');
  const activationToken = new URLSearchParams(redirect.hash.slice(1)).get('access_token');
  assert.ok(activationToken, 'Session fournie à l’activation');
  return activationToken;
}

async function followInvitation(email) {
  const activationToken = await openInvitation(email);
  await auth('/user', { method: 'PUT', headers: { Authorization: `Bearer ${activationToken}` }, body: { password } });
  return login(email);
}

/** Demande de validation d'un compte invité (EVO-134), lue dans la file « Demandes d'inscription » de l'administration. */
async function invitedSignup(email) {
  return (await api('/admin/signups', admin.token)).signups.find((item) => item.source === 'invitation'
    && item.email === email.toLowerCase() && item.status === 'awaiting_approval');
}

/**
 * Compte invité par un professeur, une école, un élève ou un testeur (EVO-134) : après l'ouverture du lien, il attend la
 * validation de l'administration ; la recette le valide aussitôt (droit signups.decide) quand il l'attend. Renvoie la
 * session du compte ouvert ; la demande validée reste lisible dans `lastInvited` (null : compte ouvert sans attente).
 */
let lastInvited = null;
async function followInvited(email) {
  const token = await followInvitation(email);
  const me = await api('/me', token);
  lastInvited = null;
  if (me.access?.state === 'pending_approval') {
    const signup = await invitedSignup(email);
    assert.ok(signup, 'Compte invité dans les demandes de l’administration (EVO-134)');
    assert.equal(me.access.signup?.invitedBy?.kind, signup.invitedBy?.kind, 'Page d’attente et file disent le même invitant');
    await post(`/admin/signups/${signup.id}/approve`, admin.token, {});
    assert.equal((await api('/me', token)).access?.state, 'open', 'Compte invité ouvert par la validation');
    lastInvited = signup;
  }
  return token;
}

// --- Premier administrateur (DEV-012) -------------------------------------------------------------
assert.deepEqual(await api('/health'), { status: 'ok' });
await api('/me', null, { status: 401 });

const activeAdmins = Number(localQuery(local.container, "select count(*) from identity.profiles where role = 'admin' and status = 'active';"));
const bootstrapEmail = `admin-${suffix}@example.org`;
const bootstrap = spawnSync(process.execPath, [fileURLToPath(new URL('bootstrap-admin.mjs', import.meta.url)),
  '--local', '--email', bootstrapEmail, '--name', 'Administration de recette'], { encoding: 'utf8' });
let admin;
if (activeAdmins === 0) {
  assert.equal(bootstrap.status, 0, bootstrap.stderr);
  const token = await followInvitation(bootstrapEmail);
  const me = await api('/me', token);
  assert.equal(me.role, 'admin');
  admin = { id: me.id, email: bootstrapEmail, token };
} else {
  assert.notEqual(bootstrap.status, 0, 'Le premier administrateur ne peut être créé qu’une fois.');
  assert.match(bootstrap.stderr, /administrateur actif existe déjà/);
  admin = await createStaff('admin', 'admin');
}
const teacher = await createStaff('prof', 'teacher');
const otherTeacher = await createStaff('tiers', 'teacher');
// 2. Professeurs : questionnaire d'accueil (l'interface l'affiche tant que onboardedAt est nul), langues ouvertes seulement.
assert.equal((await api('/me', teacher.token)).teacherProfile?.onboardedAt ?? null, null, 'Le profil d’un nouveau professeur est à remplir');
await put('/me/teacher-profile', teacher.token, { languages: ['en'], levels: ['A1'] }, 409);
const teaching = { languages: ['de'], levels: ['A1', 'A2'], gradingDelayHours: 48, maxLearners: 12, bio: 'Professeur de recette.' };
const legacyTeaching = (await put('/me/teacher-profile', teacher.token, teaching)).teacherProfile;
assert.deepEqual([legacyTeaching.acceptingNewStudents, legacyTeaching.courseCreationMode], [null, null]);
await put('/me/teacher-profile', teacher.token, { ...teaching, acceptingNewStudents: true }, 400);
await put('/me/teacher-profile', teacher.token, { ...teaching, acceptingNewStudents: null, courseCreationMode: null }, 400);
await put('/me/teacher-profile', teacher.token, { ...teaching, acceptingNewStudents: 'false', courseCreationMode: 'self' }, 400);
await put('/me/teacher-profile', teacher.token, { ...teaching, acceptingNewStudents: false, courseCreationMode: 'autre' }, 400);
for (const [account, acceptingNewStudents, courseCreationMode] of [[teacher, true, 'self'], [otherTeacher, false, 'linguacap']]) {
  const onboarded = await put('/me/teacher-profile', account.token, { ...teaching, acceptingNewStudents, courseCreationMode });
  assert.ok(onboarded.teacherProfile.onboardedAt, 'Le questionnaire d’accueil est enregistré');
  assert.deepEqual(onboarded.teacherProfile.languages, ['de']);
  assert.deepEqual([onboarded.teacherProfile.acceptingNewStudents, onboarded.teacherProfile.courseCreationMode], [
    acceptingNewStudents, courseCreationMode,
  ]);
  const adminProfile = (await api(`/admin/users/${account.id}`, admin.token)).teacherProfile;
  assert.deepEqual(adminProfile, onboarded.teacherProfile, 'La fiche admin contient toutes les réponses du professeur');
  const reread = (await put('/me/teacher-profile', account.token, teaching)).teacherProfile;
  assert.deepEqual(reread, onboarded.teacherProfile, 'Une ancienne soumission préserve les deux réponses explicites');
}
await api(`/admin/users/${teacher.id}`, otherTeacher.token, { status: 403 });
assert.equal((await api('/me', admin.token)).role, 'admin');
const levels = await api('/levels', admin.token);
assert.ok(levels.some((level) => level.code === 'B1'));

// --- Parcours du pilote -------------------------------------------------------------------------------
const email = `eleve-${suffix}@example.org`;
const invite = await post('/invitations', teacher.token, { email, displayName: 'Élève de recette', role: 'learner' }, 201);
assert.equal(invite.teacherId, teacher.id);
assert.equal(invite.status, 'pending');
const learnerToken = await followInvitation(email);
// EVO-134 · comptes invités validés par l'administration (a : élève invité par un professeur). Le lien ouvert, le compte
// attend la validation : page d'état « pending_approval » qui dit qui a invité, aucune route de l'espace, invitation
// « awaiting_approval » chez le professeur, élève absent de sa liste, demande dans la file de l'administration (cloche) ;
// un professeur ne décide pas ; validation : compte ouvert, rattaché au professeur, professeur et élève prévenus.
{
  const waiting = await api('/me', learnerToken);
  assert.equal(waiting.access?.state, 'pending_approval', 'Élève invité par un professeur : en attente de validation');
  assert.deepEqual([waiting.access?.signup?.invitedBy?.kind, waiting.access?.signup?.invitedBy?.id], ['teacher', teacher.id],
    'La page d’attente dit qui a invité');
  assert.equal(waiting.teacherId ?? null, null, 'Rattachement au professeur en attente');
  assert.equal((await api('/learners', learnerToken, { status: 403 })).code, 'ACCOUNT_RESTRICTED', 'Aucune donnée de l’espace');
  assert.equal((await api('/invitations', teacher.token)).find((item) => item.id === invite.id)?.status, 'awaiting_approval');
  assert.ok(!(await api('/learners', teacher.token)).some((item) => item.id === waiting.id), 'Élève pas encore dans la liste');
  const review = await invitedSignup(email);
  assert.ok(review, 'Compte invité dans les demandes d’inscription');
  assert.deepEqual([review.role, review.invitedBy?.kind, review.invitedBy?.name, review.emailVerified],
    ['learner', 'teacher', 'Recette prof', true], 'Qui a invité qui');
  assert.ok(((await api('/notifications/summary', admin.token)).todo.find((item) => item.kind === 'signups')?.count ?? 0) >= 1,
    '« À traiter » de l’administration');
  await post(`/admin/signups/${review.id}/approve`, teacher.token, {}, 403);
  await post(`/admin/signups/${review.id}/approve`, admin.token, { teacherId: otherTeacher.id }, 400);
  await post(`/admin/signups/${review.id}/approve`, admin.token, { note: 'Recette EVO-134.' });
  const opened = await api('/me', learnerToken);
  assert.deepEqual([opened.access?.state, opened.teacherId], ['open', teacher.id], 'Validé : compte ouvert, rattaché au professeur');
  assert.equal((await api('/invitations', teacher.token)).find((item) => item.id === invite.id)?.status, 'accepted');
  await post(`/admin/signups/${review.id}/approve`, admin.token, {}, 409);
  assert.equal(localQuery(local.container, `select count(*) from identity.outbox_events
    where type = 'identity.invited_account_approved' and data->>'userId' = '${opened.id}';`), '1', 'Décision émise pour Suivi');
  // Refus : compte effacé aussitôt, invitation retirée de la liste du professeur, décision émise pour son avis.
  const refusedEmail = `eleve-refuse-${suffix}@example.org`;
  const refusedInvite = await post('/invitations', teacher.token, { email: refusedEmail, displayName: 'Élève refusé', role: 'learner' }, 201);
  // Le compte invité naît à sa première ouverture de l'appli (comme pour l'élève validé ci-dessus) : /me d'abord.
  await api('/me', await followInvitation(refusedEmail));
  const refusedReview = await invitedSignup(refusedEmail);
  assert.ok(refusedReview, 'Second compte invité dans les demandes');
  await post(`/admin/signups/${refusedReview.id}/reject`, admin.token, {}, 400);
  assert.equal((await post(`/admin/signups/${refusedReview.id}/reject`, admin.token,
    { note: 'Recette : adresse inconnue du professeur.' })).status, 'rejected');
  assert.ok(!(await api('/invitations', teacher.token)).some((item) => item.id === refusedInvite.id), 'Invitation retirée au refus');
  assert.equal(localQuery(local.container, `select count(*) from identity.outbox_events
    where type = 'identity.invited_account_rejected' and subject_id = '${refusedReview.id}';`), '1');
  console.log('Recette EVO-134 (a) réussie · élève invité par un professeur en attente, validé par l’administration ; refus '
    + '(compte effacé, invitation retirée).');
}
const learner = await api('/me', learnerToken);
assert.equal(learner.role, 'learner');
assert.deepEqual(learner.permissions, []);
assert.match(learner.id, /^[a-f0-9-]{36}$/i);
await api('/learners/' + learner.id, otherTeacher.token, { status: 403 });
// Langue de l'interface (EVO-070) : un compte invité ne l'a pas encore choisie ; français ou anglais, à tout moment.
assert.equal(learner.nativeLanguage, null, 'Nouveau compte : la question de langue sera posée');
assert.equal((await put('/me/native-language', learnerToken, { nativeLanguage: 'en' })).nativeLanguage, 'en');
await put('/me/native-language', learnerToken, { nativeLanguage: 'de' }, 400);
assert.equal((await put('/me/native-language', learnerToken, { nativeLanguage: 'fr' })).nativeLanguage, 'fr');
assert.equal((await api('/me', learnerToken)).nativeLanguage, 'fr');

// Publicités (EVO-085) : activées par défaut ; réglées avec le droit « ads.manage » (supra et chef administrateur
// d'office, donné à un administrateur par l'un d'eux), jamais montrées au supra ni au chef. La recette nomme un chef
// administrateur (un seul possible : l'éventuel chef d'une recette précédente cède).
const adPlacements = ['accueil', 'bibliotheque', 'module', 'examens', 'cartes'];
assert.deepEqual((await api('/me', learnerToken)).ads, { shown: true, child: false, placements: adPlacements });
assert.equal((await api(`/admin/users/${learner.id}`, admin.token)).user.adsEnabled, true);
await put(`/admin/users/${learner.id}/ads`, admin.token, { enabled: false }, 403);
await api('/admin/ads', admin.token, { status: 403 });
await put('/admin/ads', admin.token, { enabled: false }, 403);
const chief = await createStaff('chef', 'admin');
localSql(local.container, `update identity.profiles set admin_rank = null where admin_rank = 'chief';
  update identity.profiles set admin_rank = 'chief' where id = '${chief.id}';`);
assert.deepEqual((await api('/me', chief.token)).ads, { shown: false, child: false, placements: [] });
await put(`/admin/users/${learner.id}/ads`, chief.token, {}, 400);
await put(`/admin/users/${chief.id}/ads`, chief.token, { enabled: true }, 409);
assert.equal((await put(`/admin/users/${learner.id}/ads`, chief.token, { enabled: false })).user.adsEnabled, false);
assert.equal((await api('/me', learnerToken)).ads.shown, false);
assert.equal((await put(`/admin/users/${learner.id}/ads`, chief.token, { enabled: true })).user.adsEnabled, true);
assert.equal((await api('/me', learnerToken)).ads.shown, true);
// Réglage général : un emplacement coupé, puis toute la plateforme ; l'état des emplacements est gardé.
// Le réglage général compte aussi « fiches » (fiches publiques, EVO-090), jamais servi à un compte.
const allOn = Object.fromEntries([...adPlacements, 'fiches'].map((placement) => [placement, true]));
assert.deepEqual(await api('/public/ads'), { placements: ['fiches'] });
assert.deepEqual(await api('/admin/ads', chief.token), { enabled: true, placements: allOn, updatedAt: null });
await put('/admin/ads', chief.token, {}, 400);
await put('/admin/ads', chief.token, { placements: { vitrine: false } }, 400);
const withoutCards = await put('/admin/ads', chief.token, { placements: { cartes: false } });
assert.deepEqual(withoutCards.placements, { ...allOn, cartes: false });
assert.ok(withoutCards.updatedAt);
assert.deepEqual((await api('/me', learnerToken)).ads.placements, adPlacements.filter((placement) => placement !== 'cartes'));
assert.equal((await put('/admin/ads', chief.token, { enabled: false })).placements.cartes, false);
assert.deepEqual((await api('/me', learnerToken)).ads, { shown: false, child: false, placements: [] });
assert.deepEqual(await api('/public/ads'), { placements: [] });
// Le chef donne le droit à l'administrateur de la recette, qui règle alors les publicités ; puis le lui retire.
const adminDefaults = ['invite', 'invite.revoke', 'accounts.edit', 'accounts.role', 'accounts.disable', 'accounts.delete', 'signups.decide'];
await put(`/admin/users/${admin.id}/rights`, chief.token, { rights: [...adminDefaults, 'ads.manage'] });
assert.ok((await api('/me', admin.token)).rights.includes('ads.manage'));
assert.deepEqual((await put('/admin/ads', admin.token, { enabled: true, placements: { cartes: true } })).placements, allOn);
assert.deepEqual((await api('/me', learnerToken)).ads.placements, adPlacements);
assert.equal((await put(`/admin/users/${learner.id}/ads`, admin.token, { enabled: true })).user.adsEnabled, true);
await put(`/admin/users/${admin.id}/rights`, chief.token, { rights: adminDefaults });
await api('/admin/ads', admin.token, { status: 403 });
localSql(local.container, `update identity.profiles set admin_rank = null where id = '${chief.id}';`);

const lesson = await api('/lessons/commander-au-cafe', learnerToken);
assert.equal(lesson.level, 'A1');
assert.equal(lesson.transcript, null, 'La transcription passe par la séance, qui applique sa visibilité');
assert.ok(lesson.questions.every((question) => question.options.every((option) => !('correct' in option))));
await api('/internal/lessons/commander-au-cafe/answer-key', learnerToken, { status: 404 });
for (const assetId of lesson.mediaIds) {
  await api('/media/' + assetId, learnerToken, { status: 403 });
}

const goal = {
  level: 'A1', pace: 'intensive', startDate: '2026-11-20', targetDate: '2026-12-20',
  studyDays: [1, 2, 3, 4, 5, 6, 7], sessionsPerDay: 2, minutesPerSession: 25,
};
await put('/learning/goal', learnerToken, goal);
const storedGoal = await api('/learning/goal', learnerToken);
assert.equal(storedGoal.sessionsPerDay, 2);
assert.equal(storedGoal.studyDays.length, 7);
const submission = {
  method: 'POST', headers: { 'Idempotency-Key': randomUUID() },
  body: { lessonId: lesson.id, answers: { 'cafe-question': 'cafe' } },
};
const grade = await api('/assessments/quiz', learnerToken, submission);
assert.equal(grade.correct, 1);
assert.equal((await api('/assessments/quiz', learnerToken, submission)).id, grade.id);
assert.equal((await api('/assessments/results', learnerToken)).filter((item) => item.id === grade.id).length, 1);
const overview = await api('/tracking/overview', teacher.token);
assert.ok(overview.learners.some((entry) => entry.learnerId === learner.id && entry.progress.completedCount === 1));
await api('/assessments/results?learnerId=' + learner.id, otherTeacher.token, { status: 403 });
assert.ok(!(await api('/tracking/overview', otherTeacher.token)).learners.length);

const message = await post('/tracking/messages', teacher.token, { learnerId: learner.id, text: 'Bravo pour cette première séance !' });
assert.ok((await api('/tracking/messages', learnerToken)).some((item) => item.id === message.id));
await api('/tracking/messages?learnerId=' + learner.id, otherTeacher.token, { status: 403 });
console.log('Recette du pilote réussie · invitation, Auth, cours SQL, médias privés, objectif, résultat, droits professeur et encouragement.');

// --- Invitations : liste, réémission sans doublon, annulation, expiration (DEV-018 à DEV-021, DEV-024) --
const teacherInvitations = await api('/invitations', teacher.token);
assert.equal(teacherInvitations.find((item) => item.email === email)?.status, 'accepted');
await api('/invitations', learnerToken, { status: 403 });
await post('/invitations', teacher.token, { email, displayName: 'Doublon', role: 'learner' }, 409);

// Supabase espace d'au moins une seconde deux e-mails vers la même adresse (auth.email.max_frequency).
const pause = () => new Promise((resolve) => setTimeout(resolve, 1_200));
const pendingEmail = `attente-${suffix}@example.org`;
const first = await post('/invitations', teacher.token, { email: pendingEmail, displayName: 'Élève en attente', role: 'learner' }, 201);
await pause();
const reissued = await post('/invitations', teacher.token, { email: pendingEmail, displayName: 'Élève en attente', role: 'learner' }, 201);
assert.equal(reissued.id, first.id, 'La réémission met à jour l’invitation existante');
assert.equal(reissued.sendCount, 2);
await pause();
const resent = await post(`/invitations/${first.id}/resend`, teacher.token);
assert.equal(resent.sendCount, 3);
assert.equal((await api('/invitations', teacher.token)).filter((item) => item.email === pendingEmail).length, 1);
assert.ok((await inbox(pendingEmail)).length >= 2, 'Chaque envoi produit un e-mail');
await post(`/invitations/${first.id}/resend`, otherTeacher.token, {}, 404);
await post(`/invitations/${first.id}/cancel`, otherTeacher.token, {}, 404);
assert.equal((await post(`/invitations/${first.id}/cancel`, teacher.token)).status, 'cancelled');
await post(`/invitations/${first.id}/resend`, teacher.token, {}, 409);
const cancelledSession = await openInvitation(pendingEmail);
const refused = await api('/me', cancelledSession, { status: 403 });
assert.match(refused.message, /annulée/);

const expiredEmail = `expire-${suffix}@example.org`;
const expiring = await post('/invitations', admin.token, {
  email: expiredEmail, displayName: 'Élève à relancer', role: 'learner', teacherId: teacher.id,
}, 201);
localSql(local.container, `update identity.invitations set expires_at = now() - interval '1 minute' where id = '${expiring.id}';`);
assert.equal((await api('/invitations', admin.token)).find((item) => item.id === expiring.id).status, 'expired');
assert.match((await api('/me', await openInvitation(expiredEmail), { status: 403 })).message, /expiré/);
// Le lien déjà ouvert a validé l'adresse : le renvoi passe par un lien de choix du mot de passe.
await pause();
assert.equal((await post(`/invitations/${expiring.id}/resend`, admin.token)).status, 'pending');
const relaunched = await api('/me', await followInvitation(expiredEmail));
assert.equal(relaunched.role, 'learner');

// --- Élève autonome et membre de l'équipe ---------------------------------------------------------------
const autonomousEmail = `autonome-${suffix}@example.org`;
const autonomousInvite = await post('/invitations', admin.token, { email: autonomousEmail, displayName: 'Élève autonome', role: 'learner' }, 201);
assert.equal(autonomousInvite.teacherId, null);
const autonomous = await api('/me', await followInvitation(autonomousEmail));
await post('/invitations', teacher.token, { email: `equipe-refus-${suffix}@example.org`, displayName: 'Refus', role: 'staff' }, 403);

const staffEmail = `equipe-${suffix}@example.org`;
await post('/invitations', admin.token, { email: staffEmail, displayName: 'Éditrice de recette', role: 'staff' }, 201);
const staffToken = await followInvitation(staffEmail);
const staff = await api('/me', staffToken);
assert.equal(staff.role, 'staff');
assert.deepEqual(staff.permissions, []);
await api('/media', staffToken, { status: 403 });
await api('/media', teacher.token, { status: 403 });
const granted = await put(`/admin/users/${staff.id}/permissions`, admin.token, { permissions: ['catalogue', 'correction'] });
assert.deepEqual(granted.user.permissions, ['catalogue', 'correction']);
assert.deepEqual((await api('/me', staffToken)).permissions, ['catalogue', 'correction']);
assert.ok((await api('/media', staffToken)).length >= 2, 'La permission Catalogue ouvre la médiathèque');
for (const forbidden of ['/tracking/overview', '/learners', '/invitations', '/learners/' + learner.id, '/admin/users']) {
  await api(forbidden, staffToken, { status: 403 });
}
await api(`/assessments/results?learnerId=${learner.id}`, staffToken, { status: 403 });

// --- Correcteur désigné et réaffectation (DEV-013, DEV-023) -------------------------------------------
const designated = await put(`/admin/users/${autonomous.id}/reviewer`, admin.token, { reviewerId: staff.id });
assert.equal(designated.user.reviewerId, staff.id);
assert.equal(designated.reviewerHistory.length, 1);
await put(`/admin/users/${learner.id}/reviewer`, admin.token, { reviewerId: staff.id }, 409);
await put(`/admin/users/${autonomous.id}/reviewer`, admin.token, { reviewerId: teacher.id }, 409);
const withoutCorrection = await put(`/admin/users/${staff.id}/permissions`, admin.token, { permissions: ['catalogue'] });
assert.deepEqual(withoutCorrection.user.permissions, ['catalogue']);
assert.equal((await api(`/admin/users/${autonomous.id}`, admin.token)).user.reviewerId, null,
  'Retirer la permission Correction met fin à la désignation');

const moved = await put(`/admin/users/${learner.id}/teacher`, admin.token, { teacherId: otherTeacher.id });
assert.equal(moved.user.teacherId, otherTeacher.id);
assert.equal(moved.teacherHistory.length, 2);
assert.equal(moved.teacherHistory[0].personId, otherTeacher.id);
assert.equal(moved.teacherHistory[0].endedAt, null);
assert.equal(moved.teacherHistory[0].assignedBy, admin.id);
assert.notEqual(moved.teacherHistory[1].endedAt, null);
assert.equal((await api('/learners/' + learner.id, otherTeacher.token)).id, learner.id);
await api('/learners/' + learner.id, teacher.token, { status: 403 });
await api('/assessments/results?learnerId=' + learner.id, teacher.token, { status: 403 });
assert.equal((await api('/assessments/results?learnerId=' + learner.id, otherTeacher.token)).length, 1,
  'L’historique pédagogique suit l’élève chez son nouveau professeur');
await put(`/admin/users/${learner.id}/teacher`, teacher.token, { teacherId: teacher.id }, 403);

// --- Désactivation et gestion des comptes (DEV-022) ---------------------------------------------------
await put(`/admin/users/${admin.id}/status`, admin.token, { status: 'disabled' }, 409);
await put(`/admin/users/${learner.id}/role`, admin.token, { role: 'staff' }, 409);
await put(`/admin/users/${otherTeacher.id}/role`, admin.token, { role: 'staff' }, 409);
assert.equal((await put(`/admin/users/${otherTeacher.id}/status`, admin.token, { status: 'disabled' })).user.status, 'disabled');
assert.match((await api('/me', otherTeacher.token, { status: 403 })).message, /désactivé/);
await api('/learners/' + learner.id, otherTeacher.token, { status: 403 });
await api('/tracking/overview', otherTeacher.token, { status: 403 });
assert.equal((await put(`/admin/users/${otherTeacher.id}/status`, admin.token, { status: 'active' })).user.status, 'active');
assert.equal((await api('/me', otherTeacher.token)).role, 'teacher');

const users = await api('/admin/users', admin.token);
const learnerRow = users.find((user) => user.id === learner.id);
assert.equal(learnerRow.email, email);
assert.equal(learnerRow.teacherName, 'Recette tiers');
assert.ok(learnerRow.activatedAt && learnerRow.lastSeenAt && learnerRow.invitedAt);
await api('/admin/users', teacher.token, { status: 403 });

// --- Parcours versionné, séances et progression (incrément 3) -----------------------------------------
const tracks = await api('/tracks', otherTeacher.token);
const a1 = tracks.find((track) => track.levelCode === 'A1');
const a2 = tracks.find((track) => track.levelCode === 'A2');
assert.ok(a1 && a2, 'Les parcours A1 et A2 publiés sont attribuables');
assert.equal(a1.activityCount, 2);
assert.equal(a1.totalMinutes, 15);
assert.equal(a2.prerequisiteLevelCode, 'A1');
const inDays = (days) => {
  const date = new Date(Date.now() + days * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(date);
};
// Les parcours de recette démarrent demain : une séance du jour passerait « en retard » après 20 h à Paris.
const goalFor = (learnerId, extra = {}) => ({
  learnerId, trackVersionId: a1.versionId, startLevel: 'A0', template: 'intensive', startDate: inDays(1), ...extra,
});
const goalPath = (enrollmentId, suffix) => `/learning/enrollments/${enrollmentId}/${suffix}`;

// Le référent actuel de l'élève est le professeur « tiers » depuis la réaffectation.
await post('/learning/enrollments', teacher.token, goalFor(learner.id), 403);
await post('/learning/enrollments', staffToken, goalFor(learner.id), 403);
await post('/learning/enrollments', otherTeacher.token, goalFor(learner.id, { startDate: '2020-01-01' }), 400);
const enrolled = await post('/learning/enrollments', otherTeacher.token, goalFor(learner.id), 201);
assert.equal(enrolled.trackVersionNumber, 1);
assert.equal(enrolled.goal.status, 'preparing');
assert.equal(enrolled.goal.initialTargetDate, enrolled.goal.targetDate);
assert.equal(enrolled.sessions.length, 0, 'Les séances attendent la validation du planning');
assert.equal(enrolled.proposal.number, 1);
// L'attribution enveloppe l'inscription dans un parcours (origine « assignment ») : contrat n°1 accepté d'office.
// Dans les bornes du contrat, l'élève comme son référent valident le planning ; un ancien référent est refusé.
const assignedPath = await api('/learning/path', learnerToken);
assert.equal((await api('/learning/enrollment', learnerToken)).pathId, assignedPath.id, 'L’attribution crée un parcours');
assert.deepEqual([assignedPath.origin, assignedPath.contract.current?.status, assignedPath.contract.current?.proposedBy],
  ['assignment', 'accepted', 'teacher']);
await post(goalPath(enrolled.id, 'proposal/validate'), teacher.token, { number: 1 }, 403);
const mainPlan = await post(goalPath(enrolled.id, 'proposal/validate'), otherTeacher.token, { number: 1 });
assert.equal(mainPlan.goal.status, 'active');
assert.deepEqual(mainPlan.sessions[0].activities.map((activity) => activity.id),
  ['commander-au-cafe', 'quiz-la-commande', 'revision-au-cafe']);
assert.equal(mainPlan.sessions[0].status, 'planned');
await post('/learning/enrollments', otherTeacher.token, goalFor(learner.id), 409);
assert.equal((await api('/learning/enrollment', learnerToken)).id, enrolled.id);

const autonomousToken = await login(autonomousEmail);
const autoEnrollment = await post('/learning/enrollments', admin.token, goalFor(autonomous.id), 201);
const autoPlan = await post(goalPath(autoEnrollment.id, 'proposal/validate'), autonomousToken, { number: autoEnrollment.proposal.number });
const autoSession = autoPlan.sessions[0].id;
const sessionPath = `/learning/sessions/${autoSession}`;
const progressPath = (activity) => `${sessionPath}/activities/${activity}/progress`;
await api(sessionPath, learnerToken, { status: 403 });
let detail = await api(sessionPath, autonomousToken);
const activityOf = (session, id) => session.activities.find((activity) => activity.id === id);
const lessonActivity = activityOf(detail, 'commander-au-cafe');
const exercise = activityOf(detail, 'quiz-la-commande');
assert.equal(lessonActivity.kind, 'lesson');
assert.equal(exercise.kind, 'exercise');
assert.equal(activityOf(detail, 'revision-au-cafe').kind, 'review');
const illustration = lessonActivity.placements.find((placement) => placement.usage === 'illustration');
assert.ok(illustration.alt.length > 10, 'Le visuel a son alternative textuelle');
assert.ok(lessonActivity.transcript, 'La transcription de la leçon est disponible à la demande');
assert.equal(exercise.transcript, null, 'La transcription de l’exercice attend la réponse');
assert.ok(exercise.questions.every((question) => question.options.every((option) => !('correct' in option))));
// Les supports arrivent avec la séance, avec une adresse temporaire renouvelée à chaque ouverture.
assert.equal(new URL(illustration.url).origin, local.api);
const pictureFile = await fetch(illustration.url, { signal: AbortSignal.timeout(8_000) });
assert.ok(pictureFile.ok);
assert.equal(pictureFile.headers.get('content-type')?.split(';')[0], illustration.mimeType);
assert.ok((await pictureFile.arrayBuffer()).byteLength > 100);
const audioPlacement = lessonActivity.placements.find((placement) => placement.usage === 'audio');
assert.ok((await fetch(audioPlacement.url, { signal: AbortSignal.timeout(8_000) })).ok, 'L’audio de la leçon est lisible');
await api(`/media/${illustration.assetId}/versions/${illustration.assetVersion}`, autonomousToken, { status: 403 });
// La signature est horodatée à la seconde : une nouvelle ouverture un peu plus tard en produit une autre.
await new Promise((resolve) => setTimeout(resolve, 1_100));
assert.notEqual((await api(sessionPath, autonomousToken)).activities[0].placements[0].url, illustration.url,
  'Rouvrir la séance renouvelle les adresses des supports');

await put(progressPath('quiz-la-commande'), autonomousToken, { state: { answers: { 'cafe-question': 'the' } } });
detail = await api(sessionPath, autonomousToken);
assert.equal(activityOf(detail, 'quiz-la-commande').state.answers['cafe-question'], 'the', 'La progression reprend après fermeture');
assert.equal(detail.session.status, 'in_progress');
const lessonDone = await put(progressPath('commander-au-cafe'), autonomousToken, { completed: true });
const lessonReplay = await put(progressPath('commander-au-cafe'), autonomousToken, { completed: true });
assert.ok(activityOf(lessonDone, 'commander-au-cafe').completedAt);
assert.equal(activityOf(lessonReplay, 'commander-au-cafe').completedAt, activityOf(lessonDone, 'commander-au-cafe').completedAt,
  'Une fin rejouée n’est pas recomptée');
await put(progressPath('quiz-la-commande'), autonomousToken, { completed: true }, 400);
await put(progressPath('commander-au-cafe'), learnerToken, { state: {} }, 404);
const looseGrade = await api('/assessments/quiz', autonomousToken, {
  method: 'POST', headers: { 'Idempotency-Key': randomUUID() },
  body: { lessonId: 'commander-au-cafe', answers: { 'cafe-question': 'cafe' } },
});
await put(progressPath('quiz-la-commande'), autonomousToken, { completed: true, attemptId: looseGrade.id }, 409);
const sessionGrade = await api('/assessments/quiz', autonomousToken, {
  method: 'POST', headers: { 'Idempotency-Key': randomUUID() },
  body: { lessonId: 'commander-au-cafe', answers: { 'cafe-question': 'cafe' }, sessionId: autoSession, activityId: 'quiz-la-commande' },
});
assert.equal(sessionGrade.sessionId, autoSession);
assert.equal(sessionGrade.activityId, 'quiz-la-commande');
const quizDone = await put(progressPath('quiz-la-commande'), autonomousToken, { completed: true, attemptId: sessionGrade.id });
assert.equal(quizDone.status, 'in_progress', 'La révision reste à faire');
assert.equal(activityOf(await put(progressPath('quiz-la-commande'), autonomousToken, { completed: true, attemptId: sessionGrade.id }),
  'quiz-la-commande').completedAt, activityOf(quizDone, 'quiz-la-commande').completedAt);
const finished = await put(progressPath('revision-au-cafe'), autonomousToken, { completed: true });
assert.equal(finished.status, 'completed');
assert.ok(finished.completedAt);
detail = await api(sessionPath, autonomousToken);
assert.ok(activityOf(detail, 'quiz-la-commande').transcript, 'La transcription de l’exercice est disponible après la réponse');
assert.equal(activityOf(detail, 'quiz-la-commande').attemptId, sessionGrade.id);

const autonomousSheet = await api(`/tracking/learners/${autonomous.id}`, admin.token);
assert.equal(autonomousSheet.enrollment.sessions[0].status, 'completed');
assert.ok(autonomousSheet.results.some((grade) => grade.id === sessionGrade.id));
await api(`/tracking/learners/${autonomous.id}`, teacher.token, { status: 403 });
await api(`/tracking/learners/${autonomous.id}`, staffToken, { status: 403 });
assert.equal((await api(`/tracking/learners/${learner.id}`, otherTeacher.token)).enrollment.sessions[0].status, 'planned');
console.log('Recette des séances réussie · parcours versionné, attribution, contenu et médias versionnés, reprise, '
  + 'fin idempotente, exercice corrigé et fiche professeur.');

// --- Planning personnalisé (incrément 4) ------------------------------------------------------------
const templates = await api('/learning/templates', learnerToken);
const intensive = templates.find((template) => template.id === 'intensive');
assert.equal(intensive.days.length, 7);
assert.ok(intensive.days.every((day) => day.sessions === 2 && day.minutes === 45));

const mainProposal = await api(goalPath(enrolled.id, 'proposal'), otherTeacher.token);
assert.equal(mainProposal.status, 'validated');
assert.ok(mainProposal.weeks.some((week) => week.availableMinutes === 630),
  'Deux séances de 45 minutes sept jours sur sept donnent 10 h 30 par semaine');
const firstDay = mainProposal.sessions.filter((session) => session.date === mainProposal.sessions[0].date);
assert.ok(firstDay.length >= 2 && firstDay[1].slot === 2, 'Plusieurs séances le même jour, chacune avec son échéance');
assert.ok(mainProposal.sessions.some((session) => session.items.some((item) => item.id === 'bilan-intermediaire')));
assert.ok(mainProposal.sessions.at(-1).items.some((item) => item.id === 'examen-blanc'), 'L’examen blanc ferme le planning');
assert.equal((await api('/tracking/overview', otherTeacher.token)).learners
  .find((entry) => entry.learnerId === learner.id).progress.enrollment.levelCode, 'A1');

// Créneaux insuffisants : validation refusée, puis jours rétablis et proposition périmée refusée.
const autoId = autoEnrollment.id;
// Le parcours est démarré : sa date cible est fixée par le contrat et ne change que par un avenant.
await put(goalPath(autoId, 'availability'), autonomousToken,
  { days: [{ weekday: 1, sessions: 1, minutes: 10 }], targetDate: inDays(3) }, 409);
// Des jours sous l'engagement hebdomadaire du contrat bloquent la validation (le débordement est contrôlé sur un
// brouillon, dans la recette des parcours multi-niveaux).
const tight = await put(goalPath(autoId, 'availability'), autonomousToken, { days: [{ weekday: 1, sessions: 1, minutes: 10 }] });
assert.equal(tight.validatable, false);
assert.equal(tight.blockingReason, 'commitment', 'Dix minutes par semaine passent sous l’engagement du contrat');
await post(goalPath(autoId, 'proposal/validate'), autonomousToken, { number: tight.number }, 409);
const adjusted = await put(goalPath(autoId, 'availability'), autonomousToken, { days: intensive.days });
assert.equal(adjusted.overflowCount, 0, 'Le rythme intensif fait tenir le programme');
assert.equal(adjusted.validatable, true, `Proposition validable : ${adjusted.blockingReason}`);
await post(goalPath(autoId, 'proposal/validate'), autonomousToken, { number: tight.number }, 409);

// Replanification après un retard : la séance en retard est remplacée, son retard reste dans l'historique.
const pending = (await api('/learning/enrollment', autonomousToken)).sessions.find((session) => session.status !== 'completed');
localSql(local.container, `update learning.sessions set due_at = now() - interval '1 day' where id = '${pending.id}';`);
assert.equal((await api('/learning/enrollment', autonomousToken)).sessions.find((session) => session.id === pending.id).status, 'late');
const replanned = await post(goalPath(autoId, 'proposal/validate'), autonomousToken, { number: adjusted.number });
assert.equal(replanned.goal.validatedRevision, adjusted.number);
assert.ok(replanned.supersededSessions >= 1);
assert.ok(replanned.sessions.some((session) => session.status === 'completed'), 'Les séances terminées sont conservées');
assert.ok(!replanned.sessions.some((session) => session.id === pending.id), 'La séance en retard est remplacée');
assert.ok(!replanned.sessions.filter((session) => session.status !== 'completed')
  .some((session) => session.activities.some((activity) => activity.id === 'commander-au-cafe')), 'Le travail fait n’est pas replanifié');
assert.equal(replanned.goal.initialTargetDate, autoEnrollment.goal.initialTargetDate, 'La date cible initiale est conservée');
assert.equal(replanned.goal.targetDate, autoEnrollment.goal.targetDate, 'La date cible du contrat est conservée');
assert.equal(localQuery(local.container,
  `select count(*) from learning.session_due_history where session_id = '${pending.id}' and was_late;`), '1');

// Pause et reprise à une nouvelle date.
const paused = await post(goalPath(autoId, 'pause'), autonomousToken, {});
assert.equal(paused.goal.status, 'paused');
const open = paused.sessions.find((session) => session.status !== 'completed');
await put(`/learning/sessions/${open.id}/activities/${open.activities[0].id}/progress`, autonomousToken, { state: {} }, 409);
await post(goalPath(enrolled.id, 'pause'), learnerToken, {}, 403);
const resumeDate = inDays(5);
await post(goalPath(autoId, 'resume'), autonomousToken, { resumeDate, targetDate: inDays(45) }, 409);
const resumed = await post(goalPath(autoId, 'resume'), autonomousToken, { resumeDate });
assert.equal(resumed.startDate, resumeDate);
const reactivated = await post(goalPath(autoId, 'proposal/validate'), autonomousToken, { number: resumed.number });
assert.equal(reactivated.goal.status, 'active');
assert.ok(reactivated.sessions.filter((session) => session.status !== 'completed')
  .every((session) => session.dueAt.slice(0, 10) >= resumeDate), 'Les activités restantes reprennent à la nouvelle date');

// Diagnostic et prérequis A1 d'un parcours A2 accompagné : le professeur confirme le point de départ.
const learnerA2 = await createAccount('eleve-a2', 'learner', teacher.id);
const a2Goal = await post('/learning/enrollments', teacher.token,
  { learnerId: learnerA2.id, trackVersionId: a2.versionId, startLevel: 'A1', template: 'intensive' }, 201);
assert.equal(a2Goal.goal.prerequisiteLevel, 'A1');
assert.equal(a2Goal.goal.prerequisiteMet, false);
assert.equal(a2Goal.proposal.validatable, false, 'Un prérequis non confirmé empêche la validation (le bouton n’est pas proposé)');
await post(goalPath(a2Goal.id, 'proposal/validate'), teacher.token, { number: a2Goal.proposal.number }, 409);
await put(goalPath(a2Goal.id, 'starting-point'), teacher.token, { acquiredModules: [], prerequisiteMet: true }, 409);
const diagnostic = await api(goalPath(a2Goal.id, 'diagnostic'), learnerA2.token);
assert.equal(diagnostic.lessonId, 'diagnostic-a2');
assert.ok(diagnostic.questions.every((question) => question.options.every((option) => !('correct' in option))));
// Le diagnostic ne se corrige ni comme un exercice (sa clé détaillée n'est pas servie) ni comme un quiz (score à volonté).
await api('/assessments/exercises', learnerA2.token, { method: 'POST', headers: { 'Idempotency-Key': randomUUID() },
  body: { lessonId: 'diagnostic-a2', roundId: randomUUID(), answers: { 'diag-prerequis': { choice: 'cafe' } } }, status: 404 });
await api('/assessments/quiz', learnerA2.token, { method: 'POST', headers: { 'Idempotency-Key': randomUUID() },
  body: { lessonId: 'diagnostic-a2', answers: { 'diag-prerequis': 'cafe', 'diag-journee': 'sept' } }, status: 409 });
const diagGrade = await api('/assessments/diagnostics', learnerA2.token, {
  method: 'POST', headers: { 'Idempotency-Key': randomUUID() },
  body: { lessonId: 'diagnostic-a2', answers: { 'diag-prerequis': 'cafe', 'diag-journee': 'sept' } },
});
assert.equal(diagGrade.kind, 'diagnostic');
assert.deepEqual(diagGrade.moduleScores, { 'ma-journee': { correct: 1, total: 1 }, prerequis: { correct: 1, total: 1 } });
const afterDiag = await post(goalPath(a2Goal.id, 'diagnostic'), learnerA2.token, { attemptId: diagGrade.id });
assert.deepEqual(afterDiag.goal.diagnosticModules, ['ma-journee']);
assert.equal(afterDiag.goal.diagnosticPrerequisite, true);
assert.equal(afterDiag.goal.prerequisiteMet, false, 'Le professeur confirme le point de départ d’un élève accompagné');
await put(goalPath(a2Goal.id, 'starting-point'), learnerA2.token, { acquiredModules: ['ma-journee'], prerequisiteMet: true }, 403);
await put(goalPath(a2Goal.id, 'starting-point'), teacher.token, { acquiredModules: ['inconnu'] }, 400);
const confirmed = await put(goalPath(a2Goal.id, 'starting-point'), teacher.token, { acquiredModules: ['ma-journee'], prerequisiteMet: true });
assert.equal(confirmed.goal.prerequisiteMet, true);
assert.deepEqual(confirmed.goal.acquiredModules, ['ma-journee']);
const a2Proposal = await api(goalPath(a2Goal.id, 'proposal'), teacher.token);
const a2Items = a2Proposal.sessions.flatMap((session) => session.items.map((item) => item.id));
assert.ok(!a2Items.includes('raconter-sa-journee'), 'Les modules acquis ne sont pas replanifiés');
assert.ok(a2Items.includes('examen-blanc'));
assert.equal((await post(goalPath(a2Goal.id, 'proposal/validate'), teacher.token, { number: a2Proposal.number })).goal.status, 'active');

// Élève autonome débutant (A0) : parcours adapté d'office, ni diagnostic ni question (EVO-038).
const learnerAuto = await createAccount('autonome-a1', 'learner', null);
const a1Goal = await post('/learning/enrollments', admin.token,
  { learnerId: learnerAuto.id, trackVersionId: a1.versionId, startLevel: 'A0', template: 'standard' }, 201);
assert.equal(a1Goal.goal.template, 'standard');
assert.equal(a1Goal.goal.diagnosticLessonId, null, 'Un débutant n’a pas de diagnostic');
await api(goalPath(a1Goal.id, 'diagnostic'), learnerAuto.token, { status: 409 });
const a1Diag = await api('/assessments/diagnostics', learnerAuto.token, {
  method: 'POST', headers: { 'Idempotency-Key': randomUUID() },
  body: { lessonId: 'diagnostic-a1', answers: { 'diag-cafe-1': 'cafe', 'diag-cafe-2': 'bitte' } },
});
await post(goalPath(a2Goal.id, 'diagnostic'), learnerA2.token, { attemptId: a1Diag.id }, 409);
await post(goalPath(a1Goal.id, 'diagnostic'), learnerAuto.token, { attemptId: a1Diag.id }, 409);
const a1Proposal = await api(goalPath(a1Goal.id, 'proposal'), learnerAuto.token);
assert.ok(a1Proposal.sessions.some((session) => session.items.some((item) => item.id === 'commander-au-cafe')), 'Le débutant suit tout le niveau');
await post(goalPath(a1Goal.id, 'proposal/validate'), teacher.token, { number: a1Proposal.number }, 403);
assert.equal((await post(goalPath(a1Goal.id, 'proposal/validate'), learnerAuto.token, { number: a1Proposal.number })).goal.status, 'active');
// Élève autonome qui part de A1 : son diagnostic A2 s'applique directement, prérequis compris.
const learnerAutoA2 = await createAccount('autonome-a2-diag', 'learner', null);
const autoA2Goal = await post('/learning/enrollments', admin.token,
  { learnerId: learnerAutoA2.id, trackVersionId: a2.versionId, startLevel: 'A1', template: 'standard' }, 201);
assert.equal(autoA2Goal.goal.diagnosticLessonId, 'diagnostic-a2');
const autoA2Diag = await api('/assessments/diagnostics', learnerAutoA2.token, {
  method: 'POST', headers: { 'Idempotency-Key': randomUUID() },
  body: { lessonId: 'diagnostic-a2', answers: { 'diag-prerequis': 'cafe', 'diag-journee': 'sept' } },
});
const applied = await post(goalPath(autoA2Goal.id, 'diagnostic'), learnerAutoA2.token, { attemptId: autoA2Diag.id });
assert.deepEqual(applied.goal.acquiredModules, ['ma-journee'], 'Le diagnostic d’un élève autonome s’applique directement');
assert.equal(applied.goal.prerequisiteMet, true);
console.log('Recette du planning réussie · modèles, charge hebdomadaire, débordement et ajustements, proposition périmée, '
  + 'replanification après retard, pause et reprise, diagnostic, prérequis A2 et validation par le référent ou l’élève autonome.');

// --- Médiathèque et catalogue éditable (incrément 5) ------------------------------------------------
const png = (base64) => Buffer.from(base64, 'base64');
const firstPicture = png('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==');
const secondPicture = png('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=');
const sendFile = (upload, bytes, type, token) => fetch(upload.uploadUrl, {
  method: 'POST', body: bytes, signal: AbortSignal.timeout(12_000),
  headers: { Authorization: `Bearer ${token}`, apikey: local.publishable, 'Content-Type': type, 'x-upsert': 'false' },
});
const pictureRequest = (extra = {}) => ({
  title: 'Bretzel de recette', mimeType: 'image/png', size: firstPicture.length, source: 'Recette LinguaKlar', license: 'CC0 1.0',
  alt: 'Un bretzel doré sur une table en bois.', ...extra,
});
const objectCount = (upload) => Number(localQuery(local.container,
  `select count(*) from storage.objects where bucket_id = 'linguacap-course' and name like '%${upload.id}%';`));

// Dépôt réservé aux éditeurs du catalogue, avec les textes exigés selon le type et des tailles bornées.
await post('/media/uploads', learnerToken, pictureRequest(), 403);
await post('/media/uploads', teacher.token, pictureRequest(), 403);
await post('/media/uploads', staffToken, pictureRequest({ alt: '' }), 400);
await post('/media/uploads', staffToken, pictureRequest({ size: 6 * 1024 * 1024 }), 400);
await post('/media/uploads', staffToken, pictureRequest({ mimeType: 'video/mp4' }), 400);
await post('/media/uploads', staffToken, { ...pictureRequest(), mimeType: 'audio/mpeg', alt: null, transcript: '' }, 400);

// Dépôt valide : seul son auteur peut envoyer le fichier au chemin réservé, puis Médias contrôle le fichier reçu.
const reserved = await post('/media/uploads', staffToken, pictureRequest(), 201);
assert.equal(reserved.status, 'pending');
assert.equal(new URL(reserved.uploadUrl).origin, local.api);
assert.ok(!(await sendFile(reserved, firstPicture, 'image/png', teacher.token)).ok, 'Un autre compte ne peut pas déposer au chemin réservé');
assert.ok((await sendFile(reserved, firstPicture, 'image/png', staffToken)).ok, 'Le navigateur dépose directement dans le stockage');
const accepted = await post(`/media/uploads/${reserved.id}/finalize`, staffToken);
assert.equal(accepted.status, 'available');
assert.equal(accepted.version, 1);
assert.deepEqual(await post(`/media/uploads/${reserved.id}/finalize`, staffToken), accepted, 'La finalisation rejouée ne crée rien deux fois');
await post(`/media/uploads/${reserved.id}/finalize`, admin.token, {}, 404);
const assetId = accepted.assetId;
let library = await api('/media', staffToken);
const pictureAsset = library.find((asset) => asset.id === assetId);
assert.equal(pictureAsset.credit, 'Recette LinguaKlar · CC0 1.0');
assert.deepEqual(pictureAsset.versions.map((version) => [version.version, version.status]), [[1, 'draft']]);
const draftFile = await api(`/media/${assetId}/versions/1`, staffToken);
assert.equal(draftFile.status, 'draft');
assert.deepEqual(Buffer.from(await (await fetch(draftFile.url)).arrayBuffer()), firstPicture);
await api(`/media/${assetId}/versions/1`, learnerToken, { status: 403 });
const renamed = await put(`/media/${assetId}`, staffToken, { title: 'Bretzel', source: 'Recette LinguaKlar', license: 'CC0 1.0', alt: 'Un bretzel doré.', transcript: null });
assert.equal(renamed.title, 'Bretzel');

// Fichier refusé : le contenu ne correspond pas au type annoncé ; il est supprimé du stockage.
const disguised = Buffer.from('<html><script>alert(1)</script></html>');
const refusedUpload = await post('/media/uploads', staffToken, pictureRequest({ mimeType: 'image/jpeg', size: disguised.length }), 201);
assert.ok((await sendFile(refusedUpload, disguised, 'image/jpeg', staffToken)).ok);
assert.equal(objectCount(refusedUpload), 1);
const refusal = await api(`/media/uploads/${refusedUpload.id}/finalize`, staffToken, { method: 'POST', body: {}, status: 422 });
assert.equal(refusal.code, 'INVALID_FILE');
assert.match(refusal.message, /image JPEG/);
assert.equal(objectCount(refusedUpload), 0, 'Le fichier refusé est supprimé');
await post(`/media/uploads/${refusedUpload.id}/finalize`, staffToken, {}, 409);

// Dépôt interrompu : rien n'est reçu, la finalisation le signale ; après expiration il est abandonné.
const interrupted = await post('/media/uploads', staffToken, pictureRequest(), 201);
const notReceived = await api(`/media/uploads/${interrupted.id}/finalize`, staffToken, { method: 'POST', body: {}, status: 409 });
assert.match(notReceived.message, /pas été reçu/);
localSql(local.container, `update media.uploads set expires_at = now() - interval '1 minute' where id = '${interrupted.id}';`);
const recent = await api('/media/uploads', staffToken);
assert.equal(recent.find((upload) => upload.id === interrupted.id).status, 'abandoned');
assert.equal(recent.find((upload) => upload.id === refusedUpload.id).status, 'rejected');
assert.equal(recent.find((upload) => upload.id === reserved.id).status, 'available');
await post(`/media/uploads/${interrupted.id}/finalize`, staffToken, {}, 409);
console.log('Recette de la médiathèque réussie · dépôt direct, chemin réservé à l’auteur, contrôle du contenu, fichier refusé et supprimé, '
  + 'dépôt interrompu puis abandonné, aperçu des brouillons réservé aux éditeurs.');

// Niveau de démonstration : ordre et prérequis, brouillon, contrôle de complétude, publication sans redéploiement. La recette
// le place en C1 (créé s'il manque, 5e position) : les vrais niveaux A1, A2 et B1 viennent de l'import des contenus, et un
// niveau ajouté au catalogue apparaît sans modifier le code.
const demoLevel = 'c1';
const DEMO = demoLevel.toUpperCase();
const demoSettings = (prerequisiteLevelId) => ({ title: 'Allemand C1 (démonstration)', description: 'Parcours de démonstration de la recette.',
  position: 5, prerequisiteLevelId });
if (!(await api('/catalogue/levels', staffToken)).some((level) => level.id === demoLevel)) {
  await post('/levels', teacher.token, { code: DEMO, title: demoSettings(null).title }, 403);
  const createdDemo = await post('/levels', admin.token, { code: DEMO, title: demoSettings(null).title, description: demoSettings(null).description }, 201);
  assert.deepEqual([createdDemo.id, createdDemo.code], [demoLevel, DEMO]);
}
await api('/catalogue/levels', teacher.token, { status: 403 });
await api('/catalogue/levels', learnerToken, { status: 403 });
await put('/catalogue/levels/a1', staffToken, { title: 'Allemand A1', description: '', position: 1, prerequisiteLevelId: 'a2' }, 400);
let catalogueLevels = await put(`/catalogue/levels/${demoLevel}`, staffToken, demoSettings(null));
let demoCatalogue = catalogueLevels.find((level) => level.id === demoLevel);
assert.equal(demoCatalogue.prerequisiteLevelId, null);
const openDraft = demoCatalogue.versions.find((version) => version.status === 'draft');
const demoDraft = openDraft ? await api(`/catalogue/versions/${openDraft.id}`, staffToken)
  : await post(`/catalogue/levels/${demoLevel}/versions`, staffToken, {}, 201);
assert.equal(demoDraft.status, 'draft');
await post(`/catalogue/levels/${demoLevel}/versions`, staffToken, {}, 409);
await api(`/catalogue/versions/${demoDraft.id}`, teacher.token, { status: 403 });
const picturePlacement = (version) => ({
  assetId, assetVersion: version, usage: 'illustration', alt: 'Un bretzel doré.', caption: 'die Brezel', transcriptVisibility: 'hidden',
  decorative: false, questionId: null, optionId: null,
});
const demoContent = (pictureVersion, objective = 'Commander une spécialité à la boulangerie.') => ({
  settings: { expectedCompetences: ['lecture', 'ecoute'], successCriteria: 'Réussir 60 % du bilan.', passPercent: 60,
    reviewMinutes: 10, midtermMinutes: 30, finalMinutes: 60 },
  diagnostic: null,
  modules: [{ id: 'baeckerei', title: 'À la boulangerie', objective, prerequisites: [], activities: [
    { id: 'demo-lecon', kind: 'lesson', title: 'Chez le boulanger', estimatedMinutes: 10, competences: ['lecture'],
      lesson: { title: 'Chez le boulanger', description: 'Ich hätte gern eine Brezel.', transcript: null }, questions: [],
      placements: [picturePlacement(pictureVersion)] },
    { id: 'demo-quiz', kind: 'exercise', title: 'Que demande-t-on ?', estimatedMinutes: 5, competences: ['lecture'],
      lesson: { title: 'Que demande-t-on ?', description: 'Choisissez la bonne réponse.', transcript: null },
      questions: [{ id: 'brezel', prompt: 'Que veut dire « eine Brezel » ?', moduleRef: null, options: [
        { id: 'a', label: 'Un bretzel', correct: true }, { id: 'b', label: 'Une baguette', correct: false }] }],
      placements: [{ ...picturePlacement(pictureVersion), questionId: 'brezel', optionId: 'a', caption: null }] },
  ] }],
  assessments: [{ kind: 'midterm', title: `Bilan ${DEMO}`, description: '', parts: [
    { id: 'lecture', competence: 'lecture', mode: 'closed', title: 'Lecture', instructions: 'Lisez puis répondez.', criteria: [], placements: [],
      questions: [{ id: 'bilan-1', prompt: 'Brezel ?', moduleRef: null, options: [
        { id: 'a', label: 'Bretzel', correct: true }, { id: 'b', label: 'Pain', correct: false }] }] },
    { id: 'ecrit', competence: 'expression-ecrite', mode: 'written', title: 'Écrire', instructions: 'Commandez par écrit.',
      questions: [], placements: [], criteria: [{ id: 'clarte', label: 'La demande est claire', maxPoints: 5 }] },
  ] }],
});
const incomplete = await put(`/catalogue/versions/${demoDraft.id}`, staffToken, demoContent(1, ''));
assert.equal(incomplete.checks.publishable, false);
assert.deepEqual(incomplete.checks.issues.map((issue) => issue.path), ['modules[0].objective']);
await post(`/catalogue/versions/${demoDraft.id}/publish`, staffToken, {}, 409);
await put(`/catalogue/versions/${demoDraft.id}`, staffToken, { ...demoContent(1), modules: [{ ...demoContent(1).modules[0], id: 'Bad Id' }] }, 400);
const saved = await put(`/catalogue/versions/${demoDraft.id}`, staffToken, demoContent(1));
assert.equal(saved.checks.publishable, true, JSON.stringify(saved.checks.issues));
assert.equal(saved.version.assessments[0].parts[1].criteria[0].maxPoints, 5);
const draftLesson = `${demoLevel}-v${demoDraft.number}-demo-lecon`;
await api(`/lessons/${draftLesson}`, learnerToken, { status: 404 });
assert.equal((await api(`/lessons/${draftLesson}`, staffToken)).title, 'Chez le boulanger');
assert.ok((await api('/lessons/commander-au-cafe', staffToken)).transcript, 'L’éditeur relit la transcription');
const publishedDemo = await post(`/catalogue/versions/${demoDraft.id}/publish`, staffToken);
assert.equal(publishedDemo.version.status, 'published');
assert.deepEqual(publishedDemo.media, [{ assetId, version: 1 }]);
await put(`/catalogue/versions/${demoDraft.id}`, staffToken, demoContent(1), 409);
library = await api('/media', staffToken);
assert.equal(library.find((asset) => asset.id === assetId).versions[0].status, 'published', 'Les fichiers du parcours sont publiés avec lui');
const demoTrack = (await api('/tracks', teacher.token)).find((track) => track.levelCode === DEMO);
assert.equal(demoTrack.versionId, demoDraft.id, 'Le niveau publié est attribuable sans redéploiement');
assert.equal(demoTrack.prerequisiteLevelCode, null);

// Un élève inscrit sur la version 1 garde ses fichiers quand le média est remplacé dans la version suivante.
const demoLearner = await createAccount('eleve-demo', 'learner', teacher.id);
const enrollDemo = async (learnerId, trackVersionId) => {
  const goal = await post('/learning/enrollments', teacher.token,
    { learnerId, trackVersionId, startLevel: 'B2', template: 'intensive', startDate: inDays(1) }, 201);
  const plan = await post(goalPath(goal.id, 'proposal/validate'), teacher.token, { number: goal.proposal.number });
  return plan.sessions[0].id;
};
const firstDemoSession = await enrollDemo(demoLearner.id, demoDraft.id);
const placementsOf = async (sessionId, token) => (await api(`/learning/sessions/${sessionId}`, token)).activities
  .flatMap((activity) => activity.placements.map((placement) => ({ ...placement, activityId: activity.id })));
let oldPlacements = await placementsOf(firstDemoSession, demoLearner.token);
const lessonPicture = oldPlacements.find((placement) => placement.activityId === 'demo-lecon');
assert.equal(lessonPicture.assetVersion, 1);
assert.ok(lessonPicture.url.includes(reserved.id), 'La séance pointe vers le fichier de la version 1');
assert.deepEqual(Buffer.from(await (await fetch(lessonPicture.url)).arrayBuffer()), firstPicture);
const optionPicture = oldPlacements.find((placement) => placement.activityId === 'demo-quiz');
assert.deepEqual([optionPicture.questionId, optionPicture.optionId], ['brezel', 'a'], 'Un support peut illustrer un choix de réponse');

const replacement = await post('/media/uploads', staffToken, { ...pictureRequest(), assetId, title: '', size: secondPicture.length }, 201);
assert.equal(replacement.replaces, true);
assert.ok((await sendFile(replacement, secondPicture, 'image/png', staffToken)).ok);
const replaced = await post(`/media/uploads/${replacement.id}/finalize`, staffToken);
assert.deepEqual([replaced.assetId, replaced.version, replaced.title], [assetId, 2, 'Bretzel']);
const demoNext = await post(`/catalogue/levels/${demoLevel}/versions`, staffToken, { fromVersionId: demoDraft.id }, 201);
assert.equal(demoNext.number, demoDraft.number + 1);
assert.equal(demoNext.modules[0].activities[0].placements[0].assetVersion, 1, 'La copie reprend les versions figées des fichiers');
assert.equal(demoNext.assessments.length, 1);
await api(`/lessons/${demoLevel}-v${demoNext.number}-demo-lecon`, demoLearner.token, { status: 404 });
await api(`/media/${assetId}/versions/2`, demoLearner.token, { status: 403 });
const nextSaved = await put(`/catalogue/versions/${demoNext.id}`, staffToken, demoContent(2));
assert.equal(nextSaved.checks.publishable, true);
await post(`/catalogue/versions/${demoNext.id}/publish`, staffToken);
catalogueLevels = await api('/catalogue/levels', staffToken);
demoCatalogue = catalogueLevels.find((level) => level.id === demoLevel);
assert.equal(demoCatalogue.versions.find((version) => version.id === demoDraft.id).status, 'retired');
assert.equal((await api('/tracks', teacher.token)).find((track) => track.levelCode === DEMO).versionId, demoNext.id);

oldPlacements = await placementsOf(firstDemoSession, demoLearner.token);
const oldPicture = oldPlacements.find((placement) => placement.activityId === 'demo-lecon');
assert.equal(oldPicture.assetVersion, 1);
assert.ok(oldPicture.url.includes(reserved.id), 'L’ancien élève garde le fichier de sa version');
assert.deepEqual(Buffer.from(await (await fetch(oldPicture.url)).arrayBuffer()), firstPicture);
const demoLearnerNext = await createAccount('eleve-demo-v2', 'learner', teacher.id);
const nextPicture = (await placementsOf(await enrollDemo(demoLearnerNext.id, demoNext.id), demoLearnerNext.token))
  .find((placement) => placement.activityId === 'demo-lecon');
assert.equal(nextPicture.assetVersion, 2);
assert.ok(nextPicture.url.includes(replacement.id), 'Un nouvel élève lit le fichier remplacé');
assert.deepEqual(Buffer.from(await (await fetch(nextPicture.url)).arrayBuffer()), secondPicture);
await post(`/catalogue/versions/${demoNext.id}/retire`, staffToken);
assert.ok(!(await api('/tracks', teacher.token)).some((track) => track.levelCode === DEMO), 'Une version retirée n’est plus attribuable');
assert.ok(!(await api('/levels', learnerToken)).some((level) => level.code === DEMO), 'Sans version publiée, le niveau repasse en brouillon');
assert.equal((await placementsOf(firstDemoSession, demoLearner.token)).length, 2, 'Le retrait ne coupe pas l’accès des élèves inscrits');
await put(`/catalogue/levels/${demoLevel}`, staffToken, demoSettings('b2'));
console.log('Recette du catalogue réussie · niveaux et prérequis, brouillon repris, contrôle de complétude, bilan avec grille, '
  + 'publication et retrait sans redéploiement, nouvelle version avec média remplacé, ancien élève sur son fichier, brouillons inaccessibles.');

// --- Bilan, examen blanc, productions privées et corrections (incrément 6) ---------------------------------
const choice = (id, right = 'a') => ({ id, prompt: `Question ${id} ?`, moduleRef: null, options: [
  { id: 'a', label: 'Réponse A', correct: right === 'a' }, { id: 'b', label: 'Réponse B', correct: right === 'b' }] });
// L'exercice du module travaille aussi l'oral : il sera proposé en révision si l'oral reste sous le seuil.
const examModules = demoContent(2).modules.map((module) => ({ ...module, activities: module.activities.map((activity) =>
  activity.id === 'demo-quiz' ? { ...activity, competences: ['lecture', 'expression-orale'] } : activity) }));
const examContent = { ...demoContent(2), modules: examModules, assessments: [
  { kind: 'midterm', title: `Bilan ${DEMO}`, description: 'Lecture des modules travaillés.', parts: [
    { id: 'lecture', competence: 'lecture', mode: 'closed', title: 'Lecture', instructions: 'Lisez puis répondez.',
      questions: [choice('m1'), choice('m2', 'b')], criteria: [], placements: [] }] },
  { kind: 'final', title: `Examen blanc ${DEMO}`, description: 'Lecture, écrit et oral.', parts: [
    { id: 'lecture', competence: 'lecture', mode: 'closed', title: 'Lecture', instructions: 'Répondez aux questions.',
      questions: [choice('l1'), choice('l2', 'b')], criteria: [], placements: [] },
    { id: 'ecrit', competence: 'expression-ecrite', mode: 'written', title: 'Écrire une commande',
      instructions: 'Commandez un bretzel par écrit.', questions: [], placements: [],
      criteria: [{ id: 'clarte', label: 'La demande est claire', maxPoints: 5 }, { id: 'langue', label: 'La langue est correcte', maxPoints: 5 }] },
    { id: 'oral', competence: 'expression-orale', mode: 'oral', title: 'Commander à l’oral',
      instructions: 'Enregistrez votre commande.', questions: [], placements: [],
      criteria: [{ id: 'aisance', label: 'Aisance', maxPoints: 10 }] }] },
] };
await put(`/catalogue/levels/${demoLevel}`, staffToken, demoSettings(null));
const examVersion = await post(`/catalogue/levels/${demoLevel}/versions`, staffToken, { fromVersionId: demoNext.id }, 201);
assert.equal((await put(`/catalogue/versions/${examVersion.id}`, staffToken, examContent)).checks.publishable, true);
await post(`/catalogue/versions/${examVersion.id}/publish`, staffToken);
assert.ok((await api('/levels', learnerToken)).some((level) => level.code === DEMO), 'Le niveau republié réapparaît pour les élèves');

const enrollmentOf = async (token) => (await api('/learning/enrollment', token));
const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(2_044, 7)]);
const record = async (exam, token) => {
  const reservation = await post(`/assessments/exams/${exam.id}/recordings`, token, { partId: 'oral', mimeType: 'audio/webm', size: webm.length });
  assert.equal(reservation.status, 'pending');
  const sent = await fetch(reservation.uploadUrl, { method: 'POST', body: webm, signal: AbortSignal.timeout(12_000),
    headers: { Authorization: `Bearer ${token}`, apikey: local.publishable, 'Content-Type': 'audio/webm', 'x-upsert': 'false' } });
  assert.ok(sent.ok, 'L’enregistrement part directement dans l’espace privé des productions');
  return { reservation, exam: await post(`/assessments/exams/${exam.id}/recordings/${reservation.id}/finalize`, token) };
};
const submitExam = (exam, token, key = randomUUID()) => api(`/assessments/exams/${exam.id}/submit`, token, {
  method: 'POST', body: {}, headers: { 'Idempotency-Key': key } });

// Examen accompagné : l'élève passe le bilan puis l'examen blanc, son professeur référent corrige.
const examLearner = await createAccount('eleve-examen', 'learner', teacher.id);
const examGoal = await post('/learning/enrollments', teacher.token,
  { learnerId: examLearner.id, trackVersionId: examVersion.id, startLevel: 'B2', template: 'intensive', startDate: inDays(1) }, 201);
await post(goalPath(examGoal.id, 'proposal/validate'), teacher.token, { number: examGoal.proposal.number });
assert.deepEqual(await api(`/assessments/exams?enrollmentId=${examGoal.id}`, examLearner.token), []);
await post('/assessments/exams', teacher.token, { enrollmentId: examGoal.id, kind: 'midterm' }, 403);
const midterm = await post('/assessments/exams', examLearner.token, { enrollmentId: examGoal.id, kind: 'midterm' }, 201);
assert.ok(!JSON.stringify(midterm.definition).includes('correct'), 'Le corrigé ne part pas vers l’élève');
assert.equal((await post('/assessments/exams', examLearner.token, { enrollmentId: examGoal.id, kind: 'midterm' })).id, midterm.id,
  'Rouvrir le bilan reprend la tentative en cours');
await put(`/assessments/exams/${midterm.id}/answers`, examLearner.token, { answers: { lecture: { m1: 'z' } } }, 400);
await put(`/assessments/exams/${midterm.id}/answers`, examLearner.token, { answers: { lecture: { m1: 'a', m2: 'a' } } });
assert.deepEqual((await api(`/assessments/exams/${midterm.id}`, examLearner.token)).answers, { lecture: { m1: 'a', m2: 'a' } },
  'La progression est enregistrée dans la tentative');
const midtermKey = randomUUID();
const midtermResult = await submitExam(midterm, examLearner.token, midtermKey);
assert.equal(midtermResult.status, 'graded', 'Un bilan sans production est corrigé immédiatement');
assert.equal(midtermResult.result.decision, 'completed');
assert.deepEqual(midtermResult.result.scores.lecture, { points: 1, max: 2, percent: 50 });
assert.ok(midtermResult.result.review.some((item) => item.activityId === 'demo-lecon'), 'Les activités de lecture sont à revoir');
assert.equal((await submitExam(midterm, examLearner.token, midtermKey)).submittedAt, midtermResult.submittedAt, 'La remise rejouée ne compte qu’une fois');
await post('/assessments/exams', examLearner.token, { enrollmentId: examGoal.id, kind: 'midterm' }, 409);
const midtermSlot = (await enrollmentOf(examLearner.token)).sessions.flatMap((session) => session.activities)
  .find((activity) => activity.id === 'bilan-intermediaire');
assert.equal(midtermSlot.status, 'completed', 'La remise termine le créneau du bilan dans le calendrier');

const final = await post('/assessments/exams', examLearner.token, { enrollmentId: examGoal.id, kind: 'final' }, 201);
assert.ok(final.dueAt, 'L’examen blanc reprend l’échéance de son créneau');
const missing = await api(`/assessments/exams/${final.id}/submit`, examLearner.token, {
  method: 'POST', body: {}, headers: { 'Idempotency-Key': randomUUID() }, status: 409 });
assert.match(missing.message, /production écrite/);
await put(`/assessments/exams/${final.id}/answers`, examLearner.token,
  { answers: { lecture: { l1: 'a', l2: 'b' } }, texts: { ecrit: 'Guten Tag, ich hätte gern eine Brezel, bitte.' } });
await post(`/assessments/exams/${final.id}/recordings`, examLearner.token, { partId: 'ecrit', mimeType: 'audio/webm', size: 10 }, 400);
await post(`/assessments/exams/${final.id}/recordings`, examLearner.token, { partId: 'oral', mimeType: 'video/mp4', size: 10 }, 400);
const intruderUpload = await post(`/assessments/exams/${final.id}/recordings`, examLearner.token, { partId: 'oral', mimeType: 'audio/webm', size: webm.length });
const intrusion = await fetch(intruderUpload.uploadUrl, { method: 'POST', body: webm,
  headers: { Authorization: `Bearer ${learnerToken}`, apikey: local.publishable, 'Content-Type': 'audio/webm' } });
assert.ok(!intrusion.ok, 'Un autre élève ne peut pas déposer dans l’envoi réservé');
const recorded = await record(final, examLearner.token);
const ownRecording = recorded.exam.recordings.find((recording) => recording.partId === 'oral');
assert.equal(ownRecording.productionId, recorded.reservation.id);
assert.deepEqual(Buffer.from(await (await fetch(ownRecording.url)).arrayBuffer()), webm, 'L’élève réécoute son enregistrement');
await api(`/assessments/exams/${final.id}`, otherTeacher.token, { status: 403 });
await api(`/assessments/exams/${final.id}`, learnerToken, { status: 403 });
const submitted = await submitExam(final, examLearner.token);
assert.equal(submitted.status, 'submitted');
assert.equal(submitted.onTime, true);
assert.equal((await enrollmentOf(examLearner.token)).goal.status, 'awaiting_grading');
await post(`/assessments/exams/${final.id}/recordings`, examLearner.token, { partId: 'oral', mimeType: 'audio/webm', size: webm.length }, 409);
// Replanifier un objectif en attente de correction le garde en attente : plan_validated porte l'état (EVO-042).
const gradingReplan = await put(goalPath(examGoal.id, 'availability'), teacher.token, { days: intensive.days, targetDate: null });
assert.equal(gradingReplan.validatable, true);
const gradingReplanned = await post(goalPath(examGoal.id, 'proposal/validate'), teacher.token, { number: gradingReplan.number });
assert.equal(gradingReplanned.goal.status, 'awaiting_grading', 'La replanification garde l’attente de correction');
assert.equal(localQuery(local.container, `select data->>'goalStatus' from learning.outbox_events
  where type = 'learning.plan_validated' and data->>'enrollmentId' = '${examGoal.id}' order by sequence desc limit 1;`),
  'awaiting_grading', 'plan_validated porte l’état de l’objectif');

// File des corrections : le référent voit la remise, le professeur tiers et le correcteur d'un autre élève non.
assert.ok((await api('/assessments/grading', teacher.token)).some((item) => item.id === final.id));
assert.ok(!(await api('/assessments/grading', otherTeacher.token)).some((item) => item.id === final.id));
assert.ok(!(await api('/assessments/grading', staffToken)).some((item) => item.id === final.id));
await post(`/assessments/exams/${final.id}/grading`, otherTeacher.token, { parts: {} }, 403);
const toGrade = await api(`/assessments/exams/${final.id}`, teacher.token);
assert.equal(toGrade.canGrade, true);
assert.equal(toGrade.texts.ecrit, 'Guten Tag, ich hätte gern eine Brezel, bitte.');
assert.deepEqual(toGrade.closedScores.lecture, { points: 2, max: 2, percent: 100 });
const teacherRecording = toGrade.recordings.find((recording) => recording.partId === 'oral');
assert.ok((await fetch(teacherRecording.url)).ok, 'Le professeur référent écoute la production orale');

// Remise à temps corrigée après l'échéance : elle reste à temps.
localSql(local.container, `update assessment.exam_attempts set submitted_at = now() - interval '2 days', due_at = now() - interval '1 day'
  where id = '${final.id}';`);
await post(`/assessments/exams/${final.id}/grading`, teacher.token,
  { parts: { ecrit: { points: { clarte: 6, langue: 3 } }, oral: { points: { aisance: 2 } } } }, 400);
const graded = await post(`/assessments/exams/${final.id}/grading`, teacher.token, {
  parts: { ecrit: { points: { clarte: 4, langue: 3 }, comment: 'Demande claire.' }, oral: { points: { aisance: 2 }, comment: 'Travaillez l’aisance.' } },
  feedback: 'Reprenez les dialogues du module avant une nouvelle tentative.' });
assert.equal(graded.status, 'graded');
assert.equal(graded.result.decision, 'to_consolidate', 'Une compétence trop faible empêche la validation');
assert.equal(graded.onTime, true, 'Remise à temps, corrigée après l’échéance');
assert.ok(new Date(graded.result.gradedAt) > new Date(graded.dueAt));
assert.deepEqual(graded.result.scores['expression-orale'], { points: 2, max: 10, percent: 20 });
await post(`/assessments/exams/${final.id}/grading`, teacher.token, { parts: {} }, 409);
assert.equal((await enrollmentOf(examLearner.token)).goal.status, 'to_consolidate');
const learnerView = await api(`/assessments/exams/${final.id}`, examLearner.token);
assert.equal(learnerView.result.comments.oral, 'Travaillez l’aisance.');
assert.ok(learnerView.result.review.length > 0, 'L’élève voit les activités à retravailler');

// Nouvelle tentative après un résultat à consolider ; l'historique garde la première.
const retry = await post('/assessments/exams', examLearner.token, { enrollmentId: examGoal.id, kind: 'final' }, 201);
assert.equal(retry.number, 2);
const examHistory = await api(`/assessments/exams?enrollmentId=${examGoal.id}`, teacher.token);
assert.deepEqual(examHistory.filter((item) => item.kind === 'final').map((item) => [item.number, item.status, item.decision]),
  [[2, 'in_progress', null], [1, 'graded', 'to_consolidate']]);
await api(`/assessments/exams?enrollmentId=${examGoal.id}`, otherTeacher.token, { status: 403 });

// Examen autonome : le correcteur désigné (permission Correction) corrige ; le professeur tiers est refusé.
const examAutonomous = await createAccount('autonome-examen', 'learner', null);
await put(`/admin/users/${staff.id}/permissions`, admin.token, { permissions: ['catalogue', 'correction'] });
await put(`/admin/users/${examAutonomous.id}/reviewer`, admin.token, { reviewerId: staff.id });
const autoGoal = await post('/learning/enrollments', admin.token,
  { learnerId: examAutonomous.id, trackVersionId: examVersion.id, startLevel: 'B2', template: 'intensive', startDate: inDays(1) }, 201);
await post(goalPath(autoGoal.id, 'proposal/validate'), examAutonomous.token, { number: autoGoal.proposal.number });
const autoFinal = await post('/assessments/exams', examAutonomous.token, { enrollmentId: autoGoal.id, kind: 'final' }, 201);
await put(`/assessments/exams/${autoFinal.id}/answers`, examAutonomous.token,
  { answers: { lecture: { l1: 'a', l2: 'b' } }, texts: { ecrit: 'Ich möchte zwei Brezeln.' } });
await record(autoFinal, examAutonomous.token);
await submitExam(autoFinal, examAutonomous.token);
assert.ok((await api('/assessments/grading', staffToken)).some((item) => item.id === autoFinal.id), 'Le correcteur désigné voit la remise');
assert.ok(!(await api('/assessments/grading', teacher.token)).some((item) => item.id === autoFinal.id));
await api(`/assessments/exams/${autoFinal.id}`, teacher.token, { status: 403 });
const reviewerView = await api(`/assessments/exams/${autoFinal.id}`, staffToken);
assert.ok((await fetch(reviewerView.recordings[0].url)).ok, 'Le correcteur désigné écoute la production orale');
const validated = await post(`/assessments/exams/${autoFinal.id}/grading`, staffToken, {
  parts: { ecrit: { points: { clarte: 5, langue: 4 } }, oral: { points: { aisance: 8 } } }, feedback: 'Très bien.' });
assert.equal(validated.result.decision, 'validated');
assert.equal((await enrollmentOf(examAutonomous.token)).goal.status, 'validated');
// Le niveau de démonstration est retiré pour la suite : seuls A1, A2 et B1 restent publiés ; les inscrits gardent leur version.
await post(`/catalogue/versions/${examVersion.id}/retire`, staffToken);
await put(`/catalogue/levels/${demoLevel}`, staffToken, demoSettings('b2'));
assert.ok(!(await api('/levels', learnerToken)).some((level) => level.code === DEMO), 'Le niveau de démonstration retiré n’est plus proposé');
console.log('Recette des évaluations réussie · bilan corrigé immédiatement, examen blanc avec écrit et oral privé, remise idempotente, '
  + 'file et grille du référent, remise à temps corrigée après l’échéance, résultat à consolider puis nouvelle tentative, '
  + 'correcteur désigné d’un élève autonome, refus d’accès des tiers.');

// --- Suivi : événements, alertes, relance, reprise et clôture (incrément 7) -------------------------------
const trackingJobs = process.env.LINGUACAP_SMOKE_TRACKING ?? 'http://127.0.0.1:8086';
const internalSecret = readFileSync(join(tmpdir(), 'linguacap-recette-secret'), 'utf8').trim();
/** EVO-129 : un tiers ne lit ni n'écrit dans un groupe (404, sans rien révéler, ou 403). */
const expectRefused129 = async (raw, path, token) => {
  const read = await raw(path, token);
  assert.ok([403, 404].includes(read.status), `GET ${path} refusé (${read.status})`);
  const write = await raw(path, token, { method: 'POST', body: { text: 'Bonjour', clientId: randomUUID() } });
  assert.ok([403, 404].includes(write.status), `POST ${path} refusé (${write.status})`);
};
const runJob = async (kind = 'sync', { allowErrors = false } = {}) => {
  const result = await json(`${trackingJobs}/v1/internal/tracking/jobs/${kind}`, {
    method: 'POST', headers: { 'X-Linguacap-Internal': internalSecret } });
  // V4 : les nouveaux événements (exercise_flagged, mission_submitted, mission_reviewed) ne bloquent jamais le suivi.
  if (!allowErrors) assert.deepEqual(result.errors ?? {}, {}, `Le suivi traite tous les événements (${kind})`);
  return result;
};
// Accord à l'analyse d'utilisation (plan des écoles §9) : sans lui, un compte est écarté des indicateurs. Les comptes de
// la recette l'accordent ici avant chaque lecture d'indicateurs ; le bloc « Accord à l'analyse » vérifie l'exclusion.
const consentAll = () => localSql(local.container, `update identity.profiles set analytics_consent = true,
  analytics_consent_at = coalesce(analytics_consent_at, now()) where not analytics_consent and status <> 'erased';`);
await json(`${trackingJobs}/v1/internal/tracking/jobs/sync`, { method: 'POST', status: 403 });
const firstRun = await runJob();
assert.ok(firstRun.imported > 0, 'Les événements des services sont importés');
assert.deepEqual(firstRun.errors, {});
const sequences = (producer) => Number(localQuery(local.container,
  `select last_sequence from tracking.checkpoints where producer = '${producer}';`));
// Point de reprise (transaction, séquence) : le dernier événement servi dans l'ordre (tx, sequence) (EVO-042).
const checkpoint = (producer) => localQuery(local.container,
  `select last_tx || ':' || last_sequence from tracking.checkpoints where producer = '${producer}';`);
const lastEvent = (producer) => localQuery(local.container,
  `select tx || ':' || sequence from ${producer}.outbox_events order by tx desc, sequence desc limit 1;`);
for (const producer of ['identity', 'learning', 'assessment']) {
  assert.equal(checkpoint(producer), lastEvent(producer), `Le point de reprise suit le dernier événement lu (${producer})`);
}
assert.equal((await runJob()).imported, 0, 'Un second passage ne réimporte rien');

// Un événement validé en retard par une transaction concurrente n'est jamais sauté. Deux sessions psql : la lente prend
// le plus petit numéro puis attend 6 s avant de valider ; la rapide valide aussitôt.
const probeEvent = (label) => `insert into learning.outbox_events (id, type, subject_kind, subject_id, learner_id, data)
  values (gen_random_uuid(), 'learning.recette_concurrence', 'path', '${label}-${suffix}', '${teacher.id}', '{"probe": "${label}"}');`;
const probesImported = () => localQuery(local.container, `select coalesce(string_agg(subject_id, ',' order by subject_id), '')
  from tracking.event_log where type = 'learning.recette_concurrence' and subject_id like '%-${suffix}';`);
const slowSession = spawn('docker', ['exec', '-i', local.container, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-q',
  '-v', 'ON_ERROR_STOP=1'], { stdio: ['pipe', 'ignore', 'inherit'] });
const slowDone = new Promise((resolve, reject) => slowSession.on('exit',
  (code) => (code === 0 ? resolve() : reject(new Error(`La transaction lente a échoué (code ${code})`)))));
slowSession.stdin.end(`begin;\n${probeEvent('lente')}\nselect pg_sleep(6);\ncommit;\n`);
const slowSleeping = () => Number(localQuery(local.container,
  "select count(*) from pg_stat_activity where query like 'select pg_sleep(6)%' and pid <> pg_backend_pid();"));
for (let tries = 0; slowSleeping() === 0; tries += 1) {
  assert.ok(tries < 50, 'La transaction lente a pris son numéro');
  await new Promise((resolve) => setTimeout(resolve, 100));
}
localSql(local.container, probeEvent('rapide'));
await runJob();
assert.equal(probesImported(), '', 'Pendant la transaction lente, l’événement rapide attend : aucun numéro n’est dépassé');
await slowDone;
await runJob();
assert.equal(probesImported(), `lente-${suffix},rapide-${suffix}`, 'L’événement validé en retard est importé, sans perte');
assert.equal(localQuery(local.container, `select (select sequence from learning.outbox_events where subject_id = 'lente-${suffix}')
  < (select sequence from learning.outbox_events where subject_id = 'rapide-${suffix}');`), 't',
  'La transaction lente avait le plus petit numéro : l’ancienne lecture « sequence > dernier vu » l’aurait sautée');
assert.equal(checkpoint('learning'), lastEvent('learning'));

const followLearner = async (label) => {
  const account = await createAccount(label, 'learner', teacher.id);
  const goal = await post('/learning/enrollments', teacher.token, goalFor(account.id), 201);
  const plan = await post(goalPath(goal.id, 'proposal/validate'), teacher.token, { number: goal.proposal.number });
  return { ...account, enrollmentId: goal.id, firstSession: plan.sessions[0].id };
};
// La première séance passe dans le passé : le retard s'accumule avant le bilan et l'examen blanc.
const makeLate = (learnerRow) => localSql(local.container, `update tracking.sessions set due_at = now() - interval '10 days'
  where session_id = '${learnerRow.firstSession}';`);
const trackingOf = async (learnerId, token = teacher.token) => (await api('/tracking/overview', token)).learners
  .find((row) => row.learnerId === learnerId).tracking;
const activeAlerts = (enrollmentId) => Number(localQuery(local.container,
  `select count(*) from tracking.alerts where enrollment_id = '${enrollmentId}' and status <> 'closed';`));

const lateLearner = await followLearner('suivi-retard');
await runJob();
assert.equal((await trackingOf(lateLearner.id)).goalStatus, 'active');
assert.equal((await trackingOf(lateLearner.id)).alert, null, 'Un élève à jour n’a pas d’alerte');
makeLate(lateLearner);
const alertRun = await runJob();
assert.ok(alertRun.opened >= 1);
let followed = await trackingOf(lateLearner.id);
assert.equal(followed.alert.status, 'open');
assert.equal(followed.lateSessions, 1);
assert.match(followed.alert.reason, /approche avec du retard/);
await runJob();
assert.equal(activeAlerts(lateLearner.enrollmentId), 1, 'Un second contrôle met l’alerte à jour sans la dupliquer');

// Relance depuis l'alerte, puis première activité de reprise.
const relance = await post('/tracking/messages', teacher.token,
  { learnerId: lateLearner.id, text: 'On reprend ensemble cette semaine ?', alertId: followed.alert.id });
assert.equal(relance.alertId, followed.alert.id);
// P2 : la réponse de l'élève dans le fil de son professeur n'est pas un encouragement (reprise et indicateurs inchangés).
const learnerReply = await post(`/messages/threads/${lateLearner.id}/teacher`, lateLearner.token,
  { text: 'D’accord, je reprends demain.', clientId: randomUUID() }, 201);
assert.equal(learnerReply.authorRole, 'learner');
assert.ok((await api('/tracking/messages', lateLearner.token)).some((message) => message.id === relance.id), 'L’élève voit l’encouragement');
const lateSession = `/learning/sessions/${lateLearner.firstSession}`;
const lateDetail = await api(lateSession, lateLearner.token);
for (const activity of lateDetail.activities) {
  const progressPath = `${lateSession}/activities/${activity.id}/progress`;
  if (activity.kind === 'exercise') {
    const answers = Object.fromEntries(activity.questions.map((question) => [question.id, question.options[0].id]));
    await put(progressPath, lateLearner.token, { state: { answers } });
    const grade = await api('/assessments/quiz', lateLearner.token, { method: 'POST', headers: { 'Idempotency-Key': randomUUID() },
      body: { lessonId: activity.lesson.id, answers, sessionId: lateLearner.firstSession, activityId: activity.id } });
    await put(progressPath, lateLearner.token, { completed: true, attemptId: grade.id });
  } else if (activity.kind !== 'assessment') {
    await put(progressPath, lateLearner.token, { completed: true });
  }
}
const closingRun = await runJob();
assert.ok(closingRun.closed >= 1);
followed = await trackingOf(lateLearner.id);
assert.equal(followed.alert, null, 'L’alerte se clôt quand le retard est rattrapé');
assert.equal(followed.lateSessions, 0);
assert.equal(followed.sessionsCompleted, 1);
assert.ok(followed.lastActivityAt, 'La dernière activité pédagogique est connue');
const relanceVue = (await api(`/tracking/messages?learnerId=${lateLearner.id}`, teacher.token)).find((message) => message.id === relance.id);
assert.ok(relanceVue.resumedAt, 'La reprise après encouragement est enregistrée');
assert.ok(!(await api(`/tracking/messages?learnerId=${lateLearner.id}`, teacher.token)).some((message) => message.id === learnerReply.id),
  'La réponse de l’élève reste hors des encouragements');
const sheet = await api(`/tracking/learners/${lateLearner.id}`, teacher.token);
assert.equal(sheet.tracking.alerts[0].status, 'closed');
assert.ok(sheet.tracking.alerts[0].encouragedAt);
assert.ok(sheet.tracking.sessions.length > 1);
assert.ok(sheet.freshness.syncedAt, 'La fiche indique la fraîcheur du suivi');

// Un événement arrivé tard ne remplace pas un état plus récent.
localSql(local.container, `insert into learning.outbox_events (id, type, occurred_at, subject_kind, subject_id, learner_id, data)
  values (gen_random_uuid(), 'learning.goal_status_changed', now() - interval '1 day', 'goal', '${lateLearner.enrollmentId}',
          '${lateLearner.id}', '{"enrollmentId": "${lateLearner.enrollmentId}", "goalStatus": "to_consolidate"}');`);
assert.equal((await runJob()).imported, 1);
assert.equal((await trackingOf(lateLearner.id)).goalStatus, 'active', 'L’état le plus récent reste en place');

// Parcours mis en pause : l'alerte est suspendue, sans relance.
const pausedLearner = await followLearner('suivi-pause');
await runJob();
makeLate(pausedLearner);
await runJob();
assert.equal((await trackingOf(pausedLearner.id)).alert.status, 'open');
await post(goalPath(pausedLearner.enrollmentId, 'pause'), teacher.token, {});
await runJob();
const pausedTracking = await trackingOf(pausedLearner.id);
assert.equal(pausedTracking.goalStatus, 'paused');
assert.equal(pausedTracking.alert.status, 'suspended', 'L’alerte est suspendue pendant la pause');
// En pause, seules les séances échues avant la pause sont en retard ; pas d'échéance tant que la reprise n'est pas prévue.
localSql(local.container, `update tracking.sessions s set due_at = g.status_at + (now() - g.status_at) / 2
  from tracking.goals g where g.enrollment_id = s.enrollment_id and s.session_id = (select session_id from tracking.sessions
    where enrollment_id = '${pausedLearner.enrollmentId}' and not superseded and session_id <> '${pausedLearner.firstSession}'
    order by due_at limit 1);`);
const pausedNow = await trackingOf(pausedLearner.id);
assert.equal(pausedNow.lateSessions, 1, 'La séance échue pendant la pause ne compte pas en retard');
assert.equal(pausedNow.nextDueAt, null, 'Pas d’échéance tant que la reprise n’est pas prévue');
// Reprise prévue visible dans le Suivi (EVO-042) ; l'objectif reste en pause jusqu'à la validation du planning de reprise.
const pauseResumeDate = inDays(1);
const pausedResume = await post(goalPath(pausedLearner.enrollmentId, 'resume'), teacher.token, { resumeDate: pauseResumeDate });
assert.equal(localQuery(local.container, `select data->>'goalStatus' || ' ' || (data->>'resumeDate') from learning.outbox_events
  where type = 'learning.goal_resumed' and data->>'enrollmentId' = '${pausedLearner.enrollmentId}' order by sequence desc limit 1;`),
  `paused ${pauseResumeDate}`, 'Apprentissage annonce la reprise prévue (learning.goal_resumed)');
await runJob();
let resumeTracking = await trackingOf(pausedLearner.id);
assert.equal(resumeTracking.goalStatus, 'paused', 'L’objectif reste en pause jusqu’à la validation du planning de reprise');
assert.equal(resumeTracking.resumeDate, pauseResumeDate, 'La date de reprise est visible dans le suivi');
assert.equal(resumeTracking.lateSessions, 1, 'L’annonce de la reprise ne déplace pas l’instant de la pause');
assert.ok(resumeTracking.nextDueAt, 'La prochaine échéance devient la reprise prévue');
assert.equal(resumeTracking.alert.status, 'suspended');

// Reprise après coupure et reconstruction : relire depuis le début ne double rien ; la projection se reconstruit.
localSql(local.container, "update tracking.checkpoints set last_tx = 0, last_sequence = 0 where producer = 'learning';");
assert.equal((await runJob()).imported, 0, 'Les événements déjà traités sont dédupliqués par identifiant');
assert.equal(checkpoint('learning'), lastEvent('learning'));
const rebuilt = await runJob('rebuild');
assert.equal(rebuilt.imported, Number(localQuery(local.container, 'select count(*) from tracking.event_log;')));
const afterRebuild = await trackingOf(lateLearner.id);
assert.equal(afterRebuild.sessionsCompleted, 1);
assert.equal(afterRebuild.goalStatus, 'active');
assert.equal(afterRebuild.alert, null);
assert.equal((await trackingOf(pausedLearner.id)).alert.status, 'suspended');
assert.equal((await trackingOf(pausedLearner.id)).resumeDate, pauseResumeDate, 'La reconstruction retrouve la reprise prévue');
assert.ok((await api(`/tracking/messages?learnerId=${lateLearner.id}`, teacher.token)).find((message) => message.id === relance.id).resumedAt,
  'La reconstruction retrouve la reprise après encouragement');
// Le planning de reprise validé reprend l'objectif dans le suivi.
assert.equal(pausedResume.validatable, true);
const resumedPlan = await post(goalPath(pausedLearner.enrollmentId, 'proposal/validate'), teacher.token, { number: pausedResume.number });
assert.equal(resumedPlan.goal.status, 'active');
await runJob();
resumeTracking = await trackingOf(pausedLearner.id);
assert.equal(resumeTracking.goalStatus, 'active', 'Le planning de reprise validé reprend l’objectif dans le suivi');
assert.equal(resumeTracking.resumeDate, null);
await api('/tracking/overview', staffToken, { status: 403 });
console.log('Recette du suivi réussie · import par lots avec point de reprise, déduplication, retard et alerte, second contrôle '
  + 'sans doublon, relance liée à l’alerte, reprise puis clôture, événement tardif, pause suspendant l’alerte, reconstruction.');

// --- Indicateurs administrateur (incrément 8) ---------------------------------------------------------------
// Les règles de calcul sont vérifiées sur un jeu fictif calculé à l'avance (KpiRulesTest) ; la recette contrôle
// l'accès réservé, les filtres, les effectifs et les groupes vides sur les données du pilote.
await api('/tracking/kpis', teacher.token, { status: 403 });
await api('/tracking/kpis', staffToken, { status: 403 });
await api('/tracking/kpis', learnerToken, { status: 403 });
await api('/tracking/kpis?kind=autre', admin.token, { status: 400 });
await api('/tracking/kpis?inconnu=1', admin.token, { status: 400 });
await api('/tracking/kpis?from=2026-02-31', admin.token, { status: 400 });
await runJob();
const horizon = `?from=${inDays(-1)}&to=${inDays(120)}`;
consentAll();
const dashboard = await api('/tracking/kpis' + horizon, admin.token);
const teacherKpis = dashboard.teacherOnboarding;
assert.ok(teacherKpis.teachers >= 2 && teacherKpis.byLanguage.de >= 2 && teacherKpis.byLevel.A1 >= 2);
assert.ok(teacherKpis.byAvailability.yes >= 1 && teacherKpis.byAvailability.no >= 1);
assert.ok(teacherKpis.byCourseMode.self >= 1 && teacherKpis.byCourseMode.linguacap >= 1);
assert.ok(teacherKpis.byMaxLearners['12'] >= 2 && teacherKpis.byGradingDelayHours['48'] >= 2);
assert.ok(teacherKpis.trend.some(day => /^\d{4}-\d{2}-\d{2}$/.test(day.date) && day.responses >= 1));
assert.ok(teacherKpis.trend.some(day => day.accepting >= 1 && day.self >= 1));
assert.ok(teacherKpis.trend.some(day => day.notAccepting >= 1 && day.linguacap >= 1));
assert.ok(dashboard.goals >= 4, 'Les parcours de la recette sont retenus');
assert.ok(dashboard.activeLearnersTotal >= 2, 'Les activités pédagogiques comptent les élèves actifs');
assert.ok(dashboard.activeLearners.length >= 1);
assert.ok(dashboard.goalsValidated.denominator >= 1);
assert.ok(dashboard.goalsValidated.numerator >= 1, 'L’examen blanc validé à temps compte à l’échéance');
assert.ok(dashboard.freshness.syncedAt, 'Le tableau de bord indique la fraîcheur des données');
for (const rate of [dashboard.activation, dashboard.sessionsOnTime, dashboard.goalsValidated, dashboard.resumption]) {
  assert.ok(rate.numerator <= rate.denominator);
  assert.equal(rate.rate, rate.denominator === 0 ? null : Math.round(1000 * rate.numerator / rate.denominator) / 10);
}
const autonomousKpis = await api('/tracking/kpis' + horizon + '&kind=autonomous', admin.token);
const accompaniedKpis = await api('/tracking/kpis' + horizon + '&kind=accompanied', admin.token);
assert.equal(autonomousKpis.goals + accompaniedKpis.goals, dashboard.goals, 'Parcours accompagnés et autonomes se partagent le total');
assert.ok(autonomousKpis.goalsValidated.numerator >= 1, 'L’élève autonome validé par son correcteur compte parmi les autonomes');
const emptyGroup = await api('/tracking/kpis' + horizon + '&level=B2', admin.token);
assert.equal(emptyGroup.goals, 0);
assert.equal(emptyGroup.goalsValidated.rate, null, 'Un groupe vide ne produit pas de taux');
console.log('Recette des indicateurs réussie · accès réservé à l’administration, filtres contrôlés, effectifs, '
  + 'parcours accompagnés et autonomes, groupe vide et fraîcheur.');

// --- Traces métier pour Suivi ---------------------------------------------------------------------------
const events = localQuery(local.container, `select string_agg(distinct type, ',' order by type) from identity.outbox_events
  where learner_id = '${learner.id}' or subject_id in ('${invite.id}', '${first.id}');`).split(',');
for (const type of ['identity.account_activated', 'identity.invitation_cancelled', 'identity.invitation_sent', 'identity.teacher_assigned']) {
  assert.ok(events.includes(type), `Événement ${type} enregistré`);
}

localSql(local.container, readFileSync(new URL('db-isolation.sql', import.meta.url), 'utf8'));
console.log('Recette des comptes réussie · premier admin, invitations, réémission, annulation, expiration, équipe et permissions, '
  + 'correcteur, réaffectation, désactivation, événements et isolation des rôles SQL.');

// --- Contenus A1, A2, B1 (et B2) : import, publication, parcours intensif accompagné et parcours autonome (incrément 9) ---
const { importContent } = await import('../content/import-content.mjs');
const { availableLevels, loadLevel, loadPlacement } = await import('../content/content-lib.mjs');
// EVO-128 : forme importée d'une consigne (français dans prompt, allemand dans promptDe).
const { consigneFields } = await import('../content/consignes-lib.mjs');
const importedPrompt = (source) => consigneFields('prompt', source.prompt);
// Cours B, phase 2 : dès que content/de/b2 est construit (génération G2), le B2 est importé et publié comme les autres
// niveaux ; avant, il reste au catalogue en brouillon et les attentes « B2 non publié » s'appliquent.
const hasB2 = availableLevels().includes('b2');
const builtLevels = hasB2 ? ['a1', 'a2', 'b1', 'b2'] : ['a1', 'a2', 'b1'];
const publishedCodes = builtLevels.map((id) => id.toUpperCase());
const listedCodes = `${publishedCodes.slice(0, -1).join(', ')} et ${publishedCodes.at(-1)}`;
assert.deepEqual(availableLevels(), builtLevels, `Contenus construits : ${listedCodes} (content/de, générations des lots S3 et S5)`);
const contentA1 = loadLevel('a1');
const contentA2 = loadLevel('a2');
const contentB1 = loadLevel('b1');
const contentB2 = hasB2 ? loadLevel('b2') : null;
const importState = join(tmpdir(), `linguacap-import-${suffix}.json`);
const importStarted = Date.now();
const imported = await importContent({ api: gateway + '/api/v1', token: staffToken, publishable: local.publishable,
  publish: true, statePath: importState, log: () => {} });
const importSeconds = Math.round((Date.now() - importStarted) / 1000);
assert.deepEqual(imported.map((result) => [result.levelId, result.published]), builtLevels.map((id) => [id, true]),
  `Import et publication de ${listedCodes}`);
const reimported = await importContent({ api: gateway + '/api/v1', token: staffToken, publishable: local.publishable,
  publish: true, statePath: importState, log: () => {} });
assert.ok(reimported.every((result) => result.unchanged), 'Un second import reconnaît les médias et les versions déjà publiés');
await post(`/catalogue/versions/${imported[0].versionId}/publish`, staffToken, {}, 409);

const contentTracks = await api('/tracks', teacher.token);
const trackA1 = contentTracks.find((track) => track.levelCode === 'A1');
const trackA2 = contentTracks.find((track) => track.levelCode === 'A2');
const trackB1 = contentTracks.find((track) => track.levelCode === 'B1');
const trackB2 = hasB2 ? contentTracks.find((track) => track.levelCode === 'B2') : null;
assert.equal(trackA1.versionId, imported[0].versionId, 'La version A1 importée est celle proposée à l’attribution');
assert.equal(trackA2.versionId, imported[1].versionId);
assert.equal(trackB1.versionId, imported[2].versionId);
if (hasB2) assert.equal(trackB2?.versionId, imported[3].versionId, 'La version B2 importée est celle proposée à l’attribution');
const activitiesOf = (level) => level.modules.flatMap((module) => module.activities);
for (const [level, result] of [[contentA1, imported[0]], [contentA2, imported[1]], [contentB1, imported[2]],
  ...(hasB2 ? [[contentB2, imported[3]]] : [])]) {
  assert.ok(level.format >= 4, `Contenu V4 importé (${level.levelId})`);
  assert.deepEqual(activitiesOf(level).filter((activity) => activity.id.endsWith('-correction')).map((activity) => activity.id), [],
    'Aucune activité « -correction » : le corrigé s’affiche après la remise');
  assert.deepEqual(level.modules.filter((module) => !module.vocabulary?.length).map((module) => module.id), [], 'Un lexique par module');
  const document = JSON.stringify(await api(`/catalogue/versions/${result.versionId}`, staffToken));
  assert.ok(Buffer.byteLength(document) < 2 * 1024 * 1024, `Document de version sous 2 Mo (${Buffer.byteLength(document)} octets)`);
}
assert.equal(trackA1.activityCount, activitiesOf(contentA1).length);
assert.equal(trackA1.totalMinutes, activitiesOf(contentA1).reduce((sum, activity) => sum + activity.estimatedMinutes, 0));
assert.equal(trackA2.activityCount, activitiesOf(contentA2).length);
assert.equal(trackA2.prerequisiteLevelCode, 'A1', 'Le parcours A2 requiert le niveau A1');
// B1 au format 5 : bloc catalogue appliqué par l'importeur, prérequis A2, missions notées sur grille (4 ou 5 critères, 20 points).
assert.equal(contentB1.format, 5, 'Contenu B1 au format 5');
const b1Level = (await api('/catalogue/levels', staffToken)).find((level) => level.id === 'b1');
assert.deepEqual([b1Level.title, b1Level.position, b1Level.prerequisiteLevelId, b1Level.status],
  [contentB1.catalogue.title, 3, 'a2', 'published'], 'Le niveau B1 du catalogue suit le bloc « catalogue » de level.json');
assert.equal(contentB1.catalogue.position, 3);
assert.equal(trackB1.prerequisiteLevelCode, 'A2', 'Le parcours B1 requiert le niveau A2');
assert.equal(trackB1.activityCount, activitiesOf(contentB1).length);
assert.equal(trackB1.totalMinutes, activitiesOf(contentB1).reduce((sum, activity) => sum + activity.estimatedMinutes, 0));
const b1Document = await api(`/catalogue/versions/${trackB1.versionId}`, staffToken);
const b1Missions = b1Document.modules.flatMap((module) => module.activities).filter((activity) => activity.kind === 'mission');
assert.ok(b1Missions.length >= 24, `Missions B1 : ${b1Missions.length}`);
for (const activity of b1Missions) {
  const criteria = activity.mission.criteria ?? [];
  assert.ok([4, 5].includes(criteria.length) && criteria.reduce((sum, criterion) => sum + criterion.maxPoints, 0) === 20,
    `Mission ${activity.id} : grille de 4 ou 5 critères sur 20 points`);
}
// EVO-128 : la convention « allemand [fr] français » des sources est séparée à l'import (prompt français, promptDe allemand).
for (const activity of b1Document.modules.flatMap((module) => module.activities).filter((item) => item.kind === 'exercise')) {
  for (const question of activity.questions) {
    assert.ok(question.promptDe && !question.prompt.includes('[fr]') && !question.promptDe.includes('[fr'),
      `${activity.id}/${question.id} : énoncé bilingue au catalogue (prompt et promptDe, sans marqueur)`);
  }
}
// B2 au format 5 (phase 2) : position 4 après le B1 prérequis, consignes en allemand avec aide française repliée ([fr?],
// jamais [fr]), missions plus longues (écrit de 1 500 à 3 000 caractères, oral de 120 à 300 s) notées sur grille.
let b2FoldedPrompts = 0;
if (hasB2) {
  assert.equal(contentB2.format, 5, 'Contenu B2 au format 5');
  const b2Level = (await api('/catalogue/levels', staffToken)).find((level) => level.id === 'b2');
  assert.deepEqual([b2Level.title, b2Level.position, b2Level.prerequisiteLevelId, b2Level.status],
    [contentB2.catalogue.title, 4, 'b1', 'published'], 'Le niveau B2 du catalogue suit le bloc « catalogue » de level.json');
  assert.equal(trackB2.prerequisiteLevelCode, 'B1', 'Le parcours B2 requiert le niveau B1');
  assert.equal(trackB2.activityCount, activitiesOf(contentB2).length);
  assert.equal(trackB2.totalMinutes, activitiesOf(contentB2).reduce((sum, activity) => sum + activity.estimatedMinutes, 0));
  const b2Document = await api(`/catalogue/versions/${trackB2.versionId}`, staffToken);
  assert.ok(!JSON.stringify(b2Document).includes('[fr]'), 'Aucune traduction affichée [fr] au B2 : l’aide française est repliée');
  const b2Missions = b2Document.modules.flatMap((module) => module.activities).filter((activity) => activity.kind === 'mission');
  assert.ok(b2Missions.length >= 24, `Missions B2 : ${b2Missions.length}`);
  for (const activity of b2Missions) {
    const criteria = activity.mission.criteria ?? [];
    assert.ok([4, 5].includes(criteria.length) && criteria.reduce((sum, criterion) => sum + criterion.maxPoints, 0) === 20,
      `Mission ${activity.id} : grille de 4 ou 5 critères sur 20 points`);
    const { written, oral } = activity.mission;
    if (written) {
      assert.ok(written.maxChars >= 1500 && written.maxChars <= 3000 && written.minWords >= 100 && written.minWords <= 220,
        `Mission ${activity.id} : écrit B2 (${written.maxChars} caractères, ${written.minWords} mots au moins)`);
    }
    if (oral) assert.ok(oral.maxSeconds >= 120 && oral.maxSeconds <= 300, `Mission ${activity.id} : oral B2 de ${oral.maxSeconds} s`);
  }
  for (const activity of b2Document.modules.flatMap((module) => module.activities).filter((item) => item.kind === 'exercise')) {
    for (const question of activity.questions) if (question.promptDe && !question.prompt.includes('[fr?]')) b2FoldedPrompts++;
  }
  assert.ok(b2FoldedPrompts > 0, 'Des énoncés B2 portent leur version allemande (promptDe), aide française séparée (EVO-128)');
  assert.deepEqual(loadPlacement().tiers.map((tier) => tier.code), ['A1', 'A2', 'B1', 'B2'],
    'Le test de niveau livré avec le B2 a son palier B2 (content/de/placement/placement.json)');
}

// Corrigés lus dans les fichiers de contenu. Diagnostic et examens restent à choix unique : activité → question → bon choix.
// Les exercices (questions typées, répétitions orales) sont répondus par smoke-answers.mjs à partir du contenu et de la vue.
const keyOf = (questions) => Object.fromEntries((questions ?? []).map((question) =>
  [question.id, question.options.find((option) => option.correct).id]));
const contentActivities = new Map([...activitiesOf(contentA1), ...activitiesOf(contentA2), ...activitiesOf(contentB1),
  ...(hasB2 ? activitiesOf(contentB2) : [])].map((activity) => [activity.id, activity]));
const sourceOf = (activity) => {
  const source = contentActivities.get(activity.contentActivityId ?? activity.id);
  assert.ok(source, `Contenu connu pour ${activity.id}`);
  return source;
};
const diagnosticAnswers = (level, mastered) => Object.fromEntries(level.diagnostic.questions.map((question) =>
  [question.id, question.options.find((option) => option.correct === mastered.includes(question.moduleRef)).id]));
/** Dépôt direct d'un enregistrement (répétition ou mission) dans l'espace privé des productions, avec le jeton de l'élève. */
const uploadRecording = (token) => async (reservation) => {
  if (!reservation.uploadUrl) return;
  const sent = await fetch(reservation.uploadUrl, { method: 'POST', body: webm, signal: AbortSignal.timeout(12_000),
    headers: { Authorization: `Bearer ${token}`, apikey: local.publishable, 'Content-Type': 'audio/webm', 'x-upsert': 'false' } });
  assert.ok(sent.ok, `Dépôt de l’enregistrement · HTTP ${sent.status}`);
};
/** Questions servies sans corrigé dans toutes les activités d'une séance ou d'une bibliothèque. */
const assertNoLeak = (activities, label) => assert.deepEqual(activities.flatMap((activity) => leaks(activity.questions)
  .map((path) => `${activity.id}${path}`)), [], `${label} : aucune clé de corrigé dans les questions servies`);
/**
 * Fait une séance comme un élève : exercices remis par /assessments/exercises (répétitions orales comprises, corrigé
 * entièrement juste avec une explication par question), missions écrites, enregistrées, cochées et envoyées, leçons et
 * révisions terminées. Renvoie la séance relue et les missions envoyées.
 */
const workSession = async (sessionId, token) => {
  const path = `/learning/sessions/${sessionId}`;
  const session = await api(path, token);
  assertNoLeak(session.activities, `Séance ${sessionId}`);
  const missions = [];
  for (const activity of session.activities) {
    const progress = `${path}/activities/${activity.id}/progress`;
    if (activity.kind === 'exercise') {
      const { answers, roundId } = await answerActivity({ api, token, content: sourceOf(activity), view: activity,
        lessonId: activity.lesson.id, sessionId, activityId: activity.id });
      await put(progress, token, { state: { answers, roundId } });
      const result = await submitExercise({ api, token, lessonId: activity.lesson.id, roundId, answers, sessionId, activityId: activity.id });
      assertAllRight(result, activity.id);
      await put(progress, token, { completed: true, attemptId: result.grade.id });
    } else if (activity.kind === 'mission') {
      assert.ok(activity.mission?.checklist?.length >= 2, `Définition de la mission ${activity.id}`);
      await put(progress, token, { completed: true, attemptId: randomUUID() }, 409);
      const mission = await sendMission({ api, token, upload: uploadRecording(token), open: {
        trackVersionId: activity.contentVersionId, activityId: activity.contentActivityId ?? activity.id, sessionId, sessionActivityId: activity.id } });
      assert.ok(['submitted', 'sent'].includes(mission.status), `Mission ${activity.id} envoyée`);
      assert.deepEqual([mission.sessionId, mission.sessionActivityId], [sessionId, activity.id]);
      await put(progress, token, { completed: true, attemptId: mission.id });
      missions.push(mission);
    } else if (activity.kind === 'lesson' || activity.kind === 'review') {
      await put(progress, token, { completed: true });
    }
  }
  const after = await api(path, token);
  after.missions = missions;
  return after;
};
const checkSupports = async (session) => {
  for (const placement of session.activities.flatMap((activity) => activity.placements)) {
    assert.ok(placement.url, `Le support ${placement.assetId} est servi avec la séance`);
    if (placement.usage === 'illustration' && !placement.decorative) assert.ok(placement.alt.length >= 10, 'Alternative textuelle présente');
  }
  const first = session.activities.flatMap((activity) => activity.placements)[0];
  if (first) assert.ok((await fetch(first.url, { signal: AbortSignal.timeout(8_000) })).ok, 'Le premier support est lisible');
};

// A1 intensif accompagné : débutant sans diagnostic, module déclaré acquis par le référent, deux séances par jour, séances
// faites, retard replanifié.
const a1Learner = await createAccount('eleve-a1-contenu', 'learner', teacher.id);
const a1Course = await post('/learning/enrollments', teacher.token,
  { learnerId: a1Learner.id, trackVersionId: trackA1.versionId, startLevel: 'A0', template: 'intensive', startDate: inDays(1) }, 201);
assert.equal(a1Course.goal.diagnosticLessonId, null, 'Départ A0 : pas de diagnostic');
await api(goalPath(a1Course.id, 'diagnostic'), a1Learner.token, { status: 409 });
await put(goalPath(a1Course.id, 'starting-point'), teacher.token, { acquiredModules: ['a1-hallo'] });
const courseA1Proposal = await api(goalPath(a1Course.id, 'proposal'), teacher.token);
assert.equal(courseA1Proposal.overflowCount, 0, 'Le programme A1 tient dans le mois intensif');
const courseA1Planned = courseA1Proposal.sessions.flatMap((session) => session.items.map((item) => item.id));
assert.ok(!courseA1Proposal.sessions.some((session) => session.items.some((item) => item.moduleId === 'a1-hallo')),
  'Le module acquis n’est pas planifié');
assert.ok(courseA1Planned.includes('bilan-intermediaire') && courseA1Planned.includes('examen-blanc'));
const courseA1FirstDay = courseA1Proposal.sessions.filter((session) => session.date === courseA1Proposal.sessions[0].date);
assert.ok(courseA1FirstDay.length >= 2, 'Plusieurs séances par jour en rythme intensif');
const courseA1Plan = await post(goalPath(a1Course.id, 'proposal/validate'), teacher.token, { number: courseA1Proposal.number });
assert.equal(courseA1Plan.goal.status, 'active');
const a1Worked = [];
for (const session of courseA1Plan.sessions.slice(0, 2)) {
  await checkSupports(await api(`/learning/sessions/${session.id}`, a1Learner.token));
  a1Worked.push(await workSession(session.id, a1Learner.token));
  assert.equal(a1Worked.at(-1).session.status, 'completed', 'Les séances du premier jour se terminent');
}
const a1Late = (await api('/learning/enrollment', a1Learner.token)).sessions.find((session) => session.status !== 'completed');
localSql(local.container, `update learning.sessions set due_at = now() - interval '1 day' where id = '${a1Late.id}';`);
const a1Availability = await put(goalPath(a1Course.id, 'availability'), teacher.token, { days: intensive.days, targetDate: null });
assert.equal(a1Availability.validatable, true);
const a1Replanned = await post(goalPath(a1Course.id, 'proposal/validate'), teacher.token, { number: a1Availability.number });
assert.ok(a1Replanned.supersededSessions >= 1 && !a1Replanned.sessions.some((session) => session.id === a1Late.id),
  'La séance en retard est replanifiée');
assert.equal(a1Replanned.sessions.filter((session) => session.status === 'completed').length, 2, 'Les séances faites restent acquises');
// Numéros des séances après une replanification (EVO-131) : en base, la révision en cours reste numérotée après les
// séances écartées ; l'élève et son référent voient pourtant 1, 2, 3… sans trou (planning, accueil, séance lue seule).
{
  const numbers = (sessions) => sessions.map((session) => session.position).sort((a, b) => a - b);
  const expected = a1Replanned.sessions.map((_, index) => index + 1);
  assert.deepEqual(numbers(a1Replanned.sessions), expected, 'Planning validé : séances numérotées sans trou');
  assert.deepEqual(numbers((await api('/learning/enrollment', a1Learner.token)).sessions), expected, 'Accueil de l’élève : 1 à N');
  assert.ok(Number(localQuery(local.container, `select max(position) from learning.sessions
    where enrollment_id = '${a1Course.id}' and superseded_at is null;`)) > expected.length, 'En base, le numéro enregistré saute les séances écartées');
  const next = [...a1Replanned.sessions].sort((a, b) => a.position - b.position).find((session) => session.status !== 'completed');
  assert.equal(next.position, 3, 'Après deux séances faites, la suivante est la séance 3');
  assert.equal((await api(`/learning/sessions/${next.id}`, a1Learner.token)).session.position, 3, 'Séance lue seule : même numéro');
  assert.equal((await api(`/learning/sessions/${next.id}`, teacher.token)).session.position, 3, 'Le référent voit le même numéro');
  console.log('Recette « numéros des séances » (EVO-131) réussie · 1 à N sans trou après une replanification, accueil, '
    + 'séance lue seule, référent.');
}
const a1Sheet =await api(`/tracking/learners/${a1Learner.id}`, teacher.token);
assert.ok(a1Sheet.results.filter((grade) => grade.kind !== 'diagnostic').length >= 1, 'Les résultats apparaissent dans la fiche');

// A2 autonome : prérequis par le diagnostic, planning validé par l'élève, séance, bilan puis examen blanc corrigés.
const a2Learner = await createAccount('autonome-a2-contenu', 'learner', null);
await put(`/admin/users/${a2Learner.id}/reviewer`, admin.token, { reviewerId: staff.id });
const a2Course = await post('/learning/enrollments', admin.token,
  { learnerId: a2Learner.id, trackVersionId: trackA2.versionId, startLevel: 'A1', template: 'standard', startDate: inDays(1) }, 201);
assert.equal(a2Course.goal.prerequisiteMet, false);
const a2Diagnostic = await api(goalPath(a2Course.id, 'diagnostic'), a2Learner.token);
const a2DiagnosticGrade = await api('/assessments/diagnostics', a2Learner.token, { method: 'POST',
  headers: { 'Idempotency-Key': randomUUID() },
  body: { lessonId: a2Diagnostic.lessonId, answers: diagnosticAnswers(contentA2, ['prerequis']) } });
const a2Diagnosed = await post(goalPath(a2Course.id, 'diagnostic'), a2Learner.token, { attemptId: a2DiagnosticGrade.id });
assert.equal(a2Diagnosed.goal.diagnosticPrerequisite, true, 'Le diagnostic confirme les acquis A1');
const courseA2Proposal = await api(goalPath(a2Course.id, 'proposal'), a2Learner.token);
assert.equal(courseA2Proposal.validatable, true, 'L’élève autonome peut valider son planning');
const courseA2Plan = await post(goalPath(a2Course.id, 'proposal/validate'), a2Learner.token, { number: courseA2Proposal.number });
await checkSupports(await api(`/learning/sessions/${courseA2Plan.sessions[0].id}`, a2Learner.token));
assert.equal((await workSession(courseA2Plan.sessions[0].id, a2Learner.token)).session.status, 'completed');

const midtermDone = () => localQuery(local.container, `select count(*) from learning.activity_progress p
  join learning.sessions s on s.id = p.session_id
  where s.enrollment_id = '${a2Course.id}' and p.activity_id = 'bilan-intermediaire' and p.completed_at is not null;`);
const answerExam = async (kind, { learningDown = false } = {}) => {
  const exam = await post('/assessments/exams', a2Learner.token, { enrollmentId: a2Course.id, kind }, 201);
  const definition = contentA2.assessments.find((assessment) => assessment.kind === kind);
  const listening = exam.definition.parts.find((part) => part.competence === 'ecoute');
  assert.ok(listening.placements.some((placement) => placement.usage === 'audio'), 'La partie d’écoute a son enregistrement');
  const answers = Object.fromEntries(definition.parts.filter((part) => part.mode === 'closed').map((part) => [part.id, keyOf(part.questions)]));
  const written = definition.parts.find((part) => part.mode === 'written');
  await put(`/assessments/exams/${exam.id}/answers`, a2Learner.token,
    { answers, texts: { [written.id]: 'Liebe Anna, letztes Wochenende war ich in Hamburg. Ich habe den Hafen besucht, weil das Wetter schön war.' } });
  const oral = definition.parts.find((part) => part.mode === 'oral');
  const reservation = await post(`/assessments/exams/${exam.id}/recordings`, a2Learner.token,
    { partId: oral.id, mimeType: 'audio/webm', size: webm.length });
  const sent = await fetch(reservation.uploadUrl, { method: 'POST', body: webm, signal: AbortSignal.timeout(12_000),
    headers: { Authorization: `Bearer ${a2Learner.token}`, apikey: local.publishable, 'Content-Type': 'audio/webm', 'x-upsert': 'false' } });
  assert.ok(sent.ok);
  await post(`/assessments/exams/${exam.id}/recordings/${reservation.id}/finalize`, a2Learner.token);
  if (learningDown) await control('stop', 'learning');
  assert.equal((await submitExam(exam, a2Learner.token)).status, 'submitted');
  if (learningDown) {
    // Apprentissage indisponible pendant la remise : elle est enregistrée, le créneau attend la notification, que la
    // lecture suivante de la tentative rattrape (accusé de réception).
    await control('start', 'learning');
    await ready(8084);
    assert.equal(midtermDone(), '0', 'La notification perdue laisse le créneau du bilan à faire');
    await api(`/assessments/exams/${exam.id}`, a2Learner.token);
    assert.equal(midtermDone(), '1', 'La relecture de la tentative termine le créneau du bilan');
  }
  assert.ok((await api('/assessments/grading', staffToken)).some((item) => item.id === exam.id), 'Le correcteur désigné reçoit la copie');
  const full = (part) => ({ points: Object.fromEntries(part.criteria.map((criterion) => [criterion.id, criterion.maxPoints])) });
  const graded = await post(`/assessments/exams/${exam.id}/grading`, staffToken, {
    parts: { [written.id]: full(written), [oral.id]: full(oral) }, feedback: 'Très bon travail sur l’ensemble des compétences.' });
  assert.equal(graded.status, 'graded');
  for (const competence of ['lecture', 'ecoute', 'expression-ecrite', 'expression-orale']) {
    assert.equal(graded.result.scores[competence].percent, 100, `Compétence ${competence} notée`);
  }
  return graded;
};
assert.equal((await answerExam('midterm', { learningDown: true })).result.decision, 'completed', 'Le bilan intermédiaire est corrigé');
assert.equal((await answerExam('final')).result.decision, 'validated', 'L’examen blanc A2 est validé');
// Copies en attente sur tous les niveaux de l'élève et résultats par niveau (revue des cas similaires, constat A).
await runJob();
const beforeLevels = (await api(`/tracking/learners/${a2Learner.id}`, admin.token)).tracking;
const previousGoal = randomUUID();
localSql(local.container, `insert into tracking.goals (enrollment_id, learner_id, level_code, goal_status, assigned_at, pending_grading, results)
  values ('${previousGoal}', '${a2Learner.id}', 'A1', 'awaiting_grading', now() - interval '90 days', 1,
    '{"final": {"percent": 72, "decision": "validated", "onTime": true, "scores": {}}}'::jsonb);`);
try {
  const afterLevels = (await api(`/tracking/learners/${a2Learner.id}`, admin.token)).tracking;
  assert.equal(afterLevels.pendingGrading, beforeLevels.pendingGrading + 1, 'La copie du niveau précédent reste comptée');
  assert.equal(afterLevels.levelCode, 'A2', 'La synthèse reste celle du niveau en cours');
  assert.deepEqual(Object.keys(afterLevels.resultsByLevel).sort(), ['A1', 'A2']);
  assert.equal(afterLevels.resultsByLevel.A1.final.percent, 72);
} finally {
  localSql(local.container, `delete from tracking.goals where enrollment_id = '${previousGoal}';`);
}
assert.equal((await api('/learning/enrollment', a2Learner.token)).goal.status, 'validated');
console.log(`Import des contenus : ${importSeconds} s pour ${listedCodes} (délai de la recette éphémère : 35 min).`);
console.log(`Recette des contenus réussie · import idempotent de ${trackA1.activityCount} activités A1, ${trackA2.activityCount} A2`
  + `${hasB2 ? `, ${trackB1.activityCount} B1 et ${trackB2.activityCount} B2` : ` et ${trackB1.activityCount} B1`} `
  + 'avec leurs médias, publication et prérequis A2, A1 intensif accompagné (débutant sans diagnostic, module déclaré acquis, deux séances par jour, retard '
  + 'replanifié), A2 autonome de l’attribution à la correction du bilan et de l’examen blanc.');

// --- Parcours multi-niveaux : langues, test de niveau, objectif, contrat, ajouts et bibliothèque (incrément Parcours) ---
const fiveDays = (minutes) => [1, 2, 3, 4, 5].map((weekday) => ({ weekday, sessions: 1, minutes }));
const bandOf = (weekly) => [['light', 150], ['moderate', 300], ['sustained', 450], ['intensive', 630], ['very_intensive', 840]]
  .find(([, max]) => weekly <= max)?.[0] ?? 'unrealistic';
const sqlList = (sql) => localQuery(local.container, sql).split(',').filter(Boolean);

// 1. Langues : l'allemand seul est ouvert, les autres arrivent bientôt.
const languages = await api('/languages', teacher.token);
assert.ok(languages.length >= 14, 'Au moins quatorze langues sont listées');
assert.deepEqual(languages.filter((language) => language.status === 'available').map((language) => language.id), ['de']);
assert.ok(languages.filter((language) => language.id !== 'de').every((language) => language.status === 'coming_soon'));
const germanLevels = languages.find((language) => language.id === 'de').levels;
assert.equal(germanLevels.find((level) => level.code === 'A1').trackVersionId, trackA1.versionId, 'Les niveaux publiés de la langue');

// 3. Banque du test de niveau : brouillon de l'éditeur, contrôle de complétude, publication.
const bankQuestion = (code, index) => ({
  id: `recette-${code.toLowerCase()}-${index}`, competence: 'lecture', moduleRef: null, placements: [],
  prompt: `Question de recette ${code} n° ${index} : choisissez « richtig ».`,
  options: [{ id: 'a', label: 'richtig', correct: true }, { id: 'b', label: 'falsch', correct: false }, { id: 'c', label: 'vielleicht', correct: false }],
});
const bankTier = (code, drawCount = 8) => ({ code, title: `Palier ${code}`, passPercent: 67, minCompetencePercent: 34, drawCount,
  questions: Array.from({ length: 8 }, (_, index) => bankQuestion(code, index + 1)) });
await api('/catalogue/placement-tests', teacher.token, { status: 403 });
const bankDraft = await post('/catalogue/placement-tests', staffToken, { languageId: 'de' }, 201);
assert.equal(bankDraft.status, 'draft');
const bankContent = { title: 'Test de niveau de recette', description: 'Deux paliers de lecture.', tiers: [bankTier('A1'), bankTier('A2', 9)] };
const incompleteBank = await put(`/catalogue/placement-tests/${bankDraft.id}`, staffToken, bankContent);
assert.equal(incompleteBank.checks.publishable, false);
assert.deepEqual(incompleteBank.checks.issues.map((issue) => issue.path), ['tiers[1].drawCount'], 'Un palier tire plus de questions qu’il n’en a');
await post(`/catalogue/placement-tests/${bankDraft.id}/publish`, staffToken, {}, 409);
const completeBank = await put(`/catalogue/placement-tests/${bankDraft.id}`, staffToken, { ...bankContent, tiers: [bankTier('A1'), bankTier('A2')] });
assert.equal(completeBank.checks.publishable, true, JSON.stringify(completeBank.checks.issues));
const publishedBank = await post(`/catalogue/placement-tests/${bankDraft.id}/publish`, staffToken);
assert.equal(publishedBank.test.status, 'published');
assert.equal(publishedBank.test.questionCount, 16);
await put(`/catalogue/placement-tests/${bankDraft.id}`, staffToken, bankContent, 409);
assert.ok((await api('/languages', teacher.token)).find((language) => language.id === 'de').placementAvailable);

// 4. Élève suivi : invité avec sa langue, qu'il ne peut pas changer.
const followedEmail = `parcours-suivi-${suffix}@example.org`;
const followedInvite = await post('/invitations', teacher.token,
  { email: followedEmail, displayName: 'Élève suivi de recette', role: 'learner', languageId: 'de' }, 201);
assert.equal(followedInvite.languageId, 'de');
await post('/invitations', teacher.token,
  { email: `parcours-anglais-${suffix}@example.org`, displayName: 'Refus', role: 'learner', languageId: 'en' }, 409);
const followedToken = await followInvited(followedEmail);
const followedMe = await api('/me', followedToken);
assert.deepEqual([followedMe.languageId, followedMe.teacherId], ['de', teacher.id], 'La langue vient de l’invitation');
await put('/me/language', followedToken, { languageId: 'de' }, 403);
assert.equal((await api('/me/teacher', followedToken)).id, teacher.id);
const followedStart = await api('/learning/onboarding', followedToken);
assert.deepEqual([followedStart.accompanied, followedStart.languageLocked, followedStart.completed], [true, true, false]);

// 5. Élève autonome : langue, puis test de niveau à paliers.
const solo = await createAccount('parcours-autonome', 'learner', null);
const soloStart = await api('/learning/onboarding', solo.token);
assert.deepEqual([soloStart.steps[0].id, soloStart.steps[0].status, soloStart.completed], ['language', 'current', false]);
assert.equal(await api('/me/teacher', solo.token), null);
await post('/assessments/placements', solo.token, {}, 409);
await put('/me/language', solo.token, { languageId: 'en' }, 409);
assert.equal((await put('/me/language', solo.token, { languageId: 'de' })).languageId, 'de');
let soloTest = await post('/assessments/placements', solo.token, {}, 201);
assert.equal(soloTest.currentTier, 'A1');
assert.equal(soloTest.questions.length, 8);
assert.ok(soloTest.questions.every((question) => question.options.every((option) => !('correct' in option))), 'Aucun corrigé exposé');
assert.equal((await post('/assessments/placements', solo.token, {})).id, soloTest.id, 'Le test en cours est repris');
await put(`/assessments/placements/${soloTest.id}/answers`, solo.token, { tier: 'A1', answers: { [soloTest.questions[0].id]: 'z' } }, 400);
soloTest = await put(`/assessments/placements/${soloTest.id}/answers`, solo.token, { tier: 'A1', answers: { [soloTest.questions[0].id]: 'a' } });
assert.equal(soloTest.savedAnswers[soloTest.questions[0].id], 'a', 'Les réponses sont enregistrées en cours de palier');
const tierAnswers = (view, right) => Object.fromEntries(view.questions.map((question) => [question.id, right ? 'a' : 'dontknow']));
const submitTier = (view, tier, answers, key = randomUUID()) => api(`/assessments/placements/${view.id}/submit`, solo.token,
  { method: 'POST', body: { tier, answers }, headers: { 'Idempotency-Key': key } });
const tierKey = randomUUID();
const afterA1 = await submitTier(soloTest, 'A1', tierAnswers(soloTest, true), tierKey);
assert.deepEqual([afterA1.tiers[0].status, afterA1.currentTier], ['passed', 'A2'], 'Palier A1 réussi');
const replayedTier = await submitTier(soloTest, 'A1', tierAnswers(soloTest, true), tierKey);
assert.deepEqual([replayedTier.currentTier, replayedTier.tiers], [afterA1.currentTier, afterA1.tiers], 'La remise rejouée renvoie le même état');
const placed = await submitTier(afterA1, 'A2', tierAnswers(afterA1, false));
assert.equal(placed.status, 'completed');
assert.equal(placed.result.placedLevel, 'A1', 'A1 réussi puis A2 échoué : niveau A1');
assert.ok(placed.retakeAvailableAt, 'Un nouvel essai est possible plus tard');
await post('/assessments/placements', solo.token, { restart: true }, 409);
await api(`/assessments/placements?learnerId=${solo.id}`, teacher.token, { status: 403 });
assert.deepEqual((await api(`/assessments/placements/${placed.id}`, admin.token)).questions, [], 'Un tiers ne voit pas les questions');

// 6. Débutant déclaré : niveau A0 sans questions.
const beginner = await post('/assessments/placements', followedToken, { declaredBeginner: true }, 201);
assert.deepEqual([beginner.status, beginner.result.placedLevel, beginner.result.declaredBeginner], ['completed', 'A0', true]);
assert.equal((await api(`/assessments/placements?learnerId=${followedMe.id}`, teacher.token))[0].placedLevel, 'A0');
await api(`/assessments/placements?learnerId=${followedMe.id}`, otherTeacher.token, { status: 403 });

// 7. Estimation de la charge et barème de difficulté.
const estimate = await post('/learning/paths/estimate', solo.token, { targetLevel: 'A2', startDate: inDays(1), targetDate: inDays(181) });
assert.equal(estimate.startLevel, 'A1', 'Le départ suit le résultat du test');
assert.deepEqual(estimate.levels.map((level) => level.levelCode), ['A2']);
assert.ok(estimate.requiredMinutes > 1000, 'La charge vient du parcours A2 publié');
assert.equal(estimate.difficulty.code, bandOf(estimate.requiredWeeklyMinutes), 'Difficulté selon le barème hebdomadaire');
assert.equal(estimate.bands.length, 6);
const rushed = await post('/learning/paths/estimate', solo.token, { targetLevel: 'A2', startDate: inDays(1), targetDate: inDays(4) });
assert.equal(rushed.difficulty.code, 'unrealistic', 'Trois jours pour un niveau : irréaliste');
await post('/learning/paths', solo.token, { placementAttemptId: placed.id, targetLevel: 'A2', startDate: inDays(1), targetDate: inDays(4) }, 409);

// 10. Élève autonome : contrat accepté d'office au démarrage, avenant accepté immédiatement.
let soloPath = await post('/learning/paths', solo.token,
  { placementAttemptId: placed.id, targetLevel: 'A2', startDate: inDays(1), targetDate: inDays(181) }, 201);
assert.deepEqual([soloPath.status, soloPath.sessions.length, soloPath.permissions.canChangeObjective], ['draft', 0, true]);
const soloProposal = await put(`/learning/paths/${soloPath.id}/availability`, solo.token, { days: fiveDays(45) });
assert.equal(soloProposal.validatable, true, soloProposal.blockingReason);
soloPath = await post(`/learning/paths/${soloPath.id}/proposal/validate`, solo.token, { number: soloProposal.number });
assert.equal(soloPath.status, 'active');
assert.deepEqual([soloPath.contract.current?.number, soloPath.contract.current?.status, soloPath.contract.engaged], [1, 'accepted', true]);
const soloAmendment = await post(`/learning/paths/${soloPath.id}/contracts`, solo.token,
  { targetLevel: 'A2', targetDate: inDays(200), weeklyMinutes: 60, availability: fiveDays(45) }, 201);
assert.deepEqual([soloAmendment.number, soloAmendment.status], [2, 'accepted'], 'L’avenant de l’élève autonome s’applique');
assert.deepEqual((await api(`/learning/paths/${soloPath.id}/contracts`, solo.token)).map((contract) => [contract.number, contract.status]),
  [[2, 'accepted'], [1, 'superseded']]);
assert.equal((await api('/learning/path', solo.token)).targetDate, inDays(200));

// 8. Parcours A0 → A2 de l'élève suivi : brouillon, débordement, deux niveaux sans mélange, démarrage.
let followedPath = await post('/learning/paths', followedToken,
  { placementAttemptId: beginner.id, targetLevel: 'A2', startDate: inDays(1), targetDate: inDays(241) }, 201);
// EVO-039 : le professeur voit l'accueil et le parcours au brouillon tout de suite, sans traitement du Suivi.
const followedLive = (await api('/tracking/overview', teacher.token)).learners.find((row) => row.learnerId === followedMe.id);
assert.deepEqual([followedLive.learning.path.id, followedLive.learning.path.status, followedLive.learning.path.startLevel,
  followedLive.learning.path.activeLevel], [followedPath.id, 'draft', 'A0', null], 'Le parcours au brouillon est visible');
assert.equal(followedLive.learning.onboarding.placement.declaredBeginner, true, 'Débutant déclaré, sans test');
assert.deepEqual(followedLive.learning.onboarding.steps.map((step) => `${step.id}:${step.status}`),
  ['language:done', 'placement:done', 'result:done', 'objective:done', 'days:current', 'planning:todo', 'start:todo']);
assert.equal(followedLive.learning.onboarding.completed, false);
const followedSheet = await api(`/tracking/learners/${followedMe.id}`, teacher.token);
assert.deepEqual([followedSheet.learning.path.status, followedSheet.enrollment], ['draft', null], 'La fiche montre le brouillon');
assert.equal(localQuery(local.container, `select count(*) from tracking.goals where learner_id = '${followedMe.id}';`), '0',
  'Rien dans la projection du Suivi : la vue vient d’Apprentissage');
assert.ok(!(await api('/tracking/overview', otherTeacher.token)).learners.some((row) => row.learnerId === followedMe.id));
assert.deepEqual(followedPath.steps.map((step) => [step.levelCode, step.status]), [['A1', 'planned'], ['A2', 'planned']]);
const overloaded = await put(`/learning/paths/${followedPath.id}/availability`, followedToken,
  { days: [{ weekday: 1, sessions: 1, minutes: 10 }], targetDate: inDays(240) });
assert.ok(overloaded.overflowCount > 0, 'Dix minutes par semaine ne suffisent pas');
assert.equal(overloaded.blockingReason, 'overflow');
assert.ok(overloaded.suggestions.length > 0, 'Des ajustements sont proposés');
await post(`/learning/paths/${followedPath.id}/proposal/validate`, followedToken, { number: overloaded.number }, 409);
const followedProposal = await put(`/learning/paths/${followedPath.id}/availability`, followedToken, { days: fiveDays(60) });
assert.equal(followedProposal.overflowCount, 0);
assert.deepEqual([...new Set(followedProposal.sessions.map((session) => session.levelCode))], ['A1', 'A2'], 'Séances A1 puis A2');
assert.ok(followedProposal.sessions.every((session) => session.items.every((item) => item.levelCode === session.levelCode)),
  'Une séance ne mélange jamais deux niveaux');
assert.deepEqual(followedProposal.levels.map((level) => level.levelCode), ['A1', 'A2']);
await post(`/learning/paths/${followedPath.id}/proposal/validate`, teacher.token, { number: followedProposal.number }, 403);
followedPath = await post(`/learning/paths/${followedPath.id}/proposal/validate`, followedToken, { number: followedProposal.number });
const startedLive = (await api('/tracking/overview', teacher.token)).learners.find((row) => row.learnerId === followedMe.id).learning;
assert.deepEqual([startedLive.path.status, startedLive.path.activeLevel, startedLive.path.goalStatus, startedLive.onboarding.completed],
  ['active', 'A1', 'active', true], 'Démarrage visible sans passage du Suivi');
// EVO-039 : Apprentissage arrêté, la vue d'ensemble et la fiche restent servies (learning null, synthèse du Suivi).
await control('stop', 'learning');
try {
  const degraded = await api('/tracking/overview', teacher.token);
  assert.ok(degraded.learners.length > 0 && degraded.learners.every((row) => row.learning === null && row.progress === null
    && Array.isArray(row.results)), 'Sans Apprentissage : learning null, vue servie');
  const degradedSheet = await api(`/tracking/learners/${followedMe.id}`, teacher.token);
  assert.deepEqual([degradedSheet.learning, degradedSheet.enrollment, degradedSheet.results], [null, null, []]);
  assert.ok(degradedSheet.tracking && degradedSheet.freshness, 'La synthèse du Suivi reste servie');
} finally {
  await control('start', 'learning');
  await ready(8084);
}
assert.deepEqual(followedPath.steps.map((step) => step.status), ['active', 'planned'], 'Niveau 1 actif, niveau 2 prévu');
assert.ok(followedPath.sessions.some((session) => session.levelCode === 'A2' && session.locked && session.id === null),
  'Les séances A2 sont une projection verrouillée');
assert.ok(followedPath.sessions.filter((session) => session.levelCode === 'A1').every((session) => session.id && !session.locked));
assert.equal((await api('/learning/enrollment', followedToken)).pathId, followedPath.id);
assert.deepEqual([followedPath.contract.pending?.number, followedPath.contract.pending?.status, followedPath.contract.engaged],
  [1, 'pending_teacher', false], 'L’élève suivi démarre, son contrat attend le professeur');
assert.equal((await api('/learning/onboarding', followedToken)).completed, true);

// 9. Contrat : contre-proposition, refus, nouvelle proposition, acceptation, engagement.
assert.ok((await api('/learning/contracts/pending', teacher.token)).some((item) => item.pathId === followedPath.id && item.contract.number === 1));
assert.ok(!(await api('/learning/contracts/pending', otherTeacher.token)).some((item) => item.pathId === followedPath.id));
await api('/learning/contracts/pending', followedToken, { status: 403 });
await api(`/learning/path?learnerId=${followedMe.id}`, otherTeacher.token, { status: 403 });
const counterTerms = { targetLevel: 'A2', targetDate: inDays(271), weeklyMinutes: 90, availability: fiveDays(60), note: 'Prenons un mois de plus.' };
await post(`/learning/paths/${followedPath.id}/contracts`, otherTeacher.token, counterTerms, 403);
const counter = await post(`/learning/paths/${followedPath.id}/contracts`, teacher.token, counterTerms, 201);
assert.deepEqual([counter.number, counter.status, counter.proposedBy], [2, 'pending_learner', 'teacher']);
const afterCounter = await api(`/learning/paths/${followedPath.id}/contracts`, followedToken);
assert.deepEqual(afterCounter.map((contract) => [contract.number, contract.status]), [[2, 'pending_learner'], [1, 'rejected']]);
assert.equal(afterCounter[0].canAccept, true);
assert.ok(!(await api('/learning/contracts/pending', teacher.token)).some((item) => item.pathId === followedPath.id),
  'Seuls les contrats en attente du professeur lui sont listés');
await post(`/learning/paths/${followedPath.id}/contracts/2/accept`, teacher.token, {}, 403);
followedPath = await post(`/learning/paths/${followedPath.id}/contracts/2/reject`, followedToken, { note: 'Je préfère garder ma date.' });
assert.deepEqual([followedPath.contract.pending, followedPath.contract.engaged], [null, false]);
const third = await post(`/learning/paths/${followedPath.id}/contracts`, followedToken,
  { targetLevel: 'A2', targetDate: inDays(251), weeklyMinutes: 100, availability: fiveDays(60) }, 201);
assert.deepEqual([third.number, third.status], [3, 'pending_teacher']);
followedPath = await post(`/learning/paths/${followedPath.id}/contracts/3/accept`, teacher.token, { note: 'Validé, bon courage !' });
assert.deepEqual([followedPath.contract.current?.number, followedPath.contract.engaged, followedPath.targetDate], [3, true, inDays(251)]);
const underCommitment = await put(`/learning/paths/${followedPath.id}/availability`, followedToken, { days: [{ weekday: 1, sessions: 1, minutes: 60 }] });
assert.deepEqual([underCommitment.blockingReason, underCommitment.validatable], ['commitment', false], 'Les jours restent au-dessus de l’engagement');
await post(`/learning/paths/${followedPath.id}/proposal/validate`, followedToken, { number: underCommitment.number }, 409);
await put(`/learning/paths/${followedPath.id}/availability`, followedToken, { days: fiveDays(60), targetDate: inDays(300) }, 409);
const restored = await put(`/learning/paths/${followedPath.id}/availability`, teacher.token, { days: fiveDays(60) });
assert.equal(restored.validatable, true, restored.blockingReason);
followedPath = await post(`/learning/paths/${followedPath.id}/proposal/validate`, teacher.token, { number: restored.number });

// 11. Ajout de cours par le professeur : activité d'une autre version, servie depuis sa version source.
const reisenLesson = contentA2.modules.find((module) => module.id === 'a2-reisen').activities.find((activity) => activity.kind === 'lesson');
const additionRequest = { stepLevel: 'A1', trackVersionId: trackA2.versionId, moduleId: 'a2-reisen', activityId: reisenLesson.id,
  placement: 'next', note: 'Pour préparer le voyage.' };
await post(`/learning/paths/${followedPath.id}/additions`, followedToken, additionRequest, 403);
const added = await post(`/learning/paths/${followedPath.id}/additions`, teacher.token, additionRequest, 201);
assert.deepEqual([added.addition.sourceLevelCode, added.addition.status], ['A2', 'planned']);
const addedItem = added.proposal.sessions[0].items[0];
assert.ok(addedItem.id.startsWith('ajout-') && addedItem.id.endsWith(reisenLesson.id), `Élément ajouté en tête : ${addedItem.id}`);
assert.deepEqual([addedItem.sourceVersionId, addedItem.sourceActivityId, addedItem.additionId],
  [trackA2.versionId, reisenLesson.id, added.addition.id]);
assert.equal(added.proposal.validatable, true, added.proposal.blockingReason);
followedPath = await post(`/learning/paths/${followedPath.id}/proposal/validate`, teacher.token, { number: added.proposal.number });
const addedSession = followedPath.sessions.find((session) => session.activities.some((activity) => activity.id === addedItem.id));
assert.ok(addedSession?.id, 'La séance du cours ajouté est ouverte');
assert.ok(addedSession.activities.find((activity) => activity.id === addedItem.id).added);
const addedDetail = (await api(`/learning/sessions/${addedSession.id}`, followedToken)).activities.find((activity) => activity.id === addedItem.id);
assert.equal(addedDetail.title, reisenLesson.title, 'Le contenu vient de la version source');
assert.ok(addedDetail.lesson, 'La leçon ajoutée est servie');
const addedDone = await put(`/learning/sessions/${addedSession.id}/activities/${addedItem.id}/progress`, followedToken, { completed: true });
assert.equal(addedDone.activities.find((activity) => activity.id === addedItem.id).status, 'completed');
assert.equal((await api(`/learning/paths/${followedPath.id}/additions`, followedToken)).find((item) => item.id === added.addition.id).status, 'completed');
await post(`/learning/paths/${followedPath.id}/additions/${added.addition.id}/remove`, teacher.token, {}, 409);

// 12. Passage au niveau suivant : refusé à l'élève avant l'examen blanc, forcé par le professeur.
await post(`/learning/paths/${followedPath.id}/advance`, followedToken, {}, 409);
const firstStep = followedPath.steps[0];
followedPath = await post(`/learning/paths/${followedPath.id}/advance`, teacher.token, {});
assert.deepEqual(followedPath.steps.map((step) => step.status), ['completed', 'active'], 'Le niveau A2 est ouvert');
const secondEnrollment = followedPath.steps[1].enrollmentId;
assert.equal(localQuery(local.container, `select status from learning.enrollments where id = '${firstStep.enrollmentId}';`), 'completed');
assert.equal((await api('/learning/enrollment', followedToken)).id, secondEnrollment);
const stepEvents = sqlList(`select string_agg(distinct type, ',' order by type) from learning.outbox_events
  where data->>'enrollmentId' = '${secondEnrollment}';`);
for (const type of ['learning.goal_set', 'learning.plan_validated']) assert.ok(stepEvents.includes(type), `${type} émis pour le niveau A2`);
const pathEvents = sqlList(`select string_agg(distinct type, ',' order by type) from learning.outbox_events
  where subject_id = '${followedPath.id}' or subject_id like '${followedPath.id}:%';`);
for (const type of ['learning.path_created', 'learning.path_started', 'learning.path_step_activated', 'learning.contract_proposed',
  'learning.contract_rejected', 'learning.contract_accepted', 'learning.path_addition_created']) {
  assert.ok(pathEvents.includes(type), `Événement ${type} enregistré`);
}
assert.equal(localQuery(local.container, `select count(*) from learning.outbox_events
  where subject_kind in ('path', 'contract') and data::jsonb ? 'enrollmentId';`), '0', 'Aucun événement de parcours ne porte enrollmentId');

// 13. Bibliothèque : tous les niveaux publiés, activité avec ses supports, exercice libre corrigé.
const learnerLibrary = await api('/learning/library', solo.token);
assert.equal(learnerLibrary.languageId, 'de');
const libraryA1 = learnerLibrary.levels.find((level) => level.levelCode === 'A1');
assert.equal(libraryA1.trackVersionId, trackA1.versionId);
assert.ok(learnerLibrary.levels.find((level) => level.levelCode === 'A2').current, 'Le niveau en cours est signalé');
assert.deepEqual(libraryA1.practice.map((item) => [item.kind, item.available]), [['midterm', true], ['final', false]],
  'L’examen de passage de niveau n’est pas proposé en entraînement');
const dialog = await api(`/learning/library/${trackA1.versionId}/activities/a1-hallo-dialog`, solo.token);
assert.deepEqual([dialog.status, dialog.trackVersionId, dialog.moduleId], ['todo', trackA1.versionId, 'a1-hallo']);
const dialogFile = dialog.placements.find((placement) => placement.url);
assert.ok(dialogFile && (await fetch(dialogFile.url, { signal: AbortSignal.timeout(8_000) })).ok, 'Le support de l’activité est lisible');
const freeExercise = libraryA1.modules.flatMap((module) => module.activities)
  .find((activity) => activity.kind === 'exercise' && isTyped(contentActivities.get(activity.id)));
assert.ok(freeExercise, 'La bibliothèque A1 propose un exercice à questions typées');
const freeDetail = await api(`/learning/library/${trackA1.versionId}/activities/${freeExercise.id}`, solo.token);
assertNoLeak([freeDetail], 'Bibliothèque');
const freeLesson = freeDetail.lesson?.id ?? freeExercise.lessonId;
await api('/assessments/quiz', solo.token, { method: 'POST', headers: { 'Idempotency-Key': randomUUID() },
  body: { lessonId: freeLesson, answers: { q1: 'a' } }, status: 409 });
const freeAnswers = await answerActivity({ api, token: solo.token, content: contentActivities.get(freeExercise.id), view: freeDetail, lessonId: freeLesson });
const freeResult = await submitExercise({ api, token: solo.token, lessonId: freeLesson, ...freeAnswers });
assertAllRight(freeResult, 'Exercice libre');
const freeGrade = freeResult.grade;
assert.deepEqual(await api(`/assessments/exercises/${freeGrade.id}`, solo.token), freeResult, 'Le corrigé figé est relu à l’identique');
await api(`/assessments/exercises/${freeGrade.id}`, teacher.token, { status: 403 });
const libraryAgain = (await api('/learning/library', solo.token)).levels.find((level) => level.levelCode === 'A1');
assert.equal(libraryAgain.modules.flatMap((module) => module.activities).find((activity) => activity.id === freeExercise.id).lastResult?.correct,
  freeGrade.correct, 'Le dernier score est affiché');
await api(`/learning/library?learnerId=${solo.id}`, teacher.token, { status: 403 });
assert.ok((await api(`/learning/library?learnerId=${followedMe.id}`, teacher.token)).levels.length >= 2, 'Le référent consulte la bibliothèque');

// 14. Examen blanc d'entraînement : bilan intermédiaire seulement, corrigé après la remise seulement (P2), sans événement,
// nouvel essai après 12 h.
const assessmentEvents = () => localQuery(local.container, 'select count(*) from assessment.outbox_events;');
const eventsBefore = assessmentEvents();
const practiceRequest = { trackVersionId: trackA1.versionId, kind: 'midterm' };
await post('/assessments/practice', solo.token, { ...practiceRequest, kind: 'final' }, 409);
const practice = await post('/assessments/practice', solo.token, practiceRequest, 201);
assert.equal(practice.mode, 'practice');
assert.equal(practice.review, null, 'Aucun corrigé tant que l’entraînement est en cours');
const closedParts = practice.definition.parts.filter((part) => part.mode === 'closed');
assert.ok(closedParts.length > 0 && closedParts.every((part) => part.questions.every((question) =>
  question.options.every((option) => !('correct' in option)))), 'Aucun corrigé dans l’entraînement');
assert.equal((await post('/assessments/practice', solo.token, practiceRequest)).id, practice.id, 'L’entraînement en cours est repris');
await put(`/assessments/practice/${practice.id}/answers`, solo.token, { answers: Object.fromEntries(closedParts.map((part) =>
  [part.id, Object.fromEntries(part.questions.map((question) => [question.id, question.options[0].id]))])) });
const practiceKey = randomUUID();
const submitPractice = () => api(`/assessments/practice/${practice.id}/submit`, solo.token,
  { method: 'POST', body: {}, headers: { 'Idempotency-Key': practiceKey } });
const practiced = await submitPractice();
assert.equal(practiced.status, 'submitted');
assert.ok(Number.isInteger(practiced.result.percent) && practiced.nextAttemptAt, 'Score par partie, nouvel essai daté');
assert.equal((await submitPractice()).submittedAt, practiced.submittedAt, 'La remise rejouée ne compte qu’une fois');
// P2 (décision du 25 novembre) : après la remise, corrigé question par question des parties fermées, comme les exercices.
assert.deepEqual(Object.keys(practiced.review ?? {}).sort(), closedParts.map((part) => part.id).sort(), 'Corrigé par partie fermée');
for (const part of closedParts) {
  const corrected = practiced.review[part.id];
  assert.deepEqual(corrected.map((item) => item.id), part.questions.map((question) => question.id), `Corrigé de ${part.id}`);
  assert.ok(corrected.every((item) => item.type === 'choice' && ['correct', 'incorrect'].includes(item.status) && item.expected?.optionId
    && item.given?.choice), `Réponse donnée et attendue (${part.id})`);
}
await post('/assessments/practice', solo.token, practiceRequest, 409);
assert.equal((await api('/assessments/practice', solo.token)).find((item) => item.id === practice.id).percent, practiced.result.percent);
assert.equal(assessmentEvents(), eventsBefore, 'L’entraînement n’émet aucun événement');
console.log('Recette des parcours réussie · langues, banque du test de niveau, test à paliers idempotent, débutant déclaré, '
  + 'estimation et difficulté, parcours A0 → A2 sans mélange de niveaux, contrat (contre-proposition, refus, acceptation, '
  + 'engagement), avenant autonome, ajout de cours d’une autre version, passage forcé, bibliothèque et entraînement sans événement.');

// --- V4 : corrigé par question, répétition orale validée, missions et lexique ------------------------------------
// 1. L'ancienne route des quiz refuse une leçon typée, mais corrige toujours la leçon de démonstration.
const demoQuiz = await api('/assessments/quiz', learnerToken, { method: 'POST', headers: { 'Idempotency-Key': randomUUID() },
  body: { lessonId: lesson.id, answers: { 'cafe-question': 'cafe' } } });
assert.deepEqual([demoQuiz.correct, demoQuiz.typed, demoQuiz.pending, demoQuiz.flagged], [1, false, 0, []], 'La leçon de démonstration reste un quiz');

// 2. Répétition orale : trois échecs → « à revoir » chez le référent et en bibliothèque, puis la reprise efface le marquage.
const speakActivity = activitiesOf(contentA1).find((activity) => activity.questions?.some((question) => question.type === 'speak'));
assert.ok(speakActivity, 'Le contenu A1 contient une répétition orale');
const speakQuestion = speakActivity.questions.find((question) => question.type === 'speak');
const speakView = await api(`/learning/library/${trackA1.versionId}/activities/${speakActivity.id}`, followedToken);
assertNoLeak([speakView], 'Répétition');
const speakLesson = speakView.lesson?.id ?? libraryA1.modules.flatMap((module) => module.activities).find((item) => item.id === speakActivity.id).lessonId;
const speakRound = await answerActivity({ api, token: followedToken, content: speakActivity, view: speakView, lessonId: speakLesson,
  fail: [speakQuestion.id] });
const flaggedResult = await submitExercise({ api, token: followedToken, lessonId: speakLesson, ...speakRound });
assert.deepEqual([flaggedResult.grade.flagged, flaggedResult.grade.correct, flaggedResult.grade.total],
  [[speakQuestion.id], speakView.questions.length - 1, speakView.questions.length], 'Trois échecs : la phrase est à revoir et comptée fausse');
assert.equal(flaggedResult.questions.find((question) => question.id === speakQuestion.id).status, 'flagged');
assert.ok((await api(`/assessments/results?learnerId=${followedMe.id}`, teacher.token)).some((grade) => grade.id === flaggedResult.grade.id
  && grade.flagged.includes(speakQuestion.id)), 'Le référent voit la phrase à revoir');
const toReview = async () => (await api('/learning/library', followedToken)).levels.find((level) => level.levelCode === 'A1').modules
  .flatMap((module) => module.activities).find((activity) => activity.id === speakActivity.id).toReview;
assert.equal(await toReview(), true, 'La bibliothèque marque l’exercice « à revoir »');
const redone = await answerActivity({ api, token: followedToken, content: speakActivity, view: speakView, lessonId: speakLesson });
assertAllRight(await submitExercise({ api, token: followedToken, lessonId: speakLesson, ...redone }), 'Reprise de la répétition');
assert.equal(await toReview(), false, 'La reprise en bibliothèque efface le marquage');

// 3. Enregistrement de repli : en attente du professeur, visible dans sa file, puis validé (correct + 1, pending 0).
const recordedRound = await answerActivity({ api, token: followedToken, content: speakActivity, view: speakView, lessonId: speakLesson,
  record: [speakQuestion.id], upload: uploadRecording(followedToken) });
const pendingResult = await submitExercise({ api, token: followedToken, lessonId: speakLesson, ...recordedRound });
assert.deepEqual([pendingResult.grade.pending, pendingResult.grade.correct], [1, pendingResult.grade.total - 1], 'Répétition en attente');
const speechId = recordedRound.attempts[speakQuestion.id].id;
assert.ok((await api('/assessments/reviews', teacher.token)).some((item) => item.kind === 'speech' && item.id === speechId
  && item.context === 'library'), 'Le référent reçoit la répétition enregistrée');
await api('/assessments/reviews', followedToken, { status: 403 });
await api(`/assessments/speech/${speechId}`, otherTeacher.token, { status: 403 });
assert.ok((await api(`/assessments/speech/${speechId}`, teacher.token)).recording?.url, 'Le professeur écoute l’enregistrement');
await post(`/assessments/speech/${speechId}/review`, otherTeacher.token, { decision: 'validated' }, 403);
assert.equal((await post(`/assessments/speech/${speechId}/review`, teacher.token, { decision: 'validated', comment: 'Bien prononcé.' })).reviewStatus, 'validated');
const validatedResult = await api(`/assessments/exercises/${pendingResult.grade.id}`, followedToken);
assert.deepEqual([validatedResult.grade.correct, validatedResult.grade.pending], [validatedResult.grade.total, 0], 'Validée : correct + 1, pending 0');
assert.equal(validatedResult.questions.find((question) => question.id === speakQuestion.id).status, 'correct');

// 4. Missions : élève suivi → son référent (refusée à un tiers), à reprendre puis numéro 2 ; contrôles de remise.
const missionA1 = activitiesOf(contentA1).find((activity) => activity.kind === 'mission');
const missionA2 = activitiesOf(contentA2).find((activity) => activity.kind === 'mission');
assert.ok(missionA1 && missionA2, 'Les contenus A1 et A2 contiennent des missions');
const missionOpen = { trackVersionId: trackA1.versionId, activityId: missionA1.id };
const draft = await post('/assessments/missions', followedToken, missionOpen, 201);
assert.deepEqual([draft.number, draft.status, draft.sessionId], [1, 'draft', null], 'Brouillon de bibliothèque');
assert.equal((await post('/assessments/missions', followedToken, missionOpen)).id, draft.id, 'Le brouillon ouvert est repris (200)');
await put(`/assessments/missions/${draft.id}`, followedToken, { text: 'x'.repeat(1_501) }, 400);
await put(`/assessments/missions/${draft.id}`, followedToken, { checklist: [0] });
await api(`/assessments/missions/${draft.id}/submit`, followedToken, { method: 'POST', body: {}, headers: { 'Idempotency-Key': randomUUID() }, status: 409 });
await api(`/assessments/missions/${draft.id}/submit`, followedToken, { method: 'POST', body: {}, status: 400 });
await put(`/assessments/missions/${draft.id}`, teacher.token, { checklist: [] }, 404);
const followedMission = await completeMission({ api, token: followedToken, mission: draft, upload: uploadRecording(followedToken) });
assert.deepEqual([followedMission.status, followedMission.reviewerKind], ['submitted', 'teacher'], 'La mission arrive chez le référent');
assert.ok((await api('/assessments/reviews', teacher.token)).some((item) => item.kind === 'mission' && item.id === draft.id
  && item.context === 'library'), 'Elle figure dans la file du référent');
assert.ok(!(await api('/assessments/reviews', otherTeacher.token)).some((item) => item.id === draft.id), 'Pas dans celle d’un tiers');
await api(`/assessments/missions/${draft.id}`, otherTeacher.token, { status: 403 });
await post(`/assessments/missions/${draft.id}/review`, otherTeacher.token, { decision: 'validated', comment: 'Bien.' }, 403);
const teacherMission = await api(`/assessments/missions/${draft.id}`, teacher.token);
assert.ok(teacherMission.canReview && teacherMission.recording?.url, 'Le référent lit le texte et écoute l’enregistrement');
await post(`/assessments/missions/${draft.id}/review`, teacher.token, { decision: 'to_redo', comment: '' }, 400);
const toRedo = await post(`/assessments/missions/${draft.id}/review`, teacher.token,
  { decision: 'to_redo', comment: 'Ajoutez votre ville et relisez la place du verbe.' });
assert.deepEqual([toRedo.status, toRedo.review?.decision], ['reviewed', 'to_redo']);
assert.equal((await api(`/assessments/missions/${draft.id}`, followedToken)).review.comment, 'Ajoutez votre ville et relisez la place du verbe.');
const secondTry = await post('/assessments/missions', followedToken, { ...missionOpen, restart: true }, 201);
assert.deepEqual([secondTry.number, secondTry.status, secondTry.text], [2, 'draft', followedMission.text], 'Reprise : numéro 2 prérempli');
assert.ok((await api(`/assessments/missions?learnerId=${followedMe.id}`, teacher.token)).filter((item) => item.activityId === missionA1.id).length >= 2);

// Élève autonome avec correcteur désigné : la mission arrive chez le correcteur ; sans correcteur : envoyée (auto-vérification).
const reviewerMission = await sendMission({ api, token: a2Learner.token, upload: uploadRecording(a2Learner.token),
  open: { trackVersionId: trackA2.versionId, activityId: missionA2.id } });
assert.deepEqual([reviewerMission.status, reviewerMission.reviewerKind], ['submitted', 'reviewer'], 'La mission arrive chez le correcteur');
assert.ok((await api('/assessments/reviews', staffToken)).some((item) => item.id === reviewerMission.id));
assert.equal((await post(`/assessments/missions/${reviewerMission.id}/review`, staffToken,
  { decision: 'validated', comment: 'Très clair, bravo.' })).review.decision, 'validated');
const soloMission = await sendMission({ api, token: solo.token, upload: uploadRecording(solo.token),
  open: { trackVersionId: trackA2.versionId, activityId: missionA2.id } });
assert.deepEqual([soloMission.status, soloMission.reviewerKind, soloMission.canReview], ['sent', null, false], 'Sans correcteur : envoyée');
await post(`/assessments/missions/${soloMission.id}/review`, admin.token, { decision: 'validated', comment: 'Bien.' }, 409);

// 5. Mission de séance : l'activité se termine avec l'identifiant de la mission envoyée au référent.
const missionSessionRow = (await api('/learning/enrollment', a1Learner.token)).sessions.find((session) => session.status !== 'completed'
  && session.activities.some((activity) => activity.kind === 'mission') && !session.activities.some((activity) => activity.kind === 'assessment'));
assert.ok(missionSessionRow, 'Une séance A1 contient une mission');
const missionWorked = await workSession(missionSessionRow.id, a1Learner.token);
assert.equal(missionWorked.session.status, 'completed', 'La séance avec mission se termine');
assert.ok(missionWorked.missions.length && missionWorked.missions.every((mission) => mission.reviewerKind === 'teacher'));
assert.ok((await api('/assessments/reviews', teacher.token)).some((item) => item.id === missionWorked.missions[0].id && item.context === 'session'));

// 6. Lexique de séance et de bibliothèque : adresses présentes et segments ordonnés.
const checkLexicon = async (lexicon, label) => {
  assert.ok(lexicon?.entries?.length > 0, `${label} : lexique servi`);
  for (const entry of lexicon.entries) {
    assert.ok(entry.audio?.url && entry.audio.start < entry.audio.end, `${label} : son de « ${entry.word} »`);
    if (entry.partOfSpeech === 'noun' && !/pluriel/.test(entry.note ?? '')) assert.ok(entry.article, `${label} : article de ${entry.word}`);
  }
  assert.ok((await fetch(lexicon.entries[0].audio.url, { signal: AbortSignal.timeout(8_000) })).ok, `${label} : son lisible`);
};
await checkLexicon(missionWorked.lexicon, 'Séance');
const lexiconPath = `/learning/library/${trackA1.versionId}/modules/${missionWorked.session.moduleId}/lexicon`;
await checkLexicon(await api(lexiconPath, followedToken), 'Bibliothèque');
await checkLexicon(await api(`${lexiconPath}?learnerId=${followedMe.id}`, teacher.token), 'Bibliothèque vue du référent');
await api(`${lexiconPath}?learnerId=${followedMe.id}`, otherTeacher.token, { status: 403 });
// Chaque niveau importé (A1, A2, B1) porte un lexique par module ; le niveau de démonstration de la recette n'en a pas.
const importedCodes = imported.map((result) => result.levelId.toUpperCase());
for (const level of (await api('/learning/library', followedToken)).levels.filter((item) => importedCodes.includes(item.levelCode))) {
  assert.deepEqual(level.modules.filter((module) => !(module.vocabularyCount > 0)).map((module) => module.id), [],
    `Lexique annoncé pour chaque module ${level.levelCode}`);
}

// 7. Événements de la V4 : publiés sans enrollmentId, traités par le suivi sans erreur.
const v4Events = sqlList(`select string_agg(distinct type, ',' order by type) from assessment.outbox_events
  where subject_kind in ('exercise', 'mission');`);
for (const type of ['assessment.exercise_flagged', 'assessment.mission_reviewed', 'assessment.mission_submitted']) {
  assert.ok(v4Events.includes(type), `Événement ${type} enregistré`);
}
assert.equal(localQuery(local.container, `select count(*) from assessment.outbox_events
  where subject_kind in ('exercise', 'mission') and data::jsonb ? 'enrollmentId';`), '0', 'Aucun événement V4 ne porte enrollmentId');
await runJob();
console.log('Recette V4 réussie · corrigé par question sans fuite, quiz refusé sur une leçon typée, répétition orale à revoir puis '
  + 'reprise, enregistrement validé par le référent, missions (référent, tiers refusé, à reprendre, correcteur désigné, '
  + 'auto-vérification, séance), lexiques et événements.');

// --- Cours B1 : niveaux dynamiques, consignes bilingues, parcours A2 → B1, missions sur grille, test de niveau -------------
// Le B1 importé plus haut (content/de/b1, format 5) est le vrai niveau publié ; le B2 l'est aussi dès que content/de/b2
// existe (phase 2, section suivante), sinon il reste au catalogue en brouillon ; le niveau de démonstration C1 de la
// recette a été retiré à la fin de la section des évaluations.
const codesOf = (levels) => levels.map((level) => level.code);
// EVO-128 : énoncé B1 servi en français (prompt) avec sa version allemande (promptDe), sans marqueur.
const glossedB1 = (question) => Boolean(question.promptDe) && !question.prompt.includes('[fr') && !question.promptDe.includes('[fr');

// 1. Route publique : sans session, niveaux publiés seulement, dans l'ordre des positions, mise en cache cinq minutes.
const publicResponse = await fetch(`${gateway}/api/v1/public/languages`, { signal: AbortSignal.timeout(12_000) });
assert.equal(publicResponse.status, 200, 'GET /public/languages répond sans session');
assert.equal(publicResponse.headers.get('cache-control'), 'public, max-age=300', 'La liste publique se met en cache cinq minutes');
const publicLanguages = await publicResponse.json();
assert.deepEqual(publicLanguages.map((language) => language.id), ['de'], 'Seules les langues ayant un niveau publié sont listées');
const publicGerman = publicLanguages[0].levels;
assert.deepEqual(codesOf(publicGerman), publishedCodes,
  `${listedCodes} publiés, dans l’ordre ; ${hasB2 ? 'ni le C1 retiré' : 'ni B2 (brouillon) ni le C1 retiré'}`);
assert.deepEqual(publicGerman.map((level) => level.position), publishedCodes.map((_, index) => index + 1));
assert.ok(publicGerman.every((level) => level.moduleCount > 0 && level.plannedMinutes > 0), 'Modules et durée prévue de chaque niveau');
assert.deepEqual(Object.keys(publicGerman[2]).sort(), ['certificates', 'code', 'moduleCount', 'plannedMinutes', 'position', 'title'],
  'La route publique ne donne que des données publiques (équivalences des certificats comprises, EVO-019)');
assert.ok(publicGerman.every((level) => Array.isArray(level.certificates) && level.certificates.length <= 12
  && level.certificates.every((item) => !JSON.stringify(item).match(/https?:|logo/i))),
  'Équivalences : 12 au plus par niveau, sans lien ni logo');
await api('/public/languages?level=B1', null, { status: 400 });

// 2. GET /languages : tous les niveaux du catalogue, leur position, leur prérequis et les paliers du test publié.
const germanCatalogue = (await api('/languages', teacher.token)).find((language) => language.id === 'de');
const catalogueLevel = (code) => germanCatalogue.levels.find((level) => level.code === code);
const positionsOf = germanCatalogue.levels.map((level) => level.position ?? Number.MAX_SAFE_INTEGER);
assert.deepEqual(positionsOf, [...positionsOf].sort((a, b) => a - b), 'Niveaux dans l’ordre du catalogue');
const plannedOf = (level) => activitiesOf(level).reduce((sum, activity) => sum + activity.estimatedMinutes, 0)
  + level.settings.reviewMinutes * level.modules.filter((module) => module.activities.length).length
  + level.settings.midtermMinutes + level.settings.finalMinutes;
const languageB1 = catalogueLevel('B1');
assert.deepEqual([languageB1.published, languageB1.position, languageB1.prerequisiteCode, languageB1.trackVersionId],
  [true, 3, 'A2', trackB1.versionId], 'B1 publié, en position 3, après A2');
assert.equal(languageB1.plannedMinutes, plannedOf(contentB1), 'Durée prévue du B1 : activités, révisions, bilan et examen blanc');
assert.equal(languageB1.moduleCount, contentB1.modules.length);
assert.deepEqual([catalogueLevel('B2')?.published, catalogueLevel('B2')?.position, catalogueLevel('B2')?.prerequisiteCode],
  [hasB2, 4, 'B1'], hasB2 ? 'B2 publié, en position 4, après B1' : 'B2 au catalogue, en brouillon');
if (hasB2) {
  assert.equal(catalogueLevel('B2').trackVersionId, trackB2.versionId);
  assert.equal(catalogueLevel('B2').plannedMinutes, plannedOf(contentB2), 'Durée prévue du B2 : activités, révisions, bilan et examen blanc');
  assert.equal(catalogueLevel('B2').moduleCount, contentB2.modules.length);
}
assert.equal(catalogueLevel(DEMO)?.published, false, 'Le niveau de démonstration retiré n’est plus publié');
assert.deepEqual(germanCatalogue.placementTiers, ['A1', 'A2'], 'Paliers de la banque publiée (recette)');
const learnerLevels = codesOf(await api('/levels', learnerToken));
assert.ok(learnerLevels.includes('B1') && learnerLevels.includes('B2') === hasB2 && !learnerLevels.includes(DEMO),
  'Un élève ne voit que les niveaux ouverts');

// 3. Modèles de rythme : A1 et A2 calibrés, tout autre niveau selon la formule (minutes prévues × 1,25 / capacité / 4,345).
const rhythmTemplates = await api('/learning/templates', learnerToken);
const b1Months = {};
const b2Months = {};
for (const [id, weekly, a1Months, a2Months] of [['standard', 150, 5, 5], ['intensive', 630, 1, 2]]) {
  const model = rhythmTemplates.find((template) => template.id === id);
  assert.deepEqual(model.durations.map((duration) => duration.levelCode), publishedCodes, `${id} : une durée par niveau publié`);
  const months = Object.fromEntries(model.durations.map((duration) => [duration.levelCode, duration.months]));
  assert.deepEqual([months.A1, months.A2], [a1Months, a2Months], `${id} : durées A1 et A2 inchangées`);
  assert.equal(model.durations.find((duration) => duration.levelCode === 'B1').plannedMinutes, languageB1.plannedMinutes);
  assert.equal(months.B1, Math.max(1, Math.ceil((languageB1.plannedMinutes * 1.25) / weekly / 4.345)), `${id} : durée B1 selon la formule`);
  if (hasB2) {
    const plannedB2 = catalogueLevel('B2').plannedMinutes;
    assert.equal(model.durations.find((duration) => duration.levelCode === 'B2').plannedMinutes, plannedB2);
    assert.equal(months.B2, Math.max(1, Math.ceil((plannedB2 * 1.25) / weekly / 4.345)), `${id} : durée B2 selon la formule`);
    b2Months[id] = months.B2;
  }
  assert.ok(typeof model.a1Duration === 'string' && typeof model.a2Duration === 'string', 'Les anciens champs restent servis');
  b1Months[id] = months.B1;
}

// 4. Bibliothèque B1 : énoncés bilingues transmis tels quels, aucun corrigé, grille des missions avant la remise.
const b1Reader = await createAccount('b1-lecteur', 'learner', teacher.id);
localSql(local.container, `update identity.profiles set language_id = 'de' where id = '${b1Reader.id}';`);
const readerB1 = (await api('/learning/library', b1Reader.token)).levels.find((level) => level.levelCode === 'B1');
assert.equal(readerB1?.trackVersionId, trackB1.versionId, 'La bibliothèque propose le B1 publié');
assert.deepEqual(readerB1.modules.map((module) => module.id), contentB1.modules.map((module) => module.id));
let glossedPrompts = 0;
for (const module of readerB1.modules) {
  assert.ok(module.vocabularyCount > 0, `Lexique annoncé pour ${module.id}`);
  for (const [index, item] of module.activities.filter((activity) => activity.kind !== 'lesson').entries()) {
    const served = await api(`/learning/library/${trackB1.versionId}/activities/${item.id}`, b1Reader.token);
    assertNoLeak([served], `Bibliothèque B1 (${item.id})`);
    const source = contentActivities.get(item.id);
    for (const question of served.questions) {
      const expected = importedPrompt(source.questions.find((entry) => entry.id === question.id));
      assert.deepEqual([question.prompt, question.promptDe], [expected.prompt, expected.promptDe], `${item.id}/${question.id} : énoncé transmis tel qu'importé`);
      assert.ok(glossedB1(question), `${item.id}/${question.id} : consigne allemande et traduction française`);
      glossedPrompts++;
    }
    if (served.kind === 'mission') {
      const grid = served.mission?.criteria ?? [];
      assert.ok([4, 5].includes(grid.length) && grid.reduce((sum, criterion) => sum + criterion.maxPoints, 0) === 20,
        `${item.id} : grille de 20 points servie avant la remise`);
      assert.ok(!JSON.stringify(served).includes('"points"'), `${item.id} : aucun point avant le retour`);
    }
    // Aperçu de la leçon (route des leçons) : vues élève sans corrigé, sur le premier exercice de chaque module.
    if (index === 0) assert.deepEqual(leaks((await api(`/lessons/${item.lessonId}`, b1Reader.token)).questions), [], `Aperçu de ${item.id} sans corrigé`);
  }
}
assert.ok(glossedPrompts >= 300, `Énoncés B1 bilingues contrôlés : ${glossedPrompts}`);

// 5. Parcours A2 → B1 : estimation, attribution avec le prérequis A2 confirmé par le diagnostic, séances B1 travaillées.
const b1Learner = await createAccount('b1-parcours', 'learner', teacher.id);
localSql(local.container, `update identity.profiles set language_id = 'de' where id = '${b1Learner.id}';`);
const b1Estimate = await post('/learning/paths/estimate', b1Learner.token,
  { startLevel: 'A2', targetLevel: 'B1', startDate: inDays(1), targetDate: inDays(240) });
assert.deepEqual(b1Estimate.allowedTargets, hasB2 ? ['B1', 'B2'] : ['B1'],
  hasB2 ? 'Depuis A2 : B1 puis B2, tous deux publiés' : 'Depuis A2 : B1 seulement, B2 n’est pas publié');
assert.deepEqual(b1Estimate.levels.map((level) => [level.levelCode, level.trackVersionId]), [['B1', trackB1.versionId]]);
// B2 non publié : aucune estimation vers B2 (la section B2 vérifie le cas publié).
if (!hasB2) await post('/learning/paths/estimate', b1Learner.token, { startLevel: 'B1', targetLevel: 'B2', startDate: inDays(1), targetDate: inDays(240) }, 409);
await post('/learning/enrollments', otherTeacher.token, { learnerId: b1Learner.id, trackVersionId: trackB1.versionId, startLevel: 'A2',
  template: 'standard', startDate: inDays(1) }, 403);
const b1Course = await post('/learning/enrollments', teacher.token, { learnerId: b1Learner.id, trackVersionId: trackB1.versionId,
  startLevel: 'A2', template: 'standard', startDate: inDays(1) }, 201);
assert.deepEqual([b1Course.goal.prerequisiteLevel, b1Course.goal.prerequisiteMet], ['A2', false], 'Le B1 exige l’A2 : à confirmer par le diagnostic');
assert.ok(contentB1.diagnostic.questions.some((question) => question.moduleRef === 'prerequis'), 'Le diagnostic B1 évalue les acquis A2');
const b1Diagnostic = await api(goalPath(b1Course.id, 'diagnostic'), b1Learner.token);
const b1DiagnosticGrade = await api('/assessments/diagnostics', b1Learner.token, { method: 'POST',
  headers: { 'Idempotency-Key': randomUUID() }, body: { lessonId: b1Diagnostic.lessonId, answers: diagnosticAnswers(contentB1, ['prerequis']) } });
const b1Diagnosed = await post(goalPath(b1Course.id, 'diagnostic'), b1Learner.token, { attemptId: b1DiagnosticGrade.id });
assert.equal(b1Diagnosed.goal.diagnosticPrerequisite, true, 'Le diagnostic confirme les acquis A2');
// Élève suivi : le diagnostic propose, le référent confirme le point de départ (comme en A2).
const b1Confirmed = await put(goalPath(b1Course.id, 'starting-point'), teacher.token,
  { acquiredModules: b1Diagnosed.goal.diagnosticModules ?? [], prerequisiteMet: true });
assert.equal(b1Confirmed.goal.prerequisiteMet, true, 'Le référent confirme le prérequis A2');
const b1Proposal = await api(goalPath(b1Course.id, 'proposal'), teacher.token);
assert.equal(b1Proposal.overflowCount, 0, 'Le B1 tient dans la durée conseillée du modèle standard');
const b1Plan = await post(goalPath(b1Course.id, 'proposal/validate'), teacher.token, { number: b1Proposal.number });
assert.equal(b1Plan.goal.status, 'active');
await checkSupports(await api(`/learning/sessions/${b1Plan.sessions[0].id}`, b1Learner.token));
const b1Types = new Set();
let b1Worked = 0;
for (const session of b1Plan.sessions) {
  if ((b1Types.has('speak') && b1Types.has('dictation')) || b1Worked >= 12) break;
  const before = await api(`/learning/sessions/${session.id}`, b1Learner.token);
  if (before.activities.some((activity) => activity.kind === 'assessment')) continue;
  for (const activity of before.activities) {
    for (const question of activity.questions ?? []) assert.ok(glossedB1(question), `Séance B1 : ${activity.id}/${question.id} bilingue`);
  }
  const worked = await workSession(session.id, b1Learner.token);
  assert.equal(worked.session.status, 'completed', `Séance B1 ${session.id} terminée`);
  for (const activity of worked.activities.filter((item) => item.kind === 'exercise')) {
    for (const question of sourceOf(activity).questions ?? []) b1Types.add(question.type ?? 'choice');
  }
  b1Worked++;
}
assert.ok(b1Types.has('speak') && b1Types.has('dictation'), `Séances B1 travaillées (${b1Worked}) : répétitions et dictées réussies`);

// Parcours A0 → B1 en trois étapes : le prérequis de chaque étape vient du catalogue, pas du rang dans l'échelle.
const stepLearner = await createAccount('b1-etapes', 'learner', teacher.id);
localSql(local.container, `update identity.profiles set language_id = 'de' where id = '${stepLearner.id}';`);
const stepBeginner = await post('/assessments/placements', stepLearner.token, { declaredBeginner: true }, 201);
let stepPath = await post('/learning/paths', stepLearner.token,
  { placementAttemptId: stepBeginner.id, targetLevel: 'B1', startDate: inDays(1), targetDate: inDays(540) }, 201);
assert.deepEqual(stepPath.steps.map((step) => step.levelCode), ['A1', 'A2', 'B1'], 'Parcours A1 → B1 en trois étapes');
const stepProposal = await put(`/learning/paths/${stepPath.id}/availability`, stepLearner.token, { days: fiveDays(60) });
assert.equal(stepProposal.validatable, true, stepProposal.blockingReason);
assert.deepEqual(stepProposal.levels.map((level) => level.levelCode), ['A1', 'A2', 'B1']);
stepPath = await post(`/learning/paths/${stepPath.id}/proposal/validate`, stepLearner.token, { number: stepProposal.number });
stepPath = await post(`/learning/paths/${stepPath.id}/contracts/1/accept`, teacher.token, { note: 'Bon parcours jusqu’au B1.' });
stepPath = await post(`/learning/paths/${stepPath.id}/advance`, teacher.token, {});
assert.deepEqual([stepPath.steps.map((step) => step.status), (await api('/learning/enrollment', stepLearner.token)).goal.prerequisiteLevel],
  [['completed', 'active', 'planned'], 'A1'], 'Étape A2 ouverte, prérequis A1 lu dans le catalogue');
const b1Catalogue = { title: contentB1.catalogue.title, description: contentB1.catalogue.description, position: contentB1.catalogue.position };
await put('/catalogue/levels/b1', staffToken, { ...b1Catalogue, prerequisiteLevelId: 'a1' });
try {
  stepPath = await post(`/learning/paths/${stepPath.id}/advance`, teacher.token, {});
  const stepB1 = await api('/learning/enrollment', stepLearner.token);
  assert.deepEqual([stepB1.levelCode, stepB1.goal.prerequisiteLevel], ['B1', 'A1'], 'Le prérequis de l’étape B1 suit le catalogue, pas le rang (A2)');
} finally {
  await put('/catalogue/levels/b1', staffToken, { ...b1Catalogue, prerequisiteLevelId: 'a2' });
}
assert.equal((await api('/tracks', teacher.token)).find((track) => track.levelCode === 'B1').prerequisiteLevelCode, 'A2', 'Prérequis rétabli');

// 6. Missions sur grille : écrit noté critère par critère par le référent, oral élargi, mission A2 sans grille inchangée.
const missionsB1 = activitiesOf(contentB1).filter((activity) => activity.kind === 'mission');
for (const module of contentB1.modules.filter((item) => item.id.endsWith('-atelier'))) {
  assert.deepEqual(module.activities.filter((activity) => activity.kind === 'mission').map((activity) => activity.id.split('-').at(-1)).sort(),
    ['schreiben', 'sprechen'], `${module.id} : une mission écrite et une mission orale`);
}
const writtenB1 = missionsB1.find((activity) => activity.mission.written && !activity.mission.oral);
const oralB1 = missionsB1.filter((activity) => activity.mission.oral && !activity.mission.written)
  .sort((a, b) => b.mission.oral.maxSeconds - a.mission.oral.maxSeconds)[0];
assert.ok(writtenB1 && oralB1, 'Missions écrites et orales B1');
assert.ok(oralB1.mission.oral.maxSeconds > 120, `Bornes élargies : oral B1 de ${oralB1.mission.oral.maxSeconds} s`);
const writtenDraft = await post('/assessments/missions', b1Learner.token, { trackVersionId: trackB1.versionId, activityId: writtenB1.id }, 201);
assert.deepEqual([writtenDraft.review, writtenDraft.definition.criteria], [null, writtenB1.mission.criteria], 'La grille est figée dans la remise');
await put(`/assessments/missions/${writtenDraft.id}`, b1Learner.token, { text: 'x'.repeat(3_001) }, 400);
await put(`/assessments/missions/${writtenDraft.id}`, b1Learner.token, { text: 'x'.repeat(writtenB1.mission.written.maxChars + 1) }, 400);
const writtenSent = await completeMission({ api, token: b1Learner.token, mission: writtenDraft });
assert.deepEqual([writtenSent.status, writtenSent.reviewerKind], ['submitted', 'teacher'], 'L’écrit B1 arrive chez le référent');
assert.ok((await api('/assessments/reviews', teacher.token)).some((item) => item.kind === 'mission' && item.id === writtenDraft.id
  && item.levelCode === 'B1'), 'Il figure dans la file du référent');
const grid = writtenDraft.definition.criteria;
const fullPoints = Object.fromEntries(grid.map((criterion) => [criterion.id, criterion.maxPoints]));
const reviewWritten = (body, status) => post(`/assessments/missions/${writtenDraft.id}/review`, teacher.token, body, status);
await reviewWritten({ decision: 'validated', comment: 'Bien.' }, 400);
await reviewWritten({ decision: 'validated', comment: 'Bien.', points: Object.fromEntries(Object.entries(fullPoints).slice(1)) }, 400);
await reviewWritten({ decision: 'validated', comment: 'Bien.', points: { ...fullPoints, [grid[0].id]: grid[0].maxPoints + 1 } }, 400);
await reviewWritten({ decision: 'validated', comment: 'Bien.', points: { ...fullPoints, [grid[0].id]: -1 } }, 400);
await reviewWritten({ decision: 'validated', comment: 'Bien.', points: { ...fullPoints, inconnu: 1 } }, 400);
await reviewWritten({ decision: 'to_redo', comment: '', points: fullPoints }, 400);
await post(`/assessments/missions/${writtenDraft.id}/review`, otherTeacher.token, { decision: 'validated', comment: 'Bien.', points: fullPoints }, 403);
const givenPoints = { ...fullPoints, [grid[0].id]: grid[0].maxPoints - 2 };
const gridComment = 'Points forts : message clair et bien organisé.\nÀ retravailler : place du verbe après « weil » (St).\nRelance : quelle question poseriez-vous ?';
const reviewedB1 = await reviewWritten({ decision: 'validated', comment: gridComment, points: givenPoints });
assert.deepEqual([reviewedB1.status, reviewedB1.review.decision, reviewedB1.review.score, reviewedB1.review.maxScore], ['reviewed', 'validated', 18, 20]);
const seenB1 = await api(`/assessments/missions/${writtenDraft.id}`, b1Learner.token);
assert.deepEqual([seenB1.review.points, seenB1.review.score, seenB1.review.comment], [givenPoints, 18, gridComment], 'L’élève voit points, score et commentaire');
const summaryB1 = (await api('/assessments/missions', b1Learner.token)).find((item) => item.id === writtenDraft.id);
assert.deepEqual([summaryB1.score, summaryB1.maxScore], [18, 20]);
assert.equal(localQuery(local.container, `select concat(data->>'score', '/', data->>'maxScore') from assessment.outbox_events
  where type = 'assessment.mission_reviewed' and subject_id = '${writtenDraft.id}';`), '18/20', 'L’événement du retour porte le score');
const oralSent = await sendMission({ api, token: b1Learner.token, upload: uploadRecording(b1Learner.token),
  open: { trackVersionId: trackB1.versionId, activityId: oralB1.id } });
assert.deepEqual([oralSent.status, oralSent.definition.oral.maxSeconds, oralSent.definition.criteria.length],
  ['submitted', oralB1.mission.oral.maxSeconds, oralB1.mission.criteria.length], 'L’oral B1 enregistré part chez le référent avec sa grille');
const a2Sent = await sendMission({ api, token: b1Learner.token, upload: uploadRecording(b1Learner.token),
  open: { trackVersionId: trackA2.versionId, activityId: missionA2.id } });
assert.deepEqual(a2Sent.definition.criteria, [], 'Mission A2 sans grille');
await post(`/assessments/missions/${a2Sent.id}/review`, teacher.token, { decision: 'validated', comment: 'Bien.', points: { aufgabe: 3 } }, 400);
await post(`/assessments/missions/${a2Sent.id}/review`, teacher.token, { decision: 'validated', comment: 'Bien.', points: {} }, 400);
const a2Reviewed = await post(`/assessments/missions/${a2Sent.id}/review`, teacher.token, { decision: 'validated', comment: 'Bien.' });
assert.deepEqual([a2Reviewed.review.points, a2Reviewed.review.score, a2Reviewed.review.maxScore], [null, null, null], 'Retour A2 inchangé');

// 7. Test de niveau : un palier par niveau publié (A1, A2, B1, puis B2 en phase 2). Sans B2 publié, B1 réussi et B2
//    annoncé « bientôt », jamais comme ouvert ; avec B2, quatre paliers réussis donnent B2, et un élève qui échoue au
//    palier B2 est placé en B1 avec le B2 annoncé comme ouvert.
const tierCodes = publishedCodes;
const tieredBank = await post('/catalogue/placement-tests', staffToken, { languageId: 'de' }, 201);
const tieredSaved = await put(`/catalogue/placement-tests/${tieredBank.id}`, staffToken,
  { title: `Test de niveau de recette (${tierCodes.length} paliers)`, description: 'Un palier de lecture par niveau publié.',
    tiers: tierCodes.map((code) => bankTier(code)) });
assert.equal(tieredSaved.checks.publishable, true, JSON.stringify(tieredSaved.checks.issues));
await post(`/catalogue/placement-tests/${tieredBank.id}/publish`, staffToken);
assert.deepEqual((await api('/languages', teacher.token)).find((language) => language.id === 'de').placementTiers, tierCodes,
  'Les paliers suivent la banque publiée');
/** Passe le test de niveau à paliers : chaque palier réussi (choix « a »), sauf ceux de `failed` (choix « b »). */
const takePlacement = async (label, failed = []) => {
  const learner = await createAccount(label, 'learner', null);
  await put('/me/language', learner.token, { languageId: 'de' });
  let attempt = await post('/assessments/placements', learner.token, {}, 201);
  const seen = [];
  while (attempt.status === 'in_progress') {
    const code = attempt.currentTier;
    seen.push(code);
    assert.equal(code, tierCodes[seen.length - 1], 'Les paliers se suivent dans l’ordre du test');
    attempt = await api(`/assessments/placements/${attempt.id}/submit`, learner.token, { method: 'POST', headers: { 'Idempotency-Key': randomUUID() },
      body: { tier: code, answers: Object.fromEntries(attempt.questions.map((question) => [question.id, failed.includes(code) ? 'b' : 'a'])) } });
  }
  return attempt;
};
const tiered = await takePlacement('b1-test-niveau');
assert.deepEqual([tiered.status, tiered.result.placedLevel], ['completed', tierCodes.at(-1)], `${tierCodes.length} paliers réussis : niveau ${tierCodes.at(-1)}`);
if (!hasB2) {
  assert.match(tiered.result.summary, /B2 arrive bientôt/, 'Le niveau suivant non publié est annoncé « bientôt »');
  assert.doesNotMatch(tiered.result.summary, /commencer au niveau B2/, 'B2 n’est jamais présenté comme ouvert');
} else {
  assert.match(tiered.result.summary, /jusqu.à B2/, 'Quatre paliers réussis : le résumé annonce le niveau B2');
  assert.doesNotMatch(tiered.result.summary, /B2 arrive bientôt/, 'Le B2 publié n’est plus annoncé « bientôt »');
  const stoppedAtB2 = await takePlacement('b2-test-niveau', ['B2']);
  assert.deepEqual([stoppedAtB2.status, stoppedAtB2.result.placedLevel], ['completed', 'B1'], 'Palier B2 échoué : niveau B1');
  assert.match(stoppedAtB2.result.summary, /peut commencer au niveau B2/, 'Le B2 publié est annoncé comme ouvert après le palier B1');
}

// 8. Indicateurs : filtre B1 accepté, parcours B1 comptés.
await runJob();
consentAll();
const b1Kpis = await api('/tracking/kpis' + horizon + '&level=B1', admin.token);
assert.ok(b1Kpis.goals >= 1, 'Les parcours B1 de la recette sont comptés');
console.log(`Recette B1 réussie · route publique (${publishedCodes.join(', ')}) mise en cache, niveaux dynamiques `
  + `(${hasB2 ? 'B2 publié' : 'B2 en brouillon'}, C1 retiré), durées B1 de `
  + `${b1Months.standard} mois en standard et ${b1Months.intensive} en intensif, ${glossedPrompts} énoncés bilingues sans corrigé, prérequis A2 par `
  + `le diagnostic, ${b1Worked} séances B1 justes (répétitions, dictées, missions), étapes A1 → B1 au prérequis du catalogue, écrit noté 18/20 sur `
  + `grille (refus contrôlés), oral de ${oralB1.mission.oral.maxSeconds} s, mission A2 inchangée, test de niveau à `
  + `${tierCodes.length} paliers et indicateurs B1.`);

// --- Cours B2 (phase 2) : quatre niveaux publiés, aide française repliée, parcours B1 → B2, missions B2 sur grille -------
// Joué dès que content/de/b2 est construit et importé (génération G2) ; les attentes générales (route publique, catalogue,
// modèles de rythme, test de niveau à quatre paliers) sont vérifiées plus haut.
if (hasB2) {
  const noBesideGloss = (prompt) => !prompt.includes('[fr]');
  // 1. Bibliothèque B2 : énoncés transmis tels quels, jamais de traduction affichée [fr], aucun corrigé, grille avant la remise.
  const b2Reader = await createAccount('b2-lecteur', 'learner', teacher.id);
  localSql(local.container, `update identity.profiles set language_id = 'de' where id = '${b2Reader.id}';`);
  const readerB2 = (await api('/learning/library', b2Reader.token)).levels.find((level) => level.levelCode === 'B2');
  assert.equal(readerB2?.trackVersionId, trackB2.versionId, 'La bibliothèque propose le B2 publié');
  assert.deepEqual(readerB2.modules.map((module) => module.id), contentB2.modules.map((module) => module.id));
  let servedB2 = 0;
  let foldedB2 = 0;
  for (const module of readerB2.modules) {
    assert.ok(module.vocabularyCount > 0, `Lexique annoncé pour ${module.id}`);
    for (const [index, item] of module.activities.filter((activity) => activity.kind !== 'lesson').entries()) {
      const served = await api(`/learning/library/${trackB2.versionId}/activities/${item.id}`, b2Reader.token);
      assertNoLeak([served], `Bibliothèque B2 (${item.id})`);
      const source = contentActivities.get(item.id);
      for (const question of served.questions) {
        const expected = importedPrompt(source.questions.find((entry) => entry.id === question.id));
        assert.deepEqual([question.prompt, question.promptDe], [expected.prompt, expected.promptDe], `${item.id}/${question.id} : énoncé transmis tel qu'importé`);
        assert.ok(noBesideGloss(question.prompt), `${item.id}/${question.id} : au B2, jamais [fr]`);
        servedB2++;
        if (question.promptDe) foldedB2++;
      }
      if (served.kind === 'mission') {
        const grid = served.mission?.criteria ?? [];
        assert.ok([4, 5].includes(grid.length) && grid.reduce((sum, criterion) => sum + criterion.maxPoints, 0) === 20,
          `${item.id} : grille de 20 points servie avant la remise`);
        assert.ok(grid.every((criterion) => noBesideGloss(criterion.label)), `${item.id} : grille B2 en allemand, aide repliée`);
        assert.ok(!JSON.stringify(served).includes('"points"'), `${item.id} : aucun point avant le retour`);
      }
      if (index === 0) assert.deepEqual(leaks((await api(`/lessons/${item.lessonId}`, b2Reader.token)).questions), [], `Aperçu de ${item.id} sans corrigé`);
    }
  }
  assert.ok(servedB2 >= 300 && foldedB2 > 0, `Énoncés B2 contrôlés : ${servedB2}, dont ${foldedB2} avec l’aide repliée`);

  // 2. Parcours B1 → B2 : estimation, attribution avec le prérequis B1 confirmé par le diagnostic, séances B2 travaillées.
  const b2Learner = await createAccount('b2-parcours', 'learner', teacher.id);
  localSql(local.container, `update identity.profiles set language_id = 'de' where id = '${b2Learner.id}';`);
  const b2Estimate = await post('/learning/paths/estimate', b2Learner.token,
    { startLevel: 'B1', targetLevel: 'B2', startDate: inDays(1), targetDate: inDays(240) });
  assert.deepEqual(b2Estimate.allowedTargets, ['B2'], 'Depuis B1 : B2');
  assert.deepEqual(b2Estimate.levels.map((level) => [level.levelCode, level.trackVersionId]), [['B2', trackB2.versionId]]);
  const twoLevels = await post('/learning/paths/estimate', b2Learner.token,
    { startLevel: 'A2', targetLevel: 'B2', startDate: inDays(1), targetDate: inDays(540) });
  assert.deepEqual(twoLevels.levels.map((level) => level.levelCode), ['B1', 'B2'], 'Depuis A2 : B1 puis B2');
  const b2Course = await post('/learning/enrollments', teacher.token, { learnerId: b2Learner.id, trackVersionId: trackB2.versionId,
    startLevel: 'B1', template: 'standard', startDate: inDays(1) }, 201);
  assert.deepEqual([b2Course.goal.prerequisiteLevel, b2Course.goal.prerequisiteMet], ['B1', false], 'Le B2 exige le B1 : à confirmer par le diagnostic');
  assert.ok(contentB2.diagnostic.questions.some((question) => question.moduleRef === 'prerequis'), 'Le diagnostic B2 évalue les acquis B1');
  const b2Diagnostic = await api(goalPath(b2Course.id, 'diagnostic'), b2Learner.token);
  const b2DiagnosticGrade = await api('/assessments/diagnostics', b2Learner.token, { method: 'POST',
    headers: { 'Idempotency-Key': randomUUID() }, body: { lessonId: b2Diagnostic.lessonId, answers: diagnosticAnswers(contentB2, ['prerequis']) } });
  const b2Diagnosed = await post(goalPath(b2Course.id, 'diagnostic'), b2Learner.token, { attemptId: b2DiagnosticGrade.id });
  assert.equal(b2Diagnosed.goal.diagnosticPrerequisite, true, 'Le diagnostic confirme les acquis B1');
  // Élève suivi : le diagnostic propose, le référent confirme le point de départ.
  const b2Confirmed = await put(goalPath(b2Course.id, 'starting-point'), teacher.token,
    { acquiredModules: b2Diagnosed.goal.diagnosticModules ?? [], prerequisiteMet: true });
  assert.equal(b2Confirmed.goal.prerequisiteMet, true, 'Le référent confirme le prérequis B1');
  const b2Proposal = await api(goalPath(b2Course.id, 'proposal'), teacher.token);
  assert.equal(b2Proposal.overflowCount, 0, 'Le B2 tient dans la durée conseillée du modèle standard');
  const b2Plan = await post(goalPath(b2Course.id, 'proposal/validate'), teacher.token, { number: b2Proposal.number });
  assert.equal(b2Plan.goal.status, 'active');
  await checkSupports(await api(`/learning/sessions/${b2Plan.sessions[0].id}`, b2Learner.token));
  const b2Types = new Set();
  let b2Worked = 0;
  for (const session of b2Plan.sessions) {
    if (b2Types.has('speak') || b2Worked >= 14) break;
    const before = await api(`/learning/sessions/${session.id}`, b2Learner.token);
    if (before.activities.some((activity) => activity.kind === 'assessment')) continue;
    for (const activity of before.activities) {
      for (const question of activity.questions ?? []) assert.ok(noBesideGloss(question.prompt), `Séance B2 : ${activity.id}/${question.id} sans [fr]`);
    }
    const worked = await workSession(session.id, b2Learner.token);
    assert.equal(worked.session.status, 'completed', `Séance B2 ${session.id} terminée`);
    for (const activity of worked.activities.filter((item) => item.kind === 'exercise')) {
      for (const question of sourceOf(activity).questions ?? []) b2Types.add(question.type ?? 'choice');
    }
    b2Worked++;
  }
  assert.ok(b2Types.has('speak'), `Séances B2 travaillées (${b2Worked}) : répétitions de la discussion réussies (seuil 70)`);

  // 3. Parcours A0 → B2 en quatre étapes : le prérequis de chaque étape vient du catalogue.
  const b2StepLearner = await createAccount('b2-etapes', 'learner', teacher.id);
  localSql(local.container, `update identity.profiles set language_id = 'de' where id = '${b2StepLearner.id}';`);
  const b2Beginner = await post('/assessments/placements', b2StepLearner.token, { declaredBeginner: true }, 201);
  const b2Path = await post('/learning/paths', b2StepLearner.token,
    { placementAttemptId: b2Beginner.id, targetLevel: 'B2', startDate: inDays(1), targetDate: inDays(760) }, 201);
  assert.deepEqual(b2Path.steps.map((step) => step.levelCode), ['A1', 'A2', 'B1', 'B2'], 'Parcours A1 → B2 en quatre étapes');
  const b2PathProposal = await put(`/learning/paths/${b2Path.id}/availability`, b2StepLearner.token, { days: fiveDays(60) });
  assert.deepEqual(b2PathProposal.levels.map((level) => level.levelCode), ['A1', 'A2', 'B1', 'B2']);

  // 4. Missions B2 : écrit de plus de 1 500 caractères accepté et noté sur grille, oral long.
  const missionsB2 = activitiesOf(contentB2).filter((activity) => activity.kind === 'mission');
  for (const module of contentB2.modules.filter((item) => item.id.endsWith('-atelier'))) {
    assert.deepEqual(module.activities.filter((activity) => activity.kind === 'mission').map((activity) => activity.id.split('-').at(-1)).sort(),
      ['schreiben', 'sprechen'], `${module.id} : une mission écrite et une mission orale`);
  }
  const writtenB2 = missionsB2.filter((activity) => activity.mission.written && !activity.mission.oral)
    .sort((a, b) => b.mission.written.maxChars - a.mission.written.maxChars)[0];
  const oralB2 = missionsB2.filter((activity) => activity.mission.oral && !activity.mission.written)
    .sort((a, b) => b.mission.oral.maxSeconds - a.mission.oral.maxSeconds)[0];
  assert.ok(writtenB2 && oralB2, 'Missions écrites et orales B2');
  const b2Draft = await post('/assessments/missions', b2Learner.token, { trackVersionId: trackB2.versionId, activityId: writtenB2.id }, 201);
  assert.deepEqual([b2Draft.review, b2Draft.definition.criteria], [null, writtenB2.mission.criteria], 'La grille B2 est figée dans la remise');
  const maxChars = writtenB2.mission.written.maxChars;
  await put(`/assessments/missions/${b2Draft.id}`, b2Learner.token, { text: 'x'.repeat(maxChars + 1) }, 400);
  const longText = 'Ich halte diese Lösung für sinnvoll. '.repeat(Math.floor(maxChars / 37)).trim();
  assert.ok(longText.length > 1500 || maxChars < 1540, 'Texte de recette au-delà de l’ancienne limite de 1 500 caractères');
  await put(`/assessments/missions/${b2Draft.id}`, b2Learner.token, { text: longText });
  const b2Sent = await completeMission({ api, token: b2Learner.token, mission: b2Draft });
  assert.deepEqual([b2Sent.status, b2Sent.reviewerKind], ['submitted', 'teacher'], 'L’écrit B2 arrive chez le référent');
  const b2Grid = b2Draft.definition.criteria;
  const b2Points = Object.fromEntries(b2Grid.map((criterion, index) => [criterion.id, criterion.maxPoints - (index === 0 ? 3 : 0)]));
  await post(`/assessments/missions/${b2Draft.id}/review`, teacher.token, { decision: 'validated', comment: 'Gut.' }, 400);
  const b2Reviewed = await post(`/assessments/missions/${b2Draft.id}/review`, teacher.token,
    { decision: 'validated', comment: 'Stärken: klarer Aufbau.\nNoch üben: Konnektoren (St).\nRückfrage: Welches Beispiel überzeugt Sie am meisten?', points: b2Points });
  assert.deepEqual([b2Reviewed.review.score, b2Reviewed.review.maxScore], [17, 20], 'Écrit B2 noté 17/20 sur la grille');
  assert.deepEqual((await api(`/assessments/missions/${b2Draft.id}`, b2Learner.token)).review.points, b2Points, 'L’élève voit ses points');
  const b2Oral = await sendMission({ api, token: b2Learner.token, upload: uploadRecording(b2Learner.token),
    open: { trackVersionId: trackB2.versionId, activityId: oralB2.id } });
  assert.deepEqual([b2Oral.status, b2Oral.definition.oral.maxSeconds, b2Oral.definition.criteria.length],
    ['submitted', oralB2.mission.oral.maxSeconds, oralB2.mission.criteria.length], 'L’oral B2 enregistré part chez le référent avec sa grille');

  // 5. Indicateurs : filtre B2 accepté, parcours B2 comptés.
  await runJob();
  consentAll();
  const b2Kpis = await api('/tracking/kpis' + horizon + '&level=B2', admin.token);
  assert.ok(b2Kpis.goals >= 1, 'Les parcours B2 de la recette sont comptés');
  console.log(`Recette B2 réussie · quatre niveaux publiés (route publique, catalogue, durées B2 de ${b2Months.standard} mois en standard `
    + `et ${b2Months.intensive} en intensif), ${servedB2} énoncés B2 sans [fr] ni corrigé (${foldedB2} avec l’aide repliée, `
    + `${b2FoldedPrompts} au catalogue), prérequis B1 par le diagnostic, ${b2Worked} séances B2 justes (répétitions de la `
    + `discussion), étapes A1 → B2, écrit de ${longText.length} caractères noté 17/20, oral de ${oralB2.mission.oral.maxSeconds} s, `
    + 'test de niveau à quatre paliers (B2, et B1 avec B2 ouvert) et indicateurs B2.');
} else {
  console.log('Recette B2 non jouée : content/de/b2 n’est pas encore construit (le B2 reste au catalogue en brouillon).');
}

// --- Ciné-club : film d'essai importé par l'API, lecture sans corrigé, remise et corrigé, mots, propositions (EVO-055) ---
// Film d'essai propre à la recette (identifiant fixe, réimporté à chaque passage, retiré à la fin) : aucun accès à YouTube,
// l'identifiant de vidéo n'est jamais chargé. Les films réels (content/de/cine) ne sont ni lus ni modifiés.
{
  const filmId = 'recette-cine';
  const cineQuestions = (extra = []) => [
    { id: 'q1', type: 'choice', prompt: 'Où se passe la scène ?', explanation: 'Les annonces et les quais situent la scène à la gare.',
      options: [{ id: 'a', label: 'À la gare', correct: true, feedback: 'Oui : on entend les annonces.' },
        { id: 'b', label: 'Au café', correct: false }] },
    { id: 'q2', type: 'choice', prompt: 'Que demande le personnage ?', explanation: 'Il demande le chemin vers son hôtel.',
      options: [{ id: 'a', label: 'Son chemin', correct: true }, { id: 'b', label: 'Un billet', correct: false }] },
    { id: 'q3', type: 'fill', prompt: 'Complétez la phrase.', explanation: 'ankommen est séparable : la particule va à la fin.',
      spec: { text: 'Der Zug [[1]] um zehn Uhr an.', blanks: [{ id: '1', accept: ['kommt'] }] } },
    { id: 'q4', type: 'order', prompt: 'Remettez les mots dans l’ordre.', explanation: 'Le verbe conjugué est en deuxième position.',
      spec: { answers: [['Ich', 'suche', 'den', 'Bahnhof.']] } },
    { id: 'q5', type: 'match', prompt: 'Associez chaque mot à sa traduction.', explanation: 'Vocabulaire de la séquence.',
      spec: { pairs: [{ left: 'der Bahnhof', right: 'la gare' }, { left: 'die Fahrkarte', right: 'le billet' }] } },
    ...extra,
  ];
  const cineSequence = (number, start, questions = cineQuestions()) => ({
    id: `${filmId}-0${number}`, position: number, title: `Séquence ${number}`, start, end: start + 420, approx: number === 2,
    context: 'Avant de regarder : le personnage arrive en ville. [fr] Que cherche-t-il ?',
    keywords: [
      { word: 'Bahnhof', article: 'der', plural: 'Bahnhöfe', translation: 'la gare', note: null },
      { word: 'Fahrkarte', article: 'die', plural: 'Fahrkarten', translation: 'le billet' },
      { word: 'ankommen', translation: 'arriver', note: 'séparable : an|kommen' },
      { word: 'Entschuldigung', translation: 'pardon' }],
    questions,
  });
  const filmDocument = (first = cineQuestions()) => ({
    format: 1,
    film: { id: filmId, languageId: 'de', levelId: 'a1', title: 'Film de recette', description: 'Film d’essai de la recette.',
      provider: 'youtube', videoId: 'AbCdEfGhIj0', channel: 'Chaîne de recette', videoUrl: 'https://www.youtube.com/watch?v=AbCdEfGhIj0',
      courseUrl: 'https://example.org/cours', credit: 'Film : recette, lecteur YouTube', licenseNote: 'Essai de recette.',
      durationSeconds: 3600, position: 99 },
    sequences: [cineSequence(1, 0, first), cineSequence(2, 420)],
  });
  const firstLesson = `cine-${filmId}-01`;

  // 1. Comptes : élève accompagné, élève autonome et son correcteur désigné, professeur tiers.
  const cineLearner = await createAccount('cine-eleve', 'learner', teacher.id);
  const cineAuto = await createAccount('cine-autonome', 'learner', null);
  localSql(local.container, `update identity.profiles set language_id = 'de' where id in ('${cineLearner.id}', '${cineAuto.id}');`);
  const cineReviewer = await createStaff('cine-correcteur', 'staff');
  await put(`/admin/users/${cineReviewer.id}/permissions`, admin.token, { permissions: ['correction'] });
  assert.equal((await put(`/admin/users/${cineAuto.id}/reviewer`, admin.token, { reviewerId: cineReviewer.id })).user.reviewerId,
    cineReviewer.id);
  const cineOutsider = await createStaff('cine-tiers', 'teacher');

  // 2. Import par l'API (administration) : structure contrôlée, brouillon invisible des élèves.
  await put(`/catalogue/films/${filmId}`, cineLearner.token, filmDocument(), 403);
  await api('/catalogue/films', teacher.token, { status: 403 });
  const badBounds = filmDocument();
  badBounds.sequences[0].end = 120;
  assert.match((await put(`/catalogue/films/${filmId}`, admin.token, badBounds, 400)).message, /3 à 15 minutes/);
  const badVideo = filmDocument();
  badVideo.film.videoUrl = 'https://example.org/video.mp4';
  assert.match((await put(`/catalogue/films/${filmId}`, admin.token, badVideo, 400)).message, /youtube\.com\/watch/);
  const withTranscript = filmDocument();
  withTranscript.sequences[0].transcript = 'Texte recopié';
  const transcriptRefusal = await fetch(`${gateway}/api/v1/catalogue/films/${filmId}`, { method: 'PUT',
    headers: { Authorization: `Bearer ${admin.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(withTranscript), signal: AbortSignal.timeout(12_000) });
  assert.equal(transcriptRefusal.status, 400, 'Aucune transcription ne peut entrer au catalogue');
  let imported = await put(`/catalogue/films/${filmId}`, admin.token, filmDocument());
  if (imported.film.status === 'published') {
    await post(`/catalogue/films/${filmId}/retire`, admin.token);
    imported = await api(`/catalogue/films/${filmId}`, admin.token);
  }
  assert.deepEqual([imported.film.status, imported.checks.publishable, imported.sequences.map((sequence) => sequence.lessonId)],
    ['draft', true, [firstLesson, `cine-${filmId}-02`]]);
  assert.equal(imported.sequences[0].questions[0].options[0].correct, true, 'L’éditeur relit le corrigé');
  assert.deepEqual((await put(`/catalogue/films/${filmId}`, admin.token, imported)).sequences.map((sequence) => sequence.id),
    [`${filmId}-01`, `${filmId}-02`], 'Le document de l’éditeur fait l’aller-retour');
  assert.ok((await api('/catalogue/films', admin.token)).some((film) => film.id === filmId && film.sequenceCount === 2));
  await api(`/films/${filmId}`, cineLearner.token, { status: 404 });
  await api(`/lessons/${firstLesson}`, cineLearner.token, { status: 404 });
  await submitExercise({ api: (path, token, options) => api(path, token, { ...options, status: 404 }), token: cineLearner.token,
    lessonId: firstLesson, roundId: randomUUID(), answers: { q1: { choice: 'a' } } });
  assert.ok(!(await api('/films?languageId=de&level=A1', cineLearner.token)).some((film) => film.id === filmId),
    'Un film en brouillon n’est pas proposé');

  // 3. Publication et lecture sans corrigé (liste, film, leçon « après »).
  assert.equal((await post(`/catalogue/films/${filmId}/publish`, admin.token)).status, 'published');
  assert.equal((await post(`/catalogue/films/${filmId}/publish`, admin.token)).status, 'published', 'Publier deux fois ne change rien');
  const listed = (await api('/films?languageId=de&level=A1', cineLearner.token)).find((film) => film.id === filmId);
  assert.ok(listed, 'Le film publié est proposé au niveau A1');
  assert.deepEqual([listed.sequences.length, listed.sequences[0].questions, listed.sequences[0].questionCount], [2, null, 5]);
  assert.ok(!(await api('/films?languageId=de&level=A2', cineLearner.token)).some((film) => film.id === filmId));
  await api('/films?level=a1', cineLearner.token, { status: 400 });
  const servedFilm = await api(`/films/${filmId}`, cineLearner.token);
  assert.deepEqual(leaks(servedFilm), [], 'Aucun corrigé dans le film servi');
  assert.deepEqual([servedFilm.credit, servedFilm.videoId, servedFilm.sequences[1].approx], ['Film : recette, lecteur YouTube', 'AbCdEfGhIj0', true]);
  const servedLesson = await api(`/lessons/${firstLesson}`, cineLearner.token);
  assert.deepEqual(leaks(servedLesson), [], 'Aucun corrigé dans la leçon « après »');
  assert.equal(servedLesson.transcript, null);
  assert.deepEqual(servedLesson.questions.map((question) => question.id), servedFilm.sequences[0].questions.map((question) => question.id));

  // 4. Remise hors séance et corrigé par question (clé d'exercice servie pour une leçon sans version).
  const cineRound = await answerActivity({ api, token: cineLearner.token, content: { questions: cineQuestions() },
    view: servedFilm.sequences[0], lessonId: firstLesson });
  const cineResult = await submitExercise({ api, token: cineLearner.token, lessonId: firstLesson, ...cineRound });
  assertAllRight(cineResult, 'Questions « après » du film');
  assert.equal((await api(`/assessments/exercises/${cineResult.grade.id}`, teacher.token)).questions.length, 5,
    'Le référent relit le corrigé');
  const wrong = await submitExercise({ api, token: cineLearner.token, lessonId: firstLesson, roundId: randomUUID(),
    answers: { ...cineRound.answers, q1: { choice: 'b' } } });
  const wrongReview = wrong.questions.find((question) => question.id === 'q1');
  assert.deepEqual([wrong.grade.correct, wrongReview.status], [4, 'incorrect'], 'Une mauvaise réponse est corrigée');
  assert.ok(wrongReview.explanation, 'L’explication est servie après la remise');
  // Réimport d'un film publié : la clé n'est pas figée, la nouvelle question est corrigée aussitôt.
  const sixth = { id: 'q6', type: 'choice', prompt: 'Le personnage est-il pressé ?', explanation: 'Il court vers le quai.',
    options: [{ id: 'a', label: 'Oui', correct: true }, { id: 'b', label: 'Non', correct: false }] };
  assert.equal((await put(`/catalogue/films/${filmId}`, admin.token, filmDocument(cineQuestions([sixth])))).film.status, 'published');
  const incomplete = filmDocument(cineQuestions().slice(0, 4));
  assert.match((await put(`/catalogue/films/${filmId}`, admin.token, incomplete, 409)).message, /5 à 8 questions/,
    'Un film publié exige un document complet');
  const reread = await api(`/films/${filmId}`, cineLearner.token);
  assert.equal(reread.sequences[0].questions.length, 6);
  const sixRound = await answerActivity({ api, token: cineLearner.token, content: { questions: cineQuestions([sixth]) },
    view: reread.sequences[0], lessonId: firstLesson });
  const sixResult = await submitExercise({ api, token: cineLearner.token, lessonId: firstLesson, ...sixRound });
  assertAllRight(sixResult, 'Film réimporté');
  assert.equal(sixResult.grade.total, 6);

  // 5. Carnet de mots : l'élève note, corrige et supprime ; son référent lit ; un tiers est refusé.
  const noted = await post('/learning/words', cineLearner.token,
    { word: ' Bahnhof ', note: 'la gare', sourceKind: 'film', sourceId: `${filmId}-01` }, 201);
  assert.deepEqual([noted.word, noted.note, noted.sourceKind, noted.sourceId, noted.languageId],
    ['Bahnhof', 'la gare', 'film', `${filmId}-01`, 'de']);
  await post('/learning/words', cineLearner.token, { word: 'bahnhof', note: '', sourceKind: 'film', sourceId: `${filmId}-01` }, 409);
  const manual = await post('/learning/words', cineLearner.token, { word: 'doch', note: 'si (réponse)', sourceKind: 'manual', sourceId: null }, 201);
  await post('/learning/words', cineLearner.token, { word: 'Termin', note: '', sourceKind: 'activity',
    sourceId: `${a1.versionId}/hallo` }, 201);
  await post('/learning/words', cineLearner.token, { word: 'Zug', sourceKind: 'manual', sourceId: `${filmId}-01` }, 400);
  await post('/learning/words', teacher.token, { word: 'Zug', sourceKind: 'manual', sourceId: null }, 403);
  const edited = await api(`/learning/words/${noted.id}`, cineLearner.token, { method: 'PATCH', body: { note: 'la gare (f. : die Station)' } });
  assert.equal(edited.note, 'la gare (f. : die Station)');
  await api(`/learning/words/${noted.id}`, teacher.token, { method: 'PATCH', body: { note: 'x' }, status: 403 });
  await api(`/learning/words/${manual.id}`, cineAuto.token, { method: 'DELETE', status: 404 });
  assert.deepEqual(await api(`/learning/words/${manual.id}`, cineLearner.token, { method: 'DELETE' }), { id: manual.id, deleted: true });
  const carnet = await api('/learning/words', cineLearner.token);
  assert.deepEqual(carnet.map((word) => word.word), ['Termin', 'Bahnhof']);
  assert.equal((await api(`/learning/words?learnerId=${cineLearner.id}`, teacher.token)).length, 2, 'Le référent lit le carnet');
  await api(`/learning/words?learnerId=${cineLearner.id}`, cineOutsider.token, { status: 403 });
  await api(`/learning/words?learnerId=${cineLearner.id}`, cineAuto.token, { status: 403 });
  await api('/learning/words', teacher.token, { status: 403 });

  // 6. Séquences proposées : référent, correcteur désigné et administration ; tiers et élève refusés.
  const proposal = { learnerId: cineLearner.id, sequenceId: `${filmId}-02`, note: 'Regarde-la avant jeudi.' };
  const proposed = await post('/learning/film-recommendations', teacher.token, proposal, 201);
  assert.deepEqual([proposed.filmId, proposed.recommendedByRole, proposed.dismissedAt], [filmId, 'teacher', null]);
  await post('/learning/film-recommendations', teacher.token, proposal, 409);
  await post('/learning/film-recommendations', cineOutsider.token, proposal, 403);
  await post('/learning/film-recommendations', cineReviewer.token, proposal, 403);
  await post('/learning/film-recommendations', cineLearner.token, proposal, 403);
  await post('/learning/film-recommendations', teacher.token, { ...proposal, sequenceId: 'film-inconnu-01' }, 404);
  const byReviewer = await post('/learning/film-recommendations', cineReviewer.token,
    { learnerId: cineAuto.id, sequenceId: `${filmId}-01`, note: '' }, 201);
  assert.equal(byReviewer.recommendedByRole, 'reviewer');
  assert.equal((await post('/learning/film-recommendations', admin.token,
    { learnerId: cineAuto.id, sequenceId: `${filmId}-02` }, 201)).recommendedByRole, 'admin');
  await api(`/learning/film-recommendations?learnerId=${cineAuto.id}`, cineOutsider.token, { status: 403 });
  assert.equal((await api(`/learning/film-recommendations?learnerId=${cineAuto.id}`, cineReviewer.token)).length, 2);

  // 7. Agrégation : dernier résultat, mots par séquence, propositions en cours ; puis l'élève écarte la proposition.
  let cine = await api('/learning/cine?level=A1', cineLearner.token);
  let cineFilm = cine.films.find((film) => film.id === filmId);
  assert.deepEqual([cine.languageId, cine.level, cine.wordCount], ['de', 'A1', 2]);
  assert.deepEqual([cineFilm.sequences[0].lastResult?.attemptId, cineFilm.sequences[0].lastResult?.total], [sixResult.grade.id, 6],
    'Le dernier résultat est la remise la plus récente');
  assert.deepEqual(cineFilm.sequences[0].words.map((word) => word.word), ['Bahnhof']);
  assert.equal(cineFilm.sequences[1].recommendation?.id, proposed.id);
  assert.ok(cine.recommendations.some((item) => item.id === proposed.id));
  assert.deepEqual(leaks(cine.films.map((film) => film.sequences.map(({ lastResult, ...sequence }) => sequence))), [],
    'Aucun corrigé dans l’agrégation (lastResult ne porte que le score)');
  assert.ok(cineFilm.sequences.every((sequence) => !('questions' in sequence)));
  const asReferent = await api(`/learning/cine?learnerId=${cineLearner.id}`, teacher.token);
  assert.equal(asReferent.films.find((film) => film.id === filmId).sequences[0].lastResult?.attemptId, sixResult.grade.id,
    'Le référent voit le score');
  assert.ok((await api(`/learning/cine?level=A1&learnerId=${cineAuto.id}`, cineReviewer.token)).films
    .find((film) => film.id === filmId).sequences[0].recommendation, 'Le correcteur désigné voit ses propositions');
  await api(`/learning/cine?learnerId=${cineLearner.id}`, cineOutsider.token, { status: 403 });
  await api(`/learning/cine?learnerId=${cineLearner.id}`, cineReviewer.token, { status: 403 });
  await post(`/learning/film-recommendations/${proposed.id}/dismiss`, teacher.token, {}, 403);
  await post(`/learning/film-recommendations/${proposed.id}/dismiss`, cineAuto.token, {}, 404);
  assert.ok((await post(`/learning/film-recommendations/${proposed.id}/dismiss`, cineLearner.token)).dismissedAt);
  cine = await api('/learning/cine?level=A1', cineLearner.token);
  cineFilm = cine.films.find((film) => film.id === filmId);
  assert.deepEqual([cineFilm.sequences[1].recommendation, cine.recommendations.some((item) => item.id === proposed.id)], [null, false]);
  assert.ok((await api('/learning/film-recommendations', cineLearner.token)).find((item) => item.id === proposed.id).dismissedAt,
    'La proposition écartée reste dans l’historique');

  // 8. Retrait : le film n'est plus servi ni corrigé ; les remises passées gardent leur corrigé.
  assert.equal((await post(`/catalogue/films/${filmId}/retire`, admin.token)).status, 'draft');
  await post(`/catalogue/films/${filmId}/retire`, admin.token, {}, 409);
  await api(`/films/${filmId}`, cineLearner.token, { status: 404 });
  assert.equal((await api(`/films/${filmId}`, admin.token)).id, filmId, 'Aperçu de l’éditeur');
  assert.ok(!(await api('/learning/cine', cineLearner.token)).films.some((film) => film.id === filmId));
  assert.equal((await api(`/assessments/exercises/${cineResult.grade.id}`, cineLearner.token)).questions.length, 5);
  console.log('Recette Ciné-club réussie · film d’essai importé par l’API (structure contrôlée, brouillon invisible), publié, '
    + 'servi sans corrigé (liste, film, leçon « après »), remis et corrigé hors séance, réimporté avec une question de plus '
    + 'corrigée aussitôt, carnet de mots (ajout, doublon, note, suppression), propositions du référent, du correcteur '
    + 'désigné et de l’administration, refus des tiers, agrégation, puis retrait.');
}

// --- P2 « Pédagogie et Échanges » : messagerie, questions sur le cours, notifications, profil, cartes (contrat 1.14.0) -----
// Comptes propres : élève accompagné (rattaché par l'administration : événement teacher_assigned), élève autonome avec
// correcteur désigné, élève autonome seul, élève d'une autre langue, élève au contrat en attente du professeur.
const p2Learner = await createAccount('p2-eleve', 'learner', null);
const p2Auto = await createAccount('p2-autonome', 'learner', null);
const p2Solo = await createAccount('p2-seul', 'learner', null);
const p2Foreign = await createAccount('p2-anglais', 'learner', null);
localSql(local.container, `update identity.profiles set language_id = 'de' where id in ('${p2Learner.id}', '${p2Auto.id}', '${p2Solo.id}');
  update identity.profiles set language_id = 'en' where id = '${p2Foreign.id}';`);
await put(`/admin/users/${p2Learner.id}/teacher`, admin.token, { teacherId: teacher.id });
const p2Reviewer = await createStaff('p2-correcteur', 'staff');
await put(`/admin/users/${p2Reviewer.id}/permissions`, admin.token, { permissions: ['correction'] });
await put(`/admin/users/${p2Auto.id}/reviewer`, admin.token, { reviewerId: p2Reviewer.id });
const bell = (token) => api('/notifications/summary', token);
const todoCount = (summary, kind) => summary.todo.find((item) => item.kind === kind)?.count ?? 0;

// Messagerie (EVO-012) : fils par canal, accusé de lecture, réponse de l'élève, compatibilité, droits, bornes et débit.
{
  const thread = (learnerId, channel) => `/messages/threads/${learnerId}/${channel}`;
  const say = (token, learnerId, channel, text, status = 201, extra = {}) =>
    post(thread(learnerId, channel), token, { text, clientId: randomUUID(), ...extra }, status);

  // 1. L'élève écrit à son professeur ; non-lu chez le professeur ; lecture ; accusé ; réponse ; clientId rejoué.
  const clientId = randomUUID();
  const question = await post(thread(p2Learner.id, 'teacher'), p2Learner.token,
    { text: 'Bonjour, je bloque sur le Perfekt avec sein.', clientId }, 201);
  assert.deepEqual([question.authorRole, question.mine, question.readByOther], ['learner', true, false]);
  assert.equal((await post(thread(p2Learner.id, 'teacher'), p2Learner.token,
    { text: 'Bonjour, je bloque sur le Perfekt avec sein.', clientId }, 200)).id, question.id, 'Un envoi rejoué renvoie le même message');
  const learnerThreads = (await api('/messages/threads', p2Learner.token)).threads.map((item) => item.channel);
  assert.ok(learnerThreads.includes('teacher') && learnerThreads.includes('team') && !learnerThreads.includes('reviewer'),
    'Élève accompagné : fils du professeur et de l’équipe');
  const inboxRow = (await api('/messages/threads', teacher.token)).threads
    .find((item) => item.learnerId === p2Learner.id && item.channel === 'teacher');
  assert.deepEqual([inboxRow?.unread, inboxRow?.canWrite, inboxRow?.lastMessage?.id], [1, true, question.id],
    'Le professeur voit le message non lu dans sa boîte de réception');
  assert.ok(todoCount(await bell(teacher.token), 'messages') >= 1, 'La cloche du professeur compte le message non lu');
  assert.equal((await post(`${thread(p2Learner.id, 'teacher')}/read`, teacher.token, { upTo: question.id })).unread, 0);
  assert.equal((await api(thread(p2Learner.id, 'teacher'), p2Learner.token)).messages.find((item) => item.id === question.id).readByOther,
    true, 'L’élève voit « Lu » sous son message');
  const answer = await say(teacher.token, p2Learner.id, 'teacher', 'Avec sein pour les verbes de déplacement : ich bin gefahren.');
  assert.deepEqual([answer.authorRole, answer.mine], ['teacher', true]);
  assert.equal(todoCount(await bell(p2Learner.token), 'messages'), 1, 'La cloche de l’élève compte la réponse');
  const page = await api(`${thread(p2Learner.id, 'teacher')}?limit=1`, p2Learner.token);
  assert.deepEqual([page.messages.length, page.messages[0].id, page.messages[0].mine], [1, answer.id, false], 'Page la plus récente');
  assert.ok(page.nextBefore, 'Une page plus ancienne existe');
  assert.ok((await api(`${thread(p2Learner.id, 'teacher')}?before=${encodeURIComponent(page.nextBefore)}&limit=50`, p2Learner.token))
    .messages.some((item) => item.id === question.id), 'La page plus ancienne contient la question');
  await api(`${thread(p2Learner.id, 'teacher')}?before=2026-01-01`, p2Learner.token, { status: 400 });
  assert.equal((await post(`${thread(p2Learner.id, 'teacher')}/read`, p2Learner.token, { upTo: answer.id })).unread, 0);
  assert.equal(todoCount(await bell(p2Learner.token), 'messages'), 0, 'Lue par l’élève : sa cloche retombe');
  assert.equal((await api(thread(p2Learner.id, 'teacher'), teacher.token)).messages.find((item) => item.id === answer.id).readByOther,
    true, 'Le professeur voit « Lu » sous sa réponse');

  // 2. Compatibilité : /tracking/messages sert les messages du personnel du canal teacher, et y écrit.
  const legacy = await api('/tracking/messages', p2Learner.token);
  assert.ok(legacy.some((item) => item.id === answer.id) && !legacy.some((item) => item.id === question.id),
    '/tracking/messages : la réponse du professeur, jamais le message de l’élève');
  const legacyPost = await post('/tracking/messages', teacher.token, { learnerId: p2Learner.id, text: 'Encouragement par l’ancienne route.' });
  assert.ok((await api(thread(p2Learner.id, 'teacher'), p2Learner.token)).messages
    .some((item) => item.id === legacyPost.id && item.authorRole === 'teacher'), 'L’ancienne route écrit dans le fil du professeur');
  assert.deepEqual(Object.keys(legacy.find((item) => item.id === answer.id)).sort(),
    ['alertId', 'authorId', 'id', 'learnerId', 'resumedAt', 'sentAt', 'text'], '/tracking/messages garde sa forme');
  await post('/tracking/messages', teacher.token, { learnerId: p2Learner.id, text: 'x'.repeat(501) }, 400);
  assert.equal((await post('/tracking/messages', teacher.token, { learnerId: p2Learner.id, text: 'x'.repeat(500) })).text.length, 500,
    'POST /tracking/messages reste limité à 500 caractères');

  // 3. Droits : tiers refusés, canal sans titulaire, équipe, correcteur désigné, administration en lecture seule.
  await api(thread(p2Learner.id, 'teacher'), otherTeacher.token, { status: 403 });
  await say(otherTeacher.token, p2Learner.id, 'teacher', 'Je ne suis pas son professeur.', 403);
  await say(p2Auto.token, p2Learner.id, 'teacher', 'Fil d’un autre élève.', 403);
  await say(p2Learner.token, p2Learner.id, 'reviewer', 'Je n’ai pas de correcteur.', 403);
  await say(p2Solo.token, p2Solo.id, 'reviewer', 'Je n’ai pas de correcteur.', 403);
  await say(admin.token, p2Learner.id, 'teacher', 'L’administration n’écrit pas ici.', 403);
  assert.ok((await api(thread(p2Learner.id, 'teacher'), admin.token)).messages.length >= 3, 'L’administration lit le fil');
  const toTeam = await say(p2Solo.token, p2Solo.id, 'team', 'Bonjour, comment changer mon rythme ?');
  // EVO-144 : sans le droit « Écrire aux utilisateurs », l'administrateur lit le fil de l'équipe sans y écrire ni compter
  // ses non-lus ; le chef (rang rendu le temps de la délégation) lui donne le droit, puis le lui retire après sa réponse.
  const readOnlyTeam = (await api('/messages/threads', admin.token)).threads
    .find((item) => item.learnerId === p2Solo.id && item.channel === 'team');
  assert.deepEqual([readOnlyTeam?.unread, readOnlyTeam?.canWrite], [0, false], 'Sans le droit : fil de l’équipe en lecture');
  assert.equal((await say(admin.token, p2Solo.id, 'team', 'Sans le droit.', 403)).message,
    'Vous lisez cette conversation sans y écrire : il faut le droit « Écrire aux utilisateurs ».');
  localSql(local.container, `update identity.profiles set admin_rank = null where admin_rank = 'chief';
    update identity.profiles set admin_rank = 'chief' where id = '${chief.id}';`);
  await put(`/admin/users/${admin.id}/rights`, chief.token, { rights: [...adminDefaults, 'messages.team'] });
  localSql(local.container, `update identity.profiles set admin_rank = null where id = '${chief.id}';`);
  assert.ok((await api('/me', admin.token)).rights.includes('messages.team'), 'Droit « Écrire aux utilisateurs » délégué');
  assert.ok((await api('/messages/threads', admin.token)).threads.some((item) => item.learnerId === p2Solo.id && item.channel === 'team'
    && item.unread >= 1 && item.canWrite), 'L’administration voit le fil de l’équipe');
  const teamAnswer = await say(admin.token, p2Solo.id, 'team', 'Bonjour, depuis votre parcours : « Modifier mes jours ».');
  assert.equal(teamAnswer.authorRole, 'admin');
  assert.match((await api(thread(p2Solo.id, 'team'), p2Solo.token)).messages.find((item) => item.id === teamAnswer.id).authorName,
    /quipe LinguaKlar/, 'L’élève lit « L’équipe LinguaKlar »');
  // Droits par défaut rendus aussitôt (le rang de chef le temps de la décision) : la suite ne dépend pas de ce droit.
  localSql(local.container, `update identity.profiles set admin_rank = null where admin_rank = 'chief';
    update identity.profiles set admin_rank = 'chief' where id = '${chief.id}';`);
  await put(`/admin/users/${admin.id}/rights`, chief.token, { rights: adminDefaults });
  localSql(local.container, `update identity.profiles set admin_rank = null where id = '${chief.id}';`);
  await say(admin.token, p2Solo.id, 'team', 'Droit retiré.', 403);
  await say(p2Auto.token, p2Auto.id, 'reviewer', 'Pouvez-vous relire ma production ?');
  assert.ok((await api('/messages/threads', p2Reviewer.token)).threads.some((item) => item.learnerId === p2Auto.id
    && item.channel === 'reviewer'), 'Le correcteur désigné reçoit le fil');
  await say(p2Reviewer.token, p2Auto.id, 'reviewer', 'Oui, ce soir.');
  await say(teacher.token, p2Auto.id, 'reviewer', 'Je ne suis pas son correcteur.', 403);
  assert.ok(!(await api('/messages/threads', otherTeacher.token)).threads.some((item) => item.learnerId === p2Learner.id));
  await api(`/messages/threads?learnerId=${p2Learner.id}`, otherTeacher.token, { status: 403 });
  await api(thread(p2Learner.id, 'parents'), p2Learner.token, { status: 404 });

  // Bornes et débit : 2 000 caractères, texte vide, 20 messages par auteur et par 10 minutes.
  await say(p2Learner.token, p2Learner.id, 'teacher', 'x'.repeat(2_001), 400);
  await say(p2Learner.token, p2Learner.id, 'teacher', '   ', 400);
  assert.equal((await say(p2Learner.token, p2Learner.id, 'teacher', 'x'.repeat(2_000))).text.length, 2_000);
  for (let index = 2; index <= 20; index++) await say(p2Solo.token, p2Solo.id, 'team', `Message ${index} à l’équipe.`);
  assert.match((await say(p2Solo.token, p2Solo.id, 'team', 'Un message de trop.', 409)).message ?? '', /message/i, '21e message en 10 minutes');
  console.log('Recette de la messagerie réussie · fils par canal (professeur, correcteur désigné, équipe), non-lus, accusé de lecture, '
    + 'réponse de l’élève, envoi idempotent, pagination, compatibilité de /tracking/messages, refus des tiers, bornes et débit.');
}

// Questions sur un élément du cours (EVO-013) : ancres vérifiées, boîte du personnel, réponse, relance, clôture.
{
  const libraryView = (activityId, token = p2Learner.token) => api(`/learning/library/${trackA1.versionId}/activities/${activityId}`, token);
  const ask = (token, body, status = 201) => post('/questions', token,
    { trackVersionId: trackA1.versionId, context: 'library', sessionId: null, clientId: randomUUID(), ...body }, status);
  const anchor = (kind, ref = null, index = null, excerpt = null) => ({ kind, ref, index, excerpt });
  const exerciseActivity = activitiesOf(contentA1).find((activity) => activity.kind === 'exercise' && activity.questions?.length >= 3);
  const lessonActivity = activitiesOf(contentA1).find((activity) => activity.kind === 'lesson'
    && (activity.lesson?.description ?? '').split(/\n\s*\n/).some((block) => block.trim().length >= 40));
  assert.ok(exerciseActivity && lessonActivity, 'Le contenu A1 a un exercice et une leçon à citer');
  const exerciseView = await libraryView(exerciseActivity.id);
  const cited = exerciseView.questions[1];
  const lessonView = await libraryView(lessonActivity.id);
  const paragraph = lessonView.lesson.description.split(/\n\s*\n/).map((block) => block.trim()).find((block) => block.length >= 40);

  // 5. Question sur une question (extrait = énoncé, par le serveur), sur un bloc (extrait vérifié), refus des ancres invalides.
  const onQuestion = await ask(p2Learner.token, { activityId: exerciseActivity.id, anchor: anchor('question', cited.id, 1),
    text: 'Pourquoi ce verbe se conjugue-t-il ainsi ?' });
  assert.deepEqual([onQuestion.status, onQuestion.levelCode, onQuestion.anchor.kind, onQuestion.anchor.ref], ['open', 'A1', 'question', cited.id]);
  assert.ok(onQuestion.anchor.excerpt && cited.prompt.startsWith(onQuestion.anchor.excerpt.slice(0, 30)), 'Extrait : l’énoncé de la question');
  const onBlock = await ask(p2Learner.token, { activityId: lessonActivity.id, anchor: anchor('block', null, 2, paragraph.slice(0, 300)),
    text: 'Je ne comprends pas cette phrase.' });
  assert.match(onBlock.anchor.ref, /^b:[0-9a-f]{8}$/, 'Empreinte du bloc calculée par le serveur');
  await ask(p2Learner.token, { activityId: lessonActivity.id, anchor: anchor('block', null, 2, 'Cette phrase ne figure pas dans la leçon.'),
    text: 'Question ?' }, 400);
  await ask(p2Learner.token, { activityId: lessonActivity.id, anchor: anchor('media', 'support-inexistant', 0), text: 'Et ce son ?' }, 400);
  await ask(p2Learner.token, { activityId: exerciseActivity.id, anchor: anchor('question', 'q999', 0), text: 'Question ?' }, 400);
  await ask(p2Learner.token, { activityId: 'activite-inexistante', anchor: anchor('activity'), text: 'Question ?' }, 404);
  await ask(p2Foreign.token, { activityId: exerciseActivity.id, anchor: anchor('activity'), text: 'Question ?' }, 404);
  await ask(p2Learner.token, { activityId: exerciseActivity.id, anchor: anchor('activity'), text: 'x'.repeat(1_001) }, 400);
  await ask(teacher.token, { activityId: exerciseActivity.id, anchor: anchor('activity'), text: 'Question de professeur.' }, 403);
  const general = { activityId: exerciseActivity.id, anchor: anchor('activity'), text: 'Question sur toute l’activité.', clientId: randomUUID() };
  const generalQuestion = await ask(p2Learner.token, general);
  assert.equal((await ask(p2Learner.token, general, 200)).id, generalQuestion.id, 'Une question rejouée renvoie la même');

  // 6. Le référent la voit et répond ; un autre professeur ne la voit pas ; l'élève la lit sous l'activité ; relance ; clôture.
  assert.ok((await api('/questions?status=open', teacher.token)).questions.some((item) => item.id === onQuestion.id));
  assert.ok(!(await api('/questions?status=open', otherTeacher.token)).questions.some((item) => item.id === onQuestion.id));
  await api(`/questions/${onQuestion.id}`, otherTeacher.token, { status: 403 });
  await api(`/questions/${onQuestion.id}`, p2Auto.token, { status: 403 });
  await post(`/questions/${onQuestion.id}/messages`, otherTeacher.token, { text: 'Intrusion.', clientId: randomUUID() }, 403);
  await api(`/questions?learnerId=${p2Learner.id}`, otherTeacher.token, { status: 403 });
  assert.ok(todoCount(await bell(teacher.token), 'questions') >= 3, 'La cloche du professeur compte les questions ouvertes');
  const answered = await post(`/questions/${onQuestion.id}/messages`, teacher.token,
    { text: 'C’est la deuxième personne du singulier : du heißt.', clientId: randomUUID() });
  assert.deepEqual([answered.status, answered.messages.at(-1).authorRole], ['answered', 'teacher']);
  const answersBefore = todoCount(await bell(p2Learner.token), 'answers');
  assert.ok(answersBefore >= 1, 'La cloche de l’élève compte la réponse non vue');
  const underActivity = await api(`/questions?trackVersionId=${trackA1.versionId}&activityId=${exerciseActivity.id}`, p2Learner.token);
  const mineThere = underActivity.questions.find((item) => item.id === onQuestion.id);
  assert.deepEqual([mineThere?.status, mineThere?.unseen], ['answered', true], 'La réponse s’affiche sous l’élément');
  assert.ok(underActivity.questions.some((item) => item.id === generalQuestion.id));
  if (a1.versionId !== trackA1.versionId) {
    assert.ok((await api(`/questions?trackVersionId=${a1.versionId}&activityId=${exerciseActivity.id}`, p2Learner.token)).questions
      .some((item) => item.id === onQuestion.id), 'Retrouvée depuis une autre version du niveau');
  }
  assert.equal((await post(`/questions/${onQuestion.id}/read`, p2Learner.token, {})).unseen, false);
  assert.equal(todoCount(await bell(p2Learner.token), 'answers'), answersBefore - 1, 'Le compte baisse dès la lecture');
  assert.equal((await post(`/questions/${onQuestion.id}/messages`, p2Learner.token,
    { text: 'Je n’ai pas compris la terminaison.', clientId: randomUUID() })).status, 'open', 'Relance : la question se rouvre');
  assert.equal((await post(`/questions/${onQuestion.id}/close`, p2Learner.token, {})).status, 'closed');
  assert.ok((await api(`/questions?learnerId=${p2Learner.id}`, teacher.token)).questions.some((item) => item.id === onBlock.id),
    'Onglet « Questions » de la fiche élève');
  assert.deepEqual([onBlock.canReply, (await api(`/questions/${onBlock.id}`, teacher.token)).canReply,
    (await api(`/questions/${onBlock.id}`, admin.token)).canReply], [true, true, false],
    'canReply : l’élève et son référent, pas l’administration qui lit');
  const answersBeforeBlock = todoCount(await bell(p2Learner.token), 'answers');
  const blockAnswer = await post(`/questions/${onBlock.id}/messages`, teacher.token,
    { text: 'Cette phrase présente le thème de la leçon.', clientId: randomUUID() });
  assert.deepEqual([blockAnswer.status, blockAnswer.anchor.kind, blockAnswer.messages.at(-1).authorRole], ['answered', 'block', 'teacher']);
  assert.equal(todoCount(await bell(p2Learner.token), 'answers'), answersBeforeBlock + 1,
    'La réponse sous le bloc s’annonce dans la cloche de l’élève');
  const blockSeen = (await api(`/questions?trackVersionId=${trackA1.versionId}&activityId=${lessonActivity.id}`, p2Learner.token))
    .questions.find((item) => item.id === onBlock.id);
  assert.deepEqual([blockSeen?.status, blockSeen?.unseen, blockSeen?.anchor.ref], ['answered', true, onBlock.anchor.ref],
    'La réponse se lit sous le bloc');
  await post(`/questions/${onBlock.id}/read`, p2Learner.token, {});
  assert.equal(todoCount(await bell(p2Learner.token), 'answers'), answersBeforeBlock, 'Lue : la cloche retombe');
  assert.equal((await post(`/questions/${onBlock.id}/close`, p2Learner.token, {})).status, 'closed', 'L’élève clôt la question du bloc');

  // 7. Élève autonome : son correcteur désigné répond ; sans correcteur, l'administration ; 5 questions ouvertes par élément.
  const autoQuestion = await ask(p2Auto.token, { activityId: exerciseActivity.id, anchor: anchor('question', cited.id, 1),
    text: 'Pourquoi cette forme ?' });
  await post(`/questions/${autoQuestion.id}/messages`, teacher.token, { text: 'Réponse.', clientId: randomUUID() }, 403);
  assert.equal((await post(`/questions/${autoQuestion.id}/messages`, p2Reviewer.token,
    { text: 'Le verbe suit le sujet.', clientId: randomUUID() })).status, 'answered', 'Le correcteur désigné répond');
  const soloQuestion = await ask(p2Solo.token, { activityId: exerciseActivity.id, anchor: anchor('activity'), text: 'Par où commencer ?' });
  await post(`/questions/${soloQuestion.id}/messages`, p2Reviewer.token, { text: 'Réponse.', clientId: randomUUID() }, 403);
  assert.ok((await api('/questions?status=open', admin.token)).questions.some((item) => item.id === soloQuestion.id));
  assert.equal((await post(`/questions/${soloQuestion.id}/messages`, admin.token,
    { text: 'Commencez par la leçon.', clientId: randomUUID() })).status, 'answered', 'Sans correcteur : l’administration répond');
  for (let index = 0; index < 5; index++) {
    await ask(p2Solo.token, { activityId: lessonActivity.id, anchor: anchor('activity'), text: `Question ${index + 1} sur la leçon.` });
  }
  await ask(p2Solo.token, { activityId: lessonActivity.id, anchor: anchor('activity'), text: 'Une question de trop.' }, 409);
  console.log('Recette des questions sur le cours réussie · ancres de question et de bloc vérifiées par le serveur, refus des ancres '
    + 'invalides et d’une autre langue, boîte du référent, réponse lue sous l’activité, relance, clôture, correcteur désigné, '
    + 'administration et limite par élément.');
}

// Notifications (EVO-011) : « À traiter » comptés en direct, avis importés avec leurs propres curseurs.
{
  // 8. Résumé du professeur égal aux files en direct ; une décision de contrat se voit au résumé suivant, sans traitement.
  // Rattaché par l'administration (événement teacher_assigned) : Suivi connaît son professeur pour les avis de planning.
  const p2Contract = await createAccount('p2-contrat', 'learner', null);
  localSql(local.container, `update identity.profiles set language_id = 'de' where id = '${p2Contract.id}';`);
  await put(`/admin/users/${p2Contract.id}/teacher`, admin.token, { teacherId: teacher.id });
  const contractTest = await post('/assessments/placements', p2Contract.token, { declaredBeginner: true }, 201);
  let contractPath = await post('/learning/paths', p2Contract.token,
    { placementAttemptId: contractTest.id, targetLevel: 'A1', startDate: inDays(1), targetDate: inDays(121) }, 201);
  const firstProposal = await put(`/learning/paths/${contractPath.id}/availability`, p2Contract.token, { days: fiveDays(45) });
  contractPath = await post(`/learning/paths/${contractPath.id}/proposal/validate`, p2Contract.token, { number: firstProposal.number });
  assert.equal(contractPath.contract.pending?.status, 'pending_teacher');
  const summary = await bell(teacher.token);
  assert.deepEqual(summary.unavailable, [], 'Toutes les sources répondent');
  assert.equal(todoCount(summary, 'contracts'), (await api('/learning/contracts/pending', teacher.token)).length, 'Contrats à décider');
  const reviews = await api('/assessments/reviews', teacher.token);
  const grading = await api('/assessments/grading', teacher.token);
  const corrections = summary.todo.find((item) => item.kind === 'corrections');
  assert.equal(todoCount(summary, 'corrections'), grading.length + reviews.length, 'Remises à corriger');
  if (corrections) {
    assert.deepEqual(corrections.detail, { copies: grading.length, missions: reviews.filter((item) => item.kind === 'mission').length,
      oral: reviews.filter((item) => item.kind === 'speech').length });
  }
  assert.equal(todoCount(summary, 'questions'), (await api('/questions?status=open', teacher.token)).questions.length, 'Questions ouvertes');
  assert.equal(todoCount(summary, 'messages'), (await api('/messages/threads', teacher.token)).threads
    .reduce((total, item) => total + item.unread, 0), 'Messages non lus');
  assert.equal(summary.total, summary.todo.reduce((total, item) => total + item.count, 0) + summary.unreadUpdates);
  contractPath = await post(`/learning/paths/${contractPath.id}/contracts/1/accept`, teacher.token, { note: 'Validé.' });
  assert.equal(localQuery(local.container, `select data->>'cause' from learning.outbox_events where type = 'learning.plan_validated'
    and learner_id = '${p2Contract.id}' order by sequence desc limit 1;`), 'contract',
    'Le planning recalculé par la décision sur le contrat porte sa cause (aucun avis de planning en double)');
  assert.equal(todoCount(await bell(teacher.token), 'contracts'), todoCount(summary, 'contracts') - 1,
    'Le compte baisse dès la décision, sans traitement périodique');
  assert.equal(todoCount(await bell(p2Contract.token), 'contracts'), 0);

  // Remises : le compte « À traiter » d'un professeur change dès la remise d'une copie, puis tombe à 0 après sa correction.
  const p2Corrector = await createStaff('p2-prof-cloche', 'teacher');
  const p2Writer = await createAccount('p2-copie', 'learner', p2Corrector.id);
  localSql(local.container, `update identity.profiles set language_id = 'de' where id = '${p2Writer.id}';`);
  const idle = await bell(p2Corrector.token);
  assert.deepEqual([todoCount(idle, 'corrections'), idle.unavailable], [0, []], 'Aucune remise à corriger au départ');
  const copy = await sendMission({ api, token: p2Writer.token, upload: uploadRecording(p2Writer.token),
    open: { trackVersionId: trackA1.versionId, activityId: missionA1.id } });
  assert.deepEqual([copy.status, copy.reviewerKind], ['submitted', 'teacher']);
  const withCopy = await bell(p2Corrector.token);
  assert.deepEqual([todoCount(withCopy, 'corrections'), withCopy.todo.find((item) => item.kind === 'corrections')?.detail],
    [1, { copies: 0, missions: 1, oral: 0 }], 'La remise compte aussitôt, sans synchronisation');
  const copyPoints = copy.definition.criteria?.length
    ? { points: Object.fromEntries(copy.definition.criteria.map((criterion) => [criterion.id, criterion.maxPoints])) } : {};
  await post(`/assessments/missions/${copy.id}/review`, p2Corrector.token, { decision: 'validated', comment: 'Très bien.', ...copyPoints });
  const reviewedCopy = await bell(p2Corrector.token);
  assert.deepEqual([todoCount(reviewedCopy, 'corrections'), reviewedCopy.unavailable], [0, []], 'Corrigée : le compte tombe à 0 aussitôt');

  // 9. Avis : planning changé par le professeur (pour l'élève), par l'élève (pour le professeur), mission corrigée, rattachement.
  const updates = async (token) => (await api('/notifications?limit=50', token)).items;
  const about = (items, learnerId, category) => items.filter((item) => item.learnerId === learnerId && item.kind.startsWith(`${category}_`));
  await runJob('notifications');
  const learnerPlanning = about(await updates(p2Contract.token), p2Contract.id, 'planning').length;
  const teacherPlanningBefore = about(await updates(teacher.token), p2Contract.id, 'planning').length;
  const byTeacher = await put(`/learning/paths/${contractPath.id}/availability`, teacher.token, { days: fiveDays(50) });
  assert.equal(byTeacher.validatable, true, byTeacher.blockingReason);
  contractPath = await post(`/learning/paths/${contractPath.id}/proposal/validate`, teacher.token, { number: byTeacher.number });
  assert.equal(localQuery(local.container, `select data->>'actorId' from learning.outbox_events where type = 'learning.plan_validated'
    and learner_id = '${p2Contract.id}' order by sequence desc limit 1;`), teacher.id, 'plan_validated porte l’auteur (actorId)');
  await runJob('notifications');
  assert.equal(about(await updates(p2Contract.token), p2Contract.id, 'planning').length, learnerPlanning + 1,
    'Avis « planning mis à jour » pour l’élève');
  assert.equal(about(await updates(teacher.token), p2Contract.id, 'planning').length, teacherPlanningBefore,
    'Aucun avis pour l’auteur du changement');
  const byLearner = await put(`/learning/paths/${contractPath.id}/availability`, p2Contract.token, { days: fiveDays(55) });
  assert.equal(byLearner.validatable, true, byLearner.blockingReason);
  await post(`/learning/paths/${contractPath.id}/proposal/validate`, p2Contract.token, { number: byLearner.number });
  await runJob('notifications');
  const teacherPlanning = about(await updates(teacher.token), p2Contract.id, 'planning');
  assert.equal(teacherPlanning.length, teacherPlanningBefore + 1, 'Avis pour le professeur quand l’élève change ses jours');
  assert.equal(about(await updates(p2Contract.token), p2Contract.id, 'planning').length, learnerPlanning + 1,
    'Pas d’avis pour l’élève, auteur du changement');
  assert.ok((await updates(followedToken)).some((item) => item.kind.startsWith('grading_') && item.link?.startsWith('/espace')),
    'Avis « mission corrigée » pour l’élève');
  assert.ok((await updates(a2Learner.token)).some((item) => item.kind.startsWith('grading_')), 'Mission corrigée par le correcteur désigné');
  assert.ok((await updates(p2Learner.token)).some((item) => item.kind.startsWith('assignment_')), 'Avis « votre professeur »');
  assert.ok(about(await updates(p2Contract.token), p2Contract.id, 'contract').length >= 1, 'Avis de décision du contrat');

  // Lecture : un avis, puis un avis d'un autre destinataire (ignoré), puis tout ; second import sans doublon ; réglages.
  const learnerItems = await updates(p2Contract.token);
  const unreadBefore = (await bell(p2Contract.token)).unreadUpdates;
  assert.ok(unreadBefore >= 2);
  assert.equal((await post('/notifications/read', p2Contract.token, { ids: [learnerItems.find((item) => !item.readAt).id] })).unreadUpdates,
    unreadBefore - 1, 'Un avis lu : le compte baisse');
  assert.equal((await post('/notifications/read', p2Contract.token, { ids: [teacherPlanning[0].id] })).unreadUpdates, unreadBefore - 1,
    'L’avis d’un autre destinataire est ignoré');
  assert.equal(about(await updates(teacher.token), p2Contract.id, 'planning')[0].readAt, null, 'Il reste non lu chez son destinataire');
  await post('/notifications/read', p2Contract.token, { ids: Array.from({ length: 101 }, () => randomUUID()) }, 400);
  assert.equal((await post('/notifications/read', p2Contract.token, { all: true })).unreadUpdates, 0);
  await runJob('notifications');
  assert.equal((await updates(p2Contract.token)).length, learnerItems.length, 'Un second import ne crée aucun doublon');
  assert.deepEqual((await put('/notifications/settings', p2Contract.token, { muted: ['planning'] })).muted, ['planning']);
  assert.deepEqual((await api('/notifications/settings', p2Contract.token)).muted, ['planning']);
  await put('/notifications/settings', p2Contract.token, { muted: ['Planning !'] }, 400);
  await put('/notifications/settings', p2Contract.token, { muted: [] });
  const page = await api('/notifications?limit=1', p2Contract.token);
  assert.equal(page.items.length, 1);
  assert.ok(page.nextBefore && (await api(`/notifications?before=${encodeURIComponent(page.nextBefore)}&limit=50`, p2Contract.token))
    .items.every((item) => item.createdAt <= page.items[0].createdAt), 'Pagination des avis');
  console.log('Recette des notifications réussie · résumé du professeur égal aux files en direct (contrats, remises, questions, '
    + 'messages), compte baissé dès la décision, avis de planning selon l’auteur, mission corrigée, rattachement, lecture '
    + '(un, autre destinataire ignoré, tout), import sans doublon, réglages.');
}

// Profil modifiable (EVO-015) : nom et présentation, photo réencodée, retrait par l'administration, adresse, mot de passe.
// Photo JPEG de recette : profil (EVO-015) et image d’une ressource du professeur (vague 3).
const photo = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCACgAKADASIAAhEBAxEB/8QAFwABAQEBAAAAAAAAAAAAAAAAAQIABf/EABUQAQEAAAAAAAAAAAAAAAAAAAEA/8QAFwEBAQEBAAAAAAAAAAAAAAAAAgMFBv/EABYRAQEBAAAAAAAAAAAAAAAAAAEAAv/aAAwDAQACEQMRAD8A5ASEhIXRLZo2CQkJCC1RsEhISEVqjYJCQkILWy2CQkKggtUYCoLBUEVqjAVBYKggtUYCoLBUEVrDAVBYKggtUYCoJCQgtUbiBISEhaq3GjYJCQkILVGwSEhIRWsNgqCwVBBaowFQWCoILVGAqCwVBFaowFQWCoILWywFQWCoIrVywFQSEhBao2CQkJCC1huIEhISFqrcYNgkJCQgtbLYKgsFQQWrlgKgsFQRWqMBUFgqCC1RgKgsFQRWtlgKgsFQQWrlgKgkJCC1RsEhISEVrDYJCQkILVy3ECQkKgtRbjcsBUFgqCK1csBUFgqCC1RgKgsFQRWqMBUFgqCC1ssBUFgqCC1RsEhISEVqjYJCQkILWGwSEhIRWqNgkJCQgtXLcQKgsFQWotxowFQWCoIrVGAqCwVBBaowFQWCoIrWGAqCQkILVy2CQkJCC1RsEhISEVrDYJCQkILVGwSEhIRWrlsEhIVBBao3DCoLBUFqLcaMBUFgqCK1RgKgsFQQWsMBUEhIQWrlsEhISEVqjYJCQkILWGwSEhIRWqNgkJCQgtXLYKgsFQQWqMBUFgqCK1huGFQWCoLUW4wYCoLBUEFrDAVBISEVq5bBISEhBao2CQkJCK1RsEhISEFrDYJCQqCK1csBUFgqCC1RgKgsFQQWsMBUFgqCK1RuGFQWCoLUW40bBISEhBauWwSEhIRWqNgkJCQgtUbBISEhFaw2CQkKggtXLAVBYKggtUYCoLBUEVrDAVBYKggtUYCoLBUEVq5biBISEhai3G5bBISEhBao2CQkJCK1RsEhISEFrDYKgsFQQWrlgKgsFQRWqMBUFgqCC1hgKgsFQRWqMBUFgqCC1RgKgkJCC1RuIEhISFqrcaNgkJCQgtUbBISEhBaw2CoLBUEVqjAVBYKggtUYCoLBUEVrDAVBYKggtUYCoLBUEVq5YCoJCQgtXLYJCQkILWG//9k=', 'base64');
{
  // 10. Nom et présentation visibles du professeur ; bornes.
  const renamed = await put('/me/profile', p2Learner.token, { displayName: '  Léa   Recette ', bio: 'J’apprends l’allemand pour mon travail.' });
  assert.deepEqual([renamed.displayName, renamed.bio, renamed.photoUrl], ['Léa Recette', 'J’apprends l’allemand pour mon travail.', null]);
  assert.equal((await api('/me', p2Learner.token)).displayName, 'Léa Recette');
  const seenByTeacher = (await api('/learners', teacher.token)).find((item) => item.id === p2Learner.id);
  assert.deepEqual([seenByTeacher?.displayName, seenByTeacher?.bio], ['Léa Recette', 'J’apprends l’allemand pour mon travail.']);
  assert.equal((await put('/me/profile', p2Learner.token, { bio: 'Présentation mise à jour.' })).displayName, 'Léa Recette',
    'Une clé absente laisse le champ inchangé');
  await put('/me/profile', p2Learner.token, { displayName: '   ' }, 400);
  await put('/me/profile', p2Learner.token, { displayName: 'L' }, 400);
  await put('/me/profile', p2Learner.token, { bio: 'x'.repeat(301) }, 400);
  await put('/me/profile', p2Learner.token, { pseudo: 'Léa' }, 400);
  assert.equal((await put('/me/profile', p2Reviewer.token, { bio: 'x'.repeat(450) })).bio.length, 450, 'Présentation de 500 caractères hors élève');

  // 11. Photo : réservation, dépôt direct, finalisation, association, adresse publique, refus, retrait par l'administration.
  const tiny = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCABAAEADASIAAhEBAxEB/8QAFwABAQEBAAAAAAAAAAAAAAAAAwECBf/EABUQAQEAAAAAAAAAAAAAAAAAAAIA/8QAFwEBAQEBAAAAAAAAAAAAAAAABAMGBf/EABYRAQEBAAAAAAAAAAAAAAAAAAIAA//aAAwDAQACEQMRAD8A5RMhNSZCbvJXPzVCbZNomQmglNzVkmQm0TbJopTc1QmQmpMhNBKbmrkkyE1JkJmJWRzVCZCakyE0UpuaoTITUmQmglNzVkmQm0TbJopTc1ckmQm0TITLSsjmrJMhNSZCaKU3NUJkJqTITQSm5qhMhNSZCaKU3NXJJkJqTITLSsjmqE2ybRMhNFKbmrJMhNSZCaCU3NUJkJqTITRSnZq//9k=', 'base64');
  // Même photo avec un segment EXIF (APP1, en-tête TIFF vide) : acceptée, réencodée sans aucune métadonnée.
  const withExif = Buffer.concat([photo.subarray(0, 2), Buffer.from([0xff, 0xe1, 0x00, 0x16]), Buffer.from('Exif\0\0MM\0*\0\0\0\x08\0\0\0\0\0\0', 'latin1'),
    photo.subarray(2)]);
  const reserve = (token, bytes, mimeType = 'image/jpeg', status = 201) => post('/media/profile-photo', token, { mimeType, size: bytes.length }, status);
  const finalize = (token, reservation, status = 200) => post(`/media/profile-photo/${reservation.id}/finalize`, token, {}, status);
  const fetchPhoto = async (url) => {
    const response = await fetch(url, { signal: AbortSignal.timeout(8_000) });
    assert.equal(response.status, 200, 'La photo publique se lit');
    assert.equal(response.headers.get('content-type'), 'image/jpeg');
    return Buffer.from(await response.arrayBuffer());
  };
  await reserve(p2Learner.token, photo, 'image/gif', 400);
  await post('/media/profile-photo', p2Learner.token, { mimeType: 'image/jpeg', size: 524_289 }, 400);
  const reservation = await reserve(p2Learner.token, photo);
  assert.ok(reservation.maxBytes <= 524_288 && reservation.expiresAt && new URL(reservation.uploadUrl).origin === local.api);
  assert.ok(!(await sendFile(reservation, photo, 'image/jpeg', p2Auto.token)).ok, 'Un autre compte ne dépose pas au chemin réservé');
  assert.ok((await sendFile(reservation, photo, 'image/jpeg', p2Learner.token)).ok, 'Dépôt direct par l’élève');
  await finalize(p2Auto.token, reservation, 404);
  const finalized = await finalize(p2Learner.token, reservation);
  assert.deepEqual([finalized.id, finalized.status], [reservation.id, 'available']);
  assert.deepEqual(await finalize(p2Learner.token, reservation), finalized, 'Une finalisation rejouée renvoie le même résultat');
  await put('/me/profile', p2Auto.token, { photoId: reservation.id }, 404);
  const withPhoto = await put('/me/profile', p2Learner.token, { photoId: reservation.id });
  assert.deepEqual([withPhoto.photoId, withPhoto.photoUrl], [reservation.id, finalized.url]);
  assert.ok(!withPhoto.photoUrl.includes(p2Learner.id), 'Nom de fichier aléatoire, sans lien avec le compte');
  const served = await fetchPhoto(withPhoto.photoUrl);
  assert.ok(!served.includes(Buffer.from('Exif')), 'Photo réencodée sans métadonnées');
  assert.equal((await api('/learners', teacher.token)).find((item) => item.id === p2Learner.id)?.photoUrl, withPhoto.photoUrl,
    'Le professeur voit la photo');
  const exifReservation = await reserve(p2Auto.token, withExif);
  assert.ok((await sendFile(exifReservation, withExif, 'image/jpeg', p2Auto.token)).ok);
  const exifPhoto = await finalize(p2Auto.token, exifReservation);
  assert.ok(!(await fetchPhoto(exifPhoto.url)).includes(Buffer.from('Exif')), 'Les métadonnées EXIF disparaissent au réencodage');
  const tooSmall = await reserve(p2Auto.token, tiny);
  assert.ok((await sendFile(tooSmall, tiny, 'image/jpeg', p2Auto.token)).ok);
  await finalize(p2Auto.token, tooSmall, 422);
  await finalize(p2Auto.token, tooSmall, 409);
  const disguisedPhoto = Buffer.from('<html><script>alert(1)</script></html>');
  const disguised = await reserve(p2Auto.token, disguisedPhoto);
  await sendFile(disguised, disguisedPhoto, 'image/jpeg', p2Auto.token);
  await finalize(p2Auto.token, disguised, 422);
  await finalize(p2Auto.token, await reserve(p2Auto.token, photo), 409);
  await api(`/admin/users/${p2Learner.id}/photo`, teacher.token, { method: 'DELETE', status: 403 });
  const moderated = await api(`/admin/users/${p2Learner.id}/photo`, admin.token, { method: 'DELETE' });
  assert.equal(moderated.user.photoUrl, null, 'Photo retirée par l’administration');
  assert.deepEqual([(await api('/me', p2Learner.token)).photoUrl, (await api('/learners', teacher.token))
    .find((item) => item.id === p2Learner.id)?.photoUrl], [null, null]);
  assert.equal((await put('/me/profile', p2Auto.token, { photoId: exifReservation.id })).photoUrl, exifPhoto.url);
  assert.equal((await put('/me/profile', p2Auto.token, { photoId: null })).photoUrl, null, 'L’élève retire sa photo');

  // 12. Adresse changée dans Supabase Auth (clé serveur) : copie vérifiée au /me suivant ; mot de passe changé.
  const newAddress = `p2-nouvelle-adresse-${suffix}@example.org`;
  await auth(`/admin/users/${p2Solo.id}`, { method: 'PUT', body: { email: newAddress, email_confirm: true }, headers: {
    apikey: local.secret, ...(!local.secret.startsWith('sb_secret_') ? { Authorization: `Bearer ${local.secret}` } : {}) } });
  assert.equal((await api('/me', p2Solo.token)).email, newAddress, 'Identités garde l’adresse vérifiée');
  assert.equal((await api('/admin/users', admin.token)).find((user) => user.id === p2Solo.id)?.email, newAddress,
    'La liste de l’administration montre la nouvelle adresse');
  const newPassword = randomBytes(18).toString('hex') + 'Bb2!';
  await auth('/user', { method: 'PUT', headers: { Authorization: `Bearer ${await login(newAddress)}` }, body: { password: newPassword } });
  assert.ok((await auth('/token?grant_type=password', { method: 'POST', body: { email: newAddress, password: newPassword } })).access_token);
  await auth('/token?grant_type=password', { method: 'POST', body: { email: newAddress, password }, status: 400 });
  console.log('Recette du profil réussie · nom et présentation (bornes, clés absentes inchangées), photo réservée, déposée, '
    + 'réencodée sans métadonnées, associée et publique à nom aléatoire, refus (type, taille, image, fichier absent, autre compte), '
    + 'retrait par l’administration et par l’élève, adresse vérifiée recopiée, mot de passe changé.');
}

// Cartes de révision (EVO-047) : jeu tiré des modules commencés et du carnet, répétition espacée, droits.
{
  const cards = (query = '', token = a1Learner.token) => api(`/learning/cards${query}`, token);
  const review = (card, grade, { token = a1Learner.token, status = 200, ...extra } = {}) => post(`/learning/cards/${card.id}/review`, token,
    { grade, durationMs: 4_000, context: 'deck', sessionId: null, clientId: randomUUID(), ...extra }, status);
  const minutesUntil = (iso) => (new Date(iso).getTime() - Date.now()) / 60_000;
  // 17. Lexique des modules commencés, son segmenté signé, étapes et intervalles, plafond des nouvelles cartes.
  const deck = await cards('?limit=50');
  assert.ok(deck.cards.length > 0 && /^\d{4}-\d{2}-\d{2}$/.test(deck.day), 'Cartes du jour');
  assert.deepEqual(leaks(deck.cards), [], 'Aucune clé de corrigé dans les cartes');
  const withSound = deck.cards.find((card) => card.source.kind === 'lexicon' && card.audio?.url);
  assert.ok(withSound && withSound.audio.end > withSound.audio.start, 'Son segmenté du lexique, adresse temporaire');
  assert.equal((await fetch(withSound.audio.url, { signal: AbortSignal.timeout(8_000) })).status, 200);
  const fresh = deck.cards.filter((card) => card.state === 'new');
  const wordOf = (card) => (card.source.kind === 'word' ? `word:${card.source.wordId}`
    : `lexicon:${card.source.levelCode}/${card.source.moduleId}/${card.source.entryId}`);
  assert.equal(new Set(fresh.map(wordOf)).size, fresh.length, 'Une seule face d’un même mot par jour');
  const newWords = Number(localQuery(local.container, `select count(distinct source_kind || ':' || source_ref) from learning.review_cards
    where learner_id = '${a1Learner.id}' and state = 'new';`));
  assert.ok(fresh.length >= 3, 'Nouvelles cartes du jour');
  assert.equal(fresh.length, Math.min(10, newWords), `Dix nouvelles cartes au plus par jour, une par mot (${newWords} mots nouveaux)`);
  const settings = await api('/learning/cards/settings', a1Learner.token);
  assert.deepEqual([settings.newPerDay, settings.maxReviews, [...settings.facets].sort()], [10, 80, ['gender', 'meaning', 'pronunciation']],
    'Réglages par défaut en A1 : sans la face français → allemand');
  assert.ok(deck.cards.every((card) => card.facet !== 'recall'));
  assert.ok((await api('/learning/cards/settings', a2Learner.token)).facets.includes('recall'),
    'Sans réglage enregistré, la face français → allemand s’ajoute à partir de A2');
  const good = await review(fresh[0], 'good');
  assert.equal(good.card.state, 'learning');
  assert.ok(minutesUntil(good.card.dueAt) > 8 && minutesUntil(good.card.dueAt) <= 11, '« Bien » sur une nouvelle carte : étape de 10 min');
  const clientId = randomUUID();
  const easy = await review(fresh[1], 'easy', { clientId });
  // EVO-124 : les cartes naissent en FSRS-4.5 : « Facile » sur une carte nouvelle donne I(0,9 ; S0(4) = 13,82) = 14 jours.
  assert.deepEqual([easy.card.state, easy.card.intervalDays], ['review', 14], '« Facile » (FSRS-4.5) : quatorze jours');
  // Les prévisions par bouton (next) et l'adresse signée du son sont recalculées à chaque réponse : on compare la carte
  // sans elles, puis le journal.
  const withoutForecast = ({ next, audio, ...card }) => ({ ...card, audio: audio && { start: audio.start, end: audio.end } });
  assert.deepEqual(withoutForecast((await review(fresh[1], 'easy', { clientId })).card), withoutForecast(easy.card),
    'Une révision rejouée renvoie la même carte');
  assert.equal(localQuery(local.container, `select count(*) from learning.review_logs where learner_id = '${a1Learner.id}'
    and client_id = '${clientId}';`), '1', 'Une révision rejouée ne compte qu’une fois');
  localSql(local.container, `update learning.review_cards set due_at = now() - interval '1 day' where id = '${easy.card.id}';`);
  const lapse = await review(easy.card, 'again');
  assert.equal(lapse.card.state, 'relearning');
  assert.ok(minutesUntil(lapse.card.dueAt) > 8 && minutesUntil(lapse.card.dueAt) <= 11, '« À revoir » : oubli, étape de 10 min');
  assert.equal(lapse.summary.reviewedToday, 3);
  if (fresh[3]) {
    // Corps minimal (context et clientId facultatifs) : « À revoir » sur une carte nouvelle, étape de 1 min.
    const again = await post(`/learning/cards/${fresh[3].id}/review`, a1Learner.token, { grade: 'again' });
    assert.equal(again.card.state, 'learning');
    assert.ok(minutesUntil(again.card.dueAt) > 0.5 && minutesUntil(again.card.dueAt) <= 1.5, '« À revoir » sur une carte nouvelle : 1 min');
    assert.ok(['again', 'hard', 'good', 'easy'].every((grade) => again.card.next?.[grade]?.dueAt), 'Issue de chaque note (aperçu des boutons)');
  }
  await review(fresh[2], 'good', { sessionId: randomUUID(), status: 400 });
  await review(fresh[2], 'parfait', { status: 400 });
  await put('/learning/cards/settings', a1Learner.token, { newPerDay: 31, maxReviews: 80, facets: ['meaning'] }, 400);
  await put('/learning/cards/settings', a1Learner.token, { newPerDay: 0, maxReviews: 80, facets: settings.facets });
  assert.ok((await cards('?limit=50')).cards.every((card) => card.state !== 'new'), 'Aucune nouvelle carte avec un plafond de 0');
  await put('/learning/cards/settings', a1Learner.token, { newPerDay: settings.newPerDay, maxReviews: settings.maxReviews, facets: settings.facets });

  // 18. Mot du carnet avec une traduction → carte ; mot supprimé → carte mise de côté ; révision de module : 15 cartes, ce module d'abord.
  const totalBefore = (await api('/learning/cards/summary', a1Learner.token)).summary.total;
  const word = await post('/learning/words', a1Learner.token, { word: 'Zeitmaschine', note: 'la machine à remonter le temps', sourceKind: 'manual', sourceId: null }, 201);
  await post('/learning/words', a1Learner.token, { word: 'Zeitreise', note: '', sourceKind: 'manual', sourceId: null }, 201);
  const afterWord = await api('/learning/cards/summary', a1Learner.token);
  assert.ok(afterWord.summary.total > totalBefore, 'Le mot noté avec une traduction devient une carte');
  assert.notEqual(localQuery(local.container, `select count(*) from learning.review_cards where learner_id = '${a1Learner.id}'
    and source_kind = 'word' and source_ref = '${word.id}' and state <> 'suspended';`), '0', 'Carte du mot noté');
  await api(`/learning/words/${word.id}`, a1Learner.token, { method: 'DELETE' });
  assert.equal((await api('/learning/cards/summary', a1Learner.token)).summary.total, totalBefore, 'Mot supprimé : carte retirée du jeu');
  assert.equal(localQuery(local.container, `select count(*) from learning.review_cards where source_kind = 'word'
    and source_ref = '${word.id}' and state <> 'suspended';`), '0', 'Ses cartes sont mises de côté');
  const removedCard = localQuery(local.container, `select id from learning.review_cards where source_kind = 'word'
    and source_ref = '${word.id}' limit 1;`);
  assert.match(removedCard, /^[0-9a-f-]{36}$/);
  await post(`/learning/cards/${removedCard}/unsuspend`, a1Learner.token, {}, 409);
  const reviewSession = (await api('/learning/enrollment', a1Learner.token)).sessions
    .find((session) => session.status !== 'completed' && session.activities.some((activity) => activity.kind === 'review'));
  assert.ok(reviewSession, 'Une séance A1 contient la révision d’un module');
  const inSession = await cards(`?context=session&sessionId=${reviewSession.id}`);
  assert.ok(inSession.cards.length > 0 && inSession.cards.length <= 15, 'Révision de module : 15 cartes au plus');
  const reviewed = reviewSession.activities.filter((activity) => activity.kind === 'review' && activity.id.startsWith('revision-'))
    .map((activity) => activity.id.slice('revision-'.length));
  if (!reviewed.length) reviewed.push(reviewSession.moduleId);
  if (inSession.cards.some((card) => reviewed.includes(card.source.moduleId))) {
    assert.ok(reviewed.includes(inSession.cards[0].source.moduleId), 'Les cartes du module révisé d’abord');
  }
  await review(inSession.cards[0], 'good', { context: 'session', sessionId: reviewSession.id });
  await api(`/learning/cards?context=session&sessionId=${reviewSession.id}`, p2Learner.token, { status: 404 });

  // 19. Droits : carte d'un autre élève, lecture seule du référent, tiers refusé.
  await review(fresh[2], 'good', { token: p2Learner.token, status: 404 });
  await review(fresh[2], 'good', { token: teacher.token, status: 403 });
  const stats = await api(`/learning/cards/summary?learnerId=${a1Learner.id}`, teacher.token);
  assert.ok(stats.summary.total > 0 && stats.byLevel.some((level) => level.levelCode === 'A1'), 'Le référent lit le bilan des cartes');
  assert.ok(stats.retention30d === null || (stats.retention30d >= 0 && stats.retention30d <= 1));
  await api(`/learning/cards/summary?learnerId=${a1Learner.id}`, otherTeacher.token, { status: 403 });
  await api('/learning/cards', teacher.token, { status: 403 });
  const suspended = await post(`/learning/cards/${fresh[2].id}/suspend`, a1Learner.token);
  assert.equal(suspended.card.state, 'suspended');
  assert.equal(suspended.card.next, null, 'Carte suspendue : aucune issue de note');
  assert.notEqual((await post(`/learning/cards/${fresh[2].id}/unsuspend`, a1Learner.token)).card.state, 'suspended');
  console.log('Recette des cartes réussie · jeu tiré des modules commencés (son segmenté signé) et du carnet, étapes et intervalles '
    + '(« Bien », « Facile », oubli), révision idempotente, plafond des nouvelles cartes, carte retirée avec son mot, révision '
    + 'de module (15 cartes, ce module d’abord), droits de l’élève, du référent et des tiers.');
}

// Espace exercices (EVO-045) : banque d'essai (entraînement et certification), cours intacts, progression, recommandations,
// productions sur grille, modèle d'épreuves, propositions du professeur, retrait et continuité des résultats.
{
  const { ESSAI_DIRS, loadLevel: loadBank } = await import('../content/content-lib.mjs');
  const essaiPractice = loadBank('a1', ESSAI_DIRS.entrainement);
  const essaiCertification = loadBank('a1', ESSAI_DIRS.certification);
  const bankActivity = (level, id) => level.modules.flatMap((module) => module.activities).find((activity) => activity.id === id);
  const importBank = (bank) => importContent({ api: gateway + '/api/v1', token: staffToken, publishable: local.publishable, publish: true,
    statePath: importState, log: () => {}, bank, base: ESSAI_DIRS[bank] });
  const courseViews = async () => [await api('/tracks', teacher.token), await api('/languages', p2Learner.token), await api('/public/languages')];

  // 13. Import et publication des deux genres : /tracks, /languages et /public/languages inchangés ; refus sans cours publié.
  const coursesBefore = await courseViews();
  const [practiceImport] = await importBank('entrainement');
  const [certificationImport] = await importBank('certification');
  assert.deepEqual([practiceImport.levelId, practiceImport.kind, practiceImport.published], ['a1', 'practice', true], 'Banque d’entraînement');
  assert.deepEqual([certificationImport.kind, certificationImport.published], ['certification', true], 'Modèles de certification');
  assert.deepEqual(await courseViews(), coursesBefore, 'Une banque n’est jamais vue comme un cours');
  // Une banque ne s'attribue jamais comme un cours (409), ni à l'inscription ni en ajout de cours ; /tracks?kind= la liste à part.
  const notACourse = /banque d’exercices ne s’attribue pas comme un cours/;
  assert.match((await post('/learning/enrollments', admin.token, { learnerId: p2Solo.id, trackVersionId: practiceImport.versionId,
    startLevel: 'A0', template: 'standard', startDate: inDays(1) }, 409)).message, notACourse, 'Inscription sur une banque refusée');
  assert.match((await post(`/learning/paths/${followedPath.id}/additions`, teacher.token, { stepLevel: 'A2',
    trackVersionId: certificationImport.versionId, moduleId: essaiCertification.modules[0].id, placement: 'next', note: null }, 409)).message,
  notACourse, 'Ajout de cours depuis un modèle de certification refusé');
  assert.ok((await api('/tracks?kind=practice', teacher.token)).some((track) => track.versionId === practiceImport.versionId
    && track.kind === 'practice'), 'GET /tracks?kind=practice liste la banque publiée');
  assert.ok((await api('/tracks', teacher.token)).every((track) => track.kind === 'course'), 'GET /tracks : les cours seulement');
  await api('/tracks?kind=exam', teacher.token, { status: 400 });
  const a1Versions = (await api('/catalogue/levels', staffToken)).find((level) => level.code === 'A1').versions;
  assert.ok(['course', 'practice', 'certification'].every((kind) => a1Versions.filter((version) => version.kind === kind
    && version.status === 'published').length === 1), 'Une version publiée par genre');
  const demo = (await api('/catalogue/levels', staffToken)).find((level) => level.id === demoLevel);
  if (demo && !demo.versions.some((version) => version.kind === 'course' && version.status === 'published')) {
    const bankDocument = await api(`/catalogue/versions/${practiceImport.versionId}`, staffToken);
    const demoDraft = demo.versions.find((version) => version.kind === 'practice' && version.status === 'draft')
      ?? await post(`/catalogue/levels/${demoLevel}/versions`, staffToken, { kind: 'practice' }, 201);
    assert.equal(demoDraft.kind ?? 'practice', 'practice');
    const saved = await put(`/catalogue/versions/${demoDraft.id}`, staffToken, { settings: bankDocument.settings, modules: bankDocument.modules });
    assert.equal(saved.checks.publishable, true, saved.checks.issues[0]?.message);
    assert.match((await post(`/catalogue/versions/${demoDraft.id}/publish`, staffToken, {}, 409)).message, /cours/,
      'Une banque ne se publie pas sans cours publié du niveau');
  }

  // 14. Vue de l'élève sans corrigé ; séries remises ; progression du type ; série sous 60 % recommandée « à revoir ».
  const practiceView = (token = p2Learner.token, query = '?level=A1') => api(`/learning/practice${query}`, token);
  const skillOf = (view, skill) => view.skills.find((item) => item.skill === skill);
  const seriesOf = (view, skill, id) => skillOf(view, skill)?.series.find((item) => item.activityId === id);
  const sectionOf = (view, name) => view.certification?.models.find((item) => item.model === 1)?.sections.find((item) => item.section === name);
  let overview = await practiceView();
  assert.deepEqual(leaks(overview), [], 'Aucun corrigé dans l’espace exercices');
  const levelA1 = overview.levels.find((level) => level.levelCode === 'A1');
  assert.deepEqual([overview.level, levelA1?.practiceVersionId, levelA1?.certificationVersionId],
    ['A1', practiceImport.versionId, certificationImport.versionId]);
  assert.deepEqual(overview.skills.map((item) => item.skill).sort(), ['ecrit', 'grammaire']);
  assert.deepEqual(skillOf(overview, 'grammaire').series.map((item) => item.activityId).sort(), ['a1-x-gram-01', 'a1-x-gram-02']);
  assert.ok(overview.recommendations.length <= 3 && overview.recommendations.every((item) => item.text), 'Recommandations expliquées');
  await api(`/learning/practice?learnerId=${p2Learner.id}`, otherTeacher.token, { status: 403 });
  assert.equal((await practiceView(teacher.token, `?level=A1&learnerId=${p2Learner.id}`)).level, 'A1', 'Onglet « Entraînement » du référent');
  const spoil = (answer, question) => (answer.choice ? { choice: question.options.find((option) => option.id !== answer.choice).id }
    : answer.blanks ? { blanks: Object.fromEntries(Object.keys(answer.blanks).map((id) => [id, 'falsch'])) }
      : answer.order ? { order: [...answer.order].reverse() }
        : { pairs: Object.fromEntries(Object.keys(answer.pairs).map((key, index, keys) => [key, answer.pairs[keys[(index + 1) % keys.length]]])) });
  const doPart = async (versionId, level, activityId, wrong = 0) => {
    const view = await api(`/learning/library/${versionId}/activities/${activityId}`, p2Learner.token);
    assertNoLeak([view], `Série ${activityId}`);
    const lessonId = view.lesson?.id ?? view.lessonId;
    const round = await answerActivity({ api, token: p2Learner.token, content: bankActivity(level, activityId), view, lessonId });
    for (const question of view.questions.slice(0, wrong)) round.answers[question.id] = spoil(round.answers[question.id], question);
    return submitExercise({ api, token: p2Learner.token, lessonId, roundId: round.roundId, answers: round.answers });
  };
  assertAllRight(await doPart(practiceImport.versionId, essaiPractice, 'a1-x-gram-01'), 'Série d’entraînement');
  assert.equal((await doPart(practiceImport.versionId, essaiPractice, 'a1-x-gram-02', 4)).grade.correct, 2, 'Série manquée (2 sur 6)');
  overview = await practiceView();
  assert.deepEqual([seriesOf(overview, 'grammaire', 'a1-x-gram-01').lastResult?.correct, seriesOf(overview, 'grammaire', 'a1-x-gram-01').toReview],
    [6, false], 'Dernier résultat de la série');
  assert.deepEqual([seriesOf(overview, 'grammaire', 'a1-x-gram-02').lastResult?.correct, seriesOf(overview, 'grammaire', 'a1-x-gram-02').toReview],
    [2, true], 'Sous 60 % : à revoir');
  const grammar = skillOf(overview, 'grammaire');
  assert.deepEqual([grammar.done, grammar.toReview], [2, 1], 'Progression du type');
  assert.ok(grammar.averagePercent > 60 && grammar.averagePercent < 70, `Moyenne du type (${grammar.averagePercent} %)`);
  assert.equal(overview.recommendations[0]?.reason, 'review', 'Première recommandation : la série à revoir');
  assert.equal(overview.recommendations[0]?.activityId, 'a1-x-gram-02');

  // 15. Production d'entraînement : file du référent (« Entraînement »), retour sur grille ; modèle de certification par épreuve.
  const production = await sendMission({ api, token: p2Learner.token, open: { trackVersionId: practiceImport.versionId, activityId: 'a1-x-ecrit-01' } });
  assert.deepEqual([production.status, production.reviewerKind], ['submitted', 'teacher'], 'La production arrive chez le référent');
  assert.ok((await api('/assessments/reviews', teacher.token)).some((item) => item.id === production.id && item.context === 'practice'),
    'Étiquette « Entraînement » dans la file');
  const fullGrid = (mission) => Object.fromEntries(mission.definition.criteria.map((criterion) => [criterion.id, criterion.maxPoints]));
  const writingReview = await post(`/assessments/missions/${production.id}/review`, teacher.token,
    { decision: 'validated', comment: 'Message clair et complet.', points: fullGrid(production) });
  overview = await practiceView();
  assert.deepEqual([seriesOf(overview, 'ecrit', 'a1-x-ecrit-01').mission?.status, seriesOf(overview, 'ecrit', 'a1-x-ecrit-01').mission?.score],
    ['reviewed', writingReview.review.maxScore], 'Points de la production après le retour');
  assert.deepEqual(overview.certification.models[0].sections.map((item) => item.section), ['lesen', 'hoeren', 'schreiben', 'sprechen']);
  assertAllRight(await doPart(certificationImport.versionId, essaiCertification, 'a1-c1-lesen-1'), 'Partie Lesen');
  const schreiben = await sendMission({ api, token: p2Learner.token,
    open: { trackVersionId: certificationImport.versionId, activityId: 'a1-c1-schreiben-1' } });
  overview = await practiceView();
  assert.deepEqual([sectionOf(overview, 'lesen').points, sectionOf(overview, 'lesen').percent, sectionOf(overview, 'lesen').passed],
    [4, 100, true], 'Épreuve Lesen : points, pourcentage et seuil');
  assert.deepEqual([sectionOf(overview, 'schreiben').percent, sectionOf(overview, 'hoeren').percent], [null, null],
    'Épreuve sans résultat tant que ses parties ne sont pas faites ou corrigées');
  await post(`/assessments/missions/${schreiben.id}/review`, teacher.token, { decision: 'validated', comment: 'Bien.', points: fullGrid(schreiben) });
  overview = await practiceView();
  assert.deepEqual([sectionOf(overview, 'schreiben').points, sectionOf(overview, 'schreiben').percent, sectionOf(overview, 'schreiben').passed],
    [10, 100, true], 'Épreuve Schreiben après le retour sur grille');

  // 16. Série proposée par le référent ; refus des tiers et de l'élève ; doublon ; l'élève l'écarte.
  const proposal = { learnerId: p2Learner.id, levelCode: 'A1', activityId: 'a1-x-gram-02', note: 'Refais-la avant jeudi.' };
  await post('/learning/practice-recommendations', otherTeacher.token, proposal, 403);
  await post('/learning/practice-recommendations', p2Learner.token, proposal, 403);
  await post('/learning/practice-recommendations', teacher.token, { ...proposal, activityId: 'a1-x-inexistante-01' }, 404);
  const proposed = await post('/learning/practice-recommendations', teacher.token, proposal, 201);
  assert.deepEqual([proposed.recommendedByRole, proposed.dismissedAt], ['teacher', null]);
  await post('/learning/practice-recommendations', teacher.token, proposal, 409);
  assert.ok((await api(`/learning/practice-recommendations?learnerId=${p2Learner.id}`, teacher.token)).some((item) => item.id === proposed.id));
  await api(`/learning/practice-recommendations?learnerId=${p2Learner.id}`, otherTeacher.token, { status: 403 });
  overview = await practiceView();
  assert.equal(seriesOf(overview, 'grammaire', 'a1-x-gram-02').proposed, true, 'La série porte la proposition');
  assert.ok(overview.recommendations.some((item) => item.reason === 'teacher' || item.activityId === 'a1-x-gram-02'));
  await post(`/learning/practice-recommendations/${proposed.id}/dismiss`, teacher.token, {}, 403);
  assert.ok((await post(`/learning/practice-recommendations/${proposed.id}/dismiss`, p2Learner.token)).dismissedAt);
  assert.equal(seriesOf(await practiceView(), 'grammaire', 'a1-x-gram-02').proposed, false);

  // Retrait de la banque : le niveau reste publié ; réimport : nouvelle version, résultats rattachés aux identifiants stables.
  assert.equal((await post(`/catalogue/versions/${practiceImport.versionId}/retire`, staffToken)).status, 'retired');
  assert.ok((await api('/languages', p2Learner.token)).find((language) => language.id === 'de').levels
    .find((level) => level.code === 'A1').published, 'Le niveau reste publié après le retrait de la banque');
  assert.deepEqual(await courseViews(), coursesBefore, 'Cours intacts après le retrait');
  const [reimportedBank] = await importBank('entrainement');
  assert.notEqual(reimportedBank.versionId, practiceImport.versionId);
  assert.equal(seriesOf(await practiceView(), 'grammaire', 'a1-x-gram-01').lastResult?.correct, 6,
    'Les résultats suivent la série d’une version à la suivante');
  console.log('Recette de l’espace exercices réussie · banque d’essai importée (entraînement, certification) sans toucher aux cours, '
    + 'publication refusée sans cours, vue sans corrigé, séries remises et progression, recommandation « à revoir », production '
    + 'sur grille dans la file du référent (« Entraînement »), épreuves Lesen et Schreiben notées, proposition du référent, '
    + 'retrait et réimport avec continuité des résultats.');
}

// --- Vague 3 (contrat 1.15.0) : séances du professeur, signalements, inscription, examens de passage, équivalences, suppression ---
// Plan vague 3 §11. Comptes créés en SQL : aucun événement d'Identités, le rattachement passe donc par l'administration
// (PUT /admin/users/{id}/teacher, événement teacher_assigned). Les comptes de P2 utilisés par le navigateur restent intacts :
// la suppression (EVO-049) porte sur l'élève autonome de P2 et sur des comptes propres à cette section.
const identityJobs = process.env.LINGUACAP_SMOKE_IDENTITY ?? 'http://127.0.0.1:8081';
const runDaily = () => json(`${identityJobs}/v1/internal/identity/jobs/daily`, {
  method: 'POST', headers: { 'X-Linguacap-Internal': internalSecret } });
await json(`${identityJobs}/v1/internal/identity/jobs/daily`, { method: 'POST', status: 403 });
const v3Technical = { app: 'recette', viewport: '390x844', browser: 'Node', os: process.platform, online: true };
const v3Notices = async (token) => (await api('/notifications?limit=50', token)).items;
/** Compte en état restreint : la passerelle refuse toute route hors de la liste permise, avec l'état d'accès. */
const assertRestricted = async (token, state) => {
  for (const path of ['/learning/path', '/notifications/summary', '/messages/threads']) {
    const refused = await api(path, token, { status: 403 });
    assert.deepEqual([refused.code, refused.state], ['ACCOUNT_RESTRICTED', state], `${path} refusé en état ${state}`);
  }
  assert.ok('deletion' in await api('/me/deletion', token), 'GET /me/deletion reste permis en état restreint');
};
/** Compte effacé (refus, retrait, suppression) : la connexion Supabase échoue. */
const v3LoginFails = (email) => auth('/token?grant_type=password', { method: 'POST', body: { email, password }, status: 400 });
const v3 = {};
// Élève sans lien avec les comptes de la section (p2Solo a changé de mot de passe à la recette du profil : session close).
const v3Stranger = await createAccount('v3-tiers', 'learner', null);

// Séances du professeur (EVO-014) : déplacer, retirer, réordonner, annoter, ressources, cours proposé hors planning.
{
  const learner = await createAccount('v3-seances', 'learner', null);
  localSql(local.container, `update identity.profiles set language_id = 'de' where id = '${learner.id}';`);
  await put(`/admin/users/${learner.id}/teacher`, admin.token, { teacherId: teacher.id });
  const placement = await post('/assessments/placements', learner.token, { declaredBeginner: true }, 201);
  let path = await post('/learning/paths', learner.token,
    { placementAttemptId: placement.id, targetLevel: 'A2', startDate: inDays(1), targetDate: inDays(300) }, 201);
  const firstProposal = await put(`/learning/paths/${path.id}/availability`, learner.token, { days: fiveDays(60) });
  path = await post(`/learning/paths/${path.id}/proposal/validate`, learner.token, { number: firstProposal.number });
  if (path.contract?.pending?.status === 'pending_teacher') {
    path = await post(`/learning/paths/${path.id}/contracts/${path.contract.pending.number}/accept`, teacher.token, { note: 'Validé.' });
  }
  const adjust = (body, token = teacher.token, status = 201) => post(`/learning/paths/${path.id}/adjustments`, token, body, status);
  const validate = (proposal, token = teacher.token) => {
    assert.equal(proposal.validatable, true, proposal.blockingReason);
    return post(`/learning/paths/${path.id}/proposal/validate`, token, { number: proposal.number });
  };
  const upcoming = () => path.sessions.filter((session) => session.levelCode === 'A1' && session.id && !session.locked
    && session.status !== 'completed').sort((a, b) => a.date.localeCompare(b.date) || a.slot - b.slot);
  const order = () => path.sessions.filter((session) => session.levelCode === 'A1').flatMap((session) => session.activities.map((item) => item.id));
  const datesOf = () => new Set(path.sessions.filter((session) => session.levelCode === 'A1').map((session) => session.date));

  // 1. Changer la date de la prochaine séance : deux exceptions liées, ordre des contenus conservé ; annulation.
  const next = upcoming()[0];
  const orderBefore = order();
  const saturday = (() => {
    const date = new Date(`${next.date}T12:00:00Z`);
    do date.setUTCDate(date.getUTCDate() + 1); while (date.getUTCDay() !== 6);
    return date.toISOString().slice(0, 10);
  })();
  const move = { kind: 'move_session', sessionId: next.id, toDate: saturday };
  await adjust(move, otherTeacher.token, 403);
  await adjust(move, learner.token, 403);
  const moved = await adjust(move);
  assert.deepEqual(moved.adjustments.map((item) => [item.kind, item.date]).sort(), [['day', next.date], ['day', saturday]].sort(),
    'Changer la date : le jour quitté et le jour choisi');
  assert.ok(moved.adjustments[0].groupId && moved.adjustments[0].groupId === moved.adjustments[1].groupId, 'Exceptions liées');
  assert.equal(moved.adjustments[0].createdBy.id, teacher.id);
  path = await validate(moved.proposal);
  assert.deepEqual(order(), orderBefore, 'L’ordre des contenus est conservé');
  assert.ok(!datesOf().has(next.date) && datesOf().has(saturday), 'Le créneau passe du jour quitté au jour choisi');
  assert.ok(path.sessions.some((session) => session.date === saturday && session.modified), 'Séance marquée « modifiée »');
  const listed = (await api(`/learning/paths/${path.id}/adjustments`, learner.token)).adjustments;
  assert.ok(moved.adjustments.every((item) => listed.some((row) => row.id === item.id && row.cancelledAt === null)),
    'L’élève lit les modifications de son parcours');
  await api(`/learning/paths/${path.id}/adjustments`, otherTeacher.token, { status: 403 });
  await post(`/learning/paths/${path.id}/adjustments/${moved.adjustments[0].id}/cancel`, learner.token, {}, 403);
  const undone = await post(`/learning/paths/${path.id}/adjustments/${moved.adjustments[0].id}/cancel`, teacher.token, {});
  path = await validate(undone.proposal);
  assert.ok(datesOf().has(next.date) && !datesOf().has(saturday), 'Annulation : retour au planning précédent');
  assert.ok((await api(`/learning/paths/${path.id}/adjustments`, teacher.token)).adjustments
    .filter((item) => item.groupId === moved.adjustments[0].groupId).every((item) => item.cancelledAt), 'Le groupe s’annule ensemble');

  // 2. Retirer une activité non commencée ; jamais l'examen ; réordonner avant un prérequis non acquis : 409 ; note.
  const skippable = upcoming()[1].activities.find((item) => item.status === 'todo' && item.kind !== 'review'
    && !['bilan-intermediaire', 'examen-blanc'].includes(item.id));
  assert.ok(skippable, 'Une activité à retirer');
  path = await validate((await adjust({ kind: 'skip', activityId: skippable.id })).proposal);
  assert.ok(!order().includes(skippable.id), 'L’activité retirée sort du planning');
  await adjust({ kind: 'skip', activityId: 'examen-blanc' }, teacher.token, 409);
  const lastModule = contentA1.modules.at(-1);
  await adjust({ kind: 'order', activityId: lastModule.activities[0].id, beforeActivityId: null }, teacher.token, 409);
  const noted = upcoming()[0].activities.find((item) => item.status === 'todo');
  const noteText = 'Relisez le dialogue à voix haute avant l’exercice.';
  await adjust({ kind: 'note', activityId: noted.id, note: 'x'.repeat(501) }, teacher.token, 400);
  // Une note ne recalcule pas le planning : elle s'applique aussitôt, sans proposition à valider.
  const noteAdded = await adjust({ kind: 'note', activityId: noted.id, note: noteText });
  assert.notEqual(noteAdded.proposal?.validatable, true, 'Une note ne crée pas de planning à valider');
  path = await api('/learning/path', learner.token);
  const noteOf = async () => {
    const session = path.sessions.find((item) => item.id && item.activities.some((activity) => activity.id === noted.id));
    return (await api(`/learning/sessions/${session.id}`, learner.token)).activities.find((item) => item.id === noted.id).teacherNote;
  };
  assert.equal((await noteOf())?.text, noteText, 'La note du professeur est servie dans la séance de l’élève');
  const replanned = await put(`/learning/paths/${path.id}/availability`, teacher.token, { days: fiveDays(60) });
  path = await validate(replanned);
  assert.equal((await noteOf())?.text, noteText, 'La note suit l’activité après une nouvelle validation (séances recréées)');

  // 3. Ressource PDF : réservation, dépôt direct, finalisation (sonde du type réel) ; ajout « avant » ; lecture signée.
  const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n%recette\n'), Buffer.alloc(2_048, 0x20), Buffer.from('\n%%EOF\n')]);
  const reserveFile = (bytes, mimeType, status = 201) => post('/media/resource-files', teacher.token, { mimeType, size: bytes.length }, status);
  const finalizeFile = (slot, status = 200) => post(`/media/resource-files/${slot.id}/finalize`, teacher.token, {}, status);
  await post('/media/resource-files', teacher.token, { mimeType: 'text/html', size: 100 }, 400);
  await post('/media/resource-files', learner.token, { mimeType: 'application/pdf', size: pdf.length }, 403);
  const pdfSlot = await reserveFile(pdf, 'application/pdf');
  assert.ok(pdfSlot.uploadUrl && pdfSlot.expiresAt && !pdfSlot.uploadUrl.includes(teacher.id), 'Chemin aléatoire, sans identifiant de compte');
  assert.ok((await sendFile(pdfSlot, pdf, 'application/pdf', teacher.token)).ok, 'Dépôt direct du professeur');
  const pdfFile = await finalizeFile(pdfSlot);
  assert.deepEqual([pdfFile.status, pdfFile.mimeType, pdfFile.size, pdfFile.kind], ['available', 'application/pdf', pdf.length, 'document']);
  const fakePdf = Buffer.from('<html><body>Pas un PDF.</body></html>');
  const fakeSlot = await reserveFile(fakePdf, 'application/pdf');
  await sendFile(fakeSlot, fakePdf, 'application/pdf', teacher.token);
  await finalizeFile(fakeSlot, 422);
  const resourceBody = { kind: 'document', title: 'Fiche : le Perfekt', instructions: 'Lisez la fiche, puis notez trois verbes.',
    fileId: pdfFile.id, estimatedMinutes: 10, languageId: 'de', levelCode: 'A1' };
  await post('/learning/resources', learner.token, resourceBody, 403);
  await post('/learning/resources', teacher.token, { ...resourceBody, estimatedMinutes: 0 }, 400);
  await post('/learning/resources', teacher.token, { ...resourceBody, kind: 'link', fileId: undefined, url: 'http://exemple.org' }, 400);
  const pdfResource = await post('/learning/resources', teacher.token, resourceBody, 201);
  assert.deepEqual([pdfResource.ownerId, pdfResource.fileId, pdfResource.archivedAt], [teacher.id, pdfFile.id, null]);
  assert.ok((await api('/learning/resources', teacher.token)).resources.some((item) => item.id === pdfResource.id));
  assert.ok(!(await api('/learning/resources', otherTeacher.token)).resources.some((item) => item.id === pdfResource.id),
    'Une ressource n’est jamais listée hors de son propriétaire');
  assert.ok((await api(`/learning/resources?ownerId=${teacher.id}`, admin.token)).resources.some((item) => item.id === pdfResource.id));
  const target = upcoming()[0];
  const before = target.activities[0];
  const addition = await post(`/learning/paths/${path.id}/additions`, teacher.token,
    { stepLevel: 'A1', resourceId: pdfResource.id, placement: 'before', beforeActivityId: before.id, note: 'À lire avant la séance.' }, 201);
  path = await validate(addition.proposal);
  const host = path.sessions.find((session) => session.id && session.activities.some((item) => item.id === before.id));
  const hostIndex = host.activities.findIndex((item) => item.id === before.id);
  assert.ok(hostIndex > 0 && host.activities[hostIndex - 1].added, 'La ressource est placée juste avant l’activité choisie');
  const placed = (await api(`/learning/sessions/${host.id}`, learner.token)).activities.find((item) => item.kind === 'resource');
  assert.deepEqual([placed?.added, placed?.resource?.id, placed?.resource?.kind], [true, pdfResource.id, 'document']);
  const signed = await fetch(placed.resource.file.url, { signal: AbortSignal.timeout(8_000) });
  assert.equal(signed.status, 200, 'L’élève lit l’adresse signée du document');
  assert.ok(Buffer.from(await signed.arrayBuffer()).subarray(0, 5).equals(Buffer.from('%PDF-')));
  assert.equal((await api(`/learning/resources/${pdfResource.id}`, learner.token)).id, pdfResource.id);
  await api(`/learning/resources/${pdfResource.id}`, v3Stranger.token, { status: 403 });
  await api(`/learning/resources/${pdfResource.id}`, otherTeacher.token, { status: 403 });
  // Image avec un segment EXIF : acceptée, réencodée sans métadonnées.
  const exifImage = Buffer.concat([photo.subarray(0, 2), Buffer.from([0xff, 0xe1, 0x00, 0x16]),
    Buffer.from('Exif\0\0MM\0*\0\0\0\x08\0\0\0\0\0\0', 'latin1'), photo.subarray(2)]);
  const imageSlot = await reserveFile(exifImage, 'image/jpeg');
  assert.ok((await sendFile(imageSlot, exifImage, 'image/jpeg', teacher.token)).ok);
  const imageFile = await finalizeFile(imageSlot);
  assert.ok(imageFile.width > 0 && imageFile.height > 0, 'Dimensions de l’image réencodée');
  const imageResource = await post('/learning/resources', teacher.token, { kind: 'image', title: 'Plan du quartier',
    instructions: 'Décrivez le chemin jusqu’à la gare.', fileId: imageFile.id, estimatedMinutes: 5, languageId: 'de', levelCode: null }, 201);
  const imageUrl = (await api(`/learning/resources/${imageResource.id}`, teacher.token)).file.url;
  assert.ok(!Buffer.from(await (await fetch(imageUrl, { signal: AbortSignal.timeout(8_000) })).arrayBuffer()).includes(Buffer.from('Exif')),
    'Image réencodée sans métadonnées');
  assert.ok((await post(`/learning/resources/${imageResource.id}/archive`, teacher.token, {})).archivedAt);

  // 4. Cours proposé hors planning : visible de l'élève avec la note ; tiers refusé ; avis path_proposed ; écarté.
  const orderBeforeProposal = order();
  const proposal = { learnerId: learner.id, resourceId: pdfResource.id, note: 'À lire quand vous voulez, avant jeudi.' };
  await post('/learning/course-recommendations', otherTeacher.token, proposal, 403);
  await post('/learning/course-recommendations', learner.token, proposal, 403);
  const proposed = await post('/learning/course-recommendations', teacher.token, proposal, 201);
  assert.deepEqual([proposed.resourceId, proposed.recommendedByRole, proposed.note, proposed.dismissedAt],
    [pdfResource.id, 'teacher', proposal.note, null]);
  await post('/learning/course-recommendations', teacher.token, proposal, 409);
  const seen = (await api('/learning/course-recommendations', learner.token)).recommendations.find((item) => item.id === proposed.id);
  assert.equal(seen?.note, proposal.note, 'L’élève voit la proposition avec la note');
  await api(`/learning/course-recommendations?learnerId=${learner.id}`, otherTeacher.token, { status: 403 });
  assert.deepEqual(order(), orderBeforeProposal, 'Une proposition ne touche pas le planning');
  await runJob();
  await runJob('notifications');
  assert.ok((await v3Notices(learner.token)).some((item) => item.kind === 'path_proposed'), 'Avis « votre professeur vous propose »');
  await post(`/learning/course-recommendations/${proposed.id}/dismiss`, teacher.token, {}, 403);
  assert.ok((await post(`/learning/course-recommendations/${proposed.id}/dismiss`, learner.token, {})).dismissedAt);
  Object.assign(v3, { learner, path, resourceId: pdfResource.id });
  console.log('Recette des séances du professeur réussie · date changée (deux exceptions liées, ordre conservé) puis annulée, '
    + 'activité retirée, examen et prérequis protégés, note gardée après replanification, ressource PDF (type réel sondé, '
    + 'faux PDF refusé) placée avant une activité et lue par adresse signée, image réencodée sans EXIF, cours proposé avec avis.');
}

// Signalements (EVO-048) : question d'exercice, refus, débit, rejeu ; file de l'administration, réponse, résolution, masquage.
{
  const reporter = await createAccount('v3-signaleur', 'learner', null);
  localSql(local.container, `update identity.profiles set language_id = 'de' where id = '${reporter.id}';`);
  const report = (token, body, status = 201) => post('/reports', token, { technical: v3Technical, clientId: randomUUID(), ...body }, status);
  const exercise = activitiesOf(contentA1).find((activity) => activity.kind === 'exercise' && activity.questions?.length >= 3);
  const cited = (await api(`/learning/library/${trackA1.versionId}/activities/${exercise.id}`, p2Learner.token)).questions[1];
  const onActivity = (anchor) => ({ kind: 'activity', trackVersionId: trackA1.versionId, activityId: exercise.id, context: 'library', anchor });

  // 5. Question d'exercice (extrait calculé par le serveur) ; bloc absent (400) ; message d'un fil non lu (403) ; débit ; rejeu.
  const first = { category: 'content', target: onActivity({ kind: 'question', ref: cited.id, index: 1, excerpt: null }),
    text: 'La bonne réponse proposée me semble fausse.', clientId: randomUUID() };
  const created = await report(reporter.token, first);
  assert.deepEqual([created.status, created.target.kind, created.target.levelCode, created.target.anchor?.ref], ['new', 'activity', 'A1', cited.id]);
  assert.ok(created.target.anchor.excerpt && cited.prompt.startsWith(created.target.anchor.excerpt.slice(0, 30)), 'Extrait calculé par le serveur');
  assert.equal((await report(reporter.token, first, 200)).id, created.id, 'Un envoi rejoué renvoie le même signalement');
  await report(reporter.token, { category: 'content', text: 'Ce passage est faux.',
    target: onActivity({ kind: 'block', ref: null, index: 2, excerpt: 'Cette phrase ne figure pas dans l’activité.' }) }, 400);
  const foreign = (await api(`/messages/threads/${p2Learner.id}/teacher`, p2Learner.token)).messages[0];
  await report(reporter.token, { category: 'inappropriate', text: 'Message choquant.', target: { kind: 'message', messageId: foreign.id } }, 403);
  await report(reporter.token, { category: 'bug', text: 'x'.repeat(1_001), target: { kind: 'screen' }, screen: '/espace' }, 400);
  await report(reporter.token, { category: 'bug', text: 'Écran avec un identifiant.', target: { kind: 'screen' },
    screen: `/espace/seance/${randomUUID()}` }, 400);
  const screens = ['/espace', '/espace/planning', '/espace/bibliotheque', '/espace/exercices', '/espace/cartes', '/espace/messages',
    '/espace/profil', '/espace/cine', '/espace/questions'];
  for (const screen of screens) await report(reporter.token, { category: 'bug', text: `Affichage incorrect sur ${screen}.`, target: { kind: 'screen' }, screen });
  await report(reporter.token, { category: 'bug', text: 'Un signalement de trop.', target: { kind: 'screen' }, screen: '/espace/notifications' }, 409);
  const mine = await api('/reports?scope=mine', reporter.token);
  assert.equal(mine.reports.length, 10, 'Dix signalements du jour dans « Mes signalements »');
  // Un tiers n'apprend même pas que le signalement existe (404, comme pour un compte Catalogue hors de son périmètre).
  await api(`/reports/${created.id}`, v3Stranger.token, { status: 404 });
  await api('/reports?scope=queue', reporter.token, { status: 403 });

  // 6. File de l'administration, prise en charge, réponse (avis report_answered), résolution ; cloche ; masquage d'un message.
  const queue = await api('/reports?scope=queue&status=new', admin.token);
  assert.ok(queue.counts.new >= 10 && queue.reports.some((item) => item.id === created.id), 'La file compte les nouveaux');
  assert.ok(todoCount(await bell(admin.token), 'reports') >= 1, 'Compte « reports » dans la cloche de l’administration');
  assert.ok((await api('/reports?scope=queue&category=content', staffToken)).reports.some((item) => item.id === created.id),
    'Permission Catalogue : les signalements de contenu');
  const taken = await post(`/reports/${created.id}/take`, admin.token, {});
  assert.deepEqual([taken.status, taken.assignee?.id], ['in_progress', admin.id]);
  await post(`/reports/${created.id}/note`, admin.token, { text: 'Vérifier la clé de la question 2.' });
  const replied = await post(`/reports/${created.id}/reply`, admin.token, { text: 'Merci, nous corrigeons la question.', clientId: randomUUID() });
  assert.ok(replied.events.some((event) => event.kind === 'reply'));
  const asReporter = await api(`/reports/${created.id}`, reporter.token);
  assert.ok(asReporter.events.some((event) => event.kind === 'reply') && !asReporter.events.some((event) => event.kind === 'note'),
    'Le signaleur lit la réponse, jamais la note interne');
  await runJob('notifications');
  assert.ok((await v3Notices(reporter.token)).some((item) => item.kind === 'report_answered'), 'Avis « réponse de l’équipe »');
  const resolved = await post(`/reports/${created.id}/resolve`, admin.token, { resolution: 'fixed', text: 'Question corrigée.' });
  assert.deepEqual([resolved.status, resolved.resolution], ['resolved', 'fixed']);
  await post(`/reports/${created.id}/resolve`, reporter.token, { resolution: 'fixed' }, 403);
  const hidden = await post(`/messages/threads/${p2Learner.id}/teacher`, teacher.token, { text: 'Message à masquer (recette).', clientId: randomUUID() }, 201);
  const onMessage = await report(p2Learner.token, { category: 'inappropriate', text: 'Ce message n’a rien à faire ici.',
    target: { kind: 'message', messageId: hidden.id } });
  // La permission Catalogue ne lit pas un signalement de message : 404, sans en révéler l'existence (readable()).
  await post(`/reports/${onMessage.id}/hide-message`, staffToken, {}, 404);
  // Le masquage résout lui-même le signalement « moderated » (hors des résolutions de /resolve, qui répondrait 400).
  const moderated = await post(`/reports/${onMessage.id}/hide-message`, admin.token, {});
  assert.deepEqual([moderated.status, moderated.resolution], ['resolved', 'moderated'], 'Masquage : signalement résolu « moderated »');
  const masked = (await api(`/messages/threads/${p2Learner.id}/teacher`, p2Learner.token)).messages.find((item) => item.id === hidden.id);
  assert.ok(masked?.hidden && masked.text !== hidden.text, 'Le fil de l’élève montre « Message masqué »');
  assert.ok((await api(`/messages/threads/${p2Learner.id}/teacher`, admin.token)).messages.some((item) => item.id === hidden.id),
    'L’administration garde la lecture du message masqué');
  // EVO-145 : son auteur l'apprend, sans le texte du message, avec le lien de la conversation (un seul avis au rejeu).
  await post(`/reports/${onMessage.id}/hide-message`, admin.token, {});
  const hiddenNotices = (await v3Notices(teacher.token)).filter((item) => item.kind === 'account_message_hidden'
    && item.link === `/espace/messages?fil=${p2Learner.id}/teacher`);
  assert.deepEqual(hiddenNotices.map((item) => item.title), ['Votre message a été masqué'], 'Avis à l’auteur du message masqué');
  assert.ok(!hiddenNotices[0].body.includes('Message à masquer'), 'Jamais le texte du message masqué');
  assert.ok(!(await v3Notices(admin.token)).some((item) => item.kind === 'account_message_hidden'), 'Jamais à qui masque');
  console.log('Recette des signalements réussie · question citée (extrait du serveur), bloc absent et fil non lu refusés, dix par jour, '
    + 'rejeu idempotent, file et compte de la cloche, prise en charge, note interne cachée, réponse avec avis, résolution, message masqué.');
}

// Inscription publique (EVO-016) : demande, courriel, attente, refus des autres routes, validation, refus, retrait.
{
  const signup = (body, status = 202) => json(gateway + '/api/v1/public/signup', { method: 'POST', body, status });
  const request = (label, extra = {}) => ({ role: 'learner', displayName: `Inscription ${label}`, email: `v3-${label}-${suffix}@example.org`,
    languageId: 'de', termsVersion: '2026-12-26', privacyVersion: '2026-12-26', adult: true, captchaToken: 'XXXX.DUMMY.TOKEN.XXXX', ...extra });
  const signupOf = async (email, status = 'awaiting_approval') => (await api(`/admin/signups?status=${status}`, admin.token)).signups
    .find((item) => item.email === email);
  const loginFails = v3LoginFails;
  // Accès immédiat (EVO-095) en service par défaut : les étapes 7 à 9 suivent le parcours avec validation d'abord (réglage
  // coupé) ; l'accès immédiat, les nouvelles des adresses connues (EVO-094) et l'inscription terminée par une session
  // (EVO-097) sont vérifiés à l'étape 10.
  localSql(local.container, 'update identity.signup_settings set immediate_access = false;');

  // 7. Demande (202) ; courriel d'invitation ; activation : en attente, toute autre route refusée (403 ACCOUNT_RESTRICTED).
  const learnerRequest = request('eleve');
  assert.match((await signup(learnerRequest)).message, /adresse/, 'Réponse unique, sans énumération des comptes');
  assert.equal((await signupOf(learnerRequest.email, 'email_pending'))?.status, 'email_pending', 'Demande en attente du clic');
  const pendingToken = await followInvitation(learnerRequest.email);
  const pendingMe = await api('/me', pendingToken);
  assert.deepEqual([pendingMe.access.state, pendingMe.access.signup?.role], ['pending_approval', 'learner']);
  await assertRestricted(pendingToken, 'pending_approval');
  const termsRefused = await post('/me/terms', pendingToken, { termsVersion: '2026-12-26', privacyVersion: '2026-12-26' }, 403);
  assert.equal(termsRefused.code, 'ACCOUNT_RESTRICTED', 'Textes juridiques : route non permise en état restreint');
  const awaiting = await signupOf(learnerRequest.email);
  assert.deepEqual([awaiting.status, awaiting.emailVerified], ['awaiting_approval', true]);
  const detail = await api(`/admin/signups/${awaiting.id}`, admin.token);
  assert.deepEqual([detail.termsVersion, detail.privacyVersion, detail.userId], ['2026-12-26', '2026-12-26', pendingMe.id]);
  await api('/admin/signups', teacher.token, { status: 403 });
  const userIds = async (status) => (await api(`/admin/users${status ? `?status=${status}` : ''}`, admin.token)).map((user) => user.id);
  assert.ok((await userIds('pending')).includes(pendingMe.id) && !(await userIds()).includes(pendingMe.id),
    'Compte en attente listé sur filtre seulement (GET /admin/users?status=pending)');
  assert.ok(todoCount(await bell(admin.token), 'signups') >= 1, 'Compte « signups » dans la cloche de l’administration');

  // 8. Adresse déjà utilisée : 202 sans lien d'activation (le rappel « vous avez déjà un compte » d'EVO-094 part par
  // Resend, absent de la recette) ; jeton anti-robot faux : 403 ; corps invalides : 400.
  const mailsBefore = (await inbox(teacher.email)).length;
  await signup(request('existant', { email: teacher.email }));
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  assert.equal((await inbox(teacher.email)).length, mailsBefore, 'Aucun lien d’activation vers une adresse déjà utilisée');
  await signup(request('robot', { captchaToken: 'jeton-faux' }), 403);
  await signup(request('mineur', { adult: false }), 400);
  await signup(request('inconnu', { surnom: 'x' }), 400);
  // EVO-149 : langues et présentation facultatives à l'inscription (demandées à la construction du profil) ; restent
  // refusées une langue apprise envoyée pour un professeur et une présentation envoyée pour un élève.
  await signup(request('prof-langue-apprise', { role: 'teacher' }), 400);
  await signup(request('eleve-presentation', { motivation: 'x'.repeat(40) }), 400);
  await json(gateway + '/api/v1/public/signup?source=x', { method: 'POST', body: request('requete'), status: 400 });
  // SIGNUP_OPEN=false (409 « Les inscriptions ouvriront bientôt ») demande de relancer Identités : couvert par ses tests.

  // EVO-092 : ouverture des inscriptions par rôle. Toute l'administration lit le réglage ; le droit « signups.open »
  // (supra et chef administrateur d'office, donné à un administrateur par l'un d'eux) le change ; un rôle fermé répond 409
  // avant la vérification anti-robot, les demandes déjà reçues restent à traiter.
  localSql(local.container, `update identity.profiles set admin_rank = null where admin_rank = 'chief';
    update identity.profiles set admin_rank = 'chief' where id = '${chief.id}';`);
  assert.deepEqual(await api('/public/signup-settings'), { learner: true, teacher: true, immediateAccess: false });
  const opening = await api('/admin/signup-settings', admin.token);
  assert.deepEqual([opening.learner, opening.teacher, opening.available], [true, true, true]);
  await api('/admin/signup-settings', teacher.token, { status: 403 });
  await put('/admin/signup-settings', admin.token, { teacher: false }, 403);
  await put('/admin/signup-settings', chief.token, {}, 400);
  const teachersClosed = await put('/admin/signup-settings', chief.token, { teacher: false });
  assert.deepEqual([teachersClosed.learner, teachersClosed.teacher], [true, false]);
  assert.ok(teachersClosed.updatedAt, 'Dernier changement daté');
  assert.deepEqual(await api('/public/signup-settings'), { learner: true, teacher: false, immediateAccess: false });
  const closedTeacherRequest = request('prof-ferme', { role: 'teacher', languageId: undefined, languages: ['de'],
    motivation: 'Professeur d’allemand depuis dix ans, en lycée puis auprès d’adultes.', captchaToken: 'jeton-faux' });
  assert.equal((await signup(closedTeacherRequest, 409)).message, 'Les inscriptions des professeurs sont fermées pour le moment.');
  assert.equal(await signupOf(closedTeacherRequest.email, 'email_pending'), undefined, 'Aucune demande enregistrée pour un rôle fermé');
  assert.equal((await signupOf(learnerRequest.email))?.status, 'awaiting_approval', 'Les demandes reçues restent à traiter');
  await put(`/admin/users/${admin.id}/rights`, chief.token, { rights: [...adminDefaults, 'signups.open'] });
  const reopened = await put('/admin/signup-settings', admin.token, { teacher: true, learner: true });
  assert.deepEqual([reopened.learner, reopened.teacher], [true, true], 'Le droit donné, l’administrateur rouvre');
  assert.equal(localQuery(local.container, `select data->>'by' || ' ' || (data->>'teacher') from identity.outbox_events
    where type = 'identity.signup_settings_changed' order by occurred_at desc limit 1;`), `${admin.id} true`);
  await put(`/admin/users/${admin.id}/rights`, chief.token, { rights: adminDefaults });
  await put('/admin/signup-settings', admin.token, { learner: false }, 403);
  localSql(local.container, `update identity.profiles set admin_rank = null where id = '${chief.id}';`);
  console.log('Recette réussie · ouverture des inscriptions par rôle : lecture, droit délégable, 409 d’un rôle fermé.');

  // EVO-096 : vérification du téléphone par SMS. Twilio n'est pas configuré en recette : la fonction est en sommeil, rien
  // n'est exigé ni retenu, les deux routes répondent 503 ; seule l'administration lit le numéro d'un compte (aucun ici).
  const dormantPhone = { number: null, pending: null, verified: false, required: false, available: false };
  const phoneUnavailable = 'La vérification du téléphone n’est pas disponible pour le moment.';
  assert.deepEqual((await api('/me', teacher.token)).phone, dormantPhone);
  assert.deepEqual((await api('/me', admin.token)).phone, dormantPhone);
  assert.equal((await post('/me/phone/code', teacher.token, { phone: '+33 6 12 34 56 78' }, 503)).message, phoneUnavailable);
  assert.equal((await post('/me/phone/verification', teacher.token, { code: '123456' }, 503)).message, phoneUnavailable);
  assert.deepEqual((await api('/me', teacher.token)).phone, dormantPhone, 'Rien n’est retenu en sommeil');
  const phoneRefused = await post('/me/phone/code', pendingToken, { phone: '+33 6 12 34 56 78' }, 403);
  assert.equal(phoneRefused.code, 'ACCOUNT_RESTRICTED', 'Téléphone : route non permise en état restreint');
  const phoneListed = (await api('/admin/users', admin.token)).find((user) => user.id === teacher.id);
  assert.deepEqual([phoneListed.phone, phoneListed.phoneVerified], [null, false]);
  const phoneDetail = (await api(`/admin/users/${teacher.id}`, admin.token)).user;
  assert.deepEqual([phoneDetail.phone, phoneDetail.phoneVerified], [null, false]);
  assert.ok((await api('/learners', admin.token)).every((profile) => !('phone' in profile)), 'Le numéro reste à l’administration');
  console.log('Recette réussie · vérification du téléphone en sommeil : rien d’exigé, 503, numéro lu par l’administration seule.');

  // 9. Validation (élève autonome) : compte ouvert, account_activated (source signup) ; refus : compte supprimé ; retrait.
  await post(`/admin/signups/${awaiting.id}/approve`, teacher.token, {}, 403);
  const approved = await post(`/admin/signups/${awaiting.id}/approve`, admin.token, { note: 'Bienvenue.' });
  assert.deepEqual([approved.user.id, approved.user.status], [pendingMe.id, 'active']);
  assert.equal((await api('/me', pendingToken)).access.state, 'open', 'Le compte validé s’ouvre');
  // Le compte est le sujet de l'événement (subject_id) : ses données ne portent pas son identifiant.
  assert.equal(localQuery(local.container, `select data->>'source' from identity.outbox_events where type = 'identity.account_activated'
    and subject_id = '${pendingMe.id}' order by sequence desc limit 1;`), 'signup', 'account_activated porte source: signup');
  await post(`/admin/signups/${awaiting.id}/approve`, admin.token, {}, 409);
  const refusedRequest = request('refusee');
  await signup(refusedRequest);
  // L'activation se fait au premier /me : sans lui, la demande resterait en email_pending.
  await api('/me', await followInvitation(refusedRequest.email));
  const toRefuse = await signupOf(refusedRequest.email);
  await post(`/admin/signups/${toRefuse.id}/reject`, admin.token, {}, 400);
  assert.equal((await post(`/admin/signups/${toRefuse.id}/reject`, admin.token, { note: 'Hors du périmètre du pilote.' })).status, 'rejected');
  await loginFails(refusedRequest.email);
  const withdrawnRequest = request('retiree');
  await signup(withdrawnRequest);
  const withdrawnToken = await followInvitation(withdrawnRequest.email);
  assert.deepEqual(await post('/me/signup/withdraw', withdrawnToken, {}), { withdrawn: true });
  await loginFails(withdrawnRequest.email);
  // Avec un lien professionnel : le contrôle du lien en base (300 caractères après https://) ne doit pas échouer.
  const teacherLink = `https://www.example.org/${'p'.repeat(276)}`;
  const teacherRequest = request('professeur', { role: 'teacher', languageId: undefined, languages: ['de'],
    motivation: 'Professeure d’allemand depuis dix ans, je prépare aux examens de niveau B1.', link: teacherLink });
  await signup(teacherRequest);
  const teacherToken = await followInvitation(teacherRequest.email);
  await api('/me', teacherToken); // Activation au premier /me : la demande passe en awaiting_approval.
  const teacherSignup = await signupOf(teacherRequest.email);
  assert.equal((await api(`/admin/signups/${teacherSignup.id}`, admin.token)).link, teacherLink, 'Lien professionnel enregistré');
  await post(`/admin/signups/${teacherSignup.id}/approve`, admin.token, {});
  const newTeacher = await api('/me', teacherToken);
  assert.deepEqual([newTeacher.role, newTeacher.access.state, newTeacher.permissions], ['teacher', 'open', []],
    'Professeur validé : aucune permission par défaut');
  // §7.6 : textes juridiques acceptés par un compte existant (versions courantes seulement), compte resté ouvert.
  await post('/me/terms', teacher.token, { termsVersion: '2020-01', privacyVersion: '2026-12-26' }, 400);
  await post('/me/terms', teacher.token, { termsVersion: '2026-12-26', privacyVersion: '2026-12-26', accepted: true }, 400);
  assert.equal((await post('/me/terms', teacher.token, { termsVersion: '2026-12-26', privacyVersion: '2026-12-26' })).termsPending, false);
  const accepted = await api('/me', teacher.token);
  assert.deepEqual([accepted.access.state, accepted.termsPending], ['open', false], 'Textes acceptés, compte ouvert');

  // 10. EVO-095 : accès immédiat, droit délégable « signups.immediate » (supra et chef d'office) ; téléphone exigé (EVO-096)
  // réservé au supra et au chef, refusé tant que l'envoi des SMS n'est pas configuré (le cas de la recette).
  localSql(local.container, `update identity.profiles set admin_rank = null where admin_rank = 'chief';
    update identity.profiles set admin_rank = 'chief' where id = '${chief.id}';`);
  await put('/admin/signup-settings', admin.token, { immediateAccess: true }, 403);
  await put('/admin/signup-settings', admin.token, { phoneRequired: false }, 403);
  await put('/admin/signup-settings', chief.token, { phoneRequired: true }, 409);
  const immediateOn = await put('/admin/signup-settings', chief.token, { immediateAccess: true });
  assert.deepEqual([immediateOn.immediateAccess, immediateOn.phoneRequired, immediateOn.phoneAvailable, immediateOn.learner],
    [true, false, false, true], 'Accès immédiat rétabli, téléphone non exigé, SMS non configurés');
  assert.deepEqual(await api('/public/signup-settings'), { learner: true, teacher: true, immediateAccess: true });
  // EVO-149 : inscription sans langue (choisie une seule fois, à l'accueil de l'élève).
  const immediateRequest = request('immediat', { languageId: undefined });
  await signup(immediateRequest);
  const immediateToken = await followInvitation(immediateRequest.email);
  const immediateMe = await api('/me', immediateToken);
  assert.equal(immediateMe.access.state, 'open', 'Accès immédiat : le compte s’ouvre dès l’adresse vérifiée');
  assert.deepEqual([immediateMe.pendingValidation?.source, Boolean(immediateMe.pendingValidation?.submittedAt)], ['email', true],
    'Compte ouvert, encore à valider par l’équipe (bandeau)');
  const openedRequest = await signupOf(immediateRequest.email);
  assert.deepEqual([openedRequest.status, openedRequest.accessOpened, openedRequest.source], ['awaiting_approval', true, 'email'],
    'La demande d’un compte déjà ouvert reste à examiner');
  assert.equal(localQuery(local.container, `select data->>'immediate' from identity.outbox_events where type = 'identity.account_activated'
    and subject_id = '${immediateMe.id}' order by sequence desc limit 1;`), 'true', 'account_activated porte immediate: true');
  const confirmedRequest = await post(`/admin/signups/${openedRequest.id}/approve`, admin.token, {});
  assert.equal(confirmedRequest.user.status, 'active');
  assert.equal((await api(`/admin/signups/${openedRequest.id}`, admin.token)).status, 'approved', 'Validation : examen clos');
  assert.equal((await api('/me', immediateToken)).pendingValidation, undefined, 'Compte validé : plus de bandeau');
  await runJob('notifications');
  assert.ok((await api('/notifications?limit=50', immediateToken)).items.some((item) => item.kind === 'account_approved'),
    'Avis « Votre compte est validé » (identity.signup_approved)');

  // EVO-094 : formulaire rempli de nouveau pour une demande pas encore confirmée : rien avant 5 minutes, puis le lien repart.
  const unconfirmed = request('non-confirmee');
  await signup(unconfirmed);
  let unconfirmedMails = 0;
  for (let attempt = 0; attempt < 20 && !unconfirmedMails; attempt++) {
    unconfirmedMails = (await inbox(unconfirmed.email)).length;
    if (!unconfirmedMails) await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.equal(unconfirmedMails, 1, 'Premier lien d’activation reçu');
  await signup(unconfirmed);
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  assert.equal((await inbox(unconfirmed.email)).length, 1, 'Moins de 5 minutes : aucun nouvel envoi');
  localSql(local.container, `update identity.invitations set last_sent_at = now() - interval '6 minutes' where email = '${unconfirmed.email}';`);
  await signup(unconfirmed);
  for (let attempt = 0; attempt < 20 && unconfirmedMails < 2; attempt++) {
    unconfirmedMails = (await inbox(unconfirmed.email)).length;
    if (unconfirmedMails < 2) await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.equal(unconfirmedMails, 2, 'Lien renvoyé à la demande du formulaire');
  assert.equal(localQuery(local.container, `select count(*) || '/' || max(send_count) from identity.signup_requests r
    join identity.invitations i on i.signup_request_id = r.id where r.email = '${unconfirmed.email}';`), '1/2',
    'Une seule demande, lien envoyé deux fois');

  // EVO-097 : session reconnue sans compte LinguaKlar (comme une première connexion avec Google) : 403 SIGNUP_REQUIRED,
  // puis inscription terminée sans adresse ni anti-robot ; avec l'accès immédiat, le compte s'ouvre aussitôt.
  const sessionEmail = `v3-session-${suffix}@example.org`;
  await auth('/admin/users', { method: 'POST', headers: { apikey: local.secret,
    ...(!local.secret.startsWith('sb_secret_') ? { Authorization: `Bearer ${local.secret}` } : {}) },
    body: { email: sessionEmail, password, email_confirm: true } });
  const sessionToken = await login(sessionEmail);
  assert.equal((await api('/me', sessionToken, { status: 403 })).code, 'SIGNUP_REQUIRED', 'Session sans compte : inscription à terminer');
  assert.equal((await api('/learners', sessionToken, { status: 403 })).code, 'SIGNUP_REQUIRED', 'Aucune autre route sans compte');
  const completion = { role: 'learner', displayName: 'Session Google', languageId: 'de', termsVersion: '2026-12-26',
    privacyVersion: '2026-12-26', adult: true };
  // Professeur avec un lien professionnel (échec en base corrigé le 16/12/2026) : une autre session sans compte.
  const teacherSessionEmail = `v3-session-prof-${suffix}@example.org`;
  await auth('/admin/users', { method: 'POST', headers: { apikey: local.secret,
    ...(!local.secret.startsWith('sb_secret_') ? { Authorization: `Bearer ${local.secret}` } : {}) },
    body: { email: teacherSessionEmail, password, email_confirm: true } });
  const teacherSession = await login(teacherSessionEmail);
  await post('/signup/completion', teacherSession, { role: 'teacher', displayName: 'Session Google professeur', languages: ['de'],
    motivation: 'Professeur d’allemand depuis huit ans, en lycée et auprès d’adultes.', link: 'https://www.example.org/prof',
    termsVersion: '2026-12-26', privacyVersion: '2026-12-26', adult: true }, 204);
  assert.deepEqual([(await api('/me', teacherSession)).role, (await signupOf(teacherSessionEmail)).source], ['teacher', 'google'],
    'Professeur inscrit avec Google, lien compris');
  await post('/signup/completion', sessionToken, { ...completion, email: 'autre@example.org' }, 400);
  await post('/signup/completion', sessionToken, { ...completion, captchaToken: 'XXXX.DUMMY.TOKEN.XXXX' }, 400);
  await post('/signup/completion', sessionToken, { ...completion, adult: false }, 400);
  await post('/signup/completion', sessionToken, completion, 204);
  const sessionMe = await api('/me', sessionToken);
  assert.deepEqual([sessionMe.role, sessionMe.access.state, sessionMe.termsPending, sessionMe.email],
    ['learner', 'open', false, sessionEmail], 'Compte ouvert, textes acceptés, adresse de la session');
  const sessionRequest = await signupOf(sessionEmail);
  assert.deepEqual([sessionRequest.source, sessionRequest.accessOpened, sessionRequest.emailVerified], ['google', true, true]);
  await post('/signup/completion', sessionToken, completion, 409);

  // Validation d'abord pour l'étape navigateur (page « Votre demande est entre les mains de l'équipe »).
  await put('/admin/signup-settings', chief.token, { immediateAccess: false });
  localSql(local.container, `update identity.profiles set admin_rank = null where id = '${chief.id}';`);
  console.log('Recette réussie · accès immédiat (droit délégable, compte ouvert, demande à examiner), lien renvoyé à une demande '
    + 'non confirmée, inscription terminée par une session sans compte (SIGNUP_REQUIRED, puis compte ouvert).');

  v3.pendingSignup = request('navigateur');
  console.log('Recette de l’inscription réussie · demande publique (202) et invitation, attente avec routes refusées, adresse déjà '
    + 'utilisée sans lien, anti-robot et corps refusés, validation (account_activated source signup), refus et retrait effaçant le compte.');
}

// Écoles (EVO-098) : création, demandes et code, référents, accès des professeurs de l'école, couleur, départ, administration.
{
  localSql(local.container, `update identity.profiles set admin_rank = null where admin_rank = 'chief';
    update identity.profiles set admin_rank = 'chief' where id = '${chief.id}';`);
  const head = await createAccount('ecole-principal', 'teacher', null);
  const colleague = await createAccount('ecole-prof', 'teacher', null);
  const coded = await createAccount('ecole-code', 'learner', null);
  const asking = await createAccount('ecole-demande', 'learner', null);
  const personal = await createAccount('ecole-perso', 'learner', head.id);
  const outside = await createAccount('ecole-externe', 'learner', otherTeacher.id);
  const name = `École de recette ${suffix}`;
  const search = `?q=${encodeURIComponent(suffix)}`;

  // Création : le professeur devient principal ; nom unique sans tenir compte de la casse ; réservée aux professeurs.
  const created = await post('/schools', head.token, { name, description: 'École de la recette.' }, 201);
  assert.deepEqual([created.me.role, created.status, created.color, created.logoUrl], ['principal', 'active', 'sapin', null]);
  assert.match(created.inviteCode, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/);
  assert.equal((await post('/schools', colleague.token, { name: name.toUpperCase() }, 409)).message, 'Ce nom d’école est déjà pris.');
  await post('/schools', coded.token, { name: 'École d’un élève' }, 403);
  assert.ok((await api(`/schools/search${search}`, coded.token)).some((item) => item.id === created.id), 'Recherche avec session');
  assert.ok((await api(`/public/schools${search}`)).some((item) => item.id === created.id), 'Recherche à l’inscription');
  assert.deepEqual(await api(`/public/schools/code/${created.inviteCode.toLowerCase()}`), { id: created.id, name });
  await api('/public/schools?q=a', null, { status: 400 });

  // Un deuxième professeur demande ; seul le principal répond aux demandes des professeurs.
  const requested = await post(`/schools/${created.id}/requests`, colleague.token, { message: 'Je souhaite enseigner ici.' }, 201);
  assert.equal(requested.me.status, 'pending');
  assert.deepEqual((await api('/me', colleague.token)).school,
    { id: created.id, name, role: 'teacher', status: 'pending', color: 'sapin', logoUrl: null });
  await post(`/schools/${created.id}/requests/${colleague.id}/accept`, colleague.token, {}, 403);
  assert.equal((await post(`/schools/${created.id}/requests/${colleague.id}/accept`, head.token, {})).teachers.length, 2);

  // Élève entré par le code : le principal devient son référent ; code inconnu : 404.
  await post('/schools/join', asking.token, { code: 'ZZZZZZZZ' }, 404);
  assert.equal((await post('/schools/join', coded.token, { code: created.inviteCode })).me.role, 'learner');
  assert.equal((await api('/me', coded.token)).teacherId, head.id, 'Référent : le principal');

  // Élève qui demande, accepté par un professeur qui n'est pas le principal : il devient son référent.
  await post(`/schools/${created.id}/requests`, asking.token, { message: 'Bonjour !' }, 201);
  const accepted = await post(`/schools/${created.id}/requests/${asking.id}/accept`, colleague.token, { message: 'Bienvenue !' });
  assert.ok(accepted.learners.some((item) => item.id === asking.id && item.referentId === colleague.id));
  assert.equal((await api('/me', asking.token)).teacherId, colleague.id);

  // Accès élargi : un professeur de l'école lit l'élève dont il n'est pas le référent ; l'élève du principal est entré dans
  // l'école avec lui à sa création (EVO-103) : il est lui aussi un élève de l'école.
  const read = await api(`/learners/${coded.id}`, colleague.token);
  assert.deepEqual([read.teacherId, read.schoolId], [head.id, created.id], 'teacherId reste le référent');
  const colleagueLearners = await api('/learners', colleague.token);
  assert.ok(colleagueLearners.some((item) => item.id === coded.id && item.schoolId === created.id));
  assert.ok(colleagueLearners.some((item) => item.id === personal.id && item.schoolId === created.id),
    'Élève du principal entré dans l’école avec lui (EVO-103)');
  assert.equal((await api(`/learners/${personal.id}`, colleague.token)).schoolId, created.id);
  await api(`/learners/${coded.id}`, otherTeacher.token, { status: 403 });

  // Référent hors de l'école : 409, par une demande comme par le code.
  assert.equal((await post(`/schools/${created.id}/requests`, outside.token, {}, 409)).message,
    'Mettez d’abord fin à l’accompagnement de votre professeur (Mon contrat) pour rejoindre une école.');
  await post('/schools/join', outside.token, { code: created.inviteCode }, 409);

  // Principal : référent changé, réglages, couleur (vue par un membre dans GET /me), code renouvelé.
  const moved = await put(`/schools/${created.id}/learners/${coded.id}/referent`, head.token, { teacherId: colleague.id });
  assert.ok(moved.learners.some((item) => item.id === coded.id && item.referentId === colleague.id));
  await put(`/schools/${created.id}/learners/${coded.id}/referent`, colleague.token, { teacherId: head.id }, 403);
  const tuned = await put(`/schools/${created.id}/settings`, head.token, { learnerApproval: 'principal', rankingEnabled: false });
  assert.deepEqual([tuned.settings.learnerApproval, tuned.settings.rankingEnabled, tuned.settings.wallEnabled],
    ['principal', false, true]);
  assert.equal((await put(`/schools/${created.id}`, head.token, { color: 'vert' }, 400)).message, 'Couleur inconnue.');
  assert.equal((await put(`/schools/${created.id}`, head.token, { color: 'marine' })).color, 'marine');
  assert.equal((await api('/me', coded.token)).school.color, 'marine', 'Couleur de l’école dans le profil d’un membre');
  // Logo : image déposée par la route de la photo de profil, posée par le principal (Médias la rattache à l'école), lue
  // par un membre ; un professeur de l'école ne la change pas.
  const logoSlot = await post('/media/profile-photo', head.token, { mimeType: 'image/jpeg', size: photo.length }, 201);
  assert.ok((await sendFile(logoSlot, photo, 'image/jpeg', head.token)).ok, 'Dépôt du logo');
  await post(`/media/profile-photo/${logoSlot.id}/finalize`, head.token, {});
  await put(`/schools/${created.id}/logo`, colleague.token, { photoId: logoSlot.id }, 403);
  const withLogo = await put(`/schools/${created.id}/logo`, head.token, { photoId: logoSlot.id });
  assert.ok(/^https?:\/\//.test(withLogo.logoUrl ?? ''), 'Logo de l’école posé');
  assert.equal((await api('/me', coded.token)).school.logoUrl, withLogo.logoUrl, 'Logo vu par un membre');
  const renewed = await post(`/schools/${created.id}/code`, head.token, {});
  assert.notEqual(renewed.inviteCode, created.inviteCode);
  await api(`/public/schools/code/${created.inviteCode}`, null, { status: 404 });

  // Départ : le principal ne part pas tant qu'un professeur peut reprendre son rôle ; le professeur qui part laisse
  // ses élèves de l'école au principal.
  assert.equal((await post(`/schools/${created.id}/leave`, head.token, {}, 409)).message,
    'Transmettez d’abord votre rôle de principal à un professeur de l’école.');
  assert.deepEqual(await post(`/schools/${created.id}/leave`, colleague.token, {}), { left: true, schoolDeleted: false });
  assert.equal((await api('/me', coded.token)).teacherId, head.id, 'Référent repris par le principal');
  assert.equal((await api('/me', asking.token)).teacherId, head.id, 'Référent repris par le principal');
  assert.equal((await api('/me', colleague.token)).school, null);

  // Administration : toute l'administration lit ; sans « schools.manage », 403 ; le chef suspend puis réactive, puis
  // supprime l'école (membres détachés, élèves gardant leur référent).
  assert.ok((await api(`/admin/schools${search}`, admin.token)).some((item) => item.id === created.id));
  assert.equal((await api(`/admin/schools/${created.id}`, admin.token)).learners.length, 3, 'Élèves : code, demande, principal');
  assert.equal((await post(`/admin/schools/${created.id}/suspend`, admin.token, { reason: 'Recette.' }, 403)).message,
    'Vous n’avez pas le droit de gérer les écoles.');
  await post(`/admin/schools/${created.id}/suspend`, chief.token, {}, 400);
  assert.equal((await post(`/admin/schools/${created.id}/suspend`, chief.token, { reason: 'Recette : suspension.' })).status,
    'suspended');
  assert.equal((await api('/schools/mine', coded.token, { status: 409 })).message, 'Cette école est suspendue.');
  assert.ok(!(await api(`/public/schools${search}`)).some((item) => item.id === created.id), 'École suspendue absente');
  assert.equal((await post(`/admin/schools/${created.id}/reactivate`, chief.token, {})).status, 'active');
  assert.equal((await put(`/admin/schools/${created.id}/logo`, chief.token, { photoId: null })).logoUrl ?? null, null,
    'Logo retiré par l’administration');
  const deleted = await post(`/admin/schools/${created.id}/deletion`, chief.token, { reason: 'Fin de la recette.' });
  assert.deepEqual([deleted.status, deleted.teachers.length, deleted.learners.length], ['deleted', 0, 0]);
  const afterDeletion = await api('/me', coded.token);
  assert.deepEqual([afterDeletion.school, afterDeletion.teacherId], [null, head.id], 'Élève détaché, référent gardé');
  assert.ok(Number(localQuery(local.container, `select count(*) from identity.outbox_events where subject_kind = 'school'
    and subject_id = '${created.id}' and actor_id is not null and data ? 'by';`)) >= 10, 'Événements des écoles avec leur auteur');
  localSql(local.container, `update identity.profiles set admin_rank = null where id = '${chief.id}';`);
  console.log('Recette des écoles réussie · création et nom unique, recherche et code sans session, demandes (principal, '
    + 'professeur de l’école), entrée par le code, référents, accès élargi (élève du principal entré avec lui), référent hors école '
    + 'refusé, réglages et couleur, départ, droit schools.manage, suspension, réactivation et suppression.');
}

// Examens de passage (EVO-017) : banque d'essai (trois mini-variantes A1), tirage, épreuves chronométrées, décision par épreuve.
{
  const { ESSAI_DIRS, loadLevel: loadBank } = await import('../content/content-lib.mjs');
  const essaiExam = loadBank('a1', ESSAI_DIRS.examens);
  const { learner, path: examPath } = v3;
  const views = async () => [await api('/tracks', teacher.token), await api('/languages', learner.token), await api('/public/languages'),
    (await api('/learning/library', learner.token)).levels, (await api('/learning/practice?level=A1', p2Learner.token)).levels];

  // 12. Import et publication : cours, bibliothèque et espace exercices inchangés ; parties illisibles ailleurs ; refus sans cours.
  const viewsBefore = await views();
  const [examImport] = await importContent({ api: gateway + '/api/v1', token: staffToken, publishable: local.publishable, publish: true,
    statePath: importState, log: () => {}, bank: 'examens', base: ESSAI_DIRS.examens });
  assert.deepEqual([examImport.levelId, examImport.kind, examImport.published], ['a1', 'exam', true], 'Banque d’examens A1 publiée');
  assert.deepEqual(await views(), viewsBefore, 'Une banque d’examens n’est vue ni comme un cours ni comme un entraînement');
  const somePart = essaiExam.variants[0].parts[0];
  await api(`/learning/library/${examImport.versionId}/activities/${somePart.id}`, learner.token, { status: 404 });
  await api(`/lessons/${somePart.id}`, learner.token, { status: 404 });
  const demo = (await api('/catalogue/levels', staffToken)).find((level) => level.id === demoLevel);
  if (demo && !demo.versions.some((version) => version.kind === 'course' && version.status === 'published')) {
    const draft = demo.versions.find((version) => version.kind === 'exam' && version.status === 'draft')
      ?? await post(`/catalogue/levels/${demoLevel}/versions`, staffToken, { kind: 'exam' }, 201);
    await post(`/catalogue/versions/${draft.id}/publish`, staffToken, {}, 409);
  }

  // 13. Ouverture : variante tirée, épreuves verrouillées sauf Lesen, aucun corrigé ; Hören avant son début (409) ;
  // échéance dépassée (409, fermeture) ; remise ; correction des productions ; décision par épreuve.
  const enrollmentId = examPath.steps[0].enrollmentId;
  let attempt = await post('/assessments/exams', learner.token, { enrollmentId, kind: 'final' }, 201);
  assert.equal(attempt.rule, 'passage');
  assert.match(attempt.variantLabel, /^Sujet [A-C]$/);
  assert.deepEqual(attempt.sections.map((item) => [item.section, item.status]),
    [['lesen', 'ready'], ['hoeren', 'locked'], ['schreiben', 'locked'], ['sprechen', 'locked']]);
  assert.deepEqual(leaks(attempt.definition), [], 'Aucun corrigé dans la tentative');
  const firstLabel = attempt.variantLabel;
  const variant = essaiExam.variants.find((item) => item.number === firstLabel.charCodeAt(firstLabel.length - 1) - 64);
  const partsOf = (section) => variant.parts.filter((part) => part.section === section);
  const closedAnswers = (section) => Object.fromEntries(partsOf(section).filter((part) => part.mode === 'closed')
    .map((part) => [part.id, keyOf(part.questions)]));
  const sectionCall = (section, action, status = 200, headers = {}) => api(`/assessments/exams/${attempt.id}/sections/${section}/${action}`,
    learner.token, { method: 'POST', body: {}, status, headers });
  const answer = (body, status = 200) => put(`/assessments/exams/${attempt.id}/answers`, learner.token, body, status);
  await answer({ answers: closedAnswers('hoeren') }, 409);
  await sectionCall('hoeren', 'start', 409);
  attempt = await sectionCall('lesen', 'start');
  assert.equal(attempt.sections[0].status, 'running');
  assert.ok(attempt.sections[0].deadline, 'Échéance fixée par le serveur');
  assert.ok(attempt.definition.parts.length && attempt.definition.parts.every((part) => part.section === 'lesen'),
    'Seules les parties de l’épreuve en cours sont servies');
  assert.deepEqual(leaks(attempt.definition), [], 'Parties servies sans corrigé');
  // Pendant l'examen : question sur le cours refusée (409), signalement permis et servi à l'administration seule.
  await post('/questions', learner.token, { trackVersionId: trackA1.versionId, activityId: partsOf('lesen')[0].id, context: 'exam',
    sessionId: null, anchor: { kind: 'activity', ref: null, index: null, excerpt: null }, text: 'Je ne comprends pas.', clientId: randomUUID() }, 409);
  const examReport = await post('/reports', learner.token, { category: 'content', technical: v3Technical, clientId: randomUUID(),
    text: 'Le texte de cette partie est coupé.', target: { kind: 'activity', activityId: partsOf('lesen')[0].id, context: 'exam' } }, 201);
  assert.ok((await api('/reports?scope=queue', admin.token)).reports.some((item) => item.id === examReport.id));
  assert.ok(!(await api('/reports?scope=queue', staffToken)).reports.some((item) => item.id === examReport.id),
    'Un signalement d’examen n’est jamais servi à la permission Catalogue');
  await answer({ answers: closedAnswers('lesen') });
  const lesenKey = randomUUID();
  attempt = await sectionCall('lesen', 'submit', 200, { 'Idempotency-Key': lesenKey });
  assert.deepEqual(attempt.sections.slice(0, 2).map((item) => item.status), ['done', 'ready']);
  assert.equal((await sectionCall('lesen', 'submit', 200, { 'Idempotency-Key': lesenKey })).sections[0].submittedAt,
    attempt.sections[0].submittedAt, 'Remise d’épreuve rejouée sans effet');
  // Une partie renvoyée inchangée est acceptée (l'interface enregistre tout l'état) : seule une réponse modifiée est refusée.
  await answer({ answers: { [Object.keys(closedAnswers('lesen'))[0]]: {} } }, 409);
  attempt = await sectionCall('hoeren', 'start');
  const elapsed = new Date(Date.now() - 5 * 60_000).toISOString();
  localSql(local.container, `update assessment.exam_attempts set sections = (select jsonb_agg(case when item->>'section' = 'hoeren'
    then item || jsonb_build_object('deadline', '${elapsed}') else item end order by position)
    from jsonb_array_elements(sections) with ordinality as entry(item, position)) where id = '${attempt.id}';`);
  assert.match((await answer({ answers: closedAnswers('hoeren') }, 409)).message ?? '', /temps/i, 'Échéance dépassée : réponse refusée');
  attempt = await api(`/assessments/exams/${attempt.id}`, learner.token);
  assert.equal(attempt.sections[1].status, 'done', 'L’épreuve échue se ferme à la lecture suivante');
  attempt = await sectionCall('schreiben', 'start');
  const written = partsOf('schreiben').filter((part) => part.mode === 'written');
  await answer({ answers: closedAnswers('schreiben'), texts: Object.fromEntries(written.map((part) => [part.id,
    'Liebe Anna, am Samstag habe ich Zeit. Wir treffen uns um zehn Uhr am Bahnhof. Bis bald, Lea.'])) });
  attempt = await sectionCall('schreiben', 'submit', 200, { 'Idempotency-Key': randomUUID() });
  attempt = await sectionCall('sprechen', 'start');
  for (const part of partsOf('sprechen').filter((item) => item.mode === 'oral')) {
    const reservation = await post(`/assessments/exams/${attempt.id}/recordings`, learner.token, { partId: part.id, mimeType: 'audio/webm', size: webm.length });
    assert.ok((await sendFile(reservation, webm, 'audio/webm', learner.token)).ok);
    await post(`/assessments/exams/${attempt.id}/recordings/${reservation.id}/finalize`, learner.token);
  }
  attempt = await sectionCall('sprechen', 'submit', 200, { 'Idempotency-Key': randomUUID() });
  assert.equal(attempt.status, 'submitted', 'La fermeture de Sprechen remet la tentative');
  // EVO-109 : expression écrite et orale corrigées par un correcteur indépendant (chef administrateur, droit
  // certificates.grade) ; le référent lit la copie sans pouvoir la corriger, elle n'attend pas dans sa file.
  assert.ok(!(await api('/assessments/grading', teacher.token)).some((item) => item.id === attempt.id),
    'La copie d’examen de passage n’attend pas le référent');
  assert.equal((await api(`/assessments/exams/${attempt.id}`, teacher.token)).canGrade, false, 'Le référent lit la copie sans la corriger');
  localSql(local.container, `update identity.profiles set admin_rank = null where admin_rank = 'chief';
    update identity.profiles set admin_rank = 'chief' where id = '${chief.id}';`);
  const queued = (await api('/assessments/grading', chief.token)).find((item) => item.id === attempt.id);
  assert.deepEqual([queued?.variantLabel, queued?.certification], [firstLabel, true], 'La file du correcteur indépendant montre le sujet');
  const productions = variant.parts.filter((part) => part.mode !== 'closed');
  const examMarks = {
    parts: Object.fromEntries(productions.map((part) => [part.id, { points: Object.fromEntries(part.criteria.map((criterion) =>
      [criterion.id, criterion.maxPoints])) }])), feedback: 'Reprenez les écoutes du niveau avant un nouvel essai.' };
  await post(`/assessments/exams/${attempt.id}/grading`, teacher.token, examMarks, 403);
  const graded = await post(`/assessments/exams/${attempt.id}/grading`, chief.token, examMarks);
  localSql(local.container, `update identity.profiles set admin_rank = null where id = '${chief.id}';`);
  assert.equal(graded.certificateCode ?? null, null, 'Examen à consolider : aucun certificat');
  const scores = Object.fromEntries(graded.result.sectionScores.map((item) => [item.section, item]));
  assert.deepEqual([scores.lesen.passed, scores.lesen.percent, scores.hoeren.passed, scores.schreiben.passed, scores.sprechen.passed],
    [true, 100, false, true, true], 'Décision par épreuve : Hören sous le seuil');
  assert.deepEqual([graded.status, graded.result.decision], ['graded', 'to_consolidate']);
  assert.ok(graded.retakeAfter, 'Nouvel essai daté');
  const resultView = await api(`/assessments/exams/${attempt.id}`, learner.token);
  assert.deepEqual([leaks(resultView.definition), resultView.result.sectionScores.length], [[], 4], 'Résultat par épreuve, sans corrigé');

  // 14. Échec : niveau suivant fermé ; nouvel essai avant 7 jours (409), après : autre variante ; passage forcé ; repli.
  assert.equal((await api('/learning/path', learner.token)).steps[1].status, 'planned', 'Le niveau suivant attend la réussite');
  await post('/assessments/exams', learner.token, { enrollmentId, kind: 'final' }, 409);
  localSql(local.container, `update assessment.exam_attempts set retake_after = now() - interval '1 minute' where id = '${attempt.id}';`);
  const retake = await post('/assessments/exams', learner.token, { enrollmentId, kind: 'final' }, 201);
  assert.notEqual(retake.variantLabel, firstLabel, 'Le nouvel essai tire une variante pas encore passée');
  await post(`/assessments/exams/${retake.id}/sections/lesen/reopen`, learner.token, { extraMinutes: 5, reason: 'Coupure.' }, 403);
  await post(`/learning/paths/${examPath.id}/advance`, learner.token, {}, 409);
  const forced = await post(`/learning/paths/${examPath.id}/advance`, teacher.token, {});
  assert.deepEqual(forced.steps.map((step) => step.status), ['completed', 'active'], 'Passage forcé par le professeur');
  const fallback = await api(`/assessments/exams?enrollmentId=${a2Course.id}`, admin.token);
  assert.ok(fallback.length && fallback.every((item) => (item.rule ?? 'course') === 'course'), 'Niveau sans banque : règle du cours');
  // Trois variantes passées (règle Q10) : couvert par les tests d'Évaluations (tirage sur les tentatives commencées).
  v3.examEnrollmentId = enrollmentId;
  console.log('Recette des examens de passage réussie · banque A1 importée sans toucher aux cours ni à l’entraînement, parties '
    + 'illisibles ailleurs, publication refusée sans cours, variante tirée, épreuves verrouillées puis chronométrées, échéance '
    + 'côté serveur, question refusée et signalement permis pendant l’examen, décision par épreuve, nouvel essai sur une autre '
    + 'variante après 7 jours, passage forcé, repli sur la règle du cours.');
}

// Équivalences avec les certificats (EVO-019) : données initiales A1 à B2, modification par l'éditeur, contrôles, droits.
{
  const levelsOf = async (token) => (await api('/languages', token)).find((language) => language.id === 'de').levels;
  const publicLevels = async () => (await api('/public/languages')).find((language) => language.id === 'de').levels;
  // 15. Listes non vides de A1 à B2 ; TestDaF au B2 seulement, en « range » ; aucun autre niveau ne porte de liste inventée.
  for (const levels of [await levelsOf(p2Learner.token), await publicLevels()]) {
    for (const level of levels) {
      assert.ok(Array.isArray(level.certificates), `Équivalences servies avec le niveau ${level.code}`);
      if (['A1', 'A2', 'B1', 'B2'].includes(level.code)) assert.ok(level.certificates.length >= 3, `Équivalences du ${level.code}`);
      else assert.deepEqual(level.certificates, [], `Aucune équivalence inventée pour ${level.code}`);
      const testDaF = level.certificates.find((item) => item.name.startsWith('TestDaF'));
      assert.equal(Boolean(testDaF), level.code === 'B2', `TestDaF seulement au B2 (${level.code})`);
      if (testDaF) assert.equal(testDaF.coverage, 'range');
    }
  }
  // 16. L'éditeur modifie la liste du B1 ; un PUT sans certificates la garde ; contrôles (400) ; droits (403) ; remise en état.
  const editable = (await api('/catalogue/levels', staffToken)).find((level) => level.id === 'b1');
  const settings = { title: editable.title, description: editable.description ?? '', position: editable.position,
    prerequisiteLevelId: editable.prerequisiteLevelId ?? null };
  const original = editable.certificates;
  const edited = [...original, { name: 'Zertifikat Deutsch (recette)', issuer: 'Organisme de recette', coverage: 'level', note: 'Entrée de recette.' }];
  await put('/catalogue/levels/b1', staffToken, { ...settings, certificates: edited });
  assert.deepEqual((await levelsOf(p2Learner.token)).find((level) => level.code === 'B1').certificates, edited, 'Visible dans GET /languages');
  await put('/catalogue/levels/b1', staffToken, settings);
  assert.deepEqual((await api('/catalogue/levels', staffToken)).find((level) => level.id === 'b1').certificates, edited,
    'Un PUT sans certificates garde la liste (import, déplacement d’un niveau)');
  const entry = { name: 'Examen de recette', issuer: 'Organisme', coverage: 'level', note: '' };
  for (const certificates of [[{ ...entry, name: '' }], [entry, { ...entry, name: 'EXAMEN DE RECETTE' }],
    Array.from({ length: 13 }, (_, index) => ({ ...entry, name: `Examen ${index + 1}` })), [{ ...entry, coverage: 'partial' }],
    [{ ...entry, url: 'https://exemple.org' }]]) {
    await put('/catalogue/levels/b1', staffToken, { ...settings, certificates }, 400);
  }
  await put('/catalogue/levels/b1', p2Learner.token, { ...settings, certificates: [] }, 403);
  await put('/catalogue/levels/b1', teacher.token, { ...settings, certificates: [] }, 403);
  await put('/catalogue/levels/b1', staffToken, { ...settings, certificates: original });
  assert.deepEqual((await api('/catalogue/levels', staffToken)).find((level) => level.id === 'b1').certificates, original, 'Liste d’origine remise');
  console.log('Recette des équivalences réussie · listes A1 à B2 servies avec les niveaux (élève et vitrine), TestDaF au B2 en « range », '
    + 'aucune liste inventée, modification par l’éditeur gardée par un PUT sans liste, entrées invalides et comptes sans droit refusés.');
}

// Suppression d'un compte (EVO-049) : demande, état restreint, annulation, exécution, effacements, professeur, export.
{
  const learner = p2Auto;
  const productions = () => Number(localQuery(local.container, `select count(*) from storage.objects
    where bucket_id = 'linguacap-productions' and name like '${learner.id}/%';`));
  const kpis = async () => {
    await runJob();
    consentAll();
    const dashboard = await api('/tracking/kpis', admin.token);
    return JSON.stringify([dashboard.activation, dashboard.goalsValidated, dashboard.goalsAwaitingGrading]);
  };
  // Données de l'élève : messages, question (P2), carnet, photo de profil, signalement.
  await post('/learning/words', learner.token, { word: 'Bahnhof', note: 'la gare', sourceKind: 'manual', sourceId: null }, 201);
  const slot = await post('/media/profile-photo', learner.token, { mimeType: 'image/jpeg', size: photo.length }, 201);
  assert.ok((await sendFile(slot, photo, 'image/jpeg', learner.token)).ok);
  await post(`/media/profile-photo/${slot.id}/finalize`, learner.token, {});
  await put('/me/profile', learner.token, { photoId: slot.id });
  const sentByLearner = await post(`/messages/threads/${learner.id}/reviewer`, learner.token,
    { text: 'Message de l’élève avant sa suppression.', clientId: randomUUID() }, 201);

  // 10. Demande (adresse confirmée) : état restreint ; export ; annulation ; demande « immédiatement » par l'administration.
  assert.deepEqual(await api('/me/deletion', learner.token), { deletion: null });
  await post('/me/deletion', learner.token, { confirmEmail: `autre-${suffix}@example.org` }, 400);
  const scheduled = (await post('/me/deletion', learner.token, { confirmEmail: learner.email }, 201)).deletion;
  assert.deepEqual([scheduled.status, scheduled.requestedBy, scheduled.cancellable], ['scheduled', 'self', true]);
  assert.ok(new Date(scheduled.scheduledFor) - Date.now() > 13 * 86_400_000, 'Suppression programmée à 14 jours');
  assert.equal((await api('/me', learner.token)).access.state, 'deletion_scheduled');
  await assertRestricted(learner.token, 'deletion_scheduled');
  const download = await fetch(gateway + '/api/v1/me/export', { headers: { Authorization: `Bearer ${learner.token}` },
    signal: AbortSignal.timeout(20_000) });
  assert.equal(download.status, 200, 'Export permis en état restreint');
  assert.match(download.headers.get('content-disposition') ?? '', /^attachment; filename="linguaklar-mes-donnees-\d{4}-\d{2}-\d{2}\.json"$/);
  const personalData = await download.json();
  const personalText = JSON.stringify(personalData);
  assert.equal(personalData.userId, learner.id);
  assert.ok(personalText.includes(sentByLearner.text), 'L’export contient les messages de l’élève');
  assert.ok(!personalText.includes('/storage/v1/object/'), 'L’export liste les fichiers sans les joindre ni les signer');
  assert.deepEqual(await post('/me/deletion/cancel', learner.token, {}), { deletion: null });
  assert.equal((await api('/me', learner.token)).access.state, 'open', 'Annulation : le compte rouvre');
  const kpisBefore = await kpis();
  const productionsBefore = productions();
  await post(`/admin/users/${learner.id}/deletion`, teacher.token, { when: 'now', reason: 'Refus.' }, 403);
  const byAdmin = await post(`/admin/users/${learner.id}/deletion`, admin.token, { when: 'now', reason: 'Demande écrite reçue (recette).' }, 201);
  assert.deepEqual([byAdmin.requestedBy, typeof byAdmin.requestedByName], ['admin', 'string']);
  await runDaily();
  const done = (await api('/admin/deletions?status=done', admin.token)).deletions.find((item) => item.userId === learner.id);
  assert.ok(done?.completedAt, `Suppression exécutée (${done?.status ?? 'absente'}${done?.lastError ? ` : ${done.lastError}` : ''})`);
  assert.ok((await api('/admin/users?status=erased', admin.token)).some((user) => user.id === learner.id && user.status === 'erased'),
    'Pierre tombale listée sur filtre explicite');
  assert.equal(localQuery(local.container, `select count(*) from auth.users where id = '${learner.id}';`), '0', 'Utilisateur Supabase supprimé');
  assert.equal(productions(), 0, `Aucun objet sous ${learner.id}/ dans linguacap-productions (${productionsBefore} avant)`);
  for (const [table, column] of [['media.profile_photos', 'owner_id'], ['tracking.encouragements', 'learner_id'],
    ['learning.learner_words', 'learner_id']]) {
    assert.equal(localQuery(local.container, `select count(*) from ${table} where ${column} = '${learner.id}';`), '0', `${table} effacée`);
  }
  assert.equal(localQuery(local.container, `select count(*) from assessment.exam_attempts where learner_id = '${learner.id}'
    and (answers::text <> '{}' or texts::text <> '{}');`), '0', 'Tentatives gardées sans réponses ni textes');
  assert.equal(await kpis(), kpisBefore, 'Indicateurs inchangés en nombre');
  await v3LoginFails(learner.email);
  await runDaily();
  assert.equal((await api('/admin/deletions?status=done', admin.token)).deletions.filter((item) => item.userId === learner.id).length, 1,
    'Exécution rejouée sans erreur ni doublon');

  // 11. Professeur avec élèves : demande puis attente ; réaffectation ; exécution ; messages gardés. Dernier administrateur.
  const leaving = await createStaff('v3-prof-depart', 'teacher');
  const pupil = await createAccount('v3-eleve-depart', 'learner', null);
  localSql(local.container, `update identity.profiles set language_id = 'de' where id = '${pupil.id}';`);
  await put(`/admin/users/${pupil.id}/teacher`, admin.token, { teacherId: leaving.id });
  const farewell = await post(`/messages/threads/${pupil.id}/teacher`, leaving.token, { text: 'Bon courage pour la suite !', clientId: randomUUID() }, 201);
  await post('/me/deletion', leaving.token, { confirmEmail: leaving.email }, 201);
  localSql(local.container, `update identity.account_deletions set scheduled_for = now() - interval '1 minute'
    where user_id = '${leaving.id}' and status = 'scheduled';`);
  await runDaily();
  const waiting = (await api('/admin/deletions', admin.token)).deletions.find((item) => item.userId === leaving.id);
  assert.deepEqual([waiting?.status, waiting?.waitingLearners], ['waiting', 1], 'En attente : un élève à confier');
  assert.ok(todoCount(await bell(admin.token), 'deletions') >= 1, 'Compte « deletions » dans la cloche de l’administration');
  await put(`/admin/users/${pupil.id}/teacher`, admin.token, { teacherId: teacher.id });
  await runDaily();
  assert.equal((await api('/admin/deletions?status=done', admin.token)).deletions.find((item) => item.userId === leaving.id)?.status, 'done');
  const kept = (await api(`/messages/threads/${pupil.id}/teacher`, pupil.token)).messages.find((item) => item.id === farewell.id);
  assert.equal(kept?.authorName, 'Ancien membre de l’équipe', 'Les messages du professeur restent dans le fil de l’élève');
  const activeAdmins = Number(localQuery(local.container, "select count(*) from identity.profiles where role = 'admin' and status = 'active';"));
  if (activeAdmins === 1) await post('/me/deletion', admin.token, { confirmEmail: admin.email }, 409);
  else console.log(`Dernier administrateur non éprouvé : ${activeAdmins} administrateurs actifs dans cette base.`);
  await post(`/admin/users/${admin.id}/deletion`, admin.token, { when: 'now', reason: 'Soi-même.' }, 409);
  console.log('Recette de la suppression réussie · demande confirmée par l’adresse, état restreint, export JSON sans fichier, '
    + 'annulation, exécution immédiate (Supabase, productions, photo, messages, carnet effacés ; tentatives anonymes), indicateurs '
    + 'inchangés, exécution rejouée, professeur en attente puis effacé après réaffectation, messages gardés sous « Ancien membre ».');
}

// --- Vague 4 (contrat 1.16.0) : examens blancs, objectif « certificat », suiveurs, annuaire des professeurs ------------
// Plan vague 4 §12. Comptes créés en SQL avec la langue allemande, référents rattachés par l'administration. La banque
// d'essai des examens blancs (deux mini-sujets A1, lot C2) s'importe par --bank blancs comme celle des examens de passage ;
// le modèle P2 de la banque de certification d'essai (importée plus haut) se passe en entier comme un sujet.
const v4 = {};
const learningInternal = process.env.LINGUACAP_SMOKE_LEARNING ?? 'http://127.0.0.1:8084';
const v4Learner = async (label, teacherId = null) => {
  const account = await createAccount(label, 'learner', null);
  localSql(local.container, `update identity.profiles set language_id = 'de' where id = '${account.id}';`);
  if (teacherId) await put(`/admin/users/${account.id}/teacher`, admin.token, { teacherId });
  return account;
};
/** Ressource d'un autre compte : 403 ou 404 selon le service (ou les statuts donnés), jamais servie. */
const v4Hidden = async (path, token, { method = 'GET', body, statuses = [403, 404] } = {}) => {
  const response = await fetch(gateway + '/api/v1' + path, {
    method, headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(12_000),
  });
  assert.ok(statuses.includes(response.status), `${method} ${path} : ${statuses.join(' ou ')} attendu (${response.status})`);
};
const v4Written = 'Liebe Anna, am Samstag habe ich Zeit. Wir treffen uns um zehn Uhr am Bahnhof. Bis bald, Lea.';
const { ESSAI_DIRS: v4Dirs, loadLevel: v4LoadBank } = await import('../content/content-lib.mjs');
assert.ok(existsSync(join(v4Dirs.blancs, 'a1', 'level.json')), `Banque d’essai des examens blancs construite (${v4Dirs.blancs}, lot C2)`);
const v4MockBank = v4LoadBank('a1', v4Dirs.blancs);
const v4BankSubjects = v4MockBank.subjects ?? v4MockBank.variants ?? [];
assert.ok(v4BankSubjects.length >= 2, 'Deux mini-sujets A1 dans la banque d’essai des examens blancs');
const v4Certification = v4LoadBank('a1', v4Dirs.certification);
/** Sujet de la banque (parties, corrigé, grilles) ; modèle P2 : ses activités publiées vues comme des parties. */
const v4SourceOf = (subject) => {
  if (subject.source === 'mock') return v4BankSubjects.find((item) => item.number === subject.number);
  const module = v4Certification.modules.find((item) => item.id.endsWith(`-c-modell-${subject.model}`));
  return module && { parts: module.activities.map((activity) => ({ id: activity.id, mode: activity.kind === 'exercise' ? 'closed' : null,
    section: null, questions: activity.questions, criteria: activity.mission?.criteria ?? activity.criteria })) };
};
/** Corrigé des parties fermées à choix (les questions typées d'un modèle restent sans réponse). */
const v4KeysOf = (source) => Object.fromEntries((source?.parts ?? []).filter((part) => part.mode === 'closed' && part.questions?.length
  && part.questions.every((question) => question.options?.some((option) => option.correct))).map((part) => [part.id, keyOf(part.questions)]));
const v4MockPath = (id, rest = '') => `/assessments/mock-exams/${id}${rest}`;
const v4Section = (token, id, section, action, status = 200, headers = {}) =>
  api(v4MockPath(id, `/sections/${section}/${action}`), token, { method: 'POST', body: {}, status, headers });
/** Points pleins de chaque critère d'une production (grille servie, sinon celle de la source). */
const v4FullMarks = (part, source) => Object.fromEntries((part.criteria ?? source?.parts.find((item) => item.id === part.id)?.criteria ?? [])
  .map((criterion) => [criterion.id, criterion.maxPoints]));
/**
 * Passe les épreuves d'une tentative dans l'ordre du format : parties fermées (corrigé de la source quand il est connu),
 * écrites, orales (dépôt chez Médias) ; remise rejouée sans effet. Première épreuve : une réponse sur une partie d'une autre
 * épreuve est refusée (409). Épreuve `expire` : échéance dépassée en base, réponse refusée (409), fermeture à la lecture.
 */
const v4RunMock = async (token, attempt, source, { expire = null } = {}) => {
  const served = new Map();
  const keys = v4KeysOf(source);
  for (const [index, { section }] of attempt.sections.entries()) {
    attempt = await v4Section(token, attempt.id, section, 'start');
    const state = attempt.sections.find((item) => item.section === section);
    assert.deepEqual([state.status, Boolean(state.deadline)], ['running', true], `${section} : chronomètre tenu par le serveur`);
    const parts = attempt.definition.parts ?? [];
    assert.ok(parts.length && parts.every((part) => part.section === section), `Seules les parties de ${section} sont servies`);
    assert.deepEqual(leaks(attempt.definition), [], `${section} : parties servies sans corrigé`);
    for (const part of parts) served.set(part.id, part);
    const answers = Object.fromEntries(parts.filter((part) => keys[part.id]).map((part) => [part.id, keys[part.id]]));
    const texts = Object.fromEntries(parts.filter((part) => part.mode === 'written').map((part) => [part.id, v4Written]));
    if (index === 0) {
      const foreign = Object.keys(keys).find((partId) => !parts.some((part) => part.id === partId));
      if (foreign) await put(v4MockPath(attempt.id, '/answers'), token, { answers: { [foreign]: keys[foreign] } }, 409);
    }
    if (section === expire) {
      const elapsed = new Date(Date.now() - 5 * 60_000).toISOString();
      localSql(local.container, `update assessment.mock_attempts set sections = (select jsonb_agg(case when item->>'section' = '${section}'
        then item || jsonb_build_object('deadline', '${elapsed}') else item end order by position)
        from jsonb_array_elements(sections) with ordinality as entry(item, position)) where id = '${attempt.id}';`);
      await put(v4MockPath(attempt.id, '/answers'), token, { answers, texts }, 409);
      attempt = await api(v4MockPath(attempt.id), token);
      assert.equal(attempt.sections.find((item) => item.section === section).status, 'done', 'L’épreuve échue se ferme à la lecture suivante');
      continue;
    }
    if (Object.keys(answers).length || Object.keys(texts).length) await put(v4MockPath(attempt.id, '/answers'), token, { answers, texts });
    for (const part of parts.filter((item) => item.mode === 'oral')) {
      const reservation = await post(v4MockPath(attempt.id, '/recordings'), token, { partId: part.id, mimeType: 'audio/webm', size: webm.length });
      assert.ok((await sendFile(reservation, webm, 'audio/webm', token)).ok, 'Production orale déposée chez Médias');
      await post(v4MockPath(attempt.id, `/recordings/${reservation.id}/finalize`), token);
    }
    const key = randomUUID();
    attempt = await v4Section(token, attempt.id, section, 'submit', 200, { 'Idempotency-Key': key });
    const submittedAt = attempt.sections.find((item) => item.section === section).submittedAt;
    assert.equal((await v4Section(token, attempt.id, section, 'submit', 200, { 'Idempotency-Key': key })).sections
      .find((item) => item.section === section).submittedAt, submittedAt, `${section} : remise rejouée sans effet`);
  }
  return { attempt, served, productions: [...served.values()].filter((part) => part.mode === 'written' || part.mode === 'oral') };
};
/** Résultat selon la règle du format : épreuves (sections), écrit et oral (blocks), total (global) ou bandes (bands). */
const v4AssertResult = (attempt, format) => {
  const { result } = attempt;
  assert.ok(result, `Résultat servi (${format.id})`);
  assert.equal(result.rule, format.scoring.rule, `Règle du format ${format.id}`);
  assert.deepEqual(result.sections.map((item) => item.section), format.order, 'Résultat épreuve par épreuve, dans l’ordre du format');
  if (format.scoring.rule === 'blocks') {
    assert.deepEqual((result.blocks ?? []).map((block) => block.id), format.scoring.blocks.map((block) => block.id), 'Écrit et oral');
  }
  if (format.scoring.rule !== 'sections') {
    assert.ok(result.sections.every((item) => item.passed === null), 'Hors règle « sections » : aucune décision par épreuve');
  }
};

// Examens blancs (EVO-018, EVO-020) : banque d'essai, tentatives libres chronométrées, règle du format, corrigé, correction
// par le référent, auto-évaluation, réglage par élève, modèle P2 passé en entier.
{
  const learner = await v4Learner('v4-blanc', teacher.id);
  const solo = await v4Learner('v4-blanc-seul');
  const views = async () => [await api('/tracks', teacher.token), await api('/languages', p2Learner.token), await api('/public/languages'),
    (await api('/learning/library', p2Learner.token)).levels, (await api('/learning/practice?level=A1', p2Learner.token)).levels];

  // 1. Import et publication : cours, bibliothèque et espace exercices inchangés ; parties illisibles ailleurs ; refus sans cours.
  const viewsBefore = await views();
  const [mockImport] = await importContent({ api: gateway + '/api/v1', token: staffToken, publishable: local.publishable, publish: true,
    statePath: importState, log: () => {}, bank: 'blancs', base: v4Dirs.blancs });
  assert.deepEqual([mockImport.levelId, mockImport.kind, mockImport.published], ['a1', 'mock', true], 'Banque d’examens blancs A1 publiée');
  assert.deepEqual(await views(), viewsBefore, 'Une banque d’examens blancs n’est vue ni comme un cours ni comme un entraînement');
  const somePart = v4BankSubjects[0].parts[0];
  await api(`/learning/library/${mockImport.versionId}/activities/${somePart.id}`, p2Learner.token, { status: 404 });
  await api(`/lessons/${somePart.id}`, p2Learner.token, { status: 404 });
  await api('/tracks?kind=mock', teacher.token, { status: 400 });
  const demo = (await api('/catalogue/levels', staffToken)).find((level) => level.id === demoLevel);
  if (demo && !demo.versions.some((version) => version.kind === 'course' && version.status === 'published')) {
    const draft = demo.versions.find((version) => version.kind === 'mock' && version.status === 'draft')
      ?? await post(`/catalogue/levels/${demoLevel}/versions`, staffToken, { kind: 'mock' }, 201);
    await post(`/catalogue/versions/${draft.id}/publish`, staffToken, {}, 409);
  }

  // 2. Liste du niveau : sujets par format et modèle P2 ; ouverture : épreuves dans l'ordre du format, seule la première prête,
  // aucun corrigé ; même sujet repris (200), autre tentative ouverte (409) ; sujet inconnu (404) ; échéance dépassée (409).
  await api('/assessments/mock-exams?level=a1', learner.token, { status: 400 });
  const listing = await api('/assessments/mock-exams?level=A1', learner.token);
  assert.deepEqual([listing.levelCode, listing.open], ['A1', null]);
  const listed = listing.formats.flatMap((format) => format.subjects);
  const bankListed = listed.filter((subject) => subject.source === 'mock');
  assert.deepEqual(bankListed.map((subject) => subject.number).sort(), v4BankSubjects.map((subject) => subject.number).sort(),
    'Les sujets de la banque d’essai sont listés');
  const model = listed.find((subject) => subject.source === 'model');
  assert.equal(model?.format.family, 'linguacap', 'Modèle P2 de la banque de certification parmi les examens blancs');
  assert.ok(listed.every((subject) => subject.format.mention && subject.format.order.length && subject.totalMinutes > 0),
    'Chaque sujet porte son format, sa mention de non-affiliation et sa durée');
  const [first, second] = bankListed;
  const start = (token, subject, status = 201) => post('/assessments/mock-exams', token,
    { levelCode: 'A1', source: subject.source, number: subject.source === 'mock' ? subject.number : subject.model }, status);
  await post('/assessments/mock-exams', solo.token, { levelCode: 'A1', source: 'mock', number: 99 }, 404);
  let attempt = await start(learner.token, first);
  assert.deepEqual(attempt.sections.map((item) => item.section), first.format.order, 'Épreuves dans l’ordre du format');
  assert.deepEqual(attempt.sections.map((item) => item.status), first.format.order.map((_, index) => (index ? 'locked' : 'ready')),
    'Seule la première épreuve est prête');
  assert.deepEqual(leaks(attempt.definition), [], 'Aucun corrigé à l’ouverture');
  assert.equal((await start(learner.token, first, 200)).id, attempt.id, 'Même sujet : la tentative ouverte reprend');
  await start(learner.token, second, 409);
  assert.equal((await api('/assessments/mock-exams?level=A1', learner.token)).open?.id, attempt.id, 'Tentative ouverte signalée');
  const firstSource = v4SourceOf(first);
  const closedOnly = first.format.order.find((section) => {
    const parts = firstSource.parts.filter((part) => part.section === section);
    return parts.length && parts.every((part) => part.mode === 'closed');
  });
  assert.ok(closedOnly, `Une épreuve à parties fermées dans ${first.format.id}`);
  const graded = await v4RunMock(learner.token, attempt, firstSource, { expire: closedOnly });

  // 3. Remise : corrigé servi avec explications, résultat selon la règle ; file du référent, correction, avis à l'élève.
  attempt = graded.attempt;
  assert.deepEqual([attempt.status, attempt.grader, attempt.canSelfAssess], ['submitted', 'teacher', false],
    'Productions en attente du professeur référent');
  assert.ok(Object.values(attempt.review ?? {}).flat().some((item) => item.explanation), 'Corrigé question par question avec explications');
  v4AssertResult(attempt, first.format);
  assert.ok(graded.productions.length, 'Productions écrites ou orales à corriger');
  const queued = (await api('/assessments/reviews', teacher.token)).find((item) => item.id === attempt.id);
  assert.equal(queued?.kind, 'mock', 'Élément « Examen blanc » dans la file du référent');
  assert.ok(!(await api('/assessments/reviews', otherTeacher.token)).some((item) => item.id === attempt.id), 'Absent de la file d’un tiers');
  await v4Hidden(v4MockPath(attempt.id), otherTeacher.token);
  await v4Hidden(v4MockPath(attempt.id), v3Stranger.token);
  const grading = { feedback: 'Bon travail : relisez les consignes de l’écrit.', parts: Object.fromEntries(graded.productions
    .map((part) => [part.id, { points: v4FullMarks(part, firstSource), comment: 'Tâche réalisée.' }])) };
  await v4Hidden(v4MockPath(attempt.id, '/grading'), otherTeacher.token, { method: 'POST', body: grading });
  await v4Hidden(v4MockPath(attempt.id, '/self-assessment'), learner.token, { method: 'POST', statuses: [403, 409],
    body: { parts: graded.productions.map((part) => ({ partId: part.id, criteria: v4FullMarks(part, firstSource) })) } });
  attempt = await post(v4MockPath(attempt.id, '/grading'), teacher.token, grading);
  assert.deepEqual([attempt.status, attempt.grading?.graderRole, attempt.selfAssessed], ['graded', 'teacher', false]);
  v4AssertResult(attempt, first.format);
  await runJob();
  await runJob('notifications');
  assert.ok((await v3Notices(learner.token)).some((item) => item.kind === 'grading_mock'), 'Avis « examen blanc corrigé » à l’élève');
  const teacherView = await api(`/assessments/mock-exams?level=A1&learnerId=${learner.id}`, teacher.token);
  assert.ok(teacherView.formats.flatMap((format) => format.subjects).some((subject) => subject.attempts.some((item) => item.id === attempt.id)),
    'Le référent lit les tentatives de son élève');
  await v4Hidden(`/assessments/mock-exams?level=A1&learnerId=${learner.id}`, otherTeacher.token);
  v4.mockResult = { email: learner.email, key: first.key, id: attempt.id };

  // Examen blanc proposé par le référent (sujet désigné par sa clé, comme une série) : refus des tiers et de l'élève, sujet
  // inconnu ou d'un autre niveau (404), doublon (409) ; l'élève le lit dans ses propositions et ses recommandations.
  const mockProposal = { learnerId: learner.id, levelCode: 'A1', activityId: second.key, note: 'En conditions réelles, avant la session.' };
  await post('/learning/practice-recommendations', otherTeacher.token, mockProposal, 403);
  await post('/learning/practice-recommendations', learner.token, mockProposal, 403);
  await post('/learning/practice-recommendations', teacher.token, { ...mockProposal, activityId: 'a1-m99' }, 404);
  await post('/learning/practice-recommendations', teacher.token, { ...mockProposal, activityId: second.key.replace(/^a1-/, 'b1-') }, 404);
  const proposedMock = await post('/learning/practice-recommendations', teacher.token, mockProposal, 201);
  assert.deepEqual([proposedMock.activityId, proposedMock.recommendedByRole, proposedMock.dismissedAt], [second.key, 'teacher', null]);
  await post('/learning/practice-recommendations', teacher.token, mockProposal, 409);
  assert.ok((await api('/learning/practice-recommendations', learner.token)).some((item) => item.id === proposedMock.id
    && item.activityId === second.key), 'L’élève lit le sujet d’examen blanc proposé');
  const mockReco = () => api('/learning/practice?level=A1', learner.token)
    .then((overview) => overview.recommendations.find((item) => item.activityId === second.key));
  const recommendedMock = await mockReco();
  assert.deepEqual([recommendedMock?.reason, recommendedMock?.skill, recommendedMock?.title], ['teacher', null, second.title],
    'Le sujet proposé arrive dans les recommandations de l’élève');
  assert.match(recommendedMock.text, /proposé par votre professeur : « En conditions réelles/);

  // Élève autonome sans correcteur : auto-évaluation enregistrée (« estimation personnelle ») ; même sujet avant 12 h (409).
  let soloAttempt = await start(solo.token, second);
  const secondSource = v4SourceOf(second);
  const soloRun = await v4RunMock(solo.token, soloAttempt, secondSource);
  soloAttempt = soloRun.attempt;
  assert.deepEqual([soloAttempt.status, soloAttempt.grader, soloAttempt.canSelfAssess], ['submitted', null, true],
    'Élève autonome sans correcteur : grille d’auto-évaluation');
  assert.ok(!(await api('/assessments/reviews', admin.token)).some((item) => item.id === soloAttempt.id), 'Hors de toute file');
  const selfParts = (run, source) => run.productions.map((part) => ({ partId: part.id, criteria: v4FullMarks(part, source) }));
  soloAttempt = await post(v4MockPath(soloAttempt.id, '/self-assessment'), solo.token, { parts: selfParts(soloRun, secondSource) });
  assert.deepEqual([soloAttempt.status, soloAttempt.selfAssessed], ['graded', true], 'Auto-évaluation enregistrée');
  v4AssertResult(soloAttempt, second.format);
  await start(solo.token, second, 409);

  // Réglage par élève (décision Q8) : le référent l'active, la production suivante n'entre pas dans la file et l'élève s'évalue.
  const settingsPath = `/assessments/grading-settings/${learner.id}`;
  assert.equal((await api(settingsPath, learner.token)).selfAssessPractice, false);
  await put(settingsPath, learner.token, { selfAssessPractice: true }, 403);
  await v4Hidden(settingsPath, otherTeacher.token, { method: 'PUT', body: { selfAssessPractice: true } });
  const setting = await put(settingsPath, teacher.token, { selfAssessPractice: true });
  assert.deepEqual([setting.selfAssessPractice, setting.setByRole], [true, 'teacher']);
  assert.equal((await api(settingsPath, learner.token)).selfAssessPractice, true, 'L’élève voit le réglage');
  const nextRun = await v4RunMock(learner.token, await start(learner.token, second), secondSource);
  assert.equal(nextRun.attempt.canSelfAssess, true, 'Réglage actif : l’élève s’auto-évalue');
  assert.ok(!(await api('/assessments/reviews', teacher.token)).some((item) => item.id === nextRun.attempt.id),
    'Réglage actif : la production n’entre pas dans la file');
  const selfAssessed = await post(v4MockPath(nextRun.attempt.id, '/self-assessment'), learner.token, { parts: selfParts(nextRun, secondSource) });
  assert.equal(selfAssessed.selfAssessed, true);
  assert.equal(await mockReco(), undefined, 'Sujet proposé passé depuis la proposition : il quitte les recommandations');
  await put(settingsPath, teacher.token, { selfAssessPractice: false });

  // 4. Modèle P2 en entier : parties identiques à ses activités publiées ; espace exercices inchangé ; même modèle avant 12 h (409).
  const practiceBefore = await api('/learning/practice?level=A1', solo.token);
  const modelSource = v4SourceOf(model);
  assert.ok(modelSource, `Modèle ${model.key} présent dans la banque de certification d’essai`);
  const modelRun = await v4RunMock(solo.token, await start(solo.token, model), modelSource);
  assert.deepEqual([...modelRun.served.keys()].sort(), modelSource.parts.map((part) => part.id).sort(),
    'Le modèle passé en entier reprend ses activités publiées');
  assert.equal(modelRun.attempt.format.family, 'linguacap');
  v4AssertResult(modelRun.attempt, model.format);
  assert.deepEqual(await api('/learning/practice?level=A1', solo.token), practiceBefore,
    'Les résultats partie par partie de l’espace exercices ne bougent pas');
  await start(solo.token, model, 409);
  v4.listed = listed;
  v4.mockBrowser = await v4Learner('v4-blanc-navigateur');
  v4.mockBrowser.key = first.key;
  console.log('Recette des examens blancs réussie · banque d’essai importée sans toucher aux cours ni à l’entraînement, épreuves '
    + 'dans l’ordre du format, chronomètre et échéance côté serveur, remise rejouée, corrigé avec explications, règle du format, '
    + 'correction du référent avec avis, auto-évaluation sans correcteur, réglage par élève, modèle P2 en entier, délai de 12 h.');
}

// Objectif « certificat » (EVO-021) : estimation, niveau imposé, date de session, deux examens blancs au format dans le
// dernier niveau, élément terminé par une tentative de la bonne famille, avenant, événements sans intitulé.
{
  const learner = await v4Learner('v4-certificat');
  const placement = await post('/assessments/placements', learner.token, { declaredBeginner: true }, 201);
  const levels = (await api('/languages', learner.token)).find((language) => language.id === 'de').levels;
  const certificatesOf = (code) => levels.find((level) => level.code === code)?.certificates ?? [];
  const families = [...new Set(v4.listed.filter((subject) => subject.source === 'mock').map((subject) => subject.format.family))];
  const certificate = certificatesOf('A1').find((item) => families.includes(item.format));
  assert.ok(certificate, `Équivalence A1 reliée à une famille de la banque d’essai (${families.join(', ')})`);
  const family = certificate.format;
  const other = certificatesOf('A1').find((item) => item.name !== certificate.name);
  const choice = (item) => ({ name: item.name, issuer: item.issuer });
  const telcB1 = certificatesOf('B1').find((item) => item.format === 'telc');

  // 5. Estimation : niveau imposé par le certificat ; niveau contradictoire (400) ; objectif après la session (409).
  if (telcB1) {
    const b1 = await post('/learning/paths/estimate', learner.token, { targetLevel: 'B1', startDate: inDays(1), targetDate: inDays(900),
      targetCertificate: choice(telcB1), examDate: inDays(960) });
    assert.deepEqual([b1.targetLevel, Array.isArray(b1.mockItems)], ['B1', true], `« ${telcB1.name} » fixe le niveau visé B1`);
    await post('/learning/paths/estimate', learner.token, { targetLevel: 'A2', startDate: inDays(1), targetDate: inDays(900),
      targetCertificate: choice(telcB1) }, 400);
  }
  const terms = { targetLevel: 'A1', startDate: inDays(1), targetDate: inDays(200), targetCertificate: choice(certificate), examDate: inDays(230) };
  const estimate = await post('/learning/paths/estimate', learner.token, terms);
  assert.ok(estimate.mockItems.some((item) => item.family === family && item.minutes > 0), 'Examens blancs au format prévus');
  await post('/learning/paths/estimate', learner.token, { ...terms, targetLevel: 'A2' }, 400);
  await post('/learning/paths/estimate', learner.token, { ...terms, examDate: inDays(150) }, 409);

  // 6. Parcours : deux éléments « mock » dans le dernier niveau, avant l'examen de passage ; contrat n° 1 avec le certificat.
  let path = await post('/learning/paths', learner.token, { placementAttemptId: placement.id, ...terms }, 201);
  assert.deepEqual([path.targetCertificate?.name, path.targetCertificate?.format, path.examDate], [certificate.name, family, terms.examDate]);
  const proposal = await put(`/learning/paths/${path.id}/availability`, learner.token, { days: fiveDays(60) });
  assert.equal(proposal.validatable, true, proposal.blockingReason);
  path = await post(`/learning/paths/${path.id}/proposal/validate`, learner.token, { number: proposal.number });
  const planned = [...path.sessions].sort((a, b) => a.date.localeCompare(b.date) || a.slot - b.slot)
    .flatMap((session) => session.activities.map((activity) => ({ session, activity })));
  const mocks = planned.filter(({ activity }) => activity.kind === 'mock');
  assert.deepEqual(mocks.map(({ activity }) => [activity.id, activity.mockFamily]),
    [['blanc-certificat-1', family], ['blanc-certificat-2', family]], 'Deux examens blancs au format du certificat');
  assert.ok(mocks.every(({ session }) => session.levelCode === 'A1' && session.id), 'Dans le dernier niveau, séances créées');
  const passage = planned.findIndex(({ activity }) => activity.id === 'examen-blanc');
  assert.ok(passage > planned.indexOf(mocks[1]), 'Les examens blancs précèdent l’examen de passage');
  const [contractOne] = (await api(`/learning/paths/${path.id}/contracts`, learner.token)).filter((contract) => contract.number === 1);
  assert.equal(contractOne?.terms.targetCertificate?.name, certificate.name, 'Le contrat n° 1 porte le certificat visé');
  assert.ok(Number(localQuery(local.container, `select count(*) from learning.outbox_events where subject_kind = 'path'
    and learner_id = '${learner.id}' and data->>'targetCertificateFormat' = '${family}';`)) >= 1, 'Événements path_* avec la famille');
  assert.equal(localQuery(local.container, `select count(*) from learning.outbox_events where learner_id = '${learner.id}'
    and data::text like '%${certificate.name.replaceAll("'", "''")}%';`), '0', 'Aucun événement ne porte l’intitulé du certificat');

  // Élément terminé seulement par une tentative remise de la bonne famille : sans tentative (400), autre famille (409).
  const { session, activity } = mocks[0];
  const progress = (body, status = 200) => put(`/learning/sessions/${session.id}/activities/${activity.id}/progress`, learner.token, body, status);
  await progress({ completed: true }, 400);
  const prepares = (subject) => subject.format.family === family || subject.format.prepares.includes(family);
  const wrong = v4.listed.find((subject) => !prepares(subject));
  if (wrong) {
    const wrongRun = await v4RunMock(learner.token, await post('/assessments/mock-exams', learner.token, { levelCode: 'A1',
      source: wrong.source, number: wrong.source === 'mock' ? wrong.number : wrong.model }, 201), v4SourceOf(wrong));
    await progress({ completed: true, mockAttemptId: wrongRun.attempt.id }, 409);
  } else console.log(`Autre famille non éprouvée : chaque sujet A1 prépare au format ${family}.`);
  const right = v4.listed.find((subject) => subject.source === 'mock' && subject.format.family === family);
  const rightRun = await v4RunMock(learner.token, await post('/assessments/mock-exams', learner.token,
    { levelCode: 'A1', source: 'mock', number: right.number }, 201), v4SourceOf(right));
  await progress({ completed: true, mockAttemptId: v3Stranger.id }, 409);
  const done = await progress({ completed: true, mockAttemptId: rightRun.attempt.id });
  assert.equal(done.activities.find((item) => item.id === activity.id)?.status, 'completed', 'Examen blanc au format terminé');

  // Avenant de l'élève autonome qui change de certificat : appliqué tout de suite.
  const amendment = await post(`/learning/paths/${path.id}/contracts`, learner.token, { targetLevel: 'A1', targetDate: path.targetDate,
    weeklyMinutes: path.weeklyMinutes, availability: fiveDays(60), targetCertificate: choice(other), examDate: null }, 201);
  assert.equal(amendment.status, 'accepted', 'Élève autonome : l’avenant s’applique');
  assert.equal((await api('/learning/path', learner.token)).targetCertificate?.name, other.name);
  v4.certificate = { learner, certificate, other, choice, family };
  v4.goalSetter = await v4Learner('v4-certificat-navigateur');
  await post('/assessments/placements', v4.goalSetter.token, { declaredBeginner: true }, 201);
  console.log('Recette de l’objectif « certificat » réussie · niveau imposé, date de session contrôlée, deux examens blancs au '
    + 'format avant l’examen de passage, contrat n° 1 avec le certificat, élément terminé par la bonne famille seulement, avenant '
    + 'appliqué, événements avec la famille et sans l’intitulé.');
}

// Suiveurs (EVO-022) : invitation par courriel, rôle follower, synthèse en liste blanche, refus partout ailleurs, fil élève–
// suiveur, retrait, lien posé par le référent, élève de moins de 15 ans, effacements.
{
  const learner = await v4Learner('v4-suivi', teacher.id);
  const followerEmail = (number) => `v4-suiveur-${number}-${suffix}@example.org`;
  const invite = (token, number, status = 202, path = '/me/followers') => post(path, token,
    { email: followerEmail(number), displayName: `Suiveur ${number}`, relation: number === 1 ? 'parent' : 'other' }, status);
  const thread = (followerId, rest = '', learnerId = learner.id) => `/messages/threads/${learnerId}/follower${rest}?followerId=${followerId}`;
  const linksOf = async () => (await api('/me/followers', learner.token)).followers;
  /** Ouvre le courriel d'un suiveur invité : compte activé au rôle follower, invitation reçue. */
  const activate = async (number, learnerId = learner.id) => {
    const email = followerEmail(number);
    const token = await followInvited(email);
    const me = await api('/me', token);
    assert.equal(me.role, 'follower', 'Compte activé avec le rôle follower');
    // EVO-134 (c) : suiveur invité par l'élève ou son professeur : validé par l'administration avant tout accès ; un
    // suiveur invité par l'administration s'ouvre aussitôt.
    if (lastInvited) assert.equal(lastInvited.invitedBy?.kind, 'follower', 'Suiveur invité : validé par l’administration');
    const invitations = (await api('/me/followed', token)).invitations;
    const invitation = invitations.find((item) => item.learnerId === learnerId) ?? invitations[0];
    assert.ok(invitation, 'Invitation visible du suiveur');
    return { id: me.id, email, token, linkId: invitation.linkId };
  };

  // 7. Invitation (202), courriel, activation, accord sans déclaration de majorité (400) puis avec (200) ; synthèse en liste
  // blanche, sans réponse ni message des autres fils ; autre élève (404) ; quatrième suiveur (409).
  const invited = await invite(learner.token, 1);
  assert.equal(typeof invited.message, 'string');
  const first = await activate(1);
  assert.deepEqual([lastInvited?.role, lastInvited?.invitedBy?.id, lastInvited?.invitedBy?.learnerName != null],
    ['follower', learner.id, true], 'EVO-134 (c) : suiveur invité par l’élève, validé par l’administration');
  await post(`/me/followed/${first.linkId}/accept`, first.token, {}, 400);
  const followed = await post(`/me/followed/${first.linkId}/accept`, first.token, { adultDeclared: true });
  assert.deepEqual(followed.learners.map((item) => item.learnerId), [learner.id], 'Élève suivi après l’accord');
  assert.deepEqual((await api('/me/followed', first.token)).learners.map((item) => item.learnerId), [learner.id]);
  const firstLink = (await linksOf()).find((link) => link.followerId === first.id);
  assert.equal(firstLink?.status, 'active');
  const privateText = `Message privé du professeur (recette ${suffix}).`;
  await post(`/messages/threads/${learner.id}/teacher`, teacher.token, { text: privateText, clientId: randomUUID() }, 201);
  await runJob();
  const view = await api(`/tracking/followed/${learner.id}`, first.token);
  const allowed = ['learner', 'objective', 'level', 'week', 'weeks', 'lateSessions', 'nextDueDate', 'competences', 'mockExams',
    'milestones', 'teacher', 'thread', 'freshness', 'streak', 'meetings'];
  // Rencontres en visio (EVO-137) : null pour un élève de 15 ans ou plus ou sans rencontre tenue.
  assert.equal(view.meetings ?? null, null, 'Rencontres : rien sans rencontre tenue');
  assert.deepEqual(Object.keys(view).filter((key) => !allowed.includes(key)), [], 'Synthèse du suiveur : liste blanche seulement');
  // Série de jours (EVO-066) : deux nombres seulement, ou null.
  assert.ok(view.streak === null || (Object.keys(view.streak).sort().join(',') === 'best,current'
    && Number.isInteger(view.streak.current) && Number.isInteger(view.streak.best)), 'Série du suiveur : jours et record seulement');
  assert.deepEqual(leaks(view), [], 'Aucune réponse ni corrigé dans la synthèse');
  assert.ok(!JSON.stringify(view).includes(privateText), 'Aucun message des autres fils dans la synthèse');
  await api(`/tracking/followed/${v3Stranger.id}`, first.token, { status: 404 });
  await invite(learner.token, 2);
  await invite(learner.token, 3);
  await invite(learner.token, 4, 409);

  // 8. Le suiveur n'atteint rien d'autre : parcours, fiche, suivi, questions, examens blancs, fils du personnel.
  for (const path of [`/learning/path?learnerId=${learner.id}`, `/learners/${learner.id}`, `/tracking/learners/${learner.id}`,
    `/questions?learnerId=${learner.id}`, `/assessments/mock-exams?level=A1&learnerId=${learner.id}`,
    ...['teacher', 'reviewer', 'team'].map((channel) => `/messages/threads/${learner.id}/${channel}`)]) {
    await v4Hidden(path, first.token);
  }
  assert.deepEqual((await api('/messages/threads', first.token)).threads.map((item) => [item.learnerId, item.channel, item.followerId]),
    [[learner.id, 'follower', first.id]], 'Le suiveur ne voit que son fil');
  await api('/teachers', first.token, { status: 403 });

  // 9. Messagerie : envoi (201), rejeu (même message), fil dans la liste de l'élève, non-lus dans les deux cloches, « Lu » ;
  // followerId absent (400) ; référent (403) ; administration en lecture seule ; message signalé puis masqué.
  const hello = { text: 'Bravo pour ta semaine, continue comme ça !', clientId: randomUUID() };
  const sent = await post(thread(first.id), first.token, hello, 201);
  assert.equal((await post(thread(first.id), first.token, hello, 200)).id, sent.id, 'Même clientId : même message');
  assert.ok((await api('/messages/threads', learner.token)).threads.some((item) => item.channel === 'follower'
    && item.followerId === first.id && item.unread >= 1), 'Fil du suiveur dans la liste de l’élève, non lu');
  assert.ok(todoCount(await bell(learner.token), 'messages') >= 1, 'Non-lu dans la cloche de l’élève');
  const reply = await post(thread(first.id), learner.token, { text: 'Merci, à dimanche !', clientId: randomUUID() }, 201);
  assert.ok(todoCount(await bell(first.token), 'messages') >= 1, 'Non-lu dans la cloche du suiveur');
  assert.equal((await post(thread(first.id, '/read'), learner.token, { upTo: reply.id })).unread, 0);
  assert.equal((await post(thread(first.id, '/read'), first.token, { upTo: reply.id })).unread, 0, '« Lu » des deux côtés');
  await post(`/messages/threads/${learner.id}/follower`, learner.token, { text: 'Sans suiveur.', clientId: randomUUID() }, 400);
  await api(thread(first.id), teacher.token, { status: 403 });
  assert.equal((await api(thread(first.id), admin.token)).thread.canWrite, false, 'Administration : lecture seule');
  await post(thread(first.id), admin.token, { text: 'Message de l’administration.', clientId: randomUUID() }, 403);
  const flagged = await post('/reports', learner.token, { technical: v3Technical, clientId: randomUUID(), category: 'inappropriate',
    text: 'Ce message me met mal à l’aise.', target: { kind: 'message', messageId: sent.id } }, 201);
  await post(`/reports/${flagged.id}/hide-message`, admin.token, {});
  for (const token of [learner.token, first.token]) {
    const masked = (await api(thread(first.id), token)).messages.find((item) => item.id === sent.id);
    assert.ok(masked?.hidden && masked.text !== hello.text, 'Message masqué pour l’élève et le suiveur');
  }

  // 10. Retrait par l'élève : 404 partout pour le suiveur, fil lisible sans écriture ; lien du référent en attente de l'élève ;
  // moins de 15 ans : lien du référent actif d'emblée, retrait par l'élève refusé (403), par le référent accepté.
  await post(`/me/followers/${firstLink.id}/revoke`, learner.token, {});
  await api(`/tracking/followed/${learner.id}`, first.token, { status: 404 });
  await api(thread(first.id), first.token, { status: 404 });
  assert.equal((await api(thread(first.id), learner.token)).thread.canWrite, false, 'L’élève lit le fil sans y écrire');
  await post(thread(first.id), learner.token, { text: 'Tu es encore là ?', clientId: randomUUID() }, 403);
  await v4Hidden(`/learners/${learner.id}/followers`, otherTeacher.token, { method: 'POST',
    body: { email: followerEmail(9), displayName: 'Suiveur 9', relation: 'other' } });
  await invite(teacher.token, 5, 202, `/learners/${learner.id}/followers`);
  const fifth = await activate(5);
  const pending = await post(`/me/followed/${fifth.linkId}/accept`, fifth.token, { adultDeclared: true });
  assert.deepEqual([pending.learners.length, pending.invitations.find((item) => item.linkId === fifth.linkId)?.status],
    [0, 'pending_learner'], 'Lien posé par le référent : l’accord de l’élève est attendu');
  assert.equal((await linksOf()).find((link) => link.id === fifth.linkId)?.status, 'pending_learner');
  await post(`/me/followers/${fifth.linkId}/accept`, learner.token, {});
  assert.equal((await linksOf()).find((link) => link.id === fifth.linkId)?.status, 'active', 'Actif après l’accord de l’élève');
  const third = (await linksOf()).find((link) => link.displayName === 'Suiveur 3' && link.status === 'invited');
  await post(`/me/followers/${third.id}/revoke`, learner.token, {});
  await put(`/learners/${learner.id}/under-15`, learner.token, { under15: true }, 403);
  // Passage à « moins de 15 ans » : l'auteur confirme l'accord d'un parent (1.30.0), sinon 400.
  await put(`/learners/${learner.id}/under-15`, teacher.token, { under15: true }, 400);
  assert.equal((await put(`/learners/${learner.id}/under-15`, teacher.token, { under15: true, parentalConsent: true })).under15, true);
  await invite(teacher.token, 6, 202, `/learners/${learner.id}/followers`);
  const sixth = await activate(6);
  const imposed = await post(`/me/followed/${sixth.linkId}/accept`, sixth.token, { adultDeclared: true });
  assert.deepEqual(imposed.learners.map((item) => [item.learnerId, item.imposed]), [[learner.id, true]],
    'Moins de 15 ans : le lien du référent est actif d’emblée');
  await post(`/me/followers/${sixth.linkId}/revoke`, learner.token, {}, 403);
  await post(`/me/followed/${sixth.linkId}/leave`, sixth.token, {}, 403);
  assert.equal((await post(`/learners/${learner.id}/followers/${sixth.linkId}/revoke`, teacher.token, {})).status, 'revoked',
    'Retrait par le référent');

  // 11. Suppression du suiveur : lien effacé, ses messages restent sans nom, fil fermé ; suppression d'un élève : liens,
  // invitations de suiveur et fils suiveur effacés.
  const farewell = await post(thread(fifth.id), fifth.token, { text: 'Je pars, bon courage !', clientId: randomUUID() }, 201);
  await post(`/admin/users/${fifth.id}/deletion`, admin.token, { when: 'now', reason: 'Demande du suiveur (recette).' }, 201);
  await runDaily();
  assert.equal(localQuery(local.container, `select count(*) from identity.follower_links where follower_id = '${fifth.id}';`), '0',
    'Lien du suiveur effacé');
  const orphan = await api(thread(fifth.id), learner.token);
  assert.equal(orphan.messages.find((item) => item.id === farewell.id)?.authorName, 'Ancien suiveur', 'Messages gardés sans nom');
  assert.equal(orphan.thread.canWrite, false, 'Fil fermé en écriture');
  const leaving = await v4Learner('v4-suivi-efface');
  await post('/me/followers', leaving.token, { email: followerEmail(7), displayName: 'Suiveur 7', relation: 'tutor' }, 202);
  await post('/me/followers', leaving.token, { email: followerEmail(8), displayName: 'Suiveur 8', relation: 'other' }, 202);
  const seventh = await activate(7, leaving.id);
  await post(`/me/followed/${seventh.linkId}/accept`, seventh.token, { adultDeclared: true });
  await post(thread(seventh.id, '', leaving.id), seventh.token, { text: 'Bonjour !', clientId: randomUUID() }, 201);
  await post(`/admin/users/${leaving.id}/deletion`, admin.token, { when: 'now', reason: 'Demande de l’élève (recette).' }, 201);
  await runDaily();
  for (const [query, label] of [
    [`select count(*) from identity.follower_links where learner_id = '${leaving.id}';`, 'Liens de suivi effacés'],
    [`select count(*) from identity.invitations where follow_learner_id = '${leaving.id}';`, 'Invitations de suiveur effacées'],
    [`select count(*) from tracking.encouragements where learner_id = '${leaving.id}' and channel = 'follower';`, 'Fils suiveur effacés'],
  ]) assert.equal(localQuery(local.container, query), '0', label);
  assert.deepEqual((await api('/me/followed', seventh.token)).learners, [], 'Le suiveur ne suit plus l’élève supprimé');

  // Suiveur gardé pour le navigateur : le deuxième invité donne son accord, l'élève lui écrit.
  const second = await activate(2);
  await post(`/me/followed/${second.linkId}/accept`, second.token, { adultDeclared: true });
  const note = 'Merci de suivre mes progrès !';
  await post(thread(second.id), learner.token, { text: note, clientId: randomUUID() }, 201);
  v4.follower = { email: second.email, token: second.token, learnerId: learner.id, learnerName: 'Recette v4-suivi', note };
  v4.followedLearner = learner;
  console.log('Recette des suiveurs réussie · invitation par courriel, majorité déclarée, synthèse en liste blanche, trois suiveurs '
    + 'au plus, aucun accès hors du fil et de la synthèse, messagerie (rejeu, non-lus, « Lu », 400, 403, lecture seule, masquage), '
    + 'retrait, accord de l’élève, moins de 15 ans, effacement du suiveur (« Ancien suiveur ») et de l’élève.');
}

// Mineurs et suiveurs, pièces d'identité (EVO-102) : échéance de 30 jours visible de l'élève, du référent et de
// l'administration ; rappels et relance du parent invité par le traitement quotidien (échéance forcée en base), une seule
// fois par jour ; pièce d'identité du suiveur déposée, refusée puis vérifiée, fichier effacé à la décision, adresse signée
// refusée à un non-administrateur et à un administrateur sans le droit identities.verify ; badge ; suppression « system »
// d'un élève dont l'échéance est passée.
{
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const mails = async (email, atLeast) => {
    for (let attempt = 0; attempt < 20; attempt++) {
      if ((await inbox(email)).length >= atLeast) break;
      await pause(250);
    }
    return (await inbox(email)).length;
  };
  /** Échéance dont le début (J0) tombe il y a `day` jours civils de Paris, à midi : le traitement du jour est à J+day. */
  const forceDay = (learnerId, day) => localSql(local.container, `update identity.profiles set follower_deadline_at =
    ((((now() at time zone 'Europe/Paris')::date - ${day}) + time '12:00') at time zone 'Europe/Paris') + interval '720 hours'
    where id = '${learnerId}';`);
  const remindersOf = (learnerId) => localQuery(local.container,
    `select count(*) from identity.minor_reminders where learner_id = '${learnerId}';`);

  // 1. Échéance : absente avant « moins de 15 ans », puis visible de l'élève, du référent et de l'administration.
  const minor = await v4Learner('v4-mineur', teacher.id);
  assert.equal((await api('/me', minor.token)).minor, undefined, 'Aucune échéance avant « moins de 15 ans »');
  await put(`/learners/${minor.id}/under-15`, teacher.token, { under15: true, parentalConsent: true });
  const started = (await api('/me', minor.token)).minor;
  assert.ok(started?.deadline && started.followerAccepted === false && started.daysLeft >= 30, 'Échéance de 30 jours pour l’élève');
  const seenByTeacher = await api(`/learners/${minor.id}/followers`, teacher.token);
  assert.deepEqual([seenByTeacher.followerDeadline, seenByTeacher.followerAccepted], [started.deadline, false],
    'Échéance visible du référent');
  assert.ok((await api('/admin/minors', admin.token)).minors.some((item) => item.learnerId === minor.id
    && item.teacherId === teacher.id && item.urgent === false), 'Échéance visible de l’administration');
  await api('/admin/minors', teacher.token, { status: 403 });
  assert.equal((await api(`/admin/users/${minor.id}`, admin.token)).minor?.deadline, started.deadline);

  // 2. Rappels de J+7 : élève et référent (avis), relance du parent invité sans compte ; rejoués le même jour, rien de plus.
  const parentEmail = `v4-parent-mineur-${suffix}@example.org`;
  await post('/me/followers', minor.token, { email: parentEmail, displayName: 'Parent du mineur', relation: 'parent' }, 202);
  const invitedMails = await mails(parentEmail, 1);
  assert.ok(invitedMails >= 1, 'Invitation du parent reçue');
  await pause(1_200);
  forceDay(minor.id, 7);
  const reminded = await runDaily();
  assert.ok(reminded.minorReminders >= 1 && reminded.parentReminders >= 1, 'Rappel et relance du jour');
  assert.equal(remindersOf(minor.id), '2', 'Un rappel à l’élève, une relance du parent');
  assert.equal(localQuery(local.container, `select data->>'day' from identity.outbox_events
    where type = 'identity.minor_follower_reminder' and subject_id = '${minor.id}';`), '7');
  assert.ok(await mails(parentEmail, invitedMails + 1) > invitedMails, 'Relance reçue par le parent invité');
  await runDaily();
  assert.equal(remindersOf(minor.id), '2', 'Rejoué le même jour : aucun rappel de plus');
  await runJob();
  assert.ok((await v3Notices(minor.token)).some((item) => item.kind === 'account_minor_reminder'
    && item.link === '/espace/profil?onglet=suiveurs'), 'Avis de rappel à l’élève');
  assert.ok((await v3Notices(teacher.token)).some((item) => item.kind === 'account_minor_reminder'
    && item.link === `/espace/eleves/${minor.id}`), 'Avis de rappel au référent');

  // 3. Moins de 7 jours : « À traiter » de l'administration.
  localSql(local.container, `update identity.profiles set follower_deadline_at = now() + interval '3 days'
    where id = '${minor.id}';`);
  assert.ok(todoCount(await bell(admin.token), 'minors') >= 1, 'Mineur sans suiveur dans « À traiter »');
  assert.ok((await api('/admin/minors', admin.token)).minors.some((item) => item.learnerId === minor.id && item.urgent
    && item.pendingFollowers === 1));

  // 4. Pièce d'identité du parent : dépôt réservé au suiveur, contrôle du fichier, une seule pièce en attente.
  const parentToken = await followInvited(parentEmail);
  const parent = await api('/me', parentToken);
  assert.equal(parent.role, 'follower');
  const identityPdf = Buffer.concat([Buffer.from('%PDF-1.4\n%piece-recette\n'), Buffer.alloc(1_024, 0x20), Buffer.from('\n%%EOF\n')]);
  const depositRequest = { mimeType: 'application/pdf', size: identityPdf.length };
  await post('/me/identity-document', minor.token, depositRequest, 403);
  await post('/me/identity-document', parentToken, { mimeType: 'image/gif', size: 100 }, 400);
  await post('/me/identity-document', parentToken, { mimeType: 'application/pdf', size: 6 * 1024 * 1024 }, 400);
  const deposit = async () => {
    const slot = await post('/me/identity-document', parentToken, depositRequest, 201);
    assert.ok(slot.uploadUrl.includes('/linguacap-identity-documents/') && !slot.uploadUrl.includes(parent.id) && slot.maxBytes === 5_242_880);
    assert.ok(!(await sendFile(slot, identityPdf, 'application/pdf', minor.token)).ok, 'Un autre compte ne dépose pas au chemin réservé');
    assert.ok((await sendFile(slot, identityPdf, 'application/pdf', parentToken)).ok, 'Dépôt direct du suiveur');
    const state = await post(`/me/identity-document/${slot.id}/finalize`, parentToken, {});
    assert.deepEqual([state.verified, state.check?.status, state.check?.mimeType], [false, 'pending', 'application/pdf']);
    assert.equal((await post(`/me/identity-document/${slot.id}/finalize`, parentToken, {})).check.id, state.check.id, 'Finalisation rejouée');
    return { slot, check: state.check, path: slot.uploadUrl.split('/').pop() };
  };
  const storedCount = (path) => localQuery(local.container, `select count(*) from storage.objects
    where bucket_id = 'linguacap-identity-documents' and name = '${path}';`);
  const firstPiece = await deposit();
  assert.equal(storedCount(firstPiece.path), '1');
  await post('/me/identity-document', parentToken, depositRequest, 409);
  const ownRead = await fetch(firstPiece.slot.uploadUrl.replace('/storage/v1/object/', '/storage/v1/object/authenticated/'), {
    headers: { Authorization: `Bearer ${parentToken}`, apikey: local.publishable }, signal: AbortSignal.timeout(8_000) });
  assert.ok(!ownRead.ok, 'Le suiveur ne relit pas sa pièce une fois confiée');

  // 5. Administration : droit identities.verify exigé (403 sans lui, et pour tout autre compte), adresse signée de 60 secondes
  // pour l'administrateur autorisé ; refus avec motif puis vérification ; fichier effacé à chaque décision.
  const fileOf = (check, token, status = 200) => api(`/admin/identity-checks/${check.id}/file`, token, { status });
  for (const token of [parentToken, minor.token, teacher.token, admin.token]) await fileOf(firstPiece.check, token, 403);
  await api('/admin/identity-checks', admin.token, { status: 403 });
  assert.equal(todoCount(await bell(admin.token), 'identity_checks'), 0, 'Sans le droit, aucune pièce à traiter');
  localSql(local.container, `update identity.profiles set admin_rank = null where admin_rank = 'chief';
    update identity.profiles set admin_rank = 'chief' where id = '${chief.id}';`);
  const listed = (await api('/admin/identity-checks', chief.token)).checks.find((item) => item.id === firstPiece.check.id);
  assert.deepEqual([listed?.followerId, listed?.status, listed?.fileAvailable], [parent.id, 'pending', true]);
  assert.ok(listed.learners.some((item) => item.learnerId === minor.id && item.under15), 'Élève lié à la pièce');
  await api('/admin/identity-checks?status=autre', chief.token, { status: 400 });
  assert.ok(todoCount(await bell(chief.token), 'identity_checks') >= 1, 'Pièce dans « À traiter » de qui a le droit');
  const signedPiece = await fileOf(firstPiece.check, chief.token);
  assert.equal(signedPiece.mimeType, 'application/pdf');
  const readBack = await fetch(signedPiece.url, { signal: AbortSignal.timeout(8_000) });
  assert.equal(readBack.status, 200, 'L’administrateur autorisé lit la pièce par l’adresse signée');
  assert.ok(Buffer.from(await readBack.arrayBuffer()).subarray(0, 5).equals(Buffer.from('%PDF-')));
  await put(`/admin/users/${admin.id}/rights`, chief.token, { rights: [...adminDefaults, 'identities.verify'] });
  await post(`/admin/identity-checks/${firstPiece.check.id}/refuse`, admin.token, { reason: '  ' }, 400);
  const refused = await post(`/admin/identity-checks/${firstPiece.check.id}/refuse`, admin.token,
    { reason: 'Pièce illisible (recette).' });
  assert.deepEqual([refused.status, refused.refusalReason, refused.fileAvailable], ['refused', 'Pièce illisible (recette).', false]);
  await post(`/admin/identity-checks/${firstPiece.check.id}/verify`, admin.token, {}, 409);
  await fileOf(firstPiece.check, admin.token, 404);
  assert.equal(storedCount(firstPiece.path), '0', 'Fichier effacé dès la décision');
  assert.ok(!(await fetch(signedPiece.url, { signal: AbortSignal.timeout(8_000) })).ok, 'Adresse signée sans fichier');
  const afterRefusal = await api('/me/identity-check', parentToken);
  assert.deepEqual([afterRefusal.verified, afterRefusal.check.status, afterRefusal.check.refusalReason],
    [false, 'refused', 'Pièce illisible (recette).'], 'Le suiveur lit le motif');
  const secondPiece = await deposit();
  await post(`/admin/identity-checks/${secondPiece.check.id}/verify`, chief.token, {});
  assert.equal(storedCount(secondPiece.path), '0', 'Fichier effacé dès la vérification');
  const verifiedState = await api('/me/identity-check', parentToken);
  assert.ok(verifiedState.verified && verifiedState.verifiedAt, 'Identité vérifiée');
  await post('/me/identity-document', parentToken, depositRequest, 409);
  assert.equal((await api(`/admin/users/${parent.id}`, chief.token)).identityCheck?.verified, true);
  await put(`/admin/users/${admin.id}/rights`, chief.token, { rights: adminDefaults });
  localSql(local.container, `update identity.profiles set admin_rank = null where id = '${chief.id}';`);

  // 6. Le parent accepte : l'échéance disparaît, le badge « Identité vérifiée » apparaît côté élève et référent.
  const parentLink = (await api('/me/followed', parentToken)).invitations.find((item) => item.learnerId === minor.id);
  await post(`/me/followed/${parentLink.linkId}/accept`, parentToken, { adultDeclared: true });
  const settled = (await api('/me', minor.token)).minor;
  assert.deepEqual([settled?.deadline ?? null, settled?.followerAccepted], [null, true], 'Suiveur accepté : plus d’échéance');
  assert.equal((await api('/me/followers', minor.token)).followers.find((item) => item.followerId === parent.id)?.identityVerified,
    true, 'Badge côté élève');
  const teamView = await api(`/learners/${minor.id}/followers`, teacher.token);
  assert.deepEqual([teamView.followerDeadline ?? null, teamView.followerAccepted], [null, true]);
  assert.ok(teamView.followers.some((item) => item.followerId === parent.id && item.identityVerified), 'Badge côté référent');
  await runJob();
  assert.ok((await v3Notices(parentToken)).some((item) => item.kind === 'account_identity_verified'), 'Avis de vérification');

  // 7. Échéance passée sans suiveur : suppression complète demandée par le système, avis au référent.
  const late = await v4Learner('v4-mineur-sans-suiveur', teacher.id);
  await put(`/learners/${late.id}/under-15`, teacher.token, { under15: true, parentalConsent: true });
  localSql(local.container, `update identity.profiles set follower_deadline_at = now() - interval '1 minute'
    where id = '${late.id}';`);
  const swept = await runDaily();
  assert.ok(swept.minorsDeleted >= 1, 'Élève supprimé par le traitement quotidien');
  const systemDeletion = (await api('/admin/deletions?status=done', admin.token)).deletions.find((item) => item.userId === late.id);
  assert.ok(systemDeletion?.completedAt, `Suppression exécutée (${systemDeletion?.status ?? 'absente'}${systemDeletion?.lastError ? ` : ${systemDeletion.lastError}` : ''})`);
  // Motif fixe à la demande, vidé à la fin de l'exécution comme pour toute suppression (pierre tombale sans motif).
  assert.deepEqual([systemDeletion.requestedBy, systemDeletion.reason], ['system', '']);
  assert.equal(localQuery(local.container, `select count(*) from auth.users where id = '${late.id}';`), '0', 'Utilisateur Supabase supprimé');
  await runJob();
  assert.ok((await v3Notices(teacher.token)).some((item) => item.kind === 'account_minor_deleted' && item.link === '/espace/eleves'),
    'Avis de suppression au référent');
  console.log('Recette des mineurs et des pièces d’identité réussie · échéance visible de l’élève, du référent et de '
    + 'l’administration, rappels et relance du parent une fois par jour, « À traiter », dépôt réservé au suiveur, droit '
    + 'identities.verify, adresse signée, refus avec motif, vérification, fichiers effacés, badge, suppression « system ».');
}

// Annuaire des professeurs (EVO-023) : règles de listage, masquage, droits ; demande de suivi, acceptation avec relais du
// contrat, refus avec motif, expiration par le traitement quotidien.
{
  const bio = 'Professeure d’allemand depuis dix ans, j’accompagne les débutants jusqu’au B1 avec des séances courtes et régulières.';
  const onboard = async (label, overrides = {}) => {
    const account = await createStaff(label, 'teacher');
    await put('/me/teacher-profile', account.token, { languages: ['de'], levels: ['A1', 'A2', 'B1'], gradingDelayHours: 48,
      maxLearners: 10, bio, acceptingNewStudents: true, courseCreationMode: 'self', ...overrides });
    return account;
  };
  const listed = await onboard('v4-annuaire');
  const shortBio = await onboard('v4-annuaire-court', { bio: 'Professeur de recette.' });
  const closed = await onboard('v4-annuaire-ferme', { acceptingNewStudents: false });
  const full = await onboard('v4-annuaire-complet', { maxLearners: 1 });
  await v4Learner('v4-annuaire-eleve', full.id);
  const { learner: seeker, certificate, other, choice } = v4.certificate;
  const shown = async (token = seeker.token) => (await api('/teachers', token)).teachers.map((item) => item.id);

  // 12. Disponible avec présentation : listé ; présentation courte, fermé, complet, masqué : absents ; suivi ou suiveur : 403.
  let ids = await shown();
  assert.ok(ids.includes(listed.id), 'Professeur disponible avec présentation : listé');
  assert.deepEqual((await api('/me/directory-card', listed.token)).reasons, []);
  for (const [account, reason] of [[shortBio, 'short_bio'], [closed, 'not_accepting'], [full, 'full']]) {
    assert.ok(!ids.includes(account.id), `Absent de l’annuaire : ${reason}`);
    assert.ok((await api('/me/directory-card', account.token)).reasons.includes(reason), `Raison donnée au professeur : ${reason}`);
  }
  await put(`/admin/teachers/${listed.id}/directory`, listed.token, { hidden: true }, 403);
  const hidden = await put(`/admin/teachers/${listed.id}/directory`, admin.token, { hidden: true, reason: 'Présentation à revoir.' });
  assert.deepEqual([hidden.listed, Boolean(hidden.hidden), hidden.reasons.includes('hidden')], [false, true, true]);
  assert.ok(!(await shown()).includes(listed.id), 'Masqué par l’administration : absent');
  await put(`/admin/teachers/${listed.id}/directory`, admin.token, { hidden: false });
  assert.ok((await shown()).includes(listed.id), 'Démasqué : de nouveau listé');
  await api('/teachers', v4.followedLearner.token, { status: 403 });
  await api('/teachers', v4.follower.token, { status: 403 });
  await api('/me/directory-card', seeker.token, { status: 403 });

  // 13. Demande (201), seconde (409), cloche du professeur ; acceptation : référent, correcteur désigné clos, contrat suivant
  // en attente du professeur avec les termes en vigueur, relais rejoué sans doublon ; refus avec motif ; expiration.
  await put(`/admin/users/${seeker.id}/reviewer`, admin.token, { reviewerId: p2Reviewer.id });
  const request = await post('/teacher-requests', seeker.token, { teacherId: listed.id, message: 'Bonjour, je vise un certificat A1.' }, 201);
  assert.deepEqual([request.status, request.teacher.id], ['pending', listed.id], 'Demande en attente');
  // Résumé de l'objectif servi à la lecture (contrat : GET /teacher-requests/{id}), au professeur tant que la demande attend.
  assert.equal((await api(`/teacher-requests/${request.id}`, listed.token)).summary?.targetCertificate?.name, other.name,
    'Demande avec le résumé de l’objectif');
  await post('/teacher-requests', seeker.token, { teacherId: listed.id }, 409);
  assert.ok(todoCount(await bell(listed.token), 'teacher_requests') >= 1, 'Compte « teacher_requests » dans la cloche du professeur');
  assert.ok((await api('/teacher-requests?status=pending', listed.token)).requests.some((item) => item.id === request.id));
  await api(`/teacher-requests/${request.id}`, otherTeacher.token, { status: 404 });
  await post(`/teacher-requests/${request.id}/accept`, seeker.token, {}, 403);
  assert.equal((await post(`/teacher-requests/${request.id}/accept`, listed.token, {})).status, 'accepted');
  assert.equal((await api('/me/teacher', seeker.token))?.id, listed.id, 'Le professeur choisi devient le référent');
  assert.equal((await api(`/admin/users/${seeker.id}`, admin.token)).user.reviewerId ?? null, null, 'Correcteur désigné clos');
  let path = await api('/learning/path', seeker.token);
  const pendingContract = path.contract.pending;
  assert.deepEqual([pendingContract?.status, pendingContract?.terms.targetCertificate?.name], ['pending_teacher', other.name],
    'Contrat suivant soumis au professeur avec les termes en vigueur');
  const contractsBefore = (await api(`/learning/paths/${path.id}/contracts`, seeker.token)).length;
  await runDaily();
  const replay = await json(`${learningInternal}/v1/internal/learning/handover`, { method: 'POST',
    headers: { 'X-Linguacap-Internal': internalSecret, 'X-Linguacap-Actor': listed.id },
    body: { learnerId: seeker.id, teacherId: listed.id, requestId: request.id } });
  assert.deepEqual([replay.outcome, replay.contractNumber], ['already_submitted', pendingContract.number], 'Relais rejoué : même contrat');
  assert.equal((await api(`/learning/paths/${path.id}/contracts`, seeker.token)).length, contractsBefore, 'Relais rejoué sans doublon');
  path = await post(`/learning/paths/${path.id}/contracts/${pendingContract.number}/accept`, listed.token, { note: 'Bienvenue !' });
  const followedAmendment = await post(`/learning/paths/${path.id}/contracts`, seeker.token, { targetLevel: 'A1', targetDate: path.targetDate,
    weeklyMinutes: path.weeklyMinutes, availability: fiveDays(60), targetCertificate: choice(certificate), examDate: null }, 201);
  assert.equal(followedAmendment.status, 'pending_teacher', 'Élève accompagné : l’avenant de certificat attend le professeur');
  await api('/teachers', seeker.token, { status: 403 });

  const declinedLearner = await v4Learner('v4-annuaire-refus');
  const toDecline = await post('/teacher-requests', declinedLearner.token, { teacherId: listed.id, message: 'Je cherche un professeur.' }, 201);
  await post(`/teacher-requests/${toDecline.id}/decline`, listed.token, { reason: 'autre' }, 400);
  const declined = await post(`/teacher-requests/${toDecline.id}/decline`, listed.token,
    { reason: 'levels', message: 'Je n’enseigne pas encore ce niveau.' });
  assert.deepEqual([declined.status, declined.declineReason], ['declined', 'levels']);
  const expiring = await v4Learner('v4-annuaire-expire');
  const toExpire = await post('/teacher-requests', expiring.token, { teacherId: listed.id }, 201);
  localSql(local.container, `update identity.teacher_requests set expires_at = now() - interval '1 minute' where id = '${toExpire.id}';`);
  await runDaily();
  assert.equal((await api(`/teacher-requests/${toExpire.id}`, expiring.token)).status, 'expired', 'Demande expirée par le traitement quotidien');
  await runJob();
  await runJob('notifications');
  assert.ok((await v3Notices(declinedLearner.token)).some((item) => item.kind === 'directory_request_declined'), 'Avis du refus');
  assert.ok((await v3Notices(expiring.token)).some((item) => item.kind === 'directory_request_expired'), 'Avis de l’expiration');
  v4.directorySeeker = await v4Learner('v4-annuaire-navigateur');
  v4.directoryTeacherName = 'Recette v4-annuaire';
  console.log('Recette de l’annuaire réussie · listage selon les règles (présentation, disponibilité, capacité, masquage), raisons '
    + 'données au professeur, droits, demande unique, cloche, acceptation (référent, correcteur clos, contrat soumis, relais '
    + 'rejoué sans doublon), avenant en attente du professeur, refus avec motif, expiration et avis.');
}

// Testeurs et comptes de test (EVO-058) : marquage par l'administration, verdicts « Ça marche » / « Ne marche pas », retours
// et idées hors du débit des signalements, file de l'administration, « Corrigé, à retester », avis sur les modules, synthèse,
// cloche, invitation d'un testeur (compte de test et testeur), masquage dans l'annuaire, indicateurs comptés à part.
{
  const kpis = () => api('/tracking/kpis' + horizon, admin.token);
  const excludedBefore = (await kpis()).testAccountsExcluded;
  assert.equal(typeof excludedBefore, 'number', 'Indicateurs : nombre de comptes de test exclus');
  const tester = await v4Learner('v5-testeur');
  const plain = await v4Learner('v5-non-testeur');
  const feature = 'common.vitrine.menu-telephone';
  const working = 'common.vitrine.langues';

  // 1. Marquage par l'administration seulement ; /me ; inconnu (404) ; corps incomplet (400).
  const testing = (account, body, token = admin.token, status = 200) => put(`/admin/users/${account}/testing`, token, body, status);
  await testing(tester.id, { tester: true, testAccount: false }, tester.token, 403);
  await testing(randomUUID(), { tester: true, testAccount: false }, admin.token, 404);
  await testing(tester.id, { tester: true }, admin.token, 400);
  const marked = await testing(tester.id, { tester: true, testAccount: false });
  assert.deepEqual([marked.user.tester, marked.user.testAccount, Boolean(marked.user.testerSince)], [true, false, true]);
  const since = marked.user.testerSince;
  assert.equal((await testing(tester.id, { tester: true, testAccount: false })).user.testerSince, since, 'Testeur depuis : gardé');
  assert.deepEqual(await api('/me', tester.token).then((me) => [me.tester, me.testAccount]), [true, false]);
  assert.deepEqual(await api('/me', plain.token).then((me) => [me.tester, me.testAccount]), [false, false]);

  // 2. Verdicts : non-testeur 403 ; fonctionnalité hors motif 400 ; « Ne marche pas » sans texte 400 ; rejeu sans doublon.
  const verdict = (token, body, status = 200) => put('/tests/results', token, { clientId: randomUUID(), ...body }, status);
  await verdict(plain.token, { featureId: working, verdict: 'ok' }, 403);
  await api('/tests/me', plain.token, { status: 403 });
  await verdict(tester.token, { featureId: 'vitrine.langues', verdict: 'ok' }, 400);
  await verdict(tester.token, { featureId: feature, verdict: 'ko' }, 400);
  const ok = await verdict(tester.token, { featureId: working, verdict: 'ok' });
  assert.deepEqual([ok.result.featureId, ok.result.verdict, ok.report], [working, 'ok', null]);
  const koBody = { featureId: feature, verdict: 'ko', text: 'Le menu ne s’ouvre pas sur téléphone.', clientId: randomUUID() };
  const ko = await put('/tests/results', tester.token, koBody);
  assert.deepEqual([ko.result.verdict, ko.report?.category, ko.report?.target.kind, ko.report?.target.featureId, ko.report?.status],
    ['ko', 'bug', 'feature', feature, 'new'], '« Ne marche pas » : retour créé pour l’administration');
  assert.equal((await put('/tests/results', tester.token, koBody)).report?.id, ko.report.id, 'Retour rejoué : le même');

  // 3. Idées : 201 puis 200 au rejeu ; non-testeur 403 ; idée hors d'une fonctionnalité 400 ; cible feature réservée (403).
  const ideaBody = { featureId: feature, text: 'Garder le menu ouvert après un changement de langue.', clientId: randomUUID() };
  const idea = await post('/tests/ideas', tester.token, ideaBody, 201);
  assert.deepEqual([idea.category, idea.target.kind, idea.target.featureId], ['idea', 'feature', feature]);
  assert.equal((await post('/tests/ideas', tester.token, ideaBody, 200)).id, idea.id, 'Idée rejouée : la même');
  await post('/tests/ideas', plain.token, { ...ideaBody, clientId: randomUUID() }, 403);
  await post('/reports', tester.token, { category: 'idea', text: 'Une idée sur l’accueil.', target: { kind: 'screen' }, screen: '/espace',
    technical: v3Technical, clientId: randomUUID() }, 400);
  await post('/reports', plain.token, { category: 'bug', text: 'Le menu ne s’ouvre pas.', target: { kind: 'feature', featureId: feature },
    technical: v3Technical, clientId: randomUUID() }, 403);
  // Trois retours ouverts au plus par testeur et par fonctionnalité.
  await post('/tests/ideas', tester.token, { featureId: feature, text: 'Agrandir les liens du menu.', clientId: randomUUID() }, 201);
  await post('/tests/ideas', tester.token, { featureId: feature, text: 'Une idée de trop.', clientId: randomUUID() }, 409);

  // 4. Listes : « Mes signalements » et la file sans les retours de test ; target=feature les sert ; l'équipe n'y a pas accès.
  assert.ok(!(await api('/reports?scope=mine', tester.token)).reports.some((item) => item.target.kind === 'feature'),
    '« Mes signalements » sans les retours de test');
  const mineFeature = (await api('/reports?scope=mine&target=feature', tester.token)).reports.map((item) => item.id);
  assert.ok(mineFeature.includes(ko.report.id) && mineFeature.includes(idea.id), 'Retours du testeur');
  assert.ok((await api('/reports?scope=queue&target=feature', admin.token)).reports.some((item) => item.id === ko.report.id));
  assert.ok(!(await api('/reports?scope=queue', admin.token)).reports.some((item) => item.target.kind === 'feature'),
    'File des signalements sans les retours de test');
  await v4Hidden(`/reports/${ko.report.id}`, staffToken, { statuses: [403, 404] });
  await v4Hidden('/reports?scope=queue&target=feature', staffToken, { statuses: [403] });
  await v4Hidden('/reports?scope=mine&target=feature', plain.token, { statuses: [403] });
  let mine = await api('/tests/me', tester.token);
  assert.deepEqual(Object.fromEntries(mine.results.map((item) => [item.featureId, item.verdict])), { [working]: 'ok', [feature]: 'ko' });

  // 5. Administration : prise en charge, réponse, « Corrigé » : la fonctionnalité repasse « à retester » chez le testeur.
  await post(`/reports/${ko.report.id}/take`, admin.token, {});
  await post(`/reports/${ko.report.id}/reply`, admin.token, { text: 'Merci, nous regardons le menu sur téléphone.', clientId: randomUUID() });
  const fixed = await post(`/reports/${ko.report.id}/resolve`, admin.token, { resolution: 'fixed', text: 'Corrigé, merci de retester.' });
  assert.deepEqual([fixed.status, fixed.resolution], ['resolved', 'fixed']);
  mine = await api('/tests/me', tester.token);
  assert.equal(mine.results.find((item) => item.featureId === feature)?.verdict, 'retest', 'Corrigé : à retester');
  assert.equal(mine.results.find((item) => item.featureId === working)?.verdict, 'ok', 'Les autres verdicts restent');

  // 6. Avis sur un module (élève testeur) : non-testeur 403 ; note hors bornes 400 ; pris en compte ; remplacé, remis à lire.
  const module = contentA1.modules[0];
  const reviewBody = { moduleTitle: module.title, levelCode: 'A1', languageId: 'de', trackVersionId: trackA1.versionId, rating: 4,
    opinion: 'Module clair et progressif.', improvements: 'Plus d’exemples audio dans les dialogues.' };
  await put(`/tests/module-reviews/${module.id}`, plain.token, reviewBody, 403);
  await put(`/tests/module-reviews/${module.id}`, tester.token, { ...reviewBody, rating: 6 }, 400);
  const review = await put(`/tests/module-reviews/${module.id}`, tester.token, reviewBody);
  assert.deepEqual([review.moduleId, review.rating, review.improvements, review.handledAt], [module.id, 4, reviewBody.improvements, null]);
  await post(`/tests/module-reviews/${review.id}/handle`, tester.token, {}, 403);
  await post(`/tests/module-reviews/${randomUUID()}/handle`, admin.token, {}, 404);
  assert.ok((await post(`/tests/module-reviews/${review.id}/handle`, admin.token, {})).handledAt, 'Avis pris en compte');
  const replaced = await put(`/tests/module-reviews/${module.id}`, tester.token, { ...reviewBody, rating: 3 });
  assert.deepEqual([replaced.id, replaced.rating, replaced.handledAt], [review.id, 3, null], 'Avis remplacé et remis à lire');
  assert.equal((await api('/tests/me', tester.token)).reviews.find((item) => item.moduleId === module.id)?.rating, 3);
  const reviews = (await api(`/tests/module-reviews?moduleId=${module.id}`, admin.token)).reviews;
  assert.ok(reviews.some((item) => item.id === review.id && item.reviewer?.id === tester.id), 'Avis lus par l’administration');
  await api('/tests/module-reviews', tester.token, { status: 403 });

  // 7. Synthèse et cloche de l'administration.
  const overview = await api('/tests/overview', admin.token);
  const row = overview.features.find((item) => item.featureId === feature);
  assert.ok(row && row.retest >= 1 && row.ideasOpen >= 2, 'Synthèse par fonctionnalité');
  assert.ok(overview.testers.some((item) => item.testerId === tester.id && item.ok >= 1 && item.retest >= 1 && item.reviews >= 1),
    'Synthèse par testeur');
  assert.ok(overview.modules.some((item) => item.moduleId === module.id && item.unhandled >= 1), 'Synthèse par module');
  await api('/tests/overview', tester.token, { status: 403 });
  assert.ok(todoCount(await bell(admin.token), 'tests') >= 1, 'Compte « tests » dans la cloche de l’administration');

  // EVO-133 : qui a marqué quoi. Verdict courant du testeur nommé et daté ; historique : « Ne marche pas » du testeur
  // puis « à retester » signé de l'administrateur qui a corrigé ; réservé à l'administration ; fonctionnalité hors motif refusée par la passerelle (404).
  {
    const marks = await api(`/tests/features/${encodeURIComponent(feature)}/results`, admin.token);
    const current = marks.results.find((item) => item.tester.id === tester.id);
    assert.deepEqual([marks.featureId, current?.verdict, Boolean(current?.tester.name), Boolean(Date.parse(current?.updatedAt))],
      [feature, 'retest', true, true], 'Verdict courant nommé et daté');
    const changes = marks.history.filter((item) => item.tester.id === tester.id).map((item) => [item.verdict, item.changedBy?.id ?? null]);
    assert.deepEqual(changes.slice(0, 2), [['retest', admin.id], ['ko', tester.id]], 'Historique : à retester par l’administrateur, marque du testeur');
    assert.ok((await api(`/tests/features/${encodeURIComponent(working)}/results`, admin.token)).history
      .some((item) => item.tester.id === tester.id && item.verdict === 'ok'), '« Ça marche » dans l’historique');
    await api(`/tests/features/${encodeURIComponent(feature)}/results`, tester.token, { status: 403 });
    await api('/tests/features/vitrine.langues/results', admin.token, { status: 404 });
    console.log('Recette « qui a marqué quoi » (EVO-133) réussie · verdict nommé et daté, historique avec l’auteur du « à retester ».');
  }

  // 8. Invitation d'un professeur testeur : compte de test et testeur ; inviteur non testeur : vrai compte.
  const testerTeacher = await createStaff('v5-prof-testeur', 'teacher');
  await put('/me/teacher-profile', testerTeacher.token, { languages: ['de'], levels: ['A1', 'A2'], gradingDelayHours: 48, maxLearners: 10,
    bio: 'Professeur de recette pour les testeurs, attentif aux débutants et aux séances courtes et régulières.',
    acceptingNewStudents: true, courseCreationMode: 'self' });
  await testing(testerTeacher.id, { tester: true, testAccount: false });
  const inviteeEmail = `v5-invite-${suffix}@example.org`;
  const invitation = await post('/invitations', testerTeacher.token, { email: inviteeEmail, displayName: 'Recette v5-invité', role: 'learner' }, 201);
  assert.equal(invitation.testAccount, true, 'Invitation d’un testeur : compte de test');
  const invitee = await api('/me', await followInvited(inviteeEmail));
  // EVO-134 (d) : compte de test invité par un testeur, validé par l'administration avant d'ouvrir.
  assert.equal(lastInvited?.invitedBy?.kind, 'tester', 'Testeur invité : validé par l’administration');
  assert.deepEqual([invitee.tester, invitee.testAccount], [true, true], 'Invité d’un testeur : compte de test et testeur');
  assert.equal((await api('/invitations', testerTeacher.token)).find((item) => item.email === inviteeEmail)?.testAccount, true);

  // 9. Professeur compte de test : absent de l'annuaire des vrais comptes, listé pour un testeur ; indicateurs à part.
  await runJob();
  const onboardedBefore = (await kpis()).teacherOnboarding.teachers;
  const ids = async (token) => (await api('/teachers', token)).teachers;
  assert.ok((await ids(plain.token)).some((item) => item.id === testerTeacher.id && item.testAccount === false), 'Vrai compte : listé');
  // Comptes ayant accepté l'analyse : seul le marquage « compte de test » écarte ce professeur des indicateurs.
  consentAll();
  const excludedBeforeMark = (await kpis()).testAccountsExcluded;
  await testing(testerTeacher.id, { tester: true, testAccount: true });
  assert.ok(!(await ids(plain.token)).some((item) => item.id === testerTeacher.id), 'Compte de test : masqué des vrais comptes');
  assert.ok((await ids(tester.token)).some((item) => item.id === testerTeacher.id && item.testAccount === true), 'Listé pour un testeur');
  await post('/teacher-requests', plain.token, { teacherId: testerTeacher.id }, 409);
  const after = await kpis();
  assert.equal(after.testAccountsExcluded, excludedBeforeMark + 1, 'Le professeur marqué compte de test sort des indicateurs');
  assert.equal(after.teacherOnboarding.teachers, onboardedBefore - 1, 'Le professeur de test sort des indicateurs');

  // 10. Avis : « Vous êtes testeur », réponse et « à retester » vers l'espace Tests ; retrait du testeur.
  await runJob();
  await runJob('notifications');
  const notices = await v3Notices(tester.token);
  assert.ok(notices.some((item) => item.kind === 'tester_granted' && item.link === '/espace/tests'), 'Avis « Vous êtes testeur »');
  assert.ok(notices.some((item) => item.kind === 'report_resolved' && item.link?.startsWith('/espace/tests')), 'Avis « à retester »');
  const removed = await testing(tester.id, { tester: false, testAccount: false });
  assert.deepEqual([removed.user.tester, removed.user.testerSince ?? null], [false, null]);
  await api('/tests/me', tester.token, { status: 403 });
  console.log('Recette des testeurs réussie · marquage par l’administration, verdicts, retours et idées hors débit (rejeu, plafond), '
    + 'listes séparées, « Corrigé » à retester, avis sur un module (remplacé, remis à lire), synthèse, cloche, invitation d’un '
    + 'testeur en compte de test, masquage dans l’annuaire, indicateurs à part, avis et retrait.');
}

// Avis et notes (EVO-091) : avis libres (débit du jour, rejeu), invitations à noter décidées par le serveur, notes des
// contenus (motifs, commentaire lié, source de l'invitation), note de recommandation (posée dès la première visite en
// recette), boîte de réception de l'administration (réponse, « traité », réouverture), avis à l'auteur, cloche, indicateurs.
{
  const rater = await v4Learner('v6-avis');
  const other = await v4Learner('v6-avis-tiers');
  const module = contentA1.modules[0];
  const newFeedback = (token, body, status = 201) => post('/feedback', token, { clientId: randomUUID(), ...body }, status);

  // 1. Avis libres : 201 puis 200 au rejeu ; rubrique exigée (400) et de son profil (403) ; 5 par jour (409) ; lu par son auteur.
  const appBody = { kind: 'app', text: 'LinguaKlar m’aide à réviser chaque jour.', clientId: randomUUID() };
  const appItem = await post('/feedback', rater.token, appBody, 201);
  assert.deepEqual([appItem.kind, appItem.status, appItem.author, appItem.testAccount, appItem.replies],
    ['app', 'new', null, false, []], 'Avis servi à son auteur : sans auteur ni drapeau');
  assert.equal((await post('/feedback', rater.token, appBody, 200)).id, appItem.id, 'Avis rejoué : le même');
  await newFeedback(rater.token, { kind: 'feature', text: 'Très pratique.' }, 400);
  await newFeedback(rater.token, { kind: 'feature', area: 'teacher.planning', text: 'Très pratique.' }, 403);
  await newFeedback(rater.token, { kind: 'app', text: '   ' }, 400);
  const featureItem = await newFeedback(rater.token, { kind: 'feature', area: 'learner.cartes', screen: '/espace/cartes',
    text: 'Les cartes sont lentes à charger.' });
  assert.deepEqual([featureItem.area, featureItem.screen], ['learner.cartes', '/espace/cartes']);
  for (let n = 3; n <= 5; n++) await newFeedback(rater.token, { kind: 'app', text: `Avis numéro ${n}.` });
  await newFeedback(rater.token, { kind: 'app', text: 'Un avis de trop.' }, 409);
  assert.equal((await api(`/feedback/${appItem.id}`, rater.token)).id, appItem.id);
  await api(`/feedback/${appItem.id}`, other.token, { status: 404 });

  // 2. Invitations décidées par le serveur : une fois par contenu, jamais un cours, ask false (jamais 403) pour qui ne note pas.
  const promptBody = { targetKind: 'module', targetRef: module.id };
  // EVO-127 : la décision porte aussi `retryAfter` (null ici).
  assert.deepEqual(await post('/feedback/prompts', rater.token, promptBody),
    { ask: true, promptKey: `module:${module.id}`, retryAfter: null });
  assert.deepEqual(await post('/feedback/prompts', rater.token, promptBody), { ask: false, promptKey: null, retryAfter: null },
    'Une fois par contenu');
  assert.equal((await post('/feedback/prompts', rater.token, { targetKind: 'course', targetRef: 'de-a1' })).ask, false,
    'Jamais un cours');
  assert.equal((await post('/feedback/prompts', teacher.token, promptBody)).ask, false, 'Professeur : pas un module');
  await post('/feedback/prompts', rater.token, { targetKind: 'lesson', targetRef: 'hallo' }, 400);

  // 3. Notes : motifs pour 3 ou moins, droit de noter, une note par contenu (modifiable), source de l'invitation, commentaire lié.
  const ratingPath = `/feedback/ratings/module/${module.id}`;
  const ratingBody = { title: module.title, levelCode: 'A1', languageId: 'de', trackVersionId: trackA1.versionId, rating: 2,
    reasons: ['audio', 'too_hard'], comment: 'Le son des dialogues est trop bas.' };
  await put(ratingPath, rater.token, { ...ratingBody, rating: 4 }, 400);
  await put(ratingPath, teacher.token, ratingBody, 403);
  const rated = await put(ratingPath, rater.token, ratingBody);
  assert.deepEqual([rated.targetRef, rated.rating, rated.reasons, rated.source, rated.comment],
    [module.id, 2, ['too_hard', 'audio'], 'prompt', ratingBody.comment], 'Note après une invitation : source prompt');
  assert.ok(rated.feedbackId, 'Commentaire : avis lié');
  const updated = await put(ratingPath, rater.token, { title: module.title, rating: 4 });
  assert.deepEqual([updated.rating, updated.reasons, updated.comment, updated.feedbackId, updated.levelCode, updated.source],
    [4, [], ratingBody.comment, rated.feedbackId, 'A1', 'prompt'], 'Note modifiée : commentaire, niveau et source gardés');
  assert.equal((await put('/feedback/ratings/exam/passage-a1-final', rater.token, { title: 'Examen final A1', rating: 5 })).source,
    'manual');
  await put('/feedback/ratings/feature/teacher.planning', rater.token, { title: 'Planning', rating: 5 }, 403);
  assert.equal((await put('/feedback/ratings/course/de-a1', teacher.token, { title: 'Allemand A1', rating: 5 })).rating, 5,
    'Professeur : note d’un cours');
  const mine = await api('/feedback/me', rater.token);
  assert.ok(mine.ratings.some((item) => item.targetRef === module.id && item.rating === 4), '« Mes retours » : ses notes');
  assert.ok(mine.items.some((item) => item.id === rated.feedbackId && item.kind === 'rating' && item.rating?.rating === 4),
    '« Mes retours » : le commentaire de sa note');
  assert.deepEqual([mine.nps.eligible, mine.nps.lastAnsweredAt], [true, null]);

  // 4. Note de recommandation : invitation dès la première visite (réglage de recette), 201 puis 200 au rejeu, 409 ensuite.
  const npsPrompt = await post('/feedback/prompts', other.token, { targetKind: 'nps' });
  assert.equal(npsPrompt.ask, true, 'Recommandation posée dès la première visite (FEEDBACK_NPS_FIRST_DAYS=0)');
  assert.match(npsPrompt.promptKey, /^nps:\d{4}-\d{2}-\d{2}$/);
  assert.equal((await post('/feedback/prompts', other.token, { targetKind: 'nps' })).ask, false, 'Puis dans 90 jours');
  const npsBody = { score: 9, comment: 'Je recommande LinguaKlar à mes amis.', clientId: randomUUID() };
  const nps = await post('/feedback/nps', other.token, npsBody, 201);
  assert.deepEqual([nps.score, nps.comment], [9, npsBody.comment]);
  assert.equal((await post('/feedback/nps', other.token, npsBody, 200)).id, nps.id, 'Réponse rejouée : la même');
  await post('/feedback/nps', other.token, { score: 7, clientId: randomUUID() }, 409);
  await post('/feedback/nps', admin.token, { score: 9, clientId: randomUUID() }, 403);
  assert.ok((await api('/feedback/me', other.token)).nps.lastAnsweredAt, 'Dernière réponse servie');

  // 5. Boîte de réception : administration seule (l'équipe : 403), filtres, auteur nommé, note liée et recommandation.
  await api('/feedback/inbox', rater.token, { status: 403 });
  await api('/feedback/inbox', staffToken, { status: 403 });
  await api('/feedback/inbox?status=open', admin.token, { status: 400 });
  const box = await api('/feedback/inbox?status=new&kind=feature&role=learner&area=learner.cartes', admin.token);
  assert.ok(box.items.some((item) => item.id === featureItem.id && item.author?.id === rater.id && item.testAccount === false),
    'Auteur nommé pour l’administration');
  assert.ok(box.counts.new >= 1 && typeof box.counts.handled === 'number');
  assert.ok((await api('/feedback/inbox?kind=rating&targetKind=module', admin.token)).items
    .some((item) => item.id === rated.feedbackId && item.rating?.targetRef === module.id), 'Note liée');
  assert.ok((await api('/feedback/inbox?kind=nps', admin.token)).items
    .some((item) => item.npsScore === 9 && item.author?.id === other.id), 'Note de recommandation liée');

  // 6. Réponse (rejeu sans doublon), « traité » (409 ensuite), réouverture (409 ensuite) ; réponses signées de l'équipe.
  const replyBody = { text: 'Merci, nous allons accélérer les cartes.', clientId: randomUUID() };
  await post(`/feedback/${featureItem.id}/reply`, rater.token, replyBody, 403);
  assert.equal((await post(`/feedback/${featureItem.id}/reply`, admin.token, replyBody)).replies.length, 1);
  assert.equal((await post(`/feedback/${featureItem.id}/reply`, admin.token, replyBody)).replies.length, 1, 'Réponse rejouée');
  const handledText = 'Les cartes se chargent deux fois plus vite.';
  assert.equal((await post(`/feedback/${featureItem.id}/handle`, admin.token, { text: handledText })).status, 'handled');
  await post(`/feedback/${featureItem.id}/handle`, admin.token, {}, 409);
  assert.equal((await post(`/feedback/${featureItem.id}/reopen`, admin.token, {})).status, 'new');
  await post(`/feedback/${featureItem.id}/reopen`, admin.token, {}, 409);
  await post(`/feedback/${randomUUID()}/handle`, admin.token, {}, 404);
  const seen = await api(`/feedback/${featureItem.id}`, rater.token);
  assert.deepEqual(seen.replies.map((item) => [item.kind, item.author]),
    [['reply', 'L’équipe LinguaKlar'], ['handled', 'L’équipe LinguaKlar']], 'Réponses signées de l’équipe');
  assert.equal((await api(`/feedback/${featureItem.id}`, admin.token)).author?.id, rater.id);

  // 7. Avis à l'auteur vers « Mes retours » ; catégorie « feedback » masquable.
  const link = `/espace/mes-retours?retour=${featureItem.id}`;
  const notices = await v3Notices(rater.token);
  assert.ok(notices.some((item) => item.kind === 'feedback_answered' && item.link === link), 'Avis : réponse de l’équipe');
  assert.ok(notices.some((item) => item.kind === 'feedback_handled' && item.link === link
    && item.title === 'Vous avez dit, nous avons fait' && item.body === handledText), 'Avis : « Vous avez dit, nous avons fait »');
  assert.deepEqual((await put('/notifications/settings', rater.token, { muted: ['feedback'] })).muted, ['feedback']);
  assert.ok(!(await v3Notices(rater.token)).some((item) => item.kind.startsWith('feedback_')), 'Catégorie « feedback » masquée');
  await put('/notifications/settings', rater.token, { muted: [] });

  // 8. Cloche, notes d'un contenu et indicateurs (administration seule).
  const todo = (await bell(admin.token)).todo.find((item) => item.kind === 'feedback');
  assert.ok(todo && todo.count >= 1 && todo.link === '/espace/avis?onglet=boite' && typeof todo.detail?.lowRated === 'number',
    'Avis à traiter dans la cloche de l’administration');
  assert.ok(!(await bell(rater.token)).todo.some((item) => item.kind === 'feedback'));
  consentAll(); // Le résumé des notes, comme les indicateurs, écarte les comptes sans accord à l'analyse.
  const ratings = await api(`/feedback/ratings?targetKind=module&targetRef=${module.id}`, admin.token);
  assert.ok(ratings.items.some((item) => item.rater?.id === rater.id && item.rating === 4 && item.comment === ratingBody.comment));
  assert.ok(ratings.summary.count >= 1 && ratings.summary.distribution.length === 5 && ratings.summary.reasons.length === 6);
  await api(`/feedback/ratings?targetKind=module&targetRef=${module.id}`, rater.token, { status: 403 });
  const kpis = await api('/feedback/kpis', admin.token);
  assert.ok(kpis.ratingsByKind.find((item) => item.targetKind === 'module')?.count >= 1, 'Notes des modules');
  assert.ok(kpis.promptFunnel.shown >= 2 && kpis.promptFunnel.answered >= 2, 'Invitations montrées et suivies');
  assert.ok(kpis.nps.responses >= 1 && kpis.inbox.new >= 1);
  assert.deepEqual(kpis.alertRule, { below: 3, minCount: 5 });
  assert.equal(typeof kpis.testAccountsExcluded, 'number');
  await api('/feedback/kpis?from=2020-01-01', admin.token, { status: 400 });
  await api('/feedback/kpis', staffToken, { status: 403 });
  console.log('Recette des avis et notes réussie · avis libres (rejeu, 5 par jour), invitations décidées par le serveur, notes '
    + '(motifs, commentaire lié, source), recommandation (rejeu, 80 jours), boîte de réception (réponse, « traité », '
    + 'réouverture), avis à l’auteur masquables, cloche, notes d’un contenu et indicateurs.');
}

// --- Accord à l'analyse d'utilisation (plan des écoles §9) ------------------------------------------------------------
// Facultatif, non donné par défaut, donné ou retiré à tout moment ; sans lui, le compte sort des indicateurs ; exporté.
{
  const excluded = async () => (await api('/tracking/kpis' + horizon, admin.token)).testAccountsExcluded;
  const person = await v4Learner('accord-analyse');
  assert.deepEqual((await api('/me', person.token)).analyticsConsent, { granted: false, decidedAt: null },
    'Pas d’accord par défaut');
  const before = await excluded();
  const granted = await put('/me/analytics-consent', person.token, { granted: true });
  assert.equal(granted.granted, true);
  assert.ok(!Number.isNaN(Date.parse(granted.decidedAt)), 'Accord daté');
  assert.equal(await excluded(), before - 1, 'Accord : le compte entre dans les indicateurs');
  assert.deepEqual(await put('/me/analytics-consent', person.token, { granted: true }), granted, 'Rejoué : date inchangée');
  const withdrawn = await put('/me/analytics-consent', person.token, { granted: false });
  assert.equal(withdrawn.granted, false);
  assert.equal(await excluded(), before, 'Retrait : le compte sort des indicateurs');
  await put('/me/analytics-consent', person.token, { granted: 'oui' }, 400);
  await put('/me/analytics-consent', person.token, { granted: true, autre: 1 }, 400);
  const download = await fetch(gateway + '/api/v1/me/export', { headers: { Authorization: `Bearer ${person.token}` },
    signal: AbortSignal.timeout(20_000) });
  assert.equal(download.status, 200);
  const exported = JSON.stringify(await download.json());
  assert.ok(exported.includes('"analyticsConsent":false') && exported.includes('"analyticsConsentAt":"'),
    'L’export contient l’accord et la date de la dernière décision');
  console.log('Recette de l’accord à l’analyse réussie · non donné par défaut, donné puis retiré (indicateurs), rejeu, '
    + 'champs contrôlés, export.');
}

// --- Écoles, Apprentissage et Évaluations (EVO-098, plan écoles §2 et §5) ---------------------------------------
// Le professeur A crée l'école (principal) ; le professeur B la rejoint ; l'élève y entre par une demande acceptée par A,
// qui devient son référent. B lit le parcours, corrige une mission et voit l'avancement ; seules les décisions du référent
// (attribution, validation du planning, contrat) lui sont refusées (403 « Seul le professeur référent de l’élève … »).
{
  // Statut de création non figé par le plan (§3 : « → SchoolDetail ») : 200 ou 201.
  const created = async (path, token, body) => {
    const response = await fetch(gateway + '/api/v1' + path, { method: 'POST', body: JSON.stringify(body),
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(12_000) });
    const content = await response.json().catch(() => ({}));
    assert.ok([200, 201].includes(response.status), `POST ${path} · ${response.status} ${content.message ?? ''}`);
    return content;
  };
  /** 403 avec le message attendu. */
  const refusedWith = async (path, token, body, message) => {
    const response = await fetch(gateway + '/api/v1' + path, { method: 'POST', body: JSON.stringify(body),
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(12_000) });
    assert.equal(response.status, 403, `POST ${path} refusé au professeur de l’école`);
    assert.equal((await response.json()).message, message);
  };
  const principal = await createStaff('ecole-a', 'teacher');
  const colleague = await createStaff('ecole-b', 'teacher');
  const school = await created('/schools', principal.token, { name: `École de recette ${suffix}`,
    description: 'École de la recette des droits des professeurs.' });
  assert.ok(school.id, 'École créée');
  await post(`/schools/${school.id}/requests`, colleague.token, { message: 'Je rejoins l’équipe.' }, 201);
  await created(`/schools/${school.id}/requests/${colleague.id}/accept`, principal.token, {});
  const pupil = await v4Learner('ecole-eleve');
  await post(`/schools/${school.id}/requests`, pupil.token, {}, 201);
  await created(`/schools/${school.id}/requests/${pupil.id}/accept`, principal.token, {});
  assert.equal((await api('/me/teacher', pupil.token))?.id, principal.id, 'Le professeur qui accepte devient le référent');

  // Décisions du plan : référent seulement.
  // Version A1 en cours : celle de `goalFor` (début de recette) n'est plus proposée depuis l'import des contenus.
  const schoolGoal = goalFor(pupil.id, { trackVersionId: trackA1.versionId });
  await refusedWith('/learning/enrollments', colleague.token, schoolGoal,
    'Seul le professeur référent de l’élève lui attribue un parcours.');
  const enrollment = await post('/learning/enrollments', principal.token, schoolGoal, 201);
  // Comme le parcours A1 de contenu : un module acquis, pour que le programme tienne dans le mois intensif.
  await put(goalPath(enrollment.id, 'starting-point'), principal.token, { acquiredModules: ['a1-hallo'] });
  const schoolProposal = await api(goalPath(enrollment.id, 'proposal'), principal.token);
  assert.equal(schoolProposal.overflowCount, 0, 'Le programme de l’élève de l’école tient dans le mois intensif');
  await refusedWith(goalPath(enrollment.id, 'proposal/validate'), colleague.token, { number: schoolProposal.number },
    'Seul le professeur référent de l’élève valide son parcours.');
  await post(goalPath(enrollment.id, 'proposal/validate'), principal.token, { number: schoolProposal.number });

  // Lecture : B lit le parcours de l'élève, sans aucun droit de décision ; un professeur hors de l'école est refusé.
  const seen = await api(`/learning/path?learnerId=${pupil.id}`, colleague.token);
  assert.equal(seen.id, (await api('/learning/path', pupil.token)).id, 'B lit le parcours de l’élève de son école');
  assert.ok(Object.values(seen.permissions).every((allowed) => allowed === false), 'Aucune décision proposée à B');
  await api(`/learning/path?learnerId=${pupil.id}`, otherTeacher.token, { status: 403 });

  // Contrat : l'avenant de l'élève attend son référent ; B ne le voit pas dans ses contrats à décider et ne le valide pas.
  const amendment = await post(`/learning/paths/${seen.id}/contracts`, pupil.token, { targetLevel: seen.targetLevel,
    targetDate: seen.targetDate, weeklyMinutes: seen.contract.current.terms.weeklyMinutes, availability: seen.availability }, 201);
  assert.equal(amendment.status, 'pending_teacher');
  assert.ok(!(await api('/learning/contracts/pending', colleague.token)).some((item) => item.pathId === seen.id));
  assert.ok((await api('/learning/contracts/pending', principal.token)).some((item) => item.pathId === seen.id));
  await refusedWith(`/learning/paths/${seen.id}/contracts/${amendment.number}/accept`, colleague.token, {},
    'Seul le professeur référent de l’élève valide ou refuse son contrat.');
  await refusedWith(`/learning/paths/${seen.id}/contracts`, colleague.token, { targetLevel: seen.targetLevel,
    targetDate: seen.targetDate, weeklyMinutes: seen.weeklyMinutes }, 'Seul le professeur référent de l’élève lui propose un contrat ou un avenant.');
  const accepted = await post(`/learning/paths/${seen.id}/contracts/${amendment.number}/accept`, principal.token, { note: 'Validé.' });
  assert.equal(accepted.contract.current?.number, amendment.number, 'Le référent valide le contrat');

  // Correction : la mission, adressée au référent, figure dans la file de B, qui la corrige.
  const mission = await sendMission({ api, token: pupil.token, upload: uploadRecording(pupil.token),
    open: { trackVersionId: trackA1.versionId, activityId: missionA1.id } });
  assert.deepEqual([mission.status, mission.reviewerKind], ['submitted', 'teacher']);
  assert.ok((await api('/assessments/reviews', colleague.token)).some((item) => item.id === mission.id), 'File de B');
  await api(`/assessments/missions/${mission.id}`, otherTeacher.token, { status: 403 });
  assert.ok((await api(`/assessments/missions/${mission.id}`, colleague.token)).canReview, 'B peut corriger');
  const reviewed = await post(`/assessments/missions/${mission.id}/review`, colleague.token,
    { decision: 'validated', comment: 'Très bien, continue.' });
  assert.equal(reviewed.review?.decision, 'validated');
  // Journal « qui a fait quoi » : chaque action porte son auteur.
  assert.equal(localQuery(local.container, `select actor_id from assessment.outbox_events
    where type = 'assessment.mission_reviewed' and subject_id = '${mission.id}';`), colleague.id, 'Retour signé par B');
  assert.equal(localQuery(local.container, `select actor_id from learning.outbox_events
    where type = 'learning.contract_accepted' and subject_id = '${seen.id}:${amendment.number}';`), principal.id);
  assert.notEqual(localQuery(local.container, `select count(*) from learning.outbox_events where type = 'learning.plan_validated'
    and learner_id = '${pupil.id}' and actor_id = '${principal.id}';`), '0', 'Planning validé signé par A');

  // Avancement interne pour le classement (Suivi, secret interne) : parcours en cours seulement.
  const progressUrl = `${learningInternal}/v1/internal/learning/progress`;
  const internal = { 'X-Linguacap-Internal': internalSecret, 'X-Linguacap-Actor': colleague.id };
  const progress = await json(progressUrl, { method: 'POST', headers: internal,
    body: { learnerIds: [pupil.id, otherTeacher.id, randomUUID()] } });
  assert.equal(progress.length, 1, 'Seuls les élèves avec un parcours en cours');
  assert.deepEqual([progress[0].learnerId, progress[0].startLevel, progress[0].targetLevel, progress[0].sessionsDone],
    [pupil.id, seen.startLevel, seen.targetLevel, 0]);
  assert.ok(progress[0].sessionsPlanned > 0 && progress[0].progressPercent === 0);
  await json(progressUrl, { method: 'POST', body: { learnerIds: [pupil.id] }, status: 403 });
  await json(progressUrl, { method: 'POST', headers: internal, status: 400,
    body: { learnerIds: Array.from({ length: 501 }, () => randomUUID()) } });
  console.log('Recette des écoles (Apprentissage, Évaluations) réussie · le professeur de l’école lit le parcours, corrige la '
    + 'mission et ne décide rien (attribution, planning, contrat : 403) ; le référent décide ; auteurs dans les événements ; '
    + 'avancement interne.');
}

// --- Écoles dans Suivi (EVO-099 à EVO-101) : fil, messages entre élèves, camarades, classement, journal ------------------
// L'école est créée par les routes d'Identités (plan §3) : un principal, un professeur, deux élèves de 15 ans ou plus et un
// élève de moins de 15 ans. Suivi projette ces événements (rattrapés à la lecture, toutes les 2 s au plus) : les premières
// lectures sont donc réessayées un court instant.
{
  /** Réponse brute d'une route : statut et corps (message des refus). */
  const raw = async (path, token, { method = 'GET', body } = {}) => {
    const response = await fetch(gateway + '/api/v1' + path, {
      method, headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(12_000),
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  /** Écriture d'Identités dont le statut de réussite (200, 201 ou 204) n'est pas fixé par le plan. */
  const done = async (path, token, body = {}, method = 'POST') => {
    const result = await raw(path, token, { method, body });
    assert.ok([200, 201, 204].includes(result.status), `${method} ${path} : ${result.status} ${result.body?.message ?? ''}`);
    return result.body;
  };
  /** Réessaie une vérification le temps que Suivi rattrape les événements d'Identités (6 s au plus). */
  const eventually = async (check) => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await check();
      } catch (error) {
        if (attempt >= 20) throw error;
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    }
  };
  const expectStatus = async (path, token, status, options) => {
    const result = await raw(path, token, options);
    assert.equal(result.status, status, `${options?.method ?? 'GET'} ${path} · ${result.body?.message ?? ''}`);
    return result.body;
  };

  // 1. École : un principal (créateur), un professeur accepté, trois élèves acceptés par le professeur (référent).
  const principal = await createStaff('principal-ecole', 'teacher');
  const colleague = await createStaff('prof-ecole', 'teacher');
  const lea = await v4Learner('ecole-lea');
  const nora = await v4Learner('ecole-nora');
  const young = await v4Learner('ecole-jeune');
  const outsider = await v4Learner('ecole-dehors');
  const schoolName = `École de recette Suivi ${suffix}`;
  const created = await done('/schools', principal.token, { name: schoolName, description: 'École de la recette.' });
  const schoolId = created.id ?? created.school?.id;
  assert.match(schoolId ?? '', /^[0-9a-f-]{36}$/, 'École créée');
  await done(`/schools/${schoolId}/requests`, colleague.token, {});
  await done(`/schools/${schoolId}/requests/${colleague.id}/accept`, principal.token, {});
  for (const learner of [lea, nora, young]) {
    await done(`/schools/${schoolId}/requests`, learner.token, {});
    await done(`/schools/${schoolId}/requests/${learner.id}/accept`, colleague.token, {});
  }
  // Moins de 15 ans : mention posée par son référent (accord d'un parent).
  await done(`/learners/${young.id}/under-15`, colleague.token, { under15: true, parentalConsent: true }, 'PUT');
  const school = `/schools/${schoolId}`;

  // 2. Camarades : membres seulement ; « Prénom I. » ; l'élève de moins de 15 ans est un camarade comme les autres, à qui
  // l'on écrit (décision du 22/12/2026, EVO-129 : mêmes droits sociaux).
  const classmates = await eventually(async () => {
    const list = (await api(`${school}/classmates`, lea.token)).classmates;
    assert.equal(list.find((item) => item.learnerId === young.id)?.canMessage, true, 'Moins de 15 ans : message privé ouvert');
    return list;
  });
  assert.deepEqual(new Set(classmates.map((item) => item.learnerId)), new Set([lea.id, nora.id, young.id]));
  assert.equal(classmates.find((item) => item.me)?.learnerId, lea.id);
  assert.equal(classmates.find((item) => item.learnerId === nora.id)?.name, 'Recette E.', '« Prénom I. »');
  assert.equal(classmates.find((item) => item.learnerId === nora.id)?.canMessage, true);
  assert.equal(typeof classmates[0].weekPoints, 'number');
  await expectStatus(`${school}/classmates`, outsider.token, 403);
  assert.equal((await api(`${school}/classmates`, admin.token)).classmates.length, 3, 'L’administration lit aussi');

  // 3. Classement : membres seulement ; se retirer cache l'élève des autres, jamais de lui-même.
  const ranking = await api(`${school}/ranking?period=week`, lea.token);
  assert.deepEqual([ranking.schoolId, ranking.period, ranking.hidden, Array.isArray(ranking.rows)], [schoolId, 'week', false, true]);
  await expectStatus(`${school}/ranking`, outsider.token, 403);
  await expectStatus(`${school}/ranking?period=month`, lea.token, 400);
  assert.deepEqual(await put('/me/ranking', lea.token, { hidden: true }), { hidden: true });
  assert.ok(!(await api(`${school}/classmates`, nora.token)).classmates.some((item) => item.learnerId === lea.id),
    'Élève retiré : absent des camarades des autres');
  assert.ok((await api(`${school}/classmates`, lea.token)).classmates.some((item) => item.learnerId === lea.id && item.me),
    'Toujours visible de lui-même');
  assert.equal((await api(`${school}/ranking`, lea.token)).hidden, true);
  await put('/me/ranking', colleague.token, { hidden: true }, 403);
  assert.deepEqual(await put('/me/ranking', lea.token, { hidden: false }), { hidden: false });

  // 4. Fil de l'école : publier (rejeu), lire (membres), masquer (professeurs de l'école), signal « school ».
  const wallBody = { text: 'Qui révise le Perfekt samedi ?', clientId: randomUUID() };
  const wallPost = await post(`${school}/wall`, lea.token, wallBody, 201);
  assert.deepEqual([wallPost.authorName, wallPost.authorRole, wallPost.mine, wallPost.hidden], ['Recette E.', 'learner', true, false]);
  assert.equal((await post(`${school}/wall`, lea.token, wallBody, 200)).id, wallPost.id, 'Publication rejouée');
  assert.ok((await api(`${school}/wall`, nora.token)).posts.some((item) => item.id === wallPost.id && item.text === wallBody.text));
  // EVO-145 : publications non lues (celles des autres, 14 jours) sur l'onglet « École » ; lues jusqu'à la plus récente.
  assert.equal((await api(`${school}/wall`, lea.token)).unread, 0, 'Sa propre publication ne compte pas');
  assert.ok((await api(`${school}/wall`, nora.token)).unread >= 1, 'Publication nouvelle pour Nora');
  await post(`${school}/wall/read`, nora.token, {}, 400);
  await post(`${school}/wall/read`, outsider.token, { upTo: wallPost.id }, 403);
  assert.equal((await post(`${school}/wall/read`, nora.token, { upTo: wallPost.id }, 200)).unread, 0, 'Fil lu');
  assert.equal((await api(`${school}/wall`, nora.token)).unread, 0);
  assert.equal((await post(`${school}/wall/read`, admin.token, { upTo: wallPost.id }, 200)).unread, 0, 'Administration : rien à lire');
  await expectStatus(`${school}/wall`, outsider.token, 403);
  await post(`${school}/wall`, admin.token, { text: 'Bonjour', clientId: randomUUID() }, 403);
  await post(`${school}/wall/${wallPost.id}/hide`, nora.token, {}, 403);
  assert.equal((await post(`${school}/wall/${wallPost.id}/hide`, colleague.token, {})).hidden, true);
  const hiddenPost = (await api(`${school}/wall`, nora.token)).posts.find((item) => item.id === wallPost.id);
  assert.deepEqual([hiddenPost.hidden, hiddenPost.text], [true, 'Message masqué par la modération.']);
  assert.equal((await api(`${school}/wall`, principal.token)).posts.find((item) => item.id === wallPost.id)?.text, wallBody.text,
    'Les professeurs de l’école lisent la publication masquée');

  // 5. Messages entre élèves : deux élèves de 15 ans ou plus, puis avec l'élève de moins de 15 ans (mêmes droits depuis le
  // 22/12/2026, EVO-129).
  const peerBody = { text: 'On révise ensemble samedi ?', clientId: randomUUID() };
  const peerMessage = await post(`/peers/${nora.id}/messages`, lea.token, peerBody, 201);
  assert.equal((await post(`/peers/${nora.id}/messages`, lea.token, peerBody, 200)).id, peerMessage.id, 'Message rejoué');
  const noraThreads = (await api('/peers/threads', nora.token)).threads;
  assert.deepEqual(noraThreads.map((item) => [item.learnerId, item.unread, item.canWrite]), [[lea.id, 1, true]]);
  assert.equal((await post(`/peers/${lea.id}/read`, nora.token, { upTo: peerMessage.id })).unread, 0);
  assert.equal((await api(`/peers/${lea.id}/messages`, nora.token)).messages.at(-1)?.text, peerBody.text);
  // EVO-145 : « … est en train d'écrire » entre camarades (conversation peer:<élève qui écrit>), jamais hors de l'école.
  assert.equal((await raw('/messages/typing', lea.token, { method: 'POST', body: { peerId: nora.id } })).status, 204);
  assert.equal((await raw('/messages/typing', lea.token, { method: 'POST', body: { peerId: outsider.id } })).status, 403);
  const toYoung =await raw(`/peers/${young.id}/messages`, lea.token, { method: 'POST',
    body: { text: 'Salut', clientId: randomUUID() } });
  assert.equal(toYoung.status, 201, 'Message à un élève de moins de 15 ans');
  const fromYoung = await raw(`/peers/${lea.id}/messages`, young.token, { method: 'POST',
    body: { text: 'Salut', clientId: randomUUID() } });
  assert.equal(fromYoung.status, 201, 'Message d’un élève de moins de 15 ans');
  assert.ok((await api('/peers/threads', young.token)).threads.some((item) => item.learnerId === lea.id && item.canWrite),
    'Conversation ouverte pour l’élève de moins de 15 ans');
  await expectStatus(`/peers/${outsider.id}/messages`, lea.token, 403, { method: 'POST',
    body: { text: 'Salut', clientId: randomUUID() } });
  await expectStatus('/peers/threads', colleague.token, 403);
  // Signalement par Nora : l'administration lit le message en entier.
  const peerReport = await post('/reports', nora.token, { category: 'inappropriate', clientId: randomUUID(),
    text: 'Message déplacé.', target: { kind: 'peer_message', peerMessageId: peerMessage.id } }, 201);
  assert.equal((await api(`/reports/${peerReport.id}`, admin.token)).target.messageText, peerBody.text);
  assert.equal((await api(`/reports/${peerReport.id}`, nora.token)).target.messageText, null);

  // 6. Fil du professeur : le principal (non référent) écrit à Léa ; son message porte le nom de l'école.
  const message = await eventually(() => post(`/messages/threads/${lea.id}/teacher`, principal.token,
    { text: 'Bravo pour ta régularité !', clientId: randomUUID() }, 201));
  const leaThread = await api(`/messages/threads/${lea.id}/teacher`, lea.token);
  assert.equal(leaThread.messages.find((item) => item.id === message.id)?.authorSchoolName, schoolName,
    '« Prénom Nom · École »');

  // 7. Journal de l'école (ses professeurs), historique de l'élève, journal de l'administration ; jamais un élève.
  const entry = (page) => page.entries.find((item) => item.action === 'tracking.message_sent' && item.actor.id === principal.id
    && item.learner?.id === lea.id);
  const schoolEntry = entry(await api(`${school}/journal?teacherId=${principal.id}`, colleague.token));
  assert.deepEqual([schoolEntry?.actor.name, schoolEntry?.actor.schoolName, schoolEntry?.summary, schoolEntry?.school?.name],
    ['Recette principal-ecole', schoolName, 'a envoyé un message', schoolName], 'Nom du professeur et de l’école');
  assert.ok(!JSON.stringify(schoolEntry).includes('Bravo'), 'Jamais le texte d’un message');
  assert.ok((await api(`${school}/journal`, principal.token)).entries.some((item) => item.action === 'tracking.wall_hidden'
    && item.actor.id === colleague.id), 'Masquage du fil au journal de l’école');
  await expectStatus(`${school}/journal`, lea.token, 403);
  assert.ok(entry(await api(`/learners/${lea.id}/history`, colleague.token)), 'Historique de l’élève');
  await expectStatus(`/learners/${lea.id}/history`, outsider.token, 403);
  assert.ok(entry(await api(`/admin/journal?actorId=${principal.id}`, admin.token)), 'Journal de l’administration');
  await expectStatus('/admin/journal', colleague.token, 403);
  await expectStatus('/admin/journal?type=Bizarre', admin.token, 400);

  // 8. Supra administrateur : ses actions ne figurent jamais au journal (recette : rang posé en base s'il n'y en a pas).
  if (!localQuery(local.container, "select id from identity.profiles where admin_rank = 'super' limit 1;")) {
    const supra = await createStaff('supra-ecole', 'admin');
    localSql(local.container, `update identity.profiles set admin_rank = 'super' where id = '${supra.id}';`);
    // Première lecture dans Suivi : son rang y est projeté aussitôt ; son message à l'élève n'est jamais tracé.
    await api('/notifications/summary', supra.token);
    await post(`/messages/threads/${lea.id}/team`, supra.token, { text: 'Bonjour de l’équipe.', clientId: randomUUID() }, 201);
    const adminJournal = await api(`/admin/journal?learnerId=${lea.id}`, admin.token);
    assert.ok(!adminJournal.entries.some((item) => item.actor.id === supra.id), 'Supra administrateur absent du journal');
    assert.equal(localQuery(local.container, `select count(*) from tracking.activity_log where actor_id = '${supra.id}';`), '0');
    localSql(local.container, `begin; select set_config('lingua.super_transfer', 'on', true);
      update identity.profiles set admin_rank = null where id = '${supra.id}'; commit;`);
  } else {
    const existing = localQuery(local.container, "select id from identity.profiles where admin_rank = 'super' limit 1;");
    assert.equal(localQuery(local.container, `select count(*) from tracking.activity_log where actor_id = '${existing}';`), '0',
      'Supra administrateur absent du journal');
  }
  console.log('Recette des écoles (Suivi) réussie · camarades et classement réservés aux membres (retrait du classement), fil '
    + '(rejeu, masquage), messages entre élèves (ouverts aux moins de 15 ans, signalement lu par l’administration), '
    + 'message d’un professeur de l’école signé de l’école, journal de l’école, historique et journal de l’administration, '
    + 'supra administrateur absent.');
}

// --- Écoles, vague 2 (EVO-103 à EVO-106) ------------------------------------------------------------------------------
// Élèves rattachés à l'école de leur professeur, invitations de professeurs par le principal, annuaire avec l'école, avis
// et rappels. Les avis attendus des blocs EVO-103 à EVO-105 sont relevés par le bloc EVO-106, après un seul passage du
// suivi et des avis.
const v6 = { notices: [] };
/** Avis attendu (catégorie « school ») : destinataire, genre, libellé de l'assertion. */
const v6Expect = (account, kind, label) => v6.notices.push({ account, kind, label });
const v6Profile = { languages: ['de'], levels: ['A1', 'A2', 'B1'], gradingDelayHours: 48, maxLearners: 10,
  bio: 'Professeur d’allemand de la recette des écoles : j’accompagne les débutants jusqu’au B1 avec des séances régulières.',
  acceptingNewStudents: true, courseCreationMode: 'self' };
/** Professeur au questionnaire rempli, listé dans l'annuaire (sa première requête recopie son adresse dans Identités). */
const v6Teacher = async (label) => {
  const account = await createStaff(label, 'teacher');
  await put('/me/teacher-profile', account.token, v6Profile);
  return account;
};
/** École créée par un professeur, qui en devient le principal (201, SchoolDetail du principal). */
const v6School = async (principal, label) => {
  const name = `École de recette ${label} ${suffix}`;
  const created = await post('/schools', principal.token, { name, description: 'École de la recette, vague 2.' }, 201);
  return { ...created, name };
};

// Rattachement des élèves au professeur (EVO-103) : aperçu avant de créer ou de rejoindre une école ; à la création, à
// l'acceptation d'un professeur, à l'attribution d'un élève et à l'acceptation d'une demande de l'annuaire, l'élève entre
// dans l'école de son professeur (sa demande vers une autre école est annulée) ; il ne la quitte qu'en mettant fin à
// l'accompagnement ; le professeur qui part laisse ses élèves dans l'école, confiés au principal.
{
  const head = await v6Teacher('v6-rattache-principal');
  const second = await createStaff('v6-rattache-prof', 'teacher');
  const other = await createStaff('v6-rattache-autre', 'teacher');
  const first = await v4Learner('v6-rattache-eleve-1', head.id);
  const firstTwin = await v4Learner('v6-rattache-eleve-2', head.id);
  const seeker = await v4Learner('v6-rattache-annuaire');
  const pending = await v4Learner('v6-rattache-demande');
  const request = await post('/teacher-requests', seeker.token, { teacherId: head.id,
    message: 'Bonjour, je souhaite apprendre l’allemand avec vous.' }, 201);

  // 1. Aperçu (professeurs seulement) : ses deux élèves et la demande de l'annuaire en attente.
  assert.deepEqual(await api('/schools/join-impact', head.token), { learners: 2, pendingRequests: 1 });
  await api('/schools/join-impact', first.token, { status: 403 });

  // 2. Création : ses élèves entrent avec lui (via « teacher ») ; un seul événement de synthèse pour les avis groupés.
  const school = await v6School(head, 'rattachement');
  assert.deepEqual(new Set(school.learners.filter((item) => item.referentId === head.id).map((item) => item.id)),
    new Set([first.id, firstTwin.id]), 'Élèves du principal entrés avec lui');
  const firstMe = await api('/me', first.token);
  assert.deepEqual([firstMe.school?.id, firstMe.school?.role, firstMe.school?.status], [school.id, 'learner', 'active']);
  assert.equal(localQuery(local.container, `select data->>'count' from identity.outbox_events
    where type = 'identity.school_learners_attached' and subject_id = '${school.id}' and data->>'teacherId' = '${head.id}';`), '2');
  v6Expect(first, 'school_joined_with_teacher', 'Élève entré dans l’école avec son professeur');

  // 3. L'élève dont le référent enseigne dans l'école ne la quitte pas seul.
  assert.equal((await post(`/schools/${school.id}/leave`, first.token, {}, 409)).message,
    'Pour quitter l’école, mettez d’abord fin à l’accompagnement de votre professeur (Mon contrat).');

  // 4. Demande de l'annuaire acceptée par un professeur de l'école : l'élève y entre.
  await post(`/teacher-requests/${request.id}/accept`, head.token, {});
  const seekerMe = await api('/me', seeker.token);
  assert.deepEqual([seekerMe.teacherId, seekerMe.school?.id], [head.id, school.id], 'Demande de l’annuaire : l’élève rejoint l’école');
  v6Expect(seeker, 'school_joined_with_teacher', 'Élève de l’annuaire entré dans l’école');

  // 5. Professeur accepté : son élève entre avec lui ; la demande de cet élève vers une autre école est annulée.
  const elsewhere = await v6School(other, 'rattachement-bis');
  await post(`/schools/${elsewhere.id}/requests`, pending.token, {}, 201);
  await put(`/admin/users/${pending.id}/teacher`, admin.token, { teacherId: second.id });
  assert.equal((await api('/me', pending.token)).school?.status, 'pending', 'Référent hors de toute école : la demande reste');
  assert.deepEqual(await api('/schools/join-impact', second.token), { learners: 1, pendingRequests: 0 });
  await post(`/schools/${school.id}/requests`, second.token, {}, 201);
  const joined = await post(`/schools/${school.id}/requests/${second.id}/accept`, head.token, {});
  assert.ok(joined.learners.some((item) => item.id === pending.id && item.referentId === second.id), 'Élève entré avec son professeur');
  const pendingMe = await api('/me', pending.token);
  assert.deepEqual([pendingMe.school?.id, pendingMe.school?.status], [school.id, 'active']);
  assert.ok(!(await api('/schools/mine', other.token)).requests.some((item) => item.memberId === pending.id),
    'Demande vers l’autre école annulée');
  assert.equal(localQuery(local.container, `select count(*) from identity.outbox_events
    where type = 'identity.school_request_cancelled' and subject_id = '${elsewhere.id}'
      and data->>'reason' = 'joined_with_teacher' and data->>'memberId' = '${pending.id}';`), '1');
  v6Expect(second, 'school_learners_attached', 'Professeur prévenu : son élève a rejoint l’école');
  v6Expect(pending, 'school_joined_with_teacher', 'Élève entré avec son professeur accepté');

  // 6. Élève attribué à un professeur de l'école : il y entre.
  const assigned = await v4Learner('v6-rattache-attribue', second.id);
  assert.equal((await api('/me', assigned.token)).school?.id, school.id, 'Attribution à un professeur de l’école');
  v6Expect(assigned, 'school_joined_with_teacher', 'Élève attribué entré dans l’école');

  // 7. Fin de l'accompagnement : l'élève sort de l'école ; le principal et son ancien professeur sont prévenus.
  const released = await post('/me/teacher/leave', pending.token, {});
  assert.deepEqual([released.teacherId ?? null, released.school ?? null], [null, null], 'Fin de l’accompagnement : hors de l’école');
  v6Expect(head, 'school_learner_left', 'Principal prévenu de la sortie de l’élève');
  v6Expect(second, 'school_learner_left', 'Professeur prévenu de la sortie de son élève');

  // 8. Départ du professeur : son élève reste dans l'école, confié au principal ; l'élève et le principal sont prévenus.
  assert.deepEqual(await post(`/schools/${school.id}/leave`, second.token, {}), { left: true, schoolDeleted: false });
  const kept = await api('/me', assigned.token);
  assert.deepEqual([kept.teacherId, kept.school?.id], [head.id, school.id], 'Élève resté dans l’école, confié au principal');
  v6Expect(assigned, 'school_referent_changed', 'Élève prévenu de son nouveau professeur');
  v6Expect(head, 'school_referent_changed', 'Principal prévenu des élèves confiés');
  console.log('Recette du rattachement des élèves réussie · aperçu avant l’école, entrée avec le professeur (création, '
    + 'acceptation, attribution, annuaire), demande vers une autre école annulée, départ seul refusé, sortie par la fin de '
    + 'l’accompagnement, élèves gardés au départ du professeur.');
}

// Invitations de professeurs par le principal (EVO-104) : adresse inconnue (compte professeur ouvert directement dans
// l'école par le lien d'activation, administration prévenue), professeur inscrit sans école (invitation acceptée avec ses
// élèves, ou refusée), annulation, adresses refusées, retrait d'un membre par l'administration (droit « schools.manage »)
// et invitations dans la fiche de l'école.
{
  localSql(local.container, `update identity.profiles set admin_rank = null where admin_rank = 'chief';
    update identity.profiles set admin_rank = 'chief' where id = '${chief.id}';`);
  const principal = await v6Teacher('v6-invite-principal');
  const school = await v6School(principal, 'invitations');
  const invitations = `/schools/${school.id}/teacher-invitations`;
  const invite = (email, displayName, status = 201, token = principal.token) => post(invitations, token,
    { email, displayName }, status);

  // 1. Réservé au principal ; champs contrôlés.
  const freshEmail = `v6-invite-nouveau-${suffix}@example.org`;
  await invite(freshEmail, 'Professeur invité', 403, otherTeacher.token);
  await api(invitations, otherTeacher.token, { status: 403 });
  await invite('pas-une-adresse', 'Professeur invité', 400);
  await post(invitations, principal.token, { email: freshEmail, displayName: 'Professeur invité', role: 'teacher' }, 400);

  // 2. Adresse inconnue : lien d'activation ; EVO-134 (b) : le compte attend la validation de l'administration (l'école
  // reste en attente), puis s'ouvre professeur, membre actif de l'école.
  const fresh = await invite(freshEmail, 'Professeur invité');
  assert.deepEqual([fresh.kind, fresh.status, fresh.teacher, fresh.email], ['new_account', 'pending', null, freshEmail]);
  assert.ok(Date.parse(fresh.expiresAt) > Date.now() + 13 * 86_400_000, 'Invitation valable 14 jours');
  assert.equal((await invite(freshEmail, 'Professeur invité', 409)).message, 'Une invitation est déjà en attente pour cette adresse.');
  const freshToken = await followInvitation(freshEmail);
  // EVO-117 : la page d'activation lit l'école de l'invitation (nom, logo, couleur), même en attente de validation ; un
  // compte qui n'a pas été ouvert par une invitation n'en a pas (404).
  localSql(local.container, `update identity.schools set color = 'marine', logo_url = null where id = '${school.id}';`);
  const freshOrigin = await api('/me/invitation', freshToken);
  assert.deepEqual([freshOrigin.role, freshOrigin.school?.id, freshOrigin.school?.name, freshOrigin.school?.color,
    freshOrigin.school?.logoUrl, freshOrigin.awaitingApproval], ['teacher', school.id, school.name, 'marine', null, true],
  'EVO-117 : activation à l’image de l’école (sans logo : son nom et son initiale)');
  await api('/me/invitation', otherTeacher.token, { status: 404 });
  const freshWaiting = await api('/me', freshToken);
  assert.deepEqual([freshWaiting.access?.state, freshWaiting.access?.signup?.invitedBy?.kind, freshWaiting.school ?? null],
    ['pending_approval', 'school', null], 'Professeur invité par l’école : en attente de validation, hors de l’école');
  const freshReview = await invitedSignup(freshEmail);
  assert.deepEqual([freshReview?.role, freshReview?.invitedBy?.schoolName, freshReview?.invitedBy?.id],
    ['teacher', school.name, principal.id], 'Qui a invité qui : école et principal');
  assert.equal((await api(invitations, principal.token)).invitations.find((item) => item.id === fresh.id)?.status, 'pending');
  await post(`/admin/signups/${freshReview.id}/approve`, admin.token, {});
  const freshMe = await api('/me', freshToken);
  assert.deepEqual([freshMe.role, freshMe.school?.id, freshMe.school?.role, freshMe.school?.status],
    ['teacher', school.id, 'teacher', 'active'], 'Compte ouvert directement professeur de l’école');
  const opened = (await api(invitations, principal.token)).invitations.find((item) => item.id === fresh.id);
  assert.deepEqual([opened?.status, opened?.teacher?.id], ['accepted', freshMe.id]);
  v6Expect(principal, 'school_teacher_invitation_accepted', 'Principal prévenu du compte ouvert par son invitation');
  v6Expect(chief, 'school_teacher_invited', 'Administration prévenue du compte ouvert par une école');

  // 3. Professeur inscrit sans école : invitation dans l'application (« À traiter »), acceptée avec son élève.
  const known = await createStaff('v6-invite-inscrit', 'teacher');
  await api('/me', known.token);
  const knownLearner = await v4Learner('v6-invite-eleve', known.id);
  const asked = await invite(known.email, 'Recette v6-invite-inscrit');
  assert.deepEqual([asked.kind, asked.status, asked.teacher?.id], ['existing_teacher', 'pending', known.id]);
  const received = (await api('/me/school-invitations', known.token)).invitations;
  assert.deepEqual(received.map((item) => [item.id, item.school?.id, item.school?.principal?.id, item.invitedBy?.id]),
    [[asked.id, school.id, principal.id, principal.id]], 'Invitation reçue avec l’école et son principal');
  assert.equal(todoCount(await bell(known.token), 'school_invitations'), 1, '« À traiter » : invitation d’école en attente');
  await api('/me/school-invitations', knownLearner.token, { status: 403 });
  await post(`/me/school-invitations/${asked.id}/accept`, otherTeacher.token, {}, 404);
  const accepted = await post(`/me/school-invitations/${asked.id}/accept`, known.token, {});
  assert.equal(accepted.me?.role, 'teacher');
  assert.ok(accepted.learners.some((item) => item.id === knownLearner.id && item.referentId === known.id), 'Son élève entre avec lui');
  assert.equal((await api('/me', knownLearner.token)).school?.id, school.id);
  await post(`/me/school-invitations/${asked.id}/accept`, known.token, {}, 409);
  assert.equal(todoCount(await bell(known.token), 'school_invitations'), 0, 'Acceptée : plus rien à traiter');
  v6Expect(known, 'school_teacher_invitation', 'Professeur inscrit prévenu de l’invitation');
  v6Expect(principal, 'school_learners_attached', 'Principal prévenu des élèves entrés avec le professeur');
  v6Expect(knownLearner, 'school_joined_with_teacher', 'Élève entré avec son professeur invité');

  // 4. Refus ; adresses refusées (professeur déjà dans une école, autre rôle) ; annulation d'une adresse inconnue.
  const declining = await createStaff('v6-invite-refus', 'teacher');
  await api('/me', declining.token);
  const toDecline = await invite(declining.email, 'Recette v6-invite-refus');
  assert.deepEqual(await post(`/me/school-invitations/${toDecline.id}/decline`, declining.token, {}), { declined: true });
  assert.equal((await api(invitations, principal.token)).invitations.find((item) => item.id === toDecline.id)?.status, 'declined');
  v6Expect(principal, 'school_teacher_invitation_declined', 'Principal prévenu du refus');
  assert.equal((await invite(known.email, 'Recette v6-invite-inscrit', 409)).message, 'Ce professeur fait déjà partie d’une école.');
  assert.equal((await invite(knownLearner.email, 'Recette v6-invite-eleve', 409)).message,
    'Cette adresse n’est pas celle d’un professeur.');
  const cancelledEmail = `v6-invite-annule-${suffix}@example.org`;
  const toCancel = await invite(cancelledEmail, 'Professeur annulé');
  await post(`${invitations}/${toCancel.id}/cancel`, otherTeacher.token, {}, 403);
  assert.equal((await post(`${invitations}/${toCancel.id}/cancel`, principal.token, {})).status, 'cancelled');
  await post(`${invitations}/${toCancel.id}/cancel`, principal.token, {}, 409);
  await post(`${invitations}/${toCancel.id}/resend`, principal.token, {}, 409);
  assert.match((await api('/me', await openInvitation(cancelledEmail), { status: 403 })).message, /annulée/,
    'Invitation annulée : le lien d’activation ne vaut plus');

  // 5. Administration : invitations dans la fiche ; retrait d'un membre (motif obligatoire, droit « schools.manage »,
  // jamais le principal) ; l'élève du professeur retiré reste dans l'école, confié au principal.
  const detail = await api(`/admin/schools/${school.id}`, admin.token);
  assert.ok([fresh.id, asked.id, toDecline.id, toCancel.id].every((id) => detail.teacherInvitations.some((item) => item.id === id)),
    'Invitations de professeurs dans la fiche de l’administration');
  const remove = (memberId, token, body, status = 200) => post(`/admin/schools/${school.id}/members/${memberId}/remove`, token,
    body, status);
  assert.equal((await remove(known.id, admin.token, { reason: 'Recette.' }, 403)).message, 'Vous n’avez pas le droit de gérer les écoles.');
  await remove(known.id, chief.token, {}, 400);
  await remove(principal.id, chief.token, { reason: 'Recette.' }, 409);
  const removed = await remove(known.id, chief.token, { reason: 'Recette : retrait.' });
  assert.ok(!removed.teachers.some((item) => item.id === known.id), 'Professeur retiré par l’administration');
  assert.ok(removed.learners.some((item) => item.id === knownLearner.id && item.referentId === principal.id),
    'Son élève reste dans l’école, confié au principal');
  assert.equal(localQuery(local.container, `select count(*) from identity.outbox_events
    where type = 'identity.school_member_left' and subject_id = '${school.id}' and data->>'memberId' = '${known.id}'
      and data->>'admin' = 'true' and data->>'note' = 'Recette : retrait.';`), '1', 'Retrait par l’administration, motif interne');
  assert.ok(!(await remove(freshMe.id, chief.token, { reason: 'Recette : compte retiré.' })).teachers
    .some((item) => item.id === freshMe.id), 'Compte ouvert par une école retiré par l’administration');
  v6Expect(knownLearner, 'school_referent_changed', 'Élève prévenu de son nouveau professeur dans l’école');
  localSql(local.container, `update identity.profiles set admin_rank = null where id = '${chief.id}';`);
  console.log('Recette des invitations de professeurs réussie · adresse inconnue (compte ouvert dans l’école), professeur '
    + 'inscrit (« À traiter », acceptation avec ses élèves), refus, annulation (lien d’activation fermé), adresses refusées, '
    + 'fiche de l’administration, retrait par l’administration (élèves gardés).');
}

// Annuaire et écoles (EVO-105) : le professeur d'une école y figure avec le nom et le logo de son école ; il peut se
// retirer de la recherche (raison not_listed) ; l'élève qui le choisit rejoint l'école ; une école retirée de la
// recherche reste joignable par son code, jamais par la recherche ni par une inscription qui la choisit.
{
  const teacherOfSchool = await v6Teacher('v6-annuaire-ecole');
  const school = await v6School(teacherOfSchool, 'annuaire');
  const seeker = await v4Learner('v6-annuaire-eleve');
  const byCode = await v4Learner('v6-annuaire-code');
  const card = async () => (await api('/teachers', seeker.token)).teachers.find((item) => item.id === teacherOfSchool.id);

  // 1. Fiche de l'annuaire : nom (gardé pour la compatibilité) et objet de l'école.
  const listedCard = await card();
  assert.deepEqual([listedCard?.schoolName, listedCard?.school], [school.name,
    { id: school.id, name: school.name, logoUrl: null, color: 'sapin' }], 'École du professeur dans l’annuaire');
  const mine = await api('/me/directory-card', teacherOfSchool.token);
  assert.deepEqual([mine.listed, mine.reasons, mine.card?.school?.id], [true, [], school.id]);

  // 2. Retrait de la recherche (vrai par défaut) : absent de l'annuaire, raison not_listed ; un envoi sans le champ garde
  // le choix ; valeur non booléenne refusée.
  assert.equal((await api('/me', teacherOfSchool.token)).teacherProfile?.directoryListed, true, 'Listé par défaut');
  const unlisted = await put('/me/teacher-profile', teacherOfSchool.token, { ...v6Profile, directoryListed: false });
  assert.equal(unlisted.teacherProfile.directoryListed, false);
  assert.equal(await card(), undefined, 'Retiré de la recherche : absent de l’annuaire');
  assert.deepEqual((await api('/me/directory-card', teacherOfSchool.token)).reasons, ['not_listed']);
  assert.equal((await put('/me/teacher-profile', teacherOfSchool.token, v6Profile)).teacherProfile.directoryListed, false,
    'Envoi sans le champ : le choix est gardé');
  await put('/me/teacher-profile', teacherOfSchool.token, { ...v6Profile, directoryListed: 'non' }, 400);
  assert.equal((await put('/me/teacher-profile', teacherOfSchool.token, { ...v6Profile, directoryListed: true }))
    .teacherProfile.directoryListed, true);
  assert.ok(await card(), 'De nouveau dans l’annuaire');

  // 3. L'élève qui choisit ce professeur rejoint son école.
  const request = await post('/teacher-requests', seeker.token, { teacherId: teacherOfSchool.id,
    message: 'Bonjour, je souhaite apprendre avec vous dans votre école.' }, 201);
  await post(`/teacher-requests/${request.id}/accept`, teacherOfSchool.token, {});
  const seekerMe = await api('/me', seeker.token);
  assert.deepEqual([seekerMe.teacherId, seekerMe.school?.id, seekerMe.school?.role], [teacherOfSchool.id, school.id, 'learner'],
    'Élève de l’annuaire dans l’école de son professeur');
  v6Expect(seeker, 'school_joined_with_teacher', 'Élève prévenu qu’il rejoint l’école de son professeur');

  // 4. Réglage « listed » de l'école : absente des recherches (avec ou sans session), refusée à l'inscription qui la
  // choisit (avant la vérification anti-robot) ; son code d'invitation vaut toujours.
  const search = `?q=${encodeURIComponent(`annuaire ${suffix}`)}`;
  assert.ok((await api(`/public/schools${search}`)).some((item) => item.id === school.id), 'École listée par défaut');
  assert.equal((await put(`/schools/${school.id}/settings`, teacherOfSchool.token, { listed: false })).settings.listed, false);
  assert.ok(!(await api(`/public/schools${search}`)).some((item) => item.id === school.id), 'Absente de la recherche publique');
  assert.ok(!(await api(`/schools/search${search}`, byCode.token)).some((item) => item.id === school.id), 'Absente de la recherche');
  assert.deepEqual(await api(`/public/schools/code/${school.inviteCode}`), { id: school.id, name: school.name }, 'Son code vaut');
  const refused = await json(gateway + '/api/v1/public/signup', { method: 'POST', status: 409, body: { role: 'learner',
    displayName: 'Inscription v6', email: `v6-ecole-cachee-${suffix}@example.org`, languageId: 'de', termsVersion: '2026-12-26',
    privacyVersion: '2026-12-26', adult: true, captchaToken: 'XXXX.DUMMY.TOKEN.XXXX', school: { action: 'join', schoolId: school.id } } });
  assert.equal(refused.message, 'Cette école ne figure pas dans la recherche : rejoignez-la avec son code d’invitation.');
  assert.equal((await post('/schools/join', byCode.token, { code: school.inviteCode })).me.role, 'learner', 'Entrée par le code');
  assert.equal((await put(`/schools/${school.id}/settings`, teacherOfSchool.token, { listed: true })).settings.listed, true);
  assert.ok((await api(`/public/schools${search}`)).some((item) => item.id === school.id), 'De nouveau dans la recherche');
  console.log('Recette de l’annuaire avec les écoles réussie · école du professeur sur sa fiche, retrait de la recherche '
    + '(not_listed, choix gardé), élève de l’annuaire entré dans l’école, école hors de la recherche (recherches, inscription '
    + 'refusée, code valable).');
}

// Avis et rappels des écoles (EVO-106, catégorie « school ») : rappel du professeur invité (J+3, une seule fois),
// invitation échue (principal prévenu) puis renvoyée, rappel au principal des demandes d'adhésion en attente depuis 3 jours
// (une fois par jour au plus), avis attendus des blocs EVO-103 à EVO-105, catégorie masquable, journal de l'école.
{
  const principal = await v6Teacher('v6-avis-principal');
  const school = await v6School(principal, 'avis');
  const invitations = `/schools/${school.id}/teacher-invitations`;
  const invited = await createStaff('v6-avis-invite', 'teacher');
  await api('/me', invited.token);
  const invitation = await post(invitations, principal.token, { email: invited.email, displayName: 'Recette v6-avis-invite' }, 201);
  const events = (type) => Number(localQuery(local.container, `select count(*) from identity.outbox_events
    where type = '${type}' and subject_id = '${school.id}';`));

  // 1. Rappel au professeur invité trois jours après le dernier envoi ; le traitement rejoué n'en renvoie pas.
  localSql(local.container, `update identity.school_teacher_invitations set invited_at = now() - interval '4 days',
    last_sent_at = now() - interval '4 days' where id = '${invitation.id}';`);
  await runDaily();
  await runDaily();
  assert.equal(events('identity.school_teacher_invitation_reminder'), 1, 'Un rappel à J+3, une seule fois');
  v6Expect(invited, 'school_teacher_invitation_reminder', 'Rappel au professeur invité');

  // 2. Échéance : plus rien à traiter ; le traitement quotidien la clôt (principal prévenu) ; renvoyée pour 14 jours.
  localSql(local.container, `update identity.school_teacher_invitations set expires_at = now() - interval '1 minute'
    where id = '${invitation.id}';`);
  assert.equal(todoCount(await bell(invited.token), 'school_invitations'), 0, 'Invitation échue : plus rien à traiter');
  await runDaily();
  assert.equal(events('identity.school_teacher_invitation_expired'), 1, 'Invitation échue close par le traitement quotidien');
  const expired = (await api(invitations, principal.token)).invitations.find((item) => item.id === invitation.id);
  assert.deepEqual([expired?.status, Boolean(expired?.decidedAt)], ['expired', true]);
  await post(`/me/school-invitations/${invitation.id}/accept`, invited.token, {}, 409);
  const resent = await post(`${invitations}/${invitation.id}/resend`, principal.token, {});
  assert.equal(resent.status, 'pending');
  assert.ok(Date.parse(resent.expiresAt) > Date.now() + 13 * 86_400_000, 'Renvoyée : de nouveau valable 14 jours');
  assert.equal(todoCount(await bell(invited.token), 'school_invitations'), 1, 'Renvoyée : de nouveau à traiter');
  v6Expect(principal, 'school_teacher_invitation_expired', 'Principal prévenu de l’invitation échue');

  // 3. Demande d'adhésion en attente depuis 3 jours : rappel au principal, une fois par jour au plus.
  const asking = await v4Learner('v6-avis-demande');
  await post(`/schools/${school.id}/requests`, asking.token, { message: 'Bonjour !' }, 201);
  localSql(local.container, `update identity.school_members set requested_at = now() - interval '4 days'
    where school_id = '${school.id}' and profile_id = '${asking.id}';`);
  await runDaily();
  await runDaily();
  assert.equal(events('identity.school_requests_reminder'), 1, 'Rappel des demandes au principal, une fois par jour');
  v6Expect(principal, 'school_requests_reminder', 'Principal relancé pour les demandes en attente');

  // 4. Avis attendus des blocs EVO-103 à EVO-106, après un passage du suivi et des avis.
  await runJob();
  await runJob('notifications');
  for (const { account, kind, label } of v6.notices) {
    assert.ok((await v3Notices(account.token)).some((item) => item.kind === kind), `${label} (${kind})`);
  }

  // 5. Catégorie « school » masquable dans les réglages des avis.
  assert.deepEqual((await put('/notifications/settings', principal.token, { muted: ['school'] })).muted, ['school']);
  await put('/notifications/settings', principal.token, { muted: [] });

  // 6. Journal de l'école : l'invitation du principal y figure ; rappels et échéances (traitements) n'y figurent pas.
  const journal = (await api(`/schools/${school.id}/journal`, principal.token)).entries;
  assert.ok(journal.some((item) => item.action === 'identity.school_teacher_invitation_created' && item.actor?.id === principal.id
    && item.summary === 'a invité un professeur dans l’école'), 'Invitation au journal de l’école');
  assert.ok(!journal.some((item) => ['identity.school_teacher_invitation_reminder', 'identity.school_teacher_invitation_expired',
    'identity.school_requests_reminder'].includes(item.action)), 'Traitements quotidiens absents du journal');
  console.log(`Recette des avis et rappels des écoles réussie · rappel du professeur invité (une fois), échéance puis renvoi, `
    + `rappel des demandes au principal (une fois par jour), ${v6.notices.length} avis de la catégorie school, catégorie `
    + 'masquable, journal de l’école sans les traitements.');
}

// --- Notifications push hors connexion (EVO-135) ---------------------------------------------------------------------
// Présence : le battement dit si la personne se sert de l'appli (`active`) ; tant qu'elle s'en sert, rien ne part sur
// ses appareils. Un « À traiter » sans avis (compte invité à valider) entre dans la file des administrateurs qui ont un
// appareil, à l'import des événements : en file, ou déjà annoncé (rafale enregistrée) si l'envoi est configuré.
{
  await put('/presence', learnerToken, { online: true, active: true }, 204);
  const activeAt = () => localQuery(local.container, `select coalesce(active_at::text, '') from tracking.presence
    where user_id = '${learner.id}';`);
  const first = activeAt();
  assert.ok(first, 'Activité notée par le battement « active »');
  await put('/presence', learnerToken, { online: true, active: false }, 204);
  assert.equal(activeAt(), first, 'Battement sans activité : la dernière activité ne bouge pas');
  await put('/presence', learnerToken, { online: true }, 204);
  assert.notEqual(activeAt(), '', 'Interface antérieure : un battement « online » vaut activité');

  const p256dh = 'B' + 'A'.repeat(86);
  localSql(local.container, `insert into tracking.push_subscriptions (user_id, endpoint, p256dh, auth)
    values ('${admin.id}', 'https://fcm.googleapis.com/fcm/send/recette-135-${suffix}', '${p256dh}', '${'A'.repeat(22)}')
    on conflict (endpoint) do nothing;
    update tracking.presence set active_at = null where user_id = '${admin.id}';`);
  const pushEmail = `eleve-push-${suffix}@example.org`;
  await post('/invitations', teacher.token, { email: pushEmail, displayName: 'Élève push', role: 'learner' }, 201);
  // Le compte invité naît à sa première ouverture de l'appli : /me d'abord, puis l'annonce de la demande.
  await api('/me', await followInvitation(pushEmail));
  await runJob('notifications');
  const announced = Number(localQuery(local.container, `select
    (select count(*) from tracking.push_queue where recipient_id = '${admin.id}' and kind = 'todo_signups')
    + (select count(*) from tracking.push_bursts where user_id = '${admin.id}');`));
  assert.ok(announced >= 1, '« À traiter » de l’administration annoncé sur son appareil');
  const pushReview = await invitedSignup(pushEmail);
  await post(`/admin/signups/${pushReview.id}/approve`, admin.token, {});
  localSql(local.container, `delete from tracking.push_subscriptions where user_id = '${admin.id}'
    and endpoint like 'https://fcm.googleapis.com/fcm/send/recette-135-%';`);
  console.log('Recette EVO-135 réussie · battement « active », « À traiter » sans avis annoncé sur l’appareil.');
}

// --- Certificats et professeurs certifiés (EVO-108 à EVO-111, contrat 1.37.0) ------------------------------------------
// Professeurs créés en base avec le délai de 30 jours (createStaff). Droits certificates.grade et certificates.verify :
// chef administrateur par défaut (rang posé en base le temps d'un bloc), délégués à l'administrateur de la recette puis
// retirés. Les certificats B1 sont délivrés par la route interne d'Évaluations : la banque d'essai ne couvre que l'A1.
const v7Profile = { languages: ['de'], levels: ['A1', 'A2', 'B1'], gradingDelayHours: 48, maxLearners: 10,
  bio: 'Professeur d’allemand de la recette des certificats : j’accompagne les débutants jusqu’au B1, séances régulières.',
  acceptingNewStudents: true, courseCreationMode: 'self' };
const v7Code = /^LK-(A1|A2|B1|B2)-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/;
const v7Chief = (on) => localSql(local.container, on ? `update identity.profiles set admin_rank = null where admin_rank = 'chief';
  update identity.profiles set admin_rank = 'chief' where id = '${chief.id}';`
  : `update identity.profiles set admin_rank = null where id = '${chief.id}';`);
/** Délivrance comme Évaluations la demande à la réussite d'un examen de passage (rejouable par tentative). */
const v7Issue = (learnerId, levelCode, examAttemptId = randomUUID(), status = 200) => json(
  `${identityJobs}/v1/internal/identity/certificates`, { method: 'POST', status,
    headers: { 'X-Linguacap-Internal': internalSecret, 'X-Linguacap-Actor': chief.id },
    body: { learnerId, levelCode, examAttemptId, examTitle: `Examen de passage ${levelCode}`, skills: [
      { skill: 'oral', score: 71.6 }, { skill: 'lecture', score: 88 }, { skill: 'ecoute', score: 64 }, { skill: 'ecrit', score: 79 }] } });
/** Élève de la recette avec un parcours ouvert (brouillon) jusqu'au niveau visé. */
const v7Path = async (account, targetLevel) => {
  const placement = await post('/assessments/placements', account.token, { declaredBeginner: true }, 201);
  return post('/learning/paths', account.token,
    { placementAttemptId: placement.id, targetLevel, startDate: inDays(1), targetDate: inDays(300) }, 201);
};
const v7Stored = (path) => localQuery(local.container, `select count(*) from storage.objects
  where bucket_id = 'linguacap-identity-documents' and name = '${path}';`);

// Certificat LinguaKlar (EVO-108, EVO-109) : examen de passage A1 réussi (banque d'essai), expression écrite et orale
// corrigées par un correcteur indépendant (ni le référent, ni l'administrateur sans le droit certificates.grade ; droit
// délégué par le chef) ; certificat délivré avec son code, servi avec la tentative ; délivrance rejouée sans doublon ;
// page publique sans compte (code saisi en minuscules avec des espaces, code inconnu) ; profil ; retrait avec motif ; avis.
{
  const bank = v4LoadBank('a1', v4Dirs.examens);
  const learner = await createAccount('v7-certifie', 'learner', null);
  localSql(local.container, `update identity.profiles set language_id = 'de' where id = '${learner.id}';`);
  await api('/me', learner.token);
  await put(`/admin/users/${learner.id}/teacher`, admin.token, { teacherId: teacher.id });
  let path = await v7Path(learner, 'A2');
  const proposal = await put(`/learning/paths/${path.id}/availability`, learner.token, { days: fiveDays(60) });
  path = await post(`/learning/paths/${path.id}/proposal/validate`, learner.token, { number: proposal.number });
  if (path.contract?.pending?.status === 'pending_teacher') {
    path = await post(`/learning/paths/${path.id}/contracts/${path.contract.pending.number}/accept`, teacher.token, { note: 'Validé.' });
  }
  const enrollmentId = (await api('/learning/path', learner.token)).steps[0].enrollmentId;
  assert.ok(enrollmentId, 'Niveau A1 inscrit');

  // 1. Examen de passage passé en entier, réponses justes, dans les temps.
  let attempt = await post('/assessments/exams', learner.token, { enrollmentId, kind: 'final' }, 201);
  assert.equal(attempt.rule, 'passage');
  const label = attempt.variantLabel;
  const variant = bank.variants.find((item) => item.number === label.charCodeAt(label.length - 1) - 64);
  const partsOf = (section) => variant.parts.filter((part) => part.section === section);
  const sectionCall = (section, action) => api(`/assessments/exams/${attempt.id}/sections/${section}/${action}`, learner.token,
    { method: 'POST', body: {}, headers: action === 'submit' ? { 'Idempotency-Key': randomUUID() } : {} });
  for (const section of ['lesen', 'hoeren', 'schreiben', 'sprechen']) {
    attempt = await sectionCall(section, 'start');
    const closed = Object.fromEntries(partsOf(section).filter((part) => part.mode === 'closed')
      .map((part) => [part.id, keyOf(part.questions)]));
    const texts = Object.fromEntries(partsOf(section).filter((part) => part.mode === 'written').map((part) => [part.id, v4Written]));
    if (Object.keys(closed).length || Object.keys(texts).length) {
      await put(`/assessments/exams/${attempt.id}/answers`, learner.token,
        { answers: closed, ...(Object.keys(texts).length ? { texts } : {}) });
    }
    for (const part of partsOf(section).filter((item) => item.mode === 'oral')) {
      const reservation = await post(`/assessments/exams/${attempt.id}/recordings`, learner.token,
        { partId: part.id, mimeType: 'audio/webm', size: webm.length });
      assert.ok((await sendFile(reservation, webm, 'audio/webm', learner.token)).ok);
      await post(`/assessments/exams/${attempt.id}/recordings/${reservation.id}/finalize`, learner.token);
    }
    attempt = await sectionCall(section, 'submit');
  }
  assert.equal(attempt.status, 'submitted', 'Examen de passage remis');

  // 2. Correcteur indépendant seulement : le référent lit la copie sans la corriger ; l'administrateur sans le droit
  // certificates.grade non plus ; le chef la voit dans sa file et « À traiter », puis délègue le droit.
  const marks = { feedback: 'Très bon examen, bravo.', parts: Object.fromEntries(variant.parts.filter((part) => part.mode !== 'closed')
    .map((part) => [part.id, { points: Object.fromEntries(part.criteria.map((criterion) => [criterion.id, criterion.maxPoints])) }])) };
  assert.ok(!(await api('/assessments/grading', teacher.token)).some((item) => item.id === attempt.id),
    'La copie n’attend pas le référent');
  assert.equal((await api(`/assessments/exams/${attempt.id}`, teacher.token)).canGrade, false, 'Le référent lit sans corriger');
  await post(`/assessments/exams/${attempt.id}/grading`, teacher.token, marks, 403);
  await post(`/assessments/exams/${attempt.id}/grading`, admin.token, marks, 403);
  v7Chief(true);
  const queued = (await api('/assessments/grading', chief.token)).find((item) => item.id === attempt.id);
  assert.deepEqual([queued?.certification, queued?.variantLabel], [true, label], 'Copie dans la file du correcteur indépendant');
  assert.ok(todoCount(await bell(chief.token), 'certification_grading') >= 1, '« À traiter » du correcteur indépendant');
  await put(`/admin/users/${admin.id}/rights`, chief.token, { rights: [...adminDefaults, 'certificates.grade'] });
  const graded = await post(`/assessments/exams/${attempt.id}/grading`, admin.token, marks);
  await put(`/admin/users/${admin.id}/rights`, chief.token, { rights: adminDefaults });
  assert.deepEqual([graded.status, graded.result.decision], ['graded', 'validated'], 'Examen de passage validé');
  // Le code est servi avec la correction ; à défaut (Identités lent), la lecture suivante le redemande.
  const code = graded.certificateCode ?? (await api(`/assessments/exams/${attempt.id}`, learner.token)).certificateCode;
  assert.match(code ?? '', /^LK-A1-/, 'Certificat LinguaKlar A1 délivré à la réussite');
  assert.match(code, v7Code);
  const summary = (await api(`/assessments/exams?enrollmentId=${enrollmentId}`, learner.token)).find((item) => item.id === attempt.id);
  assert.equal(summary?.certificateCode, code, 'Code servi avec la tentative');

  // 3. Délivrance rejouée : même certificat ; tentative d'un autre élève refusée ; niveau hors A1 à B2 refusé.
  assert.equal((await v7Issue(learner.id, 'A1', attempt.id)).code, code, 'Délivrance rejouée : même certificat');
  assert.equal(localQuery(local.container, `select count(*) from identity.language_certificates
    where exam_attempt_id = '${attempt.id}';`), '1');
  await v7Issue(v3Stranger.id, 'A1', attempt.id, 409);
  await v7Issue(learner.id, 'C1', randomUUID(), 400);

  // 4. Page publique, sans compte : nom figé, compétences dans l'ordre ; saisie tolérée ; code inconnu ou mal formé.
  const shown = await api(`/public/certificates/${code}`);
  assert.deepEqual([shown.code, shown.status, shown.holderName, shown.levelCode, shown.revokedAt, shown.revokedReason],
    [code, 'valid', 'Recette v7-certifie', 'A1', null, null], 'Certificat vérifiable sans compte');
  assert.deepEqual(shown.skills.map((item) => item.skill), ['lecture', 'ecoute', 'ecrit', 'oral']);
  assert.ok(shown.skills.every((item) => Number.isInteger(item.score) && item.score >= 0 && item.score <= 100));
  assert.ok(!('learnerId' in shown) && !('id' in shown), 'Jamais l’identifiant du compte');
  assert.equal((await api(`/public/certificates/${encodeURIComponent(code.toLowerCase().replaceAll('-', ' '))}`)).code, code,
    'Code saisi en minuscules avec des espaces');
  assert.equal((await api('/public/certificates/LK-A1-2222-2222', null, { status: 404 })).message, 'Aucun certificat ne porte ce code.');
  await api('/public/certificates/LK-A1-0000-0000', null, { status: 404 });

  // 5. Mes certificats (pas de qualification pour un élève) ; profil vu par un autre compte.
  const mine = await api('/me/certificates', learner.token);
  assert.deepEqual([mine.teaching, mine.certificates.map((item) => [item.kind, item.code, item.status])],
    [null, [['linguaklar', code, 'valid']]]);
  assert.equal((await api('/me', learner.token)).teaching, undefined, 'Qualification servie aux professeurs seulement');
  const profile = await api(`/users/${learner.id}/certificates`, otherTeacher.token);
  assert.deepEqual([profile.certificates.map((item) => item.code), profile.external], [[code], []], 'Certificat sur le profil');
  await api(`/users/${randomUUID()}/certificates`, otherTeacher.token, { status: 404 });

  // 6. Retrait (droit certificates.verify) avec motif, montré sur la page publique ; absent du profil ; rejoué : 409.
  await post(`/admin/certificates/${code}/revoke`, admin.token, { reason: 'Recette.' }, 403);
  await post(`/admin/certificates/${code}/revoke`, chief.token, { reason: ' ' }, 400);
  await post('/admin/certificates/LK-A1-2222-2222/revoke', chief.token, { reason: 'Recette.' }, 404);
  const revoked = await post(`/admin/certificates/${code}/revoke`, chief.token, { reason: 'Examen passé par un tiers (recette).' });
  assert.deepEqual([revoked.status, revoked.revokedReason, Boolean(revoked.revokedAt)],
    ['revoked', 'Examen passé par un tiers (recette).', true]);
  await post(`/admin/certificates/${code}/revoke`, chief.token, { reason: 'Encore.' }, 409);
  v7Chief(false);
  assert.deepEqual(await api(`/public/certificates/${code}`).then((item) => [item.status, item.revokedReason]),
    ['revoked', 'Examen passé par un tiers (recette).'], 'Retrait montré sur la page publique');
  assert.deepEqual((await api(`/users/${learner.id}/certificates`, otherTeacher.token)).certificates, [], 'Retiré : absent du profil');

  // 7. Avis : élève (délivrance, retrait) et référent (délivrance, lien vers la fiche de l'élève).
  await runJob();
  await runJob('notifications');
  const notices = await v3Notices(learner.token);
  assert.ok(notices.some((item) => item.kind === 'certificate_issued'), 'Avis « certificat délivré » à l’élève');
  assert.ok(notices.some((item) => item.kind === 'certificate_revoked'), 'Avis de retrait à l’élève');
  assert.ok((await v3Notices(teacher.token)).some((item) => item.kind === 'certificate_issued'
    && item.link === `/espace/eleves/${learner.id}`), 'Référent prévenu de la délivrance');
  console.log('Recette des certificats LinguaKlar réussie · examen de passage A1 réussi, correcteur indépendant (référent et '
    + 'administrateur sans le droit refusés, droit délégué), certificat délivré avec son code, délivrance rejouée sans doublon, '
    + 'page publique sans compte (saisie tolérée, code inconnu), profil, retrait avec motif, avis.');
}

// Professeurs certifiés (EVO-109) : délai de 30 jours (posé en base comme à la migration), rappel d'arrivée puis de J+7
// par le traitement quotidien (une fois chacun), échéance : hors de l'annuaire (not_certified), aucun nouvel élève
// (rattachement, invitation : 409), élèves actuels gardés ; professeur sans délai : aucun nouvel élève avant un certificat.
{
  const late = await createStaff('v7-prof-delai', 'teacher');
  await put('/me/teacher-profile', late.token, v7Profile);
  const kept = await v4Learner('v7-eleve-garde', late.id);
  let teaching = (await api('/me', late.token)).teaching;
  assert.deepEqual([teaching?.status, teaching?.level, teaching?.source, Boolean(teaching?.deadline), teaching?.teachableLevels],
    ['missing', null, null, true, ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']], 'Délai en cours : tous les niveaux');
  assert.deepEqual((await api('/me/certificates', late.token)).teaching, teaching);
  assert.deepEqual((await api('/me/directory-card', late.token)).reasons, [], 'Listé pendant le délai');
  const daysOf = (id) => localQuery(local.container, `select coalesce(string_agg(day::text, ',' order by day), '')
    from identity.certificate_reminders where teacher_id = '${id}';`);
  const lastReminder = (id, field) => localQuery(local.container, `select data->>'${field}' from identity.outbox_events
    where type = 'identity.teacher_certificate_required' and subject_id = '${id}' order by sequence desc limit 1;`);

  // 1. Rappel d'arrivée (jour 0), une seule fois ; rappel de J+7 (délai commencé il y a 7 jours), une seule fois.
  assert.ok((await runDaily()).certificateReminders >= 1, 'Rappels envoyés par le traitement quotidien');
  await runDaily();
  assert.equal(daysOf(late.id), '0', 'Rappel d’arrivée, une seule fois');
  localSql(local.container, `update identity.profiles set certificate_deadline_at = now() + interval '23 days'
    where id = '${late.id}';`);
  await runDaily();
  await runDaily();
  assert.equal(daysOf(late.id), '0,7', 'Rappel de J+7, une seule fois');
  assert.deepEqual([lastReminder(late.id, 'day'), lastReminder(late.id, 'daysLeft')], ['7', '23']);

  // 2. Échéance passée : avis une fois, plus de niveau ni de nouvel élève, hors de l'annuaire ; élève actuel gardé.
  localSql(local.container, `update identity.profiles set certificate_deadline_at = now() - interval '1 minute'
    where id = '${late.id}';`);
  assert.ok((await runDaily()).teacherCertificatesExpired >= 1, 'Échéance constatée par le traitement quotidien');
  await runDaily();
  assert.equal(daysOf(late.id), '0,7,30', 'Échéance notée une seule fois');
  teaching = (await api('/me', late.token)).teaching;
  assert.deepEqual([teaching.status, teaching.teachableLevels], ['expired', []]);
  assert.ok((await api('/me/directory-card', late.token)).reasons.includes('not_certified'), 'Raison not_certified');
  const seeker = await v4Learner('v7-eleve-nouveau');
  assert.ok(!(await api('/teachers', seeker.token)).teachers.some((item) => item.id === late.id), 'Absent de l’annuaire');
  assert.match((await put(`/admin/users/${seeker.id}/teacher`, admin.token, { teacherId: late.id }, 409)).message, /certificat/,
    'Aucun nouvel élève rattaché');
  assert.match((await post('/invitations', late.token, { email: `v7-invite-${suffix}@example.org`, displayName: 'Élève invité',
    role: 'learner' }, 409)).message, /délai/, 'Aucune invitation d’élève');
  assert.equal((await api('/me/teacher', kept.token))?.id, late.id, 'Élève actuel gardé');

  // 3. Professeur sans délai (créé après la mise en production) : aucun niveau, aucun nouvel élève avant un certificat.
  const fresh = await createStaff('v7-prof-sans-delai', 'teacher');
  localSql(local.container, `update identity.profiles set certificate_deadline_at = null where id = '${fresh.id}';`);
  teaching = (await api('/me', fresh.token)).teaching;
  assert.deepEqual([teaching.status, teaching.deadline, teaching.teachableLevels], ['missing', null, []]);
  await put(`/admin/users/${seeker.id}/teacher`, admin.token, { teacherId: fresh.id }, 409);

  // 4. Avis : rappels et échéance.
  await runJob();
  await runJob('notifications');
  const notices = await v3Notices(late.token);
  assert.ok(notices.some((item) => item.kind === 'teacher_certificate_required' && item.link === '/espace/profil?onglet=certificats'),
    'Rappel du certificat');
  assert.ok(notices.some((item) => item.kind === 'teacher_certificate_expired'), 'Avis d’échéance');
  console.log('Recette du délai des professeurs réussie · tous les niveaux pendant le délai, rappel d’arrivée et de J+7 une '
    + 'fois chacun, échéance constatée une fois, hors de l’annuaire (not_certified), rattachement et invitation refusés, '
    + 'élève actuel gardé, professeur sans délai sans nouvel élève, avis.');
}

// Certificats externes (EVO-110, EVO-109) : contrôles bloquants (400), dépôt du scan dans l'espace privé, finalisation
// rejouée, un seul certificat à vérifier ; doublon entre comptes signalé, retrait avant décision ; droit
// certificates.verify, site officiel, adresse signée ; refus avec motif puis vérification déléguée, scan effacé à chaque
// décision ; qualifié B1 : A1 et A2 seulement (profil 400, demande de suivi d'un élève qui vise le B1 refusée), fiche de
// l'annuaire et profil avec le résumé vérifié ; avis.
{
  const holder = await createStaff('v7-prof-goethe', 'teacher');
  await put('/me/teacher-profile', holder.token, v7Profile);
  const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n%certificat-recette\n'), Buffer.alloc(1_024, 0x20), Buffer.from('\n%%EOF\n')]);
  const request = { organization: 'goethe', levelCode: 'B1', certificateNumber: `GI ${suffix.slice(0, 6)}/2024`, issuedOn: '2024-06-14',
    mimeType: 'application/pdf', size: pdf.length };

  // 1. Contrôles bloquants et rôles.
  for (const refused of [{ levelCode: 'A2' }, { organization: 'cambridge' }, { issuedOn: inDays(3) }, { certificateNumber: '??' },
    { mimeType: 'image/gif' }]) {
    await post('/me/language-certificates', holder.token, { ...request, ...refused }, 400);
  }
  await post('/me/language-certificates', admin.token, request, 403);

  // 2. Dépôt direct du scan, finalisation rejouée ; un seul certificat à vérifier.
  const deposit = async (account) => {
    const slot = await post('/me/language-certificates', account.token, request, 201);
    assert.ok(slot.uploadUrl.includes('/linguacap-identity-documents/') && slot.maxBytes === 5_242_880, 'Espace privé de Médias');
    assert.ok((await sendFile(slot, pdf, 'application/pdf', account.token)).ok, 'Scan déposé');
    const mine = await post(`/me/language-certificates/${slot.id}/finalize`, account.token, {});
    assert.deepEqual([mine.id, mine.kind, mine.status, mine.organizationLabel, mine.fileAvailable],
      [slot.id, 'external', 'pending', 'Goethe-Institut', true]);
    assert.equal((await post(`/me/language-certificates/${slot.id}/finalize`, account.token, {})).id, slot.id, 'Finalisation rejouée');
    return { ...mine, path: slot.uploadUrl.split('/').pop() };
  };
  const first = await deposit(holder);
  assert.equal(v7Stored(first.path), '1');
  await post('/me/language-certificates', holder.token, request, 409);
  assert.equal((await api('/me', holder.token)).teaching.status, 'pending', 'Certificat à vérifier');

  // 3. Droit certificates.verify exigé ; le chef voit les alertes (doublon entre comptes), le site officiel et le scan.
  await api('/admin/language-certificates', admin.token, { status: 403 });
  await api(`/admin/language-certificates/${first.id}/file`, holder.token, { status: 403 });
  assert.equal(todoCount(await bell(admin.token), 'language_certificates'), 0, 'Sans le droit, rien à traiter');
  const twin = await createStaff('v7-prof-doublon', 'teacher');
  const copy = await deposit(twin);
  v7Chief(true);
  const pending = (await api('/admin/language-certificates', chief.token)).certificates;
  const listed = pending.find((item) => item.id === first.id);
  assert.deepEqual([listed?.user?.id, listed?.status, listed?.verifyUrl, listed?.fileAvailable, listed?.checks],
    [holder.id, 'pending', 'https://goethe.de/verify', true, ['duplicate']], 'Doublon signalé, site officiel');
  assert.deepEqual(pending.find((item) => item.id === copy.id)?.checks, ['duplicate']);
  assert.ok(todoCount(await bell(chief.token), 'language_certificates') >= 2, '« À traiter » de qui a le droit');
  assert.deepEqual(await api(`/me/language-certificates/${copy.id}`, twin.token, { method: 'DELETE' }), { withdrawn: true });
  assert.equal(v7Stored(copy.path), '0', 'Scan retiré effacé');
  await api(`/me/language-certificates/${copy.id}`, twin.token, { method: 'DELETE', status: 409 });
  assert.deepEqual((await api('/admin/language-certificates?status=withdrawn', chief.token)).certificates
    .find((item) => item.id === copy.id)?.status, 'withdrawn');
  const signed = await api(`/admin/language-certificates/${first.id}/file`, chief.token);
  assert.equal(signed.mimeType, 'application/pdf');
  const readBack = await fetch(signed.url, { signal: AbortSignal.timeout(8_000) });
  assert.equal(readBack.status, 200, 'Scan lu par l’adresse signée');
  assert.ok(Buffer.from(await readBack.arrayBuffer()).subarray(0, 5).equals(Buffer.from('%PDF-')));

  // 4. Refus avec motif (scan effacé), nouveau dépôt, vérification par l'administrateur à qui le chef délègue le droit.
  await post(`/admin/language-certificates/${first.id}/refuse`, chief.token, { reason: ' ' }, 400);
  const reason = 'Numéro introuvable sur goethe.de (recette).';
  const refused = await post(`/admin/language-certificates/${first.id}/refuse`, chief.token, { reason });
  assert.deepEqual([refused.status, refused.refusalReason, refused.fileAvailable], ['refused', reason, false]);
  await post(`/admin/language-certificates/${first.id}/verify`, chief.token, {}, 409);
  await api(`/admin/language-certificates/${first.id}/file`, chief.token, { status: 404 });
  assert.equal(v7Stored(first.path), '0', 'Scan effacé dès la décision');
  assert.deepEqual((await api('/me/certificates', holder.token)).certificates.find((item) => item.id === first.id)?.refusalReason,
    reason, 'Motif montré au professeur');
  assert.equal((await api('/me', holder.token)).teaching.status, 'missing');
  const second = await deposit(holder);
  await put(`/admin/users/${admin.id}/rights`, chief.token, { rights: [...adminDefaults, 'certificates.verify'] });
  const verified = await post(`/admin/language-certificates/${second.id}/verify`, admin.token, {});
  await put(`/admin/users/${admin.id}/rights`, chief.token, { rights: adminDefaults });
  v7Chief(false);
  assert.deepEqual([verified.status, verified.fileAvailable], ['verified', false]);
  assert.equal(v7Stored(second.path), '0', 'Scan effacé dès la vérification');

  // 5. Qualifié B1 (externe) : A1 et A2 seulement ; niveaux du profil limités ; fiche et profil avec le certificat vérifié.
  const teaching = (await api('/me', holder.token)).teaching;
  assert.deepEqual([teaching.status, teaching.level, teaching.source, teaching.teachableLevels, teaching.deadline],
    ['qualified', 'B1', 'external', ['A1', 'A2'], null], 'Certificat B1 vérifié : A1 et A2');
  const levelMessage = 'Votre certificat B1 vous permet d’enseigner jusqu’au niveau A2.';
  assert.equal((await put('/me/teacher-profile', holder.token, v7Profile, 400)).message, levelMessage);
  await put('/me/teacher-profile', holder.token, { ...v7Profile, levels: ['A1', 'A2'] });
  const card = await api('/me/directory-card', holder.token);
  assert.deepEqual([card.reasons, card.card.certification, card.card.levels], [[], { level: 'B1', source: 'external' }, ['A1', 'A2']],
    'Fiche de l’annuaire avec le certificat vérifié');
  assert.deepEqual(await api(`/users/${holder.id}/certificates`, otherTeacher.token), { certificates: [],
    external: [{ organizationLabel: 'Goethe-Institut', levelCode: 'B1', year: 2024, verified: true }] }, 'Résumé vérifié, sans numéro');

  // 6. Demande de suivi : élève qui vise le B1 refusé à l'acceptation (409), élève qui vise l'A2 accepté.
  const ambitious = await v4Learner('v7-vise-b1');
  await v7Path(ambitious, 'B1');
  const tooFar = await post('/teacher-requests', ambitious.token, { teacherId: holder.id, message: 'Je vise le B1.' }, 201);
  assert.equal((await post(`/teacher-requests/${tooFar.id}/accept`, holder.token, {}, 409)).message, levelMessage,
    'Au-delà des niveaux enseignables : refusé');
  const modest = await v4Learner('v7-vise-a2');
  await v7Path(modest, 'A2');
  const fine = await post('/teacher-requests', modest.token, { teacherId: holder.id, message: 'Je vise l’A2.' }, 201);
  assert.equal((await post(`/teacher-requests/${fine.id}/accept`, holder.token, {})).status, 'accepted');

  // 7. Avis du refus et de la vérification.
  await runJob();
  await runJob('notifications');
  const notices = await v3Notices(holder.token);
  assert.ok(notices.some((item) => item.kind === 'teacher_certificate_refused' && item.link === '/espace/profil?onglet=certificats'),
    'Avis de refus');
  assert.ok(notices.some((item) => item.kind === 'teacher_certificate_verified'), 'Avis de vérification');
  console.log('Recette des certificats externes réussie · contrôles bloquants, scan dans l’espace privé, finalisation rejouée, '
    + 'un seul certificat à vérifier, doublon signalé, retrait, droit certificates.verify délégué, site officiel, adresse '
    + 'signée, refus avec motif, vérification, scans effacés, niveaux A1 et A2 (profil et demande de suivi), fiche et profil.');
}

// Devenir professeur (EVO-111) : sans certificat LinguaKlar B1, aucune demande ; avec, demande d'un élève majeur
// (contrôles 400, 403, 409), « À traiter » de l'administration (signups.decide), refus avec motif, nouvelle demande,
// approbation : rôle professeur qualifié B1 (A1, A2), référent et suiveur invités retirés, parcours d'élève clos chez
// Apprentissage, certificats gardés ; avis.
{
  const future = await v4Learner('v7-futur-prof', teacher.id);
  await api('/me', future.token);
  await v7Path(future, 'A2');
  await post('/me/followers', future.token, { email: `v7-parent-${suffix}@example.org`, displayName: 'Parent du futur professeur',
    relation: 'parent' }, 202);
  const body = { motivation: 'J’ai obtenu le B1 avec LinguaKlar et j’aimerais accompagner des débutants.', languages: ['de'], adult: true };

  // 1. Sans certificat qualifiant : pas de demande.
  assert.deepEqual(await api('/me/teacher-application', future.token).then((item) => [item.status, item.eligible]), ['none', false]);
  await post('/me/teacher-application', future.token, body, 409);
  await v7Issue(future.id, 'A2');
  await post('/me/teacher-application', future.token, body, 409);

  // 2. Certificat B1 : demande possible ; contrôles ; demande à l'étude, une seule.
  const issued = await v7Issue(future.id, 'B1');
  assert.match(issued.code, v7Code);
  assert.deepEqual(await api('/me/teacher-application', future.token).then((item) => [item.status, item.eligible, item.levelCode]),
    ['none', true, 'B1']);
  for (const wrong of [{ adult: false }, { adult: undefined }, { motivation: ' ' }, { languages: [] }]) {
    await post('/me/teacher-application', future.token, { ...body, ...wrong }, 400);
  }
  await post('/me/teacher-application', teacher.token, body, 403);
  const submitted = await post('/me/teacher-application', future.token, body);
  assert.deepEqual([submitted.status, submitted.levelCode, submitted.certificateCode, Boolean(submitted.submittedAt), submitted.eligible],
    ['pending', 'B1', issued.code, true, false]);
  await post('/me/teacher-application', future.token, body, 409);

  // 3. Administration (signups.decide) : liste et « À traiter » ; refus avec motif ; nouvelle demande ; approbation.
  await api('/admin/teacher-applications', teacher.token, { status: 403 });
  const listed = (await api('/admin/teacher-applications', admin.token)).applications.find((item) => item.id === submitted.id);
  assert.deepEqual([listed?.user?.id, listed?.status, listed?.levelCode, listed?.certificateCode, listed?.languages],
    [future.id, 'pending', 'B1', issued.code, ['de']]);
  assert.ok(todoCount(await bell(admin.token), 'teacher_applications') >= 1, 'Demande dans « À traiter »');
  const refusal = 'Présentez votre expérience d’enseignement (recette).';
  const refused = await post(`/admin/teacher-applications/${submitted.id}/refuse`, admin.token, { reason: refusal });
  assert.deepEqual([refused.status, refused.refusalReason], ['refused', refusal]);
  await post(`/admin/teacher-applications/${submitted.id}/approve`, admin.token, {}, 409);
  assert.deepEqual(await api('/me/teacher-application', future.token).then((item) => [item.status, item.refusalReason, item.eligible]),
    ['refused', refusal, true]);
  const again = await post('/me/teacher-application', future.token,
    { ...body, motivation: `${body.motivation} J’anime déjà un atelier de conversation.` });
  const approved = await post(`/admin/teacher-applications/${again.id}/approve`, admin.token, {});
  assert.equal(approved.status, 'approved');
  assert.equal((await api('/admin/teacher-applications?status=approved', admin.token)).applications
    .find((item) => item.id === again.id)?.status, 'approved');

  // 4. Professeur qualifié B1 ; référent, suiveur invité et parcours d'élève clos ; certificats gardés.
  const me = await api('/me', future.token);
  assert.deepEqual([me.role, me.teacherId, me.teaching?.status, me.teaching?.level, me.teaching?.source, me.teaching?.teachableLevels],
    ['teacher', null, 'qualified', 'B1', 'linguaklar', ['A1', 'A2']], 'Professeur qualifié par son certificat LinguaKlar B1');
  assert.equal(localQuery(local.container, `select count(*) from learning.paths
    where learner_id = '${future.id}' and status in ('draft', 'active');`), '0', 'Parcours d’élève clos');
  assert.equal(localQuery(local.container, `select paths_closed_at is not null from identity.teacher_applications
    where id = '${again.id}';`), 't', 'Clôture notée');
  assert.equal(localQuery(local.container, `select count(*) from identity.follower_links
    where learner_id = '${future.id}' and status in ('invited', 'pending_learner', 'active');`), '0', 'Suiveur invité retiré');
  assert.deepEqual((await api('/me/certificates', future.token)).certificates.filter((item) => item.kind === 'linguaklar')
    .map((item) => item.levelCode).sort(), ['A2', 'B1'], 'Certificats gardés');
  await post('/me/teacher-application', future.token, body, 403);

  // 5. Avis : refus puis approbation.
  await runJob();
  await runJob('notifications');
  const notices = await v3Notices(future.token);
  assert.ok(notices.some((item) => item.kind === 'teacher_application_refused'), 'Avis de refus');
  assert.ok(notices.some((item) => item.kind === 'teacher_application_approved'), 'Avis d’approbation');
  console.log('Recette « Devenir professeur » réussie · certificat LinguaKlar B1 exigé, élève majeur, contrôles, une demande à la '
    + 'fois, « À traiter », refus avec motif, nouvelle demande, approbation : professeur B1 (A1, A2), référent, suiveur et '
    + 'parcours d’élève clos, certificats gardés, avis.');
}

// Exemption du certificat (EVO-142, décisions du 22/12/2026) : élève rattaché à un professeur sans titre prévenu une fois
// (« Professeur en attente de certificat » sur sa carte et dans l'annuaire, à la place de « Certifié ») ; droit
// certificates.exempt (chef par défaut, délégué puis retiré ; 403 sans lui), niveau et motif contrôlés (400), compte qui
// n'est pas professeur (409) ; exemption jusqu'au B1 : titre acquis, niveaux A1 à B1 (profil limité), élève prévenu, une
// seule exemption à la fois (409) ; journal avec le motif ; retrait réservé au chef ou au supra (403), motif exigé, retour
// au statut du délai sans nouvel avis à l'élève ; avis au professeur ; export.
{
  const untitled = await createStaff('v7-prof-exempte', 'teacher');
  await put('/me/teacher-profile', untitled.token, v7Profile);
  const pupil = await v4Learner('v7-eleve-exempte', untitled.id);
  const route = `/admin/teachers/${untitled.id}/certificate-exemption`;
  const reason = 'Recette EVO-142 : professeur d’allemand diplômé, certificat déjà contrôlé par l’école.';
  const outboxCount = (type, subjectId) => localQuery(local.container, `select count(*) from identity.outbox_events
    where type = '${type}' and subject_id = '${subjectId}';`);

  // 1. Titre en attente : carte du professeur de l'élève, fiche de l'annuaire sans « Certifié » ; avis une seule fois
  //    (rattachement, puis le traitement quotidien ne le renvoie pas).
  assert.equal((await api('/me/teacher', pupil.token)).certificatePending, true, 'Carte : professeur en attente de certificat');
  const seeker = await v4Learner('v7-eleve-annuaire-exemption');
  const listed = (await api('/teachers', seeker.token)).teachers.find((item) => item.id === untitled.id);
  assert.deepEqual([listed?.certificatePending, listed?.certification ?? null], [true, null], 'Annuaire : la mention, sans « Certifié »');
  await runDaily();
  assert.equal(outboxCount('identity.teacher_title_pending', pupil.id), '1', 'Avis « en attente » une seule fois');

  // 2. Lecture par toute l'administration ; exemption : droit certificates.exempt (403 sans lui), contrôles (400, 409).
  v7Chief(true);
  let state = await api(route, admin.token);
  assert.deepEqual([state.exemption, state.history, state.canExempt, state.canRevoke, state.teaching?.status],
    [null, [], false, false, 'missing'], 'État lu sans le droit');
  await post(route, admin.token, { levelCode: 'B1', reason }, 403);
  await post(route, chief.token, { levelCode: 'C1', reason }, 400);
  await post(route, chief.token, { levelCode: 'B1', reason: '   ' }, 400);
  await api(`/admin/teachers/${pupil.id}/certificate-exemption`, chief.token, { status: 409 });
  assert.equal((await api(route, chief.token)).canExempt, true, 'Le chef a le droit par défaut');

  // 3. Droit délégué par le chef : l'administrateur exempte jusqu'au B1 ; une seule exemption à la fois.
  await put(`/admin/users/${admin.id}/rights`, chief.token, { rights: [...adminDefaults, 'certificates.exempt'] });
  state = await post(route, admin.token, { levelCode: 'b1', reason });
  assert.deepEqual([state.exemption?.levelCode, state.exemption?.teachableLevels, state.exemption?.reason, state.canExempt,
    state.canRevoke, state.teaching?.status, state.teaching?.exemptUpTo],
  ['B1', ['A1', 'A2', 'B1'], reason, false, false, 'qualified', 'B1'], 'Exempté jusqu’au B1, retrait réservé au chef');
  await post(route, admin.token, { levelCode: 'A2', reason }, 409);
  // Retrait : ni l'administrateur qui a le droit (403), ni sans motif (400).
  await post(`${route}/revoke`, admin.token, { reason: 'Essai.' }, 403);
  await put(`/admin/users/${admin.id}/rights`, chief.token, { rights: adminDefaults });

  // 4. Titre acquis : niveaux A1 à B1 (profil limité), plus de mention, élève prévenu.
  let teaching = (await api('/me', untitled.token)).teaching;
  assert.deepEqual([teaching.status, teaching.level, teaching.exemptUpTo, teaching.teachableLevels],
    ['qualified', null, 'B1', ['A1', 'A2', 'B1']], 'Exemption : niveaux A1 à B1');
  assert.equal((await put('/me/teacher-profile', untitled.token, { ...v7Profile, levels: ['A1', 'B2'] }, 400)).message,
    'Votre exemption du certificat vous permet d’enseigner jusqu’au niveau B1.');
  assert.equal((await api('/me/teacher', pupil.token)).certificatePending, false, 'Titre acquis : plus de mention');
  assert.equal(outboxCount('identity.teacher_title_acquired', pupil.id), '1', 'Élève prévenu du titre acquis');

  // 5. Retrait par le chef, motif exigé : retour au statut du délai, élève gardé et sans nouvel avis.
  await post(`${route}/revoke`, chief.token, { reason: '' }, 400);
  state = await post(`${route}/revoke`, chief.token, { reason: 'Recette EVO-142 : exemption retirée.' });
  assert.deepEqual([state.exemption, state.history.length, state.history[0]?.revokedReason, state.teaching?.status],
    [null, 1, 'Recette EVO-142 : exemption retirée.', 'missing'], 'Retrait gardé dans l’historique');
  await post(`${route}/revoke`, chief.token, { reason: 'Encore.' }, 409);
  v7Chief(false);
  teaching = (await api('/me', untitled.token)).teaching;
  assert.deepEqual([teaching.status, Boolean(teaching.deadline), teaching.exemptUpTo ?? null], ['missing', true, null], 'Délai retrouvé');
  const card = await api('/me/teacher', pupil.token);
  assert.deepEqual([card.id, card.certificatePending], [untitled.id, true], 'Élève gardé, mention revenue');
  await runDaily();
  assert.equal(outboxCount('identity.teacher_title_pending', pupil.id), '1', 'Pas de nouvel avis à l’élève après le retrait');

  // 6. Avis, journal avec le motif, export du professeur.
  await runJob();
  await runJob('notifications');
  const pupilNotices = await v3Notices(pupil.token);
  assert.ok(pupilNotices.some((item) => item.kind === 'teacher_title_pending' && item.link === '/espace/contrat'), 'Avis « en attente »');
  assert.ok(pupilNotices.some((item) => item.kind === 'teacher_title_acquired'), 'Avis « titre acquis »');
  const teacherNotices = await v3Notices(untitled.token);
  assert.ok(teacherNotices.some((item) => item.kind === 'teacher_certificate_exempted'), 'Avis de l’exemption');
  assert.ok(teacherNotices.some((item) => item.kind === 'teacher_certificate_exemption_revoked'), 'Avis du retrait');
  const logged = (await api(`/admin/journal?actorId=${admin.id}`, chief.token)).entries
    .find((item) => item.action === 'identity.teacher_certificate_exempted');
  assert.match(logged?.summary ?? '', /^a exempté un professeur du certificat de langue \(niveaux A1 à B1\), motif : « Recette EVO-142/,
    'Journal : exemption et motif');
  const download = await fetch(gateway + '/api/v1/me/export', { headers: { Authorization: `Bearer ${untitled.token}` },
    signal: AbortSignal.timeout(20_000) });
  assert.equal(download.status, 200);
  const exported = JSON.stringify(await download.json());
  assert.ok(exported.includes('"certificateExemptions"') && exported.includes('Recette EVO-142 : exemption retirée.'),
    'Export : exemptions du professeur');
  console.log('Recette de l’exemption du certificat réussie · élève prévenu une fois, mention sur la carte et dans l’annuaire, '
    + 'droit certificates.exempt (403 sans lui, délégué), contrôles, exemption jusqu’au B1 (niveaux A1 à B1, profil limité), '
    + 'titre acquis et élève prévenu, une exemption à la fois, retrait par le chef seulement avec motif, délai retrouvé sans '
    + 'nouvel avis, avis du professeur, journal avec le motif, export.');
}

// Aide contextuelle (EVO-119) : choix gardés par compte (« plus tard » : retour dans quatre jours ; « je maîtrise déjà » :
// jamais), choix remplacé, aide coupée (choix gardés) puis « Revoir toutes les aides », contrôles (400 ; identifiant refusé
// par la passerelle : 404), choix propres à chaque compte, professeur, export des données.
{
  const helper = await v4Learner('v7-aide');
  const other = await v4Learner('v7-aide-tiers');
  assert.deepEqual(await api('/help', helper.token), { enabled: true, resetAt: null, choices: [] }, 'Aide activée par défaut');
  const later = await put('/help/tips/learner-cards', helper.token, { choice: 'later' });
  const postponed = later.choices.find((item) => item.tipId === 'learner-cards');
  const delay = Date.parse(postponed.until) - Date.now();
  assert.ok(postponed.choice === 'later' && delay > 3.9 * 86_400_000 && delay < 4.1 * 86_400_000, 'Plus tard : retour dans quatre jours');
  const mastered = await put('/help/tips/learner-cards', helper.token, { choice: 'mastered' });
  assert.deepEqual(mastered.choices.map((item) => [item.tipId, item.choice, item.until]), [['learner-cards', 'mastered', null]],
    'Choix remplacé : je maîtrise déjà');
  await put('/help/tips/learner-messages', helper.token, { choice: 'later' });
  await put('/help/tips/learner-messages', helper.token, { choice: 'never' }, 400);
  await put('/help/tips/learner-messages', helper.token, {}, 400);
  await put('/help/tips/Learner-Cards', helper.token, { choice: 'later' }, 404);
  assert.deepEqual((await api('/help', other.token)).choices, [], 'Choix propres à chaque compte');
  const off = await put('/help/settings', helper.token, { enabled: false });
  assert.deepEqual([off.enabled, off.choices.length], [false, 2], 'Aide coupée : choix gardés');
  await put('/help/settings', helper.token, {}, 400);
  const download = await fetch(gateway + '/api/v1/me/export', { headers: { Authorization: `Bearer ${helper.token}` },
    signal: AbortSignal.timeout(20_000) });
  assert.equal(download.status, 200);
  const exported = JSON.stringify(await download.json());
  assert.ok(exported.includes('"tipId":"learner-cards"') && exported.includes('"choice":"mastered"'), 'Export : choix d’aide');
  const reset = await post('/help/reset', helper.token, {});
  assert.deepEqual([reset.enabled, reset.choices.length, typeof reset.resetAt], [true, 0, 'string'], 'Revoir toutes les aides');
  const teacherHelp = await put('/help/tips/teacher-corrections', teacher.token, { choice: 'later' });
  assert.ok(teacherHelp.choices.some((item) => item.tipId === 'teacher-corrections'), 'Professeur : choix gardé');
  await post('/help/reset', teacher.token, {});
  console.log('Recette de l’aide contextuelle réussie · plus tard (quatre jours), je maîtrise déjà, choix remplacé, aide '
    + 'coupée puis toutes les aides revues, contrôles, comptes séparés, professeur, export.');
}

// Avis facultatifs (EVO-127) : fin de séance une fois par jour (note de « Séances » suivie de l'invitation), jamais deux
// demandes le même jour (fin de jeu refusée, fin de module et première utilisation gardées pour demain), contenu du
// moment contrôlé (400), « Ne plus demander pour ceci » (fins de séance retirées), « Plus tard » (retour dans trois jours),
// invitation d'un autre compte (404), indicateurs, export.
{
  const asker = await v4Learner('v7-avis-facultatifs');
  // Accord à l'analyse : ses demandes comptent dans les indicateurs.
  await put('/me/analytics-consent', asker.token, { granted: true });
  const ask = (body, status = 200) => post('/feedback/prompts', asker.token, body, status);
  const optionalModule = contentA1.modules[1] ?? contentA1.modules[0];
  const sessionBody = { targetKind: 'feature', targetRef: 'learner.seance', occasion: 'session_end' };
  const moduleBody = { targetKind: 'module', targetRef: optionalModule.id, occasion: 'module_end' };
  const session = await ask(sessionBody);
  assert.ok(session.ask && /^session:\d{4}-\d{2}-\d{2}$/.test(session.promptKey) && session.retryAfter === null, 'Fin de séance');
  assert.deepEqual(await ask(sessionBody), { ask: false, promptKey: null, retryAfter: null }, 'Une fois par jour');
  assert.equal((await ask({ targetKind: 'feature', targetRef: 'learner.jeux', occasion: 'game_end', game: 'paires' })).ask, false,
    'Pas deux demandes le même jour');
  const moduleToday = await ask(moduleBody);
  assert.ok(!moduleToday.ask && Date.parse(moduleToday.retryAfter) > Date.now(), 'Fin de module : redemandée demain');
  const firstUse = await ask({ targetKind: 'feature', targetRef: 'learner.cine', occasion: 'first_use' });
  assert.ok(!firstUse.ask && firstUse.retryAfter, 'Première utilisation : un autre jour');
  await ask({ targetKind: 'feature', targetRef: 'learner.cartes', occasion: 'session_end' }, 400);
  await ask({ targetKind: 'module', targetRef: optionalModule.id, occasion: 'game_end', game: 'paires' }, 400);
  await ask({ targetKind: 'feature', targetRef: 'learner.jeux', occasion: 'game_end' }, 400);
  await ask({ ...moduleBody, occasion: 'lesson_end' }, 400);
  const sessionRating = await put('/feedback/ratings/feature/learner.seance', asker.token, { title: 'Séances', rating: 4 });
  assert.equal(sessionRating.source, 'prompt', 'Note de « Séances » : réponse à la demande du jour');
  await post('/feedback/prompts/dismiss', asker.token, { promptKey: session.promptKey, choice: 'maybe' }, 400);
  await post('/feedback/prompts/dismiss', asker.token, { promptKey: `module:${optionalModule.id}`, choice: 'later' }, 404);
  await post('/feedback/prompts/dismiss', teacher.token, { promptKey: session.promptKey, choice: 'never' }, 404);
  assert.deepEqual(await post('/feedback/prompts/dismiss', asker.token, { promptKey: session.promptKey, choice: 'never' }),
    { promptKey: session.promptKey, choice: 'never', retryAfter: null }, 'Ne plus demander pour ceci');
  // Le lendemain (demandes du jour avancées d'un jour) : plus de fin de séance ; la fin de module est demandée.
  localSql(local.container, `update tracking.feedback_prompts set shown_at = shown_at - interval '1 day' where user_id = '${asker.id}';`);
  assert.equal((await ask(sessionBody)).ask, false, 'Fins de séance retirées');
  const moduleNext = await ask(moduleBody);
  assert.deepEqual([moduleNext.ask, moduleNext.promptKey], [true, `module:${optionalModule.id}`], 'Fin de module le lendemain');
  const later = await post('/feedback/prompts/dismiss', asker.token, { promptKey: moduleNext.promptKey, choice: 'later' });
  const delay = Date.parse(later.retryAfter) - Date.now();
  assert.ok(delay > 2.9 * 86_400_000 && delay < 3.1 * 86_400_000, 'Plus tard : trois jours');
  const waiting = await ask(moduleBody);
  assert.ok(!waiting.ask && Date.parse(waiting.retryAfter) === Date.parse(later.retryAfter), 'Revient à sa date');
  assert.ok((await api('/feedback/kpis?targetKind=feature', admin.token)).promptFunnel.shown >= 1, 'Indicateurs : demandes du jour');
  const exportFile = await fetch(gateway + '/api/v1/me/export', { headers: { Authorization: `Bearer ${asker.token}` },
    signal: AbortSignal.timeout(20_000) });
  assert.equal(exportFile.status, 200);
  const exportedText = JSON.stringify(await exportFile.json());
  assert.ok(exportedText.includes('"feedbackDeclined":["session"]') && exportedText.includes('"postponedUntil":"'),
    'Export : demandes retirées et reportées');
  console.log('Recette des avis facultatifs réussie · fin de séance une fois par jour, jamais deux demandes le même jour, '
    + 'fin de module et première utilisation reportées, contrôles, ne plus demander, plus tard (trois jours), indicateurs, export.');
}

// Statistiques de l'élève (EVO-130) : un élève suivi par le professeur de recette lit les siennes (35 jours, 12 semaines, 6 mois, périodes
// comparées, totaux cohérents avec les séries), son professeur référent et l'administration les lisent avec learnerId,
// un autre professeur, un autre élève et un suiveur sont refusés ; sans learnerId, un professeur reçoit 400.
{
  await runJob('sync', { allowErrors: true });
  const statsLearner = await v4Learner('v7-stats', teacher.id);
  const own = await api('/tracking/stats', statsLearner.token);
  assert.equal(own.learnerId, statsLearner.id);
  assert.match(own.today, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual([own.days.length, own.weeks.length, own.months.length], [35, 12, 6], 'Séries : 35 jours, 12 semaines, 6 mois');
  assert.equal(own.days.at(-1).date, own.today, 'Dernier jour : aujourd’hui (Paris)');
  const sumOf = (list, key) => list.reduce((total, item) => total + item[key], 0);
  assert.ok(sumOf(own.days, 'activities') <= own.totals.activities && sumOf(own.days, 'sessions') <= own.totals.sessions,
    'Totaux depuis le début : au moins les 35 derniers jours');
  assert.equal(own.periods.last7.activities, sumOf(own.days.slice(-7), 'activities'), '7 derniers jours = somme des jours');
  for (const key of ['last7', 'previous7', 'last30', 'previous30']) {
    assert.ok(own.periods[key].activeDays >= 0 && own.periods[key].activeDays <= (key.endsWith('7') ? 7 : 30), key);
  }
  assert.ok(Array.isArray(own.exams) && Array.isArray(own.mocks) && Array.isArray(own.competences));
  assert.deepEqual((await api(`/tracking/stats?learnerId=${statsLearner.id}`, teacher.token)).totals, own.totals, 'Référent : même vue');
  assert.equal((await api(`/tracking/stats?learnerId=${statsLearner.id}`, admin.token)).learnerId, statsLearner.id, 'Administration');
  await api(`/tracking/stats?learnerId=${statsLearner.id}`, otherTeacher.token, { status: 403 });
  const stranger = await v4Learner('v7-stats-tiers');
  await api(`/tracking/stats?learnerId=${statsLearner.id}`, stranger.token, { status: 403 });
  assert.equal((await api(`/tracking/stats?learnerId=${stranger.id}`, stranger.token)).learnerId, stranger.id, 'Soi-même avec learnerId');
  await api('/tracking/stats', teacher.token, { status: 400 });
  await api('/tracking/stats?learnerId=abc', statsLearner.token, { status: 400 });
  console.log('Recette des statistiques de l’élève réussie · séries (jours, semaines, mois), périodes comparées, totaux, '
    + 'référent et administration, refus d’un tiers, contrôles.');
}

// --- Consignes en allemand, traduisibles (EVO-128) ----------------------------------------------------------------------
// Langue des consignes de l'élève (réglage général, choix par cours, refus) ; consignes A1 importées avec leur version
// allemande (dictionnaire content/i18n/consignes-de) au catalogue et dans la bibliothèque ; titres et consignes d'exercice.
{
  const reader = await createAccount('consignes', 'learner', teacher.id);
  localSql(local.container, `update identity.profiles set language_id = 'de' where id = '${reader.id}';`);
  const route = '/learning/instruction-language';
  assert.deepEqual(await api(route, reader.token), { general: 'auto', scopes: {} }, 'Langue des consignes : selon le niveau par défaut');
  assert.deepEqual(await put(route, reader.token, { language: 'de' }), { general: 'de', scopes: {} }, 'Réglage général : allemand');
  assert.deepEqual(await put(route, reader.token, { scope: 'a1-hallo', language: 'fr' }), { general: 'de', scopes: { 'a1-hallo': 'fr' } },
    'Choix propre au cours a1-hallo');
  assert.deepEqual(await put(route, reader.token, { scope: 'exam-a2', language: 'de' }),
    { general: 'de', scopes: { 'a1-hallo': 'fr', 'exam-a2': 'de' } }, 'Choix propre aux examens A2');
  assert.deepEqual(await put(route, reader.token, { scope: 'a1-hallo', language: 'auto' }), { general: 'de', scopes: { 'exam-a2': 'de' } },
    'auto retire le choix du cours');
  await put(route, reader.token, { scope: 'A1 Hallo', language: 'de' }, 400);
  await put(route, reader.token, { language: 'en' }, 400);
  assert.deepEqual(await api(route, reader.token), { general: 'de', scopes: { 'exam-a2': 'de' } }, 'Choix relus sur un autre appareil');

  const a1Document = await api(`/catalogue/versions/${trackA1.versionId}`, staffToken);
  const a1Activities = a1Document.modules.flatMap((module) => module.activities);
  const a1Questions = a1Activities.filter((activity) => activity.kind === 'exercise').flatMap((activity) => activity.questions);
  const germanPrompts = a1Questions.filter((question) => question.promptDe);
  assert.ok(germanPrompts.length >= a1Questions.length / 2, `Énoncés A1 en allemand : ${germanPrompts.length} sur ${a1Questions.length}`);
  assert.ok(germanPrompts.every((question) => !question.promptDe.includes('[fr') && question.promptDe !== question.prompt),
    'Version allemande distincte, sans marqueur');
  assert.ok(a1Activities.filter((activity) => activity.titleDe).length >= a1Activities.length / 2, 'Titres A1 en allemand');
  assert.ok(a1Activities.filter((activity) => activity.lesson?.descriptionDe).length >= 50, 'Consignes d’exercices et de missions A1 en allemand');
  const source = contentA1.modules.flatMap((module) => module.activities)
    .find((activity) => activity.kind === 'exercise' && activity.questions?.some((question) => importedPrompt(question).promptDe));
  const served = await api(`/learning/library/${trackA1.versionId}/activities/${source.id}`, reader.token);
  assertNoLeak([served], `Bibliothèque A1 (${source.id})`);
  for (const question of served.questions) {
    const expected = importedPrompt(source.questions.find((entry) => entry.id === question.id));
    assert.deepEqual([question.prompt, question.promptDe], [expected.prompt, expected.promptDe], `${source.id}/${question.id} : énoncé et version allemande`);
  }
  assert.ok(served.titleDe && served.lesson?.descriptionDe, `${source.id} : titre et consigne en allemand dans la bibliothèque`);
  console.log(`Recette des consignes en allemand réussie · langue des consignes (selon le niveau, réglage général, choix par cours, `
    + `retrait, refus), ${germanPrompts.length} énoncés A1 en allemand au catalogue, titres et consignes d’exercices, bibliothèque.`);
}

// --- Contrat terminé, nouveau contrat (EVO-118) --------------------------------------------------------------------------
// Parcours d'un élève débutant (test « débutant déclaré ») terminé en base, objectif A1 atteint : l'accueil annonce le
// niveau atteint ; un nouveau contrat part de A1 sans repasser le test (A2 refusé : au-dessus du niveau atteint) ; le
// nouveau brouillon devient le parcours de l'élève.
{
  const learner = await v4Learner('v8-nouveau-contrat');
  await api('/me', learner.token);
  const first = await v7Path(learner, 'A1');
  // Parcours seul passé « terminé » (ses niveaux, sans inscription, restent prévus) : c'est son état qui compte ici.
  localSql(local.container, `update learning.paths set status = 'completed', ended_at = now() where id = '${first.id}';`);
  const onboarding = await api('/learning/onboarding', learner.token);
  assert.deepEqual([onboarding.reachedLevel, onboarding.completed, onboarding.path?.status], ['A1', true, 'completed'],
    'Niveau atteint annoncé par l’accueil');
  const body = { placementAttemptId: first.placementAttemptId, targetLevel: 'A2', startDate: inDays(1), targetDate: inDays(200) };
  await post('/learning/paths', learner.token, { ...body, startLevel: 'A2', targetLevel: 'B1' }, 409);
  const renewed = await post('/learning/paths', learner.token, { ...body, startLevel: 'A1' }, 201);
  assert.deepEqual([renewed.status, renewed.startLevel, renewed.targetLevel], ['draft', 'A1', 'A2'], 'Nouveau contrat depuis le niveau atteint');
  assert.equal((await api('/learning/path', learner.token)).id, renewed.id, 'Le nouveau brouillon est le parcours de l’élève');
  assert.equal((await api('/learning/onboarding', learner.token)).completed, false, 'Accueil repris aux jours et au planning');
  console.log('Recette « nouveau contrat » (EVO-118) réussie · niveau atteint annoncé, départ du niveau atteint sans nouveau '
    + 'test, départ plus haut refusé, nouveau brouillon.');
}

// --- Messagerie complétée (EVO-129) : « en train d'écrire », réactions, réponses, suppression, groupes, pièces jointes --
// Un professeur et deux élèves dont il est le référent, un élève tiers. Fil « teacher » : signal « en train d'écrire »,
// réponse citée, réaction par émoji, suppression (« Message supprimé », citation comprise). Groupe : contacts, création,
// non-lus et cloche, rôle, départ (« a quitté »), refus d'un tiers, groupe tenu par la route interne (classes). Pièce
// jointe privée : dépôt direct, contrôle du type réel, lecture par une adresse signée de 5 minutes, refus des tiers.
{
  const raw129 = async (path, token, { method = 'GET', body } = {}) => {
    const response = await fetch(gateway + '/api/v1' + path, {
      method, headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(12_000),
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const coach = await createStaff('prof-messagerie', 'teacher');
  const ana = await v4Learner('messagerie-ana', coach.id);
  const ben = await v4Learner('messagerie-ben', coach.id);
  const stranger = await v4Learner('messagerie-tiers');
  const thread = `/messages/threads/${ana.id}/teacher`;

  // 1. « En train d'écrire » : 204 pour qui écrit dans le fil, 403 pour un tiers ; rien n'est enregistré.
  assert.equal((await raw129('/messages/typing', ana.token, { method: 'POST', body: { learnerId: ana.id, channel: 'teacher' } })).status, 204);
  assert.equal((await raw129('/messages/typing', stranger.token, { method: 'POST', body: { learnerId: ana.id, channel: 'teacher' } })).status, 403);

  // 2. Réponse citée, réaction, suppression.
  const question = await post(thread, ana.token, { text: 'Je peux réviser le parfait ce soir ?', clientId: randomUUID() }, 201);
  const answer = await post(thread, coach.token, { text: 'Oui, commence par le module 4.', clientId: randomUUID(), replyTo: question.id }, 201);
  assert.deepEqual([answer.replyTo?.id, answer.replyTo?.deleted, answer.replyTo?.preview],
    [question.id, false, 'Je peux réviser le parfait ce soir ?']);
  assert.equal((await raw129(thread, coach.token, { method: 'POST', body: { text: 'x', clientId: randomUUID(), replyTo: randomUUID() } })).status,
    404, 'Réponse à un message absent du fil');
  const reacted = await put(`/messages/${question.id}/reaction`, coach.token, { emoji: '👍' });
  assert.deepEqual(reacted.reactions.map((item) => [item.emoji, item.count, item.mine]), [['👍', 1, true]]);
  await put(`/messages/${question.id}/reaction`, coach.token, { emoji: 'super' }, 400);
  assert.ok([403, 404].includes((await raw129(`/messages/${question.id}/reaction`, stranger.token, { method: 'PUT', body: { emoji: '👍' } })).status),
    'Un tiers ne réagit pas');
  const seen = (await api(thread, ana.token)).messages.find((item) => item.id === question.id);
  assert.deepEqual(seen.reactions.map((item) => [item.emoji, item.mine, item.people.length]), [['👍', false, 1]]);
  await post(`/messages/${question.id}/delete`, coach.token, {}, 404);
  assert.deepEqual(await post(`/messages/${question.id}/delete`, ana.token, {}), { id: question.id, deleted: true });
  const afterDelete = (await api(thread, coach.token)).messages;
  assert.deepEqual([afterDelete.find((item) => item.id === question.id)?.deleted, afterDelete.find((item) => item.id === question.id)?.text],
    [true, '']);
  assert.equal(afterDelete.find((item) => item.id === answer.id)?.replyTo?.deleted, true, 'Citation « Message supprimé »');

  // 3. Groupes : contacts du professeur, création, non-lus, rôle, départ ; jamais un tiers.
  const contacts = (await api('/groups/contacts', coach.token)).contacts.map((item) => item.id);
  assert.ok(contacts.includes(ana.id) && contacts.includes(ben.id) && !contacts.includes(stranger.id), 'Contacts : ses élèves seulement');
  assert.equal((await raw129('/groups', coach.token, { method: 'POST',
    body: { name: 'Groupe refusé', memberIds: [stranger.id], clientId: randomUUID() } })).status, 403);
  await post('/groups', admin.token, { name: 'Administration', memberIds: [ana.id], clientId: randomUUID() }, 403);
  const groupClient = randomUUID();
  const group = await post('/groups', coach.token, { name: 'Révisions du jeudi', memberIds: [ana.id, ben.id], clientId: groupClient }, 201);
  assert.deepEqual([group.group.kind, group.group.role, group.members.length, group.canManage],
    ['group', 'owner', 3, true]);
  assert.equal((await post('/groups', coach.token, { name: 'Révisions du jeudi', memberIds: [ana.id, ben.id], clientId: groupClient }, 201))
    .group.id, group.group.id, 'Création rejouée');
  const groupPath = `/groups/${group.group.id}`;
  const hello = await post(`${groupPath}/messages`, coach.token, { text: 'Bienvenue dans le groupe !', clientId: randomUUID() }, 201);
  const benGroups = (await api('/groups', ben.token)).groups;
  assert.deepEqual(benGroups.map((item) => [item.id, item.unread]), [[group.group.id, 1]]);
  const benSummary = await api('/notifications/summary', ben.token);
  assert.ok((benSummary.todo.find((item) => item.kind === 'messages')?.count ?? 0) >= 1, 'Non-lus du groupe dans la cloche');
  assert.equal((await post(`${groupPath}/read`, ben.token, { upTo: hello.id })).unread, 0);
  await expectRefused129(raw129, `${groupPath}/messages`, stranger.token);
  await put(`${groupPath}/members/${ana.id}`, coach.token, { role: 'admin' });
  await post(`${groupPath}/leave`, ben.token, {});
  const events = (await api(`${groupPath}/messages`, coach.token)).messages.filter((item) => item.kind === 'event').map((item) => item.event);
  assert.deepEqual(events, ['created', 'role', 'left']);
  assert.equal((await raw129(groupPath, ben.token)).status, 404, 'Plus membre : groupe introuvable');
  // EVO-145 : avis d'ajout à chaque membre (jamais au créateur, un seul malgré la création rejouée), de retrait au membre
  // retiré par un autre (jamais à celui qui part de lui-même) ; catégorie « group », lien vers le groupe ou l'onglet.
  const groupLink = `/espace/messages?onglet=groupes&groupe=${group.group.id}`;
  const groupNotices = async (token, kind) => (await api('/notifications?limit=50', token)).items.filter((item) => item.kind === kind);
  assert.deepEqual((await groupNotices(ana.token, 'group_added')).map((item) => [item.title, item.link]),
    [['Ajout au groupe « Révisions du jeudi »', groupLink]], 'Avis d’ajout à la création');
  assert.equal((await groupNotices(coach.token, 'group_added')).length, 0, 'Jamais au créateur');
  assert.equal((await groupNotices(ben.token, 'group_removed')).length, 0, 'Départ de soi-même : aucun avis');
  await post(`${groupPath}/members`, coach.token, { memberIds: [ben.id] });
  assert.equal((await groupNotices(ben.token, 'group_added')).length, 2, 'Ajouté de nouveau : nouvel avis');
  await post(`${groupPath}/members/${ben.id}/remove`, coach.token, {});
  assert.deepEqual((await groupNotices(ben.token, 'group_removed')).map((item) => [item.title, item.link]),
    [['Retrait du groupe « Révisions du jeudi »', '/espace/messages?onglet=groupes']], 'Avis de retrait');

  // 4. Groupe tenu par la route interne (classes, EVO-120) : membres remplacés, ni ajout ni départ par l'interface.
  const classId = randomUUID();
  const synced = await json(`${trackingJobs}/v1/internal/tracking/groups/class/${classId}`, { method: 'PUT',
    headers: { 'X-Linguacap-Internal': internalSecret, 'X-Linguacap-Actor': coach.id },
    body: { name: 'Classe A2 de recette', ownerId: coach.id, members: [{ id: ana.id, role: 'member' }, { id: ben.id, role: 'member' }] } });
  assert.deepEqual([synced.created, synced.added], [true, 3]);
  const resynced = await json(`${trackingJobs}/v1/internal/tracking/groups/class/${classId}`, { method: 'PUT',
    headers: { 'X-Linguacap-Internal': internalSecret, 'X-Linguacap-Actor': coach.id },
    body: { name: 'Classe A2 de recette', ownerId: coach.id, members: [{ id: ana.id, role: 'member' }] } });
  assert.deepEqual([resynced.groupId, resynced.created, resynced.added, resynced.removed], [synced.groupId, false, 0, 1]);
  assert.equal((await raw129(`/groups/${synced.groupId}/leave`, ana.token, { method: 'POST', body: {} })).status, 409);
  await post('/groups', coach.token, { kind: 'class', name: 'Classe', memberIds: [ana.id], clientId: randomUUID() }, 400);

  // 5. Pièce jointe : dépôt direct dans l'espace privé, contrôle du type réel, adresse signée, refus des tiers.
  const reservation = await post('/messages/attachments', ana.token, { fileName: 'tableau.png', mimeType: 'image/png',
    size: firstPicture.length }, 201);
  assert.equal(new URL(reservation.uploadUrl).origin, local.api);
  assert.ok(!(await sendFile(reservation, firstPicture, 'image/png', ben.token)).ok, 'Un autre compte ne dépose pas au chemin réservé');
  assert.ok((await sendFile(reservation, firstPicture, 'image/png', ana.token)).ok);
  const attachment = await post(`/messages/attachments/${reservation.id}/finalize`, ana.token, {});
  assert.deepEqual([attachment.kind, attachment.name, attachment.size], ['image', 'tableau.png', firstPicture.length]);
  const fake = await post('/messages/attachments', ana.token, { fileName: 'faux.pdf', mimeType: 'application/pdf', size: 12 }, 201);
  assert.ok((await sendFile(fake, Buffer.from('pas un PDF !'), 'application/pdf', ana.token)).ok);
  assert.equal((await raw129(`/messages/attachments/${fake.id}/finalize`, ana.token, { method: 'POST', body: {} })).status, 422,
    'Type réel contrôlé');
  await post('/messages/attachments', ana.token, { fileName: 'gros.pdf', mimeType: 'application/pdf', size: 11 * 1024 * 1024 }, 400);
  const withFile = await post(thread, ana.token, { text: '', clientId: randomUUID(), attachments: [attachment.id] }, 201);
  assert.deepEqual(withFile.attachments.map((item) => item.id), [attachment.id]);
  const links = (await post('/messages/attachments/links', coach.token, { ids: [attachment.id] })).links;
  assert.equal(links.length, 1, 'Le professeur du fil lit la pièce jointe');
  const download = await fetch(links[0].url, { signal: AbortSignal.timeout(12_000) });
  assert.equal(download.status, 200);
  assert.equal(Buffer.from(await download.arrayBuffer()).length, firstPicture.length);
  assert.deepEqual((await post('/messages/attachments/links', stranger.token, { ids: [attachment.id] })).links, [], 'Jamais pour un tiers');
  await post(`/messages/${withFile.id}/delete`, ana.token, {});
  assert.deepEqual((await post('/messages/attachments/links', coach.token, { ids: [attachment.id] })).links, [], 'Retirée avec son message');
  assert.equal(localQuery(local.container, `select status from media.message_files where id = '${attachment.id}';`), 'removed');
  console.log('Recette de la messagerie complétée (EVO-129) réussie · « en train d’écrire », réponse citée, réaction, suppression, '
    + 'groupes (contacts, non-lus, rôle, départ, groupe tenu par la route interne), pièce jointe privée contrôlée et retirée.');
}

// --- Lot A : classes (EVO-120) et ressources d'école partagées (EVO-126) ------------------------------------------
// Professeur seul et ses deux élèves (classe personnelle par objectif) ; école avec une classe « par niveau atteint » dont
// le niveau suit la progression simulée ; départ d'un élève de l'école ; avis ; ressource d'école modifiée par un
// collègue (version, 409, historique), auteur parti puis effacé ; routes internes des cercles (secret, statuts).
{
  const raw = async (path, token, { method = 'GET', body } = {}) => {
    const response = await fetch(gateway + '/api/v1' + path, {
      method, headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(12_000),
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const done = async (path, token, body = {}, method = 'POST') => {
    const result = await raw(path, token, { method, body });
    assert.ok([200, 201, 204].includes(result.status), `${method} ${path} : ${result.status} ${result.body?.message ?? ''}`);
    return result.body;
  };
  const eventually = async (check) => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await check();
      } catch (error) {
        if (attempt >= 20) throw error;
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    }
  };
  const expectStatus = async (path, token, status, options) => {
    const result = await raw(path, token, options);
    assert.equal(result.status, status, `${options?.method ?? 'GET'} ${path} · ${result.body?.message ?? ''}`);
    return result.body;
  };
  const circles = `${identityJobs}/v1/internal/identity/circles`;
  const internal = (actorId) => ({ 'X-Linguacap-Internal': internalSecret, 'X-Linguacap-Actor': actorId });

  // 1. Professeur seul et deux élèves : classe personnelle par objectif B1, lue de ses seuls membres.
  const solo = await createStaff('classe-solo', 'teacher');
  const pupilA = await v4Learner('classe-alpha', solo.id);
  const pupilB = await v4Learner('classe-beta', solo.id);
  const stranger = await v4Learner('classe-tiers');
  const offered = await api('/classes/candidates?mode=target&level=B1', solo.token);
  assert.equal(offered.scope.kind, 'teacher', 'Professeur seul : ses élèves');
  assert.deepEqual(new Set(offered.learners.map((item) => item.id)), new Set([pupilA.id, pupilB.id]));
  await expectStatus('/classes/candidates?mode=target&level=B1', pupilA.token, 403);
  await expectStatus('/classes/candidates?mode=random&level=B1', solo.token, 400);
  const clientId = randomUUID();
  const personal = await post('/classes', solo.token, { mode: 'target', levelCode: 'B1', learnerIds: [pupilA.id, pupilB.id], clientId }, 201);
  assert.deepEqual([personal.name, personal.school, personal.learners.length, personal.me.role, personal.me.canManage],
    ['B1 · objectif', null, 2, 'teacher', true], 'Classe personnelle, nom proposé');
  assert.equal((await post('/classes', solo.token, { mode: 'target', levelCode: 'B1', learnerIds: [], clientId }, 200)).id, personal.id,
    'clientId rejoué : la même classe');
  await post('/classes', solo.token, { mode: 'target', levelCode: 'B1', learnerIds: [stranger.id], clientId: randomUUID(), name: 'Autre' }, 409);
  await post('/classes', solo.token, { mode: 'target', levelCode: 'B1', learnerIds: [], clientId: randomUUID(), name: 'b1 · OBJECTIF' }, 409);
  const seenByA = await api(`/classes/${personal.id}`, pupilA.token);
  assert.equal(seenByA.me.role, 'learner');
  assert.equal(seenByA.learners.find((item) => item.id === pupilB.id)?.name, 'Recette C.', 'Camarade en « Prénom I. »');
  assert.equal(seenByA.suggestions, null, 'Propositions réservées aux professeurs');
  await expectStatus(`/classes/${personal.id}`, stranger.token, 403);
  assert.equal((await api('/me', pupilA.token)).classCount, 1, 'classCount de l’élève');
  const mates = await eventually(async () => {
    const list = await api(`/classes/${personal.id}/classmates`, pupilA.token);
    assert.equal(list.classmates.length, 2, 'Classe projetée dans Suivi');
    return list;
  });
  await expectStatus(`/classes/${personal.id}/classmates`, stranger.token, 403);
  assert.equal(mates.classmates.find((item) => item.me)?.learnerId, pupilA.id);
  // Conversation de la classe (EVO-120 et EVO-129) : groupe tenu, créé par la projection de Suivi, propriétaire le
  // professeur, membres les élèves de la classe ; un élève extérieur ne le voit pas.
  const classChat = await eventually(async () => {
    const chat = (await api('/groups', solo.token)).groups.find((group) => group.kind === 'class' && group.refId === personal.id);
    assert.ok(chat?.managed, 'Conversation de groupe de la classe créée');
    return chat;
  });
  const chatDetail = await api(`/groups/${classChat.id}`, pupilA.token);
  assert.deepEqual(chatDetail.members.map((member) => member.id).sort(), [solo.id, pupilA.id, pupilB.id].sort(),
    'Membres de la conversation : le professeur et les élèves de la classe');
  assert.ok(!(await api('/groups', stranger.token)).groups.some((group) => group.id === classChat.id), 'Conversation fermée aux autres');
  const weekRanking = await api(`/classes/${personal.id}/ranking?period=week`, pupilB.token);
  assert.deepEqual([weekRanking.classId, weekRanking.period, weekRanking.levels], [personal.id, 'week', []]);
  await expectStatus(`/classes/${personal.id}/ranking?period=month`, pupilB.token, 400);
  // Avis class_added aux élèves, jamais au professeur qui crée.
  await runJob('notifications');
  assert.ok((await v3Notices(pupilA.token)).some((item) => item.kind === 'class_added' && item.link === `/espace/classes/${personal.id}`),
    'Avis « Vous faites partie de la classe »');
  assert.ok(!(await v3Notices(solo.token)).some((item) => item.kind === 'class_added'), 'Jamais à l’auteur');

  // Routes internes des cercles : secret exigé, statuts 403, 404 ; formes du plan §1.3.
  const circleA = await json(`${circles}/${pupilA.id}`, { headers: internal(solo.id) });
  assert.deepEqual([circleA.userId, circleA.role, circleA.school], [pupilA.id, 'learner', null]);
  assert.deepEqual(circleA.classes.map((item) => [item.id, item.role, item.levelCode, item.mode, item.schoolId]),
    [[personal.id, 'learner', 'B1', 'target', null]]);
  await json(`${circles}/${pupilA.id}`, { status: 403 });
  await json(`${circles}/${randomUUID()}`, { headers: internal(solo.id), status: 404 });
  const members = await json(`${circles}/members`, { method: 'POST', headers: internal(solo.id),
    body: { viewerId: pupilA.id, scope: { kind: 'class', id: personal.id } } });
  assert.deepEqual([members.scope.kind, members.scope.id, members.scope.levelCode, members.viewerRole, members.members.length],
    ['class', personal.id, 'B1', 'learner', 3]);
  assert.equal(members.members.find((item) => item.id === pupilB.id)?.shortName, 'Recette C.');
  await json(`${circles}/members`, { method: 'POST', headers: internal(solo.id), status: 403,
    body: { viewerId: stranger.id, scope: { kind: 'class', id: personal.id } } });
  await json(`${circles}/members`, { method: 'POST', headers: internal(solo.id), status: 404,
    body: { viewerId: pupilA.id, scope: { kind: 'class', id: randomUUID() } } });
  const shared = await json(`${circles}/check`, { method: 'POST', headers: internal(solo.id),
    body: { viewerId: pupilA.id, otherIds: [pupilB.id, stranger.id] } });
  assert.deepEqual(shared.shared, [{ id: pupilB.id, school: false, classIds: [personal.id] }], 'Seuls les cercles partagés');

  // 2. École : classe « par niveau atteint » ; le niveau suit la majorité stricte après la progression simulée.
  const principal = await createStaff('classe-principal', 'teacher');
  const colleague = await createStaff('classe-collegue', 'teacher');
  const learners = [await v4Learner('classe-un'), await v4Learner('classe-deux'), await v4Learner('classe-trois')];
  const created = await done('/schools', principal.token, { name: `École des classes ${suffix}` });
  const schoolId = created.id;
  await done(`/schools/${schoolId}/requests`, colleague.token, {});
  await done(`/schools/${schoolId}/requests/${colleague.id}/accept`, principal.token, {});
  for (const learner of learners) {
    await done(`/schools/${schoolId}/requests`, learner.token, {});
    await done(`/schools/${schoolId}/requests/${learner.id}/accept`, colleague.token, {});
  }
  const schoolOffer = await api('/classes/candidates?mode=reached&level=A1', colleague.token);
  assert.deepEqual([schoolOffer.scope.kind, schoolOffer.scope.schoolId], ['school', schoolId]);
  assert.ok(schoolOffer.teachers.some((item) => item.id === principal.id), 'Co-professeurs : professeurs de l’école');
  const reached = await post('/classes', colleague.token, { mode: 'reached', levelCode: 'A1', learnerIds: learners.map((item) => item.id),
    clientId: randomUUID() }, 201);
  assert.deepEqual([reached.name, reached.school?.id, reached.levelCode], ['Niveau A1', schoolId, 'A1'], 'Classe de l’école');
  await put(`/classes/${reached.id}`, colleague.token, { levelCode: 'B1' }, 409);
  await put(`/classes/${reached.id}`, principal.token, { description: 'Groupe du soir.' }, 200);
  for (const learner of learners.slice(0, 2)) {
    localSql(local.container, `with path as (insert into learning.paths (learner_id, status, start_level, target_level, start_date,
        target_date, initial_target_date, created_by)
      values ('${learner.id}', 'active', 'A1', 'B1', current_date, current_date + 300, current_date + 300, '${learner.id}') returning id)
      insert into learning.path_steps (path_id, rank, level_code, track_version_id, track_version_number)
      select id, 1, 'A2', gen_random_uuid(), 1 from path;`);
  }
  const progress = await json(`${learningInternal}/v1/internal/learning/progress`, { method: 'POST', headers: internal(colleague.id),
    body: { learnerIds: learners.map((item) => item.id) } });
  assert.deepEqual(progress.map((item) => item.currentLevel), ['A2', 'A2'], 'currentLevel de la progression interne');
  await runDaily();
  assert.equal((await api(`/classes/${reached.id}`, colleague.token)).levelCode, 'A2', 'Majorité stricte (2 sur 3) : A2');
  assert.equal(localQuery(local.container, `select count(*) from identity.outbox_events
    where type = 'identity.class_level_changed' and subject_id = '${reached.id}';`), '1');
  await runJob('notifications');
  assert.ok((await v3Notices(learners[2].token)).some((item) => item.kind === 'class_level_changed'), 'Avis du niveau');
  const schoolCircle = await json(`${circles}/${learners[0].id}`, { headers: internal(colleague.id) });
  assert.deepEqual([schoolCircle.school?.id, schoolCircle.school?.role, schoolCircle.school?.status], [schoolId, 'learner', 'active']);
  const schoolMembers = await json(`${circles}/members`, { method: 'POST', headers: internal(colleague.id),
    body: { viewerId: principal.id, scope: { kind: 'school', id: schoolId } } });
  assert.equal(schoolMembers.viewerRole, 'principal');
  assert.equal(schoolMembers.members.length, 5, 'Principal, professeur et trois élèves');

  // 3. Un élève qui quitte l'école sort de la classe.
  await done(`/schools/${schoolId}/members/${learners[2].id}/remove`, principal.token, {});
  assert.ok(!(await api(`/classes/${reached.id}`, colleague.token)).learners.some((item) => item.id === learners[2].id),
    'Élève parti de l’école : hors de la classe');
  assert.equal(localQuery(local.container, `select data->>'reason' from identity.outbox_events
    where type = 'identity.class_member_removed' and subject_id = '${reached.id}' and learner_id = '${learners[2].id}';`), 'left_school');

  // 5. Ressource d'école : partagée par défaut, modifiée par un collègue (version, 409, historique), auteur parti puis effacé.
  const resource = await post('/learning/resources', colleague.token, { kind: 'instruction', title: 'Consigne de l’école',
    instructions: 'Présentez votre ville en trois phrases.', estimatedMinutes: 10, languageId: 'de' }, 201);
  assert.deepEqual([resource.shared, resource.schoolId, resource.version, resource.canEdit], [true, schoolId, 1, true]);
  assert.ok((await api('/learning/resources?scope=school', principal.token)).resources.some((item) => item.id === resource.id));
  await expectStatus('/learning/resources?scope=school', solo.token, 403);
  const edit = { kind: 'instruction', title: 'Consigne de l’école (revue)', instructions: 'Présentez votre ville en quatre phrases.',
    estimatedMinutes: 12, languageId: 'de' };
  await put(`/learning/resources/${resource.id}`, principal.token, edit, 400);
  const edited = await put(`/learning/resources/${resource.id}`, principal.token, { ...edit, version: 1 });
  assert.deepEqual([edited.version, edited.updatedBy?.id], [2, principal.id]);
  const stale = await raw(`/learning/resources/${resource.id}`, colleague.token, { method: 'PUT', body: { ...edit, version: 1 } });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.message, 'Un autre professeur vient de modifier cette ressource : rechargez-la avant de l’enregistrer.');
  const history = await api(`/learning/resources/${resource.id}/history`, colleague.token);
  assert.deepEqual(history.revisions.map((item) => item.change), ['edited', 'created']);
  assert.ok(history.revisions[0].fields.includes('title'));
  await expectStatus(`/learning/resources/${resource.id}/history`, solo.token, 403);
  const copy = await post(`/learning/resources/${resource.id}/duplicate`, colleague.token, {}, 201);
  assert.deepEqual([copy.shared, copy.ownerId], [false, colleague.id], 'Copie personnelle');
  // L'auteur quitte l'école : il perd l'accès ; le principal reprend sa classe (owner_left).
  await done(`/schools/${schoolId}/leave`, colleague.token, {});
  await expectStatus(`/learning/resources/${resource.id}`, colleague.token, 403);
  const handed = await api(`/classes/${reached.id}`, principal.token);
  assert.equal(handed.owner.id, principal.id, 'Le principal reprend la classe du professeur parti');
  // Effacé, l'auteur signe « Compte supprimé » ; la ressource et son fichier restent pour l'école.
  await post(`/admin/users/${colleague.id}/deletion`, admin.token, { when: 'now', reason: 'Demande du professeur (recette).' }, 201);
  await runDaily();
  const kept = await api(`/learning/resources/${resource.id}`, principal.token);
  assert.equal(kept.author.name, 'Compte supprimé', 'Ressource d’école gardée, auteur « Compte supprimé »');
  assert.equal(localQuery(local.container, `select count(*) from learning.teacher_resources where id = '${copy.id}';`), '0',
    'Copie personnelle effacée avec son auteur');
  console.log('Recette des classes et des ressources d’école réussie · classe personnelle par objectif, propositions, rejeu, '
    + '403 pour un tiers, « Prénom I. », camarades et classement dans Suivi, avis, cercles internes ; classe d’école qui suit '
    + 'la majorité (A2), élève parti de l’école ; ressource partagée, version et 409, historique, copie, auteur parti puis '
    + 'effacé (« Compte supprimé »).');
}

// --- Quiz en direct (lot C, EVO-122) et quiz partagés de l'école (EVO-126) ------------------------------------------
// Une école (principal, professeur, trois élèves) ; quiz partagé modifié par un collègue (version, 409, historique) ;
// quiz proposé par LinguaKlar sur l'A1 publié ; partie de l'école : deux élèves rejoignent par le code, un tiers reçoit
// 404 ; état sans corrigé avant la révélation ; réponse tardive refusée (attente réelle), doublon 409 ; points, série,
// classement, fin et résultats ; politique et fonction de contrôle des canaux « live: » ; partie d'une classe (lot A).
{
  const raw = async (path, token, { method = 'GET', body } = {}) => {
    const response = await fetch(gateway + '/api/v1' + path, {
      method, headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(12_000),
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const done = async (path, token, body = {}, method = 'POST') => {
    const result = await raw(path, token, { method, body });
    assert.ok([200, 201, 204].includes(result.status), `${method} ${path} : ${result.status} ${result.body?.message ?? ''}`);
    return result.body;
  };
  const refused = async (path, token, status, message, options = { method: 'POST', body: {} }) => {
    const result = await raw(path, token, options);
    assert.equal(result.status, status, `${options.method} ${path} · ${result.body?.message ?? ''}`);
    if (message) assert.equal(result.body?.message, message);
    return result.body;
  };
  const NO_GAME = 'Aucune partie en cours ne porte ce code.';

  // École : principal, professeur, trois élèves ; un élève et un professeur hors de l'école.
  const principal = await createStaff('quiz-principal', 'teacher');
  const colleague = await createStaff('quiz-prof', 'teacher');
  const lea = await v4Learner('quiz-lea');
  const nora = await v4Learner('quiz-nora');
  const tom = await v4Learner('quiz-tom');
  const outsider = await v4Learner('quiz-dehors');
  const created = await done('/schools', principal.token, { name: `École des quiz ${suffix}`, description: 'École de la recette des quiz.' });
  const schoolId = created.id ?? created.school?.id;
  await done(`/schools/${schoolId}/requests`, colleague.token, {});
  await done(`/schools/${schoolId}/requests/${colleague.id}/accept`, principal.token, {});
  for (const learner of [lea, nora, tom]) {
    await done(`/schools/${schoolId}/requests`, learner.token, {});
    await done(`/schools/${schoolId}/requests/${learner.id}/accept`, principal.token, {});
  }

  // 1. Quiz partagé avec l'école (par défaut), rejoué, modifié par un collègue, version dépassée, historique.
  const quizBody = {
    title: `Les nombres ${suffix}`, levelCode: 'A1', questionSeconds: 10, clientId: randomUUID(),
    questions: [
      { kind: 'choice', prompt: 'Comment dit-on « douze » ?', options: [{ id: 'x', label: 'zwölf' }, { id: 'y', label: 'zwanzig' },
        { id: 'z', label: 'zwei' }], correctIds: ['x'] },
      { kind: 'true_false', prompt: '« dreizehn » vaut 13.', correctIds: ['a'], points: 'double', seconds: 20, explanation: 'drei + zehn' },
    ],
  };
  const quiz = await post('/live/quizzes', principal.token, quizBody, 201);
  assert.deepEqual([quiz.shared, quiz.version, quiz.questions[0].correctIds, quiz.questions[1].options.map((option) => option.label)],
    [true, 1, ['a'], ['Vrai', 'Faux']], 'Quiz partagé, réponses renumérotées');
  assert.equal((await post('/live/quizzes', principal.token, quizBody, 200)).id, quiz.id, 'Création rejouée');
  assert.ok((await api('/live/quizzes?scope=school', colleague.token)).quizzes.some((item) => item.id === quiz.id), 'Bibliothèque de l’école');
  const edited = await put(`/live/quizzes/${quiz.id}`, colleague.token, { version: 1, title: `Les nombres de 1 à 20 ${suffix}` });
  assert.deepEqual([edited.version, edited.updatedBy?.id], [2, colleague.id], 'Modifié par le collègue');
  await refused(`/live/quizzes/${quiz.id}`, principal.token, 409,
    'Un autre professeur vient de modifier ce quiz : rechargez-le avant de l’enregistrer.', { method: 'PUT', body: { version: 1, title: 'Autre titre' } });
  const history = await api(`/live/quizzes/${quiz.id}/history`, principal.token);
  assert.deepEqual(history.revisions.map((revision) => [revision.version, revision.change, revision.editor.id]),
    [[2, 'edited', colleague.id], [1, 'created', principal.id]], 'Historique des versions');
  await refused(`/live/quizzes/${quiz.id}`, otherTeacher.token, 404, 'Quiz introuvable.', { method: 'GET' });
  await refused('/live/quizzes', lea.token, 403, null, { method: 'GET' });

  // 2. Quiz proposé par LinguaKlar sur l'A1 publié : tirage déterministe, corrigé parmi les réponses, jamais enregistré.
  const generateBody = { levelCode: 'A1', count: 8, kinds: ['vocabulary', 'gender', 'grammar'], seed: 42 };
  const generated = await post('/live/quizzes/generate', principal.token, generateBody);
  assert.ok(generated.questions.length >= 5 && generated.questions.length <= 8, `Questions proposées : ${generated.questions.length}`);
  assert.ok(generated.questions.every((question) => question.correctIds.length === 1
    && question.options.some((option) => option.id === question.correctIds[0]) && question.prompt.length <= 200));
  assert.deepEqual((await post('/live/quizzes/generate', principal.token, generateBody)).questions, generated.questions, 'Même graine, même quiz');
  assert.equal(generated.sources.levelCode, 'A1');

  // 3. Partie de l'école : code, liste des membres ; un tiers et un code inconnu reçoivent la même réponse 404.
  assert.ok((await api('/live/games/scopes', principal.token)).scopes.some((scope) => scope.kind === 'school' && scope.id === schoolId));
  const game = await post('/live/games', principal.token, { quizId: quiz.id, scope: { kind: 'school', id: schoolId }, clientId: randomUUID() }, 201);
  assert.match(game.code, /^\d{6}$/);
  assert.equal(game.status, 'lobby');
  await refused('/live/games', principal.token, 409, 'Une partie est déjà en cours : terminez-la ou annulez-la avant d’en lancer une autre.',
    { method: 'POST', body: { quizId: quiz.id, scope: { kind: 'school', id: schoolId }, clientId: randomUUID() } });
  assert.ok((await api('/live/games/current', lea.token)).games.some((item) => item.id === game.id && item.code === game.code), 'Bandeau');
  const leaView = await post('/live/games/join', lea.token, { code: game.code });
  assert.deepEqual([leaView.id, leaView.me.name], [game.id, 'Recette Q.'], '« Prénom I. » imposé');
  await post('/live/games/join', nora.token, { code: game.code });
  await refused('/live/games/join', outsider.token, 404, NO_GAME, { method: 'POST', body: { code: game.code } });
  await refused('/live/games/join', lea.token, 404, NO_GAME, { method: 'POST', body: { code: game.code === '000000' ? '000001' : '000000' } });
  await refused(`/live/games/${game.id}`, outsider.token, 404, 'Partie introuvable.', { method: 'GET' });

  // 4. Première question : l'état servi au joueur n'a ni corrigé ni point avant la révélation.
  const started = await post(`/live/games/${game.id}/start`, principal.token, {});
  assert.equal(started.state.status, 'question');
  const asked = await api(`/live/games/${game.id}`, lea.token);
  assert.equal(asked.role, 'player');
  assert.ok(!JSON.stringify(asked.state).includes('correctIds') && asked.state.reveal === null && asked.state.results === null,
    'Aucun corrigé avant la révélation');
  assert.equal(asked.state.question.prompt, 'Comment dit-on « douze » ?');

  // 5. Réponses : juste (Léa), fausse (Nora), doublon 409 ; arrivée tardive de Tom puis réponse après l'échéance + 1,5 s : 409.
  const leaAnswer = await post(`/live/games/${game.id}/answers`, lea.token, { questionIndex: 0, optionId: 'a', clientId: randomUUID() });
  assert.deepEqual(Object.keys(leaAnswer).sort(), ['accepted', 'answeredAt', 'optionId', 'questionIndex'], 'Jamais juste ou faux');
  await post(`/live/games/${game.id}/answers`, nora.token, { questionIndex: 0, optionId: 'b', clientId: randomUUID() });
  await refused(`/live/games/${game.id}/answers`, lea.token, 409, 'Vous avez déjà répondu à cette question.',
    { method: 'POST', body: { questionIndex: 0, optionId: 'b', clientId: randomUUID() } });
  await post('/live/games/join', tom.token, { code: game.code });
  await new Promise((resolve) => setTimeout(resolve, Math.max(0, Date.parse(started.state.deadline) - Date.now()) + 1800));
  await refused(`/live/games/${game.id}/answers`, tom.token, 409, 'Trop tard : le temps de cette question est écoulé.',
    { method: 'POST', body: { questionIndex: 0, optionId: 'a', clientId: randomUUID() } });

  // 6. Révélation, points (base décroissante), classement, série sur la question double, fin, résultats.
  const revealed = await post(`/live/games/${game.id}/next`, principal.token, {});
  assert.deepEqual([revealed.state.status, revealed.state.reveal.correctIds, revealed.state.reveal.distribution],
    ['reveal', ['a'], { a: 1, b: 1, c: 0 }]);
  const first = revealed.state.results[lea.id];
  assert.ok(first[0] >= 500 && first[0] <= 1000 && first[3] === 1, `Points de Léa : ${first[0]}`);
  assert.deepEqual(revealed.state.results[nora.id].slice(0, 2), [0, 0]);
  assert.equal((await post(`/live/games/${game.id}/next`, principal.token, {})).state.top[0].playerId, lea.id, 'Classement');
  await refused(`/live/games/${game.id}/results`, lea.token, 409, 'Les résultats seront prêts à la fin de la partie.', { method: 'GET' });
  const second = await post(`/live/games/${game.id}/next`, principal.token, {});
  assert.deepEqual([second.state.status, second.state.index, second.state.question.points], ['question', 1, 'double']);
  await post(`/live/games/${game.id}/answers`, lea.token, { questionIndex: 1, optionId: 'a', clientId: randomUUID() });
  await post(`/live/games/${game.id}/players/${tom.id}/remove`, principal.token, {});
  await refused(`/live/games/${game.id}/answers`, tom.token, 403, 'Vous avez été retiré de cette partie par l’animateur.',
    { method: 'POST', body: { questionIndex: 1, optionId: 'a', clientId: randomUUID() } });
  await refused(`/live/games/${game.id}/next`, principal.token, 409, 'Le temps n’est pas écoulé : attendez la fin ou passez la question.');
  const doubled = (await post(`/live/games/${game.id}/next`, principal.token, { force: true })).state.results[lea.id];
  // Série (EVO-147) : +50 dès la deuxième bonne réponse ; [points, total, rang, juste, série].
  assert.ok(doubled[0] >= 1050 && doubled[0] <= 2050, `Question double avec série : ${doubled[0]}`);
  assert.equal(doubled[1], first[0] + doubled[0], 'Total cumulé');
  assert.equal(doubled[4], 2, 'Série en cours dans l’état public');
  await post(`/live/games/${game.id}/next`, principal.token, {});
  const finished = await post(`/live/games/${game.id}/next`, principal.token, {});
  assert.deepEqual([finished.status, finished.code, finished.state.top[0].playerId], ['finished', null, lea.id], 'Podium');
  const hostResults = await api(`/live/games/${game.id}/results`, principal.token);
  assert.deepEqual(hostResults.players.map((player) => [player.playerId, player.removed]).sort(),
    [[lea.id, false], [nora.id, false], [tom.id, true]].sort());
  assert.equal(hostResults.questions[0].distribution.a, 1);
  // EVO-147 : réponse de chaque joueur pour le professeur (Léa juste, Nora fausse ; Tom arrivé trop tard).
  const eachAnswer = Object.fromEntries(hostResults.questions[0].answers.map((answer) => [answer.playerId, answer.correct]));
  assert.deepEqual(eachAnswer, { [lea.id]: true, [nora.id]: false }, 'Réponses de chaque joueur');
  assert.equal((await api(`/live/games/${game.id}/results`, colleague.token)).viewer, 'observer', 'Professeur de l’école : résultats');
  const leaResults = await api(`/live/games/${game.id}/results`, lea.token);
  assert.deepEqual([leaResults.viewer, leaResults.me.rank, leaResults.me.score, leaResults.players.length], ['player', 1, doubled[1], 0]);
  assert.equal(leaResults.me.bestStreak, 2, 'Meilleure série de Léa');
  assert.equal(leaResults.questions[0].answers, undefined, 'Jamais les réponses des autres pour un joueur');
  assert.equal(localQuery(local.container, `select jsonb_array_length(roster) from assessment.live_games where id = '${game.id}';`), '0',
    'Liste vidée à la fin');
  assert.equal((await api('/live/games/current', lea.token)).games.length, 0, 'Plus de bandeau après la fin');

  // 7. Canaux « live: » : politique posée et fonction de contrôle (animateur, joueur, tiers).
  if (localQuery(local.container, "select to_regclass('realtime.messages') is not null;") === 't') {
    localQuery(local.container, 'select lingua_realtime.ensure();');
    assert.equal(localQuery(local.container, `select count(*) from pg_policies where schemaname = 'realtime'
      and tablename = 'messages' and policyname = 'linguacap_live_topic';`), '1', 'Politique linguacap_live_topic');
  }
  const canListen = (user, topic) => localQuery(local.container, `with claims as (
      select set_config('request.jwt.claims', '{"sub":"${user}","role":"authenticated"}', true))
    select lingua_realtime_policy.can_listen('${topic}') from claims;`);
  assert.deepEqual([canListen(lea.id, `live:${game.id}`), canListen(lea.id, `live-host:${game.id}`),
    canListen(principal.id, `live-host:${game.id}`), canListen(outsider.id, `live:${game.id}`), canListen(tom.id, `live:${game.id}`)],
  ['t', 'f', 't', 'f', 'f'], 'Écoute : joueur et animateur seulement, joueur retiré exclu');

  // 8. Partie d'une classe (classes du lot A) : seuls les élèves de la classe la rejoignent.
  const classDetail = await done('/classes', principal.token, { name: `Quiz A1 ${suffix}`, mode: 'target', levelCode: 'A1',
    learnerIds: [lea.id, nora.id], clientId: randomUUID() });
  const classGame = await post('/live/games', principal.token, { title: 'Quiz de la classe', levelCode: 'A1',
    scope: { kind: 'class', id: classDetail.id }, clientId: randomUUID(),
    questions: [{ kind: 'true_false', prompt: '« Hallo » veut dire « bonjour ».', correctIds: ['a'] }] }, 201);
  await post('/live/games/join', nora.token, { code: classGame.code });
  await refused('/live/games/join', tom.token, 404, NO_GAME, { method: 'POST', body: { code: classGame.code } });
  await refused('/live/games', colleague.token, 403, 'Seul un professeur de cette classe ou de cette école anime une partie.',
    { method: 'POST', body: { quizId: quiz.id, scope: { kind: 'class', id: classDetail.id }, clientId: randomUUID() } });
  assert.equal((await post(`/live/games/${classGame.id}/cancel`, principal.token, {})).status, 'cancelled');
  console.log('Recette du quiz en direct réussie · quiz d’école (version, 409, historique), quiz proposé par LinguaKlar, partie '
    + 'par code (membres seulement, 404 pour un tiers), aucun corrigé avant la révélation, réponse tardive et doublon refusés, '
    + 'points et série, podium et résultats, politique des canaux « live: », partie de classe.');
}

// --- Jeux, records, classements, défis et cartes FSRS (EVO-121, EVO-123, EVO-124) ---------------------------------------
// Plan des classes et des jeux §3.7. Une école de recette (un principal, trois élèves) ; les élèves reçoivent en SQL les
// cartes de deux modules A1 publiés (comme des modules commencés) : Paires, Der/die/das, Phrase en désordre et le mot du
// jour tirent leurs éléments de ces cartes. Le corrigé d'une manche (learning.game_rounds.items) n'est jamais servi : la
// recette le lit en base pour jouer juste. Les camarades, les classes et les défis entre élèves passent par les cercles
// d'Identités et les classes projetées dans Suivi (lot A, EVO-120).
{
  const raw = async (path, token, { method = 'GET', body } = {}) => {
    const response = await fetch(gateway + '/api/v1' + path, {
      method, headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(12_000),
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const done = async (path, token, body = {}, method = 'POST') => {
    const result = await raw(path, token, { method, body });
    assert.ok([200, 201, 204].includes(result.status), `${method} ${path} : ${result.status} ${result.body?.message ?? ''}`);
    return result.body;
  };
  const refused = async (path, token, status, body, message) => {
    const result = await raw(path, token, { method: body === undefined ? 'GET' : 'POST', body });
    assert.equal(result.status, status, `${path} : ${status} attendu (${result.status} ${result.body?.message ?? ''})`);
    if (message) assert.equal(result.body?.message, message);
    return result.body;
  };
  const eventually = async (check) => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await check();
      } catch (error) {
        if (attempt >= 20) throw error;
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    }
  };
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const internal = (actorId) => ({ 'X-Linguacap-Internal': internalSecret, 'X-Linguacap-Actor': actorId });
  /** Corrigé d'une manche, lu en base (jamais servi par l'API). */
  const keyOf = (roundId) => JSON.parse(localQuery(local.container, `select items::text from learning.game_rounds
    where id = '${roundId}';`));
  const start = async (learner, game, extra = {}, status = 201) => post(`/learning/games/${game}/rounds`, learner.token,
    { clientId: randomUUID(), ...extra }, status);
  const finish = (learner, round, answers, startedAt, extra = {}) => post(`/learning/games/rounds/${round.id}/finish`,
    learner.token, { answers, durationMs: Math.max(0, Date.now() - startedAt), clientId: randomUUID(), ...extra });
  /** Paires : un coup manqué (si miss), puis chaque paire retournée ; gap ms entre deux coups. */
  const flips = (items, { miss = false, gap = 600 } = {}) => {
    const byPair = new Map();
    for (const tile of items) byPair.set(tile.pair, [...(byPair.get(tile.pair) ?? []), tile.id]);
    const pairs = [...byPair.values()];
    const moves = [...(miss ? [[pairs[0][0], pairs[1][0]]] : []), ...pairs];
    return moves.flatMap(([first, second], index) => [
      { itemId: first, answer: null, atMs: gap * (index + 1) - Math.floor(gap / 2) },
      { itemId: second, answer: null, atMs: gap * (index + 1) },
    ]);
  };
  const notices = async (token, kind, challengeId) => (await api('/notifications?limit=50', token)).items
    .filter((item) => item.kind === kind && item.link === `/espace/jeux/defis?defi=${challengeId}`);
  const noticed = (token, kind, challengeId) => eventually(async () => {
    await runJob('notifications');
    const found = await notices(token, kind, challengeId);
    assert.equal(found.length, 1, `Avis ${kind} reçu une fois`);
    return found[0];
  });

  // 0. École, élèves et cartes : deux modules A1 publiés (noms, phrases d'exemple), face « sens ».
  const principal = await createStaff('jeux-principal', 'teacher');
  const kim = await v4Learner('jeux-kim');
  const max = await v4Learner('jeux-max');
  const zoe = await v4Learner('jeux-zoe');
  const outsider = await v4Learner('jeux-dehors');
  const created = await done('/schools', principal.token, { name: `École des jeux ${suffix}`, description: 'Recette des jeux.' });
  const schoolId = created.id ?? created.school?.id;
  assert.match(schoolId ?? '', /^[0-9a-f-]{36}$/, 'École créée');
  for (const learner of [kim, max, zoe]) {
    await done(`/schools/${schoolId}/requests`, learner.token, {});
    await done(`/schools/${schoolId}/requests/${learner.id}/accept`, principal.token, {});
  }
  const gameModules = contentA1.modules.filter((module) => ['a1-kurs', 'a1-essen'].includes(module.id));
  assert.equal(gameModules.length, 2, 'Modules A1 « a1-kurs » et « a1-essen » importés');
  const refs = gameModules.flatMap((module) => module.vocabulary.map((entry) => `A1/${module.id}/${entry.id}`));
  for (const learner of [kim, max, zoe, outsider]) {
    localSql(local.container, `insert into learning.review_cards (learner_id, language_id, source_kind, source_ref, facet)
      values ${refs.map((ref) => `('${learner.id}', 'de', 'lexicon', '${ref}', 'meaning')`).join(', ')}
      on conflict do nothing;`);
  }

  // 1. Accueil des jeux : 8 jeux ouverts (contenu suffisant), aucun record ni défi ; les jeux de classement (EVO-158) et
  // de grille (EVO-159), et les jeux de lettres (EVO-160), s'ouvrent selon les mots vus (recettes dédiées plus bas).
  const overview = await api('/learning/games', kim.token);
  const sorting158 = ['cases', 'genders', 'plurals', 'verbs', 'categories', 'conjugation', 'declension', 'letters',
    'longest', 'anagrams'];
  assert.deepEqual(overview.games.map((game) => game.game).sort(),
    ['anagrams', 'articles', 'cases', 'categories', 'conjugation', 'declension', 'genders', 'letters', 'listening',
      'longest', 'match', 'memory', 'mystery', 'plurals', 'sentence', 'speed', 'typing', 'verbs']);
  assert.ok(overview.games.every((game) => (game.available || sorting158.includes(game.game)) && game.best === null),
    'Jeux ouverts, sans record');
  assert.deepEqual([overview.challenges.received, overview.challenges.sent, overview.mystery.done], [0, 0, false]);
  await refused('/learning/games', principal.token, 403);
  // Le mot mystère se joue par essais (pas de manche) et « belote » n'est pas un jeu : la passerelle ne les relaie pas (404).
  await post('/learning/games/mystery/rounds', kim.token, { clientId: randomUUID() }, 404);
  await post('/learning/games/belote/rounds', kim.token, { clientId: randomUUID() }, 404);
  await post('/learning/games/memory/rounds', kim.token, { clientId: randomUUID(), cardIds: [randomUUID()] }, 400);

  // Paires : 12 tuiles (6 paires), manche rejouée par clientId ; un coup manqué puis tout juste : 590 points au plus.
  const memoryClient = randomUUID();
  let memoryStart = Date.now();
  const memory = await start(kim, 'memory', { clientId: memoryClient });
  assert.deepEqual([memory.status, memory.items.length, memory.rules.maxScore, memory.timeLimitSeconds], ['open', 12, 600, null]);
  assert.equal((await start(kim, 'memory', { clientId: memoryClient }, 200)).id, memory.id, 'Ouverture rejouée : même manche');
  await post('/learning/games/articles/rounds', kim.token, { clientId: memoryClient }, 409);
  // Score falsifié : le corps de fin n'a pas de score (propriété refusée, la manche reste ouverte) ; le score est recalculé.
  const memoryAnswers = flips(memory.items, { miss: true });
  await post(`/learning/games/rounds/${memory.id}/finish`, kim.token,
    { answers: memoryAnswers, durationMs: 1_000, clientId: randomUUID(), score: 9_999 }, 400);
  await post(`/learning/games/rounds/${memory.id}/finish`, max.token, { answers: memoryAnswers, durationMs: 1_000 }, 404);
  const memoryResult = await finish(kim, memory, memoryAnswers, memoryStart);
  assert.deepEqual([memoryResult.correct, memoryResult.total, memoryResult.flags], [6, 6, []]);
  assert.equal(memoryResult.score, 600 - 10 - Math.floor(memoryResult.durationMs / 2_000), 'Paires : 100 par paire, −10 par coup manqué');
  assert.ok(memoryResult.personalBest && memoryResult.previousBest === null, 'Premier record');
  const kimBest = memoryResult.score;
  assert.deepEqual(await post(`/learning/games/rounds/${memory.id}/finish`, kim.token, { answers: [], durationMs: 0 }), memoryResult,
    'Fin rejouée : même résultat');
  // EVO-147 : coups au résultat ; tailles possibles à l'accueil ; 8 paires (16 cartes) notées sur 600 comme six paires ;
  // coup de pouce après trois coups manqués d'affilée (−20) ; pairs refusé pour un autre jeu ou une autre taille.
  assert.deepEqual([memoryResult.moves, memoryResult.hints ?? 0], [7, 0], 'Paires : 7 coups, sans coup de pouce');
  const memorySizes = (await api('/learning/games', kim.token)).games.find((game) => game.game === 'memory').pairs;
  assert.ok(Array.isArray(memorySizes) && memorySizes.includes(6), 'Tailles de Paires cachées possibles');
  await post('/learning/games/articles/rounds', kim.token, { clientId: randomUUID(), pairs: 8 }, 400);
  await post('/learning/games/memory/rounds', kim.token, { clientId: randomUUID(), pairs: 7 }, 400);
  if (memorySizes.includes(8)) {
    memoryStart = Date.now();
    const eight = await start(kim, 'memory', { pairs: 8 });
    assert.deepEqual([eight.items.length, eight.rules.maxScore], [16, 600], 'Paires cachées à 8 paires : 16 cartes, sur 600');
    const byPair = new Map();
    for (const tile of eight.items) byPair.set(tile.pair, [...(byPair.get(tile.pair) ?? []), tile.id]);
    const tiles = [...byPair.values()];
    // Un coup de pouce trop tôt (ignoré), trois coups manqués, un coup de pouce, puis chaque paire.
    const moves = ['hint', [tiles[0][0], tiles[1][0]], [tiles[2][0], tiles[3][0]], [tiles[4][0], tiles[5][0]], 'hint', ...tiles];
    let at = 0;
    const answers = moves.flatMap((move) => (move === 'hint' ? [{ itemId: 'hint', answer: null, atMs: (at += 600) }]
      : move.map((itemId) => ({ itemId, answer: null, atMs: (at += 300) }))));
    const eightResult = await finish(kim, eight, answers, memoryStart);
    assert.deepEqual([eightResult.correct, eightResult.total, eightResult.moves, eightResult.hints, eightResult.maxScore],
      [8, 8, 11, 1, 600], 'Huit paires en 11 coups, un coup de pouce compté');
    assert.equal(eightResult.score, Math.floor(Math.max(0, 800 - 30 - 20 - Math.floor(eightResult.durationMs / 2_000)) * 6 / 8),
      'Score ramené à six paires');
  } else {
    await post('/learning/games/memory/rounds', kim.token, { clientId: randomUUID(), pairs: 8 }, 409);
  }
  // Trop rapide : coups à 10 ms d'écart ; résultat gardé, hors record.
  memoryStart = Date.now();
  const hasty = await start(kim, 'memory');
  const hastyResult = await finish(kim, hasty, flips(hasty.items, { gap: 10 }), memoryStart);
  assert.ok(hastyResult.flags.includes('too_fast') && !hastyResult.personalBest, 'Manche trop rapide : hors record');
  // Manche échue : annulée (void), 409.
  const stale = await start(kim, 'memory');
  localSql(local.container, `update learning.game_rounds set started_at = now() - interval '2 hours',
    expires_at = now() - interval '1 minute' where id = '${stale.id}';`);
  await post(`/learning/games/rounds/${stale.id}/finish`, kim.token, { answers: [], durationMs: 0 }, 409);
  assert.equal(localQuery(local.container, `select status from learning.game_rounds where id = '${stale.id}';`), 'void');
  const dropped = await start(kim, 'memory');
  assert.equal(await post(`/learning/games/rounds/${dropped.id}/abandon`, kim.token, {}, 204), null);
  await post(`/learning/games/rounds/${dropped.id}/finish`, kim.token, { answers: [], durationMs: 0 }, 409);

  // Der, die, das chrono : aucun article servi ; 5 justes, 1 fausse, 1 après 60,5 s (ignorée) : 45 points.
  const articlesStart = Date.now();
  const articles = await start(kim, 'articles');
  assert.equal(articles.timeLimitSeconds, 60);
  assert.ok(articles.items.length >= 10 && articles.items.every((item) => item.article === null), 'Articles jamais servis');
  const nouns = keyOf(articles.id);
  const other = (article) => ['der', 'die', 'das'].find((candidate) => candidate !== article);
  const articleAnswers = [
    ...nouns.slice(0, 5).map((noun, index) => ({ itemId: noun.id, answer: noun.article, atMs: 500 * (index + 1) })),
    { itemId: nouns[5].id, answer: other(nouns[5].article), atMs: 3_000 },
    { itemId: nouns[0].id, answer: other(nouns[0].article), atMs: 3_500 },
    { itemId: nouns[6].id, answer: nouns[6].article, atMs: 61_000 },
  ];
  const articlesResult = await finish(kim, articles, articleAnswers, articlesStart);
  assert.deepEqual([articlesResult.score, articlesResult.correct, articlesResult.total], [45, 5, 6],
    '10 par bonne réponse, −5 par erreur, une réponse par nom, réponses tardives ignorées');
  assert.ok(articlesResult.flags.includes('late') && !articlesResult.flags.includes('too_fast'));

  // EVO-147 : article vérifié à chaque réponse, sur une manche à part abandonnée ensuite (ni score, ni record, ni
  // historique, ni classement : les décomptes de Kim plus bas ne changent pas).
  const checkedRound = await start(kim, 'articles');
  const checkedNouns = keyOf(checkedRound.id);
  const verdict = (noun, choice, status = 200, extra = {}) => post(`/learning/games/rounds/${checkedRound.id}/answers`, kim.token,
    { itemId: noun.id, choice, ...extra }, status);
  const rightVerdict = await verdict(checkedNouns[0], checkedNouns[0].article, 200, { atMs: 400 });
  assert.deepEqual([rightVerdict.correct, rightVerdict.attemptsLeft, rightVerdict.solution, rightVerdict.correctIds],
    [true, 0, `${checkedNouns[0].article} ${checkedNouns[0].word}`, [checkedNouns[0].article]], 'Bon article : verdict tout de suite');
  await verdict(checkedNouns[0], checkedNouns[0].article, 409, { atMs: 600 });
  await verdict(checkedNouns[1], 'den', 400, { atMs: 800 });
  await verdict({ id: 'inconnu' }, 'der', 404, { atMs: 800 });
  const wrongVerdict = await verdict(checkedNouns[1], other(checkedNouns[1].article), 200, { atMs: 1_000 });
  assert.deepEqual([wrongVerdict.correct, wrongVerdict.attemptsLeft, wrongVerdict.solution],
    [false, 1, `${checkedNouns[1].article} ${checkedNouns[1].word}`], 'Nom manqué : il pourra revenir');
  await verdict(checkedNouns[1], checkedNouns[1].article, 409, { atMs: 1_200 });
  for (const [index, noun] of checkedNouns.slice(2, 4).entries()) await verdict(noun, noun.article, 200, { atMs: 1_400 + 200 * index });
  const backVerdict = await verdict(checkedNouns[1], checkedNouns[1].article, 200, { atMs: 2_000 });
  assert.deepEqual([backVerdict.correct, backVerdict.attemptsLeft], [true, 0], 'Nom retrouvé après deux autres réponses');
  await verdict(checkedNouns[1], checkedNouns[1].article, 409, { atMs: 2_200 });
  localSql(local.container, `update learning.game_rounds set started_at = now() - interval '70 seconds' where id = '${checkedRound.id}';`);
  await verdict(checkedNouns[4], checkedNouns[4].article, 409);
  assert.equal(await post(`/learning/games/rounds/${checkedRound.id}/abandon`, kim.token, {}, 204), null);

  // Phrase en désordre : chaque phrase vérifiée par le serveur ; la première au second essai (10), les autres au premier (20).
  const sentenceStart = Date.now();
  const sentence = await start(kim, 'sentence');
  const sentences = keyOf(sentence.id);
  assert.ok(sentence.items.length >= 3 && sentence.items.every((item) => item.tokens.length >= 4));
  assert.ok(sentences.every((item) => !JSON.stringify(sentence).includes(item.sentence)), 'Phrase juste jamais servie');
  const orderOf = (item) => {
    const used = new Set();
    return item.sentence.normalize('NFC').trim().split(/\s+/).map((word) => {
      const index = item.tokens.findIndex((token, position) => token === word && !used.has(position));
      used.add(index);
      return `k${index}`;
    });
  };
  const check = async (item, order, status = 200) => {
    await wait(300);
    return post(`/learning/games/rounds/${sentence.id}/answers`, kim.token, { itemId: item.id, order }, status);
  };
  const shuffled = sentence.items[0].tokens.map((token) => token.id);
  const wordsOf = (item) => item.sentence.normalize('NFC').trim().split(/\s+/);
  const textsOf = (item, order) => order.map((id) => item.tokens[Number(id.slice(1))]);
  // EVO-147 : essai manqué, place juste ou non de chaque mot (champs vérifiés un à un : la réponse peut en gagner).
  const missedTry = await check(sentences[0], shuffled);
  assert.deepEqual([missedTry.correct, missedTry.attemptsLeft, missedTry.solution, missedTry.correctIds, missedTry.explanation, missedTry.points],
    [false, 1, null, null, null, undefined], 'Phrase : premier essai manqué');
  assert.deepEqual(missedTry.placed, textsOf(sentences[0], shuffled).map((word, position) => word === wordsOf(sentences[0])[position]),
    'Phrase : place juste ou non de chaque mot');
  // Phrase close : la règle d'ordre des mots quand elle est sûre, et ses points (10 au second essai).
  const solvedTry = await check(sentences[0], orderOf(sentences[0]));
  assert.deepEqual([solvedTry.correct, solvedTry.attemptsLeft, solvedTry.solution, solvedTry.correctIds, solvedTry.placed, solvedTry.points],
    [true, 0, null, null, undefined, 10], 'Phrase : juste au second essai');
  assert.equal(solvedTry.explanation, sentences[0].explanation?.trim() ? sentences[0].explanation : null, 'Phrase : règle à la fermeture');
  await check(sentences[0], orderOf(sentences[0]), 409);
  await check(sentences[1], ['k0'], 400);
  for (const item of sentences.slice(1)) {
    const right = await check(item, orderOf(item));
    assert.deepEqual([right.correct, right.points], [true, 20], 'Phrase : juste au premier essai');
  }
  const sentenceResult = await finish(kim, sentence, [], sentenceStart);
  assert.deepEqual([sentenceResult.score, sentenceResult.correct, sentenceResult.flags],
    [10 + 20 * (sentences.length - 1), sentences.length, []], 'Phrase : 20 au premier essai, 10 au second');
  // Correction : la phrase juste (aussi réussie), la phrase proposée à l'essai manqué, la règle et les points.
  assert.deepEqual(sentenceResult.details.map((detail) => [detail.itemId, detail.correct, detail.expected, detail.points]),
    sentences.map((item, index) => [item.id, true, item.sentence, index === 0 ? 10 : 20]), 'Phrase : correction de chaque phrase');
  assert.equal(sentenceResult.details[0].given, textsOf(sentences[0], shuffled).join(' '), 'Phrase : phrase proposée à l’essai manqué');
  assert.ok(sentenceResult.details.slice(1).every((detail) => detail.given === undefined), 'Phrase : rien de proposé sans essai manqué');

  // EVO-147 : indice « mot suivant », sur une manche à part abandonnée ensuite (ni score, ni record, ni historique, ni
  // classement : les décomptes de Kim plus bas ne changent pas). Un par phrase, 5 points de moins sur la phrase réussie.
  const hintRound = await start(kim, 'sentence');
  const hintItems = keyOf(hintRound.id);
  const hint = async (item, order, status = 200) => {
    await wait(300);
    return post(`/learning/games/rounds/${hintRound.id}/answers`, kim.token, { itemId: item.id, order, hint: true }, status);
  };
  await hint(hintItems[0], ['k0', 'k0'], 400);
  const firstHint = await hint(hintItems[0], []);
  assert.deepEqual([firstHint.correct, firstHint.attemptsLeft, firstHint.hint?.position], [false, 2, 0], 'Indice : premier mot');
  assert.equal(hintItems[0].tokens[Number(firstHint.hint.tokenId.slice(1))], wordsOf(hintItems[0])[0], 'Indice : le premier mot de la phrase');
  assert.equal((await hint(hintItems[0], [], 409)).message, 'L’indice de cette phrase est déjà pris.');
  const nextHint = await hint(hintItems[1], orderOf(hintItems[1]).slice(0, 1));
  assert.equal(nextHint.hint.position, 1, 'Indice : début juste gardé');
  assert.equal(hintItems[1].tokens[Number(nextHint.hint.tokenId.slice(1))], wordsOf(hintItems[1])[1], 'Indice : le mot suivant');
  const doneHint = await hint(hintItems[2], orderOf(hintItems[2]));
  assert.deepEqual([doneHint.hint.position, doneHint.hint.tokenId], [wordsOf(hintItems[2]).length, null], 'Indice : phrase déjà juste');
  assert.equal((await hint(hintItems[2], [])).hint.position, 0, 'Indice : rien compté pour une phrase déjà juste');
  await wait(300);
  const hintedRight = await post(`/learning/games/rounds/${hintRound.id}/answers`, kim.token, { itemId: hintItems[0].id, order: orderOf(hintItems[0]) });
  assert.deepEqual([hintedRight.correct, hintedRight.points], [true, 15], 'Indice : 15 au premier essai');
  assert.equal(await post(`/learning/games/rounds/${hintRound.id}/abandon`, kim.token, {}, 204), null);

  // EVO-147 : Relier les mots et Contre-la-montre, sur un élève à part, sans école (ni classement, ni défi : les
  // décomptes de Kim et de l'école plus bas ne changent pas). Quatre cartes de traductions différentes, tirées d'une
  // manche d'essai abandonnée ; correction mot par mot (traduction reliée ou montrée, pluriel), meilleure série, carte
  // manquée retrouvée à son retour (+5) ; champs vérifiés un à un (la réponse peut en gagner).
  const linker = await v4Learner('jeux-relier');
  localSql(local.container, `insert into learning.review_cards (learner_id, language_id, source_kind, source_ref, facet)
    values ${refs.map((ref) => `('${linker.id}', 'de', 'lexicon', '${ref}', 'meaning')`).join(', ')}
    on conflict do nothing;`);
  const linkerCards = localQuery(local.container, `select string_agg(id::text, ',' order by source_ref) from (select id, source_ref
    from learning.review_cards where learner_id = '${linker.id}' order by source_ref limit 20) cards;`).split(',');
  const trial = await start(linker, 'match', { cardIds: linkerCards });
  const meaningKey = (text) => (text ?? '').normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ');
  const distinct = [];
  for (const item of trial.items) {
    const clash = distinct.some((kept) => meaningKey(kept.translation) === meaningKey(item.translation)
      || (item.translationEn && meaningKey(kept.translationEn) === meaningKey(item.translationEn)));
    if (!clash && distinct.length < 4) distinct.push(item);
  }
  assert.equal(distinct.length, 4, 'Quatre cartes de traductions différentes');
  assert.equal(await post(`/learning/games/rounds/${trial.id}/abandon`, linker.token, {}, 204), null);
  const [cardA, cardB, cardC, cardD] = distinct.map((item) => item.id);
  const linkStart = Date.now();
  const link = await start(linker, 'match', { cardIds: [cardA, cardB, cardC, cardD] });
  assert.ok(link.items.every((item) => item.plural === undefined && item.audio === undefined), 'Relier : ni pluriel ni son pendant la partie');
  const linkKey = new Map(keyOf(link.id).map((item) => [item.id, item]));
  await wait(300);
  const linkResult = await finish(linker, link, [
    { itemId: cardA, answer: cardB, atMs: 600 }, { itemId: cardA, answer: cardA, atMs: 1_200 },
    { itemId: cardB, answer: cardB, atMs: 1_800 }, { itemId: cardC, answer: cardC, atMs: 2_400 },
    { itemId: cardD, answer: cardD, atMs: 3_000 },
  ], linkStart);
  assert.deepEqual([linkResult.score, linkResult.maxScore, linkResult.correct, linkResult.total, linkResult.bestStreak, linkResult.flags],
    [30, 40, 3, 4, 3, []], 'Relier : 10 par carte reliée du premier coup, meilleure série');
  const linkSlip = linkResult.details.find((detail) => detail.itemId === cardA);
  assert.deepEqual([linkSlip.correct, linkSlip.expected, linkSlip.given, linkSlip.plural ?? null],
    [false, linkKey.get(cardA).translation, linkKey.get(cardB).translation, linkKey.get(cardA).plural ?? null],
    'Relier : la traduction reliée d’abord par erreur, la bonne et le pluriel');
  assert.ok(linkResult.details.filter((detail) => detail.itemId !== cardA)
    .every((detail) => detail.correct && detail.expected === null && detail.given === undefined), 'Relier : cartes justes sans erreur');

  const speedStart = Date.now();
  const speedRound = await start(linker, 'speed', { cardIds: [cardA, cardB, cardC, cardD] });
  const speedKey = new Map(keyOf(speedRound.id).map((item) => [item.id, item]));
  assert.deepEqual(speedRound.items.map((item) => item.kind ?? null), speedRound.items.map((item) => speedKey.get(item.id).partOfSpeech ?? null),
    'Contre-la-montre : nature du mot servie');
  assert.ok(speedRound.items.every((item) => item.plural === undefined && item.audio === undefined), 'Contre-la-montre : ni pluriel ni son');
  await wait(300);
  // A faux (−5), B juste (+10), A retrouvée après une autre réponse (+5), C juste (+10), D faux (−5), D revenue trop tôt
  // et C rejouée (ignorées) : 15 points sur 40.
  const speedResult = await finish(linker, speedRound, [
    { itemId: cardA, answer: true, shownCardId: cardB, atMs: 600 },
    { itemId: cardB, answer: true, shownCardId: cardB, atMs: 1_200 },
    { itemId: cardA, answer: true, shownCardId: cardA, atMs: 1_800 },
    { itemId: cardC, answer: false, shownCardId: cardD, atMs: 2_400 },
    { itemId: cardD, answer: false, shownCardId: cardD, atMs: 3_000 },
    { itemId: cardD, answer: true, shownCardId: cardD, atMs: 3_600 },
    { itemId: cardC, answer: true, shownCardId: cardA, atMs: 4_200 },
  ], speedStart);
  assert.deepEqual([speedResult.score, speedResult.maxScore, speedResult.correct, speedResult.total, speedResult.bestStreak, speedResult.flags],
    [15, 40, 2, 4, 3, []], 'Contre-la-montre : +10, −5, carte retrouvée +5, retours trop tôt ignorés');
  const speedOf = (id) => speedResult.details.find((detail) => detail.itemId === id);
  assert.deepEqual([speedOf(cardA).correct, speedOf(cardA).expected, speedOf(cardA).given, speedOf(cardA).recovered],
    [false, speedKey.get(cardA).translation, speedKey.get(cardB).translation, true], 'Contre-la-montre : carte retrouvée à son retour');
  assert.deepEqual([speedOf(cardD).correct, speedOf(cardD).given, speedOf(cardD).recovered ?? null],
    [false, speedKey.get(cardD).translation, null], 'Contre-la-montre : « Faux » dit à la bonne traduction, sans retour compté');
  assert.ok([cardB, cardC].every((id) => speedOf(id).correct && speedOf(id).expected === null), 'Contre-la-montre : justes du premier coup');

  // EVO-147 : Écrire le mot et Écoute, sur le même élève à part (ni école, ni classement, ni défi). Quatre mots d'un seul
  // tenant, de traductions différentes, dont un nom, tirés de la manche d'essai ; une réponse par carte, indice (−5), carte
  // manquée retrouvée à son retour (+5), réponse rejouée ignorée ; champs vérifiés un à un (la correction peut en gagner).
  const writable = [];
  const fitsTyping = (item) => /^[\p{L}-]{2,32}$/u.test(item.word ?? '') && !writable.some((kept) =>
    meaningKey(kept.translation) === meaningKey(item.translation)
    || (item.translationEn && meaningKey(kept.translationEn) === meaningKey(item.translationEn)));
  const typedNoun = trial.items.find((item) => item.article && fitsTyping(item));
  assert.ok(typedNoun, 'Un nom d’un seul mot parmi les cartes');
  writable.push(typedNoun);
  for (const item of trial.items) if (writable.length < 4 && item !== typedNoun && fitsTyping(item)) writable.push(item);
  assert.equal(writable.length, 4, 'Quatre mots d’un seul tenant, de traductions différentes');
  const [wordA, wordB, wordC] = writable.slice(1);
  const wordIds = [wordA.id, wordB.id, wordC.id, typedNoun.id];
  const written = (item) => (item.article ? `${item.article} ${item.word}` : item.word);
  const typingStart = Date.now();
  const typingRound = await start(linker, 'typing', { cardIds: wordIds });
  assert.deepEqual([typingRound.items.length, typingRound.rules.maxScore], [4, 40], 'Écrire le mot : 4 cartes, sur 40');
  assert.deepEqual(typingRound.items.map((item) => item.kind ?? null),
    keyOf(typingRound.id).map((item) => item.partOfSpeech ?? null), 'Écrire le mot : nature du mot servie');
  await wait(300);
  // A exact (10), B exact avec l'indice (5), C « Je ne sais pas » (0), le nom sans son article (presque juste, 5), C
  // retrouvée à son retour (+5), A rejouée (ignorée) : 25 points sur 40.
  const typingResult = await finish(linker, typingRound, [
    { itemId: wordA.id, answer: written(wordA), atMs: 600 },
    { itemId: wordB.id, answer: written(wordB), hint: true, atMs: 1_200 },
    { itemId: wordC.id, answer: '', atMs: 1_800 },
    { itemId: typedNoun.id, answer: typedNoun.word, atMs: 2_400 },
    { itemId: wordC.id, answer: written(wordC), atMs: 3_000 },
    { itemId: wordA.id, answer: 'xyzq', atMs: 3_600 },
  ], typingStart);
  assert.deepEqual([typingResult.score, typingResult.maxScore, typingResult.correct, typingResult.total, typingResult.bestStreak,
    typingResult.flags], [25, 40, 3, 4, 2, []], 'Écrire le mot : indice −5, presque juste 5, carte retrouvée +5');
  const typedOf = (id) => typingResult.details.find((detail) => detail.itemId === id);
  assert.deepEqual([typedOf(wordA.id).correct, typedOf(wordA.id).expected, typedOf(wordA.id).given ?? null, typedOf(wordA.id).points,
    typedOf(wordA.id).hint ?? false], [true, written(wordA), null, 10, false], 'Écrire le mot : mot exact');
  assert.deepEqual([typedOf(wordB.id).correct, typedOf(wordB.id).points, typedOf(wordB.id).hint],
    [true, 5, true], 'Écrire le mot : mot trouvé avec l’indice');
  assert.deepEqual([typedOf(wordC.id).correct, typedOf(wordC.id).given ?? null, typedOf(wordC.id).points, typedOf(wordC.id).recovered],
    [false, null, 5, true], 'Écrire le mot : « Je ne sais pas », puis retrouvé à son retour');
  assert.deepEqual([typedOf(typedNoun.id).correct, typedOf(typedNoun.id).expected, typedOf(typedNoun.id).given, typedOf(typedNoun.id).points],
    [true, written(typedNoun), typedNoun.word, 5], 'Écrire le mot : nom sans son article, presque juste');

  const listenStart = Date.now();
  const listenRound = await start(linker, 'listening', { cardIds: wordIds });
  assert.deepEqual([listenRound.items.length, listenRound.rules.maxScore], [4, 40], 'Écoute : 4 cartes, sur 40');
  await wait(300);
  // A juste (10), B faux (la traduction de C), C juste (10), B retrouvée (+5), le nom par sa traduction anglaise (10) :
  // 35 points sur 40.
  const listenResult = await finish(linker, listenRound, [
    { itemId: wordA.id, answer: wordA.translation, atMs: 600 },
    { itemId: wordB.id, answer: wordC.translation, atMs: 1_200 },
    { itemId: wordC.id, answer: wordC.translation, atMs: 1_800 },
    { itemId: wordB.id, answer: wordB.translation, atMs: 2_400 },
    { itemId: typedNoun.id, answer: typedNoun.translationEn || typedNoun.translation, atMs: 3_000 },
  ], listenStart);
  assert.deepEqual([listenResult.score, listenResult.maxScore, listenResult.correct, listenResult.total, listenResult.bestStreak,
    listenResult.flags], [35, 40, 3, 4, 3, []], 'Écoute : 10 par bonne traduction, carte retrouvée +5');
  const heardOf = (id) => listenResult.details.find((detail) => detail.itemId === id);
  // La traduction choisie revient telle que le cours l'écrit (apostrophe typographique, ponctuation finale).
  assert.deepEqual([heardOf(wordB.id).correct, heardOf(wordB.id).expected, heardOf(wordB.id).given, heardOf(wordB.id).points,
    heardOf(wordB.id).recovered], [false, wordB.translation, wordC.translation, 5, true],
  'Écoute : traduction choisie par erreur, puis retrouvée');
  assert.ok([wordA.id, wordC.id, typedNoun.id].every((id) => heardOf(id).correct && heardOf(id).points === 10
    && heardOf(id).hint === undefined), 'Écoute : justes du premier coup, sans indice');

  // 2. Records : accueil, historique, route interne de Suivi.
  const after = await api('/learning/games', kim.token);
  const memorySummary = after.games.find((game) => game.game === 'memory');
  assert.deepEqual([memorySummary.best?.score, memorySummary.weekBest?.score], [kimBest, kimBest], 'Record de Paires');
  assert.equal(after.games.find((game) => game.game === 'articles').best?.score, 45);
  const history = await api('/learning/games/history?game=memory', kim.token);
  // EVO-147 : la manche à huit paires, jouée quand les mots vus le permettent, compte aussi.
  assert.equal(history.rounds.length, memorySizes.includes(8) ? 3 : 2, 'Manches terminées (échue et abandonnée exclues)');
  assert.ok(history.rounds.some((round) => round.flags.includes('too_fast')));
  const bestsUrl = `${learningInternal}/v1/internal/learning/game-bests`;
  const bests = await json(bestsUrl, { method: 'POST', headers: internal(principal.id),
    body: { learnerIds: [kim.id, max.id, zoe.id], game: 'memory', period: 'all' } });
  assert.deepEqual(bests.map((best) => [best.learnerId, best.score]), [[kim.id, kimBest]], 'Records servis à Suivi');
  await json(bestsUrl, { method: 'POST', body: { learnerIds: [kim.id], game: 'memory', period: 'all' }, status: 403 });

  // 3. Classement de l'école : membres seulement ; ex æquo au même rang ; élève retiré absent pour les autres.
  const maxStart = Date.now();
  const maxRound = await start(max, 'memory');
  const maxBest = (await finish(max, maxRound, flips(maxRound.items), maxStart)).score;
  assert.ok(maxBest > kimBest, 'Max sans coup manqué');
  const board = (token, query = '?game=memory&period=week') => api(`/schools/${schoolId}/leaderboards${query}`, token);
  const ranked = await eventually(async () => {
    const result = await board(kim.token);
    assert.equal(result.rows.length, 2, 'Deux records dans l’école');
    return result;
  });
  assert.deepEqual([ranked.scope.kind, ranked.scope.id, ranked.game, ranked.period], ['school', schoolId, 'memory', 'week']);
  assert.deepEqual(ranked.rows.map((row) => [row.rank, row.learnerId, row.score, row.me]),
    [[1, max.id, maxBest, false], [2, kim.id, kimBest, true]]);
  assert.equal(ranked.me?.learnerId, kim.id);
  assert.equal(ranked.rows[0].name, 'Recette J.', '« Prénom I. »');
  assert.deepEqual((await api('/games/scopes', kim.token)).scopes.filter((scope) => scope.kind === 'school').map((scope) => scope.id),
    [schoolId]);
  await refused(`/schools/${schoolId}/leaderboards?game=memory`, outsider.token, 403);
  await refused(`/schools/${schoolId}/leaderboards?game=memory&period=month`, kim.token, 400);
  await refused(`/schools/${schoolId}/leaderboards?game=belote`, kim.token, 400);
  assert.equal((await board(principal.token)).rows.length, 2, 'Le professeur de l’école lit le classement');
  await put('/me/ranking', max.token, { hidden: true });
  assert.deepEqual((await board(kim.token)).rows.map((row) => row.learnerId), [kim.id], 'Élève retiré : absent pour les autres');
  const own = await board(max.token);
  assert.ok(own.hidden && own.rows.some((row) => row.learnerId === max.id && row.me), 'Toujours visible de lui-même');
  await put('/me/ranking', max.token, { hidden: false });

  // 4. Défi du professeur à l'école : reçu par les élèves, battu par Kim, clos par la route interne, avis.
  const challengeBody = { game: 'memory', targetScore: kimBest + 5, to: { kind: 'school', id: schoolId }, dueInDays: 3,
    clientId: randomUUID() };
  const challenge = await post('/learning/challenges', principal.token, challengeBody, 201);
  assert.deepEqual([challenge.status, challenge.scope.kind, challenge.targetScore, challenge.authorRole, challenge.me.role],
    ['open', 'school', kimBest + 5, 'teacher', 'author']);
  assert.equal((await post('/learning/challenges', principal.token, challengeBody, 200)).id, challenge.id, 'Défi rejoué');
  await post('/learning/challenges', principal.token, { ...challengeBody, clientId: randomUUID(), dueInDays: 15 }, 400);
  await post('/learning/challenges', principal.token, { ...challengeBody, clientId: randomUUID(),
    to: { kind: 'school', id: randomUUID() } }, 403);
  await post('/learning/challenges', kim.token, { ...challengeBody, clientId: randomUUID() }, 403);
  const received = (await api('/learning/challenges?box=received&status=open', kim.token)).challenges;
  assert.ok(received.find((item) => item.id === challenge.id)?.me.canPlay, 'Défi de l’école reçu par Kim');
  assert.equal((await api('/learning/games', zoe.token)).challenges.received, 1);
  await refused(`/learning/challenges/${challenge.id}`, outsider.token, 404);
  for (const learner of [kim, max, zoe]) await noticed(learner.token, 'game_challenge_received', challenge.id);
  assert.equal((await notices(principal.token, 'game_challenge_received', challenge.id)).length, 0, 'Jamais à l’auteur');
  const takeStart = Date.now();
  const take = await start(kim, 'memory', { challengeId: challenge.id });
  assert.deepEqual(take.challenge, { challengeId: challenge.id, targetScore: kimBest + 5 });
  const taken = await finish(kim, take, flips(take.items), takeStart);
  assert.deepEqual([taken.challenge.status, taken.challenge.beaten], ['won', true], 'Défi battu');
  await start(principal, 'memory', { challengeId: challenge.id }, 403);
  await noticed(principal.token, 'game_challenge_beaten', challenge.id);
  // Clôture : échéance passée (SQL), route interne appelée par jobs/sync de Suivi ; avis à l'auteur et au gagnant.
  localSql(local.container, `update learning.challenges set created_at = now() - interval '3 days',
    due_at = now() - interval '1 minute' where id = '${challenge.id}';`);
  const closeUrl = `${learningInternal}/v1/internal/learning/challenges/close-due`;
  await json(closeUrl, { method: 'POST', body: {}, status: 403 });
  const closing = await json(closeUrl, { method: 'POST', headers: internal(admin.id), body: {} });
  assert.ok(closing.closed >= 1 && Number.isInteger(closing.reminded));
  const closed = await api(`/learning/challenges/${challenge.id}`, principal.token);
  assert.deepEqual([closed.status, closed.counts.played, closed.counts.won], ['closed', 1, 1]);
  assert.deepEqual(closed.participants.map((item) => [item.learnerId, item.status]), [[kim.id, 'won']]);
  assert.match((await noticed(kim.token, 'game_challenge_closed', challenge.id)).title, /^Vous remportez le défi/);
  await noticed(principal.token, 'game_challenge_closed', challenge.id);
  await start(max, 'memory', { challengeId: challenge.id }, 409);

  // Défi entre élèves : vers un camarade de l'école (cercles d'Identités, lot A) ; score à battre : celui d'une manche.
  const recipients = await api('/learning/challenges/recipients', kim.token);
  assert.equal(recipients.role, 'learner');
  assert.deepEqual(new Set(recipients.classmates.map((item) => item.id)), new Set([max.id, zoe.id]), 'Camarades de l’école');
  const toMax = { game: 'articles', roundId: articles.id, to: { kind: 'learner', id: max.id }, dueInDays: 1, clientId: randomUUID() };
  const duel = await post('/learning/challenges', kim.token, toMax, 201);
  assert.deepEqual([duel.targetScore, duel.scope.kind, duel.author.name], [45, 'learner', 'Recette J.'], 'Score à battre : celui de la manche');
  await noticed(max.token, 'game_challenge_received', duel.id);
  const replyStart = Date.now();
  const reply = await start(max, 'articles', { challengeId: duel.id });
  const replyKey = keyOf(reply.id);
  const replied = await finish(max, reply, replyKey.slice(0, 5).map((noun, index) => ({ itemId: noun.id, answer: noun.article,
    atMs: 400 * (index + 1) })), replyStart);
  assert.deepEqual([replied.score, replied.challenge.beaten], [50, true]);
  await noticed(kim.token, 'game_challenge_beaten', duel.id);
  await start(zoe, 'articles', { challengeId: duel.id }, 404);
  await post('/learning/challenges', kim.token, { ...toMax, clientId: randomUUID(), to: { kind: 'learner', id: outsider.id } }, 403);
  await post('/learning/challenges', kim.token, { ...toMax, clientId: randomUUID(), to: { kind: 'school', id: schoolId } }, 403);
  await post('/learning/challenges', kim.token, { ...toMax, clientId: randomUUID(), roundId: hasty.id, game: 'memory' }, 409);

  // 5. Classe de l'école (lot A) : classement de la classe (membres seulement), défi d'un élève à sa classe.
  const klass = await post('/classes', principal.token, { name: `Classe des jeux ${suffix}`, mode: 'reached', levelCode: 'A1',
    learnerIds: [kim.id, max.id], clientId: randomUUID() }, 201);
  const classBoard = await eventually(async () => {
    const result = await api(`/classes/${klass.id}/leaderboards?game=memory&period=all`, max.token);
    assert.deepEqual(new Set(result.rows.map((row) => row.learnerId)), new Set([kim.id, max.id]), 'Membres de la classe');
    return result;
  });
  assert.deepEqual([classBoard.scope.kind, classBoard.scope.id], ['class', klass.id]);
  assert.ok((await api('/games/scopes', kim.token)).scopes.some((scope) => scope.kind === 'class' && scope.id === klass.id));
  await refused(`/classes/${klass.id}/leaderboards?game=memory`, zoe.token, 403);
  assert.equal((await api(`/classes/${klass.id}/leaderboards?game=memory`, principal.token)).rows.length, 2,
    'Le professeur de la classe lit son classement');
  await refused(`/classes/${randomUUID()}/leaderboards?game=memory`, kim.token, 404);
  const toClass = await post('/learning/challenges', kim.token, { game: 'memory', to: { kind: 'class', id: klass.id },
    dueInDays: 2, clientId: randomUUID() }, 201);
  assert.deepEqual([toClass.scope.kind, toClass.targetScore], ['class', null]);
  await noticed(max.token, 'game_challenge_received', toClass.id);
  assert.equal((await notices(kim.token, 'game_challenge_received', toClass.id)).length, 0, 'Jamais à l’auteur');
  await start(zoe, 'memory', { challengeId: toClass.id }, 404);
  await post('/learning/challenges', zoe.token, { game: 'memory', to: { kind: 'class', id: klass.id }, dueInDays: 2,
    clientId: randomUUID() }, 403);

  // 6. Mot mystère du jour : le même pour l'école, fixé une fois ; solution servie à la fin seulement. EVO-147 : un essai
  // absent du lexique LinguaKlar, ou déjà proposé, ne coûte pas d'essai ; indice après trois essais (50 points de moins) ;
  // statistiques et série de l'élève ; fiche du mot à la fin ; mot refusé signalable « ce mot existe ».
  const kimWord = await api('/learning/games/mystery/today', kim.token);
  const maxWord = await api('/learning/games/mystery/today', max.token);
  assert.deepEqual([kimWord.scope, kimWord.day, kimWord.length, kimWord.maxTries], [maxWord.scope, maxWord.day, maxWord.length, 6]);
  assert.equal(kimWord.scope, 'school');
  assert.ok([kimWord.solution, kimWord.article, kimWord.translation, kimWord.entry, kimWord.hint, maxWord.solution]
    .every((value) => value == null) && !kimWord.finished, 'Solution, fiche et indice absents avant la fin');
  assert.deepEqual([kimWord.hintUsed, kimWord.hintAfter, kimWord.hintCost, kimWord.refused, kimWord.stats?.played],
    [false, 3, 50, [], 0], 'Partie neuve : indice fermé, aucun mot refusé, aucune partie jouée');
  assert.ok(Date.parse(kimWord.nextAt) > Date.now(), 'Heure du mot suivant');
  assert.equal(localQuery(local.container, `select count(*) from learning.daily_words where scope_kind = 'school'
    and scope_id = '${schoolId}' and day = '${kimWord.day}';`), '1', 'Un mot pour toute l’école');
  const solution = localQuery(local.container, `select word from learning.daily_words where scope_kind = 'school'
    and scope_id = '${schoolId}' and day = '${kimWord.day}';`);
  assert.equal([...solution].length, kimWord.length);
  // Mots de la liste fixe du mot du jour (MysteryRules.FALLBACK) : toujours acceptés comme essais.
  const mysteryFixed = ['haus', 'hund', 'katze', 'tisch', 'buch', 'apfel', 'brot', 'wasser', 'schule', 'stadt', 'freund',
    'bahnhof', 'milch', 'garten', 'straße', 'fenster', 'zimmer', 'kaffee', 'blume'];
  const misses = mysteryFixed.filter((word) => [...word].length === kimWord.length && word !== solution);
  await post('/learning/games/mystery/guesses', kim.token, { guess: 'ab' }, 400);
  const invented = 'q'.repeat(kimWord.length);
  const unknownGuess = await post('/learning/games/mystery/guesses', kim.token, { guess: invented });
  assert.deepEqual([unknownGuess.rejected?.word, unknownGuess.rejected?.reason, unknownGuess.guesses.length, unknownGuess.refused],
    [invented, 'unknown', 0, [invented]], 'Mot absent du lexique : refusé, aucun essai compté, gardé pour la fin');
  // Un essai faux (si la liste fixe a un mot de cette longueur), puis le même mot : refusé, déjà proposé.
  const kimMisses = misses.slice(0, 1);
  for (const word of kimMisses) {
    const miss = await post('/learning/games/mystery/guesses', kim.token, { guess: word });
    assert.deepEqual([miss.guesses.length, miss.finished, miss.solution, miss.rejected], [1, false, null, undefined]);
    assert.ok(miss.guesses[0].letters.every((letter) => ['absent', 'present', 'correct'].includes(letter.status)));
    const again = await post('/learning/games/mystery/guesses', kim.token, { guess: word[0].toUpperCase() + word.slice(1) });
    assert.deepEqual([again.rejected?.reason, again.guesses.length], ['repeated', 1], 'Mot déjà proposé : aucun essai compté');
  }
  assert.equal((await post('/learning/games/mystery/hint', kim.token, {}, 409)).message, 'L’indice s’ouvre après trois essais.');
  // Majuscule du nom allemand acceptée (« ß » n'a pas de majuscule d'une lettre : seule l'initiale change).
  const solved = await post('/learning/games/mystery/guesses', kim.token,
    { guess: solution[0].toUpperCase() + solution.slice(1) });
  const kimTries = kimMisses.length + 1;
  assert.deepEqual([solved.solved, solved.finished, solved.solution, solved.score, solved.hintUsed],
    [true, true, solution, (7 - kimTries) * 100, false], `Trouvé en ${kimTries} essai(s) : (7 − essais) × 100`);
  assert.equal(solved.entry?.word?.toLowerCase(), solution, 'Fiche du mot à la fin');
  assert.deepEqual([solved.stats.played, solved.stats.solved, solved.stats.streak, solved.stats.best,
    solved.stats.distribution[kimTries - 1]], [1, 1, 1, 1, 1], 'Statistiques : une partie, trouvée, série d’un jour');
  // « Ce mot existe » : le mot refusé de la partie, une fois ; un mot compté ne se signale pas.
  const mysteryReports = `/learning/games/rounds/${solved.roundId}/word-reports`;
  const mysteryReport = await post(mysteryReports, kim.token, { itemId: 'w', word: invented }, 201);
  assert.deepEqual([mysteryReport.word, mysteryReport.status], [invented, 'pending'], 'Mot refusé signalé');
  if (kimMisses.length) {
    assert.equal((await post(mysteryReports, kim.token, { itemId: 'w', word: kimMisses[0] }, 409)).message,
      'Ce mot n’a pas été refusé dans cette partie.');
  }
  await post('/learning/games/mystery/guesses', kim.token, { guess: solution }, 409);
  await post('/learning/games/mystery/hint', kim.token, {}, 409);
  assert.equal((await api('/learning/games/mystery/today', max.token)).solution, null, 'Toujours caché pour Max');
  // Indice (Max, même mot) : après trois essais faux, la traduction du mot sans le mot ; 50 points de moins.
  if (misses.length >= 3) {
    for (const word of misses.slice(0, 3)) await post('/learning/games/mystery/guesses', max.token, { guess: word });
    const translation = localQuery(local.container, `select translation from learning.daily_words where scope_kind = 'school'
      and scope_id = '${schoolId}' and day = '${kimWord.day}';`);
    const hinted = await post('/learning/games/mystery/hint', max.token, {});
    assert.deepEqual([hinted.hintUsed, hinted.hint?.translation, hinted.solution, hinted.entry, hinted.guesses.length],
      [true, translation, null, undefined, 3], 'Indice : la traduction, jamais le mot');
    assert.equal((await post('/learning/games/mystery/hint', max.token, {})).hintUsed, true, 'Indice redemandé sans effet');
    const maxSolved = await post('/learning/games/mystery/guesses', max.token, { guess: solution });
    assert.deepEqual([maxSolved.score, maxSolved.hintUsed, maxSolved.hint?.translation], [250, true, translation],
      'Trouvé en 4 essais avec l’indice : (7 − 4) × 100 − 50');
  }
  assert.equal((await api('/learning/games/mystery/today', outsider.token)).scope, 'learner', 'Sans école : mot personnel');

  // 7. Réglages des cartes, séance minutée ; carte SM-2 convertie à la lecture (échéance inchangée), révisée en FSRS.
  const cardSettings = { sessionMinutes: 10, reviewOrder: 'random', newPosition: 'before', newOrder: 'random', retention: 0.85,
    reminderEnabled: true, reminderHour: 8, autoplayAudio: false, showExamples: false };
  await put('/learning/cards/settings', kim.token, cardSettings);
  const savedSettings = await api('/learning/cards/settings', kim.token);
  assert.deepEqual(Object.fromEntries(Object.keys(cardSettings).map((key) => [key, savedSettings[key]])), cardSettings);
  await put('/learning/cards/settings', kim.token, { retention: 0.7 }, 400);
  await put('/learning/cards/settings', kim.token, { reminderHour: 22 }, 400);
  await put('/learning/cards/settings', kim.token, { sessionMinutes: 3 }, 400);
  await put('/learning/cards/settings', kim.token, { scheduler: 'sm2' }, 400);
  const timed = await api('/learning/cards', kim.token);
  assert.ok(timed.session?.minutes === 10 && timed.session.cards > 0 && timed.cards.length <= timed.session.cards, 'Séance de 10 minutes');
  assert.equal((await api('/learning/cards?limit=20', kim.token)).session, null, 'Sans séance minutée avec limit');
  const oldCard = localQuery(local.container, `select id from learning.review_cards where learner_id = '${kim.id}'
    and source_ref = '${refs[0]}' and facet = 'meaning';`);
  localSql(local.container, `update learning.review_cards set scheduler = 'sm2', stability = null, difficulty = null,
    state = 'review', step = 0, interval_days = 6, ease = 2.50, reps = 3, due_at = now() - interval '1 hour',
    last_reviewed_at = now() - interval '6 days' where id = '${oldCard}';`);
  const cardRow = () => localQuery(local.container, `select scheduler || '|' || coalesce(stability::text, '') || '|'
    || coalesce(difficulty::text, '') || '|' || due_at::text from learning.review_cards where id = '${oldCard}';`).split('|');
  const before = cardRow();
  const served = (await api('/learning/cards?limit=50', kim.token)).cards.find((card) => card.id === oldCard);
  assert.ok(served && served.state === 'review', 'Carte SM-2 due servie');
  const converted = cardRow();
  assert.deepEqual([converted[0], Number(converted[1]), Number(converted[2]), converted[3]], ['fsrs', 6, 5.184, before[3]],
    'Conversion paresseuse : S = intervalle, D = 9 − 3,18 × (facilité − 1,30), échéance inchangée');
  const graded = await post(`/learning/cards/${oldCard}/review`, kim.token, { grade: 'good', durationMs: 4_000, clientId: randomUUID() });
  assert.ok(graded.card.state === 'review' && graded.card.intervalDays > 6, 'Révision FSRS : intervalle allongé');
  const log = localQuery(local.container, `select scheduler || '|' || stability_after::text || '|' || retrievability::text
    from learning.review_logs where card_id = '${oldCard}' order by reviewed_at desc limit 1;`).split('|');
  assert.ok(log[0] === 'fsrs' && Number(log[1]) > 6 && Math.abs(Number(log[2]) - 0.9) <= 0.01, `Journal FSRS (${log.join(' ')})`);

  // 8. Heure du rappel des cartes, lue par Suivi.
  const reminders = await json(`${learningInternal}/v1/internal/learning/reminders`, { headers: internal(kim.id) });
  assert.deepEqual(reminders.cardsReminder, { enabled: true, hour: 8 });
  const defaults = await json(`${learningInternal}/v1/internal/learning/reminders`, { headers: internal(zoe.id) });
  assert.deepEqual(defaults.cardsReminder, { enabled: true, hour: 18 }, 'Rappel par défaut : 18 h');
  console.log('Recette des jeux, défis et cartes FSRS réussie · Paires, Der/die/das, Phrase en désordre, Relier les mots et Contre-la-montre (scores recalculés, carte retrouvée, '
    + 'score envoyé refusé, trop rapide hors record, manche échue), records, classement de l’école (retrait), défi de '
    + 'l’école battu et clos par la route interne, avis, défi entre camarades battu, classement et défi d’une classe, mot du '
    + 'jour de l’école (mot inconnu ou déjà proposé sans essai coûté, indice, statistiques, mot refusé signalé), '
    + 'réglages des cartes, conversion SM-2 → FSRS, heure du rappel.');
}

// --- Rencontres en ligne prof-élève (EVO-137) ----------------------------------------------------------------------------
// Un élève suivi par le professeur de recette propose une première rencontre et un rythme ; le professeur accepte avec un
// lien Google Meet (un lien inconnu est refusé) ; agenda ; déplacement (élève), annulation (professeur), lien propre ;
// présence et compte rendu après le début ; suspension, reprise ; rappel « dans 15 minutes » par le traitement de Suivi
// (avis aux deux) ; arrêt ; export. Refus : élève sans professeur, professeur tiers, auteur qui accepte sa proposition.
{
  const learner = await v4Learner('v9-rencontres', teacher.id);
  const alone = await v4Learner('v9-rencontres-seul');
  const tomorrow = inDays(1);
  const weekday = ((new Date(`${tomorrow}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
  const empty = await api('/learning/meetings', learner.token);
  assert.deepEqual([empty.accompanied, empty.canPropose, empty.viewerParty, empty.series, empty.upcoming.length],
    [true, true, 'learner', null, 0], 'Aucune rencontre au départ');
  const proposal = { firstDate: tomorrow, firstTime: '18:00', frequency: 'weekly', weekday, time: '18:00', durationMinutes: 45,
    note: 'Le soir, après les cours.' };
  await post('/learning/meetings/series', learner.token, { ...proposal, frequency: 'daily' }, 400);
  await post('/learning/meetings/series', learner.token, { ...proposal, durationMinutes: 20 }, 400);
  await post('/learning/meetings/series', alone.token, proposal, 409);
  let view = await post('/learning/meetings/series', learner.token, proposal);
  const seriesId = view.series.id;
  assert.deepEqual([view.series.status, view.series.proposal.proposedBy, view.series.proposal.mine, view.series.proposal.canAccept],
    ['proposed', 'learner', true, false], 'Proposition de l’élève en attente du professeur');
  await post(`/learning/meetings/series/${seriesId}/accept`, learner.token, {}, 403);
  await api(`/learning/meetings?learnerId=${learner.id}`, otherTeacher.token, { status: 403 });
  const staffView = await api(`/learning/meetings?learnerId=${learner.id}`, teacher.token);
  assert.deepEqual([staffView.viewerParty, staffView.series.proposal.canAccept], ['teacher', true], 'Le référent répond');
  assert.equal((await api(`/learning/meetings?learnerId=${learner.id}`, admin.token)).viewerParty, null, 'Administration : lecture seule');
  await post(`/learning/meetings/series/${seriesId}/accept`, teacher.token, { link: 'https://exemple.fr/visio' }, 400);
  view = await post(`/learning/meetings/series/${seriesId}/accept`, teacher.token, { link: 'https://meet.google.com/abc-defg-hij' });
  assert.deepEqual([view.series.status, view.series.service, view.series.terms.frequency], ['active', 'meet', 'weekly']);
  assert.ok(view.upcoming.length >= 8, `Première rencontre et rencontres régulières sur huit semaines (${view.upcoming.length})`);
  const firstMeeting = view.upcoming[0];
  assert.equal(new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' })
    .format(new Date(firstMeeting.startsAt)), '18:00', 'Heure de Paris');
  assert.equal(firstMeeting.link, 'https://meet.google.com/abc-defg-hij', 'Lien de la série servi à la rencontre');
  const agenda = await api('/learning/meetings/agenda', teacher.token);
  assert.ok(agenda.learners.find((item) => item.learnerId === learner.id)?.upcoming.length >= 8, 'Agenda du professeur');
  await api('/learning/meetings/agenda', learner.token, { status: 403 });

  // Déplacer (élève), annuler (professeur), lien propre à une rencontre (professeur seulement).
  const [first, second] = view.upcoming;
  view = await post(`/learning/meetings/${first.id}/move`, learner.token, { date: inDays(2), time: '19:30', reason: 'Entraînement' });
  const moved = view.upcoming.find((meeting) => meeting.id === first.id);
  assert.deepEqual([moved.movedFrom, moved.moveReason], [first.startsAt, 'Entraînement'], 'Rencontre déplacée avec son motif');
  view = await post(`/learning/meetings/${second.id}/cancel`, teacher.token, { reason: 'Conseil de classe' });
  assert.deepEqual([view.upcoming.find((meeting) => meeting.id === second.id).status, view.upcoming.find((meeting) => meeting.id === second.id).cancelReason],
    ['cancelled', 'Conseil de classe']);
  await post(`/learning/meetings/${second.id}/move`, learner.token, { date: inDays(3), time: '18:00' }, 409);
  view = await put(`/learning/meetings/${first.id}/link`, teacher.token, { link: 'https://us02web.zoom.us/j/123456789' });
  const own = view.upcoming.find((meeting) => meeting.id === first.id);
  assert.deepEqual([own.ownLink, own.service], [true, 'zoom'], 'Lien propre à la rencontre');
  await put(`/learning/meetings/${first.id}/link`, learner.token, { link: 'https://meet.google.com/aaa-bbbb-ccc' }, 403);

  // Présence et compte rendu : pas avant le début ; rencontre avancée dans le passé en base.
  await post(`/learning/meetings/${first.id}/report`, teacher.token, { attendance: 'held' }, 409);
  localSql(local.container, `update learning.meetings set starts_at = now() - interval '2 hours' where id = '${first.id}';`);
  await post(`/learning/meetings/${first.id}/report`, learner.token, { attendance: 'held' }, 403);
  view = await post(`/learning/meetings/${first.id}/report`, teacher.token, { attendance: 'held', report: 'Points travaillés : le datif.' });
  assert.equal(view.past.find((meeting) => meeting.id === first.id)?.report, 'Points travaillés : le datif.', 'Compte rendu');
  assert.equal(view.stats.held, 1, 'Une rencontre tenue');
  const learnerView = await api('/learning/meetings', learner.token);
  assert.equal(learnerView.past[0].report, 'Points travaillés : le datif.', 'Compte rendu visible de l’élève');

  // Suspendre, reprendre.
  view = await post(`/learning/meetings/series/${seriesId}/pause`, learner.token, { reason: 'Vacances' });
  const planned = (list) => list.filter((meeting) => meeting.status === 'planned');
  assert.deepEqual([view.series.status, planned(view.upcoming).length], ['paused', 0], 'Suspendue : plus de rencontre prévue');
  view = await post(`/learning/meetings/series/${seriesId}/resume`, teacher.token, {});
  assert.ok(view.series.status === 'active' && planned(view.upcoming).length > 0, 'Reprise au prochain jour prévu');

  // Rappel « dans 15 minutes » : traitement de Suivi (route interne d'Apprentissage), avis à l'élève et au professeur.
  const soon = planned(view.upcoming)[0];
  localSql(local.container, `update learning.meetings set starts_at = now() + interval '10 minutes', reminded_day_at = null, reminded_soon_at = null where id = '${soon.id}';`);
  await runJob('sync', { allowErrors: true });
  const learnerNotices = await v3Notices(learner.token);
  const teacherNotices = await v3Notices(teacher.token);
  assert.ok(learnerNotices.some((item) => item.kind === 'meeting_reminder_soon'), 'Rappel « dans 15 minutes » : élève');
  assert.ok(teacherNotices.some((item) => item.kind === 'meeting_reminder_soon' && item.learnerId === learner.id), 'Rappel : professeur');
  assert.ok(teacherNotices.some((item) => item.kind === 'meeting_proposed' && item.learnerId === learner.id), 'Avis de la proposition');
  assert.ok(learnerNotices.some((item) => item.kind === 'meeting_reported' && item.link === '/espace/rencontres'), 'Avis du compte rendu');
  assert.ok(!learnerNotices.some((item) => item.kind === 'meeting_moved'), 'Jamais d’avis à l’auteur de l’action');
  await runJob('sync', { allowErrors: true });
  assert.equal((await v3Notices(learner.token)).filter((item) => item.kind === 'meeting_reminder_soon').length, 1, 'Un seul rappel');

  // Arrêt : rencontres à venir retirées, comptes rendus gardés ; export des données.
  view = await post(`/learning/meetings/series/${seriesId}/stop`, learner.token, { reason: 'Plus besoin pour le moment' });
  assert.deepEqual([view.series.status, view.series.stopCause, planned(view.upcoming).length], ['stopped', 'learner', 0], 'Série arrêtée');
  assert.ok(view.past.some((meeting) => meeting.report === 'Points travaillés : le datif.'), 'Compte rendu gardé');
  const download = await fetch(gateway + '/api/v1/me/export', { headers: { Authorization: `Bearer ${learner.token}` },
    signal: AbortSignal.timeout(20_000) });
  assert.equal(download.status, 200);
  const exported = JSON.stringify(await download.json());
  assert.ok(exported.includes('"meetingSeries"') && exported.includes('Points travaillés : le datif.'), 'Export : rencontres et compte rendu');
  console.log('Recette des rencontres en ligne (EVO-137) réussie · proposition, refus (élève sans professeur, tiers, auteur), '
    + 'acceptation avec lien Google Meet, lien inconnu refusé, agenda, déplacement, annulation, lien propre, compte rendu après '
    + 'le début, suspension et reprise, rappel 15 minutes avant (élève et professeur, une seule fois), arrêt, export.');
}

// --- Élèves sans rencontre prévue : bandeau et avis du lundi (EVO-143) -------------------------------------------------------
// Le professeur de recette lit ses élèves sans rencontre prévue (planned) dans les 7 jours : élève sans série, puis
// proposition de l'élève ; acceptée, l'élève sort de la liste ; sa rencontre de demain annulée, la suivante (dans 8 jours)
// tombe au-delà : il revient (état active, prochaine rencontre). Refus : élève (403). Avis du lundi par le traitement de
// Suivi (jobs/sync) : un seul par semaine, sans nom d'élève, lien vers l'agenda ; rien le lundi avant 9 h (Paris).
{
  const learner = await v4Learner('v9-rappel-rencontres', teacher.id);
  const itemOf = async () => (await api('/learning/meetings/to-plan', teacher.token)).learners.find((item) => item.learnerId === learner.id);
  const first = await api('/learning/meetings/to-plan', teacher.token);
  assert.deepEqual([first.days, typeof first.until, first.accompanied >= 1], [7, 'string', true], 'Fenêtre de 7 jours');
  const none = first.learners.find((item) => item.learnerId === learner.id);
  assert.deepEqual([none?.state, none?.nextAt], ['none', null], 'Élève sans rencontre');
  const name = none.learnerName;
  await api('/learning/meetings/to-plan', learner.token, { status: 403 });
  assert.ok(!(await api('/learning/meetings/to-plan', otherTeacher.token)).learners.some((item) => item.learnerId === learner.id),
    'Un autre professeur ne voit pas cet élève');

  const tomorrow = inDays(1);
  const weekday = ((new Date(`${tomorrow}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
  let view = await post('/learning/meetings/series', learner.token, { firstDate: tomorrow, firstTime: '18:00', frequency: 'weekly', weekday,
    time: '18:00', durationMinutes: 45 });
  assert.equal((await itemOf())?.state, 'learner_proposal', 'Proposition de l’élève : toujours sans rencontre prévue');
  view = await post(`/learning/meetings/series/${view.series.id}/accept`, teacher.token, { link: 'https://meet.google.com/abc-defg-hij' });
  assert.equal(await itemOf(), undefined, 'Rencontre prévue demain : l’élève sort de la liste');
  const [next, after] = view.upcoming;
  await post(`/learning/meetings/${next.id}/cancel`, teacher.token, { reason: 'Conseil de classe' });
  const back = await itemOf();
  assert.deepEqual([back?.state, back?.nextAt && new Date(back.nextAt).getTime()], ['active', new Date(after.startsAt).getTime()],
    'Rencontre annulée : la suivante, dans 8 jours, est hors de la fenêtre');

  // Avis du lundi : semaine remise à zéro pour le professeur de recette, puis deux passages du traitement.
  localSql(local.container, `delete from tracking.reminder_checks where recipient_id = '${teacher.id}' and kind = 'meeting_week';
    delete from tracking.notifications where recipient_id = '${teacher.id}' and kind = 'meeting_week';`);
  await runJob('sync', { allowErrors: true });
  await runJob('sync', { allowErrors: true });
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', weekday: 'short', hour: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).map((part) => [part.type, part.value]));
  const weekly = (await v3Notices(teacher.token)).filter((item) => item.kind === 'meeting_week');
  if (parts.weekday === 'Mon' && Number(parts.hour) < 9) {
    assert.equal(weekly.length, 0, 'Lundi avant 9 h (Paris) : pas encore d’avis');
  } else {
    assert.equal(weekly.length, 1, 'Un seul avis par semaine');
    assert.match(weekly[0].title, /^\d+ élèves? sans rencontre prévue cette semaine$/, 'Titre : le nombre seulement');
    assert.ok(!`${weekly[0].title} ${weekly[0].body ?? ''}`.includes(name), 'Aucun nom d’élève dans l’avis');
    assert.deepEqual([weekly[0].link, weekly[0].learnerId ?? null], ['/espace/rencontres', null], 'Lien vers l’agenda du professeur');
    assert.equal(Number(localQuery(local.container, `select count(*) from tracking.reminder_checks
      where recipient_id = '${teacher.id}' and kind = 'meeting_week' and sent;`)), 1, 'Semaine notée envoyée');
  }
  console.log('Recette des élèves sans rencontre prévue (EVO-143) réussie · élève sans série, proposition, rencontre acceptée '
    + '(sort de la liste), annulée (revient, prochaine hors fenêtre), refus pour l’élève, avis du lundi unique et sans nom.');
}

// --- Calendrier de l'élève et du professeur (EVO-153) ---------------------------------------------------------------------
// Un élève du professeur de recette, rencontres chaque semaine acceptées. Lecture d'une période (jours de Paris, from et to
// inclus, 62 jours au plus) : rencontres créées, rencontres régulières annoncées au-delà des huit semaines (sans lien ni
// action), même lecture pour le professeur avec le nom de l'élève ; une rencontre passée depuis 40 jours (hors de l'agenda)
// reste au calendrier, à compléter, puis tenue. Refus : période illisible, à l'envers ou trop longue (400), administration (403).
{
  const learner = await v4Learner('v9-calendrier', teacher.id);
  const alone = await v4Learner('v9-calendrier-seul');
  const calendar = (token, from, to, status = 200) => api(`/learning/meetings/calendar?from=${from}&to=${to}`, token, { status });
  const tomorrow = inDays(1);
  const weekday = ((new Date(`${tomorrow}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
  let view = await post('/learning/meetings/series', learner.token, { firstDate: tomorrow, firstTime: '18:00', frequency: 'weekly', weekday,
    time: '18:00', durationMinutes: 45 });
  view = await post(`/learning/meetings/series/${view.series.id}/accept`, teacher.token, { link: 'https://meet.google.com/abc-defg-hij' });
  const seriesId = view.series.id;
  const first = view.upcoming[0];

  // Élève : les rencontres créées de la période, avec le nom de son professeur et les mêmes droits que /learning/meetings.
  const soon = await calendar(learner.token, inDays(0), inDays(13));
  assert.deepEqual([soon.from, soon.to, soon.zone], [inDays(0), inDays(13), 'Europe/Paris'], 'Période lue, jours de Paris');
  assert.deepEqual(soon.meetings.map((item) => item.meeting.id), view.upcoming.slice(0, 2).map((meeting) => meeting.id),
    'Demain et dans huit jours, dans l’ordre');
  assert.ok(soon.meetings.every((item) => item.learnerId === learner.id && item.teacherId === teacher.id && item.withName),
    'Rencontres de l’élève avec le nom de son professeur');
  assert.deepEqual([soon.meetings[0].meeting.link, soon.meetings[0].meeting.canMove, soon.meetings[0].meeting.canReport],
    ['https://meet.google.com/abc-defg-hij', true, false], 'Lien de la visio et actions de l’élève');
  assert.equal(soon.projected.length, 0, 'Rien d’annoncé dans les huit semaines : les rencontres y sont créées');

  // Au-delà des huit semaines : rencontres régulières annoncées (jours 57 à 90 : cinq jours de la semaine choisie).
  const later = await calendar(learner.token, inDays(57), inDays(90));
  assert.equal(later.meetings.length + later.projected.length, 5, 'Cinq rencontres hebdomadaires sur la période');
  assert.ok(later.projected.length >= 4, `Rencontres annoncées au-delà de l’horizon (${later.projected.length})`);
  const parisClock = (iso) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  assert.ok(later.projected.every((item) => item.seriesId === seriesId && item.durationMinutes === 45 && parisClock(item.startsAt) === '18:00'
    && new Date(item.endsAt) - new Date(item.startsAt) === 45 * 60_000 && !('link' in item)), 'Annoncées à 18 h (Paris), 45 min, sans lien');
  assert.ok(!later.projected.some((item) => later.meetings.some((row) => row.meeting.startsAt === item.startsAt)), 'Jamais en double');

  // Professeur : mêmes rencontres, avec le nom de l'élève ; un autre professeur ne les voit pas.
  const learnerName = (await api('/learning/meetings/agenda', teacher.token)).learners.find((item) => item.learnerId === learner.id).learnerName;
  const staffSoon = (await calendar(teacher.token, inDays(0), inDays(13))).meetings.filter((item) => item.learnerId === learner.id);
  assert.deepEqual(staffSoon.map((item) => [item.meeting.id, item.withName]), soon.meetings.map((item) => [item.meeting.id, learnerName]),
    'Calendrier du professeur : nom de l’élève');
  assert.equal(staffSoon[0].meeting.canEditLink, true, 'Actions du professeur');
  assert.ok((await calendar(teacher.token, inDays(57), inDays(90))).projected.filter((item) => item.learnerId === learner.id).length >= 4,
    'Rencontres annoncées chez le professeur');
  const stranger = await calendar(otherTeacher.token, inDays(0), inDays(13));
  assert.ok(!stranger.meetings.some((item) => item.learnerId === learner.id), 'Un autre professeur ne voit pas ces rencontres');

  // Rencontre passée depuis 40 jours : hors de l'agenda (30 jours), toujours au calendrier, à compléter, puis tenue.
  localSql(local.container, `update learning.meetings set starts_at = now() - interval '40 days' where id = '${first.id}';`);
  const agendaItem = (await api('/learning/meetings/agenda', teacher.token)).learners.find((item) => item.learnerId === learner.id);
  assert.ok(!agendaItem.toReport.some((meeting) => meeting.id === first.id), 'Hors de l’agenda au-delà de 30 jours');
  const pastOf = async (token) => (await calendar(token, inDays(-45), inDays(-1))).meetings.find((item) => item.meeting.id === first.id);
  assert.deepEqual([(await pastOf(teacher.token))?.meeting.status, (await pastOf(teacher.token))?.meeting.canReport], ['planned', true],
    'Rencontre passée au calendrier du professeur, à compléter');
  await post(`/learning/meetings/${first.id}/report`, teacher.token, { attendance: 'held', report: 'Le calendrier en allemand.' });
  const held = await pastOf(learner.token);
  assert.deepEqual([held?.meeting.status, held?.meeting.report], ['held', 'Le calendrier en allemand.'], 'Rencontre tenue, compte rendu');

  // Élève sans professeur : calendrier vide ; périodes refusées ; administration refusée.
  const empty = await calendar(alone.token, inDays(0), inDays(61));
  assert.deepEqual([empty.meetings.length, empty.projected.length], [0, 0], 'Sans professeur : aucune rencontre (62 jours lus)');
  assert.equal((await calendar(learner.token, inDays(5), inDays(1), 400)).message, 'La fin de la période précède son début.');
  assert.equal((await calendar(learner.token, inDays(0), inDays(62), 400)).message, 'Le calendrier se lit par périodes de 62 jours au plus.');
  assert.equal((await api(`/learning/meetings/calendar?from=${inDays(0)}`, learner.token, { status: 400 })).message,
    'Indiquez la période du calendrier : from et to, au format AAAA-MM-JJ.');
  await api(`/learning/meetings/calendar?from=2027-1-5&to=${inDays(1)}`, learner.token, { status: 400 });
  await calendar(admin.token, inDays(0), inDays(6), 403);
  console.log('Recette du calendrier (EVO-153) réussie · rencontres de la période (élève et professeur, noms, droits), rencontres '
    + 'régulières annoncées au-delà des huit semaines sans lien ni doublon, rencontre passée hors agenda puis tenue, périodes '
    + 'refusées, administration refusée.');
}

// --- Tout ce qui s'affiche dans l'appli part aussi sur l'appareil (EVO-138) ------------------------------------------------
// Appareils posés en base. En recette, l'envoi n'est pas configuré : les éléments restent dans la file (s'il l'était, ils
// partiraient et laisseraient leur rafale). Messages d'un groupe : chaque membre sauf l'auteur, sans le texte ; début d'un
// quiz en direct : les élèves de l'école, jamais l'animateur ; demande pour rejoindre l'école : le principal ; « À traiter »
// suivis : un signalement nouveau est annoncé une fois à l'administrateur hors connexion (relevé du traitement), après le
// point de départ posé par sa cloche.
{
  const raw138 = async (path, token, { method = 'GET', body } = {}) => {
    const response = await fetch(gateway + '/api/v1' + path, {
      method, headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(12_000),
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const done138 = async (path, token, body = {}) => {
    const result = await raw138(path, token, { method: 'POST', body });
    assert.ok([200, 201, 204].includes(result.status), `POST ${path} : ${result.status} ${result.body?.message ?? ''}`);
    return result.body;
  };
  const device138 = (user, tag) => localSql(local.container, `insert into tracking.push_subscriptions (user_id, endpoint, p256dh, auth)
    values ('${user}', 'https://fcm.googleapis.com/fcm/send/recette-138-${tag}-${suffix}', 'B${'A'.repeat(86)}', '${'A'.repeat(22)}')
    on conflict (endpoint) do nothing;`);
  // En file, ou déjà parti (titre gardé dans la rafale du compte) si l'envoi est configuré.
  const announced138 = (user, kind, title) => Number(localQuery(local.container, `select
    (select count(*) from tracking.push_queue where recipient_id = '${user}' and kind = '${kind}' and title = '${title}')
    + (select count(*) from tracking.push_bursts where user_id = '${user}' and '${title}' = any(titles));`));
  const queued138 = (user, kind) => Number(localQuery(local.container,
    `select count(*) from tracking.push_queue where recipient_id = '${user}' and kind = '${kind}';`));

  // 1. Messages d'un groupe : les membres qui ont un appareil, jamais l'auteur, jamais le texte.
  const coach = await createStaff('push-138-prof', 'teacher');
  const ana = await v4Learner('push-138-ana', coach.id);
  const ben = await v4Learner('push-138-ben', coach.id);
  for (const [user, tag] of [[coach.id, 'prof'], [ana.id, 'ana'], [ben.id, 'ben']]) device138(user, tag);
  const groupName = `Révisions ${suffix}`;
  const created = await post('/groups', coach.token, { name: groupName, memberIds: [ana.id, ben.id], clientId: randomUUID() }, 201);
  await post(`/groups/${created.group.id}/messages`, ana.token, { text: 'Secret de la recette 138', clientId: randomUUID() }, 201);
  const groupTitle = `Nouveau message dans « ${groupName} »`;
  for (const user of [ben.id, coach.id]) {
    assert.ok(announced138(user, 'group_message', groupTitle) >= 1, 'Message du groupe annoncé aux autres membres');
  }
  assert.equal(queued138(ana.id, 'group_message'), 0, 'Jamais à l’auteur');
  assert.equal(localQuery(local.container, `select count(*) from tracking.push_queue
    where kind = 'group_message' and (title like '%Secret%' or body like '%Secret%');`), '0', 'Jamais le texte du message');
  assert.equal(localQuery(local.container, `select coalesce(max(link), '') from tracking.push_queue
    where recipient_id = '${ben.id}' and kind = 'group_message';`) || `/espace/messages?groupe=${created.group.id}`,
    `/espace/messages?groupe=${created.group.id}`, 'La notification ouvre le groupe');

  // 2. Demande pour rejoindre une école : le principal ; début d'un quiz en direct : les élèves de l'école.
  const head = await createStaff('push-138-principal', 'teacher');
  const lia = await v4Learner('push-138-lia');
  const max = await v4Learner('push-138-max');
  for (const [user, tag] of [[head.id, 'principal'], [lia.id, 'lia'], [max.id, 'max']]) device138(user, tag);
  const school = await done138('/schools', head.token, { name: `École des notifications ${suffix}`,
    description: 'École de la recette des notifications.' });
  const schoolId = school.id ?? school.school?.id;
  // L'école est projetée dans Suivi (principal connu), comme une école ouverte depuis un moment.
  await runJob('sync');
  await done138(`/schools/${schoolId}/requests`, lia.token, {});
  await runJob('notifications');
  assert.ok(announced138(head.id, 'todo_school_requests', 'Un élève demande à rejoindre votre école') >= 1,
    'Demande d’adhésion annoncée au principal');
  for (const learner of [lia, max]) {
    if (learner === max) await done138(`/schools/${schoolId}/requests`, max.token, {});
    await done138(`/schools/${schoolId}/requests/${learner.id}/accept`, head.token, {});
  }
  const quiz = await post('/live/quizzes', head.token, { title: `Les couleurs ${suffix}`, levelCode: 'A1', questionSeconds: 10,
    clientId: randomUUID(), questions: [{ kind: 'choice', prompt: 'Comment dit-on « rouge » ?',
      options: [{ id: 'x', label: 'rot' }, { id: 'y', label: 'blau' }], correctIds: ['x'] }] }, 201);
  const game = await post('/live/games', head.token, { quizId: quiz.id, scope: { kind: 'school', id: schoolId }, clientId: randomUUID() }, 201);
  const liveTitle = `Un quiz commence : ${quiz.title}`;
  for (const learner of [lia, max]) {
    assert.ok(announced138(learner.id, 'game_live', liveTitle) >= 1, 'Début du quiz annoncé aux élèves de l’école');
  }
  assert.equal(queued138(head.id, 'game_live'), 0, 'Jamais à l’animateur');
  const liveLink = localQuery(local.container, `select coalesce(max(link), '') from tracking.push_queue
    where recipient_id = '${lia.id}' and kind = 'game_live';`);
  if (liveLink) assert.equal(liveLink, `/espace/quiz/rejoindre?code=${game.code}`, 'La notification ouvre « Rejoindre »');

  // 3. « À traiter » suivis : la cloche pose le point de départ ; hors connexion, un nouveau signalement est annoncé une fois.
  device138(admin.id, 'admin');
  await api('/notifications/summary', admin.token);
  const baseline = Number(localQuery(local.container, `select coalesce(counts->>'reports', '-1') from tracking.push_attention
    where user_id = '${admin.id}';`) || -1);
  assert.ok(baseline >= 0, 'Point de départ posé par la cloche de l’administrateur');
  localSql(local.container, `update tracking.presence set online = false, active_at = null where user_id = '${admin.id}';
    update tracking.push_attention set checked_at = null where user_id = '${admin.id}';`);
  await post('/reports', ana.token, { technical: v3Technical, clientId: randomUUID(), category: 'bug',
    text: 'Le bouton de l’accueil est illisible (recette 138).', target: { kind: 'screen' }, screen: '/espace' }, 201);
  await runJob('notifications');
  assert.ok(announced138(admin.id, 'todo_reports', 'Nouveau signalement à traiter') >= 1,
    'Nouveau signalement annoncé à l’administrateur hors connexion');
  assert.equal(localQuery(local.container, `select counts->>'reports' from tracking.push_attention where user_id = '${admin.id}';`),
    String(baseline + 1), 'Compte relevé gardé');
  const before = queued138(admin.id, 'todo_reports');
  localSql(local.container, `update tracking.push_attention set checked_at = null where user_id = '${admin.id}';`);
  await runJob('notifications');
  assert.ok(queued138(admin.id, 'todo_reports') <= before, 'Annoncé une seule fois');

  localSql(local.container, `delete from tracking.push_subscriptions where endpoint like 'https://fcm.googleapis.com/fcm/send/recette-138-%';
    delete from tracking.push_queue where recipient_id in ('${coach.id}', '${ana.id}', '${ben.id}', '${head.id}', '${lia.id}',
      '${max.id}', '${admin.id}');`);
  console.log('Recette EVO-138 réussie · messages de groupe (membres, sans l’auteur ni le texte), demande d’adhésion au principal, '
    + 'début d’un quiz en direct aux élèves de l’école, nouveau signalement annoncé une fois à l’administrateur hors connexion.');
}

// --- Quiz LinguaKlar du niveau (EVO-140) et parties rapides entre élèves (EVO-141) -------------------------------------
// Trois élèves A1 (parcours ouvert, objectif suivi). Partie rapide : salle lancée (201, rejouée 200), avis dans l'appli à
// l'élève connecté (jamais au lanceur), push au bout de 30 s seul à l'élève hors connexion qui a un appareil (sauf de 21 h
// à 8 h), invitation lue puis salle rejointe, départ après l'attente de remplissage, invitation périmée (« terminée », 409),
// partie jouée jusqu'au bout. Quiz LinguaKlar : droit (403 sans, chef d'office), aperçu, programmation (rejouée), salle
// ouverte 15 minutes avant et annoncée aux élèves du niveau, annulation annoncée, partie sans animateur jusqu'au bout,
// rejeu solitaire et classements séparés, joueur enregistré anonyme. Export. Les heures sont avancées en base.
{
  const raw140 = async (path, token, { method = 'GET', body } = {}) => {
    const response = await fetch(gateway + '/api/v1' + path, {
      method, headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(12_000),
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const learner140 = async (label) => {
    const account = await v4Learner(label);
    await v7Path(account, 'A2');
    localSql(local.container, `insert into tracking.goals (enrollment_id, learner_id, level_code, last_activity_at)
      values (gen_random_uuid(), '${account.id}', 'A1', now());`);
    return account;
  };
  /** Partie sans animateur jouée jusqu'au bout : chaque joueur répond, les révélations et classements sont avancés en base. */
  const play140 = async (gameId, players) => {
    for (let step = 0; step < 150; step++) {
      const view = await api(`/live/games/${gameId}`, players[0].token);
      if (view.status === 'finished') return view;
      if (view.status === 'question') {
        for (const player of players) {
          const answer = await raw140(`/live/games/${gameId}/answers`, player.token, { method: 'POST',
            body: { questionIndex: view.state.index, optionId: view.state.question.options[0].id, clientId: randomUUID() } });
          assert.ok([200, 201, 409].includes(answer.status), `Réponse : ${answer.status} ${answer.body?.message ?? ''}`);
        }
      } else if (view.status === 'lobby') {
        localSql(local.container, `update assessment.live_games set starts_at = now() - interval '1 second' where id = '${gameId}';`);
      } else {
        localSql(local.container, `update assessment.live_games set step_until = now() - interval '1 second'
          where id = '${gameId}' and step_until is not null;`);
      }
    }
    assert.fail(`Partie ${gameId} restée inachevée`);
  };
  const shortName140 = /^\S+ [A-ZÀ-Ý]\.$/;
  const parisHour140 = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23' })
    .format(new Date()));
  const quiet140 = parisHour140 >= 21 || parisHour140 < 8;

  const ana = await learner140('lk-140-ana');
  const ben = await learner140('lk-140-ben');
  const cleo = await learner140('lk-140-cleo');
  localSql(local.container, `insert into tracking.push_subscriptions (user_id, endpoint, p256dh, auth)
    values ('${ben.id}', 'https://fcm.googleapis.com/fcm/send/recette-140-ben-${suffix}', 'B${'A'.repeat(86)}', '${'A'.repeat(22)}'),
      ('${cleo.id}', 'https://fcm.googleapis.com/fcm/send/recette-140-cleo-${suffix}', 'B${'A'.repeat(86)}', '${'A'.repeat(22)}')
    on conflict (endpoint) do nothing;
    update assessment.live_matches set status = 'expired', ended_at = now() where status = 'waiting' and level_code = 'A1';`);
  await put('/presence', cleo.token, { online: true, active: true }, 204);

  // 1. Partie rapide : lancée seule, invitations progressives.
  const launchBody = { clientId: randomUUID() };
  const room = await post('/live/matches', ana.token, launchBody, 201);
  assert.deepEqual([room.status, room.stage, room.present, room.invited, room.maxPlayers, room.questionCount, room.questionSeconds],
    ['waiting', 'online', 1, 'online', 4, 10, 15], 'Salle lancée, élèves connectés invités');
  assert.equal((await post('/live/matches', ana.token, launchBody, 200)).id, room.id, 'Lancement rejoué sans doublon');
  assert.ok(shortName140.test(room.players[0].name) && room.players[0].me, `Nom « Prénom I. » (${room.players[0].name})`);
  await post('/live/matches', teacher.token, { clientId: randomUUID() }, 403);
  await runJob('notifications');
  const matchLink = `/espace/jeux/partie-rapide?invitation=${room.id}`;
  assert.ok((await v3Notices(cleo.token)).some((item) => item.kind === 'game_match_invite' && item.link === matchLink),
    'Avis « Partie rapide » à l’élève connecté du niveau');
  assert.ok(!(await v3Notices(ana.token)).some((item) => item.link === matchLink), 'Jamais au lanceur');
  assert.ok(!(await v3Notices(ben.token)).some((item) => item.link === matchLink), 'Pas d’avis à l’élève hors connexion');
  await post(`/live/matches/${room.id}/ghost`, ana.token, {}, 409);

  // Cléo quitte l'appli : elle a un appareil, mais elle est déjà invitée pour cette salle (jamais deux fois).
  localSql(local.container, `update tracking.presence set online = false, active_at = null where user_id = '${cleo.id}';
    update assessment.live_matches set created_at = now() - interval '40 seconds' where id = '${room.id}';`);
  const alone = await post(`/live/matches/${room.id}/wait`, ana.token, {});
  assert.deepEqual([alone.stage, alone.invited], ['offline', 'offline'], 'Au bout de 30 s seul : invitations sur les appareils');
  await runJob('notifications');
  const pushed140 = (user) => Number(localQuery(local.container, `select
    (select count(*) from tracking.push_queue where recipient_id = '${user}' and kind = 'game_match')
    + (select count(*) from tracking.push_bursts where user_id = '${user}' and 'Partie rapide en attente' = any(titles));`));
  if (quiet140) assert.equal(pushed140(ben.id), 0, 'Heures calmes (21 h à 8 h) : aucune notification de partie rapide');
  else assert.ok(pushed140(ben.id) >= 1, 'Notification de partie rapide à l’élève hors connexion qui a un appareil');
  assert.equal(pushed140(cleo.id), 0, 'Jamais deux fois la même personne pour la même salle');

  // 2. Invitation lue, salle rejointe, départ ; invitation périmée.
  await post(`/live/matches/${room.id}/wait`, ana.token, {});
  const invitation = await api(`/live/matches/${room.id}/invitation`, cleo.token);
  assert.deepEqual([invitation.state, invitation.present, invitation.maxPlayers], ['open', 1, 4], 'Invitation encore ouverte');
  const joined = await post(`/live/matches/${room.id}/join`, cleo.token, {});
  assert.deepEqual([joined.stage, joined.present, Boolean(joined.startsAt)], ['filling', 2, true], 'Deux joueurs : départ annoncé');
  localSql(local.container, `update assessment.live_matches set filled_at = now() - interval '15 seconds' where id = '${room.id}';`);
  const started = await post(`/live/matches/${room.id}/wait`, ana.token, {});
  assert.ok(started.status === 'started' && started.gameId, 'La partie commence seule après l’attente de remplissage');
  const stale = await api(`/live/matches/${room.id}/invitation`, ben.token);
  assert.deepEqual([stale.state, stale.gameId], ['ended', null], 'Invitation périmée : partie terminée, sans partie fantôme');
  const late = await post(`/live/matches/${room.id}/join`, ben.token, {}, 409);
  assert.equal(late.message, 'Cette partie rapide est terminée : lancez-en une autre.');
  const matchView = await api(`/live/games/${started.gameId}`, cleo.token);
  assert.deepEqual([matchView.state.auto, matchView.state.host, matchView.state.kind], [true, 'linguaklar', 'match'],
    'Partie rapide animée par LinguaKlar');
  assert.ok(matchView.questionCount >= 5 && matchView.questionCount <= 10, `Questions du cours : ${matchView.questionCount}`);
  assert.equal((await play140(started.gameId, [ana, cleo])).status, 'finished', 'Partie rapide jouée jusqu’au bout');

  // 3. Quiz LinguaKlar : droit, aperçu, programmation.
  const overview = await api('/live/linguaklar', ana.token);
  assert.deepEqual([overview.levelCode, overview.schedule.days, overview.schedule.time, overview.schedule.opensMinutesBefore,
    overview.schedule.replayDays], ['A1', ['monday', 'wednesday', 'friday'], '19:00', 15, 7], 'Calendrier du niveau de l’élève');
  await api('/live/linguaklar', teacher.token, { status: 403 });
  const plain140 = await createStaff('lk-140-admin', 'admin');
  // Le compte « chef » de la recette ne l'est que le temps d'une section : rang rendu ici, retiré après l'export.
  v7Chief(true);
  assert.equal((await api('/live/linguaklar/admin', plain140.token, { status: 403 })).message,
    'Programmer les quiz LinguaKlar demande le droit « Quiz LinguaKlar ».');
  assert.ok((await api('/live/linguaklar/admin', chief.token)).levels.includes('A1'), 'Chef administrateur : droit d’office');
  await put(`/admin/users/${plain140.id}/rights`, chief.token, { rights: [...adminDefaults, 'quizzes.linguaklar'] });
  assert.ok(Array.isArray((await api('/live/linguaklar/admin', plain140.token)).games), 'Droit « Quiz LinguaKlar » délégué');
  await put(`/admin/users/${plain140.id}/rights`, chief.token, { rights: adminDefaults });
  await api('/live/linguaklar/admin', plain140.token, { status: 403 });
  const preview = await post('/live/linguaklar/admin/preview', chief.token, { levelCode: 'A1', questionCount: 5, questionSeconds: 10 });
  assert.equal(preview.questions.length, 5, 'Questions proposées à partir du cours publié');
  await post('/live/linguaklar/admin/preview', chief.token, { levelCode: 'A1', questionCount: 4 }, 400);
  assert.equal((await post('/live/linguaklar/admin', chief.token, { levelCode: 'A1',
    startsAt: new Date(Date.now() + 60_000).toISOString() }, 400)).message, 'Choisissez un début dans 2 minutes au moins.');
  const quizBody = { levelCode: 'A1', startsAt: new Date(Date.now() + 10 * 60_000).toISOString(), title: `Quiz du soir ${suffix}`,
    questionSeconds: 10, questions: preview.questions, clientId: randomUUID() };
  const quiz = await post('/live/linguaklar/admin', chief.token, quizBody, 201);
  assert.equal((await post('/live/linguaklar/admin', chief.token, quizBody, 200)).id, quiz.id, 'Programmation rejouée');
  const doomed = await post('/live/linguaklar/admin', chief.token, { levelCode: 'A1', questionCount: 5,
    startsAt: new Date(Date.now() + 12 * 60_000).toISOString(), clientId: randomUUID() }, 201);

  // Salle ouverte 15 minutes avant : annoncée aux élèves du niveau ; annulation annoncée aux invités.
  const listed = (await api('/live/linguaklar', ana.token)).games;
  const mine = listed.find((game) => game.id === quiz.id);
  assert.deepEqual([mine?.status, mine?.canJoin, mine?.questionCount, mine?.scheduled], ['open', true, 5, false], 'Salle ouverte');
  await runJob('notifications');
  const quizLink = `/espace/jeux/quiz-linguaklar?partie=${quiz.id}`;
  for (const learner of [ana, ben, cleo]) {
    assert.ok((await v3Notices(learner.token)).some((item) => item.kind === 'game_linguaklar' && item.link === quizLink),
      'Invitation au quiz LinguaKlar du niveau');
  }
  assert.equal((await post(`/live/linguaklar/admin/${doomed.id}/cancel`, chief.token, {})).status, 'cancelled');
  await runJob('notifications');
  assert.ok((await v3Notices(ben.token)).some((item) => item.kind === 'game_linguaklar_cancelled'), 'Annulation annoncée');
  assert.ok((await api('/live/games/current', ana.token)).games.some((game) => game.id === quiz.id && game.host === 'linguaklar'
    && game.code === null), 'Bandeau « Quiz LinguaKlar » de l’élève');

  // Direct : sans animateur jusqu'au bout ; rejeu solitaire après la fin ; classements séparés.
  const live = await post(`/live/linguaklar/${quiz.id}/join`, ana.token, {});
  assert.deepEqual([live.status, live.state.auto, live.state.kind, live.scope.kind], ['lobby', true, 'level', 'level']);
  await post(`/live/linguaklar/${quiz.id}/join`, teacher.token, {}, 403);
  assert.equal((await post(`/live/linguaklar/${quiz.id}/replay`, ben.token, {}, 409)).message, 'Ce quiz se rejoue une fois terminé.');
  assert.equal((await play140(quiz.id, [ana])).status, 'finished', 'Quiz LinguaKlar joué jusqu’au bout');
  assert.equal((await post(`/live/linguaklar/admin/${quiz.id}/cancel`, chief.token, {}, 409)).message,
    'Ce quiz a commencé : il ne s’annule plus.');
  assert.equal((await post(`/live/linguaklar/${quiz.id}/replay`, ana.token, {}, 409)).message,
    'Vous avez joué ce quiz en direct : votre résultat compte au classement du direct.');
  const replay = await post(`/live/linguaklar/${quiz.id}/replay`, ben.token, {}, 201);
  assert.ok(replay.id !== quiz.id && replay.state.replay === true, 'Rejeu : partie à part');
  assert.equal((await play140(replay.id, [ben])).status, 'finished', 'Rejeu joué jusqu’au bout');
  const boards = await api(`/live/linguaklar/${quiz.id}/rankings`, ben.token);
  assert.deepEqual([boards.live.players, boards.replays.players, boards.live.me, boards.replays.me?.rank],
    [1, 1, null, 1], 'Classement du direct et classement des rejeux, jamais mêlés');
  assert.ok(shortName140.test(boards.live.top[0].name), 'Classement en « Prénom I. »');

  // 4. Joueur enregistré : après 2 minutes seul, parcours d'un vrai joueur du niveau, anonyme.
  const solo = await post('/live/matches', ben.token, { clientId: randomUUID() }, 201);
  localSql(local.container, `update assessment.live_matches set created_at = now() - interval '3 minutes' where id = '${solo.id}';`);
  assert.equal((await post(`/live/matches/${solo.id}/wait`, ben.token, {})).stage, 'ghost', 'Proposé après 2 minutes');
  const ghost = await post(`/live/matches/${solo.id}/ghost`, ben.token, {});
  assert.ok(ghost.status === 'started' && ghost.againstRecordedRun && ghost.gameId, 'Partie contre un joueur enregistré');
  assert.equal(localQuery(local.container, `select string_agg(display_name, ',') from assessment.live_players
    where game_id = '${ghost.gameId}' and ghost;`), 'Un joueur du niveau A1', 'Joueur enregistré anonyme');

  // 5. Export : salles de partie rapide (Évaluations), invitations reçues (Suivi).
  const exported140 = async (token) => {
    const download = await fetch(gateway + '/api/v1/me/export', { headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(20_000) });
    assert.equal(download.status, 200);
    return download.json();
  };
  const anaExport = JSON.stringify(await exported140(ana.token));
  assert.ok(anaExport.includes('"liveMatches"') && anaExport.includes('"launched":true'), 'Export : partie rapide lancée');
  const cleoExport = JSON.stringify(await exported140(cleo.token));
  assert.ok(cleoExport.includes('"gameInvitations"') && cleoExport.includes('"channel":"app"'), 'Export : invitation reçue');
  const chiefExport = JSON.stringify(await exported140(chief.token));
  assert.ok(chiefExport.includes(`Quiz du soir ${suffix}`), 'Export : quiz LinguaKlar programmés par le compte');
  v7Chief(false);

  localSql(local.container, `delete from tracking.push_subscriptions where endpoint like 'https://fcm.googleapis.com/fcm/send/recette-140-%';
    delete from tracking.push_queue where recipient_id in ('${ana.id}', '${ben.id}', '${cleo.id}');`);
  console.log('Recette des quiz LinguaKlar et des parties rapides (EVO-140, EVO-141) réussie · salle lancée et rejouée, avis à '
    + `l’élève connecté (jamais au lanceur), ${quiet140 ? 'heures calmes respectées' : 'notification à 30 s hors connexion'}, `
    + 'invitation rejointe, départ seul, invitation périmée, partie jusqu’au bout ; droit, aperçu, programmation, salle ouverte '
    + 'et annoncée, annulation annoncée, direct sans animateur, rejeu et classements séparés, joueur enregistré anonyme, export.');
}

// --- Notifications complètes (EVO-146) ------------------------------------------------------------------------------------
// Une école neuve : demande d'adhésion dans les « À traiter » du principal, puis avis de la demande acceptée à l'élève.
// Publication du fil : avis à chaque autre membre (jamais à l'auteur, jamais le texte), retiré s'il est masqué avant
// d'être lu, et l'auteur prévenu du masquage. Message entre élèves : la notification poussée ouvre la conversation.
// Départ d'un élève : le principal prévenu. L'inventaire de tous les genres est contrôlé par la CI
// (infra/ci/check-notifications.mjs, docs/NOTIFICATIONS.md).
{
  const raw146 = async (path, token, { method = 'GET', body } = {}) => {
    const response = await fetch(gateway + '/api/v1' + path, {
      method, headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(12_000),
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const done146 = async (path, token, body = {}) => {
    const result = await raw146(path, token, { method: 'POST', body });
    assert.ok([200, 201, 204].includes(result.status), `POST ${path} : ${result.status} ${result.body?.message ?? ''}`);
    return result.body;
  };
  /** Réessaie le temps que Suivi rattrape les événements d'Identités (relevé lancé à chaque essai). */
  const eventually146 = async (check) => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await check();
      } catch (error) {
        if (attempt >= 15) throw error;
        await runJob('sync', { allowErrors: true });
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    }
  };
  const notices146 = async (token, kind) => (await api('/notifications?limit=50', token)).items.filter((item) => item.kind === kind);

  const head = await createStaff('notif-146-principal', 'teacher');
  const ana = await v4Learner('notif-146-ana');
  const ben = await v4Learner('notif-146-ben');
  const schoolName = `École des vignettes ${suffix}`;
  const created = await done146('/schools', head.token, { name: schoolName, description: 'École de la recette des notifications.' });
  const schoolId = created.id ?? created.school?.id;
  await runJob('sync');

  // 1. Demande d'adhésion : « À traiter » du principal (lien vers les demandes), avis de la demande acceptée à l'élève.
  await done146(`/schools/${schoolId}/requests`, ana.token, {});
  await eventually146(async () => {
    const todo = (await api('/notifications/summary', head.token)).todo.find((item) => item.kind === 'school_requests');
    assert.deepEqual([todo?.count, todo?.link], [1, '/espace/ecole?onglet=demandes'], 'Demande d’adhésion à traiter');
  });
  await done146(`/schools/${schoolId}/requests/${ana.id}/accept`, head.token, {});
  await done146(`/schools/${schoolId}/requests`, ben.token, {});
  await done146(`/schools/${schoolId}/requests/${ben.id}/accept`, head.token, {});
  await eventually146(async () => {
    const accepted = await notices146(ana.token, 'school_request_accepted');
    assert.equal(accepted[0]?.title, `Votre demande pour rejoindre « ${schoolName} » est acceptée`, 'Demande acceptée annoncée');
    assert.equal(accepted[0]?.link, '/espace/ecole');
    assert.equal((await api('/notifications/summary', head.token)).todo.some((item) => item.kind === 'school_requests'), false,
      'Plus rien à traiter');
  });

  // 2. Fil de l'école : chaque autre membre, sans le texte ; retiré au masquage s'il n'est pas lu ; l'auteur prévenu.
  const secret = `Révision du Perfekt samedi (recette 146 ${suffix})`;
  const wallPost = await post(`/schools/${schoolId}/wall`, ana.token, { text: secret, clientId: randomUUID() }, 201);
  for (const member of [ben, head]) {
    const [notice] = await notices146(member.token, 'school_post');
    assert.equal(notice?.link, '/espace/messages?onglet=ecole', 'Publication annoncée, lien vers le fil');
    assert.ok(!`${notice.title} ${notice.body}`.includes('Perfekt'), 'Jamais le texte de la publication');
  }
  assert.equal((await notices146(ana.token, 'school_post')).length, 0, 'Jamais à l’auteur');
  await done146(`/schools/${schoolId}/wall/${wallPost.id}/hide`, head.token, {});
  assert.equal((await notices146(ben.token, 'school_post')).length, 0, 'Avis non lu retiré avec la publication masquée');
  assert.equal((await notices146(ana.token, 'school_post_hidden'))[0]?.title, 'Votre publication a été masquée',
    'L’auteur prévenu du masquage');

  // 3. Message entre élèves : la notification poussée ouvre la conversation avec l'expéditeur, sans le texte.
  localSql(local.container, `insert into tracking.push_subscriptions (user_id, endpoint, p256dh, auth)
    values ('${ben.id}', 'https://fcm.googleapis.com/fcm/send/recette-146-ben-${suffix}', 'B${'A'.repeat(86)}', '${'A'.repeat(22)}')
    on conflict (endpoint) do nothing;`);
  await eventually146(async () => {
    const sent = await raw146(`/peers/${ben.id}/messages`, ana.token, { method: 'POST',
      body: { text: 'Secret de la recette 146', clientId: `00000000-0000-4146-8000-${suffix}` } });
    assert.ok([200, 201].includes(sent.status), `Message entre élèves : ${sent.status} ${sent.body?.message ?? ''}`);
  });
  const peerPush = localQuery(local.container, `select coalesce(max(link || '|' || body), '') from tracking.push_queue
    where recipient_id = '${ben.id}' and kind = 'peer_message';`);
  if (peerPush) {
    assert.equal(peerPush, `/espace/messages?onglet=personnes&eleve=${ana.id}|Ouvrez la conversation pour le lire et répondre.`,
      'La notification ouvre la conversation, sans le texte');
  }

  // 4. Départ d'un élève : le principal prévenu. Accepté par le principal, l'élève lui est rattaché : « Quitter l'école »
  // est refusé tant qu'il le suit (409, SchoolRules.LEAVE_WITH_TEACHER) ; la fin de l'accompagnement le fait sortir de
  // l'école avec lui (EVO-103, accompaniment_ended), annoncée au principal, qui était aussi son professeur (un seul avis).
  assert.equal((await post(`/schools/${schoolId}/leave`, ben.token, {}, 409)).message?.startsWith('Pour quitter l’école'), true,
    'Quitter l’école en étant suivi par le principal : refusé');
  await put(`/admin/users/${ben.id}/teacher`, admin.token, { teacherId: null });
  await post(`/schools/${schoolId}/leave`, ben.token, {}, 404);
  await eventually146(async () => {
    const left = await notices146(head.token, 'school_learner_left');
    assert.equal(left.length, 1, 'Un seul avis au principal, qui était aussi le professeur');
    assert.match(left[0]?.title ?? '', / a quitté l’école$/, 'Départ annoncé au principal');
  });

  localSql(local.container, `delete from tracking.push_subscriptions where endpoint like 'https://fcm.googleapis.com/fcm/send/recette-146-%';
    delete from tracking.push_queue where recipient_id in ('${head.id}', '${ana.id}', '${ben.id}');`);
  console.log('Recette EVO-146 réussie · demande d’adhésion à traiter puis acceptée, publication du fil annoncée aux autres '
    + 'membres sans son texte et retirée au masquage, auteur prévenu, message entre élèves ouvrant la conversation, départ '
    + 'annoncé au principal.');
}

// --- Banques de quiz LinguaKlar versionnées par niveau (EVO-156) -------------------------------------------------------
// Droit « Quiz LinguaKlar » (403 sans, élève compris). Import par l'administration de la banque A1 du dépôt : essai à blanc
// (rien n'est écrit), publication, réimport identique (rien ne change). Éditeur : brouillon copié de la version publiée,
// un seul brouillon par niveau, révision (409 si périmée), version publiée figée, publication (l'ancienne est retirée).
// Import par clé de contenu, sans compte : sans clé ou clé fausse refusé, brouillon enregistré puis inchangé, brouillon de
// l'éditeur protégé, clé jamais renvoyée. Retour à une version retirée (nouvelle version publiée, historique gardé). Aperçu
// d'un quiz A1 tiré de la banque publiée (gardée une minute par Évaluations). Titre propre à chaque passage de la recette.
{
  const keyFile156 = join(tmpdir(), 'linguacap-recette-content-key');
  assert.ok(existsSync(keyFile156), 'Clé de contenu de la recette absente : relancez infra/pilot/run-local.mjs.');
  const contentKey156 = readFileSync(keyFile156, 'utf8').trim();
  const source156 = JSON.parse(readFileSync(new URL('../../content/de-quiz/a1.json', import.meta.url), 'utf8'));
  const bank156 = { ...source156, title: `Quiz LinguaKlar · A1 · recette ${suffix}` };
  const keyed156 = (body, key, status = 200) => json(gateway + '/api/v1/catalogue/quiz-banks/import', {
    method: 'POST', status, headers: key === undefined ? {} : { Authorization: `ContentKey ${key}` }, body });
  const level156 = async (token) => (await api('/catalogue/quiz-banks', token)).levels.find((level) => level.levelId === 'a1');
  const admin156 = await createStaff('lk-156-admin', 'admin');
  const learner156 = await createAccount('lk-156-eleve', 'learner', null);
  v7Chief(true);
  assert.equal((await api('/catalogue/quiz-banks', admin156.token, { status: 403 })).message,
    'Les banques de quiz LinguaKlar demandent le droit « Quiz LinguaKlar ».');
  await post('/catalogue/quiz-banks/import', admin156.token, { bank: bank156, dryRun: true }, 403);
  await api('/catalogue/quiz-banks', learner156.token, { status: 403 });
  await put(`/admin/users/${admin156.id}/rights`, chief.token, { rights: [...adminDefaults, 'quizzes.linguaklar'] });
  const overview156 = await api('/catalogue/quiz-banks', admin156.token);
  assert.ok(overview156.themes.some((theme) => theme.id === 'conjugaison') && overview156.minQuestions === 30, 'Règles des banques');
  // Brouillon laissé par un passage interrompu de la recette : abandonné avant de commencer.
  const pending156 = await level156(admin156.token);
  assert.ok(pending156, 'Niveau A1 du catalogue');
  if (pending156.draft) await api(`/catalogue/quiz-banks/${pending156.draft.id}`, admin156.token, { method: 'DELETE', status: 204 });
  const before156 = pending156.published?.number ?? 0;

  // Import par l'administration (outil d'import ou fichier choisi dans l'éditeur).
  const dry156 = await post('/catalogue/quiz-banks/import', admin156.token, { bank: bank156, dryRun: true, publish: true });
  assert.deepEqual([dry156.outcome, dry156.dryRun, dry156.checks.publishable], ['would_publish', true, true], 'Essai à blanc');
  assert.equal((await level156(admin156.token)).published?.number ?? 0, before156, 'Essai à blanc : rien n’est écrit');
  const first156 = await post('/catalogue/quiz-banks/import', admin156.token, { bank: bank156, publish: true });
  assert.deepEqual([first156.outcome, first156.bank.status, first156.bank.source, first156.bank.questionCount],
    ['published', 'published', 'import', bank156.questions.length], 'Banque importée et publiée');
  const v1 = first156.bank;
  assert.ok(v1.number > before156, 'Nouvelle version numérotée après les précédentes');
  const again156 = await post('/catalogue/quiz-banks/import', admin156.token, { bank: bank156, publish: true });
  assert.deepEqual([again156.outcome, again156.message], ['unchanged', `Banque A1 identique à la version publiée ${v1.number} : rien à faire.`]);
  const invalid156 = await post('/catalogue/quiz-banks/import', admin156.token,
    { bank: { ...bank156, questions: bank156.questions.slice(0, 10) }, publish: true }, 409);
  assert.match(invalid156.message, /^La banque n’est pas prête : Une banque publiée compte 30 questions au moins/,
    'Banque trop courte : non publiée');
  assert.equal((await level156(admin156.token)).draft, null, 'Publication refusée : rien n’est écrit');

  // Éditeur : brouillon, révision, version figée, publication.
  const draft156 = await post('/catalogue/quiz-banks', admin156.token, { levelId: 'a1' }, 201);
  assert.deepEqual([draft156.bank.status, draft156.bank.questions.length, draft156.bank.revision],
    ['draft', bank156.questions.length, 1], 'Brouillon copié de la version publiée');
  assert.equal((await post('/catalogue/quiz-banks', admin156.token, { levelId: 'a1' }, 409)).message,
    'Un brouillon existe déjà pour ce niveau : reprenez-le.');
  const added156 = { id: `recette-${suffix}`, kind: 'true_false', theme: 'genre', difficulty: 1,
    prompt: `Recette ${suffix} : « Tisch » est un nom masculin (der Tisch).`, answer: true,
    explanation: 'On dit der Tisch, au pluriel die Tische.' };
  const content156 = (bank, extra = {}) => ({ title: bank.title, description: bank.description, courseShare: bank.courseShare,
    note: bank.note, questions: bank.questions, ...extra });
  const saved156 = await put(`/catalogue/quiz-banks/${draft156.bank.id}`, admin156.token, content156(draft156.bank, {
    title: `${bank156.title} · éditée`, courseShare: 30, note: 'Recette : une question ajoutée.',
    questions: [...draft156.bank.questions, added156], revision: 1 }));
  assert.deepEqual([saved156.bank.revision, saved156.bank.savedVia, saved156.changes.added, saved156.changes.against],
    [2, 'editor', 1, v1.number], 'Brouillon enregistré, écart avec la version publiée');
  assert.equal((await put(`/catalogue/quiz-banks/${draft156.bank.id}`, admin156.token,
    content156(saved156.bank, { revision: 1 }), 409)).message,
    'Ce brouillon a été modifié entre-temps (autre onglet ou import) : rechargez-le avant d’enregistrer.');
  assert.equal((await put(`/catalogue/quiz-banks/${v1.id}`, admin156.token, content156(saved156.bank), 409)).message,
    'Cette version de la banque de quiz est publiée : créez un nouveau brouillon pour la modifier.');
  const v2 = (await post(`/catalogue/quiz-banks/${draft156.bank.id}/publish`, admin156.token, {})).bank;
  assert.deepEqual([v2.status, v2.courseShare, v2.questions.length], ['published', 30, bank156.questions.length + 1]);
  assert.equal((await api(`/catalogue/quiz-banks/${v1.id}`, admin156.token)).bank.status, 'retired', 'Ancienne version retirée');

  // Import par clé de contenu (sans compte) : jamais renvoyée, jamais acceptée fausse.
  await keyed156({ bank: bank156, dryRun: true }, undefined, 401);
  assert.equal((await keyed156({ bank: bank156, dryRun: true }, `faux-${contentKey156}`, 401)).message, 'Clé de contenu refusée.');
  await keyed156({ bank: bank156, dryRun: true }, 'clé illisible', 401);
  const keyedDry156 = await keyed156({ bank: bank156, dryRun: true }, contentKey156);
  assert.deepEqual([keyedDry156.outcome, keyedDry156.changes.removed, keyedDry156.publishedNumber], ['would_save', 1, v2.number]);
  const keyedSaved156 = await keyed156({ bank: bank156 }, contentKey156);
  assert.deepEqual([keyedSaved156.outcome, keyedSaved156.bank.status, keyedSaved156.bank.source],
    ['draft_saved', 'draft', 'content_key'], 'Brouillon enregistré par clé de contenu');
  assert.ok(!JSON.stringify(keyedSaved156).includes(contentKey156), 'Clé de contenu jamais renvoyée');
  assert.equal((await keyed156({ bank: bank156 }, contentKey156)).outcome, 'draft_unchanged', 'Réimport par clé : rien ne change');
  const keyedDraft156 = (await api(`/catalogue/quiz-banks/${keyedSaved156.bank.id}`, admin156.token)).bank;
  await put(`/catalogue/quiz-banks/${keyedDraft156.id}`, admin156.token,
    content156(keyedDraft156, { note: 'Reprise dans l’éditeur.', revision: keyedDraft156.revision }));
  assert.match((await keyed156({ bank: { ...bank156, title: `${bank156.title} · clé` } }, contentKey156, 409)).message,
    /^Un brouillon modifié dans l’éditeur existe pour ce niveau/, 'Brouillon de l’éditeur protégé');
  await api(`/catalogue/quiz-banks/${keyedDraft156.id}`, admin156.token, { method: 'DELETE', status: 204 });
  await api(`/catalogue/quiz-banks/${v2.id}`, admin156.token, { method: 'DELETE', status: 409 });

  // Retour à la version importée : copie exacte publiée sous un nouveau numéro.
  assert.equal((await post(`/catalogue/quiz-banks/${v2.id}/restore`, admin156.token, {}, 409)).message,
    'Cette version est déjà celle que jouent les quiz.');
  const v3 = (await post(`/catalogue/quiz-banks/${v1.id}/restore`, admin156.token, {})).bank;
  const v1Hash = (await api(`/catalogue/quiz-banks/${v1.id}`, admin156.token)).bank.contentHash;
  assert.deepEqual([v3.status, v3.restoredFrom, v3.number > v2.number, v3.contentHash, v3.questions.length],
    ['published', v1.number, true, v1Hash, bank156.questions.length], 'Retour à une version : copie exacte');
  const history156 = (await level156(admin156.token)).versions.map((version) => [version.number, version.status]);
  assert.ok([[v1.number, 'retired'], [v2.number, 'retired'], [v3.number, 'published']]
    .every(([number, status]) => history156.some((item) => item[0] === number && item[1] === status)), 'Historique gardé');

  // Les quiz LinguaKlar A1 tirent la banque publiée (gardée une minute par Évaluations).
  let fromBank156 = 0;
  for (let attempt = 0; attempt < 40 && !fromBank156; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 2_000));
    const drawn = await post('/live/linguaklar/admin/preview', admin156.token, { levelCode: 'A1', questionCount: 10, questionSeconds: 20 });
    assert.ok(drawn.questions.length >= 5, 'Aperçu proposé');
    fromBank156 = drawn.questions.filter((question) => question.sourceRef?.startsWith('bank:A1/')).length;
  }
  assert.ok(fromBank156 >= 5, `Aperçu tiré de la banque publiée (${fromBank156} questions de la banque)`);
  await put(`/admin/users/${admin156.id}/rights`, chief.token, { rights: adminDefaults });
  await api('/catalogue/quiz-banks', admin156.token, { status: 403 });
  v7Chief(false);
  console.log(`Recette des banques de quiz LinguaKlar (EVO-156) réussie · droit, essai à blanc, versions ${v1.number} `
    + `(import), ${v2.number} (éditeur) et ${v3.number} (retour à la ${v1.number}), réimport sans effet, révision et version `
    + `figée, clé de contenu (refus, brouillon, éditeur protégé), aperçu avec ${fromBank156} questions de la banque sur 10.`);
}

// --- L'équipe LinguaKlar écrit à tout compte (EVO-144), conversations en onglets (EVO-145) ----------------------------
// Professeur de la recette (compte qui n'est pas élève) : l'équipe lui écrit dans « L'équipe LinguaKlar », le fil
// apparaît chez lui avec son non-lu, il y répond (rôle « account »), et l'envoi part sur son appareil sans le texte.
// Droit « Écrire aux utilisateurs » (messages.team) : chef administrateur d'office (rang posé en base le temps du bloc),
// administrateur sans lui en lecture seule (403 au message clair, aucun non-lu), délégué par le chef puis retiré. Un
// administrateur n'a pas de fil de l'équipe ; ni lui ni personne d'autre n'écrit dans celui d'un autre administrateur.
// Le professeur n'écrit que là (autres canaux : 404). Export : ses messages avec l'équipe.
{
  const coach144 = await createStaff('lk-144-prof', 'teacher');
  const plain144 = await createStaff('lk-144-admin', 'admin');
  const team144 = `/messages/threads/${coach144.id}/team`;
  const write144 = (token, text, status = 201) => post(team144, token, { text, clientId: randomUUID() }, status);
  const teamOf144 = async (token) => (await api('/messages/threads', token)).threads
    .find((item) => item.learnerId === coach144.id && item.channel === 'team');
  localSql(local.container, `insert into tracking.push_subscriptions (user_id, endpoint, p256dh, auth)
    values ('${coach144.id}', 'https://fcm.googleapis.com/fcm/send/recette-144-prof-${suffix}', 'B${'A'.repeat(86)}', '${'A'.repeat(22)}')
    on conflict (endpoint) do nothing;`);
  v7Chief(true);

  // 1. Sans le droit : lecture seule, refus clair ; pas encore de fil chez le professeur.
  const readOnly144 = 'Vous lisez cette conversation sans y écrire : il faut le droit « Écrire aux utilisateurs ».';
  assert.equal((await write144(plain144.token, 'Bonjour de l’équipe.', 403)).message, readOnly144);
  assert.equal(await teamOf144(coach144.token), undefined, 'Le fil de l’équipe apparaît à son premier message');

  // 2. Le chef écrit : fil listé chez le professeur (non-lu, « L'équipe LinguaKlar »), envoi sur l'appareil sans le texte.
  const hello144 = await write144(chief.token, `Bonjour, les examens blancs B1 sont en ligne (${suffix}).`);
  assert.equal(hello144.authorRole, 'admin');
  const listed144 = await teamOf144(coach144.token);
  assert.deepEqual([listed144?.title, listed144?.unread, listed144?.canWrite], ['L’équipe LinguaKlar', 1, true],
    'Fil de l’équipe chez le professeur');
  assert.ok(((await bell(coach144.token)).todo.find((item) => item.kind === 'messages')?.count ?? 0) >= 1, 'Non-lu dans la cloche');
  assert.ok(Number(localQuery(local.container, `select
    (select count(*) from tracking.push_queue where recipient_id = '${coach144.id}' and message_id = '${hello144.id}')
    + (select count(*) from tracking.push_bursts where user_id = '${coach144.id}'
       and 'Nouveau message de l’équipe LinguaKlar' = any(titles));`)) >= 1, 'Envoi sur l’appareil du professeur');
  assert.equal(localQuery(local.container, `select count(*) from tracking.push_queue
    where recipient_id = '${coach144.id}' and (title like '%${suffix}%' or body like '%${suffix}%');`), '0', 'Jamais le texte');
  const read144 = await api(team144, coach144.token);
  assert.match(read144.messages.find((item) => item.id === hello144.id)?.authorName ?? '', /quipe LinguaKlar/,
    'Le professeur lit « L’équipe LinguaKlar », jamais le nom de l’administrateur');
  await post(`${team144}/read`, coach144.token, { upTo: hello144.id });
  assert.equal((await teamOf144(coach144.token))?.unread, 0, 'Lu');

  // 3. Réponse du professeur (rôle « account ») ; il n'a que ce fil.
  const answer144 = await write144(coach144.token, 'Merci, je préviens mes élèves.');
  assert.equal(answer144.authorRole, 'account');
  await api(`/messages/threads/${coach144.id}/teacher`, coach144.token, { status: 404 });
  const seen144 = (await api(`/messages/threads?learnerId=${coach144.id}`, chief.token)).threads;
  assert.ok(seen144.some((item) => item.channel === 'team' && item.unread >= 1 && item.canWrite), 'Le chef lit la réponse');

  // 4. Administrateur sans le droit : il lit, sans non-lu ni écriture ; délégué par le chef, il écrit ; retiré, 403.
  const plainView144 = await teamOf144(plain144.token);
  assert.deepEqual([plainView144?.unread, plainView144?.canWrite, plainView144?.readOnlyReason], [0, false, readOnly144]);
  await put(`/admin/users/${plain144.id}/rights`, chief.token, { rights: [...adminDefaults, 'messages.team'] });
  assert.equal((await write144(plain144.token, 'Bonne soirée, Marie.')).authorRole, 'admin', 'Droit délégué : il écrit');
  await put(`/admin/users/${plain144.id}/rights`, chief.token, { rights: adminDefaults });
  await write144(plain144.token, 'Droit retiré.', 403);

  // 5. Un administrateur n'a pas de fil de l'équipe ; personne n'écrit dans celui d'un administrateur.
  await api(`/messages/threads/${plain144.id}/team`, plain144.token, { status: 404 });
  await post(`/messages/threads/${plain144.id}/team`, chief.token, { text: 'Entre collègues.', clientId: randomUUID() }, 404);
  v7Chief(false);

  // 6. Export du professeur : ses messages avec l'équipe.
  const download144 = await fetch(gateway + '/api/v1/me/export', { headers: { Authorization: `Bearer ${coach144.token}` },
    signal: AbortSignal.timeout(20_000) });
  assert.equal(download144.status, 200);
  const export144 = JSON.stringify(await download144.json());
  assert.ok(export144.includes('Merci, je préviens mes élèves.') && export144.includes(suffix), 'Export : le fil de l’équipe');

  localSql(local.container, `delete from tracking.push_subscriptions where endpoint like 'https://fcm.googleapis.com/fcm/send/recette-144-%';
    delete from tracking.push_queue where recipient_id = '${coach144.id}';`);
  console.log('Recette de « L’équipe LinguaKlar » (EVO-144, EVO-145) réussie · fil de l’équipe d’un professeur ouvert au premier '
    + 'message, non-lu, envoi sans le texte, auteur « L’équipe LinguaKlar », lecture, réponse du compte, autres canaux absents ; '
    + 'droit « Écrire aux utilisateurs » : lecture seule et 403 sans lui, délégué puis retiré ; aucun fil pour un '
    + 'administrateur ; export.');
}

// --- Profil d'un camarade (EVO-151) ----------------------------------------------------------------------------------
// Professeur seul, deux élèves de sa classe personnelle et un élève tiers. Profil lu par un camarade (« Prénom I. »,
// classe commune, niveau visé, rang de la semaine dans la classe), son propre profil (sans défi ni bilan), refus au tiers
// (404), au professeur (403) et pour un compte inconnu (404). Défi en différé compté dans le bilan des deux côtés (lancé,
// reçu, en cours). Élève retiré du classement : ni niveau, ni points, ni rang, ni série, ni scores ; le bilan reste.
{
  const coach151 = await createStaff('camarades-prof', 'teacher');
  const mia = await v4Learner('lk-151-mia', coach151.id);
  const noa = await v4Learner('lk-151-noa', coach151.id);
  const outsider151 = await v4Learner('lk-151-tiers');
  // Parcours actifs visant A2 (le niveau visé du profil est celui du parcours en cours, lu chez Apprentissage) : posés en
  // base comme dans la recette des classes ; un parcours créé par l'élève attend ses disponibilités et sa validation.
  for (const learner of [mia, noa]) {
    localSql(local.container, `with path as (insert into learning.paths (learner_id, status, start_level, target_level, start_date,
        target_date, initial_target_date, created_by)
      values ('${learner.id}', 'active', 'A1', 'A2', current_date, current_date + 300, current_date + 300, '${learner.id}') returning id)
      insert into learning.path_steps (path_id, rank, level_code, track_version_id, track_version_number)
      select id, 1, 'A2', gen_random_uuid(), 1 from path;`);
  }
  const class151 = await post('/classes', coach151.token, { mode: 'target', levelCode: 'A2', learnerIds: [mia.id, noa.id],
    clientId: randomUUID(), name: `Camarades ${suffix}` }, 201);

  const seen151 = await api(`/classmates/${noa.id}`, mia.token);
  assert.ok(/^\S+ [A-ZÀ-Ý]\.$/.test(seen151.name), `Camarade en « Prénom I. » (${seen151.name})`);
  assert.deepEqual([seen151.learnerId, seen151.me, seen151.hidden, seen151.canChallenge, seen151.school],
    [noa.id, false, false, true, null], 'Profil d’un camarade de classe');
  assert.deepEqual(seen151.classes.map((item) => item.id), [class151.id], 'Classe commune');
  assert.equal(seen151.level?.targetLevel, 'A2', 'Niveau visé du camarade');
  assert.ok(seen151.week && Number.isInteger(seen151.week.points), 'Points de la semaine');
  assert.ok(seen151.ranks.some((rank) => rank.scope === 'class' && rank.id === class151.id && rank.rank >= 1 && rank.total === 2),
    `Rang de la semaine dans la classe (${JSON.stringify(seen151.ranks)})`);
  assert.ok(seen151.streak && Number.isInteger(seen151.streak.current), 'Série de jours');
  assert.deepEqual([seen151.challenges.total, seen151.challenges.recent.length], [0, 0], 'Aucun défi encore');
  for (const key of ['answers', 'messages', 'results', 'exams']) assert.ok(!(key in seen151), `Jamais de ${key} sur le profil`);

  const self151 = await api(`/classmates/${mia.id}`, mia.token);
  assert.deepEqual([self151.me, self151.canChallenge, self151.canMessage, self151.challenges], [true, false, false, null],
    'Son propre profil : ni défi, ni message, ni bilan');
  await v4Hidden(`/classmates/${noa.id}`, outsider151.token, { statuses: [404] });
  await v4Hidden(`/classmates/${noa.id}`, coach151.token, { statuses: [403] });
  await v4Hidden(`/classmates/${randomUUID()}`, mia.token, { statuses: [404] });

  // Défi en différé lancé depuis le profil : dans le bilan des deux élèves, chacun de son côté.
  await post('/learning/challenges', mia.token, { game: 'articles', targetScore: 40, to: { kind: 'learner', id: noa.id },
    dueInDays: 3, clientId: randomUUID() }, 201);
  const sent151 = (await api(`/classmates/${noa.id}`, mia.token)).challenges;
  assert.deepEqual([sent151.total, sent151.open, sent151.recent[0]?.direction, sent151.recent[0]?.outcome, sent151.recent[0]?.myScore],
    [1, 1, 'sent', 'pending', 40], 'Défi lancé, en cours');
  const received151 = (await api(`/classmates/${mia.id}`, noa.token)).challenges;
  assert.deepEqual([received151.total, received151.recent[0]?.direction, received151.recent[0]?.theirScore], [1, 'received', 40],
    'Défi reçu, objectif du camarade');

  // Retiré du classement : identité, liens et bilan seulement.
  await put('/me/ranking', noa.token, { hidden: true });
  const hidden151 = await api(`/classmates/${noa.id}`, mia.token);
  assert.deepEqual([hidden151.hidden, hidden151.level, hidden151.week, hidden151.ranks, hidden151.streak, hidden151.games,
    hidden151.challenges.total], [true, null, null, [], null, [], 1], 'Élève retiré : ni niveau, ni points, ni rang, ni scores');
  const hiddenSelf151 = await api(`/classmates/${noa.id}`, noa.token);
  assert.ok(hiddenSelf151.me && hiddenSelf151.hidden && hiddenSelf151.level, 'Retiré : il voit toujours ses propres chiffres');
  await put('/me/ranking', noa.token, { hidden: false });
  console.log('✓ Profil d’un camarade (EVO-151) : camarades de classe, refus, défis, retrait du classement');
}

// --- Défis en direct (EVO-151, EVO-154), longueur des quiz (EVO-155), parties en direct des jeux (EVO-154) ------------
// Professeur seul, deux élèves de sa classe et un élève tiers. Quiz : longueur refusée hors 5, 10, 20 ; défi en direct
// court au camarade (avis « game_duel_invite », jamais au tiers : 404), refusé (avis « game_duel_declined » au lanceur,
// lien du défi en différé) ; quiz en solo long. Jeux d'Apprentissage : mot mystère refusé ; partie rapide de Relier les
// mots lancée (rejouée sans doublon, 403 au professeur), avis aux élèves connectés du niveau avec `&jeu=`, rejointe,
// lancée après l'attente, course lue (sans corrigé, noms « Prénom I. »), avancement, départ d'un joueur sans arrêter
// l'autre, manche finie par la route habituelle (score du serveur), course close ; révisions des seules cartes dues du
// joueur dont le mot est tiré ; défi en direct sur Contre-la-montre resté sans réponse (avis « game_duel_missed », lien
// `&jeu=speed`). Export. Les heures sont avancées en base.
{
  const coach154 = await createStaff('direct-prof', 'teacher');
  const lia = await v4Learner('lk-154-lia', coach154.id);
  const tom = await v4Learner('lk-154-tom', coach154.id);
  const outsider154 = await v4Learner('lk-154-tiers');
  for (const account of [lia, tom, outsider154]) await v7Path(account, 'A2');
  await post('/classes', coach154.token, { mode: 'target', levelCode: 'A2', learnerIds: [lia.id, tom.id], clientId: randomUUID(),
    name: `Direct ${suffix}` }, 201);
  const shortName154 = /^\S+ [A-ZÀ-Ý]\.$/;
  localSql(local.container, `update learning.live_matches set status = 'expired', ended_at = now() where status = 'waiting';
    update assessment.live_matches set status = 'expired', ended_at = now() where status = 'waiting';`);

  // 1. Quiz : longueur, défi en direct refusé, quiz en solo.
  assert.equal((await post('/live/matches', lia.token, { clientId: randomUUID(), questionCount: 7 }, 400)).message,
    'Longueur du quiz : 5, 10 ou 20 questions.');
  await post('/live/matches', lia.token, { clientId: randomUUID(), opponentId: outsider154.id }, 404);
  const quizDuel = await post('/live/matches', lia.token, { clientId: randomUUID(), opponentId: tom.id, questionCount: 5 }, 201);
  assert.deepEqual([quizDuel.kind, quizDuel.status, quizDuel.questionCount, quizDuel.opponent?.id, quizDuel.opponent?.role],
    ['duel', 'waiting', 5, tom.id, 'invitee'], 'Défi en direct court, en attente du camarade');
  assert.ok(shortName154.test(quizDuel.opponent.name) && quizDuel.acceptBy, `Camarade en « Prénom I. », 2 minutes (${quizDuel.opponent.name})`);
  await runJob('notifications');
  const duelNotice154 = (await v3Notices(tom.token)).find((item) => item.kind === 'game_duel_invite'
    && item.link === `/espace/jeux/partie-rapide?invitation=${quizDuel.id}`);
  assert.ok(duelNotice154 && /vous défie en direct$/.test(duelNotice154.title) && duelNotice154.body.startsWith('Quiz de 5 questions'),
    'Avis du défi en direct au camarade, longueur comprise');
  const asked154 = await api(`/live/matches/${quizDuel.id}/invitation`, tom.token);
  assert.deepEqual([asked154.kind, asked154.state, asked154.questionCount], ['duel', 'open', 5], 'Invitation du défi lue');
  await api(`/live/matches/${quizDuel.id}/invitation`, outsider154.token, { status: 404 });
  assert.equal((await post(`/live/matches/${quizDuel.id}/decline`, tom.token, {})).status, 'declined', 'Défi refusé');
  await runJob('notifications');
  assert.ok((await v3Notices(lia.token)).some((item) => item.kind === 'game_duel_declined'
    && item.link === `/espace/camarades/${tom.id}?defi=differe`), 'Refus annoncé au lanceur, avec le défi en différé');
  const soloQuiz = await post('/live/matches/solo', lia.token, { clientId: randomUUID(), questionCount: 20 }, 201);
  assert.deepEqual([soloQuiz.kind, soloQuiz.status, soloQuiz.questionCount, Boolean(soloQuiz.gameId)], ['solo', 'started', 20, true],
    'Quiz en solo, long, commencé');

  // 2. Jeux d'Apprentissage : partie rapide de Relier les mots.
  assert.equal((await post('/learning/live/matches', lia.token, { clientId: randomUUID(), game: 'mystery' }, 400)).message,
    'Le mot mystère du jour ne se joue pas en direct : c’est le même mot pour toute l’école, une partie par jour.');
  await post('/learning/live/matches', coach154.token, { clientId: randomUUID(), game: 'match' }, 403);
  const raceBody = { clientId: randomUUID(), game: 'match' };
  const room154 = await post('/learning/live/matches', lia.token, raceBody, 201);
  assert.deepEqual([room154.game, room154.kind, room154.status, room154.questionSeconds, room154.raceSeconds, room154.gameId],
    ['match', 'quick', 'waiting', 0, 300, null], 'Partie rapide de Relier les mots lancée');
  assert.ok(room154.questionCount >= 5 && room154.questionCount <= 10, `Mots tirés du niveau : ${room154.questionCount}`);
  assert.equal((await post('/learning/live/matches', lia.token, raceBody, 200)).id, room154.id, 'Lancement rejoué sans doublon');
  const level154 = room154.levelCode;
  localSql(local.container, `insert into tracking.goals (enrollment_id, learner_id, level_code, last_activity_at)
    values (gen_random_uuid(), '${tom.id}', '${level154}', now());`);
  await put('/presence', tom.token, { online: true, active: true }, 204);
  await runJob('notifications');
  const raceLink154 = `/espace/jeux/partie-rapide?invitation=${room154.id}&jeu=match`;
  const invite154 = (await v3Notices(tom.token)).find((item) => item.kind === 'game_match_invite' && item.link === raceLink154);
  assert.ok(invite154?.body.includes('(Relier les mots)'), 'Avis « Partie rapide » du jeu à l’élève connecté du niveau');
  assert.ok(!(await v3Notices(lia.token)).some((item) => item.link === raceLink154), 'Jamais au lanceur');
  const opened154 = await api(`/learning/live/matches/${room154.id}/invitation`, tom.token);
  assert.deepEqual([opened154.state, opened154.game, opened154.questionSeconds], ['open', 'match', 0], 'Invitation de la partie lue');
  const joined154 = await post(`/learning/live/matches/${room154.id}/join`, tom.token, {});
  assert.deepEqual([joined154.stage, joined154.present], ['filling', 2], 'Deux joueurs : départ annoncé');
  localSql(local.container, `update learning.live_matches set filled_at = now() - interval '15 seconds' where id = '${room154.id}';`);
  const started154 = await post(`/learning/live/matches/${room154.id}/wait`, lia.token, {});
  assert.equal(started154.status, 'started', 'La course part seule après l’attente de remplissage');

  // Course : même tirage pour les deux, sans corrigé ; départ avancé en base (compte à rebours de 5 s passé).
  const race154 = await api(`/learning/live/matches/${room154.id}/race`, lia.token);
  const tomRace154 = await api(`/learning/live/matches/${room154.id}/race`, tom.token);
  assert.deepEqual(race154.round.items.map((item) => item.id), tomRace154.round.items.map((item) => item.id), 'Même tirage pour tous');
  assert.notEqual(race154.round.id, tomRace154.round.id, 'Une manche par joueur');
  assert.ok(race154.round.items.every((item) => !('answer' in item) && !('source' in item)), 'Course sans corrigé ni source');
  assert.deepEqual(race154.runners.map((runner) => runner.state), ['playing', 'playing'], 'Deux coureurs');
  assert.ok(race154.runners.every((runner) => shortName154.test(runner.name) && runner.id !== lia.id && runner.id !== tom.id),
    'Coureurs en « Prénom I. », jamais l’identifiant du compte');
  localSql(local.container, `update learning.live_matches set starts_at = starts_at - interval '60 seconds' where id = '${room154.id}';
    update learning.game_rounds set started_at = started_at - interval '60 seconds' where match_id = '${room154.id}';`);

  // Révisions : cartes de Lia créées à la lecture de son jeu ; celles dont le mot est tiré passent « à revoir » et dues.
  await api('/learning/cards?context=deck&limit=50', lia.token);
  localSql(local.container, `update learning.review_cards c set state = 'review', due_at = now() - interval '1 day', interval_days = 3,
      reps = 2, last_reviewed_at = now() - interval '4 days'
    from learning.live_matches m, jsonb_each_text(m.sources) s
    where m.id = '${room154.id}' and c.learner_id = '${lia.id}' and c.facet = 'meaning' and c.state = 'new'
      and c.source_kind || '|' || c.source_ref = s.value;`);
  const expected154 = Number(localQuery(local.container, `select count(distinct c.source_kind || '|' || c.source_ref)
    from learning.review_cards c, learning.live_matches m, jsonb_each_text(m.sources) s
    where m.id = '${room154.id}' and c.learner_id = '${lia.id}' and c.facet in ('meaning', 'recall') and c.state = 'review'
      and c.due_at <= now() and c.source_kind || '|' || c.source_ref = s.value;`));
  const logs154 = () => Number(localQuery(local.container, `select count(*) from learning.review_logs where learner_id = '${lia.id}';`));
  const before154 = logs154();

  const answers154 = race154.round.items.map((item, index) => ({ itemId: item.id, answer: item.id, atMs: 2000 * (index + 1) }));
  const moving154 = await post(`/learning/live/matches/${room154.id}/progress`, lia.token, { answers: answers154.slice(0, 3) });
  assert.equal(moving154.runners.find((runner) => runner.me)?.answered, 3, 'Avancement envoyé au fil du jeu');
  await post(`/learning/live/matches/${room154.id}/progress`, lia.token, { answers: 'trois' }, 400);
  await post(`/learning/live/matches/${room154.id}/leave`, tom.token, {});
  const without154 = await api(`/learning/live/matches/${room154.id}/race`, lia.token);
  assert.deepEqual([without154.over, without154.runners.find((runner) => !runner.me)?.state], [false, 'left'],
    'Un joueur parti n’arrête pas la course');
  const done154 = await post(`/learning/games/rounds/${race154.round.id}/finish`, lia.token,
    { answers: answers154, durationMs: 2000 * answers154.length + 1000, clientId: randomUUID() });
  assert.deepEqual([done154.correct, done154.total], [answers154.length, answers154.length], 'Score recalculé par le serveur');
  assert.ok(done154.score > 0 && !done154.flags.includes('too_fast'), `Manche comptée : ${done154.score}`);
  const over154 = await api(`/learning/live/matches/${room154.id}/race`, lia.token);
  assert.deepEqual([over154.status, over154.over, over154.runners[0].me, over154.runners[0].state], ['over', true, true, 'finished'],
    'Course close, classement final');
  assert.equal(logs154() - before154, expected154, `Révisions : les cartes dues tirées seulement (${expected154})`);

  // 3. Défi en direct sur Contre-la-montre, resté sans réponse 2 minutes.
  const speedDuel = await post('/learning/live/matches', lia.token, { clientId: randomUUID(), game: 'speed', opponentId: tom.id }, 201);
  assert.deepEqual([speedDuel.kind, speedDuel.game, speedDuel.raceSeconds], ['duel', 'speed', 60], 'Défi en direct d’un autre jeu');
  await runJob('notifications');
  const speedNotice = (await v3Notices(tom.token)).find((item) => item.kind === 'game_duel_invite'
    && item.link === `/espace/jeux/partie-rapide?invitation=${speedDuel.id}&jeu=speed`);
  assert.ok(speedNotice?.body.startsWith('Contre-la-montre (niveau '), 'Avis du défi : le jeu nommé');
  localSql(local.container, `update learning.live_matches set created_at = now() - interval '3 minutes' where id = '${speedDuel.id}';`);
  assert.equal((await post(`/learning/live/matches/${speedDuel.id}/wait`, lia.token, {})).status, 'missed', 'Délai de 2 minutes passé');
  await runJob('notifications');
  assert.ok((await v3Notices(lia.token)).some((item) => item.kind === 'game_duel_missed'
    && item.link === `/espace/camarades/${tom.id}?defi=differe&jeu=speed`), 'Silence annoncé au lanceur, défi en différé du même jeu');

  // 4. Export : parties en direct lancées (Apprentissage), défis reçus (Évaluations).
  const export154 = async (token) => {
    const download = await fetch(gateway + '/api/v1/me/export', { headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(20_000) });
    assert.equal(download.status, 200);
    return JSON.stringify(await download.json());
  };
  const liaExport = await export154(lia.token);
  assert.ok(liaExport.includes('"game":"match"') && liaExport.includes('"game":"speed"'), 'Export : parties en direct lancées');
  assert.ok((await export154(tom.token)).includes('"liveDuelInvitations"'), 'Export : défis en direct reçus');
  console.log(`✓ Défis en direct et parties en direct des jeux (EVO-151, EVO-154, EVO-155) : longueur, défi refusé et sans réponse, `
    + `quiz en solo, mot mystère refusé, partie rapide de Relier les mots (avis avec le jeu, course, départ, score du serveur), `
    + `${expected154} révision(s) des cartes dues tirées, export`);
}

// --- Jeux sur tout le niveau (EVO-157) et défi LinguaKlar du jour (EVO-161) --------------------------------------------
// Deux élèves A1 (parcours ouvert, objectif suivi), un élève A2, un administrateur sans droit. Réservoir des jeux du cours
// publié A1 (construit à la publication ou à la première lecture) ; manche tirée de tout le niveau (`source: level`,
// source inconnue refusée). Défi du jour créé par le traitement de 15 minutes, annoncé (avis « game_daily », notification
// seulement de 8 h à 21 h), joué une fois (partie rejouée = même manche, abandon = pas de seconde partie), classement
// « Prénom I. ». Équipe : droit « Quiz LinguaKlar » (403 sans, chef d'office), aperçu de deux niveaux, élément retiré,
// envoi ; défi d'un autre niveau refusé ; annulation annoncée (« game_daily_cancelled »). Fermeture : avis de résultats
// (« game_daily_results ») avec la place. Les heures sont avancées en base.
{
  const learner161 = async (label, level) => {
    const account = await v4Learner(label);
    const path = await v7Path(account, level === 'A1' ? 'A2' : 'B1');
    // Débutant déclaré : parcours A1 → cible. Niveau en cours = première étape prévue ; un élève d'un autre niveau a ses
    // étapes inférieures retirées (une étape « completed » exigerait une inscription).
    if (level !== 'A1') {
      localSql(local.container, `update learning.path_steps set status = 'withdrawn'
        where path_id = '${path.id}' and level_code < '${level}';`);
    }
    localSql(local.container, `insert into tracking.goals (enrollment_id, learner_id, level_code, last_activity_at)
      values (gen_random_uuid(), '${account.id}', '${level}', now());`);
    return account;
  };
  const shortName161 = /^\S+ [A-ZÀ-Ý]\.$/;
  const parisHour161 = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23' })
    .format(new Date()));
  const quiet161 = parisHour161 >= 21 || parisHour161 < 8;
  const ida = await learner161('lk-161-ida', 'A1');
  const jon = await learner161('lk-161-jon', 'A1');
  const kim = await learner161('lk-161-kim', 'A2');
  const lou = await learner161('lk-161-lou', 'A1');
  localSql(local.container, `insert into tracking.push_subscriptions (user_id, endpoint, p256dh, auth)
    values ('${ida.id}', 'https://fcm.googleapis.com/fcm/send/recette-161-ida-${suffix}', 'B${'A'.repeat(86)}', '${'A'.repeat(22)}')
    on conflict (endpoint) do nothing;`);

  // 1. Réservoir du niveau et manche sur tout le niveau.
  const games161 = await api('/learning/games', ida.token);
  assert.equal(games161.level?.levelCode, 'A1', 'Jeux sur tout le niveau en cours de l’élève');
  assert.ok(games161.level.games.length >= 3, `Jeux possibles sur le niveau A1 : ${games161.level.games.join(', ')}`);
  assert.ok(Number(localQuery(local.container, `select count(*) from catalogue.game_pools p join catalogue.levels l on l.id = p.level_id where l.code = 'A1';`)) >= 1,
    'Réservoir du cours publié A1 enregistré au Catalogue');
  const levelGame = games161.level.games[0];
  const levelRound = await post(`/learning/games/${levelGame}/rounds`, ida.token, { clientId: randomUUID(), source: 'level' }, 201);
  assert.ok(levelRound.items.length >= 3 && levelRound.game === levelGame, `Manche « ${levelGame} » tirée de tout le niveau`);
  assert.equal((await post(`/learning/games/${levelGame}/rounds`, ida.token, { clientId: randomUUID(), source: 'cours' }, 400)).message,
    'source : « level » ou rien.');
  await post(`/learning/games/rounds/${levelRound.id}/abandon`, ida.token, {}, 204);

  // 2. Défi du jour : créé par le traitement, annonce avancée en base, avis aux élèves du niveau.
  await runJob();
  const dailyWhere161 = `kind = 'daily' and level_code = 'A1' and state = 'scheduled' and slot_day = (select max(slot_day)
    from learning.daily_challenges where kind = 'daily' and level_code = 'A1')`;
  assert.equal(localQuery(local.container, `select count(*) from learning.daily_challenges where ${dailyWhere161};`), '1',
    'Défi du jour A1 créé par le traitement de 15 minutes');
  localSql(local.container, `update learning.daily_challenges set opens_at = least(opens_at, now() - interval '1 minute'),
    announce_at = now() - interval '1 second', announced_at = null, closed_at = null where ${dailyWhere161};`);
  await runJob();
  await runJob();
  await runJob('notifications');
  const overview161 = await api('/learning/daily-challenges', ida.token);
  const daily161 = overview161.open.find((challenge) => challenge.kind === 'daily');
  assert.ok(overview161.levelCode === 'A1' && daily161 && daily161.status === 'open', 'Défi du jour ouvert au niveau A1');
  assert.deepEqual([daily161.title, daily161.me, daily161.levelCode], ['Défi LinguaKlar du jour', null, 'A1']);
  const dailyLink = `/espace/jeux/defi-du-jour?defi=${daily161.id}`;
  for (const learner of [ida, jon]) {
    assert.ok((await v3Notices(learner.token)).some((item) => item.kind === 'game_daily' && item.link === dailyLink
      && item.title === 'Défi LinguaKlar du jour' && item.body.startsWith('Niveau A1 · ')), 'Avis du défi du jour');
  }
  assert.ok(!(await v3Notices(kim.token)).some((item) => item.link === dailyLink), 'Pas d’avis aux élèves d’un autre niveau');
  const pushed161 = Number(localQuery(local.container, `select
    (select count(*) from tracking.push_queue q join tracking.notifications n on n.id = q.notification_id
      where q.recipient_id = '${ida.id}' and n.kind = 'game_daily')
    + (select count(*) from tracking.push_bursts where user_id = '${ida.id}' and 'Défi LinguaKlar du jour' = any(titles));`));
  if (quiet161) assert.equal(pushed161, 0, 'Heures calmes (21 h à 8 h) : l’avis seul, sans notification');
  else assert.ok(pushed161 >= 1, 'Notification du défi à l’élève qui a un appareil');

  // 3. Une seule partie : reprise, fin, classement ; abandon sans seconde partie ; autre niveau refusé.
  const playBody = { clientId: randomUUID() };
  const dailyRound = await post(`/learning/daily-challenges/${daily161.id}/play`, ida.token, playBody, 201);
  assert.equal((await post(`/learning/daily-challenges/${daily161.id}/play`, ida.token, { clientId: randomUUID() }, 200)).id,
    dailyRound.id, 'Partie en cours reprise : la même manche');
  assert.equal(dailyRound.items.length, daily161.game === 'memory' ? daily161.itemCount * 2 : daily161.itemCount,
    'Les éléments du défi, les mêmes pour tous');
  localSql(local.container, `update learning.game_rounds set started_at = now() - interval '20 seconds'
    where id = '${dailyRound.id}';`);
  await post(`/learning/games/rounds/${dailyRound.id}/finish`, ida.token,
    { answers: [], durationMs: 20_000, clientId: randomUUID() });
  const detail161 = await api(`/learning/daily-challenges/${daily161.id}`, ida.token);
  assert.deepEqual([detail161.mine?.rank, detail161.challenge.me?.status, detail161.challenge.players],
    [1, 'finished', 1], 'Partie terminée et classée');
  assert.ok(shortName161.test(detail161.board[0].name) && detail161.board[0].me, `Classement en « Prénom I. » (${detail161.board[0].name})`);
  assert.equal((await post(`/learning/daily-challenges/${daily161.id}/play`, ida.token, { clientId: randomUUID() }, 409)).message,
    'Vous avez déjà joué ce défi : une seule partie compte.');
  const jonRound = await post(`/learning/daily-challenges/${daily161.id}/play`, jon.token, { clientId: randomUUID() }, 201);
  await post(`/learning/games/rounds/${jonRound.id}/abandon`, jon.token, {}, 204);
  assert.equal((await post(`/learning/daily-challenges/${daily161.id}/play`, jon.token, { clientId: randomUUID() }, 409)).message,
    'Vous avez déjà joué ce défi : une seule partie compte.', 'Partie abandonnée : pas de seconde partie');
  assert.equal((await post(`/learning/daily-challenges/${daily161.id}/play`, kim.token, { clientId: randomUUID() }, 409)).message,
    'Ce défi est celui d’un autre niveau que le vôtre.');
  await post(`/learning/daily-challenges/${daily161.id}/play`, teacher.token, { clientId: randomUUID() }, 403);

  // 4. Équipe : droit, aperçu de deux niveaux, élément retiré, envoi, annulation annoncée.
  const plain161 = await createStaff('lk-161-admin', 'admin');
  v7Chief(true);
  assert.equal((await api('/learning/daily-challenges/admin', plain161.token, { status: 403 })).message,
    'Envoyer des défis LinguaKlar demande le droit « Quiz LinguaKlar ».');
  await api('/learning/daily-challenges/admin', teacher.token, { status: 403 });
  await put(`/admin/users/${plain161.id}/rights`, chief.token, { rights: [...adminDefaults, 'quizzes.linguaklar'] });
  const admin161 = await api('/learning/daily-challenges/admin', plain161.token);
  assert.ok(admin161.levels.some((level) => level.levelCode === 'A1' && level.counts?.words > 0 && level.games.includes('quiz')),
    'Réservoirs des niveaux publiés, jeux possibles');
  await put(`/admin/users/${plain161.id}/rights`, chief.token, { rights: adminDefaults });
  await post('/learning/daily-challenges/admin/preview', plain161.token, { levels: ['A1'], game: 'random', length: 'short' }, 403);
  const preview161 = await post('/learning/daily-challenges/admin/preview', chief.token,
    { levels: ['A1', 'A2'], game: 'random', length: 'normal' });
  const drafts161 = preview161.drafts.filter((draft) => draft.id);
  assert.ok(drafts161.length >= 1 && drafts161.every((draft) => draft.items.length >= draft.minimum),
    `Aperçu : un tirage par niveau (${preview161.drafts.map((draft) => `${draft.levelCode} ${draft.game ?? '—'}`).join(', ')})`);
  const choices161 = drafts161.map((draft) => ({ id: draft.id,
    removed: draft.items.length > draft.minimum ? [draft.items[0].key] : [] }));
  assert.equal((await post('/learning/daily-challenges/admin', chief.token, { batchId: preview161.batchId, drafts: choices161,
    opensAt: null, durationMinutes: 30 }, 400)).message, 'Un défi dure de 1 heure à 7 jours.');
  const sent161 = (await post('/learning/daily-challenges/admin', chief.token, { batchId: preview161.batchId, drafts: choices161,
    opensAt: null, durationMinutes: 120 }, 201)).challenges;
  assert.ok(sent161.every((challenge) => challenge.kind === 'team' && challenge.status === 'open'), 'Défis de l’équipe ouverts');
  assert.equal((await post('/learning/daily-challenges/admin', chief.token, { batchId: preview161.batchId, drafts: choices161,
    opensAt: null, durationMinutes: 120 }, 409)).message, 'Cet aperçu a expiré : refaites l’aperçu.', 'Envoi jamais doublé');
  const teamA1 = sent161.find((challenge) => challenge.levelCode === 'A1');
  if (teamA1) {
    const kept161 = choices161.find((choice) => choice.id === teamA1.id);
    const draft161 = drafts161.find((draft) => draft.id === teamA1.id);
    assert.equal(teamA1.itemCount, draft161.items.length - kept161.removed.length, 'Élément retiré du tirage');
    localSql(local.container, `update learning.daily_challenges set announce_at = now() - interval '1 second'
      where id = '${teamA1.id}';`);
    await runJob();
    await runJob();
    await runJob('notifications');
    const teamLink = `/espace/jeux/defi-du-jour?defi=${teamA1.id}`;
    assert.ok((await v3Notices(jon.token)).some((item) => item.kind === 'game_daily' && item.link === teamLink
      && item.title.startsWith('Défi LinguaKlar : ')), 'Avis du défi de l’équipe');
    assert.equal((await post(`/learning/daily-challenges/admin/${teamA1.id}/cancel`, chief.token, {})).status, 'cancelled');
    await runJob();
    await runJob('notifications');
    assert.ok((await v3Notices(jon.token)).some((item) => item.kind === 'game_daily_cancelled'
      && item.title === 'Défi LinguaKlar annulé'), 'Annulation annoncée aux élèves prévenus');
    assert.equal((await post(`/learning/daily-challenges/${teamA1.id}/play`, jon.token, { clientId: randomUUID() }, 409)).message,
      'Ce défi a été annulé.');
  }
  for (const challenge of sent161.filter((item) => item.levelCode !== 'A1')) {
    await post(`/learning/daily-challenges/admin/${challenge.id}/cancel`, chief.token, {});
  }
  v7Chief(false);

  // 5. Fermeture : avis de résultats à chaque joueur classé, une fois passé le délai de grâce des dernières manches (15 s).
  localSql(local.container, `update learning.daily_challenges set opens_at = least(opens_at, now() - interval '10 minutes'),
    closes_at = now() - interval '1 minute' where id = '${daily161.id}';`);
  await runJob();
  await runJob();
  await runJob('notifications');
  assert.ok((await v3Notices(ida.token)).some((item) => item.kind === 'game_daily_results' && item.link === dailyLink
    && /: (seul joueur classé|place 1 sur \d+), \d+ points?\.$/.test(item.body)), 'Résultats annoncés avec la place');
  assert.equal((await post(`/learning/daily-challenges/${daily161.id}/play`, lou.token, { clientId: randomUUID() }, 409)).message,
    'Ce défi est fermé : retrouvez son classement, un nouveau défi arrive chaque jour à 17 h.');
  assert.ok((await api('/learning/daily-challenges', ida.token)).recent.some((challenge) => challenge.id === daily161.id
    && challenge.status === 'closed' && challenge.me?.rank === 1), 'Défi fermé gardé 7 jours avec ma place');

  localSql(local.container, `delete from tracking.push_subscriptions where endpoint like 'https://fcm.googleapis.com/fcm/send/recette-161-%';
    delete from tracking.push_queue where recipient_id in ('${ida.id}', '${jon.id}', '${kim.id}', '${lou.id}');`);
  console.log(`✓ Jeux sur tout le niveau et défi LinguaKlar du jour (EVO-157, EVO-161) : réservoir A1 (${games161.level.games.length} `
    + `jeux), manche « ${levelGame} » du niveau, défi du jour (${daily161.game}) créé, annoncé `
    + `(${quiet161 ? 'heures calmes respectées' : 'avec notification'}), joué une fois, classé « Prénom I. », abandon sans seconde `
    + `partie, autre niveau refusé ; droit, aperçu (${drafts161.length} niveau(x)), envoi, annulation annoncée ; résultats`);
}

// --- Jeux de classement (EVO-158) : Genre avancé, Pluriels, Prépositions et cas, Verbes ---------------------------------
// Un professeur et deux élèves A1 de sa classe (parcours ouvert, objectif suivi), sans leçon terminée. Les quatre jeux à
// l'accueil, ceux du niveau A1 d'après le réservoir de son cours publié ; seul, sans mot vu : verrouillé (409). Pour chaque
// jeu du niveau, une manche de tout le niveau : éléments sans corrigé (ni bonne case, ni forme, ni règle), cases (« mixte »
// pour une préposition seule), temps par élément ; réponse vérifiée tout de suite (bonne case, forme juste, règle, phrase du
// cours), case inconnue refusée, élément déjà rangé refusé, temps écoulé compté faux ; fin : score du serveur (−5 par erreur
// au Genre avancé), corrections « case · forme » (Pluriels, Verbes). Record, historique, classement de la classe ; défi en
// différé (avis « Nouveau défi : <jeu> ») ; partie rapide en direct (avis avec le nom du jeu, même tirage, course sans
// corrigé, réponse vérifiée, avancement gardé, score du serveur) ; défi de l'équipe (aperçu « case · forme », 6 éléments
// au moins, partie, annulation). Le corrigé est lu en base (jamais servi par l'API).
{
  const sorts158 = ['genders', 'plurals', 'cases', 'verbs'];
  const names158 = { genders: 'Genre avancé', plurals: 'Pluriels', cases: 'Prépositions et cas', verbs: 'Verbes' };
  const wait158 = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const eventually158 = async (check) => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await check();
      } catch (error) {
        if (attempt >= 20) throw error;
        await wait158(300);
      }
    }
  };
  /** Corrigé d'une manche, lu en base : identifiant → élément (bonne case, forme juste, règle, phrase du cours). */
  const key158 = (roundId) => new Map(JSON.parse(localQuery(local.container, `select items::text from learning.game_rounds
    where id = '${roundId}';`)).map((item) => [item.id, item]));
  const label158 = (item) => item.options.find((option) => item.correctIds.includes(option.id))?.label ?? '';
  const expected158 = (game, item) => (game === 'plurals' || game === 'verbs') && label158(item) && item.sentence
    ? `${label158(item)} · ${item.sentence}` : item.sentence;
  const answer158 = async (learner, roundId, itemId, choice, status = 200) => {
    await wait158(300);
    return post(`/learning/games/rounds/${roundId}/answers`, learner.token, { itemId, choice }, status);
  };
  const coach158 = await createStaff('classement-prof', 'teacher');
  const ana = await v4Learner('lk-158-ana', coach158.id);
  const ben = await v4Learner('lk-158-ben', coach158.id);
  for (const account of [ana, ben]) {
    await v7Path(account, 'A2');
    localSql(local.container, `insert into tracking.goals (enrollment_id, learner_id, level_code, last_activity_at)
      values (gen_random_uuid(), '${account.id}', 'A1', now());`);
  }
  const class158 = await post('/classes', coach158.token, { mode: 'target', levelCode: 'A2', learnerIds: [ana.id, ben.id],
    clientId: randomUUID(), name: `Classements ${suffix}` }, 201);

  // 1. Accueil : les quatre jeux, ceux que le réservoir A1 permet ; seul, sans mot vu, le jeu reste verrouillé.
  const overview158 = await api('/learning/games', ana.token);
  assert.ok(sorts158.every((game) => overview158.games.some((summary) => summary.game === game)),
    'Les quatre jeux de classement à l’accueil des jeux');
  const level158 = sorts158.filter((game) => overview158.level?.games.includes(game));
  assert.ok(overview158.level?.levelCode === 'A1' && level158.length >= 2,
    `Jeux de classement du niveau A1 : ${level158.join(', ') || 'aucun'}`);
  for (const summary of overview158.games.filter((item) => sorts158.includes(item.game) && !item.available)) {
    assert.equal(summary.reason, 'Terminez quelques leçons pour débloquer ce jeu.');
    assert.equal((await post(`/learning/games/${summary.game}/rounds`, ana.token, { clientId: randomUUID() }, 409)).message,
      summary.reason, `${names158[summary.game]} seul : les mots vus d’abord`);
  }
  await post('/learning/games/genders/rounds', coach158.token, { clientId: randomUUID(), source: 'level' }, 403);

  // 2. Une manche de chaque jeu du niveau : corrigé jamais servi, réponses vérifiées une à une, score du serveur.
  const results158 = {};
  for (const game of level158) {
    const startedAt = Date.now();
    const round = await post(`/learning/games/${game}/rounds`, ana.token, { clientId: randomUUID(), source: 'level' }, 201);
    const n = round.items.length;
    const seconds = game === 'genders' ? 12 : 15;
    const perWrong = game === 'genders' ? -5 : 0;
    assert.deepEqual([round.game, round.status, round.timeLimitSeconds, round.rules.attempts, round.rules.questionSeconds,
      round.rules.perCorrect, round.rules.perWrong, round.rules.maxScore], [game, 'open', null, 1, seconds, 10, perWrong, 10 * n],
    `${names158[game]} : une réponse par élément, ${seconds} s chacune`);
    assert.ok(n >= 8 && n <= 12, `${names158[game]} : ${n} éléments tirés du niveau`);
    assert.ok(round.items.every((item) => item.word && item.options?.length >= 2 && !('correctIds' in item)
      && !('explanation' in item) && !('sentence' in item) && !('example' in item)), 'Éléments sans corrigé ni règle');
    if (game === 'genders') {
      assert.ok(round.items.every((item) => item.article === null && item.options.length === 3), 'Genre : l’article jamais servi');
    }
    if (game === 'plurals') assert.ok(round.items.every((item) => item.options.length === 8), 'Pluriels : huit cases');
    if (game === 'cases') {
      assert.ok(round.items.every((item) => item.options.length === (item.kind === 'preposition' ? 4 : 3)
        && (item.kind !== 'group' || item.context)), 'Cas : « mixte » pour une préposition seule, phrase servie avec un groupe');
    }
    if (game === 'verbs') {
      assert.ok(round.items.every((item) => ['separable', 'auxiliary', 'strength'].includes(item.kind)), 'Verbes : trois sortes');
    }
    const key = key158(round.id);
    const [first, second, third, ...rest] = round.items;
    assert.equal((await answer158(ana, round.id, first.id, 'belote', 400)).message, 'Case inconnue pour cet élément.');
    const right = key.get(first.id);
    const checked = await answer158(ana, round.id, first.id, right.correctIds[0]);
    assert.deepEqual(checked, { correct: true, attemptsLeft: 0, solution: right.sentence, correctIds: right.correctIds,
      explanation: right.explanation, ...(right.example ? { example: right.example } : {}) },
    'Bonne case : la forme juste, la règle et la phrase du cours');
    assert.ok(checked.solution && checked.explanation?.length > 10, `Règle donnée : « ${checked.explanation} »`);
    assert.equal((await answer158(ana, round.id, first.id, right.correctIds[0], 409)).message, 'Cet élément est déjà rangé.');
    const missed = key.get(second.id);
    const wrong = await answer158(ana, round.id, second.id, second.options.find((option) => !missed.correctIds.includes(option.id)).id);
    assert.deepEqual([wrong.correct, wrong.correctIds, wrong.solution], [false, missed.correctIds, missed.sentence],
      'Mauvaise case : la bonne est donnée');
    assert.equal((await answer158(ana, round.id, third.id, null)).correct, false, 'Temps écoulé : réponse fausse');
    for (const item of rest) await answer158(ana, round.id, item.id, key.get(item.id).correctIds[0]);
    const done = await post(`/learning/games/rounds/${round.id}/finish`, ana.token,
      { answers: [], durationMs: Date.now() - startedAt, clientId: randomUUID() });
    assert.deepEqual([done.correct, done.total, done.score, done.maxScore], [n - 2, n, Math.max(0, 10 * (n - 2) + 2 * perWrong), 10 * n],
      `${names158[game]} : score recalculé par le serveur`);
    assert.ok(!done.flags.includes('too_fast'), `Manche comptée (${done.flags.join(', ') || 'sans drapeau'})`);
    assert.deepEqual(done.details.filter((detail) => !detail.correct).map((detail) => detail.expected),
      [second, third].map((item) => expected158(game, key.get(item.id))), 'Corrections : la forme juste, la case pour Pluriels et Verbes');
    results158[game] = done;
  }

  // 3. Record, historique, classement de la classe ; défi en différé au camarade.
  const scored158 = level158[0];
  const best158 = results158[scored158];
  assert.equal((await api('/learning/games', ana.token)).games.find((summary) => summary.game === scored158).best?.score,
    best158.score, 'Record du jeu de classement');
  assert.ok((await api(`/learning/games/history?game=${scored158}`, ana.token)).rounds.some((item) => item.id === best158.roundId),
    'Manche dans l’historique du jeu');
  await runJob();
  await eventually158(async () => {
    const board = await api(`/classes/${class158.id}/leaderboards?game=${scored158}&period=all`, ben.token);
    assert.ok(board.game === scored158 && board.rows.some((row) => row.learnerId === ana.id && row.score === best158.score),
      'Record au classement de la classe');
  });
  const challenge158 = await post('/learning/challenges', ana.token, { game: scored158, roundId: best158.roundId,
    to: { kind: 'learner', id: ben.id }, dueInDays: 1, clientId: randomUUID() }, 201);
  assert.deepEqual([challenge158.game, challenge158.targetScore], [scored158, best158.score], 'Score à battre : celui de la manche');
  const received158 = await eventually158(async () => {
    await runJob('notifications');
    const found = (await v3Notices(ben.token)).find((item) => item.kind === 'game_challenge_received'
      && item.link === `/espace/jeux/defis?defi=${challenge158.id}`);
    assert.ok(found, 'Avis du défi reçu');
    return found;
  });
  assert.equal(received158.title, `Nouveau défi : ${names158[scored158]}`);
  const take158 = await post(`/learning/games/${scored158}/rounds`, ben.token,
    { clientId: randomUUID(), challengeId: challenge158.id, source: 'level' }, 201);
  assert.deepEqual(take158.challenge, { challengeId: challenge158.id, targetScore: best158.score }, 'Défi relevé sur tout le niveau');
  await post(`/learning/games/rounds/${take158.id}/abandon`, ben.token, {}, 204);

  // 4. Partie rapide en direct : avis avec le nom du jeu, même tirage, réponse vérifiée, avancement gardé, score du serveur.
  const live158 = level158[level158.length - 1];
  localSql(local.container, `update learning.live_matches set status = 'expired', ended_at = now()
    where status = 'waiting' and game in ('genders', 'plurals', 'cases', 'verbs');`);
  const room158 = await post('/learning/live/matches', ana.token, { clientId: randomUUID(), game: live158 }, 201);
  assert.deepEqual([room158.game, room158.kind, room158.status, room158.questionSeconds, room158.raceSeconds, room158.levelCode],
    [live158, 'quick', 'waiting', 0, 300, 'A1'], `Partie rapide de ${names158[live158]} lancée`);
  assert.ok(room158.questionCount >= 8 && room158.questionCount <= 12, `Éléments tirés du niveau : ${room158.questionCount}`);
  await put('/presence', ben.token, { online: true, active: true }, 204);
  await runJob('notifications');
  const raceLink158 = `/espace/jeux/partie-rapide?invitation=${room158.id}&jeu=${live158}`;
  assert.ok((await v3Notices(ben.token)).find((item) => item.kind === 'game_match_invite' && item.link === raceLink158)
    ?.body.includes(`(${names158[live158]})`), 'Avis « Partie rapide » avec le nom du jeu');
  assert.deepEqual((({ stage, present }) => [stage, present])(await post(`/learning/live/matches/${room158.id}/join`, ben.token, {})),
    ['filling', 2], 'Deux joueurs : départ annoncé');
  localSql(local.container, `update learning.live_matches set filled_at = now() - interval '15 seconds' where id = '${room158.id}';`);
  assert.equal((await post(`/learning/live/matches/${room158.id}/wait`, ana.token, {})).status, 'started', 'La course part');
  const race158 = await api(`/learning/live/matches/${room158.id}/race`, ana.token);
  const benRace158 = await api(`/learning/live/matches/${room158.id}/race`, ben.token);
  assert.deepEqual(race158.round.items.map((item) => [item.id, item.word]), benRace158.round.items.map((item) => [item.id, item.word]),
    'Même tirage pour tous');
  assert.ok(race158.round.items.every((item) => item.options?.length >= 2 && !('correctIds' in item) && !('sentence' in item)),
    'Course sans corrigé');
  localSql(local.container, `update learning.live_matches set starts_at = starts_at - interval '60 seconds' where id = '${room158.id}';
    update learning.game_rounds set started_at = started_at - interval '60 seconds' where match_id = '${room158.id}';`);
  const raceItem158 = race158.round.items[0];
  const raceCheck158 = await answer158(ana, race158.round.id, raceItem158.id, key158(race158.round.id).get(raceItem158.id).correctIds[0]);
  assert.ok(raceCheck158.correct && raceCheck158.explanation, 'Réponse vérifiée pendant la course, règle donnée');
  const moving158 = await post(`/learning/live/matches/${room158.id}/progress`, ana.token, { answers: [] });
  const me158 = moving158.runners.find((runner) => runner.me);
  assert.deepEqual([me158?.answered, me158?.correct, me158?.score], [1, 1, 10], 'Avancement lu des réponses vérifiées, jamais effacé');
  await post(`/learning/live/matches/${room158.id}/leave`, ben.token, {});
  const raceDone158 = await post(`/learning/games/rounds/${race158.round.id}/finish`, ana.token,
    { answers: [], durationMs: 61_000, clientId: randomUUID() });
  assert.deepEqual([raceDone158.correct, raceDone158.total, raceDone158.score], [1, race158.round.items.length, 10],
    'Course : score du serveur, les éléments sans réponse ne retirent rien');
  assert.ok((await api(`/learning/live/matches/${room158.id}/race`, ana.token)).over, 'Course close');

  // 5. Défi de l'équipe : aperçu « case · forme », 6 éléments au moins, partie, annulation.
  const team158 = level158.find((game) => game !== 'genders') ?? level158[0];
  v7Chief(true);
  const preview158 = await post('/learning/daily-challenges/admin/preview', chief.token, { levels: ['A1'], game: team158, length: 'short' });
  const draft158 = preview158.drafts.find((draft) => draft.levelCode === 'A1');
  assert.ok(draft158?.id && draft158.game === team158, `Aperçu du défi « ${names158[team158]} »`);
  assert.deepEqual([draft158.items.length, draft158.minimum], [8, 6], 'Défi court : 8 éléments, 6 au moins');
  if (team158 !== 'genders') {
    assert.ok(draft158.items.every((item) => / · /.test(item.detail ?? '')), 'Aperçu : la bonne case et la forme juste');
  }
  const send158 = (removed, status) => post('/learning/daily-challenges/admin', chief.token, { batchId: preview158.batchId,
    drafts: [{ id: draft158.id, removed: draft158.items.slice(0, removed).map((item) => item.key) }], opensAt: null,
    durationMinutes: 120 }, status);
  assert.equal((await send158(3, 409)).message, 'Gardez au moins 6 éléments dans ce défi.');
  const sent158 = (await send158(2, 201)).challenges;
  assert.deepEqual([sent158.length, sent158[0].game, sent158[0].itemCount, sent158[0].status], [1, team158, 6, 'open'],
    'Défi de l’équipe ouvert, éléments retirés');
  const teamRound158 = await post(`/learning/daily-challenges/${sent158[0].id}/play`, ben.token, { clientId: randomUUID() }, 201);
  assert.deepEqual([teamRound158.game, teamRound158.items.length], [team158, 6], 'Les éléments gardés, à ranger');
  const teamItem158 = teamRound158.items[0];
  const teamCheck158 = await answer158(ben, teamRound158.id, teamItem158.id,
    key158(teamRound158.id).get(teamItem158.id).correctIds[0]);
  assert.ok(teamCheck158.correct && teamCheck158.explanation, 'Défi : réponse vérifiée, règle donnée');
  assert.equal((await post(`/learning/daily-challenges/admin/${sent158[0].id}/cancel`, chief.token, {})).status, 'cancelled');
  v7Chief(false);

  console.log(`✓ Jeux de classement (EVO-158) : ${level158.map((game) => `${names158[game]} ${results158[game].score}/`
    + `${results158[game].maxScore}`).join(', ')} sur tout le niveau A1 (cases, réponse vérifiée, règle, case inconnue, `
    + `élément rangé, temps écoulé, corrections) ; record, historique, classement de la classe, défi en différé ; partie rapide `
    + `de ${names158[live158]} (avis, même tirage, avancement, score) ; défi de l’équipe ${names158[team158]} (aperçu, minimum, `
    + `partie, annulation)`);
}

// --- Jeux de grille (EVO-159) : Stadt, Land, Fluss, Conjugaison, Déclinaison -----------------------------------------
// Un professeur et deux élèves A1 de sa classe (parcours ouvert, objectif suivi), sans leçon terminée. Les trois jeux à
// l'accueil et sur tout le niveau A1 (réservoir du cours publié) ; seul, sans mot vu : verrouillé (409). Stadt, Land,
// Fluss : une lettre pour toutes les colonnes, jamais les mots acceptés ; mot sans article ni umlaut accepté, article faux
// signalé sans retirer de points, autre lettre refusée ; réponses possibles à la fin. Conjugaison et Déclinaison : cases
// sans réponse ni règle (sauf les cases données), tableau corrigé une fois case par case (forme juste, réponse donnée,
// règle), majuscule tolérée sauf pour la politesse, limites (404, 400, 409) ; fin : score du serveur, 10 par case juste.
// Record, historique, classement de la classe, défi en différé (avis « Nouveau défi : Stadt, Land, Fluss ») ; partie
// rapide en direct de Stadt, Land, Fluss (avis avec le nom du jeu, même lettre et mêmes colonnes, scores cachés pendant la
// course, barème classique à la fin : mot partagé 5, seul à trouver 20) ; défi de l'équipe (aperçu, 2 tableaux au moins,
// partie, annulation). Le corrigé est lu en base (jamais servi par l'API).
{
  const grids159 = ['categories', 'conjugation', 'declension'];
  const names159 = { categories: 'Stadt, Land, Fluss', conjugation: 'Conjugaison', declension: 'Déclinaison' };
  const wait159 = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const eventually159 = async (check) => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await check();
      } catch (error) {
        if (attempt >= 20) throw error;
        await wait159(300);
      }
    }
  };
  /** Corrigé d'une manche, lu en base : identifiant → élément (mots acceptés d'une colonne, cases d'un tableau). */
  const key159 = (roundId) => new Map(JSON.parse(localQuery(local.container, `select items::text from learning.game_rounds
    where id = '${roundId}';`)).map((item) => [item.id, item]));
  /** Cases à écrire d'un tableau du corrigé (les cases données ne se corrigent pas). */
  const inputs159 = (item) => item.grid.rows.flatMap((row) => row.cells).filter((cell) => cell.given !== true);
  /** Initiale d'un mot pour la lettre du jeu (Ä compte pour A, comme au serveur). */
  const initial159 = (word) => ({ Ä: 'A', Ö: 'O', Ü: 'U' })[word.charAt(0).toUpperCase()] ?? word.charAt(0).toUpperCase();
  const polite159 = (form) => /^(Sie|Ihnen|Ihr|Ihre|Ihren|Ihrem|Ihrer|Ihres)( .*)?$/.test(form);
  /** Tableau corrigé (400 ms d'écart au moins : la manche n'est pas « trop rapide »). */
  const table159 = async (learner, roundId, itemId, cells, status = 200) => {
    await wait159(400);
    return post(`/learning/games/rounds/${roundId}/answers`, learner.token, { itemId, cells }, status);
  };
  const exact159 = (item, change = (cell) => cell.answer) => Object.fromEntries(inputs159(item).map((cell) => [cell.id, change(cell)]));
  const coach159 = await createStaff('grille-prof', 'teacher');
  const eva = await v4Learner('lk-159-eva', coach159.id);
  const finn = await v4Learner('lk-159-finn', coach159.id);
  for (const account of [eva, finn]) {
    await v7Path(account, 'A2');
    localSql(local.container, `insert into tracking.goals (enrollment_id, learner_id, level_code, last_activity_at)
      values (gen_random_uuid(), '${account.id}', 'A1', now());`);
  }
  const class159 = await post('/classes', coach159.token, { mode: 'target', levelCode: 'A2', learnerIds: [eva.id, finn.id],
    clientId: randomUUID(), name: `Grilles ${suffix}` }, 201);

  // 1. Accueil : les trois jeux, tous possibles sur le niveau A1 ; seul, sans mot vu, le jeu reste verrouillé.
  const overview159 = await api('/learning/games', eva.token);
  assert.ok(grids159.every((game) => overview159.games.some((summary) => summary.game === game)),
    'Les trois jeux de grille à l’accueil des jeux');
  assert.equal(overview159.level?.levelCode, 'A1');
  assert.ok(grids159.every((game) => overview159.level.games.includes(game)),
    `Jeux de grille du niveau A1 : ${overview159.level.games.filter((game) => grids159.includes(game)).join(', ') || 'aucun'}`);
  for (const summary of overview159.games.filter((item) => grids159.includes(item.game) && !item.available)) {
    assert.equal(summary.reason, 'Terminez quelques leçons pour débloquer ce jeu.');
    assert.equal((await post(`/learning/games/${summary.game}/rounds`, eva.token, { clientId: randomUUID() }, 409)).message,
      summary.reason, `${names159[summary.game]} seul : les mots vus d’abord`);
  }
  await post('/learning/games/categories/rounds', coach159.token, { clientId: randomUUID(), source: 'level' }, 403);

  // 2. Stadt, Land, Fluss sur tout le niveau : une lettre, des colonnes sans leurs mots ; mots envoyés à la fin.
  const slfStart = Date.now();
  const slf = await post('/learning/games/categories/rounds', eva.token, { clientId: randomUUID(), source: 'level' }, 201);
  const columns159 = slf.items.length;
  const letter159 = slf.items[0]?.context;
  assert.deepEqual([slf.game, slf.status, slf.timeLimitSeconds, slf.rules.perCorrect, slf.rules.maxScore],
    ['categories', 'open', 120, 10, 10 * columns159], 'Stadt, Land, Fluss : 120 s, 10 points par mot');
  assert.ok(columns159 >= 4 && columns159 <= 5, `Colonnes tirées du niveau : ${columns159}`);
  assert.ok(/^[A-Z]$/.test(letter159 ?? '') && !'CJQXY'.includes(letter159), `Lettre tirée : ${letter159}`);
  assert.ok(slf.items.every((item) => item.context === letter159 && item.word && item.translation && item.kind
    && !('grid' in item)), 'La même lettre pour toutes les colonnes, jamais les mots acceptés');
  const slfKey = key159(slf.id);
  const [col1, col2, col3] = slf.items.map((item) => slfKey.get(item.id));
  const word1 = col1.grid.words[0];
  const word2 = col2.grid.words[0];
  assert.ok(word1 && word2 && [word1, word2].every((entry) => initial159(entry.word) === letter159), 'Mots du cours de la lettre');
  const folded1 = word1.word.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
  const wrongArticle = word2.article === 'der' ? 'das' : 'der';
  const slfDone = await post(`/learning/games/rounds/${slf.id}/finish`, eva.token, { answers: [
    { itemId: col1.id, answer: folded1, atMs: 6_000 },
    { itemId: col2.id, answer: `${wrongArticle} ${word2.word}`, atMs: 12_000 },
    { itemId: col3.id, answer: 'Xylophon', atMs: 18_000 },
  ], durationMs: Date.now() - slfStart, clientId: randomUUID() });
  assert.deepEqual([slfDone.correct, slfDone.total, slfDone.score, slfDone.maxScore], [2, columns159, 20, 10 * columns159],
    'Stadt, Land, Fluss : deux mots acceptés, score du serveur');
  assert.ok(!slfDone.flags.includes('too_fast') && !slfDone.flags.includes('late'),
    `Manche comptée (${slfDone.flags.join(', ') || 'sans drapeau'})`);
  const slfDetail = new Map(slfDone.details.map((detail) => [detail.itemId, detail]));
  assert.ok(slfDetail.get(col1.id).correct && slfDetail.get(col1.id).points === 10 && slfDetail.get(col1.id).given === folded1,
    'Sans article, majuscule ni umlaut : mot accepté');
  assert.equal(slfDetail.get(col2.id).correct, true, 'Article faux : le mot compte');
  assert.equal(slfDetail.get(col2.id).note, `Attention à l’article : ${word2.article} ${word2.word}.`);
  assert.deepEqual([slfDetail.get(col3.id).correct, slfDetail.get(col3.id).given, slfDetail.get(col3.id).note, slfDetail.get(col3.id).points],
    [false, 'Xylophon', `Le mot doit commencer par la lettre ${letter159}.`, 0], 'Autre lettre : refusé, avec la règle');
  assert.ok(slf.items.slice(3).every((item) => !slfDetail.get(item.id).correct && !('given' in slfDetail.get(item.id))),
    'Colonne vide : aucun point');
  assert.ok(slfDone.details.every((detail) => detail.answers?.length >= 1)
    && slfDetail.get(col1.id).answers.some((answer) => answer.text === `${word1.article} ${word1.word}`),
  'Réponses possibles montrées à la fin, avec leur article');

  // 3. Conjugaison sur tout le niveau : cases sans réponse, tableau corrigé une fois, case par case.
  const conjStart = Date.now();
  const conj = await post('/learning/games/conjugation/rounds', eva.token, { clientId: randomUUID(), source: 'level' }, 201);
  const conjKey = key159(conj.id);
  const conjCells = conj.items.reduce((sum, item) => sum + inputs159(conjKey.get(item.id)).length, 0);
  assert.deepEqual([conj.game, conj.status, conj.timeLimitSeconds, conj.rules.perCorrect, conj.rules.maxScore],
    ['conjugation', 'open', null, 10, 10 * conjCells], 'Conjugaison : 10 points par case');
  assert.ok(conj.items.length >= 2 && conj.items.length <= 4, `Tableaux tirés du niveau : ${conj.items.length}`);
  assert.ok(conj.items.every((item) => item.kind === 'present'), 'A1 : présent seulement');
  assert.ok(conj.items.every((item) => item.word && item.grid?.columns?.length >= 1 && item.grid.rows.length >= 3
    && item.grid.rows.every((row) => row.label && row.cells.every((cell) => cell.id && !('note' in cell)
      && (cell.given === true ? Boolean(cell.answer) : !('answer' in cell))))), 'Cases sans réponse ni règle');
  const [table1, table2, ...tablesLeft] = conj.items.map((item) => conjKey.get(item.id));
  // Majuscule en tête de chaque forme : tolérée (aucune forme de politesse dans un tableau de conjugaison).
  const check1 = await table159(eva, conj.id, table1.id,
    exact159(table1, (cell) => cell.answer.charAt(0).toUpperCase() + cell.answer.slice(1)));
  assert.equal(check1.correct, true, 'Tableau juste, majuscules tolérées');
  assert.ok(check1.cells.length === inputs159(table1).length
    && check1.cells.every((cell, index) => cell.correct && cell.expected === inputs159(table1)[index].answer),
  'Chaque case : sa forme juste');
  assert.ok(typeof check1.explanation === 'string' && check1.explanation.length > 10, `Règle du tableau : « ${check1.explanation} »`);
  assert.equal((await table159(eva, conj.id, table1.id, exact159(table1), 409)).message, 'Ce tableau est déjà corrigé.');
  assert.equal((await table159(eva, conj.id, 'belote', {}, 404)).message, 'Tableau introuvable.');
  assert.equal((await table159(eva, conj.id, table2.id,
    Object.fromEntries(Array.from({ length: 41 }, (_, index) => [`x${index}`, 'a'])), 400)).message, 'Trop de cases pour ce tableau.');
  assert.equal((await table159(eva, conj.id, table2.id, { [inputs159(table2)[0].id]: 'a'.repeat(41) }, 400)).message,
    'Une case dépasse 40 caractères.');
  const [wrongCell, emptyCell] = inputs159(table2);
  const typed2 = exact159(table2);
  typed2[wrongCell.id] = `${wrongCell.answer}x`;
  delete typed2[emptyCell.id];
  const check2 = await table159(eva, conj.id, table2.id, typed2);
  const cells2 = new Map(check2.cells.map((cell) => [cell.id, cell]));
  assert.equal(check2.correct, false, 'Deux cases fausses : tableau faux');
  assert.deepEqual([cells2.get(wrongCell.id).correct, cells2.get(wrongCell.id).expected, cells2.get(wrongCell.id).given],
    [false, wrongCell.answer, `${wrongCell.answer}x`], 'Case fausse : la forme juste et la réponse donnée');
  assert.ok(typeof cells2.get(wrongCell.id).note === 'string' && cells2.get(wrongCell.id).note.length > 5,
    `Règle courte de la case : « ${cells2.get(wrongCell.id).note} »`);
  assert.ok(!cells2.get(emptyCell.id).correct && !('given' in cells2.get(emptyCell.id)), 'Case vide : fausse');
  const conjRight = inputs159(table1).length + inputs159(table2).length - 2;
  const conjDone = await post(`/learning/games/rounds/${conj.id}/finish`, eva.token,
    { answers: [], durationMs: Date.now() - conjStart, clientId: randomUUID() });
  assert.deepEqual([conjDone.correct, conjDone.total, conjDone.score, conjDone.maxScore],
    [conjRight, conjCells, 10 * conjRight, 10 * conjCells], 'Conjugaison : 10 points par case juste, recalculés par le serveur');
  assert.ok(!conjDone.flags.includes('too_fast'), `Manche comptée (${conjDone.flags.join(', ') || 'sans drapeau'})`);
  const conjDetail = new Map(conjDone.details.map((detail) => [detail.itemId, detail]));
  assert.ok(conjDetail.get(table1.id).correct && conjDetail.get(table1.id).points === 10 * inputs159(table1).length
    && conjDetail.get(table1.id).cells.length === inputs159(table1).length, 'Corrections : le tableau juste');
  assert.ok(tablesLeft.every((item) => !conjDetail.get(item.id).correct && conjDetail.get(item.id).points === 0
    && conjDetail.get(item.id).cells.every((cell) => !cell.correct && cell.expected)), 'Tableau sans réponse : formes justes à la fin');

  // 4. Déclinaison sur tout le niveau : forme de politesse sans sa majuscule signalée.
  const declStart = Date.now();
  const decl = await post('/learning/games/declension/rounds', eva.token, { clientId: randomUUID(), source: 'level' }, 201);
  const declKey = key159(decl.id);
  assert.ok(decl.items.length >= 2 && decl.items.length <= 3 && decl.items.every((item) => ['case', 'determiner', 'pronoun',
    'adjective'].includes(item.kind) && item.grid?.rows?.length >= 1), `Déclinaison : ${decl.items.map((item) => item.kind).join(', ')}`);
  const declTables = decl.items.map((item) => declKey.get(item.id));
  const politeTable = declTables.find((item) => item.kind === 'pronoun');
  assert.ok(politeTable && decl.items.find((item) => item.id === politeTable.id).grid.rows
    .every((row) => row.cells[0].given === true && row.cells[0].answer), 'A1 : pronoms personnels, le nominatif donné');
  const politeCell = inputs159(politeTable).find((cell) => polite159(cell.answer));
  assert.ok(politeCell, 'Forme de politesse dans le tableau des pronoms');
  const politeCheck = await table159(eva, decl.id, politeTable.id,
    exact159(politeTable, (cell) => cell.id === politeCell.id ? cell.answer.toLowerCase() : cell.answer));
  const politeResult = politeCheck.cells.find((cell) => cell.id === politeCell.id);
  assert.deepEqual([politeCheck.correct, politeResult.correct, politeResult.expected, politeResult.note],
    [false, false, politeCell.answer, 'Forme de politesse : toujours avec une majuscule.'], 'Politesse : la majuscule compte');
  const otherTable = declTables.find((item) => item.id !== politeTable.id);
  assert.equal((await table159(eva, decl.id, otherTable.id, exact159(otherTable))).correct, true, 'Tableau de déclinaison juste');
  const declRight = inputs159(politeTable).length - 1 + inputs159(otherTable).length;
  const declDone = await post(`/learning/games/rounds/${decl.id}/finish`, eva.token,
    { answers: [], durationMs: Date.now() - declStart, clientId: randomUUID() });
  assert.deepEqual([declDone.correct, declDone.score], [declRight, 10 * declRight], 'Déclinaison : score du serveur');

  // 5. Record, historique, classement de la classe ; défi en différé au camarade.
  assert.equal((await api('/learning/games', eva.token)).games.find((summary) => summary.game === 'categories').best?.score, 20,
    'Record de Stadt, Land, Fluss');
  assert.ok((await api('/learning/games/history?game=conjugation', eva.token)).rounds.some((item) => item.id === conjDone.roundId),
    'Manche dans l’historique du jeu');
  await runJob();
  await eventually159(async () => {
    const board = await api(`/classes/${class159.id}/leaderboards?game=categories&period=all`, finn.token);
    assert.ok(board.game === 'categories' && board.rows.some((row) => row.learnerId === eva.id && row.score === 20),
      'Record au classement de la classe');
  });
  const challenge159 = await post('/learning/challenges', eva.token, { game: 'categories', roundId: slfDone.roundId,
    to: { kind: 'learner', id: finn.id }, dueInDays: 1, clientId: randomUUID() }, 201);
  assert.deepEqual([challenge159.game, challenge159.targetScore], ['categories', 20], 'Score à battre : celui de la manche');
  const received159 = await eventually159(async () => {
    await runJob('notifications');
    const found = (await v3Notices(finn.token)).find((item) => item.kind === 'game_challenge_received'
      && item.link === `/espace/jeux/defis?defi=${challenge159.id}`);
    assert.ok(found, 'Avis du défi reçu');
    return found;
  });
  assert.equal(received159.title, 'Nouveau défi : Stadt, Land, Fluss');
  const take159 = await post('/learning/games/categories/rounds', finn.token,
    { clientId: randomUUID(), challengeId: challenge159.id, source: 'level' }, 201);
  assert.deepEqual([take159.challenge?.challengeId, take159.challenge?.targetScore], [challenge159.id, 20],
    'Défi relevé sur tout le niveau');
  await post(`/learning/games/rounds/${take159.id}/abandon`, finn.token, {}, 204);

  // 6. Partie rapide de Stadt, Land, Fluss : même lettre, scores cachés pendant la course, barème classique à la fin.
  localSql(local.container, `update learning.live_matches set status = 'expired', ended_at = now()
    where status = 'waiting' and game in ('categories', 'conjugation', 'declension');`);
  const room159 = await post('/learning/live/matches', eva.token, { clientId: randomUUID(), game: 'categories' }, 201);
  assert.deepEqual([room159.game, room159.kind, room159.status, room159.raceSeconds, room159.levelCode],
    ['categories', 'quick', 'waiting', 120, 'A1'], 'Partie rapide de Stadt, Land, Fluss lancée');
  await put('/presence', finn.token, { online: true, active: true }, 204);
  await runJob('notifications');
  const raceLink159 = `/espace/jeux/partie-rapide?invitation=${room159.id}&jeu=categories`;
  assert.ok((await v3Notices(finn.token)).find((item) => item.kind === 'game_match_invite' && item.link === raceLink159)
    ?.body.includes('(Stadt, Land, Fluss)'), 'Avis « Partie rapide » avec le nom du jeu');
  assert.deepEqual((({ stage, present }) => [stage, present])(await post(`/learning/live/matches/${room159.id}/join`, finn.token, {})),
    ['filling', 2], 'Deux joueurs : départ annoncé');
  localSql(local.container, `update learning.live_matches set filled_at = now() - interval '15 seconds' where id = '${room159.id}';`);
  assert.equal((await post(`/learning/live/matches/${room159.id}/wait`, eva.token, {})).status, 'started', 'La course part');
  const race159 = await api(`/learning/live/matches/${room159.id}/race`, eva.token);
  const finnRace159 = await api(`/learning/live/matches/${room159.id}/race`, finn.token);
  assert.deepEqual(race159.round.items.map((item) => [item.id, item.word, item.context]),
    finnRace159.round.items.map((item) => [item.id, item.word, item.context]), 'Même lettre et mêmes colonnes pour tous');
  assert.ok(race159.round.items.every((item) => !('grid' in item)) && !('grid' in race159), 'Course sans les mots acceptés');
  localSql(local.container, `update learning.live_matches set starts_at = starts_at - interval '30 seconds' where id = '${room159.id}';
    update learning.game_rounds set started_at = started_at - interval '30 seconds' where match_id = '${room159.id}';`);
  const raceKey159 = key159(race159.round.id);
  const [live1, live2] = race159.round.items.map((item) => raceKey159.get(item.id));
  const liveWord1 = `${live1.grid.words[0].article} ${live1.grid.words[0].word}`;
  const evaAnswers = [{ itemId: live1.id, answer: liveWord1, atMs: 10_000 },
    { itemId: live2.id, answer: live2.grid.words[0].word, atMs: 20_000 }];
  const moving159 = await post(`/learning/live/matches/${room159.id}/progress`, eva.token, { answers: evaAnswers });
  assert.deepEqual([moving159.runners.find((runner) => runner.me)?.answered, moving159.runners.every((runner) => runner.score === 0)],
    [2, true], 'Pendant la course : colonnes remplies seulement, aucun score');
  const evaDone = await post(`/learning/games/rounds/${race159.round.id}/finish`, eva.token,
    { answers: evaAnswers, durationMs: 31_000, clientId: randomUUID() });
  assert.deepEqual([evaDone.correct, evaDone.score], [2, 20], 'Score du jeu seul pour les records');
  const half159 = await api(`/learning/live/matches/${room159.id}/race`, eva.token);
  assert.ok(!half159.over && !('grid' in half159) && half159.runners.every((runner) => runner.score === 0),
    'Un joueur encore en course : scores toujours cachés');
  await post(`/learning/games/rounds/${finnRace159.round.id}/finish`, finn.token,
    { answers: [{ itemId: live1.id, answer: liveWord1, atMs: 15_000 }], durationMs: 31_000, clientId: randomUUID() });
  const end159 = await eventually159(async () => {
    const view = await api(`/learning/live/matches/${room159.id}/race`, eva.token);
    assert.ok(view.over && view.grid, 'Course close, grille de fin');
    return view;
  });
  assert.deepEqual([end159.grid.letter, end159.grid.classic, end159.grid.columns.length, end159.grid.runners.length],
    [race159.round.items[0].context, true, race159.round.items.length, 2], 'Grille de fin : barème classique entre deux joueurs');
  const [first159, second159] = end159.grid.runners;
  assert.deepEqual([first159.me, first159.score, second159.me, second159.score], [true, 25, false, 5],
    'Mot partagé : 5 points chacun ; seul à trouver : 20 points');
  assert.deepEqual(first159.cells.slice(0, 2).map((mark) => [mark.itemId, mark.word, mark.points, mark.reason]),
    [[live1.id, liveWord1, 5, 'shared'], [live2.id, `${live2.grid.words[0].article} ${live2.grid.words[0].word}`, 20, 'alone']],
    'Mot du cours reconnu, jamais le texte écrit');
  assert.deepEqual(second159.cells.slice(0, 2).map((mark) => [mark.word, mark.points, mark.reason]),
    [[liveWord1, 5, 'shared'], [null, 0, 'none']], 'Colonne sans mot : 0 point');
  assert.deepEqual(end159.runners.map((runner) => [runner.me, runner.score]), [[true, 25], [false, 5]],
    'Classement de la partie au barème classique');

  // 7. Défi de l'équipe : aperçu de Stadt, Land, Fluss (colonne · lettre) et de Conjugaison, 2 tableaux au moins.
  v7Chief(true);
  const slfPreview = await post('/learning/daily-challenges/admin/preview', chief.token, { levels: ['A1'], game: 'categories', length: 'normal' });
  const slfDraft = slfPreview.drafts.find((draft) => draft.levelCode === 'A1');
  assert.ok(slfDraft?.id && slfDraft.game === 'categories' && slfDraft.items.length === 5 && slfDraft.minimum === 4
    && slfDraft.items.every((item) => / · [A-Z]$/.test(item.label)), 'Aperçu : chaque colonne avec sa lettre');
  const preview159 = await post('/learning/daily-challenges/admin/preview', chief.token, { levels: ['A1'], game: 'conjugation', length: 'short' });
  const draft159 = preview159.drafts.find((draft) => draft.levelCode === 'A1');
  assert.ok(draft159?.id && draft159.game === 'conjugation', 'Aperçu du défi « Conjugaison »');
  assert.deepEqual([draft159.items.length, draft159.minimum], [2, 2], 'Défi court : 2 tableaux, 2 au moins');
  assert.ok(draft159.items.every((item) => item.label && item.detail), 'Aperçu : le titre du tableau et les formes à trouver');
  const send159 = (removed, status) => post('/learning/daily-challenges/admin', chief.token, { batchId: preview159.batchId,
    drafts: [{ id: draft159.id, removed: draft159.items.slice(0, removed).map((item) => item.key) }], opensAt: null,
    durationMinutes: 120 }, status);
  assert.equal((await send159(1, 409)).message, 'Gardez au moins 2 tableaux dans ce défi.');
  const sent159 = (await send159(0, 201)).challenges;
  assert.deepEqual([sent159.length, sent159[0].game, sent159[0].itemCount, sent159[0].status], [1, 'conjugation', 2, 'open'],
    'Défi de l’équipe ouvert');
  const teamRound159 = await post(`/learning/daily-challenges/${sent159[0].id}/play`, finn.token, { clientId: randomUUID() }, 201);
  assert.deepEqual([teamRound159.game, teamRound159.items.length], ['conjugation', 2], 'Les tableaux du défi');
  const teamTable159 = key159(teamRound159.id).get(teamRound159.items[0].id);
  const teamCheck159 = await table159(finn, teamRound159.id, teamTable159.id, exact159(teamTable159));
  assert.ok(teamCheck159.correct && teamCheck159.cells.every((cell) => cell.correct), 'Défi : tableau corrigé case par case');
  assert.equal((await post(`/learning/daily-challenges/admin/${sent159[0].id}/cancel`, chief.token, {})).status, 'cancelled');
  v7Chief(false);

  console.log(`✓ Jeux de grille (EVO-159) : Stadt, Land, Fluss (lettre ${letter159}, ${columns159} colonnes, ${slfDone.score}/`
    + `${slfDone.maxScore} : sans article ni umlaut, article faux signalé, autre lettre refusée, réponses possibles), `
    + `Conjugaison ${conjDone.score}/${conjDone.maxScore} et Déclinaison ${declDone.score}/${declDone.maxScore} sur tout le `
    + `niveau A1 (cases sans réponse, correction case par case, politesse, 404, 400, 409) ; record, historique, classement de `
    + `la classe, défi en différé ; partie rapide en direct (scores cachés, barème classique 25 contre 5) ; défi de l’équipe `
    + `(aperçu, minimum, partie, annulation)`);
}

// --- Jeux de lettres et lexique LinguaKlar (EVO-160) : Moisson de mots, Mot-fleuve, Lettres mêlées, mots signalés ------
// Deux élèves A1 (parcours ouvert, objectif suivi) et un administrateur sans droit. Les trois jeux à l'accueil et sur tout
// le niveau A1 (lexique des cours publiés). Moisson : 9 lettres, 120 s, jamais les mots acceptés ; mot accepté sans tenir
// compte des majuscules, article facultatif, déjà trouvé, trop court, lettres absentes (rien de gardé), mot inconnu gardé
// et signalable ; score du serveur et tous les mots possibles à la fin. « Ce mot existe » : partie terminée d'abord, mot
// vraiment refusé, une fois, sens de 140 caractères au plus, signalements restants du jour. Équipe : droit « Quiz
// LinguaKlar » (403 sans), « À traiter », lexique par niveau (recherche, masquer et rétablir un mot des cours), mot de
// l'équipe ajouté, modifié, masqué, rétabli ; file des signalements, accepté (avis « Mot accepté », scores inchangés) et
// refusé avec motif (avis « Mot signalé non retenu ») ; signalements décidés anonymes ; journal. Mot-fleuve (10 par
// lettre, 30 pour le plus long, temps écoulé) et Lettres mêlées (deux essais, je passe) ; partie rapide en direct de la
// Moisson (avis avec le nom du jeu, mêmes lettres, points des mots trouvés) ; défi de l'équipe (aperçu, envoi, partie,
// annulation). Le corrigé est lu en base (jamais servi par l'API) ; les mots créés par la recette sont effacés à la fin.
{
  const games160 = ['letters', 'longest', 'anagrams'];
  const names160 = { letters: 'Moisson de mots', longest: 'Mot-fleuve', anagrams: 'Lettres mêlées' };
  const wait160 = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const eventually160 = async (check) => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await check();
      } catch (error) {
        if (attempt >= 20) throw error;
        await wait160(300);
      }
    }
  };
  /** Corrigé d'une manche, lu en base : identifiant → élément (lettres du tirage, mots acceptés `grid.words`). */
  const key160 = (roundId) => new Map(JSON.parse(localQuery(local.container, `select items::text from learning.game_rounds
    where id = '${roundId}';`)).map((item) => [item.id, item]));
  /** Points de la Moisson selon la longueur ; Mot-fleuve : 10 par lettre, 30 de plus pour le plus long. */
  const harvest160 = (word) => (word.length >= 9 ? 100 : [0, 0, 0, 10, 20, 30, 40, 60, 80][word.length]);
  const longest160 = (words) => words.reduce((best, entry) => (entry.word.length > best.word.length ? entry : best));
  /** Mot proposé (450 ms d'écart au moins : la manche n'est pas « trop rapide »). */
  const say160 = async (learner, roundId, itemId, word, status = 200) => {
    await wait160(450);
    return post(`/learning/games/rounds/${roundId}/answers`, learner.token, { itemId, word }, status);
  };
  /** Mots inventés formés avec les lettres du tirage (a à z seulement), absents des mots acceptés. */
  const unknown160 = (context, words) => {
    const letters = [...context];
    const known = new Set(words.map((entry) => entry.word.toLowerCase()));
    const found = [];
    for (const step of [2, 1, 4]) {
      for (let start = 0; start < letters.length; start++) {
        const word = [0, 1, 2, 3].map((index) => letters[(start + index * step) % letters.length]).join('');
        if (/^[a-z]{4}$/.test(word) && !/(ae|oe|ue|ss)/.test(word) && !known.has(word) && !found.includes(word)) found.push(word);
      }
    }
    return found;
  };
  const ines = await v4Learner('lk-160-ines');
  const jule = await v4Learner('lk-160-jule');
  for (const account of [ines, jule]) {
    await v7Path(account, 'A2');
    localSql(local.container, `insert into tracking.goals (enrollment_id, learner_id, level_code, last_activity_at)
      values (gen_random_uuid(), '${account.id}', 'A1', now());`);
  }

  // 1. Accueil : les trois jeux, possibles sur tout le niveau A1.
  const overview160 = await api('/learning/games', ines.token);
  assert.ok(games160.every((game) => overview160.games.some((summary) => summary.game === game)),
    'Les trois jeux de lettres à l’accueil des jeux');
  assert.equal(overview160.level?.levelCode, 'A1');
  assert.ok(games160.every((game) => overview160.level.games.includes(game)),
    `Jeux de lettres du niveau A1 : ${overview160.level.games.filter((game) => games160.includes(game)).join(', ') || 'aucun'}`);

  // 2. Moisson de mots sur tout le niveau : neuf lettres, 120 s, les mots possibles comptés mais jamais servis.
  const harvestStart = Date.now();
  const harvest = await post('/learning/games/letters/rounds', ines.token, { clientId: randomUUID(), source: 'level' }, 201);
  const draw160 = harvest.items[0];
  assert.deepEqual([harvest.game, harvest.status, harvest.timeLimitSeconds, harvest.items.length],
    ['letters', 'open', 120, 1], 'Moisson de mots : un tirage, 120 s');
  assert.ok(/^[a-zäöüß]{9}$/.test(draw160.context ?? '') && draw160.goal >= 6 && !('grid' in draw160),
    `Neuf lettres (${draw160.context}), ${draw160.goal} mots possibles, jamais les mots acceptés`);
  const possible160 = key160(harvest.id).get(draw160.id).grid.words;
  assert.equal(possible160.length, draw160.goal, 'Mots possibles : ceux du lexique formés avec le tirage');
  const word1 = longest160(possible160);
  const word2 = possible160.find((entry) => entry.word.toLowerCase() !== word1.word.toLowerCase());
  const typed1 = word1.word === word1.word.toLowerCase()
    ? word1.word.charAt(0).toUpperCase() + word1.word.slice(1) : word1.word.toLowerCase();
  const typed2 = word2.article ? `${word2.article} ${word2.word}` : word2.word;
  const [invented1, invented2] = unknown160(draw160.context, possible160);
  assert.ok(invented1 && invented2, 'Deux mots inventés avec les lettres du tirage');
  const absent160 = [...'bcdfghjklmnpqrstvwxyz'].find((letter) => !draw160.context.includes(letter));
  const said1 = await say160(ines, harvest.id, draw160.id, typed1);
  assert.deepEqual([said1.correct, said1.word?.status, said1.word?.points], [true, 'accepted', harvest160(word1.word)],
    `Mot accepté sans tenir compte des majuscules (${typed1})`);
  assert.equal((await say160(ines, harvest.id, draw160.id, word1.word)).word?.status, 'found', 'Déjà trouvé : rien de plus');
  assert.equal((await say160(ines, harvest.id, draw160.id, 'ab')).word?.status, 'short', 'Moins de 3 lettres');
  assert.equal((await say160(ines, harvest.id, draw160.id, absent160.repeat(3))).word?.status, 'letters',
    'Lettres absentes du tirage');
  const said2 = await say160(ines, harvest.id, draw160.id, typed2);
  assert.deepEqual([said2.correct, said2.word?.points], [true, harvest160(word2.word)], `Article facultatif (${typed2})`);
  const unknownSaid = await say160(ines, harvest.id, draw160.id, invented1);
  assert.deepEqual([unknownSaid.correct, unknownSaid.word?.status, unknownSaid.word?.points, unknownSaid.word?.reportable],
    [false, 'unknown', 0, true], 'Mot inconnu : gardé, signalable');
  await say160(ines, harvest.id, draw160.id, invented2);
  assert.equal((await post(`/learning/games/rounds/${harvest.id}/word-reports`, ines.token,
    { itemId: draw160.id, word: invented1 }, 409)).message, 'Terminez d’abord la partie.');
  const harvestDone = await post(`/learning/games/rounds/${harvest.id}/finish`, ines.token,
    { answers: [], durationMs: Date.now() - harvestStart, clientId: randomUUID() });
  const harvestScore = harvest160(word1.word) + harvest160(word2.word);
  assert.deepEqual([harvestDone.correct, harvestDone.total, harvestDone.score], [2, draw160.goal, harvestScore],
    'Moisson : deux mots trouvés, score du serveur');
  assert.ok(!harvestDone.flags.includes('too_fast'), `Manche comptée (${harvestDone.flags.join(', ') || 'sans drapeau'})`);
  const harvestDetail = harvestDone.details[0];
  assert.ok(harvestDetail.reportable === true && harvestDetail.answers.length === draw160.goal
    && harvestDetail.answers.filter((answer) => answer.found).length >= 2, 'Fin : tous les mots possibles, les trouvés marqués');
  assert.ok(harvestDetail.words.some((proposal) => proposal.text === invented1 && proposal.status === 'unknown'
    && proposal.reportable === true), 'Fin : le mot refusé, signalable');

  // 3. « Ce mot existe » : mot vraiment refusé, une fois, sens court ; signalements restants du jour.
  const reportPath = `/learning/games/rounds/${harvest.id}/word-reports`;
  const meaning160 = 'Mot de la recette (sens proposé).';
  const report1 = await post(reportPath, ines.token, { itemId: draw160.id, word: invented1, meaning: meaning160 }, 201);
  assert.deepEqual([report1.word, report1.status, report1.itemId], [invented1, 'pending', draw160.id], 'Mot signalé');
  assert.equal((await post(reportPath, ines.token, { itemId: draw160.id, word: invented1 }, 409)).message,
    'Vous avez déjà signalé ce mot : l’équipe LinguaKlar le relit.');
  assert.equal((await post(reportPath, ines.token, { itemId: draw160.id, word: typed1 }, 409)).message,
    'Ce mot n’a pas été refusé dans cette partie.');
  assert.equal((await post(reportPath, ines.token, { itemId: 'belote', word: invented2 }, 404)).message,
    'Case introuvable dans cette partie.');
  assert.equal((await post(reportPath, ines.token, { itemId: draw160.id, word: invented2, meaning: 'a'.repeat(141) }, 400)).message,
    'Le sens : 140 caractères au plus.');
  await post(reportPath, ines.token, { itemId: draw160.id, word: invented2 }, 201);
  const reports160 = await api(reportPath, ines.token);
  assert.deepEqual([reports160.left, reports160.reports.map((item) => item.word).sort()], [8, [invented1, invented2].sort()],
    'Deux mots signalés, 8 signalements encore possibles aujourd’hui');
  await api(reportPath, jule.token, { status: 404 });
  await post(reportPath, jule.token, { itemId: draw160.id, word: invented1 }, 404);

  // 4. Équipe : droit « Quiz LinguaKlar », « À traiter », lexique du niveau, mot des cours masqué puis rétabli.
  const plain160 = await createStaff('lk-160-admin', 'admin');
  v7Chief(true);
  assert.equal((await api('/learning/lexicon?level=A1', plain160.token, { status: 403 })).message,
    'Le lexique LinguaKlar demande le droit « Quiz LinguaKlar ».');
  await api('/learning/lexicon/reports', ines.token, { status: 403 });
  await put(`/admin/users/${plain160.id}/rights`, chief.token, { rights: [...adminDefaults, 'quizzes.linguaklar'] });
  await eventually160(async () => assert.ok(todoCount(await bell(plain160.token), 'word_reports') >= 2,
    '« À traiter » : les mots signalés'));
  const page160 = await api('/learning/lexicon?level=A1', plain160.token);
  assert.ok(page160.levelCode === 'A1' && page160.total > 0 && page160.pendingReports >= 2
    && page160.levels.some((level) => level.levelCode === 'A1' && level.published), 'Lexique A1 : mots des cours publiés');
  const course160 = page160.words.find((entry) => entry.source === 'course' && entry.state === 'active' && entry.article);
  assert.ok(course160, 'Un nom des cours au lexique A1');
  assert.ok((await api(`/learning/lexicon?level=A1&q=${encodeURIComponent(course160.word)}`, plain160.token)).words
    .some((entry) => entry.word === course160.word && entry.article === course160.article), 'Recherche d’un mot');
  const courseRule = { levelCode: course160.levelCode, word: course160.word, article: course160.article };
  assert.deepEqual((({ source, state }) => [source, state])(await post('/learning/lexicon/course-words', plain160.token,
    { ...courseRule, state: 'hidden' })), ['course', 'hidden'], 'Mot des cours masqué');
  assert.ok((await api(`/learning/lexicon?level=A1&state=hidden&q=${encodeURIComponent(course160.word)}`, plain160.token)).words
    .some((entry) => entry.word === course160.word && entry.state === 'hidden'), 'Filtre « masqués »');
  assert.equal((await post('/learning/lexicon/course-words', plain160.token, { ...courseRule, state: 'active' })).state, 'active',
    'Mot des cours rétabli');

  // 5. Mot de l'équipe : ajouté (201), refusé en double, modifié, masqué, rétabli.
  const added160 = `Probewort${suffix.replace(/\d/g, (digit) => 'ghijklmnop'[digit])}`;
  const team160 = { levelCode: 'A1', word: added160, article: 'das', plural: null, partOfSpeech: 'noun',
    translation: 'le mot de la recette', translationEn: null, themes: [] };
  assert.equal((await post('/learning/lexicon/words', plain160.token, { ...team160, translation: '' }, 400)).message,
    'La traduction française : 1 à 120 caractères.');
  assert.equal((await post('/learning/lexicon/words', plain160.token, { ...team160, partOfSpeech: 'verb' }, 400)).message,
    'Seul un nom a un article.');
  const word160 = await post('/learning/lexicon/words', plain160.token, team160, 201);
  assert.deepEqual([word160.word, word160.article, word160.source, word160.state, word160.levelCode],
    [added160, 'das', 'team', 'active', 'A1'], 'Mot de l’équipe ajouté');
  assert.equal((await post('/learning/lexicon/words', plain160.token, team160, 409)).message,
    'Ce mot est déjà dans le lexique LinguaKlar.');
  assert.equal((await post(`/learning/lexicon/words/${word160.id}`, plain160.token,
    { ...team160, translationEn: 'the test word' })).translationEn, 'the test word', 'Mot de l’équipe modifié');
  assert.equal((await post(`/learning/lexicon/words/${word160.id}/hide`, plain160.token, {})).state, 'hidden');
  assert.equal((await post(`/learning/lexicon/words/${word160.id}/restore`, plain160.token, {})).state, 'active');

  // 6. File des signalements : un mot accepté, l'autre refusé avec un motif ; avis à l'élève, scores inchangés.
  const queue160 = await api('/learning/lexicon/reports', plain160.token);
  const group1 = queue160.pending.find((group) => group.word === invented1);
  const group2 = queue160.pending.find((group) => group.word === invented2);
  assert.ok(group1 && group2, 'Les deux mots signalés dans la file');
  assert.ok(group1.learners === 1 && group1.games.includes('letters') && group1.levelCode === 'A1'
    && group1.meanings.includes(meaning160) && group1.letters.length === 0,
    'Signalement : jeu, niveau, sens (seule la lettre d’une colonne de Stadt, Land, Fluss est montrée, pas le tirage)');
  assert.ok(queue160.reasons.some((reason) => reason.id === 'not_a_word'), 'Motifs de refus');
  const accepted160 = await post(`/learning/lexicon/reports/${group1.id}/accept`, plain160.token, { levelCode: 'A1',
    word: invented1, article: null, plural: null, partOfSpeech: 'other', translation: 'mot de la recette',
    translationEn: 'test word', themes: [] });
  assert.deepEqual([accepted160.status, accepted160.reports, accepted160.word.source, accepted160.word.state],
    ['accepted', 1, 'report', 'active'], 'Mot signalé accepté');
  assert.equal((await post(`/learning/lexicon/reports/${group2.id}/refuse`, plain160.token, { reason: 'bizarre' }, 400)).message,
    'Choisissez le motif du refus.');
  assert.deepEqual((({ status, reports }) => [status, reports])(await post(`/learning/lexicon/reports/${group2.id}/refuse`,
    plain160.token, { reason: 'not_a_word' })), ['refused', 1], 'Mot signalé refusé');
  assert.equal((await post(`/learning/lexicon/reports/${group2.id}/refuse`, plain160.token, { reason: 'not_a_word' }, 409)).message,
    'Ce signalement est déjà décidé.');
  assert.equal(localQuery(local.container, `select count(*) from learning.word_reports
    where lexicon_word_id = '${accepted160.word.id}' and status = 'accepted'
      and learner_id is null and round_id is null and meaning is null;`), '1', 'Signalement décidé : anonyme');
  assert.equal(localQuery(local.container, `select count(*) from learning.word_reports where round_id = '${harvest.id}';`), '0',
    'Plus aucun lien avec la partie de l’élève');
  assert.ok((await api(`/learning/lexicon?level=A1&source=report&q=${encodeURIComponent(invented1)}`, plain160.token)).words
    .some((entry) => entry.word === invented1 && entry.source === 'report'), 'Mot accepté au lexique A1');
  const decided160 = await eventually160(async () => {
    await runJob();
    await runJob('notifications');
    const notices = await v3Notices(ines.token);
    const accepted = notices.find((item) => item.kind === 'game_word_accepted' && item.title === `Mot accepté : « ${invented1} »`);
    const refused = notices.find((item) => item.kind === 'game_word_refused' && item.body.includes(`« ${invented2} »`));
    assert.ok(accepted && refused, 'Avis des deux décisions');
    return { accepted, refused };
  });
  assert.deepEqual([decided160.accepted.body, decided160.accepted.link],
    [`« ${invented1} » compte désormais dans les jeux du niveau A1, dès votre prochaine partie. Les scores déjà enregistrés ne changent pas.`,
      '/espace/jeux'], 'Avis « Mot accepté »');
  assert.deepEqual([decided160.refused.title, decided160.refused.body], ['Mot signalé non retenu',
    `« ${invented2} » n’entre pas dans le lexique LinguaKlar : ce mot n’existe pas.`], 'Avis du refus, avec le motif');
  assert.equal((await api('/learning/games', ines.token)).games.find((summary) => summary.game === 'letters').best?.score,
    harvestScore, 'Record inchangé : le mot accepté ne compte pas après coup');
  assert.equal((await api('/learning/games/history?game=letters', ines.token)).rounds
    .find((item) => item.id === harvestDone.roundId)?.score, harvestScore, 'Score de la manche inchangé');
  await eventually160(async () => {
    await runJob();
    const journal = (await api(`/admin/journal?actorId=${plain160.id}`, chief.token)).entries.map((item) => item.action);
    assert.ok(['learning.lexicon_word_added', 'learning.lexicon_word_hidden', 'learning.word_report_accepted',
      'learning.word_report_refused'].every((action) => journal.includes(action)), `Journal du lexique : ${journal.join(', ')}`);
  });

  // 7. Mot-fleuve (10 par lettre, 30 pour le plus long, temps écoulé) et Lettres mêlées (deux essais, je passe).
  const riverStart = Date.now();
  const river = await post('/learning/games/longest/rounds', ines.token, { clientId: randomUUID(), source: 'level' }, 201);
  assert.ok(river.game === 'longest' && river.items.length >= 3 && river.items.length <= 5
    && river.items.every((item) => /^[a-zäöüß]{9}$/.test(item.context ?? '') && item.goal >= 3 && !('grid' in item)),
  `Mot-fleuve : ${river.items.length} tirages de neuf lettres`);
  const riverKey = key160(river.id);
  const [river1, river2] = river.items;
  const best160 = longest160(riverKey.get(river1.id).grid.words);
  assert.equal(best160.word.length, river1.goal, 'Goal : lettres du plus long mot possible');
  const riverSaid = await say160(ines, river.id, river1.id, best160.word);
  assert.deepEqual([riverSaid.correct, riverSaid.word?.points, Boolean(riverSaid.solution)],
    [true, 10 * best160.word.length + 30, true], 'Le plus long mot : 10 par lettre et 30 de bonus');
  assert.equal((await say160(ines, river.id, river1.id, best160.word, 409)).message, 'Ce tirage a déjà sa réponse.');
  const timedOut = await say160(ines, river.id, river2.id, null);
  assert.deepEqual([timedOut.correct, timedOut.word?.status, timedOut.word?.points], [false, 'pass', 0], 'Temps écoulé : 0 point');
  const riverDone = await post(`/learning/games/rounds/${river.id}/finish`, ines.token,
    { answers: [], durationMs: Date.now() - riverStart, clientId: randomUUID() });
  assert.deepEqual([riverDone.correct, riverDone.score], [1, 10 * best160.word.length + 30], 'Mot-fleuve : score du serveur');

  const mixStart = Date.now();
  const mix = await post('/learning/games/anagrams/rounds', ines.token, { clientId: randomUUID(), source: 'level' }, 201);
  assert.ok(mix.game === 'anagrams' && mix.items.length >= 3 && mix.items.length <= 8 && mix.items.every((item) =>
    /^[a-zäöüß]{4,10}$/.test(item.context ?? '') && item.translation && !('grid' in item)), `Lettres mêlées : ${mix.items.length} mots`);
  const mixKey = key160(mix.id);
  const [mix1, mix2] = mix.items;
  const answer160 = mixKey.get(mix1.id).grid.words[0].word;
  const forms160 = new Set(mixKey.get(mix1.id).grid.words.map((entry) => entry.word.toLowerCase()));
  const lower160 = answer160.toLowerCase();
  const rotated160 = [...Array(lower160.length).keys()].map((at) => lower160.slice(at) + lower160.slice(0, at))
    .find((form) => !forms160.has(form));
  const wrong160 = await say160(ines, mix.id, mix1.id, rotated160);
  assert.deepEqual([wrong160.correct, wrong160.attemptsLeft], [false, 1], 'Premier essai faux : encore un essai');
  const right160 = await say160(ines, mix.id, mix1.id, answer160);
  assert.deepEqual([right160.correct, right160.word?.points, Boolean(right160.solution)], [true, 10, true],
    'Second essai juste : 10 points, le mot montré');
  const passed160 = await say160(ines, mix.id, mix2.id, null);
  assert.deepEqual([passed160.correct, passed160.word?.status, Boolean(passed160.solution)], [false, 'pass', true],
    'Je passe : le mot montré');
  const mixDone = await post(`/learning/games/rounds/${mix.id}/finish`, ines.token,
    { answers: [], durationMs: Date.now() - mixStart, clientId: randomUUID() });
  assert.deepEqual([mixDone.correct, mixDone.score], [1, 10], 'Lettres mêlées : score du serveur');

  // 8. Partie rapide de la Moisson : mêmes lettres pour tous, points des mots trouvés au fil de la course.
  localSql(local.container, `update learning.live_matches set status = 'expired', ended_at = now()
    where status = 'waiting' and game in ('letters', 'longest', 'anagrams');`);
  const room160 = await post('/learning/live/matches', ines.token, { clientId: randomUUID(), game: 'letters' }, 201);
  assert.deepEqual([room160.game, room160.kind, room160.status, room160.raceSeconds, room160.levelCode],
    ['letters', 'quick', 'waiting', 120, 'A1'], 'Partie rapide de Moisson de mots lancée');
  await put('/presence', jule.token, { online: true, active: true }, 204);
  await runJob('notifications');
  const raceLink160 = `/espace/jeux/partie-rapide?invitation=${room160.id}&jeu=letters`;
  assert.ok((await v3Notices(jule.token)).find((item) => item.kind === 'game_match_invite' && item.link === raceLink160)
    ?.body.includes('(Moisson de mots)'), 'Avis « Partie rapide » avec le nom du jeu');
  assert.deepEqual((({ stage, present }) => [stage, present])(await post(`/learning/live/matches/${room160.id}/join`, jule.token, {})),
    ['filling', 2], 'Deux joueurs : départ annoncé');
  localSql(local.container, `update learning.live_matches set filled_at = now() - interval '15 seconds' where id = '${room160.id}';`);
  assert.equal((await post(`/learning/live/matches/${room160.id}/wait`, ines.token, {})).status, 'started', 'La course part');
  const race160 = await api(`/learning/live/matches/${room160.id}/race`, ines.token);
  const juleRace160 = await api(`/learning/live/matches/${room160.id}/race`, jule.token);
  assert.deepEqual(race160.round.items.map((item) => [item.id, item.context]), juleRace160.round.items.map((item) => [item.id,
    item.context]), 'Mêmes lettres pour tous');
  assert.ok(race160.round.items.every((item) => !('grid' in item)), 'Course sans les mots acceptés');
  localSql(local.container, `update learning.live_matches set starts_at = starts_at - interval '30 seconds' where id = '${room160.id}';
    update learning.game_rounds set started_at = started_at - interval '30 seconds' where match_id = '${room160.id}';`);
  const raceWord160 = longest160(key160(race160.round.id).get(race160.round.items[0].id).grid.words);
  assert.equal((await say160(ines, race160.round.id, race160.round.items[0].id, raceWord160.word)).correct, true);
  const moving160 = await api(`/learning/live/matches/${room160.id}/race`, ines.token);
  assert.deepEqual([moving160.runners.find((runner) => runner.me)?.score, moving160.runners.find((runner) => !runner.me)?.score],
    [harvest160(raceWord160.word), 0], 'Pendant la course : les points des mots trouvés');
  await post(`/learning/games/rounds/${race160.round.id}/finish`, ines.token, { answers: [], durationMs: 20_000, clientId: randomUUID() });
  await post(`/learning/games/rounds/${juleRace160.round.id}/finish`, jule.token, { answers: [], durationMs: 20_000, clientId: randomUUID() });
  const end160 = await eventually160(async () => {
    const view = await api(`/learning/live/matches/${room160.id}/race`, ines.token);
    assert.ok(view.over, 'Course close');
    return view;
  });
  assert.deepEqual(end160.runners.map((runner) => [runner.me, runner.score]), [[true, harvest160(raceWord160.word)], [false, 0]],
    'Classement de la partie');

  // 9. Défi de l'équipe : aperçu de la Moisson (lettres, plus long mot, mots possibles), Lettres mêlées envoyé et joué.
  const harvestPreview = await post('/learning/daily-challenges/admin/preview', chief.token, { levels: ['A1'], game: 'letters', length: 'normal' });
  const harvestDraft = harvestPreview.drafts.find((draft) => draft.levelCode === 'A1');
  assert.ok(harvestDraft?.id && harvestDraft.game === 'letters' && harvestDraft.items.length === 1 && harvestDraft.minimum === 1
    && /^([A-ZÄÖÜß] ){8}[A-ZÄÖÜß]$/.test(harvestDraft.items[0].label)
    && /^Le plus long : .+ · \d+ mots? possibles?$/.test(harvestDraft.items[0].detail),
  `Aperçu de la Moisson : ${harvestDraft?.items?.[0]?.label} · ${harvestDraft?.items?.[0]?.detail}`);
  const mixPreview = await post('/learning/daily-challenges/admin/preview', chief.token, { levels: ['A1'], game: 'anagrams', length: 'short' });
  const mixDraft = mixPreview.drafts.find((draft) => draft.levelCode === 'A1');
  assert.deepEqual([mixDraft?.game, mixDraft?.items.length, mixDraft?.minimum], ['anagrams', 5, 3], 'Défi court : 5 mots, 3 au moins');
  const sent160 = (await post('/learning/daily-challenges/admin', chief.token, { batchId: mixPreview.batchId,
    drafts: [{ id: mixDraft.id, removed: [] }], opensAt: null, durationMinutes: 120 }, 201)).challenges;
  assert.deepEqual([sent160.length, sent160[0].game, sent160[0].itemCount, sent160[0].status], [1, 'anagrams', 5, 'open'],
    'Défi de l’équipe ouvert');
  const teamRound160 = await post(`/learning/daily-challenges/${sent160[0].id}/play`, jule.token, { clientId: randomUUID() }, 201);
  assert.deepEqual([teamRound160.game, teamRound160.items.length], ['anagrams', 5], 'Les mots du défi');
  const teamWord160 = key160(teamRound160.id).get(teamRound160.items[0].id).grid.words[0].word;
  assert.equal((await say160(jule, teamRound160.id, teamRound160.items[0].id, teamWord160)).word?.points, 20,
    'Défi : 20 points au premier essai');
  assert.equal((await post(`/learning/daily-challenges/admin/${sent160[0].id}/cancel`, chief.token, {})).status, 'cancelled');
  await put(`/admin/users/${plain160.id}/rights`, chief.token, { rights: adminDefaults });
  await api('/learning/lexicon/reports', plain160.token, { status: 403 });
  v7Chief(false);

  // Mots créés par la recette effacés (le lexique de la recette reste celui des cours).
  localSql(local.container, `delete from learning.lexicon_words where id in ('${word160.id}', '${accepted160.word.id}')
    or (source = 'course' and word = '${course160.word.replace(/'/g, "''")}' and themes = '{}' and state = 'active');`);

  console.log(`✓ Jeux de lettres et lexique LinguaKlar (EVO-160) : Moisson ${harvestDone.score}/${harvestDone.maxScore} `
    + `(tirage ${draw160.context.toUpperCase()}, ${draw160.goal} mots possibles, majuscules et article facultatifs, déjà trouvé, `
    + `trop court, lettres absentes), Mot-fleuve ${riverDone.score} et Lettres mêlées ${mixDone.score} sur tout le niveau A1 ; `
    + `« ce mot existe » (partie terminée, mot refusé, une fois, 8 restants), file de l’équipe (accepté, refusé avec motif, `
    + `anonyme, avis, record inchangé), lexique (recherche, mot des cours masqué et rétabli, mot de l’équipe), droit et journal ; `
    + `partie rapide de la Moisson ; défi de l’équipe (aperçu, envoi, partie, annulation)`);
}

// --- Indisponibilité temporaire d'un service et rattrapage du suivi (DEV-101) ------------------------------

async function control(action, service) {
  const response = await fetch(`http://127.0.0.1:8099/${action}/${service}`, {
    method: 'POST', headers: { 'X-Linguacap-Internal': internalSecret }, signal: AbortSignal.timeout(60_000) });
  assert.ok(response.ok, `${action} ${service} · HTTP ${response.status}`);
}
async function ready(port) {
  for (let attempt = 0; attempt < 120; attempt++) {
    const response = await fetch(`http://127.0.0.1:${port}/q/health/ready`, { signal: AbortSignal.timeout(2_000) }).catch(() => null);
    if (response?.ok) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Le service du port ${port} ne redémarre pas.`);
}
const health = () => json(gateway + '/api/v1/health');
const filesOf = (detail) => detail.activities.flatMap((activity) => activity.placements);

// Médias indisponible : la séance reste lisible, ses supports reviennent avec le service.
const outageSession = a1Worked[0].session.id;
await control('stop', 'media');
assert.equal((await health()).status, 'degraded', 'La sonde signale le service indisponible');
const withoutMedia = await api(`/learning/sessions/${outageSession}`, a1Learner.token);
assert.ok(withoutMedia.activities.length > 0, 'La séance reste lisible sans la médiathèque');
assert.ok(filesOf(withoutMedia).every((placement) => !placement.url), 'Les supports attendent le retour de la médiathèque');
await control('start', 'media');
await ready(8083);
assert.equal((await health()).status, 'ok');
assert.ok(filesOf(await api(`/learning/sessions/${outageSession}`, a1Learner.token)).some((placement) => placement.url),
  'Les supports sont de nouveau servis');

// Apprentissage indisponible pendant le traitement du suivi : l'erreur est signalée, le point de reprise n'avance pas,
// puis les événements produits entre-temps sont rattrapés sans perte.
await runJob();
let outageDetail = null;
let outageLesson = null;
for (const session of a1Replanned.sessions.filter((item) => item.status !== 'completed')) {
  outageDetail = await api(`/learning/sessions/${session.id}`, a1Learner.token);
  outageLesson = outageDetail.activities.find((activity) => activity.kind === 'lesson' && activity.status !== 'completed');
  if (outageLesson) break;
}
assert.ok(outageLesson, 'Une leçon reste à faire pour produire un événement');
await put(`/learning/sessions/${outageDetail.session.id}/activities/${outageLesson.id}/progress`, a1Learner.token, { completed: true });
const learningBefore = sequences('learning');
await control('stop', 'learning');
const syncDuringOutage = await runJob('sync', { allowErrors: true });
assert.ok(syncDuringOutage.errors.learning, 'Le traitement signale le producteur indisponible');
assert.equal(sequences('learning'), learningBefore, 'Le point de reprise n’avance pas pendant l’indisponibilité');
await control('start', 'learning');
await ready(8084);
const caughtUp = await runJob();
assert.deepEqual(caughtUp.errors, {});
assert.ok(caughtUp.imported >= 1, 'Les événements produits avant la coupure sont rattrapés');
assert.equal(checkpoint('learning'), lastEvent('learning'));
// P2 : Évaluations arrêté, la cloche signale les remises indisponibles (jamais comptées 0) et sert les autres comptes.
await control('stop', 'assessment');
try {
  const degradedBell = await api('/notifications/summary', teacher.token);
  assert.deepEqual(degradedBell.unavailable, ['corrections'], 'La cloche signale la source indisponible');
  assert.ok(!degradedBell.todo.some((item) => item.kind === 'corrections'), 'Les remises ne sont jamais comptées 0');
} finally {
  await control('start', 'assessment');
  await ready(8085);
}
assert.deepEqual((await api('/notifications/summary', teacher.token)).unavailable, [], 'La cloche se rétablit avec Évaluations');
// P2 : Catalogue arrêté, la lecture des cartes répond 503 sans suspendre aucune carte ; le jeu revient intact avec lui.
const suspendedCards = () => localQuery(local.container, `select count(*) from learning.review_cards
  where learner_id = '${a1Learner.id}' and state = 'suspended';`);
const cardsBefore = [(await api('/learning/cards/summary', a1Learner.token)).summary.total, suspendedCards()];
await control('stop', 'catalogue');
try {
  await api('/learning/cards', a1Learner.token, { status: 503 });
  assert.equal(suspendedCards(), cardsBefore[1], 'Aucune carte suspendue pendant l’indisponibilité du catalogue');
} finally {
  await control('start', 'catalogue');
  await ready(8082);
}
assert.deepEqual([(await api('/learning/cards/summary', a1Learner.token)).summary.total, suspendedCards()], cardsBefore,
  'Le jeu de cartes revient intact avec le catalogue');
console.log('Recette des indisponibilités réussie · séance lisible sans la médiathèque puis supports rétablis, '
  + 'sonde dégradée puis rétablie, suivi interrompu sans perte puis rattrapé après le retour de l’Apprentissage, '
  + 'cloche signalant les remises indisponibles pendant l’arrêt d’Évaluations, cartes en 503 sans suspension pendant l’arrêt du Catalogue.');

// --- Sauvegarde et restauration (DEV-108) ----------------------------------------------------------------
const { backup } = await import('./backup.mjs');
const { restoreCheck } = await import('./restore-check.mjs');
const backupFolder = join(tmpdir(), `linguacap-sauvegarde-${suffix}`);
const exported = await backup({ out: backupFolder, dbUrl: local.dbUrl, storage: local.api, storageKey: local.secret, log: () => {} });
assert.ok(Object.keys(exported.tables).length >= 20, 'Les tables des six services sont exportées');
assert.ok(exported.tables['learning.sessions'] > 0 && exported.tables['tracking.event_log'] > 0);
assert.ok(exported.storage['linguacap-course'].files >= 400, 'Les médias des parcours sont copiés');
assert.ok(exported.storage['linguacap-productions'].files >= 1, 'Les productions orales sont copiées');
assert.ok(exported.storage['linguacap-resources']?.files >= 2, 'Les fichiers des ressources du professeur sont copiés (vague 3)');
const restoration = restoreCheck(backupFolder);
assert.deepEqual(restoration.problems, [], 'La restauration retrouve chaque table et chaque fichier');
console.log(`Recette de sauvegarde réussie · ${restoration.tables} tables et ${restoration.rows} lignes restaurées à l’identique, `
  + `${exported.storage['linguacap-course'].files + exported.storage['linguacap-productions'].files} fichiers Storage copiés.`);

// --- Navigateur ----------------------------------------------------------------------------------------
if (process.argv.includes('--browser')) {
  const require = createRequire(new URL('../../linguacap-react/package.json', import.meta.url));
  const { chromium, expect } = require('@playwright/test');
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL });
  // Après une connexion par mot de passe, la feuille « Préparer cet appareil » (EVO-078) s'ouvre : vérifiée sur le premier
  // téléphone, puis refermée d'office (« Terminé ») sur toutes les pages, sans rien autoriser.
  // Les fenêtres ouvertes d'office se présentent dans la langue du compte (EVO-070) : elles sont reconnues en français
  // comme en anglais (un compte qui vient de choisir l'anglais accepte les textes en anglais avant son accueil).
  const english = JSON.parse(readFileSync(new URL('../../linguacap-react/src/i18n/en.json', import.meta.url), 'utf8'));
  const inBothLanguages = (scope, role, name) => {
    assert.ok(english[name], `Traduction anglaise manquante : ${name}`);
    return scope.getByRole(role, { name, exact: true }).or(scope.getByRole(role, { name: english[name], exact: true }));
  };
  const deviceSetup = (opened) => inBothLanguages(opened, 'dialog', 'Préparer cet appareil');
  // Clic borné : une feuille qui se retire d'elle-même (verrou, accueil plein écran qui s'ouvre) n'est plus à fermer ; une
  // feuille restée là sans pouvoir être fermée fait échouer l'étape avec sa raison.
  const skipDeviceSetup = (opened) => opened.addLocatorHandler(deviceSetup(opened),
    (sheet) => inBothLanguages(sheet, 'button', 'Terminé').click({ timeout: 10_000 })
      .catch(async (error) => { if (await sheet.isVisible()) throw error; }));
  // Textes juridiques validés (EVO-089) : un compte créé pendant la recette navigateur les accepte d'office (la fenêtre
  // d'acceptation est vérifiée par l'API plus haut et par les tests de l'interface).
  const termsDialog = (opened) => inBothLanguages(opened, 'dialog', 'Conditions d’utilisation et confidentialité');
  // Clic borné et journalisé : un clic qui n'aboutit pas (bouton recouvert, détaché…) échoue avec sa raison au lieu
  // d'attendre sans fin.
  const acceptTerms = (opened) => opened.addLocatorHandler(termsDialog(opened), async (dialog) => {
    opened.journal.push(`${new Date().toISOString()} textes : clic sur « J’accepte » (${opened.url()})`);
    try {
      await inBothLanguages(dialog, 'button', 'J’accepte').click({ timeout: 10_000 });
      opened.journal.push(`${new Date().toISOString()} textes : clic fait`);
    } catch (error) {
      opened.journal.push(`${new Date().toISOString()} textes : clic impossible · ${String(error?.message ?? error).split('\n').slice(0, 12).join(' | ')}`);
      throw error;
    }
  });
  /**
   * Journal de chaque page (erreurs de la console et de la page, requêtes en échec, navigations), affiché quand une
   * étape échoue : le seul témoin d'un écran resté bloqué dans la recette.
   */
  const keepJournal = (opened) => {
    opened.journal = [];
    const note = (line) => { opened.journal.push(`${new Date().toISOString()} ${line}`); if (opened.journal.length > 200) opened.journal.shift(); };
    opened.on('console', (message) => { if (['error', 'warning'].includes(message.type())) note(`console ${message.type()} : ${message.text().slice(0, 300)}`); });
    opened.on('pageerror', (error) => note(`erreur de la page : ${String(error?.message ?? error).slice(0, 300)}`));
    opened.on('requestfailed', (request) => note(`requête en échec : ${request.method()} ${request.url()} · ${request.failure()?.errorText ?? ''}`));
    opened.on('framenavigated', (frame) => { if (frame === opened.mainFrame()) note(`navigation : ${frame.url()}`); });
  };
  /** `terms: false` : la fenêtre des textes juridiques n'est pas acceptée d'office (l'étape la vérifie elle-même). */
  const openPage = async (options, { terms = true } = {}) => {
    const opened = await browser.newPage(options);
    keepJournal(opened);
    if (terms) await acceptTerms(opened);
    await skipDeviceSetup(opened);
    return opened;
  };
  /** Étape navigateur avec diagnostic : en cas d'échec, adresse, journal, fenêtres ouvertes et texte de la page. */
  const diagnosed = async (opened, label, step) => {
    try {
      await step();
    } catch (error) {
      const state = await opened.evaluate(() => ({
        url: window.location.href,
        dialogs: [...document.querySelectorAll('[role="dialog"]')].map((node) => node.getAttribute('aria-label') ?? node.textContent?.slice(0, 80)),
        text: document.body.innerText.slice(0, 1500),
        controller: Boolean(navigator.serviceWorker?.controller),
      })).catch((failure) => ({ unreadable: String(failure) }));
      console.error(`Diagnostic · ${label}\n${JSON.stringify(state, null, 1)}\n${(opened.journal ?? []).join('\n')}`);
      throw error;
    }
  };
  // Les comptes de la recette parlent français (EVO-070) ; la question de langue est vérifiée à part, plus bas.
  localSql(local.container, `update identity.profiles set native_language = 'fr' where native_language is null;`);
  // Et ils ont accepté les textes juridiques en vigueur (sinon leur fenêtre d'acceptation recouvre l'espace).
  localSql(local.container, `insert into identity.terms_acceptances (user_id, document, version)
    select p.id, d.document, '2026-12-26' from identity.profiles p cross join (values ('terms'), ('privacy')) as d (document)
    where p.status = 'active' on conflict do nothing;`);
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await acceptTerms(page);
    await page.goto('http://127.0.0.1:5186/connexion');
    await page.getByLabel('Adresse e-mail').fill(email);
    await page.getByLabel('Mot de passe', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
    // Accueil : prochaine séance, puis message du professeur dans sa rubrique (barre de navigation mobile, libellés
    // courts depuis EVO-061 : « Messages », un compte de non-lus pouvant suivre).
    const mobileNav = page.getByRole('navigation', { name: 'Raccourcis mobiles' });
    await expect(page.getByText('Ma prochaine séance')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('heading', { name: 'Au café' })).toBeVisible();
    const setup = deviceSetup(page);
    await expect(setup).toBeVisible({ timeout: 10_000 });
    await expect(setup.getByText('Notifications', { exact: true })).toBeVisible();
    await setup.getByRole('button', { name: 'Terminé' }).click();
    await expect(setup).toHaveCount(0);
    await skipDeviceSetup(page);
    await mobileNav.getByRole('link', { name: /^Messages/ }).click();
    await expect(page.getByText('Bravo pour cette première séance !')).toBeVisible();
    await mobileNav.getByRole('link', { name: 'Aujourd’hui' }).click();
    await page.getByRole('link', { name: 'Commencer la séance' }).click();
    await expect(page).toHaveURL(/\/espace\/seance\/[0-9a-f-]{36}$/);
    // Leçon : visuel avec son alternative textuelle, audio pilotable, transcription à la demande.
    await expect(page.getByRole('heading', { name: 'Commander au café' })).toBeVisible();
    const picture = page.getByRole('img', { name: 'Une tasse blanche remplie de café posée sur une soucoupe.' });
    await expect(picture).toBeVisible();
    await page.waitForFunction(() => document.querySelector('.pilot-lesson-image')?.naturalWidth > 0
      && [...document.querySelectorAll('audio')].every((audio) => Number.isFinite(audio.duration)));
    await expect(page.getByText('Lire la transcription')).toHaveCount(1);
    await page.getByRole('button', { name: 'J’ai terminé la leçon' }).click();
    await expect(page.getByText('Leçon terminée')).toBeVisible();
    // Exercice : la réponse choisie est sauvegardée et retrouvée après rechargement.
    const saved = page.waitForResponse((response) => response.url().includes('/activities/quiz-la-commande/progress')
      && response.request().method() === 'PUT' && response.ok());
    await page.getByRole('radio', { name: 'Un café' }).check();
    await saved;
    await page.reload();
    await expect(page.getByRole('radio', { name: 'Un café' })).toBeChecked({ timeout: 15_000 });
    // La séance affiche une activité à la fois : son sommaire indique la leçon terminée.
    const steps = page.getByRole('navigation', { name: 'Activités de la séance' });
    await expect(steps.getByRole('button', { name: /^Commander au café.*terminée/ })).toBeVisible();
    await page.getByRole('button', { name: 'Valider mes réponses' }).click();
    await expect(page.getByText('Résultat enregistré · 1 / 1')).toBeVisible();
    await expect(page.getByText('Lire la transcription')).toHaveCount(1);
    await page.getByRole('button', { name: 'Suivant', exact: true }).click();
    await page.getByRole('button', { name: 'J’ai terminé la révision' }).click();
    await expect(page.getByRole('heading', { name: 'Séance terminée. Bravo !' })).toBeVisible();
    console.log('Recette navigateur réussie · accueil, séance, visuel, audio, reprise après rechargement et exercice sur mobile.');

    // Fiche du professeur référent : la séance terminée et le résultat apparaissent.
    const teacherPage = await openPage({ viewport: { width: 1280, height: 900 } });
    await teacherPage.goto('http://127.0.0.1:5186/connexion');
    await teacherPage.getByLabel('Adresse e-mail').fill(otherTeacher.email);
    await teacherPage.getByLabel('Mot de passe', { exact: true }).fill(password);
    await teacherPage.getByRole('button', { name: 'Se connecter', exact: true }).click();
    await teacherPage.getByRole('navigation', { name: 'Sections de l’application' }).getByRole('link', { name: 'Mes élèves' })
      .click({ timeout: 15_000 });
    await teacherPage.getByRole('link', { name: 'Voir le suivi de Élève de recette' }).click({ timeout: 15_000 });
    const followUp = teacherPage.getByRole('region', { name: 'Séances', exact: true });
    await expect(followUp.getByText('Séance 1 · Au café')).toBeVisible();
    await expect(followUp.getByText('Terminée', { exact: true })).toBeVisible();
    await expect(followUp.getByText('3 / 3 activités terminées', { exact: false })).toBeVisible();
    console.log('Recette navigateur réussie · fiche élève du professeur référent.');

    const adminPage = await openPage({ viewport: { width: 1280, height: 900 } });
    await adminPage.goto('http://127.0.0.1:5186/connexion');
    await adminPage.getByLabel('Adresse e-mail').fill(admin.email);
    await adminPage.getByLabel('Mot de passe', { exact: true }).fill(password);
    await adminPage.getByRole('button', { name: 'Se connecter', exact: true }).click();
    await adminPage.getByRole('link', { name: 'Utilisateurs' }).click();
    await expect(adminPage).toHaveURL(/\/espace\/utilisateurs$/);
    await expect(adminPage.getByRole('row', { name: /Élève de recette/ })).toBeVisible({ timeout: 15_000 });
    await adminPage.getByRole('button', { name: 'Ouvrir la fiche de Élève de recette' }).click();
    const sheet = adminPage.getByRole('dialog');
    await expect(sheet.getByLabel('Professeur référent')).toHaveValue(otherTeacher.id);
    await expect(sheet.getByRole('listitem').filter({ hasText: 'Recette tiers' })).toContainText('en cours');
    await expect(sheet.getByRole('listitem').filter({ hasText: 'Recette prof' })).toBeVisible();
    await adminPage.keyboard.press('Escape');
    await adminPage.goto('http://127.0.0.1:5186/espace/indicateurs');
    await expect(adminPage.getByText('Objectifs validés à l’échéance', { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(adminPage.getByRole('heading', { name: /Élèves actifs par semaine/ })).toBeVisible();
    await adminPage.goto('http://127.0.0.1:5186/espace/invitations');
    await expect(adminPage.getByRole('row', { name: new RegExp(expiredEmail) })).toBeVisible();
    console.log('Recette navigateur réussie · administration des comptes et des invitations.');

    const editorPage = await openPage({ viewport: { width: 390, height: 844 } });
    await editorPage.goto('http://127.0.0.1:5186/connexion');
    await editorPage.getByLabel('Adresse e-mail').fill(staffEmail);
    await editorPage.getByLabel('Mot de passe', { exact: true }).fill(password);
    await editorPage.getByRole('button', { name: 'Se connecter', exact: true }).click();
    // Éditrice et correctrice : Accueil, Messages, Questions et Corrections en raccourcis ; la médiathèque est sous « Plus ».
    const editorNav = editorPage.getByRole('navigation', { name: 'Raccourcis mobiles' });
    const openFromMore = async (name) => {
      await editorNav.getByRole('button', { name: 'Plus' }).click({ timeout: 15_000 });
      await editorPage.locator('#workspace-navigation').getByRole('link', { name }).click();
    };
    await openFromMore('Médiathèque');
    await expect(editorPage.getByRole('heading', { name: 'Médiathèque' })).toBeVisible();
    await editorPage.getByRole('button', { name: 'Déposer un média' }).click();
    const uploadDialog = editorPage.getByRole('dialog');
    await uploadDialog.getByLabel(/^Fichier/).setInputFiles({ name: 'brezel.png', mimeType: 'image/png', buffer: secondPicture });
    await uploadDialog.getByLabel('Titre').fill('Bretzel du navigateur');
    await uploadDialog.getByLabel('Texte alternatif').fill('Un bretzel photographié de près.');
    await uploadDialog.getByLabel('Source').fill('Recette navigateur');
    await uploadDialog.getByLabel('Licence').fill('CC0 1.0');
    await uploadDialog.getByRole('button', { name: 'Déposer' }).click();
    await expect(editorPage.getByText('« Bretzel du navigateur » est disponible en version 1.')).toBeVisible({ timeout: 15_000 });
    await openFromMore('Catalogue');
    await editorPage.getByRole('link', { name: `Ouvrir ${DEMO} version ${demoNext.number}` }).click();
    await expect(editorPage.getByRole('heading', { name: `${DEMO} · version ${demoNext.number}` })).toBeVisible();
    await expect(editorPage.getByText('Cette version est figée')).toBeVisible();
    await editorPage.getByLabel('Activité à prévisualiser').selectOption({ label: 'Chez le boulanger' });
    await editorPage.getByRole('button', { name: 'Ouvrir l’aperçu élève' }).click();
    const previewDialog = editorPage.getByRole('dialog');
    await expect(previewDialog.getByRole('img', { name: 'Un bretzel doré.' })).toBeVisible({ timeout: 15_000 });
    await editorPage.keyboard.press('Escape');
    console.log('Recette navigateur réussie · dépôt avec progression depuis la médiathèque et aperçu élève dans l’éditeur, sur mobile.');

    const examPage = await openPage({ viewport: { width: 390, height: 844 } });
    await examPage.goto('http://127.0.0.1:5186/connexion');
    await examPage.getByLabel('Adresse e-mail').fill(examLearner.email);
    await examPage.getByLabel('Mot de passe', { exact: true }).fill(password);
    await examPage.getByRole('button', { name: 'Se connecter', exact: true }).click();
    await expect(examPage.getByText('Ma prochaine séance')).toBeVisible({ timeout: 15_000 });
    await examPage.goto(`http://127.0.0.1:5186/espace/evaluation/${examGoal.id}/final`);
    await expect(examPage.getByRole('heading', { name: `Examen blanc ${DEMO}` })).toBeVisible({ timeout: 15_000 });
    await expect(examPage.getByRole('heading', { name: 'Commander à l’oral' })).toBeVisible();
    await expect(examPage.getByText('Déposer un fichier').first()).toBeVisible();
    await expect(examPage.getByText('Tentative 1')).toBeVisible();
    await expect(examPage.getByText('À consolider')).toBeVisible();
    const typed = examPage.waitForResponse((response) => response.url().includes(`/assessments/exams/${retry.id}/answers`) && response.ok());
    await examPage.getByLabel('Votre texte').fill('Ich hätte gern einen Kaffee.');
    await typed;
    console.log('Recette navigateur réussie · nouvelle tentative de l’examen blanc, sauvegarde de l’écrit et historique sur mobile.');

    // Séance A1 réelle : textes de leçon et d'exercice, illustrations décrites, sons lisibles, sur mobile.
    const contentPage = await openPage({ viewport: { width: 390, height: 844 } });
    await contentPage.goto('http://127.0.0.1:5186/connexion');
    await contentPage.getByLabel('Adresse e-mail').fill(a1Learner.email);
    await contentPage.getByLabel('Mot de passe', { exact: true }).fill(password);
    await contentPage.getByRole('button', { name: 'Se connecter', exact: true }).click();
    await expect(contentPage.getByText('Ma prochaine séance')).toBeVisible({ timeout: 15_000 });
    const shown = a1Worked.find((session) => session.activities.some((activity) => activity.kind === 'exercise')) ?? a1Worked[0];
    await contentPage.goto(`http://127.0.0.1:5186/espace/seance/${shown.session.id}`);
    // Une activité à la fois : chacune s'ouvre depuis le sommaire de la séance, avec ses textes, images et sons.
    const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const contentSteps = contentPage.getByRole('navigation', { name: 'Activités de la séance' });
    for (const activity of shown.activities) {
      await contentSteps.getByRole('button', { name: new RegExp('^' + escape(activity.title)) }).click({ timeout: 15_000 });
      await expect(contentPage.getByRole('heading', { name: activity.title, exact: true })).toBeVisible({ timeout: 15_000 });
      // Le rendu enrichi découpe les lignes (articles, répliques) : on retrouve leurs premiers mots dans l'ordre.
      const firstLine = activity.lesson?.description?.split(/\r?\n/).find((line) => line.trim().length > 12)?.trim();
      const words = firstLine?.match(/[\p{L}\p{N}]+/gu)?.slice(0, 4) ?? [];
      if (words.length) await expect(contentPage.locator('main')).toContainText(new RegExp(words.map(escape).join('[^\\p{L}\\p{N}]*'), 'u'));
      const picture = activity.placements.find((placement) => placement.usage === 'illustration' && !placement.decorative && !placement.questionId);
      if (picture) await expect(contentPage.getByRole('img', { name: picture.alt }).first()).toBeVisible();
      if (activity.placements.some((placement) => placement.usage === 'audio')) await expect(contentPage.locator('audio').first()).toBeAttached();
    }
    console.log('Recette navigateur réussie · séance A1 importée : textes de leçon et d’exercice, illustrations et sons sur mobile.');

    // Incrément Parcours : accueil complet d'un élève autonome, questionnaire d'un nouveau professeur, décision de contrat.
    const signIn = async (viewport, accountEmail, handlers) => {
      const signedIn = await openPage({ viewport }, handlers);
      await signedIn.goto('http://127.0.0.1:5186/connexion');
      await signedIn.getByLabel('Adresse e-mail').fill(accountEmail);
      await signedIn.getByLabel('Mot de passe', { exact: true }).fill(password);
      await signedIn.getByRole('button', { name: 'Se connecter', exact: true }).click();
      return signedIn;
    };
    const phone = { width: 390, height: 844 };

    // Langue de l'interface (EVO-070) : un nouveau compte la choisit avant son espace ; en anglais, l'espace est traduit.
    const polyglot = await createAccount('navigateur-langue', 'learner', null);
    localSql(local.container, `update identity.profiles set native_language = null where id = '${polyglot.id}';`);
    const choosing = await signIn(phone, polyglot.email);
    await expect(choosing.getByRole('heading', { name: 'Choisissez votre langue' })).toBeVisible({ timeout: 15_000 });
    await choosing.getByRole('button', { name: /^English/ }).click();
    // L'espace se recharge en anglais : la fenêtre des textes (« Terms of use and privacy ») est acceptée d'office, puis
    // seulement l'accueil s'ouvre (EVO-093 : il ne s'ouvre plus derrière la fenêtre des textes).
    await expect(choosing).toHaveURL(/\/espace\/accueil\/langue$/, { timeout: 15_000 });
    await expect(choosing.locator('html')).toHaveAttribute('lang', 'en');
    await expect(choosing.getByRole('button', { name: english['Choisir cette langue'] })).toBeVisible({ timeout: 15_000 });
    const polyglotProfile = await api('/me', polyglot.token);
    assert.deepEqual([polyglotProfile.nativeLanguage, polyglotProfile.termsPending], ['en', false],
      'Langue choisie et textes acceptés en anglais avant l’accueil');
    await choosing.close();
    console.log('Recette navigateur réussie · question de langue à la première connexion, espace en anglais.');

    // (a) Élève autonome sans parcours : l'espace l'envoie vers l'accueil, de la langue au départ, sur mobile.
    const newcomer = await createAccount('navigateur-autonome', 'learner', null);
    const welcome = await signIn(phone, newcomer.email);
    await expect(welcome).toHaveURL(/\/espace\/accueil\/langue$/, { timeout: 15_000 });
    await expect(welcome.getByRole('navigation', { name: 'Étapes de l’accueil' })).toBeVisible();
    await expect(welcome.getByRole('radio', { name: /^Anglais/ })).toBeDisabled();
    await expect(welcome.getByRole('radio', { name: /^Allemand/ })).toBeChecked();
    await welcome.getByRole('button', { name: 'Choisir cette langue' }).click();
    await expect(welcome).toHaveURL(/\/espace\/accueil\/test$/, { timeout: 15_000 });
    await welcome.getByRole('button', { name: 'Commencer le test' }).click();
    // Banque de recette : huit questions par palier, « richtig » est la bonne réponse.
    const answerTier = async (choice) => {
      for (let number = 1; number <= 8; number++) {
        await expect(welcome.locator('.pt-count')).toHaveText(`Question ${number}/8`, { timeout: 15_000 });
        await welcome.getByText(choice, { exact: true }).click();
      }
    };
    await answerTier('richtig');
    await welcome.getByRole('button', { name: 'Valider le palier A1' }).click();
    await expect(welcome.getByRole('heading', { name: 'Bravo, vous passez au palier A2' })).toBeVisible({ timeout: 15_000 });
    await welcome.getByRole('button', { name: 'Commencer le palier A2' }).click();
    await answerTier('Je ne sais pas');
    await welcome.getByRole('button', { name: 'Valider le palier A2' }).click();
    await expect(welcome).toHaveURL(/\/espace\/accueil\/niveau$/, { timeout: 15_000 });
    await expect(welcome.getByRole('heading', { name: 'A1 · Découverte', level: 2 })).toBeVisible();
    await welcome.getByRole('button', { name: 'Choisir mon objectif' }).click();
    await expect(welcome).toHaveURL(/\/espace\/accueil\/objectif$/);
    // Vague 3 (EVO-019) : équivalences du niveau visé, avec la mention de non-affiliation.
    await expect(welcome.getByText(/^Équivalence indicative/).first()).toBeVisible({ timeout: 15_000 });
    await welcome.getByRole('button', { name: /^3 mois, jusqu’au/ }).click();
    const objective = welcome.getByRole('button', { name: 'Valider mon objectif' });
    await expect(objective).toBeEnabled({ timeout: 15_000 });
    await objective.click();
    await expect(welcome).toHaveURL(/\/espace\/accueil\/jours$/, { timeout: 15_000 });
    await welcome.getByRole('button', { name: 'Voir mon planning' }).click();
    await expect(welcome).toHaveURL(/\/espace\/accueil\/planning$/, { timeout: 15_000 });
    const planned = welcome.getByRole('button', { name: 'Valider mon planning' });
    await expect(planned).toBeEnabled({ timeout: 15_000 });
    await planned.click();
    await expect(welcome).toHaveURL(/\/espace\/accueil\/depart$/, { timeout: 15_000 });
    await expect(welcome.getByRole('heading', { name: 'Bravo Recette, votre parcours est prêt' })).toBeVisible();
    await expect(welcome.getByText('Votre contrat est en vigueur')).toBeVisible();
    const newcomerPath = await api('/learning/path', newcomer.token);
    assert.deepEqual([newcomerPath.status, newcomerPath.startLevel, newcomerPath.targetLevel, newcomerPath.contract.current?.status],
      ['active', 'A1', 'A2', 'accepted'], 'L’accueil démarre le parcours de l’élève autonome');
    await welcome.getByRole('link', { name: 'Aller à mon accueil' }).click();
    await expect(welcome).toHaveURL(/\/espace$/);
    await expect(welcome.getByRole('navigation', { name: 'Raccourcis mobiles' }).getByRole('link', { name: /^Bibliothèque/ })).toBeVisible();
    // Niveaux dynamiques : la bibliothèque ouvre l'onglet B1 publié et montre B2 « Bientôt » tant qu'il est en brouillon,
    // comme un onglet ouvert dès qu'il est publié (phase 2).
    await welcome.getByRole('navigation', { name: 'Raccourcis mobiles' }).getByRole('link', { name: /^Bibliothèque/ }).click();
    await expect(welcome.getByRole('button', { name: /B1/ }).first()).toBeVisible({ timeout: 15_000 });
    if (hasB2) {
      await expect(welcome.getByRole('button', { name: /B2/ }).first()).toBeVisible({ timeout: 15_000 });
      await expect(welcome.locator('.lib-level.is-soon').filter({ hasText: 'B2' })).toHaveCount(0);
    } else {
      await expect(welcome.locator('.lib-level.is-soon').filter({ hasText: 'B2' })).toContainText('Bientôt');
    }
    console.log('Recette navigateur réussie · accueil de l’élève autonome sur mobile : langue, test à paliers, niveau, objectif, jours, planning, '
      + `départ, bibliothèque avec ${hasB2 ? 'les onglets B1 et B2 ouverts' : 'l’onglet B1 et B2 « Bientôt »'}.`);

    // (b) Nouveau professeur : les textes juridiques d'abord, puis le questionnaire d'accueil en plein écran jusqu'à
    // « Valider mon profil ». L'accueil est une fenêtre modale ouverte une fois ses données lues, donc après la fenêtre
    // des textes : monté derrière elle, il passait devant et la laissait hors d'atteinte (clic sur « J'accepte »
    // intercepté, étape en échec une fois sur trois). Il n'est plus monté avant l'acceptation : vérifié ici sans
    // acceptation d'office, au rythme d'une personne qui lit avant de cliquer.
    const newTeacher = await createStaff('navigateur-prof', 'teacher');
    assert.equal((await api('/me', newTeacher.token)).termsPending, true, 'Un compte créé après coup doit accepter les textes');
    const questionnaire = await signIn(phone, newTeacher.email, { terms: false });
    const teacherTerms = termsDialog(questionnaire);
    const teacherWelcome = questionnaire.getByRole('dialog', { name: 'Accueil professeur' });
    await diagnosed(questionnaire, 'textes juridiques du nouveau professeur', async () => {
      await expect(teacherTerms).toBeVisible({ timeout: 15_000 });
      await questionnaire.waitForTimeout(2_500);
      await expect(teacherWelcome).toHaveCount(0);
      await expect(deviceSetup(questionnaire)).toHaveCount(0);
      await teacherTerms.getByRole('button', { name: 'J’accepte' }).click({ timeout: 10_000 });
      await expect(teacherTerms).toHaveCount(0, { timeout: 15_000 });
    });
    assert.equal((await api('/me', newTeacher.token)).termsPending, false, 'L’acceptation du nouveau professeur est enregistrée');
    await diagnosed(questionnaire, 'accueil du nouveau professeur', async () => {
      await expect(teacherWelcome.getByRole('heading', { name: 'Bienvenue Recette !' })).toBeVisible({ timeout: 15_000 });
      // « Préparer cet appareil » (connexion par mot de passe) attend la fin de l'accueil au lieu de s'ouvrir par-dessus.
      await questionnaire.waitForTimeout(2_000);
      await expect(deviceSetup(questionnaire)).toHaveCount(0);
    });
    await questionnaire.getByRole('button', { name: 'Commencer', exact: true }).click();
    await expect(questionnaire.getByRole('heading', { name: 'Quelles langues enseignez-vous ?' })).toBeVisible();
    await expect(questionnaire.getByRole('checkbox', { name: /^Allemand/ })).toBeChecked();
    await questionnaire.getByRole('button', { name: 'Continuer', exact: true }).click();
    await questionnaire.getByRole('radio', { name: /Je souhaite accueillir de nouveaux élèves/ }).check();
    await questionnaire.getByRole('button', { name: 'Continuer', exact: true }).click();
    await questionnaire.getByRole('radio', { name: /LinguaKlar construit mes cours/ }).check();
    await questionnaire.getByRole('button', { name: 'Continuer', exact: true }).click();
    await questionnaire.getByRole('checkbox', { name: /^B1/ }).check();
    for (let question = 0; question < 4; question++) await questionnaire.getByRole('button', { name: 'Continuer', exact: true }).click();
    await expect(questionnaire.getByRole('heading', { name: 'Tout est prêt ?' })).toBeVisible();
    await questionnaire.getByRole('button', { name: 'Valider mon profil' }).click();
    await expect(questionnaire.getByRole('heading', { name: 'Tout est prêt ?' })).toBeHidden({ timeout: 15_000 });
    const savedProfile = (await api('/me', newTeacher.token)).teacherProfile;
    assert.ok(savedProfile.onboardedAt, 'Le questionnaire est enregistré');
    // Niveaux proposés par défaut : ceux dont le parcours est publié (A1, A2, B1, puis B2).
    assert.deepEqual([savedProfile.languages, savedProfile.levels], [['de'], publishedCodes]);
    assert.equal(savedProfile.acceptingNewStudents, true);
    assert.equal(savedProfile.courseCreationMode, 'linguacap');
    console.log('Recette navigateur réussie · questionnaire d’accueil d’un nouveau professeur sur mobile.');

    // (c) Professeur référent : décision d'un contrat en attente depuis la rubrique « Contrats ».
    const contractLearner = await createAccount('navigateur-suivi', 'learner', teacher.id);
    localSql(local.container, `update identity.profiles set language_id = 'de' where id = '${contractLearner.id}';`);
    const contractTest = await post('/assessments/placements', contractLearner.token, { declaredBeginner: true }, 201);
    let contractPath = await post('/learning/paths', contractLearner.token,
      { placementAttemptId: contractTest.id, targetLevel: 'A1', startDate: inDays(1), targetDate: inDays(121) }, 201);
    const contractProposal = await put(`/learning/paths/${contractPath.id}/availability`, contractLearner.token, { days: fiveDays(45) });
    contractPath = await post(`/learning/paths/${contractPath.id}/proposal/validate`, contractLearner.token, { number: contractProposal.number });
    assert.equal(contractPath.contract.pending?.status, 'pending_teacher');
    const referent = await signIn({ width: 1280, height: 900 }, teacher.email);
    await referent.getByRole('navigation', { name: 'Sections de l’application' }).getByRole('link', { name: /^Contrats/ })
      .click({ timeout: 15_000 });
    await expect(referent.getByRole('heading', { name: 'Contrats', exact: true })).toBeVisible({ timeout: 15_000 });
    await referent.getByRole('region', { name: 'Contrats à valider' })
      .getByRole('button', { name: 'Examiner le contrat de Recette navigateur-suivi' }).click({ timeout: 15_000 });
    await referent.getByRole('button', { name: 'Valider le contrat' }).click();
    await expect(referent.getByText('Contrat de Recette navigateur-suivi validé', { exact: false })).toBeVisible({ timeout: 15_000 });
    const decided = await api('/learning/path', contractLearner.token);
    assert.deepEqual([decided.contract.current?.number, decided.contract.current?.status, decided.contract.engaged], [1, 'accepted', true]);
    console.log('Recette navigateur réussie · décision de contrat par le professeur référent.');

    // P2 « Pédagogie et Échanges » sur mobile, chaque écran à 390 px sans défilement horizontal : espace exercices, cloche
    // et son compteur, envoi d'un message, question sous un bloc de leçon, page profil, puis carte révisée.
    const noSideScroll = async (target, screen) => {
      const { scroll, width } = await target.evaluate(() => ({
        scroll: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth), width: document.documentElement.clientWidth }));
      assert.ok(scroll <= width, `${screen} : aucun défilement horizontal à 390 px (${scroll} px pour ${width} px)`);
    };
    const app = (path) => `http://127.0.0.1:5186${path}`;
    const fromTeacher = 'Message du navigateur : pensez au Perfekt avec sein.';
    await post(`/messages/threads/${p2Learner.id}/teacher`, teacher.token, { text: fromTeacher, clientId: randomUUID() }, 201);
    const p2Page = await signIn(phone, p2Learner.email);
    await expect(p2Page).toHaveURL(/\/espace/, { timeout: 15_000 });

    // Espace exercices : séries par compétence, recommandations et certification de la banque d'essai.
    const p2Practice = await api('/learning/practice?level=A1', p2Learner.token);
    await p2Page.goto(app('/espace/exercices/a1'));
    await expect(p2Page.getByRole('heading', { name: 'Exercices', exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(p2Page.getByRole('heading', { name: 'S’entraîner par compétence' })).toBeVisible({ timeout: 15_000 });
    await expect(p2Page.getByRole('heading', { name: /^Préparer une certification/ })).toBeVisible();
    if (p2Practice.recommendations.length) await expect(p2Page.getByRole('heading', { name: 'Recommandé pour vous' })).toBeVisible();
    await noSideScroll(p2Page, 'Espace exercices');

    // Cloche : compteur égal au résumé, panneau « À traiter » avec le message non lu, qui mène à la messagerie.
    const p2Summary = await bell(p2Learner.token);
    assert.ok(p2Summary.todo.some((item) => item.kind === 'messages'), 'Le message du professeur attend l’élève');
    const bellButton = p2Page.getByRole('button', { name: /^Notifications/ });
    await expect(bellButton).toHaveAccessibleName(`Notifications, ${p2Summary.total} nouvelle${p2Summary.total > 1 ? 's' : ''}`,
      { timeout: 15_000 });
    await expect(p2Page.locator('.ws-bell-count')).toHaveText(p2Summary.total > 9 ? '9+' : String(p2Summary.total));
    await bellButton.click();
    const p2Todo = p2Page.getByRole('dialog', { name: 'Notifications' }).getByRole('list', { name: 'À traiter' });
    await expect(p2Todo.getByRole('link', { name: /^Messages non lus/ })).toBeVisible({ timeout: 15_000 });
    await noSideScroll(p2Page, 'Panneau des notifications');
    await p2Todo.getByRole('link', { name: /^Messages non lus/ }).click();
    await expect(p2Page).toHaveURL(/\/espace\/messages/);

    // Messagerie : le fil non lu du professeur, son message, puis la réponse de l'élève envoyée et reçue.
    await p2Page.getByRole('list', { name: 'Conversations' }).getByRole('button', { name: /non lus?$/ }).first().click({ timeout: 15_000 });
    const conversation = p2Page.getByRole('region', { name: /^Conversation avec / });
    await expect(conversation.getByText(fromTeacher, { exact: true })).toBeVisible({ timeout: 15_000 });
    const p2Reply = 'Merci, je relis la leçon ce soir.';
    const sent = p2Page.waitForResponse((response) => new URL(response.url()).pathname.endsWith(`/messages/threads/${p2Learner.id}/teacher`)
      && response.request().method() === 'POST');
    await p2Page.getByRole('form', { name: /^Écrire à / }).getByRole('textbox', { name: 'Message' }).fill(p2Reply);
    await p2Page.getByRole('button', { name: 'Envoyer', exact: true }).click();
    assert.equal((await sent).status(), 201, 'Le message part du navigateur');
    await expect(conversation.getByText(p2Reply, { exact: true })).toHaveCount(1, { timeout: 15_000 });
    await expect(p2Page.getByText('Non envoyé')).toHaveCount(0);
    assert.ok((await api(`/messages/threads/${p2Learner.id}/teacher`, teacher.token)).messages
      .some((item) => item.text === p2Reply && item.authorRole === 'learner'), 'Le professeur reçoit la réponse');
    await noSideScroll(p2Page, 'Messagerie');

    // Question sous un bloc de leçon : mode question, « ? » du premier passage, envoi ; elle attend sous ce bloc.
    const p2Lesson = activitiesOf(contentA1).find((activity) => activity.kind === 'lesson'
      && (activity.lesson?.description ?? '').split(/\n\s*\n/).some((block) => block.trim().length >= 40));
    const openOnLesson = (await api(`/questions?trackVersionId=${trackA1.versionId}&activityId=${p2Lesson.id}`, p2Learner.token))
      .questions.filter((item) => item.status === 'open').length;
    await p2Page.goto(app(`/espace/bibliotheque/${trackA1.versionId}/${p2Lesson.id}`));
    await expect(p2Page.getByRole('heading', { name: p2Lesson.title, exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(p2Page.getByRole('button', { name: /^Votre question · en attente/ })).toHaveCount(openOnLesson, { timeout: 15_000 });
    const underBlocks = p2Page.locator('.ex-slot').getByRole('button', { name: /^Votre question · en attente/ });
    const underBefore = await underBlocks.count();
    await p2Page.getByRole('button', { name: 'Poser une question', exact: true }).click();
    await p2Page.getByRole('button', { name: /^Poser une question sur ce passage/ }).first().click();
    const askDialog = p2Page.getByRole('dialog', { name: 'Poser une question' });
    await askDialog.getByLabel('Votre question').fill('Que veut dire cette phrase ?');
    const asked = p2Page.waitForResponse((response) => new URL(response.url()).pathname.endsWith('/questions')
      && response.request().method() === 'POST');
    await askDialog.getByRole('button', { name: 'Envoyer', exact: true }).click();
    const askedQuestion = await (await asked).json();
    assert.deepEqual([askedQuestion.anchor?.kind, askedQuestion.status], ['block', 'open'], askedQuestion.message ?? 'Question sur un bloc');
    assert.match(askedQuestion.anchor.ref, /^b:[0-9a-f]{8}$/);
    await expect(underBlocks).toHaveCount(underBefore + 1, { timeout: 15_000 });
    await noSideScroll(p2Page, 'Question sous un bloc');

    // Page profil : présentation modifiée et enregistrée ; chaque onglet sans défilement horizontal.
    await p2Page.goto(app('/espace/profil'));
    await expect(p2Page.getByRole('heading', { name: 'Mon profil', exact: true })).toBeVisible({ timeout: 15_000 });
    const p2Bio = 'Présentation écrite depuis le navigateur.';
    await p2Page.getByLabel(/^Présentation/).fill(p2Bio);
    const savedBio = p2Page.waitForResponse((response) => new URL(response.url()).pathname.endsWith('/me/profile')
      && response.request().method() === 'PUT');
    await p2Page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    assert.equal((await savedBio).status(), 200, 'Le profil est enregistré');
    assert.equal((await api('/me', p2Learner.token)).bio, p2Bio, 'La présentation est enregistrée');
    await noSideScroll(p2Page, 'Profil');
    for (const tab of ['Sécurité', 'Notifications']) {
      await p2Page.getByRole('tab', { name: tab }).click();
      await expect(p2Page.getByRole('tabpanel')).toBeVisible();
      await noSideScroll(p2Page, `Profil, onglet ${tab}`);
    }

    // Carte révisée : séance de cartes, réponse retournée (ou article choisi), note enregistrée.
    const cardsPage = await signIn(phone, a1Learner.email);
    await expect(cardsPage.getByText('Ma prochaine séance')).toBeVisible({ timeout: 15_000 });
    const reviewedBefore = (await api('/learning/cards/summary', a1Learner.token)).summary.reviewedToday;
    await cardsPage.goto(app('/espace/cartes'));
    await expect(cardsPage.getByRole('heading', { name: 'Mes cartes', exact: true })).toBeVisible({ timeout: 15_000 });
    await noSideScroll(cardsPage, 'Mes cartes');
    await cardsPage.getByRole('button', { name: 'Commencer la révision' }).click({ timeout: 15_000 });
    const graded = cardsPage.waitForResponse((response) => /\/learning\/cards\/[0-9a-f-]{36}\/review$/.test(new URL(response.url()).pathname)
      && response.request().method() === 'POST');
    const flip = cardsPage.getByRole('button', { name: 'Voir la réponse' });
    const articles = cardsPage.getByRole('group', { name: 'Choisir l’article' });
    await expect(flip.or(articles)).toBeVisible({ timeout: 15_000 });
    if (await flip.isVisible()) {
      await flip.click();
      await cardsPage.getByRole('button', { name: /^Bien, revient/ }).click();
    } else {
      await articles.getByRole('button').first().click();
    }
    const gradedResponse = await graded;
    assert.equal(gradedResponse.status(), 200, 'La note de la carte est enregistrée');
    assert.equal((await gradedResponse.json()).summary.reviewedToday, reviewedBefore + 1, 'Carte révisée depuis le navigateur');
    await noSideScroll(cardsPage, 'Séance de cartes');
    console.log('Recette navigateur réussie · P2 sur mobile sans défilement horizontal : espace exercices, cloche et compteur, '
      + 'message envoyé, question sous un bloc, profil enregistré et carte révisée.');

    // Vague 3 (1.15.0) à 390 px, sans défilement horizontal : vitrine avec équivalences, inscription jusqu'à la page
    // d'attente, panneau de séance du professeur, signalement depuis une activité, épreuve chronométrée.
    const visitor = await openPage({ viewport: phone });
    await visitor.goto(app('/'));
    await expect(visitor.getByText('Correspondance avec les certificats').first()).toBeVisible({ timeout: 15_000 });
    await noSideScroll(visitor, 'Vitrine, équivalences');
    await visitor.goto(app('/inscription'));
    await expect(visitor.getByRole('heading', { name: 'Rejoignez LinguaKlar.' })).toBeVisible({ timeout: 15_000 });
    await noSideScroll(visitor, 'Inscription');
    // La demande part par l'API (le widget Turnstile charge le script de Cloudflare) ; la page d'attente suit l'activation.
    await json(gateway + '/api/v1/public/signup', { method: 'POST', body: v3.pendingSignup, status: 202 });
    await followInvitation(v3.pendingSignup.email);
    const pendingPage = await signIn(phone, v3.pendingSignup.email);
    await expect(pendingPage.getByText('Votre demande est entre les mains de l’équipe')).toBeVisible({ timeout: 15_000 });
    await noSideScroll(pendingPage, 'Attente de validation');
    const referentPage = await signIn(phone, teacher.email);
    await expect(referentPage).toHaveURL(/\/espace/, { timeout: 15_000 });
    await referentPage.goto(app(`/espace/eleves/${v3.learner.id}?onglet=seances`));
    await referentPage.getByRole('button', { name: /^Ouvrir la séance / }).first().click({ timeout: 15_000 });
    await expect(referentPage.getByRole('dialog', { name: /^Séance du / })).toBeVisible({ timeout: 15_000 });
    await noSideScroll(referentPage, 'Panneau de séance du professeur');
    // Élève avec une langue (la bibliothèque ne sert que la langue de l'élève ; les comptes créés sans langue en sont exclus).
    const reporterPage = await signIn(phone, p2Learner.email);
    await expect(reporterPage).toHaveURL(/\/espace/, { timeout: 15_000 });
    await reporterPage.goto(app(`/espace/bibliotheque/${trackA1.versionId}/a1-hallo-dialog`));
    await expect(reporterPage.locator('#library-activity-title')).toBeVisible({ timeout: 15_000 });
    await reporterPage.getByRole('button', { name: 'Signaler', exact: true }).first().click({ timeout: 15_000 });
    // Mode signalement : bandeau « Signaler un problème » ; « Toute l'activité » ouvre le formulaire.
    await reporterPage.getByRole('status').getByRole('button', { name: 'Toute l’activité' }).click({ timeout: 15_000 });
    await expect(reporterPage.getByRole('dialog', { name: 'Signaler un problème' })).toBeVisible({ timeout: 15_000 });
    await noSideScroll(reporterPage, 'Signalement depuis une activité');
    const examinee = await signIn(phone, v3.learner.email);
    await expect(examinee).toHaveURL(/\/espace/, { timeout: 15_000 });
    await examinee.goto(app(`/espace/evaluation/${v3.examEnrollmentId}/final`));
    await examinee.getByRole('button', { name: /^Commencer l’épreuve Lesen/ }).click({ timeout: 15_000 });
    const confirm = examinee.getByRole('dialog', { name: /^Commencer l’épreuve/ });
    // Le bouton de la confirmation lance le chronomètre (StartSectionDialog, exams-passage.tsx).
    await confirm.getByRole('button', { name: 'Démarrer le chronomètre' }).click();
    await expect(examinee.getByRole('timer')).toBeVisible({ timeout: 15_000 });
    await noSideScroll(examinee, 'Épreuve chronométrée');
    console.log('Recette navigateur réussie · vague 3 sur mobile sans défilement horizontal : vitrine et équivalences, inscription, '
      + 'page d’attente, panneau de séance du professeur, signalement depuis une activité, épreuve chronométrée.');
    // Vague 4 (1.16.0) à 390 px, sans défilement horizontal : examen blanc (épreuve chronométrée, pause, résultat), certificat
    // visé à l'accueil, espace du suiveur et son fil, annuaire et demande de suivi.
    const mockTaker = await signIn(phone, v4.mockBrowser.email);
    await expect(mockTaker).toHaveURL(/\/espace/, { timeout: 15_000 });
    await mockTaker.goto(app(`/espace/exercices/a1/blancs/${encodeURIComponent(v4.mockBrowser.key)}`));
    await mockTaker.getByRole('button', { name: /^Commencer / }).first().click({ timeout: 15_000 });
    await mockTaker.getByRole('dialog', { name: /^Commencer l’épreuve/ }).getByRole('button', { name: 'Démarrer le chronomètre' }).click();
    await expect(mockTaker.getByRole('timer').first()).toBeVisible({ timeout: 15_000 });
    await noSideScroll(mockTaker, 'Épreuve d’examen blanc');
    // Première épreuve remise par l'API : l'écran de pause compte le temps avant l'épreuve suivante.
    const mockOpen = (await api('/assessments/mock-exams?level=A1', v4.mockBrowser.token)).open;
    const mockRunning = (await api(`/assessments/mock-exams/${mockOpen.id}`, v4.mockBrowser.token)).sections
      .find((item) => item.status === 'running');
    await api(`/assessments/mock-exams/${mockOpen.id}/sections/${mockRunning.section}/submit`, v4.mockBrowser.token,
      { method: 'POST', body: {}, headers: { 'Idempotency-Key': randomUUID() } });
    await mockTaker.reload();
    await expect(mockTaker.getByRole('heading', { name: /^(Pause|Dernière épreuve : l’oral)$/ })).toBeVisible({ timeout: 15_000 });
    await noSideScroll(mockTaker, 'Pause entre deux épreuves');
    const mockReader = await signIn(phone, v4.mockResult.email);
    await expect(mockReader).toHaveURL(/\/espace/, { timeout: 15_000 });
    await mockReader.goto(app(`/espace/exercices/a1/blancs/${encodeURIComponent(v4.mockResult.key)}?tentative=${v4.mockResult.id}`));
    await expect(mockReader.locator('#mk-verdict-title')).toBeVisible({ timeout: 15_000 });
    await noSideScroll(mockReader, 'Résultat d’examen blanc');
    // Accueil d'un élève placé (débutant déclaré) : « Viser un certificat » montre les certificats du niveau.
    const goalSetter = await signIn(phone, v4.goalSetter.email);
    await expect(goalSetter).toHaveURL(/\/espace\/accueil\//, { timeout: 15_000 });
    await goalSetter.goto(app('/espace/accueil/niveau'));
    await goalSetter.getByRole('button', { name: 'Choisir mon objectif' }).click({ timeout: 15_000 });
    await expect(goalSetter).toHaveURL(/\/espace\/accueil\/objectif$/, { timeout: 15_000 });
    await goalSetter.getByRole('radiogroup', { name: 'Type d’objectif' }).getByRole('radio', { name: 'Viser un certificat' })
      .click({ timeout: 15_000 });
    await expect(goalSetter.getByRole('group', { name: 'Certificats de niveau A1' })).toBeVisible({ timeout: 15_000 });
    await noSideScroll(goalSetter, 'Accueil, certificat visé');
    // Suiveur : accueil, synthèse de l'élève suivi, messagerie avec son seul fil.
    const followerPage = await signIn(phone, v4.follower.email);
    await expect(followerPage).toHaveURL(/\/espace/, { timeout: 15_000 });
    await expect(followerPage.getByText(v4.follower.learnerName).first()).toBeVisible({ timeout: 15_000 });
    await noSideScroll(followerPage, 'Accueil du suiveur');
    await followerPage.goto(app(`/espace/suivi/${v4.follower.learnerId}`));
    await expect(followerPage.getByRole('heading', { level: 1, name: v4.follower.learnerName })).toBeVisible({ timeout: 15_000 });
    await noSideScroll(followerPage, 'Synthèse du suiveur');
    await followerPage.goto(app('/espace/messages'));
    await followerPage.getByRole('list', { name: 'Conversations' }).getByRole('button').first().click({ timeout: 15_000 });
    // Le texte figure aussi dans l'aperçu de la liste, masquée sur mobile quand le fil est ouvert : lu dans le fil.
    await expect(followerPage.getByRole('region', { name: /^Conversation avec/ }).getByText(v4.follower.note))
      .toBeVisible({ timeout: 15_000 });
    await noSideScroll(followerPage, 'Fil du suiveur');
    // Annuaire : fiche du professeur, demande de suivi envoyée, bandeau « Ma demande de suivi ».
    const seekerPage = await signIn(phone, v4.directorySeeker.email);
    await expect(seekerPage).toHaveURL(/\/espace/, { timeout: 15_000 });
    await seekerPage.goto(app('/espace/professeurs'));
    await expect(seekerPage.getByRole('heading', { name: 'Trouver un professeur' })).toBeVisible({ timeout: 15_000 });
    await noSideScroll(seekerPage, 'Annuaire des professeurs');
    // Carte (article « Fiche de … ») : son bouton « Voir la fiche de … » ouvre la fiche complète.
    await seekerPage.getByRole('button', { name: new RegExp(`^Voir la fiche de ${v4.directoryTeacherName}`) }).first().click({ timeout: 15_000 });
    await seekerPage.getByRole('button', { name: 'Demander un suivi' }).first().click({ timeout: 15_000 });
    await expect(seekerPage.getByRole('dialog', { name: 'Demander un suivi' })).toBeVisible({ timeout: 15_000 });
    await noSideScroll(seekerPage, 'Demande de suivi');
    await seekerPage.getByRole('button', { name: 'Envoyer la demande' }).click();
    await expect(seekerPage.getByRole('region', { name: 'Ma demande de suivi' })).toBeVisible({ timeout: 15_000 });
    await noSideScroll(seekerPage, 'Demande envoyée');
    assert.equal((await api('/teacher-requests', v4.directorySeeker.token)).requests[0]?.status, 'pending', 'Demande enregistrée');
    console.log('Recette navigateur réussie · vague 4 sur mobile sans défilement horizontal : épreuve d’examen blanc, pause, '
      + 'résultat, certificat visé à l’accueil, espace du suiveur et son fil, annuaire et demande de suivi.');
  } finally {
    await browser.close();
  }
}

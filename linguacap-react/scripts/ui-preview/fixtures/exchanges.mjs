// Échanges (P2, lot F1) : cloche et centre de notifications, messagerie (liste, fil, « Lu »), questions sur un élément
// du cours (sous un bloc, saisie, boîte « Questions » du professeur, réponse) et onglet « Messages » de la fiche élève.
//
// Écrans « echanges-* » : comme 90-contenus-v4.mjs, les réponses viennent du simulateur de l'application
// (src/integration/mock-api.ts et son extension mock-exchanges.ts), chaque écran partant d'un état neuf. Léa
// (« eleve-suivi ») échange avec Marie Weber et a une question répondue sur « Wie war dein Urlaub ? » ; Nora
// (« eleve-parcours ») a un message d'accueil non lu ; Yanis attend une réponse à sa question de grammaire.
//
// Routes par défaut (`api`) : les écrans des autres modules affichent désormais la cloche, la liste des fils et les
// questions ; ce module leur répond avec des données sobres, cohérentes avec 00-core.mjs (Camille Martin, élève de
// Marie Weber, et ses deux messages) pour qu'aucune route d'échange ne soit signalée « non simulée ».
//
//   node scripts/ui-preview/index.mjs echanges-cloche-eleve echanges-question-bloc … --out <dossier>
import { day, messages, profiles } from './00-core.mjs';
import { scenario } from './90-contenus-v4.mjs';

const LEA = '00000000-0000-4000-8000-000000000102';
const A1 = 'b1000000-0000-4000-8000-0000000000a1';
const A2 = 'b1000000-0000-4000-8000-0000000000a2';

const settle = (ms = 900) => async (page) => { await page.waitForTimeout(ms); };
const both = (...actions) => async (page, data) => { for (const action of actions) await action(page, data); };
const mobile = (page) => (page.viewportSize()?.width ?? 1366) <= 620;
const openBell = async (page) => {
  await page.getByRole('button', { name: /^Notifications, \d+ nouvelle/ }).waitFor();
  await page.getByRole('button', { name: /^Notifications/ }).click();
  await page.getByRole('dialog', { name: 'Notifications' }).waitFor();
  await page.waitForTimeout(800);
};
/** Sur mobile, la liste des fils s'affiche seule : on ouvre le premier fil. */
const openFirstThread = async (page) => {
  if (!mobile(page)) return;
  await page.getByRole('list', { name: 'Conversations' }).getByRole('button').first().click();
  await page.waitForTimeout(800);
};
const showAnswer = async (page) => {
  const answer = page.getByText(/Réponse de Marie Weber/).first();
  await answer.waitFor();
  await answer.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 160));
  await page.waitForTimeout(600);
};
const askOnQuestion = async (page) => {
  await page.getByRole('button', { name: 'Poser une question' }).click();
  await page.getByRole('button', { name: /^Poser une question sur cette question/ }).first().click();
  const drawer = page.getByRole('dialog', { name: 'Poser une question' });
  await drawer.getByLabel('Votre question').fill('Pourquoi « heiße » avec ich ? Je confonds avec « heißt ».');
  await drawer.getByText(/Délai de réponse habituel|Votre professeur/).first().waitFor({ timeout: 3_000 }).catch(() => undefined);
  await page.waitForTimeout(500);
};
const reply = async (page) => {
  await page.getByRole('button', { name: 'Répondre' }).first().click();
  await page.getByRole('dialog', { name: /^Répondre à/ }).waitFor();
  await page.waitForTimeout(600);
};
const none = () => undefined;

export const screens = [
  { name: 'echanges-cloche-eleve', role: 'learner', path: '/espace', setup: scenario('eleve-parcours', none, '/espace', openBell) },
  { name: 'echanges-messages-eleve', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace/messages', both(openFirstThread, settle())) },
  { name: 'echanges-question-bloc', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, `/espace/bibliotheque/${A2}/a2-reisen-dialog`, showAnswer) },
  { name: 'echanges-question-saisie', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, `/espace/bibliotheque/${A1}/a1-hallo-grammatik`, askOnQuestion) },
  { name: 'echanges-mes-questions', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace/questions', settle()) },
  { name: 'echanges-prof-accueil', role: 'teacher', path: '/espace', setup: scenario('professeur', none, '/espace', settle(1_200)) },
  { name: 'echanges-prof-cloche', role: 'teacher', path: '/espace', setup: scenario('professeur', none, '/espace', openBell) },
  { name: 'echanges-prof-messages', role: 'teacher', path: '/espace', setup: scenario('professeur', none, '/espace/messages', both(openFirstThread, settle())) },
  { name: 'echanges-prof-questions', role: 'teacher', path: '/espace', setup: scenario('professeur', none, '/espace/questions', settle()) },
  { name: 'echanges-prof-reponse', role: 'teacher', path: '/espace', setup: scenario('professeur', none, '/espace/questions', reply) },
  { name: 'echanges-prof-fiche-messages', role: 'teacher', path: '/espace', setup: scenario('professeur', none, `/espace/eleves/${LEA}?onglet=messages`, settle()) },
  { name: 'echanges-notifications', role: 'teacher', path: '/espace', setup: scenario('professeur', none, '/espace/notifications', settle(1_200)) },
  { name: 'echanges-admin-messages', role: 'admin', path: '/espace', setup: scenario('admin', none, '/espace/messages', both(openFirstThread, settle())) },
];

// ---------------------------------------------------------------------------------------------------------------------
// Routes par défaut des autres écrans
// ---------------------------------------------------------------------------------------------------------------------

const learner = profiles.learner;
const teacher = profiles.teacher;
const TEAM = 'L’équipe LinguaKlar';
const staffMessages = messages.map((message) => ({
  id: message.id, authorId: teacher.id, authorRole: 'teacher', authorName: teacher.displayName, text: message.text,
  sentAt: message.sentAt, alertId: null,
}));
const learnerMessage = { id: 'm3', authorId: learner.id, authorRole: 'learner', authorName: learner.displayName,
  text: 'Merci ! Je rattrape « Ma famille » demain soir.', sentAt: day(0, 8), alertId: null };
const conversation = [...staffMessages, learnerMessage];

function thread(role, channel) {
  const learnerView = role === 'learner';
  const list = channel === 'teacher' ? conversation : [];
  const last = list.at(-1);
  const counterpart = !learnerView ? { id: learner.id, name: learner.displayName, role: 'learner', photoUrl: null }
    : channel === 'team' ? null : { id: teacher.id, name: teacher.displayName, role: 'teacher', photoUrl: null };
  const writable = learnerView || (channel === 'teacher' ? role === 'teacher' : role === 'admin');
  return {
    learnerId: learner.id, learnerName: learner.displayName, learnerPhotoUrl: null, channel,
    title: learnerView ? (channel === 'team' ? TEAM : teacher.displayName) : learner.displayName, counterpart,
    lastMessage: last ? { id: last.id, authorRole: last.authorRole, preview: last.text.slice(0, 140), sentAt: last.sentAt } : null,
    unread: role === 'teacher' && channel === 'teacher' ? 1 : 0, canWrite: writable,
    readOnlyReason: writable ? null : 'L’administration lit ce fil sans y écrire : l’élève échange avec son professeur ou son correcteur.',
  };
}
const view = (role, message) => ({
  ...message, mine: role === 'learner' ? message.authorRole === 'learner' : message.authorId === profiles[role]?.id,
  readByOther: message.authorRole !== 'learner',
});
function summary(role) {
  const todo = role === 'teacher' ? [{ kind: 'messages', count: 1, link: '/espace/messages' }] : [];
  const unreadUpdates = role === 'learner' ? 1 : 0;
  return { total: todo.reduce((sum, item) => sum + item.count, 0) + unreadUpdates, todo, unreadUpdates, unavailable: [], checkedAt: day(0, 9) };
}
const notices = (role) => (role === 'learner'
  ? [{ id: 'n1', kind: 'grading_mission', title: 'Votre mission a été corrigée', body: 'Marie Weber a laissé un commentaire.', link: '/espace/resultats', learnerId: learner.id, createdAt: day(-1, 17), readAt: null }]
  : [{ id: 'n2', kind: 'planning_updated', title: 'Camille Martin a modifié son planning', body: 'Ses séances suivent désormais ce changement.', link: `/espace/eleves/${learner.id}`, learnerId: learner.id, createdAt: day(-1, 12), readAt: day(-1, 13) }]);

export function api(role, method, rawPath, body) {
  const [path] = rawPath.split('?');
  if (path === '/notifications/summary') return summary(role);
  if (path === '/notifications' && method === 'GET') return { items: notices(role), nextBefore: null };
  if (path === '/notifications/read') return { unreadUpdates: 0 };
  if (path === '/notifications/settings') return { muted: method === 'PUT' ? body?.muted ?? [] : [] };
  if (path === '/questions' && method === 'GET') return { questions: [] };
  if (path === '/messages/threads') {
    if (role === 'learner') return { threads: [thread(role, 'teacher'), thread(role, 'team')] };
    return { threads: role === 'teacher' || role === 'admin' ? [thread(role, 'teacher')] : [] };
  }
  const match = /^\/messages\/threads\/([^/]+)\/(teacher|reviewer|team)(\/read)?$/.exec(path);
  if (match) {
    const [, , channel, read] = match;
    if (read) return { unread: 0 };
    if (method === 'POST') {
      return { id: `m-${Date.now()}`, authorId: profiles[role]?.id, authorRole: role === 'learner' ? 'learner' : role === 'admin' ? 'admin' : 'teacher',
        authorName: profiles[role]?.displayName, text: body?.text ?? '', sentAt: new Date().toISOString(), alertId: body?.alertId ?? null, mine: true, readByOther: false };
    }
    return { thread: thread(role, channel), messages: (channel === 'teacher' ? conversation : []).map((message) => view(role, message)), nextBefore: null };
  }
  return undefined;
}

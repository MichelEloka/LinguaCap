// Signalements (EVO-048, lot F7) : formulaire depuis une activité (élément choisi au drapeau), depuis un message et depuis
// un écran (menu du compte), « Mes signalements » avec la réponse de l'équipe, file de l'administration (liste et détail).
//
// Écrans « signalements-* » : comme exchanges.mjs, les réponses viennent du simulateur de l'application
// (src/integration/mock-api.ts et son extension mock-reports.ts), chaque écran partant d'un état neuf. Données d'exemple :
// Léa a signalé un passage du dialogue A2 (nouveau), Yanis un son coupé (pris en charge, réponse), Hugo un bouton caché
// sur l'écran du planning (résolu, réponse non vue), Marie Weber une explication de grammaire (nouveau).
//
//   node scripts/ui-preview/index.mjs signalements-activite signalements-file … --out <dossier>
import { scenario } from './90-contenus-v4.mjs';

const A1 = 'b1000000-0000-4000-8000-0000000000a1';

const settle = (ms = 900) => async (page) => { await page.waitForTimeout(ms); };
const mobile = (page) => (page.viewportSize()?.width ?? 1366) <= 620;
const compact = (page) => (page.viewportSize()?.width ?? 1366) <= 980;
const none = () => undefined;

/** Mode signalement, drapeau sur la question « Ich … Jonas », formulaire rempli. */
const reportQuestion = async (page) => {
  await page.getByRole('button', { name: 'Signaler', exact: true }).click();
  await page.getByRole('button', { name: /^Signaler cette question : « Ich … Jonas/ }).click();
  const form = page.getByRole('dialog', { name: 'Signaler un problème' });
  await form.getByLabel('Décrivez le problème').fill('La correction accepte « heißt » avec « ich », alors que la leçon donne « ich heiße ».');
  await page.waitForTimeout(600);
};
/** Mode signalement seul : drapeaux au bord des éléments, barre du bas. */
const flags = async (page) => {
  await page.getByRole('button', { name: 'Signaler', exact: true }).click();
  const flag = page.getByRole('button', { name: /^Signaler cette question/ }).first();
  await flag.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 120));
  await page.waitForTimeout(700);
};
/** Fil de Léa et Marie Weber : menu de la bulle, puis « Signaler ce message ». */
const reportMessage = (open) => async (page) => {
  if (mobile(page)) {
    await page.getByRole('list', { name: 'Conversations' }).getByRole('button').first().click();
    await page.waitForTimeout(700);
  }
  const bubble = page.getByRole('article').filter({ hasText: 'souffle comme un chat' });
  await bubble.hover();
  await bubble.getByRole('button', { name: /^Actions sur le message/ }).click();
  if (open) {
    await page.getByRole('menuitem', { name: 'Signaler ce message' }).click();
    await page.getByRole('dialog', { name: 'Signaler un problème' }).getByLabel('Décrivez le problème').fill('Ce conseil me paraît moqueur.');
  }
  await page.waitForTimeout(600);
};
const reportScreen = async (page) => {
  await page.getByRole('button', { name: /^Compte de / }).click();
  await page.getByRole('menuitem', { name: 'Signaler un problème' }).click();
  await page.getByRole('dialog', { name: 'Signaler un problème' }).getByLabel('Décrivez le problème').fill('Le bouton « Valider » reste grisé après le choix des jours.');
  await page.waitForTimeout(600);
};
/** File : sur mobile, ouvre le signalement de Léa (le bureau ouvre le premier d'emblée). */
const openLea = (always) => async (page) => {
  if (always || compact(page)) {
    await page.getByRole('button', { name: /^Dialogue : « Wie war dein Urlaub/ }).click();
    await page.waitForTimeout(900);
  }
};
const resolveForm = async (page) => {
  await openLea(true)(page);
  await page.getByRole('button', { name: 'Prendre en charge' }).click();
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Résoudre' }).click();
  await page.getByRole('dialog', { name: 'Résoudre le signalement' }).getByLabel('Message au signaleur (facultatif)')
    .fill('Merci Léa : une phrase sur les verbes de déplacement est ajoutée au dialogue.');
  await page.waitForTimeout(600);
};

/** L'équipe répond au signalement de Léa (pour « Mes signalements »). */
async function answered(mock) {
  const admin = mock.as('admin');
  const queue = await admin('/reports?scope=queue&status=new');
  const lea = queue.reports.find((report) => report.target.activityId === 'a2-reisen-dialog');
  await admin(`/reports/${lea.id}/reply`, { method: 'POST', body: { clientId: crypto.randomUUID(),
    text: 'Merci Léa, bien vu : nous ajoutons une phrase sur les verbes de déplacement, qui se conjuguent avec « sein ».' } });
  return lea;
}

export const screens = [
  { name: 'signalements-activite-mode', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, `/espace/bibliotheque/${A1}/a1-hallo-grammatik`, flags) },
  { name: 'signalements-activite', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, `/espace/bibliotheque/${A1}/a1-hallo-grammatik`, reportQuestion) },
  { name: 'signalements-message-menu', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace/messages', reportMessage(false)) },
  { name: 'signalements-message', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace/messages', reportMessage(true)) },
  { name: 'signalements-ecran', role: 'learner', path: '/espace', setup: scenario('eleve-autonome', none, '/espace/bibliotheque', reportScreen) },
  { name: 'signalements-mes', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', answered, '/espace/signalements', settle()) },
  { name: 'signalements-mes-hugo', role: 'learner', path: '/espace', setup: scenario('eleve-autonome', none, '/espace/signalements', settle()) },
  { name: 'signalements-file', role: 'admin', path: '/espace', setup: scenario('admin', none, '/espace/signalements', settle(1_200)) },
  { name: 'signalements-file-detail', role: 'admin', path: '/espace', setup: scenario('admin', none, '/espace/signalements', openLea(true)) },
  { name: 'signalements-file-resolution', role: 'admin', path: '/espace', setup: scenario('admin', none, '/espace/signalements', resolveForm) },
  { name: 'signalements-catalogue', role: 'staff', path: '/espace', setup: scenario('equipe', none, '/espace/signalements', settle(1_200)) },
];

/** Routes par défaut des autres écrans : aucun signalement. */
export function api(role, method, rawPath) {
  const [path] = rawPath.split('?');
  if (path === '/reports' && method === 'GET') return { reports: [], counts: { new: 0, inProgress: 0 } };
  return undefined;
}

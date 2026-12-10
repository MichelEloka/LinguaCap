// Annuaire des professeurs et demandes de suivi (EVO-023, lot F12) : annuaire de l'élève autonome (fiches factuelles, sans
// avis ni tarif), fiche complète, demande avec récapitulatif, demande en attente, refus motivé, professeur trouvé ; côté
// professeur, onglet « Demandes de suivi » de « Mes élèves » (en attente, J+5 en rouge, refus motivé, acceptation), aperçu
// « Ma fiche dans l'annuaire » du profil ; file de l'administration ; panneau « Plus » de l'élève autonome sur mobile.
//
// Écrans « annuaire-* », « demandes-* », « eleves-onglets », « profil-fiche-annuaire » : comme reports.mjs, les réponses
// viennent du simulateur de l'application (src/integration/mock-api.ts et son extension mock-directory.ts), chaque écran
// partant d'un état neuf. Données d'exemple : Hugo Petit (autonome) apprend l'allemand (parcours A1 → A2) ; Camille Martin
// (parcours vers B1) et Théo Garnier ont aussi écrit à Marie Weber.
//
//   node scripts/ui-preview/index.mjs annuaire annuaire-fiche demandes-prof … --out <dossier>
import { scenario } from './90-contenus-v4.mjs';

const MARIE = '00000000-0000-4000-8000-000000000201';
const CAMILLE = '00000000-0000-4000-8000-000000000a01';
const THEO = '00000000-0000-4000-8000-000000000a03';
const HUGO_MESSAGE = 'Bonjour Marie, je pars six mois à Leipzig en septembre pour mon travail. J’aimerais être à l’aise à l’oral d’ici là : '
  + 'deux soirs par semaine et le samedi matin me conviennent.';
const DAY = 86_400_000;

const settle = (ms = 900) => async (page) => { await page.waitForTimeout(ms); };
const mobile = (page) => (page.viewportSize()?.width ?? 1366) <= 620;
const none = () => undefined;
const day = (offset = 0) => { const date = new Date(); date.setDate(date.getDate() + offset); return date.toISOString().slice(0, 10); };
const at = (offset) => new Date(Date.now() + offset).toISOString();

/** Parcours d'allemand de l'élève autonome (Hugo), objectif et rythme donnés. */
async function startPath(mock, targetLevel, targetDate, days) {
  const hugo = mock.as('eleve-autonome');
  const placement = await hugo('/assessments/placements', { method: 'POST', body: { languageId: 'de', declaredBeginner: true } });
  const path = await hugo('/learning/paths', { method: 'POST', body: { placementAttemptId: placement.id, targetLevel, startDate: day(), targetDate } });
  const proposal = await hugo(`/learning/paths/${path.id}/availability`, { method: 'PUT', body: { days } });
  await hugo(`/learning/paths/${path.id}/proposal/validate`, { method: 'POST', body: { number: proposal.number } });
  return path.id;
}

/** Hugo a choisi l'allemand et suit un parcours A1 → A2 (trois séances par semaine). */
async function hugoReady(mock) {
  await mock.as('eleve-autonome')('/me/language', { method: 'PUT', body: { languageId: 'de' } });
  await startPath(mock, 'A2', day(270), [1, 3, 6].map((weekday) => ({ weekday, sessions: 1, minutes: 45 })));
}

/** Hugo a écrit à Marie Weber. */
async function hugoPending(mock) {
  await hugoReady(mock);
  return mock.as('eleve-autonome')('/teacher-requests', { method: 'POST', body: { teacherId: MARIE, message: HUGO_MESSAGE } });
}

/** Marie Weber a refusé : plus de place cette saison. */
async function hugoDeclined(mock) {
  const request = await hugoPending(mock);
  await mock.as('professeur')(`/teacher-requests/${request.id}/decline`, { method: 'POST', body: { reason: 'full',
    message: 'Merci Hugo pour votre message. Mes créneaux du soir sont pris jusqu’en mars ; Anna Keller accueille des débutants.' } });
}

/** Marie Weber a accepté : le contrat en cours lui est soumis. */
async function hugoAccepted(mock) {
  const request = await hugoPending(mock);
  await mock.as('professeur')(`/teacher-requests/${request.id}/accept`, { method: 'POST', body: {} });
}

/**
 * File de Marie Weber : Hugo (aujourd'hui), Camille Martin (il y a cinq jours, réponse attendue : rappel en rouge) et Théo
 * Garnier (hier, sans message ni parcours) ; une demande ancienne de Hugo, refusée, dans l'historique. Le parcours de
 * Camille (vers B1) est d'abord créé par Hugo, puis rattaché à Camille.
 */
async function teacherQueue(mock) {
  await mock.as('eleve-autonome')('/me/language', { method: 'PUT', body: { languageId: 'de' } });
  const camillePath = await startPath(mock, 'B1', day(420), [2, 4].map((weekday) => ({ weekday, sessions: 1, minutes: 60 })));
  const data = mock.state();
  for (const record of [...data.paths.filter((path) => path.id === camillePath), ...data.placements.filter((item) => item.learnerId === '00000000-0000-4000-8000-000000000101')]) {
    record.learnerId = CAMILLE;
  }
  await startPath(mock, 'A2', day(270), [1, 3, 6].map((weekday) => ({ weekday, sessions: 1, minutes: 45 })));
  const hugo = await mock.as('eleve-autonome')('/teacher-requests', { method: 'POST', body: { teacherId: MARIE, message: HUGO_MESSAGE } });
  const { requests } = mock.state().extensions.directory;
  const base = { teacherId: MARIE, languageId: 'de', declineReason: null, declineMessage: null, decidedAt: null, decidedBy: null, handoverAt: null };
  requests.push(
    { ...base, id: crypto.randomUUID(), learnerId: CAMILLE, status: 'pending', createdAt: at(-5 * DAY - 6 * 3_600_000), expiresAt: at(2 * DAY - 6 * 3_600_000),
      message: 'Guten Tag ! Je vise le B1 pour un poste à Vienne l’an prochain. Je cherche surtout quelqu’un pour corriger mes écrits.' },
    { ...base, id: crypto.randomUUID(), learnerId: THEO, status: 'pending', createdAt: at(-DAY - 2 * 3_600_000), expiresAt: at(6 * DAY - 2 * 3_600_000), message: '' },
    { ...base, id: crypto.randomUUID(), learnerId: hugo.learner.id, status: 'declined', createdAt: at(-40 * DAY), expiresAt: at(-33 * DAY),
      decidedAt: at(-38 * DAY), decidedBy: MARIE, declineReason: 'availability', declineMessage: 'Je reviens de congé en novembre.', message: 'Bonjour !' },
  );
  return hugo;
}

/** L'équipe a masqué la fiche de Marie Weber. */
async function marieHidden(mock) {
  await mock.as('admin')(`/admin/teachers/${MARIE}/directory`, { method: 'PUT',
    body: { hidden: true, reason: 'Présentation à reprendre : elle contient un numéro de téléphone.' } });
}

/** Administration : fiche du compte de Marie Weber, section « Annuaire des professeurs » (formulaire de masquage ouvert). */
const adminSheet = (hide) => async (page) => {
  await page.getByRole('button', { name: 'Ouvrir la fiche de Marie Weber' }).click();
  const sheet = page.getByRole('dialog', { name: 'Fiche de Marie Weber' });
  await sheet.getByText('Annuaire des professeurs').scrollIntoViewIfNeeded();
  if (hide) {
    await sheet.getByRole('button', { name: 'Masquer de l’annuaire' }).click();
    await sheet.getByLabel(/Motif du masquage/).fill('Présentation à reprendre : elle contient un numéro de téléphone.');
    await sheet.getByRole('button', { name: 'Masquer la fiche' }).scrollIntoViewIfNeeded();
  }
  await page.waitForTimeout(800);
};

const openSheet = (name) => async (page) => {
  await page.getByRole('button', { name: `Voir la fiche de ${name}` }).click();
  await page.waitForTimeout(900);
};
const openForm = async (page) => {
  await openSheet('Marie Weber')(page);
  await page.getByRole('dialog', { name: 'Marie Weber' }).getByRole('button', { name: 'Demander un suivi' }).click();
  await page.getByRole('dialog', { name: 'Demander un suivi' }).getByLabel(/Votre message/).fill(HUGO_MESSAGE);
  await page.waitForTimeout(700);
};
const morePanel = async (page) => {
  if (mobile(page)) await page.getByRole('navigation', { name: 'Raccourcis mobiles' }).getByRole('button', { name: 'Plus' }).click();
  await page.waitForTimeout(700);
};
const acceptDialog = async (page) => {
  await page.getByRole('article', { name: 'Demande de Hugo Petit' }).getByRole('button', { name: 'Accepter' }).click();
  await page.waitForTimeout(600);
};
const accepted = async (page) => {
  await acceptDialog(page);
  await page.getByRole('button', { name: 'Accepter la demande' }).click();
  await page.waitForTimeout(1_200);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
};
const declineDrawer = async (page) => {
  await page.getByRole('article', { name: 'Demande de Camille Martin' }).getByRole('button', { name: 'Refuser' }).click();
  const drawer = page.getByRole('dialog', { name: 'Refuser la demande' });
  await drawer.getByRole('radio', { name: /ce niveau/ }).check();
  await drawer.getByLabel(/Un mot pour/).fill('Je suis surtout les débutants : Sophie Lambert prépare au B1 et corrige vite.');
  await page.waitForTimeout(700);
};
const scrollToText = (text) => async (page) => {
  await page.getByText(text).first().scrollIntoViewIfNeeded({ timeout: 4_000 }).catch(() => undefined);
  await page.evaluate(() => window.scrollBy(0, -80));
  await page.waitForTimeout(600);
};

export const screens = [
  // Élève autonome
  { name: 'annuaire', role: 'learner', path: '/espace', setup: scenario('eleve-autonome', hugoReady, '/espace/professeurs', settle()) },
  { name: 'annuaire-fiche', role: 'learner', path: '/espace', setup: scenario('eleve-autonome', hugoReady, '/espace/professeurs', openSheet('Marie Weber')) },
  { name: 'annuaire-demande', role: 'learner', path: '/espace', setup: scenario('eleve-autonome', hugoReady, '/espace/professeurs', openForm) },
  { name: 'annuaire-attente', role: 'learner', path: '/espace', setup: scenario('eleve-autonome', hugoPending, '/espace/professeurs', settle()) },
  { name: 'annuaire-attente-autre', role: 'learner', path: '/espace', setup: scenario('eleve-autonome', hugoPending, '/espace/professeurs', openSheet('Anna Keller')) },
  { name: 'annuaire-refus', role: 'learner', path: '/espace', setup: scenario('eleve-autonome', hugoDeclined, '/espace/professeurs', settle()) },
  { name: 'annuaire-accompagne', role: 'learner', path: '/espace', setup: scenario('eleve-autonome', hugoAccepted, '/espace/professeurs', settle()) },
  { name: 'annuaire-sans-langue', role: 'learner', path: '/espace', setup: scenario('eleve-autonome', none, '/espace/professeurs', settle()) },
  { name: 'annuaire-plus', role: 'learner', path: '/espace', setup: scenario('eleve-autonome', hugoReady, '/espace/professeurs', morePanel) },
  // Cartes insérées par F10 : accueil et contrat de l'élève autonome
  { name: 'accueil-trouver-prof', role: 'learner', path: '/espace', setup: scenario('eleve-autonome', hugoReady, '/espace', scrollToText('Être accompagné par un professeur')) },
  { name: 'accueil-demande-envoyee', role: 'learner', path: '/espace', setup: scenario('eleve-autonome', hugoPending, '/espace', scrollToText('Demande envoyée à Marie Weber')) },
  { name: 'contrat-trouver-prof', role: 'learner', path: '/espace', setup: scenario('eleve-autonome', hugoReady, '/espace/contrat', scrollToText('Être accompagné par un professeur')) },
  // Professeur
  { name: 'demandes-prof', role: 'teacher', path: '/espace', setup: scenario('professeur', teacherQueue, '/espace/eleves/demandes', settle(1_200)) },
  { name: 'demandes-historique', role: 'teacher', path: '/espace', setup: scenario('professeur', teacherQueue, '/espace/eleves/demandes', scrollToText('Demandes traitées')) },
  { name: 'demandes-accepter', role: 'teacher', path: '/espace', setup: scenario('professeur', teacherQueue, '/espace/eleves/demandes', acceptDialog) },
  { name: 'demandes-acceptee', role: 'teacher', path: '/espace', setup: scenario('professeur', teacherQueue, '/espace/eleves/demandes', accepted) },
  { name: 'demandes-refus', role: 'teacher', path: '/espace', setup: scenario('professeur', teacherQueue, '/espace/eleves/demandes', declineDrawer) },
  { name: 'eleves-onglets', role: 'teacher', path: '/espace', setup: scenario('professeur', teacherQueue, '/espace/eleves', settle(1_200)) },
  { name: 'profil-fiche-annuaire', role: 'teacher', path: '/espace', setup: scenario('professeur', teacherQueue, '/espace/profil', scrollToText('Ma fiche dans l’annuaire')) },
  { name: 'profil-fiche-masquee', role: 'teacher', path: '/espace', setup: scenario('professeur', marieHidden, '/espace/profil', scrollToText('Ma fiche dans l’annuaire')) },
  // Administration (panneau inséré par F11 dans la fiche d'un compte)
  { name: 'demandes-admin', role: 'admin', path: '/espace', setup: scenario('admin', teacherQueue, '/espace/eleves/demandes', settle(1_200)) },
  { name: 'admin-fiche-annuaire', role: 'admin', path: '/espace', setup: scenario('admin', teacherQueue, '/espace/utilisateurs', adminSheet(false)) },
  { name: 'admin-fiche-masquer', role: 'admin', path: '/espace', setup: scenario('admin', none, '/espace/utilisateurs', adminSheet(true)) },
  { name: 'admin-fiche-masquee', role: 'admin', path: '/espace', setup: scenario('admin', marieHidden, '/espace/utilisateurs', adminSheet(false)) },
];

/** Routes par défaut des autres écrans : aucune. */
export function api() {
  return undefined;
}

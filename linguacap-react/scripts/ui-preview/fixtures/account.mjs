// Comptes et accès (vague 3, lot F5 ; EVO-016 et EVO-049) : vitrine avec l'inscription ouverte et les équivalences,
// inscription en étapes (élève, professeur, récapitulatif, envoi), textes juridiques provisoires, compte en attente de
// validation, suppression programmée, demandes d'inscription et suppressions de l'administration, suppression demandée
// depuis Mon profil, navigation mobile (« Plus » de l'administration), acceptation des textes par un compte existant.
//
// Écrans « comptes-* » : les écrans connectés passent par le simulateur de l'application (src/integration/mock-api.ts et son
// extension mock-account.ts, état neuf à chaque écran) ; les écrans du visiteur, sans session, par les routes publiques de
// 00-core.mjs et `api()` ci-dessous. La vérification anti-robot (script de Cloudflare) est remplacée par un faux widget servi
// localement : aucune requête ne sort vers challenges.cloudflare.com.
//
//   node scripts/ui-preview/index.mjs comptes-inscription-recap comptes-demandes … --out <dossier>
import { freshMock, scenario } from './90-contenus-v4.mjs';

const SENT = 'Si cette adresse peut être utilisée, vous allez recevoir un e-mail pour confirmer votre adresse et choisir votre mot de passe.';

const none = () => undefined;
const settle = (ms = 900) => async (page) => { await page.waitForTimeout(ms); };
const mobile = (page) => (page.viewportSize()?.width ?? 1366) <= 620;

/** Faux widget Turnstile (même API que le script officiel : render, reset, remove), validé après 300 ms. */
const TURNSTILE_STUB = `window.turnstile = {
  render(container, options) {
    const box = document.createElement('div');
    box.style.cssText = 'display:flex;align-items:center;gap:12px;min-height:65px;padding:0 16px;border:1px solid currentColor;border-radius:4px;opacity:.75;font:14px system-ui';
    box.textContent = 'Vérification en cours…';
    container.append(box);
    setTimeout(() => { box.textContent = '✓ Réussi (aperçu, faux widget)'; options.callback('apercu-anti-robot'); }, 300);
    return 'apercu';
  },
  reset() {}, remove() {},
};`;
const stubTurnstile = (page) => page.route('https://challenges.cloudflare.com/**', (route) =>
  route.fulfill({ status: 200, contentType: 'text/javascript', body: TURNSTILE_STUB }));

const next = (page) => page.getByRole('button', { name: /Continuer/ }).click();

/** Étape 1 : profil choisi (élève ou professeur), sans passer à la suite. */
const pickRole = (role) => async (page) => {
  await stubTurnstile(page);
  await page.getByRole('radio', { name: role === 'teacher' ? /J’enseigne/ : /J’apprends une langue/ }).check();
  await page.waitForTimeout(400);
};
/** Étape 2 : langue choisie. */
const pickLanguage = (role) => async (page) => {
  await pickRole(role)(page);
  await next(page);
  await page.getByRole(role === 'teacher' ? 'checkbox' : 'radio', { name: /^Allemand/ }).check();
  await page.waitForTimeout(400);
};
/** Étape 3 : identité (et présentation du professeur). */
const fillIdentity = (role) => async (page) => {
  await pickLanguage(role)(page);
  await next(page);
  if (role === 'teacher') {
    await page.getByLabel('Nom affiché').fill('Sophie Lang');
    await page.getByLabel('Adresse e-mail').fill('sophie.lang@exemple.fr');
    await page.getByLabel('Présentation').fill('Professeure d’allemand en lycée depuis huit ans, je prépare mes élèves au Goethe-Zertifikat.');
    await page.getByLabel('Lien professionnel (facultatif)').fill('https://www.exemple.fr/sophie-lang');
  } else {
    await page.getByLabel('Nom affiché').fill('Nina Keller');
    await page.getByLabel('Adresse e-mail').fill('nina.keller@exemple.fr');
  }
  await page.waitForTimeout(400);
};
/** Étape 4 : récapitulatif, accords cochés, vérification anti-robot réussie. */
const recap = (role, check = true) => async (page) => {
  await fillIdentity(role)(page);
  await next(page);
  if (check) for (const name of [/J’accepte les conditions/, /J’ai lu la politique/, /J’ai au moins 15 ans/]) await page.getByRole('checkbox', { name }).check();
  await page.waitForTimeout(900);
};
const sent = async (page) => {
  await recap('learner')(page);
  await page.getByRole('button', { name: 'Envoyer ma demande' }).click();
  await page.getByRole('heading', { name: 'Vérifiez votre boîte mail' }).waitFor();
  await page.waitForTimeout(600);
};
/**
 * Vitrine : section des langues, niveaux et équivalences de certificats (langues publiques du simulateur, qui portent les
 * `certificates` du contrat 1.15.0, à la place de celles de 00-core.mjs).
 */
const languagesSection = async (page) => {
  const languages = await (await freshMock()).module.mockRequest('/public/languages');
  await page.route('**/api/v1/public/languages', (route) => route.fulfill({ json: languages }));
  // La liste lue au premier affichage est gardée dans sessionStorage : effacée pour relire celle-ci.
  await page.evaluate(() => window.sessionStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#langues').scrollIntoViewIfNeeded();
  await page.waitForTimeout(900);
};

/** Fiche de la demande de Paul Girard (professeur, en attente depuis 16 jours). */
const paulSheet = (reject) => async (page) => {
  await page.getByRole('button', { name: 'Examiner la demande de Paul Girard' }).click();
  const sheet = page.getByRole('dialog', { name: 'Demande de Paul Girard' });
  await sheet.waitFor();
  if (reject) {
    await sheet.getByRole('button', { name: 'Refuser', exact: true }).click();
    await sheet.getByLabel('Motif interne').fill('Profil à compléter : aucune expérience vérifiable.');
    await sheet.getByLabel('Message à la personne (facultatif)').fill('Vous pourrez refaire une demande avec un lien vers votre parcours.');
    await sheet.getByLabel('Message à la personne (facultatif)').scrollIntoViewIfNeeded();
  }
  await page.waitForTimeout(700);
};
/** Fiche de Camille Martin : validation d'une élève avec un professeur référent. */
const camilleSheet = async (page) => {
  await page.getByRole('button', { name: 'Examiner la demande de Camille Martin' }).click();
  const sheet = page.getByRole('dialog', { name: 'Demande de Camille Martin' });
  await sheet.getByRole('radio', { name: 'Avec un professeur' }).click();
  await sheet.getByLabel('Professeur référent').selectOption({ label: 'Marie Weber' });
  await sheet.getByLabel('Professeur référent').scrollIntoViewIfNeeded();
  await page.waitForTimeout(700);
};
/** Fiche de Hugo Petit : formulaire de suppression (dans 14 jours, motif). */
const deletionForm = async (page) => {
  await page.getByRole('button', { name: 'Ouvrir la fiche de Hugo Petit' }).click();
  const sheet = page.getByRole('dialog', { name: 'Fiche de Hugo Petit' });
  await sheet.getByRole('button', { name: 'Supprimer le compte…' }).click();
  await sheet.getByLabel('Motif interne').fill('Demande écrite reçue le 8 décembre.');
  await sheet.getByRole('button', { name: 'Continuer' }).scrollIntoViewIfNeeded();
  await page.waitForTimeout(700);
};
/** Mon profil, Sécurité : tiroir « Supprimer mon compte » rempli. */
const selfDeletion = async (page) => {
  await page.getByRole('button', { name: 'Supprimer mon compte…' }).click();
  const drawer = page.getByRole('dialog', { name: 'Supprimer mon compte' });
  await drawer.getByLabel('Tapez votre adresse e-mail pour confirmer').fill('hugo.petit@exemple.fr');
  await page.waitForTimeout(700);
};
/** Mon profil, Sécurité : cartes « Vos données » et « Supprimer mon compte ». */
const dataCards = async (page) => {
  await page.getByRole('heading', { name: 'Vos données' }).scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
};
/** Navigation mobile : panneau « Plus » ouvert (bureau : barre latérale telle quelle). */
const morePanel = async (page) => {
  if (mobile(page)) await page.getByRole('navigation', { name: 'Raccourcis mobiles' }).getByRole('button', { name: 'Plus' }).click();
  await page.waitForTimeout(700);
};

export const screens = [
  // Visiteur : vitrine, inscription, textes juridiques.
  { name: 'comptes-vitrine', role: 'visitor', path: '/', setup: settle() },
  { name: 'comptes-vitrine-langues', role: 'visitor', path: '/', setup: languagesSection },
  { name: 'comptes-inscription-profil', role: 'visitor', path: '/inscription', setup: pickRole('learner') },
  { name: 'comptes-inscription-langue', role: 'visitor', path: '/inscription', setup: pickLanguage('learner') },
  { name: 'comptes-inscription-prof-langues', role: 'visitor', path: '/inscription', setup: pickLanguage('teacher') },
  { name: 'comptes-inscription-prof', role: 'visitor', path: '/inscription', setup: fillIdentity('teacher') },
  { name: 'comptes-inscription-recap', role: 'visitor', path: '/inscription', setup: recap('learner') },
  { name: 'comptes-inscription-recap-erreurs', role: 'visitor', path: '/inscription', setup: async (page) => {
    await recap('teacher', false)(page);
    await page.getByRole('button', { name: 'Envoyer ma demande' }).click();
    await page.waitForTimeout(500);
  } },
  { name: 'comptes-inscription-envoyee', role: 'visitor', path: '/inscription', setup: sent },
  { name: 'comptes-conditions', role: 'visitor', path: '/conditions', setup: settle() },
  { name: 'comptes-confidentialite', role: 'visitor', path: '/confidentialite', setup: settle() },
  // Comptes restreints : pages d'état sans espace.
  { name: 'comptes-attente', role: 'learner', path: '/espace', setup: scenario('inscription-attente', none, '/espace', settle()) },
  { name: 'comptes-suppression-programmee', role: 'learner', path: '/espace', setup: scenario('suppression-programmee', none, '/espace', settle()) },
  // Administration : demandes d'inscription, suppressions.
  { name: 'comptes-demandes', role: 'admin', path: '/espace', setup: scenario('admin', none, '/espace/utilisateurs?onglet=demandes', settle(1_200)) },
  { name: 'comptes-demande-eleve', role: 'admin', path: '/espace', setup: scenario('admin', none, '/espace/utilisateurs?onglet=demandes', camilleSheet) },
  { name: 'comptes-demande-prof', role: 'admin', path: '/espace', setup: scenario('admin', none, '/espace/utilisateurs?onglet=demandes', paulSheet(false)) },
  { name: 'comptes-demande-refus', role: 'admin', path: '/espace', setup: scenario('admin', none, '/espace/utilisateurs?onglet=demandes', paulSheet(true)) },
  { name: 'comptes-suppressions', role: 'admin', path: '/espace', setup: scenario('admin', none, '/espace/utilisateurs?onglet=suppressions', settle(1_200)) },
  { name: 'comptes-fiche-suppression', role: 'admin', path: '/espace', setup: scenario('admin', none, '/espace/utilisateurs', deletionForm) },
  { name: 'comptes-nav-admin', role: 'admin', path: '/espace', setup: scenario('admin', none, '/espace', morePanel) },
  // Mon profil : export et suppression demandée par la personne.
  { name: 'comptes-profil-donnees', role: 'learner', path: '/espace', setup: scenario('eleve-autonome', none, '/espace/profil?onglet=securite', dataCards) },
  { name: 'comptes-profil-suppression', role: 'learner', path: '/espace', setup: scenario('eleve-autonome', none, '/espace/profil?onglet=securite', selfDeletion) },
  // Textes juridiques des comptes existants (§7.6) : fenêtre d'acceptation (`?textes-a-accepter`, simulateur seulement).
  { name: 'comptes-textes', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace/messages?textes-a-accepter', settle(1_200)) },
];

/**
 * Routes des écrans sans simulateur : demande d'inscription du visiteur (202, réponse identique), et listes vides pour les
 * autres écrans de l'administration (onglets « Demandes d'inscription » et « Suppressions » de la page Utilisateurs).
 */
export function api(role, method, rawPath) {
  const [path] = rawPath.split('?');
  if (path === '/public/signup' && method === 'POST') return { __status: 202, body: { message: SENT } };
  if (path === '/admin/signups' && method === 'GET') return { signups: [] };
  if (path === '/admin/deletions' && method === 'GET') return { deletions: [] };
  if (path === '/me/deletion' && method === 'GET') return { deletion: null };
  return undefined;
}

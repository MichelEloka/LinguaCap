import { expect as baseExpect, test, type Page } from '@playwright/test';

// Comptes (vague 3, lot F5 ; EVO-016 et EVO-049) sur le simulateur (`npm run dev:mock`, port 5191) : vitrine et textes
// juridiques, inscription en étapes (élève, professeur), attente de validation, demandes d'inscription de
// l'administration, suppression programmée (page d'état, export, annulation), suppression demandée depuis Mon profil ou
// programmée par l'administration, navigation (raccourcis mobiles) et affichage à 390 px.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
/**
 * Premier affichage de l'espace : serveur de développement à froid, tous les fichiers servis lus un à un et transformés à la
 * demande, sous la charge des tests parallèles (plus de 15 s observées pour l'espace de l'équipe) ; durée du test en rapport.
 */
const FIRST_LOAD = { timeout: 45_000 };
test.describe.configure({ timeout: 90_000 });

const MOCK_PASSWORD = 'Simulateur2026';
const SENT = 'Si cette adresse peut être utilisée, vous allez recevoir un e-mail pour confirmer votre adresse et choisir votre mot de passe.';
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/**
 * Visiteur sans session : la session simulée (élève autonome par défaut) est fermée à chaque page, sauf `?as=<rôle>` qui
 * ouvre la session de ce rôle (la vitrine et l'inscription renvoient un compte connecté vers son espace).
 */
async function asVisitor(page: Page) {
  await page.addInitScript(() => { if (!/[?&]as=/.test(window.location.search)) window.sessionStorage.setItem('linguacap-mock-sortie', '1'); });
}

async function signupSteps(page: Page, role: RegExp) {
  await page.goto('/inscription');
  await expect(page.getByRole('heading', { name: 'Créer un compte', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: /Continuer/ }).click();
  await expect(page.getByText('Choisissez votre profil.')).toBeVisible();
  await page.getByRole('radio', { name: role }).check();
  await page.getByRole('button', { name: /Continuer/ }).click();
}

test('vitrine : bouton « Créer un compte », pastille sans « sur invitation », équivalences et textes juridiques provisoires', async ({ page }) => {
  await asVisitor(page);
  await page.goto('/?reset=1');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('.home-pill')).not.toContainText('sur invitation');
  await expect(page.locator('.home-hero').getByRole('link', { name: /Créer un compte/ })).toBeVisible();
  await expect(page.locator('.home-hero').getByRole('link', { name: /Se connecter/ })).toBeVisible();
  await expect(page.getByText('Vous avez reçu une invitation ?')).toBeVisible();
  // Correspondance avec les certificats (EVO-019) : bloc repliable fermé, dans la carte de la langue ouverte.
  const correspondence = page.locator('#langues details').filter({ hasText: 'Correspondance avec les certificats' });
  await expect(correspondence).toHaveCount(1);
  await expect(correspondence).not.toHaveAttribute('open', '');

  await page.getByRole('navigation', { name: 'Textes juridiques' }).getByRole('link', { name: 'Conditions d’utilisation' }).click();
  await expect(page).toHaveURL(/\/conditions$/);
  await expect(page.getByRole('heading', { name: 'Conditions d’utilisation', level: 1 })).toBeVisible();
  // Textes validés (EVO-089) : plus de bandeau « provisoire », l'éditeur et son adresse de contact sont nommés.
  await expect(page.getByRole('note', { name: 'Texte provisoire' })).toHaveCount(0);
  await expect(page.getByText(/éditée par Michel Eloka/)).toBeVisible();
  await expect(page.getByText('[à compléter', { exact: false })).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await page.getByRole('link', { name: 'Lire la politique de confidentialité' }).click();
  await expect(page.getByRole('heading', { name: 'Politique de confidentialité', level: 1 })).toBeVisible();
  await expect(page).toHaveTitle(/Politique de confidentialité/);

  await page.goto('/connexion');
  await page.getByRole('link', { name: 'Créer un compte' }).click();
  await expect(page).toHaveURL(/\/inscription$/);
});

test('inscription d’un élève : trois étapes sans langue, contrôles, accords, compte à valider annoncé, réponse identique', async ({ page }) => {
  await asVisitor(page);
  await page.goto('/?reset=1');
  await signupSteps(page, /J’apprends une langue/);
  await expect(page.getByRole('navigation', { name: 'Étapes de l’inscription' }).getByRole('listitem')).toHaveCount(3);
  await expect(page.getByRole('heading', { name: 'Comment vous joindre ?' })).toBeFocused();
  // EVO-149 : la langue ne se choisit plus à l'inscription, une seule fois à l'ouverture de l'espace.
  await expect(page.getByRole('radio', { name: /^Allemand/ })).toHaveCount(0);
  await expect(page.getByText('Votre langue et votre niveau se choisissent une seule fois, à l’ouverture de votre espace.')).toBeVisible();
  await expect(page.getByText('Vous y recevrez le lien pour choisir votre mot de passe.')).toBeVisible();

  await page.getByLabel('Nom affiché').fill('N');
  await page.getByLabel('Adresse e-mail').fill('nina@');
  await page.getByRole('button', { name: /Continuer/ }).click();
  await expect(page.getByText('Indiquez une adresse e-mail valide.')).toBeVisible();
  await expect(page.getByLabel('Adresse e-mail')).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('Nom affiché').fill('  Nina   Keller ');
  await page.getByLabel('Adresse e-mail').fill('Nina.Keller@Exemple.fr');
  await page.getByRole('button', { name: /Continuer/ }).click();

  // Récapitulatif, retour en arrière sans perte, accords obligatoires.
  const recap = page.locator('.acct-recap');
  await expect(recap).toContainText('Élève');
  await expect(recap).not.toContainText('Allemand');
  await expect(recap).toContainText('Nina Keller');
  await expect(recap).toContainText('nina.keller@exemple.fr');
  await page.getByRole('button', { name: /^Modifier : Nom affiché/ }).click();
  await expect(page.getByLabel('Nom affiché')).toHaveValue('  Nina   Keller ');
  await page.getByRole('button', { name: /Continuer/ }).click();
  // Accès immédiat (EVO-095) : la validation par l'équipe et la suppression en cas de refus sont annoncées avant l'envoi.
  await expect(page.getByRole('note').filter({ hasText: 'Votre compte sera ensuite validé par l’équipe LinguaKlar' }))
    .toContainText('S’il n’est pas validé, votre compte sera supprimé avec ses données.');
  await expect(page.getByRole('status', { name: 'Vérification anti-robot réussie' })).toBeVisible();
  await page.getByRole('button', { name: 'Envoyer ma demande' }).click();
  await expect(page.getByText('Acceptez les conditions d’utilisation pour continuer.')).toBeVisible();
  await expect(page.getByText('L’inscription est réservée aux personnes de 15 ans ou plus.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'conditions d’utilisation' })).toHaveAttribute('target', '_blank');
  await page.getByRole('checkbox', { name: /J’accepte les conditions d’utilisation/ }).check();
  await page.getByRole('checkbox', { name: /J’ai lu la politique de confidentialité/ }).check();
  await page.getByRole('checkbox', { name: /J’ai au moins 15 ans/ }).check();
  await page.getByRole('button', { name: 'Envoyer ma demande' }).click();
  await expect(page.getByRole('heading', { name: 'Vérifiez votre boîte mail', level: 1 })).toBeVisible();
  await expect(page.getByText(SENT)).toBeVisible();
  await expect(page.getByText('nina.keller@exemple.fr')).toBeVisible();

  // Une adresse déjà connue reçoit exactement la même réponse (aucune énumération des comptes).
  await signupSteps(page, /J’apprends une langue/);
  await page.getByLabel('Nom affiché').fill('Hugo Petit');
  await page.getByLabel('Adresse e-mail').fill('hugo.petit@exemple.fr');
  await page.getByRole('button', { name: /Continuer/ }).click();
  for (const name of [/J’accepte les conditions/, /J’ai lu la politique/, /J’ai au moins 15 ans/]) await page.getByRole('checkbox', { name }).check();
  await expect(page.getByRole('button', { name: 'Envoyer ma demande' })).toBeEnabled();
  await page.getByRole('button', { name: 'Envoyer ma demande' }).click();
  await expect(page.getByText(SENT)).toBeVisible();
});

test('inscription d’un professeur : ni langues ni présentation, lien https facultatif, demande vue de l’administration', async ({ page }) => {
  await asVisitor(page);
  await page.goto('/?reset=1');
  await page.setViewportSize({ width: 390, height: 844 });
  await signupSteps(page, /J’enseigne/);
  await expect(page.getByRole('heading', { name: 'Comment vous joindre ?' })).toBeVisible();
  // EVO-149 : langues enseignées et présentation se donnent une seule fois, dans le questionnaire du professeur.
  await expect(page.getByRole('checkbox', { name: /^Allemand/ })).toHaveCount(0);
  await expect(page.getByLabel('Présentation')).toHaveCount(0);
  await expect(page.getByText(/Vos langues enseignées et votre présentation se choisissent une seule fois/)).toBeVisible();
  await page.getByLabel('Nom affiché').fill('Sophie Lang');
  await page.getByLabel('Adresse e-mail').fill('sophie.lang@exemple.fr');
  await page.getByLabel('Lien professionnel').fill('http://exemple.fr');
  await page.getByRole('button', { name: /Continuer/ }).click();
  await expect(page.getByText('Le lien doit commencer par https:// (300 caractères au plus).')).toBeVisible();
  await expect(page.getByLabel('Lien professionnel')).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('Lien professionnel').fill('https://www.exemple.fr/sophie-lang');
  await page.getByRole('button', { name: /Continuer/ }).click();
  await expect(page.locator('.acct-recap')).toContainText('Professeur');
  await expect(page.locator('.acct-recap')).toContainText('https://www.exemple.fr/sophie-lang');
  await expect(page.locator('.acct-recap')).not.toContainText('Allemand');
  for (const name of [/J’accepte les conditions/, /J’ai lu la politique/, /J’ai au moins 15 ans/]) await page.getByRole('checkbox', { name }).check();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Envoyer ma demande' }).click();
  await expect(page.getByText(SENT)).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  // L'administration voit la demande « adresse à confirmer » (le simulateur n'envoie aucun courriel).
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/espace/utilisateurs?onglet=demandes&as=admin');
  await page.getByRole('radio', { name: /^Adresse à confirmer/ }).click();
  await expect(page.getByRole('button', { name: 'Examiner la demande de Sophie Lang' })).toBeVisible();
});

test('compte en attente de validation : page d’état sans espace, retrait de la demande', async ({ page }) => {
  await page.goto('/espace?as=inscription-attente&reset=1');
  await expect(page.getByRole('heading', { name: 'Votre demande est entre les mains de l’équipe', level: 1 })).toBeVisible(FIRST_LOAD);
  await expect(page.locator('.acct-summary')).toContainText('Élève');
  await expect(page.locator('.acct-summary')).toContainText('Allemand');
  await expect(page.locator('.acct-summary')).toContainText('camille.martin@exemple.fr');
  await expect(page.getByText('Délai indicatif : quelques jours ouvrés.')).toBeVisible();
  // EVO-149 : la validation par l'équipe et la suppression en cas de refus sont dites clairement.
  await expect(page.getByRole('note').filter({ hasText: 'Votre demande doit être validée par l’équipe LinguaKlar' }))
    .toContainText('Si elle n’est pas validée, votre compte sera supprimé avec ses données. Vous en serez informé par e-mail.');
  // Ni cadre, ni navigation, ni cloche.
  await expect(page.getByRole('navigation', { name: 'Sections de l’application' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Notifications/ })).toHaveCount(0);
  // Une adresse de l'espace mène à la même page.
  await page.goto('/espace/planning');
  await expect(page.getByRole('heading', { name: 'Votre demande est entre les mains de l’équipe' })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Retirer ma demande' }).click();
  const dialog = page.getByRole('dialog', { name: 'Retirer votre demande ?' });
  await dialog.getByRole('button', { name: 'Retirer ma demande' }).click();
  await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
  await expect(page.getByText('Votre demande est retirée et vos informations effacées.')).toBeVisible();
});

test('administration : demandes d’inscription, validation d’un élève puis refus d’un professeur en retard', async ({ page }) => {
  await page.goto('/espace/utilisateurs?as=admin&reset=1');
  const tabs = page.getByRole('tablist', { name: 'Utilisateurs' });
  await expect(tabs.getByRole('tab', { name: 'Comptes' })).toHaveAttribute('aria-selected', 'true', FIRST_LOAD);
  // Les comptes en attente ne sont pas dans la liste des comptes.
  await expect(page.getByRole('button', { name: 'Ouvrir la fiche de Hugo Petit' })).toBeVisible();
  await expect(page.getByRole('row', { name: /Camille Martin/ })).toHaveCount(0);
  await tabs.getByRole('tab', { name: /Demandes d’inscription/ }).click();
  await expect(page).toHaveURL(/onglet=demandes/);
  // Camille, Paul, les comptes invités d'Inès et Sophie, les comptes déjà ouverts de Léon et Mathis (EVO-149).
  await expect(tabs.getByRole('tab', { name: /Demandes d’inscription/ })).toContainText('6');
  const paul = page.getByRole('button', { name: 'Examiner la demande de Paul Girard' });
  await expect(paul).toContainText('En attente depuis 16 jours');

  await page.getByRole('button', { name: 'Examiner la demande de Camille Martin' }).click();
  const sheet = page.getByRole('dialog', { name: 'Demande de Camille Martin' });
  await expect(sheet.getByText('Adresse vérifiée').or(sheet.getByText(/Confirmée/)).first()).toBeVisible();
  await expect(sheet.getByText(/Conditions d’utilisation/)).toContainText('version 2026-12');
  await sheet.getByRole('radio', { name: 'Avec un professeur' }).click();
  await sheet.getByLabel('Professeur référent').selectOption({ label: 'Marie Weber' });
  await sheet.getByLabel('Note interne').fill('Recommandée par Marie Weber.');
  await sheet.getByRole('button', { name: 'Valider l’inscription' }).click();
  await expect(page.getByText('Inscription de Camille Martin validée : le compte est ouvert.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Examiner la demande de Camille Martin' })).toHaveCount(0);

  await paul.click();
  const paulSheet = page.getByRole('dialog', { name: 'Demande de Paul Girard' });
  await expect(paulSheet.getByText('En attente depuis 16 jours')).toBeVisible();
  await expect(paulSheet.getByRole('link', { name: /Lien professionnel/ })).toHaveAttribute('rel', /noopener/);
  await paulSheet.getByRole('button', { name: 'Refuser', exact: true }).click();
  await expect(paulSheet.getByRole('button', { name: 'Refuser la demande' })).toBeDisabled();
  await paulSheet.getByLabel('Motif interne').fill('Profil à compléter : aucune expérience vérifiable.');
  await paulSheet.getByLabel('Message à la personne').fill('Vous pourrez refaire une demande avec un lien vers votre parcours.');
  await paulSheet.getByRole('button', { name: 'Refuser la demande' }).click();
  await page.getByRole('dialog', { name: 'Refuser cette demande ?' }).getByRole('button', { name: 'Refuser' }).click();
  await expect(page.getByText('Demande de Paul Girard refusée.')).toBeVisible();
  // Restent les comptes invités (EVO-134), qui attendent eux aussi la validation.
  await expect(page.getByRole('button', { name: 'Examiner la demande de Inès Bernard' })).toBeVisible();
  await page.getByRole('radio', { name: /^Traitées/ }).click();
  await expect(page.getByRole('button', { name: 'Examiner la demande de Paul Girard' })).toContainText('Refusée');

  // Le compte validé s'ouvre : plus de page d'attente pour Camille.
  await page.goto('/espace?as=inscription-attente');
  await expect(page).toHaveURL(/\/espace/);
  await expect(page.getByRole('heading', { name: 'Votre demande est entre les mains de l’équipe' })).toHaveCount(0);
});

test('suppression programmée : page d’état, compte à rebours, export des données, annulation', async ({ page }) => {
  await page.goto('/espace?as=suppression-programmee&reset=1');
  await expect(page.getByRole('heading', { name: /^Votre compte sera supprimé le / , level: 1 })).toBeVisible(FIRST_LOAD);
  await expect(page.locator('.acct-countdown')).toContainText(/^9|^8/);
  await expect(page.getByText('Ce qui sera effacé')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Sections de l’application' })).toHaveCount(0);

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Télécharger mes données' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^linguaklar-mes-donnees-\d{4}-\d{2}-\d{2}\.json$/);
  const content = JSON.parse(await (await file.createReadStream()).toArray().then((chunks) => Buffer.concat(chunks).toString('utf8')));
  expect(content.profile.email).toBe('theo.garnier@exemple.fr');

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Annuler la suppression' }).click();
  await expect(page.getByText('Suppression annulée : votre compte est de nouveau ouvert.')).toBeVisible();
  await expect(page.getByRole('heading', { name: /^Votre compte sera supprimé/ })).toHaveCount(0);
});

test('Mon profil : export et demande de suppression (adresse saisie, mot de passe vérifié), puis annulation', async ({ page }) => {
  await page.goto('/espace/profil?onglet=securite&as=eleve-autonome&reset=1');
  await expect(page.getByRole('heading', { name: 'Vos données' })).toBeVisible(FIRST_LOAD);
  await page.getByRole('button', { name: 'Supprimer mon compte…' }).click();
  const drawer = page.getByRole('dialog', { name: 'Supprimer mon compte' });
  await expect(drawer.getByText('Ce qui sera effacé')).toBeVisible();
  const confirm = drawer.getByRole('button', { name: 'Supprimer mon compte' });
  await expect(confirm).toBeDisabled();
  await drawer.getByLabel('Tapez votre adresse e-mail pour confirmer').fill('hugo.petit@exemple.fr');
  await drawer.getByLabel('Mot de passe', { exact: true }).fill('mauvais-mot-de-passe');
  await confirm.click();
  await expect(drawer.getByRole('alert')).toBeVisible();
  await drawer.getByLabel('Mot de passe', { exact: true }).fill(MOCK_PASSWORD);
  await confirm.click();
  await expect(page.getByRole('heading', { name: /^Votre compte sera supprimé le /, level: 1 })).toBeVisible();
  await expect(page.locator('.acct-countdown')).toContainText(/^1[34]/);
  await page.getByRole('button', { name: 'Annuler la suppression' }).click();
  await expect(page.getByText('Suppression annulée : votre compte est de nouveau ouvert.')).toBeVisible();
});

test('administration : suppression programmée depuis la fiche, liste « Suppressions », annulation', async ({ page }) => {
  await page.goto('/espace/utilisateurs?as=admin&reset=1');
  await expect(page.getByRole('button', { name: 'Ouvrir la fiche de Hugo Petit' })).toBeVisible(FIRST_LOAD);
  await page.getByRole('button', { name: 'Ouvrir la fiche de Hugo Petit' }).click();
  const sheet = page.getByRole('dialog', { name: 'Fiche de Hugo Petit' });
  await sheet.getByRole('button', { name: 'Supprimer le compte…' }).click();
  await expect(sheet.getByRole('radio', { name: 'Dans 14 jours' })).toHaveAttribute('aria-checked', 'true');
  await sheet.getByLabel('Motif interne').fill('Demande écrite reçue le 8 décembre.');
  await sheet.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('dialog', { name: 'Programmer la suppression ?' }).getByRole('button', { name: 'Programmer la suppression' }).click();
  await expect(page.getByText('Suppression du compte de Hugo Petit programmée.')).toBeVisible();
  await expect(sheet.getByText('Programmée', { exact: true })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Annuler la suppression' })).toBeVisible();
  // Son propre compte : renvoi vers Mon profil.
  await page.keyboard.press('Escape');

  await page.getByRole('tab', { name: /Suppressions/ }).click();
  await expect(page).toHaveURL(/onglet=suppressions/);
  const rows = page.getByRole('list', { name: 'Suppressions de comptes' });
  await expect(rows.getByText('Hugo Petit')).toBeVisible();
  await expect(rows.getByText('Théo Garnier')).toBeVisible();
  await rows.getByRole('button', { name: 'Annuler la suppression du compte de Hugo Petit' }).click();
  await page.getByRole('dialog', { name: 'Annuler cette suppression ?' }).getByRole('button', { name: 'Annuler la suppression' }).click();
  await expect(page.getByText('Suppression du compte de Hugo Petit annulée.')).toBeVisible();
  await page.getByRole('radio', { name: /^Terminées/ }).click();
  // Deux comptes effacés : celui de l'exemple et la suppression automatique d'un élève sans suiveur (EVO-102).
  await expect(rows.getByText('Compte supprimé').first()).toBeVisible();
  await expect(rows.getByText('Hugo Petit')).toBeVisible();

  await page.getByRole('radio', { name: /^En cours/ }).click();
  await rows.getByRole('button', { name: 'Ouvrir la fiche de Théo Garnier' }).click();
  const theo = page.getByRole('dialog', { name: 'Fiche de Théo Garnier' });
  await expect(theo.getByText('Demandée par la personne', { exact: false })).toBeVisible();
  // Les deux choix d'une suppression programmée : l'annuler, ou supprimer définitivement sans attendre le délai.
  await expect(theo.getByRole('button', { name: 'Annuler la suppression' })).toBeVisible();
  await theo.getByRole('button', { name: 'Supprimer définitivement maintenant' }).click();
  const confirm = page.getByRole('dialog', { name: 'Supprimer définitivement maintenant ?' });
  await expect(confirm.getByText('Cette action est définitive', { exact: false })).toBeVisible();
  await confirm.getByLabel('Motif interne (facultatif)').fill('Demande confirmée par écrit.');
  await confirm.getByRole('button', { name: 'Supprimer définitivement' }).click();
  await expect(page.getByText('Suppression définitive du compte de Théo Garnier lancée.')).toBeVisible();
  // La fiche s'ouvre dans l'onglet « Comptes » : retour à la liste des suppressions.
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: /Suppressions/ }).click();
  await page.getByRole('radio', { name: /^Terminées/ }).click();
  await expect(rows.getByText('Compte supprimé').first()).toBeVisible();
  await page.getByRole('radio', { name: /^En cours/ }).click();
  await expect(rows.getByText('Théo Garnier')).toHaveCount(0);
});

test('navigation : quatre raccourcis mobiles par rôle, « Ressources » et « Signalements » ajoutés après eux', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const shortcuts = async (role: string) => {
    await page.goto(`/espace?as=${role}&reset=1`);
    const bar = page.getByRole('navigation', { name: 'Raccourcis mobiles' });
    await expect(bar).toBeVisible(FIRST_LOAD);
    return { bar, links: await bar.getByRole('link').allInnerTexts() };
  };
  const clean = (labels: string[]) => labels.map((label) => label.replace(/\s+/g, ' ').replace(/\s*\d+\+?( en attente)?$/, '').trim());

  const learner = await shortcuts('eleve-suivi');
  expect(clean(learner.links)).toEqual(['Aujourd’hui', 'Planning', 'Bibliothèque', 'Messages']);
  await expect(learner.bar.getByRole('button', { name: 'Plus' })).toBeVisible();

  const teacher = await shortcuts('professeur');
  expect(clean(teacher.links)).toEqual(['Accueil', 'Élèves', 'Messages', 'Questions']);
  await teacher.bar.getByRole('button', { name: 'Plus' }).click();
  await expect(page.locator('#workspace-navigation').getByRole('link', { name: 'Ressources', exact: true })).toBeVisible();

  const admin = await shortcuts('admin');
  expect(clean(admin.links)).toEqual(['Accueil', 'Élèves', 'Messages', 'Questions']);
  await admin.bar.getByRole('button', { name: 'Plus' }).click();
  const more = page.locator('#workspace-navigation');
  for (const name of ['Ressources', 'Signalements', 'Utilisateurs']) await expect(more.getByRole('link', { name: new RegExp(`^${name}`) })).toBeVisible();

  const staff = await shortcuts('equipe');
  expect(clean(staff.links)).toEqual(['Accueil', 'Messages', 'Questions', 'Corrections']);
  await staff.bar.getByRole('button', { name: 'Plus' }).click();
  await expect(page.locator('#workspace-navigation').getByRole('link', { name: /^Signalements/ })).toBeVisible();

  // Comptes qui ne traitent pas la file : « Signaler un problème » et « Mes signalements » dans le menu du compte.
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/espace?as=professeur');
  await page.getByRole('button', { name: /^Compte de / }).click();
  await expect(page.getByRole('menuitem', { name: 'Signaler un problème' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Mes signalements' })).toBeVisible();
});

test('textes juridiques : acceptation obligatoire pour tout compte, invité compris ; ni croix ni Échap, « Se déconnecter » ou « J’accepte »', async ({ page }) => {
  // Textes non validés (réglage de legal-texts.ts) : aucune fenêtre. Nora a terminé son accueil : son espace reste affiché
  // (l'accueil plein écran d'un élève qui ne l'a pas fini recouvrirait l'espace).
  await page.goto('/espace?as=eleve-parcours&reset=1');
  await expect(page.getByRole('navigation', { name: 'Sections de l’application' })).toBeVisible(FIRST_LOAD);
  const dialog = page.getByRole('dialog', { name: 'Conditions d’utilisation et confidentialité' });
  await expect(dialog).toHaveCount(0);

  // `?textes-a-accepter` (simulateur) : les comptes d'exemple n'ont pas encore accepté les textes en vigueur ; la fenêtre
  // recouvre l'espace et ne se ferme pas.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace?textes-a-accepter');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('link', { name: /Conditions d’utilisation/ })).toHaveAttribute('href', '/conditions');
  await expect(dialog.getByRole('link', { name: /Conditions d’utilisation/ })).toHaveAttribute('target', '_blank');
  await expect(dialog.getByRole('link', { name: /Politique de confidentialité/ })).toHaveAttribute('href', '/confidentialite');
  await expect(dialog.getByRole('button', { name: 'Fermer' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Plus tard' })).toHaveCount(0);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.keyboard.press('Escape');
  await page.mouse.click(5, 5);
  await expect(dialog).toBeVisible();
  await page.reload();
  await expect(dialog).toBeVisible();

  // « Se déconnecter » depuis la fenêtre ; à la connexion suivante elle revient, « J'accepte » au clavier.
  await page.setViewportSize({ width: 1366, height: 900 });
  await dialog.getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
  await page.goto('/connexion');
  await page.getByLabel('Adresse e-mail').fill('nora.lefevre@exemple.fr');
  await page.getByLabel('Mot de passe', { exact: true }).fill(MOCK_PASSWORD);
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await expect(dialog).toBeVisible(FIRST_LOAD);
  await dialog.getByRole('button', { name: 'J’accepte' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Merci : les textes en vigueur sont acceptés.')).toBeVisible();
  await expect(dialog).toHaveCount(0);
  // Acceptation enregistrée par le service : plus de fenêtre.
  await page.reload();
  await expect(page.getByRole('navigation', { name: 'Sections de l’application' })).toBeVisible();
  await expect(dialog).toHaveCount(0);
});

test('textes juridiques : un nouveau compte accepte avant son accueil plein écran, qui ne recouvre jamais la fenêtre', async ({ page }) => {
  // L'accueil plein écran est une fenêtre modale ouverte une fois ses données lues, donc après la fenêtre des textes : monté
  // derrière elle, il passait devant et la laissait hors d'atteinte jusqu'à la fin de l'accueil. Il n'est plus monté
  // tant que les textes ne sont pas acceptés.
  await page.setViewportSize({ width: 390, height: 844 });
  const dialog = page.getByRole('dialog', { name: 'Conditions d’utilisation et confidentialité' });
  const accept = dialog.getByRole('button', { name: 'J’accepte' });
  /** Élément réellement au-dessus, au centre de « J'accepte » : le bouton lui-même, et non un accueil qui le recouvre. */
  const acceptOnTop = () => accept.evaluate((button) => {
    const box = button.getBoundingClientRect();
    const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return top === button || button.contains(top);
  });

  // Professeur invité, pas encore accueilli (Lukas choisit d'abord sa langue).
  const teacherWelcome = page.getByRole('dialog', { name: 'Accueil professeur' });
  await page.goto('/espace?as=professeur-nouveau&reset=1&textes-a-accepter');
  await page.getByRole('button', { name: /^Français/ }).click(FIRST_LOAD);
  await expect(dialog).toBeVisible(FIRST_LOAD);
  // Au rythme d'une personne qui lit avant de cliquer : l'accueil aurait eu tout le temps de s'ouvrir.
  await page.waitForTimeout(2500);
  await expect(teacherWelcome).toHaveCount(0);
  expect(await acceptOnTop()).toBe(true);
  await accept.click();
  await expect(dialog).toHaveCount(0);
  await expect(teacherWelcome.getByRole('heading', { name: 'Bienvenue Lukas !' })).toBeVisible();

  // Élève autonome sans parcours : même règle, l'accueil s'ouvre après l'acceptation.
  const learnerWelcome = page.getByRole('dialog', { name: 'Accueil de l’élève' });
  await page.goto('/espace?as=eleve-autonome&reset=1&textes-a-accepter');
  await expect(dialog).toBeVisible(FIRST_LOAD);
  await page.waitForTimeout(2500);
  await expect(learnerWelcome).toHaveCount(0);
  expect(await acceptOnTop()).toBe(true);
  await accept.click();
  await expect(dialog).toHaveCount(0);
  await expect(learnerWelcome).toBeVisible();
  await expect(page).toHaveURL(/\/espace\/accueil\/langue/);

  // Un compte invité (professeur créé par invitation) accepte lui aussi avant d'utiliser son espace.
  await page.goto('/espace?as=professeur');
  await expect(dialog).toBeVisible(FIRST_LOAD);
  await dialog.getByRole('button', { name: 'J’accepte' }).click();
  await expect(dialog).toHaveCount(0);
});

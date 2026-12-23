import { expect as baseExpect, test, type Page } from '@playwright/test';

// Annuaire des professeurs et demandes de suivi (EVO-023, lot F12) sur le simulateur (`npm run dev:mock`, port 5191) :
// fiches factuelles sans tarif (élèves suivis et avis depuis EVO-073), filtre de niveau, fiche complète, demande avec message et récapitulatif, une
// demande à la fois, annulation ; côté professeur, demandes reçues (onglet de « Élèves », lien de la cloche), acceptation
// (l'élève rejoint ses élèves, son contrat lui est soumis) et refus motivé ; aperçu « Ma fiche dans l'annuaire » du
// profil ; file de l'administration ; élève suivi sans annuaire ; affichage à 390 px. L'état du simulateur est gardé dans
// l'onglet : changer de rôle avec `?as=` sans `reset` montre à l'autre compte ce que le premier vient de faire.
// LINGUACAP_MOCK_URL : un autre simulateur déjà lancé (port 5191 occupé par une autre exécution).
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });

const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const teachers = (page: Page) => page.getByRole('list', { name: 'Professeurs disponibles' });
const card = (page: Page, name: string) => teachers(page).getByRole('article', { name: `Fiche de ${name}` });

/** Hugo Petit (élève autonome) choisit l'allemand, puis ouvre l'annuaire. */
async function openDirectory(page: Page) {
  await page.goto('/espace?as=eleve-autonome&reset=1');
  await page.getByRole('radio', { name: /Allemand/ }).check({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Choisir cette langue' }).click();
  await expect(page.getByRole('heading', { name: /Situons votre niveau/ })).toBeVisible();
  await page.goto('/espace/professeurs');
  await expect(page.getByRole('heading', { level: 1, name: 'Trouver un professeur' })).toBeVisible();
  await expect(card(page, 'Marie Weber')).toBeVisible();
}

/** Demande de suivi à un professeur depuis sa fiche, avec un message facultatif. */
async function requestFollowUp(page: Page, name: string, message: string) {
  await card(page, name).getByRole('button', { name: `Voir la fiche de ${name}` }).click();
  const sheet = page.getByRole('dialog', { name });
  await sheet.getByRole('button', { name: 'Demander un suivi' }).click();
  const form = page.getByRole('dialog', { name: 'Demander un suivi' });
  await form.getByLabel(/Votre message/).fill(message);
  await form.getByRole('button', { name: 'Envoyer la demande' }).click();
  await expect(page.getByRole('status').getByText(`Demande envoyée à ${name}.`)).toBeVisible();
}

test('annuaire : fiches factuelles, filtre de niveau, fiche complète et demande de suivi', async ({ page }) => {
  await openDirectory(page);
  // Professeurs disponibles en allemand : le professeur dont l'accueil n'est pas terminé n'y figure pas.
  await expect(teachers(page).getByRole('article')).toHaveCount(4);
  await expect(card(page, 'Lukas Braun')).toHaveCount(0);
  await expect(card(page, 'Sophie Lambert').getByText('Peu de places')).toBeVisible();
  await expect(card(page, 'Marie Weber').getByText('Disponible')).toBeVisible();
  await expect(card(page, 'Marie Weber').getByText('Corrige sous 48 heures')).toBeVisible();
  await expect(card(page, 'Marie Weber').getByText('S’appuie sur les cours LinguaKlar')).toBeVisible();
  // Sans tarif ; élèves suivis et moyenne des avis de leurs élèves (EVO-073).
  await expect(page.locator('main')).not.toContainText(/€/);
  await expect(card(page, 'Marie Weber')).toContainText('4 élèves suivis');
  await expect(card(page, 'Marie Weber')).toContainText('Note moyenne 4,5 sur 5');
  await expect(card(page, 'Karim Haddad')).toContainText('Pas encore d’avis');

  await page.getByRole('radiogroup', { name: 'Niveau enseigné' }).getByRole('radio', { name: 'B2' }).click();
  await expect(page.getByText('2 professeurs pour le niveau B2')).toBeVisible();
  await expect(card(page, 'Marie Weber')).toHaveCount(0);
  await page.getByRole('radiogroup', { name: 'Niveau enseigné' }).getByRole('radio', { name: 'Tous niveaux' }).click();

  // Fiche complète puis formulaire : ce que le professeur verra.
  await card(page, 'Marie Weber').getByRole('button', { name: 'Voir la fiche de Marie Weber' }).click();
  const sheet = page.getByRole('dialog', { name: 'Marie Weber' });
  await expect(sheet.getByRole('region', { name: 'Présentation' })).toContainText('Professeure d’allemand depuis douze ans');
  await expect(sheet.getByText('sans tarif ni classement', { exact: false })).toBeVisible();
  const reviews = sheet.getByRole('region', { name: 'Avis des élèves' });
  await expect(reviews).toContainText('Yanis B.');
  await expect(reviews).toContainText('Corrections rapides et toujours expliquées.');
  await sheet.getByRole('button', { name: 'Demander un suivi' }).click();
  const form = page.getByRole('dialog', { name: 'Demander un suivi' });
  const recap = form.getByRole('region', { name: 'Ce que Marie Weber verra' });
  await expect(recap).toContainText('Hugo Petit');
  await expect(recap).toContainText('Pas encore de parcours');
  await expect(recap).toContainText('Aucun message');
  await form.getByLabel(/Votre message/).fill('Bonjour, je prépare un séjour à Leipzig et j’aimerais être suivi.');
  await expect(recap).toContainText('séjour à Leipzig');
  await form.getByRole('button', { name: 'Envoyer la demande' }).click();
  await expect(page.getByRole('status').getByText('Demande envoyée à Marie Weber.')).toBeVisible();

  // Une demande à la fois : bandeau, demande bloquée chez les autres, annulation.
  const banner = page.getByRole('region', { name: 'Ma demande de suivi' });
  await expect(banner.getByText('Demande envoyée à Marie Weber')).toBeVisible();
  await expect(banner.getByText('Encore 7 jours')).toBeVisible();
  await card(page, 'Anna Keller').getByRole('button', { name: 'Voir la fiche de Anna Keller' }).click();
  const other = page.getByRole('dialog', { name: 'Anna Keller' });
  await expect(other.getByRole('button', { name: 'Demander un suivi' })).toBeDisabled();
  await expect(other.getByText(/Une demande attend déjà la réponse de Marie Weber/)).toBeVisible();
  await other.getByRole('button', { name: 'Fermer' }).click();

  await banner.getByRole('button', { name: 'Annuler ma demande' }).click();
  await page.getByRole('dialog', { name: 'Annuler votre demande ?' }).getByRole('button', { name: 'Annuler la demande' }).click();
  await expect(page.getByRole('status').getByText('Votre demande à Marie Weber est annulée.')).toBeVisible();
  await expect(banner).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'Fonctionnement d’une demande de suivi' })).toBeVisible();
});

test('professeur : demande reçue, acceptation, l’élève rejoint « Mes élèves » et voit son professeur', async ({ page }) => {
  await openDirectory(page);
  await requestFollowUp(page, 'Marie Weber', 'Bonjour, j’aimerais progresser à l’oral.');

  // Lien de la cloche : /espace/demandes mène à l'onglet « Demandes de suivi » de « Élèves ».
  await page.goto('/espace/demandes?as=professeur');
  await expect(page).toHaveURL(/\/espace\/eleves\/demandes/);
  await expect(page.getByRole('tab', { name: /Demandes de suivi/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('Votre fiche est proposée dans l’annuaire')).toBeVisible();
  const request = page.getByRole('article', { name: 'Demande de Hugo Petit' });
  await expect(request.getByText('j’aimerais progresser à l’oral')).toBeVisible();
  await expect(request.getByText('Pas encore de parcours')).toBeVisible();
  await expect(request.getByText(/Réponse attendue d’ici le/)).toBeVisible();
  // Pastille sur « Mes élèves » (résumé de la cloche).
  await expect(page.getByRole('navigation', { name: 'Sections de l’application' }).getByRole('link', { name: /Mes élèves/ })).toContainText('1');

  await request.getByRole('button', { name: 'Accepter' }).click();
  await page.getByRole('dialog', { name: 'Accepter Hugo Petit ?' }).getByRole('button', { name: 'Accepter la demande' }).click();
  await expect(page.getByRole('status').getByText('Hugo Petit est maintenant votre élève.')).toBeVisible();
  await expect(page.getByText('Hugo Petit a rejoint vos élèves')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Demandes traitées' }).getByText(/^Acceptée le/)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Demandes en attente' }).getByText('Aucune demande en attente')).toBeVisible();

  await page.getByRole('tab', { name: 'Mes élèves' }).click();
  await expect(page).toHaveURL(/\/espace\/eleves$/);
  await expect(page.getByRole('row', { name: /Hugo Petit/ })).toBeVisible();

  await page.goto('/espace/professeurs?as=eleve-autonome');
  await expect(page.getByText('Marie Weber vous accompagne désormais')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Voir mon contrat' })).toBeVisible();
});

test('professeur : refus motivé, l’élève lit le motif et peut choisir un autre professeur', async ({ page }) => {
  await openDirectory(page);
  await requestFollowUp(page, 'Marie Weber', 'Disponible le soir après 19 h.');

  await page.goto('/espace/eleves/demandes?as=professeur');
  await page.getByRole('article', { name: 'Demande de Hugo Petit' }).getByRole('button', { name: 'Refuser' }).click();
  const drawer = page.getByRole('dialog', { name: 'Refuser la demande' });
  await drawer.getByRole('button', { name: 'Refuser la demande' }).click();
  await expect(drawer.getByRole('alert')).toHaveText('Choisissez un motif.');
  await drawer.getByRole('radio', { name: 'Je n’ai plus de place' }).check();
  await drawer.getByLabel(/Un mot pour Hugo Petit/).fill('Je serai de nouveau disponible en février.');
  await drawer.getByRole('button', { name: 'Refuser la demande' }).click();
  await expect(page.getByRole('status').getByText(/Demande refusée/)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Demandes traitées' }).getByText(/Refusée le .* je n’ai plus de place/)).toBeVisible();

  await page.goto('/espace/professeurs?as=eleve-autonome');
  await expect(page.getByText('Marie Weber ne peut pas vous accompagner')).toBeVisible();
  await expect(page.getByText('Ce professeur n’a plus de place pour le moment.')).toBeVisible();
  await expect(page.getByText(/Je serai de nouveau disponible en février/)).toBeVisible();
  await card(page, 'Anna Keller').getByRole('button', { name: 'Voir la fiche de Anna Keller' }).click();
  await expect(page.getByRole('dialog', { name: 'Anna Keller' }).getByRole('button', { name: 'Demander un suivi' })).toBeEnabled();
});

test('profil du professeur : aperçu « Ma fiche dans l’annuaire » et raisons d’absence', async ({ page }) => {
  await page.goto('/espace/profil?as=professeur&reset=1');
  const preview = page.getByRole('region', { name: 'Ma fiche dans l’annuaire' });
  await expect(preview.getByText('Proposée aux élèves')).toBeVisible();
  await expect(preview.getByRole('region', { name: 'Fiche de Marie Weber' })).toContainText('Corrige sous 48 heures');
  await expect(page.getByText('Votre fiche peut figurer dans l’annuaire des professeurs.')).toBeVisible();

  // « J'ai déjà mes élèves » : la fiche sort de l'annuaire, avec la marche à suivre.
  const teaching = page.getByRole('region', { name: 'Enseignement' });
  await teaching.getByRole('radio', { name: /J’ai déjà mes élèves/ }).check();
  await teaching.getByRole('button', { name: 'Enregistrer mes préférences' }).click();
  await expect(preview.getByText('Non proposée')).toBeVisible();
  await expect(preview.getByText('Vous avez indiqué avoir déjà vos élèves')).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await preview.scrollIntoViewIfNeeded();
  await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

test('administration : file des demandes, retrait ; élève suivi sans annuaire', async ({ page }) => {
  await openDirectory(page);
  await requestFollowUp(page, 'Sophie Lambert', 'Objectif B1 pour un poste à Vienne.');

  await page.goto('/espace/eleves/demandes?as=admin');
  const request = page.getByRole('article', { name: 'Demande de Hugo Petit à Sophie Lambert' });
  await expect(request.getByText('Objectif B1 pour un poste à Vienne.')).toBeVisible();
  await request.getByRole('button', { name: 'Retirer la demande' }).click();
  await page.getByRole('dialog', { name: 'Retirer cette demande ?' }).getByRole('button', { name: 'Retirer la demande' }).click();
  await expect(page.getByRole('status').getByText(/Demande retirée/)).toBeVisible();
  await page.getByRole('radiogroup', { name: 'État des demandes' }).getByRole('radio', { name: 'Traitées' }).click();
  await expect(page.getByRole('article', { name: 'Demande de Hugo Petit à Sophie Lambert' }).getByText('Retirée', { exact: true })).toBeVisible();

  await page.goto('/espace/professeurs?as=eleve-autonome');
  await expect(page.getByText('Votre demande à Sophie Lambert a été retirée')).toBeVisible();

  // Élève suivie : pas d'annuaire, son professeur à la place.
  await page.goto('/espace/professeurs?as=eleve-suivi');
  await expect(page.getByRole('heading', { level: 1, name: 'Mon professeur' })).toBeVisible();
  await expect(page.getByText('Marie Weber vous accompagne', { exact: true })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Professeurs disponibles' })).toHaveCount(0);
});

test('390 px : annuaire, fiche en feuille du bas, demandes du professeur, sans défilement horizontal', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDirectory(page);
  await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(0);
  // Barre du bas de l'élève autonome inchangée (quatre raccourcis) ; « Professeurs » sous « Plus », après « Mon contrat »,
  // puis « Mon école » (EVO-098). La feuille « Plus » ne montre que les sections absentes de la barre du bas. « Mon
  // calendrier » (EVO-153) suit « Mon contrat » pour l'élève sans rencontres.
  const learnerBar = page.getByRole('navigation', { name: 'Raccourcis mobiles' });
  await expect(learnerBar.getByRole('link')).toHaveText([/Aujourd’hui/, /Planning/, /Bibliothèque/, /Messages/]);
  await learnerBar.getByRole('button', { name: 'Plus' }).click();
  const sections = page.getByRole('navigation', { name: 'Sections de l’application' });
  // EVO-150 : menu en groupes (« Apprendre », « Mon suivi », « Ensemble ») ; la feuille ne titre que les groupes qui
  // y ont des liens.
  await expect(sections.getByRole('link')).toHaveText([/Exercices/, /Mes cartes/, /Jeux/, /Mon carnet de mots/, /Mon calendrier/, /Mes progrès/, /Mon contrat/, /Professeurs/, /Mon école/]);
  await expect(sections.locator('.ws-nav-group:visible')).toHaveText(['Apprendre', 'Mon suivi', 'Ensemble']);
  // Bouton du panneau (le fond assombri peut être recouvert par le panneau selon la hauteur des polices).
  await page.getByRole('button', { name: 'Fermer le menu' }).click();
  await expect(learnerBar.getByRole('button', { name: 'Plus' })).toHaveAttribute('aria-expanded', 'false');
  await card(page, 'Marie Weber').getByRole('button', { name: 'Voir la fiche de Marie Weber' }).click();
  const sheet = page.getByRole('dialog', { name: 'Marie Weber' });
  await expect(sheet.getByRole('button', { name: 'Demander un suivi' })).toBeInViewport();
  await sheet.getByRole('button', { name: 'Demander un suivi' }).click();
  const form = page.getByRole('dialog', { name: 'Demander un suivi' });
  await form.getByLabel(/Votre message/).fill('Bonjour !');
  await expect(form.getByRole('button', { name: 'Envoyer la demande' })).toBeInViewport();
  await form.getByRole('button', { name: 'Envoyer la demande' }).click();
  await expect(page.getByRole('region', { name: 'Ma demande de suivi' })).toBeVisible();
  await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(0);

  await page.goto('/espace/eleves/demandes?as=professeur');
  const request = page.getByRole('article', { name: 'Demande de Hugo Petit' });
  await expect(request.getByRole('button', { name: 'Accepter' })).toBeVisible();
  await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(0);
  // Barre du bas du professeur inchangée : Accueil, Mes élèves, Messages, Questions, puis « Plus ».
  const tabbar = page.getByRole('navigation', { name: 'Raccourcis mobiles' });
  await expect(tabbar.getByRole('link')).toHaveText([/Accueil/, /Élèves/, /Messages/, /Questions/]);
});

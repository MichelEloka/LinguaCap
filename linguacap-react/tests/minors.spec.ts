import { expect as baseExpect, test, type Page } from '@playwright/test';

// Mineurs et suiveurs, pièces d'identité (EVO-102) sur le simulateur (`npm run dev:mock`, port 5191) : bandeau de l'élève
// de moins de 15 ans sans suiveur accepté (Yanis, `eleve-mineur`, échéance dans quatre jours, invitation d'Anne ouverte),
// disparu dès qu'un suiveur accepte ; pièce d'identité facultative du suiveur (envoi, contrôle, état, retrait) ;
// administration : onglet « Mineurs sans suiveur », onglet « Pièces d'identité » (droit « identities.verify » : supra et
// chef par défaut), vérification, badge « Identité vérifiée » chez l'élève, refus avec motif, suppression automatique ;
// affichage à 390 px sans débordement.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
const FIRST_LOAD = { timeout: 45_000 };
test.describe.configure({ timeout: 120_000 });

const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const YANIS = id(0x103);
const INES = id(0x301);
/** PNG d'un pixel : une vraie image pour le contrôle des octets. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

const bell = (page: Page) => page.getByRole('button', { name: /^Notifications/ });
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const identityInput = (page: Page) => page.getByLabel('Pièce d’identité (JPEG, PNG ou PDF, 5 Mo au plus)');

async function sendPng(page: Page) {
  await identityInput(page).setInputFiles({ name: 'carte-identite.png', mimeType: 'image/png', buffer: PNG });
  await page.getByRole('button', { name: 'Envoyer la pièce' }).click();
  await expect(page.getByText('Pièce envoyée : l’équipe LinguaKarl la vérifiera.')).toBeVisible();
  await expect(page.getByText('Pièce en attente de vérification')).toBeVisible();
}

test('élève de moins de 15 ans : bandeau de l’échéance, rappel, invitation en attente ; il disparaît quand le suiveur accepte', async ({ page }) => {
  await page.goto('/espace?as=eleve-mineur&reset=1');
  const banner = page.getByRole('region', { name: 'Suiveur à trouver' });
  await expect(banner).toBeVisible(FIRST_LOAD);
  await expect(banner).toHaveClass(/is-urgent/);
  await expect(banner.getByText('Plus que 4 jours pour qu’un suiveur accepte de vous suivre')).toBeVisible();
  await expect(banner).toContainText('votre compte et vos données seront supprimés');
  await expect(banner).toContainText('tout votre espace reste ouvert');
  await expect(banner.getByText('Invitation envoyée à Anne Rousseau : elle attend sa réponse.')).toBeVisible();

  // Rappel du traitement quotidien dans la cloche, lien vers « Mes suiveurs ».
  await bell(page).click();
  const panel = page.getByRole('dialog', { name: 'Notifications' });
  await expect(panel.getByText('Votre compte a besoin d’un suiveur')).toBeVisible();
  await page.keyboard.press('Escape');

  await banner.getByRole('link', { name: 'Voir mes suiveurs' }).click();
  await expect(page).toHaveURL(/\/espace\/profil\?onglet=suiveurs/);
  await expect(page.getByRole('tab', { name: 'Mes suiveurs' })).toHaveAttribute('aria-selected', 'true');
  const anne = page.getByRole('region', { name: 'Mes suiveurs' }).getByRole('listitem').filter({ hasText: 'Anne Rousseau' });
  await expect(anne.getByText('Invitation envoyée')).toBeVisible();

  // Son professeur voit l'échéance sur la fiche de l'élève.
  await page.goto(`/espace/eleves/${YANIS}?as=professeur`);
  const line = page.getByRole('group', { name: 'Suiveurs de l’élève' });
  await expect(line.getByText('Suiveur attendu dans 4 jours')).toBeVisible(FIRST_LOAD);
  await line.getByRole('button', { name: /^Gérer les suiveurs/ }).click();
  await expect(page.getByRole('dialog', { name: 'Suiveurs' }).getByText(/Suiveur à trouver avant le .+ \(dans 4 jours\)/)).toBeVisible();

  // Anne accepte : le bandeau disparaît, l'élève garde tout son espace.
  await page.goto('/espace?as=suiveur-tutrice');
  const invitation = page.getByRole('article').filter({ hasText: 'Yanis Benali vous invite à suivre ses progrès' });
  await invitation.getByLabel('J’ai 18 ans ou plus').check(FIRST_LOAD);
  await invitation.getByRole('button', { name: 'Suivre Yanis' }).click();
  await expect(page.getByRole('status').getByText('Vous suivez désormais les progrès de Yanis.')).toBeVisible();
  await page.goto('/espace/profil?onglet=suiveurs&as=eleve-mineur');
  await expect(page.getByRole('region', { name: 'Mes suiveurs' }).getByRole('listitem').filter({ hasText: 'Anne Rousseau' })
    .getByText('Actif')).toBeVisible(FIRST_LOAD);
  await expect(page.getByRole('region', { name: 'Suiveur à trouver' })).toHaveCount(0);
});

test('suiveur : pièce d’identité facultative, fichier refusé, envoi, état « en attente », retrait', async ({ page }) => {
  await page.goto('/espace/profil?onglet=identite&as=suiveur&reset=1');
  await expect(page.getByRole('tab', { name: 'Identité' })).toHaveAttribute('aria-selected', 'true', FIRST_LOAD);
  await expect(page.getByText('Facultatif, jamais bloquant')).toBeVisible();
  await expect(page.getByText(/Le fichier est effacé dès la décision, si vous le retirez, ou au bout de 30 jours sans décision/)).toBeVisible();

  // Contrôles avant l'envoi (type) et au contrôle des octets (le contenu ne correspond pas au type annoncé).
  await identityInput(page).setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('bonjour') });
  await expect(page.getByRole('alert')).toContainText('Choisissez une photo JPEG ou PNG, ou un PDF, de votre pièce d’identité.');
  await expect(page.getByRole('button', { name: 'Envoyer la pièce' })).toBeDisabled();
  await identityInput(page).setInputFiles({ name: 'passeport.png', mimeType: 'image/png', buffer: Buffer.from('ceci n’est pas une image') });
  await page.getByRole('button', { name: 'Envoyer la pièce' }).click();
  await expect(page.getByRole('alert')).toContainText('Le contenu du fichier ne correspond pas à son type (image PNG attendu).');

  await sendPng(page);
  await expect(page.getByRole('button', { name: 'Envoyer la pièce' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Retirer la pièce' }).click();
  const confirm = page.getByRole('dialog', { name: 'Retirer votre pièce d’identité ?' });
  await confirm.getByRole('button', { name: 'Retirer la pièce' }).click();
  await expect(page.getByText('Pièce retirée : son fichier est effacé.')).toBeVisible();
  await expect(page.getByText(/^Pièce retirée le /)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Envoyer une autre pièce' })).toBeVisible();

  // L'onglet n'existe que pour un suiveur.
  await page.goto('/espace/profil?onglet=identite&as=eleve-parcours');
  await expect(page.getByRole('tab', { name: 'Profil' })).toHaveAttribute('aria-selected', 'true', FIRST_LOAD);
  await expect(page.getByRole('tab', { name: 'Identité' })).toHaveCount(0);
});

test('administration : mineurs sans suiveur, pièce vérifiée (badge chez l’élève), pièce refusée avec motif, suppression automatique', async ({ page }) => {
  await page.goto('/espace?as=supra-admin&reset=1');
  await bell(page).click(FIRST_LOAD);
  const todo = page.getByRole('dialog', { name: 'Notifications' }).getByRole('list', { name: 'À traiter' });
  await expect(todo.getByRole('link', { name: /Pièces d’identité à vérifier/ })).toContainText('1');
  await todo.getByRole('link', { name: /Élèves sans suiveur/ }).click();
  await expect(page).toHaveURL(/\/espace\/utilisateurs\?onglet=mineurs/);

  const minors = page.getByRole('list', { name: 'Élèves sans suiveur' });
  const yanis = minors.getByRole('listitem').filter({ hasText: 'Yanis Benali' });
  await expect(yanis.getByText('Moins de 7 jours')).toBeVisible();
  await expect(yanis.getByText('1 invitation en attente')).toBeVisible();
  await expect(yanis.getByText(/Échéance le .+ · dans 4 jours/)).toBeVisible();
  await expect(yanis.getByText('Professeur : Marie Weber')).toBeVisible();
  await yanis.getByRole('button', { name: 'Ouvrir la fiche de Yanis Benali' }).click();
  const sheet = page.getByRole('dialog', { name: 'Fiche de Yanis Benali' });
  await expect(sheet.getByText(/Suiveur attendu avant le .+ \(dans 4 jours\)/)).toBeVisible();
  await expect(sheet.getByText(/Suiveur à trouver avant le/)).toBeVisible();
  await sheet.getByRole('button', { name: 'Fermer' }).first().click();

  // Pièce d'Anne : examinée par l'adresse de 60 secondes, puis vérifiée.
  await page.getByRole('tab', { name: /Pièces d’identité/ }).click();
  await expect(page).toHaveURL(/onglet=identites/);
  const checks = page.getByRole('list', { name: 'Pièces d’identité' });
  const anne = checks.getByRole('listitem').filter({ hasText: 'Anne Rousseau' });
  await expect(anne.getByText('En attente de vérification')).toBeVisible();
  await expect(anne.getByText('Nora Lefèvre')).toBeVisible();
  await anne.getByRole('button', { name: 'Examiner la pièce de Anne Rousseau' }).click();
  const examine = page.getByRole('dialog', { name: 'Pièce de Anne Rousseau' });
  await expect(examine.getByRole('img', { name: 'Pièce d’identité de Anne Rousseau' })).toBeVisible();
  await expect(examine.getByText(/adresse valable 60 secondes/)).toBeVisible();
  await examine.getByRole('button', { name: 'Vérifier l’identité' }).click();
  await expect(page.getByText('Identité de Anne Rousseau vérifiée : le fichier est effacé.')).toBeVisible();
  await expect(page.getByText('Aucune pièce à vérifier')).toBeVisible();
  await page.getByRole('combobox', { name: 'État' }).selectOption('verified');
  await expect(checks.getByRole('listitem').filter({ hasText: 'Anne Rousseau' }).getByText(/^Vérifiée le .+ par L’équipe LinguaKarl$/)).toBeVisible();

  // Suppression automatique d'un élève sans suiveur, dans les suppressions terminées.
  await page.getByRole('tab', { name: /Suppressions/ }).click();
  await page.getByRole('radio', { name: /^Terminées/ }).click();
  await expect(page.getByRole('list', { name: 'Suppressions de comptes' })
    .getByText(/^Suppression automatique \(moins de 15 ans sans suiveur\)/)).toBeVisible();

  // Badge « Identité vérifiée » d'Anne chez Nora (lien actif).
  await page.goto('/espace/profil?onglet=suiveurs&as=eleve-parcours');
  const followers = page.getByRole('region', { name: 'Mes suiveurs' });
  await expect(followers.getByRole('listitem').filter({ hasText: 'Anne Rousseau' }).getByText('Identité vérifiée')).toBeVisible(FIRST_LOAD);

  // Claire envoie une pièce ; l'administration la refuse avec un motif, que Claire lit dans son espace.
  await page.goto('/espace/profil?onglet=identite&as=suiveur');
  await expect(identityInput(page)).toBeAttached(FIRST_LOAD);
  await sendPng(page);
  await page.goto('/espace/utilisateurs?onglet=identites&as=supra-admin');
  await checks.getByRole('button', { name: 'Examiner la pièce de Claire Durand' }).click(FIRST_LOAD);
  const claire = page.getByRole('dialog', { name: 'Pièce de Claire Durand' });
  await claire.getByRole('button', { name: 'Refuser…' }).click();
  await claire.getByRole('button', { name: 'Refuser la pièce' }).click();
  await expect(claire.getByRole('alert')).toContainText('Indiquez le motif du refus.');
  await claire.getByLabel('Motif du refus').fill('La photo est coupée : la date de validité ne se lit pas.');
  await claire.getByRole('button', { name: 'Refuser la pièce' }).click();
  await expect(page.getByText('Pièce de Claire Durand refusée : le motif lui est envoyé et le fichier est effacé.')).toBeVisible();

  await page.goto('/espace/profil?onglet=identite&as=suiveur');
  await expect(page.getByText(/^Pièce refusée le /)).toBeVisible(FIRST_LOAD);
  await expect(page.getByText('Motif : La photo est coupée : la date de validité ne se lit pas.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Envoyer une autre pièce' })).toBeVisible();
  await bell(page).click();
  await expect(page.getByRole('dialog', { name: 'Notifications' }).getByText('Votre pièce d’identité n’a pas été acceptée')).toBeVisible();
});

test('droit « Vérifier les pièces d’identité » : sans lui, ni onglet ni « À traiter » ; donné par le supra, l’onglet apparaît', async ({ page }) => {
  await page.goto('/espace/utilisateurs?onglet=identites&as=admin&reset=1');
  await expect(page.getByRole('tab', { name: 'Comptes' })).toHaveAttribute('aria-selected', 'true', FIRST_LOAD);
  await expect(page.getByRole('tab', { name: /Pièces d’identité/ })).toHaveCount(0);
  // Les mineurs sans suiveur restent visibles de toute l'administration.
  await expect(page.getByRole('tab', { name: /Mineurs sans suiveur/ })).toBeVisible();
  await bell(page).click();
  const todo = page.getByRole('dialog', { name: 'Notifications' }).getByRole('list', { name: 'À traiter' });
  await expect(todo.getByRole('link', { name: /Élèves sans suiveur/ })).toBeVisible();
  await expect(todo.getByRole('link', { name: /Pièces d’identité à vérifier/ })).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.goto(`/espace/utilisateurs?as=supra-admin&fiche=${INES}`);
  const ines = page.getByRole('dialog', { name: 'Fiche de Inès Morel' });
  const right = ines.getByRole('group', { name: 'Droits · Pièces d’identité' }).getByRole('switch', { name: /^Vérifier les pièces d’identité/ });
  await expect(right).not.toBeChecked(FIRST_LOAD);
  await right.click();
  await expect(page.getByText('Droit « Vérifier les pièces d’identité » donné.')).toBeVisible();

  await page.goto('/espace/utilisateurs?onglet=identites&as=admin');
  await expect(page.getByRole('tab', { name: /Pièces d’identité/ })).toHaveAttribute('aria-selected', 'true', FIRST_LOAD);
  await expect(page.getByRole('list', { name: 'Pièces d’identité' }).getByText('Anne Rousseau')).toBeVisible();
});

test('390 px : bandeau de l’élève, onglet « Identité » et onglets de l’administration sans débordement horizontal', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace?as=eleve-mineur&reset=1');
  await expect(page.getByRole('region', { name: 'Suiveur à trouver' })).toBeVisible(FIRST_LOAD);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  await page.goto('/espace/profil?onglet=identite&as=suiveur');
  await expect(page.getByText('Facultatif, jamais bloquant')).toBeVisible(FIRST_LOAD);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  await page.goto('/espace/utilisateurs?onglet=mineurs&as=supra-admin');
  await expect(page.getByRole('list', { name: 'Élèves sans suiveur' })).toBeVisible(FIRST_LOAD);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  await page.goto('/espace/utilisateurs?onglet=identites&as=supra-admin');
  await page.getByRole('button', { name: 'Examiner la pièce de Anne Rousseau' }).click(FIRST_LOAD);
  await expect(page.getByRole('dialog', { name: 'Pièce de Anne Rousseau' }).getByRole('img')).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

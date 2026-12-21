import { expect as baseExpect, test, type Page } from '@playwright/test';

// Professeurs certifiés (EVO-108 à EVO-111) sur le simulateur (`npm run dev:mock`) : onglet « Certificats » du profil du
// professeur (qualification, échéance des 30 jours et son compte à rebours, certificat refusé avec le motif), dépôt d'un
// certificat externe contrôlé (organisme, date, type et contenu du scan), certificat en attente puis retiré ; professeur
// certifié (niveaux enseignables, niveaux du profil limités) ; échéance passée (bandeau, fiche d'annuaire retirée) ; 390 px.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
const FIRST_LOAD = { timeout: 45_000 };

const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const qualification = (page: Page) => page.getByRole('status', { name: 'Qualification pour enseigner' });
const depositForm = (page: Page) => page.getByRole('form', { name: 'Déposer un certificat' });
const SCAN = 'Scan du certificat (JPEG, PNG ou PDF, 5 Mo au plus)';
/** Petite image PNG (signature reconnue par le contrôle des octets). */
const png = () => ({
  name: 'certificat-telc.png', mimeType: 'image/png',
  buffer: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(4096, 7)]),
});

test('sans certificat : bandeau de l’échéance, refus motivé, dépôt contrôlé, certificat en attente puis retiré', async ({ page }) => {
  await page.goto('/espace?as=professeur-sans-certificat&reset=1');
  const banner = page.getByRole('region', { name: 'Certificat de langue' });
  await expect(banner).toContainText('Déposez un certificat de langue', FIRST_LOAD);
  await expect(banner).toContainText(/Échéance le .+ · dans 6 jours/);
  await banner.getByRole('link', { name: 'Déposer un certificat' }).click();
  await expect(page).toHaveURL(/\/espace\/profil\?onglet=certificats/);
  await expect(page.getByRole('tab', { name: 'Certificats' })).toHaveAttribute('aria-selected', 'true');
  await expect(qualification(page)).toContainText(/Échéance le .+ · dans 6 jours/);

  // Certificat refusé : motif lisible, un autre peut être déposé.
  const refused = page.getByRole('article', { name: 'Certificat ÖSD B1' });
  await expect(refused.getByText('Refusé', { exact: true })).toBeVisible();
  await expect(refused).toContainText('Motif : Le numéro ne figure pas dans le registre de l’ÖSD');

  // Contrôles avant l'envoi : champs, date future, type du fichier.
  const form = depositForm(page);
  await form.getByRole('button', { name: 'Envoyer le certificat' }).click();
  await expect(form.getByRole('alert')).toHaveText('Choisissez l’organisme qui a délivré le certificat.');
  await form.getByLabel('Organisme').selectOption('telc');
  await form.getByLabel('Niveau', { exact: true }).selectOption('B2');
  await expect(form.getByText('Votre certificat B2 vous permet d’enseigner jusqu’au niveau B1.')).toBeVisible();
  await form.getByLabel('Numéro du certificat').fill('4471-2208-0193');
  await form.getByLabel('Date de délivrance').fill('2030-01-01');
  await form.getByRole('button', { name: 'Envoyer le certificat' }).click();
  await expect(form.getByRole('alert')).toHaveText('La date de délivrance ne peut pas être dans le futur.');
  await form.getByLabel('Date de délivrance').fill('2018-04-12');
  await form.getByRole('button', { name: 'Envoyer le certificat' }).click();
  await expect(form.getByRole('alert')).toHaveText('Choisissez le scan de votre certificat.');
  await form.getByLabel(SCAN).setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('bonjour') });
  await expect(form.getByRole('alert')).toHaveText('Choisissez une photo JPEG ou PNG, ou un PDF, de votre certificat.');

  // Contenu qui ne correspond pas au type annoncé : refusé à la finalisation, message clair.
  await form.getByLabel(SCAN).setInputFiles({ name: 'faux.png', mimeType: 'image/png', buffer: Buffer.from('pas une image') });
  await form.getByRole('button', { name: 'Envoyer le certificat' }).click();
  await expect(form.getByRole('alert')).toHaveText('Le contenu du fichier ne correspond pas à son type (image PNG attendu).');

  // Bon scan : déposé, en cours de vérification ; la qualification passe « en attente ».
  await form.getByLabel(SCAN).setInputFiles(png());
  await expect(form.getByText('certificat-telc.png')).toBeVisible();
  await form.getByRole('button', { name: 'Envoyer le certificat' }).click();
  await expect(page.getByRole('status').getByText('Certificat déposé : l’équipe LinguaKlar le vérifiera.')).toBeVisible();
  const pending = page.getByRole('article', { name: 'Certificat telc B2' });
  await expect(pending.getByText('En cours de vérification')).toBeVisible();
  await expect(qualification(page)).toContainText('Certificat en cours de vérification');
  await expect(page.getByText('Un certificat attend la vérification : retirez-le pour en déposer un autre.')).toBeVisible();
  await expect(depositForm(page)).toHaveCount(0);

  // Retrait avant la décision : le scan est effacé, la qualification revient à « à déposer ».
  await pending.getByRole('button', { name: 'Retirer le certificat' }).click();
  const confirm = page.getByRole('dialog', { name: 'Retirer ce certificat ?' });
  await confirm.getByRole('button', { name: 'Retirer le certificat' }).click();
  await expect(page.getByRole('status').getByText('Certificat retiré : son scan est effacé.')).toBeVisible();
  await expect(pending.getByText('Retiré', { exact: true })).toBeVisible();
  await expect(qualification(page)).toContainText('Déposez un certificat de langue');
  await expect(depositForm(page)).toBeVisible();
});

test('professeur certifié : niveau, niveaux enseignables, niveaux du profil limités au certificat', async ({ page }) => {
  await page.goto('/espace/profil?onglet=certificats&as=professeur&reset=1');
  await expect(qualification(page)).toContainText('Certifié B2', FIRST_LOAD);
  await expect(qualification(page)).toContainText('Certificat Goethe-Institut vérifié par LinguaKlar. Votre certificat B2 vous permet d’enseigner jusqu’au niveau B1.');
  await expect(qualification(page).getByRole('list', { name: 'Niveaux que vous pouvez enseigner' }).getByRole('listitem')).toHaveText(['A1', 'A2', 'B1']);
  await expect(page.getByRole('article', { name: 'Certificat Goethe-Institut B2' }).getByText('Vérifié par LinguaKlar', { exact: true })).toBeVisible();
  // Déjà certifié : le dépôt d'un autre certificat reste possible, replié.
  await expect(depositForm(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Déposer un autre certificat' }).click();
  await expect(depositForm(page)).toBeVisible();
  // Aucun bandeau d'échéance sur l'accueil d'un professeur certifié.
  await page.getByRole('tab', { name: 'Profil' }).click();
  const teaching = page.getByRole('region', { name: 'Enseignement' });
  await expect(teaching.getByRole('checkbox', { name: /^B2/ })).toBeDisabled();
  await expect(teaching.getByRole('checkbox', { name: /^C1/ })).toBeDisabled();
  await expect(teaching.getByRole('checkbox', { name: /^B1/ })).toBeEnabled();
  await expect(teaching.getByText('Votre certificat B2 vous permet d’enseigner jusqu’au niveau B1.')).toBeVisible();
  await page.goto('/espace?as=professeur');
  await expect(page.getByRole('heading', { level: 1, name: 'Vue d’ensemble' })).toBeVisible(FIRST_LOAD);
  await expect(page.getByRole('region', { name: 'Certificat de langue' })).toHaveCount(0);
});

test('échéance passée : bandeau rouge, fiche retirée de l’annuaire, certificat en attente pour un autre', async ({ page }) => {
  await page.goto('/espace?as=professeur-expire&reset=1');
  const banner = page.getByRole('region', { name: 'Certificat de langue' });
  await expect(banner).toContainText('Échéance passée : certificat à faire vérifier', FIRST_LOAD);
  await expect(banner).toContainText('Vous gardez vos élèves actuels');
  await page.goto('/espace/profil?as=professeur-expire');
  await expect(page.getByText('Certificat de langue à faire vérifier')).toBeVisible(FIRST_LOAD);
  // Certificat en attente (Olivier Marchand) : bandeau bleu, compte à rebours.
  await page.goto('/espace?as=professeur-a-verifier');
  await expect(page.getByRole('region', { name: 'Certificat de langue' })).toContainText('Certificat en cours de vérification', FIRST_LOAD);
  await expect(page.getByRole('region', { name: 'Certificat de langue' }).getByRole('link', { name: 'Voir mon certificat' })).toBeVisible();
});

test('390 px : qualification, certificats et dépôt sans débordement', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace/profil?onglet=certificats&as=professeur-sans-certificat&reset=1');
  await expect(qualification(page)).toBeVisible(FIRST_LOAD);
  await expect(depositForm(page)).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  const send = depositForm(page).getByRole('button', { name: 'Envoyer le certificat' });
  const box = await send.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThan(280);
  await page.goto('/espace/profil?onglet=certificats&as=professeur');
  await expect(qualification(page)).toContainText('Certifié B2', FIRST_LOAD);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

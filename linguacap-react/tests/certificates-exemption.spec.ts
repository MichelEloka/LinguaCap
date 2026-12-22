import { expect as baseExpect, test, type Page } from '@playwright/test';

// Exemption du certificat d'un professeur et titre en attente (EVO-142, décisions du 22/12/2026) sur le simulateur
// (`npm run dev:mock`) : sans le droit « Exempter un professeur du certificat », ni bouton ni exemption ; donné par le
// supra, Inès exempte Olivier Marchand jusqu'au B1 avec un motif (niveau puis motif obligatoires, confirmation), état et
// journal ; seul le chef ou le supra retire l'exemption, avec un motif. Côté élève : « Professeur en attente de
// certificat » à l'accueil, dans la messagerie, au contrat et chez le suiveur, avis à la réaffectation, puis plus rien
// une fois le titre acquis ; annuaire : la mention à la place de « Certifié ». 390 px et thème sombre.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
const FIRST_LOAD = { timeout: 45_000 };
test.describe.configure({ timeout: 150_000 });

const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const OLIVIER = id(0x2c01);
const NORA = id(0x105);
const INES = id(0x301);
const PENDING = 'Professeur en attente de certificat';
const MOTIF = 'Professeur d’allemand diplômé, certificat déjà contrôlé par l’école partenaire.';

const bell = (page: Page) => page.getByRole('button', { name: /^Notifications/ });
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const sheetOf = (page: Page, name: string) => page.getByRole('dialog', { name: `Fiche de ${name}` });

async function openUserSheet(page: Page, as: string, userId: string, name: string, reset = false) {
  await page.goto(`/espace/utilisateurs?as=${as}${reset ? '&reset=1' : ''}`);
  await expect(page.getByRole('tab', { name: 'Comptes' })).toHaveAttribute('aria-selected', 'true', FIRST_LOAD);
  await page.goto(`/espace/utilisateurs?as=${as}&fiche=${userId}`);
  const sheet = sheetOf(page, name);
  await expect(sheet).toBeVisible(FIRST_LOAD);
  return sheet;
}

async function expectNotice(page: Page, title: string) {
  await bell(page).click(FIRST_LOAD);
  await expect(page.getByRole('dialog', { name: 'Notifications' }).getByText(title).first()).toBeVisible();
  await page.keyboard.press('Escape');
}

/** Le supra exempte Olivier jusqu'au niveau donné (droit par défaut du supra). */
async function supraExempts(page: Page, level: string) {
  const sheet = await openUserSheet(page, 'supra-admin', OLIVIER, 'Olivier Marchand');
  await sheet.getByRole('button', { name: 'Exempter du certificat' }).click();
  const dialog = page.getByRole('dialog', { name: 'Exempter Olivier Marchand du certificat' });
  await dialog.getByRole('radiogroup', { name: 'Niveau le plus haut qu’il peut enseigner' }).getByRole('radio', { name: level }).click();
  await dialog.getByLabel('Motif de l’exemption').fill(MOTIF);
  await dialog.getByRole('button', { name: 'Continuer' }).click();
  await dialog.getByRole('button', { name: 'Confirmer l’exemption' }).click();
  await expect(page.getByRole('status').getByText(`Olivier Marchand est exempté du certificat jusqu’au niveau ${level}.`)).toBeVisible();
}

test('droit « Exempter un professeur du certificat » : sans lui pas de bouton ; Inès exempte avec un niveau et un motif ; le chef retire', async ({ page }) => {
  // Inès, administratrice sans le droit : l'état, l'explication, pas de bouton.
  let sheet = await openUserSheet(page, 'admin', OLIVIER, 'Olivier Marchand', true);
  await expect(sheet.getByText('Exemption du certificat', { exact: true })).toBeVisible();
  await expect(sheet.getByText(PENDING, { exact: true })).toBeVisible(FIRST_LOAD);
  await expect(sheet.getByText('Il vous faut le droit « Exempter un professeur du certificat », que le supra ou le chef administrateur peut vous donner.')).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Exempter du certificat' })).toHaveCount(0);

  // Le supra lui donne le droit.
  const ines = await openUserSheet(page, 'supra-admin', INES, 'Inès Morel');
  const right = ines.getByRole('switch', { name: /^Exempter un professeur du certificat/ });
  await expect(right).not.toBeChecked(FIRST_LOAD);
  await right.click();
  await expect(page.getByText('Droit « Exempter un professeur du certificat » donné.')).toBeVisible();

  // Inès exempte Olivier : niveau, puis motif obligatoires, puis confirmation.
  sheet = await openUserSheet(page, 'admin', OLIVIER, 'Olivier Marchand');
  await sheet.getByRole('button', { name: 'Exempter du certificat' }).click(FIRST_LOAD);
  const dialog = page.getByRole('dialog', { name: 'Exempter Olivier Marchand du certificat' });
  await dialog.getByRole('button', { name: 'Continuer' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Choisissez le niveau le plus haut que ce professeur peut enseigner.');
  await dialog.getByRole('radiogroup', { name: 'Niveau le plus haut qu’il peut enseigner' }).getByRole('radio', { name: 'B1' }).click();
  await dialog.getByRole('button', { name: 'Continuer' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Indiquez le motif de l’exemption : il est gardé dans le journal de l’administration.');
  await dialog.getByLabel('Motif de l’exemption').fill(MOTIF);
  await dialog.getByRole('button', { name: 'Continuer' }).click();
  await expect(dialog.getByText('Exempter Olivier Marchand du certificat de langue jusqu’au niveau B1 ?')).toBeVisible();
  await expect(dialog.getByText(`Motif : « ${MOTIF} »`)).toBeVisible();
  await dialog.getByRole('button', { name: 'Confirmer l’exemption' }).click();
  await expect(page.getByRole('status').getByText('Olivier Marchand est exempté du certificat jusqu’au niveau B1.')).toBeVisible();
  await expect(sheet.getByText(/Exempté jusqu’au niveau B1, par Inès Morel le .+\. Il peut enseigner les niveaux A1, A2 et B1\./)).toBeVisible();
  await expect(sheet.getByText(`Motif : « ${MOTIF} »`)).toBeVisible();
  // Inès n'est ni chef ni supra : pas de retrait.
  await expect(sheet.getByText('Seul le chef ou le supra administrateur peut retirer l’exemption.')).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Retirer l’exemption' })).toHaveCount(0);

  // Journal de l'administration : l'action et son motif.
  await page.goto('/espace/journal?as=admin');
  const journal = page.getByRole('region', { name: 'Journal des actions' }).last();
  await expect(journal.getByText(/a exempté un professeur du certificat de langue \(niveaux A1 à B1\), motif : « Professeur d’allemand diplômé/).first()).toBeVisible(FIRST_LOAD);

  // Olivier : titre acquis, niveaux A1 à B1, avis dans la cloche.
  await page.goto('/espace/profil?onglet=certificats&as=professeur-a-verifier');
  await expect(page.getByText('Exempté du certificat (niveaux A1 à B1)')).toBeVisible(FIRST_LOAD);
  await expectNotice(page, 'Vous êtes exempté du certificat de langue');

  // Le supra nomme Inès chef administrateur : elle retire l'exemption, avec un motif.
  const chief = await openUserSheet(page, 'supra-admin', INES, 'Inès Morel');
  await chief.getByRole('button', { name: 'Nommer chef administrateur' }).click();
  await page.getByRole('dialog', { name: 'Nommer le chef administrateur ?' }).getByRole('button', { name: 'Nommer' }).click();
  await expect(page.getByText('Inès Morel est chef administrateur.')).toBeVisible();

  sheet = await openUserSheet(page, 'admin', OLIVIER, 'Olivier Marchand');
  await sheet.getByRole('button', { name: 'Retirer l’exemption' }).click(FIRST_LOAD);
  const revoke = page.getByRole('dialog', { name: 'Retirer l’exemption de Olivier Marchand' });
  await revoke.getByRole('button', { name: 'Retirer l’exemption' }).click();
  await expect(revoke.getByRole('alert')).toHaveText('Indiquez le motif du retrait de l’exemption.');
  await revoke.getByLabel('Motif du retrait').fill('Exemption accordée avant la réception de son certificat telc.');
  await revoke.getByRole('button', { name: 'Retirer l’exemption' }).click();
  await expect(page.getByRole('status').getByText('L’exemption de Olivier Marchand est retirée.')).toBeVisible();
  await expect(sheet.getByText(PENDING, { exact: true })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Exempter du certificat' })).toBeVisible();
  await sheet.getByText('Exemptions retirées (1)').click();
  await expect(sheet.getByText(/Jusqu’au niveau B1 : accordée par Inès Morel le .+, retirée par Inès Morel le .+ \(« Exemption accordée avant/)).toBeVisible();

  // Olivier revient au statut de son certificat en attente ; il est prévenu.
  await page.goto('/espace/profil?onglet=certificats&as=professeur-a-verifier');
  await expect(page.getByText('Exempté du certificat (niveaux A1 à B1)')).toHaveCount(0, FIRST_LOAD);
  await expectNotice(page, 'Votre exemption du certificat de langue a été retirée');
});

test('élève et suiveur : « Professeur en attente de certificat » à l’accueil, dans la messagerie et au contrat, puis plus rien quand le titre est acquis', async ({ page }) => {
  // Inès réaffecte Nora à Olivier (telc B1 en attente) : Nora est prévenue.
  const nora = await openUserSheet(page, 'admin', NORA, 'Nora Lefèvre', true);
  await nora.getByRole('combobox', { name: /^Professeur référent/ }).selectOption({ label: 'Olivier Marchand' });
  await nora.getByRole('button', { name: 'Réaffecter' }).click();
  await expect(page.getByText('Professeur référent mis à jour.')).toBeVisible();

  await page.goto('/espace?as=eleve-parcours');
  const line = page.getByRole('note').filter({ hasText: 'Votre professeur : Olivier Marchand' });
  await expect(line).toBeVisible(FIRST_LOAD);
  await expect(line.getByText(PENDING)).toBeVisible();
  await expectNotice(page, 'Votre professeur est en attente de certificat');

  // Messagerie : la liste et l'en-tête du fil.
  await page.goto('/espace/messages?as=eleve-parcours');
  const row = page.getByRole('button', { name: /Olivier Marchand/ }).first();
  await expect(row).toBeVisible(FIRST_LOAD);
  await expect(row.getByText(PENDING)).toBeVisible();
  await row.click();
  await expect(page.getByRole('heading', { name: 'Olivier Marchand', level: 2 })).toBeVisible();
  await expect(page.locator('.ex-thread-title-pending')).toHaveText(PENDING);

  // Contrat : à côté du nom du professeur.
  await page.goto('/espace/contrat?as=eleve-parcours');
  await expect(page.locator('.lct-title-pending')).toHaveText(PENDING, FIRST_LOAD);

  // Suiveur de Nora (Anne Rousseau) : la mention suit le nom du professeur.
  await page.goto(`/espace/suivi/${NORA}?as=suiveur-tutrice`);
  await expect(page.getByText('Professeur : Olivier Marchand')).toBeVisible(FIRST_LOAD);
  await expect(page.getByText(PENDING)).toBeVisible();

  // Le supra exempte Olivier jusqu'au A2 : le titre est acquis, Nora est prévenue, la mention disparaît.
  await supraExempts(page, 'A2');
  await page.goto('/espace?as=eleve-parcours');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible(FIRST_LOAD);
  await expectNotice(page, 'Votre professeur a obtenu son titre');
  await expect(page.getByText(PENDING)).toHaveCount(0);
  await page.goto('/espace/contrat?as=eleve-parcours');
  await expect(page.getByText('Olivier Marchand').first()).toBeVisible(FIRST_LOAD);
  await expect(page.getByText(PENDING)).toHaveCount(0);
  await page.goto(`/espace/suivi/${NORA}?as=suiveur-tutrice`);
  await expect(page.getByText('Professeur : Olivier Marchand')).toBeVisible(FIRST_LOAD);
  await expect(page.getByText(PENDING)).toHaveCount(0);
});

test('annuaire : la mention à la place de « Certifié » pendant les 30 jours ; 390 px et thème sombre', async ({ page }) => {
  // Olivier accueille de nouveaux élèves : sa fiche entre dans l'annuaire.
  await page.goto('/espace/profil?as=professeur-a-verifier&reset=1');
  const teaching = page.getByRole('region', { name: 'Enseignement' });
  await teaching.getByRole('radio', { name: /J’accueille de nouveaux élèves/ }).check(FIRST_LOAD);
  await teaching.getByRole('button', { name: 'Enregistrer mes préférences' }).click();
  await expect(page.getByText('Vos préférences d’enseignement sont enregistrées.')).toBeVisible();

  // Hugo (élève autonome) choisit l'allemand, puis ouvre l'annuaire.
  await page.goto('/espace?as=eleve-autonome');
  await page.getByRole('radio', { name: /Allemand/ }).check({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Choisir cette langue' }).click();
  await expect(page.getByRole('heading', { name: /Situons votre niveau/ })).toBeVisible();
  await page.goto('/espace/professeurs');
  const teachers = page.getByRole('list', { name: 'Professeurs disponibles' });
  const card = teachers.getByRole('article', { name: 'Fiche de Olivier Marchand' });
  await expect(card).toBeVisible(FIRST_LOAD);
  await expect(card.getByText(PENDING)).toBeVisible();
  await expect(card.getByText(/^Certifié/)).toHaveCount(0);
  await expect(teachers.getByRole('article', { name: 'Fiche de Marie Weber' }).getByText('Certifié B2 · Goethe-Institut')).toBeVisible();
  await card.getByRole('button', { name: 'Voir la fiche de Olivier Marchand' }).click();
  const sheet = page.getByRole('dialog', { name: 'Olivier Marchand' });
  await expect(sheet.getByText(PENDING)).toBeVisible();
  await expect(sheet.getByText(/^Certifié/)).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Téléphone et thème sombre : annuaire, accueil de l'élève, fiche du professeur côté administration.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  await expect(card.getByText(PENDING)).toBeVisible(FIRST_LOAD);
  await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');

  const nora = await openUserSheet(page, 'admin', NORA, 'Nora Lefèvre');
  await nora.getByRole('combobox', { name: /^Professeur référent/ }).selectOption({ label: 'Olivier Marchand' });
  await nora.getByRole('button', { name: 'Réaffecter' }).click();
  await expect(page.getByText('Professeur référent mis à jour.')).toBeVisible();
  await page.goto('/espace?as=eleve-parcours');
  await expect(page.getByRole('note').filter({ hasText: 'Votre professeur : Olivier Marchand' })).toBeVisible(FIRST_LOAD);
  await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(0);

  const olivier = await openUserSheet(page, 'admin', OLIVIER, 'Olivier Marchand');
  await expect(olivier.getByText(PENDING, { exact: true })).toBeVisible(FIRST_LOAD);
  await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

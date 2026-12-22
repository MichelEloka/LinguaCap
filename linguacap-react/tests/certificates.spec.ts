import { expect as baseExpect, test, type Page } from '@playwright/test';

// Équivalences avec les certificats (EVO-019) sur le simulateur (`npm run dev:mock`, port 5191) : choix de l'objectif,
// parcours de l'élève, espace exercices (liste et bloc repliable), avertissement de non-affiliation partout, saisie dans
// l'éditeur du catalogue (ordre, portée « Plusieurs niveaux », retrait) répercutée chez l'élève ; banque d'examens de
// passage lue dans le catalogue (sujets à la structure identique, lecture seule).
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
// Le serveur de développement compile les écrans à la demande : lent au premier passage quand la suite tourne en parallèle.
test.describe.configure({ timeout: 60_000 });

const DISCLAIMER = 'Équivalence indicative. LinguaKlar n’est affilié à aucun organisme certificateur et ne délivre pas ces certificats.';
/** Écran qui porte déjà la mention de non-affiliation : la liste ne rappelle que la nature indicative. */
const NOTE = 'Équivalence indicative : LinguaKlar ne délivre pas ces certificats.';
const affiliation = /n’est affilié à aucun organisme certificateur/;
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('choix de l’objectif : examens du niveau visé, repliés à 390 px', async ({ page }) => {
  await page.goto('/espace?as=eleve-autonome&reset=1');
  await page.getByRole('radio', { name: /Allemand/ }).check({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Choisir cette langue' }).click();
  await page.getByRole('button', { name: /Je n’ai jamais étudié/ }).click();
  await page.getByRole('button', { name: /Choisir mon objectif/ }).click();
  const targets = page.getByRole('group', { name: 'Niveau visé' });
  const b1 = targets.getByRole('radio', { name: /B1 · Seuil/ });
  await expect(b1).toBeEnabled();
  await b1.check();

  const line = page.locator('.lo-certificates');
  await expect(line).toContainText('Niveau visé par les examens Goethe-Zertifikat B1, telc Deutsch B1 et ÖSD Zertifikat B1');
  await expect(line).toContainText('indicatif');
  await expect(line).toContainText(DISCLAIMER);
  await expect(page.locator('main')).not.toContainText(/certificat LinguaKlar|certificat de niveau/i);

  await targets.getByRole('radio', { name: /A2/ }).check();
  await expect(line).toContainText('Goethe-Zertifikat A2, telc Deutsch A2 et ÖSD Zertifikat A2');
  await expect(line).not.toContainText('B1');

  // Petit écran : deux intitulés, le troisième derrière « et 1 autre ».
  await page.setViewportSize({ width: 390, height: 844 });
  const more = line.getByRole('button', { name: 'et 1 autre' });
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await more.click();
  await expect(line.getByRole('button', { name: 'masquer' })).toHaveAttribute('aria-expanded', 'true');
  await expect(line.locator('.ceq-row').filter({ hasText: 'ÖSD Zertifikat A2' })).toContainText('ÖSD');
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

test('parcours et espace exercices : niveau visé, liste du niveau et bloc repliable du modèle de certification', async ({ page }) => {
  // Parcours de Nora (A0 vers A2) : examens du niveau visé du parcours.
  await page.goto('/espace/planning?as=eleve-parcours&reset=1');
  const path = page.locator('.lpa-certificates');
  await expect(path).toContainText('Niveau visé par les examens Goethe-Zertifikat A2, telc Deutsch A2 et ÖSD Zertifikat A2', { timeout: 30_000 });
  await expect(path).toContainText(DISCLAIMER);

  // Espace exercices B1 : liste sous les modèles de certification, mention générique du format conservée.
  await page.goto('/espace/exercices/b1?as=eleve-suivi&reset=1');
  const list = page.getByRole('region', { name: 'Équivalences indicatives du niveau B1' });
  await expect(list).toContainText('Examens de niveau B1', { timeout: 30_000 });
  await expect(list.getByRole('listitem')).toHaveCount(3);
  await expect(list.getByRole('listitem').first()).toContainText('Goethe-Zertifikat B1');
  await expect(list.getByRole('listitem').first()).toContainText('Goethe-Institut');
  await expect(list).toContainText(NOTE);
  await expect(page.getByText('(format de type Goethe-Zertifikat, telc, ÖSD)')).toBeVisible();
  // Une seule mention de non-affiliation par écran.
  await expect(page.getByText(affiliation)).toHaveCount(1);
  await expect(list.locator('img, a')).toHaveCount(0);

  // Modèle de certification : bloc fermé par défaut, contenu rendu à l'ouverture.
  await page.goto('/espace/exercices/b1/certification/1?as=eleve-suivi');
  const details = page.locator('details.ceq');
  await expect(details.locator('summary')).toContainText('Correspondance avec les certificats');
  await expect(details.locator('summary')).toContainText('Niveau B1 · 3 examens');
  await expect(details).not.toHaveAttribute('open');
  await expect(page.getByText('ÖSD Zertifikat B1')).toHaveCount(0);
  await details.locator('summary').click();
  await expect(details.getByText('ÖSD Zertifikat B1')).toBeVisible();
  await expect(details).toContainText(NOTE);
  await expect(page.getByText(affiliation)).toHaveCount(1);

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.goto('/espace/exercices/b1?as=eleve-suivi');
  await expect(page.getByRole('region', { name: 'Équivalences indicatives du niveau B1' })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

test('catalogue : équivalences d’un niveau modifiées (ordre, portée, retrait) puis vues par l’élève', async ({ page }) => {
  await page.goto('/espace/catalogue?as=admin&reset=1');
  // B2 : TestDaF couvre plusieurs niveaux.
  await page.getByRole('button', { name: 'Modifier le niveau B2' }).click({ timeout: 30_000 });
  let drawer = page.getByRole('dialog', { name: 'Modifier le niveau B2' });
  let field = drawer.getByRole('group', { name: 'Équivalences avec les certificats' });
  await expect(field.getByLabel('Intitulé exact')).toHaveCount(4);
  await expect(field.getByLabel('Intitulé exact').nth(3)).toHaveValue('TestDaF');
  await expect(field.getByRole('radiogroup', { name: 'Niveaux couverts par TestDaF' }).getByRole('radio', { name: 'Plusieurs niveaux' }))
    .toHaveAttribute('aria-checked', 'true');
  await expect(field).toContainText(DISCLAIMER);
  await drawer.getByRole('button', { name: 'Annuler' }).click();

  // B1 : un examen ajouté puis monté en tête, ÖSD retiré.
  await page.getByRole('button', { name: 'Modifier le niveau B1' }).click();
  drawer = page.getByRole('dialog', { name: 'Modifier le niveau B1' });
  field = drawer.getByRole('group', { name: 'Équivalences avec les certificats' });
  await field.getByRole('button', { name: 'Ajouter un examen' }).click();
  await field.getByLabel('Intitulé exact').nth(3).fill('Examen fictif B1');
  await field.getByLabel('Organisme').nth(3).fill('Organisme de démonstration');
  await field.getByRole('radiogroup', { name: 'Niveaux couverts par Examen fictif B1' }).getByRole('radio', { name: 'Plusieurs niveaux' }).click();
  await field.getByLabel(/^Note/).nth(3).fill('Couvre B1 et B2');
  for (let step = 0; step < 3; step += 1) await field.getByRole('button', { name: 'Monter Examen fictif B1' }).click();
  await expect(field.getByLabel('Intitulé exact').first()).toHaveValue('Examen fictif B1');
  await expect(field.getByRole('button', { name: 'Monter Examen fictif B1' })).toBeDisabled();
  await field.getByRole('button', { name: 'Retirer ÖSD Zertifikat B1' }).click();
  await expect(field.getByLabel('Intitulé exact')).toHaveCount(3);
  await drawer.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(drawer).toHaveCount(0);

  // Rouvert, le niveau garde l'ordre saisi.
  await page.getByRole('button', { name: 'Modifier le niveau B1' }).click();
  drawer = page.getByRole('dialog', { name: 'Modifier le niveau B1' });
  await expect(drawer.getByLabel('Intitulé exact')).toHaveCount(3);
  await expect(drawer.getByLabel('Intitulé exact').first()).toHaveValue('Examen fictif B1');
  await drawer.getByRole('button', { name: 'Annuler' }).click();

  // Élève : la liste du niveau suit l'ordre de l'éditeur, la portée et la note.
  await page.goto('/espace/exercices/b1?as=eleve-suivi');
  const list = page.getByRole('region', { name: 'Équivalences indicatives du niveau B1' });
  await expect(list.getByRole('listitem')).toHaveCount(3, { timeout: 30_000 });
  await expect(list.getByRole('listitem').first()).toContainText('Examen fictif B1');
  await expect(list.getByRole('listitem').first()).toContainText('Couvre plusieurs niveaux');
  await expect(list.getByRole('listitem').first()).toContainText('Couvre B1 et B2');
  await expect(list).not.toContainText('ÖSD Zertifikat B1');
});

test('catalogue : banque d’examens de passage en lecture, trois sujets à la structure identique', async ({ page }) => {
  await page.goto('/espace/catalogue?as=admin&reset=1');
  await page.getByRole('radio', { name: /^Examens de passage/ }).click({ timeout: 30_000 });
  const a1 = page.locator('article.ed-level').filter({ has: page.getByRole('heading', { name: 'Allemand A1' }) });
  await expect(a1.getByText('Les sujets s’ajoutent par l’import des sources du contenu.')).toBeVisible();
  await expect(a1.getByRole('button', { name: /Nouvelle version/ })).toHaveCount(0);
  await a1.getByRole('link', { name: 'Ouvrir A1 examens de passage version 1' }).click();

  await expect(page.getByRole('heading', { name: 'A1 · examens de passage · version 1' })).toBeVisible();
  await expect(page.getByText('Lecture seule')).toBeVisible();
  await expect(page.getByText(/sujets à la structure identique/)).toBeVisible();
  const table = page.getByRole('table', { name: 'Épreuves communes aux sujets' });
  for (const section of ['Lesen', 'Hören', 'Schreiben', 'Sprechen']) await expect(table.getByRole('rowheader', { name: section })).toBeVisible();
  const subjects = page.getByRole('radiogroup', { name: 'Sujet affiché' });
  await expect(subjects.getByRole('radio')).toHaveCount(3);
  await subjects.getByRole('radio', { name: 'Sujet B' }).click();
  await expect(page.getByRole('heading', { level: 3, name: /^Sujet B · / })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retirer la banque' })).toBeVisible();
  await expect(page.locator('.ed-editor').locator('textarea, input')).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

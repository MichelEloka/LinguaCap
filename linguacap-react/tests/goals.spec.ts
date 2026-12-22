import { expect as baseExpect, test, type Page } from '@playwright/test';

// Objectif « certificat » et date de session (EVO-021, lot F10) sur le simulateur (`npm run dev:mock`, port 5191) :
// choix du certificat à l'accueil, examens blancs au format ajoutés au dernier niveau, date visée au-delà de la session
// refusée puis corrigée, ligne « Objectif : … » du parcours, de l'accueil et du contrat, élément « examen blanc » d'une
// séance (composant du lot F9), avenant qui change le certificat (élève puis professeur), vues du professeur (Awa) ; cloche
// du professeur avec les modules des objectifs et des examens blancs chargés ensemble ; aucun débordement à 390 px.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
// Le serveur de développement compile les écrans à la demande : lent au premier passage quand la suite tourne en parallèle.
test.describe.configure({ timeout: 120_000 });

const AWA = '00000000-0000-4000-8000-000000000104';
const affiliation = /n’est affilié à aucun organisme certificateur/;
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const isoIn = (days: number) => { const date = new Date(); date.setDate(date.getDate() + days); return date.toISOString().slice(0, 10); };

/** Séance publiée de l'élève qui porte l'examen blanc donné (état du simulateur). */
async function mockSession(page: Page, learnerId: string, itemId: string) {
  await page.waitForFunction(() => Boolean((window as unknown as { linguacapMock?: { state: () => unknown } }).linguacapMock?.state()));
  return page.evaluate(([learner, item]) => {
    const mock = (window as unknown as { linguacapMock: { state: () => { paths: { learnerId: string; status: string; liveSessions: { id: string; items: { id: string; kind: string }[] }[] }[] } } }).linguacapMock;
    const path = mock.state().paths.find((candidate) => candidate.learnerId === learner && candidate.status === 'active');
    return path?.liveSessions.find((session) => session.items.some((entry) => entry.id === item && entry.kind === 'mock'))?.id ?? null;
  }, [learnerId, itemId] as const);
}

test('accueil : certificat visé, examens blancs au format, date de session refusée puis corrigée, séance d’examen blanc', async ({ page }) => {
  await page.goto('/espace?as=eleve-suivi&reset=1');
  await expect(page.getByRole('heading', { name: /Situons votre niveau/ })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: /Je n’ai jamais étudié/ }).click();
  await page.getByRole('button', { name: /Choisir mon objectif/ }).click();

  // Niveau par défaut ; « Viser un certificat » change la question.
  const kind = page.getByRole('radiogroup', { name: 'Type d’objectif' });
  await expect(kind.getByRole('radio', { name: 'Viser un niveau' })).toHaveAttribute('aria-checked', 'true');
  await kind.getByRole('radio', { name: 'Viser un certificat' }).click();
  await expect(page.getByRole('heading', { name: 'Quel certificat visez-vous, et pour quand ?' })).toBeVisible();
  const validate = page.getByRole('button', { name: /Valider mon objectif|Avancez la date visée/ });
  await expect(validate).toBeDisabled();
  await expect(page.getByText('Choisissez le certificat que vous préparez.')).toBeVisible();

  // Certificats rangés par niveau publié ; le choix fixe le niveau et affiche l'avertissement de non-affiliation.
  await expect(page.getByRole('group', { name: 'Certificats de niveau B1' })).toBeVisible();
  await expect(page.getByRole('group', { name: /Certificats de niveau B2/ })).toHaveCount(0);
  await page.getByRole('group', { name: 'Certificats de niveau A1' }).getByRole('radio', { name: /telc Deutsch A1/ }).check();
  const choice = page.locator('.cg-choice');
  await expect(choice).toContainText('Objectif : telc Deutsch A1');
  await expect(choice).toContainText('validé par l’examen de passage LinguaKlar');
  await expect(choice).toContainText(affiliation);
  await expect(page.locator('.cg-mocks')).toContainText('2 examens blancs au format telc A1');
  await expect(page.locator('.cg-mocks')).toContainText('après le bilan intermédiaire, puis juste avant l’examen de passage');
  await expect(validate).toBeEnabled();

  // Date visée (6 mois) au-delà d'une session dans deux mois : refus, puis « Viser le … » la ramène avant.
  await page.getByRole('button', { name: /^6 mois, jusqu’au/ }).click();
  await page.getByLabel(/Date de votre session d’examen/).fill(isoIn(60));
  await expect(choice.getByText(/Votre objectif doit tomber avant la session du/)).toBeVisible();
  await expect(page.getByRole('button', { name: /Avancez la date visée/ })).toBeDisabled();
  await choice.getByRole('button', { name: /^Viser le / }).click();
  await expect(choice.getByText(/Votre objectif doit tomber avant la session du/)).toHaveCount(0);
  await expect(choice).toContainText(/session le \d+ \S+/);

  // Petit écran : pas de débordement, choix sur une colonne.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.cg-kind .kit-segmented')).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.getByRole('button', { name: /Valider mon objectif/ }).click();
  await expect(page.getByRole('heading', { name: 'Quels jours voulez-vous étudier ?' })).toBeVisible();
  await page.getByRole('button', { name: /Voir mon planning/ }).click();
  await expect(page.getByRole('heading', { name: 'Voici votre planning' })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: /Valider mon planning/ }).click();
  // « C'est parti » : nom exact de l'examen sous le récapitulatif, sans logo, avec le rappel que LinguaKlar ne le délivre pas.
  const start = page.locator('.lo-start-certificate');
  await expect(start).toContainText('Objectif : telc Deutsch A1', { timeout: 30_000 });
  await expect(start).toContainText('LinguaKlar prépare à cet examen sans le délivrer');
  await expect(start.locator('img')).toHaveCount(0);
  await expect(page.getByRole('complementary', { name: 'Votre carnet de route' })).toContainText('telc Deutsch A1');
  await page.getByRole('link', { name: 'Aller à mon accueil' }).click();

  // Accueil et parcours : ligne « Objectif : … · session le … ».
  await expect(page.locator('.ld-goal-certificate')).toContainText('Objectif : telc Deutsch A1', { timeout: 30_000 });
  await expect(page.locator('.ld-goal-certificate')).toContainText('session le');
  await page.goto('/espace/planning');
  const goal = page.locator('.lpa-certificate-goal');
  await expect(goal).toContainText('Objectif : telc Deutsch A1', { timeout: 30_000 });
  await expect(goal).toContainText(affiliation);
  await expect(page.locator('.lpa-certificates')).toHaveCount(0);
  await expect(page.getByText('Certificat visé', { exact: true })).toBeVisible();

  // Contrat n° 1 (en attente du professeur) : le certificat et la session font partie des termes.
  await page.goto('/espace/contrat');
  await expect(page.getByText('Certificat visé', { exact: true }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('telc Deutsch A1').first()).toBeVisible();

  // Séance de l'examen blanc : l'élément ouvre le sujet au format (composant du lot F9).
  const sessionId = await mockSession(page, '00000000-0000-4000-8000-000000000102', 'blanc-certificat-1');
  expect(sessionId).not.toBeNull();
  await page.goto(`/espace/seance/${sessionId}`);
  await page.getByRole('button', { name: /1er examen blanc au format/ }).first().click();
  const item = page.locator('.mk-session');
  await expect(item).toBeVisible({ timeout: 30_000 });
  await expect(item).toContainText('Examen blanc ·');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(item).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

test('avenant : l’élève vise un certificat, le professeur le valide, le parcours le reprend', async ({ page }) => {
  await page.goto('/espace/contrat?as=eleve-parcours&reset=1');
  await page.getByRole('button', { name: 'Proposer un avenant' }).click({ timeout: 30_000 });
  const drawer = page.getByRole('dialog');
  await drawer.getByLabel('Mon objectif').selectOption({ label: 'telc Deutsch A2' });
  await expect(drawer.getByText(/Niveau visé \(fixé par le certificat\)/)).toBeVisible();
  await expect(drawer).toContainText(affiliation);
  await expect(drawer.getByText(/2 examens blancs au format telc A2/)).toBeVisible();
  // Session antérieure à la date visée : envoi bloqué.
  await drawer.getByLabel(/Date de votre session d’examen/).fill(isoIn(20));
  await expect(drawer.getByText(/Votre objectif doit tomber avant la session du/)).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Envoyer à mon professeur' })).toBeDisabled();
  await drawer.getByRole('button', { name: 'Effacer la date de session' }).click();
  // Les examens blancs allongent le programme : l'engagement hebdomadaire se relève d'un geste.
  const adjust = drawer.getByRole('button', { name: /^Ajuster à/ });
  if (await adjust.isVisible()) await adjust.click();
  const send = drawer.getByRole('button', { name: 'Envoyer à mon professeur' });
  await expect(send).toBeEnabled();
  await send.click();
  await expect(page.getByText('Proposition envoyée à votre professeur.')).toBeVisible();
  await expect(page.locator('.lct-waiting')).toContainText('telc Deutsch A2');

  // Le professeur valide l'avenant depuis « Contrats ».
  await page.goto('/espace/contrats?as=professeur');
  const row = page.locator('.sct-row').filter({ hasText: 'Nora Lefèvre' });
  await expect(row).toContainText('telc Deutsch A2', { timeout: 30_000 });
  await row.getByRole('button', { name: 'Nora Lefèvre', exact: true }).click();
  await expect(page.getByRole('dialog').getByText('Certificat visé')).toBeVisible();
  await page.getByRole('button', { name: 'Valider le contrat' }).click();
  await expect(page.locator('.sct-row').filter({ hasText: 'Nora Lefèvre' })).toHaveCount(0);

  // Parcours de Nora : objectif repris, équivalences remplacées par la ligne du certificat.
  await page.goto('/espace/planning?as=eleve-parcours');
  await expect(page.locator('.lpa-certificate-goal')).toContainText('Objectif : telc Deutsch A2', { timeout: 30_000 });
  await expect(page.locator('.lpa-certificates')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.lpa-certificate-goal')).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

test('professeur : objectif d’Awa sur la fiche, le parcours et le formulaire d’avenant', async ({ page }) => {
  await page.goto(`/espace/eleves/${AWA}?as=professeur&reset=1`);
  const header = page.locator('.staff-profile-certificates');
  await expect(header).toContainText('Objectif : telc Deutsch A2', { timeout: 30_000 });
  await expect(header).toContainText('session le');

  await page.getByRole('tab', { name: /Parcours/ }).click();
  await expect(page.locator('.spx-certificate')).toContainText('Objectif : telc Deutsch A2');

  await page.getByRole('button', { name: /Proposer un avenant/ }).first().click();
  const drawer = page.getByRole('dialog', { name: 'Proposer un avenant' });
  const select = drawer.getByLabel(/Objectif|Certificat visé/).first();
  await expect(select.locator('option:checked')).toHaveText('telc Deutsch A2');
  // Catalogue chargé : les certificats des niveaux au-dessus du départ (A2, B1), aucun marqué « n'est plus proposé ».
  await expect(select.locator('option', { hasText: 'Goethe-Zertifikat B1' })).toHaveCount(1);
  await expect(select).not.toContainText('n’est plus proposé');
  await expect(drawer.getByText(/fixé par le certificat/)).toBeVisible();
  await select.selectOption({ label: 'Un niveau (sans certificat)' });
  await expect(drawer.getByText(/fixé par le certificat/)).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(drawer).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

test('cloche du professeur : servie avec les modules des objectifs et des examens blancs chargés ensemble', async ({ page }) => {
  await page.goto('/espace?as=professeur&reset=1');
  const bell = page.getByRole('button', { name: /^Notifications/ });
  await expect(bell).toHaveAccessibleName(/^Notifications, \d+ nouvelles?$/, { timeout: 30_000 });
  await bell.click();
  const panel = page.getByRole('dialog', { name: 'Notifications' });
  await expect(panel.getByRole('list', { name: 'À traiter' }).getByRole('link').first()).toBeVisible();
  await expect(panel.getByRole('link', { name: /Contrats à décider/ })).toBeVisible();
});

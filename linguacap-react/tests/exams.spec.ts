import { expect as baseExpect, test, type Page } from '@playwright/test';

// Examen de passage (EVO-017) sur le simulateur (`npm run dev:mock`, port 5191) : ouverture sans chronomètre, présentation
// (épreuves, règles, mention de format, équivalences du niveau), épreuves au chronomètre du serveur (avertissements,
// sauvegarde, remise automatique à zéro, pause de 10 minutes puis départ automatique de l'épreuve écrite suivante), deux
// écoutes par document, signalement sans question sur le cours, oral par fichier, correction par épreuve, échec puis
// nouvel essai sept jours plus tard avec un autre sujet, niveau suivant fermé, carte de la fiche élève et réouverture
// d'une épreuve (elle repasse « à passer », l'élève la reprend avec le temps accordé), affichage à 390 px.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
// Parcours longs (quatre épreuves, correction, nouvel essai) et écrans compilés à la demande quand la suite tourne en parallèle.
test.describe.configure({ timeout: 90_000 });

const DAY = 86_400_000;
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const navigate = (page: Page, url: string) => page.evaluate((target) => { history.pushState({}, '', target); dispatchEvent(new PopStateEvent('popstate')); }, url);

/** Parcours de Nora (A1 vers A2) : inscription du niveau en cours, lue dans l'état du simulateur. */
async function noraEnrollment(page: Page) {
  await page.waitForFunction(() => Boolean((window as unknown as { linguacapMock?: { state: () => unknown } }).linguacapMock?.state()));
  return page.evaluate(() => {
    type Path = { learnerId: string; steps: { status: string; enrollmentId: string | null }[] };
    const state = (window as unknown as { linguacapMock: { state: () => { users: { id: string; displayName: string }[]; paths: Path[] } } }).linguacapMock.state();
    const nora = state.users.find((user) => user.displayName.startsWith('Nora'));
    const path = state.paths.find((item) => item.learnerId === nora?.id);
    return { learnerId: nora?.id ?? '', enrollmentId: path?.steps.find((step) => step.status === 'active')?.enrollmentId ?? '' };
  });
}

async function openExam(page: Page) {
  await page.goto('/espace?as=eleve-parcours&reset=1');
  const nora = await noraEnrollment(page);
  await navigate(page, `/espace/evaluation/${nora.enrollmentId}/final`);
  await expect(page.getByRole('heading', { level: 1, name: 'Examen de fin de niveau' })).toBeVisible();
  await page.getByRole('button', { name: 'Ouvrir l’examen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Examen de passage A1' })).toBeVisible();
  return nora;
}

async function startSection(page: Page, name: string) {
  await page.getByRole('button', { name: new RegExp(`Commencer l’épreuve ${name}`) }).click();
  await expect(page.getByRole('dialog', { name: `Commencer l’épreuve ${name} ?` })).toBeVisible();
  await page.getByRole('button', { name: 'Démarrer le chronomètre' }).click();
  await expect(page.getByRole('timer')).toBeVisible();
}

async function finishSection(page: Page, name: string) {
  while (await page.getByRole('button', { name: 'Partie suivante' }).count()) await page.getByRole('button', { name: 'Partie suivante' }).click();
  await page.getByRole('button', { name: `Terminer l’épreuve ${name}` }).click();
  await page.getByRole('button', { name: 'Remettre l’épreuve' }).click();
  await expect(page.getByRole('status').filter({ hasText: `Épreuve ${name} terminée` })).toBeVisible();
}

function wav() {
  const size = 8000;
  const bytes = Buffer.alloc(44 + size, 128);
  bytes.write('RIFF', 0); bytes.writeUInt32LE(36 + size, 4); bytes.write('WAVE', 8); bytes.write('fmt ', 12);
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22); bytes.writeUInt32LE(8000, 24);
  bytes.writeUInt32LE(8000, 28); bytes.writeUInt16LE(1, 32); bytes.writeUInt16LE(8, 34); bytes.write('data', 36); bytes.writeUInt32LE(size, 40);
  return { name: 'oral.wav', mimeType: 'audio/wav', buffer: bytes };
}

/** Lesen, Hören (temps écoulé), Schreiben puis Sprechen : la copie part en correction. */
async function passAllSections(page: Page) {
  await startSection(page, 'Lesen');
  for (const choice of await page.getByRole('radio', { name: 'Falsch' }).all()) await choice.check();
  await finishSection(page, 'Lesen');
  await startSection(page, 'Hören');
  await page.clock.fastForward(21 * 60_000);
  await expect(page.getByRole('status').filter({ hasText: 'Épreuve Hören terminée' })).toContainText('Le temps est écoulé');
  // Pause de 10 minutes au plus : Schreiben commence seule, chronomètre compris.
  await expect(page.getByText(/Pause : Schreiben commence dans/)).toBeVisible();
  await page.clock.fastForward(10 * 60_000 + 5_000);
  await expect(page.getByRole('timer')).toBeVisible();
  await expect(page.locator('.ev-timer-section')).toContainText('Schreiben');
  await page.getByRole('textbox', { name: 'Votre texte' }).fill('Liebe Anna,\nich komme gern am Samstag.\nViele Grüße\nNora');
  await finishSection(page, 'Schreiben');
  await startSection(page, 'Sprechen');
  await page.locator('input[type="file"]').first().setInputFiles(wav());
  await page.getByRole('button', { name: 'Envoyer cet enregistrement' }).click();
  await expect(page.getByText('Enregistrement envoyé').first()).toBeVisible();
  await page.getByRole('button', { name: 'Partie suivante' }).click();
  await page.getByRole('button', { name: 'Terminer l’épreuve Sprechen' }).click();
  await page.getByRole('button', { name: 'Remettre l’épreuve' }).click();
  await expect(page.getByRole('heading', { name: 'Examen remis, correction en cours' })).toBeVisible();
}

test('présentation puis épreuves au chronomètre : avertissements, sauvegarde, deux écoutes, signalement et remise automatique', async ({ page }) => {
  await page.clock.install();
  await openExam(page);

  // Présentation : rien ne démarre avant le choix de l'élève.
  await expect(page.getByRole('heading', { name: 'Les quatre épreuves' })).toBeVisible();
  for (const section of ['Lesen', 'Hören', 'Schreiben', 'Sprechen']) await expect(page.locator('.ev-section-name').filter({ hasText: section })).toBeVisible();
  await expect(page.getByText(/^Sujet [ABC]$/)).toBeVisible();
  await expect(page.getByText('60 % par épreuve')).toBeVisible();
  await expect(page.getByText('Format de type Goethe-Zertifikat, telc, ÖSD. LinguaKarl n’est affilié à aucun organisme certificateur.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Équivalences indicatives du niveau A1' })).toContainText('telc Deutsch A1');
  await expect(page.getByText(/n’est affilié à aucun organisme certificateur/)).toHaveCount(1);
  await expect(page.getByRole('timer')).toHaveCount(0);
  await expect(page.locator('h1')).toHaveCount(1);

  // Lesen : chronomètre, sauvegarde automatique, avertissement à 5 minutes.
  await page.getByRole('button', { name: /Commencer l’épreuve Lesen · 25 min/ }).click();
  await page.getByRole('button', { name: 'Pas maintenant' }).click();
  await expect(page.getByRole('timer')).toHaveCount(0);
  await startSection(page, 'Lesen');
  await expect(page.getByRole('timer')).toHaveAccessibleName(/Temps restant : 2[45] minutes restantes/);
  await page.getByRole('radio', { name: 'Richtig' }).first().check();
  await page.clock.runFor(2_000);
  await expect(page.getByText(/Enregistré à/).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Poser une question' })).toHaveCount(0);
  await page.clock.fastForward(20 * 60_000 + 30_000);
  await expect(page.getByRole('alert').filter({ hasText: 'Plus que 5 minutes' })).toBeVisible();
  await page.clock.fastForward(4 * 60_000);
  await expect(page.getByRole('alert').filter({ hasText: 'Plus qu’une minute' })).toBeVisible();
  await finishSection(page, 'Lesen');
  await expect(page.locator('.ev-section-item.is-done')).toHaveCount(1);
  await expect(page.getByText(/Pause : Hören commence dans/)).toBeVisible();
  await expect(page.locator('.ev-section-item.is-ready')).toContainText('Commence seule à');

  // Hören : deux écoutes par document, sans retour en arrière ; signalement permis, sans question sur le cours.
  await startSection(page, 'Hören');
  const listen = page.getByRole('button', { name: 'Écouter le document' });
  await listen.click();
  await expect(page.getByText('Écoute 1 sur 2')).toBeVisible();
  await expect(page.getByRole('slider')).toHaveCount(0);
  await page.getByRole('button', { name: 'Signaler un problème' }).click();
  const report = page.getByRole('dialog', { name: 'Signaler un problème' });
  await expect(report).toBeVisible();
  await report.getByRole('button', { name: 'Annuler' }).click();
  await expect(page.getByRole('button', { name: 'Poser une question' })).toHaveCount(0);

  // À zéro, l'épreuve se remet seule et la suivante devient disponible.
  await page.clock.fastForward(21 * 60_000);
  await expect(page.getByRole('status').filter({ hasText: 'Épreuve Hören terminée' })).toContainText('Le temps est écoulé');
  await expect(page.getByRole('button', { name: /Commencer l’épreuve Schreiben/ })).toBeVisible();
  await expect(page.locator('.ev-section-item.is-done')).toHaveCount(2);
});

test('correction par épreuve, échec, niveau suivant fermé puis nouvel essai avec un autre sujet', async ({ page }) => {
  await page.clock.install();
  const nora = await openExam(page);
  const firstSubject = (await page.locator('.ev-hero-badges').getByText(/^Sujet [ABC]$/).textContent())?.trim();
  await passAllSections(page);
  await expect(page.getByText('Lesen et Hören sont déjà notés', { exact: false })).toBeVisible();

  // Correcteur indépendant (EVO-108 à EVO-111, ici la supra-administration ; jamais le professeur de l'élève) : file
  // « Examen de passage · A1 · sujet X », une épreuve par onglet, oral absent à 0 point.
  await page.goto('/espace/corrections?as=supra-admin');
  await page.getByRole('link', { name: /Corriger Examen de passage A1 de Nora/ }).click();
  await expect(page.getByRole('heading', { name: new RegExp(`Examen de passage · A1 · ${firstSubject?.replace('Sujet', 'sujet')} · tentative`) })).toBeVisible();
  for (const tab of ['Lesen', 'Hören', 'Schreiben', 'Sprechen', 'Synthèse']) await expect(page.getByRole('tab', { name: tab })).toBeVisible();
  for (const input of await page.locator('.ev-rubric input[type="number"]').all()) await input.fill('1');
  await page.getByRole('tab', { name: 'Sprechen' }).click();
  await expect(page.getByText('Aucune production remise')).toBeVisible();
  for (const input of await page.locator('.ev-rubric input[type="number"]').all()) await input.fill('1');
  await page.getByRole('tab', { name: 'Synthèse' }).click();
  await expect(page.locator('.ev-section-summary li')).toHaveCount(4);
  await page.getByRole('button', { name: 'Enregistrer la correction' }).click();
  await expect(page.getByRole('heading', { name: 'Examen à repasser' })).toBeVisible();

  // Élève : résultat par épreuve, date du nouvel essai, niveau suivant fermé.
  await page.goto('/espace?as=eleve-parcours');
  await navigate(page, `/espace/evaluation/${nora.enrollmentId}/final`);
  await expect(page.getByRole('heading', { name: 'Examen à repasser' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Scores par épreuve' })).toBeVisible();
  await expect(page.getByText(/Sous le seuil de 60 %/).first()).toBeVisible();
  await expect(page.getByText(/Nouvel essai possible à partir du/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Repasser l’examen' })).toBeDisabled();
  await navigate(page, '/espace/planning');
  await expect(page.getByText(/Examen de passage A1 à repasser à partir du/)).toBeVisible();
  await expect(page.getByRole('button', { name: /Ouvrir le niveau A2/ })).toHaveCount(0);

  // Sept jours plus tard : nouvel essai, autre sujet.
  await page.clock.fastForward(7 * DAY + 60_000);
  await navigate(page, `/espace/evaluation/${nora.enrollmentId}/final`);
  await page.getByRole('button', { name: 'Repasser l’examen avec un autre sujet' }).click();
  await expect(page.getByRole('heading', { name: 'Les quatre épreuves' })).toBeVisible();
  const secondSubject = (await page.locator('.ev-hero-badges').getByText(/^Sujet [ABC]$/).textContent())?.trim();
  expect(secondSubject).toBeTruthy();
  expect(secondSubject).not.toBe(firstSubject);
  await expect(page.locator('.ev-hero-badges')).toContainText('Tentative 2');
});

test('fiche élève : examen échoué d’Awa, puis réouverture d’une épreuve de Nora après un incident', async ({ page }) => {
  await page.clock.install();
  // Awa : échec en A2 (Hören sous le seuil), sujet passé et date du nouvel essai.
  await page.goto('/espace?as=professeur&reset=1');
  await page.waitForFunction(() => Boolean((window as unknown as { linguacapMock?: { state: () => unknown } }).linguacapMock?.state()));
  const awa = await page.evaluate(() => (window as unknown as { linguacapMock: { state: () => { users: { id: string; displayName: string }[] } } })
    .linguacapMock.state().users.find((user) => user.displayName.startsWith('Awa'))?.id);
  await navigate(page, `/espace/eleves/${awa}?onglet=parcours`);
  const card = page.locator('.ev-staff');
  await expect(card.getByRole('heading', { name: 'Examen de passage' })).toBeVisible();
  await expect(card).toContainText('Tentative 1 · Sujet A');
  await expect(card).toContainText('À repasser');
  await expect(card.getByRole('list', { name: 'Résultat par épreuve' })).toContainText('sous le seuil');
  await expect(card).toContainText(/Nouvel essai possible à partir du/);
  await expect(card).toContainText('Sujets déjà passés');

  // Nora termine Lesen ; son professeur référent la rouvre (+5 min, une fois).
  const nora = await openExam(page);
  await startSection(page, 'Lesen');
  await finishSection(page, 'Lesen');
  await page.goto('/espace?as=professeur');
  await navigate(page, `/espace/eleves/${nora.learnerId}?onglet=parcours`);
  await page.getByRole('button', { name: 'Rouvrir l’épreuve Lesen' }).click();
  const drawer = page.getByRole('dialog', { name: 'Rouvrir l’épreuve Lesen' });
  await expect(drawer).toBeVisible();
  await drawer.getByLabel('Temps ajouté (minutes)').fill('5');
  await drawer.getByLabel('Incident constaté').fill('Coupure de connexion signalée par l’élève.');
  await drawer.getByRole('button', { name: 'Rouvrir pour 5 min' }).click();
  await expect(page.locator('.ev-staff')).toContainText('rouverte (+5 min)');
  await expect(page.locator('.ev-staff')).toContainText('Incident : Coupure de connexion');
  await expect(page.getByRole('button', { name: 'Rouvrir l’épreuve Lesen' })).toHaveCount(0);

  // Lesen repasse « à passer » : l'élève la reprend avec le temps accordé ; le motif reste à l'équipe.
  await page.goto('/espace?as=eleve-parcours');
  await navigate(page, `/espace/evaluation/${nora.enrollmentId}/final`);
  await expect(page.getByText('Épreuve Lesen rouverte')).toBeVisible();
  await expect(page.getByText(/Coupure de connexion/)).toHaveCount(0);
  await page.getByRole('button', { name: /Reprendre l’épreuve Lesen · 5 min/ }).click();
  await page.getByRole('dialog', { name: 'Reprendre l’épreuve Lesen ?' }).getByRole('button', { name: 'Démarrer le chronomètre' }).click();
  await expect(page.getByRole('timer')).toHaveAccessibleName(/Temps restant : [45] minutes restantes/);
});

test('390 px : bandeau de temps sous la barre du haut, une partie à la fois, boutons pleine largeur', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.install();
  await openExam(page);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  const start = page.getByRole('button', { name: /Commencer l’épreuve Lesen/ });
  const startBox = await start.boundingBox();
  expect(startBox?.width ?? 0).toBeGreaterThan(300);
  await startSection(page, 'Lesen');
  const bar = page.locator('.ev-timerbar');
  const box = await bar.boundingBox();
  expect(box?.height).toBe(48);
  // Page défilée (après le retour en haut animé du démarrage) : le bandeau reste collé sous la barre du haut.
  await expect.poll(async () => {
    await page.evaluate(() => window.scrollTo(0, 600));
    return (await bar.boundingBox())?.y;
  }).toBe(56);
  await expect(page.locator('.ev-part')).toHaveCount(1);
  const next = await page.getByRole('button', { name: 'Partie suivante' }).boundingBox();
  expect(next?.width ?? 0).toBeGreaterThan(300);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

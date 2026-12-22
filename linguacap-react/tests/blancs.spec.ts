import { expect as baseExpect, test, type Page } from '@playwright/test';

// Examens blancs de l'espace exercices (EVO-018, EVO-020, lot F9) sur le simulateur (`npm run dev:mock`, port 5191) :
// bloc de l'accueil (formats, filtre, sujets originaux LinguaKlar), présentation du sujet (nom exact du format, mention,
// non-affiliation), résultat selon la règle du format (blocs écrit et oral du format telc, points par compétence notée,
// corrigé question par question), passage en conditions réelles (chronomètre du serveur, banque de mots des
// Sprachbausteine, pause de 10 minutes puis départ automatique, oral après 20 minutes de préparation), copie corrigée par
// la professeure, réglage « Productions d’entraînement en auto-évaluation » puis estimation personnelle (telc A1, l'écrit
// dans Lesen), élément de séance d'un objectif Goethe A1 servi par un modèle LinguaKlar, sujet proposé par la professeure
// (fiche élève › Entraînement) puis vu par Léa dans ses recommandations jusqu'à sa présentation ; aucun débordement à 390 px.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
// Parcours longs (quatre épreuves) et écrans compilés à la demande quand la suite tourne en parallèle.
test.describe.configure({ timeout: 150_000 });

const LEA = '00000000-0000-4000-8000-000000000102';
const affiliation = /n’est affilié à aucun organisme certificateur/;
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const navigate = (page: Page, url: string) => page.evaluate((target) => { history.pushState({}, '', target); dispatchEvent(new PopStateEvent('popstate')); }, url);

function wav() {
  const size = 8000;
  const bytes = Buffer.alloc(44 + size, 128);
  bytes.write('RIFF', 0); bytes.writeUInt32LE(36 + size, 4); bytes.write('WAVE', 8); bytes.write('fmt ', 12);
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22); bytes.writeUInt32LE(8000, 24);
  bytes.writeUInt32LE(8000, 28); bytes.writeUInt16LE(1, 32); bytes.writeUInt16LE(8, 34); bytes.write('data', 36); bytes.writeUInt32LE(size, 40);
  return { name: 'oral.wav', mimeType: 'audio/wav', buffer: bytes };
}

/** Épreuve en cours : bandeau du chronomètre avec le nom de l'épreuve. */
async function expectRunning(page: Page, name: string) {
  await expect(page.locator('.ev-timerbar .ev-timer-section')).toContainText(name, { timeout: 20_000 });
}

/**
 * Léa remet le sujet Goethe B1 par l'API du simulateur (graine sans copie en attente : la file et la cloche du professeur
 * des autres recettes restent inchangées) ; ses productions vont à Marie Weber.
 */
async function submitGoethe(page: Page) {
  await page.waitForFunction(() => Boolean((window as unknown as { linguacapMock?: { state: () => unknown } }).linguacapMock?.state()));
  await page.evaluate(async () => {
    // Module du simulateur servi par Vite (même instance que l'application) ; chemin en variable pour le typage des recettes.
    const simulator = '/src/integration/mock-api.ts';
    const api = await import(simulator) as { mockRequest: <T>(path: string, token?: string, options?: { method: 'POST' | 'PUT'; body?: unknown }) => Promise<T> };
    const lea = <T,>(path: string, options?: { method: 'POST' | 'PUT'; body?: unknown }) => api.mockRequest<T>(path, 'mock-eleve-suivi', options);
    type Part = { id: string; section: string; mode: string; questions: { id: string; options: { id: string }[] }[] };
    const exam = await lea<{ id: string }>('/assessments/mock-exams', { method: 'POST', body: { levelCode: 'B1', source: 'mock', number: 2 } });
    const base = `/assessments/mock-exams/${exam.id}`;
    for (const section of ['lesen', 'hoeren', 'schreiben', 'sprechen']) {
      await lea(`${base}/sections/${section}/start`, { method: 'POST', body: {} });
      const view = await lea<{ definition: { parts: Part[] } }>(base);
      const parts = view.definition.parts.filter((part) => part.section === section);
      const answers = Object.fromEntries(parts.filter((part) => part.mode === 'closed')
        .map((part) => [part.id, Object.fromEntries(part.questions.map((question) => [question.id, question.options[0]?.id ?? '']))]));
      const texts = Object.fromEntries(parts.filter((part) => part.mode === 'written')
        .map((part) => [part.id, 'Hallo Jonas,\nseit Montag arbeite ich in einem Reisebüro. Die Kollegen sind nett.\nViele Grüße\nLéa']));
      if (section !== 'sprechen') await lea(`${base}/answers`, { method: 'PUT', body: { answers, texts } });
      await lea(`${base}/sections/${section}/submit`, { method: 'POST', body: {} });
    }
  });
}

async function finishSection(page: Page, name: string) {
  while (await page.getByRole('button', { name: 'Partie suivante' }).count()) await page.getByRole('button', { name: 'Partie suivante' }).click();
  await page.getByRole('button', { name: `Terminer l’épreuve ${name}` }).click();
  await page.getByRole('button', { name: 'Remettre l’épreuve' }).click();
}

test('accueil, présentation et résultat selon la règle du format (Léa, telc B1)', async ({ page }) => {
  await page.goto('/espace?as=eleve-suivi&reset=1');
  await navigate(page, '/espace/exercices/b1#examens-blancs');
  const block = page.locator('#examens-blancs');
  await expect(block.getByRole('heading', { level: 2, name: 'Examens blancs' })).toBeVisible({ timeout: 30_000 });
  const telc = block.getByRole('link', { name: /^Sujet 1 · Wohnen und Nachbarschaft, telc B1/ });
  await expect(telc).toBeVisible();
  await expect(block.getByRole('link', { name: /^Sujet 2 · Arbeit und Freizeit, Goethe B1/ })).toBeVisible();
  await expect(block.getByRole('heading', { name: 'Modèles LinguaKlar' })).toBeVisible();
  await expect(block.getByText('Déjà travaillé en partie', { exact: false })).toBeVisible();
  await expect(block).toContainText('Sujets originaux LinguaKlar au format de type Goethe-Zertifikat, telc, ÖSD');
  // Une seule mention de non-affiliation par écran : celle de l'entrée « Préparer une certification ».
  await expect(page.getByText(affiliation)).toHaveCount(1);

  // Filtre par format : telc seul, avec le nom exact du format.
  await block.getByRole('radiogroup', { name: 'Format des examens blancs' }).getByRole('radio', { name: 'telc' }).click();
  await expect(block.getByRole('link', { name: /^Sujet 2 · Arbeit und Freizeit/ })).toHaveCount(0);
  await expect(block.locator('.mk-format-line')).toContainText('Format de type telc Deutsch B1');

  // 390 px : bloc lisible, aucun débordement.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(telc).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 900 });

  // Présentation : nom exact du format, épreuves dans l'ordre, règles réelles, mention et non-affiliation.
  await telc.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sujet 1 · Wohnen und Nachbarschaft' })).toBeVisible();
  await expect(page.locator('.mk-hero')).toContainText('Format de type telc Deutsch B1 · sujet original LinguaKlar');
  await expect(page.locator('.mk-section')).toHaveCount(4);
  await expect(page.getByText('Réussite : 60 % à l’écrit et 60 % à l’oral.')).toBeVisible();
  await expect(page.getByText('Chronomètre strict, tenu par le serveur')).toBeVisible();
  await expect(page.getByText(/Pause de 10 minutes au plus entre deux épreuves écrites/)).toBeVisible();
  await expect(page.getByText(/Sujet original LinguaKlar au format de type telc Deutsch B1/).last()).toContainText(affiliation);
  await expect(page.getByText(affiliation)).toHaveCount(1);
  await expect(page.getByRole('button', { name: /Commencer Lesen · 1 h 30/ })).toBeEnabled();

  // Résultat de la tentative corrigée : blocs écrit et oral, seuil de l'oral non atteint, compétences notées, corrigé.
  await page.locator('.mk-page .kit-list-item').first().click();
  const verdict = page.locator('.mk-verdict');
  await expect(verdict.getByRole('heading', { name: 'Seuil non atteint : à retravailler' })).toBeVisible();
  await expect(verdict).toContainText('Écrit 68 % · Oral 57 % : seuil de l’oral non atteint');
  await expect(verdict).toContainText('Corrigé par votre professeur');
  const rule = page.locator('.mk-rule-card');
  await expect(rule).toContainText('Réussite : 60 % à l’écrit et 60 % à l’oral.');
  await expect(rule.locator('.mk-bar')).toHaveCount(6);
  await expect(rule.locator('.mk-skills')).toContainText('Sprachbausteine');
  await expect(page.getByRole('heading', { name: 'Retour sur vos productions' })).toBeVisible();
  const correction = page.locator('.mk-correction');
  await correction.locator('summary', { hasText: 'Lesen' }).click();
  await expect(correction.locator('.sx-review').first()).toBeVisible();
  await expect(correction.locator('.sx-why').first()).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(verdict).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

test('passage en conditions réelles : banque de mots, pause puis départ automatique, oral après la préparation', async ({ page }) => {
  await page.clock.install();
  await page.goto('/espace?as=eleve-suivi&reset=1');
  await navigate(page, '/espace/exercices/b1/blancs/b1-m1');
  await page.getByRole('button', { name: /Commencer Lesen · 1 h 30/ }).click({ timeout: 30_000 });
  const dialog = page.getByRole('dialog', { name: 'Commencer l’épreuve Lesen ?' });
  await expect(dialog).toContainText('1 h 30 à partir de maintenant');
  await dialog.getByRole('button', { name: 'Démarrer le chronomètre' }).click();
  await expectRunning(page, 'Lesen');
  await expect(page.getByText(/Sujet original LinguaKlar au format de type telc Deutsch B1/).last()).toContainText(affiliation);

  // Sprachbausteine, Teil 4 : liste de 15 mots affichée une fois, une liste déroulante par trou.
  await page.getByRole('button', { name: /Teil 4 · Sprachbausteine/ }).click();
  const bank = page.locator('.ev-wordbank');
  await expect(bank.locator('li')).toHaveCount(15);
  const gaps = page.locator('.ev-gap select');
  await expect(gaps).toHaveCount(5);
  await gaps.nth(0).selectOption({ label: 'A. nicht' });
  await expect(bank.locator('li', { hasText: 'nicht' })).toHaveClass(/is-used/);
  await expect(bank).toContainText('1/5 trous remplis');
  await expect(gaps.nth(1).locator('option', { hasText: 'nicht' })).toHaveText('A. nicht · déjà placé');

  // 390 px : la liste reste collée sous le bandeau du chronomètre, sans débordement.
  await page.setViewportSize({ width: 390, height: 844 });
  await gaps.nth(4).scrollIntoViewIfNeeded();
  await expect(bank).toBeInViewport();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.getByRole('button', { name: 'Terminer l’épreuve Lesen' }).click();
  await page.getByRole('button', { name: 'Remettre l’épreuve' }).click();
  const pause = page.locator('.mk-break');
  await expect(pause.getByRole('heading', { name: 'Pause' })).toBeVisible();
  await expect(pause).toContainText('Épreuve Lesen remise');
  await pause.getByRole('button', { name: /Commencer Hören maintenant/ }).click();
  await expectRunning(page, 'Hören');
  await finishSection(page, 'Hören');

  // Pause de 10 minutes au plus : Schreiben commence seule, chronomètre compris.
  await expect(pause.getByRole('heading', { name: 'Pause' })).toBeVisible();
  await page.clock.fastForward(10 * 60_000 + 5_000);
  await expectRunning(page, 'Schreiben');
  await page.getByRole('textbox', { name: 'Votre texte' }).fill('Sehr geehrte Frau Weber,\nich schreibe Ihnen wegen der Hausordnung.\nMit freundlichen Grüßen\nLéa');
  await finishSection(page, 'Schreiben');

  // Sprechen : à la suite ou dans les 24 heures ; préparation de 20 minutes avec la feuille de tâches.
  await expect(pause.getByRole('heading', { name: 'Dernière épreuve : l’oral' })).toBeVisible();
  await expect(pause.getByRole('link', { name: 'Plus tard' })).toBeVisible();
  await pause.getByRole('button', { name: /Commencer Sprechen maintenant/ }).click();
  const prep = page.locator('.mk-prep');
  await expect(prep.getByRole('heading', { name: 'Préparez l’oral' })).toBeVisible();
  await expect(prep.locator('.mk-tasks li')).toHaveCount(3);
  await expect(prep.locator('.mk-prep-time')).toHaveText(/^(20:00|19:5\d)$/);
  await prep.getByRole('textbox', { name: /Vos notes/ }).fill('Wohnort, Arbeit, Hobbys');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(prep.getByRole('button', { name: /Je suis prêt/ })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 900 });
  await prep.getByRole('button', { name: /Je suis prêt/ }).click();
  await expectRunning(page, 'Sprechen');
  await page.locator('input[type="file"]').first().setInputFiles(wav());
  await page.getByRole('button', { name: 'Envoyer cet enregistrement' }).click();
  await expect(page.getByText('Enregistrement envoyé').first()).toBeVisible();
  await finishSection(page, 'Sprechen');

  // Remise : parties fermées notées, productions chez la professeure.
  await expect(page.locator('.mk-verdict').getByRole('heading', { name: 'Parties fermées corrigées, productions en attente' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Productions en attente de correction')).toBeVisible();
  await expect(page.locator('.mk-correction')).toBeVisible();
});

test('copie d’examen blanc corrigée par la professeure, puis résultat de Léa', async ({ page }) => {
  await page.goto('/espace?as=eleve-suivi&reset=1');
  await submitGoethe(page);
  await page.goto('/espace/corrections?as=professeur');
  const copy = page.getByRole('link', { name: /Corriger Examen blanc · Goethe B1 · Sujet 2 de Léa/ });
  await expect(copy).toBeVisible({ timeout: 30_000 });
  await expect(copy).toContainText('Entraînement');
  await copy.click();
  await expect(page.getByRole('heading', { name: /Examen blanc · Goethe B1 · Sujet 2 · Arbeit und Freizeit/ })).toBeVisible();
  await expect(page.getByText(/Sujet original LinguaKlar au format de type Goethe-Zertifikat B1/).first()).toBeVisible();
  for (const tab of ['Schreiben', 'Sprechen']) {
    await page.getByRole('tab', { name: tab }).click();
    for (const input of await page.locator('.ev-rubric input[type="number"]').all()) await input.fill('3');
  }
  await page.getByRole('button', { name: 'Enregistrer la correction' }).click();
  await expect(page.locator('.ev-mock-result .mk-rule-card')).toBeVisible({ timeout: 20_000 });

  await page.goto('/espace?as=eleve-suivi');
  await navigate(page, '/espace/exercices/b1/blancs/b1-m2');
  await page.locator('.mk-page .kit-list-item').first().click({ timeout: 30_000 });
  await expect(page.locator('.mk-verdict')).toContainText('Corrigé par votre professeur');
  await expect(page.locator('.mk-rule-card')).toContainText('Réussite : 60 % dans chaque épreuve.');
});

test('réglage d’auto-évaluation : la professeure l’active, Léa estime ses productions (telc A1, l’écrit dans Lesen)', async ({ page }) => {
  await page.goto('/espace?as=professeur&reset=1');
  await navigate(page, `/espace/eleves/${LEA}?onglet=entrainement`);
  const card = page.locator('.mk-staff').locator('..');
  await expect(page.getByRole('heading', { name: 'Examens blancs' })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.mk-staff-item')).toHaveCount(1);
  await expect(page.locator('.mk-staff-item').first()).toContainText('telc B1');
  await expect(card).toContainText('Écrit 68 %');
  const toggle = page.getByRole('switch', { name: /Productions d’entraînement en auto-évaluation/ });
  await expect(toggle).not.toBeChecked();
  await page.locator('.mk-switch').click();
  await expect(page.getByText('Léa Durand évaluera ses productions d’entraînement.', { exact: false })).toBeVisible();
  await expect(toggle).toBeChecked();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 900 });

  // Léa, telc A1 : trois épreuves (Hören, Lesen avec l'écrit, Sprechen), pas de préparation de l'oral.
  await page.goto('/espace?as=eleve-suivi');
  await navigate(page, '/espace/exercices/a1/blancs/a1-m1');
  await expect(page.locator('.mk-hero')).toContainText('Format de type telc Deutsch A1', { timeout: 30_000 });
  await expect(page.locator('.mk-section')).toHaveCount(3);
  await page.getByRole('button', { name: /Commencer Hören/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Démarrer le chronomètre' }).click();
  await expectRunning(page, 'Hören');
  await finishSection(page, 'Hören');
  await page.locator('.mk-break').getByRole('button', { name: /Commencer Lesen maintenant/ }).click();
  await expectRunning(page, 'Lesen');
  await page.getByRole('button', { name: /Teil 3 · Eine Nachricht schreiben/ }).click();
  await page.getByRole('textbox', { name: 'Votre texte' }).fill('Hallo Paul,\nwir gehen am Samstag ins Kino. Wir treffen uns um 19 Uhr am Kino. Ich kaufe die Karten.\nBis dann\nLéa');
  await finishSection(page, 'Lesen');
  await page.locator('.mk-break').getByRole('button', { name: /Commencer Sprechen maintenant/ }).click();
  await expectRunning(page, 'Sprechen');
  await expect(page.locator('.mk-prep')).toHaveCount(0);
  await finishSection(page, 'Sprechen');

  const self = page.locator('.mk-self');
  await expect(self.getByRole('heading', { name: 'Auto-évaluez vos productions' })).toBeVisible({ timeout: 20_000 });
  await expect(self).toContainText('Votre professeur vous propose de vous auto-évaluer sur l’entraînement.');
  await self.getByRole('button', { name: 'Enregistrer mon estimation' }).click();
  await expect(self.getByRole('alert')).toHaveText('Notez chaque critère de chaque production.');
  for (const input of await self.locator('.ev-rubric input[type="number"]').all()) await input.fill('4');
  await self.getByRole('button', { name: 'Enregistrer mon estimation' }).click();
  await expect(page.locator('.mk-verdict')).toContainText('Estimation personnelle');
  await expect(page.locator('.mk-rule-card .mk-skills')).toContainText('Schreiben');
});

test('objectif Goethe A1 : l’élément de séance propose un modèle LinguaKlar qui prépare aux mêmes épreuves', async ({ page }) => {
  await page.goto('/espace?as=eleve-suivi&reset=1');
  await expect(page.getByRole('heading', { name: /Situons votre niveau/ })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: /Je n’ai jamais étudié/ }).click();
  await page.getByRole('button', { name: /Choisir mon objectif/ }).click();
  await page.getByRole('radiogroup', { name: 'Type d’objectif' }).getByRole('radio', { name: 'Viser un certificat' }).click();
  await page.getByRole('group', { name: 'Certificats de niveau A1' }).getByRole('radio', { name: /Goethe-Zertifikat A1/ }).check();
  await page.getByRole('button', { name: /Valider mon objectif/ }).click();
  await expect(page.getByRole('heading', { name: 'Quels jours voulez-vous étudier ?' })).toBeVisible();
  await page.getByRole('button', { name: /Voir mon planning/ }).click();
  await expect(page.getByRole('heading', { name: 'Voici votre planning' })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: /Valider mon planning/ }).click();
  await page.getByRole('link', { name: 'Aller à mon accueil' }).click({ timeout: 30_000 });

  await page.waitForFunction(() => Boolean((window as unknown as { linguacapMock?: { state: () => unknown } }).linguacapMock?.state()));
  const sessionId = await page.evaluate((learner) => {
    type Live = { id: string; items: { id: string; kind: string }[] };
    const state = (window as unknown as { linguacapMock: { state: () => { paths: { learnerId: string; status: string; liveSessions: Live[] }[] } } }).linguacapMock.state();
    const path = state.paths.find((candidate) => candidate.learnerId === learner && candidate.status === 'active');
    return path?.liveSessions.find((session) => session.items.some((item) => item.id === 'blanc-certificat-1' && item.kind === 'mock'))?.id ?? null;
  }, LEA);
  expect(sessionId).not.toBeNull();
  await page.goto(`/espace/seance/${sessionId}`);
  await page.getByRole('button', { name: /1er examen blanc au format/ }).first().click({ timeout: 30_000 });
  const item = page.locator('.mk-session');
  await expect(item).toBeVisible({ timeout: 30_000 });
  await expect(item).toContainText('Examen blanc · Modèle LinguaKlar');
  await expect(item).toContainText('Pas encore de sujet au format exact Goethe');
  await expect(item.getByRole('link', { name: /Voir le sujet et commencer/ })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(item).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

test('proposition d’un examen blanc : la professeure propose un sujet, Léa le voit dans ses recommandations et ouvre sa présentation', async ({ page }) => {
  await page.goto('/espace?as=professeur&reset=1');
  await navigate(page, `/espace/eleves/${LEA}?onglet=entrainement`);
  await expect(page.getByRole('heading', { name: 'Examens blancs' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Proposer un examen blanc' }).click();
  const drawer = page.getByRole('dialog', { name: 'Proposer un examen blanc' });
  // Sujets du niveau rangés sous le nom exact de leur format (décision Q6) ; le sujet déjà passé est signalé.
  await expect(drawer.locator('optgroup[label="Format de type Goethe-Zertifikat B1"] option')).toHaveCount(1);
  await expect(drawer.locator('optgroup[label="Format de type telc Deutsch B1"] option')).toContainText(/passé le/);
  await drawer.getByRole('combobox', { name: 'Sujet' }).selectOption('b1-m2');
  const chosen = drawer.locator('.mk-propose-subject');
  await expect(chosen).toContainText('Format de type Goethe-Zertifikat B1');
  await expect(chosen).toContainText('Sujet original LinguaKlar');
  await expect(chosen).toContainText(affiliation);
  await drawer.getByRole('textbox', { name: /Un mot pour l’élève/ }).fill('En conditions réelles, une semaine avant la session.');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 900 });
  await drawer.getByRole('button', { name: 'Proposer', exact: true }).click();
  await expect(page.getByText('Examen blanc proposé à Léa Durand.')).toBeVisible();
  const proposals = page.locator('.kit-card').filter({ has: page.getByRole('heading', { name: 'Propositions' }) });
  await expect(proposals.locator('.kit-list-item').first()).toContainText('Sujet 2 · Arbeit und Freizeit');
  await expect(proposals.locator('.kit-list-item').first()).toContainText('examen blanc Goethe B1');
  await expect(proposals.locator('.kit-list-item').first()).toContainText('En attente');
  // Une proposition ouverte par sujet : le même sujet n'est plus proposable.
  await page.getByRole('button', { name: 'Proposer un examen blanc' }).click();
  await expect(drawer.getByRole('option', { name: /Arbeit und Freizeit.*déjà proposé/ })).toBeDisabled();
  await drawer.getByRole('button', { name: 'Annuler' }).click();

  // Léa : la proposition en tête des recommandations de l'espace exercices, puis la présentation du sujet.
  await page.goto('/espace/exercices/b1?as=eleve-suivi');
  const reco = page.locator('.xs-recos').getByRole('link', { name: /Sujet 2 · Arbeit und Freizeit/ });
  await expect(reco).toBeVisible({ timeout: 30_000 });
  await expect(reco).toContainText('Examen blanc proposé');
  await expect(reco).toContainText('Sujet complet au format de type Goethe-Zertifikat B1, proposé par votre professeur : « En conditions réelles, une semaine avant la session. »');
  await expect(reco).toContainText('Voir le sujet');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(reco).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 900 });
  await reco.click();
  await expect(page).toHaveURL(/\/espace\/exercices\/b1\/blancs\/b1-m2$/);
  await expect(page.locator('.mk-hero')).toContainText('Format de type Goethe-Zertifikat B1', { timeout: 30_000 });
  await expect(page.getByRole('button', { name: /Commencer Lesen/ })).toBeVisible();
});

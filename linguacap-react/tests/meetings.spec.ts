import { expect as baseExpect, test, type Page } from '@playwright/test';

// Rencontres en ligne prof-élève (EVO-137) sur le simulateur (`npm run dev:mock`) : invitation après le contrat et
// « Plus tard », proposition de l'élève, réponse du professeur avec le lien de visio (refus d'un lien inconnu, service
// reconnu par son domaine, aucun logo), « Rejoindre la rencontre » dans un nouvel onglet, déplacer, annuler (motif),
// suspendre et reprendre, présence et compte rendu, lus par l'élève, ses statistiques et son suiveur (moins de 15 ans),
// agenda du professeur ; 390 px, thème sombre et clavier.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 120_000 });

const NORA = '00000000-0000-4000-8000-000000000105';
const YANIS = '00000000-0000-4000-8000-000000000103';
/** Lundi 11 janvier 2027, 9 h à Paris : les rencontres proposées « demain » tombent le mardi 12. */
const MONDAY = new Date('2027-01-11T08:00:00Z');
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Nora (contrat signé, professeure Marie Weber) propose des rencontres depuis « Mes rencontres ». */
async function noraProposes(page: Page, frequency: 'Chaque semaine' | 'Une seule rencontre pour l’instant' = 'Chaque semaine') {
  await page.goto('/espace/rencontres?as=eleve-parcours');
  await page.getByRole('button', { name: 'Proposer une première rencontre' }).click();
  const dialog = page.getByRole('dialog', { name: 'Proposer une première rencontre' });
  await expect(dialog.getByLabel('Jour', { exact: true }).first()).toHaveValue('2027-01-12');
  await dialog.getByRole('radio', { name: frequency }).check();
  await dialog.getByRole('button', { name: 'Envoyer la proposition' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('En attente de la réponse de Marie Weber.')).toBeVisible();
}

/** La professeure accepte depuis la fiche de Nora (onglet « Rencontres »), avec un lien Google Meet. */
async function weberAccepts(page: Page) {
  await page.goto(`/espace/eleves/${NORA}?onglet=rencontres&as=professeur`);
  const offer = page.getByRole('region', { name: /Nora Lefèvre propose des rencontres en visio/ });
  await expect(offer).toBeVisible();
  await offer.getByLabel('Lien de la visio').fill('https://meet.google.com/abc-defg-hij');
  await expect(offer.getByRole('status')).toContainText('Lien reconnu : Google Meet');
  await offer.getByRole('button', { name: 'Accepter' }).click();
  await expect(offer).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Rencontres en visio', exact: true })).toBeVisible();
}

test('élève : invitation après le contrat, « Plus tard », proposition ; le professeur répond avec le lien ; rejoindre', async ({ page }) => {
  await page.clock.install({ time: MONDAY });
  await page.goto('/espace?as=eleve-parcours&reset=1');
  const invite = page.getByRole('region', { name: 'Fixez votre première rencontre avec Marie Weber' });
  await expect(invite).toBeVisible();
  await expect(invite.getByText('Recommandé : au moins une rencontre par semaine')).toBeVisible();
  await invite.getByRole('button', { name: 'Plus tard' }).click();
  await expect(invite).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: /^Bonjour Nora/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Fixez votre première rencontre avec Marie Weber' })).toHaveCount(0);

  // « Mes rencontres » : entrée de la navigation de l'élève accompagné ; l'invitation y reste.
  await noraProposes(page);
  await expect(page.locator('.ws-nav a[href="/espace/rencontres"]')).toHaveAttribute('aria-current', 'page');

  // La professeure : un lien d'un service inconnu est refusé ; Google Meet est reconnu (nom écrit, aucun logo).
  await page.goto(`/espace/eleves/${NORA}?onglet=rencontres&as=professeur`);
  const offer = page.getByRole('region', { name: /Nora Lefèvre propose des rencontres en visio/ });
  await expect(offer.getByText('Première rencontre : mardi 12 janvier à 18 h')).toBeVisible();
  await expect(offer.getByRole('link', { name: /Créer une réunion Google Meet/ })).toHaveAttribute('href', 'https://meet.google.com/new');
  await expect(offer.getByRole('link', { name: /Créer une réunion Google Meet/ })).toHaveAttribute('target', '_blank');
  await offer.getByLabel('Lien de la visio').fill('https://exemple.fr/visio');
  await offer.getByRole('button', { name: 'Accepter' }).click();
  await expect(offer.getByRole('alert')).toContainText('Collez le lien d’une visio connue');
  await offer.getByLabel('Lien de la visio').fill('https://meet.google.com/abc-defg-hij');
  await expect(offer.getByRole('status')).toContainText('Lien reconnu : Google Meet');
  await expect(offer.locator('img')).toHaveCount(0);
  await offer.getByRole('button', { name: 'Accepter' }).click();
  const series = page.getByRole('region', { name: 'Rencontres en visio', exact: true });
  await expect(series.getByText('Chaque semaine le mardi à 18 h · 45 min')).toBeVisible();
  await expect(series.getByText('Google Meet', { exact: true })).toBeVisible();
  const upcoming = page.getByRole('region', { name: 'Prochaines rencontres' });
  const join = upcoming.getByRole('link', { name: 'Rejoindre la rencontre du mardi 12 janvier à 18 h sur Google Meet (nouvel onglet)' });
  await expect(join).toHaveAttribute('href', 'https://meet.google.com/abc-defg-hij');
  await expect(join).toHaveAttribute('target', '_blank');
  await expect(join).toHaveAttribute('rel', /noopener/);

  // L'élève : prochaine rencontre à l'accueil, dans « Ma semaine » et le planning ; avis dans la cloche.
  await page.goto('/espace?as=eleve-parcours');
  const next = page.getByRole('region', { name: 'Demain à 18 h' });
  await expect(next.getByText('Prochaine rencontre en visio')).toBeVisible();
  await expect(next.getByRole('link', { name: /^Rejoindre la rencontre/ })).toHaveAttribute('href', 'https://meet.google.com/abc-defg-hij');
  await expect(page.locator('.lx-event.is-meeting').first()).toContainText('Rencontre en visio');
  await page.goto('/espace/notifications?as=eleve-parcours');
  await expect(page.getByText('Rencontres en visio confirmées').first()).toBeVisible();
});

test('professeur : déplacer, annuler avec un motif, suspendre et reprendre ; modifier un compte rendu', async ({ page }) => {
  await page.goto(`/espace/eleves/${YANIS}?onglet=rencontres&as=professeur&reset=1`);
  const upcoming = page.getByRole('region', { name: 'Prochaines rencontres' });
  await expect(upcoming.getByRole('listitem').first()).toBeVisible();
  const first = upcoming.getByRole('listitem').first();
  await first.getByRole('button', { name: /^Déplacer la rencontre du/ }).click();
  const move = page.getByRole('dialog', { name: 'Déplacer la rencontre' });
  await move.getByLabel('Heure (Paris)').selectOption('19:30');
  await move.getByLabel('Motif').fill('Conseil de classe');
  await move.getByRole('button', { name: 'Déplacer', exact: true }).click();
  await expect(move).toHaveCount(0);
  await expect(upcoming.getByRole('listitem').first()).toContainText('19 h 30');
  await expect(upcoming.getByRole('listitem').first()).toContainText('Déplacée');
  await expect(upcoming.getByRole('listitem').first()).toContainText('Motif du déplacement : Conseil de classe');

  const second = upcoming.getByRole('listitem').nth(1);
  await second.getByRole('button', { name: /^Annuler la rencontre du/ }).click();
  const cancel = page.getByRole('dialog', { name: 'Annuler la rencontre ?' });
  await cancel.getByLabel('Motif').fill('Vacances');
  await cancel.getByRole('button', { name: 'Annuler la rencontre' }).click();
  await expect(upcoming.getByRole('listitem').nth(1)).toContainText('Annulée');
  await expect(upcoming.getByRole('listitem').nth(1)).toContainText('Motif : Vacances');

  const series = page.getByRole('region', { name: 'Rencontres en visio', exact: true });
  await series.getByRole('button', { name: 'Suspendre' }).click();
  await page.getByRole('dialog', { name: 'Suspendre les rencontres ?' }).getByRole('button', { name: 'Suspendre' }).click();
  await expect(series.getByText('Suspendues', { exact: true })).toBeVisible();
  await series.getByRole('button', { name: 'Reprendre' }).click();
  await expect(series.getByText('En cours', { exact: true })).toBeVisible();

  // Rencontre passée notée « Élève absent » : la professeure la corrige et écrit un compte rendu.
  const past = page.getByRole('region', { name: 'Rencontres passées' });
  await expect(past.getByLabel('Régularité des rencontres')).toBeVisible();
  const absent = past.getByRole('listitem').filter({ hasText: 'Élève absent' });
  await absent.getByRole('button', { name: /^Modifier le compte rendu/ }).click();
  const report = page.getByRole('dialog', { name: 'Noter la rencontre' });
  await report.getByRole('radio', { name: 'A eu lieu' }).check();
  await report.getByLabel('Compte rendu').fill('Points travaillés : le datif. À revoir : les prépositions.');
  await report.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(past.getByText('Points travaillés : le datif. À revoir : les prépositions.')).toBeVisible();
});

test('compte rendu : noté après la rencontre, lu par l’élève, ses statistiques et son suiveur (moins de 15 ans)', async ({ page }) => {
  await page.clock.install({ time: MONDAY });
  await page.goto('/espace?as=eleve-parcours&reset=1');
  await expect(page.getByRole('heading', { name: /^Bonjour Nora/ })).toBeVisible();
  await noraProposes(page, 'Une seule rencontre pour l’instant');
  await weberAccepts(page);

  // Deux jours plus tard : la rencontre du mardi attend sa présence (« À compléter »).
  await page.clock.setSystemTime(new Date('2027-01-13T08:00:00Z'));
  await page.goto(`/espace/eleves/${NORA}?onglet=rencontres&as=professeur`);
  const todo = page.getByRole('region', { name: 'À compléter' });
  await todo.getByRole('button', { name: 'Noter la rencontre du mardi 12 janvier' }).click();
  const dialog = page.getByRole('dialog', { name: 'Noter la rencontre' });
  await expect(dialog.getByRole('radio', { name: 'A eu lieu' })).toBeChecked();
  await dialog.getByLabel('Compte rendu').fill('Points travaillés : se présenter. À revoir : les nombres.');
  await expect(dialog.getByText('57 / 1000', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Visible de l’élève (et du suiveur d’un élève de moins de 15 ans).')).toBeVisible();
  await dialog.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('region', { name: 'Rencontres passées' }).getByText('Points travaillés : se présenter. À revoir : les nombres.')).toBeVisible();

  await page.goto('/espace/rencontres?as=eleve-parcours');
  const past = page.getByRole('region', { name: 'Rencontres passées' });
  await expect(past.getByText('A eu lieu')).toBeVisible();
  await expect(past.getByText('Points travaillés : se présenter. À revoir : les nombres.')).toBeVisible();
  await page.goto('/espace/notifications?as=eleve-parcours');
  await expect(page.getByText('Compte rendu de votre rencontre').first()).toBeVisible();
  await page.goto('/espace/statistiques?as=eleve-parcours');
  const stats = page.getByRole('region', { name: 'Rencontres en visio', exact: true });
  await expect(stats.getByLabel('Régularité des rencontres')).toContainText('rencontre tenue');

  // Suiveur de Nora (moins de 15 ans) : ligne « Rencontres » avec le dernier compte rendu.
  await page.goto(`/espace/suivi/${NORA}?as=suiveur-tutrice`);
  const card = page.getByRole('region', { name: 'Rencontres', exact: true });
  await expect(card.getByText('1 rencontre tenue · dernière le mardi 12 janvier')).toBeVisible();
  await expect(card.getByText('Points travaillés : se présenter. À revoir : les nombres.')).toBeVisible();
});

test('agenda du professeur : propositions à traiter, élèves sans rencontre, proposer à un élève', async ({ page }) => {
  await page.goto('/espace/rencontres?as=professeur&reset=1');
  await expect(page.getByRole('heading', { level: 1, name: 'Rencontres' })).toBeVisible();
  await expect(page.locator('.ws-nav a[href="/espace/rencontres"]')).toHaveAttribute('aria-current', 'page');
  const proposals = page.getByRole('region', { name: 'Propositions' });
  await expect(proposals.getByText('Awa Diallo')).toBeVisible();
  await expect(proposals.getByText('Votre réponse est attendue')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Prochaines rencontres' }).getByText('Yanis Benali').first()).toBeVisible();
  const without = page.getByRole('region', { name: 'Sans rencontre prévue' });
  await without.getByRole('button', { name: 'Proposer des rencontres à Léa Durand' }).click();
  const dialog = page.getByRole('dialog', { name: 'Proposer des rencontres à Léa Durand' });
  await dialog.getByRole('radio', { name: 'Toutes les deux semaines' }).check();
  await dialog.getByRole('button', { name: 'Envoyer la proposition' }).click();
  await expect(proposals.getByText('Léa Durand')).toBeVisible();
  await expect(proposals.getByText('En attente de l’élève')).toBeVisible();
  await proposals.getByRole('link', { name: 'Répondre : rencontres avec Awa Diallo' }).click();
  await expect(page).toHaveURL(/onglet=rencontres/);
  await expect(page.getByRole('region', { name: /Awa Diallo propose des rencontres en visio/ })).toBeVisible();
});

test('390 px et thème sombre : sans défilement horizontal ; au clavier, la proposition s’ouvre et se ferme', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/espace/rencontres?as=eleve-parcours&reset=1');
  const plan = page.getByRole('button', { name: 'Proposer une première rencontre' });
  await expect(plan).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await plan.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Proposer une première rencontre' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('radio', { name: 'Chaque semaine' })).toBeChecked();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  for (const url of [`/espace/eleves/${YANIS}?onglet=rencontres&as=professeur`, '/espace/rencontres?as=professeur', '/espace?as=eleve-parcours']) {
    await page.goto(url);
    await expect(page.locator('.mt-panel, .mt-agenda, .mt-invite').first()).toBeVisible();
    expect(await horizontalOverflow(page), url).toBeLessThanOrEqual(0);
  }
});

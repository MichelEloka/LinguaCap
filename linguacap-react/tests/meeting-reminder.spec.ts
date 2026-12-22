import { expect as baseExpect, test, type Page } from '@playwright/test';

// Rappel permanent des rencontres (EVO-143) sur le simulateur (`npm run dev:mock`) : sur l'accueil du professeur, un
// bandeau sans fermeture liste ses élèves sans rencontre en visio prévue dans les 7 jours (nombre, noms, état) ; pour
// chacun, « Programmer » ouvre l'onglet « Rencontres » de sa fiche, la proposition prête quand il n'a aucune série ; une
// rencontre annulée ne compte pas ; le bandeau disparaît quand chaque élève a une rencontre prévue ; liste repliée
// au-delà de quatre élèves ; rien pour l'élève ; 390 px et thème sombre.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 120_000 });

const NORA = '00000000-0000-4000-8000-000000000105';
const YANIS = '00000000-0000-4000-8000-000000000103';
/** Lundi 11 janvier 2027, 9 h à Paris : Yanis a une rencontre mardi 12 à 18 h, Awa propose jeudi 14 à 17 h 30. */
const MONDAY = new Date('2027-01-11T08:00:00Z');
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const banner = (page: Page, count: number) =>
  page.getByRole('region', { name: `${count} élève${count > 1 ? 's' : ''} sans rencontre prévue dans les 7 jours` });

/** Le simulateur est prêt (état lisible par window.linguacapMock). */
const mockReady = (page: Page) =>
  page.waitForFunction(() => Boolean((window as unknown as { linguacapMock?: { state: () => unknown } }).linguacapMock?.state()));

test('accueil du professeur : bandeau permanent, noms et état, « Programmer » ouvre la proposition prête', async ({ page }) => {
  await page.clock.install({ time: MONDAY });
  await page.goto('/espace?as=professeur&reset=1');
  const reminder = banner(page, 3);
  await expect(reminder).toBeVisible();
  await expect(reminder.getByText('Rencontres en visio · recommandées chaque semaine')).toBeVisible();
  await expect(reminder.getByText(/au moins une fois par semaine.*jamais obligatoire/)).toBeVisible();
  // Awa, Léa et Nora dans l'ordre des noms ; Yanis a sa rencontre de mardi.
  const items = reminder.getByRole('list', { name: 'Élèves sans rencontre prévue' }).getByRole('listitem');
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).toContainText('Awa Diallo');
  await expect(items.nth(0)).toContainText('Sa proposition attend votre réponse');
  await expect(items.nth(1)).toContainText('Léa Durand');
  await expect(items.nth(1)).toContainText('Aucune rencontre fixée');
  await expect(items.nth(2)).toContainText('Nora Lefèvre');
  await expect(reminder.getByText('Yanis Benali')).toHaveCount(0);
  for (const name of ['Awa Diallo', 'Léa Durand', 'Nora Lefèvre']) {
    await expect(reminder.getByRole('link', { name: `Programmer une rencontre avec ${name}` })).toHaveText('Programmer');
  }
  await expect(reminder.getByRole('link', { name: 'Voir l’agenda' })).toHaveAttribute('href', '/espace/rencontres');

  // Non fermable : aucun bouton (ni croix ni « Plus tard ») ; Échap et le rechargement ne le masquent pas.
  await expect(reminder.getByRole('button')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(reminder).toBeVisible();
  await page.reload();
  await expect(banner(page, 3)).toBeVisible();

  // Nora n'a aucune série : la proposition s'ouvre, prête (demain 18 h, chaque semaine), le paramètre est retiré.
  await banner(page, 3).getByRole('link', { name: 'Programmer une rencontre avec Nora Lefèvre' }).click();
  const dialog = page.getByRole('dialog', { name: 'Proposer des rencontres à Nora Lefèvre' });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/espace/eleves/${NORA}\\?onglet=rencontres$`));
  await expect(page.getByRole('tab', { name: 'Rencontres' })).toHaveAttribute('aria-selected', 'true');
  await expect(dialog.getByLabel('Jour', { exact: true }).first()).toHaveValue('2027-01-12');
  await expect(dialog.getByRole('radio', { name: 'Chaque semaine' })).toBeChecked();
  await dialog.getByRole('button', { name: 'Envoyer la proposition' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('En attente de la réponse de Nora Lefèvre.')).toBeVisible();

  // Une proposition en attente ne prévoit encore aucune rencontre : Nora reste dans le bandeau.
  await page.goBack();
  const after = banner(page, 3);
  await expect(after.getByRole('listitem').filter({ hasText: 'Nora Lefèvre' })).toContainText('Votre proposition attend sa réponse');

  // Awa propose : l'onglet montre sa proposition (pas de nouvelle fenêtre) ; acceptée, sa rencontre de jeudi compte.
  await after.getByRole('link', { name: 'Programmer une rencontre avec Awa Diallo' }).click();
  const offer = page.getByRole('region', { name: /Awa Diallo propose des rencontres en visio/ });
  await expect(offer).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await offer.getByRole('button', { name: 'Accepter' }).click();
  await expect(offer).toHaveCount(0);
  await page.goBack();
  await expect(banner(page, 2)).toBeVisible();
  await expect(banner(page, 2).getByText('Awa Diallo')).toHaveCount(0);
});

test('une rencontre annulée ne compte pas ; le bandeau disparaît quand chaque élève a une rencontre prévue', async ({ page }) => {
  await page.clock.install({ time: MONDAY });
  // Yanis : sa rencontre de mardi annulée, la suivante (mardi 19) tombe au-delà des 7 jours.
  await page.goto(`/espace/eleves/${YANIS}?onglet=rencontres&as=professeur&reset=1`);
  const upcoming = page.getByRole('region', { name: 'Prochaines rencontres' });
  await upcoming.getByRole('listitem').first().getByRole('button', { name: /^Annuler la rencontre du/ }).click();
  const cancel = page.getByRole('dialog', { name: 'Annuler la rencontre ?' });
  await cancel.getByRole('button', { name: 'Annuler la rencontre' }).click();
  await expect(upcoming.getByRole('listitem').first()).toContainText('Annulée');
  await page.goto('/espace?as=professeur');
  const reminder = banner(page, 4);
  await expect(reminder.getByRole('listitem').filter({ hasText: 'Yanis Benali' })).toContainText('Prochaine rencontre le mardi 19 janvier');
  // Quatre élèves : tous visibles, sans repli.
  await expect(reminder.getByRole('listitem')).toHaveCount(4);
  await expect(reminder.getByRole('button')).toHaveCount(0);

  // Une rencontre prévue dans les 7 jours pour chacun, ajoutée à l'état du simulateur (en mémoire) : Awa, en cours ce
  // matin (8 h 30, 45 min) ; Nora, lundi 18 à 8 h 30, avant la fin de la fenêtre (9 h) ; Léa le 15 (et le 20, hors fenêtre).
  await mockReady(page);
  await page.evaluate(() => {
    type Meeting = Record<string, unknown>;
    type MockState = { users: { id: string; displayName: string }[]; extensions: { meetings: { meetings: Meeting[] } } };
    const state = (window as unknown as { linguacapMock: { state: () => MockState } }).linguacapMock.state();
    const id = (name: string) => state.users.find((user) => user.displayName === name)?.id ?? '';
    const add = (name: string, day: string, time: string) => state.extensions.meetings.meetings.push({
      id: crypto.randomUUID(), seriesId: crypto.randomUUID(), learnerId: id(name), teacherId: id('Marie Weber'), sequence: 0,
      startsAt: new Date(`${day}T${time}:00+01:00`).toISOString(), durationMinutes: 45, status: 'planned', link: null, movedFrom: null,
      moveReason: null, cancelReason: null, report: null, reportedAt: null,
    });
    add('Léa Durand', '2027-01-15', '17:00');
    add('Léa Durand', '2027-01-20', '17:00');
    add('Nora Lefèvre', '2027-01-18', '08:30');
    add('Yanis Benali', '2027-01-14', '18:00');
    add('Awa Diallo', '2027-01-11', '08:30');
    sessionStorage.setItem('linguacap-mock-state', JSON.stringify(state));
  });
  // Aller-retour par l'agenda : le bandeau, montré d'abord tel qu'il était, se relit et disparaît.
  await reminder.getByRole('link', { name: 'Voir l’agenda' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Rencontres' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Vue d’ensemble' })).toBeVisible();
  await expect(page.locator('.mt-reminder')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Vue d’ensemble' })).toBeVisible();
  await expect(page.locator('.mt-reminder')).toHaveCount(0);
});

test('au-delà de quatre élèves, la liste se replie ; rien pour l’élève', async ({ page }) => {
  await page.clock.install({ time: MONDAY });
  await page.goto('/espace?as=professeur&reset=1');
  await expect(banner(page, 3)).toBeVisible();
  // Trois élèves de plus pour Marie Weber, sans rencontre (copies de Léa), dans l'état enregistré du simulateur.
  await mockReady(page);
  await page.evaluate(() => {
    type User = { id: string; displayName: string; email: string };
    const state = (window as unknown as { linguacapMock: { state: () => { users: User[] } } }).linguacapMock.state();
    const lea = state.users.find((user) => user.displayName === 'Léa Durand') as User;
    for (const [name, suffix] of [['Bastien Roux', '901'], ['Chloé Martin', '902'], ['Zoé Petit', '903']]) {
      state.users.push({ ...lea, id: `00000000-0000-4000-8000-000000000${suffix}`, displayName: name, email: `eleve${suffix}@exemple.fr` });
    }
    sessionStorage.setItem('linguacap-mock-state', JSON.stringify(state));
  });
  await page.goto('/espace?as=professeur');
  const reminder = banner(page, 6);
  await expect(reminder).toBeVisible();
  const items = reminder.getByRole('listitem');
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).toContainText('Awa Diallo');
  await expect(items.nth(1)).toContainText('Bastien Roux');
  const more = reminder.getByRole('button', { name: 'Voir les 3 autres élèves' });
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await more.click();
  await expect(items).toHaveCount(6);
  await expect(items.nth(5)).toContainText('Zoé Petit');
  const less = reminder.getByRole('button', { name: 'Replier la liste' });
  await expect(less).toHaveAttribute('aria-expanded', 'true');
  await less.click();
  await expect(items).toHaveCount(3);

  await page.goto('/espace?as=eleve-parcours');
  await expect(page.getByRole('heading', { name: /^Bonjour Nora/ })).toBeVisible();
  await expect(page.locator('.mt-reminder')).toHaveCount(0);
});

test('390 px et thème sombre : bandeau lisible, sans défilement horizontal', async ({ page }) => {
  await page.clock.install({ time: MONDAY });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/espace?as=professeur&reset=1');
  const reminder = banner(page, 3);
  await expect(reminder).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
  const program = reminder.getByRole('link', { name: 'Programmer une rencontre avec Léa Durand' });
  await expect(program).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  // Le bouton tient sur toute la largeur de la carte, sous le nom.
  const [item, button] = await Promise.all([
    reminder.getByRole('listitem').filter({ hasText: 'Léa Durand' }).boundingBox(),
    program.boundingBox(),
  ]);
  expect(button && item && button.width > item.width * 0.8).toBe(true);
  // Couleurs du thème sombre : fond de la carte sombre, nom lisible (clair).
  const colors = await reminder.evaluate((element) => {
    const name = element.querySelector('.mt-reminder-who strong') as HTMLElement;
    const luminance = (value: string) => {
      const [r, g, b] = (value.match(/\d+(\.\d+)?/g) ?? ['0', '0', '0']).map(Number);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    return { background: luminance(getComputedStyle(element).backgroundColor), text: luminance(getComputedStyle(name).color) };
  });
  expect(colors.background).toBeLessThan(90);
  expect(colors.text).toBeGreaterThan(150);

  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(reminder).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

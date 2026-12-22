import { expect as baseExpect, test, type Locator, type Page } from '@playwright/test';

// Calendrier de l'élève et du professeur (EVO-153) sur le simulateur (`npm run dev:mock`) : lien du menu, vues jour,
// semaine, mois et liste, « Aujourd’hui » et navigation par période (dans l'adresse), fiche d'un événement et son action
// vers l'écran existant, rencontres en visio (passées comprises) et rencontres régulières annoncées au-delà de huit
// semaines, échéance du suiveur (moins de 15 ans), légende qui masque un type (gardée au rechargement), clavier (grille
// du mois, raccourcis), professeur : noms des élèves, « Noter la rencontre », carte « À programmer » ; liens « Voir le
// calendrier » ; 390 px (liste par défaut, mois compact) et thème sombre, sans défilement horizontal.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 120_000 });

const NORA = '00000000-0000-4000-8000-000000000105';
const YANIS = '00000000-0000-4000-8000-000000000103';
/** Lundi 11 janvier 2027, 9 h à Paris : Yanis a une rencontre chaque mardi à 18 h (45 min) avec Marie Weber. */
const MONDAY = new Date('2027-01-11T08:00:00Z');
const MEET = 'https://meet.google.com/lkr-yanis-wbr';
/** Première ouverture : la page du calendrier est chargée à la demande (serveur de développement à froid). */
const FIRST_LOAD = 45_000;
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const board = (page: Page, title: string | RegExp) => page.getByRole('region', { name: title });
const views = (page: Page) => page.getByRole('radiogroup', { name: 'Affichage du calendrier' });
const legend = (page: Page) => page.getByRole('group', { name: 'Types d’événements affichés' });
const legendItem = (page: Page, name: string) => legend(page).getByRole('button', { name: new RegExp(`^${name}`) });
const event = (scope: Page | Locator, prefix: string) => scope.locator(`[data-event^="${prefix}"]`);

async function openCalendar(page: Page, persona: string, linkName: string) {
  await page.goto(`/espace?as=${persona}&reset=1`);
  await page.getByRole('link', { name: linkName, exact: true }).first().click();
  await expect(page).toHaveURL(/\/espace\/calendrier$/);
  await expect(page.getByRole('heading', { level: 1, name: linkName })).toBeVisible({ timeout: FIRST_LOAD });
}

test('élève : semaine par défaut, rencontre et échéance du suiveur, navigation, rencontres régulières des mois suivants', async ({ page }) => {
  await page.clock.install({ time: MONDAY });
  await openCalendar(page, 'eleve-mineur', 'Mon calendrier');
  const week = board(page, '11 – 17 janvier 2027');
  await expect(week).toBeVisible();
  await expect(views(page).getByRole('radio', { name: 'Semaine' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText('Heures de Paris.', { exact: false }).first()).toBeVisible();
  // Types de l'élève suivi : séances, examens, rencontres, quiz LinguaKlar, quiz en direct, défis, échéances.
  for (const name of ['Séances', 'Examens', 'Rencontres en visio', 'Quiz LinguaKlar', 'Quiz en direct', 'Défis', 'Échéances']) {
    await expect(legendItem(page, name)).toHaveAttribute('aria-pressed', 'true');
  }
  // Aujourd'hui repéré, ligne de l'heure (9 h).
  await expect(week.getByRole('button', { name: 'Lundi 11 janvier, aujourd’hui : voir la journée' })).toHaveAttribute('aria-current', 'date');
  await expect(week.getByRole('img', { name: 'Il est 9 h' })).toBeAttached();

  // La rencontre de mardi : fiche, lien de visio (nouvel onglet) et lien vers « Mes rencontres ».
  const meeting = event(week, 'meeting:');
  await expect(meeting).toHaveCount(1);
  await expect(meeting).toContainText('Rencontre avec Marie Weber');
  await meeting.click();
  const detail = page.getByRole('dialog', { name: 'Rencontre avec Marie Weber' });
  await expect(detail).toContainText('Mardi 12 janvier');
  await expect(detail).toContainText('18 h – 18 h 45');
  await expect(detail).toContainText('(heure de Paris)');
  await expect(detail).toContainText('Prévue');
  await expect(detail).toContainText('Google Meet');
  const join = detail.getByRole('link', { name: 'Rejoindre la rencontre (nouvel onglet)' });
  await expect(join).toHaveAttribute('href', MEET);
  await expect(join).toHaveAttribute('target', '_blank');
  await expect(detail.getByRole('link', { name: 'Gérer mes rencontres' })).toHaveAttribute('href', '/espace/rencontres');
  await page.keyboard.press('Escape');
  await expect(detail).toHaveCount(0);

  // Échéance du suiveur (moins de 15 ans) le vendredi 15, toute la journée.
  const minor = event(week, 'deadline:minor');
  await expect(minor).toContainText('Dernier jour pour qu’un suiveur accepte');
  await minor.click();
  const deadline = page.getByRole('dialog', { name: 'Dernier jour pour qu’un suiveur accepte' });
  await expect(deadline).toContainText('Vendredi 15 janvier');
  await expect(deadline).toContainText('toute la journée');
  await expect(deadline.getByRole('link', { name: 'Inviter un suiveur' })).toHaveAttribute('href', '/espace/profil?onglet=suiveurs');
  await deadline.getByRole('button', { name: 'Fermer' }).click();

  // Quiz LinguaKlar du niveau : lundi, mercredi et vendredi à 19 h.
  await expect(event(week, 'linguaklar')).toHaveCount(3);

  // Navigation par période, gardée dans l'adresse ; « Aujourd’hui » revient à la semaine en cours.
  await page.getByRole('button', { name: 'Semaine suivante' }).click();
  await expect(board(page, '18 – 24 janvier 2027')).toBeVisible();
  await expect(page).toHaveURL(/date=2027-01-18/);
  await expect(event(board(page, '18 – 24 janvier 2027'), 'meeting:')).toContainText('Rencontre avec Marie Weber');
  await page.goBack();
  await expect(board(page, '11 – 17 janvier 2027')).toBeVisible();
  await page.getByRole('button', { name: 'Semaine suivante' }).click();
  await page.getByRole('button', { name: 'Aujourd’hui', exact: true }).click();
  await expect(board(page, '11 – 17 janvier 2027')).toBeVisible();
  await expect(page).not.toHaveURL(/date=/);

  // Mars : les rencontres créées (huit semaines à l'avance) puis les rencontres régulières annoncées, en pointillés.
  await page.goto('/espace/calendrier?vue=mois&date=2027-03-15');
  const march = board(page, 'Mars 2027');
  await expect(march.getByRole('grid', { name: 'Mars 2027', exact: true })).toBeVisible();
  await expect(event(march, 'meeting:')).toHaveCount(1);
  const projected = event(march, 'projected:');
  await expect(projected).toHaveCount(4);
  await expect(projected.first()).toHaveClass(/is-projected/);
  await projected.first().click();
  const regular = page.getByRole('dialog', { name: 'Rencontre avec Marie Weber' });
  await expect(regular).toContainText('Mardi 9 mars');
  await expect(regular).toContainText('Rencontre régulière');
  await expect(regular).toContainText('elle sera créée huit semaines à l’avance, avec le lien de la visio');
  await expect(regular.getByRole('link', { name: /^Rejoindre/ })).toHaveCount(0);
  await expect(regular.getByRole('link', { name: 'Gérer mes rencontres' })).toBeVisible();
});

test('élève : grille du mois au clavier, raccourcis de vue et de période, légende gardée au rechargement', async ({ page }) => {
  await page.clock.install({ time: MONDAY });
  // Écran large : le petit mois et l'aide des raccourcis s'affichent à côté du calendrier.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/espace/calendrier?vue=mois&as=eleve-parcours&reset=1');
  await expect(views(page)).toBeVisible({ timeout: FIRST_LOAD });
  const grid = page.getByRole('grid', { name: 'Janvier 2027', exact: true });
  await expect(grid).toBeVisible();
  // Nora est suivie mais n'a encore aucune rencontre : le type reste dans la légende, sans nombre ; la carte propose d'en
  // programmer une.
  await expect(legend(page).getByRole('button', { name: 'Rencontres en visio', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Aucune rencontre fixée' }).getByRole('link', { name: 'Programmer une rencontre' }))
    .toHaveAttribute('href', '/espace/rencontres');

  const today = grid.getByRole('button', { name: /^Lundi 11 janvier, aujourd’hui/ });
  await expect(today).toHaveAttribute('tabindex', '0');
  await today.focus();
  await page.keyboard.press('ArrowRight');
  await expect(grid.getByRole('button', { name: /^Mardi 12 janvier/ })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(grid.getByRole('button', { name: /^Mardi 19 janvier/ })).toBeFocused();
  await page.keyboard.press('End');
  await expect(grid.getByRole('button', { name: /^Dimanche 24 janvier/ })).toBeFocused();
  await page.keyboard.press('Home');
  await expect(grid.getByRole('button', { name: /^Lundi 18 janvier/ })).toBeFocused();
  // Page suivante : même jour le mois suivant, la grille suit.
  await page.keyboard.press('PageDown');
  const february = page.getByRole('grid', { name: 'Février 2027', exact: true });
  await expect(february.getByRole('button', { name: /^Jeudi 18 février/ })).toBeFocused();
  await expect(page).toHaveURL(/date=2027-02-18/);
  // Entrée ouvre la journée.
  await page.keyboard.press('Enter');
  await expect(board(page, 'Jeudi 18 février 2027')).toBeVisible();
  await expect(page).toHaveURL(/vue=jour/);
  // La grille du mois a disparu : le focus passe au titre de la période, toujours dans le calendrier.
  await expect(page.locator('#cal-period')).toBeFocused();

  // Raccourcis (focus dans le calendrier) : t, m, l, s, p, n, j.
  await page.keyboard.press('t');
  await expect(board(page, 'Lundi 11 janvier 2027')).toBeVisible();
  await page.keyboard.press('s');
  await expect(board(page, '11 – 17 janvier 2027')).toBeVisible();
  await page.keyboard.press('n');
  await expect(board(page, '18 – 24 janvier 2027')).toBeVisible();
  await page.keyboard.press('p');
  await page.keyboard.press('p');
  await expect(board(page, '4 – 10 janvier 2027')).toBeVisible();
  await page.keyboard.press('l');
  await expect(page).toHaveURL(/vue=liste/);
  await expect(views(page).getByRole('radio', { name: 'Liste' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('t');
  await page.keyboard.press('m');
  await expect(views(page).getByRole('radio', { name: 'Mois' })).toHaveAttribute('aria-checked', 'true');
  const aside = page.getByRole('complementary', { name: 'Navigation et rappels du calendrier' });
  await expect(aside.getByRole('heading', { name: 'Raccourcis clavier' })).toBeVisible();
  // Petit mois : un jour choisi devient la date affichée, dans la vue en cours.
  await aside.getByRole('grid', { name: 'Choisir un jour, Janvier 2027' }).getByRole('button', { name: 'Mercredi 27 janvier' }).click();
  await expect(page).toHaveURL(/date=2027-01-27/);
  await expect(views(page).getByRole('radio', { name: 'Mois' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('grid', { name: 'Janvier 2027', exact: true }).getByRole('button', { name: /^Mercredi 27 janvier/ }))
    .toHaveAttribute('tabindex', '0');

  // Légende : les quiz LinguaKlar masqués, le choix reste au rechargement ; réaffichés ensuite.
  const month = page.getByRole('grid', { name: 'Janvier 2027', exact: true });
  await expect(event(month, 'linguaklar').first()).toBeVisible();
  await legendItem(page, 'Quiz LinguaKlar').click();
  await expect(legendItem(page, 'Quiz LinguaKlar')).toHaveAttribute('aria-pressed', 'false');
  await expect(event(month, 'linguaklar')).toHaveCount(0);
  await page.reload();
  await expect(legendItem(page, 'Quiz LinguaKlar')).toHaveAttribute('aria-pressed', 'false');
  await expect(event(page.getByRole('grid', { name: 'Janvier 2027', exact: true }), 'session:').first()).toBeVisible();
  await expect(event(page, 'linguaklar')).toHaveCount(0);
  await legendItem(page, 'Quiz LinguaKlar').click();
  await expect(event(page, 'linguaklar').first()).toBeVisible();

  // Une séance : sa fiche mène au planning ou à la séance.
  await event(page, 'session:').first().click();
  const session = page.getByRole('dialog');
  await expect(session).toContainText('Séance');
  await expect(session.getByRole('link').first()).toHaveAttribute('href', /^\/espace\//);
});

test('professeur : rencontres avec chaque élève, « Noter la rencontre » depuis le calendrier, carte « À programmer »', async ({ page }) => {
  await page.clock.install({ time: MONDAY });
  await openCalendar(page, 'professeur', 'Calendrier');
  const week = board(page, '11 – 17 janvier 2027');
  for (const name of ['Rencontres en visio', 'Quiz en direct', 'Défis', 'Échéances']) await expect(legendItem(page, name)).toBeVisible();
  await expect(legendItem(page, 'Séances')).toHaveCount(0);
  await expect(event(week, 'meeting:')).toContainText('Rencontre avec Yanis Benali');

  // Carte « À programmer » (même règle que le bandeau de l'accueil) : Awa, Léa et Nora.
  const toPlan = page.getByRole('region', { name: 'À programmer' });
  await expect(toPlan).toContainText('3 élèves sans rencontre prévue dans les 7 jours.');
  await expect(toPlan.getByRole('listitem')).toHaveCount(3);
  await expect(toPlan.getByRole('link', { name: 'Programmer une rencontre avec Nora Lefèvre' }))
    .toHaveAttribute('href', `/espace/eleves/${NORA}?onglet=rencontres&programmer=1`);

  // Mardi 19 h 30 : la rencontre est passée et attend sa présence (« À compléter »). Les rencontres, créées en mémoire
  // à la première lecture, sont gardées dans l'état enregistré du simulateur avant le rechargement.
  await page.waitForFunction(() => Boolean((window as unknown as { linguacapMock?: { state: () => unknown } }).linguacapMock?.state()));
  await page.evaluate(() => {
    const state = (window as unknown as { linguacapMock: { state: () => unknown } }).linguacapMock.state();
    sessionStorage.setItem('linguacap-mock-state', JSON.stringify(state));
  });
  await page.clock.setSystemTime(new Date('2027-01-12T18:30:00Z'));
  await page.goto('/espace/calendrier?as=professeur');
  const meeting = event(board(page, '11 – 17 janvier 2027'), 'meeting:');
  await meeting.click();
  const detail = page.getByRole('dialog', { name: 'Rencontre avec Yanis Benali' });
  await expect(detail).toContainText('À compléter');
  await expect(detail).toContainText('Yanis Benali');
  await expect(detail.getByRole('link', { name: 'Ouvrir la fiche de l’élève' })).toHaveAttribute('href', `/espace/eleves/${YANIS}?onglet=rencontres`);
  await detail.getByRole('button', { name: 'Noter la rencontre' }).click();
  await expect(detail).toHaveCount(0);
  const report = page.getByRole('dialog', { name: 'Noter la rencontre' });
  await report.getByRole('radio', { name: 'A eu lieu' }).check();
  await report.getByLabel('Compte rendu (facultatif)').fill('Points travaillés : le datif. À revoir : les prépositions.');
  await report.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Rencontre notée.')).toBeVisible();
  await expect(report).toHaveCount(0);
  await meeting.click();
  const after = page.getByRole('dialog', { name: 'Rencontre avec Yanis Benali' });
  await expect(after).toContainText('A eu lieu');
  await expect(after).toContainText('Compte rendu : Points travaillés : le datif. À revoir : les prépositions.');
  await expect(after.getByRole('button', { name: 'Noter la rencontre' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // L'agenda des rencontres renvoie au calendrier, en vue « Semaine ».
  await page.goto('/espace/rencontres');
  await page.getByRole('link', { name: 'Voir le calendrier' }).click();
  await expect(page).toHaveURL(/\/espace\/calendrier\?vue=semaine$/);
  await expect(board(page, '11 – 17 janvier 2027')).toBeVisible();
});

test('liens « Voir le calendrier » du planning et de « Mes rencontres »', async ({ page }) => {
  await page.clock.install({ time: MONDAY });
  await page.goto('/espace/planning?as=eleve-parcours&reset=1');
  await page.getByRole('link', { name: 'Voir le calendrier' }).click();
  await expect(page).toHaveURL(/\/espace\/calendrier\?vue=mois$/);
  await expect(views(page)).toBeVisible({ timeout: FIRST_LOAD });
  await expect(page.getByRole('grid', { name: 'Janvier 2027', exact: true })).toBeVisible();
  await page.goto('/espace/rencontres?as=eleve-mineur&reset=1');
  await page.getByRole('link', { name: 'Voir le calendrier' }).click();
  await expect(page).toHaveURL(/\/espace\/calendrier$/);
  await expect(board(page, '11 – 17 janvier 2027')).toBeVisible();
});

test('390 px et thème sombre : liste par défaut, mois compact et fiche, sans défilement horizontal', async ({ page }) => {
  await page.clock.install({ time: MONDAY });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/espace/calendrier?as=eleve-mineur&reset=1');
  await expect(views(page)).toBeVisible({ timeout: FIRST_LOAD });
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
  const list = board(page, 'Janvier 2027');
  await expect(views(page).getByRole('radio', { name: 'Liste' })).toHaveAttribute('aria-checked', 'true');
  // Pas de vue « Semaine » sur téléphone (sept colonnes illisibles) ; une adresse « semaine » montre la liste.
  await expect(views(page).getByRole('radio', { name: 'Semaine' })).toHaveCount(0);
  await expect(list.getByRole('region', { name: /Lundi 11 janvier/ })).toContainText('Aujourd’hui');
  await expect(list.getByRole('button', { name: 'Afficher les jours passés (6)' })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  // Mois compact : un jour touché montre ses événements sous la grille.
  await views(page).getByRole('radio', { name: 'Mois' }).click();
  await page.getByRole('grid', { name: 'Janvier 2027', exact: true }).getByRole('button', { name: /^Mardi 12 janvier/ }).click();
  const agenda = page.getByRole('region', { name: 'Événements du mardi 12 janvier' });
  await expect(agenda).toContainText('Rencontre avec Marie Weber');
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await event(agenda, 'meeting:').click();
  const detail = page.getByRole('dialog', { name: 'Rencontre avec Marie Weber' });
  await expect(detail.getByRole('link', { name: 'Rejoindre la rencontre (nouvel onglet)' })).toBeVisible();
  // Couleurs du thème sombre : fond de la fiche sombre, titre clair.
  const colors = await detail.evaluate((element) => {
    const title = element.querySelector('h2') as HTMLElement;
    const luminance = (value: string) => {
      const [r, g, b] = (value.match(/\d+(\.\d+)?/g) ?? ['0', '0', '0']).map(Number);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    return { background: luminance(getComputedStyle(element).backgroundColor), text: luminance(getComputedStyle(title).color) };
  });
  expect(colors.background).toBeLessThan(90);
  expect(colors.text).toBeGreaterThan(150);
  await page.keyboard.press('Escape');

  await page.goto('/espace/calendrier?vue=semaine');
  await expect(views(page).getByRole('radio', { name: 'Liste' })).toHaveAttribute('aria-checked', 'true');
  await page.goto('/espace/calendrier?vue=jour&date=2027-01-12');
  await expect(board(page, 'Mardi 12 janvier 2027')).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

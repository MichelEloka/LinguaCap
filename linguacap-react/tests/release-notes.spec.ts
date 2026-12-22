import { expect as baseExpect, test, type Page } from '@playwright/test';
import { audiencesOf, compareReleases, notesFor, releaseDate, releaseNotes, sortedReleases, takeUnseenReleases } from '../src/features/update/release-notes';

// Nouveautés de chaque mise à jour (EVO-139), sur le simulateur : la fenêtre « LinguaKlar a été mis à jour » liste les
// nouveautés publiées depuis la dernière vue sur l'appareil, filtrées par profil (« Voir toutes les nouveautés » sinon),
// avec la version ; la page « Nouveautés » (espace et pages publiques) garde l'historique.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });

const announced = 'LinguaKlar a été mis à jour';
const [latest, previous, oldest] = sortedReleases();
/** Mise en production la plus récente qui a des nouveautés pour ce profil (une petite version peut n'en avoir que pour tous). */
const newestFor = (audience: 'all' | 'learner' | 'teacher' | 'admin' | 'follower') =>
  sortedReleases().find((entry) => (entry.notes[audience]?.length ?? 0) > 0)!;
const learnerNote = (entry = newestFor('learner')) => entry.notes.learner![0];
const teacherNote = (entry = newestFor('teacher')) => entry.notes.teacher![0];
const adminNote = (entry = newestFor('admin')) => entry.notes.admin![0];
const followerNote = (entry = newestFor('follower')) => entry.notes.follower![0];
/** Mise en production la plus récente qui a des nouveautés pour les suiveurs (toutes n'en ont pas). */
const withFollower = sortedReleases().find((entry) => (entry.notes.follower?.length ?? 0) > 0)!;
/** Première nouveauté d'une entrée pour ces profils (null si elle n'en a aucune). */
const firstNote = (entry: (typeof releaseNotes)[number], audiences: ('all' | 'learner' | 'follower' | 'admin')[]) =>
  notesFor(entry, audiences)[0]?.items[0] ?? null;

/**
 * Ouvre l'espace de `persona` sur un appareil qui a déjà ouvert une version précédente et vu les notes jusqu'à `seen`
 * (null : aucune note vue) : première visite (rien n'est annoncé), puis l'appareil est vieilli et l'espace rouvert.
 */
async function openUpdated(page: Page, persona: string, seen: string | null) {
  await page.goto(`/espace?as=${persona}&reset=1`);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('linguacap.release-notes'))).toBe(latest.version);
  await expect(page.getByRole('dialog', { name: announced })).toHaveCount(0);
  await page.evaluate((notes) => {
    localStorage.setItem('linguacap.app-version', '2026.12.01-abcdef0');
    if (notes) localStorage.setItem('linguacap.release-notes', notes);
    else localStorage.removeItem('linguacap.release-notes');
  }, seen);
  await page.goto(`/espace?as=${persona}`);
}

async function noHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

test('notes de version : entrées triées, étiquettes lisibles, nouveautés par profil', () => {
  expect(releaseNotes.length).toBeGreaterThanOrEqual(3);
  for (const entry of releaseNotes) {
    expect(entry.version).toMatch(/^v\d{4}\.\d{2}\.\d{2}\.\d+$/);
    expect(entry.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(notesFor(entry, null).length).toBeGreaterThan(0);
    // Pas de numéro du backlog dans les nouveautés destinées aux utilisateurs.
    for (const group of notesFor(entry, null)) for (const item of group.items) expect(item).not.toMatch(/EVO-\d+/);
  }
  expect(releaseNotes.map((entry) => entry.version)).toEqual(sortedReleases().map((entry) => entry.version));
  expect(compareReleases('v2026.12.22.10', 'v2026.12.22.9')).toBeGreaterThan(0);
  expect(compareReleases('v2026.12.23.1', 'v2026.12.22.3')).toBeGreaterThan(0);
  expect(compareReleases('dev', 'v2026.12.22.3')).toBeNull();
  expect(audiencesOf({ role: 'learner' })).toEqual(['all', 'learner']);
  expect(audiencesOf({ role: 'staff' })).toEqual(['all', 'admin']);
  expect(audiencesOf({ role: 'teacher', tester: true, school: { id: 's', name: 'École', role: 'principal', status: 'active', color: 'sapin', logoUrl: null } }))
    .toEqual(['all', 'teacher', 'school', 'tester']);
  expect(audiencesOf({ role: 'learner', school: { id: 's', name: 'École', role: 'learner', status: 'active', color: 'sapin', logoUrl: null } }))
    .toEqual(['all', 'learner']);
});

test('entrées à présenter : depuis la dernière vue, la plus récente seule sur un appareil qui n’en a vu aucune', () => {
  const store = new Map<string, string>();
  const storage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } };
  (globalThis as { localStorage?: unknown }).localStorage = storage;
  // Toute première visite : rien, la plus récente est retenue.
  expect(takeUnseenReleases(false)).toEqual([]);
  expect(store.get('linguacap.release-notes')).toBe(latest.version);
  // Même version : rien de plus.
  expect(takeUnseenReleases(true)).toEqual([]);
  store.set('linguacap.release-notes', oldest.version);
  expect(takeUnseenReleases(true).map((entry) => entry.version)).toEqual([latest.version, previous.version]);
  store.delete('linguacap.release-notes');
  expect(takeUnseenReleases(true).map((entry) => entry.version)).toEqual([latest.version]);
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

test('mise à jour : nouveautés publiées depuis la dernière vue, filtrées par profil, puis l’historique', async ({ page }) => {
  await openUpdated(page, 'eleve-parcours', oldest.version);
  const dialog = page.getByRole('dialog', { name: announced });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Vous utilisez maintenant la version dev.');
  // Les deux mises en production publiées depuis la dernière vue ; celles qui ont des nouveautés pour l'élève (ou pour
  // tous) sont montrées, chacune avec sa version et son titre.
  const notes = dialog.getByRole('region', { name: 'Nouveautés de cette mise à jour' });
  const unseen = [latest, previous];
  const mine = unseen.filter((entry) => firstNote(entry, ['all', 'learner']) !== null);
  await expect(notes.getByRole('article')).toHaveCount(mine.length);
  for (const entry of mine) {
    await expect(notes.getByRole('article', { name: entry.version })).toContainText(entry.title);
    await expect(notes.getByText(firstNote(entry, ['all', 'learner'])!, { exact: true })).toBeVisible();
  }
  await expect(notes.getByRole('article', { name: oldest.version })).toHaveCount(0);
  // Une nouveauté réservée à un autre profil (professeur, administration) n'est pas montrée.
  const other = unseen.flatMap((entry) => [...(entry.notes.teacher ?? []), ...(entry.notes.admin ?? [])])[0];
  if (other) await expect(notes.getByText(other, { exact: true })).toHaveCount(0);
  await expect(notes.getByRole('heading', { name: 'Administration' })).toHaveCount(0);

  // « Voir toutes les nouveautés » : tous les profils, les deux mises en production.
  await dialog.getByRole('button', { name: 'Voir toutes les nouveautés' }).click();
  await expect(notes.getByRole('article')).toHaveCount(2);
  for (const entry of unseen) await expect(notes.getByRole('article', { name: entry.version })).toContainText(entry.title);
  if (other) await expect(notes.getByText(other, { exact: true })).toBeAttached();
  await dialog.getByRole('button', { name: 'Seulement pour mon profil' }).click();
  if (other) await expect(notes.getByText(other, { exact: true })).toHaveCount(0);

  // Téléphone : la fenêtre tient dans l'écran, la liste défile, sans défilement de côté.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(dialog.getByRole('button', { name: 'Continuer' })).toBeInViewport();
  await noHorizontalScroll(page);

  await dialog.getByRole('link', { name: 'Historique' }).click();
  await expect(page).toHaveURL(/\/espace\/nouveautes$/);
  await expect(page.getByRole('heading', { name: 'Nouveautés', level: 1 })).toBeVisible();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('linguacap.release-notes'))).toBe(latest.version);

  // Déjà vues : rien au rechargement.
  await page.goto('/espace');
  await expect(page.getByRole('heading', { name: /Bonjour Nora/ })).toBeVisible();
  await expect(page.getByRole('dialog', { name: announced })).toHaveCount(0);
});

test('mise à jour sur un appareil qui n’a vu aucune note : seulement la plus récente ; jamais à la première visite', async ({ page, browser }) => {
  await openUpdated(page, 'suiveur', null);
  const dialog = page.getByRole('dialog', { name: announced });
  await expect(dialog).toBeVisible();
  const notes = dialog.getByRole('region', { name: 'Nouveautés de cette mise à jour' });
  // Suiveur : ses nouveautés et celles de tout le monde, pas celles des élèves ; rien pour lui : il est prévenu.
  const forFollower = firstNote(latest, ['all', 'follower']);
  if (forFollower) {
    await expect(notes.getByRole('article')).toHaveCount(1);
    await expect(notes.getByRole('article', { name: latest.version })).toBeVisible();
    await expect(notes.getByText(forFollower, { exact: true })).toBeVisible();
  } else {
    await expect(notes.getByText('Rien de nouveau pour votre profil dans cette mise à jour.')).toBeVisible();
  }
  await expect(notes.getByText(learnerNote(), { exact: true })).toHaveCount(0);
  // Toutes les nouveautés : seulement la plus récente.
  await dialog.getByRole('button', { name: 'Voir toutes les nouveautés' }).click();
  await expect(notes.getByRole('article')).toHaveCount(1);
  await expect(notes.getByRole('article', { name: latest.version })).toBeVisible();
  await dialog.getByRole('button', { name: 'Continuer' }).click();
  await expect(dialog).toHaveCount(0);

  // Toute première visite (appareil neuf) : aucune fenêtre ; les notes sont retenues comme vues.
  const context = await browser.newContext();
  const fresh = await context.newPage();
  await fresh.goto(`${process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191'}/espace?as=eleve-parcours&reset=1`);
  await expect(fresh.getByRole('heading', { name: /Bonjour Nora/ })).toBeVisible();
  await expect(fresh.getByRole('dialog', { name: announced })).toHaveCount(0);
  expect(await fresh.evaluate(() => localStorage.getItem('linguacap.release-notes'))).toBe(latest.version);
  await context.close();
});

test('page « Nouveautés » de l’espace : son profil par défaut, « Toutes » ou un autre profil ; téléphone et thème sombre', async ({ page }) => {
  await page.goto('/espace/profil?as=eleve-parcours&reset=1');
  // Lien depuis « Mon profil », à côté de la version.
  await page.getByRole('link', { name: 'Nouveautés', exact: true }).click();
  await expect(page).toHaveURL(/\/espace\/nouveautes$/);
  await expect(page.getByRole('heading', { name: 'Nouveautés', level: 1 })).toBeVisible();
  await expect(page.getByText('Version dev', { exact: true })).toBeVisible();
  const filter = page.getByRole('group', { name: 'Nouveautés à afficher' });
  await expect(filter.getByRole('button', { name: 'Pour moi' })).toHaveAttribute('aria-pressed', 'true');
  // Les mises en production qui ont des nouveautés pour l'élève ou pour tous, la plus récente d'abord, avec version et date.
  const articles = page.getByRole('article');
  const forLearner = sortedReleases().filter((entry) => firstNote(entry, ['all', 'learner']) !== null);
  await expect(articles).toHaveCount(forLearner.length);
  await expect(articles.first()).toHaveAttribute('aria-label', forLearner[0].version);
  await expect(articles.first()).toContainText(releaseDate(forLearner[0]));
  await expect(page.getByText(learnerNote(), { exact: true })).toBeVisible();
  await expect(page.getByText(teacherNote(), { exact: true })).toHaveCount(0);

  await filter.getByRole('button', { name: 'Toutes' }).click();
  await expect(page.getByText(teacherNote(), { exact: true })).toBeVisible();
  await expect(page.getByText(adminNote(), { exact: true })).toBeVisible();

  await filter.getByRole('button', { name: 'Administration' }).click();
  await expect(page.getByText(adminNote(), { exact: true })).toBeVisible();
  await expect(page.getByText(newestFor('all').notes.all![0], { exact: true })).toBeVisible();
  await expect(page.getByText(learnerNote(), { exact: true })).toHaveCount(0);
  // Aucune nouveauté d'administration dans la plus ancienne : elle n'est pas listée.
  await expect(articles).toHaveCount(releaseNotes.filter((entry) => notesFor(entry, ['all', 'admin']).length > 0).length);

  for (const width of [1024, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await noHorizontalScroll(page);
  }
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.getByRole('heading', { name: 'Nouveautés', level: 1 })).toBeVisible();
  await noHorizontalScroll(page);
});

test('page publique « Nouveautés » depuis le pied de page : toutes les nouveautés', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('linguacap-mock-sortie', '1'));
  await page.goto('/application');
  const footer = page.getByRole('contentinfo');
  await expect(footer.getByText('Version dev')).toBeVisible();
  await footer.getByRole('link', { name: 'Nouveautés' }).click();
  await expect(page).toHaveURL(/\/nouveautes$/);
  await expect(page.getByRole('heading', { name: 'Nouveautés', level: 1 })).toBeVisible();
  await expect(page).toHaveTitle(/Nouveautés/);
  const filter = page.getByRole('group', { name: 'Nouveautés à afficher' });
  await expect(filter.getByRole('button', { name: 'Pour moi' })).toHaveCount(0);
  await expect(filter.getByRole('button', { name: 'Toutes' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText(teacherNote(), { exact: true })).toBeVisible();
  await expect(page.getByText(followerNote(withFollower), { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await noHorizontalScroll(page);
});

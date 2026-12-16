import { expect as baseExpect, test, type Page } from '@playwright/test';
import {
  cardOutcomes, dueAfterDays, gradePreviews, isCardReadable, parisMidnight, retentionPercent, scheduleCard,
} from '../src/integration/cards';

// Cartes de révision (EVO-047) sur le simulateur (`npm run dev:mock`, port 5191 ; `F3_BASE_URL` pour une autre adresse) :
// répétition espacée (règle partagée avec le simulateur), page « Mes cartes » (séance, retournement au clavier, notation,
// face « genre », carte mise de côté et « Annuler », bilan), réglages, carte de l'accueil, étape « Cartes du jour » de la
// révision d'un module, statistiques du professeur en lecture seule, et 390 px sans débordement horizontal.
// Léa (élève suivie) a commencé trois modules et révise depuis une semaine ; Nora (élève en parcours) a commencé « a1-hallo »
// (cartes nouvelles) ; Hugo (élève autonome) n'a rien commencé.
test.use({ baseURL: process.env.F3_BASE_URL ?? process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 90_000 });

const LEA = '00000000-0000-4000-8000-000000000102';
const NORA = '00000000-0000-4000-8000-000000000105';
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
type Facet = 'meaning' | 'recall' | 'gender' | 'pronunciation';

async function startSession(page: Page, role = 'eleve-suivi') {
  await page.goto(`/espace/cartes?as=${role}&reset=1`);
  await page.getByRole('button', { name: 'Commencer la révision' }).click();
  await expect(page.locator('.rc-card')).toBeVisible();
}
const facetOf = async (page: Page) => (await page.locator('.rc-card').getAttribute('class'))?.match(/is-(meaning|recall|gender|pronunciation)/)?.[1] as Facet;

/** Passe les cartes (« Bien », ou une réponse sur la face « genre ») jusqu'à la face voulue. */
async function advanceTo(page: Page, facet: Facet) {
  for (let index = 0; index < 40; index++) {
    const current = await facetOf(page);
    if (current === facet) return;
    if (current === 'gender') {
      await page.locator('.rc-gender').first().click();
      await page.getByRole('button', { name: 'Carte suivante' }).click();
    } else {
      await page.getByRole('button', { name: 'Voir la réponse' }).click();
      await page.getByRole('button', { name: /^Bien,/ }).click();
    }
    await page.waitForTimeout(80);
  }
  throw new Error(`Aucune face « ${facet} » dans la séance.`);
}

test('répétition espacée : étapes, passage en révision, oubli, plafonds, échéances à minuit (Paris)', () => {
  const now = new Date('2026-11-25T10:00:00Z');
  const fresh = { state: 'new' as const, intervalDays: 0, step: 0, ease: 2.5 };
  expect(scheduleCard(fresh, 'again', now)).toMatchObject({ state: 'learning', step: 0 });
  expect(scheduleCard(fresh, 'again', now).dueAt.getTime() - now.getTime()).toBe(60_000);
  expect(scheduleCard(fresh, 'good', now)).toMatchObject({ state: 'learning', step: 1 });
  expect(scheduleCard(fresh, 'good', now).dueAt.getTime() - now.getTime()).toBe(10 * 60_000);
  expect(scheduleCard({ ...fresh, state: 'learning', step: 1 }, 'good', now)).toMatchObject({ state: 'review', intervalDays: 1 });
  expect(scheduleCard(fresh, 'easy', now)).toMatchObject({ state: 'review', intervalDays: 4 });
  // Échéance d'un intervalle : minuit à Paris (UTC+1 en hiver, UTC+2 en été).
  expect(scheduleCard(fresh, 'easy', now).dueAt.toISOString()).toBe('2026-11-28T23:00:00.000Z');
  expect(parisMidnight('2026-07-14').toISOString()).toBe('2026-07-13T22:00:00.000Z');
  expect(dueAfterDays(1, new Date('2026-11-25T23:30:00Z')).toISOString()).toBe('2026-11-26T23:00:00.000Z');

  const review = { state: 'review' as const, intervalDays: 10, step: 0, ease: 2.5 };
  expect(scheduleCard(review, 'again', now)).toMatchObject({ state: 'relearning', intervalDays: 3, ease: 2.3, lapse: true });
  expect(scheduleCard(review, 'hard', now)).toMatchObject({ intervalDays: 12, ease: 2.35 });
  expect(scheduleCard(review, 'good', now)).toMatchObject({ intervalDays: 25, ease: 2.5 });
  expect(scheduleCard(review, 'easy', now)).toMatchObject({ intervalDays: 33, ease: 2.65 });
  expect(scheduleCard({ ...review, intervalDays: 300 }, 'easy', now).intervalDays).toBe(365);
  expect(scheduleCard({ ...review, ease: 1.35 }, 'again', now).ease).toBe(1.3);
  expect(scheduleCard({ state: 'relearning', intervalDays: 3, step: 0, ease: 2.3 }, 'good', now)).toMatchObject({ state: 'review', intervalDays: 3 });

  // Aperçu sous les boutons : issues `next` calculées par le service (ici avec sa dispersion), sinon la règle locale.
  const served = cardOutcomes({ state: 'learning', intervalDays: 0, step: 1, ease: 2.5 }, now);
  expect(gradePreviews({ state: 'learning', intervalDays: 0, next: served }, now)).toEqual({ again: 'dans 1 min', hard: 'dans 10 min', good: 'demain', easy: 'dans 4 j' });
  const fuzzed = cardOutcomes(review, now, (days) => days + 1);
  expect(fuzzed.good).toMatchObject({ state: 'review', intervalDays: 26 });
  expect(gradePreviews({ ...review, next: fuzzed }, now)).toEqual({ again: 'dans 10 min', hard: 'dans 13 j', good: 'dans 26 j', easy: 'dans 1 mois' });
  expect(gradePreviews({ ...review, next: null }, now)).toEqual({ again: 'dans 10 min', hard: 'dans 12 j', good: 'dans 25 j', easy: 'dans 1 mois' });
  expect(gradePreviews({ ...fresh, next: null }, now)).toEqual({ again: 'dans 1 min', hard: 'dans 6 min', good: 'dans 10 min', easy: 'dans 4 j' });
  // Carte dont le contenu a disparu (mot et traduction vides) : sautée.
  expect(isCardReadable({ word: '', translation: '' })).toBe(false);
  expect(isCardReadable({ word: 'Kopf', translation: 'la tête' })).toBe(true);
  expect(retentionPercent(0.824)).toBe(82);
  expect(retentionPercent(null)).toBeNull();
});

test('« Mes cartes » : cartes du jour, séance au clavier, face « genre » corrigée aussitôt, carte mise de côté, bilan encourageant', async ({ page }) => {
  await page.goto('/espace/cartes?as=eleve-suivi&reset=1');
  await expect(page.getByRole('heading', { level: 1, name: 'Mes cartes' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /cartes? à réviser/ })).toBeVisible();
  await expect(page.getByText(/\d+ à revoir/).first()).toBeVisible();
  await expect(page.getByText('Réussite sur 30 jours')).toBeVisible();
  await expect(page.getByText(/^\d+ jours?$/).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Par niveau' })).toBeVisible();

  await page.getByRole('button', { name: 'Commencer la révision' }).click();
  const card = page.locator('.rc-card');
  await expect(card).toBeVisible();
  // Espace retourne la carte ; les boutons de note annoncent la prochaine échéance ; la touche 3 note « Bien ».
  if (await facetOf(page) !== 'gender') {
    await page.keyboard.press('Space');
    await expect(card).toHaveClass(/is-flipped/);
    await expect(page.getByRole('group', { name: 'Comment vous en êtes-vous souvenu ?' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^À revoir, revient dans 1 min/ })).toBeVisible();
    await page.keyboard.press('3');
    await expect(page.locator('.rc-meter')).not.toHaveAttribute('aria-valuenow', '0');
  }

  await advanceTo(page, 'gender');
  const word = (await page.locator('.rc-front .rc-word strong').textContent())?.trim();
  await page.locator('.rc-gender.is-das').click();
  await expect(card).toHaveClass(/is-flipped/);
  await expect(page.locator('.rc-verdict')).toBeVisible();
  await expect(page.locator('.rc-back .rc-word strong')).toHaveText(word ?? '');
  await page.keyboard.press('Space');
  await expect(page.locator('.rc-verdict')).toHaveCount(0);

  // « Ne plus montrer », puis « Annuler » : la carte revient.
  await page.getByRole('button', { name: 'Ne plus montrer' }).click();
  await expect(page.getByText(/est mis de côté/)).toBeVisible();
  await page.getByRole('button', { name: 'Annuler' }).click();
  await expect(page.getByText(/revient dans vos cartes/)).toBeVisible();

  await page.getByRole('button', { name: 'Terminer' }).click();
  await expect(page.getByRole('heading', { name: 'Séance terminée, bravo !' })).toBeVisible();
  await expect(page.getByText('Cartes révisées')).toBeVisible();
  await expect(page.getByText('Série')).toBeVisible();
  await page.getByRole('button', { name: /Revenir à mes cartes/ }).click();
  await expect(page.getByText(/révisions? aujourd’hui|cartes? à réviser/).first()).toBeVisible();
});

test('prononciation : écoute du mot, répétition facultative, auto-évaluation au verso', async ({ page }) => {
  await startSession(page);
  await advanceTo(page, 'pronunciation');
  await expect(page.getByText('Écoutez, puis répétez à voix haute')).toBeVisible();
  await expect(page.locator('.rc-front .rc-sound')).toBeVisible();
  await page.getByRole('button', { name: 'Voir la réponse' }).click();
  await expect(page.getByRole('button', { name: /^Facile, revient/ })).toBeVisible();
  await page.getByRole('button', { name: /^Facile, revient/ }).click();
  await expect(page.locator('.rc-card')).not.toHaveClass(/is-flipped/);
});

test('carte mise de côté dont la source disparaît : « Annuler » explique en français pourquoi elle ne revient pas (409)', async ({ page }) => {
  await startSession(page);
  await page.getByRole('button', { name: 'Ne plus montrer' }).click();
  await expect(page.getByRole('button', { name: 'Annuler' })).toBeVisible();
  // Le mot disparaît entre-temps (retiré du carnet ou du module) : le service refuse de remettre la carte (409).
  const marked = await page.evaluate(() => {
    const mock = (window as unknown as { linguacapMock?: { state: () => { extensions?: { cards?: { cards: { state: string; removed: boolean }[] } } } } }).linguacapMock;
    const card = mock?.state().extensions?.cards?.cards.find((item) => item.state === 'suspended');
    if (card) card.removed = true;
    return Boolean(card);
  });
  expect(marked).toBe(true);
  await page.getByRole('button', { name: 'Annuler' }).click();
  // Message de l'interface pour un 409 du service (le simulateur ne transmet que le message, au même libellé).
  await expect(page.getByText(/n’est plus dans vos leçons ni dans votre carnet : sa carte ne peut pas revenir/)).toBeVisible();
  await expect(page.locator('.rc-card')).toBeVisible();
});

test('réglages : aucune nouvelle carte par jour, faces actives ; la file du jour suit aussitôt', async ({ page }) => {
  await page.goto('/espace/cartes?as=eleve-suivi&reset=1');
  await expect(page.getByText(/\d+ nouvelles?/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Réglages' }).first().click();
  const drawer = page.getByRole('dialog', { name: 'Réglages des cartes' });
  await expect(drawer.getByLabel('Nouvelles cartes par jour')).toHaveValue('10');
  await drawer.getByLabel('Nouvelles cartes par jour').fill('0');
  await expect(drawer.getByText('Aucune nouvelle carte : seulement les révisions.')).toBeVisible();
  await drawer.getByRole('checkbox', { name: /Rappel/ }).check();
  await drawer.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Réglages des cartes enregistrés.')).toBeVisible();
  await expect(page.locator('.rc-hero-tags')).not.toContainText('nouvelle');
  await expect(page.locator('.rc-active-facets')).toContainText('Rappel');
  await expect(page.locator('.rc-active-facets')).toContainText('0 nouvelle carte par jour');
});

test('accueil : carte « Cartes du jour » à jour après une révision ; élève sans module commencé', async ({ page }) => {
  await page.goto('/espace?as=eleve-parcours&reset=1');
  const today = page.locator('.rc-today');
  await expect(today.getByRole('heading', { name: 'Cartes du jour' })).toBeVisible();
  const count = Number(await today.locator('.rc-today-count strong').textContent());
  expect(count).toBeGreaterThan(0);
  await expect(today.getByText(/jours?$/).first()).toBeVisible();
  await today.getByRole('link', { name: 'Réviser mes cartes' }).click();
  await expect(page).toHaveURL(/\/espace\/cartes$/);
  await page.getByRole('button', { name: 'Commencer la révision' }).click();
  await advanceTo(page, 'meaning');
  await page.getByRole('button', { name: 'Voir la réponse' }).click();
  await page.getByRole('button', { name: /^Facile, revient/ }).click();
  await page.getByRole('button', { name: 'Terminer' }).click();
  await page.getByRole('button', { name: /Revenir à mes cartes/ }).click();
  await page.goto('/espace');
  await expect(today.locator('.rc-today-count strong')).toHaveText(String(count - 1));

  // Hugo (élève autonome) n'a commencé aucun module : jeu vide, chemins vers la bibliothèque et le carnet.
  await page.goto('/espace/cartes?as=eleve-autonome&reset=1');
  await expect(page.getByText('Votre jeu de cartes se prépare')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ouvrir la bibliothèque' })).toBeVisible();
});

test('révision d’un module : étape « Cartes du jour » facultative (passer, reprendre, faire), la révision reste entière', async ({ page }) => {
  await page.goto('/espace?as=eleve-parcours&reset=1');
  await expect(page.getByRole('link', { name: /Commencer la séance|Reprendre la séance/ })).toBeVisible();
  // Séances du simulateur créées à la lecture : on reste dans la page (navigation sans rechargement) pour garder leur identifiant.
  const reviewSession = () => page.evaluate((learnerId) => {
    const mock = (window as unknown as { linguacapMock?: { state: () => { paths: { learnerId: string; liveSessions: { id: string; items: { kind: string }[] }[] }[] } | null } }).linguacapMock;
    const path = mock?.state()?.paths.find((item) => item.learnerId === learnerId);
    return path?.liveSessions.find((session) => session.items.some((item) => item.kind === 'review'))?.id ?? null;
  }, NORA);
  await expect.poll(reviewSession, { message: 'séance de révision de Nora' }).not.toBeNull();
  const sessionId = await reviewSession();
  await page.evaluate((id) => { history.pushState({}, '', `/espace/seance/${id}`); dispatchEvent(new PopStateEvent('popstate')); }, sessionId);
  await page.getByRole('button', { name: /Révision/ }).first().click().catch(() => undefined);
  const step = page.locator('.rc-step');
  await expect(step.getByRole('heading', { name: 'Cartes du jour' })).toBeVisible();
  await expect(step.getByText(/de ce module|cartes? ·/).first()).toBeVisible();
  await step.getByRole('button', { name: 'Passer cette étape' }).click();
  await expect(step.getByRole('heading', { name: 'Cartes du jour passées' })).toBeVisible();
  await expect(page.getByRole('button', { name: /J’ai terminé la révision/ })).toBeVisible();
  await step.getByRole('button', { name: 'Reprendre' }).click();
  await step.getByRole('button', { name: 'Commencer les cartes' }).click();
  await expect(step.locator('.rc-card')).toBeVisible();
  await step.getByRole('button', { name: 'Terminer' }).click();
  await expect(step.getByText(/Étape des cartes terminée|cartes? révisées?/).first()).toBeVisible();
  await step.getByRole('button', { name: 'Continuer la révision' }).click();
  await expect(step.getByText(/Étape faite pour cette séance|cartes? révisées?/).first()).toBeVisible();
});

test('professeur : statistiques des cartes de l’élève en lecture seule, onglet « Mots et cartes »', async ({ page }) => {
  // L'élève ouvre ses cartes (jeu complété), puis son professeur consulte sa fiche.
  await page.goto('/espace/cartes?as=eleve-suivi&reset=1');
  await expect(page.getByRole('button', { name: 'Commencer la révision' })).toBeVisible();
  await page.goto(`/espace/eleves/${LEA}?onglet=cine&as=professeur`);
  const panel = page.locator('.rc-staff');
  await expect(panel.getByRole('heading', { name: 'Cartes de révision' })).toBeVisible();
  await expect(panel.getByText('Lecture seule', { exact: true })).toBeVisible();
  await expect(panel.getByText('Réussite sur 30 jours')).toBeVisible();
  await expect(panel.getByText('Niveau A1')).toBeVisible();
  await expect(panel.getByRole('button', { name: /noter|Commencer/i })).toHaveCount(0);
});

test('390 px : page, séance, bilan, accueil et fiche élève sans débordement ; boutons de note pleine largeur de 48 px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace/cartes?as=eleve-suivi&reset=1');
  await expect(page.getByRole('button', { name: 'Commencer la révision' })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Commencer la révision' }).click();
  await advanceTo(page, 'meaning');
  await page.getByRole('button', { name: 'Voir la réponse' }).click();
  const grades = page.locator('.rc-grade');
  await expect(grades).toHaveCount(4);
  const boxes = await grades.evaluateAll((items) => items.map((item) => item.getBoundingClientRect()).map(({ left, right, height }) => ({ left, right, height })));
  expect(Math.min(...boxes.map((box) => box.height))).toBeGreaterThanOrEqual(48);
  const bar = await page.locator('.rc-grades').boundingBox();
  const cardBox = await page.locator('.rc-card').boundingBox();
  expect(Math.abs((bar?.width ?? 0) - (cardBox?.width ?? 0))).toBeLessThanOrEqual(1);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: /^Bien,/ }).click();
  await page.getByRole('button', { name: 'Terminer' }).click();
  await expect(page.getByRole('heading', { name: 'Séance terminée, bravo !' })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.goto('/espace?as=eleve-parcours&reset=1');
  await expect(page.locator('.rc-today')).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.goto(`/espace/eleves/${LEA}?onglet=cine&as=professeur`);
  await expect(page.locator('.rc-staff')).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

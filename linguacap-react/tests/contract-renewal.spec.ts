import { expect as baseExpect, test, type Page } from '@playwright/test';

// Contrat terminé (EVO-118), sur le simulateur : le parcours de Nora (A1 vers A2) est terminé, objectif atteint. L'accueil
// et la page du contrat lui proposent un nouveau contrat ; elle le crée jusqu'au bout (objectif depuis le niveau atteint,
// sans repasser le test, jours, planning validé) et retrouve un contrat n° 1 et ses nouvelles séances, numérotées dès 1.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });

const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Termine le parcours de Nora dans l'état du simulateur (examen de fin de niveau A2 validé), puis recharge la page. */
async function completeNoraPath(page: Page) {
  await page.goto('/espace?as=eleve-parcours&reset=1');
  await page.waitForFunction(() => Boolean((window as unknown as { linguacapMock?: { state: () => unknown } }).linguacapMock?.state()));
  await page.evaluate(() => {
    type Step = { status: string; completedAt: string | null; goalStatus: string | null; finalDecision: string | null; activatedAt?: string | null };
    type Live = { completedAt: string | null };
    type Path = { learnerId: string; status: string; endedAt: string | null; steps: Step[]; liveSessions: Live[]; proposal: unknown };
    const state = (window as unknown as { linguacapMock: { state: () => { users: { id: string; displayName: string }[]; paths: Path[] } } }).linguacapMock.state();
    const nora = state.users.find((user) => user.displayName.startsWith('Nora'));
    const path = state.paths.find((item) => item.learnerId === nora?.id && item.status === 'active');
    if (!path) throw new Error('Parcours de Nora introuvable');
    const now = new Date().toISOString();
    for (const step of path.steps) Object.assign(step, { status: 'completed', completedAt: step.completedAt ?? now, goalStatus: 'validated', finalDecision: 'validated' });
    for (const session of path.liveSessions) session.completedAt ??= now;
    Object.assign(path, { status: 'completed', endedAt: now, proposal: null });
    sessionStorage.setItem('linguacap-mock-state', JSON.stringify(state));
  });
  // Sans « reset » : l'état modifié est relu tel quel.
  await page.goto('/espace?as=eleve-parcours');
}

test('contrat terminé : proposé sur l’accueil et la page du contrat, puis créé jusqu’au bout', async ({ page }) => {
  test.setTimeout(120_000);
  await completeNoraPath(page);

  // Accueil : objectif atteint, « Créer mon nouveau contrat ».
  const hero = page.getByRole('region', { name: 'Objectif atteint : votre contrat est terminé' });
  await expect(hero).toBeVisible();
  await expect(hero.getByRole('link', { name: /Créer mon nouveau contrat/ })).toHaveAttribute('href', '/espace/accueil/objectif');
  await expect(hero.getByRole('link', { name: 'Voir mes résultats' })).toBeVisible();

  // Page du contrat : contrat terminé, pas d'avenant, nouveau contrat proposé.
  await page.goto('/espace/contrat');
  const renew = page.getByRole('region', { name: 'Fixez votre prochain objectif' });
  await expect(renew).toBeVisible();
  await expect(renew).toContainText('Contrat terminé · objectif atteint');
  await expect(renew).toContainText('A2');
  await expect(page.locator('.lct-current')).toContainText('terminé, objectif atteint');
  await expect(page.locator('.lct-current').getByText('Terminé', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Proposer un avenant' })).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(renew).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 900 });

  // Planning : bilan du parcours terminé, même proposition.
  await page.goto('/espace/planning');
  await expect(page.getByText('Parcours terminé')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Créer un nouveau contrat' })).toBeVisible();

  // Nouveau contrat : objectif depuis le niveau atteint (A2), sans repasser le test.
  await page.goto('/espace/contrat');
  await page.getByRole('region', { name: 'Fixez votre prochain objectif' }).getByRole('link', { name: 'Créer un nouveau contrat' }).click();
  await expect(page).toHaveURL(/\/espace\/accueil\/objectif$/);
  await expect(page.getByText('Nouveau contrat · objectif et durée')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('radiogroup', { name: 'Point de départ' }).getByRole('radio', { name: 'A2' })).toBeChecked();
  await expect(page.getByText(/Votre parcours terminé vous a mené au niveau/)).toBeVisible();
  const target = page.getByRole('group', { name: 'Niveau visé' });
  await expect(target.getByRole('radio', { name: /B1/ })).toBeChecked();
  await expect(target.getByRole('radio', { name: /A2/ })).toHaveCount(0);
  // Six mois : le programme B1 tient sans débordement.
  await page.getByRole('button', { name: /^6 mois, jusqu’au/ }).click();
  await page.getByRole('button', { name: /Valider mon objectif/ }).click();
  await expect(page.getByRole('heading', { name: 'Quels jours voulez-vous étudier ?' })).toBeVisible();
  await page.getByRole('button', { name: /Voir mon planning/ }).click();
  await expect(page.getByRole('heading', { name: 'Voici votre planning' })).toBeVisible({ timeout: 20_000 });
  // Débordement éventuel du programme : la date visée est repoussée par l'ajustement proposé.
  const later = page.getByRole('button', { name: /Repousser la date visée/ });
  const validate = page.getByRole('button', { name: /Valider mon planning/ });
  await expect.poll(async () => (await later.isVisible()) || (await validate.isEnabled()), { timeout: 20_000 }).toBe(true);
  if (await later.isVisible()) await later.click();
  await expect(page.getByRole('button', { name: /Valider mon planning/ })).toBeEnabled({ timeout: 20_000 });
  await page.getByRole('button', { name: /Valider mon planning/ }).click();
  await page.getByRole('link', { name: 'Aller à mon accueil' }).click({ timeout: 30_000 });

  // Nouveau parcours : séances du niveau B1 numérotées dès 1, contrat n° 1 en vigueur.
  await expect(page.locator('.ld-hero-tag', { hasText: /^Séance 1 sur \d+$/ })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.ld-hero-tag', { hasText: 'B1' }).first()).toBeVisible();
  await page.goto('/espace/contrat');
  await expect(page.getByRole('region', { name: 'Fixez votre prochain objectif' })).toHaveCount(0);
  await expect(page.locator('.lct-current, .lct-waiting').first()).toContainText(/Contrat n° 1|Proposition n° 1/);
});

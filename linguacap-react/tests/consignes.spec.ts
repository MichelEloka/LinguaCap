import { expect as baseExpect, test, type Page } from '@playwright/test';

// Consignes en allemand, traduisibles (EVO-128) sur le simulateur : choix « Consignes en allemand / en français » au
// début d'un cours (A1 en français par défaut, A2 et plus en allemand), « Traduire » sous chaque consigne allemande,
// choix gardé par module, réglage général du profil, consignes sans version allemande laissées en français.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
test.setTimeout(60_000);
const expect = baseExpect.configure({ timeout: 15_000 });

const A1 = 'b1000000-0000-4000-8000-0000000000a1';
const B1 = 'b1000000-0000-4000-8000-0000000000b1';

/** Séance de Nora (`?as=eleve-parcours`) qui contient `activityId`, état du simulateur remis à zéro, ouverte sur l'activité. */
async function openSession(page: Page, activityId: string) {
  await page.goto('/espace/bibliotheque?as=eleve-parcours&reset=1');
  await expect(page.getByRole('heading', { name: 'Bibliothèque', level: 1 })).toBeVisible();
  const sessionId = await page.evaluate((wanted) => {
    type Session = { id: string; items: { id: string }[] };
    const state = (window as unknown as { linguacapMock: { state: () => { users: { id: string; displayName: string }[];
      paths: { learnerId: string; liveSessions: Session[] }[] } } }).linguacapMock.state();
    const nora = state.users.find((user) => user.displayName === 'Nora Lefèvre');
    const session = state.paths.find((item) => item.learnerId === nora?.id)?.liveSessions.find((item) => item.items.some((entry) => entry.id === wanted));
    if (!session) throw new Error('Séance introuvable dans le simulateur.');
    return session.id;
  }, activityId);
  await page.goto(`/espace/seance/${sessionId}`);
  await expect(page.getByRole('navigation', { name: 'Activités de la séance' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Activités de la séance' }).getByRole('button', { name: /Woher kommen Sie/ }).click();
}

async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

test('A1 : consignes en français par défaut, puis en allemand avec « Traduire », choix gardé pour le module', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSession(page, 'a1-hallo-herkunft');
  const choice = page.getByRole('region', { name: 'Dans quelle langue voulez-vous les consignes de ce cours ?' });
  await expect(choice).toContainText('Au niveau A1, les consignes sont en français par défaut.');
  const french = choice.getByRole('radio', { name: 'Consignes en français' });
  const german = choice.getByRole('radio', { name: 'Consignes en allemand' });
  await expect(french).toHaveAttribute('aria-checked', 'true');

  // En français : la consigne française, sans bouton « Traduire ».
  const first = page.getByRole('group', { name: /^Question 1/ });
  await expect(first.locator('.study-question-prompt')).toHaveText('Comment demande-t-on à une personne adulte qu’on ne connaît pas d’où elle vient ?');
  await expect(page.getByRole('button', { name: 'Traduire' })).toHaveCount(0);
  await noOverflow(page);

  // En allemand : énoncé, titre et consigne de l'exercice en allemand ; « Traduire » montre le français dessous.
  await german.click();
  await expect(page.getByRole('region', { name: 'Consignes de ce cours' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Consignes de ce cours' }).getByRole('radio', { name: 'Consignes en allemand' }))
    .toHaveAttribute('aria-checked', 'true');
  const prompt = first.locator('.study-question-prompt [lang="de"]');
  await expect(prompt).toHaveText('Sie kennen eine erwachsene Person nicht. Wie fragen Sie nach ihrer Herkunft?');
  await expect(page.getByRole('heading', { level: 2, name: 'Hören: Woher kommen Sie? Länder und Flaggen' })).toBeVisible();
  const translate = first.getByRole('button', { name: 'Traduire' });
  await expect(translate).toHaveAttribute('aria-expanded', 'false');
  const translation = first.locator('.cs-fr');
  await expect(translation).toBeHidden();
  await translate.click();
  await expect(translate).toHaveAttribute('aria-expanded', 'true');
  await expect(translation).toBeVisible();
  await expect(translation).toHaveAttribute('lang', 'fr');
  await expect(translation).toHaveText('Comment demande-t-on à une personne adulte qu’on ne connaît pas d’où elle vient ?');
  await translate.click();
  await expect(translation).toBeHidden();
  await noOverflow(page);

  // Choix gardé par le service (simulateur) et relu à la réouverture ; l'enregistrement suit le clic : on l'attend.
  await expect.poll(() => page.evaluate(() => {
    const state = JSON.parse(sessionStorage.getItem('linguacap-mock-state') ?? '{}') as { extensions?: Record<string, unknown> };
    return JSON.stringify(state);
  })).toContain('"a1-hallo":"de"');
  await page.reload();
  await page.getByRole('navigation', { name: 'Activités de la séance' }).getByRole('button', { name: /Woher kommen Sie|Länder und Flaggen/ }).click();
  await expect(page.getByRole('group', { name: /^Question 1/ }).locator('.study-question-prompt [lang="de"]'))
    .toHaveText('Sie kennen eine erwachsene Person nicht. Wie fragen Sie nach ihrer Herkunft?');
});

test('B1 : consignes en allemand par défaut ; « Consignes en français » montre l’énoncé français, sans marqueur', async ({ page }) => {
  await page.goto(`/espace/bibliotheque/${B1}/b1-arbeit-lesen?as=eleve-suivi&reset=1`);
  const choice = page.getByRole('region', { name: 'Dans quelle langue voulez-vous les consignes de ce cours ?' });
  await expect(choice).toContainText('Au niveau B1, les consignes sont en allemand par défaut.');
  const first = page.getByRole('group', { name: /^Question 1/ });
  await expect(first.locator('.study-question-prompt [lang="de"]')).toHaveText('Was sucht der Biomarkt?');
  await first.getByRole('button', { name: 'Traduire' }).click();
  await expect(first.locator('.cs-fr')).toHaveText('Que cherche le magasin bio ?');
  await choice.getByRole('radio', { name: 'Consignes en français' }).click();
  await expect(first.locator('.study-question-prompt')).toHaveText('Que cherche le magasin bio ?');
  await expect(first.getByRole('button', { name: 'Traduire' })).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('[fr]');
});

test('profil : réglage général « Toujours en allemand », suivi par les cours sans choix propre', async ({ page }) => {
  await page.goto('/espace/profil?as=eleve-parcours&reset=1');
  await page.getByRole('tab', { name: 'Préférences' }).click();
  const card = page.locator('.kit-card').filter({ has: page.getByRole('heading', { name: 'Langue des consignes' }) });
  await expect(card.getByRole('radio', { name: /Selon le niveau/ })).toBeChecked();
  await card.getByRole('radio', { name: /Toujours en allemand/ }).check();
  await expect(card.getByRole('radio', { name: /Toujours en allemand/ })).toBeChecked();
  await expect(card.getByRole('status')).toHaveText('Réglage enregistré.');

  // Bibliothèque A1 : sans choix propre au module, les consignes suivent le profil (allemand).
  await page.goto(`/espace/bibliotheque/${A1}/a1-hallo-herkunft`);
  const choice = page.getByRole('region', { name: 'Dans quelle langue voulez-vous les consignes de ce cours ?' });
  await expect(choice.getByRole('radio', { name: 'Consignes en allemand' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('heading', { level: 1, name: 'Hören: Woher kommen Sie? Länder und Flaggen' })).toBeVisible();
  await expect(page.getByRole('group', { name: /^Question 1/ }).getByRole('button', { name: 'Traduire' })).toBeVisible();

  // Retour au réglage « Selon le niveau » : A1 en français.
  await page.goto('/espace/profil?as=eleve-parcours');
  await page.getByRole('tab', { name: 'Préférences' }).click();
  await page.locator('.kit-card').filter({ has: page.getByRole('heading', { name: 'Langue des consignes' }) })
    .getByRole('radio', { name: /Selon le niveau/ }).check();
  await expect(page.getByText('Réglage enregistré.')).toBeVisible();
  await page.goto(`/espace/bibliotheque/${A1}/a1-hallo-herkunft`);
  await expect(page.getByRole('heading', { level: 1, name: 'Écouter : Woher kommen Sie ? Pays et drapeaux' })).toBeVisible();
});

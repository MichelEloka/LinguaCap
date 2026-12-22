import { expect as baseExpect, test, type Page } from '@playwright/test';
import { generatedPublicFiles, hostedPublicFiles } from '../hosted-public';
import { featuredGuides } from '../src/features/home/featured-guides';
import { guideBySlug, guides } from '../src/features/learn/guides';
import { guideHeadOf, learnHubHead } from '../src/features/learn/learn-seo';
import { installHead } from '../src/seo/app-heads';
import { landingPaths } from '../src/seo/site';

// Rubrique publique « Apprendre l'allemand » (EVO-088) sur le simulateur (port 5191) : liste des fiches et filtre par
// thème, fiche (sommaire, tableau, exercice d'essai corrigé, fil d'Ariane, fiches voisines), titre et description pour
// les moteurs de recherche, page introuvable non indexée, affichage à 390 px ; robots.txt et plan du site publiés.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 90_000 });

const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const description = (page: Page) => page.locator('meta[name="description"]');
const noindex = (page: Page) => page.locator('meta[name="robots"][content="noindex"]');

/** Visiteur sans session (la session simulée de l'élève autonome est fermée à chaque page). */
async function asVisitor(page: Page) {
  await page.addInitScript(() => window.sessionStorage.setItem('linguacap-mock-sortie', '1'));
}

test('fiches : contenu complet et cohérent (adresses, sommaire, tableaux, exercices)', () => {
  expect(guides.length).toBeGreaterThanOrEqual(14);
  expect(new Set(guides.map((guide) => guide.slug)).size, 'adresses uniques').toBe(guides.length);
  for (const guide of guides) {
    expect(guide.slug, guide.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    expect(guideBySlug(guide.slug)).toBe(guide);
    expect(guide.summary.length, `${guide.slug} : description de 70 à 200 caractères`).toBeGreaterThanOrEqual(70);
    expect(guide.summary.length, `${guide.slug} : description de 70 à 200 caractères`).toBeLessThanOrEqual(200);
    expect(guide.sections.length, `${guide.slug} : sections`).toBeGreaterThanOrEqual(3);
    expect(new Set(guide.sections.map((section) => section.id)).size, `${guide.slug} : ancres uniques`).toBe(guide.sections.length);
    for (const section of guide.sections) {
      expect(section.id, `${guide.slug} : ancre réservée`).not.toBe('exercice');
      for (const block of section.blocks) {
        if (typeof block === 'string' || !('table' in block)) continue;
        for (const row of block.table.rows) expect(row.length, `${guide.slug} : ${block.table.caption}`).toBe(block.table.head.length);
      }
    }
    for (const question of guide.exercise ?? []) {
      expect(question.options[question.answer], `${guide.slug} : ${question.prompt}`).toBeDefined();
      expect(new Set(question.options).size, `${guide.slug} : choix distincts`).toBe(question.options.length);
    }
  }
  // Une fiche sans exercice est une fiche de conseils.
  for (const guide of guides.filter((item) => !item.exercise)) expect(guide.theme, guide.slug).toBe('conseils');
});

test('robots.txt et plan du site : publiés, espaces exclus, toutes les fiches listées', async ({ request }) => {
  const published = new Set(hostedPublicFiles());
  expect(published.has('robots.txt'), 'robots.txt doit être publié par la version hébergée').toBe(true);
  // Plan du site écrit par la construction (prerender.ts, EVO-107), calculé à la demande pendant le développement.
  expect(generatedPublicFiles, 'sitemap.xml doit être produit par la construction').toContain('sitemap.xml');

  const robots = await request.get('/robots.txt');
  expect(robots.status()).toBe(200);
  expect(robots.headers()['content-type']).toContain('text/plain');
  const rules = await robots.text();
  for (const path of ['/espace', '/api/']) expect(rules).toContain(`Disallow: ${path}\n`);
  expect(rules).not.toMatch(/Disallow: \/apprendre/);
  expect(rules).toContain('Sitemap: https://linguaklar.emichfer.org/sitemap.xml');

  const response = await request.get('/sitemap.xml');
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('xml');
  const sitemap = await response.text();
  const listed = [...sitemap.matchAll(/<loc>https:\/\/linguaklar\.emichfer\.org(\/[^<]*)<\/loc>/g)].map((match) => match[1]);
  expect(listed.length, 'chaque adresse du plan est sur le site').toBe([...sitemap.matchAll(/<loc>/g)].length);
  const expected = ['/', '/apprendre', ...guides.map((guide) => `/apprendre/${guide.slug}`), ...landingPaths, '/application', '/conditions',
    '/confidentialite', '/inscription', '/connexion'];
  expect([...listed].sort()).toEqual([...expected].sort());
});

test('liste des fiches : titre, description, lien du menu, filtre par thème dans l’adresse', async ({ page }) => {
  await asVisitor(page);
  await page.goto('/apprendre');
  await expect(page.getByRole('heading', { name: 'Fiches gratuites pour apprendre l’allemand', level: 1 })).toBeVisible();
  await expect(page).toHaveTitle(learnHubHead.title);
  await expect(description(page)).toHaveAttribute('content', /du A1 au B2/);
  await expect(noindex(page)).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'Apprendre l’allemand' }))
    .toHaveAttribute('aria-current', 'page');
  const cards = page.locator('.ln-card');
  await expect(cards).toHaveCount(guides.length);
  for (const level of ['Niveau A1', 'Niveau A2', 'Niveau B1', 'Niveau B2', 'Pour tous les niveaux']) {
    await expect(page.getByRole('heading', { name: level, level: 2 })).toBeVisible();
  }

  const filters = page.getByRole('navigation', { name: 'Thèmes des fiches' });
  await expect(filters.getByRole('button', { name: 'Toutes' })).toHaveAttribute('aria-pressed', 'true');
  await filters.getByRole('button', { name: 'Prononciation' }).click();
  await expect(page).toHaveURL(/\/apprendre\?theme=prononciation$/);
  await expect(filters.getByRole('button', { name: 'Prononciation' })).toHaveAttribute('aria-pressed', 'true');
  await expect(cards).toHaveCount(guides.filter((guide) => guide.theme === 'prononciation').length);
  await expect(page.getByRole('heading', { name: 'Niveau B2', level: 2 })).toHaveCount(0);
  await filters.getByRole('button', { name: 'Toutes' }).click();
  await expect(page).toHaveURL(/\/apprendre$/);
  await expect(cards).toHaveCount(guides.length);

  // Thème inconnu dans l'adresse : toutes les fiches.
  await page.goto('/apprendre?theme=inconnu');
  await expect(cards).toHaveCount(guides.length);

  // Lien du pied de page, depuis la vitrine.
  await page.goto('/');
  await page.getByRole('contentinfo').getByRole('link', { name: 'Apprendre l’allemand' }).click();
  await expect(page).toHaveURL(/\/apprendre$/);
  // « Découvrir le parcours » : l'accueil, descendu jusqu'à la section.
  await page.getByRole('link', { name: 'Découvrir le parcours' }).click();
  await expect(page).toHaveURL(/\/#parcours$/);
  await expect(page.getByRole('heading', { name: 'Trois étapes, puis une habitude.', level: 2 })).toBeInViewport();
});

test('vitrine : fiches mises en avant, chacune vers sa fiche, puis toutes les fiches', async ({ page }) => {
  for (const featured of featuredGuides) {
    expect(guideBySlug(featured.slug), `${featured.slug} : fiche publiée`).toBeDefined();
    expect(guideBySlug(featured.slug)?.level, `${featured.slug} : niveau`).toBe(featured.level);
  }
  await asVisitor(page);
  await page.goto('/');
  const section = page.getByRole('region', { name: 'Commencez tout de suite, sans compte.' });
  await expect(section.getByRole('link', { name: /Lire la fiche/ })).toHaveCount(featuredGuides.length);
  const second = guideBySlug(featuredGuides[1].slug)!;
  await section.getByRole('link', { name: new RegExp(featuredGuides[1].title) }).click();
  await expect(page.getByRole('heading', { name: second.title, level: 1 })).toBeVisible();
  await page.goto('/');
  await page.getByRole('region', { name: 'Commencez tout de suite, sans compte.' }).getByRole('link', { name: 'Toutes les fiches' }).click();
  await expect(page).toHaveURL(/\/apprendre$/);
  await expect(page.locator('.ln-card')).toHaveCount(guides.length);
});

test('fiche : sommaire, tableau, exercice corrigé puis recommencé, fil d’Ariane et fiches voisines', async ({ page }) => {
  const guide = guideBySlug('accusatif-et-datif')!;
  const questions = guide.exercise!;
  await asVisitor(page);
  await page.goto('/apprendre');
  await page.locator('.ln-card').filter({ hasText: guide.title }).click();
  await expect(page).toHaveURL(/\/apprendre\/accusatif-et-datif$/);
  await expect(page.getByRole('heading', { name: guide.title, level: 1 })).toBeVisible();
  await expect(page).toHaveTitle(guideHeadOf(guide).title);
  await expect(description(page)).toHaveAttribute('content', guide.summary);
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);

  const toc = page.getByRole('complementary', { name: 'Sommaire' });
  await expect(toc.getByRole('link')).toHaveCount(guide.sections.length + 2); // sections, exercice, retour aux fiches
  await toc.getByRole('link', { name: guide.sections[1].title }).click();
  await expect(page).toHaveURL(new RegExp(`#${guide.sections[1].id}$`));
  await expect(page.getByRole('heading', { name: guide.sections[1].title, level: 2 })).toBeInViewport();
  // Tableau large : zone défilante atteignable au clavier, en-têtes de lignes et de colonnes.
  const table = page.getByRole('region', { name: 'Articles définis et indéfinis' });
  await expect(table).toHaveAttribute('tabindex', '0');
  await expect(table.getByRole('rowheader', { name: 'Datif' })).toBeVisible();
  await expect(table.getByRole('columnheader', { name: 'Masculin' })).toBeVisible();

  const exercise = page.getByRole('region', { name: 'Exercice d’essai' });
  const check = exercise.getByRole('button', { name: 'Vérifier mes réponses' });
  const score = exercise.getByRole('status');
  await expect(check).toBeDisabled();
  await expect(score).toHaveText(`Questions sans réponse : ${questions.length}.`);
  const groups = exercise.getByRole('group');
  await expect(groups).toHaveCount(questions.length);
  // Toutes justes sauf la première.
  for (const [index, question] of questions.entries()) {
    const pick = index === 0 ? (question.answer + 1) % question.options.length : question.answer;
    await groups.nth(index).getByRole('radio', { name: question.options[pick], exact: true }).check();
  }
  await expect(score).toHaveText('Toutes les questions ont une réponse.');
  await check.click();
  await expect(score).toHaveText(`Bonnes réponses : ${questions.length - 1} sur ${questions.length}.`);
  await expect(groups.nth(0)).toContainText('Pas tout à fait.');
  await expect(groups.nth(0)).toContainText(questions[0].why);
  for (let index = 1; index < questions.length; index++) await expect(groups.nth(index)).toContainText('Juste.');
  await expect(groups.nth(0).getByRole('radio').first()).toBeDisabled();
  const restart = exercise.getByRole('button', { name: 'Recommencer' });
  await expect(restart).toBeFocused();
  await restart.click();
  await expect(score).toHaveText(`Questions sans réponse : ${questions.length}.`);
  await expect(exercise.getByRole('radio', { checked: true })).toHaveCount(0);
  await expect(exercise).not.toContainText('Pas tout à fait.');

  // Fiches voisines, puis fil d'Ariane vers les fiches du même thème.
  const index = guides.indexOf(guide);
  const pager = page.getByRole('navigation', { name: 'Autres fiches' });
  await pager.getByRole('link', { name: new RegExp(`Fiche suivante`) }).click();
  await expect(page.getByRole('heading', { name: guides[index + 1].title, level: 1 })).toBeVisible();
  await expect(page).toHaveTitle(guideHeadOf(guides[index + 1]).title);
  await page.getByRole('navigation', { name: 'Autres fiches' }).getByRole('link', { name: /Fiche précédente/ }).click();
  await expect(page.getByRole('heading', { name: guide.title, level: 1 })).toBeVisible();
  await page.getByRole('navigation', { name: 'Fil d’Ariane' }).getByRole('link', { name: 'Grammaire' }).click();
  await expect(page).toHaveURL(/\/apprendre\?theme=grammaire$/);
  await expect(page.locator('.ln-card')).toHaveCount(guides.filter((item) => item.theme === 'grammaire').length);

  // En quittant la rubrique, la vitrine retrouve son titre et sa description.
  await page.goto('/apprendre/accusatif-et-datif');
  await expect(page.getByRole('heading', { name: guide.title, level: 1 })).toBeVisible();
  await page.getByRole('contentinfo').getByRole('link', { name: 'Application', exact: true }).click();
  await expect(page).toHaveTitle(installHead.title);
  await expect(description(page)).not.toHaveAttribute('content', guide.summary);
});

test('avant-goût : le visiteur est invité à créer un compte ou à se connecter ; un compte connecté retrouve son espace', async ({ page }) => {
  await asVisitor(page);
  await page.goto('/apprendre/genre-des-noms');
  const invite = page.getByRole('complementary', { name: 'Aller plus loin avec LinguaKlar' });
  await expect(invite.getByText('Ces fiches ne sont qu’un avant-goût')).toBeVisible();
  await expect(invite.getByRole('listitem')).toHaveCount(4);
  await expect(invite.getByRole('link', { name: 'Se connecter' })).toHaveAttribute('href', '/connexion');
  await invite.getByRole('link', { name: 'Créer un compte' }).click();
  await expect(page).toHaveURL(/\/inscription$/);
  await expect(page.getByRole('heading', { name: 'Créer un compte', level: 1 })).toBeVisible();

  // Compte déjà connecté sur l'appareil : ni « Créer un compte » ni « Se connecter ».
  await page.goto('/apprendre?as=eleve-autonome');
  await expect(invite.getByRole('link', { name: 'Retrouver mon espace' })).toHaveAttribute('href', '/espace');
  await expect(invite.getByRole('link', { name: 'Créer un compte' })).toHaveCount(0);
  await expect(invite.getByRole('link', { name: 'Se connecter' })).toHaveCount(0);
});

test('adresse inconnue : page introuvable non indexée, fiche inconnue comprise', async ({ page }) => {
  await asVisitor(page);
  await page.goto('/apprendre/fiche-qui-n-existe-pas');
  await expect(page.getByRole('heading', { name: 'Page introuvable', level: 1 })).toBeVisible();
  await expect(noindex(page)).toHaveCount(1);
  await page.goto('/une-page-qui-n-existe-pas');
  await expect(page.getByRole('heading', { name: 'Page introuvable', level: 1 })).toBeVisible();
  await expect(noindex(page)).toHaveCount(1);
  // Retour à une vraie page sans recharger : la consigne disparaît.
  await page.getByRole('link', { name: 'Revenir à l’accueil' }).click();
  await expect(page.getByRole('heading', { level: 1 })).not.toHaveText('Page introuvable');
  await expect(noindex(page)).toHaveCount(0);
});

test('téléphone (390 px) : menu, liste et fiche sans débordement, sommaire repliable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await asVisitor(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Ouvrir le menu' }).click();
  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'Apprendre l’allemand' }).click();
  await expect(page.getByRole('heading', { name: 'Fiches gratuites pour apprendre l’allemand', level: 1 })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  for (const guide of guides) {
    await page.goto(`/apprendre/${guide.slug}`);
    await expect(page.getByRole('heading', { name: guide.title, level: 1 })).toBeVisible();
    expect(await horizontalOverflow(page), `${guide.slug} : débordement`).toBeLessThanOrEqual(0);
  }
  await page.goto('/apprendre/accusatif-et-datif');
  await expect(page.getByRole('complementary', { name: 'Sommaire' })).toBeHidden();
  const summary = page.locator('details.ln-toc-mobile');
  await summary.locator('summary').click();
  await summary.getByRole('link', { name: 'Exercice d’essai' }).click();
  await expect(page).toHaveURL(/#exercice$/);
  await expect(page.getByRole('heading', { name: 'Exercice d’essai', level: 2 })).toBeInViewport();
});

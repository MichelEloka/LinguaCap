import { expect, test, type Page } from '@playwright/test';
import { extractTexts, readDictionary } from '../scripts/i18n-extract.mjs';

/**
 * Interface en anglais (EVO-070) : chaque texte français relevé a sa traduction, les traductions gardent les parties
 * variables, la langue se choisit à la première connexion et dans les préférences, et l'espace se redessine en anglais.
 */
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });

test('chaque texte français de l’interface a sa traduction anglaise', () => {
  const dictionary = readDictionary();
  const missing = [...extractTexts().keys()].filter((key) => !(key in dictionary));
  expect(missing, 'Textes sans traduction : node scripts/i18n-extract.mjs --missing <fichier>, puis compléter src/i18n/en.json').toEqual([]);
});

test('les traductions gardent les parties variables et ne laissent pas de français évident', () => {
  for (const [key, value] of Object.entries(readDictionary())) {
    const allowed = new Set(key.match(/\{\d+\}/g) ?? []);
    for (const used of value.match(/\{\d+\}/g) ?? []) expect(allowed.has(used), `${key} → ${value}`).toBe(true);
    expect(value.trim(), key).not.toBe('');
    if (value !== key) expect(value, key).not.toMatch(/\s[:;!?](\s|$)/);
  }
});

/** Traduction attendue d'un texte français : celle du dictionnaire, pour que le test suive ses relectures. */
const en = (french: string) => {
  const value = readDictionary()[french];
  if (!value) throw new Error(`Pas de traduction pour « ${french} »`);
  return value;
};

async function english(page: Page) {
  await expect(page.locator('html')).toHaveAttribute('lang', 'en', { timeout: 10_000 });
}

test('la langue se choisit à la première connexion : l’espace se recharge en anglais', async ({ page }) => {
  await page.goto('/espace?as=professeur-nouveau&reset=1');
  await expect(page.getByRole('heading', { name: 'Choisissez votre langue' })).toBeVisible();
  await expect(page.getByText('Choose your language')).toBeVisible();
  await page.getByRole('button', { name: /^English/ }).click();
  await english(page);
  // Accueil du professeur, traduit ; l'adresse ne garde pas `reset` (le choix n'est pas effacé au rechargement).
  await expect(page.getByRole('button', { name: en('Commencer'), exact: true })).toBeVisible();
  expect(page.url()).not.toContain('reset');
  await expect(page.getByRole('heading', { name: 'Choisissez votre langue' })).toHaveCount(0);
});

test('les préférences changent la langue à tout moment, dates et mots compris', async ({ page }) => {
  await page.goto('/espace/profil?onglet=preferences&as=eleve-parcours&reset=1');
  const language = page.getByRole('radiogroup', { name: 'Langue de l’interface' });
  await expect(language.getByRole('radio', { name: 'Français' })).toHaveAttribute('aria-checked', 'true', { timeout: 15_000 });
  await language.getByRole('radio', { name: 'English' }).click();
  await english(page);
  await expect(page.getByRole('heading', { name: en('Mon profil'), exact: true })).toBeVisible();
  const choice = page.getByRole('radiogroup', { name: en('Langue de l’interface') });
  await expect(choice.getByRole('radio', { name: 'English' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('tab', { name: en('Préférences') })).toBeVisible();
  await expect(page.getByRole('heading', { name: en('Apparence') })).toBeVisible();

  // Navigation de l'élève en anglais ; les noms propres restent.
  const nav = page.getByRole('navigation', { name: en('Sections de l’application') });
  await expect(nav.getByRole('link', { name: en('Mes cartes') })).toBeVisible();
  await expect(page.getByText('Nora', { exact: false }).first()).toBeVisible();

  // Mots des cartes traduits en anglais (lexique du simulateur) ; le mot allemand ne bouge pas.
  await nav.getByRole('link', { name: en('Mes cartes') }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');

  // Retour au français : la page se recharge en français.
  await page.goto('/espace/profil?onglet=preferences');
  await page.getByRole('radiogroup', { name: en('Langue de l’interface') }).getByRole('radio', { name: 'Français' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr', { timeout: 10_000 });
  await expect(page.getByRole('heading', { name: 'Mon profil', exact: true })).toBeVisible();
});

test('les pages d’accès basculent en anglais avant toute connexion', async ({ page }) => {
  // Serveur sans simulateur ni Supabase : aucune session ouverte d'office, la page de connexion (démonstration) s'affiche.
  await page.goto((process.env.LINGUACAP_DEMO_URL ?? 'http://127.0.0.1:5183') + '/connexion');
  await page.getByRole('group', { name: 'Langue · Language' }).getByRole('button', { name: 'EN' }).click();
  await english(page);
  await expect(page.getByRole('heading', { name: en('Se connecter à LinguaKlar'), level: 1 })).toBeVisible();
  await expect(page.getByRole('navigation', { name: en('Espaces de démonstration') })).toBeVisible();
  await page.getByRole('group', { name: 'Langue · Language' }).getByRole('button', { name: 'FR' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr', { timeout: 10_000 });
  await expect(page.getByRole('heading', { name: 'Se connecter à LinguaKlar', level: 1 })).toBeVisible();
});

test('les accords écrits à part et les libellés composés se traduisent en entier', async ({ page }) => {
  await page.goto('/espace/profil?onglet=preferences&as=eleve-parcours&reset=1');
  await page.getByRole('radiogroup', { name: 'Langue de l’interface' }).getByRole('radio', { name: 'English' }).click();
  await english(page);
  // Dictionnaire chargé : la page est dessinée en anglais.
  await expect(page.getByRole('heading', { name: en('Mon profil'), exact: true })).toBeVisible({ timeout: 15_000 });
  const seen = await page.evaluate(async () => {
    const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
    // Comme React : `Vous avez trouvé {n} bonne{n > 1 ? 's' : ''} réponse{n > 1 ? 's' : ''} sur {total}.`
    const line = document.createElement('p');
    for (const part of ['Vous avez trouvé ', '3', ' bonne', 's', ' réponse', 's', ' sur ', '10', '.']) line.append(document.createTextNode(part));
    document.body.append(line);
    await settle();
    const plural = line.textContent;
    const nodes = [...line.childNodes];
    nodes[1].nodeValue = '1';
    nodes[3].nodeValue = '';
    nodes[5].nodeValue = '';
    await settle();
    const singular = line.textContent;
    const texts: Record<string, string | null> = {};
    for (const text of ['Compréhension écrite : aucune série notée', 'Lecture, Écoute', 'Ajouter des cours au parcours d’un élève']) {
      const node = document.createElement('span');
      node.textContent = text;
      document.body.append(node);
      await settle();
      texts[text] = node.textContent;
    }
    const field = document.createElement('textarea');
    field.placeholder = 'Bravo pour ce bel objectif, je vous accompagne !';
    document.body.append(field);
    await settle();
    return { plural, singular, texts, placeholder: field.placeholder };
  });
  const answers = `${en('réponse')}s`;
  expect(seen.plural).toBe(`${en('Vous avez trouvé')} 3 ${en('bonne')} ${answers} ${en('sur')} 10.`);
  expect(seen.singular).toBe(`${en('Vous avez trouvé')} 1 ${en('bonne')} ${en('réponse')} ${en('sur')} 10.`);
  expect(seen.texts['Compréhension écrite : aucune série notée']).toBe(`${en('Compréhension écrite')}: ${en('aucune série notée')}`);
  expect(seen.texts['Lecture, Écoute']).toBe(`${en('Lecture')}, ${en('Écoute')}`);
  // Un gabarit d'un seul mot ne laisse pas une phrase à moitié traduite : elle reste en français.
  expect(seen.texts['Ajouter des cours au parcours d’un élève']).toBe('Ajouter des cours au parcours d’un élève');
  expect(seen.placeholder).toBe(en('Bravo pour ce bel objectif, je vous accompagne !'));
});

import { expect as baseExpect, test, type Page } from '@playwright/test';

// Testeurs et comptes de test (EVO-058) sur le simulateur (`npm run dev:mock`, port 5191) : l'administration rend un compte
// testeur, tableau du testeur (« ça marche », « ne marche pas » avec description, idée, carte qui change de colonne),
// réponse et « Corrigé, à retester » de l'administration puis retour du testeur, avis sur un module depuis la bibliothèque
// et lecture par l'administration, comptes sans « Tests », mention des invitations d'un testeur, affichage à 390 px.
// L'état du simulateur est gardé dans l'onglet : changer de rôle avec `?as=` sans `reset` montre à l'autre compte ce que le
// premier vient de faire. LINGUACAP_MOCK_URL : un autre simulateur déjà lancé (port 5191 occupé par une autre exécution).
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
const FIRST_LOAD = { timeout: 45_000 };
test.describe.configure({ timeout: 90_000 });

const navigation = (page: Page) => page.getByRole('navigation', { name: 'Sections de l’application' });
const column = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Première carte d'une colonne : son titre et son identifiant de fonctionnalité. */
async function firstCard(page: Page, name: string) {
  const card = column(page, name).getByRole('listitem').first();
  await expect(card).toBeVisible();
  return { title: (await card.locator('.ts-card-open').innerText()).trim(), id: (await card.getAttribute('data-feature')) ?? '' };
}

test('administration : un compte devient testeur, gagne l’espace « Tests » et un avis', async ({ page }) => {
  await page.goto('/espace?as=eleve-suivi&reset=1');
  await expect(navigation(page).getByRole('link', { name: /^Aujourd’hui/ })).toBeVisible(FIRST_LOAD);
  await expect(navigation(page).getByRole('link', { name: /^Tests/ })).toHaveCount(0);
  // Adresse directe : l'espace la remplace par son accueil.
  await page.goto('/espace/tests?as=eleve-suivi');
  await expect(page).not.toHaveURL(/\/espace\/tests/);

  await page.goto('/espace/utilisateurs?as=admin');
  await page.getByRole('button', { name: 'Ouvrir la fiche de Léa Durand' }).click(FIRST_LOAD);
  const sheet = page.getByRole('dialog', { name: 'Fiche de Léa Durand' });
  await expect(sheet.getByRole('heading', { name: 'Recette' })).toBeVisible();
  await sheet.getByRole('switch', { name: /^Testeur/ }).click();
  await expect(page.getByText('Léa Durand est maintenant testeur.')).toBeVisible();
  await expect(sheet.getByRole('switch', { name: /^Testeur/ })).toBeChecked();
  await expect(sheet.getByRole('switch', { name: /^Compte de test/ })).not.toBeChecked();
  await sheet.getByRole('button', { name: 'Fermer' }).click();
  await expect(page.getByRole('row', { name: /Léa Durand/ }).getByText('Testeur', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^Testeurs/ }).click();
  await expect(page.getByRole('row', { name: /Léa Durand/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Yanis Benali/ })).toHaveCount(0);

  // Léa n'a pas fini son accueil : la page des notifications reste ouverte, avec la navigation.
  await page.goto('/espace/notifications?as=eleve-suivi');
  await expect(navigation(page).getByRole('link', { name: /^Tests/ })).toBeVisible(FIRST_LOAD);
  await expect(page.getByText('Vous êtes testeur de LinguaKlar').first()).toBeVisible();
  await navigation(page).getByRole('link', { name: /^Tests/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Espace testeur' })).toBeVisible();
});

test('testeur : « Ça marche », « Ne marche pas » décrit, idée, la carte change de colonne', async ({ page }) => {
  await page.goto('/espace/tests?as=eleve-testeur&reset=1');
  await expect(page.getByRole('heading', { level: 1, name: 'Espace testeur' })).toBeVisible(FIRST_LOAD);
  await expect(page.getByRole('tab', { name: 'Mes tests' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: 'Modules' })).toBeVisible();
  await expect(page.getByText(/testées · \d+ sur \d+ fonctionnalités/)).toBeVisible();
  for (const name of ['À tester', 'Ne marche pas', 'À retester', 'Ça marche']) await expect(column(page, name)).toBeVisible();
  // Données d'exemple : une réponse de l'équipe pas encore vue sur une fonctionnalité corrigée.
  await expect(column(page, 'À retester').getByText('Nouvelle réponse')).toBeVisible();

  const good = await firstCard(page, 'À tester');
  await column(page, 'À tester').getByRole('button', { name: `Ça marche : ${good.title}` }).click();
  await expect(page.getByText(`C’est noté : « ${good.title} » marche.`)).toBeVisible();
  await expect(column(page, 'Ça marche').getByRole('button', { name: good.title, exact: true })).toBeVisible();
  await expect(column(page, 'À tester').getByRole('button', { name: good.title, exact: true })).toHaveCount(0);

  const broken = await firstCard(page, 'À tester');
  await column(page, 'À tester').getByRole('button', { name: `Ne marche pas : ${broken.title}` }).click();
  const drawer = page.getByRole('dialog', { name: broken.title });
  await expect(drawer.getByRole('heading', { name: 'Étapes' })).toBeVisible();
  await expect(drawer.getByRole('heading', { name: 'Résultat attendu' })).toBeVisible();
  await drawer.getByRole('button', { name: 'Envoyer le retour' }).click();
  await expect(drawer.getByText('Décrivez ce qui ne va pas en quelques mots.')).toBeVisible();
  const problem = 'Rien ne se passe quand je valide : le bouton reste grisé.';
  await drawer.getByLabel('Qu’est-ce qui ne va pas ?').fill(problem);
  await drawer.getByRole('button', { name: 'Envoyer le retour' }).click();
  await expect(page.getByText('Merci : votre retour est parti à l’équipe.')).toBeVisible();
  const feedback = drawer.getByRole('region', { name: 'Mes retours' });
  await expect(feedback.getByRole('listitem').filter({ hasText: problem })).toContainText('Nouveau');

  await drawer.getByRole('button', { name: 'Proposer une amélioration' }).click();
  await drawer.getByLabel('Votre proposition').fill('Afficher un message qui explique pourquoi le bouton est grisé.');
  await drawer.getByRole('button', { name: 'Envoyer l’idée' }).click();
  await expect(page.getByText('Merci pour votre idée : l’équipe la lira.')).toBeVisible();
  await expect(feedback.getByRole('listitem').filter({ hasText: 'pourquoi le bouton est grisé' })).toContainText('Idée');
  await drawer.getByRole('button', { name: 'Fermer' }).click();

  const moved = column(page, 'Ne marche pas').getByRole('listitem').filter({ has: page.getByRole('button', { name: broken.title, exact: true }) });
  await expect(moved).toContainText('1 retour ouvert');
  await expect(moved).toContainText('1 idée');
  // Lien direct (avis de l'équipe) : la fonctionnalité s'ouvre.
  await page.goto(`/espace/tests?fonction=${broken.id}&as=eleve-testeur`);
  await expect(page.getByRole('dialog', { name: broken.title })).toBeVisible(FIRST_LOAD);
});

test('administration : réponse et « Corrigé, à retester », le testeur retrouve la carte « À retester »', async ({ page }) => {
  await page.goto('/espace/tests?as=eleve-testeur&reset=1');
  await expect(column(page, 'À tester')).toBeVisible(FIRST_LOAD);
  const target = await firstCard(page, 'À tester');
  await column(page, 'À tester').getByRole('button', { name: `Ne marche pas : ${target.title}` }).click();
  await page.getByRole('dialog', { name: target.title }).getByLabel('Qu’est-ce qui ne va pas ?').fill('La page se recharge sans fin.');
  await page.getByRole('dialog', { name: target.title }).getByRole('button', { name: 'Envoyer le retour' }).click();
  await expect(page.getByText('Merci : votre retour est parti à l’équipe.')).toBeVisible();

  // L'administration (non testeuse) : synthèse, puis le retour dans la file.
  await page.goto('/espace/tests?as=admin');
  await expect(page.getByRole('heading', { level: 1, name: 'Tests' })).toBeVisible(FIRST_LOAD);
  await expect(page.getByRole('tab', { name: 'Synthèse' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: 'Mes tests' })).toHaveCount(0);
  await expect(page.getByText('Fonctionnalités', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Ne marche pas', exact: true }).click();
  await page.getByRole('button', { name: new RegExp(`^${target.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }).first().click();
  const summary = page.getByRole('dialog', { name: target.title });
  await expect(summary.getByText('La page se recharge sans fin.')).toBeVisible();
  await expect(summary.locator('.ts-fb-author', { hasText: 'Awa Diallo' })).toBeVisible();
  // Qui a marqué quoi (EVO-133) : Awa, « Ne marche pas ».
  await expect(summary.getByRole('list', { name: 'Verdicts des testeurs' }).getByRole('listitem').filter({ hasText: 'Awa Diallo' })).toContainText('Ne marche pas');
  await summary.getByRole('button', { name: 'Ouvrir le retour' }).first().click();

  await expect(page.getByRole('tab', { name: /^Retours/ })).toHaveAttribute('aria-selected', 'true');
  const detail = page.locator('.rp-detail');
  await expect(detail.getByRole('heading', { name: target.title })).toBeVisible();
  await detail.getByRole('button', { name: 'Répondre', exact: true }).click();
  const reply = page.getByRole('dialog', { name: 'Répondre au testeur' });
  await reply.getByLabel('Votre réponse').fill('Merci, nous corrigeons le rechargement.');
  await reply.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.getByText('Réponse envoyée au testeur.')).toBeVisible();
  await detail.getByRole('button', { name: 'Clore', exact: true }).click();
  const closing = page.getByRole('dialog', { name: 'Clore le retour' });
  await expect(closing.getByRole('button', { name: 'Corrigé, à retester' })).toHaveAttribute('aria-pressed', 'true');
  await closing.getByRole('button', { name: 'Clore', exact: true }).click();
  await expect(page.getByText('Corrigé : le testeur est invité à retester.')).toBeVisible();

  // Le testeur : carte « À retester », réponse nouvelle, échange déplié.
  await page.goto('/espace/tests?as=eleve-testeur');
  const card = column(page, 'À retester').getByRole('listitem').filter({ has: page.getByRole('button', { name: target.title, exact: true }) });
  await expect(card).toContainText('Nouvelle réponse', FIRST_LOAD);
  await card.getByRole('button', { name: target.title, exact: true }).click();
  const drawer = page.getByRole('dialog', { name: target.title });
  await expect(drawer.getByText('Corrigé par l’équipe : à retester')).toBeVisible();
  await expect(drawer.getByText('Merci, nous corrigeons le rechargement.')).toBeVisible();
  await expect(drawer.getByText('Corrigé, à retester').first()).toBeVisible();
  await drawer.getByRole('button', { name: 'Ça marche', exact: true }).click();
  await expect(page.getByText(`C’est noté : « ${target.title} » marche.`)).toBeVisible();
  await drawer.getByRole('button', { name: 'Fermer' }).click();
  await expect(column(page, 'Ça marche').getByRole('button', { name: target.title, exact: true })).toBeVisible();
});

test('avis sur un module depuis la bibliothèque, lu et pris en compte par l’administration', async ({ page }) => {
  await page.goto('/espace/bibliotheque?niveau=A1&module=a1-kurs&as=eleve-testeur&reset=1');
  const card = page.getByRole('region', { name: 'Votre avis de testeur sur ce module' });
  await expect(card).toContainText('Pas encore noté', FIRST_LOAD);
  await card.getByRole('button', { name: 'Donner mon avis' }).click();
  const drawer = page.getByRole('dialog', { name: 'Donner mon avis' });
  await drawer.getByRole('button', { name: 'Enregistrer mon avis' }).click();
  await expect(drawer.getByText('Choisissez une note de 1 à 5.')).toBeVisible();
  await drawer.getByRole('radio', { name: '4 sur 5 : Bon' }).click();
  await drawer.getByLabel('Votre avis sur la qualité').fill('Les jours de la semaine sont bien expliqués, avec de bons exemples.');
  await drawer.getByLabel('Axes d’amélioration').fill('Un exercice d’écoute de plus sur les matières.');
  await drawer.getByRole('button', { name: 'Enregistrer mon avis' }).click();
  await expect(page.getByText('Merci : votre avis est enregistré.')).toBeVisible();
  await expect(card.getByRole('img', { name: '4 sur 5 : Bon' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Modifier mon avis' })).toBeVisible();

  // Onglet « Modules » de l'espace Tests : le module est noté.
  await page.goto('/espace/tests?onglet=modules&as=eleve-testeur');
  await expect(page.getByRole('listitem').filter({ hasText: 'Au cours et à l’université' }).getByRole('img', { name: '4 sur 5 : Bon' })).toBeVisible(FIRST_LOAD);

  await page.goto('/espace/tests?onglet=modules&as=admin');
  await page.getByRole('button', { name: /Au cours et à l’université/ }).click(FIRST_LOAD);
  const reviews = page.getByRole('dialog', { name: /Au cours et à l’université/ });
  const review = reviews.getByRole('listitem').filter({ hasText: 'Awa Diallo' });
  await expect(review).toContainText('Les jours de la semaine sont bien expliqués');
  await review.getByRole('button', { name: 'Marquer pris en compte' }).click();
  await expect(page.getByText('Avis marqué pris en compte.')).toBeVisible();
  await expect(review).toContainText('Pris en compte le');

  await page.goto('/espace/bibliotheque?niveau=A1&module=a1-kurs&as=eleve-testeur');
  await expect(page.getByRole('region', { name: 'Votre avis de testeur sur ce module' })).toContainText('Pris en compte par l’équipe', FIRST_LOAD);
});

test('comptes sans « Tests », mention et case des invitations d’un testeur', async ({ page }) => {
  await page.goto('/espace?as=professeur&reset=1');
  await expect(navigation(page).getByRole('link', { name: /^Mes élèves/ })).toBeVisible(FIRST_LOAD);
  await expect(navigation(page).getByRole('link', { name: /^Tests/ })).toHaveCount(0);

  // Administration non testeuse : « Tests » (synthèse), pas de case « Compte de test ».
  await page.goto('/espace/invitations?as=admin');
  await expect(navigation(page).getByRole('link', { name: /^Tests/ })).toBeVisible(FIRST_LOAD);
  await page.getByRole('button', { name: 'Inviter un utilisateur' }).click();
  await expect(page.getByRole('dialog', { name: 'Inviter un utilisateur' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /Compte de test/ })).toHaveCount(0);

  // Administration testeuse : case cochée par défaut ; l'invitation porte la marque « Compte de test ».
  await page.goto('/espace/invitations?as=admin-testeur');
  await page.getByRole('button', { name: 'Inviter un utilisateur' }).click(FIRST_LOAD);
  const dialog = page.getByRole('dialog', { name: 'Inviter un utilisateur' });
  await expect(dialog.getByRole('checkbox', { name: /Compte de test/ })).toBeChecked();
  await dialog.getByLabel('Nom complet').fill('Bastien Roy');
  await dialog.getByLabel('Adresse e-mail').fill('bastien.roy@exemple.fr');
  await dialog.getByRole('radio', { name: 'Non, 15 ans ou plus' }).check();
  await dialog.getByRole('button', { name: 'Envoyer l’invitation' }).click();
  await expect(page.getByRole('row', { name: /Bastien Roy/ }).getByText('Compte de test')).toBeVisible();
  await expect(page.getByRole('row', { name: /Lina Martin/ }).getByText('Compte de test')).toBeVisible();

  // Élève testeur : l'invitation d'un suiveur est signalée comme invitation de testeur.
  await page.goto('/espace/profil?onglet=suiveurs&as=eleve-testeur');
  await page.getByRole('button', { name: /^Inviter/ }).first().click(FIRST_LOAD);
  await expect(page.getByRole('dialog', { name: 'Inviter un suiveur' }).getByText('Invitation de testeur : ce compte sera un compte de test, testeur lui aussi.')).toBeVisible();
});

test('390 px : les colonnes deviennent des onglets, sans débordement', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace/tests?as=eleve-testeur&reset=1');
  const tabs = page.getByRole('tablist', { name: 'Colonnes du tableau' });
  await expect(tabs).toBeVisible(FIRST_LOAD);
  await expect(tabs.getByRole('tab')).toHaveCount(4);
  await expect(column(page, 'À tester')).toBeVisible();
  await expect(column(page, 'Ça marche')).toBeHidden();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  await tabs.getByRole('tab', { name: /^Ça marche/ }).click();
  await expect(column(page, 'Ça marche')).toBeVisible();
  await expect(column(page, 'À tester')).toBeHidden();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  const card = column(page, 'Ça marche').getByRole('listitem').first();
  await card.locator('.ts-card-open').click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Votre verdict' })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

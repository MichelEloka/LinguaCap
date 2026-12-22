import { expect as baseExpect, test, type Page } from '@playwright/test';

// Signalements (EVO-048, lot F7) sur le simulateur (`npm run dev:mock`, port 5191) : choix d'un élément d'activité au
// drapeau, formulaire et remerciement, « Mes signalements », file de l'administration (prise en charge, réponse,
// résolution, « Voir dans l'activité »), avis au signaleur, signalement d'un message et masquage par la modération,
// débit par élément, signalement d'un écran depuis le menu du compte et affichage à 390 px. L'état du simulateur est
// gardé dans l'onglet : changer de rôle avec `?as=` sans `reset` montre à l'autre compte ce que le premier vient de faire.
// LINGUACAP_MOCK_URL : un autre simulateur déjà lancé (port 5191 occupé par une autre exécution).
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });

const A1 = 'b1000000-0000-4000-8000-0000000000a1';

const bell = (page: Page) => page.getByRole('button', { name: /^Notifications/ });
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const reportForm = (page: Page) => page.getByRole('dialog', { name: 'Signaler un problème' });

async function reportJonasQuestion(page: Page, text: string) {
  await page.getByRole('button', { name: 'Signaler', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Signaler un problème' })).toBeVisible();
  await page.getByRole('button', { name: /^Signaler cette question : « Ich … Jonas/ }).click();
  const form = reportForm(page);
  await expect(form.getByRole('blockquote')).toContainText('Jonas');
  await form.getByLabel('Décrivez le problème').fill(text);
  await form.getByRole('button', { name: 'Envoyer' }).click();
}

test('activité : drapeau sur une question, formulaire, remerciement, « Mes signalements »', async ({ page }) => {
  await page.goto(`/espace/bibliotheque/${A1}/a1-hallo-grammatik?as=eleve-suivi&reset=1`);
  // « Signaler » se tient à côté de « Poser une question » ; les deux modes s'excluent.
  await expect(page.getByRole('button', { name: 'Poser une question' })).toBeVisible();
  await page.getByRole('button', { name: 'Signaler', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Poser une question sur/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Signaler cette question/ }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Terminer' }).click();
  await expect(page.getByRole('button', { name: /^Signaler cette question/ })).toHaveCount(0);

  const text = 'La correction accepte « heißt » avec « ich », alors que la leçon donne « ich heiße ».';
  await page.getByRole('button', { name: 'Signaler', exact: true }).click();
  await page.getByRole('button', { name: /^Signaler cette question : « Ich … Jonas/ }).click();
  const form = reportForm(page);
  await expect(form.getByRole('blockquote')).toContainText('Jonas');
  await expect(form.getByRole('button', { name: 'Erreur dans le contenu' })).toHaveAttribute('aria-pressed', 'true');
  await expect(form.getByText('Informations jointes : navigateur, taille d’écran, version de l’application')).toBeVisible();
  await expect(form.getByRole('button', { name: 'Envoyer' })).toBeDisabled();
  await form.getByLabel('Décrivez le problème').fill(text);
  await form.getByRole('button', { name: 'Envoyer' }).click();
  const thanks = page.getByRole('dialog', { name: 'Signalement envoyé' });
  await expect(thanks.getByText('Merci, l’équipe va regarder.')).toBeVisible();
  await thanks.getByRole('button', { name: 'Fermer' }).filter({ hasText: 'Fermer' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Signaler un problème' })).toBeHidden();

  // Toute l'activité, depuis la barre du bas.
  await page.getByRole('button', { name: 'Signaler', exact: true }).click();
  await page.getByRole('button', { name: 'Toute l’activité' }).click();
  await expect(reportForm(page).getByText('Toute l’activité')).toBeVisible();
  await reportForm(page).getByRole('button', { name: 'Bogue' }).click();
  await reportForm(page).getByLabel('Décrivez le problème').fill('Le bouton « Vérifier » ne réagit pas au premier appui.');
  await reportForm(page).getByRole('button', { name: 'Envoyer' }).click();
  await page.getByRole('dialog', { name: 'Signalement envoyé' }).getByRole('link', { name: 'Mes signalements' }).click();

  await expect(page).toHaveURL(/\/espace\/signalements/);
  await expect(page.getByRole('heading', { level: 1, name: 'Mes signalements' })).toBeVisible();
  const card = page.getByRole('article').filter({ hasText: text });
  await expect(card).toContainText('Grammaire : heißen, kommen, sein');
  await expect(card).toContainText('Envoyé');
  await card.getByRole('button', { name: 'Historique' }).click();
  await expect(page.getByRole('dialog').getByText('Signalement envoyé')).toBeVisible();
});

test('débit : trois signalements ouverts au plus sur un même élément', async ({ page }) => {
  await page.goto(`/espace/bibliotheque/${A1}/a1-hallo-grammatik?as=eleve-suivi&reset=1`);
  for (let round = 1; round <= 3; round += 1) {
    await reportJonasQuestion(page, `Signalement n° ${round} sur cette question.`);
    await page.getByRole('dialog', { name: 'Signalement envoyé' }).getByRole('button', { name: 'Fermer' }).filter({ hasText: 'Fermer' }).click();
  }
  await reportJonasQuestion(page, 'Quatrième signalement sur cette question.');
  await expect(reportForm(page).getByRole('alert')).toContainText('déjà 3 signalements en cours sur cet élément');
});

test('administration : file, « Voir dans l’activité », prise en charge, réponse, résolution ; avis au signaleur', async ({ page }) => {
  await page.goto('/espace/signalements?as=admin&reset=1');
  await expect(page.getByRole('heading', { level: 1, name: 'Signalements' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Nouveaux (2)' })).toBeChecked();
  await page.getByRole('button', { name: /^Dialogue : « Wie war dein Urlaub \? », Erreur dans le contenu, signalé par Léa Durand/ }).click();
  const detail = page.getByRole('region', { name: 'Dialogue : « Wie war dein Urlaub ? »' });
  await expect(detail.getByText('Navigateur')).toBeVisible();
  await expect(detail).toContainText('Chrome 131 · Android');
  await expect(detail).toContainText('Léa Durand');

  await detail.getByRole('button', { name: 'Voir dans l’activité' }).click();
  await expect(page.getByRole('note').filter({ hasText: 'Signalé ici · Erreur dans le contenu' })).toBeVisible();
  await page.getByRole('dialog', { name: 'Dialogue : « Wie war dein Urlaub ? »' }).getByRole('button', { name: 'Fermer' }).click();

  await detail.getByRole('button', { name: 'Prendre en charge' }).click();
  await expect(detail.getByText('Pris en charge par vous')).toBeVisible();
  await expect(page.getByRole('radio', { name: 'En cours (2)' })).toBeVisible();

  await detail.getByRole('button', { name: 'Répondre' }).click();
  const reply = page.getByRole('dialog', { name: 'Répondre au signaleur' });
  const answer = 'Merci Léa : nous ajoutons une phrase sur les verbes de déplacement, conjugués avec « sein ».';
  await reply.getByLabel('Votre réponse').fill(answer);
  await reply.getByRole('button', { name: 'Envoyer' }).click();
  await expect(reply).toBeHidden();
  await expect(detail.getByText(answer)).toBeVisible();

  await detail.getByRole('button', { name: 'Résoudre' }).click();
  const resolve = page.getByRole('dialog', { name: 'Résoudre le signalement' });
  await expect(resolve.getByRole('button', { name: 'Corrigé' })).toHaveAttribute('aria-pressed', 'true');
  await resolve.getByRole('button', { name: 'Résoudre' }).click();
  await expect(resolve).toBeHidden();
  await expect(detail.getByText('Résolu · Corrigé').first()).toBeVisible();
  await expect(detail.getByRole('button', { name: 'Rouvrir' })).toBeVisible();

  // Le signaleur (Léa n’a pas fini son accueil : la cloche est ouverte depuis ses messages) : deux avis, la réponse signée « L’équipe LinguaKlar », l’état « Traité ».
  await page.goto('/espace/messages?as=eleve-suivi');
  await bell(page).click();
  const panel = page.getByRole('dialog', { name: 'Notifications' });
  await expect(panel.getByText(/^L’équipe LinguaKlar a répondu à votre signalement n° \d+$/)).toBeVisible();
  await expect(panel.getByText(/^Votre signalement n° \d+ est traité$/)).toBeVisible();
  await page.goto('/espace/signalements?as=eleve-suivi');
  const card = page.getByRole('article', { name: /Dialogue : « Wie war dein Urlaub \? »/ });
  await expect(card).toContainText('L’équipe LinguaKlar');
  await expect(card).toContainText(answer);
  await expect(card).toContainText('Traité');
  await expect(card).toContainText('Nouveau');
});

test('message : « Signaler ce message », masquage par l’administration, fil de l’élève et du professeur', async ({ page }) => {
  const tip = 'Oui : souris légèrement et souffle comme un chat qui feule';
  await page.goto('/espace/messages?as=eleve-suivi&reset=1');
  const thread = page.getByRole('region', { name: 'Conversation avec Marie Weber' });
  await expect(thread.getByText(tip)).toBeVisible();
  const bubble = thread.getByRole('article').filter({ hasText: tip });
  await bubble.hover();
  await bubble.getByRole('button', { name: 'Actions sur le message de Marie Weber' }).click();
  await page.getByRole('menuitem', { name: 'Signaler ce message' }).click();
  const form = reportForm(page);
  await expect(form.getByText('Message de Marie Weber')).toBeVisible();
  await expect(form.getByRole('button', { name: 'Contenu inapproprié' })).toHaveAttribute('aria-pressed', 'true');
  await form.getByLabel('Décrivez le problème').fill('Ce message me met mal à l’aise.');
  await form.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.getByRole('dialog', { name: 'Signalement envoyé' })).toBeVisible();

  await page.goto('/espace/signalements?as=admin');
  await page.getByRole('combobox', { name: 'Élément' }).selectOption('message');
  await page.getByRole('button', { name: /^Message d’un fil, Contenu inapproprié, signalé par Léa Durand/ }).click();
  const detail = page.getByRole('region', { name: 'Message d’un fil' });
  await expect(detail.getByRole('blockquote')).toContainText(tip);
  await detail.getByRole('button', { name: 'Plus' }).click();
  await page.getByRole('menuitem', { name: 'Masquer le message' }).click();
  const confirm = page.getByRole('dialog', { name: 'Masquer ce message ?' });
  await confirm.getByRole('button', { name: 'Masquer' }).click();
  await expect(detail.getByText(/Message masqué : hors administration, le fil affiche/)).toBeVisible();
  // Le masquage résout le signalement (« Message masqué ») et prévient Léa.
  await expect(detail.getByText('Résolu · Message masqué').first()).toBeVisible();

  // L'élève et le professeur lisent « Message masqué par la modération » ; l'administration garde le texte.
  await page.goto(`/espace/messages?as=eleve-suivi`);
  await expect(thread.getByText('Message masqué par la modération')).toBeVisible();
  await expect(thread.getByText(tip)).toHaveCount(0);
  await page.goto(`/espace/messages?as=professeur`);
  await page.getByRole('button', { name: /^Léa Durand/ }).click();
  const staffThread = page.getByRole('region', { name: 'Conversation avec Léa Durand' });
  await expect(staffThread.getByText('Message masqué par la modération')).toBeVisible();
  // EVO-145 : l'auteur (le professeur) en est averti, sans le texte du message.
  await page.goto('/espace/notifications?as=professeur');
  await expect(page.getByText('Votre message a été masqué').first()).toBeVisible();
  await expect(page.getByText('La modération l’a retiré de la conversation à la suite d’un signalement', { exact: false }).first()).toBeVisible();
});

test('examen : signalement permis pendant l’épreuve, servi à l’administration et jamais à la permission Catalogue', async ({ page }) => {
  await page.goto('/espace/signalements?as=eleve-suivi&reset=1');
  await expect(page.getByRole('heading', { level: 1, name: 'Mes signalements' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  // Partie d'une épreuve, sans version de parcours (forme du service) ; l'extrait cité est coupé à 300 caractères.
  const created = await page.evaluate(`(async () => {
    const { mockRequest } = await import('/src/integration/mock-api.ts');
    return mockRequest('/reports', 'mock-eleve-suivi', { method: 'POST', body: {
      category: 'content', clientId: crypto.randomUUID(), technical: {}, text: 'La consigne annonce trois questions, la partie en compte quatre.',
      target: { kind: 'activity', context: 'exam', activityId: 'lesen-teil-2', anchor: { kind: 'activity', ref: null, index: null, excerpt: 'Lesen. '.repeat(60) } },
    } });
  })()`) as { number: number; target: { context: string; excerpt: string } };
  expect(created.target.context).toBe('exam');
  expect([...created.target.excerpt].length).toBeLessThanOrEqual(300);
  // L'auteur le retrouve dans « Mes signalements ».
  await page.goto('/espace/signalements?as=eleve-suivi');
  await expect(page.getByRole('article', { name: /^Signalement n° \d+ : Examen de passage$/ })).toBeVisible();

  await page.goto('/espace/signalements?as=admin');
  await expect(page.getByRole('button', { name: /^Examen de passage, Erreur dans le contenu, signalé par Léa Durand/ })).toBeVisible();
  await page.goto('/espace/signalements?as=equipe');
  await expect(page.getByRole('button', { name: /^Dialogue : « Wie war dein Urlaub \? », Erreur dans le contenu, signalé par Léa Durand/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Examen de passage/ })).toHaveCount(0);
});

test.describe('390 px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('écran signalé depuis le menu du compte, « Mes signalements » et file plein écran, sans débordement', async ({ page }) => {
    await page.goto('/espace/signalements?as=eleve-autonome&reset=1');
    const resolved = page.getByRole('article', { name: /\/espace\/planning/ });
    await expect(resolved).toContainText('Nouveau');
    await expect(resolved).toContainText('L’équipe LinguaKlar');
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

    await page.getByRole('button', { name: 'Compte de Hugo Petit' }).click();
    await page.getByRole('menuitem', { name: 'Signaler un problème' }).click();
    const form = reportForm(page);
    await expect(form.getByText('/espace/signalements')).toBeVisible();
    await expect(form.getByRole('button', { name: 'Bogue' })).toHaveAttribute('aria-pressed', 'true');
    await form.getByLabel('Décrivez le problème').fill('Le filtre « Traités » garde l’ancien compte après un envoi.');
    await form.getByRole('button', { name: 'Envoyer' }).click();
    await page.getByRole('dialog', { name: 'Signalement envoyé' }).getByRole('button', { name: 'Fermer' }).filter({ hasText: 'Fermer' }).click();
    await page.goto('/espace/signalements?as=eleve-autonome');
    await expect(page.getByRole('article').filter({ hasText: 'Le filtre « Traités »' })).toContainText('/espace/signalements');

    await page.goto('/espace/signalements?as=admin');
    await expect(page.getByRole('heading', { level: 1, name: 'Signalements' })).toBeVisible();
    await page.getByRole('button', { name: /^Dialogue : « Wie war dein Urlaub \? »/ }).click();
    const detail = page.getByRole('region', { name: 'Dialogue : « Wie war dein Urlaub ? »' });
    await expect(detail.getByRole('button', { name: 'Retour aux signalements' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toBeHidden();
    const actions = detail.getByRole('group', { name: 'Actions sur le signalement' });
    await expect(actions.getByRole('button', { name: 'Prendre en charge' })).toBeInViewport();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    await detail.getByRole('button', { name: 'Retour aux signalements' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Signalements' })).toBeVisible();
  });
});

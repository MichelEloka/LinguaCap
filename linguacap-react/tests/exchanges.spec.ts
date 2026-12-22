import { expect as baseExpect, test, type Locator, type Page } from '@playwright/test';

// Échanges (P2, lot F1) sur le simulateur (`npm run dev:mock`, port 5191) : cloche et centre de notifications, messagerie
// dans les deux sens (non-lu, réponse, « Lu »), affichage à 390 px, lecture seule de l'administration dans le fil du
// professeur, questions sur un élément du cours (question d'exercice, passage) avec la boîte « Questions » du professeur
// et la réponse affichée sous l'élément cité. L'état du simulateur est gardé dans l'onglet : changer de rôle avec `?as=`
// sans `reset` montre à l'autre compte ce que le premier vient de faire.
// LINGUACAP_MOCK_URL : un autre simulateur déjà lancé (port 5191 occupé par une autre exécution).
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });

const LEA = '00000000-0000-4000-8000-000000000102';
const A1 = 'b1000000-0000-4000-8000-0000000000a1';
const A2 = 'b1000000-0000-4000-8000-0000000000a2';

const bell = (page: Page) => page.getByRole('button', { name: /^Notifications/ });
const navBadge = (page: Page, label: string) => page.getByRole('link', { name: new RegExp(`^${label}\\s*\\d+ en attente`) });
/** Message enregistré (pas la bulle « Envoi… » affichée pendant l'envoi) : il porte son heure. */
const delivered = (thread: Locator, text: string) => thread.getByRole('article').filter({ hasText: text }).locator('time');
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('cloche du professeur : compteur, « À traiter » détaillé, activité récente lue, lien vers l’écran concerné', async ({ page }) => {
  await page.goto('/espace?as=professeur&reset=1');
  // Principale de l'École des Tilleuls : ses deux demandes d'adhésion en attente comptent aussi (EVO-146).
  await expect(bell(page)).toHaveAccessibleName('Notifications, 8 nouvelles');
  await expect(bell(page).locator('.ws-bell-count')).toHaveText('8');
  await expect(navBadge(page, 'Messages')).toContainText('1');
  await expect(navBadge(page, 'Questions')).toContainText('1');

  await bell(page).click();
  const panel = page.getByRole('dialog', { name: 'Notifications' });
  const todo = panel.getByRole('list', { name: 'À traiter' });
  await expect(todo.getByRole('link')).toHaveCount(5);
  await expect(todo.getByRole('link', { name: /Contrats à décider/ })).toContainText('1');
  await expect(todo.getByRole('link', { name: /Remises à corriger/ })).toContainText('1 mission · 1 répétition');
  await expect(todo.getByRole('link', { name: /Questions d’élèves/ })).toBeVisible();
  await expect(todo.getByRole('link', { name: /Messages non lus/ })).toBeVisible();
  await expect(todo.getByRole('link', { name: /Demandes d’adhésion/ })).toHaveAttribute('href', '/espace/ecole?onglet=demandes');
  const recent = panel.getByRole('list', { name: 'Activité récente' });
  await expect(recent.getByText('Awa Diallo a modifié son planning')).toBeVisible();
  await expect(recent.getByRole('img', { name: 'Non lu' })).toHaveCount(1);

  await panel.getByRole('button', { name: 'Tout marquer comme lu' }).click();
  await expect(recent.getByRole('img', { name: 'Non lu' })).toHaveCount(0);
  await expect(bell(page)).toHaveAccessibleName('Notifications, 7 nouvelles');

  await todo.getByRole('link', { name: /Messages non lus/ }).click();
  await expect(page).toHaveURL(/\/espace\/messages/);
  await expect(panel).toBeHidden();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('rappels automatiques : séance du jour et cartes du soir dans la cloche de l’élève, masquables', async ({ page }) => {
  await page.goto('/espace?as=eleve-parcours&reset=1');
  await expect(page.getByRole('link', { name: /Commencer la séance|Reprendre la séance/ })).toBeVisible();
  await bell(page).click();
  const panel = page.getByRole('dialog', { name: 'Notifications' });
  const recent = panel.getByRole('list', { name: 'Activité récente' });
  await expect(recent.getByText('Votre séance du jour vous attend')).toBeVisible();
  await recent.getByRole('link', { name: /8 cartes à revoir aujourd’hui/ }).click();
  await expect(page).toHaveURL(/\/espace\/cartes/);

  // Catégorie « Rappels » masquée : les rappels quittent la cloche.
  await page.goto('/espace/profil?onglet=notifications');
  await page.getByRole('list', { name: 'Catégories d’avis' }).getByRole('switch', { name: /Rappels/ }).click();
  await expect(page.getByRole('status').getByText('« Rappels » est masquée.')).toBeVisible();
  await bell(page).click();
  await expect(panel.getByText('Votre séance du jour vous attend')).toHaveCount(0);
});

test('messagerie dans les deux sens : envoi de l’élève, non-lu chez le professeur, réponse et « Lu »', async ({ page }) => {
  await page.goto('/espace/messages?as=eleve-suivi&reset=1');
  const learnerThread = page.getByRole('region', { name: 'Conversation avec Marie Weber' });
  await expect(learnerThread).toBeVisible();
  const question = 'Bonjour, puis-je déplacer la séance de jeudi à vendredi ?';
  await learnerThread.getByRole('textbox', { name: 'Message' }).fill(question);
  await learnerThread.getByRole('button', { name: 'Envoyer' }).click();
  await expect(delivered(learnerThread, question)).toBeVisible();
  await expect(learnerThread.getByText('Lu', { exact: true })).toHaveCount(0);

  // Le professeur : pastille « Messages » (le message d'avant et le nouveau), fil lu à l'ouverture, réponse au clavier.
  await page.goto('/espace?as=professeur');
  await expect(navBadge(page, 'Messages')).toContainText('2');
  await navBadge(page, 'Messages').click();
  const staffThread = page.getByRole('region', { name: 'Conversation avec Léa Durand' });
  await expect(staffThread.getByText(question)).toBeVisible();
  await expect(navBadge(page, 'Messages')).toHaveCount(0);
  const answer = 'Oui, vendredi à 10 h me convient. À vendredi !';
  const field = staffThread.getByRole('textbox', { name: 'Message' });
  await field.fill(answer);
  await field.press('Control+Enter');
  await expect(delivered(staffThread, answer)).toBeVisible();
  await expect(field).toHaveValue('');

  // L'élève : la réponse, « Lu » sous son dernier message, plus de message non lu dans la cloche après lecture.
  await page.goto('/espace/messages?as=eleve-suivi');
  await expect(learnerThread.getByText(answer)).toBeVisible();
  await expect(learnerThread.getByText('Lu', { exact: true })).toBeVisible();
  await bell(page).click();
  await expect(page.getByRole('dialog', { name: 'Notifications' }).getByRole('link', { name: /Messages non lus/ })).toHaveCount(0);
});

test('messagerie à 390 px : liste, fil en plein écran, envoi, retour, sans débordement horizontal', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace/messages?as=eleve-suivi&reset=1');
  const row = page.getByRole('list', { name: 'Conversations' }).getByRole('button', { name: /^Marie Weber/ });
  await expect(row).toBeVisible();
  await expect(page.getByRole('region', { name: /^Conversation avec/ })).toHaveCount(0);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  await row.click();
  await expect(page).toHaveURL(/fil=/);
  const thread = page.getByRole('region', { name: 'Conversation avec Marie Weber' });
  const field = thread.getByRole('textbox', { name: 'Message' });
  await expect(field).toBeInViewport();
  const send = thread.getByRole('button', { name: 'Envoyer' });
  expect((await send.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(40);
  await field.fill('Petit message envoyé depuis mon téléphone.');
  await send.click();
  await expect(delivered(thread, 'Petit message envoyé depuis mon téléphone.')).toBeInViewport();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  await thread.getByRole('button', { name: 'Retour aux conversations' }).click();
  await expect(row).toBeVisible();
  await expect(row).toContainText('Petit message envoyé depuis mon téléphone.');
});

test('administration : fil du professeur en lecture seule, fil de l’équipe ouvert et reçu par l’élève', async ({ page }) => {
  await page.goto(`/espace/eleves/${LEA}?as=admin&reset=1&onglet=messages`);
  const channel = page.getByRole('radiogroup', { name: 'Fil affiché' });
  await expect(channel).toBeVisible();
  await channel.getByRole('radio', { name: 'Professeur' }).click();
  await expect(page.getByText(/L’administration lit ce fil sans y écrire/)).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Message' })).toHaveCount(0);

  await channel.getByRole('radio', { name: 'Équipe' }).click();
  const note = 'Bonjour Léa, l’équipe LinguaKlar reste disponible pour toute question sur votre compte.';
  await page.getByRole('textbox', { name: 'Message' }).fill(note);
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await expect(delivered(page.getByRole('region', { name: /^Conversation avec/ }), note)).toBeVisible();

  await page.goto('/espace/messages?as=eleve-suivi');
  await page.getByRole('list', { name: 'Conversations' }).getByRole('button', { name: /^L’équipe LinguaKlar/ }).click();
  await expect(page.getByRole('region', { name: /^Conversation avec/ }).getByText(note)).toBeVisible();
});

test('question sur une question d’exercice : envoi, boîte « Questions » du professeur, réponse sous l’élément', async ({ page }) => {
  await page.goto(`/espace/bibliotheque/${A1}/a1-hallo-grammatik?as=eleve-suivi&reset=1`);
  await page.getByRole('button', { name: 'Poser une question' }).click();
  await expect(page.getByText('Mode question')).toBeVisible();
  await page.getByRole('button', { name: /^Poser une question sur cette question : « Ich … Jonas/ }).click();
  const ask = page.getByRole('dialog', { name: 'Poser une question' });
  await expect(ask.getByRole('blockquote')).toContainText('Jonas');
  const text = 'Pourquoi « heiße » avec ich ? Je confonds avec « heißt ».';
  await ask.getByLabel('Votre question').fill(text);
  await ask.getByRole('button', { name: 'Envoyer' }).click();
  await expect(ask).toBeHidden();
  // La question envoyée, le mode question se referme ; elle reste affichée sous l'élément cité.
  await expect(page.getByText('Mode question')).toBeHidden();
  await expect(page.locator('.ex-aq').filter({ hasText: 'Votre question · en attente' })).toBeVisible();

  // Le professeur : boîte « Questions des élèves » de l'accueil, réponse depuis la boîte de réception.
  await page.goto('/espace?as=professeur');
  const box = page.getByRole('region', { name: 'Questions des élèves' });
  await box.getByRole('link', { name: /^Répondre à Léa Durand/ }).click();
  const reply = page.getByRole('dialog', { name: 'Répondre à Léa Durand' });
  await expect(reply.getByText(text)).toBeVisible();
  const answer = 'Le verbe change selon la personne : ich heiße, du heißt, er heißt.';
  await reply.getByLabel('Votre réponse').fill(answer);
  await reply.getByRole('button', { name: 'Envoyer' }).click();
  await expect(reply).toBeHidden();
  await page.getByRole('radio', { name: /Répondues/ }).click();
  await expect(page.getByRole('article', { name: 'Question de Léa Durand sur « Grammaire : heißen, kommen, sein »' })).toContainText(answer);

  // L'élève : la réponse s'affiche, dépliée et marquée « Nouveau », sous la question citée ; elle la marque résolue.
  await page.goto(`/espace/bibliotheque/${A1}/a1-hallo-grammatik?as=eleve-suivi`);
  const answered = page.locator('.ex-aq').filter({ hasText: 'Réponse de Marie Weber' });
  await expect(answered).toBeVisible();
  await expect(answered.getByText(answer)).toBeVisible();
  await expect(answered.locator('xpath=ancestor::*[contains(@class, "ex-slot")][1]/preceding-sibling::*[1]')).toContainText('Jonas');
  await answered.getByRole('button', { name: 'Résolu' }).click();
  await expect(page.locator('.ex-aq').filter({ hasText: 'Question résolue' })).toBeVisible();
});

test('question sur un passage du cours : réponse sous le bloc cité, nouvelle question, repérage par le professeur', async ({ page }) => {
  await page.goto(`/espace/bibliotheque/${A2}/a2-reisen-dialog?as=eleve-suivi&reset=1`);
  const answered = page.locator('.ex-aq').filter({ hasText: 'Réponse de Marie Weber' });
  await expect(answered).toBeVisible();
  await expect(answered.locator('xpath=ancestor::*[contains(@class, "ex-slot")][1]/preceding-sibling::*[1]')).toContainText('se conjuguent avec haben');

  await page.getByRole('button', { name: 'Poser une question' }).click();
  await page.getByRole('button', { name: /^Poser une question sur ce passage/ }).first().click();
  const ask = page.getByRole('dialog', { name: 'Poser une question' });
  const text = 'Pourquoi Julia dit-elle « bin » et pas « habe » ?';
  await ask.getByLabel('Votre question').fill(text);
  await ask.getByRole('button', { name: 'Envoyer' }).click();
  await expect(ask).toBeHidden();
  await expect(page.locator('.ex-aq').filter({ hasText: 'Votre question · en attente' })).toBeVisible();

  await page.goto('/espace/questions?as=professeur');
  const card = page.getByRole('article', { name: /^Question de Léa Durand sur « Dialogue/ });
  await expect(card).toContainText(text);
  await card.getByRole('button', { name: 'Voir dans l’activité' }).click();
  await expect(page.getByRole('note').filter({ hasText: 'Question de Léa ici' })).toBeVisible();
});

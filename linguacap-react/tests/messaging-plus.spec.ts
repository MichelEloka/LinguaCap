import { expect as baseExpect, test, type Locator, type Page } from '@playwright/test';

// Messagerie complétée (EVO-129) sur le simulateur : « … est en train d'écrire » (signal temps réel simulé), émojis
// insérés au curseur, réactions par émoji (compteur, qui a réagi), réponse à un message précis (citation, retour au
// message cité), suppression de son message (« Message supprimé », citation comprise), à 1280 px et à 390 px.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });

const LEA = '00000000-0000-4000-8000-000000000102';
const WEBER = '00000000-0000-4000-8000-000000000201';
const tip = 'Oui : souris légèrement et souffle comme un chat qui feule';
const first = 'Bonjour Léa, bravo pour ta régularité cette semaine';
const later = 'J’ai réessayé ce matin, c’est beaucoup mieux.';

type LiveWindow = typeof window & { linguacapRealtime?: { emit(signal: unknown): void; status(): string } };

const learnerThread = (page: Page) => page.getByRole('region', { name: 'Conversation avec Marie Weber' });
const bubble = (thread: Locator, text: string) => thread.getByRole('article').filter({ hasText: text }).first();
/** Réactions enregistrées (plus de réaction en cours d'envoi dans ce fil). */
const saved = (thread: Locator) => expect(thread.locator('.ex-reactions[aria-busy="true"]')).toHaveCount(0);
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function actions(page: Page, thread: Locator, text: string, author: string) {
  const item = bubble(thread, text);
  await item.hover();
  await item.getByRole('button', { name: `Actions sur le message de ${author}` }).click();
  return page.getByRole('menu', { name: 'Actions sur le message' });
}

test('émojis : choix par catégorie, insertion au curseur, envoi', async ({ page }) => {
  await page.goto('/espace/messages?as=eleve-suivi&reset=1');
  const thread = learnerThread(page);
  const field = thread.getByRole('textbox', { name: 'Message' });
  await field.fill('Merci beaucoup');
  await field.evaluate((element: HTMLTextAreaElement) => element.setSelectionRange(5, 5));
  await thread.getByRole('button', { name: 'Émojis' }).click();
  const picker = page.getByRole('dialog', { name: 'Choisir un émoji' });
  await expect(picker).toBeVisible();
  await picker.getByRole('button', { name: 'Cœurs et symboles' }).click();
  await picker.getByRole('button', { name: '🎉', exact: true }).first().click();
  await expect(field).toHaveValue('Merci🎉 beaucoup');
  // Le panneau reste ouvert pour enchaîner ; Échap le ferme et rend le focus au bouton.
  await picker.getByRole('button', { name: '👍', exact: true }).first().focus();
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();
  await expect(thread.getByRole('button', { name: 'Émojis' })).toBeFocused();
  await thread.getByRole('button', { name: 'Envoyer' }).click();
  await expect(bubble(thread, 'Merci🎉 beaucoup').locator('time')).toBeVisible();
});

test('réactions : réagir, changer, retirer ; le professeur voit qui a réagi', async ({ page }) => {
  await page.goto('/espace/messages?as=eleve-suivi&reset=1');
  const thread = learnerThread(page);
  const menu = await actions(page, thread, tip, 'Marie Weber');
  await menu.getByRole('menuitemcheckbox', { name: 'Réagir ❤️' }).click();
  const reaction = bubble(thread, tip).getByRole('button', { name: /^❤️ 1 : Vous$/ });
  await expect(reaction).toHaveAttribute('aria-pressed', 'true');
  // Une autre réaction remplace la sienne (une par personne).
  await (await actions(page, thread, tip, 'Marie Weber')).getByRole('menuitemcheckbox', { name: 'Réagir 👍' }).click();
  await expect(bubble(thread, tip).getByRole('button', { name: /^👍 1 : Vous$/ })).toBeVisible();
  await expect(bubble(thread, tip).getByRole('button', { name: /^❤️/ })).toHaveCount(0);
  await saved(thread);

  await page.goto('/espace/messages?as=professeur');
  const staff = page.getByRole('region', { name: 'Conversation avec Léa Durand' });
  const seen = bubble(staff, tip).getByRole('button', { name: /^👍 1 : Léa Durand$/ });
  await expect(seen).toHaveAttribute('aria-pressed', 'false');
  await expect(seen).toHaveAttribute('title', 'Léa Durand');
  await seen.click();
  await expect(bubble(staff, tip).getByRole('button', { name: /^👍 2 : Vous et Léa Durand$/ })).toHaveAttribute('aria-pressed', 'true');
  await saved(staff);

  // Retour de l'élève : clic sur sa réaction pour la retirer.
  await page.goto('/espace/messages?as=eleve-suivi');
  await bubble(thread, tip).getByRole('button', { name: /^👍 2 : Vous et Marie Weber$/ }).click();
  await expect(bubble(thread, tip).getByRole('button', { name: /^👍 1 : Marie Weber$/ })).toHaveAttribute('aria-pressed', 'false');
});

test('réponse à un message : citation, retour au message cité, suppression de l’original', async ({ page }) => {
  await page.goto('/espace/messages?as=eleve-suivi&reset=1');
  const thread = learnerThread(page);
  await (await actions(page, thread, first, 'Marie Weber')).getByRole('menuitem', { name: 'Répondre' }).click();
  const composer = thread.getByRole('form', { name: 'Écrire à Marie Weber' });
  await expect(composer.getByText('Réponse à Marie Weber')).toBeVisible();
  const field = thread.getByRole('textbox', { name: 'Message' });
  await expect(field).toBeFocused();
  await field.fill('Merci, je refais l’exercice ce soir.');
  await thread.getByRole('button', { name: 'Envoyer' }).click();
  const answer = bubble(thread, 'Merci, je refais l’exercice ce soir.');
  await expect(answer.locator('time')).toBeVisible();
  await expect(composer.getByText('Réponse à Marie Weber')).toHaveCount(0);
  const quote = answer.getByRole('button', { name: /^Réponse à Marie Weber : Bonjour Léa, bravo/ });
  await expect(quote).toBeVisible();
  await quote.click();
  await expect(bubble(thread, first)).toHaveClass(/is-flash/);

  // Réponse à son propre message, puis suppression de l'original : la citation devient « Message supprimé ».
  await (await actions(page, thread, later, 'Léa Durand')).getByRole('menuitem', { name: 'Répondre' }).click();
  await expect(composer.getByText('Réponse à vous-même')).toBeVisible();
  await field.fill('Et la phrase 3 aussi.');
  await field.press('Control+Enter');
  await expect(bubble(thread, 'Et la phrase 3 aussi.').locator('time')).toBeVisible();
  await (await actions(page, thread, later, 'Léa Durand')).getByRole('menuitem', { name: 'Supprimer le message' }).click();
  const confirm = page.getByRole('dialog', { name: 'Supprimer ce message ?' });
  await confirm.getByRole('button', { name: 'Supprimer' }).click();
  await expect(thread.getByRole('article').filter({ hasText: later })).toHaveCount(0);
  await expect(bubble(thread, 'Et la phrase 3 aussi.').getByText('Message supprimé')).toBeVisible();
  await expect(thread.getByRole('article').filter({ has: page.locator('.ex-deleted') })).toHaveCount(1);

  // Le professeur lit « Message supprimé » à la place de l'original.
  await page.goto('/espace/messages?as=professeur');
  const staff = page.getByRole('region', { name: 'Conversation avec Léa Durand' });
  await expect(staff.getByText(later)).toHaveCount(0);
  await expect(bubble(staff, 'Et la phrase 3 aussi.').getByText('Message supprimé')).toBeVisible();
});

test('« en train d’écrire » : apparaît au signal, s’efface sans nouvelle frappe ou à l’arrivée du message', async ({ page }) => {
  await page.goto('/espace/messages?as=eleve-suivi&reset=1');
  const thread = learnerThread(page);
  await expect(thread.getByText(tip)).toBeVisible();
  await page.waitForFunction(() => (window as LiveWindow).linguacapRealtime?.status() === 'live');
  const typing = (conversation: string, user: string) => page.evaluate(([c, u]) => (window as LiveWindow).linguacapRealtime?.emit({ kind: 'typing', conversation: c, user: u }), [conversation, user]);
  await typing(`${LEA}/teacher`, WEBER);
  const status = thread.getByRole('status').filter({ hasText: 'Marie est en train d’écrire…' });
  await expect(status).toBeVisible();
  // Signal d'une autre conversation ou mal formé : ignoré.
  await typing(`${LEA}/team`, WEBER);
  await typing('pas-un-fil', WEBER);
  await expect(thread.getByText(/est en train d’écrire/)).toHaveCount(1);
  await expect(status).toBeHidden({ timeout: 12_000 });
  // La saisie de l'élève ne montre rien chez lui.
  await thread.getByRole('textbox', { name: 'Message' }).fill('Je tape…');
  await expect(thread.getByText(/est en train d’écrire/)).toHaveCount(0);
});

test('à 390 px : menu d’un message en bas de l’écran, réactions et émojis sans débordement', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace/messages?as=eleve-suivi&reset=1');
  await page.getByRole('list', { name: 'Conversations' }).getByRole('button', { name: /^Marie Weber/ }).click();
  const thread = learnerThread(page);
  await expect(thread.getByText(tip)).toBeVisible();
  const item = bubble(thread, tip);
  await item.getByRole('button', { name: 'Actions sur le message de Marie Weber' }).click();
  const menu = page.getByRole('menu', { name: 'Actions sur le message' });
  await expect(menu).toBeInViewport({ ratio: 1 });
  await menu.getByRole('menuitem', { name: 'Autre émoji' }).click();
  const picker = page.getByRole('dialog', { name: 'Réagir avec un émoji' });
  await expect(picker).toBeInViewport({ ratio: 1 });
  await picker.getByRole('button', { name: '🙌', exact: true }).first().click();
  await expect(item.getByRole('button', { name: /^🙌 1 : Vous$/ })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await thread.getByRole('button', { name: 'Émojis' }).click();
  await expect(page.getByRole('dialog', { name: 'Choisir un émoji' })).toBeInViewport({ ratio: 1 });
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

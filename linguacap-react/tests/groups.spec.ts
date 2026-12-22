import { expect as baseExpect, test, type Locator, type Page } from '@playwright/test';

// Groupes de discussion (EVO-129) sur le simulateur : groupe d'exemple de Marie Weber (Léa, Nora), création avec des
// personnes à qui l'on peut déjà écrire, messages, non-lus dans la cloche, rôles, retrait et départ (« … a quitté le
// groupe »), « en train d'écrire », signalement et masquage d'un message de groupe, affichage à 390 px.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });

const GROUP = '00000000-0000-4000-8000-0000000a0001';
const WEBER = '00000000-0000-4000-8000-000000000201';
type LiveWindow = typeof window & { linguacapRealtime?: { emit(signal: unknown): void; status(): string } };

const groupsList = (page: Page) => page.getByRole('list', { name: 'Groupes' });
const groupRegion = (page: Page, name: string) => page.getByRole('region', { name: `Groupe ${name}` });
const bubble = (region: Locator, text: string) => region.getByRole('article').filter({ hasText: text }).first();
const bell = (page: Page) => page.getByRole('button', { name: /^Notifications/ });
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('groupe d’exemple : événements, messages, réponse et « Lu par »', async ({ page }) => {
  await page.goto(`/espace/messages?as=professeur&reset=1&groupe=${GROUP}`);
  const group = groupRegion(page, 'Groupe du jeudi');
  await expect(group.getByText('Vous avez créé le groupe « Groupe du jeudi »')).toBeVisible();
  await expect(group.getByText('Est-ce qu’on révise le parfait jeudi ?')).toBeVisible();
  await expect(group.getByRole('heading', { name: 'Groupe du jeudi' })).toBeVisible();
  await expect(group.getByText('3 membres · Groupe')).toBeVisible();
  const field = group.getByRole('textbox', { name: 'Message' });
  await field.fill('Rendez-vous jeudi à 17 h.');
  await group.getByRole('button', { name: 'Envoyer' }).click();
  await expect(bubble(group, 'Rendez-vous jeudi à 17 h.').locator('time')).toBeVisible();

  // Nora : non-lu dans la cloche et dans la liste, puis réponse au message de Marie Weber. EVO-145 : les groupes sont dans
  // l'onglet « Groupes », qui compte ses non-lus.
  await page.goto('/espace/messages?as=eleve-parcours');
  const groupsTab = page.getByRole('tablist', { name: 'Conversations' }).getByRole('tab', { name: /Groupes/ });
  await expect(groupsTab).toHaveText(/Groupes\s*1/);
  await groupsTab.click();
  await expect(page).toHaveURL(/onglet=groupes/);
  const row =groupsList(page).getByRole('button', { name: /^Groupe Groupe du jeudi, 1 message non lu/ });
  await expect(row).toBeVisible();
  await row.click();
  const learnerGroup = groupRegion(page, 'Groupe du jeudi');
  const item = bubble(learnerGroup, 'Rendez-vous jeudi à 17 h.');
  await item.hover();
  await item.getByRole('button', { name: 'Actions sur le message de Marie Weber' }).click();
  await page.getByRole('menuitem', { name: 'Répondre' }).click();
  await learnerGroup.getByRole('textbox', { name: 'Message' }).fill('Parfait, j’y serai !');
  await learnerGroup.getByRole('button', { name: 'Envoyer' }).click();
  const reply = bubble(learnerGroup, 'Parfait, j’y serai !');
  await expect(reply.locator('time')).toBeVisible();
  await expect(reply.getByRole('button', { name: /^Réponse à Marie Weber : Rendez-vous jeudi/ })).toBeVisible();
  await expect(groupsList(page).getByRole('button', { name: /^Groupe Groupe du jeudi$/ })).toBeVisible();

  // Marie Weber : la réponse et « Lu par 1 » sous son dernier message lu par Nora.
  await page.goto(`/espace/messages?as=professeur&groupe=${GROUP}`);
  await expect(bubble(group, 'Parfait, j’y serai !')).toContainText('Nora Lefèvre');
});

test('création : seulement des contacts, puis non-lus dans la cloche de l’élève', async ({ page }) => {
  await page.goto('/espace/messages?as=professeur&reset=1&onglet=groupes');
  await page.getByRole('button', { name: 'Nouveau groupe' }).click();
  const drawer = page.getByRole('dialog', { name: 'Nouveau groupe' });
  await drawer.getByLabel('Nom du groupe').fill('Révisions du parfait');
  await expect(drawer.getByRole('checkbox', { name: /Léa Durand/ })).toBeVisible();
  await drawer.getByRole('checkbox', { name: /Léa Durand/ }).check();
  await drawer.getByLabel('Rechercher une personne').fill('nora');
  await drawer.getByRole('checkbox', { name: /Nora Lefèvre/ }).check();
  await expect(drawer.getByText('2 personnes choisies')).toBeVisible();
  await drawer.getByRole('button', { name: 'Créer le groupe' }).click();
  const group = groupRegion(page, 'Révisions du parfait');
  await expect(group.getByText('Vous avez créé le groupe « Révisions du parfait »')).toBeVisible();
  await group.getByRole('textbox', { name: 'Message' }).fill('Premier exercice : conjuguez « gehen » au parfait.');
  await group.getByRole('button', { name: 'Envoyer' }).click();
  await expect(bubble(group, 'Premier exercice').locator('time')).toBeVisible();

  await page.goto('/espace?as=eleve-suivi');
  await bell(page).click();
  const todo = page.getByRole('dialog', { name: 'Notifications' }).getByRole('list', { name: 'À traiter' });
  await expect(todo.getByRole('link', { name: /Messages non lus/ })).toBeVisible();
  // EVO-145 : avis d'ajout au groupe, jamais au créateur.
  await page.goto('/espace/notifications?as=eleve-suivi');
  await expect(page.getByText('Ajout au groupe « Révisions du parfait »').first()).toBeVisible();
  await expect(page.getByText('Marie Weber a ajouté votre compte au groupe : ouvrez-le pour lire et écrire.').first()).toBeVisible();
  await page.goto('/espace/messages?as=eleve-suivi&onglet=groupes');
  await groupsList(page).getByRole('button', { name: /^Groupe Révisions du parfait, 1 message non lu/ }).click();
  await expect(groupRegion(page, 'Révisions du parfait').getByText('Marie Weber a ajouté Léa Durand').or(
    groupRegion(page, 'Révisions du parfait').getByText('Marie Weber a créé le groupe « Révisions du parfait »'))).toBeVisible();

  // Léa (hors de l'école) ne peut ajouter que son professeur : ses contacts ne montrent personne d'autre.
  await page.getByRole('button', { name: 'Nouveau groupe' }).click();
  const learnerDrawer = page.getByRole('dialog', { name: 'Nouveau groupe' });
  await expect(learnerDrawer.getByRole('checkbox')).toHaveCount(1);
  await expect(learnerDrawer.getByRole('checkbox', { name: /Marie Weber/ })).toBeVisible();
});

test('membres : administrateur nommé, retrait, départ « … a quitté le groupe »', async ({ page }) => {
  await page.goto(`/espace/messages?as=professeur&reset=1&groupe=${GROUP}`);
  const group = groupRegion(page, 'Groupe du jeudi');
  await group.getByRole('button', { name: 'Infos du groupe' }).click();
  const info = page.getByRole('dialog', { name: 'Infos du groupe' });
  const members = info.getByRole('list', { name: 'Membres du groupe' });
  await expect(members.getByRole('listitem')).toHaveCount(3);
  await members.getByRole('listitem').filter({ hasText: 'Nora Lefèvre' }).getByRole('button', { name: 'Nommer administrateur' }).click();
  await expect(members.getByRole('listitem').filter({ hasText: 'Nora Lefèvre' })).toContainText('Administrateur du groupe');
  await members.getByRole('button', { name: 'Retirer Léa Durand du groupe' }).click();
  await page.getByRole('dialog', { name: 'Retirer Léa Durand ?' }).getByRole('button', { name: 'Retirer du groupe' }).click();
  await expect(members.getByRole('listitem')).toHaveCount(2);
  await info.getByRole('button', { name: 'Fermer' }).click();
  await expect(group.getByText('Vous avez retiré Léa Durand')).toBeVisible();
  await expect(group.getByText('Nora Lefèvre est désormais administrateur du groupe')).toBeVisible();

  // Léa ne voit plus le groupe (avis de retrait, EVO-145) ; Nora le quitte.
  await page.goto('/espace/messages?as=eleve-suivi&onglet=groupes');
  await expect(page.getByText('Pas encore de groupe')).toBeVisible();
  await expect(groupsList(page)).toHaveCount(0);
  await page.goto('/espace/notifications?as=eleve-suivi');
  await expect(page.getByText('Retrait du groupe « Groupe du jeudi »').first()).toBeVisible();
  await page.goto(`/espace/messages?as=eleve-parcours&groupe=${GROUP}`);
  await groupRegion(page, 'Groupe du jeudi').getByRole('button', { name: 'Infos du groupe' }).click();
  await page.getByRole('dialog', { name: 'Infos du groupe' }).getByRole('button', { name: 'Quitter le groupe' }).click();
  await page.getByRole('dialog', { name: 'Quitter le groupe ?' }).getByRole('button', { name: 'Quitter' }).click();
  await expect(groupRegion(page, 'Groupe du jeudi')).toHaveCount(0);
  await page.goto(`/espace/messages?as=professeur&groupe=${GROUP}`);
  await expect(group.getByText('Nora Lefèvre a quitté le groupe')).toBeVisible();
});

test('en train d’écrire dans un groupe, signalement et masquage d’un message', async ({ page }) => {
  await page.goto(`/espace/messages?as=eleve-suivi&reset=1&groupe=${GROUP}`);
  const group = groupRegion(page, 'Groupe du jeudi');
  await expect(group.getByText('Bonjour à toutes les deux !')).toBeVisible();
  await page.waitForFunction(() => (window as LiveWindow).linguacapRealtime?.status() === 'live');
  await page.evaluate(([conversation, user]) => (window as LiveWindow).linguacapRealtime?.emit({ kind: 'typing', conversation, user }),
    [`group:${GROUP}`, WEBER]);
  await expect(group.getByRole('status').filter({ hasText: 'Marie est en train d’écrire…' })).toBeVisible();

  const item = bubble(group, 'Bonjour à toutes les deux !');
  await item.hover();
  await item.getByRole('button', { name: 'Actions sur le message de Marie Weber' }).click();
  await page.getByRole('menuitem', { name: 'Signaler ce message' }).click();
  const form = page.getByRole('dialog', { name: 'Signaler un problème' });
  await expect(form.getByText('Message de Marie Weber')).toBeVisible();
  await form.getByLabel('Décrivez le problème').fill('Ce message n’a rien à faire ici.');
  await form.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.getByRole('dialog', { name: 'Signalement envoyé' })).toBeVisible();

  await page.goto('/espace/signalements?as=admin');
  await page.getByRole('combobox', { name: 'Élément' }).selectOption('group_message');
  await page.getByRole('button', { name: /^Message d’un groupe, .*signalé par Léa Durand/ }).click();
  const detail = page.getByRole('region', { name: 'Message d’un groupe' });
  await expect(detail.getByRole('blockquote')).toContainText('Bonjour à toutes les deux !');
  await detail.getByRole('button', { name: 'Plus' }).click();
  await page.getByRole('menuitem', { name: 'Masquer le message' }).click();
  await page.getByRole('dialog', { name: 'Masquer ce message ?' }).getByRole('button', { name: 'Masquer' }).click();
  await expect(detail.getByText('Résolu · Message masqué').first()).toBeVisible();

  await page.goto(`/espace/messages?as=eleve-parcours&groupe=${GROUP}`);
  await expect(group.getByText('Message masqué par la modération')).toBeVisible();
  await expect(group.getByText('Bonjour à toutes les deux !')).toHaveCount(0);
});

test('groupe à 390 px : liste, conversation plein écran, infos, sans débordement', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace/messages?as=eleve-parcours&reset=1&onglet=groupes');
  await groupsList(page).getByRole('button', { name: /^Groupe Groupe du jeudi/ }).click();
  const group = groupRegion(page, 'Groupe du jeudi');
  await expect(group.getByRole('textbox', { name: 'Message' })).toBeInViewport();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await group.getByRole('button', { name: 'Infos du groupe' }).click();
  const info = page.getByRole('dialog', { name: 'Infos du groupe' });
  await expect(info.getByRole('list', { name: 'Membres du groupe' })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await info.getByRole('button', { name: 'Fermer' }).click();
  await group.getByRole('button', { name: 'Retour aux conversations' }).click();
  await expect(groupsList(page)).toBeVisible();
});

import { expect as baseExpect, test, type Locator, type Page } from '@playwright/test';

// Suiveurs (EVO-022, lot F11) sur le simulateur (`npm run dev:mock`, port 5191) : espace du suiveur (trois entrées, jamais
// un écran du personnel), synthèse en liste blanche, invitation acceptée avec la déclaration de majorité, fil élève ↔
// suiveur dans les deux sens (« Lu »), fil fermé et « Ancien suiveur », « Mes suiveurs » de l'élève (proposition du
// professeur, invitation, lien imposé), fiche de l'administration (case « moins de 15 ans », fil en lecture seule, élèves
// suivis d'un suiveur) et affichage à 390 px. Comptes du simulateur : `suiveur` (Claire Durand, mère de Léa) et
// `suiveur-tutrice` (Anne Rousseau, tutrice de Hugo et, lien imposé, de Nora ; invitée par Yanis).
// LINGUACAP_MOCK_URL : un autre simulateur déjà lancé (port 5191 occupé par une autre exécution).
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });

const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const HUGO = id(0x101);
const NORA = id(0x105);

const bell = (page: Page) => page.getByRole('button', { name: /^Notifications/ });
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
/** Message enregistré (pas la bulle « Envoi… ») : il porte son heure. */
const delivered = (thread: Locator, text: string) => thread.getByRole('article').filter({ hasText: text }).locator('time');
const sideNavigation = (page: Page) => page.getByRole('navigation', { name: 'Sections de l’application' });

test('suiveur à un élève : trois entrées, synthèse directe, « Ce que vous voyez », aucun écran du personnel', async ({ page }) => {
  await page.goto('/espace?as=suiveur&reset=1');
  await expect(page.getByRole('heading', { name: 'Léa Durand', level: 1 })).toBeVisible();
  await expect(page.getByText('Parent · suivi depuis le')).toBeVisible();
  const level = page.getByRole('region', { name: 'Niveau en cours' });
  await expect(level.getByRole('img', { name: /Niveau A2 : 46 %/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Temps de travail' }).getByRole('img', { name: /7 derniers jours/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Compétences' }).getByText('Expression orale')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Étapes franchies' }).getByText('Niveau A1 validé')).toBeVisible();
  await expect(page.getByRole('link', { name: /^Écrire à Léa/ })).toBeVisible();

  // Navigation : Suivi, Messages, Mon profil ; rien du personnel.
  const links = sideNavigation(page).getByRole('link');
  await expect(links).toHaveText([/Suivi/, /Messages/, /Mon profil/]);
  for (const name of ['Élèves', 'Mes élèves', 'Utilisateurs', 'Corrections', 'Catalogue', 'Contrats', 'Alertes']) {
    await expect(page.getByRole('link', { name, exact: true })).toHaveCount(0);
  }
  // Une adresse du personnel ramène à l'espace du suiveur.
  await page.goto('/espace/eleves');
  await expect(page).toHaveURL(/\/espace$/);
  await page.goto('/espace/utilisateurs');
  await expect(page).toHaveURL(/\/espace$/);

  await page.getByRole('button', { name: 'Ce que vous voyez' }).click();
  const privacy = page.getByRole('dialog', { name: 'Ce que vous voyez' });
  await expect(privacy.getByText('Vous ne voyez jamais')).toBeVisible();
  await expect(privacy.getByText('Ses réponses, ses copies, ses textes et ses enregistrements')).toBeVisible();
  await privacy.getByRole('button', { name: 'Fermer' }).click();

  // La cloche : les avis du suivi, aucun élément à traiter du personnel.
  await bell(page).click();
  const panel = page.getByRole('dialog', { name: 'Notifications' });
  await expect(panel.getByText('Léa a validé le niveau A1')).toBeVisible();
  await expect(panel.getByRole('link', { name: /Remises à corriger|Contrats à décider|Questions d’élèves/ })).toHaveCount(0);
  // Un avis du suivi mène à l'espace du suiveur (`/espace/suivi`).
  await panel.getByText('Léa a validé le niveau A1').click();
  await expect(page).toHaveURL(/\/espace$/);
  await expect(page.getByRole('heading', { name: 'Léa Durand', level: 1 })).toBeVisible();
});

test('suiveur de plusieurs élèves : cartes, invitation acceptée avec « J’ai 18 ans ou plus », lien imposé', async ({ page }) => {
  await page.goto('/espace?as=suiveur-tutrice&reset=1');
  await expect(page.getByRole('heading', { name: 'Suivi', level: 1 })).toBeVisible();
  const cards = page.getByRole('list', { name: 'Élèves suivis' });
  await expect(cards.getByRole('link', { name: /^Voir la synthèse de/ })).toHaveCount(2);
  await expect(cards.getByText('2 séances en retard')).toBeVisible();
  await expect(cards.getByRole('link', { name: /1 message non lu de Hugo/ })).toBeVisible();
  // La cloche du suiveur : « Messages non lus » seulement dans « À traiter ».
  await bell(page).click();
  const todo = page.getByRole('dialog', { name: 'Notifications' }).getByRole('list', { name: 'À traiter' });
  await expect(todo.getByRole('link')).toHaveCount(1);
  await expect(todo.getByRole('link', { name: /Messages non lus/ })).toBeVisible();
  await page.keyboard.press('Escape');

  const invitation = page.getByRole('article').filter({ hasText: 'Yanis Benali vous invite à suivre ses progrès' });
  const accept = invitation.getByRole('button', { name: 'Suivre Yanis' });
  await expect(accept).toBeDisabled();
  await invitation.getByLabel('J’ai 18 ans ou plus').check();
  await accept.click();
  await expect(page.getByRole('status').getByText('Vous suivez désormais les progrès de Yanis.')).toBeVisible();
  await expect(cards.getByRole('link', { name: /^Voir la synthèse de/ })).toHaveCount(3);

  // Nora : lien posé par son professeur, « Ne plus suivre » remplacé par l'explication.
  await cards.getByRole('link', { name: 'Voir la synthèse de Nora Lefèvre' }).click();
  await expect(page).toHaveURL(new RegExp(`/espace/suivi/${NORA}`));
  await expect(page.getByRole('link', { name: 'Tous les élèves suivis' })).toBeVisible();
  await expect(page.getByText(/Ce suivi a été mis en place par le professeur de Nora/)).toBeVisible();
  await expect(page.getByRole('button', { name: /^Ne plus suivre/ })).toHaveCount(0);
});

test('fil élève ↔ suiveur dans les deux sens : titres selon le point de vue, réponse et « Lu »', async ({ page }) => {
  await page.goto('/espace?as=suiveur&reset=1');
  await page.getByRole('link', { name: /^Écrire à Léa/ }).click();
  await expect(page).toHaveURL(/fil=/);
  const followerThread = page.getByRole('region', { name: 'Conversation avec Léa Durand' });
  await expect(followerThread.getByText('Vous suivez ses progrès · parent')).toBeVisible();
  await expect(followerThread.getByText('Fil privé : ni le professeur ni le correcteur ne le lisent')).toBeVisible();
  const note = 'Je suis fière de toi : à ce soir pour réviser ensemble !';
  await followerThread.getByRole('textbox', { name: 'Message' }).fill(note);
  await followerThread.getByRole('button', { name: 'Envoyer' }).click();
  await expect(delivered(followerThread, note)).toBeVisible();

  // L'élève : le fil de Claire avec son lien, à côté de ceux de son professeur et de l'équipe.
  await page.goto('/espace/messages?as=eleve-suivi');
  const row = page.getByRole('list', { name: 'Conversations' }).getByRole('button', { name: /^Claire Durand/ });
  await expect(row).toContainText(note);
  await row.click();
  const learnerThread = page.getByRole('region', { name: 'Conversation avec Claire Durand' });
  await expect(learnerThread.getByText('Suiveur · parent')).toBeVisible();
  await expect(learnerThread.getByText(note)).toBeVisible();
  const answer = 'Merci maman, à ce soir !';
  await learnerThread.getByRole('textbox', { name: 'Message' }).fill(answer);
  await learnerThread.getByRole('button', { name: 'Envoyer' }).click();
  await expect(delivered(learnerThread, answer)).toBeVisible();

  // Le suiveur : la réponse, et « Lu » sous son message.
  await page.goto('/espace/messages?as=suiveur');
  const again = page.getByRole('region', { name: 'Conversation avec Léa Durand' });
  await expect(again.getByText(answer)).toBeVisible();
  await expect(again.getByText('Lu', { exact: true })).toBeVisible();
  // Le suiveur ne voit que ses fils avec l'élève, et sa conversation avec l'équipe LinguaKlar quand elle lui a écrit (EVO-144).
  const rows = page.getByRole('list', { name: 'Conversations' }).getByRole('button');
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: 'L’équipe LinguaKlar' })).toHaveCount(1);
});

test('fil fermé : « Ne plus suivre », bandeau chez l’élève, « Ancien suiveur » d’un compte supprimé', async ({ page }) => {
  await page.goto('/espace?as=suiveur&reset=1');
  await page.getByRole('button', { name: 'Ne plus suivre Léa' }).click();
  await page.getByRole('dialog', { name: 'Ne plus suivre Léa ?' }).getByRole('button', { name: 'Ne plus suivre' }).click();
  await expect(page.getByText('Aucun élève suivi pour l’instant')).toBeVisible();

  await page.goto('/espace/messages?as=eleve-suivi');
  await page.getByRole('list', { name: 'Conversations' }).getByRole('button', { name: /^Claire Durand/ }).click();
  const closed = page.getByRole('region', { name: 'Conversation avec Claire Durand' });
  await expect(closed.getByText('Ce fil est fermé')).toBeVisible();
  await expect(closed.getByText('Claire ne suit plus vos progrès : cet échange reste consultable.')).toBeVisible();
  await expect(closed.getByRole('textbox', { name: 'Message' })).toHaveCount(0);

  await page.goto('/espace/messages?as=eleve-autonome&reset=1');
  await page.getByRole('list', { name: 'Conversations' }).getByRole('button', { name: /^Ancien suiveur/ }).click();
  const former = page.getByRole('region', { name: 'Conversation avec Ancien suiveur' });
  await expect(former.getByText('Ce suiveur a supprimé son compte : cet échange reste consultable.')).toBeVisible();
  await expect(former.getByText('Courage pour ton premier mois d’allemand, Hugo !')).toBeVisible();
});

test('« Mes suiveurs » : proposition du professeur, invitation, retrait ; lien imposé sans retrait', async ({ page }) => {
  await page.goto('/espace/profil?onglet=suiveurs&as=eleve-suivi&reset=1');
  await expect(page.getByRole('tab', { name: 'Mes suiveurs' })).toHaveAttribute('aria-selected', 'true');
  const proposal = page.getByRole('article').filter({ hasText: 'vous propose Marc Durand comme suiveur' });
  await proposal.getByRole('button', { name: 'Accepter' }).click();
  await expect(page.getByRole('status').getByText('Marc Durand est invité à suivre vos progrès.')).toBeVisible();
  const followers = page.getByRole('region', { name: 'Mes suiveurs' });
  await expect(followers.getByRole('listitem').filter({ hasText: 'Marc Durand' }).getByText('Invitation envoyée')).toBeVisible();
  await expect(followers.getByRole('listitem').filter({ hasText: 'Claire Durand' }).getByText('Actif')).toBeVisible();

  // Trois liens ouverts au plus : avec Claire, Marc et une nouvelle invitation, « Inviter » se désactive.
  await followers.getByRole('button', { name: 'Inviter', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Inviter un suiveur' });
  await drawer.getByRole('button', { name: 'Envoyer l’invitation' }).click();
  await expect(drawer.getByText('Indiquez le prénom et le nom de la personne.')).toBeVisible();
  await drawer.getByLabel('Prénom et nom').fill('Paul Durand');
  await drawer.getByLabel('Adresse électronique').fill('paul.durand@exemple.fr');
  await drawer.getByRole('radio', { name: 'Autre proche' }).click();
  await drawer.getByRole('button', { name: 'Envoyer l’invitation' }).click();
  await expect(page.getByRole('status').getByText(/Si cette adresse peut être utilisée, une invitation lui a été envoyée/)).toBeVisible();
  await expect(followers.getByRole('listitem').filter({ hasText: 'Paul Durand' })).toContainText('Autre proche');
  await expect(followers.getByRole('button', { name: 'Inviter', exact: true })).toBeDisabled();

  // Retrait d'une invitation.
  await followers.getByRole('listitem').filter({ hasText: 'Paul Durand' }).getByRole('button', { name: 'Annuler l’invitation' }).click();
  await page.getByRole('dialog', { name: 'Annuler l’invitation ?' }).getByRole('button', { name: 'Annuler l’invitation' }).click();
  await expect(page.getByRole('status').getByText('Invitation annulée.')).toBeVisible();
  await expect(followers.getByRole('button', { name: 'Inviter', exact: true })).toBeEnabled();

  // Nora : lien imposé par son professeur, sans « Retirer ».
  await page.goto('/espace/profil?onglet=suiveurs&as=eleve-parcours');
  const anne = page.getByRole('region', { name: 'Mes suiveurs' }).getByRole('listitem').filter({ hasText: 'Anne Rousseau' });
  await expect(anne.getByText('Ce suivi a été mis en place par votre professeur', { exact: false })).toBeVisible();
  await expect(anne.getByRole('button', { name: 'Retirer' })).toHaveCount(0);
  await expect(anne.getByRole('link', { name: 'Écrire à Anne' })).toBeVisible();
});

test('invitation d’un élève : âge demandé, accord d’un parent exigé pour un élève de moins de 15 ans (EVO-089)', async ({ page }) => {
  await page.goto('/espace/invitations?as=professeur&reset=1');
  await page.getByRole('button', { name: 'Inviter un élève' }).click();
  const drawer = page.getByRole('dialog', { name: 'Inviter un élève' });
  await drawer.getByLabel('Nom complet').fill('Sami Ndiaye');
  await drawer.getByLabel('Adresse e-mail').fill('sami.ndiaye@exemple.fr');
  const send = drawer.getByRole('button', { name: 'Envoyer l’invitation' });
  const missing = (field: Locator) => field.evaluate((input) => (input as HTMLInputElement).validity.valueMissing);

  // Sans réponse à la question de l'âge, le formulaire ne part pas.
  await send.click();
  await expect(drawer).toBeVisible();
  expect(await missing(drawer.getByRole('radio', { name: 'Non, 15 ans ou plus' }))).toBe(true);

  // Moins de 15 ans : l'accord écrit d'un parent est confirmé avant l'envoi.
  await drawer.getByRole('radio', { name: 'Oui, moins de 15 ans' }).check();
  const consent = drawer.getByRole('checkbox', { name: /J’ai l’accord écrit d’un parent ou du représentant légal/ });
  await expect(consent).toBeVisible();
  await send.click();
  await expect(drawer).toBeVisible();
  expect(await missing(consent)).toBe(true);
  await consent.check();
  await send.click();
  await expect(drawer).toHaveCount(0);
  await expect(page.getByRole('status').getByText('Invitation envoyée à sami.ndiaye@exemple.fr.')).toBeVisible();

  // 15 ans ou plus : aucune case d'accord.
  await page.getByRole('button', { name: 'Inviter un élève' }).click();
  await drawer.getByRole('radio', { name: 'Non, 15 ans ou plus' }).check();
  await expect(drawer.getByRole('checkbox', { name: /J’ai l’accord écrit/ })).toHaveCount(0);
});

test('administration : suiveurs d’un élève, case « moins de 15 ans », fil en lecture seule, élèves suivis d’un suiveur', async ({ page }) => {
  await page.goto('/espace/utilisateurs?as=admin&reset=1');
  await page.getByRole('button', { name: 'Ouvrir la fiche de Nora Lefèvre' }).click();
  const sheet = page.getByRole('dialog', { name: 'Fiche de Nora Lefèvre' });
  const under15 = sheet.getByRole('switch', { name: /Élève de moins de 15 ans/ });
  await expect(under15).toBeChecked();
  const anne = sheet.getByRole('listitem').filter({ hasText: 'Anne Rousseau' });
  await expect(anne.getByText('Imposé, élève de moins de 15 ans')).toBeVisible();
  await anne.getByRole('button', { name: 'Lire le fil' }).click();
  await expect(sheet.getByText(/L’administration lit ce fil sans y écrire/)).toBeVisible();
  await expect(sheet.getByText('Bienvenue dans ton parcours, Nora !', { exact: false })).toBeVisible();
  await expect(sheet.getByRole('textbox', { name: 'Message' })).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Retour aux suiveurs' }).click();
  await under15.click();
  await expect(page.getByRole('status').getByText('Mention « moins de 15 ans » retirée.')).toBeVisible();
  await expect(under15).not.toBeChecked();
  // Remettre la mention : l'accord d'un parent est confirmé d'abord (EVO-089) ; « Annuler » ne change rien.
  await under15.click();
  const consent = page.getByRole('dialog', { name: 'Élève de moins de 15 ans' });
  await expect(consent.getByRole('button', { name: 'Confirmer' })).toBeDisabled();
  await consent.getByRole('button', { name: 'Annuler' }).click();
  await expect(consent).toHaveCount(0);
  await expect(under15).not.toBeChecked();
  await under15.click();
  await consent.getByRole('checkbox', { name: /J’ai l’accord écrit d’un parent/ }).check();
  await consent.getByRole('button', { name: 'Confirmer' }).click();
  await expect(page.getByRole('status').getByText('Élève marqué « moins de 15 ans ».')).toBeVisible();
  await expect(under15).toBeChecked();
  await sheet.getByRole('button', { name: 'Fermer' }).first().click();

  // Hugo : l'échange d'un suiveur supprimé reste lisible par l'administration.
  await page.getByRole('button', { name: 'Ouvrir la fiche de Hugo Petit' }).click();
  const hugo = page.getByRole('dialog', { name: 'Fiche de Hugo Petit' });
  const orphans = hugo.getByRole('region', { name: 'Échanges d’anciens suiveurs' });
  await orphans.getByRole('button', { name: 'Lire le fil' }).click();
  await expect(hugo.getByText('Courage pour ton premier mois d’allemand, Hugo !')).toBeVisible();
  await hugo.getByRole('button', { name: 'Fermer' }).first().click();

  // Le filtre « Suiveurs » et la fiche d'Anne : élèves suivis, ni rôle à changer ni permission.
  await page.getByRole('button', { name: /^Suiveurs/ }).click();
  await expect(page.getByRole('button', { name: /^Ouvrir la fiche de/ })).toHaveCount(2);
  await page.getByRole('button', { name: 'Ouvrir la fiche de Anne Rousseau' }).click();
  const followerSheet = page.getByRole('dialog', { name: 'Fiche de Anne Rousseau' });
  const followed = followerSheet.locator('section').filter({ has: page.getByRole('heading', { name: 'Élèves suivis' }) });
  await expect(followed.getByText('Hugo Petit')).toBeVisible();
  await expect(followed.getByText('Nora Lefèvre')).toBeVisible();
  await expect(followerSheet.getByRole('radiogroup', { name: 'Rôle du compte' })).toHaveCount(0);
});

test('390 px : espace du suiveur, synthèse, fil et « Mes suiveurs » sans défilement horizontal', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace?as=suiveur-tutrice&reset=1');
  // Barre du bas : les trois entrées, sans « Plus ».
  const bottom = page.getByRole('navigation', { name: 'Raccourcis mobiles' });
  await expect(bottom.getByRole('link')).toHaveText([/Suivi/, /Messages/, /Profil/]);
  await expect(page.getByRole('button', { name: /^Plus/ })).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'Élèves suivis' })).toBeVisible();
  await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(0);

  await page.goto(`/espace/suivi/${HUGO}`);
  await expect(page.getByRole('heading', { name: 'Hugo Petit', level: 1 })).toBeVisible();
  await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.getByRole('link', { name: /^Écrire à Hugo/ }).click();
  const thread = page.getByRole('region', { name: 'Conversation avec Hugo Petit' });
  await expect(thread.getByRole('textbox', { name: 'Message' })).toBeInViewport();
  await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(0);

  await page.goto('/espace/profil?onglet=suiveurs&as=eleve-suivi&reset=1');
  await expect(page.getByRole('region', { name: 'Mes suiveurs' })).toBeVisible();
  await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

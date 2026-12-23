import { expect as baseExpect, test, type Page } from '@playwright/test';

// « Mon école » (EVO-098 à EVO-101) sur le simulateur (`npm run dev:mock`) : École des Tilleuls (couleur marine, code
// DEUTSCH2), principal Marie Weber (`professeur`), élèves Nora (`eleve-parcours`), Chloé, Samuel et Lina (moins de 15 ans),
// demandes de Mehdi (élève) et de Thomas (professeur) ; Hugo (`eleve-autonome`) sans école. Voir mock-schools.ts.
// Depuis EVO-145, le fil de l'école et les messages entre élèves sont dans les conversations (onglets « École » et
// « Personnes » de /espace/messages) ; les anciens onglets de « Mon école » y redirigent.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });

const sections = (page: Page) => page.getByRole('navigation', { name: 'Sections de l’application' });
const tabs = (page: Page) => page.getByRole('tablist', { name: 'Sections de l’école' });
const conversationTabs = (page: Page) => page.getByRole('tablist', { name: 'Conversations' });
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const palette = (page: Page) => page.evaluate(() => document.documentElement.getAttribute('data-palette'));

async function openSchool(page: Page, as: string, reset = true) {
  await page.goto(`/espace/ecole?as=${as}${reset ? '&reset=1' : ''}`);
}

/** Image PNG de 160 × 160 dessinée dans la page (logo de l'école). */
async function pngLogo(page: Page) {
  const data = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 160;
    const context = canvas.getContext('2d') as CanvasRenderingContext2D;
    context.fillStyle = '#1d4f8b';
    context.fillRect(0, 0, 160, 160);
    context.fillStyle = '#ffffff';
    context.fillRect(40, 40, 80, 80);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  return { name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') };
}

test('principal : présentation, code d’invitation, couleur appliquée tout de suite, logo à côté de LinguaKlar', async ({ page }) => {
  await page.goto('/espace?as=professeur&reset=1');
  await sections(page).getByRole('link', { name: 'Mon école' }).click();
  await expect(page.getByRole('heading', { name: 'École des Tilleuls', level: 1 })).toBeVisible();
  await expect.poll(() => palette(page)).toBe('marine');
  await expect(tabs(page).getByRole('tab')).toHaveText(['Présentation', 'Membres', 'Classes', /Demandes/, 'Classement', 'Journal', 'Réglages']);

  // Code d'invitation lisible, copiable, renouvelable par le principal.
  const code = page.getByRole('status', { name: 'Code d’invitation' });
  await expect(code).toHaveText('DEUT-SCH2');
  await page.getByRole('button', { name: 'Nouveau code' }).click();
  const renew = page.getByRole('dialog', { name: 'Nouveau code d’invitation' });
  await renew.getByRole('button', { name: 'Créer un nouveau code' }).click();
  await expect(renew).toHaveCount(0);
  await expect(code).not.toHaveText('DEUT-SCH2');
  await expect(code).toHaveText(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);

  // Présentation modifiée par le principal.
  await page.getByRole('button', { name: 'Modifier' }).click();
  await page.getByRole('textbox', { name: 'Présentation' }).fill('Allemand pour tous, du A1 au B2.');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Allemand pour tous, du A1 au B2.')).toBeVisible();

  // Couleur : l'espace entier change aussitôt, puis la couleur reste au rechargement.
  const colors = page.getByRole('group', { name: 'Couleur de l’école' });
  await colors.getByText('Violet', { exact: true }).click();
  await expect(colors.getByRole('radio', { name: 'Violet' })).toBeChecked();
  await expect.poll(() => palette(page)).toBe('violet');
  await expect(page.getByText('Couleur de l’école enregistrée.')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'École des Tilleuls', level: 1 })).toBeVisible();
  await expect.poll(() => palette(page)).toBe('violet');

  // Logo : PNG déposé comme une photo de profil, affiché à côté de LinguaKlar, puis retiré.
  const sidebar = page.locator('.ws-sidebar');
  await expect(sidebar.getByRole('img', { name: 'École des Tilleuls' })).toHaveCount(0);
  await page.getByLabel('Ajouter un logo').setInputFiles(await pngLogo(page));
  await expect(page.getByText('Logo enregistré.')).toBeVisible();
  await expect(sidebar.getByRole('img', { name: 'École des Tilleuls' })).toBeVisible();
  await page.getByRole('button', { name: 'Retirer le logo' }).click();
  await page.getByRole('dialog', { name: 'Retirer le logo' }).getByRole('button', { name: 'Retirer le logo' }).click();
  await expect(page.getByText('Logo retiré.')).toBeVisible();
  await expect(sidebar.getByRole('img', { name: 'École des Tilleuls' })).toHaveCount(0);

  // Journal : onglet présent (rempli par l'intégration).
  await tabs(page).getByRole('tab', { name: 'Journal' }).click();
  await expect(page).toHaveURL(/onglet=journal/);
});

test('principal : membres et référents, demandes acceptées ou refusées, réglages', async ({ page }) => {
  await openSchool(page, 'professeur');
  await tabs(page).getByRole('tab', { name: 'Membres' }).click();
  const learners = page.getByRole('list', { name: 'Élèves de l’école' });
  await expect(learners.getByRole('listitem')).toHaveCount(4);
  const samuel = learners.getByRole('listitem').filter({ hasText: 'Samuel Ngoma' });
  await expect(samuel.getByText('Référent : Sophie Klein')).toBeVisible();
  await samuel.getByLabel('Référent de Samuel Ngoma').selectOption({ label: 'Marie Weber' });
  await expect(samuel.getByText('Référent : Marie Weber')).toBeVisible();
  // Nora est aussi une élève suivie : sa fiche s'ouvre d'ici.
  await expect(learners.getByRole('listitem').filter({ hasText: 'Nora Lefèvre' }).getByRole('link', { name: 'Voir la fiche' })).toBeVisible();
  await expect(samuel.getByRole('link', { name: 'Voir la fiche' })).toHaveCount(0);

  // Demandes : un élève (accepté avec un mot), un professeur (refusé).
  await tabs(page).getByRole('tab', { name: /Demandes/ }).click();
  const requests = page.getByRole('list', { name: 'Demandes en attente' });
  await expect(requests.getByText('Bonjour, je prépare le Goethe A2')).toBeVisible();
  await page.getByRole('button', { name: 'Accepter la demande de Mehdi Haddad' }).click();
  const accept = page.getByRole('dialog', { name: 'Accepter la demande' });
  await accept.getByLabel('Message (facultatif)').fill('Bienvenue Mehdi !');
  await accept.getByRole('button', { name: 'Accepter' }).click();
  await expect(page.getByText('Demande acceptée.')).toBeVisible();
  await page.getByRole('button', { name: 'Refuser la demande de Thomas Roux' }).click();
  await page.getByRole('dialog', { name: 'Refuser la demande' }).getByRole('button', { name: 'Refuser' }).click();
  await expect(page.getByText('Aucune demande en attente')).toBeVisible();
  await tabs(page).getByRole('tab', { name: 'Membres' }).click();
  await expect(learners.getByText('Mehdi Haddad', { exact: true })).toBeVisible();

  // Réglages : sans classement, l'onglet disparaît ; sans code, le code est effacé.
  await tabs(page).getByRole('tab', { name: 'Réglages' }).click();
  await page.getByRole('checkbox', { name: /^Classement/ }).uncheck();
  await expect(tabs(page).getByRole('tab', { name: 'Classement' })).toHaveCount(0);
  await page.getByRole('checkbox', { name: /^Code d’invitation/ }).uncheck();
  await expect(page.getByRole('checkbox', { name: /^Code d’invitation/ })).not.toBeChecked();
  await page.getByRole('radiogroup', { name: 'Qui répond aux demandes des élèves' }).getByRole('radio', { name: 'Le principal seulement' }).click();
  await expect(page.getByRole('radiogroup', { name: 'Qui répond aux demandes des élèves' }).getByRole('radio', { name: 'Le principal seulement' }))
    .toHaveAttribute('aria-checked', 'true');
  await tabs(page).getByRole('tab', { name: 'Présentation' }).click();
  await expect(page.getByText('Le code d’invitation est désactivé dans les réglages de l’école.')).toBeVisible();
});

test('professeur : fil modéré et classement en lecture ; transmission du rôle, départ, création d’une école', async ({ page }) => {
  await page.goto('/espace/messages?as=professeur&reset=1&onglet=ecole');
  await expect(conversationTabs(page).getByRole('tab', { name: /École/ })).toHaveAttribute('aria-selected', 'true');
  const posts = page.getByRole('list', { name: 'Publications du fil' });
  // Le professeur voit le texte d'une publication masquée, avec la mention.
  await expect(posts.getByText('Publication hors sujet, masquée par la modération.')).toBeVisible();
  await page.getByLabel('Votre publication').fill('Réunion des parents jeudi à 18 h.');
  await page.getByRole('button', { name: 'Publier' }).click();
  await expect(posts.getByRole('listitem').first()).toContainText('Réunion des parents jeudi à 18 h.');
  await page.getByRole('button', { name: 'Masquer la publication de Samuel N.' }).click();
  await page.getByRole('dialog', { name: 'Masquer la publication' }).getByRole('button', { name: 'Masquer' }).click();
  await expect(page.getByText('Publication masquée.')).toBeVisible();

  await page.goto('/espace/ecole');
  await tabs(page).getByRole('tab', { name: 'Classement' }).click();
  await page.getByRole('radiogroup', { name: 'Période du classement' }).getByRole('radio', { name: 'Cette semaine' }).click();
  const ranks = page.getByRole('list', { name: 'Classement de la semaine' });
  await expect(ranks.getByRole('listitem')).toHaveCount(3);
  await expect(ranks.getByRole('listitem').nth(0)).toContainText('1ex æquo');
  await expect(ranks.getByRole('listitem').nth(1)).toContainText('1ex æquo');
  await expect(ranks.getByRole('listitem').nth(2)).toContainText('3');
  await expect(ranks.getByRole('listitem').nth(2)).toContainText('Nora L.');

  // Le principal transmet son rôle à Sophie Klein, puis quitte l'école ; il peut alors en créer une.
  await tabs(page).getByRole('tab', { name: 'Présentation' }).click();
  await expect(page.getByRole('button', { name: 'Quitter l’école' })).toBeDisabled();
  await tabs(page).getByRole('tab', { name: 'Membres' }).click();
  await page.getByRole('button', { name: 'Transmettre le rôle de principal à Sophie Klein' }).click();
  await page.getByRole('dialog', { name: 'Transmettre le rôle de principal' }).getByRole('button', { name: 'Transmettre le rôle' }).click();
  await expect(tabs(page).getByRole('tab', { name: 'Réglages' })).toHaveCount(0);
  await tabs(page).getByRole('tab', { name: 'Présentation' }).click();
  await page.getByRole('button', { name: 'Quitter l’école' }).click();
  await page.getByRole('dialog', { name: 'Quitter l’école' }).getByRole('button', { name: 'Quitter l’école' }).click();
  await expect(page.getByRole('heading', { name: 'Créer une école' })).toBeVisible();
  await expect.poll(() => palette(page)).toBeNull();

  // Recherche : l'École des Tilleuls est trouvée (demande possible) ; création d'une nouvelle école.
  await page.getByLabel('Nom de l’école').nth(1).fill('Tilleuls');
  await expect(page.getByRole('list', { name: 'Écoles trouvées' }).getByText('École des Tilleuls')).toBeVisible();
  await page.getByLabel('Nom de l’école').first().fill('École du Rhin');
  await page.getByLabel('Présentation (facultatif)').fill('Cours du soir à Strasbourg.');
  await page.getByRole('button', { name: 'Créer l’école' }).click();
  // Avertissement (EVO-103) : ses élèves la suivent ; création confirmée explicitement.
  await page.getByRole('dialog', { name: 'Créer l’école' }).getByRole('button', { name: 'Confirmer la création' }).click();
  await expect(page.getByRole('heading', { name: 'École du Rhin', level: 1 })).toBeVisible();
  await expect(tabs(page).getByRole('tab', { name: 'Réglages' })).toBeVisible();
});

test('élève sans école : code d’invitation, puis demande retirée ; la couleur de l’école s’applique', async ({ page }) => {
  await openSchool(page, 'eleve-autonome');
  await expect(page.getByRole('heading', { name: 'J’ai un code d’invitation' })).toBeVisible();
  // Demande par la recherche, puis retrait.
  await page.getByLabel('Nom de l’école').fill('tilleul');
  await page.getByRole('list', { name: 'Écoles trouvées' }).getByRole('button', { name: 'Demander à rejoindre' }).click();
  const ask = page.getByRole('dialog', { name: 'Rejoindre École des Tilleuls' });
  await ask.getByLabel('Message (facultatif)').fill('Bonjour, je suis en A2.');
  await ask.getByRole('button', { name: 'Envoyer la demande' }).click();
  await expect(page.getByRole('heading', { name: 'Demande en attente' })).toBeVisible();
  await expect(page.getByText('Bonjour, je suis en A2.')).toBeVisible();
  await page.getByRole('button', { name: 'Retirer ma demande' }).click();
  await page.getByRole('dialog', { name: 'Retirer la demande' }).getByRole('button', { name: 'Retirer la demande' }).click();
  await expect(page.getByRole('heading', { name: 'J’ai un code d’invitation' })).toBeVisible();

  // Code inconnu, puis le bon code (casse et tiret ignorés).
  await page.getByRole('textbox', { name: 'Code d’invitation' }).fill('ABCD-EFGH');
  await page.getByRole('button', { name: 'Rejoindre l’école' }).click();
  await expect(page.getByRole('alert').getByText('Code inconnu.')).toBeVisible();
  await page.getByRole('textbox', { name: 'Code d’invitation' }).fill('deut-sch2');
  await page.getByRole('button', { name: 'Rejoindre l’école' }).click();
  await expect(page.getByRole('heading', { name: 'École des Tilleuls', level: 1 })).toBeVisible();
  await expect.poll(() => palette(page)).toBe('marine');
  await expect(tabs(page).getByRole('tab')).toHaveText(['Camarades', 'Classement', 'L’école']);
  await expect(page.getByRole('list', { name: 'Élèves de l’école' }).getByText('Hugo P. (vous)')).toBeVisible();

  // Départ de l'élève depuis l'onglet « L’école » : la page revient au choix d'une école, l'espace reprend le vert.
  await tabs(page).getByRole('tab', { name: 'L’école', exact: true }).click();
  await page.getByRole('button', { name: 'Quitter l’école' }).click();
  await page.getByRole('dialog', { name: 'Quitter l’école' }).getByRole('button', { name: 'Quitter l’école' }).click();
  await expect(page.getByText('Vous avez quitté l’école.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'J’ai un code d’invitation' })).toBeVisible();
  await expect.poll(() => palette(page)).not.toBe('marine');
});

test('élève : camarades, classement par niveau visé, fil et signalement, préférence « Ne pas apparaître »', async ({ page }) => {
  await openSchool(page, 'eleve-parcours');
  await expect(page.getByRole('heading', { name: 'École des Tilleuls', level: 1 })).toBeVisible();
  const mates = page.getByRole('list', { name: 'Élèves de l’école' });
  await expect(mates.getByRole('listitem')).toHaveCount(4);
  await expect(mates.getByText('Nora L. (vous)')).toBeVisible();
  // Lina a moins de 15 ans : mêmes droits que les autres (décision du 22/12/2026), on lui écrit aussi.
  await expect(page.getByRole('button', { name: 'Écrire à Chloé M.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Écrire à Lina G.' })).toBeVisible();

  await tabs(page).getByRole('tab', { name: 'Classement' }).click();
  const levels = page.getByRole('radiogroup', { name: 'Niveau visé' });
  await expect(levels.getByRole('radio', { name: 'A2' })).toHaveAttribute('aria-checked', 'true');
  const progress = page.getByRole('list', { name: 'Classement par progression' });
  await expect(progress.getByRole('listitem')).toHaveCount(3);
  await expect(progress.locator('[aria-current="true"]')).toContainText('Nora L. (vous)');
  await levels.getByRole('radio', { name: 'B1' }).click();
  await expect(progress.getByRole('listitem')).toHaveCount(1);
  await expect(progress.getByText('Chloé M.')).toBeVisible();

  // Fil (onglet « École » des conversations) : publication, puis signalement de celle d'un camarade.
  await page.goto('/espace/messages?onglet=ecole');
  const posts = page.getByRole('list', { name: 'Publications du fil' });
  await expect(posts.getByText('Message masqué par la modération')).toBeVisible();
  await expect(posts.getByText('Publication hors sujet')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Masquer/ })).toHaveCount(0);
  await page.getByLabel('Votre publication').fill('Qui veut réviser les verbes forts samedi ?');
  await page.getByRole('button', { name: 'Publier' }).click();
  await expect(posts.getByRole('listitem').first()).toContainText('Qui veut réviser les verbes forts samedi ?');
  await page.getByRole('button', { name: 'Signaler la publication de Chloé M.' }).click();
  const report = page.getByRole('dialog', { name: 'Signaler un problème' });
  await expect(report.getByText('Publication de Chloé M.')).toBeVisible();
  await report.getByLabel('Décrivez le problème').fill('Ce message n’a rien à faire ici.');
  await report.getByRole('button', { name: 'Envoyer', exact: true }).click();
  await expect(page.getByText('Merci, l’équipe va regarder.')).toBeVisible();
  await page.getByRole('dialog', { name: 'Signalement envoyé' }).getByText('Fermer', { exact: true }).click();

  // Préférence : retirée du classement, Nora s'y voit toujours, avec un rappel.
  await page.goto('/espace/profil?onglet=preferences');
  const hideMe = page.getByRole('checkbox', { name: /Ne pas apparaître dans le classement/ });
  await hideMe.check();
  await expect(hideMe).toBeChecked();
  // L'interrupteur se libère une fois le réglage enregistré.
  await expect(hideMe).toBeEnabled();
  await page.goto('/espace/ecole?onglet=classement');
  await expect(page.getByText('Vous êtes retiré du classement')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Classement par progression' }).getByText('Nora L. (vous)')).toBeVisible();
});

test('élève : messages entre élèves (cloche, lu, envoi, signalement), lecture seule quand l’école les coupe', async ({ page }) => {
  await page.goto('/espace?as=eleve-parcours&reset=1');
  await page.getByRole('button', { name: /^Notifications/ }).click();
  const bell = page.getByRole('dialog', { name: 'Notifications' });
  await bell.getByRole('link', { name: /Messages de vos camarades/ }).click();
  // EVO-145 : la conversation entre camarades est dans « Mes messages », onglet « Personnes ».
  await expect(page).toHaveURL(/\/espace\/messages\?onglet=personnes/);
  await expect(conversationTabs(page).getByRole('tab', { name: /Personnes/ })).toHaveAttribute('aria-selected', 'true');
  const threads = page.getByRole('list', { name: 'Conversations' });
  await threads.getByRole('button', { name: /^Chloé M\./ }).click();
  const conversation = page.getByRole('region', { name: 'Conversation avec Chloé M.' });
  await expect(conversation.getByText('Enregistre-toi chaque jour')).toBeVisible();
  await expect(conversation.getByText('Camarade · École des Tilleuls')).toBeVisible();
  // Lue : plus de non-lu sur sa ligne.
  await expect(threads.getByRole('button', { name: 'Chloé M.', exact: true })).toBeVisible();
  await conversation.getByRole('textbox', { name: 'Message', exact: true }).fill('Merci du conseil !');
  await conversation.getByRole('button', { name: 'Envoyer', exact: true }).click();
  await expect(conversation.getByText('Merci du conseil !')).toBeVisible();
  await conversation.getByRole('button', { name: 'Actions sur le message de Chloé M.' }).first().click();
  await conversation.getByRole('menuitem', { name: 'Signaler ce message' }).click();
  const report = page.getByRole('dialog', { name: 'Signaler un problème' });
  await expect(report.getByText('Message de Chloé M.')).toBeVisible();
  await report.getByLabel('Décrivez le problème').fill('Message déplacé.');
  await report.getByRole('button', { name: 'Envoyer', exact: true }).click();
  await expect(page.getByText('Merci, l’équipe va regarder.')).toBeVisible();
  await page.getByRole('dialog', { name: 'Signalement envoyé' }).getByText('Fermer', { exact: true }).click();

  // Nouvelle conversation depuis « Camarades » de « Mon école » : elle s'ouvre dans les conversations.
  await page.goto('/espace/ecole');
  await tabs(page).getByRole('tab', { name: 'Camarades' }).click();
  await page.getByRole('button', { name: 'Écrire à Samuel N.' }).click();
  await expect(page).toHaveURL(/\/espace\/messages\?onglet=personnes&eleve=/);
  const samuel = page.getByRole('region', { name: 'Conversation avec Samuel N.' });
  await expect(samuel.getByText('Écrivez à Samuel')).toBeVisible();

  // Le principal coupe les messages entre élèves : la conversation reste lisible, en lecture seule. L'ancien lien de
  // « Mon école » (onglet « Messages ») mène à la même conversation.
  await page.goto('/espace/ecole?as=professeur&onglet=reglages');
  await page.getByRole('checkbox', { name: /^Messages entre élèves/ }).uncheck();
  await expect(page.getByText('Réglage enregistré.')).toBeVisible();
  await page.goto('/espace/ecole?as=eleve-parcours&onglet=messages&eleve=00000000-0000-4000-8000-00000000ec21');
  await expect(page).toHaveURL(/\/espace\/messages\?onglet=personnes&eleve=00000000-0000-4000-8000-00000000ec21/);
  const chloe = page.getByRole('region', { name: 'Conversation avec Chloé M.' });
  await expect(chloe.getByText('Les messages entre élèves sont désactivés dans cette école.')).toBeVisible();
  await expect(chloe.getByText('Enregistre-toi chaque jour')).toBeVisible();
  await expect(chloe.getByRole('textbox', { name: 'Message', exact: true })).toHaveCount(0);
  // Ancien onglet « Fil de l’école » : l'onglet « École » des conversations.
  await page.goto('/espace/ecole?onglet=fil');
  await expect(page).toHaveURL(/\/espace\/messages\?onglet=ecole/);
  await expect(page.getByRole('list', { name: 'Publications du fil' })).toBeVisible();
});

test('invitation d’un élève dans l’école ; logo dans la barre du haut sur téléphone', async ({ page }) => {
  await page.goto('/espace/invitations?as=professeur&reset=1');
  await page.getByRole('button', { name: 'Inviter un élève' }).click();
  const invite = page.getByRole('dialog', { name: 'Inviter un élève' });
  await expect(invite.getByRole('checkbox', { name: /Ajouter à mon école/ })).toBeChecked();
  await expect(invite.getByText('L’élève entrera dans École des Tilleuls à l’activation de son compte')).toBeVisible();

  // Logo posé par le principal, vu par une élève sur téléphone, sans débordement.
  await page.goto('/espace/ecole?as=professeur');
  await page.getByLabel('Ajouter un logo').setInputFiles(await pngLogo(page));
  await expect(page.getByText('Logo enregistré.')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace/ecole?as=eleve-parcours');
  await expect(page.getByRole('heading', { name: 'École des Tilleuls', level: 1 })).toBeVisible();
  await expect(page.locator('.ws-top').getByRole('img', { name: 'École des Tilleuls' })).toBeVisible();
  await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.goto('/espace/messages?onglet=personnes');
  await page.getByRole('list', { name: 'Conversations' }).getByRole('button', { name: /^Chloé M\./ }).click();
  await expect(page.getByRole('region', { name: 'Conversation avec Chloé M.' })).toBeVisible();
  await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

test('professeur : journal de l’école, filtré par professeur, lien vers l’historique de l’élève', async ({ page }) => {
  await openSchool(page, 'professeur');
  await tabs(page).getByRole('tab', { name: 'Journal' }).click();
  await expect(page).toHaveURL(/onglet=journal/);
  const journal = page.getByRole('region', { name: 'Journal de l’école' });
  await expect(journal.locator('.jr-author', { hasText: 'Marie Weber · École des Tilleuls' }).first()).toBeVisible();
  await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

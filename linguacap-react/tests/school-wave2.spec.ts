import { expect as baseExpect, test, type Page } from '@playwright/test';

// Écoles, vague 2 (EVO-103 à EVO-106) sur le simulateur (`npm run dev:mock`) : École des Tilleuls (code DEUTSCH2),
// principale Marie Weber (`professeur`), Nora (`eleve-parcours`, élève de Marie Weber) ; Léa, Yanis et Awa, élèves de
// Marie Weber hors de l'école ; Lukas Braun (`professeur-nouveau`, sans école) ; Hugo (`eleve-autonome`). Rattachement des
// élèves au professeur (avertissement avant de créer, rejoindre ou accepter), invitations de professeurs, départ de l'élève
// par la fin d'accompagnement, annuaire avec l'école, réglage `listed` de bout en bout, fiche de l'administration.
// L'état du simulateur est gardé dans l'onglet : changer de rôle avec `?as=` sans `reset` garde ce qui vient d'être fait.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
const FIRST_LOAD = { timeout: 45_000 };
test.describe.configure({ timeout: 150_000 });

const tabs = (page: Page) => page.getByRole('tablist', { name: 'Sections de l’école' });
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function openBell(page: Page) {
  await page.getByRole('button', { name: /^Notifications/ }).click();
  return page.getByRole('dialog', { name: 'Notifications' });
}

/** Lukas Braun termine son accueil (« J’ai déjà mes élèves »), sans remettre le simulateur à zéro. */
async function onboardBraun(page: Page) {
  await page.goto('/espace?as=professeur-nouveau');
  await page.getByRole('button', { name: /^Français/ }).click(FIRST_LOAD);
  await page.getByRole('button', { name: 'Commencer', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Quelles langues enseignez-vous ?' })).toBeVisible();
  await page.getByRole('button', { name: 'Continuer', exact: true }).click();
  await page.getByRole('radio', { name: /J’ai déjà mes élèves/ }).check();
  await page.getByRole('button', { name: 'Continuer', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Voulez-vous construire vos cours/ })).toBeVisible();
  await page.getByRole('radio', { name: /Je construis mes cours/ }).check();
  await page.getByRole('button', { name: 'Continuer', exact: true }).click();
  await page.getByRole('checkbox', { name: /A1/ }).check();
  await page.getByRole('button', { name: 'Continuer', exact: true }).click();
  await page.getByRole('button', { name: '15 élèves', exact: true }).click();
  await page.getByRole('button', { name: 'Continuer', exact: true }).click();
  await page.getByRole('radio', { name: /48 heures|2 jours/ }).check();
  await page.getByRole('button', { name: 'Continuer', exact: true }).click();
  // Présentation facultative, demandée à tout professeur depuis EVO-149.
  await expect(page.getByRole('heading', { name: 'Présentez-vous en quelques mots' })).toBeVisible();
  await page.getByRole('button', { name: 'Continuer', exact: true }).click();
  await page.getByRole('button', { name: 'Valider et ouvrir les invitations' }).click();
  await expect(page).toHaveURL(/\/espace\/invitations/);
}

/** Invitation d'un professeur par le principal, depuis l'onglet « Membres ». */
async function inviteTeacher(page: Page, email: string, name: string) {
  await page.getByRole('button', { name: 'Inviter un professeur' }).click();
  const dialog = page.getByRole('dialog', { name: 'Inviter un professeur' });
  await dialog.getByLabel('Adresse e-mail').fill(email);
  await dialog.getByLabel('Nom affiché').fill(name);
  await dialog.getByRole('button', { name: 'Envoyer l’invitation' }).click();
  return dialog;
}

test('professeur : ses élèves restent à son départ, et le suivent dans l’école qu’il crée, après l’avertissement', async ({ page }) => {
  await page.goto('/espace/ecole?as=professeur&reset=1&onglet=membres');
  await page.getByRole('button', { name: 'Transmettre le rôle de principal à Sophie Klein' }).click(FIRST_LOAD);
  await page.getByRole('dialog', { name: 'Transmettre le rôle de principal' }).getByRole('button', { name: 'Transmettre le rôle' }).click();
  await expect(tabs(page).getByRole('tab', { name: 'Réglages' })).toHaveCount(0);

  // Départ : averti que ses élèves restent dans l'école, repris par le principal.
  await tabs(page).getByRole('tab', { name: 'Présentation' }).click();
  await expect(page.getByText('Vos 3 élèves restent dans l’école ; le principal devient leur professeur.').first()).toBeVisible();
  await page.getByRole('button', { name: 'Quitter l’école' }).click();
  const leave = page.getByRole('dialog', { name: 'Quitter l’école' });
  await expect(leave.getByText('Vos 3 élèves restent dans l’école ; le principal devient leur professeur.')).toBeVisible();
  await leave.getByRole('button', { name: 'Quitter l’école' }).click();
  await expect(page.getByRole('heading', { name: 'Créer une école' })).toBeVisible();

  // Création : avertissement explicite (Léa, Yanis et Awa, sans école, la suivront), puis confirmation.
  await page.getByLabel('Nom de l’école').first().fill('École du Rhin');
  await page.getByRole('button', { name: 'Créer l’école' }).click();
  const create = page.getByRole('dialog', { name: 'Créer l’école' });
  await expect(create.getByText(/^Vos 3 élèves rejoindront l’école avec vous, ainsi que les élèves dont vous accepterez la demande/)).toBeVisible();
  await expect(create.getByText(/Si vous quittez un jour l’école, vos élèves y resteront et le principal deviendra leur professeur\./)).toBeVisible();
  await create.getByRole('button', { name: 'Confirmer la création' }).click();
  await expect(page.getByRole('heading', { name: 'École du Rhin', level: 1 })).toBeVisible();
  await tabs(page).getByRole('tab', { name: 'Membres' }).click();
  const learners = page.getByRole('list', { name: 'Élèves de l’école' });
  await expect(learners.getByRole('listitem')).toHaveCount(3);
  for (const name of ['Awa Diallo', 'Léa Durand', 'Yanis Benali']) await expect(learners.getByText(name, { exact: true })).toBeVisible();

  // Avis groupé au professeur (et principal) : élèves arrivés avec lui.
  const bell = await openBell(page);
  await expect(bell.getByText('3 élèves de Marie Weber ont rejoint « École du Rhin ».')).toBeVisible();
});

test('principal : invite des professeurs ; Lukas Braun accepte l’invitation, après l’avertissement, depuis la cloche', async ({ page }) => {
  // Lukas Braun termine son accueil : professeur inscrit, sans école.
  await page.goto('/espace?as=professeur&reset=1');
  await onboardBraun(page);

  await page.goto('/espace/ecole?as=professeur&onglet=membres');
  await expect(page.getByRole('heading', { name: 'Invitations de professeurs' })).toBeVisible(FIRST_LOAD);
  await expect(page.getByText('Aucune invitation pour le moment.')).toBeVisible();

  // Adresse d'un autre rôle : refus du service, affiché tel quel.
  const refused = await inviteTeacher(page, 'hugo.petit@exemple.fr', 'Hugo Petit');
  await expect(refused.getByRole('alert')).toHaveText('Cette adresse n’est pas celle d’un professeur.');
  await refused.getByRole('button', { name: 'Annuler' }).click();

  // Professeur déjà inscrit : invitation dans l'application.
  await inviteTeacher(page, 'lukas.braun@exemple.fr', 'Lukas Braun');
  await expect(page.getByText('Invitation envoyée à Lukas Braun : elle l’attend dans LinguaKlar.')).toBeVisible();
  // Adresse inconnue : compte ouvert dans l'école ; invitation annulée ensuite.
  await inviteTeacher(page, 'claire.martin@exemple.fr', 'Claire Martin');
  await expect(page.getByText('Invitation envoyée à claire.martin@exemple.fr : son compte s’ouvrira dans l’école.')).toBeVisible();
  const sent = page.getByRole('list', { name: 'Invitations envoyées' });
  await expect(sent.getByRole('listitem')).toHaveCount(2);
  const claire = sent.getByRole('listitem').filter({ hasText: 'claire.martin@exemple.fr' });
  await expect(claire).toContainText('Nouveau compte');
  await claire.getByRole('button', { name: 'Annuler l’invitation à claire.martin@exemple.fr' }).click();
  await page.getByRole('dialog', { name: 'Annuler l’invitation' }).getByRole('button', { name: 'Annuler l’invitation' }).click();
  await expect(page.getByText('Invitation annulée.')).toBeVisible();
  await expect(claire).toContainText('Annulée');
  await expect(claire.getByRole('button', { name: /^Renvoyer/ })).toHaveCount(0);
  const lukas = sent.getByRole('listitem').filter({ hasText: 'lukas.braun@exemple.fr' });
  await expect(lukas).toContainText('En attente');
  await lukas.getByRole('button', { name: 'Renvoyer l’invitation à lukas.braun@exemple.fr' }).click();
  await expect(page.getByText('Invitation renvoyée à lukas.braun@exemple.fr.')).toBeVisible();

  // Lukas Braun : « À traiter » dans la cloche, carte en tête de « Mon école », sans débordement à 390 px.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace?as=professeur-nouveau');
  const bell = await openBell(page);
  await bell.getByRole('link', { name: /Invitations d’école/ }).click(FIRST_LOAD);
  await expect(page).toHaveURL(/\/espace\/ecole$/);
  const received = page.getByRole('list', { name: 'Invitations reçues' });
  const invitation = received.getByRole('listitem').filter({ hasText: 'École des Tilleuls' });
  await expect(invitation).toContainText('Principal : Marie Weber');
  await expect(invitation).toContainText('Invitation de Marie Weber');
  await expect(invitation).toContainText(/Répondre avant le \d+ \S+/);
  await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(0);

  await invitation.getByRole('button', { name: 'Accepter l’invitation de École des Tilleuls' }).click();
  const accept = page.getByRole('dialog', { name: 'Rejoindre École des Tilleuls' });
  await expect(accept.getByText('Vous entrez dans l’école comme professeur ; Marie Weber en est le principal.')).toBeVisible();
  await expect(accept.getByText(/^Les élèves dont vous accepterez la demande rejoindront l’école avec vous\./)).toBeVisible();
  await accept.getByRole('button', { name: 'Confirmer et rejoindre l’école' }).click();
  await expect(page.getByRole('heading', { name: 'École des Tilleuls', level: 1 })).toBeVisible();
  await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(0);

  // Le principal voit l'invitation acceptée et le nouveau professeur ; avis dans la cloche.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/espace/ecole?as=professeur&onglet=membres');
  await expect(page.getByRole('list', { name: 'Invitations envoyées' }).getByRole('listitem').filter({ hasText: 'lukas.braun@exemple.fr' }))
    .toContainText('Acceptée', FIRST_LOAD);
  await expect(page.getByRole('list', { name: 'Professeurs de l’école' }).getByText('Lukas Braun', { exact: true })).toBeVisible();
  const principalBell = await openBell(page);
  await expect(principalBell.getByText('Lukas Braun a accepté votre invitation et rejoint « École des Tilleuls ».')).toBeVisible();
});

test('élève dont le professeur enseigne dans l’école : « Quitter l’école » renvoie à « Mon contrat », la fin d’accompagnement l’en fait sortir', async ({ page }) => {
  await page.goto('/espace/ecole?as=eleve-parcours&reset=1');
  await tabs(page).getByRole('tab', { name: 'L’école', exact: true }).click(FIRST_LOAD);
  await expect(page.getByText('Votre professeur, Marie Weber, enseigne dans l’école : vous en faites partie tant qu’il vous accompagne.')).toBeVisible();
  await expect(page.getByText(/^Pour quitter l’école, mettez d’abord fin à l’accompagnement de votre professeur, dans « Mon contrat »/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Quitter l’école' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Ouvrir Mon contrat' }).click();
  await expect(page).toHaveURL(/\/espace\/contrat/);

  const card = page.locator('.lct-teacher');
  await card.getByRole('button', { name: 'Quitter mon professeur…' }).click(FIRST_LOAD);
  const dialog = page.getByRole('dialog', { name: 'Quitter Marie Weber ?' });
  await expect(dialog.getByText('Vous sortirez aussi de l’école')).toBeVisible();
  await expect(dialog.getByText(/^Marie Weber enseigne dans École des Tilleuls : en mettant fin à son accompagnement, vous quittez aussi l’école/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Quitter mon professeur' }).click();
  await expect(page.getByText('Vous ne suivez plus Marie Weber et avez quitté École des Tilleuls : votre parcours continue en autonomie.')).toBeVisible();

  // Le principal (ici aussi le professeur) est prévenu ; Nora n'est plus dans l'école.
  await page.goto('/espace/ecole?as=professeur&onglet=membres');
  await expect(page.getByRole('list', { name: 'Élèves de l’école' }).getByRole('listitem')).toHaveCount(3, FIRST_LOAD);
  const bell = await openBell(page);
  await expect(bell.getByText('Nora Lefèvre a quitté « École des Tilleuls » à la fin de l’accompagnement de Marie Weber.')).toBeVisible();

  // Sans école ni professeur : « Rejoindre une école » sur l'accueil, jusqu'à ce qu'elle en rejoigne une.
  await page.goto('/espace?as=eleve-parcours');
  const hint = page.getByRole('link', { name: /^Rejoindre une école/ });
  await expect(hint).toBeVisible(FIRST_LOAD);
  await hint.click();
  await expect(page).toHaveURL(/\/espace\/ecole$/);
  await page.getByRole('textbox', { name: 'Code d’invitation' }).fill('DEUT-SCH2', FIRST_LOAD);
  await page.getByRole('button', { name: 'Rejoindre l’école' }).click();
  await expect(page.getByRole('heading', { name: 'École des Tilleuls', level: 1 })).toBeVisible();
  await page.goto('/espace?as=eleve-parcours');
  await expect(page.getByRole('heading', { name: /^Bonjour/, level: 1 })).toBeVisible(FIRST_LOAD);
  await expect(page.getByRole('link', { name: /^Rejoindre une école/ })).toHaveCount(0);
});

test('annuaire : école du professeur sur sa fiche ; l’élève qui le choisit est prévenu, puis rejoint l’école à l’acceptation', async ({ page }) => {
  await page.goto('/espace?as=eleve-autonome&reset=1');
  await page.getByRole('radio', { name: /Allemand/ }).check({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Choisir cette langue' }).click();
  await expect(page.getByRole('heading', { name: /Situons votre niveau/ })).toBeVisible();
  await page.goto('/espace/professeurs');
  const weber = page.getByRole('list', { name: 'Professeurs disponibles' }).getByRole('article', { name: 'Fiche de Marie Weber' });
  await expect(weber.getByText('École des Tilleuls')).toBeVisible(FIRST_LOAD);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 900 });

  await weber.getByRole('button', { name: 'Voir la fiche de Marie Weber' }).click();
  const sheet = page.getByRole('dialog', { name: 'Marie Weber' });
  await expect(sheet.getByText('École des Tilleuls')).toBeVisible();
  await sheet.getByRole('button', { name: 'Demander un suivi' }).click();
  const form = page.getByRole('dialog', { name: 'Demander un suivi' });
  await expect(form.getByText(/^En choisissant Marie Weber, vous rejoignez son école, École des Tilleuls\s?: Marie Weber sera votre professeur principal dans cette école\.$/))
    .toBeVisible();
  await form.getByRole('button', { name: 'Envoyer la demande' }).click();
  await expect(page.getByRole('status').getByText('Demande envoyée à Marie Weber.')).toBeVisible();

  await page.goto('/espace/eleves/demandes?as=professeur');
  await page.getByRole('article', { name: 'Demande de Hugo Petit' }).getByRole('button', { name: 'Accepter' }).click(FIRST_LOAD);
  await page.getByRole('dialog', { name: 'Accepter Hugo Petit ?' }).getByRole('button', { name: 'Accepter la demande' }).click();
  await expect(page.getByRole('status').getByText('Hugo Petit est maintenant votre élève.')).toBeVisible();

  await page.goto('/espace/ecole?as=eleve-autonome');
  await expect(page.getByRole('heading', { name: 'École des Tilleuls', level: 1 })).toBeVisible(FIRST_LOAD);
  await expect(page.getByRole('list', { name: 'Élèves de l’école' }).getByText('Hugo P. (vous)')).toBeVisible();
  const bell = await openBell(page);
  await expect(bell.getByText('Vous faites partie de « École des Tilleuls » avec votre professeur Marie Weber.')).toBeVisible();
});

test('réglage « École visible dans la recherche » : masquée, l’école n’est plus trouvée (espace et inscription), son code reste valable', async ({ page }) => {
  await page.goto('/espace/ecole?as=professeur&reset=1&onglet=reglages');
  await page.getByRole('checkbox', { name: /^École visible dans la recherche/ }).uncheck(FIRST_LOAD);
  await expect(page.getByText('Réglage enregistré.')).toBeVisible();

  await page.goto('/espace/ecole?as=eleve-autonome');
  await page.getByLabel('Nom de l’école').fill('tilleul', FIRST_LOAD);
  await expect(page.getByText('Aucune école ne correspond à cette recherche.')).toBeVisible();

  // Inscription d'un visiteur : la recherche ne la trouve plus, son code l'accepte.
  await page.addInitScript(() => {
    if (!/[?&]as=/.test(window.location.search)) window.sessionStorage.setItem('linguacap-mock-sortie', '1');
  });
  await page.goto('/inscription');
  await expect(page.getByRole('heading', { name: 'Créer un compte', level: 1 })).toBeVisible(FIRST_LOAD);
  await page.getByRole('radio', { name: /J’apprends une langue/ }).check();
  await page.getByRole('radio', { name: /^Avec mon école/ }).check();
  await page.getByLabel('Nom de votre école').fill('tilleul');
  await expect(page.getByText('Aucune école trouvée sous ce nom. Vérifiez l’orthographe, ou demandez son code à votre professeur.')).toBeVisible();
  await page.getByRole('radio', { name: 'Avec un code' }).click();
  await page.getByLabel('Code de votre école').fill('deut-sch2');
  await expect(page.getByText('Vous rejoindrez École des Tilleuls dès l’ouverture de votre compte.')).toBeVisible();
});

test('professeur : « Apparaître dans la recherche des élèves » retire sa fiche de l’annuaire, raison expliquée', async ({ page }) => {
  await page.goto('/espace/profil?as=professeur&reset=1');
  const preview = page.getByRole('region', { name: 'Ma fiche dans l’annuaire' });
  await expect(preview.getByRole('region', { name: 'Fiche de Marie Weber' })).toContainText('École des Tilleuls', FIRST_LOAD);
  const listed = preview.getByRole('checkbox', { name: /^Apparaître dans la recherche des élèves/ });
  await expect(listed).toBeChecked();
  await listed.uncheck();
  await expect(page.getByText('Votre fiche est retirée de la recherche des élèves.')).toBeVisible();
  await expect(preview.getByText('Non proposée')).toBeVisible();
  await expect(preview.getByText('Retirée de la recherche des élèves')).toBeVisible();
  // Réglage gardé : relu à l'ouverture suivante (sans `reset`).
  await page.goto('/espace/profil?as=professeur');
  await expect(preview.getByRole('checkbox', { name: /^Apparaître dans la recherche des élèves/ })).not.toBeChecked(FIRST_LOAD);
  await preview.getByRole('checkbox', { name: /^Apparaître dans la recherche des élèves/ }).check();
  await expect(page.getByText('Votre fiche peut de nouveau être proposée aux élèves.')).toBeVisible();
  await expect(preview.getByText('Proposée aux élèves')).toBeVisible();
});

test('administration : avis d’un compte de professeur ouvert par un principal, invitations sur la fiche, retrait motivé d’un membre', async ({ page }) => {
  await page.goto('/espace/ecole?as=professeur&reset=1&onglet=membres');
  await inviteTeacher(page, 'claire.martin@exemple.fr', 'Claire Martin');
  await expect(page.getByText('Invitation envoyée à claire.martin@exemple.fr : son compte s’ouvrira dans l’école.')).toBeVisible(FIRST_LOAD);

  // Avis à l'administration (droit « Gérer les écoles ») : il ouvre la fiche de l'école.
  await page.goto('/espace?as=supra-admin');
  const bell = await openBell(page);
  await bell.getByRole('link', { name: /Professeur invité par un principal/ }).click(FIRST_LOAD);
  await expect(page).toHaveURL(/\/espace\/ecoles\?ecole=00000000-0000-4000-8000-00000000ec01/);
  const sheet = page.getByRole('dialog', { name: 'École des Tilleuls' });
  const invitations = sheet.getByRole('list', { name: 'Invitations de professeurs' });
  await expect(invitations.getByRole('listitem').filter({ hasText: 'Claire Martin' })).toContainText('Nouveau compte', FIRST_LOAD);
  await expect(invitations.getByRole('listitem').filter({ hasText: 'Claire Martin' })).toContainText('En attente');

  // Le principal ne se retire pas ; un professeur retiré laisse ses élèves au principal (motif obligatoire).
  await expect(sheet.getByRole('button', { name: 'Retirer Marie Weber de l’école' })).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Retirer Sophie Lambert de l’école' }).click();
  const remove = page.getByRole('dialog', { name: 'Retirer Sophie Lambert de l’école ?' });
  await expect(remove.getByText('Son élève reste dans l’école ; Marie Weber devient son professeur.')).toBeVisible();
  await remove.getByRole('button', { name: 'Retirer de l’école' }).click();
  await expect(remove.getByText('Indiquez le motif.')).toBeVisible();
  await remove.getByLabel('Motif (interne, obligatoire)').fill('Départ de l’établissement signalé par le principal.');
  await remove.getByRole('button', { name: 'Retirer de l’école' }).click();
  await expect(page.getByText('Sophie Lambert ne fait plus partie de l’école.')).toBeVisible();
  await expect(sheet.getByRole('list', { name: 'Professeurs de l’école' }).getByText('Sophie Lambert')).toHaveCount(0);
  await expect(sheet.getByRole('list', { name: 'Élèves de l’école' }).getByRole('listitem').filter({ hasText: 'Chloé Martin' }))
    .toContainText('Référent : Marie Weber');

  // Un élève.
  await sheet.getByRole('button', { name: 'Retirer Yanis Benali de l’école' }).click();
  const learner = page.getByRole('dialog', { name: 'Retirer Yanis Benali de l’école ?' });
  await learner.getByLabel('Motif (interne, obligatoire)').fill('Demande de la famille.');
  await learner.getByRole('button', { name: 'Retirer de l’école' }).click();
  await expect(page.getByText('Yanis Benali ne fait plus partie de l’école.')).toBeVisible();
  await expect(sheet.getByRole('list', { name: 'Élèves de l’école' }).getByText('Yanis Benali')).toHaveCount(0);
});

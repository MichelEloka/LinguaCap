import { expect as baseExpect, test, type Page } from '@playwright/test';

// EVO-014 sur le simulateur (lot F6) : le professeur ajuste une séance (date avec aperçu, ordre, retrait, note, ressource
// ajoutée), gère ses ressources et propose un cours hors planning ; l'élève voit la note, la ressource et la proposition.
// Comptes du simulateur : Marie Weber (`?as=professeur`), référente de Nora Lefèvre (`?as=eleve-parcours`). L'état vit
// dans le stockage du navigateur : professeur et élève partagent donc la même page d'un même test.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
// Premier chargement à froid du simulateur (compilation à la demande, plusieurs fichiers en parallèle) : 15 s.
const expect = baseExpect.configure({ timeout: 15_000 });

/** Fiche de Nora, onglet « Séances », puis panneau de la séance ouvrable n° `index` (0 : la première non terminée). */
async function openSession(page: Page, index = 1, reset = true) {
  await page.goto(`/espace/eleves?as=professeur${reset ? '&reset=1' : ''}`);
  await page.getByRole('link', { name: 'Nora Lefèvre', exact: true }).click();
  await page.getByRole('tab', { name: /Séances/ }).click();
  const rows = page.locator('.staff-session.is-openable .staff-session-body');
  await expect(rows.nth(index)).toBeVisible();
  await rows.nth(index).click();
  const drawer = page.getByRole('dialog', { name: /^Séance du / });
  await expect(drawer).toBeVisible();
  return drawer;
}

async function noHorizontalOverflow(page: Page) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

test('déplacer une séance : aperçu jour par jour, validation, puis annulation possible dans le parcours', async ({ page }) => {
  const drawer = await openSession(page);
  await expect(drawer.getByRole('list', { name: 'Activités de la séance' }).getByRole('listitem')).not.toHaveCount(0);

  await drawer.getByRole('button', { name: 'Changer la date' }).click();
  await expect(drawer.getByRole('heading', { name: 'Changer la date' })).toBeVisible();
  const preview = drawer.getByRole('button', { name: 'Voir l’aperçu' });
  await expect(preview).toBeDisabled();
  await drawer.locator('.ssd-chip').nth(2).click();
  await preview.click();

  // Q5 : le créneau quitte son jour et en occupe un autre ; les contenus gardent leur ordre.
  await expect(drawer.getByText(/^Séance déplacée au /)).toBeVisible();
  await expect(drawer.getByText('Créneau retiré').first()).toBeVisible();
  await expect(drawer.getByText('Nouveau créneau').first()).toBeVisible();
  await drawer.getByRole('button', { name: 'Valider le nouveau planning' }).click();
  await expect(drawer).toBeHidden();
  await expect(page.getByText(/^Séance déplacée au .+ : le planning de Nora est à jour\.$/)).toBeVisible();

  await page.getByRole('tab', { name: /Parcours/ }).click();
  const changes = page.getByRole('region', { name: 'Modifications du professeur' });
  await expect(changes.getByText(/Séance déplacée/).first()).toBeVisible();
  await expect(changes.getByRole('button', { name: /^Annuler/ }).first()).toBeVisible();
});

test('retirer une activité : l’aperçu précède la validation et la séance perd l’activité', async ({ page }) => {
  const drawer = await openSession(page);
  const activities = drawer.getByRole('list', { name: 'Activités de la séance' });
  const last = activities.getByRole('listitem').last();
  const title = (await last.locator('.ssd-main strong').first().textContent())?.trim() ?? '';
  expect(title).not.toBe('');

  await last.getByRole('button', { name: /^Actions pour/ }).click();
  await expect(page.getByRole('menu')).toBeVisible();
  await page.getByRole('menuitem', { name: /Retirer de la séance/ }).click();
  await expect(drawer.getByRole('button', { name: 'Valider le nouveau planning' })).toBeVisible();
  await drawer.getByRole('button', { name: 'Valider le nouveau planning' }).click();
  await expect(page.getByText(/^Planning validé : les séances de Nora sont à jour\.$/)).toBeVisible();
  await expect(activities.getByText(title, { exact: true })).toHaveCount(0);
});

test('note et ressource ajoutées par le professeur : l’élève les voit dans sa séance', async ({ page }) => {
  const note = 'Écoutez d’abord le dialogue sans lire : notez seulement les prénoms et les villes.';
  const drawer = await openSession(page);
  const first = drawer.getByRole('list', { name: 'Activités de la séance' }).getByRole('listitem').first();
  const noted = (await first.locator('.ssd-main strong').first().textContent())?.trim() ?? '';

  await first.getByRole('button', { name: /^Actions pour/ }).click();
  await page.getByRole('menuitem', { name: /Note pour l’élève/ }).click();
  await drawer.getByLabel('Votre note').fill(note);
  await drawer.getByRole('button', { name: 'Enregistrer la note' }).click();
  await expect(page.getByText(/^Note enregistrée : Nora la verra au-dessus de l’activité\.$/)).toBeVisible();
  await expect(drawer.getByText(note, { exact: false })).toBeVisible();

  // Une ressource du professeur, au début de cette séance.
  await drawer.getByRole('button', { name: 'Ajouter à cette séance' }).click();
  const add = page.getByRole('dialog', { name: 'Ajouter à cette séance' });
  await add.getByRole('radio', { name: 'Mes ressources' }).click();
  await add.getByText('Au marché : les quantités').click();
  await add.getByRole('button', { name: 'Ajouter à la séance' }).click();
  await add.getByRole('button', { name: 'Valider le nouveau planning' }).click();
  await expect(add).toBeHidden();
  await expect(drawer.getByRole('list', { name: 'Activités de la séance' }).getByText('Au marché : les quantités', { exact: true })).toBeVisible();
  await expect(drawer.getByText('Modifiée', { exact: true })).toBeVisible();

  // Côté élève : la séance est marquée, la ressource s'affiche, la note accompagne l'activité.
  await page.goto('/espace/planning?as=eleve-parcours');
  const modified = page.locator('.ld-session-row.is-modified').first();
  await expect(modified).toBeVisible();
  await expect(modified.getByText('Modifiée', { exact: true })).toBeVisible();
  await modified.click();
  await expect(page.getByText('Modifiée par votre professeur')).toBeVisible();
  const rail = page.getByRole('navigation', { name: 'Activités de la séance' });
  await rail.getByRole('button', { name: /Au marché : les quantités/ }).click();
  await expect(page.getByText('Ajoutée par votre professeur')).toBeVisible();
  await expect(page.getByText('Consigne du professeur')).toBeVisible();
  await expect(page.getByRole('img', { name: /Au marché/ })).toBeVisible();
  await page.getByRole('button', { name: 'C’est fait' }).click();
  await expect(page.getByText('Ressource terminée.')).toBeVisible();

  await rail.getByRole('button', { name: new RegExp(noted.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }).click();
  const box = page.getByRole('complementary', { name: 'Note de Marie Weber' });
  await expect(box).toContainText(note);
});

test('ressources : créer un lien, déposer un PDF ; une WebP animée est refusée avant l’envoi', async ({ page }) => {
  await page.goto('/espace/ressources?as=professeur&reset=1');
  await expect(page.getByRole('heading', { name: 'Ressources', level: 1 })).toBeVisible();
  await expect(page.locator('.res-row')).toHaveCount(5);

  await page.getByRole('button', { name: 'Nouvelle ressource' }).click();
  let editor = page.getByRole('dialog', { name: 'Nouvelle ressource' });
  await editor.getByRole('radio', { name: 'Lien' }).click();
  await editor.getByLabel('Titre').fill('Conjugaison : les verbes de modalité');
  await editor.getByLabel('Adresse du lien').fill('http://www.exemple.fr/modaux');
  await editor.getByRole('button', { name: 'Créer la ressource' }).click();
  await expect(editor.getByText('Collez une adresse qui commence par https://.')).toBeVisible();
  await editor.getByLabel('Adresse du lien').fill('https://www.exemple.fr/allemand/modaux');
  await editor.getByRole('button', { name: 'Créer la ressource' }).click();
  // EVO-126 : Marie Weber enseigne dans une école : sa ressource est partagée avec l'école par défaut.
  await expect(page.getByText('« Conjugaison : les verbes de modalité » est partagée avec votre école.')).toBeVisible();
  // La fiche de la nouvelle ressource s'ouvre (aperçu côté élève et actions).
  const detail = page.getByRole('dialog', { name: 'Conjugaison : les verbes de modalité' });
  await expect(detail.getByRole('link', { name: /Ouvrir le lien/ })).toHaveAttribute('href', 'https://www.exemple.fr/allemand/modaux');
  await detail.getByRole('button', { name: 'Fermer' }).click();
  await expect(page.locator('.res-row', { hasText: 'Conjugaison : les verbes de modalité' })).toBeVisible();

  await page.getByRole('button', { name: 'Nouvelle ressource' }).click();
  editor = page.getByRole('dialog', { name: 'Nouvelle ressource' });
  await editor.getByRole('radio', { name: 'Document' }).click();
  const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(2048, 32), Buffer.from('\n%%EOF\n')]);
  await editor.locator('input[type=file]').setInputFiles({ name: 'fiche-modaux.pdf', mimeType: 'application/pdf', buffer: pdf });
  await expect(editor.getByText('Fichier vérifié et déposé')).toBeVisible();

  // Contrat D1 : WebP animée refusée avec un message clair (contrôle de l'en-tête VP8X avant la réservation).
  await editor.getByRole('radio', { name: 'Image' }).click();
  const webp = Buffer.alloc(40);
  webp.write('RIFF', 0); webp.writeUInt32LE(32, 4); webp.write('WEBP', 8); webp.write('VP8X', 12); webp.writeUInt32LE(10, 16);
  webp[20] = 0x02; webp.writeUIntLE(99, 24, 3); webp.writeUIntLE(99, 27, 3);
  await editor.locator('input[type=file]').setInputFiles({ name: 'anime.webp', mimeType: 'image/webp', buffer: webp });
  await expect(editor.getByRole('alert')).toContainText('Les images WebP animées ne sont pas acceptées');

  // Retour au document : le PDF est déposé de nouveau puis la ressource créée.
  await editor.getByRole('radio', { name: 'Document' }).click();
  await editor.locator('input[type=file]').setInputFiles({ name: 'fiche-modaux.pdf', mimeType: 'application/pdf', buffer: pdf });
  await expect(editor.getByText('Fichier vérifié et déposé')).toBeVisible();
  await editor.getByLabel('Titre').fill('Fiche : les verbes de modalité');
  await editor.getByRole('button', { name: 'Créer la ressource' }).click();
  await page.getByRole('dialog', { name: 'Fiche : les verbes de modalité' }).getByRole('button', { name: 'Fermer' }).click();
  await expect(page.locator('.res-row', { hasText: 'Fiche : les verbes de modalité' })).toBeVisible();
  await expect(page.locator('.res-row')).toHaveCount(7);
});

test('cours proposé hors planning : la carte de l’accueil de l’élève, puis « C’est fait »', async ({ page }) => {
  await page.goto('/espace/eleves?as=professeur&reset=1');
  await page.getByRole('link', { name: 'Nora Lefèvre', exact: true }).click();
  await page.getByRole('tab', { name: /Parcours/ }).click();
  await page.getByRole('button', { name: /Proposer un cours/ }).first().click();
  const reco = page.getByRole('dialog', { name: 'Proposer un cours' });
  await reco.getByRole('radio', { name: 'Mes ressources' }).click();
  await reco.getByText('Écrire : mon week-end en cinq phrases').click();
  await reco.getByLabel(/Note pour l’élève/).fill('Pour vous entraîner au Perfekt, quand vous aurez un moment.');
  await reco.getByRole('button', { name: 'Proposer à l’élève' }).click();
  await expect(reco).toBeHidden();
  const card = page.getByRole('region', { name: 'Cours proposés' });
  await expect(card.getByText('Écrire : mon week-end en cinq phrases')).toBeVisible();
  await expect(card.getByText('Ouverte', { exact: true })).toBeVisible();

  await page.goto('/espace?as=eleve-parcours');
  const home = page.getByRole('region', { name: 'Proposé par votre professeur' });
  await expect(home.getByText('Écrire : mon week-end en cinq phrases')).toBeVisible();
  await expect(home.getByText(/sans effet sur votre planning/)).toBeVisible();
  await expect(home.getByText(/Perfekt/)).toBeVisible();
  await home.getByRole('button', { name: 'C’est fait' }).click();
  await expect(page.getByText(/^Bravo : « Écrire : mon week-end en cinq phrases » est fait\./)).toBeVisible();
  await expect(home.getByText('Écrire : mon week-end en cinq phrases')).toHaveCount(0);
});

test('390 px : panneau de séance plein écran, menu en feuille du bas, ressources sans débordement', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const drawer = await openSession(page);
  const box = await drawer.boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(389);
  await noHorizontalOverflow(page);

  await drawer.getByRole('button', { name: /^Actions pour/ }).first().click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  await expect.poll(async () => Math.round((await menu.boundingBox())?.y ?? 0) + Math.round((await menu.boundingBox())?.height ?? 0))
    .toBeGreaterThanOrEqual(840);
  for (const item of await menu.getByRole('menuitem').all()) {
    expect((await item.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(40);
  }
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(drawer).toBeVisible();

  await page.goto('/espace/ressources?as=professeur');
  await expect(page.getByRole('heading', { name: 'Ressources', level: 1 })).toBeVisible();
  await expect(page.locator('.res-row').first()).toBeVisible();
  await noHorizontalOverflow(page);
});

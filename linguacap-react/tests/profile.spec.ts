import { expect as baseExpect, test, type Page } from '@playwright/test';

// Profil modifiable (EVO-015) sur le simulateur (`npm run dev:mock`, port 5191) : nom et présentation, photo recadrée et
// réencodée sans métadonnées, retrait ; adresse e-mail avec double confirmation et mot de passe par Supabase Auth (simulé) ;
// préférences d'enseignement du professeur ; catégories d'avis ; retrait d'une photo par l'administration et photo vue
// par ceux qui voient déjà le profil ; affichage à 390 px.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });

/** Mot de passe initial des comptes du simulateur (`mockPassword`, mock-auth.ts). */
const MOCK_PASSWORD = 'Simulateur2026';
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/**
 * Image d'essai dessinée par le navigateur. `exif` : JPEG portant un segment APP1 « Exif » avec une fausse position GPS,
 * qui ne doit jamais quitter le navigateur.
 */
async function testImage(page: Page, width: number, height: number, exif = false) {
  const dataUrl = await page.evaluate(({ width, height, exif }) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d') as CanvasRenderingContext2D;
    const gradient = context.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, '#1f6bff');
    gradient.addColorStop(1, '#ff9f1c');
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);
    context.fillStyle = '#ffffff';
    context.beginPath();
    context.arc(width / 2, height / 2, Math.min(width, height) / 4, 0, Math.PI * 2);
    context.fill();
    return canvas.toDataURL(exif ? 'image/jpeg' : 'image/png', .92);
  }, { width, height, exif });
  let buffer = Buffer.from(dataUrl.split(',')[1], 'base64');
  if (exif) {
    const payload = Buffer.concat([Buffer.from('Exif\0\0MM\0*\0\0\0\x08', 'binary'), Buffer.from('GPS 48.8566N 2.3522E LINGUACAP-ESSAI')]);
    const length = Buffer.alloc(2);
    length.writeUInt16BE(payload.length + 2);
    buffer = Buffer.concat([buffer.subarray(0, 2), Buffer.from([0xff, 0xe1]), length, payload, buffer.subarray(2)]);
  }
  return { name: exif ? 'photo.jpg' : 'photo.png', mimeType: exif ? 'image/jpeg' : 'image/png', buffer };
}

test('élève : nom et présentation enregistrés, règles du nom et de la présentation, profil relu après rechargement', async ({ page }) => {
  await page.goto('/espace/profil?as=eleve-autonome&reset=1');
  await expect(page.getByRole('heading', { name: 'Mon profil', level: 1 })).toBeVisible();
  const hero = page.getByRole('region', { name: 'Votre carte de profil' });
  await expect(hero.getByText('Hugo Petit')).toBeVisible();
  await expect(hero.getByText('hugo.petit@exemple.fr')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Profil' })).toHaveAttribute('aria-selected', 'true');

  const name = page.getByLabel('Nom affiché');
  const save = page.getByRole('button', { name: 'Enregistrer', exact: true });
  await expect(save).toBeDisabled();
  await name.fill('H');
  await save.click();
  await expect(page.getByText('Le nom doit compter au moins 2 caractères.')).toBeVisible();
  await expect(name).toHaveAttribute('aria-invalid', 'true');

  const bio = page.getByLabel(/Présentation/);
  await bio.fill('x'.repeat(301));
  await expect(page.getByText('La présentation ne doit pas dépasser 300 caractères.')).toBeVisible();
  await expect(bio).toHaveAttribute('aria-invalid', 'true');

  await name.fill('  Hugo   Petit-Lambert ');
  await bio.fill('J’apprends l’allemand pour travailler à Vienne.');
  await save.click();
  await expect(page.getByRole('status').getByText('Votre profil est enregistré.')).toBeVisible();
  await expect(hero.getByText('Hugo Petit-Lambert')).toBeVisible();
  await expect(name).toHaveValue('Hugo Petit-Lambert');
  // Le cadre de l'espace (menu du compte) suit aussitôt.
  await expect(page.getByRole('button', { name: 'Compte de Hugo Petit-Lambert' })).toBeVisible();
  // Aperçu en direct : ce que voient le professeur et le correcteur.
  await expect(page.getByRole('region', { name: 'Aperçu' }).getByText('J’apprends l’allemand pour travailler à Vienne.')).toBeVisible();

  await page.goto('/espace/profil');
  await expect(page.getByLabel('Nom affiché')).toHaveValue('Hugo Petit-Lambert');
  await expect(page.getByLabel(/Présentation/)).toHaveValue('J’apprends l’allemand pour travailler à Vienne.');
});

test('photo : image trop petite refusée, recadrage et zoom, envoi réencodé en JPEG sans métadonnées, puis retrait', async ({ page }) => {
  await page.goto('/espace/profil?as=eleve-autonome&reset=1');
  const hero = page.getByRole('region', { name: 'Votre carte de profil' });
  await expect(hero.locator('img')).toHaveCount(0);
  await hero.getByRole('button', { name: 'Ajouter une photo' }).click();
  const drawer = page.getByRole('dialog', { name: 'Choisir une photo' });
  await expect(drawer.getByText(/la position GPS, l’appareil et la date de prise de vue ne sont pas envoyés/)).toBeVisible();

  const file = drawer.locator('input[type="file"]');
  await file.setInputFiles(await testImage(page, 100, 90));
  await expect(drawer.getByRole('alert')).toHaveText('Cette image est trop petite : 128 pixels de côté au minimum.');

  await file.setInputFiles(await testImage(page, 900, 600, true));
  const editor = page.getByRole('dialog', { name: 'Cadrer votre photo' });
  const frame = editor.getByRole('group', { name: 'Cadrage de la photo' });
  await expect(frame).toBeVisible();
  const zoom = editor.getByRole('slider', { name: 'Zoom' });
  await zoom.fill('2');
  await expect(zoom).toHaveAttribute('aria-valuetext', '200 %');
  await frame.focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('-');
  const box = await frame.boundingBox();
  if (box) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 40, box.y + box.height / 2 + 10, { steps: 4 });
    await page.mouse.up();
  }
  await expect(editor.getByRole('group', { name: 'Aperçus de la photo' }).locator('img')).toHaveCount(3);
  await editor.getByRole('button', { name: 'Enregistrer la photo' }).click();
  await expect(page.getByRole('status').getByText('Votre photo est enregistrée.')).toBeVisible();
  await expect(editor).toBeHidden();

  // Photo du profil : JPEG carré réencodé (≤ 512 px, ≥ 128 px), sans le segment EXIF ni la fausse position GPS.
  const photo = hero.locator('img');
  await expect(photo).toHaveAttribute('src', /^data:image\/jpeg;base64,/);
  const shape = await photo.evaluate((image: HTMLImageElement) => ({ width: image.naturalWidth, height: image.naturalHeight, src: image.src }));
  expect(shape.width).toBe(shape.height);
  expect(shape.width).toBeGreaterThanOrEqual(128);
  expect(shape.width).toBeLessThanOrEqual(512);
  const bytes = Buffer.from(shape.src.split(',')[1], 'base64').toString('binary');
  expect(bytes.startsWith('\xff\xd8')).toBe(true);
  expect(bytes).not.toContain('Exif');
  expect(bytes).not.toContain('LINGUACAP-ESSAI');
  // Le menu du compte montre la même photo.
  await expect(page.getByRole('button', { name: /^Compte de Hugo Petit/ }).locator('img')).toHaveAttribute('src', shape.src);

  await page.getByRole('button', { name: 'Retirer', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Retirer votre photo ?' });
  await confirm.getByRole('button', { name: 'Retirer la photo' }).click();
  await expect(page.getByRole('status').getByText('Votre photo est retirée.')).toBeVisible();
  await expect(hero.locator('img')).toHaveCount(0);
  await expect(hero.getByRole('button', { name: 'Ajouter une photo' })).toBeVisible();
});

test('adresse e-mail : contrôles, adresse déjà utilisée, attente de la double confirmation puis adresse confirmée', async ({ page }) => {
  await page.goto('/espace/profil?onglet=securite&as=eleve-autonome&reset=1');
  await expect(page.getByRole('tab', { name: 'Sécurité' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('adresse-actuelle')).toHaveText('hugo.petit@exemple.fr');

  await page.getByRole('button', { name: 'Changer d’adresse' }).click();
  const drawer = page.getByRole('dialog', { name: 'Changer d’adresse e-mail' });
  const address = drawer.getByLabel('Nouvelle adresse', { exact: true });
  const again = drawer.getByLabel('Confirmer la nouvelle adresse');
  const send = drawer.getByRole('button', { name: 'Envoyer les deux liens' });
  await address.fill('hugo.petit@exemple.fr');
  await again.fill('hugo.petit@exemple.fr');
  await send.click();
  await expect(drawer.getByRole('alert')).toHaveText('C’est déjà votre adresse actuelle.');
  await address.fill('hugo.nouveau@exemple.fr');
  await again.fill('hugo.nouvo@exemple.fr');
  await send.click();
  await expect(drawer.getByRole('alert')).toHaveText('Les deux saisies de la nouvelle adresse ne correspondent pas.');
  await address.fill('marie.weber@exemple.fr');
  await again.fill('marie.weber@exemple.fr');
  await send.click();
  await expect(drawer.getByRole('alert')).toHaveText('Cette adresse est déjà utilisée par un autre compte.');

  await address.fill('Hugo.Nouveau@exemple.fr');
  await again.fill('hugo.nouveau@exemple.fr');
  await send.click();
  await expect(drawer).toBeHidden();
  await expect(page.getByRole('status').getByText('Deux liens de confirmation vous ont été envoyés.')).toBeVisible();
  await expect(page.getByText('En attente de confirmation : hugo.nouveau@exemple.fr')).toBeVisible();
  // Rien ne change avant les deux confirmations, même après un rechargement.
  await page.goto('/espace/profil?onglet=securite');
  await expect(page.getByTestId('adresse-actuelle')).toHaveText('hugo.petit@exemple.fr');
  await expect(page.getByText('En attente de confirmation : hugo.nouveau@exemple.fr')).toBeVisible();

  // Retour du lien de confirmation (le simulateur valide alors les deux confirmations).
  await page.goto('/espace/profil?adresse=confirmee');
  await expect(page.getByText('Adresse confirmée')).toBeVisible();
  await expect(page.getByTestId('adresse-actuelle')).toHaveText('hugo.nouveau@exemple.fr');
  await expect(page.getByText(/En attente de confirmation/)).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Votre carte de profil' }).getByText('hugo.nouveau@exemple.fr')).toBeVisible();
  await expect(page).toHaveURL(/onglet=securite/);
  await expect(page).not.toHaveURL(/adresse=/);
});

test('mot de passe : actuel vérifié, règle de 10 caractères avec lettres et chiffres, déconnexion des autres appareils', async ({ page }) => {
  await page.goto('/espace/profil?onglet=securite&as=eleve-suivi&reset=1');
  await page.getByRole('button', { name: 'Changer de mot de passe' }).click();
  const drawer = page.getByRole('dialog', { name: 'Changer de mot de passe' });
  const current = drawer.getByLabel('Mot de passe actuel');
  const next = drawer.getByLabel('Nouveau mot de passe', { exact: true });
  const confirmation = drawer.getByLabel('Confirmer le nouveau mot de passe');
  const submit = drawer.getByRole('button', { name: 'Changer le mot de passe' });
  const rules = drawer.getByRole('list', { name: 'Règles du mot de passe' });

  await current.fill('mauvais-mot-de-passe');
  await next.fill('courtmot1');
  await confirmation.fill('courtmot1');
  await expect(rules.getByText('Au moins 10 caractères')).toContainText('à compléter');
  await expect(submit).toBeDisabled();
  await next.fill('motdepasselong');
  await confirmation.fill('motdepasselong');
  await expect(rules.getByText('Des lettres et des chiffres')).toContainText('à compléter');
  await expect(submit).toBeDisabled();

  await next.fill('Hamburg2027');
  await confirmation.fill('Hamburg2027');
  await expect(rules.locator('li.is-ok')).toHaveCount(4);
  await submit.click();
  await expect(drawer.getByRole('alert')).toHaveText('Le mot de passe actuel est incorrect.');

  await current.fill(MOCK_PASSWORD);
  await submit.click();
  await expect(drawer).toBeHidden();
  await expect(page.getByRole('status').getByText('Votre mot de passe est changé.')).toBeVisible();
  await expect(page.getByText('Mot de passe changé')).toBeVisible();

  // L'ancien mot de passe ne vaut plus.
  await page.getByRole('button', { name: 'Changer de mot de passe' }).click();
  await drawer.getByLabel('Mot de passe actuel').fill(MOCK_PASSWORD);
  await drawer.getByLabel('Nouveau mot de passe', { exact: true }).fill('Hamburg2028');
  await drawer.getByLabel('Confirmer le nouveau mot de passe').fill('Hamburg2028');
  await drawer.getByRole('button', { name: 'Changer le mot de passe' }).click();
  await expect(drawer.getByRole('alert')).toHaveText('Le mot de passe actuel est incorrect.');
  await drawer.getByRole('button', { name: 'Annuler' }).click();

  await page.getByRole('button', { name: 'Se déconnecter des autres appareils' }).click();
  await page.getByRole('dialog', { name: 'Se déconnecter des autres appareils ?' }).getByRole('button', { name: 'Déconnecter les autres appareils' }).click();
  await expect(page.getByRole('status').getByText('Vos autres appareils sont déconnectés.')).toBeVisible();
  // Cet appareil reste connecté.
  await expect(page.getByRole('heading', { name: 'Mon profil', level: 1 })).toBeVisible();
});

test('professeur : préférences d’enseignement modifiables, présentation unique de la carte, aperçu en direct', async ({ page }) => {
  await page.goto('/espace/profil?as=professeur&reset=1');
  const preview = page.getByRole('region', { name: 'Aperçu' });
  await expect(preview.getByText('Professeur d’allemand')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Votre carte de profil' }).locator('img')).toHaveCount(1);

  const teaching = page.getByRole('region', { name: 'Enseignement' });
  await expect(teaching.getByRole('group', { name: 'Langues enseignées' })).toBeVisible();
  const save = teaching.getByRole('button', { name: 'Enregistrer mes préférences' });
  await expect(save).toBeDisabled();
  await teaching.getByRole('checkbox', { name: /^B1/ }).check({ force: true });
  await teaching.getByRole('radio', { name: /Sous 3 jours|3 jours/ }).click();
  await expect(preview.getByText('B1', { exact: true })).toBeVisible();
  await expect(preview.getByText('Corrige sous 3 jours')).toBeVisible();
  await save.click();
  await expect(page.getByRole('status').getByText('Vos préférences d’enseignement sont enregistrées.')).toBeVisible();
  await expect(save).toBeDisabled();

  const bio = page.getByLabel(/Présentation/);
  await bio.fill('Professeure d’allemand, j’aime faire parler mes élèves dès la première séance.');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByRole('status').getByText('Votre profil est enregistré.')).toBeVisible();

  await page.goto('/espace/profil');
  await expect(page.getByRole('region', { name: 'Enseignement' }).getByRole('checkbox', { name: /^B1/ })).toBeChecked();
  await expect(page.getByRole('region', { name: 'Aperçu' }).getByText('Corrige sous 3 jours')).toBeVisible();

  // La carte « Votre professeur » de son élève porte la même présentation, avec la photo du professeur.
  await page.goto('/espace/contrat?as=eleve-parcours');
  const card = page.getByRole('region', { name: 'Votre professeur' });
  await expect(card.getByText('Professeure d’allemand, j’aime faire parler mes élèves dès la première séance.')).toBeVisible();
  await expect(card.locator('img')).toHaveCount(1);
});

test('notifications : une catégorie d’avis masquée reste masquée, les éléments à traiter restent affichés', async ({ page }) => {
  await page.goto('/espace/profil?onglet=notifications&as=eleve-suivi&reset=1');
  const toggles = page.getByRole('list', { name: 'Catégories d’avis' });
  const path = toggles.getByRole('switch', { name: /Parcours/ });
  await expect(path).toBeChecked();
  await path.click();
  await expect(page.getByRole('status').getByText('« Parcours » est masquée.')).toBeVisible();
  await expect(path).not.toBeChecked();
  await page.goto('/espace/profil?onglet=notifications');
  await expect(page.getByRole('list', { name: 'Catégories d’avis' }).getByRole('switch', { name: /Parcours/ })).not.toBeChecked();
  await expect(page.getByText('Toujours affichés')).toBeVisible();

  // Rappels automatiques (EVO-062) : l'élève peut les masquer comme les autres avis.
  const reminders = page.getByRole('list', { name: 'Catégories d’avis' }).getByRole('switch', { name: /Rappels/ });
  await expect(reminders).toBeChecked();
  await reminders.click();
  await expect(page.getByRole('status').getByText('« Rappels » est masquée.')).toBeVisible();
  await expect(reminders).not.toBeChecked();

  // Le professeur ne voit que les catégories qui le concernent (dont son point du jour, les réponses à ses avis, EVO-091,
  // les avis de son école, EVO-106, ceux de ses classes, EVO-120, et ses défis, EVO-138).
  await page.goto('/espace/profil?onglet=notifications&as=professeur');
  await expect(page.getByRole('list', { name: 'Catégories d’avis' }).getByRole('switch')).toHaveCount(9);
  await expect(page.getByRole('list', { name: 'Catégories d’avis' }).getByRole('switch', { name: /Jeux et défis/ })).toBeChecked();
  await expect(page.getByRole('list', { name: 'Catégories d’avis' }).getByRole('switch', { name: /^École/ })).toBeChecked();
  await expect(page.getByRole('list', { name: 'Catégories d’avis' }).getByRole('switch', { name: /^Classes/ })).toBeChecked();
  await expect(page.getByRole('list', { name: 'Catégories d’avis' }).getByRole('switch', { name: /Réponses à vos avis/ })).toBeChecked();
  await expect(page.getByRole('list', { name: 'Catégories d’avis' }).getByRole('switch', { name: /Rappels/ })).toBeChecked();
});

test('notifications sur cet appareil : activées, reprises par le compte connecté, puis désactivées (appareil simulé)', async ({ page }) => {
  await page.goto('/espace/profil?onglet=notifications&as=eleve-parcours&reset=1');
  const device = page.getByRole('switch', { name: /Notifications sur cet appareil/ });
  await expect(device).not.toBeChecked();
  await expect(page.getByText('Désactivées : vos avis restent dans la cloche de LinguaKlar.')).toBeVisible();
  await device.click();
  await expect(page.getByRole('status').getByText('Notifications activées sur cet appareil.')).toBeVisible();
  await expect(device).toBeChecked();
  await page.reload();
  await expect(page.getByRole('switch', { name: /Notifications sur cet appareil/ })).toBeChecked();

  // Autorisation déjà donnée (EVO-078) : comme une application, le compte qui ouvre son espace sur ce navigateur reprend
  // l'appareil ; l'autre le reprend à son retour.
  await page.goto('/espace/profil?onglet=notifications&as=professeur');
  await expect(page.getByRole('switch', { name: /Notifications sur cet appareil/ })).toBeChecked();

  await page.goto('/espace/profil?onglet=notifications&as=eleve-parcours');
  const again = page.getByRole('switch', { name: /Notifications sur cet appareil/ });
  await expect(again).toBeChecked();
  await again.click();
  await expect(page.getByRole('status').getByText('Notifications désactivées sur cet appareil.')).toBeVisible();
  await expect(again).not.toBeChecked();
  // Désactivées par ce compte : elles ne se rallument plus d'elles-mêmes pour lui.
  await page.reload();
  await expect(page.getByRole('switch', { name: /Notifications sur cet appareil/ })).not.toBeChecked();
});

test('administration : retrait de la photo d’un élève ; la photo n’apparaît qu’à ceux qui voient déjà le profil', async ({ page }) => {
  // Le professeur de Léa voit sa photo dans la liste de ses élèves.
  await page.goto('/espace/eleves?as=professeur&reset=1');
  await expect(page.getByRole('row', { name: /Léa Durand/ }).locator('img')).toHaveCount(1);

  await page.goto('/espace/utilisateurs?as=admin');
  await page.getByRole('button', { name: 'Ouvrir la fiche de Léa Durand' }).click();
  const sheet = page.getByRole('dialog', { name: 'Fiche de Léa Durand' });
  await expect(sheet.getByText('lea.durand@exemple.fr')).toBeVisible();
  await expect(sheet.getByText('J’apprends l’allemand pour rejoindre ma sœur à Hambourg l’an prochain.')).toBeVisible();
  await sheet.getByRole('button', { name: 'Retirer la photo' }).click();
  await page.getByRole('dialog', { name: 'Retirer cette photo ?' }).getByRole('button', { name: 'Retirer la photo' }).click();
  await expect(page.getByRole('status').getByText('Photo de Léa Durand retirée.')).toBeVisible();
  await expect(sheet.getByRole('heading', { name: 'Photo de profil' })).toHaveCount(0);

  // Léa retrouve ses initiales ; son professeur aussi, sans attendre aucune synchronisation.
  await page.goto('/espace/profil?as=eleve-suivi');
  await expect(page.getByRole('region', { name: 'Votre carte de profil' }).getByRole('button', { name: 'Ajouter une photo' })).toBeVisible();
  await page.goto('/espace/eleves?as=professeur');
  await expect(page.getByRole('row', { name: /Léa Durand/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Léa Durand/ }).locator('img')).toHaveCount(0);
});

test('390 px : les trois onglets et le recadrage tiennent sans défilement horizontal', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace/profil?as=professeur&reset=1');
  await expect(page.getByRole('heading', { name: 'Mon profil', level: 1 })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Enseignement' })).toBeVisible();
  await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(0);
  for (const tab of ['Sécurité', 'Notifications']) {
    await page.getByRole('tab', { name: tab }).click();
    await expect(page.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(0);
  }
  await page.getByRole('tab', { name: 'Profil' }).click();
  await page.getByRole('region', { name: 'Votre carte de profil' }).getByRole('button', { name: 'Changer ma photo' }).click();
  await page.locator('input[type="file"]').setInputFiles(await testImage(page, 640, 960));
  const frame = page.getByRole('group', { name: 'Cadrage de la photo' });
  await expect(frame).toBeVisible();
  const box = await frame.boundingBox();
  expect(box && box.width).toBeLessThanOrEqual(390);
  await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

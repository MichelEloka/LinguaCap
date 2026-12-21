import { expect as baseExpect, test, type Page } from '@playwright/test';

// Administration des certificats (EVO-108 à EVO-111) sur le simulateur (`npm run dev:mock`) : onglet « Certificats » de la
// page Utilisateurs (droit « Vérifier les certificats de langue ») avec les contrôles automatiques, le scan par son adresse
// de 60 secondes, le site officiel de l'organisme, la vérification et le refus motivé (le titulaire lit la réponse) ;
// retrait d'un certificat LinguaKarl par son code (page publique, titulaire prévenu) ; « À traiter » de la cloche ; sans le
// droit, ni onglet ni « À traiter », puis droit donné par le supra ; certificats dans la fiche d'un compte ; 390 px.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
const FIRST_LOAD = { timeout: 45_000 };
const INES = '00000000-0000-4000-8000-000000000301';

const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const bell = (page: Page) => page.getByRole('button', { name: /^Notifications/ });
const rows = (page: Page) => page.getByRole('list', { name: 'Certificats de langue' });

test('file à vérifier : contrôles, scan, site officiel, refus motivé puis vérification', async ({ page }) => {
  await page.goto('/espace?as=supra-admin&reset=1');
  await bell(page).click(FIRST_LOAD);
  const todo = page.getByRole('dialog', { name: 'Notifications' }).getByRole('list', { name: 'À traiter' });
  await expect(todo.getByRole('link', { name: /Certificats de langue à vérifier/ })).toContainText('2');
  await todo.getByRole('link', { name: /Certificats de langue à vérifier/ }).click();
  await expect(page).toHaveURL(/\/espace\/utilisateurs\?onglet=certificats/);
  await expect(page.getByRole('tab', { name: /Certificats/ })).toHaveAttribute('aria-selected', 'true');
  await expect(rows(page).getByRole('listitem')).toHaveCount(2);
  await expect(rows(page).getByRole('listitem').filter({ hasText: 'Olivier Marchand' })).toContainText('Contrôles sans alerte');
  await expect(rows(page).getByRole('listitem').filter({ hasText: 'Hugo Petit' })).toContainText('1 point à contrôler');

  // Hugo : certificat ancien (contrôle `issued_long_ago` d'Identités) ; scan affiché, site officiel ; refus sans motif impossible, puis motivé.
  await page.getByRole('button', { name: 'Examiner le certificat de Hugo Petit' }).click();
  const hugo = page.getByRole('dialog', { name: 'Certificat de Hugo Petit' });
  await expect(hugo).toContainText('Certificat délivré il y a plus de 15 ans : vérifiez qu’il est toujours reconnu.');
  await expect(hugo.getByRole('link', { name: 'Vérifier sur le site officiel' })).toHaveAttribute('href', 'https://www.goethe.de/verify');
  await expect(hugo.getByText('Saisissez le numéro et la date sur le service de vérification du Goethe-Institut.')).toBeVisible();
  await expect(hugo.getByRole('img', { name: 'Scan du certificat Goethe-Institut B1 de Hugo Petit' })).toBeVisible();
  await expect(hugo).toContainText('adresse valable 60 secondes');
  await hugo.getByRole('button', { name: 'Refuser…' }).click();
  await hugo.getByRole('button', { name: 'Refuser le certificat' }).click();
  await expect(hugo.getByRole('alert')).toHaveText('Indiquez le motif du refus.');
  await hugo.getByLabel('Motif du refus').fill('Le numéro GZB1-2009-004512 ne figure pas sur le service du Goethe-Institut.');
  await hugo.getByRole('button', { name: 'Refuser le certificat' }).click();
  await expect(page.getByRole('status').getByText('Certificat de Hugo Petit refusé : le motif lui est envoyé et le scan est effacé.')).toBeVisible();

  // Olivier : vérifié ; la file se vide, le filtre « Vérifiés » le montre.
  await page.getByRole('button', { name: 'Examiner le certificat de Olivier Marchand' }).click();
  const olivier = page.getByRole('dialog', { name: 'Certificat de Olivier Marchand' });
  await expect(olivier.getByText('Contrôles automatiques : rien à signaler')).toBeVisible();
  await olivier.getByRole('button', { name: 'Vérifier le certificat' }).click();
  await expect(page.getByRole('status').getByText('Certificat de Olivier Marchand vérifié : le scan est effacé.')).toBeVisible();
  await expect(page.getByText('Aucun certificat à vérifier')).toBeVisible();
  await page.getByLabel('État').selectOption('verified');
  await expect(rows(page).getByRole('listitem').filter({ hasText: 'Olivier Marchand' })).toContainText(/Vérifié le .+ par Hélène Vasseur/);

  // Olivier : certifié B1, il enseigne A1 et A2 ; la réponse est dans sa cloche.
  await page.goto('/espace/profil?onglet=certificats&as=professeur-a-verifier');
  const qualification = page.getByRole('status', { name: 'Qualification pour enseigner' });
  await expect(qualification).toContainText('Certifié B1', FIRST_LOAD);
  await expect(qualification.getByRole('listitem')).toHaveText(['A1', 'A2']);
  await bell(page).click();
  await expect(page.getByRole('dialog', { name: 'Notifications' }).getByText('Votre certificat est vérifié')).toBeVisible();
  await page.keyboard.press('Escape');

  // Hugo : refus et motif.
  await page.goto('/espace/profil?onglet=certificats&as=eleve-autonome');
  const refused = page.getByRole('article', { name: 'Certificat Goethe-Institut B1' });
  await expect(refused.getByText('Refusé', { exact: true })).toBeVisible(FIRST_LOAD);
  await expect(refused).toContainText('Motif : Le numéro GZB1-2009-004512 ne figure pas sur le service du Goethe-Institut.');
});

test('retrait d’un certificat LinguaKarl : motif obligatoire, page publique, titulaire prévenu', async ({ page }) => {
  await page.goto('/espace/utilisateurs?onglet=certificats&as=supra-admin&reset=1');
  const revoke = page.getByRole('region', { name: 'Retirer un certificat LinguaKarl' });
  await revoke.getByLabel('Code du certificat').fill('lk a2 9rtw 4hnc', FIRST_LOAD);
  await revoke.getByRole('button', { name: 'Rechercher' }).click();
  await expect(revoke).toContainText('Hugo Petit');
  await expect(revoke).toContainText('Valable');
  await revoke.getByRole('button', { name: 'Retirer ce certificat…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Retirer le certificat A2 de Hugo Petit' });
  await dialog.getByRole('button', { name: 'Retirer le certificat' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Indiquez le motif du retrait : il est affiché sur la page publique du certificat.');
  await dialog.getByLabel('Motif du retrait').fill('Erreur de délivrance : la copie d’écrit appartient à un autre candidat.');
  await dialog.getByRole('button', { name: 'Retirer le certificat' }).click();
  await expect(page.getByRole('status').getByText('Certificat LK-A2-9RTW-4HNC retiré : sa page de vérification l’indique désormais.')).toBeVisible();
  await expect(revoke).toContainText(/Retiré le .+ · Motif : Erreur de délivrance/);

  // Un code inconnu : message clair.
  await revoke.getByLabel('Code du certificat').fill('LK-B1-ZZZZ-ZZZZ');
  await revoke.getByRole('button', { name: 'Rechercher' }).click();
  await expect(revoke.getByRole('alert')).toHaveText('Aucun certificat ne porte ce code.');

  // Page publique : le retrait et son motif ; le titulaire voit son certificat retiré et l'avis.
  await page.goto('/certificat/LK-A2-9RTW-4HNC');
  await expect(page.getByText(/Erreur de délivrance : la copie d’écrit appartient à un autre candidat/)).toBeVisible(FIRST_LOAD);
  await page.goto('/espace/profil?onglet=certificats&as=eleve-autonome');
  await expect(page.getByRole('article', { name: 'Certificat A2' }).getByText('Retiré', { exact: true })).toBeVisible(FIRST_LOAD);
  await bell(page).click();
  await expect(page.getByRole('dialog', { name: 'Notifications' }).getByText('Votre certificat A2 a été retiré')).toBeVisible();
});

test('droit « Vérifier les certificats de langue » : sans lui, ni onglet ni « À traiter » ; donné par le supra, l’onglet apparaît', async ({ page }) => {
  await page.goto('/espace/utilisateurs?onglet=certificats&as=admin&reset=1');
  await expect(page.getByRole('tab', { name: 'Comptes' })).toHaveAttribute('aria-selected', 'true', FIRST_LOAD);
  await expect(page.getByRole('tab', { name: /^Certificats/ })).toHaveCount(0);
  await bell(page).click();
  const todo = page.getByRole('dialog', { name: 'Notifications' }).getByRole('list', { name: 'À traiter' });
  await expect(todo.getByRole('link').first()).toBeVisible();
  await expect(todo.getByRole('link', { name: /Certificats de langue à vérifier/ })).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.goto(`/espace/utilisateurs?as=supra-admin&fiche=${INES}`);
  const ines = page.getByRole('dialog', { name: 'Fiche de Inès Morel' });
  const right = ines.getByRole('group', { name: 'Droits · Certificats' }).getByRole('switch', { name: /^Vérifier les certificats de langue/ });
  await expect(right).not.toBeChecked(FIRST_LOAD);
  await right.click();
  await expect(page.getByText('Droit « Vérifier les certificats de langue » donné.')).toBeVisible();
  await page.goto('/espace/utilisateurs?onglet=certificats&as=admin');
  await expect(page.getByRole('tab', { name: /^Certificats/ })).toHaveAttribute('aria-selected', 'true', FIRST_LOAD);
  await expect(rows(page).getByRole('listitem')).toHaveCount(2);
});

test('fiche d’un compte : certificats visibles, retrait depuis la fiche ; 390 px sans débordement', async ({ page }) => {
  await page.goto('/espace/utilisateurs?as=supra-admin&reset=1&fiche=00000000-0000-4000-8000-000000000101');
  const sheet = page.getByRole('dialog', { name: 'Fiche de Hugo Petit' });
  const list = sheet.getByRole('list', { name: 'Certificats de Hugo Petit' });
  await expect(list.getByRole('listitem')).toHaveCount(2, FIRST_LOAD);
  await expect(list).toContainText('Certificat LinguaKarl B1');
  await expect(list).toContainText('LK-A2-9RTW-4HNC');
  await expect(list.getByRole('link', { name: 'Vérifier le certificat B1 de Hugo Petit' })).toHaveAttribute('href', '/certificat/LK-B1-4MZP-8TRC');
  await expect(list.getByRole('button', { name: 'Retirer le certificat A2 de Hugo Petit' })).toBeVisible();

  // Marie Weber : résumé vérifié de son certificat Goethe, jamais le numéro.
  await page.goto('/espace/utilisateurs?as=supra-admin&fiche=00000000-0000-4000-8000-000000000201');
  const marie = page.getByRole('dialog', { name: 'Fiche de Marie Weber' }).getByRole('list', { name: 'Certificats de Marie Weber' });
  await expect(marie).toContainText('Goethe-Institut B2', FIRST_LOAD);
  await expect(marie).toContainText('Obtenu en 2019');
  await expect(marie.getByText('Vérifié par LinguaKarl')).toBeVisible();
  await expect(marie).not.toContainText('GZB2');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace/utilisateurs?onglet=certificats&as=supra-admin');
  await expect(rows(page).getByRole('listitem')).toHaveCount(2, FIRST_LOAD);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Examiner le certificat de Hugo Petit' }).click();
  await expect(page.getByRole('dialog', { name: 'Certificat de Hugo Petit' }).getByRole('img')).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

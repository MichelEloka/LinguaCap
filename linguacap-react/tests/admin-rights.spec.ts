import { expect as baseExpect, test, type Page } from '@playwright/test';
import { actOnRefusal, defaultRights, effectiveRights, rightsChangeRefusal } from '../src/integration/admin-rights';

// Supra administrateur, chef administrateur et droits (EVO-069) sur le simulateur (`npm run dev:mock`, port 5191).
// Hélène Vasseur (`?as=supra-admin`) est supra administratrice ; Inès Morel (`?as=admin`) et Sarah Lemoine
// (`?as=admin-testeur`) sont administratrices sans rang. L'état du simulateur suit d'un compte à l'autre sans `reset`.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 90_000 });

const sheetOf = (page: Page, name: string) => page.getByRole('dialog', { name: `Fiche de ${name}` });
async function openSheet(page: Page, name: string) {
  await page.getByRole('button', { name: `Ouvrir la fiche de ${name}` }).click();
  await expect(sheetOf(page, name)).toBeVisible();
  return sheetOf(page, name);
}

test.describe('règles des droits', () => {
  const supra = { id: 's', role: 'admin', adminRank: 'super' as const };
  const chief = { id: 'c', role: 'admin', adminRank: 'chief' as const };
  const admin = { id: 'a', role: 'admin', adminRank: null };
  const learner = { id: 'l', role: 'learner', status: 'active' };

  test('droits par défaut, écarts et actions protégées', () => {
    expect(defaultRights('admin', null)).not.toContain('admins.delete');
    expect(defaultRights('admin', 'chief')).toContain('rights.manage');
    expect(defaultRights('learner', null)).toEqual(['invite']);
    expect(defaultRights('staff', null)).toEqual([]);
    expect(effectiveRights('learner', null, { invite: false })).toEqual([]);
    expect(effectiveRights('admin', 'super', { invite: false })).toContain('invite');
    expect(effectiveRights('admin', null, { 'admins.delete': true })).toContain('admins.delete');
    // Personne n'agit sur le supra ; le chef, seul le supra ; un administrateur sans rang n'agit pas sur ses pairs.
    expect(actOnRefusal({ ...chief, rights: defaultRights('admin', 'chief') }, supra, 'accounts.delete', 'admins.delete')).toMatch(/supra administrateur ne peut/);
    expect(actOnRefusal({ ...admin, rights: defaultRights('admin', null) }, chief, 'accounts.delete', 'admins.delete')).toMatch(/Seul le supra/);
    expect(actOnRefusal({ ...supra, rights: defaultRights('admin', 'super') }, chief, 'accounts.delete', 'admins.delete')).toBeNull();
    expect(actOnRefusal({ ...admin, rights: defaultRights('admin', null) }, { id: 'b', role: 'admin' }, 'accounts.delete', 'admins.delete'))
      .toMatch(/Supprimer des administrateurs/);
    expect(actOnRefusal({ ...admin, rights: defaultRights('admin', null) }, learner, 'accounts.delete', 'admins.delete')).toBeNull();
    expect(rightsChangeRefusal({ ...admin, rights: defaultRights('admin', null) }, learner)).toBeNull();
    expect(rightsChangeRefusal({ ...admin, rights: defaultRights('admin', null) }, { id: 'b', role: 'admin', status: 'active' }))
      .toMatch(/Gérer les droits des administrateurs/);
    expect(rightsChangeRefusal({ ...admin, rights: defaultRights('admin', null) }, { ...admin })).toMatch(/propres droits/);
  });
});

test('le supra administrateur voit tout le monde et personne ne le voit', async ({ page }) => {
  await page.goto('/espace/utilisateurs?as=supra-admin&reset=1');
  await expect(page.getByRole('button', { name: 'Ouvrir la fiche de Inès Morel' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Compte de Hélène Vasseur' })).toBeVisible();
  // Badge de rang (sa propre ligne : elle seule la voit).
  await expect(page.getByRole('row', { name: /Hélène Vasseur/ }).getByText('Supra administrateur')).toBeVisible();

  await page.goto('/espace/utilisateurs?as=admin');
  await expect(page.getByRole('button', { name: 'Ouvrir la fiche de Hugo Petit' })).toBeVisible();
  await expect(page.getByRole('row', { name: /Hélène Vasseur/ })).toHaveCount(0);
  await expect(page.getByText('Hélène Vasseur')).toHaveCount(0);
  // Sa fiche n'existe pas pour un autre administrateur.
  await page.goto('/espace/utilisateurs?as=admin&fiche=00000000-0000-4000-8000-000000000d01');
  await expect(page.getByRole('dialog', { name: 'Fiche du compte' }).getByRole('alert')).toContainText('Compte introuvable');
});

test('un administrateur sans rang n’agit pas sur un autre administrateur et retire le droit d’inviter d’un élève', async ({ page }) => {
  await page.goto('/espace/utilisateurs?as=admin&reset=1');
  const sarah = await openSheet(page, 'Sarah Lemoine');
  await expect(sarah.getByText('Il vous faut le droit « Désactiver des administrateurs ».')).toBeVisible();
  await expect(sarah.getByRole('button', { name: 'Désactiver le compte' })).toHaveCount(0);
  await expect(sarah.getByText('Il vous faut le droit « Supprimer des administrateurs ».')).toBeVisible();
  await expect(sarah.getByText('Il vous faut le droit « Gérer les droits des administrateurs ».')).toBeVisible();
  await expect(sarah.getByRole('switch', { name: /^Supprimer des administrateurs/ })).toBeDisabled();
  await sarah.getByRole('button', { name: 'Fermer' }).click();

  const lea = await openSheet(page, 'Léa Durand');
  const invite = lea.getByRole('switch', { name: /^Inviter/ });
  await expect(invite).toBeChecked();
  await invite.click();
  await expect(page.getByText('Droit « Inviter » retiré.')).toBeVisible();
  await expect(invite).not.toBeChecked();

  // Léa ne peut plus inviter de suiveur.
  await page.goto('/espace/profil?as=eleve-suivi&onglet=suiveurs');
  await expect(page.getByRole('button', { name: 'Inviter', exact: true })).toBeDisabled();

  // Rendu par l'administration.
  await page.goto('/espace/utilisateurs?as=admin');
  const again = await openSheet(page, 'Léa Durand');
  await again.getByRole('switch', { name: /^Inviter/ }).click();
  await expect(page.getByText('Droit « Inviter » donné.')).toBeVisible();
  await page.goto('/espace/profil?as=eleve-suivi&onglet=suiveurs');
  await expect(page.getByRole('button', { name: 'Inviter', exact: true })).toBeEnabled();
});

test('le supra nomme un chef administrateur, lui retire un droit, puis transfère son rôle', async ({ page }) => {
  await page.goto('/espace/utilisateurs?as=supra-admin&reset=1');
  const ines = await openSheet(page, 'Inès Morel');
  await ines.getByRole('button', { name: 'Nommer chef administrateur' }).click();
  await page.getByRole('dialog', { name: 'Nommer le chef administrateur ?' }).getByRole('button', { name: 'Nommer' }).click();
  await expect(page.getByText('Inès Morel est chef administrateur.')).toBeVisible();
  await expect(ines.getByText('Chef administrateur').first()).toBeVisible();
  // Le chef a par défaut tous les droits ; le supra lui retire la suppression des administrateurs.
  const deleteAdmins = ines.getByRole('switch', { name: /^Supprimer des administrateurs/ });
  await expect(deleteAdmins).toBeChecked();
  await deleteAdmins.click();
  await expect(page.getByText('Droit « Supprimer des administrateurs » retiré.')).toBeVisible();

  // Inès, chef : elle agit sur Sarah (désactivation) mais plus sur sa suppression.
  await page.goto('/espace/utilisateurs?as=admin');
  await expect(page.getByRole('row', { name: /Inès Morel/ }).getByText('Chef administrateur')).toBeVisible();
  const sarah = await openSheet(page, 'Sarah Lemoine');
  await expect(sarah.getByRole('button', { name: 'Désactiver le compte' })).toBeEnabled();
  await expect(sarah.getByText('Il vous faut le droit « Supprimer des administrateurs ».')).toBeVisible();
  await expect(page.getByRole('row', { name: /Hélène Vasseur/ })).toHaveCount(0);

  // Transfert à Sarah, confirmé par l'adresse d'Hélène.
  await page.goto('/espace/utilisateurs?as=supra-admin');
  const target = await openSheet(page, 'Sarah Lemoine');
  await target.getByRole('button', { name: 'Transférer mon rôle de supra administrateur' }).click();
  const confirm = page.getByRole('dialog', { name: 'Transférer votre rôle de supra administrateur ?' });
  await confirm.getByLabel('Votre adresse électronique, pour confirmer').fill('autre@exemple.fr');
  await confirm.getByRole('button', { name: 'Transférer' }).click();
  await expect(target.getByRole('alert')).toContainText('Saisissez votre adresse électronique');
  await target.getByRole('button', { name: 'Transférer mon rôle de supra administrateur' }).click();
  await confirm.getByLabel('Votre adresse électronique, pour confirmer').fill('helene.vasseur@exemple.fr');
  await confirm.getByRole('button', { name: 'Transférer' }).click();
  await expect(page.getByText('Sarah Lemoine est maintenant supra administrateur. Vous êtes chef administrateur.')).toBeVisible();
  // Hélène est chef ; Sarah, nouvelle supra, disparaît de sa liste ; Inès redevient administratrice.
  await expect(page.getByRole('row', { name: /Hélène Vasseur/ }).getByText('Chef administrateur')).toBeVisible();
  await expect(page.getByRole('row', { name: /Sarah Lemoine/ })).toHaveCount(0);
  await expect(page.getByRole('row', { name: /Inès Morel/ }).getByText('Chef administrateur')).toHaveCount(0);
});

import { expect as baseExpect, test, type Locator, type Page } from '@playwright/test';

// Pièces jointes de la messagerie (EVO-129) sur le simulateur : image (aperçu) et PDF envoyés sans texte, lus par
// l'autre participant ; type réel contrôlé (contenu qui ne correspond pas), 10 Mo au plus ; pièce jointe dans un groupe,
// retirée avec son message ; affichage à 390 px.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });

const GROUP = '00000000-0000-4000-8000-0000000a0001';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

const learnerThread = (page: Page) => page.getByRole('region', { name: 'Conversation avec Marie Weber' });
const fileInput = (region: Locator) => region.locator('input[type="file"]');
const chosen = (region: Locator) => region.getByRole('list', { name: 'Fichiers joints' });
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('image et PDF envoyés sans texte, aperçu et téléchargement chez le professeur', async ({ page }) => {
  await page.goto('/espace/messages?as=eleve-suivi&reset=1');
  const thread = learnerThread(page);
  await expect(thread.getByRole('button', { name: 'Joindre un fichier' })).toBeVisible();
  await fileInput(thread).setInputFiles([
    { name: 'tableau.png', mimeType: 'image/png', buffer: PNG },
    { name: 'fiche du module 4.pdf', mimeType: 'application/pdf', buffer: PDF },
  ]);
  await expect(chosen(thread).getByText(/^Prêt/)).toHaveCount(2);
  const send = thread.getByRole('button', { name: 'Envoyer' });
  await expect(send).toBeEnabled();
  await send.click();
  const message = thread.getByRole('article').filter({ has: page.getByRole('img', { name: 'tableau.png' }) });
  await expect(message.locator('time')).toBeVisible();
  await expect(message.getByRole('button', { name: 'Télécharger fiche du module 4.pdf' })).toBeVisible();
  await expect(chosen(thread)).toHaveCount(0);

  await page.goto('/espace/messages?as=professeur');
  const staff = page.getByRole('region', { name: 'Conversation avec Léa Durand' });
  await expect(staff.getByRole('img', { name: 'tableau.png' })).toBeVisible();
  await expect(staff.getByRole('button', { name: 'Télécharger fiche du module 4.pdf' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Conversations' }).getByText('Pièce jointe')).toBeVisible();
});

test('contrôle des fichiers : contenu qui ne correspond pas, plus de 10 Mo, retrait avant l’envoi', async ({ page }) => {
  await page.goto('/espace/messages?as=eleve-suivi&reset=1');
  const thread = learnerThread(page);
  await fileInput(thread).setInputFiles({ name: 'faux.png', mimeType: 'image/png', buffer: Buffer.from('Ceci est un texte, pas une image.') });
  await expect(chosen(thread).getByRole('alert')).toHaveText('Le contenu du fichier ne correspond pas à son type : choisissez un autre fichier.');
  await expect(thread.getByRole('button', { name: 'Envoyer' })).toBeDisabled();
  await fileInput(thread).setInputFiles({ name: 'film.mp3', mimeType: 'audio/mpeg', buffer: Buffer.alloc(10 * 1024 * 1024 + 1, 0xff) });
  await expect(chosen(thread).getByText('« film.mp3 » dépasse 10 Mo.')).toBeVisible();
  await chosen(thread).getByRole('button', { name: 'Retirer faux.png' }).click();
  await chosen(thread).getByRole('button', { name: 'Retirer film.mp3' }).click();
  await expect(chosen(thread)).toHaveCount(0);
});

test('groupe à 390 px : pièce jointe envoyée avec un texte, puis retirée avec son message', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/espace/messages?as=professeur&reset=1&groupe=${GROUP}`);
  const group = page.getByRole('region', { name: 'Groupe Groupe du jeudi' });
  await fileInput(group).setInputFiles({ name: 'consignes.pdf', mimeType: 'application/pdf', buffer: PDF });
  await expect(chosen(group).getByText(/^Prêt/)).toBeVisible();
  await group.getByRole('textbox', { name: 'Message' }).fill('Les consignes pour jeudi.');
  await group.getByRole('button', { name: 'Envoyer' }).click();
  const message = group.getByRole('article').filter({ hasText: 'Les consignes pour jeudi.' });
  await expect(message.getByRole('button', { name: 'Télécharger consignes.pdf' })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  await message.getByRole('button', { name: 'Actions sur le message de Marie Weber' }).click();
  await page.getByRole('menuitem', { name: 'Supprimer le message' }).click();
  await page.getByRole('dialog', { name: 'Supprimer ce message ?' }).getByRole('button', { name: 'Supprimer' }).click();
  await expect(group.getByRole('button', { name: 'Télécharger consignes.pdf' })).toHaveCount(0);
  await expect(group.getByText('Message supprimé')).toBeVisible();

  await page.goto(`/espace/messages?as=eleve-parcours&groupe=${GROUP}`);
  await expect(page.getByRole('region', { name: 'Groupe Groupe du jeudi' }).getByText('Message supprimé')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Télécharger consignes.pdf' })).toHaveCount(0);
});

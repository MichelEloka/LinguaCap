import { expect as baseExpect, test, type Locator, type Page } from '@playwright/test';

// Conversations en onglets (EVO-145) et messages de l'équipe LinguaKlar à tout compte (EVO-144), sur le simulateur :
// Nora (`eleve-parcours`, École des Tilleuls, groupe du jeudi), Marie Weber (`professeur`), Claire Durand (`suiveur`),
// Inès Morel (`admin`, droit « Écrire aux utilisateurs »), Sarah Lemoine (`admin-testeur`, sans ce droit), supra
// administratrice (`supra-admin`). Voir mock-exchanges.ts, mock-schools.ts et mock-admins.ts.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
// Plusieurs comptes et plusieurs pages par essai.
test.setTimeout(60_000);

const NORA = '00000000-0000-4000-8000-000000000105';
const WEBER = '00000000-0000-4000-8000-000000000201';
const CHLOE = '00000000-0000-4000-8000-00000000ec21';
const GROUP = '00000000-0000-4000-8000-0000000a0001';
const READ_ONLY = 'Vous lisez cette conversation sans y écrire : il faut le droit « Écrire aux utilisateurs ».';
type LiveWindow = typeof window & { linguacapRealtime?: { emit(signal: unknown): void; status(): string } };

const conversationTabs = (page: Page) => page.getByRole('tablist', { name: 'Conversations' });
const tab = (page: Page, name: 'Personnes' | 'Groupes' | 'École') => conversationTabs(page).getByRole('tab', { name: new RegExp(`^${name}`) });
const people = (page: Page) => page.getByRole('list', { name: 'Conversations' });
// Message enregistré (heure affichée à la place de « Envoi… ») : la page peut changer sans l'interrompre.
const sent = (region: Locator, text: string) => region.getByRole('article').filter({ hasText: text }).first().locator('time');
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function typing(page: Page, conversation: string, user: string) {
  await page.waitForFunction(() => (window as LiveWindow).linguacapRealtime?.status() === 'live');
  await page.evaluate(([where, who]) => (window as LiveWindow).linguacapRealtime?.emit({ kind: 'typing', conversation: where, user: who }),
    [conversation, user]);
}

test('élève : trois onglets et leurs non-lus, fil de l’école lu à l’ouverture, onglet par défaut', async ({ page }) => {
  // Marie Weber écrit dans le groupe du jeudi (tout y est lu au départ) : un non-lu pour Nora dans « Groupes ».
  await page.goto(`/espace/messages?as=professeur&reset=1&onglet=groupes&groupe=${GROUP}`);
  const weberGroup = page.getByRole('region', { name: 'Groupe Groupe du jeudi' });
  await weberGroup.getByRole('textbox', { name: 'Message' }).fill('Jeudi, on commence par le parfait.');
  await weberGroup.getByRole('button', { name: 'Envoyer' }).click();
  await expect(sent(weberGroup, 'Jeudi, on commence par le parfait.')).toBeVisible();

  await page.goto('/espace/messages?as=eleve-parcours');
  await expect(conversationTabs(page).getByRole('tab')).toHaveText([/^Personnes\s*\d/, /^Groupes\s*1$/, /^École\s*3$/]);
  // Des non-lus dans « Personnes » : la page s'ouvre sur cet onglet ; camarades, professeur, suiveur et équipe y sont.
  await expect(tab(page, 'Personnes')).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL(/onglet=personnes/);
  for (const name of [/^Marie Weber/, /^Anne Rousseau/, /^Chloé M\./, /^L’équipe LinguaKlar/]) {
    await expect(people(page).getByRole('button', { name })).toBeVisible();
  }

  // Fil de l'école : ses publications non lues comptent sur l'onglet, puis sont lues à l'ouverture.
  await tab(page, 'École').click();
  await expect(page).toHaveURL(/onglet=ecole/);
  await expect(page.getByRole('list', { name: 'Publications du fil' })).toBeVisible();
  await expect(tab(page, 'École')).toHaveText('École');
  await page.reload();
  await expect(tab(page, 'École')).toHaveText('École');

  // Toutes les personnes lues : la page s'ouvre sur « Groupes », le seul onglet qui a encore un non-lu.
  await page.goto('/espace/messages?onglet=personnes');
  // Chaque conversation lue avant d'ouvrir la suivante (ouverte et quittée aussitôt, ses messages n'ont pas été vus).
  for (const name of [/^Marie Weber/, /^Anne Rousseau/, /^Chloé M\./]) {
    const row = people(page).getByRole('button', { name });
    await row.click();
    await expect(row).not.toHaveAccessibleName(/non lu/);
  }
  await expect(people(page).getByRole('button', { name: /non lu/ })).toHaveCount(0);
  // La lecture de la dernière conversation s'enregistre un instant après le clic : on rouvre la page jusqu'à la voir.
  await expect(async () => {
    await page.goto('/espace/messages');
    await expect(tab(page, 'Groupes')).toHaveAttribute('aria-selected', 'true', { timeout: 4_000 });
  }).toPass({ timeout: 25_000 });
  await expect(page).toHaveURL(/onglet=groupes/);
  await expect(page.getByRole('region', { name: 'Groupe Groupe du jeudi' })).toBeVisible();
});

test('« … est en train d’écrire » à la place de l’heure dans la liste, puis l’heure revient', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace/messages?as=eleve-parcours&reset=1&onglet=personnes');
  const weber = people(page).getByRole('button', { name: /^Marie Weber/ });
  await expect(weber.locator('time')).toBeVisible();
  await typing(page, `${NORA}/teacher`, WEBER);
  await expect(weber).toHaveAccessibleName(/, est en train d’écrire$/);
  await expect(weber.getByText('est en train d’écrire…')).toBeVisible();
  await expect(weber.locator('time')).toHaveCount(0);
  // Camarade : même mention sur sa ligne.
  const chloe = people(page).getByRole('button', { name: /^Chloé M\./ });
  await typing(page, `peer:${CHLOE}`, CHLOE);
  await expect(chloe.getByText('est en train d’écrire…')).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  // Quelques secondes sans frappe : l'heure revient.
  await expect(weber.locator('time')).toBeVisible({ timeout: 12_000 });

  // Groupe : « Prénom écrit… » (ou « Quelqu’un écrit… » tant que le nom n'est pas lu).
  await tab(page, 'Groupes').click();
  const group = page.getByRole('list', { name: 'Groupes' }).getByRole('button', { name: /^Groupe Groupe du jeudi/ });
  await expect(group).toBeVisible();
  await typing(page, `group:${GROUP}`, WEBER);
  await expect(group.getByText(/^(Marie|Quelqu’un) écrit…$/)).toBeVisible();
});

test('adresse web cliquable dans un message, mot très long sans débordement à 390 px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/espace/messages?as=eleve-parcours&reset=1&onglet=personnes&fil=${NORA}%2Fteacher`);
  const thread = page.getByRole('region', { name: 'Conversation avec Marie Weber' });
  const text = 'Voici la fiche (https://linguaklar.emichfer.org/espace/bibliotheque?niveau=a2). '
    + 'Donaudampfschifffahrtsgesellschaftskapitänsmützenabzeichenherstellungsvorschriften !';
  await thread.getByRole('textbox', { name: 'Message' }).fill(text);
  await thread.getByRole('button', { name: 'Envoyer' }).click();
  const link = thread.getByRole('link', { name: 'https://linguaklar.emichfer.org/espace/bibliotheque?niveau=a2' });
  await expect(link).toHaveAttribute('href', 'https://linguaklar.emichfer.org/espace/bibliotheque?niveau=a2');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', /noopener/);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

test('administration : « Nouveau message » à un professeur, réponse du professeur dans « L’équipe LinguaKlar »', async ({ page }) => {
  await page.goto('/espace/messages?as=admin&reset=1');
  await page.getByRole('button', { name: 'Nouveau message' }).click();
  const picker = page.getByRole('dialog', { name: 'Nouveau message' });
  // Les administrateurs ne sont pas proposés : ils font partie de l'équipe.
  await expect(picker.getByRole('button', { name: /^Sarah Lemoine/ })).toHaveCount(0);
  await picker.getByRole('radio', { name: 'Professeurs' }).click();
  await expect(picker.getByRole('button', { name: /^Nora Lefèvre/ })).toHaveCount(0);
  await picker.getByRole('searchbox').fill('weber');
  await picker.getByRole('button', { name: /^Marie Weber/ }).click();
  await expect(picker).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`onglet=personnes&fil=${WEBER}%2Fteam`));
  const staffThread = page.getByRole('region', { name: 'Conversation avec Marie Weber' });
  await expect(staffThread.getByText('Professeur · échange avec l’équipe LinguaKlar')).toBeVisible();
  const note = 'Bonjour Marie, pouvez-vous relire la séance 12 du parcours A2 ?';
  await staffThread.getByRole('textbox', { name: 'Message' }).fill(note);
  await staffThread.getByRole('button', { name: 'Envoyer' }).click();
  await expect(sent(staffThread, note)).toBeVisible();

  // Le professeur : non-lu dans la cloche, message signé « L’équipe LinguaKlar », réponse.
  await page.goto('/espace?as=professeur');
  await page.getByRole('button', { name: /^Notifications/ }).click();
  await expect(page.getByRole('dialog', { name: 'Notifications' }).getByRole('link', { name: /Messages non lus/ })).toBeVisible();
  await page.goto('/espace/messages?as=professeur&onglet=personnes');
  await people(page).getByRole('button', { name: /^L’équipe LinguaKlar/ }).click();
  const teacherThread = page.getByRole('region', { name: 'Conversation avec L’équipe LinguaKlar' });
  await expect(teacherThread.getByRole('article').filter({ hasText: note }).getByText('L’équipe LinguaKlar')).toBeVisible();
  const answer = 'Avec plaisir, je la relis ce soir.';
  await teacherThread.getByRole('textbox', { name: 'Message' }).fill(answer);
  await teacherThread.getByRole('button', { name: 'Envoyer' }).click();
  await expect(sent(teacherThread, answer)).toBeVisible();

  // L'administration lit la réponse ; « Lu » sous son message.
  await page.goto(`/espace/messages?as=admin&onglet=personnes&fil=${WEBER}%2Fteam`);
  const again = page.getByRole('region', { name: 'Conversation avec Marie Weber' });
  await expect(again.getByText(answer)).toBeVisible();
});

test('administration : « Écrire » depuis la fiche d’un compte et depuis la fiche d’un élève', async ({ page }) => {
  await page.goto('/espace/utilisateurs?as=admin&reset=1');
  await page.getByRole('button', { name: 'Ouvrir la fiche de Marie Weber' }).click();
  await page.getByRole('dialog', { name: 'Fiche de Marie Weber' }).getByRole('link', { name: 'Écrire' }).click();
  await expect(page).toHaveURL(new RegExp(`/espace/messages\\?onglet=personnes&fil=${WEBER}%2Fteam`));
  await expect(page.getByRole('region', { name: 'Conversation avec Marie Weber' })
    .getByText('Bonjour Marie, merci pour vos corrections rapides cette semaine.', { exact: false })).toBeVisible();

  await page.goto(`/espace/eleves/${NORA}?as=admin`);
  await page.getByRole('button', { name: 'Écrire', exact: true }).click();
  await expect(page).toHaveURL(/onglet=messages/);
  await expect(page.getByRole('radiogroup', { name: 'Fil affiché' }).getByRole('radio', { name: 'Équipe' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeFocused();
});

test('sans le droit « Écrire aux utilisateurs » : lecture seule, puis droit donné par le supra', async ({ page }) => {
  await page.goto('/espace/messages?as=admin-testeur&reset=1');
  await expect(page.getByText('en lecture : il faut le droit « Écrire aux utilisateurs » pour y répondre.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Nouveau message' })).toHaveCount(0);
  await people(page).getByRole('button', { name: /^Marie Weber/ }).click();
  const thread = page.getByRole('region', { name: 'Conversation avec Marie Weber' });
  await expect(thread.getByText(READ_ONLY)).toBeVisible();
  await expect(thread.getByRole('textbox', { name: 'Message' })).toHaveCount(0);
  await page.goto('/espace/utilisateurs?as=admin-testeur');
  await page.getByRole('button', { name: 'Ouvrir la fiche de Marie Weber' }).click();
  await expect(page.getByRole('dialog', { name: 'Fiche de Marie Weber' }).getByRole('link', { name: 'Écrire' })).toHaveCount(0);

  // Le supra donne le droit à Sarah : « Nouveau message » apparaît.
  await page.goto('/espace/utilisateurs?as=supra-admin');
  await page.getByRole('button', { name: 'Ouvrir la fiche de Sarah Lemoine' }).click();
  const sarah = page.getByRole('dialog', { name: 'Fiche de Sarah Lemoine' });
  const right = sarah.getByRole('switch', { name: /^Écrire aux utilisateurs/ });
  await expect(right).not.toBeChecked();
  await right.click();
  await expect(page.getByText('Droit « Écrire aux utilisateurs » donné.')).toBeVisible();
  await page.goto('/espace/messages?as=admin-testeur');
  await expect(page.getByRole('button', { name: 'Nouveau message' })).toBeVisible();
});

test('suiveur : la conversation de l’équipe LinguaKlar à côté de ses fils, réponse', async ({ page }) => {
  await page.goto('/espace/messages?as=suiveur&reset=1');
  await people(page).getByRole('button', { name: /^L’équipe LinguaKlar/ }).click();
  const thread = page.getByRole('region', { name: 'Conversation avec L’équipe LinguaKlar' });
  await expect(thread.getByText('la synthèse de la semaine de Léa arrive désormais le lundi', { exact: false })).toBeVisible();
  await thread.getByRole('textbox', { name: 'Message' }).fill('Merci, c’est noté.');
  await thread.getByRole('button', { name: 'Envoyer' }).click();
  await expect(thread.getByText('Merci, c’est noté.')).toBeVisible();
  // Une seule section : pas d'onglets pour le suiveur.
  await expect(conversationTabs(page)).toHaveCount(0);
});

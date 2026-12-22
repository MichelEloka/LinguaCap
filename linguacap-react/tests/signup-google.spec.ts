import { expect as baseExpect, test, type Page } from '@playwright/test';

// Lot 2 de l'inscription sur le simulateur (`npm run dev:mock`, port 5191) :
// - EVO-097 : « S'inscrire avec Google » puis « Terminez votre inscription » (profil, langue, nom, 15 ans, textes) ; la
//   session Google simulée (`google-nouveau`) n'a pas de compte tant que l'inscription n'est pas terminée ;
// - EVO-095 : accès immédiat, réglé dans la carte « Ouverture des inscriptions » avec le droit délégable « Régler l'accès
//   immédiat » ; coupé, le compte attend la validation ; la demande d'un compte déjà ouvert reste à examiner ;
// - EVO-096 : « Téléphone vérifié obligatoire », réservé au supra et au chef administrateur.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
const FIRST_LOAD = { timeout: 45_000 };
test.describe.configure({ timeout: 120_000 });

const INES = '00000000-0000-4000-8000-000000000301';

/** Visiteur sans session : la session simulée est fermée à chaque page, sauf `?as=<rôle>`. */
async function asVisitor(page: Page) {
  await page.addInitScript(() => {
    if (!/[?&]as=/.test(window.location.search) && !window.sessionStorage.getItem('test.google')) {
      window.sessionStorage.setItem('linguacap-mock-sortie', '1');
    }
  });
}

async function openingCard(page: Page, as: string) {
  await page.goto(`/espace/utilisateurs?onglet=demandes&as=${as}`);
  const card = page.locator('section.acct-opening');
  await expect(card.getByRole('heading', { name: 'Ouverture des inscriptions' })).toBeVisible(FIRST_LOAD);
  return card;
}

/** Inscription avec Google depuis /inscription, jusqu'à « Terminez votre inscription ». */
async function signUpWithGoogle(page: Page) {
  await page.goto('/inscription');
  await expect(page.getByRole('heading', { name: 'Créer un compte', level: 1 })).toBeVisible(FIRST_LOAD);
  // La session Google ouverte doit survivre aux pages suivantes (le visiteur est sinon déconnecté à chaque page).
  await page.evaluate(() => window.sessionStorage.setItem('test.google', '1'));
  await page.getByRole('button', { name: 'S’inscrire avec Google' }).click();
  await expect(page.getByRole('heading', { name: 'Terminez votre inscription', level: 1 })).toBeVisible(FIRST_LOAD);
  await expect(page.getByText('zoe.bernard@gmail.exemple')).toBeVisible();
}

test('Google, accès immédiat : l’inscription se termine après Google et l’espace s’ouvre aussitôt', async ({ page }) => {
  await asVisitor(page);
  await page.goto('/?reset=1');
  await page.goto('/inscription');
  await expect(page.getByText('Quelques informations, et votre espace s’ouvre dès votre adresse confirmée.')).toBeVisible(FIRST_LOAD);
  await signUpWithGoogle(page);
  await expect(page.getByText('Votre adresse est vérifiée par Google. Quelques informations, et votre espace s’ouvre aussitôt.')).toBeVisible();

  // Champs obligatoires, comme le formulaire d'inscription.
  await page.getByRole('button', { name: 'Terminer mon inscription' }).click();
  await expect(page.getByText('Choisissez votre profil.')).toBeVisible();
  await expect(page.getByText('L’inscription est réservée aux personnes de 15 ans ou plus.')).toBeVisible();
  await page.getByRole('radio', { name: /J’apprends une langue/ }).check();
  await page.getByRole('radio', { name: /^Allemand/ }).check();
  await page.getByLabel('Nom affiché').fill('Zoé Bernard');
  await page.getByRole('checkbox', { name: /conditions d’utilisation/ }).check();
  await page.getByRole('checkbox', { name: /politique de confidentialité/ }).check();
  await page.getByRole('checkbox', { name: /J’ai au moins 15 ans/ }).check();
  await page.getByRole('button', { name: 'Terminer mon inscription' }).click();

  // Compte ouvert aussitôt : l'accueil de l'élève (précédé, s'il le faut, de la langue de l'interface).
  const welcome = page.getByRole('dialog', { name: 'Accueil de l’élève' });
  const language = page.getByRole('heading', { name: 'Choisissez votre langue' });
  await expect(welcome.or(language)).toBeVisible(FIRST_LOAD);
  if (await language.isVisible()) await page.getByRole('button', { name: /^Français/ }).click();
  await expect(welcome).toBeVisible(FIRST_LOAD);
  await expect(page.getByRole('heading', { name: 'Terminez votre inscription' })).toHaveCount(0);

  // L'administration voit la demande, compte déjà ouvert, venue de Google ; la validation clôt l'examen.
  await page.evaluate(() => window.sessionStorage.removeItem('test.google'));
  await page.goto('/espace/utilisateurs?onglet=demandes&as=admin');
  const request = page.getByRole('button', { name: 'Examiner la demande de Zoé Bernard' });
  await expect(request).toBeVisible(FIRST_LOAD);
  await expect(request.getByText('Compte déjà ouvert')).toBeVisible();
  await expect(request.getByText('Google')).toBeVisible();
  await request.click();
  const sheet = page.getByRole('dialog', { name: 'Demande de Zoé Bernard' });
  await expect(sheet.getByText('Compte déjà ouvert par l’accès immédiat')).toBeVisible();
  await expect(sheet.getByText('Vérifiée par Google')).toBeVisible();
  await expect(sheet.getByText('Le compte est déjà ouvert : la validation clôt l’examen, sans rien changer pour la personne.')).toBeVisible();
});

test('accès immédiat coupé par le supra : la page d’inscription l’annonce et le compte Google attend la validation', async ({ page }) => {
  await asVisitor(page);
  await page.goto('/?reset=1');
  const card = await openingCard(page, 'supra-admin');
  const immediate = card.getByRole('switch', { name: /^Accès immédiat/ });
  await expect(immediate).toBeChecked();
  await immediate.click();
  await expect(page.getByText('Accès immédiat coupé : les nouveaux comptes attendent votre validation.')).toBeVisible();
  await expect(immediate).not.toBeChecked();
  await expect(card.getByText('Coupé : chaque compte attend votre validation avant de s’ouvrir')).toBeVisible();

  await page.goto('/inscription');
  await expect(page.getByText('Quelques informations, puis l’équipe valide votre demande avant d’ouvrir votre compte.')).toBeVisible(FIRST_LOAD);
  await signUpWithGoogle(page);
  await page.getByRole('radio', { name: /J’enseigne/ }).check();
  await page.getByRole('checkbox', { name: /^Allemand/ }).check();
  await page.getByLabel('Nom affiché').fill('Zoé Bernard');
  await page.getByLabel('Présentation').fill('Professeure d’allemand depuis huit ans, j’accompagne des adultes vers le B1.');
  await page.getByRole('checkbox', { name: /conditions d’utilisation/ }).check();
  await page.getByRole('checkbox', { name: /politique de confidentialité/ }).check();
  await page.getByRole('checkbox', { name: /J’ai au moins 15 ans/ }).check();
  await page.getByRole('button', { name: 'Terminer mon inscription' }).click();
  await expect(page.getByRole('heading', { name: 'Votre demande est entre les mains de l’équipe', level: 1 })).toBeVisible(FIRST_LOAD);
});

test('droits : l’accès immédiat se délègue, le téléphone obligatoire reste au supra et au chef', async ({ page }) => {
  await page.goto('/espace/utilisateurs?onglet=demandes&as=admin&reset=1');
  const card = page.locator('section.acct-opening');
  await expect(card.getByRole('heading', { name: 'Ouverture des inscriptions' })).toBeVisible(FIRST_LOAD);
  await expect(card.getByRole('switch', { name: /^Accès immédiat/ })).toBeDisabled();
  await expect(card.getByRole('switch', { name: /^Téléphone vérifié obligatoire/ })).toBeDisabled();
  await expect(card.getByText('L’accès immédiat se règle avec le droit « Régler l’accès immédiat », que le supra ou le chef administrateur peut vous donner.')).toBeVisible();
  await expect(card.getByText('Seul le supra ou le chef administrateur rend le téléphone obligatoire.')).toBeVisible();

  await page.goto(`/espace/utilisateurs?as=supra-admin&fiche=${INES}`);
  const ines = page.getByRole('dialog', { name: 'Fiche de Inès Morel' });
  const right = ines.getByRole('switch', { name: /^Régler l’accès immédiat/ });
  await expect(right).not.toBeChecked(FIRST_LOAD);
  await right.click();
  await expect(page.getByText('Droit « Régler l’accès immédiat » donné.')).toBeVisible();

  const granted = await openingCard(page, 'admin');
  await expect(granted.getByText(/^L’accès immédiat se règle avec le droit/)).toHaveCount(0);
  await granted.getByRole('switch', { name: /^Accès immédiat/ }).click();
  await expect(page.getByText('Accès immédiat coupé : les nouveaux comptes attendent votre validation.')).toBeVisible();
  // Le droit d'accès immédiat ne donne pas celui d'ouvrir ou de fermer les inscriptions.
  await expect(granted.getByRole('switch', { name: /^Élèves/ })).toBeDisabled();
  await expect(granted.getByRole('switch', { name: /^Téléphone vérifié obligatoire/ })).toBeDisabled();
});

test('connexion : bouton Google et refus expliqué au retour de Google', async ({ page }) => {
  await asVisitor(page);
  await page.goto('/connexion?reset=1&retour=google&error=access_denied&error_code=signup_disabled&error_description=Signups+not+allowed+for+this+instance');
  await expect(page.getByRole('button', { name: 'Se connecter avec Google' })).toBeVisible(FIRST_LOAD);
  await expect(page.getByText('Ce compte Google n’est pas encore inscrit à LinguaKlar : créez votre compte avec votre adresse e-mail.')).toBeVisible();
  await page.goto('/connexion?error=access_denied');
  await expect(page.getByText('La connexion avec Google a été annulée.')).toBeVisible(FIRST_LOAD);
});

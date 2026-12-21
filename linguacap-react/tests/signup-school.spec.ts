import { expect as baseExpect, test, type Page } from '@playwright/test';

// Inscription et écoles (EVO-098) sur le simulateur (`npm run dev:mock`) : étape « profil » à choix expliqués (élève seul,
// avec son école, avec un professeur ; professeur indépendant, qui crée son école, qui la rejoint), école trouvée par son
// nom (`GET /public/schools?q=`) ou son code (`GET /public/schools/code/{code}`), intention `school` envoyée avec la
// demande (e-mail) ou la fin d'inscription (Google), messages du service affichés tels quels ; accord d'analyse
// facultatif (`analyticsConsent`), décoché, puis interrupteur dans « Mon profil › Préférences ».
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
const FIRST_LOAD = { timeout: 45_000 };
test.describe.configure({ timeout: 120_000 });

const TILLEULS = '00000000-0000-4000-8000-00000000ec01';
const WEBER = '00000000-0000-4000-8000-000000000201';
const SENT = 'Si cette adresse peut être utilisée, vous allez recevoir un e-mail pour confirmer votre adresse et choisir votre mot de passe.';

type Intent = { email: string; role: string; intent: Record<string, unknown> | null; analyticsConsent: boolean };
type MockState = {
  users: { id: string; displayName: string; teacherId?: string | null }[];
  extensions: Record<string, unknown> & {
    'school-admin': { signupIntents: Intent[]; schools: { id: string; name: string; members: { profileId: string; role: string; status: string; referentId: string | null }[] }[] };
    'analytics-consent'?: Record<string, { granted: boolean }>;
  };
};

/** Visiteur sans session : la session simulée est fermée à chaque page, sauf `?as=<rôle>` ou une session Google de test. */
async function asVisitor(page: Page) {
  await page.addInitScript(() => {
    if (!/[?&]as=/.test(window.location.search) && !window.sessionStorage.getItem('test.google')) {
      window.sessionStorage.setItem('linguacap-mock-sortie', '1');
    }
  });
}

const mockState = (page: Page) => page.evaluate(() => (window as unknown as { linguacapMock: { state: () => MockState } }).linguacapMock.state());
const lastIntent = async (page: Page) => (await mockState(page)).extensions['school-admin'].signupIntents.at(-1);

async function openSignup(page: Page) {
  await page.goto('/inscription');
  await expect(page.getByRole('heading', { name: 'Créer un compte', level: 1 })).toBeVisible(FIRST_LOAD);
}

/** Étapes « langue » et « vous » d'un élève, jusqu'au récapitulatif. */
async function learnerDetails(page: Page, name: string, email: string) {
  await page.getByRole('button', { name: /Continuer/ }).click();
  await page.getByRole('radio', { name: /^Allemand/ }).check();
  await page.getByRole('button', { name: /Continuer/ }).click();
  await page.getByLabel('Nom affiché').fill(name);
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByRole('button', { name: /Continuer/ }).click();
}

async function acceptTerms(page: Page) {
  for (const name of [/J’accepte les conditions/, /J’ai lu la politique/, /J’ai au moins 15 ans/]) await page.getByRole('checkbox', { name }).check();
}

test('élève par e-mail : chemins expliqués, école trouvée par son nom, accord d’analyse facultatif envoyé avec la demande', async ({ page }) => {
  await asVisitor(page);
  await page.goto('/?reset=1');
  await openSignup(page);
  await page.getByRole('radio', { name: /J’apprends une langue/ }).check();

  // Trois chemins, chacun expliqué ; « Seul, à mon rythme » par défaut.
  await expect(page.getByRole('group', { name: 'Comment allez-vous apprendre ?' })).toBeVisible();
  await expect(page.getByRole('radio', { name: /^Seul, à mon rythme/ })).toBeChecked();
  await expect(page.getByText('Un parcours personnalisé, en autonomie. Vous pourrez rejoindre une école ou choisir un professeur plus tard.')).toBeVisible();
  await page.getByRole('radio', { name: /^Avec un professeur/ }).check();
  await expect(page.getByText('Un professeur vous a invité ?')).toBeVisible();

  // Avec son école : choix obligatoire, recherche par nom (2 lettres au moins), écoles actives et visibles seulement.
  await page.getByRole('radio', { name: /^Avec mon école/ }).check();
  await page.getByRole('button', { name: /Continuer/ }).click();
  await expect(page.getByText('Choisissez votre école dans la liste.')).toBeVisible();
  const search = page.getByLabel('Nom de votre école');
  await search.fill('institut');
  await expect(page.getByText('Aucune école trouvée sous ce nom. Vérifiez l’orthographe, ou demandez son code à votre professeur.')).toBeVisible();
  await search.fill('tilleul');
  const tilleuls = page.getByRole('radio', { name: /^École des Tilleuls/ });
  await expect(tilleuls).toBeVisible();
  await tilleuls.check();
  await expect(page.getByText('École choisie : École des Tilleuls')).toBeVisible();

  await learnerDetails(page, 'Camille Roux', 'camille.roux@exemple.fr');
  await expect(page.locator('.acct-recap')).toContainText('Demande pour rejoindre École des Tilleuls');

  // L'accord d'analyse est facultatif et décoché ; la demande part sans lui, puis avec lui.
  const analytics = page.getByRole('checkbox', { name: /J’accepte que mon utilisation soit analysée pour améliorer LinguaKarl/ });
  await expect(analytics).not.toBeChecked();
  await expect(page.getByText('Facultatif. Sans votre accord, votre compte est exclu des statistiques de LinguaKarl.', { exact: false })).toBeVisible();
  await acceptTerms(page);
  await analytics.check();
  await page.getByRole('button', { name: 'Envoyer ma demande' }).click();
  await expect(page.getByText(SENT)).toBeVisible();
  expect(await lastIntent(page)).toMatchObject({
    email: 'camille.roux@exemple.fr', role: 'learner', intent: { action: 'join', schoolId: TILLEULS }, analyticsConsent: true,
  });
});

test('élève par e-mail avec un code : code inconnu expliqué, code valide accepté avec tirets et minuscules', async ({ page }) => {
  await asVisitor(page);
  await page.goto('/?reset=1');
  await openSignup(page);
  await page.getByRole('radio', { name: /J’apprends une langue/ }).check();
  await page.getByRole('radio', { name: /^Avec mon école/ }).check();
  await page.getByRole('group', { name: 'Comment allez-vous apprendre ?' }).waitFor();
  await page.getByRole('radio', { name: 'Avec un code' }).click();

  const code = page.getByLabel('Code de votre école');
  await code.fill('ZZZZ9999');
  await page.getByRole('button', { name: /Continuer/ }).click();
  // Message du service, tel quel.
  await expect(page.getByText('Code inconnu.', { exact: true })).toBeVisible();
  await code.fill('deut-sch2');
  await expect(page.getByText('Vous rejoindrez École des Tilleuls dès l’ouverture de votre compte.')).toBeVisible();

  await learnerDetails(page, 'Malo Petit', 'malo.petit@exemple.fr');
  await expect(page.locator('.acct-recap')).toContainText('École des Tilleuls, par son code d’invitation');
  await acceptTerms(page);
  await page.getByRole('button', { name: 'Envoyer ma demande' }).click();
  await expect(page.getByText(SENT)).toBeVisible();
  expect(await lastIntent(page)).toMatchObject({ role: 'learner', intent: { action: 'code', code: 'DEUTSCH2' }, analyticsConsent: false });
});

test('professeur par e-mail qui crée son école : nom déjà pris refusé par le service, corrigé depuis le récapitulatif', async ({ page }) => {
  await asVisitor(page);
  await page.goto('/?reset=1');
  await openSignup(page);
  await page.getByRole('radio', { name: /J’enseigne/ }).check();
  await expect(page.getByRole('group', { name: 'Comment allez-vous enseigner ?' })).toBeVisible();
  await expect(page.getByRole('radio', { name: /^En indépendant/ })).toBeChecked();
  await page.getByRole('radio', { name: /^Je crée mon école/ }).check();
  await page.getByRole('button', { name: /Continuer/ }).click();
  await expect(page.getByText('Indiquez le nom de votre école (3 à 80 caractères).')).toBeVisible();
  await page.getByLabel('Nom de l’école').fill('école des tilleuls');
  await page.getByLabel('Description de l’école').fill('Allemand du CE2 à la terminale.');
  await page.getByRole('button', { name: /Continuer/ }).click();

  await page.getByRole('checkbox', { name: /^Allemand/ }).check();
  await page.getByRole('button', { name: /Continuer/ }).click();
  await page.getByLabel('Nom affiché').fill('Paul Lenoir');
  await page.getByLabel('Adresse e-mail').fill('paul.lenoir@exemple.fr');
  await page.getByLabel('Présentation').fill('Professeur d’allemand en collège depuis dix ans, passionné de théâtre.');
  await page.getByRole('button', { name: /Continuer/ }).click();
  await expect(page.locator('.acct-recap')).toContainText('Création de école des tilleuls, dont vous serez le principal');
  await acceptTerms(page);
  await page.getByRole('button', { name: 'Envoyer ma demande' }).click();
  // 409 du service, affiché tel quel ; rien n'est gardé.
  await expect(page.getByRole('alert').filter({ hasText: 'Ce nom d’école est déjà pris.' })).toBeVisible();

  await page.getByRole('button', { name: /^Modifier : École/ }).click();
  await page.getByLabel('Nom de l’école').fill('Collège Jean-Moulin');
  for (let step = 0; step < 3; step += 1) await page.getByRole('button', { name: /Continuer/ }).click();
  await expect(page.locator('.acct-recap')).toContainText('Création de Collège Jean-Moulin, dont vous serez le principal');
  await page.getByRole('button', { name: 'Envoyer ma demande' }).click();
  await expect(page.getByText(SENT)).toBeVisible();
  expect(await lastIntent(page)).toMatchObject({
    role: 'teacher', intent: { action: 'create', name: 'Collège Jean-Moulin', description: 'Allemand du CE2 à la terminale.' }, analyticsConsent: false,
  });
});

/** Inscription avec Google depuis /inscription, jusqu'à « Terminez votre inscription ». */
async function signUpWithGoogle(page: Page) {
  await asVisitor(page);
  await page.goto('/?reset=1');
  await openSignup(page);
  await page.evaluate(() => window.sessionStorage.setItem('test.google', '1'));
  await page.getByRole('button', { name: 'S’inscrire avec Google' }).click();
  await expect(page.getByRole('heading', { name: 'Terminez votre inscription', level: 1 })).toBeVisible(FIRST_LOAD);
}

test('Google, élève avec le code de son école : compte ouvert dans l’école, référent le principal, accord d’analyse gardé', async ({ page }) => {
  await signUpWithGoogle(page);
  await page.getByRole('radio', { name: /J’apprends une langue/ }).check();
  await page.getByRole('radio', { name: /^Avec mon école/ }).check();
  await page.getByRole('radio', { name: 'Avec un code' }).click();
  await page.getByLabel('Code de votre école').fill('DEUTSCH2');
  await expect(page.getByText('Vous rejoindrez École des Tilleuls dès l’ouverture de votre compte.')).toBeVisible();
  await page.getByRole('radio', { name: /^Allemand/ }).check();
  await page.getByLabel('Nom affiché').fill('Zoé Bernard');
  const analytics = page.getByRole('checkbox', { name: /J’accepte que mon utilisation soit analysée/ });
  await expect(analytics).not.toBeChecked();
  await analytics.check();
  await page.getByRole('checkbox', { name: /conditions d’utilisation/ }).check();
  await page.getByRole('checkbox', { name: /politique de confidentialité/ }).check();
  await page.getByRole('checkbox', { name: /J’ai au moins 15 ans/ }).check();
  await page.getByRole('button', { name: 'Terminer mon inscription' }).click();
  await expect(page.getByRole('heading', { name: 'Terminez votre inscription' })).toHaveCount(0, FIRST_LOAD);

  const state = await mockState(page);
  const zoe = state.users.find((user) => user.displayName === 'Zoé Bernard');
  expect(zoe).toBeTruthy();
  const school = state.extensions['school-admin'].schools.find((item) => item.id === TILLEULS);
  expect(school?.members.find((member) => member.profileId === zoe?.id)).toMatchObject({ role: 'learner', status: 'active', referentId: WEBER });
  expect(zoe?.teacherId).toBe(WEBER);
  expect(state.extensions['analytics-consent']?.[zoe?.id ?? '']?.granted).toBe(true);
});

test('Google, professeur qui rejoint son école : la demande attend le principal, l’administration la voit', async ({ page }) => {
  await signUpWithGoogle(page);
  await page.getByRole('radio', { name: /J’enseigne/ }).check();
  await page.getByRole('radio', { name: /^Je rejoins mon école/ }).check();
  // Un professeur n'a pas de code : la recherche par nom seulement.
  await expect(page.getByRole('radio', { name: 'Avec un code' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Terminer mon inscription' }).click();
  await expect(page.getByText('Choisissez votre école dans la liste.')).toBeVisible();
  await page.getByLabel('Nom de votre école').fill('marronniers');
  await page.getByRole('radio', { name: /^Collège Les Marronniers/ }).check();
  await page.getByRole('checkbox', { name: /^Allemand/ }).check();
  await page.getByLabel('Nom affiché').fill('Zoé Bernard');
  await page.getByLabel('Présentation').fill('Professeure d’allemand depuis huit ans, j’accompagne des adultes vers le B1.');
  await page.getByRole('checkbox', { name: /conditions d’utilisation/ }).check();
  await page.getByRole('checkbox', { name: /politique de confidentialité/ }).check();
  await page.getByRole('checkbox', { name: /J’ai au moins 15 ans/ }).check();
  await page.getByRole('button', { name: 'Terminer mon inscription' }).click();
  await expect(page.getByRole('heading', { name: 'Terminez votre inscription' })).toHaveCount(0, FIRST_LOAD);

  await page.evaluate(() => window.sessionStorage.removeItem('test.google'));
  await page.goto('/espace/ecoles?as=admin');
  await page.getByRole('button', { name: 'Ouvrir la fiche de Collège Les Marronniers' }).click(FIRST_LOAD);
  const sheet = page.getByRole('dialog', { name: 'Collège Les Marronniers' });
  await expect(sheet.getByRole('list', { name: 'Demandes en attente' }).getByText('Zoé Bernard')).toBeVisible();
});

test('Mon profil › Préférences : l’accord d’analyse se donne et se retire à tout moment', async ({ page }) => {
  await page.goto('/espace/profil?as=eleve-parcours&onglet=preferences&reset=1');
  const consent = page.getByRole('switch', { name: /^J’accepte que mon utilisation soit analysée pour améliorer LinguaKarl/ });
  await expect(consent).toBeEnabled(FIRST_LOAD);
  await expect(consent).not.toBeChecked();
  await expect(page.getByText('Sans votre accord, votre compte est exclu des statistiques de LinguaKarl.')).toBeVisible();
  await consent.click();
  await expect(page.getByText('Merci : votre utilisation aidera à améliorer LinguaKarl.')).toBeVisible();
  await expect(consent).toBeChecked();
  await expect(page.getByText('Votre utilisation compte dans les statistiques de LinguaKarl.')).toBeVisible();
  await expect(page.getByText(/^Accord donné le /)).toBeVisible();

  // Gardé par le service : relu à la page suivante.
  await page.goto('/espace/profil?as=eleve-parcours&onglet=preferences');
  await expect(consent).toBeChecked(FIRST_LOAD);
  await consent.click();
  await expect(page.getByText('Accord retiré : votre compte est exclu des statistiques.')).toBeVisible();
  await expect(consent).not.toBeChecked();
  await expect(page.getByText(/^Sans accord depuis le /)).toBeVisible();
});

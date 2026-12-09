// Profil modifiable (EVO-015, lot F4) : page « Mon profil » (carte, photo, identité, enseignement du professeur),
// onglets « Sécurité » (adresse vérifiée, adresse en attente de double confirmation, changement d'adresse et de mot de
// passe) et « Notifications », éditeur de photo (choix, recadrage) et retrait d'une photo dans la fiche administrateur.
//
// Comme 90-contenus-v4.mjs, les réponses viennent du simulateur de l'application (src/integration/mock-api.ts et son
// extension mock-profile.ts) : chaque écran part d'un état neuf. Le simulateur, compilé pour Node, n'a pas de canevas
// pour dessiner ses portraits : ce module les dessine dans la page et les remet au simulateur (photos de Léa Durand et
// de Marie Weber, comme dans `npm run dev:mock`). Supabase Auth (`/auth/v1/user`) répond avec l'adresse du compte
// simulé, et sa nouvelle adresse pour l'écran « en attente de confirmation ». Ce module ne répond à aucune route par défaut.
//
//   node scripts/ui-preview/index.mjs profil-eleve profil-securite-attente profil-photo-recadrage … --out <dossier>
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scenario } from './90-contenus-v4.mjs';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const LEA = '00000000-0000-4000-8000-000000000102';
const WEBER = '00000000-0000-4000-8000-000000000201';
/** Image déposée dans l'éditeur de photo (contenu libre de droits du dépôt). */
const PICTURE = join(repo, 'content', 'de', 'media', 'images', 'a1-familie-foto-familie-bild.jpg');

const settle = (ms = 700) => async (page) => { await page.waitForTimeout(ms); };
const both = (...actions) => async (page, data) => { for (const action of actions) await action(page, data); };
const click = (name) => async (page) => {
  await page.getByRole('button', { name, exact: true }).first().click();
  await page.waitForTimeout(900);
};
const scrollTo = (text) => async (page) => {
  await page.getByText(text, { exact: true }).first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
};

/** Portraits dessinés dans la page (mêmes dessins que mock-profile.ts), en JPEG « data: ». */
function drawPortraits() {
  const draw = ({ from, to, skin, hair, top }) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const context = canvas.getContext('2d');
    const background = context.createLinearGradient(0, 0, 256, 256);
    background.addColorStop(0, from);
    background.addColorStop(1, to);
    context.fillStyle = background;
    context.fillRect(0, 0, 256, 256);
    context.fillStyle = hair;
    context.beginPath();
    context.ellipse(128, 128, 64, 78, 0, 0, Math.PI * 2);
    context.fill();
    context.fillRect(64, 120, 128, 86);
    context.fillStyle = top;
    context.beginPath();
    context.ellipse(128, 262, 98, 76, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = skin;
    context.fillRect(112, 150, 32, 40);
    context.beginPath();
    context.ellipse(128, 118, 46, 54, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = hair;
    context.beginPath();
    context.ellipse(128, 86, 50, 32, 0, Math.PI, Math.PI * 2);
    context.ellipse(128, 84, 50, 24, 0, 0, Math.PI);
    context.fill();
    return canvas.toDataURL('image/jpeg', 0.9);
  };
  return {
    weber: draw({ from: '#dfe9ff', to: '#9fbcf5', skin: '#f2c7a5', hair: '#6b3f22', top: '#1557dd' }),
    lea: draw({ from: '#ffe9d2', to: '#f7b98a', skin: '#e0a47c', hair: '#2b1b14', top: '#0b9b6a' }),
  };
}

/** Remet les portraits au simulateur, comme s'ils avaient été déposés par Léa et par Marie Weber. */
function seedPhotos(mock, portraits) {
  const store = mock.state().extensions?.profile;
  if (!store) throw new Error('État du profil introuvable dans le simulateur (mock-profile.ts).');
  for (const [owner, url] of [[LEA, portraits.lea], [WEBER, portraits.weber]]) {
    const id = `apercu-photo-${owner.slice(-3)}`;
    const size = Math.round(url.length * 0.75);
    const at = new Date().toISOString();
    store.photos[id] = { id, ownerId: owner, mimeType: 'image/jpeg', size, status: 'available', url,
      received: { mimeType: 'image/jpeg', size, width: 256, height: 256 }, createdAt: at, expiresAt: at };
    store.people[owner] = { bio: store.people[owner]?.bio ?? '', photoId: id, photoUrl: url };
  }
}

/** Compte Supabase Auth de la page : adresse du compte simulé (et adresse en attente, le cas échéant). */
const authUsers = {
  'eleve-suivi': 'lea.durand@exemple.fr', 'eleve-autonome': 'hugo.petit@exemple.fr',
  professeur: 'marie.weber@exemple.fr', admin: 'ines.morel@exemple.fr',
};

/**
 * Écran du profil : portraits dessinés dans la page, simulateur préparé, Auth détourné, puis gestes éventuels.
 * `newEmail` : adresse en attente de la double confirmation (`new_email` de Supabase Auth).
 */
function profileScreen(role, path, then, { newEmail } = {}) {
  return async (page) => {
    const portraits = await page.evaluate(drawPortraits);
    await page.route('http://127.0.0.1:54399/auth/v1/user**', (route) => route.fulfill({ json: {
      id: role, aud: 'authenticated', role: 'authenticated', email: authUsers[role], ...(newEmail ? { new_email: newEmail } : {}),
      email_confirmed_at: '2026-11-02T09:00:00Z', app_metadata: {}, user_metadata: {}, created_at: '2026-11-01T08:00:00Z' } }));
    await scenario(role, (mock) => seedPhotos(mock, portraits), path, then)(page);
  };
}

/** Éditeur de photo ouvert, une image déposée : étape de recadrage, zoom et cadrage au clavier sur un visage. */
const cropping = async (page) => {
  await page.getByRole('region', { name: 'Votre carte de profil' }).getByRole('button').first().click();
  await page.getByLabel('Fichier de la photo').setInputFiles(PICTURE);
  await page.getByRole('slider', { name: 'Zoom' }).waitFor();
  await page.getByRole('slider', { name: 'Zoom' }).fill('2.5');
  const frame = page.getByRole('group', { name: 'Cadrage de la photo' });
  await frame.focus();
  for (const [key, times] of [['Shift+ArrowDown', 7], ['Shift+ArrowRight', 2]]) {
    for (let index = 0; index < times; index++) await frame.press(key);
  }
  await page.waitForTimeout(900);
};

export const screens = [
  { name: 'profil-eleve', role: 'learner', path: '/espace', setup: profileScreen('eleve-suivi', '/espace/profil', settle()) },
  { name: 'profil-eleve-sans-photo', role: 'learner', path: '/espace', setup: profileScreen('eleve-autonome', '/espace/profil', settle()) },
  { name: 'profil-professeur', role: 'teacher', path: '/espace', setup: profileScreen('professeur', '/espace/profil', settle()) },
  { name: 'profil-professeur-enseignement', role: 'teacher', path: '/espace', setup: profileScreen('professeur', '/espace/profil',
    scrollTo('Langues enseignées')) },
  { name: 'profil-securite', role: 'learner', path: '/espace', setup: profileScreen('eleve-suivi', '/espace/profil?onglet=securite', settle()) },
  { name: 'profil-securite-attente', role: 'learner', path: '/espace', setup: profileScreen('eleve-suivi', '/espace/profil?onglet=securite',
    settle(), { newEmail: 'lea.durand@nouvelle-adresse.fr' }) },
  { name: 'profil-adresse', role: 'learner', path: '/espace', setup: profileScreen('eleve-suivi', '/espace/profil?onglet=securite',
    click('Changer d’adresse')) },
  { name: 'profil-mot-de-passe', role: 'learner', path: '/espace', setup: profileScreen('eleve-suivi', '/espace/profil?onglet=securite',
    both(click('Changer de mot de passe'), async (page) => {
      await page.getByLabel('Mot de passe actuel', { exact: true }).fill('MonAncien2025');
      await page.getByLabel('Nouveau mot de passe', { exact: true }).fill('Hambourg2027');
      await page.waitForTimeout(400);
    })) },
  { name: 'profil-notifications', role: 'learner', path: '/espace', setup: profileScreen('eleve-suivi', '/espace/profil?onglet=notifications', settle()) },
  { name: 'profil-photo-choix', role: 'learner', path: '/espace', setup: profileScreen('eleve-autonome', '/espace/profil', async (page) => {
    await page.getByRole('region', { name: 'Votre carte de profil' }).getByRole('button').first().click();
    await page.waitForTimeout(900);
  }) },
  { name: 'profil-photo-recadrage', role: 'learner', path: '/espace', setup: profileScreen('eleve-autonome', '/espace/profil', cropping) },
  { name: 'profil-admin-fiche-photo', role: 'admin', path: '/espace', setup: profileScreen('admin', '/espace/utilisateurs', async (page) => {
    await page.getByRole('button', { name: 'Ouvrir la fiche de Léa Durand' }).click();
    await page.getByRole('dialog', { name: 'Fiche de Léa Durand' }).getByText('Photo de profil').scrollIntoViewIfNeeded();
    await page.waitForTimeout(900);
  }) },
];

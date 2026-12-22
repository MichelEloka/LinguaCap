/**
 * Référencement des pages d'application ouvertes à tous (EVO-107) : guide d'installation, connexion et inscription.
 * La connexion et l'inscription sont des formulaires : seule leur tête est prérendue, l'écran se dessine dans le
 * navigateur comme avant.
 */
import { siteName, type PageHead } from './site';

/** Guide d'installation : téléphone, tablette et ordinateur (EVO-115). Le nom suit siteName (renommage du produit). */
export const installHead: PageHead = {
  path: '/application',
  title: `Appli d’allemand pour Android, iPhone, PC et Mac · ${siteName}`,
  description: `Installez ${siteName} sur Android, iPhone, PC ou Mac depuis le navigateur : vos cours d’allemand, vos exercices et votre progression partout.`,
  updated: '2026-12-22',
  breadcrumbs: [{ name: 'Accueil', path: '/' }, { name: 'Application', path: '/application' }],
};

export const signInHead: PageHead = {
  path: '/connexion',
  title: 'Connexion à votre espace · LinguaKlar',
  description: 'Connectez-vous à LinguaKlar pour retrouver vos cours d’allemand, votre planning, vos exercices corrigés et votre professeur.',
  updated: '2026-12-16',
  breadcrumbs: [{ name: 'Accueil', path: '/' }, { name: 'Connexion', path: '/connexion' }],
};

export const signupHead: PageHead = {
  path: '/inscription',
  title: 'Créer un compte pour apprendre l’allemand · LinguaKlar',
  description: 'Créez votre compte LinguaKlar, élève ou professeur : test de niveau, parcours d’allemand sur mesure du A1 au B2 et suivi par un professeur.',
  updated: '2026-12-16',
  breadcrumbs: [{ name: 'Accueil', path: '/' }, { name: 'Créer un compte', path: '/inscription' }],
};

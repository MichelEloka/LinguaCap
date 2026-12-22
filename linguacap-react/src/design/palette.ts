/**
 * Couleur principale d'une école (EVO-098). Le professeur principal choisit une couleur parmi une palette fixe ; pour les
 * membres de l'école, elle remplace le vert sapin de LinguaKlar dans tout l'espace connecté (variables --brand*, voir
 * palettes.css, contrastes vérifiés). Les pages publiques restent en vert sapin.
 *
 * La couleur est posée sur <html data-palette="…"> par l'espace et gardée dans ce navigateur (`localStorage`
 * « linguacap.palette ») pour être appliquée dès le chargement d'une page de l'espace, avant le premier rendu (index.html).
 */
export type SchoolColor = 'sapin' | 'marine' | 'petrole' | 'violet' | 'bordeaux' | 'framboise' | 'terracotta' | 'ardoise';

export const PALETTE_KEY = 'linguacap.palette';
export const schoolColors: readonly SchoolColor[] = ['sapin', 'marine', 'petrole', 'violet', 'bordeaux', 'framboise', 'terracotta', 'ardoise'];
export const schoolColorNames: Record<SchoolColor, string> = {
  sapin: 'Vert sapin (LinguaKlar)', marine: 'Bleu marine', petrole: 'Bleu pétrole', violet: 'Violet', bordeaux: 'Bordeaux',
  framboise: 'Framboise', terracotta: 'Terre cuite', ardoise: 'Ardoise',
};
/** Teinte de chaque couleur, pour le nuancier (thème clair). */
export const schoolColorSwatches: Record<SchoolColor, string> = {
  sapin: '#1f5b47', marine: '#1d4f8b', petrole: '#0f5f6b', violet: '#5a3d8f', bordeaux: '#8c2a3c', framboise: '#9b2c64',
  terracotta: '#9c3f1e', ardoise: '#3e4a5d',
};

export const isSchoolColor = (value: unknown): value is SchoolColor => typeof value === 'string' && (schoolColors as readonly string[]).includes(value);

/**
 * Applique la couleur de l'école (null ou « sapin » : le vert de LinguaKlar). `remember` faux : la page change de couleur
 * sans toucher au souvenir du navigateur (sortie de l'espace vers une page publique).
 */
export function applyPalette(color: SchoolColor | null, remember = true) {
  const root = document.documentElement;
  const chosen = color && color !== 'sapin' ? color : null;
  if (chosen) root.setAttribute('data-palette', chosen);
  else root.removeAttribute('data-palette');
  if (!remember) return;
  try {
    if (chosen) window.localStorage.setItem(PALETTE_KEY, chosen);
    else window.localStorage.removeItem(PALETTE_KEY);
  } catch { /* navigation privée : la couleur suit le profil à chaque chargement */ }
}

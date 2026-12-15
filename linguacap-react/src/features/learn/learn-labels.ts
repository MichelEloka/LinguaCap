/**
 * Libellés d'interface de la rubrique « Apprendre l'allemand » (EVO-088) : thèmes et niveaux, traduits dans l'interface
 * anglaise comme le reste de l'interface (le contenu des fiches, lui, reste en français : `guides.ts`).
 */
import type { GuideLevel, GuideTheme } from './guides';

export const guideThemes: Record<GuideTheme, string> = {
  grammaire: 'Grammaire', vocabulaire: 'Vocabulaire', prononciation: 'Prononciation', conseils: 'Conseils',
};

export const guideLevels: { level: GuideLevel; title: string; text: string }[] = [
  { level: 'A1', title: 'Niveau A1', text: 'Les premiers pas : se présenter, comprendre des phrases simples, bien prononcer.' },
  { level: 'A2', title: 'Niveau A2', text: 'Raconter au passé, parler de son quotidien, se débrouiller dans les situations courantes.' },
  { level: 'B1', title: 'Niveau B1', text: 'Relier ses idées, situer dans l’espace, se débrouiller seul.' },
  { level: 'B2', title: 'Niveau B2', text: 'Nuancer, être poli en toute situation, faire des hypothèses.' },
  { level: 'tous', title: 'Pour tous les niveaux', text: 'Se repérer dans les niveaux et apprendre avec méthode.' },
];

export const levelLabel = (level: GuideLevel) => (level === 'tous' ? 'Tous niveaux' : level);

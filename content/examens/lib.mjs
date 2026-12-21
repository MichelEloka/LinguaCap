// Aides de rédaction des examens de passage (EVO-017, plan vague 3 §8.9). Contrat entre les lots : plan §8.3, §8.6 et
// §8.9, guide content/examens/README.md. Construit par « node infra/content/build-exercices.mjs --kind examen ».
//
// Réexporte toutes les aides des banques (content/exercices/lib.mjs, elles-mêmes complétées par content/b/lib.mjs) :
// bi(), aide(), C, C2, choice(), niveau(), richtigFalsch(), GRILLES, adapte(), son(), pause(), image(), support(),
// lignes(), paragraphes(), SECTIONS, SECTION_ORDER… Ajoute ce qui est propre aux examens : mention imposée, épreuve sans
// durée ni stratégies (elles viennent de _level.mjs), clés des médias d'une variante et constructeurs de la structure
// imposée des parties (fermee(), production()), employés par les fichiers _level.mjs.
import { SECTION_ORDER } from '../exercices/lib.mjs';

export * from '../exercices/lib.mjs';

/** Mention imposée à la présentation d'un examen de passage (décision Q18 de P2, plan vague 3 §8.2). */
export const MENTION_EXAMEN = 'Format de type Goethe-Zertifikat, telc, ÖSD. LinguaKarl n’est affilié à aucun organisme certificateur.';

/**
 * Épreuve d'une variante : epreuve('lesen', { parts: [partie…] }). Durée, points, seuil et stratégies viennent de la
 * structure imposée du niveau (_level.mjs) : ne les écrivez pas (s'ils sont écrits, ils doivent être identiques).
 */
export const epreuve = (section, { parts, ...rest } = {}) => ({ section, ...rest, parts });

/**
 * Clés des médias d'une variante : const k = cles('a1', 1) ; k('hoeren', 1, 'dialog') → « a1-e1-hoeren-1-dialog ».
 * Toute clé de média d'une variante commence par <niveau>-e<numéro>- (contrôlé) : aucune clé n'est commune à deux
 * variantes, ni aux banques d'entraînement (<niveau>-x-…, <niveau>-c<n>-…).
 */
export const cles = (levelId, variante) => (section, teil, suffix) => {
  if (!SECTION_ORDER.includes(section)) throw new Error(`cles() : épreuve « ${section} » inconnue (${SECTION_ORDER.join(', ')})`);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(String(suffix ?? ''))) throw new Error(`cles() : suffixe « ${suffix} » (minuscules, chiffres, tirets)`);
  return `${levelId}-e${variante}-${section}-${teil}-${suffix}`;
};

// --- Structure imposée (fichiers _level.mjs, lot C1) -----------------------------------------------------------------------

/**
 * Formats des questions d'une partie fermée, appliqués dans l'ordre et répétés : 'rf' (Richtig / Falsch), 'rfn' (avec
 * « Steht nicht im Text » ou « Wird nicht gesagt »), 'c3' (trois choix), 'c4' (quatre choix) ; « c3|c4 » admet l'un ou
 * l'autre. ['rf', 'c3'] : question 1 vrai ou faux, question 2 à trois choix, question 3 vrai ou faux…
 */
export const FORMATS = Object.freeze(['rf', 'rfn', 'c3', 'c4']);

/**
 * Partie fermée imposée : { teil, title, task, items, formats, estimatedMinutes, consigne, words?, seconds?, supports? }.
 * - title : titre de la partie (« Teil 1 · … » ajouté), repris tel quel si la variante n'en donne pas ;
 * - task : description de la tâche pour le rédacteur (français, jamais servie à l'élève) ;
 * - consigne : consigne servie en tête de la partie, identique dans les trois variantes (ajoutée par la construction) ;
 * - words : longueur conseillée du document à lire (mots hors consignes) ; seconds : durée conseillée de l'écoute ;
 * - supports : nombre de sons et d'images attendus ({ audio, images }).
 */
export const fermee = ({ teil, title, task, items, formats, estimatedMinutes, consigne, words, seconds, supports }) => ({
  teil, kind: 'exercise', title, task, items, formats, maxPoints: items, estimatedMinutes, consigne,
  ...(words ? { words } : {}), ...(seconds ? { seconds } : {}), supports: { audio: 0, images: 0, ...supports },
});

/**
 * Production imposée : { teil, title, task, maxPoints, estimatedMinutes, consigne, grille, written: { minWords, maxChars } |
 * oral: { maxSeconds }, supports? }. grille : 'ecrit' ou 'oral' (grille de 20 points du niveau, GRILLES.<niveau>), ou une
 * grille propre de 3 à 5 critères { id, label, maxPoints } sur 20 points quand la partie a moins de points que la grille du
 * niveau n'a de critères. La construction la ramène à maxPoints (critères entiers d'au moins un point, somme = maxPoints) ;
 * une variante n'en adapte que les libellés (mission.criteria = adapte(grille, { … })). Les bornes (minWords, maxChars,
 * maxSeconds) sont rappelées en fin de consigne servie.
 */
export const production = ({ teil, title, task, maxPoints, estimatedMinutes, consigne, grille, written, oral, supports }) => ({
  teil, kind: 'mission', title, task, maxPoints, estimatedMinutes, consigne, grille,
  mission: { written: written ?? null, oral: oral ?? null }, supports: { audio: 0, images: 0, ...supports },
});

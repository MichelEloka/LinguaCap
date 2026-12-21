// Aides de rédaction des examens blancs (EVO-018, EVO-020 ; plan vague 4 §2.2, §4.3, §5.4 ; lot C2). Guide :
// content/blancs/README.md. Construit par « node infra/content/build-exercices.mjs --kind blanc ».
//
// Réexporte les aides des examens de passage (content/examens/lib.mjs, elles-mêmes complétées par content/exercices/lib.mjs
// et content/b/lib.mjs) : bi(), aide(), choice(), richtigFalsch(), niveau(), GRILLES, adapte(), son(), pause(), image(),
// support(), lignes(), paragraphes(), epreuve(), FORMATS… Remplace ce qui change pour un examen blanc : clés des médias
// d'un sujet (cles()), parties imposées avec leur compétence notée (fermee(), production()), et ajoute la banque de mots
// partagée d'une partie (partagee()) et la mention d'un format (MENTION_BLANC()).
import { fermee as fermeePassage, production as productionPassage } from '../examens/lib.mjs';
import { COMPETENCES_NOTEES, formatOf, mentionBlanc } from './formats.mjs';

export * from '../examens/lib.mjs';
export { COMPETENCES_NOTEES, FORMATS_BLANCS, formatOf, formatsOfLevel, descripteur } from './formats.mjs';

/** Formats des questions d'une partie fermée : ceux des examens de passage et « liste » (banque de mots partagée). */
export const FORMATS_BLANC = Object.freeze(['rf', 'rfn', 'c3', 'c4', 'liste']);
/** Taille d'une liste partagée (mots, titres, annonces) : 4 à 15 choix (plan §4.3). */
export const LISTE = Object.freeze({ min: 4, max: 15 });

/**
 * Mention d'un sujet d'après son format (décision Q6) : MENTION_BLANC('telc-b1') →
 * « Sujet original LinguaKarl au format de type Zertifikat Deutsch / telc Deutsch B1. LinguaKarl n’est affilié à aucun
 * organisme certificateur. » Ajoutée par la construction à la présentation de chaque sujet (ne l'écrivez pas).
 */
export function MENTION_BLANC(id) {
  const format = formatOf(id);
  if (!format) throw new Error(`MENTION_BLANC() : format « ${id} » inconnu (content/blancs/formats.mjs)`);
  return mentionBlanc(format);
}

/**
 * Clés des médias d'un sujet : const k = cles('b1', 2) ; k('sprachbausteine', 1, 'text') → « b1-m2-sprachbausteine-1-text ».
 * Le premier argument est la compétence notée de la partie (lesen, sprachbausteine, hoeren, schreiben, sprechen). Toute clé
 * d'un sujet commence par <niveau>-m<numéro>- (contrôlé) : aucune clé commune avec un autre sujet, un examen de passage
 * (<niveau>-e<n>-) ni les banques P2.
 */
export const cles = (levelId, sujet) => (skill, teil, suffix) => {
  if (!COMPETENCES_NOTEES[skill]) throw new Error(`cles() : compétence « ${skill} » inconnue (${Object.keys(COMPETENCES_NOTEES).join(', ')})`);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(String(suffix ?? ''))) throw new Error(`cles() : suffixe « ${suffix} » (minuscules, chiffres, tirets)`);
  return `${levelId}-m${sujet}-${skill}-${teil}-${suffix}`;
};

/**
 * Partie fermée imposée (fichiers _level.mjs) : celle des examens de passage (content/examens/lib.mjs), plus
 * - skill : compétence notée (défaut : l'épreuve qui la contient ; « sprachbausteine » dans le bloc Lesen de telc) ;
 * - liste : nombre de choix de la liste partagée quand les formats contiennent « liste » (4 à 15).
 */
export const fermee = ({ skill, liste, ...rest }) => ({ ...fermeePassage(rest), ...(skill ? { skill } : {}), ...(liste ? { liste } : {}) });

/** Production imposée : celle des examens de passage, plus skill (« schreiben » dans le bloc Lesen und Schreiben de telc). */
export const production = ({ skill, ...rest }) => ({ ...productionPassage(rest), ...(skill ? { skill } : {}) });

/**
 * Banque de mots (ou de titres, d'annonces) partagée par toutes les questions d'une partie de format « liste » :
 *   const liste = partagee(['aber', 'deshalb', 'obwohl', …]);              // 4 à 15 choix, identifiants a, b, c…
 *   { teil: 2, …, sharedOptions: liste.sharedOptions,
 *     questions: [liste.question('q1', 'Lücke 1', 'deshalb', 'Explication…'), …] }
 * Chaque question reprend toute la liste (corrigée comme un choix) ; la bonne réponse se désigne par son libellé ou par sa
 * lettre. Un même choix peut servir plusieurs fois ou jamais (distracteurs).
 */
export function partagee(labels) {
  if (!Array.isArray(labels) || labels.length < LISTE.min || labels.length > LISTE.max) {
    throw new Error(`partagee() : ${LISTE.min} à ${LISTE.max} choix attendus (${labels?.length ?? 0})`);
  }
  const clean = labels.map((label) => String(label ?? '').trim());
  if (clean.some((label) => !label) || new Set(clean.map((label) => label.toLowerCase())).size !== clean.length) {
    throw new Error('partagee() : choix vides ou en double');
  }
  const sharedOptions = Object.freeze(clean.map((label, index) => Object.freeze({ id: 'abcdefghijklmno'[index], label })));
  const question = (id, prompt, juste, explanation) => {
    const right = sharedOptions.filter((option) => option.label === juste || option.id === juste);
    if (right.length !== 1) throw new Error(`partagee().question(${id}) : « ${juste} » doit désigner un seul choix de la liste`);
    return { id, type: 'choice', prompt, explanation,
      options: sharedOptions.map((option) => ({ id: option.id, label: option.label, correct: option === right[0] })) };
  };
  return { sharedOptions, question };
}

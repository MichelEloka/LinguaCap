// Banques B1 (lot C0) : étiquettes admises, ordre des types, modèles de certification, réglages des deux documents.
// Les volumes, longueurs, durées et la structure des épreuves sont dans infra/content/level-profiles.mjs (profil b1, bank).
import { MENTION_CERTIFICATION, TYPE_ORDER } from '../../lib.mjs';

export default {
  levelId: 'b1',
  // thema:<slug> : modules du cours B1 (identifiant sans « b1- » ni « -atelier »), pour relier une série à la séance en cours.
  themes: {
    neuanfang: 'Nouveau départ',
    beziehungen: 'Relations et sentiments',
    wohnen: 'Vivre dans un immeuble',
    arbeit: 'Offre d’emploi et entretien',
    gesundheit: 'Santé et prévention',
    lernen: 'Formation et études',
    unterwegs: 'Voyages et imprévus',
    konsum: 'Achats et réclamations',
    medien: 'S’informer, vérifier une information',
    umwelt: 'Environnement et quartier',
    gesellschaft: 'Engagement et associations',
    kultur: 'Sorties culturelles et fêtes',
  },
  // gram:<slug> : progression grammaticale du B1 (plan B §1.6, grammarFocus des modules du cours).
  notions: {
    'praeteritum-perfekt': 'Präteritum à l’écrit, Perfekt à l’oral',
    'plusquamperfekt-nachdem': 'Plusquamperfekt et nachdem',
    'als-wenn': 'als ou wenn (fait unique ou répété)',
    'verben-mit-praepositionen': 'verbes à préposition',
    'da-wo-pronominaladverb': 'pronoms adverbiaux (darauf, worüber)',
    'reflexive-verben': 'verbes pronominaux (accusatif, datif)',
    'relativsaetze': 'relatives (nominatif, accusatif, datif, avec préposition)',
    'wechselpraepositionen': 'prépositions mixtes (stellen/stehen, legen/liegen)',
    'konjunktiv2-hoeflichkeit': 'Konjunktiv II de politesse (könnten, würden, hätte gern)',
    'indirekte-fragen': 'interrogatives indirectes (ob, mot interrogatif)',
    'n-deklination': 'n-Deklination (Kollege, Kunde)',
    'wenn-falls': 'conditions : wenn, falls',
    'sollte-ratschlag': 'conseil avec sollte',
    'brauchen-zu': 'brauchen … zu, nicht müssen',
    'um-zu-damit': 'but : um … zu, damit',
    'zu-infinitiv': 'infinitif avec zu',
    'ohne-statt-zu': 'ohne … zu, statt … zu',
    'obwohl-trotzdem': 'concession : obwohl, trotzdem',
    'genitiv-praepositionen': 'génitif : wegen, trotz, während, statt',
    'passiv': 'passif présent, prétérit, avec verbe de modalité',
    'lassen': 'etwas machen lassen',
    'dass-ob-redewiedergabe': 'rapporter : dass, ob, laut',
    'temporale-nebensaetze': 'subordonnées de temps (bevor, während, seitdem, bis, sobald)',
    'nominalisierung': 'formation des noms (-ung, -heit, -keit)',
    'konjunktiv2-irreal': 'Konjunktiv II irréel (wenn ich … hätte, wäre, würde)',
    'komparativ-attributiv': 'comparatif et superlatif épithètes',
    'je-desto': 'je … desto',
    'zweiteilige-konnektoren': 'connecteurs doubles (sowohl … als auch, weder … noch…)',
    'relativsaetze-was-wo': 'relatives avec was et wo',
    'adjektivdeklination': 'déclinaison de l’adjectif, y compris sans article',
    'partizip-als-adjektiv': 'participes I et II employés comme adjectifs',
    'futur-1': 'Futur I (projet, supposition)',
  },
  entrainement: {
    title: 'Exercices B1',
    description: 'Séries corrigées et productions pour s’entraîner librement au niveau B1, classées par compétence : '
      + 'compréhension écrite et orale, vocabulaire, grammaire, prononciation, production écrite et orale.',
    order: TYPE_ORDER,
    settings: {
      successCriteria: 'Entraînement libre : une série est réussie à partir de 60 % de bonnes réponses ; en dessous, ou si des '
        + 'questions sont à revoir, elle revient dans « À revoir ». Les productions sont corrigées sur une grille de 20 points.',
      passPercent: 60,
    },
  },
  certification: {
    title: 'Préparer une certification B1',
    description: `Deux modèles d’épreuves B1 : Lesen, Hören, Schreiben et Sprechen, avec durées, barème et seuil indicatifs. ${MENTION_CERTIFICATION}`,
    models: [1, 2],
    passPercent: 60,
    settings: {
      successCriteria: 'Seuil indicatif : 60 % des points dans chaque épreuve (Lesen, Hören, Schreiben, Sprechen). Les épreuves '
        + 'écrites et orales sont notées sur une grille de 20 points, ramenée aux points de la partie.',
      passPercent: 60,
    },
  },
};

// Banques A1 (lot C0) : étiquettes admises, ordre des types, modèles de certification, réglages des deux documents.
// Les volumes, longueurs, durées et la structure des épreuves sont dans infra/content/level-profiles.mjs (profil a1, bank).
import { MENTION_CERTIFICATION, TYPE_ORDER } from '../../lib.mjs';

export default {
  levelId: 'a1',
  // thema:<slug> : modules du cours A1 (identifiant sans « a1- » ni « -atelier »), pour relier une série à la séance en cours.
  themes: {
    abc: 'L’alphabet, épeler',
    voyelles: 'Voyelles et premiers mots',
    rythme: 'Consonnes et rythme',
    hallo: 'Se saluer et se présenter',
    zahlen: 'Nombres, couleurs et coordonnées',
    montants: 'Prix et montants',
    kurs: 'Au cours : objets, matières, jours',
    alltag: 'La journée et l’heure',
    arbeit: 'Métiers, études et horaires',
    sante: 'Le corps et la santé',
    essen: 'Manger, boire, faire les courses',
    freizeit: 'Loisirs et rendez-vous',
    familie: 'Famille et fêtes',
    stadt: 'Logement et ville',
    transports: 'Bus et train',
  },
  // gram:<slug> : notions du cours A1 (grammarFocus des modules V4) et notions de base du niveau.
  notions: {
    'heissen-kommen-sein': 'heißen, kommen, sein',
    'pronoms-personnels': 'pronoms personnels (ich, du, Sie…)',
    'present-verbes-reguliers-haben': 'présent des verbes réguliers et de haben',
    'place-du-verbe': 'place du verbe (2e position, questions)',
    'w-fragen': 'questions avec wer, was, wo, woher, wann…',
    'articles-ein-kein-pluriel': 'articles (der, ein, kein) et pluriel',
    'es-gibt-kein-accusatif': 'es gibt, kein et l’accusatif',
    'negation-nicht-kein': 'négation : nicht et kein',
    'possessivartikel': 'possessifs (mein, dein, Ihr…)',
    'verbes-separables': 'verbes séparables',
    'koennen-wollen': 'können, wollen, möchten',
    'imperatif-sie': 'impératif de politesse',
    'praepositionen-zeit': 'temps : am, um, im, von … bis',
    'praepositionen-ort': 'lieu : in, aus, nach, zu',
  },
  entrainement: {
    title: 'Exercices A1',
    description: 'Séries corrigées et productions pour s’entraîner librement au niveau A1, classées par compétence : '
      + 'compréhension écrite et orale, vocabulaire, grammaire, prononciation, production écrite et orale.',
    order: TYPE_ORDER,
    settings: {
      successCriteria: 'Entraînement libre : une série est réussie à partir de 60 % de bonnes réponses ; en dessous, ou si des '
        + 'questions sont à revoir, elle revient dans « À revoir ». Les productions sont corrigées sur une grille de 20 points.',
      passPercent: 60,
    },
  },
  certification: {
    title: 'Préparer une certification A1',
    description: `Deux modèles d’épreuves A1 : Lesen, Hören, Schreiben et Sprechen, avec durées, barème et seuil indicatifs. ${MENTION_CERTIFICATION}`,
    models: [1, 2],
    passPercent: 60,
    settings: {
      successCriteria: 'Seuil indicatif : 60 % des points dans chaque épreuve (Lesen, Hören, Schreiben, Sprechen). Les épreuves '
        + 'écrites et orales sont notées sur une grille de 20 points, ramenée aux points de la partie.',
      passPercent: 60,
    },
  },
};

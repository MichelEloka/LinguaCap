// Banques B2 (lot C0) : étiquettes admises, ordre des types, modèles de certification, réglages des deux documents.
// Les volumes, longueurs, durées et la structure des épreuves sont dans infra/content/level-profiles.mjs (profil b2, bank).
import { MENTION_CERTIFICATION, TYPE_ORDER } from '../../lib.mjs';

export default {
  levelId: 'b2',
  // thema:<slug> : modules du cours B2 (identifiant sans « b2- » ni « -atelier »), pour relier une série à la séance en cours.
  themes: {
    lebenswege: 'Parcours de vie, migration, plurilinguisme',
    arbeitswelt: 'Monde du travail',
    bildung: 'Éducation et formation',
    gesundheit: 'Stress, sommeil et récupération',
    wohnen: 'Ville, campagne et loyers',
    medien: 'Fausses nouvelles, réseaux et données',
    umwelt: 'Climat et énergie',
    wirtschaft: 'Consommation, publicité et durabilité',
    wissenschaft: 'Recherche et innovation',
    gesellschaft: 'Démocratie et participation',
    kultur: 'Livres et films',
    zusammenleben: 'Conflits et médiation',
  },
  // gram:<slug> : progression grammaticale du B2 (plan B §1.6, grammarFocus des modules du cours).
  notions: {
    'konjunktiv2-vergangenheit': 'Konjunktiv II passé (hätte … müssen)',
    'infinitiv-perfekt': 'infinitif passé',
    'passiv-modalverb-perfekt': 'passif avec verbe de modalité au parfait',
    'passiversatz': 'équivalents du passif (sein … zu, sich lassen, -bar, -lich)',
    'partizipialattribut': 'participe épithète étendu',
    'nominalisierung': 'nominalisation et verbalisation',
    'indem-sodass': 'indem, sodass, so … dass',
    'je-desto-umso': 'je … desto / umso',
    'modalverben-subjektiv': 'verbes de modalité au sens subjectif (soll, dürfte, muss)',
    'genitivpraepositionen': 'prépositions au génitif (aufgrund, angesichts, infolge…)',
    'nomen-verb-verbindungen': 'locutions verbo-nominales',
    'konjunktiv1-redewiedergabe': 'Konjunktiv I et discours rapporté',
    'futur2-vermutung': 'Futur II et supposition',
    'konzessiv-auch-wenn': 'concession : auch wenn, selbst wenn, wenngleich',
    'als-ob': 'comparaison irréelle : als ob, als wenn',
    'adjektive-mit-praepositionen': 'adjectifs et noms à préposition',
    'zustandspassiv': 'passif d’état',
    'nominalstil': 'style nominal ou verbal',
    'relativsaetze-wer-was': 'relatives avec wer, was, wo(r) + préposition',
    'genitivattribut': 'complément au génitif',
    'modalpartikeln': 'particules modales',
    'textkohaerenz': 'cohésion du texte, renvois',
    'mittelfeld': 'ordre des compléments au milieu de la phrase, place de nicht',
    'funktionsverbgefuege': 'locutions verbales figées (zur Sprache bringen)',
    'diplomatie-konjunktiv2': 'diplomatie et atténuation (Konjunktiv II)',
  },
  entrainement: {
    title: 'Exercices B2',
    description: 'Séries corrigées et productions pour s’entraîner librement au niveau B2, classées par compétence : '
      + 'compréhension écrite et orale, vocabulaire, grammaire, prononciation, production écrite et orale.',
    order: TYPE_ORDER,
    settings: {
      successCriteria: 'Entraînement libre : une série est réussie à partir de 60 % de bonnes réponses ; en dessous, ou si des '
        + 'questions sont à revoir, elle revient dans « À revoir ». Les productions sont corrigées sur une grille de 20 points.',
      passPercent: 60,
    },
  },
  certification: {
    title: 'Préparer une certification B2',
    description: `Deux modèles d’épreuves B2 : Lesen, Hören, Schreiben et Sprechen, avec durées, barème et seuil indicatifs. ${MENTION_CERTIFICATION}`,
    models: [1, 2],
    passPercent: 60,
    settings: {
      successCriteria: 'Seuil indicatif : 60 % des points dans chaque épreuve (Lesen, Hören, Schreiben, Sprechen). Les épreuves '
        + 'écrites et orales sont notées sur une grille de 20 points, ramenée aux points de la partie.',
      passPercent: 60,
    },
  },
};

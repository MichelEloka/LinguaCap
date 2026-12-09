// Banques A2 (lot C0) : étiquettes admises, ordre des types, modèles de certification, réglages des deux documents.
// Les volumes, longueurs, durées et la structure des épreuves sont dans infra/content/level-profiles.mjs (profil a2, bank).
import { MENTION_CERTIFICATION, TYPE_ORDER } from '../../lib.mjs';

export default {
  levelId: 'a2',
  // thema:<slug> : modules du cours A2 (identifiant sans « a2- » ni « -atelier »), pour relier une série à la séance en cours.
  themes: {
    reisen: 'Voyages et vacances',
    gesundheit: 'Santé et forme',
    wohnen: 'Se loger, vivre ensemble',
    demarches: 'Démarches et rendez-vous',
    reparations: 'Pannes et réparations',
    arbeit: 'Travail et métiers',
    connecteurs: 'Relier ses idées : cause, conséquence, opposition',
    beziehungen: 'Amis et relations',
    'verbes-prepositions': 'Centres d’intérêt et échanges',
    kultur: 'École, traditions, environnement',
    berlin: 'Ville et histoire',
    einkaufen: 'Achats, vêtements et services',
  },
  // gram:<slug> : notions du cours A2 (grammarFocus des modules V4, regroupées).
  notions: {
    'perfekt-haben-sein': 'Perfekt avec haben ou sein, participe passé',
    'praeteritum-modalverben-sein-haben': 'prétérit de sein, haben et des verbes de modalité',
    'modaux-muessen-sollen-duerfen': 'müssen, sollen, dürfen',
    'imperatif': 'impératif (du, ihr, Sie)',
    'verbes-separables': 'verbes séparables',
    'verbes-datif': 'datif : verbes (helfen, gefallen, wehtun…), articles et pronoms',
    'wechselpraepositionen-wo-wohin': 'prépositions mixtes : wo ? (datif) / wohin ? (accusatif)',
    'stellen-stehen-legen-liegen-haengen': 'stellen/stehen, legen/liegen, hängen',
    'destinations-nach-in-an': 'destinations : nach, in, an, zu',
    'itineraire-datif': 'indiquer un chemin (prépositions + datif)',
    'vor-seit-von-bis': 'temps : vor, seit, von … bis, zwischen, am, um',
    'weil-dass-verbe-final': 'weil, dass : verbe à la fin',
    'connecteurs-weil-denn-deshalb-trotzdem': 'denn, deshalb, trotzdem, aber',
    'question-indirecte': 'question indirecte (ob, wo, wann…)',
    'adjektivendungen': 'terminaisons des adjectifs',
    'comparatif-superlatif': 'comparatif et superlatif, als et wie',
    'verbes-pronominaux': 'verbes pronominaux',
    'verbes-prepositions-cas': 'verbes à préposition (warten auf…), wo(r) + préposition',
    'demande-polie-koennte-waere': 'demandes polies : könnte, würde, hätte gern, wäre',
    'dieser-welcher-adjectif': 'dieser, welcher',
    'avis-dass-meinung': 'donner son avis : ich finde, dass… ; meiner Meinung nach',
    'registre-du-sie': 'registre : du ou Sie',
  },
  entrainement: {
    title: 'Exercices A2',
    description: 'Séries corrigées et productions pour s’entraîner librement au niveau A2, classées par compétence : '
      + 'compréhension écrite et orale, vocabulaire, grammaire, prononciation, production écrite et orale.',
    order: TYPE_ORDER,
    settings: {
      successCriteria: 'Entraînement libre : une série est réussie à partir de 60 % de bonnes réponses ; en dessous, ou si des '
        + 'questions sont à revoir, elle revient dans « À revoir ». Les productions sont corrigées sur une grille de 20 points.',
      passPercent: 60,
    },
  },
  certification: {
    title: 'Préparer une certification A2',
    description: `Deux modèles d’épreuves A2 : Lesen, Hören, Schreiben et Sprechen, avec durées, barème et seuil indicatifs. ${MENTION_CERTIFICATION}`,
    models: [1, 2],
    passPercent: 60,
    settings: {
      successCriteria: 'Seuil indicatif : 60 % des points dans chaque épreuve (Lesen, Hören, Schreiben, Sprechen). Les épreuves '
        + 'écrites et orales sont notées sur une grille de 20 points, ramenée aux points de la partie.',
      passPercent: 60,
    },
  },
};

// Profils de niveau des contenus (plan « Cours B1 et B2 complets », §3.4) : règles de construction et de contrôle propres
// à chaque niveau, lues par build-v4.mjs, build-b.mjs, build-common.mjs et check-content.mjs. Les valeurs A1 et A2 sont
// celles de la V4 (format 4), déplacées sans changement ; B1 et B2 décrivent le format 5. Un niveau sans profil (C1, C2)
// reçoit le profil B2, avec un avertissement. Règles du B2 : content/b/README.md, section « Profil B2 ». Le bloc bank de
// chaque profil règle les banques de l'espace exercices (format 6, build-exercices.mjs, content/exercices/README.md) ;
// son bloc bank.exam, les examens de passage (EVO-017, build-exercices.mjs --kind examen, content/examens/README.md).
// Les examens blancs (EVO-018, EVO-020, --kind blanc, content/blancs/README.md) suivent MOCK et le profil de leur format
// (MOCK_FORMATS, construit d'après content/blancs/formats.mjs), et non le profil du niveau.

import { COMPETENCES_NOTEES, FORMATS_BLANCS } from '../../content/blancs/formats.mjs';

/** Identifiant de niveau de parcours : a1 … c2 (échelle CECRL, minuscules). */
export const LEVEL_ID = /^[abc][12]$/;
export const isLevelId = (value) => typeof value === 'string' && LEVEL_ID.test(value);

const wordCount = (text) => String(text ?? '').trim().split(/\s+/).filter(Boolean).length;

/** Gabarit d'un module B : suffixe d'identifiant d'activité → type attendu ; une liste donne des variantes. */
const B1_THEME = [['einstieg', 'lesson'], ['lesen', 'exercise'], ['hoeren', 'exercise'], ['entdecken', 'exercise'],
  ['regel', 'lesson'], ['grammatik', 'exercise'], ['wortschatz', 'exercise'], ['redemittel', 'exercise'],
  [['hoeren2', 'lesen2'], 'exercise'], ['kontrolle', 'exercise']];
const B1_ATELIER = [['modell', 'lesson'], ['interaktion', 'exercise'], ['mediation', 'exercise'], ['korrektur', 'exercise'],
  ['pruefung', 'exercise'], ['schreiben', 'mission'], ['sprechen', 'mission'], ['bilan', 'lesson']];
/** Gabarit B2 (plan §1.4) : -redemittel quitte le thème ; à l'atelier, -interaktion devient -diskussion (4 speak). */
const B2_THEME = B1_THEME.filter(([suffix]) => suffix !== 'redemittel');
const B2_ATELIER = B1_ATELIER.map(([suffix, kind]) => [suffix === 'interaktion' ? 'diskussion' : suffix, kind]);

const V4 = {
  format: 4,
  /** Marqueurs de consigne bilingue ([fr], [fr?]) : interdits avant le format 5. */
  markers: 'none',
  /** Activités par module, durée d'une activité et d'un module (minutes), questions par exercice. */
  activities: [4, 16],
  activityMinutes: [5, 20],
  moduleMinutes: [55, 180],
  questions: [3, 10],
  /** Durées conseillées (avertissement) : leçon, exercice, répétition seule, mission. */
  durations: { lesson: [10, 15], exercise: [8, 12], speak: [8, 10], mission: [15, 20] },
  /** Explication d'une question typée : longueur admise et conseillée. */
  explanation: { min: 10, max: 600, advised: 400 },
  description: [20, 5000],
  /** Répétition : nombre de mots, seuil par défaut (80 jusqu'à 3 mots, 75 au-delà). */
  speakWords: [2, 12],
  threshold: (text) => (wordCount(text) <= 3 ? 80 : 75),
  /** Exercice « Répéter à voix haute » attendu : portée (all, theme, atelier), nombre de speak, exercice de speak seuls. */
  speakDrill: { scope: 'all', count: [4, 6], speakOnly: true },
  /** Dictées par module : portée (all, theme ou « à partir de » un module), nombre, longueur en mots (null : avertissement à 25). */
  dictations: { scope: 'all', count: [2, 4], words: null },
  /** Son de synthèse (caractères prononcés) et extrait natif (secondes). */
  synthCharacters: 2500,
  nativeSeconds: 240,
  /** Lexique : entrées par module (thème, atelier, modules de sons du début de l'A1). */
  vocabulary: { theme: [10, 30], atelier: [10, 30], sound: [6, 30] },
  soundModules: [],
  /** Missions : bornes par niveau ; criteria « optional » (aucune aujourd'hui) ou « required » (grille de 20 points). */
  missions: { oralSeconds: [30, 120], maxChars: [200, 1500], minWords: [0, 200], criteria: 'optional', perAtelier: null },
  /** Exercice de grammaire attendu si le module a un grammarFocus : titre « S’entraîner : … », 6 questions. */
  grammar: { by: 'title', pattern: /^S[’']entraîner/, min: 6 },
  /** Gabarit d'identifiants d'activité (B seulement). */
  template: null,
  /** Débit des sons d'après le manifeste : lengthScale minimal ou fourchette, tempo maximal des enregistrements natifs. */
  rate: null,
  /** Construction : profil lent des dictées et répétitions (null : profil du module), son du lexique, voix par défaut. */
  build: { questionProfile: null, lexiconProfile: 'a1-debut', lexiconVoice: 'sprecher', lexiconPause: 0.9,
    dictationVoices: ['sprecherin'], speakVoices: ['sprecherin'], missionMinWords: 25 },
  /** Prérequis par défaut (level.json sans bloc catalogue) : le diagnostic vérifie alors les acquis de ce niveau. */
  prerequisiteLevelId: null,
  // Règles ajoutées pour les niveaux B (null : non contrôlé ; les niveaux A et le B1 gardent leur comportement).
  /** Longueur du document à lire (mots hors consignes, intertitres et gloses) des activités dont l'id finit par un suffixe. */
  reading: null,
  /** Durée de l'écoute principale (secondes) par suffixe d'activité : manifeste audio, sinon estimation d'après le script. */
  listening: null,
  /** Prise de notes de l'écoute principale : nombre de fill et trous par fill (avertissement). */
  noteTaking: null,
  /** Questions d'inférence du texte principal : choice à 4 options attendus (avertissement). */
  inference: null,
  /** Nombre de paires d'un match et de jetons d'un order conseillés (avertissement), seuil exact des répétitions. */
  matchPairs: null,
  orderTokens: null,
  speakThreshold: null,
  /** Langue des titres d'activité et des explications contrôlée (« de » : titres et explications en allemand). */
  language: null,
  /** Aide française repliée conseillée ([fr?]) : explications et leçons par suffixe ; consignes, liste et grille des missions. */
  foldAdvised: null,
  /** Place des bonnes réponses des choice : part maximale d'un même rang ; longueur relative et part « la plus longue ». */
  choiceBalance: { rankShare: 0.5, lengthRatio: null, longestShare: null },
};

/**
 * Banques de l'espace exercices (format 6, plan P2 §7.6 et annexe « Banques », build-exercices.mjs) : règles communes
 * à tous les niveaux. Les volumes, longueurs, durées d'écoute, bornes des productions et la structure des épreuves de
 * certification sont propres à chaque niveau (bank, plus bas). Les cours (formats 4 et 5) ne lisent pas ce bloc.
 */
const BANK = {
  /** Questions d'une série d'entraînement et d'une partie fermée de certification. */
  questions: [6, 12],
  certificationQuestions: [3, 15],
  /** Durées (minutes) : série corrigée, production d'entraînement, partie et épreuve de certification. */
  seriesMinutes: [4, 16],
  productionMinutes: [8, 40],
  partMinutes: [2, 75],
  sectionMinutes: [5, 90],
  /** Étiquettes d'une série (thema:, gram:, laut:) et difficulté (1 découverte, 2 consolidation, 3 défi). */
  tags: [1, 6],
  difficulty: [1, 3],
  /** Grille d'une production : 3 à 5 critères, 20 points ; seuil de réussite d'un modèle et d'une épreuve. */
  criteria: [3, 5],
  criteriaPoints: 20,
  passPercent: [50, 80],
  /** Place de la bonne réponse dans une série (annexe §1 : position dominante signalée au-delà de 40 %). */
  choiceBalance: { rankShare: 0.4, lengthRatio: 1.35, longestShare: 0.45 },
  /** Volumes atteints à 90 % au moins (avertissement en dessous). */
  volumeShare: 0.9,
};
/** Volumes de la vague 1 (annexe §4) : séries et questions par type, tâches des productions. */
const volumes = (voc, gram, lect, ecout, pron, tasks) => ({
  voc: { series: voc, questions: voc * 10 }, gram: { series: gram, questions: gram * 10 },
  lect: { series: lect, questions: lect * 6 }, ecout: { series: ecout + 2, questions: (ecout + 2) * 6 },
  pron: { series: pron, questions: pron * 8 }, ecrit: { tasks }, oral: { tasks },
});
/** Structure des épreuves de certification (annexe §5) : parties, items (épreuves fermées), durée en minutes. */
const exam = (lesen, hoeren, schreiben, sprechen) => ({
  lesen: { parts: lesen[0], items: lesen[1], minutes: lesen[2] }, hoeren: { parts: hoeren[0], items: hoeren[1], minutes: hoeren[2] },
  schreiben: { parts: schreiben[0], minutes: schreiben[1] }, sprechen: { parts: sprechen[0], minutes: sprechen[1] },
});

/**
 * Examens de passage (EVO-017, plan vague 3 §8.9, genre de version exam) : règles communes. Une variante reprend la
 * structure des modèles P2 du même niveau (formes parallèles) ; la structure détaillée de chaque partie (items, choix,
 * points, minutes, consigne, bornes des productions) est imposée par content/examens/source/<niveau>/_level.mjs et doit
 * correspondre au profil ci-dessous ; les variantes d'un niveau sont identiques en structure.
 */
const EXAM = {
  /** Variantes publiées par niveau (le catalogue en exige 3 pour publier) ; parties par variante au plus. */
  variants: 3,
  maxParts: 20,
  /** Items d'une partie fermée ; durée d'une partie et d'une épreuve (minutes) ; seuil de chaque épreuve. */
  partQuestions: [3, 15],
  partMinutes: [2, 75],
  sectionMinutes: [5, 90],
  passPercent: [50, 80],
  /** Grille d'une production : 3 à 5 critères, 20 points, ramenés aux points de la partie. */
  criteria: [3, 5],
  criteriaPoints: 20,
  /**
   * Parité entre variantes d'un niveau : longueur du document d'une même partie à ±20 % de la moyenne, durée des sons
   * d'une même partie à ±25 % (mesurée après synthèse ; estimée d'après le script avant).
   */
  parity: { text: 0.2, audio: 0.25 },
  /** Fuite : aucune suite de 8 mots commune avec les cours, les banques P2 ou une autre variante (formules exclues). */
  sharedWords: 8,
  /** Une suite présente dans 3 activités des racines de référence au moins est une formule (consigne), pas un contenu. */
  formulaOwners: 3,
  /**
   * Consigne servie d'une partie (instructions : consigne, document, bornes) : conseillée sous 4 000 caractères, 12 000 au
   * plus (borne du catalogue, MAX_EXAM_INSTRUCTIONS : les textes à lire du B2 y figurent en entier).
   */
  instructionsChars: [4000, 12000],
  /** Place de la bonne réponse sur une variante (hors vrai ou faux) et longueur relative, comme les banques. */
  choiceBalance: { rankShare: 0.4, lengthRatio: 1.35, longestShare: 0.45 },
};
/**
 * Profil d'examen d'un niveau : par épreuve [parties, items, minutes, points] (items 0 pour une production), puis
 * nombres attendus d'une variante (questions, productions, sons et images approchés).
 */
const examen = (lesen, hoeren, schreiben, sprechen, { questions, productions, sounds, images }) => ({
  ...EXAM,
  sections: Object.fromEntries(Object.entries({ lesen, hoeren, schreiben, sprechen })
    .map(([section, [parts, items, minutes, points]]) => [section, { parts, items, minutes, points }])),
  minutes: lesen[2] + hoeren[2] + schreiben[2] + sprechen[2],
  writtenMinutes: lesen[2] + hoeren[2] + schreiben[2],
  questions, productions, sounds, images,
});

const B = {
  ...V4,
  format: 5,
  activities: [6, 14],
  activityMinutes: [5, 30],
  moduleMinutes: [100, 150],
  durations: { lesson: [6, 15], exercise: [8, 20], speak: [8, 10], mission: [20, 30] },
  description: [20, 8000],
  synthCharacters: 5000,
  vocabulary: { theme: [15, 30], atelier: [10, 20], sound: [15, 30] },
  grammar: { by: 'id', suffix: '-grammatik', min: 6, scope: 'theme' },
  // Voix variées : répétitions par Kerstin et Thorsten (modèles clairs), dictées en rotation si la question n'a pas de voix.
  build: { questionProfile: null, lexiconProfile: null, lexiconVoice: 'sprecher', lexiconPause: 0.9,
    dictationVoices: ['sprecherin', 'mann2', 'frau2', 'sprecher'], speakVoices: ['sprecherin', 'sprecher'], missionMinWords: 40 },
};

export const PROFILES = {
  a1: {
    ...V4,
    levelId: 'a1',
    soundModules: ['a1-abc', 'a1-voyelles', 'a1-rythme'],
    dictations: { scope: 'from', from: 'a1-zahlen', count: [2, 4], words: null },
    rate: { lengthScaleMin: 1.3, nativeTempoMax: 0.88 },
    build: { ...V4.build, questionProfile: 'a1-debut', missionMinWords: 25 },
    budget: { min: 2200, max: 2300 },
    // Banque A1 : textes de 40 à 90 mots, écoutes de 20 à 60 s, productions courtes (message de 30 mots environ).
    bank: { ...BANK, audioProfile: 'a1-suite', volumes: volumes(14, 14, 10, 10, 8, 6), reading: [40, 90], listening: [20, 60],
      missions: { oralSeconds: [30, 120], maxChars: [200, 800], minWords: [5, 40] },
      certification: exam([3, 15, 25], [3, 15, 20], [2, 20], [3, 15]),
      // Examen de passage A1 : 11 parties (3/3/2/3), 30 questions, 5 productions, 80 min (25/20/20/15), 15 points par épreuve.
      exam: examen([3, 15, 25, 15], [3, 15, 20, 15], [2, 0, 20, 15], [3, 0, 15, 15], { questions: 30, productions: 5, sounds: 18, images: 8 }) },
  },
  a2: {
    ...V4,
    levelId: 'a2',
    build: { ...V4.build, missionMinWords: 40 },
    budget: { min: 2050, max: 2200 },
    prerequisiteLevelId: 'a1',
    bank: { ...BANK, audioProfile: 'a2-suite', volumes: volumes(16, 16, 12, 12, 8, 8), reading: [80, 160], listening: [30, 90],
      missions: { oralSeconds: [45, 180], maxChars: [300, 1200], minWords: [20, 70] },
      certification: exam([4, 20, 30], [4, 20, 30], [2, 30], [3, 15]),
      // Examen de passage A2 : 13 parties (4/4/2/3), 40 questions, 5 productions, 105 min (30/30/30/15), 20 points par épreuve.
      exam: examen([4, 20, 30, 20], [4, 20, 30, 20], [2, 0, 30, 20], [3, 0, 15, 20], { questions: 40, productions: 5, sounds: 15, images: 5 }) },
  },
  b1: {
    ...B,
    levelId: 'b1',
    markers: 'beside',
    explanation: { min: 10, max: 700, advised: 500 },
    speakWords: [4, 16],
    threshold: (text) => (wordCount(text) > 10 ? 70 : 75),
    speakDrill: { scope: 'theme', count: [4, 6], speakOnly: true },
    dictations: { scope: 'theme', count: [1, 2], words: [8, 20] },
    nativeSeconds: 240,
    missions: { oralSeconds: [90, 180], maxChars: [1000, 1500], minWords: [40, 120], criteria: 'required', perAtelier: 2 },
    template: { theme: B1_THEME, atelier: B1_ATELIER },
    rate: { lengthScale: [0.95, 1.1] },
    build: { ...B.build, lexiconProfile: 'b1-lexique' },
    audio: { debut: 'b1-debut', suite: 'b1-suite', debutModules: 8 },
    budget: { min: 2950, max: 3100 },
    prerequisiteLevelId: 'a2',
    // Texte principal de 250 à 400 mots (B1 livré : 269 à 388 mots hors consignes).
    reading: { suffixes: ['-lesen'], words: [250, 400] },
    bank: { ...BANK, audioProfile: 'b1-suite', volumes: volumes(16, 18, 12, 12, 6, 8), reading: [200, 400], listening: [60, 120],
      missions: { oralSeconds: [60, 240], maxChars: [600, 2000], minWords: [50, 150] },
      certification: exam([5, 30, 65], [4, 30, 40], [3, 60], [3, 15]),
      // Examen de passage B1 : 15 parties (5/4/3/3), 60 questions, 6 productions, 180 min (65/40/60/15), 30/30/100/100 points.
      exam: examen([5, 30, 65, 30], [4, 30, 40, 30], [3, 0, 60, 100], [3, 0, 15, 100], { questions: 60, productions: 6, sounds: 13, images: 0 }) },
  },
  // B2 (phase 2, lot S5), réglé d'après le B1 livré (thème 128–130 min en 10 activités, atelier 116–118 min en 8,
  // explications de 57 à 317 caractères, écoutes de 94 à 137 s, 16 à 18 caractères prononcés par seconde) et le gabarit
  // B2 (plan §1.4, §1.5, §2.1, §2.2) : consignes, règles et explications en allemand avec aide française repliée ([fr?],
  // jamais [fr]) ; titres d'activité en allemand ; textes de 450 à 700 mots ; écoutes de 3 à 5 minutes avec prise de
  // notes longue ; dictées facultatives ; répétitions seulement dans -diskussion (4 speak de 8 à 20 mots, seuil 70) ;
  // missions de 1 500 à 3 000 caractères (150 à 250 mots) et de 120 à 300 secondes, grilles B2 de 20 points.
  b2: {
    ...B,
    levelId: 'b2',
    markers: 'fold',
    // Thème de 9 activités (environ 125–140 min : -lesen et -hoeren de 20 à 25 min), atelier de 8 (115–130 min, écrit de
    // 25 à 30 min) ; un exercice de lecture longue ou d'entraînement au format peut durer 25 minutes.
    durations: { lesson: [6, 15], exercise: [8, 25], speak: [8, 10], mission: [20, 30] },
    // Allemand avec aide repliée : environ deux fois la longueur d'une explication B1.
    explanation: { min: 10, max: 1000, advised: 800 },
    speakWords: [8, 20],
    threshold: () => 70,
    speakThreshold: 70,
    speakDrill: { scope: 'atelier', suffix: '-diskussion', count: [4, 6], speakOnly: false },
    dictations: { scope: 'theme', count: [0, 2], words: [8, 20] },
    nativeSeconds: 300,
    missions: { oralSeconds: [120, 300], maxChars: [1500, 3000], minWords: [100, 220], criteria: 'required', perAtelier: 2 },
    template: { theme: B2_THEME, atelier: B2_ATELIER },
    rate: { lengthScale: [0.92, 1.05] },
    build: { ...B.build, lexiconProfile: 'b2-lexique' },
    audio: { debut: 'b2-debut', suite: 'b2-suite', debutModules: 8 },
    budget: { min: 2950, max: 3100 },
    prerequisiteLevelId: 'b1',
    reading: { suffixes: ['-lesen'], words: [450, 700] },
    // -hoeren : dialogue, interview ou débat de 3 à 5 min ; -hoeren2 : extrait authentique de 2 à 5 min (lot M2).
    listening: { '-hoeren': [180, 300], '-hoeren2': [120, 300] },
    noteTaking: { suffix: '-hoeren', fills: 2, blanks: [4, 8] },
    inference: { suffix: '-lesen', fourOptions: 2 },
    matchPairs: [4, 6],
    orderTokens: [8, 14],
    language: 'de',
    foldAdvised: { explanations: ['-entdecken', '-grammatik'], lessons: ['-regel'], mission: true },
    // Leçons du B1 : bonne réponse au même rang dans 43 % des choice au plus, jamais plus de 1,35 fois plus longue que le
    // plus long distracteur, et la plus longue des options dans une proportion proche du hasard (45 % au plus).
    choiceBalance: { rankShare: 0.43, lengthRatio: 1.35, longestShare: 0.45 },
    bank: { ...BANK, audioProfile: 'b2-suite', volumes: volumes(16, 18, 12, 12, 6, 8), reading: [350, 600], listening: [120, 180],
      missions: { oralSeconds: [90, 300], maxChars: [1200, 3000], minWords: [100, 250] },
      certification: exam([5, 30, 65], [4, 30, 40], [2, 75], [2, 15]),
      // Examen de passage B2 : 13 parties (5/4/2/2), 60 questions, 4 productions, 195 min (65/40/75/15), 30/30/100/100 points.
      exam: examen([5, 30, 65, 30], [4, 30, 40, 30], [2, 0, 75, 100], [2, 0, 15, 100], { questions: 60, productions: 4, sounds: 12, images: 0 }) },
  },
};

/**
 * Profil d'un niveau. Un niveau valide sans profil (c1, c2) prend celui du B2 : le message d'avertissement est passé à
 * warn (une fois par appel). Un identifiant qui n'est pas un niveau CECRL renvoie null.
 */
export function profileOf(levelId, { warn } = {}) {
  if (PROFILES[levelId]) return PROFILES[levelId];
  if (!isLevelId(levelId)) return null;
  warn?.(`niveau ${levelId} sans profil dans level-profiles.mjs : règles du B2 appliquées`);
  return {
    ...PROFILES.b2, levelId, fallback: true,
    build: { ...PROFILES.b2.build, lexiconProfile: `${levelId}-lexique` },
    audio: { debut: `${levelId}-debut`, suite: `${levelId}-suite`, debutModules: 8 },
    prerequisiteLevelId: null,
  };
}

/**
 * Examens blancs (EVO-018, EVO-020, plan vague 4 §4.5 et §5.4, genre de version mock) : règles communes à tous les formats.
 * Le détail de chaque partie (items, formats des questions, minutes, consignes, grilles, bornes) est imposé par
 * content/blancs/source/<niveau>/_level.mjs et doit correspondre au profil de son format (MOCK_FORMATS, ci-dessous).
 */
export const MOCK = Object.freeze({
  /** Parties par sujet au plus (catalogue) ; items d'une partie fermée ; durées d'une partie et d'une épreuve (minutes). */
  maxParts: 20,
  partQuestions: [3, 15],
  partMinutes: [2, 75],
  sectionMinutes: [5, 120],
  passPercent: [50, 80],
  /** Grille d'une production : 3 à 5 critères sur 20 points, ramenés aux points de la partie. */
  criteria: [3, 5],
  criteriaPoints: 20,
  /** Liste partagée d'une partie (banque de mots, titres, annonces) : 4 à 15 choix ; préparation de l'oral (minutes). */
  liste: [4, 15],
  preparationMinutes: [0, 20],
  /** Descripteur de format servi avec le sujet (catalogue.exam_variants.format) : 4 Ko au plus. */
  descriptorBytes: 4096,
  /** Parité entre sujets d'un même format (s'il y en a plusieurs) : texte ±20 %, sons ±25 %. */
  parity: { text: 0.2, audio: 0.25 },
  /** Fuites : aucune suite de 8 mots commune avec les cours, les banques P2, les examens de passage ni un autre sujet. */
  sharedWords: 8,
  formulaOwners: 3,
  instructionsChars: [4000, 12000],
  choiceBalance: { rankShare: 0.4, lengthRatio: 1.35, longestShare: 0.45 },
});

/**
 * Profil de chaque format (content/blancs/formats.mjs) : épreuves chronométrées dans l'ordre, minutes (préparation de
 * l'oral comprise), compétences notées avec leurs parties, questions (une par point) et points, productions, règle.
 *   MOCK_FORMATS['telc-b1'].skills.sprachbausteine → { section: 'lesen', parts: 2, items: 20, points: 20, mode: 'closed' }
 */
export const MOCK_FORMATS = Object.freeze(Object.fromEntries(Object.values(FORMATS_BLANCS).map((format) => {
  const skills = Object.fromEntries(format.skills.map(({ id, section, parts }) => {
    const { mode, competence } = COMPETENCES_NOTEES[id];
    const items = mode === 'closed' ? format.profil.items[id] : 0;
    const points = mode === 'closed' ? items : format.profil.points[id];
    return [id, { section, parts, items, points, mode, competence }];
  }));
  const sections = Object.fromEntries(format.order.map((section) => [section, { ...format.sections[section],
    skills: format.skills.filter((skill) => skill.section === section).map((skill) => skill.id) }]));
  const minutes = format.order.reduce((total, section) => total + format.sections[section].minutes, 0);
  const writtenMinutes = minutes - (format.sections.sprechen?.minutes ?? 0);
  const questions = Object.values(skills).reduce((total, skill) => total + skill.items, 0);
  const productions = Object.values(skills).filter((skill) => skill.mode !== 'closed').reduce((total, skill) => total + skill.parts, 0);
  return [format.id, Object.freeze({ ...MOCK, id: format.id, family: format.family, levelId: format.levelId, order: [...format.order],
    sections, skills, minutes, writtenMinutes, preparationMinutes: format.oral.preparationMinutes, questions, productions,
    parts: format.skills.reduce((total, skill) => total + skill.parts, 0), rule: format.scoring.rule })];
})));

/** Module « atelier » (production, médiation, examen) ou « thème » (compréhension, grammaire, lexique). */
export const isAtelier = (moduleId) => /-atelier$/.test(String(moduleId ?? ''));

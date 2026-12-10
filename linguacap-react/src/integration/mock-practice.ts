/*
 * Simulateur de l'espace exercices (EVO-045, formes de practice.ts) — fichier du lot F2, branché par mock-api.ts (lot S0) :
 * ses routes passent avant celles de mock-api.ts ; `next()` rend la main aux routes de base pour tout ce qui n'est pas une
 * banque (cours, Ciné-club, autres versions).
 *
 * - Banques par niveau publié (A1, A2, B1) : une version `practice` (un module par type, séries de 6 à 12 questions,
 *   productions sur grille) et une version `certification` (deux modèles, quatre épreuves, parties numérotées). Quelques
 *   séries sont rédigées en entier (B1 : grammaire 1 et 2, vocabulaire 1, lecture 1, écoute 1, écrit 1, oral 1, Lesen
 *   Teil 1, Schreiben Teil 1, Sprechen Teil 1 du modèle 1 ; A1 : vocabulaire 1, grammaire 1) ; les autres portent des
 *   questions de simulateur (la proposition attendue est annoncée), comme les activités non détaillées de mock-api.ts.
 * - Routes : GET /learning/practice, /learning/practice-recommendations (GET, POST, …/dismiss ; une proposition porte sur
 *   une série, une partie d'un modèle ou un sujet d'examen blanc « b1-m3 », « b1-c1 », lu dans mock-blancs.ts) ; lecture d'une série par
 *   /learning/library/{versionId}/activities/{activityId}, remise par /assessments/exercises (corrigé figé dans les
 *   remises de l'état), productions par /assessments/missions (puis routes de base : envoi, retour sur grille) ; file de
 *   corrections complétée (`context: 'practice'`) ; corrigé de l'entraînement au bilan après la remise (`review`) ;
 *   éditeur du catalogue : versions par genre (`kind`), brouillons, contrôles, publication et retrait des banques.
 * - Données de départ (Léa, élève suivie par Marie Weber) : séries B1 faites (grammaire à revoir, moyenne faible),
 *   écrit B1 corrigé sur grille, deux parties de Lesen faites, Schreiben Teil 1 remis (dans les corrections de Marie
 *   Weber, étiquette « Entraînement »), série d'écoute B1 proposée par Marie Weber ; séries A1 faites.
 */
import type { LevelCode, LibraryActivity, LibraryPlacement, PracticeView } from './v2';
import { levelRank } from './v2';
import type {
  AnswerNotice, ChoiceReview, DictationSpec, DraftQuestionV4, ExerciseResult, FillSpec, Grade, MatchSpec, MissionCriterion, MissionDefinition,
  OrderSpec, QuestionItem, QuestionReview, QuestionView, ReviewQueueItem,
} from './v4';
import { missionMaxScore } from './v4';
import {
  canEditCatalogue, conflict, extensionState, forbidden, IDS, invalid, learnerById, levelTitle, newId, notFound, now, requireLearner, state,
  userById, UUID, VERSIONS, type Context, type GradeRec, type Json, type MissionRec, type Route, type UserRec,
} from './mock-api';
import type {
  CertificationModel, CertificationPart, CertificationSection, PracticeLastResult, PracticeLevel, PracticeMissionState, PracticeOverview,
  PracticeRecommendation, PracticeRecommendationItem, PracticeSeries, PracticeSkill, PracticeSkillView,
} from './practice';
import { practiceGroupOf, practiceLimits, practiceSkillLabels, practiceSkills, REVIEW_BELOW_PERCENT, sectionLabels } from './practice';
import { isMockKey } from './blancs';
import { proposedMockSubject } from './mock-blancs';

// ---------------------------------------------------------------------------------------------------------------------
// Contenus des banques
// ---------------------------------------------------------------------------------------------------------------------

type BankKind = 'practice' | 'certification';
interface Item {
  id: string; title: string; kind: 'exercise' | 'mission'; minutes: number; tags: string[]; difficulty: number;
  lesson: { title: string; description: string }; transcript: string | null; questions: DraftQuestionV4[];
  mission: (MissionDefinition & { criteria: MissionCriterion[] }) | null;
  /** Support sonore de l'activité (écoute, répliques du partenaire) ; `questionAudio` : un son par question. */
  audio: { caption: string } | null; questionAudio: boolean;
  section?: CertificationSection; teil?: number; maxPoints?: number;
}
interface BankModule { id: string; title: string; objective: string; skill: PracticeSkill; items: Item[] }
interface SectionDef { section: CertificationSection; minutes: number; passPercent: number; strategies: string; items: Item[] }
interface ModelDef { id: string; model: number; title: string; passPercent: number; sections: SectionDef[] }
interface Bank { code: LevelCode; practiceId: string; certificationId: string; modules: BankModule[]; models: ModelDef[] }

const skillCodes: Record<PracticeSkill, string> = {
  vocabulaire: 'voc', grammaire: 'gram', lecture: 'lect', ecoute: 'ecout', prononciation: 'pron', ecrit: 'ecrit', oral: 'oral',
};
const skillCompetences: Record<PracticeSkill, string[]> = {
  vocabulaire: ['lecture', 'expression-ecrite'], grammaire: ['lecture', 'expression-ecrite'], lecture: ['lecture'], ecoute: ['ecoute'],
  prononciation: ['ecoute', 'expression-orale'], ecrit: ['expression-ecrite'], oral: ['expression-orale'],
};
const sectionCompetences: Record<CertificationSection, string[]> = {
  lesen: ['lecture'], hoeren: ['ecoute'], schreiben: ['expression-ecrite'], sprechen: ['expression-orale'],
};

const bi = (de: string, fr: string) => `${de} [fr] ${fr}`;
const isB = (code: string) => levelRank(code) >= levelRank('B1');

const choice = (id: string, prompt: string, explanation: string, options: [string, boolean, string | null][]): DraftQuestionV4 => ({
  id, type: 'choice', prompt, moduleRef: null, explanation, spec: null,
  options: options.map(([label, correct, feedback], index) => ({ id: 'abcd'[index], label, correct, feedback })),
});
const typed = (id: string, type: NonNullable<DraftQuestionV4['type']>, prompt: string, explanation: string, spec: DraftQuestionV4['spec']): DraftQuestionV4 => ({
  id, type, prompt, moduleRef: null, explanation, options: [], spec,
});
const fill = (id: string, prompt: string, explanation: string, text: string, blanks: [string[], string | null][]) => typed(id, 'fill', prompt, explanation, {
  text, blanks: blanks.map(([accept, hint], index) => ({ id: String(index + 1), accept, hint, size: Math.max(5, ...accept.map((value) => value.length + 3)) })),
});
const order = (id: string, prompt: string, explanation: string, answers: string[][]) => typed(id, 'order', prompt, explanation, { answers });
const match = (id: string, prompt: string, explanation: string, pairs: [string, string][]) =>
  typed(id, 'match', prompt, explanation, { pairs: pairs.map(([left, right]) => ({ left, right })) });
const richtig = (id: string, statement: string, right: boolean, explanation: string) =>
  choice(id, statement, explanation, [['Richtig', right, null], ['Falsch', !right, null]]);

/** Questions de simulateur : la proposition attendue tourne (a, b, c) et elle est annoncée. */
function filler(code: string, title: string, count: number): DraftQuestionV4[] {
  return Array.from({ length: count }, (_, index) => {
    const number = index + 1;
    const right = 'abc'[number % 3];
    return {
      id: `q${number}`, type: 'choice', moduleRef: null, spec: null,
      prompt: isB(code) ? bi(`Aufgabe ${number} zu „${title}“: Wählen Sie die richtige Antwort.`, `Question ${number} sur « ${title} » : choisissez la bonne réponse.`)
        : `Question ${number} sur « ${title} » : choisissez la bonne réponse.`,
      explanation: 'Dans le simulateur, la proposition annoncée est la réponse attendue ; la vraie banque sert l’explication rédigée de chaque question.',
      options: ['a', 'b', 'c'].map((id) => ({ id, label: `Proposition ${id.toUpperCase()}${id === right ? ' (attendue dans le simulateur)' : ''}`, correct: id === right, feedback: null })),
    };
  });
}

/** Grilles des productions (20 points) : grille B1 standard, grille simplifiée en A1 et A2. */
const GRIDS: Record<'a' | 'b', Record<'ecrit' | 'oral', MissionCriterion[]>> = {
  a: {
    ecrit: [
      { id: 'aufgabe', label: 'Tâche : tous les points de la consigne sont traités', maxPoints: 8 },
      { id: 'wortschatz', label: 'Vocabulaire : mots du quotidien justes et adaptés', maxPoints: 6 },
      { id: 'strukturen', label: 'Structures : verbe conjugué et à la bonne place', maxPoints: 6 },
    ],
    oral: [
      { id: 'aufgabe', label: 'Tâche : tous les points sont dits, dans le temps prévu', maxPoints: 8 },
      { id: 'wortschatz', label: 'Vocabulaire : mots et formules simples, justes', maxPoints: 6 },
      { id: 'aussprache', label: 'Prononciation : compréhensible sans effort', maxPoints: 6 },
    ],
  },
  b: {
    ecrit: [
      { id: 'aufgabe', label: 'Tâche : tous les points sont traités, destinataire et registre (du / Sie) respectés', maxPoints: 5 },
      { id: 'kohaerenz', label: 'Cohérence : texte organisé (début, développement, fin), connecteurs variés', maxPoints: 5 },
      { id: 'wortschatz', label: 'Vocabulaire : précis et assez varié pour le thème, formules adaptées', maxPoints: 5 },
      { id: 'strukturen', label: 'Structures : subordonnées et verbe à la bonne place ; les erreurs ne gênent pas la compréhension', maxPoints: 5 },
    ],
    oral: [
      { id: 'aufgabe', label: 'Tâche : tous les points sont traités dans le temps imparti', maxPoints: 4 },
      { id: 'kohaerenz', label: 'Cohérence et aisance : discours suivi, idées reliées, peu d’hésitations', maxPoints: 4 },
      { id: 'wortschatz', label: 'Vocabulaire : précis, formules d’usage adaptées', maxPoints: 4 },
      { id: 'strukturen', label: 'Structures : phrases variées, verbe à la bonne place', maxPoints: 4 },
      { id: 'aussprache', label: 'Prononciation et intonation : compréhensible, accent de phrase juste', maxPoints: 4 },
    ],
  },
};
const gridOf = (code: string, written: boolean) => GRIDS[isB(code) ? 'b' : 'a'][written ? 'ecrit' : 'oral'];

function exercise(id: string, title: string, minutes: number, tags: string[], difficulty: number, description: string, questions: DraftQuestionV4[],
  extra: Partial<Item> = {}): Item {
  return { id, title, kind: 'exercise', minutes, tags, difficulty, lesson: { title, description }, transcript: null, questions, mission: null,
    audio: null, questionAudio: false, ...extra };
}
function production(code: string, id: string, title: string, minutes: number, tags: string[], difficulty: number, description: string,
  mission: Omit<MissionDefinition, 'criteria'>, extra: Partial<Item> = {}): Item {
  return { id, title, kind: 'mission', minutes, tags, difficulty, lesson: { title, description }, transcript: null, questions: [],
    mission: { ...mission, criteria: gridOf(code, Boolean(mission.written)) }, audio: null, questionAudio: false, ...extra };
}

/** Série non détaillée : questions de simulateur, ou production à consigne abrégée. */
function stub(code: LevelCode, skill: PracticeSkill, number: number, title: string, tags: string[], difficulty: number): Item {
  const id = `${code.toLowerCase()}-x-${skillCodes[skill]}-${String(number).padStart(2, '0')}`;
  const b = isB(code);
  if (skill === 'ecrit' || skill === 'oral') {
    const written = skill === 'ecrit';
    const words = code === 'A1' ? 25 : code === 'A2' ? 40 : 80;
    const description = b
      ? `${bi(written ? `Schreiben Sie einen Text zum Thema „${title}“ (etwa ${words} Wörter).` : `Sprechen Sie etwa zwei Minuten zum Thema „${title}“.`,
        written ? `Écrivez un texte sur le thème « ${title} » (environ ${words} mots).` : `Parlez environ deux minutes sur le thème « ${title} ».`)}\n\n${bi('Der Simulator zeigt eine kurze Aufgabe.', 'Le simulateur présente une consigne abrégée : la vraie banque sert la situation complète.')}`
      : `${written ? `Écrivez un court texte : « ${title} » (environ ${words} mots).` : `Parlez environ une minute : « ${title} ».`}\n\nLe simulateur présente une consigne abrégée : la vraie banque sert la situation complète.`;
    return production(code, id, title, written ? 20 : 12, tags, difficulty, description, {
      oral: written ? null : { prompt: b ? bi('Nehmen Sie Ihre Antwort auf.', 'Enregistrez votre réponse.') : 'Enregistrez votre réponse.', maxSeconds: code === 'B1' ? 150 : 90 },
      written: written ? { prompt: b ? bi('Schreiben Sie Ihren Text.', 'Écrivez votre texte.') : 'Écrivez votre texte.', maxChars: code === 'B1' ? 1200 : 800, minWords: words - 10 } : null,
      checklist: ['J’ai traité chaque point de la consigne.', written ? 'J’ai relu la place du verbe et les terminaisons.' : 'J’ai parlé sans lire un texte préparé.'],
    });
  }
  const count = skill === 'lecture' || skill === 'ecoute' ? 6 : 8;
  const description = b ? bi('Lesen Sie die Aufgaben und wählen Sie die richtige Antwort.', 'Lisez les questions et choisissez la bonne réponse.')
    : 'Lisez chaque question, puis choisissez la bonne réponse.';
  return exercise(id, title, count + 1, tags, difficulty, description, filler(code, title, count), {
    audio: skill === 'ecoute' ? { caption: b ? 'Hörtext' : 'Document sonore' } : null, questionAudio: skill === 'prononciation',
  });
}

// --- B1 : séries détaillées -----------------------------------------------------------------------------------------

const B1_GRAM_1 = exercise('b1-x-gram-01', 'Nebensätze mit weil, dass und obwohl', 8, ['gram:nebensatz', 'thema:arbeit'], 1, [
  bi('Verbinden Sie die Sätze und achten Sie auf die Stellung des Verbs.', 'Reliez les phrases et soignez la place du verbe.'),
  '',
  'RAPPEL',
  '• weil (parce que), dass (que) et obwohl (bien que) ouvrent une subordonnée : le verbe conjugué va à la fin.',
  '• Subordonnée en tête de phrase : la principale commence par son verbe (Weil es regnet, bleibe ich zu Hause.).',
].join('\n'), [
  fill('q1', bi('Ergänzen Sie „weil“, „dass“ oder „obwohl“.', 'Complétez avec « weil », « dass » ou « obwohl ».'),
    '« weil » donne la raison : je me couche tôt parce que je travaille à six heures. « obwohl » marquerait une opposition, « dass » introduirait un contenu (Ich weiß, dass …).',
    'Ich gehe heute früh ins Bett, [[1]] ich morgen um sechs Uhr arbeiten muss.', [[['weil'], null]]),
  fill('q2', bi('Ergänzen Sie „weil“, „dass“ oder „obwohl“.', 'Complétez avec « weil », « dass » ou « obwohl ».'),
    '« obwohl » (bien que) marque une opposition : elle va travailler malgré la fièvre. Avec « weil », la fièvre deviendrait la raison d’aller travailler.',
    'Sie geht heute zur Arbeit, [[1]] sie Fieber hat.', [[['obwohl'], null]]),
  order('q3', bi('Bilden Sie einen Satz mit „dass“.', 'Formez une phrase avec « dass ».'),
    'Après « dass », le verbe conjugué « bist » se place à la fin de la subordonnée. Erreur fréquente : « dass du bist bald wieder gesund ».',
    [['Ich hoffe,', 'dass', 'du', 'bald', 'wieder', 'gesund', 'bist.']]),
  choice('q4', bi('Welcher Satz ist richtig?', 'Quelle phrase est correcte ?'),
    'La subordonnée « Weil der Bus Verspätung hatte » occupe la première place : la principale continue par son verbe (« bin »), puis le sujet.', [
      ['Weil der Bus Verspätung hatte, ich bin zu spät gekommen.', false, 'Après une subordonnée placée en tête, la principale commence par le verbe conjugué : « …, bin ich zu spät gekommen ».'],
      ['Weil der Bus Verspätung hatte, bin ich zu spät gekommen.', true, null],
      ['Weil hatte der Bus Verspätung, bin ich zu spät gekommen.', false, 'Dans la subordonnée avec « weil », le verbe conjugué « hatte » va à la fin.'],
    ]),
  order('q5', bi('Bilden Sie einen Satz mit „obwohl“.', 'Formez une phrase avec « obwohl ».'),
    '« Obwohl » en tête : le verbe « war » termine la subordonnée, puis la principale commence par son verbe « sind ». Sens : nous avons fait la randonnée malgré le mauvais temps.',
    [['Obwohl', 'das', 'Wetter', 'schlecht', 'war,', 'sind', 'wir', 'gewandert.']]),
  choice('q6', bi('Was passt? „Ich finde es gut, ___ du mitkommst.“', 'Qu’est-ce qui convient ?'),
    '« Ich finde es gut, dass … » : « dass » introduit ce que l’on juge (je trouve bien que tu viennes). Le verbe « mitkommst » reste entier à la fin.', [
      ['weil', false, '« weil » donnerait une raison ; ici, la subordonnée est le contenu de ce que l’on trouve bien.'],
      ['obwohl', false, '« obwohl » marque une opposition, ce qui n’a pas de sens après « Ich finde es gut ».'],
      ['dass', true, null],
    ]),
]);

const B1_GRAM_2 = exercise('b1-x-gram-02', 'Relativsätze im Nominativ, Akkusativ und Dativ', 9, ['gram:relativsatz', 'thema:wohnen'], 2, [
  bi('Ergänzen Sie die Relativpronomen.', 'Complétez avec les pronoms relatifs.'),
  '',
  'RAPPEL',
  '• Le pronom relatif prend le genre et le nombre du nom qu’il reprend, et le cas de sa fonction dans la relative.',
  '• Le verbe conjugué va à la fin de la relative.',
].join('\n'), [
  fill('q1', bi('Ergänzen Sie das Relativpronomen.', 'Complétez avec le pronom relatif.'),
    '« Wohnung » est féminin ; dans la relative, c’est le complément d’objet de « besichtigt haben » (accusatif) : « die ».',
    'Das ist die Wohnung, [[1]] wir gestern besichtigt haben.', [[['die'], null]]),
  fill('q2', bi('Ergänzen Sie das Relativpronomen.', 'Complétez avec le pronom relatif.'),
    '« gehören » se construit avec le datif (das Haus gehört dem Vermieter) : masculin datif « dem ».',
    'Der Vermieter, [[1]] das Haus gehört, wohnt im Erdgeschoss.', [[['dem'], null]]),
  choice('q3', bi('Was passt? „Die Nachbarn, ___ neben uns wohnen, sind sehr nett.“', 'Qu’est-ce qui convient ?'),
    '« Nachbarn » est au pluriel et le pronom est sujet de la relative (nominatif) : « die ». Le verbe « wohnen » va à la fin.', [
      ['denen', false, '« denen » est le datif pluriel ; ici, le pronom est sujet de « wohnen » : nominatif.'],
      ['die', true, null],
      ['der', false, '« der » ne reprend pas un nom au pluriel quand il est sujet.'],
    ]),
  order('q4', bi('Bilden Sie einen Relativsatz.', 'Formez une proposition relative.'),
    '« der » reprend « der Kollege », sujet de « helfen » ; l’auxiliaire « hat » se place à la fin, après le participe.',
    [['Das ist der Kollege,', 'der', 'mir', 'beim', 'Umzug', 'geholfen', 'hat.']]),
  match('q5', bi('Was passt zusammen?', 'Associez.'),
    'Neutre accusatif : « das » ; féminin datif après « in » : « in der » ; « helfen » demande le datif : « dem » ; datif pluriel : « denen ».', [
      ['das Zimmer, …', 'das ich gemietet habe'], ['die Stadt, …', 'in der ich wohne'], ['der Freund, …', 'dem ich helfe'], ['die Kinder, …', 'denen ich vorlese'],
    ]),
  choice('q6', bi('Welcher Satz ist richtig?', 'Quelle phrase est correcte ?'),
    'Le pronom « die » reprend « die Küche » à l’accusatif ; dans la relative, l’auxiliaire « haben » se place à la fin.', [
      ['Die Küche, die wir haben renoviert, ist jetzt viel heller.', false, 'Dans la relative, le verbe conjugué « haben » va tout à la fin, après le participe.'],
      ['Die Küche, der wir renoviert haben, ist jetzt viel heller.', false, '« renovieren » demande l’accusatif : féminin accusatif « die », pas « der ».'],
      ['Die Küche, die wir renoviert haben, ist jetzt viel heller.', true, null],
    ]),
]);

const B1_VOC_1 = exercise('b1-x-voc-01', 'Wohnen und Umzug', 8, ['thema:wohnen'], 1,
  bi('Wortschatz rund ums Wohnen: Wählen Sie, ergänzen Sie, ordnen Sie zu.', 'Le vocabulaire du logement : choisissez, complétez, associez.'), [
    match('q1', bi('Was passt zusammen?', 'Associez.'),
      '« die Miete » est le loyer ; « die Kaution », la caution versée à l’entrée ; « die Nebenkosten », les charges (eau, chauffage…) ; « der Vermieter », le bailleur.', [
        ['die Miete', 'le loyer'], ['die Kaution', 'la caution'], ['die Nebenkosten', 'les charges'], ['der Vermieter', 'le bailleur'],
      ]),
    choice('q2', bi('„Die Wohnung kostet 650 Euro warm.“ Was bedeutet „warm“?', 'Que signifie « warm » ?'),
      '« warm » (Warmmiete) : loyer charges comprises, chauffage inclus. Le contraire est « kalt » (Kaltmiete) : le loyer sans les charges.', [
        ['L’appartement est bien isolé et chaud en hiver.', false, 'Dans une annonce, « warm » parle du prix, pas de la température.'],
        ['Le prix comprend les charges et le chauffage.', true, null],
        ['Le prix ne comprend que le loyer, sans charges.', false, 'C’est le sens de « kalt » (Kaltmiete).'],
      ]),
    fill('q3', bi('Ergänzen Sie das Wort.', 'Complétez avec le mot qui manque.'),
      '« der Mietvertrag » est le contrat de location, signé avant d’emménager. Les noms prennent une majuscule en allemand.',
      'Bevor wir einziehen, unterschreiben wir den [[1]] beim Vermieter.', [[['Mietvertrag'], 'contrat de location']]),
    choice('q4', bi('Was passt? „Die Wohnung liegt im dritten ___.“', 'Qu’est-ce qui convient ?'),
      '« im dritten Stock » : au troisième étage. On dit aussi « im dritten Obergeschoss ».', [
        ['Raum', false, '« der Raum » est une pièce, pas un étage.'],
        ['Boden', false, '« der Boden » est le sol (ou le grenier : « der Dachboden »).'],
        ['Stock', true, null],
      ]),
    fill('q5', bi('Ergänzen Sie das Wort.', 'Complétez avec le mot qui manque.'),
      '« die Hausordnung » est le règlement de l’immeuble : bruit, escaliers, poubelles, vélos…',
      'Im Treppenhaus darf man keine Fahrräder abstellen: Das steht in der [[1]].', [[['Hausordnung'], 'règlement de l’immeuble']]),
    choice('q6', bi('Was ist das Gegenteil von „einziehen“?', 'Quel est le contraire de « einziehen » ?'),
      '« einziehen » (emménager) s’oppose à « ausziehen » (quitter un logement).', [
        ['ausziehen', true, null],
        ['umziehen', false, '« umziehen » : changer de logement (ou se changer).'],
        ['anziehen', false, '« anziehen » : s’habiller.'],
      ]),
  ]);

const B1_LECT_1 = exercise('b1-x-lect-01', 'Ein Forumsbeitrag: Arbeiten im Homeoffice', 10, ['thema:arbeit', 'thema:medien'], 2, [
  bi('Lesen Sie den Forumsbeitrag. Beantworten Sie dann die Fragen.', 'Lisez la contribution au forum, puis répondez aux questions.'),
  '',
  'Zwei Jahre Homeoffice – meine Bilanz',
  'Seit zwei Jahren arbeite ich drei Tage pro Woche von zu Hause. Am Anfang fand ich das super: Ich musste nicht mehr eine Stunde mit der S-Bahn fahren und hatte morgens mehr Zeit für meine Kinder.',
  'Inzwischen sehe ich das etwas anders. Zu Hause arbeite ich oft länger als im Büro, weil ich abends noch schnell meine E-Mails lese. Außerdem fehlen mir die Gespräche mit den Kolleginnen und Kollegen in der Kaffeeküche.',
  'Deshalb fahre ich jetzt dienstags und donnerstags wieder ins Büro, auch wenn ich nicht muss. Mein Tipp für alle im Homeoffice: Machen Sie feste Pausen und schalten Sie den Laptop um 18 Uhr aus!',
  'Martina, 41',
].join('\n'), [
  choice('q1', bi('Wie oft arbeitet Martina zu Hause?', 'Combien de fois Martina travaille-t-elle chez elle ?'),
    '« drei Tage pro Woche von zu Hause » : trois jours par semaine. Le mardi et le jeudi sont les jours où elle retourne au bureau.', [
      ['An drei Tagen pro Woche.', true, null],
      ['An allen fünf Arbeitstagen.', false, null],
      ['Nur dienstags und donnerstags.', false, 'Le mardi et le jeudi, elle va au bureau.'],
    ]),
  choice('q2', bi('Was fand Martina am Anfang gut?', 'Qu’est-ce que Martina appréciait au début ?'),
    '« Ich musste nicht mehr eine Stunde mit der S-Bahn fahren » : elle n’avait plus le trajet en train.', [
      ['Sie verdiente mehr Geld als vorher.', false, null],
      ['Sie bekam weniger E-Mails als früher.', false, null],
      ['Sie fuhr nicht mehr mit der S-Bahn.', true, null],
    ]),
  choice('q3', bi('Warum arbeitet sie zu Hause oft länger?', 'Pourquoi travaille-t-elle souvent plus longtemps chez elle ?'),
    '« weil ich abends noch schnell meine E-Mails lese » : le soir, elle lit encore ses courriels.', [
      ['Ihr Chef verlangt Überstunden.', false, 'Le texte ne parle pas de son chef.'],
      ['Sie liest abends noch E-Mails.', true, null],
      ['Die Kinder stören sie tagsüber.', false, 'Le texte dit seulement qu’elle a plus de temps pour ses enfants le matin.'],
    ]),
  choice('q4', bi('Was vermisst Martina?', 'Qu’est-ce qui manque à Martina ?'),
    '« Außerdem fehlen mir die Gespräche mit den Kolleginnen und Kollegen » : « fehlen » signifie manquer.', [
      ['Die Gespräche mit Kollegen.', true, null],
      ['Die Fahrt mit der S-Bahn.', false, 'Au contraire, elle était contente de ne plus la prendre.'],
      ['Das Essen in der Kantine.', false, 'Le texte parle de la « Kaffeeküche », pas de la cantine.'],
    ]),
  choice('q5', bi('Warum fährt sie jetzt zweimal pro Woche ins Büro?', 'Pourquoi va-t-elle maintenant deux fois par semaine au bureau ?'),
    '« auch wenn ich nicht muss » : elle n’y est pas obligée, c’est son choix (« Deshalb » renvoie aux conversations qui lui manquent).', [
      ['Weil ihr Chef es verlangt.', false, '« auch wenn ich nicht muss » : personne ne l’y oblige.'],
      ['Weil ihr Internet nicht geht.', false, null],
      ['Weil sie es selbst möchte.', true, null],
    ]),
  choice('q6', bi('Was rät Martina?', 'Que conseille Martina ?'),
    '« Machen Sie feste Pausen und schalten Sie den Laptop um 18 Uhr aus » : des pauses fixes et une heure de fin.', [
      ['Mehr Kaffee in der Küche.', false, null],
      ['Feste Pausen und Arbeitszeiten.', true, null],
      ['Abends die E-Mails lesen.', false, 'C’est justement ce qui l’a fait travailler trop longtemps.'],
    ]),
]);

const B1_ECOUT_1_SCRIPT = 'Sehr geehrte Fahrgäste, wegen einer Signalstörung hat unser Zug zurzeit etwa zwanzig Minuten Verspätung. '
  + 'Wir erreichen Frankfurt Hauptbahnhof voraussichtlich um 14:35 Uhr. Reisende nach Mannheim erreichen ihren Anschluss nicht mehr: '
  + 'Bitte nehmen Sie den Regionalexpress um 15:02 Uhr von Gleis 9. Das Bordbistro im Wagen 5 bleibt bis Frankfurt geöffnet. '
  + 'Wir bitten um Ihr Verständnis.';
const B1_ECOUT_1 = exercise('b1-x-ecout-01', 'Eine Durchsage im Zug', 8, ['thema:reisen'], 1,
  bi('Hören Sie die Durchsage zweimal. Beantworten Sie dann die Fragen.', 'Écoutez l’annonce deux fois, puis répondez aux questions.'), [
    choice('q1', bi('Warum hat der Zug Verspätung?', 'Pourquoi le train est-il en retard ?'),
      '« wegen einer Signalstörung » : à cause d’un problème de signalisation.', [
        ['Wegen eines Unfalls.', false, null], ['Wegen einer Signalstörung.', true, null], ['Wegen des schlechten Wetters.', false, null],
      ]),
    choice('q2', bi('Wie viel Verspätung hat der Zug?', 'Quel est le retard du train ?'),
      '« etwa zwanzig Minuten » : environ vingt minutes. 35 est la minute de l’arrivée (14 h 35).', [
        ['Ungefähr 20 Minuten.', true, null], ['Ungefähr 12 Minuten.', false, null], ['Ungefähr 35 Minuten.', false, null],
      ]),
    choice('q3', bi('Wann kommt der Zug in Frankfurt an?', 'À quelle heure le train arrive-t-il à Francfort ?'),
      '« voraussichtlich um 14:35 Uhr » : vers 14 h 35. 15 h 02 est l’heure du train régional pour Mannheim.', [
        ['Um 15:02 Uhr.', false, null], ['Um 14:53 Uhr.', false, null], ['Um 14:35 Uhr.', true, null],
      ]),
    choice('q4', bi('Was sollen Reisende nach Mannheim tun?', 'Que doivent faire les voyageurs pour Mannheim ?'),
      '« Bitte nehmen Sie den Regionalexpress » : ils doivent prendre un autre train, le train régional de 15 h 02.', [
        ['Im Zug sitzen bleiben.', false, null], ['Einen anderen Zug nehmen.', true, null], ['In Frankfurt übernachten.', false, null],
      ]),
    choice('q5', bi('Von welchem Gleis fährt der Regionalexpress?', 'De quelle voie part le train régional ?'),
      '« von Gleis 9 ». Le chiffre 5 est celui de la voiture-bistro.', [
        ['Von Gleis 9.', true, null], ['Von Gleis 5.', false, null], ['Von Gleis 15.', false, null],
      ]),
    choice('q6', bi('Was sagt die Durchsage über das Bordbistro?', 'Que dit l’annonce du bistro ?'),
      '« Das Bordbistro im Wagen 5 bleibt bis Frankfurt geöffnet » : il reste ouvert jusqu’à Francfort.', [
        ['Es öffnet erst nach Frankfurt.', false, null], ['Es ist heute ganz geschlossen.', false, null], ['Es ist bis Frankfurt geöffnet.', true, null],
      ]),
  ], { audio: { caption: 'Durchsage im ICE' }, transcript: B1_ECOUT_1_SCRIPT });

const B1_ECRIT_1 = production('B1', 'b1-x-ecrit-01', 'Eine E-Mail an eine Freundin: Umzug', 20, ['thema:wohnen'], 1, [
  'Sie sind letzten Monat in eine neue Stadt umgezogen. Ihre Freundin Jana hat Ihnen geschrieben und fragt, wie es Ihnen geht.',
  '[fr] Vous avez déménagé dans une nouvelle ville le mois dernier. Votre amie Jana vous a écrit pour prendre de vos nouvelles.',
  '',
  'Schreiben Sie Jana eine E-Mail (80 bis 100 Wörter).',
  '[fr] Écrivez un courriel à Jana (80 à 100 mots).',
  '• Beschreiben Sie Ihre neue Wohnung. [fr] Décrivez votre nouveau logement.',
  '• Erzählen Sie, was beim Umzug passiert ist. [fr] Racontez ce qui s’est passé pendant le déménagement.',
  '• Laden Sie Jana ein und schlagen Sie einen Termin vor. [fr] Invitez Jana et proposez une date.',
].join('\n'), {
  oral: null,
  written: { prompt: bi('Schreiben Sie Ihre E-Mail an Jana (80 bis 100 Wörter).', 'Écrivez votre courriel à Jana (80 à 100 mots).'), maxChars: 1200, minWords: 80 },
  checklist: [
    'J’ai commencé par une formule amicale (Liebe Jana,) et répondu à sa question.',
    'J’ai décrit le logement et raconté le déménagement au passé (Perfekt).',
    'J’ai invité Jana en proposant une date précise.',
    'J’ai terminé par une formule amicale (Viele Grüße) et relu la place du verbe.',
  ],
});

const B1_ORAL_1 = production('B1', 'b1-x-oral-01', 'Ein Thema präsentieren: Sport im Alltag', 15, ['thema:gesundheit', 'thema:freizeit'], 2, [
  'Präsentieren Sie das Thema „Sport im Alltag“ (zwei bis drei Minuten).',
  '[fr] Présentez le thème « Le sport au quotidien » (deux à trois minutes).',
  '• Welche Rolle spielt Sport in Ihrem Alltag? [fr] Quelle place le sport a-t-il dans votre quotidien ?',
  '• Wie ist die Situation in Ihrem Heimatland? [fr] Quelle est la situation dans votre pays ?',
  '• Nennen Sie Vor- und Nachteile. [fr] Citez des avantages et des inconvénients.',
  '• Beenden Sie die Präsentation und danken Sie den Zuhörern. [fr] Concluez et remerciez votre auditoire.',
].join('\n'), {
  oral: { prompt: bi('Nehmen Sie Ihre Präsentation auf (höchstens drei Minuten).', 'Enregistrez votre présentation (trois minutes au plus).'), maxSeconds: 180 },
  written: null,
  checklist: [
    'J’ai annoncé le thème et le plan de ma présentation.',
    'J’ai donné mon expérience et la situation dans mon pays.',
    'J’ai cité au moins un avantage et un inconvénient.',
    'J’ai conclu et remercié mon auditoire.',
  ],
});

// --- A1 : séries détaillées -----------------------------------------------------------------------------------------

const A1_VOC_1 = exercise('a1-x-voc-01', 'La famille', 7, ['thema:familie'], 1,
  'Les mots de la famille. Lisez chaque question, puis choisissez ou écrivez la bonne réponse.', [
    match('q1', 'Associez chaque mot à sa traduction.',
      '« die Mutter » : la mère ; « der Bruder » : le frère ; « die Tochter » : la fille (l’enfant) ; « der Onkel » : l’oncle.', [
        ['die Mutter', 'la mère'], ['der Bruder', 'le frère'], ['die Tochter', 'la fille'], ['der Onkel', 'l’oncle'],
      ]),
    choice('q2', 'Comment dit-on « les parents » ?', '« die Eltern » (toujours au pluriel) désigne le père et la mère.', [
      ['die Eltern', true, null],
      ['die Geschwister', false, '« die Geschwister » : les frères et sœurs.'],
      ['die Großeltern', false, '« die Großeltern » : les grands-parents.'],
    ]),
    fill('q3', 'Complétez avec la bonne forme du verbe « heißen ».',
      'Avec « sie » (elle), « heißen » se conjugue « heißt ». On écrit « ß » après une voyelle longue ou une diphtongue (ei, au…).',
      'Das ist meine Schwester. Sie [[1]] Lena.', [[['heißt'], 'heißen']]),
    choice('q4', '« Mein Opa ist 80 Jahre alt. » Qui est « Opa » ?', '« der Opa » est le mot familier pour « der Großvater », le grand-père.', [
      ['le grand frère', false, '« le grand frère » se dit « der große Bruder ».'],
      ['le beau-frère', false, '« le beau-frère » se dit « der Schwager ».'],
      ['le grand-père', true, null],
    ]),
    order('q5', 'Remettez les mots dans l’ordre.',
      'Le verbe conjugué « habe » est en deuxième position. Pluriel de « der Bruder » : « die Brüder » (avec Umlaut).',
      [['Ich', 'habe', 'zwei', 'Brüder.']]),
    choice('q6', 'Quel mot est au pluriel ?', '« das Kind » fait « die Kinder » au pluriel. Au pluriel, l’article est toujours « die ».', [
      ['das Kind', false, null], ['die Kinder', true, null], ['der Sohn', false, null],
    ]),
  ]);

const A1_GRAM_1 = exercise('a1-x-gram-01', 'Les verbes sein et haben', 7, ['gram:sein-haben'], 1, [
  'sein (être) et haben (avoir) au présent : complétez, choisissez, remettez dans l’ordre.',
  '',
  'RAPPEL',
  '• sein : ich bin, du bist, er/sie/es ist, wir sind, ihr seid, sie/Sie sind.',
  '• haben : ich habe, du hast, er/sie/es hat, wir haben, ihr habt, sie/Sie haben.',
].join('\n'), [
  fill('q1', 'Complétez avec le verbe « sein ».', '« ich bin » ; « das ist » (c’est) : avec « das », le verbe est à la 3e personne du singulier.',
    'Ich [[1]] Paul und das [[2]] meine Freundin Mia.', [[['bin'], null], [['ist'], null]]),
  fill('q2', 'Complétez avec le verbe « haben ».', '« ich habe » : à la 1re personne, « haben » se termine par -e.',
    'Hast du Zeit? – Nein, ich [[1]] heute keine Zeit.', [[['habe'], null]]),
  choice('q3', 'Complétez : « Wir ___ aus Frankreich. »', '« wir sind » : nous sommes. Ne confondez pas avec « ihr seid » (vous êtes).', [
    ['seid', false, '« seid » va avec « ihr » (vous, des amis que l’on tutoie).'],
    ['sind', true, null],
    ['ist', false, '« ist » va avec « er », « sie » (elle) ou « es ».'],
  ]),
  choice('q4', 'Complétez : « Ihr ___ ein Auto. »', '« ihr habt » : vous avez (plusieurs personnes que l’on tutoie).', [
    ['hat', false, '« hat » va avec « er », « sie » (elle) ou « es ».'],
    ['haben', false, '« haben » va avec « wir », « sie » (ils) ou « Sie ».'],
    ['habt', true, null],
  ]),
  order('q5', 'Remettez les mots dans l’ordre pour poser la question.',
    'Question fermée (réponse oui ou non) : le verbe « bist » vient en première position.', [['Bist', 'du', 'heute', 'müde?']]),
  match('q6', 'Associez le sujet et le verbe « haben ».', 'ich habe, du hast, er hat, Sie haben (forme de politesse, comme « sie » au pluriel).', [
    ['ich', 'habe'], ['du', 'hast'], ['er', 'hat'], ['Sie', 'haben'],
  ]),
]);

// --- Certification B1, modèle 1 : parties détaillées ----------------------------------------------------------------

const B1_C1_LESEN_1 = exercise('b1-c1-lesen-1', 'Ein Blog: Urlaub auf dem Bauernhof', 10, ['thema:reisen'], 2, [
  bi('Lesen Sie den Text und die Aufgaben 1 bis 6. Sind die Aussagen richtig oder falsch?', 'Lisez le texte et les items 1 à 6. Les affirmations sont-elles vraies ou fausses ?'),
  '',
  'Liebe Leserinnen und Leser,',
  'letzten Sommer habe ich zum ersten Mal Urlaub auf einem Bauernhof gemacht. Eigentlich wollte ich ans Meer fahren, aber meine Schwester hat mir einen Hof in der Nähe von Lüneburg empfohlen.',
  'Schon am ersten Morgen bin ich um sechs Uhr aufgestanden, um beim Melken der Kühe zu helfen. Das war anstrengend, aber auch lustig. Nachmittags habe ich lange Spaziergänge gemacht oder im Hofcafé Kuchen gegessen.',
  'Abends war es so ruhig, dass ich fast jeden Tag schon um zehn Uhr geschlafen habe. Das Wetter war leider nicht immer schön: In der zweiten Woche hat es fast jeden Tag geregnet. Trotzdem möchte ich nächstes Jahr wiederkommen – dann vielleicht mit meinen Freunden.',
  'Eure Tanja',
].join('\n'), [
  richtig('q1', 'Tanja hat schon oft Urlaub auf einem Bauernhof gemacht.', false, '« zum ersten Mal » : c’était la première fois. L’affirmation est fausse.'),
  richtig('q2', 'Ihre Schwester hat ihr den Bauernhof empfohlen.', true, '« meine Schwester hat mir einen Hof … empfohlen » : c’est bien sa sœur qui le lui a conseillé.'),
  richtig('q3', 'Die Arbeit mit den Kühen hat Tanja keinen Spaß gemacht.', false, '« Das war anstrengend, aber auch lustig » : c’était fatigant, mais amusant.'),
  richtig('q4', 'Am Abend ist Tanja meistens früh schlafen gegangen.', true, '« fast jeden Tag schon um zehn Uhr geschlafen » : presque tous les soirs, elle dormait dès dix heures.'),
  richtig('q5', 'Das Wetter war die ganze Zeit sehr schön.', false, '« In der zweiten Woche hat es fast jeden Tag geregnet » : il a beaucoup plu la deuxième semaine.'),
  richtig('q6', 'Tanja möchte den Bauernhof noch einmal besuchen.', true, '« Trotzdem möchte ich nächstes Jahr wiederkommen » : elle veut revenir l’an prochain.'),
], { section: 'lesen', teil: 1, maxPoints: 6 });

const B1_C1_SCHREIBEN_1 = production('B1', 'b1-c1-schreiben-1', 'Eine E-Mail an einen Freund', 20, ['thema:freizeit'], 2, [
  'Sie haben letzte Woche einen Kochkurs besucht. Schreiben Sie Ihrem Freund Paul eine E-Mail.',
  '[fr] Vous avez suivi un cours de cuisine la semaine dernière. Écrivez un courriel à votre ami Paul.',
  '• Beschreiben Sie: Wie war der Kurs? [fr] Décrivez : comment était le cours ?',
  '• Begründen Sie: Was hat Ihnen besonders gefallen? [fr] Justifiez : qu’est-ce qui vous a particulièrement plu ?',
  '• Machen Sie einen Vorschlag für ein Treffen. [fr] Proposez-lui une rencontre.',
  '',
  'Schreiben Sie etwa 80 Wörter. Schreiben Sie etwas zu allen drei Punkten.',
  '[fr] Écrivez environ 80 mots et traitez les trois points.',
].join('\n'), {
  oral: null,
  written: { prompt: bi('Schreiben Sie Ihre E-Mail an Paul (etwa 80 Wörter).', 'Écrivez votre courriel à Paul (environ 80 mots).'), maxChars: 1000, minWords: 70 },
  checklist: [
    'J’ai traité les trois points : le cours, ce qui m’a plu, une proposition.',
    'J’ai écrit à Paul avec « du » et une formule amicale au début et à la fin.',
    'J’ai relié mes phrases (weil, deshalb, außerdem) et relu la place du verbe.',
  ],
}, { section: 'schreiben', teil: 1, maxPoints: 40 });

const B1_C1_SPRECHEN_1 = production('B1', 'b1-c1-sprechen-1', 'Gemeinsam etwas planen', 6, ['thema:arbeit', 'thema:feste'], 2, [
  'Ihr Kollege Mario hat bald Geburtstag. Sie möchten mit Ihrer Partnerin oder Ihrem Partner eine kleine Überraschung planen.',
  '[fr] Votre collègue Mario fête bientôt son anniversaire. Avec votre partenaire, vous voulez préparer une petite surprise.',
  'Hören Sie die Vorschläge Ihres Partners und antworten Sie darauf. Sprechen Sie über alle Punkte.',
  '[fr] Écoutez les propositions de votre partenaire (enregistrement) et répondez-y. Abordez tous les points.',
  '• Wann feiern? [fr] Quand ?',
  '• Wo feiern? [fr] Où ?',
  '• Essen und Getränke? [fr] Que manger et boire ?',
  '• Welches Geschenk? [fr] Quel cadeau ?',
  '• Wer macht was? [fr] Qui s’occupe de quoi ?',
].join('\n'), {
  oral: { prompt: bi('Antworten Sie Ihrem Partner und nehmen Sie das Gespräch auf (höchstens vier Minuten).', 'Répondez à votre partenaire et enregistrez l’échange (quatre minutes au plus).'), maxSeconds: 240 },
  written: null,
  checklist: [
    'J’ai réagi à chaque proposition de mon partenaire (accord, refus poli, autre idée).',
    'J’ai fait mes propres propositions (Ich schlage vor, … / Wie wäre es mit …?).',
    'Nous avons parlé des cinq points et décidé qui fait quoi.',
  ],
}, { section: 'sprechen', teil: 1, maxPoints: 30, audio: { caption: 'Ihr Partner: Vorschläge' },
  transcript: 'Partner: Hallo! Mario hat ja nächste Woche Geburtstag. Wollen wir am Freitag nach der Arbeit feiern? … Wir könnten im Büro feiern, oder hast du eine bessere Idee? … Ich backe gern einen Kuchen. Was meinst du zu einem Geschenk?' });

// --- Banques par niveau ---------------------------------------------------------------------------------------------

type Row = [number, string, string[], number];
function practiceModule(code: LevelCode, skill: PracticeSkill, objective: string, rows: Row[], detailed: Item[] = []): BankModule {
  const items = rows.map(([number, title, tags, difficulty]) => {
    const id = `${code.toLowerCase()}-x-${skillCodes[skill]}-${String(number).padStart(2, '0')}`;
    return detailed.find((item) => item.id === id) ?? stub(code, skill, number, title, tags, difficulty);
  });
  const title = isB(code) ? { vocabulaire: 'Wortschatz', grammaire: 'Grammatik', lecture: 'Leseverstehen', ecoute: 'Hörverstehen', prononciation: 'Aussprache',
    ecrit: 'Schreiben', oral: 'Sprechen' }[skill] : practiceSkillLabels[skill];
  return { id: `${code.toLowerCase()}-x-${skillCodes[skill]}`, title: `${title} · ${code}`, objective, skill, items };
}

const STRATEGIES: Record<CertificationSection, string> = {
  lesen: [
    '• Lisez d’abord les questions : vous saurez quoi chercher dans le texte.',
    '• Repérez les mots-clés (dates, lieux, négations comme « nicht » ou « kein »).',
    '• Une question vous bloque ? Passez à la suivante et revenez-y à la fin.',
    '• Gardez quelques minutes pour vérifier que chaque question a une réponse.',
  ].join('\n'),
  hoeren: [
    '• Avant l’écoute, lisez les questions et imaginez ce que vous allez entendre.',
    '• Première écoute : le sens général ; seconde écoute : les détails.',
    '• Notez les chiffres, les heures et les noms au fur et à mesure.',
    '• Ne laissez aucune réponse vide.',
  ].join('\n'),
  schreiben: [
    '• Traitez chaque point de la consigne : un point oublié coûte cher.',
    '• Faites un plan rapide : début, développement, fin.',
    '• Adaptez le registre : « du » pour un ami, « Sie » pour un message formel.',
    '• Gardez trois minutes pour relire la place du verbe et les terminaisons.',
  ].join('\n'),
  sprechen: [
    '• Écoutez votre partenaire et réagissez à ce qu’il propose.',
    '• Formules utiles : « Was hältst du davon? », « Ich schlage vor, … », « Können Sie das bitte wiederholen? ».',
    '• Parlez de façon suivie, sans lire un texte préparé.',
    '• Un mot vous manque ? Reformulez avec des mots simples.',
  ].join('\n'),
};

/** Partie de certification non détaillée : questions de simulateur, ou production à consigne abrégée. */
function part(code: LevelCode, model: number, section: CertificationSection, teil: number, title: string, minutes: number, points: number): Item {
  const id = `${code.toLowerCase()}-c${model}-${section}-${teil}`;
  if (section === 'schreiben' || section === 'sprechen') {
    const item = stub(code, section === 'schreiben' ? 'ecrit' : 'oral', teil, title, [], 2);
    return { ...item, id, minutes, section, teil, maxPoints: points, audio: section === 'sprechen' && code === 'B1' && teil === 1 ? { caption: 'Ihr Partner' } : null };
  }
  const b = isB(code);
  return exercise(id, title, minutes, [], 2,
    b ? bi(`Teil ${teil}: Lesen Sie die Aufgaben und wählen Sie die richtige Antwort.`, `Partie ${teil} : lisez les items et choisissez la bonne réponse.`)
      : `Partie ${teil} : lisez les items et choisissez la bonne réponse.`,
    filler(code, title, points), { section, teil, maxPoints: points, audio: section === 'hoeren' ? { caption: b ? `Hören, Teil ${teil}` : `Écoute, partie ${teil}` } : null });
}
type PartRow = [CertificationSection, number, string, number, number];
function model(code: LevelCode, number: number, title: string, minutes: Record<CertificationSection, number>, rows: PartRow[], detailed: Item[] = []): ModelDef {
  return {
    id: `${code.toLowerCase()}-c-modell-${number}`, model: number, title, passPercent: 60,
    sections: (['lesen', 'hoeren', 'schreiben', 'sprechen'] as const).map((section) => ({
      section, minutes: minutes[section], passPercent: 60, strategies: STRATEGIES[section],
      items: rows.filter(([name]) => name === section).map(([, teil, partTitle, partMinutes, points]) =>
        detailed.find((item) => item.id === `${code.toLowerCase()}-c${number}-${section}-${teil}`) ?? part(code, number, section, teil, partTitle, partMinutes, points)),
    })),
  };
}

const BANK_ID = (kind: BankKind, code: string) => `${kind === 'practice' ? 'e1' : 'e2'}000000-0000-4000-8000-0000000000${code.toLowerCase()}`;

function banks(): Bank[] {
  const a1: Bank = {
    code: 'A1', practiceId: BANK_ID('practice', 'A1'), certificationId: BANK_ID('certification', 'A1'),
    modules: [
      practiceModule('A1', 'vocabulaire', 'Les mots du quotidien, thème par thème.', [
        [1, 'La famille', ['thema:familie'], 1], [2, 'Les nombres et l’heure', ['thema:zahlen'], 1], [3, 'Manger et boire', ['thema:essen'], 1],
        [4, 'Faire les courses', ['thema:einkaufen'], 2], [5, 'Le logement', ['thema:wohnen'], 2], [6, 'Les loisirs', ['thema:freizeit'], 2],
        [7, 'La ville et les transports', ['thema:stadt'], 2], [8, 'Le corps et la santé', ['thema:gesundheit'], 3],
      ], [A1_VOC_1]),
      practiceModule('A1', 'grammaire', 'Une notion par série, dans l’ordre des cours.', [
        [1, 'Les verbes sein et haben', ['gram:sein-haben'], 1], [2, 'Le présent des verbes réguliers', ['gram:praesens'], 1],
        [3, 'Les articles der, die, das', ['gram:artikel'], 1], [4, 'La négation : nicht et kein', ['gram:negation'], 2],
        [5, 'Les questions avec W', ['gram:w-fragen'], 2], [6, 'L’accusatif', ['gram:akkusativ'], 2],
        [7, 'Les verbes de modalité', ['gram:modalverben'], 3], [8, 'Les verbes à particule séparable', ['gram:trennbare-verben'], 3],
      ], [A1_GRAM_1]),
      practiceModule('A1', 'lecture', 'Annonces, messages et formulaires du quotidien.', [
        [1, 'Une annonce de logement', ['thema:wohnen'], 1], [2, 'Un message de Lisa', ['thema:freizeit'], 1], [3, 'Un formulaire d’inscription', ['thema:familie'], 2],
        [4, 'Les horaires du musée', ['thema:stadt'], 2], [5, 'La carte du café', ['thema:essen'], 2], [6, 'Une carte postale', ['thema:reisen'], 3],
      ]),
      practiceModule('A1', 'ecoute', 'Annonces, dialogues courts et dictées.', [
        [1, 'À la gare : les annonces', ['thema:stadt'], 1], [2, 'Au café : commander', ['thema:essen'], 1], [3, 'Un message sur le répondeur', ['thema:freizeit'], 2],
        [4, 'Dictée : les nombres', ['thema:zahlen'], 2], [5, 'Au marché', ['thema:einkaufen'], 3],
      ]),
      practiceModule('A1', 'prononciation', 'Écouter, distinguer et répéter les sons de l’allemand.', [
        [1, 'Voyelles longues et brèves', [], 1], [2, 'Le son « ch »', [], 2], [3, 'Les sons « ü » et « ö »', [], 2], [4, 'L’accent des mots', [], 3],
      ]),
      practiceModule('A1', 'ecrit', 'Productions courtes corrigées sur grille.', [
        [1, 'Remplir un formulaire', ['thema:familie'], 1], [2, 'Une carte à un ami', ['thema:reisen'], 2], [3, 'Annuler un rendez-vous', ['thema:freizeit'], 2],
      ]),
      practiceModule('A1', 'oral', 'Parler de soi et se débrouiller au quotidien.', [
        [1, 'Se présenter', ['thema:familie'], 1], [2, 'Demander son chemin', ['thema:stadt'], 2], [3, 'Commander au café', ['thema:essen'], 2],
      ]),
    ],
    models: [1, 2].map((number) => model('A1', number, number === 1 ? 'Modèle 1 · Premiers pas' : 'Modèle 2 · En ville',
      { lesen: 25, hoeren: 20, schreiben: 20, sprechen: 15 }, [
        ['lesen', 1, number === 1 ? 'Deux courts messages' : 'Un courriel et une annonce', 8, 5], ['lesen', 2, 'Trouver la bonne annonce', 9, 5],
        ['lesen', 3, 'Panneaux et affiches', 8, 5],
        ['hoeren', 1, 'Courts dialogues du quotidien', 8, 6], ['hoeren', 2, 'Annonces publiques', 6, 4], ['hoeren', 3, 'Messages au téléphone', 6, 5],
        ['schreiben', 1, 'Remplir un formulaire', 8, 10], ['schreiben', 2, 'Écrire un message court', 12, 15],
        ['sprechen', 1, 'Se présenter', 5, 5], ['sprechen', 2, 'Poser des questions et répondre', 5, 5], ['sprechen', 3, 'Demander quelque chose', 5, 5],
      ])),
  };
  const a2: Bank = {
    code: 'A2', practiceId: BANK_ID('practice', 'A2'), certificationId: BANK_ID('certification', 'A2'),
    modules: [
      practiceModule('A2', 'vocabulaire', 'Les mots du travail, de la santé et des voyages.', [
        [1, 'Au travail', ['thema:arbeit'], 1], [2, 'La santé et le corps', ['thema:gesundheit'], 1], [3, 'Les voyages', ['thema:reisen'], 2],
        [4, 'Les fêtes et les traditions', ['thema:feste'], 2], [5, 'Les vêtements et les achats', ['thema:einkaufen'], 2], [6, 'Le quartier', ['thema:wohnen'], 3],
      ]),
      practiceModule('A2', 'grammaire', 'Une notion par série, dans l’ordre des cours.', [
        [1, 'Le Perfekt avec haben et sein', ['gram:perfekt'], 1], [2, 'Les subordonnées avec weil et dass', ['gram:nebensatz'], 1],
        [3, 'Le datif', ['gram:dativ'], 2], [4, 'Les prépositions de lieu', ['gram:wechselpraepositionen'], 2],
        [5, 'Le comparatif et le superlatif', ['gram:komparativ'], 2], [6, 'Les verbes pronominaux', ['gram:reflexive-verben'], 3],
      ]),
      practiceModule('A2', 'lecture', 'Courriels, annonces et articles courts.', [
        [1, 'Une offre de stage', ['thema:arbeit'], 1], [2, 'Le courriel d’un collègue', ['thema:arbeit'], 1], [3, 'Le vélo en ville', ['thema:stadt'], 2],
        [4, 'Le programme d’une fête de quartier', ['thema:feste'], 2], [5, 'Une notice de médicament', ['thema:gesundheit'], 3],
      ]),
      practiceModule('A2', 'ecoute', 'Dialogues, annonces, météo et dictées.', [
        [1, 'Chez le médecin', ['thema:gesundheit'], 1], [2, 'La météo à la radio', ['thema:reisen'], 2], [3, 'Une annonce à l’aéroport', ['thema:reisen'], 2],
        [4, 'Dictée : un rendez-vous', ['thema:arbeit'], 2], [5, 'Dictée : au travail', ['thema:arbeit'], 3],
      ]),
      practiceModule('A2', 'prononciation', 'Sons, diphtongues et accent de phrase.', [
        [1, 'Les diphtongues ei, ie, eu', [], 1], [2, 'Le « r » allemand', [], 2], [3, 'L’accent de phrase', [], 3],
      ]),
      practiceModule('A2', 'ecrit', 'Courriels et messages corrigés sur grille.', [
        [1, 'Répondre à une invitation', ['thema:feste'], 1], [2, 'Écrire à un collègue', ['thema:arbeit'], 2], [3, 'Raconter son week-end', ['thema:freizeit'], 2],
      ]),
      practiceModule('A2', 'oral', 'Raconter, organiser, parler de soi.', [
        [1, 'Raconter sa journée', ['thema:freizeit'], 1], [2, 'Organiser une sortie', ['thema:freizeit'], 2], [3, 'Parler de son travail', ['thema:arbeit'], 2],
      ]),
    ],
    models: [1, 2].map((number) => model('A2', number, number === 1 ? 'Modèle 1 · Vie quotidienne' : 'Modèle 2 · Travail et loisirs',
      { lesen: 30, hoeren: 30, schreiben: 30, sprechen: 15 }, [
        ['lesen', 1, 'Un article de journal', 8, 5], ['lesen', 2, 'Le panneau d’information', 7, 5], ['lesen', 3, 'Un courriel', 8, 5], ['lesen', 4, 'Des petites annonces', 7, 5],
        ['hoeren', 1, 'Messages à la radio', 8, 5], ['hoeren', 2, 'Une conversation', 7, 5], ['hoeren', 3, 'Cinq courts dialogues', 7, 5], ['hoeren', 4, 'Une interview', 8, 5],
        ['schreiben', 1, 'Un message court', 10, 10], ['schreiben', 2, 'Un courriel', 20, 20],
        ['sprechen', 1, 'Questions sur soi', 4, 5], ['sprechen', 2, 'Raconter', 5, 5], ['sprechen', 3, 'Organiser quelque chose', 6, 5],
      ])),
  };
  const b1: Bank = {
    code: 'B1', practiceId: BANK_ID('practice', 'B1'), certificationId: BANK_ID('certification', 'B1'),
    modules: [
      practiceModule('B1', 'vocabulaire', bi('Wortschatz zu den Themen des Kurses.', 'Le vocabulaire des thèmes du cours.'), [
        [1, 'Wohnen und Umzug', ['thema:wohnen'], 1], [2, 'Arbeit und Beruf', ['thema:arbeit'], 1], [3, 'Gesundheit und Ernährung', ['thema:gesundheit'], 1],
        [4, 'Medien und Kommunikation', ['thema:medien'], 2], [5, 'Reisen und Verkehr', ['thema:reisen'], 2], [6, 'Umwelt und Natur', ['thema:umwelt'], 2],
        [7, 'Feste und Traditionen', ['thema:feste'], 3], [8, 'Ausbildung und Studium', ['thema:ausbildung'], 3],
      ], [B1_VOC_1]),
      practiceModule('B1', 'grammaire', bi('Eine Struktur pro Serie, in der Reihenfolge des Kurses.', 'Une notion par série, dans l’ordre du cours.'), [
        [1, 'Nebensätze mit weil, dass und obwohl', ['gram:nebensatz', 'thema:arbeit'], 1], [2, 'Relativsätze im Nominativ, Akkusativ und Dativ', ['gram:relativsatz', 'thema:wohnen'], 2],
        [3, 'Das Passiv im Präsens und Präteritum', ['gram:passiv'], 2], [4, 'Konjunktiv II: Wünsche und Ratschläge', ['gram:konjunktiv-2'], 2],
        [5, 'Infinitiv mit zu', ['gram:infinitiv-zu'], 2], [6, 'Präteritum der unregelmäßigen Verben', ['gram:praeteritum'], 3],
        [7, 'Temporale Nebensätze: als, wenn, während', ['gram:temporalsatz'], 3], [8, 'Verben mit Präpositionen', ['gram:praepositionalverben'], 3],
      ], [B1_GRAM_1, B1_GRAM_2]),
      practiceModule('B1', 'lecture', bi('Forumsbeiträge, Artikel, Briefe und Ratgeber.', 'Contributions de forum, articles, courriers et guides.'), [
        [1, 'Ein Forumsbeitrag: Arbeiten im Homeoffice', ['thema:arbeit', 'thema:medien'], 2], [2, 'Eine Hausordnung', ['thema:wohnen'], 1],
        [3, 'Ein Zeitungsartikel: Carsharing in der Stadt', ['thema:umwelt'], 2], [4, 'Eine E-Mail vom Vermieter', ['thema:wohnen'], 2],
        [5, 'Ein Blog über ein Freiwilligenjahr', ['thema:ausbildung'], 3], [6, 'Ein Ratgeber: Gesund schlafen', ['thema:gesundheit'], 3],
      ], [B1_LECT_1]),
      practiceModule('B1', 'ecoute', bi('Durchsagen, Gespräche, Interviews und Diktate.', 'Annonces, conversations, interviews et dictées.'), [
        [1, 'Eine Durchsage im Zug', ['thema:reisen'], 1], [2, 'Ein Gespräch in der Mittagspause', ['thema:arbeit'], 2],
        [3, 'Eine Nachricht auf der Mailbox', ['thema:gesundheit'], 2], [4, 'Ein Radiointerview über Ehrenamt', ['thema:feste'], 3],
        [5, 'Diktat: Termine und Zahlen', ['thema:arbeit'], 2], [6, 'Diktat: Alltag in der Stadt', ['thema:wohnen'], 3],
      ], [B1_ECOUT_1]),
      practiceModule('B1', 'prononciation', bi('Laute, Wortakzent und Satzmelodie.', 'Sons, accent de mot et mélodie de la phrase.'), [
        [1, 'Lange und kurze Vokale', [], 1], [2, 'Die Laute „ich“ und „ach“', [], 2], [3, 'Satzakzent in Fragen', [], 2], [4, '„ei“ und „ie“, „ü“ und „ö“', [], 3],
      ]),
      practiceModule('B1', 'ecrit', bi('E-Mails, Forumsbeiträge und formelle Nachrichten, mit Bewertungsraster.', 'Courriels, forums et messages formels, corrigés sur grille.'), [
        [1, 'Eine E-Mail an eine Freundin: Umzug', ['thema:wohnen'], 1], [2, 'Ein Forumsbeitrag: Smartphones in der Schule', ['thema:medien'], 2],
        [3, 'Eine Beschwerde an den Vermieter', ['thema:wohnen'], 3], [4, 'Eine Einladung zu einem Fest', ['thema:feste'], 1],
      ], [B1_ECRIT_1]),
      practiceModule('B1', 'oral', bi('Präsentieren, planen, berichten und diskutieren.', 'Présenter, planifier, raconter et débattre.'), [
        [1, 'Ein Thema präsentieren: Sport im Alltag', ['thema:gesundheit', 'thema:freizeit'], 2], [2, 'Gemeinsam etwas planen: ein Abschiedsfest', ['thema:feste'], 2],
        [3, 'Über eine Reise berichten', ['thema:reisen'], 1], [4, 'Seine Meinung sagen: Homeoffice', ['thema:arbeit'], 3],
      ], [B1_ORAL_1]),
    ],
    models: [
      model('B1', 1, 'Modell 1 · Alltag und Freizeit', { lesen: 65, hoeren: 40, schreiben: 60, sprechen: 15 }, [
        ['lesen', 1, 'Ein Blog: Urlaub auf dem Bauernhof', 10, 6], ['lesen', 2, 'Zwei Zeitungsartikel', 20, 6], ['lesen', 3, 'Anzeigen: Was passt zu wem?', 10, 7],
        ['lesen', 4, 'Meinungen in einem Forum', 15, 7], ['lesen', 5, 'Eine Hausordnung', 10, 4],
        ['hoeren', 1, 'Fünf kurze Durchsagen', 10, 10], ['hoeren', 2, 'Eine Stadtführung', 8, 5], ['hoeren', 3, 'Ein Gespräch im Café', 10, 7], ['hoeren', 4, 'Eine Radiodiskussion', 12, 8],
        ['schreiben', 1, 'Eine E-Mail an einen Freund', 20, 40], ['schreiben', 2, 'Ein Forumsbeitrag: Ihre Meinung', 25, 40], ['schreiben', 3, 'Eine kurze formelle Nachricht', 15, 20],
        ['sprechen', 1, 'Gemeinsam etwas planen', 6, 30], ['sprechen', 2, 'Ein Thema präsentieren', 5, 40], ['sprechen', 3, 'Über eine Präsentation sprechen', 4, 30],
      ], [B1_C1_LESEN_1, B1_C1_SCHREIBEN_1, B1_C1_SPRECHEN_1]),
      model('B1', 2, 'Modell 2 · Arbeit und Gesellschaft', { lesen: 65, hoeren: 40, schreiben: 60, sprechen: 15 }, [
        ['lesen', 1, 'Ein Blog: Ein Jahr in Wien', 10, 6], ['lesen', 2, 'Zwei Zeitungsartikel', 20, 6], ['lesen', 3, 'Anzeigen: Kurse und Freizeit', 10, 7],
        ['lesen', 4, 'Leserbriefe zum Thema Verkehr', 15, 7], ['lesen', 5, 'Regeln im Schwimmbad', 10, 4],
        ['hoeren', 1, 'Durchsagen am Bahnhof und im Radio', 10, 10], ['hoeren', 2, 'Ein Museumsrundgang', 8, 5], ['hoeren', 3, 'Ein Gespräch unter Nachbarn', 10, 7],
        ['hoeren', 4, 'Eine Diskussion: Handys an Schulen', 12, 8],
        ['schreiben', 1, 'Eine E-Mail an eine Freundin', 20, 40], ['schreiben', 2, 'Ein Forumsbeitrag: Leben auf dem Land', 25, 40], ['schreiben', 3, 'Eine Absage an den Kursleiter', 15, 20],
        ['sprechen', 1, 'Gemeinsam einen Ausflug planen', 6, 30], ['sprechen', 2, 'Ein Thema präsentieren', 5, 40], ['sprechen', 3, 'Über eine Präsentation sprechen', 4, 30],
      ]),
    ],
  };
  return [a1, a2, b1];
}

let cachedBanks: Bank[] | null = null;
const allBanks = () => (cachedBanks ??= banks());
const bankOf = (code: string) => allBanks().find((bank) => bank.code === code.toUpperCase());
const certItems = (bank: Bank) => bank.models.flatMap((entry) => entry.sections.flatMap((section) => section.items.map((item) => ({ model: entry, section, item }))));

interface Located { bank: Bank; kind: BankKind; versionId: string; item: Item; moduleId: string; moduleTitle: string; position: number }
/** Activité d'une banque par version et identifiant. */
function locate(versionId: string, activityId: string): Located | undefined {
  for (const bank of allBanks()) {
    if (versionId === bank.practiceId) {
      for (const module of bank.modules) {
        const index = module.items.findIndex((item) => item.id === activityId);
        if (index >= 0) return { bank, kind: 'practice', versionId, item: module.items[index], moduleId: module.id, moduleTitle: module.title, position: index + 1 };
      }
    }
    if (versionId === bank.certificationId) {
      for (const entry of bank.models) {
        const items = entry.sections.flatMap((section) => section.items);
        const index = items.findIndex((item) => item.id === activityId);
        if (index >= 0) return { bank, kind: 'certification', versionId, item: items[index], moduleId: entry.id, moduleTitle: entry.title, position: index + 1 };
      }
    }
  }
  return undefined;
}
const isBankVersion = (id: unknown) => typeof id === 'string' && allBanks().some((bank) => bank.practiceId === id || bank.certificationId === id);
const lessonOf = (bank: Bank, kind: BankKind, item: Item) => `${bank.code.toLowerCase()}-${kind === 'practice' ? 'x' : 'c'}1-${item.id}`;
function byLesson(lessonId: string): Located | undefined {
  for (const bank of allBanks()) {
    for (const module of bank.modules) {
      const index = module.items.findIndex((item) => lessonOf(bank, 'practice', item) === lessonId);
      if (index >= 0) return { bank, kind: 'practice', versionId: bank.practiceId, item: module.items[index], moduleId: module.id, moduleTitle: module.title, position: index + 1 };
    }
    for (const { model: entry, item } of certItems(bank)) {
      if (lessonOf(bank, 'certification', item) === lessonId) {
        return { bank, kind: 'certification', versionId: bank.certificationId, item, moduleId: entry.id, moduleTitle: entry.title, position: 0 };
      }
    }
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------------------------------
// Vue élève des questions et correction
// ---------------------------------------------------------------------------------------------------------------------

function hex6(text: string) {
  let value = 0x811c9dc5;
  for (const char of text) value = Math.imul(value ^ (char.codePointAt(0) ?? 0), 0x01000193) >>> 0;
  return value.toString(16).padStart(8, '0').slice(0, 6);
}
const clean = (text: string) => text.normalize('NFC').trim().replace(/\s+/g, ' ');
const translit = (text: string) => text.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss');
const bare = (text: string) => clean(text).toLowerCase().replace(/[.,!?;:„“"«»]/g, '').replace(/\s+/g, ' ').trim();

function orderTokens(lessonId: string, question: DraftQuestionV4): QuestionItem[] {
  const { answers } = question.spec as OrderSpec;
  const tokens = answers[0].map((text, index) => ({ id: `k${hex6(`${lessonId}|${question.id}|${text}|${index}`)}`, text })).sort((a, b) => a.id.localeCompare(b.id));
  const shown = bare(tokens.map((token) => token.text).join(' '));
  if (tokens.length > 1 && answers.some((answer) => bare(answer.join(' ')) === shown)) tokens.push(tokens.shift() as QuestionItem);
  return tokens;
}
function matchItems(lessonId: string, question: DraftQuestionV4) {
  const { pairs } = question.spec as MatchSpec;
  const left = pairs.map((pair, index) => ({ id: `l${hex6(`${lessonId}|${question.id}|L|${pair.left}|${index}`)}`, text: pair.left }));
  const rightInOrder = pairs.map((pair, index) => ({ id: `r${hex6(`${lessonId}|${question.id}|R|${pair.right}|${index}`)}`, text: pair.right }));
  const right = [...rightInOrder].sort((a, b) => a.id.localeCompare(b.id));
  if (right.length > 1 && right.every((item, index) => item.id === rightInOrder[index].id)) right.push(right.shift() as QuestionItem);
  return { left, right, solution: Object.fromEntries(left.map((item, index) => [item.id, rightInOrder[index].id])) as Record<string, string> };
}

function questionView(lessonId: string, question: DraftQuestionV4): QuestionView {
  switch (question.type ?? 'choice') {
    case 'fill': {
      const spec = question.spec as FillSpec;
      return { id: question.id, type: 'fill', prompt: question.prompt, text: spec.text, blanks: spec.blanks.map((blank) => ({ id: blank.id, size: blank.size, hint: blank.hint })) };
    }
    case 'order': return { id: question.id, type: 'order', prompt: question.prompt, tokens: orderTokens(lessonId, question) };
    case 'match': {
      const { left, right } = matchItems(lessonId, question);
      return { id: question.id, type: 'match', prompt: question.prompt, left, right };
    }
    case 'dictation': {
      const spec = question.spec as DictationSpec;
      return { id: question.id, type: 'dictation', prompt: question.prompt, wordCount: spec.showWordCount ? spec.accept[0].split(/\s+/).length : null };
    }
    default: return { id: question.id, type: 'choice', prompt: question.prompt, options: question.options.map((option) => ({ id: option.id, text: option.label })) };
  }
}

function checkText(given: string, accept: string[]): { correct: boolean; notices: AnswerNotice[] } {
  const value = clean(given);
  if (!value) return { correct: false, notices: [] };
  if (accept.some((item) => clean(item) === value)) return { correct: true, notices: [] };
  // Réponse acceptée avec une remarque : graphie translittérée (ae, oe, ue, ss), majuscule, ou les deux.
  for (const item of accept.map(clean)) {
    if (translit(item) === translit(value)) return { correct: true, notices: ['transliteration'] };
    if (item.toLowerCase() === value.toLowerCase()) return { correct: true, notices: ['case'] };
    if (translit(item).toLowerCase() === translit(value).toLowerCase()) return { correct: true, notices: ['transliteration', 'case'] };
  }
  return { correct: false, notices: [] };
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function gradeOne(lessonId: string, question: DraftQuestionV4, answer: unknown): QuestionReview {
  const common = { id: question.id, prompt: question.prompt, explanation: question.explanation ?? null };
  const wrongShape = () => invalid(`Réponse invalide pour la question ${question.id}.`);
  if (!isObject(answer)) throw wrongShape();
  switch (question.type ?? 'choice') {
    case 'fill': {
      const spec = question.spec as FillSpec;
      if (!isObject(answer.blanks)) throw wrongShape();
      const given = answer.blanks as Record<string, string>;
      const blanks = Object.fromEntries(spec.blanks.map((blank) => [blank.id, checkText(String(given[blank.id] ?? ''), blank.accept)]));
      const correct = Object.values(blanks).every((blank) => blank.correct);
      return { ...common, type: 'fill', status: correct ? 'correct' : 'incorrect', given: { blanks: given },
        expected: { blanks: Object.fromEntries(spec.blanks.map((blank) => [blank.id, blank.accept])), text: spec.text }, feedback: null,
        notices: [...new Set(Object.values(blanks).flatMap((blank) => (blank.correct ? blank.notices : [])))], detail: { blanks } };
    }
    case 'order': {
      const tokens = orderTokens(lessonId, question);
      const ids = answer.order;
      if (!Array.isArray(ids) || [...ids].sort().join('|') !== tokens.map((token) => token.id).sort().join('|')) throw wrongShape();
      const sentence = (ids as string[]).map((id) => (tokens.find((token) => token.id === id) as QuestionItem).text).join(' ');
      const { answers } = question.spec as OrderSpec;
      const correct = answers.some((candidate) => clean(candidate.join(' ')) === clean(sentence));
      return { ...common, type: 'order', status: correct ? 'correct' : 'incorrect', given: { order: ids as string[], sentence },
        expected: { sentence: answers[0].join(' '), alternatives: answers.slice(1).map((candidate) => candidate.join(' ')) }, feedback: null, notices: [], detail: null };
    }
    case 'match': {
      const { left, right, solution } = matchItems(lessonId, question);
      if (!isObject(answer.pairs)) throw wrongShape();
      const pairs = answer.pairs as Record<string, string>;
      const detail = Object.fromEntries(left.map((item) => [item.id, pairs[item.id] === solution[item.id]]));
      return { ...common, type: 'match', status: Object.values(detail).every(Boolean) ? 'correct' : 'incorrect', given: { pairs },
        expected: { pairs: solution, labels: Object.fromEntries([...left, ...right].map((item) => [item.id, item.text])) }, feedback: null, notices: [], detail: { pairs: detail } };
    }
    case 'dictation': {
      const spec = question.spec as DictationSpec;
      if (typeof answer.text !== 'string') throw wrongShape();
      const correct = spec.accept.some((item) => bare(item) === bare(answer.text as string));
      return { ...common, type: 'dictation', status: correct ? 'correct' : 'incorrect', given: { text: answer.text }, expected: { text: spec.accept[0] },
        feedback: null, notices: [], detail: null };
    }
    default: {
      const chosen = question.options.find((option) => option.id === answer.choice);
      const right = question.options.find((option) => option.correct) ?? question.options[0];
      if (!chosen) throw wrongShape();
      const review: ChoiceReview = { ...common, type: 'choice', status: chosen.correct ? 'correct' : 'incorrect', given: { choice: chosen.id, label: chosen.label },
        expected: { optionId: right.id, label: right.label }, feedback: chosen.correct ? null : chosen.feedback ?? null, notices: [], detail: null };
      return review;
    }
  }
}

/** Réponses d'une remise simulée (données de départ) : justes, sauf pour les questions de `wrong`. */
function answersFor(lessonId: string, questions: DraftQuestionV4[], wrong: string[]): Record<string, unknown> {
  return Object.fromEntries(questions.map((question) => {
    const bad = wrong.includes(question.id);
    switch (question.type ?? 'choice') {
      case 'fill': return [question.id, { blanks: Object.fromEntries((question.spec as FillSpec).blanks.map((blank) => [blank.id, bad ? 'falsch' : blank.accept[0]])) }];
      case 'order': {
        const tokens = orderTokens(lessonId, question);
        const right = (question.spec as OrderSpec).answers[0].map((text) => (tokens.find((token) => token.text === text) as QuestionItem).id);
        return [question.id, { order: bad ? [...right].reverse() : right }];
      }
      case 'match': {
        const { left, solution } = matchItems(lessonId, question);
        const values = left.map((item) => solution[item.id]);
        const shifted = bad ? [...values.slice(1), values[0]] : values;
        return [question.id, { pairs: Object.fromEntries(left.map((item, index) => [item.id, shifted[index]])) }];
      }
      case 'dictation': return [question.id, { text: bad ? 'falsch' : (question.spec as DictationSpec).accept[0] }];
      default: return [question.id, { choice: (question.options.find((option) => option.correct === !bad) ?? question.options[0]).id }];
    }
  }));
}

const gradeView = (grade: GradeRec): Grade => ({
  kind: 'quiz', id: grade.id, lessonId: grade.lessonId, correct: grade.correct, total: grade.total, submittedAt: grade.submittedAt,
  sessionId: grade.sessionId, activityId: grade.activityId, moduleScores: null, pending: grade.pending ?? 0, flagged: grade.flagged ?? [], typed: true,
});

function recordGrade(learnerId: string, found: Located, answers: Record<string, unknown>, roundId: string, key: string | undefined, submittedAt = now()): GradeRec {
  const lessonId = lessonOf(found.bank, found.kind, found.item);
  const review = found.item.questions.map((question) => gradeOne(lessonId, question, answers[question.id]));
  const grade: GradeRec = {
    id: newId(), key, learnerId, lessonId, activityId: found.item.id, sessionId: null, correct: review.filter((item) => item.status === 'correct').length,
    total: review.length, submittedAt, typed: true, roundId, review, pending: 0, flagged: [],
  };
  state().grades.push(grade);
  return grade;
}

/** POST /assessments/exercises pour une série de banque ; toute autre leçon passe aux routes de base. */
function submitSeries(context: Context): unknown {
  const { actor, body, key } = context;
  const found = typeof body.lessonId === 'string' ? byLesson(body.lessonId) : undefined;
  if (!found) return context.next();
  requireLearner(actor);
  if (typeof body.roundId !== 'string' || !/^[0-9a-fA-F-]{36}$/.test(body.roundId) || !isObject(body.answers)) throw invalid('Leçon, manche (roundId) et réponses attendues.');
  if (body.sessionId != null || body.activityId != null) throw invalid('Une série d’entraînement se remet hors séance.');
  if (found.item.kind !== 'exercise') throw conflict('Cette activité est une production : envoyez-la comme une mission.');
  const grades = state().grades;
  const existing = key ? grades.find((grade) => grade.key === `${actor.id}:${key}`) : undefined;
  const replay = existing ?? grades.find((grade) => grade.learnerId === actor.id && grade.roundId === body.roundId && grade.lessonId === body.lessonId);
  if (replay?.review) return { grade: gradeView(replay), questions: replay.review } satisfies ExerciseResult;
  const answers = body.answers as Record<string, unknown>;
  const missing = found.item.questions.filter((question) => !(question.id in answers));
  if (missing.length) throw invalid(`Répondez à toutes les questions (${missing.map((question) => question.id).join(', ')}).`);
  const grade = recordGrade(actor.id, found, answers, body.roundId, key ? `${actor.id}:${key}` : undefined);
  return { grade: gradeView(grade), questions: grade.review ?? [] } satisfies ExerciseResult;
}

// --- Supports (son muet du simulateur) ------------------------------------------------------------------------------

let quiet: string | null | undefined;
function quietAudio(): string | null {
  if (quiet !== undefined) return quiet;
  if (typeof URL === 'undefined' || typeof Blob === 'undefined' || !('createObjectURL' in URL)) return (quiet = null);
  const rate = 8000;
  const bytes = new Uint8Array(44 + rate * 2);
  const view = new DataView(bytes.buffer);
  const text = (offset: number, value: string) => [...value].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + rate * 2, true); text(8, 'WAVE'); text(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true);
  view.setUint32(28, rate, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true); text(36, 'data'); view.setUint32(40, rate * 2, true);
  bytes.fill(128, 44);
  return (quiet = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' })));
}
function placementsOf(item: Item): LibraryPlacement[] {
  const base = { assetVersion: 1, usage: 'audio' as const, alt: null, decorative: false, optionId: null, transcriptAvailable: false, mimeType: 'audio/wav' };
  const list: LibraryPlacement[] = [];
  if (item.audio) list.push({ ...base, position: 1, assetId: `${item.id}-son`, caption: item.audio.caption, questionId: null, url: quietAudio() });
  if (item.questionAudio) {
    item.questions.forEach((question, index) => list.push({ ...base, position: list.length + 1, assetId: `${item.id}-${question.id}`, caption: `Son ${index + 1}`,
      questionId: question.id, url: quietAudio() }));
  }
  return list;
}

/** GET /learning/library/{versionId}/activities/{activityId} pour une banque : vue élève, sans corrigé. */
function libraryActivity(context: Context): unknown {
  const [versionId, activityId] = context.params;
  if (!isBankVersion(versionId)) return context.next();
  if (context.actor.role === 'staff' && !canEditCatalogue(context.actor) && !context.actor.permissions.includes('correction')) throw forbidden();
  const found = locate(versionId, activityId);
  if (!found || retired().has(versionId)) throw notFound('Activité introuvable.');
  const { item } = found;
  const lessonId = lessonOf(found.bank, found.kind, item);
  const view: LibraryActivity = {
    id: item.id, position: found.position, kind: item.kind, title: item.title, estimatedMinutes: item.minutes,
    competences: item.section ? sectionCompetences[item.section] : skillCompetences[found.bank.modules.find((module) => module.id === found.moduleId)?.skill ?? 'lecture'],
    status: 'todo', state: {}, completedAt: null, attemptId: null,
    lesson: { id: lessonId, ...item.lesson },
    // Comme l'API : la transcription d'un exercice attend la remise (elle contient la solution) ; celle du partenaire reste lisible.
    transcript: item.kind === 'exercise' ? null : item.transcript,
    questions: item.questions.map((question) => questionView(lessonId, question)),
    placements: placementsOf(item), trackVersionId: versionId, levelCode: found.bank.code, moduleId: found.moduleId, moduleTitle: found.moduleTitle,
    mission: item.mission ? { description: item.lesson.description, ...item.mission } : null,
  };
  return view;
}

// ---------------------------------------------------------------------------------------------------------------------
// Productions (missions des banques)
// ---------------------------------------------------------------------------------------------------------------------

/** POST /assessments/missions pour une production de banque (lecture de la vue par la route de base). */
async function openMission(context: Context): Promise<unknown> {
  const { actor, body } = context;
  if (!isBankVersion(body.trackVersionId)) return context.next();
  requireLearner(actor);
  if (typeof body.activityId !== 'string') throw invalid('Version et activité attendues.');
  const versionId = body.trackVersionId as string;
  const found = locate(versionId, body.activityId);
  if (!found) throw notFound('Activité introuvable.');
  if (found.item.kind !== 'mission' || !found.item.mission) throw conflict('Cette activité n’est pas une production.');
  if (body.sessionId != null) throw invalid('Une production d’entraînement se fait hors séance.');
  const mine = state().missions.filter((item) => item.learnerId === actor.id && item.trackVersionId === versionId && item.activityId === found.item.id)
    .sort((a, b) => b.number - a.number);
  const latest = mine[0];
  if (body.restart === true) {
    if (!latest || !(latest.status === 'sent' || (latest.status === 'reviewed' && latest.decision === 'to_redo'))) {
      throw conflict('Une production se reprend après un retour « à reprendre » ou un envoi sans correcteur.');
    }
  } else if (latest) {
    return { status: 200, body: await context.request(`/assessments/missions/${latest.id}`) };
  }
  const record = newMission(actor.id, found, (latest?.number ?? 0) + 1, body.restart === true ? latest?.text ?? '' : '');
  state().missions.push(record);
  return { status: 201, body: await context.request(`/assessments/missions/${record.id}`) };
}
function newMission(learnerId: string, found: Located, number: number, text: string, stamp = now()): MissionRec {
  const { item } = found;
  return {
    id: newId(), learnerId, trackVersionId: found.versionId, levelCode: found.bank.code, moduleId: found.moduleId, activityId: item.id,
    lessonId: lessonOf(found.bank, found.kind, item), sessionId: null, sessionActivityId: null, number, status: 'draft', title: item.title,
    definition: { ...(item.mission as MissionDefinition), description: item.lesson.description }, text, checklist: [], recording: null, uploads: {},
    reviewerId: null, reviewerKind: null, submitKey: null, submittedAt: null, decision: null, comment: null, reviewedBy: null, reviewedAt: null,
    createdAt: stamp, updatedAt: stamp, points: null, score: null, maxScore: null,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Données (propositions, brouillons de l'éditeur) et données de départ
// ---------------------------------------------------------------------------------------------------------------------

interface PracticeData { recommendations: PracticeRecommendation[]; drafts: Json[]; retired: string[]; published: string[] }
const ago = (days: number, hour = 18) => {
  const date = new Date();
  date.setDate(date.getDate() - days);
  date.setHours(hour, 12, 0, 0);
  return date.toISOString();
};

function seed(): PracticeData {
  const data: PracticeData = { recommendations: [], drafts: [], retired: [], published: [] };
  const lea = userById(IDS.suivi);
  if (!lea || lea.role !== 'learner') return data;
  const b1 = bankOf('B1') as Bank;
  const a1 = bankOf('A1') as Bank;
  const done = (bank: Bank, kind: BankKind, activityId: string, wrong: string[], days: number) => {
    const found = locate(kind === 'practice' ? bank.practiceId : bank.certificationId, activityId);
    if (!found) return;
    const lessonId = lessonOf(bank, kind, found.item);
    recordGrade(lea.id, found, answersFor(lessonId, found.item.questions, wrong), newId(), undefined, ago(days));
  };
  done(a1, 'practice', 'a1-x-voc-01', ['q4'], 14);
  done(a1, 'practice', 'a1-x-gram-01', [], 13);
  done(b1, 'practice', 'b1-x-voc-01', [], 6);
  done(b1, 'practice', 'b1-x-gram-01', ['q2', 'q5'], 5);
  done(b1, 'practice', 'b1-x-lect-01', ['q4'], 4);
  done(b1, 'practice', 'b1-x-gram-04', ['q1', 'q2', 'q3'], 3);
  done(b1, 'practice', 'b1-x-gram-03', ['q1', 'q3', 'q5', 'q7'], 2);
  done(b1, 'certification', 'b1-c1-lesen-1', ['q3'], 1);
  done(b1, 'certification', 'b1-c1-lesen-2', ['q2', 'q5'], 1);

  // Écrit B1 corrigé sur grille par Marie Weber ; Schreiben Teil 1 remis, en attente dans ses corrections.
  const written = locate(b1.practiceId, 'b1-x-ecrit-01') as Located;
  const reviewed = newMission(lea.id, written, 1, 'Liebe Jana,\n\nvielen Dank für deine Nachricht! Mir geht es gut. Seit drei Wochen wohne ich in Leipzig. '
    + 'Meine neue Wohnung ist klein, aber sehr hell und sie hat einen Balkon. Der Umzug war anstrengend: Der Umzugswagen ist zu spät gekommen und '
    + 'eine Kiste mit Tellern ist kaputtgegangen. Zum Glück haben mir zwei Nachbarn beim Tragen geholfen. Möchtest du mich besuchen? '
    + 'Wie wäre es mit dem Wochenende vom 12. Dezember? Dann zeige ich dir die Stadt.\n\nViele Grüße\nLéa', ago(4, 19));
  const points = { aufgabe: 4, kohaerenz: 4, wortschatz: 4, strukturen: 3 };
  Object.assign(reviewed, {
    status: 'reviewed', checklist: [0, 1, 2, 3], reviewerId: IDS.weber, reviewerKind: 'teacher', submittedAt: ago(4, 19), decision: 'validated',
    comment: 'Très clair et bien construit ! Attention à la place du verbe après « weil » ; le reste est juste.', reviewedBy: IDS.weber, reviewedAt: ago(3, 10),
    updatedAt: ago(3, 10), points, score: 15, maxScore: missionMaxScore(GRIDS.b.ecrit),
  } satisfies Partial<MissionRec>);
  const exam = locate(b1.certificationId, 'b1-c1-schreiben-1') as Located;
  const pending = newMission(lea.id, exam, 1, 'Lieber Paul,\n\nletzte Woche habe ich einen Kochkurs in der Volkshochschule gemacht. Der Kurs war super: '
    + 'Wir waren zehn Leute und haben zusammen italienisch gekocht. Besonders gut hat mir gefallen, dass wir die Nudeln selbst gemacht haben. '
    + 'Hast du Lust, nächsten Samstag zu mir zu kommen? Dann koche ich für dich!\n\nViele Grüße\nLéa', ago(0, 9));
  Object.assign(pending, { status: 'submitted', checklist: [0, 1, 2], reviewerId: IDS.weber, reviewerKind: 'teacher', submittedAt: ago(0, 9), updatedAt: ago(0, 9) } satisfies Partial<MissionRec>);
  state().missions.push(reviewed, pending);

  data.recommendations.push({
    id: '00000000-0000-4000-8000-00000000e901', learnerId: lea.id, levelCode: 'B1', activityId: 'b1-x-ecout-01', recommendedBy: IDS.weber, recommendedByRole: 'teacher',
    note: 'Idéal pour vous habituer aux annonces dans les trains.', createdAt: ago(1, 11), dismissedAt: null,
  });
  return data;
}
const data = () => extensionState<PracticeData>('practice', seed);
const retired = () => new Set(data().retired);

// ---------------------------------------------------------------------------------------------------------------------
// GET /learning/practice
// ---------------------------------------------------------------------------------------------------------------------

/** Lecteur d'un élève : lui-même, son référent, son correcteur désigné, l'administration. */
function practiceReader(actor: UserRec, learnerId: string | null): UserRec {
  if (!learnerId) {
    if (actor.role !== 'learner') throw invalid('Précisez l’élève consulté (learnerId).');
    return actor;
  }
  const learner = learnerById(learnerId);
  if (actor.id === learner.id || actor.role === 'admin' || (actor.role === 'teacher' && learner.teacherId === actor.id) || learner.reviewerId === actor.id) return learner;
  throw forbidden('Cet élève n’est pas suivi par votre compte.');
}

function activeLevel(learnerId: string): string | null {
  const path = [...state().paths].filter((item) => item.learnerId === learnerId && item.status === 'active').sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  return path?.steps.find((step) => step.status === 'active')?.levelCode ?? null;
}

const lastOf = (grades: GradeRec[], lessonId: string) => grades.filter((grade) => grade.lessonId === lessonId).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))[0];
const resultOf = (grade: GradeRec | undefined): PracticeLastResult | null => (grade ? { correct: grade.correct, total: grade.total, submittedAt: grade.submittedAt } : null);
const percentOf = (result: { correct: number; total: number }) => (result.total ? Math.round((result.correct * 100) / result.total) : 0);
function missionState(missions: MissionRec[], versionId: string, activityId: string): PracticeMissionState | null {
  const latest = missions.filter((item) => item.trackVersionId === versionId && item.activityId === activityId).sort((a, b) => b.number - a.number)[0];
  if (!latest) return null;
  return { status: latest.status, score: latest.status === 'reviewed' ? latest.score : null, maxScore: latest.status === 'reviewed' ? latest.maxScore : null };
}

function overview(actor: UserRec, query: URLSearchParams): PracticeOverview {
  const learner = practiceReader(actor, query.get('learnerId'));
  const language = learner.languageId ?? 'de';
  const hidden = retired();
  const usable = language === 'de' ? allBanks().filter((bank) => VERSIONS[bank.code]) : [];
  const current = activeLevel(learner.id);
  const grades = state().grades.filter((grade) => grade.learnerId === learner.id);
  const missions = state().missions.filter((item) => item.learnerId === learner.id);
  const proposals = data().recommendations.filter((item) => item.learnerId === learner.id && !item.dismissedAt);
  const levels: PracticeLevel[] = usable.map((bank) => ({
    levelCode: bank.code, levelTitle: levelTitle(bank.code), current: bank.code === current,
    practiceVersionId: hidden.has(bank.practiceId) ? null : bank.practiceId, certificationVersionId: hidden.has(bank.certificationId) ? null : bank.certificationId,
  })).filter((level) => level.practiceVersionId || level.certificationVersionId);
  const requested = query.get('level')?.toUpperCase() ?? null;
  const worked = [...levels].reverse().find((level) => grades.some((grade) => grade.lessonId.startsWith(`${level.levelCode.toLowerCase()}-x1-`)
    || grade.lessonId.startsWith(`${level.levelCode.toLowerCase()}-c1-`)));
  const chosen = levels.find((level) => level.levelCode === requested) ?? levels.find((level) => level.current) ?? worked ?? levels[0];
  if (!chosen) return { languageId: language, levels, level: null, skills: [], certification: null, recommendations: [] };
  const bank = bankOf(chosen.levelCode) as Bank;

  const proposedOf = (activityId: string, lessonId: string) => proposals.some((item) => item.levelCode === bank.code && item.activityId === activityId
    && !grades.some((grade) => grade.lessonId === lessonId && grade.submittedAt > item.createdAt)
    && !missions.some((mission) => mission.activityId === activityId && mission.submittedAt && mission.submittedAt > item.createdAt));
  const skills: PracticeSkillView[] = chosen.practiceVersionId ? practiceSkills.flatMap((skill) => {
    const module = bank.modules.find((item) => item.skill === skill);
    if (!module) return [];
    const series: PracticeSeries[] = module.items.map((item) => {
      const lessonId = lessonOf(bank, 'practice', item);
      const last = lastOf(grades, lessonId);
      const result = resultOf(last);
      const mission = item.kind === 'mission' ? missionState(missions, bank.practiceId, item.id) : null;
      const latest = missions.filter((entry) => entry.trackVersionId === bank.practiceId && entry.activityId === item.id).sort((a, b) => b.number - a.number)[0];
      // À revoir : sous 60 %, des questions à revoir, ou une production « à reprendre ».
      const toReview = Boolean(result && (percentOf(result) < REVIEW_BELOW_PERCENT || (last?.flagged?.length ?? 0) > 0))
        || (latest?.status === 'reviewed' && latest.decision === 'to_redo');
      return {
        activityId: item.id, title: item.title, kind: item.kind, estimatedMinutes: item.minutes, questionCount: item.questions.length, tags: item.tags,
        difficulty: item.difficulty, lastResult: result, toReview, mission, proposed: proposedOf(item.id, lessonId),
      };
    });
    const scored = series.map((item) => (item.lastResult ? percentOf(item.lastResult)
      : item.mission?.score != null && item.mission.maxScore ? Math.round((item.mission.score * 100) / item.mission.maxScore) : null)).filter((value): value is number => value !== null);
    return [{
      skill, group: practiceGroupOf[skill], label: practiceSkillLabels[skill], moduleId: module.id, seriesCount: series.length,
      done: series.filter((item) => item.lastResult || (item.mission && item.mission.status !== 'draft')).length, toReview: series.filter((item) => item.toReview).length,
      averagePercent: scored.length ? Math.round(scored.reduce((sum, value) => sum + value, 0) / scored.length) : null, series,
    }];
  }) : [];

  const certification = chosen.certificationVersionId ? { models: bank.models.map((entry): CertificationModel => ({
    moduleId: entry.id, title: entry.title, model: entry.model, passPercent: entry.passPercent,
    totalMinutes: entry.sections.reduce((sum, section) => sum + section.minutes, 0),
    sections: entry.sections.map((section) => {
      const parts: CertificationPart[] = section.items.map((item) => ({
        activityId: item.id, teil: item.teil ?? 0, title: item.title, kind: item.kind, minutes: item.minutes, maxPoints: item.maxPoints ?? 0,
        lastResult: resultOf(lastOf(grades, lessonOf(bank, 'certification', item))),
        mission: item.kind === 'mission' ? missionState(missions, bank.certificationId, item.id) : null,
      }));
      const maxPoints = parts.reduce((sum, item) => sum + item.maxPoints, 0);
      const earned = parts.map((item) => (item.kind === 'exercise'
        ? (item.lastResult ? (item.lastResult.correct / Math.max(1, item.lastResult.total)) * item.maxPoints : null)
        : (item.mission?.status === 'reviewed' && item.mission.score != null && item.mission.maxScore ? (item.mission.score / item.mission.maxScore) * item.maxPoints : null)));
      const complete = earned.every((value) => value !== null);
      const points = complete ? Math.round(earned.reduce<number>((sum, value) => sum + (value ?? 0), 0)) : null;
      const percent = points !== null && maxPoints ? Math.round((points * 100) / maxPoints) : null;
      return {
        section: section.section, label: `${sectionLabels[section.section].de} · ${sectionLabels[section.section].fr}`, minutes: section.minutes, maxPoints,
        passPercent: section.passPercent, strategies: section.strategies, parts, points, percent, passed: percent === null ? null : percent >= section.passPercent,
      };
    }),
  })) } : null;

  // Recommandations : à revoir, type faible, proposition du professeur, type jamais essayé (trois au plus, sans doublon).
  const recommendations: PracticeRecommendationItem[] = [];
  const push = (item: PracticeRecommendationItem) => {
    if (recommendations.length < 3 && !recommendations.some((entry) => entry.activityId === item.activityId)) recommendations.push(item);
  };
  const flat = skills.flatMap((view) => view.series.map((series) => ({ view, series })));
  for (const { view, series } of flat.filter(({ series: item }) => item.toReview && item.lastResult)
    .sort((a, b) => (b.series.lastResult?.submittedAt ?? '').localeCompare(a.series.lastResult?.submittedAt ?? ''))) {
    push({ reason: 'review', skill: view.skill, activityId: series.activityId, title: series.title,
      text: `Dernier score ${series.lastResult?.correct}/${series.lastResult?.total} : refaites-la pour consolider.` });
  }
  for (const view of skills) {
    const scoredSeries = view.series.filter((item) => item.lastResult);
    if (scoredSeries.length < 2 || view.averagePercent === null || view.averagePercent >= 70) continue;
    const next = [...view.series].filter((item) => !item.lastResult && item.kind === 'exercise').sort((a, b) => a.difficulty - b.difficulty)[0];
    if (next) push({ reason: 'weak', skill: view.skill, activityId: next.activityId, title: next.title,
      text: `Moyenne de ${view.averagePercent} % en ${view.label.toLowerCase()} sur ${scoredSeries.length} séries : la suivante pour progresser.` });
  }
  // Propositions les plus récentes d'abord, comme Apprentissage (`order by created_at desc`).
  for (const item of proposals.filter((entry) => entry.levelCode === bank.code).sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    if (isMockKey(item.activityId)) {
      // Sujet d'examen blanc proposé (EVO-018) : jusqu'à une tentative remise après la proposition, comme une série.
      const subject = proposedMockSubject(bank.code, item.activityId, learner.id);
      if (subject && !subject.submittedAt.some((at) => at > item.createdAt)) {
        push({ reason: 'teacher', skill: null, activityId: item.activityId, title: subject.title, text: proposedMockText(subject.formatLabel, item) });
      }
      continue;
    }
    const found = flat.find(({ series }) => series.activityId === item.activityId && series.proposed);
    if (!found) continue;
    const by = userById(item.recommendedBy)?.displayName ?? 'Votre professeur';
    push({ reason: 'teacher', skill: found.view.skill, activityId: item.activityId, title: found.series.title,
      text: item.note ? `${by} vous la propose : « ${item.note} »` : `${by} vous propose cette série.` });
  }
  for (const view of skills) {
    if (view.done || view.skill === 'ecrit' || view.skill === 'oral') continue;
    const first = [...view.series].sort((a, b) => a.difficulty - b.difficulty)[0];
    if (first) push({ reason: 'start', skill: view.skill, activityId: first.activityId, title: first.title,
      text: `Une première série de ${view.label.toLowerCase()}, courte, pour vous lancer.` });
  }
  return { languageId: language, levels, level: chosen.levelCode, skills, certification, recommendations };
}

// ---------------------------------------------------------------------------------------------------------------------
// Séries (et sujets d'examens blancs) proposés par le professeur
// ---------------------------------------------------------------------------------------------------------------------

/** Explication d'un sujet d'examen blanc proposé, comme Apprentissage (`PracticeRules.proposedMock`). */
function proposedMockText(formatLabel: string, proposal: PracticeRecommendation) {
  const who = proposal.recommendedByRole === 'reviewer' ? 'votre correcteur' : proposal.recommendedByRole === 'admin' ? 'l’équipe LinguaCap' : 'votre professeur';
  const label = formatLabel.trim();
  const format = !label ? 'Sujet complet'
    : `${/^format de type/i.test(label) ? 'Sujet complet au ' : 'Sujet complet, '}${label.charAt(0).toLowerCase()}${label.slice(1)},`;
  return `${format} proposé par ${who}${proposal.note ? ` : « ${proposal.note} »` : '.'}`;
}

function propose(actor: UserRec, body: Json): { status: number; body: PracticeRecommendation } {
  if (typeof body.learnerId !== 'string' || typeof body.levelCode !== 'string' || typeof body.activityId !== 'string') throw invalid('Élève, niveau et série attendus.');
  const learner = learnerById(body.learnerId);
  const role = actor.role === 'admin' ? 'admin' : actor.role === 'teacher' && learner.teacherId === actor.id ? 'teacher'
    : learner.reviewerId === actor.id ? 'reviewer' : null;
  if (!role) throw forbidden('Seuls le professeur référent, le correcteur désigné et l’administration proposent une série à cet élève.');
  const note = typeof body.note === 'string' ? body.note.trim() : '';
  if (note.length > practiceLimits.noteChars) throw invalid(`Le mot compte ${practiceLimits.noteChars} caractères au plus.`);
  const mock = isMockKey(body.activityId);
  let levelCode: LevelCode;
  if (mock) {
    // Sujet d'examen blanc (EVO-018) : publié à ce niveau (banque des examens blancs ou modèle LinguaCap).
    if (!/^[ABC][12]$/i.test(body.levelCode) || !proposedMockSubject(body.levelCode, body.activityId, learner.id)) {
      throw notFound('Examen blanc introuvable parmi les sujets publiés de ce niveau.');
    }
    levelCode = body.levelCode.toUpperCase() as LevelCode;
  } else {
    const bank = bankOf(body.levelCode);
    const exists = bank && (bank.modules.some((module) => module.items.some((item) => item.id === body.activityId))
      || certItems(bank).some(({ item }) => item.id === body.activityId));
    if (!bank || !exists) throw notFound('Série introuvable dans la banque de ce niveau.');
    levelCode = bank.code;
  }
  const records = data().recommendations;
  if (records.some((item) => item.learnerId === learner.id && item.activityId === body.activityId && !item.dismissedAt)) {
    throw conflict(mock ? 'Ce sujet est déjà proposé à cet élève.' : 'Cette série est déjà proposée à cet élève.');
  }
  const record: PracticeRecommendation = { id: newId(), learnerId: learner.id, levelCode, activityId: body.activityId, recommendedBy: actor.id,
    recommendedByRole: role, note, createdAt: now(), dismissedAt: null };
  records.push(record);
  return { status: 201, body: record };
}
function dismiss(actor: UserRec, id: string): PracticeRecommendation {
  const record = data().recommendations.find((item) => item.id === id);
  if (!record) throw notFound('Proposition introuvable.');
  if (record.learnerId !== actor.id && record.recommendedBy !== actor.id && actor.role !== 'admin') throw forbidden();
  record.dismissedAt ??= now();
  return record;
}

// ---------------------------------------------------------------------------------------------------------------------
// Corrigé de l'entraînement au bilan (après la remise seulement)
// ---------------------------------------------------------------------------------------------------------------------

/** Ajoute `review` à une vue d'entraînement : null en cours ; corrigé par partie fermée après la remise (réponse « a » du simulateur). */
/** Description du bilan d'entraînement : celle de la base annonce encore « sans révéler les bonnes réponses » (décision §15 : corrigé après la remise). */
const PRACTICE_EXAM_DESCRIPTION = 'Entraînement libre : les parties fermées sont notées et le corrigé s’affiche après la remise.';
function withReview(source: PracticeView): PracticeView & { review: Record<string, ChoiceReview[]> | null } {
  const view: PracticeView = { ...source, definition: { ...source.definition, description: PRACTICE_EXAM_DESCRIPTION } };
  if (view.status !== 'submitted') return { ...view, review: null };
  const review: Record<string, ChoiceReview[]> = {};
  for (const part of view.definition.parts.filter((item) => item.mode === 'closed' && !item.selfPractice)) {
    review[part.id] = part.questions.map((question) => {
      const right = question.options.find((option) => option.id === 'a') ?? question.options[0];
      const chosen = question.options.find((option) => option.id === view.answers[part.id]?.[question.id]) ?? null;
      return {
        id: question.id, type: 'choice', prompt: question.prompt, status: chosen?.id === right.id ? 'correct' : 'incorrect',
        given: chosen ? { choice: chosen.id, label: chosen.label } : null, expected: { optionId: right.id, label: right.label },
        explanation: `La bonne réponse est « ${right.label} ». Dans le simulateur, la première proposition est toujours attendue ; la vraie API sert l’explication rédigée de chaque question.`,
        feedback: chosen && chosen.id !== right.id ? 'Relisez le passage du document qui répond à la question.' : null, notices: [], detail: null,
      };
    });
  }
  return { ...view, review };
}
async function reviewed(context: Context): Promise<unknown> {
  const result = await context.next();
  if (isObject(result) && 'status' in result && 'body' in result && typeof result.status === 'number') {
    return { status: result.status, body: withReview(result.body as PracticeView) };
  }
  return withReview(result as PracticeView);
}

// ---------------------------------------------------------------------------------------------------------------------
// Éditeur du catalogue : versions par genre
// ---------------------------------------------------------------------------------------------------------------------

const PUBLISHED_AT = '2026-11-25T08:00:00.000Z';
function activityDocument(item: Item, skill?: PracticeSkill): Json {
  return {
    id: item.id, kind: item.kind, title: item.title, estimatedMinutes: item.minutes,
    competences: item.section ? sectionCompetences[item.section] : skillCompetences[skill ?? 'lecture'],
    lesson: { title: item.lesson.title, description: item.lesson.description, transcript: item.transcript },
    questions: item.questions.map((question) => ({ ...question, options: question.options.map(({ feedback, ...option }) => (feedback ? { ...option, feedback } : option)) })),
    placements: [], mission: item.mission,
    practice: { tags: item.tags, difficulty: item.difficulty, ...(item.section ? { section: item.section, teil: item.teil, maxPoints: item.maxPoints } : {}) },
  };
}
function bankDocument(bank: Bank, kind: BankKind): Json {
  const id = kind === 'practice' ? bank.practiceId : bank.certificationId;
  const modules = kind === 'practice'
    ? bank.modules.map((module) => ({ id: module.id, title: module.title, objective: module.objective, prerequisites: [], practice: { skill: module.skill },
      activities: module.items.map((item) => activityDocument(item, module.skill)) }))
    : bank.models.map((entry) => ({
      id: entry.id, title: entry.title, objective: 'Épreuves au format des certifications : durées, barèmes et seuil indicatifs.', prerequisites: [],
      practice: { skill: 'certification', model: entry.model, passPercent: entry.passPercent, sections: entry.sections.map((section) => ({
        section: section.section, label: `${sectionLabels[section.section].de} · ${sectionLabels[section.section].fr}`, minutes: section.minutes,
        maxPoints: section.items.reduce((sum, item) => sum + (item.maxPoints ?? 0), 0), passPercent: section.passPercent, strategies: section.strategies,
      })) },
      activities: entry.sections.flatMap((section) => section.items.map((item) => activityDocument(item))),
    }));
  return {
    id, levelId: bank.code.toLowerCase(), levelCode: bank.code, levelTitle: levelTitle(bank.code), number: 1, kind,
    status: retired().has(id) ? 'retired' : 'published', publishedAt: PUBLISHED_AT, updatedAt: PUBLISHED_AT,
    settings: { expectedCompetences: ['lecture', 'ecoute', 'expression-ecrite', 'expression-orale'],
      successCriteria: kind === 'practice' ? 'Banque d’entraînement : séries corrigées et productions sur grille.' : 'Seuil indicatif de 60 % par épreuve.',
      passPercent: 60, reviewMinutes: 0, midtermMinutes: 0, finalMinutes: 0 },
    diagnostic: null, modules, assessments: [],
  };
}
function bankVersionDocument(id: string): Json | undefined {
  const draft = data().drafts.find((item) => item.id === id);
  if (draft) return draft;
  for (const bank of allBanks()) {
    if (bank.practiceId === id) return bankDocument(bank, 'practice');
    if (bank.certificationId === id) return bankDocument(bank, 'certification');
  }
  return undefined;
}
function bankChecks(document: Json): { publishable: boolean; issues: { path: string; message: string }[] } {
  const issues: { path: string; message: string }[] = [];
  const modules = (document.modules ?? []) as Json[];
  if (!modules.length) issues.push({ path: 'modules', message: 'Ajoutez au moins un module.' });
  modules.forEach((module, index) => {
    const practice = (module.practice ?? null) as Json | null;
    const path = `modules[${index}]`;
    if (document.kind === 'practice') {
      if (!practice || typeof practice.skill !== 'string' || !practiceSkills.includes(practice.skill as PracticeSkill)) issues.push({ path: `${path}.practice`, message: 'Choisissez le type d’exercices du module.' });
    } else {
      const sections = (practice?.sections ?? []) as Json[];
      const names = new Set(sections.map((section) => section.section));
      if (!['lesen', 'hoeren', 'schreiben', 'sprechen'].every((name) => names.has(name))) issues.push({ path: `${path}.practice`, message: 'Les quatre épreuves (Lesen, Hören, Schreiben, Sprechen) sont attendues.' });
      const pass = Number(practice?.passPercent);
      if (!(pass >= 50 && pass <= 80)) issues.push({ path: `${path}.practice`, message: 'Le seuil du modèle est compris entre 50 et 80 %.' });
      sections.forEach((section, position) => {
        const minutes = Number(section.minutes);
        if (!(minutes >= 5 && minutes <= 90)) issues.push({ path: `${path}.practice.sections[${position}]`, message: 'Une épreuve dure de 5 à 90 minutes.' });
      });
    }
    ((module.activities ?? []) as Json[]).forEach((activity, position) => {
      const at = `${path}.activities[${position}]`;
      const questions = (activity.questions ?? []) as unknown[];
      if (activity.kind === 'exercise' && document.kind === 'practice' && (questions.length < practiceLimits.minQuestions || questions.length > practiceLimits.maxQuestions)) {
        issues.push({ path: `${at}.questions`, message: `Une série compte de ${practiceLimits.minQuestions} à ${practiceLimits.maxQuestions} questions.` });
      }
      const criteria = ((activity.mission as Json | null)?.criteria ?? []) as MissionCriterion[];
      if (activity.kind === 'mission' && (criteria.length < 3 || criteria.length > 5 || missionMaxScore(criteria) !== 20)) {
        issues.push({ path: `${at}.mission`, message: 'Une production a une grille de 3 à 5 critères, sur 20 points.' });
      }
      const meta = (activity.practice ?? null) as Json | null;
      if (document.kind === 'certification' && (!meta || typeof meta.section !== 'string' || !Number.isInteger(meta.teil))) {
        issues.push({ path: `${at}.practice`, message: 'Indiquez l’épreuve et le numéro de la partie.' });
      }
    });
  });
  return { publishable: issues.length === 0, issues };
}
const versionSummary = (document: Json) => ({
  id: document.id, number: document.number, status: document.status, kind: document.kind, publishedAt: document.publishedAt ?? null,
  retiredAt: document.status === 'retired' ? (document.updatedAt ?? null) : null, updatedAt: document.updatedAt ?? null,
});

async function catalogueLevels(context: Context): Promise<unknown> {
  const levels = await context.next() as Json[];
  return levels.map((level) => {
    const code = String(level.code);
    const bank = bankOf(code);
    const banksVersions = bank ? [bankDocument(bank, 'practice'), bankDocument(bank, 'certification')] : [];
    const drafts = data().drafts.filter((draft) => draft.levelCode === code);
    return { ...level, versions: [
      ...((level.versions ?? []) as Json[]).map((version) => ({ kind: 'course', ...version })),
      ...[...drafts, ...banksVersions].map(versionSummary),
    ] };
  });
}
function createBankDraft(context: Context): unknown {
  const { actor, body, params } = context;
  if (body.kind !== 'practice' && body.kind !== 'certification') return context.next();
  if (!canEditCatalogue(actor)) throw forbidden('Réservé aux éditeurs du catalogue.');
  const code = params[0].toUpperCase();
  const kind = body.kind as BankKind;
  if (data().drafts.some((draft) => draft.levelCode === code && draft.kind === kind)) throw conflict('Un brouillon de ce genre existe déjà pour ce niveau.');
  const source = typeof body.fromVersionId === 'string' ? bankVersionDocument(body.fromVersionId) : undefined;
  const bank = bankOf(code);
  const base: Json = source ?? (bank ? bankDocument(bank, kind) : {
    levelId: code.toLowerCase(), levelCode: code, levelTitle: levelTitle(code), kind,
    settings: { expectedCompetences: ['lecture', 'ecoute', 'expression-ecrite', 'expression-orale'], successCriteria: '', passPercent: 60, reviewMinutes: 0,
      midtermMinutes: 0, finalMinutes: 0 },
    diagnostic: null, modules: [], assessments: [],
  });
  const numbers = [1, ...data().drafts.filter((draft) => draft.levelCode === code && draft.kind === kind).map((draft) => Number(draft.number))];
  const draft: Json = { ...structuredClone(base), id: newId(), kind, number: Math.max(...numbers) + 1, status: 'draft', publishedAt: null, updatedAt: now() };
  data().drafts.push(draft);
  return { status: 201, body: draft };
}
function saveBankDraft(context: Context): unknown {
  const draft = data().drafts.find((item) => item.id === context.params[0]);
  if (!draft) {
    if (isBankVersion(context.params[0])) throw conflict('Une version publiée ne se modifie pas : créez un brouillon.');
    return context.next();
  }
  if (!canEditCatalogue(context.actor)) throw forbidden('Réservé aux éditeurs du catalogue.');
  if (draft.status !== 'draft') throw conflict('Une version publiée ne se modifie pas : créez un brouillon.');
  const { body } = context;
  Object.assign(draft, { settings: body.settings ?? draft.settings, modules: body.modules ?? draft.modules, updatedAt: now() });
  return { version: draft, checks: bankChecks(draft) };
}
function publishBank(context: Context): unknown {
  const [id, action] = context.params;
  const draft = data().drafts.find((item) => item.id === id);
  if (!draft && !isBankVersion(id)) return context.next();
  if (!canEditCatalogue(context.actor)) throw forbidden('Réservé aux éditeurs du catalogue.');
  const document = draft ?? bankVersionDocument(id) as Json;
  if (action === 'publish') {
    if (document.status === 'published') return { version: versionSummary(document), media: [] };
    if (!VERSIONS[String(document.levelCode)]) throw conflict('Publiez d’abord le cours de ce niveau : une banque complète un cours publié.');
    const checks = bankChecks(document);
    if (!checks.publishable) throw conflict(`${checks.issues.length} point${checks.issues.length > 1 ? 's restent' : ' reste'} à compléter avant la publication.`);
    const bank = bankOf(String(document.levelCode));
    const previous = bank ? (document.kind === 'practice' ? bank.practiceId : bank.certificationId) : null;
    if (previous && !data().retired.includes(previous)) data().retired.push(previous);
    for (const other of data().drafts) if (other !== document && other.levelCode === document.levelCode && other.kind === document.kind && other.status === 'published') other.status = 'retired';
    Object.assign(document, { status: 'published', publishedAt: now(), updatedAt: now() });
    return { version: versionSummary(document), media: [] };
  }
  if (document.status !== 'published') throw conflict('Seule une version publiée se retire.');
  if (draft) Object.assign(draft, { status: 'retired', updatedAt: now() });
  else data().retired.push(id);
  return versionSummary(bankVersionDocument(id) as Json);
}

// ---------------------------------------------------------------------------------------------------------------------
// Routes (avant celles de mock-api.ts)
// ---------------------------------------------------------------------------------------------------------------------

export const routes: Route[] = [
  ['GET', /^\/learning\/practice$/, ({ actor, query }) => overview(actor, query)],
  ['GET', /^\/learning\/practice-recommendations$/, ({ actor, query }) => {
    const learner = practiceReader(actor, query.get('learnerId'));
    return data().recommendations.filter((item) => item.learnerId === learner.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }],
  ['POST', /^\/learning\/practice-recommendations$/, ({ actor, body }) => propose(actor, body)],
  ['POST', new RegExp(`^/learning/practice-recommendations/${UUID}/dismiss$`), ({ actor, params }) => dismiss(actor, params[0])],

  // Séries et productions des banques ; les autres activités passent aux routes de base.
  ['GET', new RegExp(`^/learning/library/${UUID}/activities/([a-z0-9][a-z0-9-]{0,79})$`), libraryActivity],
  ['POST', /^\/assessments\/exercises$/, submitSeries],
  ['POST', /^\/assessments\/missions$/, openMission],
  ['GET', /^\/assessments\/reviews$/, async ({ next }) => {
    const items = await next() as ReviewQueueItem[];
    const practice = new Set(state().missions.filter((mission) => isBankVersion(mission.trackVersionId)).map((mission) => mission.id));
    return items.map((item) => (item.kind === 'mission' && practice.has(item.id) ? { ...item, context: 'practice' } : item));
  }],

  // Entraînement au bilan : corrigé après la remise.
  ['GET', new RegExp(`^/assessments/practice/${UUID}$`), reviewed],
  ['POST', new RegExp(`^/assessments/practice/${UUID}/submit$`), reviewed],
  ['PUT', new RegExp(`^/assessments/practice/${UUID}/answers$`), reviewed],
  ['POST', /^\/assessments\/practice$/, reviewed],

  // Éditeur du catalogue : genres des versions.
  ['GET', /^\/catalogue\/levels$/, catalogueLevels],
  ['GET', new RegExp(`^/catalogue/versions/${UUID}$`), ({ params, actor, next }) => {
    const document = bankVersionDocument(params[0]);
    if (!document) return next();
    if (!canEditCatalogue(actor)) throw forbidden('Réservé aux éditeurs du catalogue.');
    return document;
  }],
  ['GET', new RegExp(`^/catalogue/versions/${UUID}/checks$`), ({ params, next }) => {
    const document = bankVersionDocument(params[0]);
    return document ? (document.status === 'draft' ? bankChecks(document) : { publishable: true, issues: [] }) : next();
  }],
  ['PUT', new RegExp(`^/catalogue/versions/${UUID}$`), saveBankDraft],
  ['POST', /^\/catalogue\/levels\/([abc][12])\/versions$/, createBankDraft],
  ['POST', new RegExp(`^/catalogue/versions/${UUID}/(publish|retire)$`), publishBank],
];

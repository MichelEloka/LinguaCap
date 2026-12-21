// Aides de rédaction des banques de l'espace exercices (format 6, EVO-045). Contrat entre les lots : plan P2 §7.6 et son
// annexe « Banques », guide content/exercices/README.md. Construit par infra/content/build-exercices.mjs.
//
// Réexporte les aides des niveaux B (content/b/lib.mjs) : bi(), aide(), C, C2, choice(), fill(), order(), match(),
// dictation(), speak(), dictationB2(), speakB2(), GRIDS. Ajoute ce qui est propre aux banques : consignes de chaque niveau
// (A1 et A2 en français), constructeurs réglés pour un niveau (niveau()), vrai ou faux, grilles des productions A1 à B2,
// sons, images et supports, étiquettes, sons de prononciation (LAUTE) et épreuves de certification.
import { C, C2, GRIDS, aide, bi, choice, dictation, speak } from '../b/lib.mjs';

export * from '../b/lib.mjs';

// --- Types de banque et épreuves ------------------------------------------------------------------------------------------

/**
 * Types d'entraînement (annexe §2) : fichier source <type>.mjs, module <niveau>-x-<type>, compétence affichée (skill du
 * catalogue), groupe de l'espace exercices, titre du module et compétences par défaut des séries.
 */
export const TYPES = Object.freeze({
  voc: Object.freeze({ skill: 'vocabulaire', group: 'connaitre', title: 'Wortschatz · Vocabulaire', competences: ['lecture'] }),
  gram: Object.freeze({ skill: 'grammaire', group: 'connaitre', title: 'Grammatik · Grammaire', competences: ['lecture'] }),
  lect: Object.freeze({ skill: 'lecture', group: 'comprendre', title: 'Lesen · Compréhension écrite', competences: ['lecture'] }),
  ecout: Object.freeze({ skill: 'ecoute', group: 'comprendre', title: 'Hören · Compréhension orale', competences: ['ecoute'] }),
  pron: Object.freeze({ skill: 'prononciation', group: 'exprimer', title: 'Aussprache · Prononciation', competences: ['ecoute', 'expression-orale'] }),
  ecrit: Object.freeze({ skill: 'ecrit', group: 'exprimer', title: 'Schreiben · Production écrite', competences: ['expression-ecrite'] }),
  oral: Object.freeze({ skill: 'oral', group: 'exprimer', title: 'Sprechen · Production orale', competences: ['expression-orale'] }),
});
/** Ordre des types dans l'espace (comprendre, connaître la langue, s'exprimer). */
export const TYPE_ORDER = Object.freeze(['lect', 'ecout', 'voc', 'gram', 'pron', 'ecrit', 'oral']);

/** Épreuves de certification : libellé affiché et compétence des parties. */
export const SECTIONS = Object.freeze({
  lesen: Object.freeze({ label: 'Lesen · Compréhension écrite', competences: ['lecture'] }),
  hoeren: Object.freeze({ label: 'Hören · Compréhension orale', competences: ['ecoute'] }),
  schreiben: Object.freeze({ label: 'Schreiben · Production écrite', competences: ['expression-ecrite'] }),
  sprechen: Object.freeze({ label: 'Sprechen · Production orale', competences: ['expression-orale'] }),
});
export const SECTION_ORDER = Object.freeze(['lesen', 'hoeren', 'schreiben', 'sprechen']);

/** Mention imposée à toute présentation des modèles de certification (décision Q18 du responsable produit). */
export const MENTION_CERTIFICATION = 'Préparer une certification (format de type Goethe-Zertifikat, telc, ÖSD). '
  + 'LinguaKlar n’est affilié à aucun organisme certificateur.';

// --- Consignes de chaque niveau ------------------------------------------------------------------------------------------

/**
 * Consignes standard des niveaux A1 et A2 : en français, sans marqueur (un marqueur [fr] est refusé avant le B1). Mêmes
 * clés que C (B1) et C2 (B2), plus quelques consignes propres aux banques : un auteur écrit K.waehlen à tous les niveaux.
 */
const CF = Object.freeze({
  lesen: 'Lisez le texte, puis répondez aux questions.',
  hoeren: 'Écoutez d’abord en entier. Lisez ensuite les questions, puis réécoutez.',
  notizen: 'Écoutez et complétez les informations.',
  richtigFalsch: 'Vrai ou faux ? Choisissez « Richtig » (vrai) ou « Falsch » (faux).',
  waehlen: 'Choisissez la bonne réponse.',
  ergaenzen: 'Complétez.',
  ordnen: 'Remettez les mots dans l’ordre.',
  zuordnen: 'Associez.',
  diktat: 'Écoutez et écrivez la phrase.',
  sprechen: 'Écoutez, puis répétez à voix haute.',
  reagieren: 'Quelle réponse convient ?',
  hoerenWaehlen: 'Écoutez et choisissez le mot entendu.',
  bild: 'Regardez l’image et choisissez le bon mot.',
  lesenWaehlen: 'Lisez le document et choisissez la bonne réponse.',
});
const EXTRA_B1 = Object.freeze({
  hoerenWaehlen: bi('Hören Sie und wählen Sie das Wort, das Sie hören.', 'Écoutez et choisissez le mot entendu.'),
  bild: bi('Sehen Sie das Bild an. Welches Wort passt?', 'Regardez l’image. Quel mot convient ?'),
  lesenWaehlen: bi('Lesen Sie das Dokument und wählen Sie die richtige Antwort.', 'Lisez le document et choisissez la bonne réponse.'),
});
const EXTRA_B2 = Object.freeze({
  hoerenWaehlen: aide('Hören Sie und wählen Sie das Wort, das Sie hören.', 'Écoutez et choisissez le mot entendu.'),
  bild: aide('Sehen Sie sich das Bild an. Welcher Ausdruck passt?', 'Regardez l’image. Quelle expression convient ?'),
  lesenWaehlen: aide('Lesen Sie das Dokument und wählen Sie die passende Antwort.', 'Lisez le document et choisissez la réponse qui convient.'),
});
/** Consignes standard par niveau : A1 et A2 en français, B1 « allemand [fr] français », B2 « allemand [fr?] français ». */
export const CONSIGNES = Object.freeze({
  a1: CF, a2: CF,
  b1: Object.freeze({ ...C, ...EXTRA_B1 }),
  b2: Object.freeze({ ...C2, ...EXTRA_B2 }),
});

/** Marquage d'une consigne selon le niveau : français seul (A1, A2), bi() (B1), aide() (B2 et au-delà). */
export function consigne(levelId, de, fr) {
  if (levelId === 'a1' || levelId === 'a2') return fr;
  return levelId === 'b1' ? bi(de, fr) : aide(de, fr);
}

// --- Grilles des productions (20 points) -----------------------------------------------------------------------------------

const frozen = (criteria) => Object.freeze(criteria.map((criterion) => Object.freeze({ ...criterion })));
/**
 * Grilles des productions d'entraînement et des épreuves Schreiben et Sprechen (3 à 5 critères, 20 points). A1 et A2 :
 * libellés français ; B1 et B2 : grilles des cours (GRIDS de content/b/lib.mjs). Une épreuve de certification note sur
 * 20 points, ramenés aux points de la partie (maxPoints). À adapter avec adapte(), jamais en place.
 */
export const GRILLES = Object.freeze({
  a1: Object.freeze({
    ecrit: frozen([
      { id: 'aufgabe', label: 'Tâche : les informations demandées sont toutes données, avec salutation et formule finale', maxPoints: 8 },
      { id: 'wortschatz', label: 'Vocabulaire : mots simples et justes pour la situation', maxPoints: 6 },
      { id: 'strukturen', label: 'Phrases : courtes, verbe à la bonne place ; les erreurs ne gênent pas la compréhension', maxPoints: 6 },
    ]),
    oral: frozen([
      { id: 'aufgabe', label: 'Tâche : vous donnez ou demandez les informations attendues', maxPoints: 6 },
      { id: 'wortschatz', label: 'Vocabulaire : mots simples adaptés à la situation', maxPoints: 4 },
      { id: 'strukturen', label: 'Phrases : courtes et compréhensibles, verbe à la bonne place', maxPoints: 5 },
      { id: 'aussprache', label: 'Prononciation : compréhensible malgré l’accent', maxPoints: 5 },
    ]),
  }),
  a2: Object.freeze({
    ecrit: frozen([
      { id: 'aufgabe', label: 'Tâche : tous les points sont traités, destinataire et registre (du / Sie) respectés', maxPoints: 5 },
      { id: 'kohaerenz', label: 'Cohérence : idées reliées (und, aber, denn, weil, dann), début et fin du message', maxPoints: 5 },
      { id: 'wortschatz', label: 'Vocabulaire : assez varié pour la situation, formules d’usage', maxPoints: 5 },
      { id: 'strukturen', label: 'Structures : verbe à la bonne place, Perfekt et subordonnées simples ; erreurs sans gêne', maxPoints: 5 },
    ]),
    oral: frozen([
      { id: 'aufgabe', label: 'Tâche : tous les points sont traités dans le temps imparti', maxPoints: 4 },
      { id: 'kohaerenz', label: 'Cohérence : phrases reliées, peu d’hésitations', maxPoints: 4 },
      { id: 'wortschatz', label: 'Vocabulaire : adapté au sujet, formules d’usage', maxPoints: 4 },
      { id: 'strukturen', label: 'Structures : verbe à la bonne place, temps du passé justes', maxPoints: 4 },
      { id: 'aussprache', label: 'Prononciation et intonation : claires et compréhensibles', maxPoints: 4 },
    ]),
  }),
  b1: Object.freeze({ ecrit: GRIDS.b1.schreiben, oral: GRIDS.b1.sprechen }),
  b2: Object.freeze({ ecrit: GRIDS.b2.schreiben, oral: GRIDS.b2.sprechen }),
});

/** Grille adaptée à une tâche : mêmes identifiants et mêmes points, libellés précisés (identifiant → nouveau libellé). */
export function adapte(grid, labels) {
  const unknown = Object.keys(labels).filter((id) => !grid.some((criterion) => criterion.id === id));
  if (unknown.length) throw new Error(`adapte() : critère(s) ${unknown.join(', ')} absent(s) de la grille`);
  return grid.map((criterion) => (labels[criterion.id] ? { ...criterion, label: labels[criterion.id] } : { ...criterion }));
}

// --- Constructeurs réglés pour un niveau ----------------------------------------------------------------------------------

/**
 * Outils d'un niveau : consignes standard (K), consigne(de, fr) marquée selon le niveau, dictation() et speak() avec la
 * consigne du niveau (A1 et A2 en français, B2 avec aide repliée), grilles des productions.
 *   const { K, consigne, dictation, speak, grilles } = niveau('a1');
 */
export function niveau(levelId) {
  const K = CONSIGNES[levelId] ?? CONSIGNES.b2;
  return {
    levelId, K,
    consigne: (de, fr) => consigne(levelId, de, fr),
    dictation: (id, sentence, explanation, voice = 'sprecherin') => ({ ...dictation(id, sentence, explanation, voice), prompt: K.diktat }),
    speak: (id, text, explanation, accept = [text]) => ({ ...speak(id, text, explanation, accept), prompt: K.sprechen }),
    // Vrai ou faux avec l'énoncé du niveau : l'affirmation seule (A1, A2), suivie de la question traduite (B1) ou aidée (B2).
    richtigFalsch: (id, statement, answer, explanation, options = {}) => {
      const third = options.troisieme === 'text' ? ['Richtig, falsch oder steht nicht im Text?', 'Vrai, faux ou non mentionné dans le texte ?']
        : options.troisieme === 'gesagt' ? ['Richtig, falsch oder wird das nicht gesagt?', 'Vrai, faux ou non mentionné ?']
          : ['Richtig oder falsch?', 'Vrai ou faux ?'];
      const prompt = levelId === 'a1' || levelId === 'a2' ? statement : consigne(levelId, `${statement} ${third[0]}`, third[1]);
      return richtigFalsch(id, prompt, answer, explanation, options);
    },
    grilles: GRILLES[levelId] ?? GRILLES.b2,
  };
}

/**
 * Vrai ou faux : choix fixes « Richtig », « Falsch » et, si demandé, « Steht nicht im Text » (lecture) ou « Wird nicht
 * gesagt » (écoute). answer : 'richtig', 'falsch' ou 'nicht'. Ces libellés sont exclus des contrôles de longueur ; la
 * place de la bonne réponse suit la réponse : variez les affirmations vraies et fausses dans une série.
 */
export function richtigFalsch(id, prompt, answer, explanation, { troisieme = null } = {}) {
  if (!['richtig', 'falsch', 'nicht'].includes(answer)) throw new Error(`richtigFalsch(${id}) : réponse « ${answer} » (richtig, falsch, nicht)`);
  if (answer === 'nicht' && !troisieme) throw new Error(`richtigFalsch(${id}) : « nicht » exige troisieme: 'text' ou 'gesagt'`);
  const third = troisieme === 'text' ? 'Steht nicht im Text' : troisieme === 'gesagt' ? 'Wird nicht gesagt' : null;
  return choice(id, prompt, [['Richtig', answer === 'richtig'], ['Falsch', answer === 'falsch'],
    ...(third ? [[third, answer === 'nicht']] : [])], explanation);
}

// --- Textes, sons, images et supports -----------------------------------------------------------------------------------

/** Lignes d'une description (saut de ligne simple) ; paragraphes() les sépare d'une ligne vide. */
export const lignes = (...items) => items.flat().filter((item) => item !== null && item !== undefined).join('\n');
export const paragraphes = (...items) => items.flat().filter((item) => item !== null && item !== undefined).join('\n\n');

/** Pause d'un script de son (0,3 à 3 secondes). */
export const pause = (seconds = 0.6) => ({ pause: seconds });

/**
 * Son de synthèse : son(clé, titre, [[voix, texte, nom?], pause(0.6), …], { audioProfile? }). Voix : sprecherin,
 * sprecher, frau, mann, frau2, frau3, mann2, mann3 (Kerstin et Thorsten et leurs variantes de hauteur ; jamais MLS).
 */
export function son(key, title, script, extra = {}) {
  return {
    key, kind: 'audio', title, ...extra,
    script: script.map((line) => (Array.isArray(line)
      ? { voice: line[0], text: line[1], ...(line[2] ? { name: line[2] } : {}), ...(line[3] ? { say: line[3] } : {}) }
      : line)),
  };
}

/** Image composée (gabarits de render-images.mjs) : image(clé, titre, texte alternatif en français, { layout, … }). */
export const image = (key, title, alt, layout) => ({ key, kind: 'image', title, alt, image: layout });

/**
 * Support d'une série : support(clé) ; support(clé, { questionId: 'q3' }) rattache le son ou l'image à une question,
 * { questionId, optionId } à un choix. Un son d'exercice d'écoute est transcrit après la réponse (par défaut).
 */
export const support = (media, extra = {}) => ({ media, ...extra });

/** Étiquettes : thema('wohnen') → « thema:wohnen », gram('perfekt-haben-sein'), laut('umlaute'). */
export const thema = (slug) => `thema:${slug}`;
export const gram = (slug) => `gram:${slug}`;
export const laut = (slug) => `laut:${slug}`;

/** Sons travaillés en prononciation (étiquettes laut:<slug>, liste fermée commune aux quatre niveaux). */
export const LAUTE = Object.freeze({
  alphabet: 'alphabet et épellation',
  vokallaenge: 'voyelles longues et courtes',
  umlaute: 'voyelles infléchies ä, ö, ü',
  diphthonge: 'diphtongues ei, ie, eu, äu, au',
  'ich-ach': 'ch de ich et de ach',
  'r-laut': 'le r et le r vocalisé',
  's-laute': 's, ß, z, sch, st, sp',
  'h-anlaut': 'h aspiré et attaque vocalique',
  auslautverhaertung: 'b, d, g en fin de mot',
  'ng-nk': 'ng et nk',
  'pf-ts': 'pf, z (ts), qu',
  zahlen: 'nombres (vierzehn, vierzig…)',
  wortakzent: 'accent de mot (composés, verbes séparables)',
  satzakzent: 'accent de phrase',
  satzmelodie: 'mélodie de la phrase (questions, affirmations)',
  rhythmus: 'rythme et enchaînements',
});

// --- Certification -------------------------------------------------------------------------------------------------------

/**
 * Épreuve d'un modèle : epreuve('lesen', { minutes, strategies, parts: [partie…] }). Le libellé vient de SECTIONS ;
 * maxPoints est la somme des parties (calculée par la construction) ; passPercent reprend celui du modèle sauf mention.
 */
export const epreuve = (section, { minutes, strategies, parts, label, passPercent }) => ({
  section, ...(label ? { label } : {}), minutes, strategies, ...(passPercent ? { passPercent } : {}), parts,
});

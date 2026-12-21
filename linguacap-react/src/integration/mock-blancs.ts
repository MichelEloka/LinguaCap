/*
 * Simulateur des examens blancs (EVO-018, EVO-020, plan vague 4 §3 et §4) — fichier du lot F9, branché par mock-api.ts (lot S0).
 *
 * - Sujets (contenus rédigés pour le simulateur, aucun sujet officiel ; formats imités des descriptions publiques) :
 *   A1 « Sujet 1 » au format de type telc Deutsch A1 (trois épreuves : Hören, Lesen avec l'écrit en dernière partie,
 *   Sprechen en groupe simulé ; réussite à l'écrit et à l'oral) ; B1 « Sujet 1 » au format de type telc Deutsch B1 (Lesen
 *   et Sprachbausteine en 90 minutes, banque de mots, oral en binôme simulé après 20 minutes de préparation, réussite à
 *   l'écrit et à l'oral) ; B1 « Sujet 2 » au format de type Goethe-Zertifikat B1 (examen commun Goethe et ÖSD, seuil par
 *   épreuve, sans préparation de l'oral). Modèles LinguaKarl (source `model`) aux niveaux A1, A2 et B1, titres des modèles
 *   de l'espace exercices. Formats retenus par C2 : telc A1, A2, B1, B2 ; ÖSD A1, A2, B2 ; Goethe B1 (règles `blocks` et
 *   `sections`). La règle `global` reste servie pour un format à venir.
 * - Routes : GET et POST /assessments/mock-exams, GET …/{id}, PUT …/answers, POST …/sections/{section}/start|submit,
 *   dépôts oraux, POST …/abandon|grading|self-assessment ; GET et PUT /assessments/grading-settings/{learnerId} ; copies
 *   `mock` ajoutées à GET /assessments/reviews ; catalogue : genre `mock` (lecture des sujets, contrôles, publication, retrait).
 * - Règles (décision Q8) : chronomètre tenu ici, pause de 10 minutes entre deux épreuves écrites (l'épreuve suivante
 *   commence seule ensuite), Sprechen à la suite ou dans les 24 heures, expiration 48 heures après le début, un seul examen
 *   blanc ouvert, nouvel essai du même sujet 12 heures après la remise, corrigé à la fin seulement.
 * - Données de départ : Léa (B1, suivie par Marie Weber) a passé le sujet telc il y a trois jours (écrit réussi, oral sous
 *   le seuil, corrigé par Marie). Aucune copie n'attend de correction au départ : la file et la cloche du professeur
 *   restent celles des autres recettes ; les recettes des examens blancs remettent elles-mêmes le sujet Goethe.
 * Les heures viennent de l'horloge du navigateur (les recettes l'avancent avec `page.clock`).
 */
import {
  conflict, extensionState, forbidden, IDS, invalid, newId, notFound, now, userById, UUID, type Context, type Json, type Route, type UserRec,
} from './mock-api';
import { familyLabel } from './blancs';
import type { ChoiceReview } from './v4';

type Section = 'lesen' | 'hoeren' | 'schreiben' | 'sprechen';
type Status = 'locked' | 'ready' | 'running' | 'done';
type Mode = 'closed' | 'written' | 'oral';
type Rule = 'sections' | 'global' | 'blocks' | 'bands';
type Source = 'mock' | 'model';

const SECTION_LABELS: Record<Section, string> = {
  lesen: 'Lesen · Compréhension écrite', hoeren: 'Hören · Compréhension orale', schreiben: 'Schreiben · Production écrite',
  sprechen: 'Sprechen · Production orale',
};
const COMPETENCES: Record<Section, string> = { lesen: 'lecture', hoeren: 'ecoute', schreiben: 'expression-ecrite', sprechen: 'expression-orale' };
const STRATEGIES: Record<Section, string> = {
  lesen: 'Lisez d’abord les questions, puis cherchez la réponse dans le texte. Ne restez pas bloqué : revenez plus tard sur une question difficile.',
  hoeren: 'Lisez les questions avant d’écouter. Première écoute : l’idée générale ; seconde écoute : les détails.',
  schreiben: 'Traitez chaque point de la consigne. Gardez cinq minutes pour vous relire : verbe en deuxième position, majuscules des noms.',
  sprechen: 'Utilisez la préparation pour noter des mots-clés, pas des phrases. Pendant l’épreuve, réagissez à ce que dit votre partenaire.',
};
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const BREAK_MS = 10 * MINUTE;
const SPEAKING_WINDOW_MS = 24 * HOUR;
const EXPIRES_MS = 48 * HOUR;
const RETRY_MS = 12 * HOUR;
const ANSWER_GRACE_MS = MINUTE;
const RECORDING_GRACE_MS = 5 * MINUTE;
const MAX_PLAYS = 2;
const DISCLAIMER = 'LinguaKarl n’est affilié à aucun organisme certificateur.';

// ---------------------------------------------------------------------------------------------------------------------
// Formats (descriptions publiques des épreuves, plan §4.2)
// ---------------------------------------------------------------------------------------------------------------------

interface Skill { id: string; label: string; section: Section }
interface Format {
  family: string; id: string; label: string; prepares: string[]; order: Section[]; skills: Skill[];
  scoring: { rule: Rule; passPercent?: number; blocks?: { id: string; label: string; sections: Section[]; passPercent: number }[] };
  oral: { mode: 'group' | 'pair' | 'solo'; preparationMinutes: number };
  mention: string;
}
const ORDER: Section[] = ['lesen', 'hoeren', 'schreiben', 'sprechen'];
const basicSkills = (labels: Record<Section, string>): Skill[] => ORDER.map((section) => ({ id: section, label: labels[section], section }));
const mentionOf = (label: string) => `Sujet original LinguaKarl au ${label.replace(/^Format/, 'format')}. ${DISCLAIMER}`;

/** telc A1 : trois épreuves (Hören, Lesen, Sprechen), l'écrit est une partie de Lesen (`skill: "schreiben"`). */
const TELC_A1: Format = {
  family: 'telc', id: 'telc-a1', label: 'Format de type telc Deutsch A1', prepares: ['telc'], order: ['hoeren', 'lesen', 'sprechen'],
  skills: [
    { id: 'hoeren', label: 'Hören', section: 'hoeren' }, { id: 'lesen', label: 'Lesen', section: 'lesen' },
    { id: 'schreiben', label: 'Schreiben', section: 'lesen' }, { id: 'sprechen', label: 'Sprechen', section: 'sprechen' },
  ],
  scoring: { rule: 'blocks', passPercent: 60, blocks: [
    { id: 'written', label: 'Épreuve écrite', sections: ['hoeren', 'lesen'], passPercent: 60 },
    { id: 'oral', label: 'Épreuve orale', sections: ['sprechen'], passPercent: 60 },
  ] },
  oral: { mode: 'group', preparationMinutes: 0 },
  mention: mentionOf('Format de type telc Deutsch A1'),
};
const TELC_B1: Format = {
  family: 'telc', id: 'telc-b1', label: 'Format de type telc Deutsch B1', prepares: ['telc'], order: ORDER,
  skills: [
    { id: 'lesen', label: 'Leseverstehen', section: 'lesen' }, { id: 'sprachbausteine', label: 'Sprachbausteine', section: 'lesen' },
    { id: 'hoeren', label: 'Hörverstehen', section: 'hoeren' }, { id: 'schreiben', label: 'Schriftlicher Ausdruck', section: 'schreiben' },
    { id: 'sprechen', label: 'Mündlicher Ausdruck', section: 'sprechen' },
  ],
  scoring: { rule: 'blocks', passPercent: 60, blocks: [
    { id: 'written', label: 'Épreuve écrite', sections: ['lesen', 'hoeren', 'schreiben'], passPercent: 60 },
    { id: 'oral', label: 'Épreuve orale', sections: ['sprechen'], passPercent: 60 },
  ] },
  oral: { mode: 'pair', preparationMinutes: 20 },
  mention: mentionOf('Format de type telc Deutsch B1'),
};
const GOETHE_B1: Format = {
  family: 'goethe', id: 'goethe-b1', label: 'Format de type Goethe-Zertifikat B1', prepares: ['goethe', 'osd'], order: ORDER,
  skills: basicSkills({ lesen: 'Lesen', hoeren: 'Hören', schreiben: 'Schreiben', sprechen: 'Sprechen' }),
  // Préparation de l'oral : seulement en telc B1 et B2 (C2) ; examen commun Goethe et ÖSD.
  scoring: { rule: 'sections', passPercent: 60 }, oral: { mode: 'pair', preparationMinutes: 0 },
  mention: mentionOf('Format de type Goethe-Zertifikat B1'),
};
const linguacap = (level: string): Format => ({
  family: 'linguacap', id: `linguacap-${level.toLowerCase()}`, label: 'Modèle LinguaKarl (format de type Goethe-Zertifikat, telc, ÖSD)',
  prepares: ['goethe', 'telc', 'osd'], order: ORDER,
  skills: basicSkills({ lesen: 'Lesen', hoeren: 'Hören', schreiben: 'Schreiben', sprechen: 'Sprechen' }),
  scoring: { rule: 'sections', passPercent: 60 }, oral: { mode: 'solo', preparationMinutes: 0 },
  mention: `Sujet original LinguaKarl (modèle d’entraînement, format de type Goethe-Zertifikat, telc, ÖSD). ${DISCLAIMER}`,
});

// ---------------------------------------------------------------------------------------------------------------------
// Contenus (rédigés pour le simulateur)
// ---------------------------------------------------------------------------------------------------------------------

/** Question fermée : énoncé, choix, indice de la bonne réponse, explication du corrigé. */
type Q = [prompt: string, options: string[], answer: number, why: string];
const RF = ['Richtig', 'Falsch'];
const rf = (prompt: string, right: boolean, why: string): Q => [prompt, RF, right ? 0 : 1, why];
interface PartSource {
  section: Section; skill: string; title: string; instructions: string; mode: Mode;
  questions?: Q[]; words?: string[]; audio?: string; points?: number; partner?: string[];
}
interface SubjectSource { source: Source; number: number; title: string; theme: string; format: Format; minutes: Partial<Record<Section, number>>; parts: PartSource[] }

const RF_TEXT = 'Lesen Sie den Text. Sind die Aussagen richtig oder falsch? [fr] Lisez le texte : les phrases sont-elles vraies ou fausses ?';
const ABC_TEXT = 'Lesen Sie den Text und wählen Sie die richtige Antwort: a, b oder c. [fr] Lisez le texte et choisissez la bonne réponse.';
const HOEREN_RF = 'Sie hören einen Text zweimal. Sind die Aussagen richtig oder falsch? [fr] Vous entendez le texte deux fois : vrai ou faux ?';
const HOEREN_ABC = 'Sie hören ein Gespräch zweimal. Wählen Sie die richtige Antwort: a, b oder c. [fr] Vous entendez la conversation deux fois.';
const PARTNER = 'Votre partenaire est simulé : écoutez sa réplique (deux écoutes), puis répondez dans l’enregistrement.';

const SOURCES: Record<string, SubjectSource[]> = {
  A1: [
    {
      source: 'mock', number: 1, title: 'Sujet 1 · Freizeit und Einkaufen', theme: 'Freizeit und Einkaufen', format: TELC_A1,
      // telc A1 : Hören, puis Lesen (l'écrit en dernière partie), puis Sprechen en groupe simulé.
      minutes: { hoeren: 20, lesen: 45, sprechen: 15 },
      parts: [
        { section: 'hoeren', skill: 'hoeren', mode: 'closed', title: 'Im Supermarkt', audio: 'Im Supermarkt', instructions: HOEREN_ABC,
          questions: [['Was sucht der Mann?', ['Reis', 'Milch', 'Eier'], 2, 'L’homme demande où se trouvent les œufs : « Wo finde ich Eier? »'],
            ['Wo findet er es?', ['An der Kasse', 'Neben dem Brot', 'Im Kühlregal'], 1, 'La vendeuse répond : « gleich neben dem Brot ».']] },
        { section: 'hoeren', skill: 'hoeren', mode: 'closed', title: 'Eine Durchsage am Bahnhof', audio: 'Durchsage am Bahnhof', instructions: HOEREN_RF,
          questions: [rf('Der Zug nach Köln hat Verspätung.', true, 'L’annonce parle de quinze minutes de retard : « 15 Minuten Verspätung ».'),
            rf('Der Zug fährt heute von Gleis 2.', false, 'Le train part exceptionnellement du quai 4 : « heute von Gleis 4 ».')] },
        { section: 'lesen', skill: 'lesen', mode: 'closed', title: 'Eine kurze Nachricht',
          instructions: `${RF_TEXT}\n\nHallo Mia,\nich bin heute krank und kann nicht zum Sport kommen. Gehen wir am Donnerstag zusammen schwimmen? Das Schwimmbad ist bis 21 Uhr offen.\nLiebe Grüße\nTim`,
          questions: [rf('Tim geht heute zum Sport.', false, 'Tim écrit : « ich bin heute krank und kann nicht zum Sport kommen ».'),
            rf('Das Schwimmbad ist bis 21 Uhr offen.', true, 'C’est écrit tel quel : « bis 21 Uhr offen ».'),
            rf('Tim möchte am Donnerstag schwimmen gehen.', true, 'Il propose : « Gehen wir am Donnerstag zusammen schwimmen? »')] },
        { section: 'lesen', skill: 'lesen', mode: 'closed', title: 'Eine Anzeige',
          instructions: `${ABC_TEXT}\n\nFahrradladen Speiche\nReparatur in 24 Stunden\nMontag bis Freitag 9–18 Uhr, Samstag 9–14 Uhr\nGebrauchte Fahrräder ab 80 Euro`,
          questions: [['Wann ist der Laden am Samstag offen?', ['Von 9 bis 14 Uhr', 'Von 9 bis 18 Uhr', 'Er ist geschlossen'], 0, 'L’annonce indique « Samstag 9–14 Uhr ».'],
            ['Was kostet ein gebrauchtes Fahrrad mindestens?', ['24 Euro', '80 Euro', '18 Euro'], 1, '« ab 80 Euro » : à partir de 80 euros.']] },
        { section: 'lesen', skill: 'schreiben', mode: 'written', title: 'Eine Nachricht schreiben',
          instructions: 'Sie möchten am Wochenende mit Ihrem Freund Paul ins Kino gehen. Schreiben Sie Paul eine Nachricht (etwa 30 Wörter).\n- Welcher Film?\n- Wann und wo treffen Sie sich?\n- Wer kauft die Karten?\n[fr] Écrivez à votre ami Paul (environ 30 mots) : quel film, quand et où vous retrouver, qui achète les billets.' },
        { section: 'sprechen', skill: 'sprechen', mode: 'oral', title: 'Sich vorstellen',
          instructions: `Stellen Sie sich der Gruppe vor: Name, Alter, Land, Wohnort, Sprachen, Beruf, Hobby. [fr] Présentez-vous au groupe (simulé). ${PARTNER}`,
          partner: ['Die Prüferin begrüßt die Gruppe'] },
        { section: 'sprechen', skill: 'sprechen', mode: 'oral', title: 'Fragen stellen und antworten',
          instructions: `Thema: Freizeit. Stellen Sie eine Frage zu den Karten „Sport“ und „Wochenende“ und antworten Sie auf die Frage Ihrer Partnerin. [fr] Posez une question sur les deux cartes, puis répondez à la question de votre partenaire. ${PARTNER}`,
          partner: ['Ihre Partnerin fragt: Was machst du am Wochenende?'] },
      ],
    },
  ],
  B1: [
    {
      source: 'mock', number: 1, title: 'Sujet 1 · Wohnen und Nachbarschaft', theme: 'Wohnen und Nachbarschaft', format: TELC_B1,
      minutes: { lesen: 90, hoeren: 30, schreiben: 30, sprechen: 35 },
      parts: [
        { section: 'lesen', skill: 'lesen', mode: 'closed', title: 'Ein Zeitungsartikel',
          instructions: `${ABC_TEXT}\n\nGärtnern mit den Nachbarn\nIn vielen Städten entstehen Gemeinschaftsgärten. Nachbarn bauen dort gemeinsam Gemüse an, tauschen Tipps aus und lernen sich kennen. In Leipzig gibt es inzwischen über dreißig solcher Gärten. Wer mitmachen möchte, braucht keine Erfahrung: Die Gruppen treffen sich meistens am Samstagvormittag und teilen die Arbeit auf. Die Stadt stellt die Flächen kostenlos zur Verfügung, das Wasser bezahlen die Gruppen selbst.`,
          questions: [['Was machen die Nachbarn in den Gärten?', ['Sie verkaufen Gemüse auf dem Markt.', 'Sie bauen zusammen Gemüse an.', 'Sie bezahlen einen Gärtner.'], 1, '« Nachbarn bauen dort gemeinsam Gemüse an » : ils cultivent ensemble.'],
            ['Wer kann mitmachen?', ['Nur Leute mit Gartenerfahrung.', 'Alle, auch ohne Erfahrung.', 'Nur Mitglieder eines Vereins.'], 1, '« Wer mitmachen möchte, braucht keine Erfahrung ».'],
            ['Was bezahlen die Gruppen selbst?', ['Die Fläche.', 'Das Wasser.', 'Nichts.'], 1, 'La ville prête le terrain ; « das Wasser bezahlen die Gruppen selbst ».']] },
        { section: 'lesen', skill: 'lesen', mode: 'closed', title: 'Die Hausordnung',
          instructions: `${RF_TEXT}\n\nHausordnung (Auszug)\nRuhezeiten: werktags von 22 bis 6 Uhr, sonntags ganztägig.\nFahrräder bitte nur im Fahrradkeller abstellen, nicht im Treppenhaus.\nDer Müll wird dienstags und freitags abgeholt. Sperrmüll bitte bei der Hausverwaltung anmelden.\nDie Waschküche steht allen Mietern von 7 bis 20 Uhr zur Verfügung.`,
          questions: [rf('Am Sonntag soll man den ganzen Tag leise sein.', true, '« sonntags ganztägig » : le dimanche entier est en période de calme.'),
            rf('Man darf Fahrräder im Treppenhaus abstellen.', false, 'Les vélos vont « nur im Fahrradkeller, nicht im Treppenhaus ».'),
            rf('Für Sperrmüll muss man sich bei der Hausverwaltung melden.', true, '« Sperrmüll bitte bei der Hausverwaltung anmelden ».')] },
        { section: 'lesen', skill: 'sprachbausteine', mode: 'closed', title: 'Sprachbausteine · Ein Brief', points: 3,
          instructions: 'Lesen Sie den Brief und wählen Sie für jede Lücke das passende Wort: a, b oder c. [fr] Choisissez pour chaque trou le mot qui convient.\n\nLiebe Frau Schneider,\nvielen Dank (1) … Ihre Einladung zum Hoffest. Ich komme sehr gern, (2) … ich erst um 17 Uhr Feierabend habe. Soll ich einen Kuchen (3) …? Mein Nachbar, (4) … im dritten Stock wohnt, möchte auch kommen.\nViele Grüße\nJana Wolf',
          questions: [['(1) vielen Dank … Ihre Einladung', ['für', 'an', 'über'], 0, 'On remercie « für » quelque chose : Dank für + accusatif.'],
            ['(2) Ich komme sehr gern, … ich erst um 17 Uhr Feierabend habe.', ['obwohl', 'weil', 'denn'], 0, '« obwohl » (bien que) : elle vient malgré une fin de journée tardive ; le verbe conjugué va à la fin.'],
            ['(3) Soll ich einen Kuchen …?', ['mitbringen', 'mitgebracht', 'mitbringe'], 0, 'Après le verbe de modalité « soll », l’infinitif se place à la fin.'],
            ['(4) Mein Nachbar, … im dritten Stock wohnt, …', ['der', 'den', 'dem'], 0, 'Pronom relatif sujet au masculin : « der ».']] },
        { section: 'lesen', skill: 'sprachbausteine', mode: 'closed', title: 'Sprachbausteine · Eine Beschwerde', points: 3,
          words: ['nicht', 'deshalb', 'Da', 'schnell', 'meistens', 'bereits', 'obwohl', 'nie', 'wegen', 'sondern', 'als', 'dass', 'ob', 'um', 'zu'],
          instructions: 'Lesen Sie die E-Mail und wählen Sie für jede Lücke ein Wort aus der Liste. Jedes Wort passt nur einmal; zehn Wörter bleiben übrig. [fr] Choisissez pour chaque trou un mot de la liste (15 mots) : chaque mot sert une seule fois, dix mots restent inutilisés.\n\nSehr geehrte Damen und Herren,\nseit zwei Wochen funktioniert die Heizung in meiner Wohnung (5) … . Ich habe (6) … schon zweimal beim Hausmeister angerufen, aber niemand ist gekommen. (7) … es nachts sehr kalt ist, bitte ich Sie, das Problem (8) … zu lösen. Ich bin (9) … ab 16 Uhr zu Hause.\nMit freundlichen Grüßen\nKarim Haddad',
          questions: [['(5) Seit zwei Wochen funktioniert die Heizung … .', [], 0, '« nicht » : la phrase dit que le chauffage ne fonctionne pas.'],
            ['(6) Ich habe … schon zweimal beim Hausmeister angerufen.', [], 1, '« deshalb » (c’est pourquoi) relie la panne et les appels ; il entraîne l’inversion déjà présente.'],
            ['(7) … es nachts sehr kalt ist, bitte ich Sie …', [], 2, '« Da » introduit la cause en tête de phrase, verbe à la fin de la subordonnée.'],
            ['(8) … das Problem … zu lösen.', [], 3, '« schnell » : il demande une réparation rapide.'],
            ['(9) Ich bin … ab 16 Uhr zu Hause.', [], 4, '« meistens » (la plupart du temps) indique quand on peut le trouver.']] },
        { section: 'hoeren', skill: 'hoeren', mode: 'closed', title: 'Eine Nachricht auf der Mailbox', audio: 'Nachricht von Herrn Brandt', instructions: HOEREN_RF,
          questions: [rf('Herr Brandt verschiebt den Termin auf Mittwoch.', true, 'Il dit : « Können wir den Termin auf Mittwoch verschieben? »'),
            rf('Die Reparatur kostet 120 Euro.', false, 'Le prix annoncé est de 90 euros, pièces comprises.')] },
        { section: 'hoeren', skill: 'hoeren', mode: 'closed', title: 'Ein Gespräch im Treppenhaus', audio: 'Gespräch im Treppenhaus', instructions: HOEREN_ABC,
          questions: [['Warum klingelt die Nachbarin?', ['Sie braucht ein Werkzeug.', 'Sie hat ein Paket für Herrn Ott.', 'Die Musik ist zu laut.'], 1, 'Elle a reçu un colis pour lui : « Ich habe ein Paket für Sie angenommen ».'],
            ['Was schlägt Herr Ott vor?', ['Einen Kaffee zu trinken.', 'Am Abend zu grillen.', 'Das Paket zurückzuschicken.'], 0, 'Il l’invite : « Trinken Sie doch einen Kaffee mit mir! »']] },
        { section: 'schreiben', skill: 'schreiben', mode: 'written', title: 'Einen Brief schreiben',
          instructions: 'Sie haben eine neue Wohnung und möchten Ihre Freundin Clara zur Einweihungsparty einladen. Schreiben Sie einen Brief (etwa 80 Wörter).\n- Beschreiben Sie Ihre neue Wohnung.\n- Wann ist die Party?\n- Bitten Sie Clara um Hilfe bei den Vorbereitungen.\n- Erklären Sie den Weg zu Ihrer Wohnung.\n[fr] Invitez votre amie Clara à fêter votre nouveau logement (environ 80 mots) : le logement, la date, une aide pour préparer, le chemin.' },
        { section: 'sprechen', skill: 'sprechen', mode: 'oral', title: 'Kontaktaufnahme',
          instructions: `Lernen Sie Ihren Partner kennen: Wohnort, Arbeit oder Ausbildung, Familie, Hobbys, Sprachen. Stellen Sie Fragen und erzählen Sie von sich. [fr] Faites connaissance avec votre partenaire. ${PARTNER}`,
          partner: ['Ihr Partner: Hallo, ich heiße Malte. Und du?'] },
        { section: 'sprechen', skill: 'sprechen', mode: 'oral', title: 'Gespräch über ein Thema',
          instructions: `Thema: Wohnen in der Stadt oder auf dem Land? Berichten Sie, was in Ihrem Text steht, und sagen Sie Ihre Meinung. [fr] Résumez votre texte et donnez votre avis ; votre partenaire a lu un autre texte. ${PARTNER}`,
          partner: ['Ihr Partner berichtet über seinen Text'] },
        { section: 'sprechen', skill: 'sprechen', mode: 'oral', title: 'Gemeinsam etwas planen',
          instructions: `Planen Sie zusammen ein Nachbarschaftsfest: Datum, Ort, Essen und Getränke, Musik, wer hilft. [fr] Organisez ensemble une fête des voisins. ${PARTNER}`,
          partner: ['Ihr Partner: Wann sollen wir das Fest machen?', 'Ihr Partner: Und wer kümmert sich um die Musik?'] },
      ],
    },
    {
      source: 'mock', number: 2, title: 'Sujet 2 · Arbeit und Freizeit', theme: 'Arbeit und Freizeit', format: GOETHE_B1,
      minutes: { lesen: 65, hoeren: 40, schreiben: 60, sprechen: 30 },
      parts: [
        { section: 'lesen', skill: 'lesen', mode: 'closed', title: 'Ein Blogeintrag',
          instructions: `${RF_TEXT}\n\nMein erster Monat als Fahrradkurier\nSeit einem Monat arbeite ich als Fahrradkurier in Hamburg. Ich fahre jeden Tag ungefähr sechzig Kilometer, auch bei Regen. Am Anfang war ich abends sehr müde, inzwischen geht es besser. Am meisten gefällt mir, dass ich draußen bin und keinen Chef neben mir habe. Weniger schön: Im Winter wird es früh dunkel, und die Autofahrer sind oft ungeduldig.`,
          questions: [rf('Der Autor fährt nur bei gutem Wetter.', false, 'Il roule « auch bei Regen », même sous la pluie.'),
            rf('Er ist abends nicht mehr so müde wie am Anfang.', true, '« Am Anfang war ich abends sehr müde, inzwischen geht es besser ».'),
            rf('Er arbeitet gern draußen.', true, '« Am meisten gefällt mir, dass ich draußen bin ».')] },
        { section: 'lesen', skill: 'lesen', mode: 'closed', title: 'Ein Artikel über die Vier-Tage-Woche',
          instructions: `${ABC_TEXT}\n\nEine Bäckerei in Kassel testet seit einem Jahr die Vier-Tage-Woche. Die Angestellten arbeiten pro Tag eine Stunde länger, haben dafür aber jede Woche drei freie Tage. Die Chefin ist zufrieden: Es gibt weniger Krankmeldungen, und neue Mitarbeiter zu finden ist leichter geworden. Nur die Planung am Wochenende bleibt schwierig.`,
          questions: [['Wie lange dauert der Test schon?', ['Ein Jahr.', 'Vier Wochen.', 'Drei Monate.'], 0, '« seit einem Jahr ».'],
            ['Was ist für die Chefin noch schwierig?', ['Neue Mitarbeiter finden.', 'Die Planung am Wochenende.', 'Die Krankmeldungen.'], 1, '« Nur die Planung am Wochenende bleibt schwierig ».']] },
        { section: 'hoeren', skill: 'hoeren', mode: 'closed', title: 'Werbung im Radio', audio: 'Radiowerbung', instructions: HOEREN_RF,
          questions: [rf('Der Kochkurs findet am Freitagabend statt.', true, 'La publicité annonce le cours « am Freitagabend ».'),
            rf('Der Kurs ist für Kinder.', false, 'Le cours s’adresse aux adultes débutants.')] },
        { section: 'hoeren', skill: 'hoeren', mode: 'closed', title: 'Ein Interview mit einer Köchin', audio: 'Interview mit einer Köchin', instructions: HOEREN_ABC,
          questions: [['Warum ist Frau Aydin Köchin geworden?', ['Ihre Eltern hatten ein Restaurant.', 'Sie hat in einer Fernsehsendung gekocht.', 'Sie wollte viel reisen.'], 0, 'Elle a grandi dans le restaurant de ses parents.'],
            ['Was ist für sie am wichtigsten?', ['Frische Zutaten.', 'Schnelle Gerichte.', 'Teure Weine.'], 0, 'Elle insiste sur les produits frais : « frische Zutaten ».']] },
        { section: 'schreiben', skill: 'schreiben', mode: 'written', title: 'Eine E-Mail an einen Freund',
          instructions: 'Sie haben eine neue Arbeitsstelle. Schreiben Sie Ihrem Freund Jonas eine E-Mail (etwa 80 Wörter).\n- Beschreiben Sie Ihre neue Arbeit.\n- Was gefällt Ihnen, was nicht?\n- Machen Sie einen Vorschlag für ein Treffen.\n[fr] Racontez votre nouveau travail à votre ami Jonas et proposez une rencontre (environ 80 mots).' },
        { section: 'schreiben', skill: 'schreiben', mode: 'written', title: 'Eine Meinung im Forum',
          instructions: 'In einem Forum diskutieren Leute über das Thema „Arbeiten im Homeoffice“. Schreiben Sie Ihre Meinung (etwa 80 Wörter). [fr] Donnez votre avis sur le télétravail dans un forum (environ 80 mots).' },
        { section: 'sprechen', skill: 'sprechen', mode: 'oral', title: 'Gemeinsam etwas planen',
          instructions: `Eine Kollegin geht in Rente. Planen Sie zusammen ein Abschiedsgeschenk: Was schenken Sie? Wer kauft es? Wie viel kostet es? [fr] Préparez ensemble un cadeau de départ pour une collègue. ${PARTNER}`,
          partner: ['Ihre Partnerin: Was können wir Frau Berger schenken?'] },
        { section: 'sprechen', skill: 'sprechen', mode: 'oral', title: 'Ein Thema präsentieren',
          instructions: 'Präsentieren Sie das Thema „Homeoffice: Vor- und Nachteile“: Ihre Erfahrung, die Situation in Ihrem Land, Vor- und Nachteile, Ihre Meinung. [fr] Présentez le thème en cinq étapes, puis répondez à la question de votre partenaire.',
          partner: ['Ihre Partnerin fragt nach Ihrer Präsentation'] },
      ],
    },
  ],
};

/** Modèles LinguaKarl (source `model`) : titres des modèles de l'espace exercices, un passage d'une traite. */
const MODEL_TITLES: Record<string, [string, string]> = {
  A1: ['Modèle 1 · Premiers pas', 'Modèle 2 · En ville'],
  A2: ['Modèle 1 · Vie quotidienne', 'Modèle 2 · Travail et loisirs'],
  B1: ['Modell 1 · Alltag und Freizeit', 'Modell 2 · Arbeit und Gesellschaft'],
};
const MODEL_MINUTES: Record<string, Record<Section, number>> = {
  A1: { lesen: 25, hoeren: 20, schreiben: 20, sprechen: 15 }, A2: { lesen: 30, hoeren: 30, schreiben: 30, sprechen: 15 },
  B1: { lesen: 65, hoeren: 40, schreiben: 60, sprechen: 15 },
};
const MODEL_PARTS: Record<string, PartSource[]> = {
  A1: [
    { section: 'lesen', skill: 'lesen', mode: 'closed', title: 'Ein Schild', instructions: `${RF_TEXT}\n\nPraxis Dr. Klein\nSprechstunde: Montag bis Freitag 8–12 Uhr\nMittwochnachmittag 15–18 Uhr\nBitte bringen Sie Ihre Versichertenkarte mit.`,
      questions: [rf('Die Praxis ist am Mittwochnachmittag offen.', true, '« Mittwochnachmittag 15–18 Uhr ».'), rf('Man braucht keine Karte.', false, '« Bitte bringen Sie Ihre Versichertenkarte mit ».')] },
    { section: 'hoeren', skill: 'hoeren', mode: 'closed', title: 'Am Telefon', audio: 'Ein Anruf', instructions: HOEREN_ABC,
      questions: [['Wann kommt Anna?', ['Um sieben Uhr', 'Um acht Uhr', 'Um neun Uhr'], 1, 'Anna dit : « Ich komme um acht ».']] },
    { section: 'schreiben', skill: 'schreiben', mode: 'written', title: 'Ein Formular und eine Nachricht', instructions: 'Schreiben Sie Ihrer Kollegin eine kurze Nachricht: Sie sind morgen nicht im Büro. Warum? Wann kommen Sie wieder? (etwa 30 Wörter) [fr] Prévenez votre collègue de votre absence (environ 30 mots).' },
    { section: 'sprechen', skill: 'sprechen', mode: 'oral', title: 'Über sich sprechen', instructions: 'Erzählen Sie: Wo wohnen Sie? Was machen Sie gern? [fr] Parlez de vous : lieu de vie, loisirs.' },
  ],
  A2: [
    { section: 'lesen', skill: 'lesen', mode: 'closed', title: 'Eine E-Mail', instructions: `${ABC_TEXT}\n\nLiebe Sara, nächste Woche ziehe ich um. Kannst du mir am Samstag helfen? Ich bestelle Pizza für alle. Gruß, Lukas`,
      questions: [['Was macht Lukas nächste Woche?', ['Er zieht um.', 'Er macht Urlaub.', 'Er hat Geburtstag.'], 0, '« nächste Woche ziehe ich um ».']] },
    { section: 'hoeren', skill: 'hoeren', mode: 'closed', title: 'Eine Ansage', audio: 'Ansage im Kaufhaus', instructions: HOEREN_RF,
      questions: [rf('Das Kaufhaus schließt heute früher.', true, 'L’annonce : « Heute schließen wir schon um 18 Uhr ».')] },
    { section: 'schreiben', skill: 'schreiben', mode: 'written', title: 'Eine Einladung beantworten', instructions: 'Ihr Nachbar lädt Sie zum Grillen ein. Antworten Sie: Sie kommen gern, bringen etwas mit und fragen nach der Uhrzeit. (etwa 40 Wörter) [fr] Répondez à l’invitation (environ 40 mots).' },
    { section: 'sprechen', skill: 'sprechen', mode: 'oral', title: 'Etwas aushandeln', instructions: 'Sie möchten mit einem Freund ins Museum gehen. Finden Sie einen Termin. [fr] Trouvez un moment commun pour aller au musée.' },
  ],
  B1: [
    { section: 'lesen', skill: 'lesen', mode: 'closed', title: 'Ein Leserbrief', instructions: `${ABC_TEXT}\n\nIch finde es gut, dass unsere Stadt mehr Radwege baut. Allerdings sollte man auch an die Fußgänger denken: Auf vielen Gehwegen ist jetzt kaum noch Platz.`,
      questions: [['Was kritisiert der Leser?', ['Die neuen Radwege.', 'Den Platz für Fußgänger.', 'Die Busse.'], 1, 'Il approuve les pistes cyclables mais regrette le manque de place pour les piétons.']] },
    { section: 'hoeren', skill: 'hoeren', mode: 'closed', title: 'Eine Radiosendung', audio: 'Radiosendung über Ehrenamt', instructions: HOEREN_RF,
      questions: [rf('Viele Jugendliche engagieren sich ehrenamtlich.', true, 'L’émission cite une hausse du bénévolat chez les jeunes.')] },
    { section: 'schreiben', skill: 'schreiben', mode: 'written', title: 'Eine Meinung äußern', instructions: 'Sollen Geschäfte auch am Sonntag öffnen? Schreiben Sie Ihre Meinung (etwa 80 Wörter). [fr] Donnez votre avis sur l’ouverture des magasins le dimanche (environ 80 mots).' },
    { section: 'sprechen', skill: 'sprechen', mode: 'oral', title: 'Ein Thema präsentieren', instructions: 'Präsentieren Sie das Thema „Ehrenamt“: Erfahrung, Situation in Ihrem Land, Vor- und Nachteile, Meinung. [fr] Présentez le bénévolat en cinq étapes.' },
  ],
};

// ---------------------------------------------------------------------------------------------------------------------
// Sujets construits
// ---------------------------------------------------------------------------------------------------------------------

interface BankQuestion { id: string; prompt: string; options: { id: string; label: string }[]; answer: string; explanation: string }
interface Placement { assetId: string; assetVersion: number; usage: 'audio' | 'illustration'; alt: string | null; caption: string | null; decorative: boolean; questionId: string | null; optionId: string | null }
interface BankPart {
  id: string; section: Section; teil: number; skill: string; competence: string; mode: Mode; title: string; instructions: string;
  maxPoints: number; points: number; questions: BankQuestion[]; criteria: { id: string; label: string; maxPoints: number }[];
  placements: Placement[]; sharedOptions?: { id: string; label: string }[]; maxPlays?: number;
}
interface SectionDef { section: Section; label: string; minutes: number; maxPoints: number; passPercent: number; strategies: string; preparationMinutes: number }
interface Subject {
  key: string; source: Source; number: number; level: string; versionId: string; title: string; description: string; format: Format;
  sections: SectionDef[]; parts: BankPart[]; totalMinutes: number; writtenMinutes: number;
}

const WRITING = [{ id: 'aufgabe', label: 'Erfüllung der Aufgabe', maxPoints: 8 }, { id: 'wortschatz', label: 'Wortschatz', maxPoints: 6 },
  { id: 'grammatik', label: 'Grammatik und Rechtschreibung', maxPoints: 6 }];
const SPEAKING = [{ id: 'aufgabe', label: 'Erfüllung der Aufgabe', maxPoints: 4 }, { id: 'aussprache', label: 'Aussprache', maxPoints: 3 },
  { id: 'sprache', label: 'Wortschatz und Grammatik', maxPoints: 3 }];
const LETTERS = 'abcdefghij';
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const percentOf = (points: number, max: number) => (max ? Math.round((points / max) * 100) : 0);
const BANK_IDS: Record<string, string> = { A1: 'f0000000-0000-4000-8000-0000000000a1', B1: 'f0000000-0000-4000-8000-0000000000b1' };
const MODEL_IDS: Record<string, string> = {
  A1: 'f1000000-0000-4000-8000-0000000000a1', A2: 'f1000000-0000-4000-8000-0000000000a2', B1: 'f1000000-0000-4000-8000-0000000000b1',
};

function buildSubject(level: string, source: SubjectSource): Subject {
  const key = `${level.toLowerCase()}-${source.source === 'mock' ? 'm' : 'c'}${source.number}`;
  const teils: Partial<Record<Section, number>> = {};
  const parts = source.parts.map((part): BankPart => {
    const teil = (teils[part.section] = (teils[part.section] ?? 0) + 1);
    const id = `${key}-${part.section}-${teil}`;
    const words = part.words?.map((label, position) => ({ id: `w${position + 1}`, label }));
    const questions = (part.questions ?? []).map(([prompt, options, answer, why], index) => (words
      ? { id: `q${index + 1}`, prompt, options: words, answer: words[answer].id, explanation: why }
      : { id: `q${index + 1}`, prompt, options: options.map((label, position) => ({ id: LETTERS[position], label })), answer: LETTERS[answer], explanation: why }));
    const points = part.points ?? 5;
    const criteria = part.mode === 'written' ? WRITING : part.mode === 'oral' ? SPEAKING : [];
    const placements: Placement[] = [
      ...(part.audio ? [{ assetId: `${id}-audio`, assetVersion: 1, usage: 'audio' as const, alt: null, caption: part.audio, decorative: false, questionId: null, optionId: null }] : []),
      ...(part.partner ?? []).map((caption, index) => ({ assetId: `${id}-partner-${index + 1}`, assetVersion: 1, usage: 'audio' as const, alt: null, caption, decorative: false, questionId: null, optionId: null })),
    ];
    return {
      id, section: part.section, teil, skill: part.skill, competence: COMPETENCES[(part.skill in COMPETENCES ? part.skill : part.section) as Section], mode: part.mode, title: part.title,
      instructions: part.instructions, points, questions, criteria, placements,
      maxPoints: part.mode === 'closed' ? questions.length * points : sum(criteria.map((criterion) => criterion.maxPoints)),
      ...(words ? { sharedOptions: words } : {}),
      ...(placements.some((placement) => placement.usage === 'audio') ? { maxPlays: MAX_PLAYS } : {}),
    };
  });
  const format = source.format;
  const pass = format.scoring.passPercent ?? 60;
  const sections = format.order.map((section): SectionDef => {
    const skills = format.skills.filter((skill) => skill.section === section);
    return {
      section, minutes: source.minutes[section] ?? 0, preparationMinutes: section === 'sprechen' ? format.oral.preparationMinutes : 0,
      label: skills.length > 1 ? `${skills.map((skill) => skill.label).join(' et ')}` : SECTION_LABELS[section],
      maxPoints: sum(parts.filter((part) => part.section === section).map((part) => part.maxPoints)), passPercent: pass, strategies: STRATEGIES[section],
    };
  });
  const totalMinutes = sum(sections.map((section) => section.minutes));
  return {
    key, source: source.source, number: source.number, level, versionId: source.source === 'mock' ? BANK_IDS[level] : MODEL_IDS[level],
    title: source.title, format, sections, parts, totalMinutes,
    writtenMinutes: sum(sections.filter((section) => section.section !== 'sprechen').map((section) => section.minutes)),
    description: source.source === 'mock'
      ? `Thème : ${source.theme}. ${format.mention}`
      : `Modèle de l’espace exercices passé d’une traite, en conditions d’examen. ${format.mention}`,
  };
}

const SUBJECTS: Subject[] = [
  ...Object.entries(SOURCES).flatMap(([level, sources]) => sources.map((source) => buildSubject(level, source))),
  ...Object.entries(MODEL_TITLES).flatMap(([level, titles]) => titles.map((title, index) => buildSubject(level, {
    source: 'model', number: index + 1, title, theme: '', format: linguacap(level), minutes: MODEL_MINUTES[level], parts: MODEL_PARTS[level],
  }))),
];
const subjectByKey = (key: string) => SUBJECTS.find((subject) => subject.key === key);

// ---------------------------------------------------------------------------------------------------------------------
// État
// ---------------------------------------------------------------------------------------------------------------------

interface SectionRec {
  section: Section; minutes: number; preparationMinutes: number; status: Status; startBy: string | null; startedAt: string | null;
  deadline: string | null; submittedAt: string | null; extraMinutes: number;
}
interface GradingRec { parts: Record<string, { points: Record<string, number>; comment: string }>; feedback: string | null; graderRole: 'teacher' | 'reviewer' | 'admin' | 'self' }
interface AttemptRec {
  id: string; learnerId: string; levelCode: string; subjectKey: string; status: 'in_progress' | 'submitted' | 'graded' | 'abandoned';
  sections: SectionRec[]; answers: Record<string, Record<string, string>>; texts: Record<string, string>;
  recordings: { partId: string; productionId: string; mimeType: string }[]; reservations: { id: string; partId: string; mimeType: string }[];
  startedAt: string; expiresAt: string; submittedAt: string | null; gradedAt: string | null; retryAfter: string | null;
  grader: 'teacher' | 'reviewer' | null; grading: GradingRec | null; selfAssessed: boolean;
}
interface SettingRec { selfAssess: boolean; setByRole: 'teacher' | 'reviewer' | 'admin'; setBy: string; setAt: string }
interface BankRec { versionId: string; number: number; status: 'draft' | 'published' | 'retired'; publishedAt: string | null; retiredAt: string | null; updatedAt: string }
interface BlancsState { attempts: AttemptRec[]; settings: Record<string, SettingRec>; banks: Record<string, BankRec> }

const iso = (value: number) => new Date(value).toISOString();
const ms = (value: string) => new Date(value).getTime();

function blancs(): BlancsState {
  return extensionState<BlancsState>('mock-blancs', () => {
    const created = iso(Date.now() - 30 * DAY);
    const data: BlancsState = {
      attempts: [], settings: {},
      banks: Object.fromEntries(Object.entries(BANK_IDS).map(([level, versionId]) => [level, { versionId, number: 1, status: 'published', publishedAt: created, retiredAt: null, updatedAt: created }])),
    };
    seedLea(data);
    return data;
  });
}

/** Tentative entièrement passée (données de départ) : réponses données, sauf `wrong` (partie:question) répondues de travers. */
function seededAttempt(learnerId: string, subject: Subject, submittedAt: number, wrong: string[], texts: Record<string, string>): AttemptRec {
  const start = submittedAt - subject.totalMinutes * MINUTE - 25 * MINUTE;
  let cursor = start;
  const sections = subject.sections.map((def): SectionRec => {
    const startedAt = cursor;
    cursor += def.minutes * MINUTE - 4 * MINUTE;
    const done = cursor;
    cursor += 6 * MINUTE;
    return { section: def.section, minutes: def.minutes, preparationMinutes: def.preparationMinutes, status: 'done', startBy: null,
      startedAt: iso(startedAt), deadline: iso(startedAt + def.minutes * MINUTE), submittedAt: iso(done), extraMinutes: 0 };
  });
  const answers: AttemptRec['answers'] = {};
  for (const part of subject.parts.filter((item) => item.mode === 'closed')) {
    answers[part.id] = Object.fromEntries(part.questions.map((question) => {
      const off = wrong.includes(`${part.section}-${part.teil}:${question.id}`);
      const other = question.options.find((option) => option.id !== question.answer)?.id ?? question.answer;
      return [question.id, off ? other : question.answer];
    }));
  }
  return {
    id: newId(), learnerId, levelCode: subject.level, subjectKey: subject.key, status: 'submitted', sections, answers,
    texts: Object.fromEntries(subject.parts.filter((part) => part.mode === 'written').map((part, index) => [part.id, Object.values(texts)[index] ?? ''])),
    recordings: subject.parts.filter((part) => part.mode === 'oral').map((part) => ({ partId: part.id, productionId: newId(), mimeType: 'audio/webm' })),
    reservations: [], startedAt: iso(start), expiresAt: iso(start + EXPIRES_MS), submittedAt: iso(submittedAt), gradedAt: null,
    retryAfter: iso(submittedAt + RETRY_MS), grader: 'teacher', grading: null, selfAssessed: false,
  };
}

/** Léa : sujet telc B1 corrigé il y a trois jours (écrit 68 %, oral 57 %). */
function seedLea(data: BlancsState) {
  const telc = subjectByKey('b1-m1');
  if (!telc) return;
  const graded = seededAttempt(IDS.suivi, telc, Date.now() - 3 * DAY, ['lesen-1:q3', 'lesen-2:q2', 'lesen-3:q2', 'lesen-4:q4', 'lesen-4:q5', 'hoeren-2:q1'], {
    letter: 'Liebe Clara,\nich habe endlich eine neue Wohnung! Sie hat drei Zimmer, einen kleinen Balkon und ist sehr hell. Am Samstag, den 14., mache ich eine Party und ich möchte dich einladen. Kannst du schon um vier Uhr kommen und mir beim Kochen helfen? Das wäre super. Du nimmst die Straßenbahn Linie 3 bis zur Haltestelle Lindenplatz, dann gehst du links. Das Haus ist gelb, ich wohne im zweiten Stock.\nBis bald\nLéa',
  });
  const oral = telc.parts.filter((part) => part.mode === 'oral');
  const marks = [[3, 2, 1], [2, 2, 1], [3, 2, 1]];
  graded.status = 'graded';
  graded.gradedAt = iso(Date.now() - 2 * DAY);
  graded.grading = {
    parts: {
      [telc.parts.find((part) => part.mode === 'written')?.id ?? '']: { points: { aufgabe: 6, wortschatz: 4, grammatik: 3 }, comment: 'Les quatre points sont traités. Attention à la place du verbe après « dann ».' },
      ...Object.fromEntries(oral.map((part, index) => [part.id, { points: { aufgabe: marks[index][0], aussprache: marks[index][1], sprache: marks[index][2] }, comment: index === 1 ? 'Donnez davantage votre avis, avec « meiner Meinung nach ».' : '' }])),
    },
    feedback: 'Très bon écrit. À l’oral, réagissez davantage à votre partenaire : questions, accord, désaccord.', graderRole: 'teacher',
  };
  data.attempts.push(graded);
}

// ---------------------------------------------------------------------------------------------------------------------
// Règles
// ---------------------------------------------------------------------------------------------------------------------

const subjectOf = (attempt: AttemptRec) => {
  const subject = subjectByKey(attempt.subjectKey);
  if (!subject) throw notFound('Sujet introuvable.');
  return subject;
};
const hasProduction = (attempt: AttemptRec, part: BankPart) => (part.mode === 'written' ? Boolean(attempt.texts[part.id]?.trim())
  : part.mode === 'oral' ? attempt.recordings.some((item) => item.partId === part.id) : false);
const sectionOf = (attempt: AttemptRec, name: string) => {
  const found = attempt.sections.find((item) => item.section === name);
  if (!found) throw notFound('Épreuve inconnue.');
  return found;
};

/** Correcteur des productions à la remise : le référent, sinon le correcteur désigné ; personne si le réglage est actif. */
function graderOf(learnerId: string): AttemptRec['grader'] {
  if (blancs().settings[learnerId]?.selfAssess) return null;
  const learner = userById(learnerId);
  return learner?.teacherId ? 'teacher' : learner?.reviewerId ? 'reviewer' : null;
}

function finish(attempt: AttemptRec, at: string) {
  if (attempt.status !== 'in_progress') return;
  attempt.submittedAt = at;
  attempt.retryAfter = iso(ms(at) + RETRY_MS);
  attempt.grader = graderOf(attempt.learnerId);
  const productions = subjectOf(attempt).parts.some((part) => part.mode !== 'closed' && hasProduction(attempt, part));
  if (productions) attempt.status = 'submitted';
  else { attempt.status = 'graded'; attempt.gradedAt = at; }
}

/**
 * Fait avancer les épreuves jusqu'à maintenant : une épreuve échue se ferme après le délai de grâce ; une épreuve écrite
 * prête se lance seule à la fin de la pause ; Sprechen non commencée dans les 24 heures se ferme ; à l'expiration, tout se
 * ferme. Toutes les épreuves fermées : la tentative est remise.
 */
function settle(attempt: AttemptRec) {
  if (attempt.status !== 'in_progress') return;
  const current = Date.now();
  if (current > ms(attempt.expiresAt)) {
    for (const section of attempt.sections) {
      if (section.status === 'running') Object.assign(section, { status: 'done', startBy: null, submittedAt: section.deadline && ms(section.deadline) < ms(attempt.expiresAt) ? section.deadline : attempt.expiresAt });
      else if (section.status !== 'done') Object.assign(section, { status: 'done', startBy: null });
    }
    finish(attempt, attempt.expiresAt);
    return;
  }
  let progress = true;
  while (progress) {
    progress = false;
    for (const section of attempt.sections) {
      if (section.status === 'running' && section.deadline) {
        const grace = section.section === 'sprechen' ? RECORDING_GRACE_MS : ANSWER_GRACE_MS;
        if (current > ms(section.deadline) + grace) {
          Object.assign(section, { status: 'done', submittedAt: section.deadline, startBy: null });
          progress = true;
        }
      } else if (section.status === 'ready' && section.startBy && current > ms(section.startBy)) {
        const startBy = section.startBy;
        if (section.section === 'sprechen') Object.assign(section, { status: 'done', startBy: null });
        else Object.assign(section, { status: 'running', startedAt: startBy, deadline: iso(ms(startBy) + section.minutes * MINUTE), startBy: null });
        progress = true;
      }
    }
    if (!progress && !attempt.sections.some((section) => section.status === 'ready' || section.status === 'running')) {
      const closedAt = Math.max(0, ...attempt.sections.filter((section) => section.status === 'done').map((section) => (section.submittedAt ? ms(section.submittedAt) : 0)));
      const locked = attempt.sections.find((section) => section.status === 'locked');
      if (locked) {
        const from = closedAt || current;
        Object.assign(locked, { status: 'ready', startBy: iso(from + (locked.section === 'sprechen' ? SPEAKING_WINDOW_MS : BREAK_MS)) });
        progress = true;
      }
    }
  }
  if (attempt.sections.every((section) => section.status === 'done')) {
    const last = Math.max(...attempt.sections.map((section) => (section.submittedAt ? ms(section.submittedAt) : 0)));
    finish(attempt, iso(Math.min(Date.now(), last || Date.now())));
  }
}

/** Résultat selon la règle du format ; `passed` null tant qu'une production attend sa correction (et après un abandon). */
function resultOf(attempt: AttemptRec) {
  const subject = subjectOf(attempt);
  const given = attempt.grading?.parts ?? {};
  const abandoned = attempt.status === 'abandoned';
  const taken = (section: Section) => Boolean(attempt.sections.find((item) => item.section === section)?.startedAt);
  const partScore = (part: BankPart) => {
    if (part.mode === 'closed') {
      const correct = taken(part.section) ? part.questions.filter((question) => attempt.answers[part.id]?.[question.id] === question.answer).length : 0;
      return { points: correct * part.points, max: part.maxPoints, pending: false };
    }
    if (!taken(part.section) || !hasProduction(attempt, part)) return { points: 0, max: part.maxPoints, pending: false };
    const marks = given[part.id];
    if (!marks) return { points: 0, max: part.maxPoints, pending: !abandoned };
    return { points: sum(part.criteria.map((criterion) => Math.min(criterion.maxPoints, Math.max(0, Math.round(Number(marks.points[criterion.id] ?? 0)))))), max: part.maxPoints, pending: false };
  };
  const scored = subject.parts.map((part) => ({ part, ...partScore(part) }));
  const rule = subject.format.scoring.rule;
  // Réussite par épreuve servie pour la règle `sections` seulement (null pour global, blocks et bands, comme le service).
  const sections = subject.sections.map((def) => {
    const own = scored.filter((item) => item.part.section === def.section);
    const points = sum(own.map((item) => item.points));
    const max = sum(own.map((item) => item.max));
    const percent = percentOf(points, max);
    const pending = own.some((item) => item.pending);
    return {
      section: def.section, points, max, percent, pending, passed: pending || abandoned || rule !== 'sections' ? null : percent >= def.passPercent,
      parts: own.map((item) => ({ id: item.part.id, title: item.part.title, teil: item.part.teil, points: item.points, max: item.max })),
    };
  });
  const points = sum(sections.map((section) => section.points));
  const max = sum(sections.map((section) => section.max));
  const percent = percentOf(points, max);
  const pending = sections.some((section) => section.pending);
  const blocks = rule === 'blocks' ? (subject.format.scoring.blocks ?? []).map((block) => {
    const own = sections.filter((section) => block.sections.includes(section.section));
    const blockPoints = sum(own.map((section) => section.points));
    const blockMax = sum(own.map((section) => section.max));
    const blockPercent = percentOf(blockPoints, blockMax);
    const blockPending = own.some((section) => section.pending);
    return { id: block.id, label: block.label, sections: block.sections, points: blockPoints, max: blockMax, percent: blockPercent,
      passPercent: block.passPercent, pending: blockPending, passed: blockPending || abandoned ? null : blockPercent >= block.passPercent };
  }) : undefined;
  const passed = abandoned || pending || rule === 'bands' ? null
    : rule === 'global' ? percent >= (subject.format.scoring.passPercent ?? 60)
      : rule === 'blocks' ? (blocks ?? []).every((block) => block.passed)
        : sections.every((section) => section.passed);
  const skills = subject.format.skills.map((skill) => {
    const own = scored.filter((item) => item.part.skill === skill.id);
    return { id: skill.id, label: skill.label, points: sum(own.map((item) => item.points)), max: sum(own.map((item) => item.max)) };
  }).filter((skill) => skill.max > 0);
  return { rule, passed, percent, sections, ...(blocks ? { blocks } : {}), skills };
}

/** Corrigé des parties fermées des épreuves passées, question par question. */
function reviewOf(attempt: AttemptRec): Record<string, ChoiceReview[]> {
  const subject = subjectOf(attempt);
  const taken = new Set(attempt.sections.filter((section) => section.startedAt).map((section) => section.section));
  return Object.fromEntries(subject.parts.filter((part) => part.mode === 'closed' && taken.has(part.section)).map((part) => [part.id,
    part.questions.map((question): ChoiceReview => {
      const choice = attempt.answers[part.id]?.[question.id] ?? null;
      const option = (id: string | null) => question.options.find((item) => item.id === id);
      return {
        id: question.id, type: 'choice', status: choice === question.answer ? 'correct' : 'incorrect', prompt: question.prompt,
        given: choice ? { choice, label: option(choice)?.label } : null,
        expected: { optionId: question.answer, label: option(question.answer)?.label ?? '' },
        explanation: question.explanation, feedback: null, notices: [], detail: null,
      };
    })]));
}

// ---------------------------------------------------------------------------------------------------------------------
// Droits
// ---------------------------------------------------------------------------------------------------------------------

/** Lecteur des examens blancs d'un élève : l'élève, son référent, son correcteur désigné, l'administration. */
function canRead(actor: UserRec, learnerId: string) {
  const learner = userById(learnerId);
  if (!learner || learner.role !== 'learner') throw notFound('Élève introuvable.');
  return actor.id === learnerId || actor.role === 'admin' || (actor.role === 'teacher' && learner.teacherId === actor.id)
    || (learner.reviewerId === actor.id && actor.permissions.includes('correction'));
}
function requireRead(actor: UserRec, learnerId: string) {
  if (!canRead(actor, learnerId)) throw forbidden('Cet élève n’est pas suivi par votre compte.');
}
/** Correcteur d'une copie : le référent (correcteur prévu `teacher`), le correcteur désigné, l'administration. */
function graderRole(actor: UserRec, attempt: AttemptRec): 'teacher' | 'reviewer' | 'admin' | null {
  const learner = userById(attempt.learnerId);
  if (!learner) return null;
  if (actor.role === 'admin') return 'admin';
  if (actor.role === 'teacher' && learner.teacherId === actor.id) return 'teacher';
  if (learner.reviewerId === actor.id && actor.permissions.includes('correction')) return 'reviewer';
  return null;
}
/** Réglage d'auto-évaluation : le référent ; le correcteur désigné d'un élève sans référent ; l'administration. */
function settingRole(actor: UserRec, learnerId: string): SettingRec['setByRole'] | null {
  const learner = userById(learnerId);
  if (!learner) return null;
  if (actor.role === 'admin') return 'admin';
  if (actor.role === 'teacher' && learner.teacherId === actor.id) return 'teacher';
  if (!learner.teacherId && learner.reviewerId === actor.id && actor.permissions.includes('correction')) return 'reviewer';
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Vues
// ---------------------------------------------------------------------------------------------------------------------

/** Son muet de quelques secondes : les documents sonores ne sont pas servis par le simulateur. */
let silence: string | null | undefined;
function silentAudio(): string {
  if (silence !== undefined) return silence ?? '';
  if (typeof URL === 'undefined' || typeof Blob === 'undefined' || !('createObjectURL' in URL)) { silence = null; return ''; }
  const rate = 8000;
  const size = rate * 3;
  const bytes = new Uint8Array(44 + size);
  const view = new DataView(bytes.buffer);
  const text = (offset: number, value: string) => [...value].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + size, true); text(8, 'WAVE'); text(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true);
  view.setUint32(28, rate, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true); text(36, 'data'); view.setUint32(40, size, true);
  bytes.fill(128, 44);
  silence = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
  return silence;
}

const servedPart = (part: BankPart) => ({
  id: part.id, section: part.section, teil: part.teil, skill: part.skill, competence: part.competence, mode: part.mode, title: part.title,
  instructions: part.instructions, maxPoints: part.maxPoints, criteria: part.criteria, placements: part.placements,
  // Liste commune (Sprachbausteine) : reprise dans `options` de chaque question, comme le service (C2).
  questions: part.questions.map(({ id, prompt, options }) => ({ id, prompt, options })),
  ...(part.sharedOptions ? { sharedOptions: part.sharedOptions } : {}),
  ...(part.maxPlays ? { maxPlays: part.maxPlays } : {}),
});

function sectionsView(attempt: AttemptRec, subject: Subject) {
  return attempt.sections.map((section) => {
    const def = subject.sections.find((item) => item.section === section.section);
    return { ...section, label: def?.label ?? SECTION_LABELS[section.section], maxPoints: def?.maxPoints ?? 0, passPercent: def?.passPercent ?? 60 };
  });
}

function attemptView(attempt: AttemptRec, actor: UserRec) {
  settle(attempt);
  const subject = subjectOf(attempt);
  const learner = actor.id === attempt.learnerId;
  const finished = attempt.status !== 'in_progress';
  const running = attempt.sections.find((section) => section.status === 'running');
  // Pendant la tentative, l'élève ne reçoit que les parties de l'épreuve en cours ; après, tout le sujet (sans réponses).
  const parts = finished || !learner ? subject.parts : running ? subject.parts.filter((part) => part.section === running.section) : [];
  const ids = new Set(parts.map((part) => part.id));
  const pick = <T>(record: Record<string, T>) => Object.fromEntries(Object.entries(record).filter(([partId]) => ids.has(partId)));
  const audio = silentAudio();
  const role = graderRole(actor, attempt);
  const canSelfAssess = learner && attempt.status === 'submitted' && attempt.grader === null;
  return {
    id: attempt.id, learnerId: attempt.learnerId, levelCode: attempt.levelCode, source: subject.source, subjectKey: subject.key, title: subject.title,
    format: subject.format, status: attempt.status, sections: sectionsView(attempt, subject),
    definition: {
      title: subject.title, description: subject.description, levelCode: subject.level,
      sections: subject.sections.map(({ section, label, minutes, maxPoints, passPercent, strategies, preparationMinutes }) => ({ section, label, minutes, maxPoints, passPercent, strategies, preparationMinutes })),
      parts: parts.map(servedPart),
    },
    answers: pick(attempt.answers), texts: pick(attempt.texts),
    recordings: attempt.recordings.filter((item) => ids.has(item.partId)).map((item) => ({ ...item, url: audio || null })),
    media: Object.fromEntries(parts.flatMap((part) => part.placements).map((placement) => [`${placement.assetId}@${placement.assetVersion}`, audio])),
    result: finished ? resultOf(attempt) : null,
    review: finished ? reviewOf(attempt) : null,
    grading: attempt.grading, selfAssessed: attempt.selfAssessed,
    canGrade: !learner && attempt.status === 'submitted' && attempt.grader !== null && role !== null,
    canSelfAssess, grader: attempt.grader,
    expiresAt: attempt.expiresAt, startedAt: attempt.startedAt, submittedAt: attempt.submittedAt, gradedAt: attempt.gradedAt, retryAfter: attempt.retryAfter,
  };
}

function summaryOf(attempt: AttemptRec) {
  settle(attempt);
  const subject = subjectOf(attempt);
  return {
    id: attempt.id, levelCode: attempt.levelCode, source: subject.source, subjectKey: subject.key, title: subject.title, family: subject.format.family,
    status: attempt.status, startedAt: attempt.startedAt, submittedAt: attempt.submittedAt, gradedAt: attempt.gradedAt, expiresAt: attempt.expiresAt,
    selfAssessed: attempt.selfAssessed, retryAfter: attempt.retryAfter, result: attempt.status === 'in_progress' ? null : resultOf(attempt),
  };
}

const publishedSubjects = (level: string) => SUBJECTS.filter((subject) => subject.level === level
  && (subject.source === 'model' || blancs().banks[level]?.status === 'published'));

/**
 * Sujet publié d'un niveau proposé à un élève par l'équipe pédagogique (`activityId` « b1-m3 », « b1-c1 » des séries
 * proposées, mock-practice.ts) : titre, nom exact du format et dates de remise des tentatives remises ou corrigées de
 * l'élève ; null si le sujet n'est pas publié à ce niveau. Lecture directe de l'état, sans requête : l'espace exercices
 * qui l'appelle ne relit jamais la liste des examens blancs (aucune boucle `/learning/practice` ↔ liste).
 */
export function proposedMockSubject(level: string, key: string, learnerId: string) {
  const code = level.toUpperCase();
  if (!/^[ABC][12]$/.test(code) || !key.startsWith(`${code.toLowerCase()}-`)) return null;
  const subject = publishedSubjects(code).find((item) => item.key === key);
  if (!subject) return null;
  const mine = blancs().attempts.filter((attempt) => attempt.learnerId === learnerId && attempt.subjectKey === key);
  mine.forEach(settle);
  return {
    key, title: subject.title, formatLabel: subject.format.label,
    submittedAt: mine.filter((attempt) => (attempt.status === 'submitted' || attempt.status === 'graded') && attempt.submittedAt)
      .map((attempt) => attempt.submittedAt as string),
  };
}

/**
 * Profondeur des lectures imbriquées de la liste : `mock-goals` enveloppe toute route `/learning/` et y lit cette liste ;
 * la liste lit à son tour `/learning/practice`. Une liste lue pendant une autre ne relit pas l'espace exercices (elle ne
 * sert alors qu'aux formats), ce qui coupe le cycle `/learning/…` → liste → `/learning/practice` → liste → ….
 */
let listDepth = 0;

async function listView({ actor, query, request }: Context) {
  const level = query.get('level') ?? '';
  if (!/^[ABC][12]$/.test(level)) throw invalid('Précisez le niveau (A1 à C2, en majuscules).');
  const learnerId = query.get('learnerId') ?? (actor.role === 'learner' ? actor.id : '');
  if (!learnerId) throw invalid('Précisez l’élève consulté (learnerId).');
  requireRead(actor, learnerId);
  const mine = blancs().attempts.filter((attempt) => attempt.learnerId === learnerId);
  mine.forEach(settle);
  // Modèles déjà travaillés partie par partie dans l'espace exercices (« Déjà travaillé en partie »), pour l'élève seulement :
  // lue par le personnel (fiche, objectifs du parcours), la liste ne réveille pas l'espace exercices, dont les données de
  // départ ajouteraient une mission à la file des corrections.
  const seen: Record<number, number> = {};
  if (listDepth === 0 && actor.id === learnerId) try {
    listDepth += 1;
    const overview = await request<{ certification: { models: { model: number; sections: { parts: { lastResult: unknown; mission: { status: string } | null }[] }[] }[] } | null }>(
      `/learning/practice?level=${level}${query.get('learnerId') ? `&learnerId=${learnerId}` : ''}`);
    for (const model of overview.certification?.models ?? []) {
      seen[model.model] = model.sections.flatMap((section) => section.parts).filter((part) => part.lastResult || (part.mission && part.mission.status !== 'draft')).length;
    }
  } catch { /* espace exercices indisponible : aucune partie comptée */ } finally { listDepth -= 1; }
  const subjects = publishedSubjects(level).map((subject) => ({
    source: subject.source, versionId: subject.versionId, number: subject.source === 'mock' ? subject.number : null,
    model: subject.source === 'model' ? subject.number : null, key: subject.key, title: subject.title, format: subject.format,
    totalMinutes: subject.totalMinutes, writtenMinutes: subject.writtenMinutes,
    sections: subject.sections.map(({ section, label, minutes, maxPoints, passPercent, preparationMinutes }) => ({
      section, label, minutes, maxPoints, passPercent, preparationMinutes, parts: subject.parts.filter((part) => part.section === section).length,
    })),
    partsSeen: subject.source === 'model' ? seen[subject.number] ?? 0 : 0,
    attempts: mine.filter((attempt) => attempt.subjectKey === subject.key).sort((a, b) => b.startedAt.localeCompare(a.startedAt)).map(summaryOf),
  }));
  const families = [...new Set(subjects.filter((subject) => subject.source === 'mock').map((subject) => subject.format.family))];
  const formats = [
    ...families.map((family) => ({ family, label: familyLabel(family), subjects: subjects.filter((subject) => subject.source === 'mock' && subject.format.family === family) })),
    ...(subjects.some((subject) => subject.source === 'model') ? [{ family: 'linguacap', label: 'Modèles LinguaKarl', subjects: subjects.filter((subject) => subject.source === 'model') }] : []),
  ];
  const open = mine.find((attempt) => attempt.status === 'in_progress');
  return { levelCode: level, formats, open: open ? summaryOf(open) : null };
}

// ---------------------------------------------------------------------------------------------------------------------
// Tentative
// ---------------------------------------------------------------------------------------------------------------------

function findAttempt(actor: UserRec, id: string) {
  const attempt = blancs().attempts.find((item) => item.id === id);
  if (!attempt) throw notFound('Examen blanc introuvable.');
  requireRead(actor, attempt.learnerId);
  return attempt;
}
function ownAttempt(actor: UserRec, id: string) {
  const attempt = findAttempt(actor, id);
  if (attempt.learnerId !== actor.id) throw forbidden('Seul l’élève passe son examen blanc.');
  settle(attempt);
  return attempt;
}

function openAttempt({ actor, body }: Context) {
  if (actor.role !== 'learner') throw forbidden('Seul un élève passe un examen blanc.');
  const level = typeof body.levelCode === 'string' ? body.levelCode : '';
  const source = body.source === 'model' ? 'model' : body.source === 'mock' ? 'mock' : null;
  const number = Number(body.number);
  if (!/^[ABC][12]$/.test(level) || !source || !Number.isInteger(number) || number < 1) throw invalid('Précisez le niveau, la source et le numéro du sujet.');
  const subject = publishedSubjects(level).find((item) => item.source === source && item.number === number);
  if (!subject) throw notFound('Ce sujet n’est pas proposé à ce niveau.');
  const mine = blancs().attempts.filter((attempt) => attempt.learnerId === actor.id);
  mine.forEach(settle);
  const open = mine.find((attempt) => attempt.status === 'in_progress');
  if (open?.subjectKey === subject.key) return attemptView(open, actor);
  if (open) throw conflict(`Un examen blanc est déjà en cours (${subjectOf(open).title}) : terminez-le ou abandonnez-le avant d’en commencer un autre.`);
  const last = mine.filter((attempt) => attempt.subjectKey === subject.key && attempt.retryAfter).sort((a, b) => (b.submittedAt ?? '').localeCompare(a.submittedAt ?? ''))[0];
  if (last?.retryAfter && Date.now() < ms(last.retryAfter)) {
    const at = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(last.retryAfter));
    throw conflict(`Ce sujet se repasse 12 heures après la remise : à partir de ${at}.`);
  }
  const started = Date.now();
  const attempt: AttemptRec = {
    id: newId(), learnerId: actor.id, levelCode: level, subjectKey: subject.key, status: 'in_progress',
    sections: subject.sections.map((def, index) => ({ section: def.section, minutes: def.minutes, preparationMinutes: def.preparationMinutes,
      status: index === 0 ? 'ready' : 'locked', startBy: null, startedAt: null, deadline: null, submittedAt: null, extraMinutes: 0 })),
    answers: {}, texts: {}, recordings: [], reservations: [], startedAt: iso(started), expiresAt: iso(started + EXPIRES_MS),
    submittedAt: null, gradedAt: null, retryAfter: null, grader: null, grading: null, selfAssessed: false,
  };
  blancs().attempts.unshift(attempt);
  return { status: 201, body: attemptView(attempt, actor) };
}

function startSection(actor: UserRec, id: string, name: string) {
  const attempt = ownAttempt(actor, id);
  const section = sectionOf(attempt, name);
  if (attempt.status !== 'in_progress') throw conflict('Cet examen blanc est terminé.');
  if (section.status === 'running') return attemptView(attempt, actor);
  if (section.status === 'done') throw conflict('Cette épreuve est déjà remise.');
  if (section.status === 'locked') throw conflict('Cette épreuve n’est pas encore ouverte : terminez d’abord la précédente.');
  // L'examen expire 48 heures après le début de la première épreuve.
  if (!attempt.sections.some((item) => item.startedAt)) attempt.expiresAt = iso(Date.now() + EXPIRES_MS);
  Object.assign(section, { status: 'running', startedAt: now(), deadline: iso(Date.now() + section.minutes * MINUTE), startBy: null });
  return attemptView(attempt, actor);
}

function submitSection(actor: UserRec, id: string, name: string) {
  const attempt = ownAttempt(actor, id);
  const section = sectionOf(attempt, name);
  if (section.status === 'done') return attemptView(attempt, actor);
  if (section.status !== 'running') throw conflict('Cette épreuve n’est pas commencée.');
  Object.assign(section, { status: 'done', startBy: null, submittedAt: section.deadline && Date.now() > ms(section.deadline) ? section.deadline : now() });
  settle(attempt);
  return attemptView(attempt, actor);
}

function saveAnswers(actor: UserRec, id: string, body: Json) {
  const attempt = ownAttempt(actor, id);
  if (attempt.status !== 'in_progress') throw conflict('Cet examen blanc n’est plus modifiable.');
  const running = attempt.sections.find((section) => section.status === 'running');
  if (!running?.deadline || Date.now() > ms(running.deadline) + ANSWER_GRACE_MS) throw conflict('Le temps de cette épreuve est écoulé : vos réponses enregistrées ont été remises.');
  const allowed = new Set(subjectOf(attempt).parts.filter((part) => part.section === running.section).map((part) => part.id));
  const answers = (typeof body.answers === 'object' && body.answers ? body.answers : {}) as Record<string, Record<string, string>>;
  const texts = (typeof body.texts === 'object' && body.texts ? body.texts : {}) as Record<string, string>;
  for (const partId of allowed) {
    if (answers[partId]) attempt.answers[partId] = { ...answers[partId] };
    if (typeof texts[partId] === 'string') attempt.texts[partId] = texts[partId].slice(0, 8000);
  }
  return attemptView(attempt, actor);
}

function reserveRecording(actor: UserRec, id: string, body: Json) {
  const attempt = ownAttempt(actor, id);
  const part = subjectOf(attempt).parts.find((item) => item.id === body.partId);
  const speaking = sectionOf(attempt, 'sprechen');
  if (!part || part.mode !== 'oral') throw invalid('Partie orale inconnue.');
  if (speaking.status !== 'running' || !speaking.deadline || Date.now() > ms(speaking.deadline) + RECORDING_GRACE_MS) {
    throw conflict('Le temps de l’épreuve Sprechen est écoulé : l’enregistrement ne peut plus être déposé.');
  }
  const reservation = { id: newId(), partId: part.id, mimeType: typeof body.mimeType === 'string' ? body.mimeType : 'audio/webm' };
  attempt.reservations.push(reservation);
  return { status: 201, body: { id: reservation.id, uploadUrl: null, maxBytes: 25 * 1024 * 1024 } };
}
function finalizeRecording(actor: UserRec, id: string, reservationId: string) {
  const attempt = ownAttempt(actor, id);
  const reservation = attempt.reservations.find((item) => item.id === reservationId);
  if (!reservation) throw notFound('Dépôt introuvable.');
  attempt.recordings = [...attempt.recordings.filter((item) => item.partId !== reservation.partId),
    { partId: reservation.partId, productionId: newId(), mimeType: reservation.mimeType }];
  return attemptView(attempt, actor);
}

function abandon(actor: UserRec, id: string) {
  const attempt = ownAttempt(actor, id);
  if (attempt.status !== 'in_progress') throw conflict('Cet examen blanc est déjà terminé.');
  for (const section of attempt.sections) {
    if (section.status === 'running') Object.assign(section, { status: 'done', submittedAt: now(), startBy: null });
    else if (section.status !== 'done') Object.assign(section, { status: 'done', startBy: null });
  }
  attempt.status = 'abandoned';
  return attemptView(attempt, actor);
}

type GivenParts = Record<string, { points?: Record<string, number>; comment?: string }>;
function marksOf(attempt: AttemptRec, given: GivenParts) {
  const parts: GradingRec['parts'] = {};
  for (const part of subjectOf(attempt).parts.filter((item) => item.mode !== 'closed' && hasProduction(attempt, item))) {
    const marks = given[part.id]?.points ?? {};
    if (part.criteria.some((criterion) => typeof marks[criterion.id] !== 'number')) throw invalid(`Notez chaque critère de « ${part.title} ».`);
    parts[part.id] = {
      points: Object.fromEntries(part.criteria.map((criterion) => [criterion.id, Math.min(criterion.maxPoints, Math.max(0, Math.round(marks[criterion.id])))])),
      comment: typeof given[part.id]?.comment === 'string' ? (given[part.id]?.comment ?? '').trim().slice(0, 2000) : '',
    };
  }
  return parts;
}

function gradeAttempt(actor: UserRec, id: string, body: Json) {
  const attempt = findAttempt(actor, id);
  settle(attempt);
  const role = graderRole(actor, attempt);
  if (!role || actor.id === attempt.learnerId) throw forbidden('Correction réservée au professeur référent, au correcteur désigné ou à l’administration.');
  if (attempt.status !== 'submitted' || attempt.grader === null) throw conflict('Cette copie n’attend pas de correction.');
  const given = (typeof body.parts === 'object' && body.parts ? body.parts : {}) as GivenParts;
  attempt.grading = { parts: marksOf(attempt, given), feedback: typeof body.feedback === 'string' && body.feedback.trim() ? body.feedback.trim().slice(0, 4000) : null, graderRole: role };
  attempt.status = 'graded';
  attempt.gradedAt = now();
  return attemptView(attempt, actor);
}

function selfAssess(actor: UserRec, id: string, body: Json) {
  const attempt = ownAttempt(actor, id);
  if (attempt.status !== 'submitted' || attempt.grader !== null) throw conflict('Vos productions sont corrigées par votre professeur ou votre correcteur.');
  const list = Array.isArray(body.parts) ? body.parts as { partId?: string; criteria?: Record<string, number> }[] : [];
  const given: GivenParts = Object.fromEntries(list.filter((item) => typeof item.partId === 'string').map((item) => [item.partId as string, { points: item.criteria ?? {} }]));
  attempt.grading = { parts: marksOf(attempt, given), feedback: null, graderRole: 'self' };
  attempt.selfAssessed = true;
  attempt.status = 'graded';
  attempt.gradedAt = now();
  return attemptView(attempt, actor);
}

// ---------------------------------------------------------------------------------------------------------------------
// Réglage d'auto-évaluation (décision Q8)
// ---------------------------------------------------------------------------------------------------------------------

function settingView(learnerId: string) {
  const setting = blancs().settings[learnerId];
  return { learnerId, selfAssessPractice: setting?.selfAssess ?? false, setByRole: setting?.setByRole ?? null, setAt: setting?.setAt ?? null };
}
function readSetting(actor: UserRec, learnerId: string) {
  requireRead(actor, learnerId);
  return settingView(learnerId);
}
function writeSetting(actor: UserRec, learnerId: string, body: Json) {
  requireRead(actor, learnerId);
  const role = settingRole(actor, learnerId);
  if (!role) throw forbidden('Ce réglage revient au professeur référent, au correcteur désigné d’un élève autonome ou à l’administration.');
  if (typeof body.selfAssessPractice !== 'boolean') throw invalid('Indiquez selfAssessPractice (vrai ou faux).');
  blancs().settings[learnerId] = { selfAssess: body.selfAssessPractice, setByRole: role, setBy: actor.id, setAt: now() };
  return settingView(learnerId);
}

// ---------------------------------------------------------------------------------------------------------------------
// Catalogue : genre `mock`
// ---------------------------------------------------------------------------------------------------------------------

interface CatalogueLevelRow { id: string; code: string; title: string; versions: Json[] }
const bankLevelOf = (versionId: string) => Object.keys(BANK_IDS).find((level) => BANK_IDS[level] === versionId);
function requireCatalogue(actor: UserRec) {
  if (actor.role !== 'admin' && !actor.permissions.includes('catalogue')) throw forbidden('Le catalogue est réservé aux éditeurs.');
}
const versionSummary = (level: string) => {
  const bank = blancs().banks[level];
  return { id: bank.versionId, number: bank.number, status: bank.status, publishedAt: bank.publishedAt, retiredAt: bank.retiredAt, updatedAt: bank.updatedAt, kind: 'mock' };
};
async function versionDoc({ actor, request }: Context, level: string) {
  requireCatalogue(actor);
  const levels = await request<CatalogueLevelRow[]>('/catalogue/levels');
  const row = levels.find((item) => item.code === level);
  const bank = blancs().banks[level];
  return {
    id: bank.versionId, levelId: row?.id ?? level, levelCode: level, levelTitle: row?.title ?? `Allemand ${level}`, number: bank.number, status: bank.status,
    publishedAt: bank.publishedAt, updatedAt: bank.updatedAt, kind: 'mock', settings: { reviewMinutes: 0, midtermMinutes: 0, finalMinutes: 0, passPercent: 60 },
    diagnostic: null, modules: [], assessments: [],
    variants: SUBJECTS.filter((subject) => subject.level === level && subject.source === 'mock').map((subject) => ({
      number: subject.number, label: `Sujet ${subject.number}`, title: subject.title, description: subject.description, format: subject.format,
      sections: subject.sections.map(({ section, label, minutes, maxPoints, passPercent, strategies }) => ({ section, label, minutes, maxPoints, passPercent, strategies })),
      parts: subject.parts.map((part) => ({ ...servedPart(part), questions: part.questions.map((question) => ({
        id: question.id, prompt: question.prompt,
        options: question.options.map((option) => ({ ...option, correct: option.id === question.answer })),
      })) })),
    })),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------------------------------------------------

const MOCK = `^/assessments/mock-exams/${UUID}`;
const SECTION = '(lesen|hoeren|schreiben|sprechen)';

export const routes: Route[] = [
  ['GET', /^\/assessments\/mock-exams$/, listView],
  ['POST', /^\/assessments\/mock-exams$/, openAttempt],
  ['GET', new RegExp(`${MOCK}$`), ({ actor, params }) => attemptView(findAttempt(actor, params[0]), actor)],
  ['PUT', new RegExp(`${MOCK}/answers$`), ({ actor, params, body }) => saveAnswers(actor, params[0], body)],
  ['POST', new RegExp(`${MOCK}/sections/${SECTION}/start$`), ({ actor, params }) => startSection(actor, params[0], params[1])],
  ['POST', new RegExp(`${MOCK}/sections/${SECTION}/submit$`), ({ actor, params }) => submitSection(actor, params[0], params[1])],
  ['POST', new RegExp(`${MOCK}/recordings$`), ({ actor, params, body }) => reserveRecording(actor, params[0], body)],
  ['POST', new RegExp(`${MOCK}/recordings/${UUID}/finalize$`), ({ actor, params }) => finalizeRecording(actor, params[0], params[1])],
  ['POST', new RegExp(`${MOCK}/abandon$`), ({ actor, params }) => abandon(actor, params[0])],
  ['POST', new RegExp(`${MOCK}/grading$`), ({ actor, params, body }) => gradeAttempt(actor, params[0], body)],
  ['POST', new RegExp(`${MOCK}/self-assessment$`), ({ actor, params, body }) => selfAssess(actor, params[0], body)],
  ['GET', new RegExp(`^/assessments/grading-settings/${UUID}$`), ({ actor, params }) => readSetting(actor, params[0])],
  ['PUT', new RegExp(`^/assessments/grading-settings/${UUID}$`), ({ actor, params, body }) => writeSetting(actor, params[0], body)],

  // File des corrections : copies d'examen blanc dont les productions attendent leur correcteur.
  ['GET', /^\/assessments\/reviews$/, async ({ actor, next }) => {
    const base = await next() as Json[];
    const mine = blancs().attempts.filter((attempt) => {
      settle(attempt);
      if (attempt.status !== 'submitted' || attempt.grader === null) return false;
      const role = graderRole(actor, attempt);
      return role === 'admin' || role === attempt.grader;
    });
    return [...base, ...mine.map((attempt) => {
      const subject = subjectOf(attempt);
      const name = subject.source === 'mock' ? `${familyLabel(subject.format.family)} ${subject.level} · Sujet ${subject.number}` : `Modèle LinguaKarl ${subject.level} · ${subject.title.split(' · ')[0]}`;
      return { kind: 'mock', id: attempt.id, learnerId: attempt.learnerId, learnerName: userById(attempt.learnerId)?.displayName ?? 'Élève',
        title: `Examen blanc · ${name}`, levelCode: attempt.levelCode, context: 'practice', submittedAt: attempt.submittedAt };
    })].sort((a, b) => String((a as { submittedAt?: string }).submittedAt ?? '').localeCompare(String((b as { submittedAt?: string }).submittedAt ?? '')));
  }],

  // Éditeur du catalogue : versions `mock` (lecture des sujets et de leur format, contrôles, publication, retrait).
  ['GET', /^\/catalogue\/levels$/, async ({ next }) => {
    const levels = await next() as CatalogueLevelRow[];
    return levels.map((level) => (BANK_IDS[level.code] ? { ...level, versions: [...level.versions, versionSummary(level.code)] } : level));
  }],
  ['GET', new RegExp(`^/catalogue/versions/${UUID}$`), (context) => {
    const level = bankLevelOf(context.params[0]);
    return level ? versionDoc(context, level) : context.next();
  }],
  ['GET', new RegExp(`^/catalogue/versions/${UUID}/checks$`), (context) => {
    const level = bankLevelOf(context.params[0]);
    if (!level) return context.next();
    requireCatalogue(context.actor);
    return { publishable: true, issues: [] };
  }],
  ['POST', new RegExp(`^/catalogue/versions/${UUID}/(publish|retire)$`), (context) => {
    const level = bankLevelOf(context.params[0]);
    if (!level) return context.next();
    requireCatalogue(context.actor);
    const bank = blancs().banks[level];
    if (context.params[1] === 'publish') {
      if (bank.status !== 'draft') throw conflict('Seul un brouillon se publie.');
      Object.assign(bank, { status: 'published', publishedAt: now(), updatedAt: now() });
      return { version: versionSummary(level), media: [] };
    }
    if (bank.status !== 'published') throw conflict('Seule une version publiée se retire.');
    Object.assign(bank, { status: 'retired', retiredAt: now(), updatedAt: now() });
    return versionSummary(level);
  }],
];

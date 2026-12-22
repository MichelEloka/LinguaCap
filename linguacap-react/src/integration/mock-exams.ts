/*
 * Simulateur des examens de passage (EVO-017, plan vague 3 §8) — fichier du lot F8, branché par mock-api.ts (lot S0) avant les
 * routes d'examen existantes : `next()` rend la main au bilan et à l'examen blanc simplifiés pour tout niveau sans banque.
 *
 * - Banques publiées : A1 et A2 (trois sujets chacune, A, B et C) ; B1 n'en a pas et garde l'examen blanc du cours (repli).
 *   Structure simplifiée mais fidèle à la forme : quatre épreuves (Lesen, Hören, Schreiben, Sprechen), minutes et seuil de
 *   60 % par épreuve, 20 points par épreuve ; questions fermées (5 points chacune), écrit et oral sur grille.
 * - Routes : POST /assessments/exams (tirage d'un sujet jamais commencé ; 7 jours entre deux essais ; trois sujets passés :
 *   le plus ancien après 30 jours, sinon 409), GET /assessments/exams?enrollmentId= (tentatives complétées), GET, PUT …/answers
 *   (refus après l'échéance + 60 s et pour une autre épreuve), POST …/sections/{section}/start|submit|reopen, dépôts oraux
 *   (jusqu'à l'échéance + 5 min), POST …/grading (décision par épreuve, niveau suivant ouvert après la réussite seulement),
 *   GET /assessments/grading (copies de passage ajoutées), POST /learning/paths/{id}/advance (l'élève attend la réussite),
 *   GET /learning/path (droit d'avancer de l'élève retiré tant que l'examen n'est pas réussi) ; éditeur du catalogue :
 *   genre `exam` (versions, lecture des sujets, contrôles, publication, retrait).
 * - Données de départ : Awa Diallo (A2, suivie par Marie Weber) a échoué au sujet A il y a trois jours (Hören sous le
 *   seuil) : nouvel essai dans quatre jours.
 * Les heures viennent de l'horloge du navigateur (les recettes l'avancent avec `page.clock`).
 */
import { germanLeadFields } from './mock-consignes';
import {
  addDays, conflict, extensionState, forbidden, IDS, invalid, isReferent, learnerById, levelContent, newId, notFound, now, readable,
  state, today, userById, UUID, type Context, type Json, type PathRec, type Route, type StepRec, type UserRec,
} from './mock-api';
import type { LevelCode } from './v2';

type Section = 'lesen' | 'hoeren' | 'schreiben' | 'sprechen';
type Status = 'locked' | 'ready' | 'running' | 'done';
const SECTIONS: readonly Section[] = ['lesen', 'hoeren', 'schreiben', 'sprechen'];
const SECTION_LABELS: Record<Section, string> = {
  lesen: 'Lesen · Compréhension écrite', hoeren: 'Hören · Compréhension orale', schreiben: 'Schreiben · Production écrite',
  sprechen: 'Sprechen · Production orale',
};
const SECTION_DE: Record<Section, string> = { lesen: 'Lesen', hoeren: 'Hören', schreiben: 'Schreiben', sprechen: 'Sprechen' };
const COMPETENCES: Record<Section, string> = { lesen: 'lecture', hoeren: 'ecoute', schreiben: 'expression-ecrite', sprechen: 'expression-orale' };
const STRATEGIES: Record<Section, string> = {
  lesen: 'Lisez d’abord les questions, puis cherchez la réponse dans le texte. Ne restez pas bloqué : revenez plus tard sur une question difficile.',
  hoeren: 'Lisez les questions avant d’écouter. Première écoute : l’idée générale ; seconde écoute : les détails.',
  schreiben: 'Traitez chaque point de la consigne. Gardez cinq minutes pour vous relire : verbe en deuxième position, majuscules des noms.',
  sprechen: 'Parlez clairement, en phrases complètes. Une petite erreur ne compte pas autant qu’un silence.',
};
const PASS_PERCENT = 60;
const POINTS_PER_QUESTION = 5;
const RETAKE_DAYS = 7;
const REUSE_AFTER_DAYS = 30;
const ANSWER_GRACE_MS = 60_000;
const RECORDING_GRACE_MS = 5 * 60_000;
const DAY_MS = 86_400_000;
/** Pause entre deux épreuves écrites : au-delà, l'épreuve suivante commence seule (Lesen, Hören, Schreiben d'une traite). */
const BREAK_MS = 10 * 60_000;
/** Délai pour commencer Lesen, Sprechen ou une épreuve rouverte. */
const WINDOW_MS = 7 * DAY_MS;
/** Écoutes permises de chaque son d'une partie de Hören, comptées par média (servi dans `maxPlays`). */
const MAX_PLAYS = 2;
const LETTERS = 'ABCDEFGHIJ';
const MINUTES: Record<string, Record<Section, number>> = {
  A1: { lesen: 25, hoeren: 20, schreiben: 20, sprechen: 15 },
  A2: { lesen: 30, hoeren: 30, schreiben: 30, sprechen: 15 },
};

// ---------------------------------------------------------------------------------------------------------------------
// Sujets (contenus du simulateur, rédigés pour lui : aucun sujet officiel)
// ---------------------------------------------------------------------------------------------------------------------

/** Question fermée : énoncé, choix et indice de la bonne réponse. */
type Q = [prompt: string, options: string[], answer: number];
interface VariantSource {
  title: string; theme: string;
  lesen: [instructions: string, text: string, questions: Q[]][];
  hoeren: [instructions: string, caption: string, questions: Q[]][];
  schreiben: string;
  sprechen: [title: string, instructions: string][];
}
const RF = ['Richtig', 'Falsch'];
const LESEN_TITLES = ['Kurze Nachrichten', 'Anzeigen und Hinweise'];
const rf = (prompt: string, right: boolean): Q => [prompt, RF, right ? 0 : 1];
const LESEN_1 = 'Lesen Sie den Text und die Aufgaben. Sind die Aussagen richtig oder falsch? [fr] Lisez le texte et les phrases : sont-elles vraies ou fausses ?';
const LESEN_2 = 'Lesen Sie den Text. Wählen Sie die richtige Antwort: a, b oder c. [fr] Lisez le texte et choisissez la bonne réponse.';
const HOEREN = 'Sie hören einen Text zweimal. Wählen Sie die richtige Antwort: a, b oder c. [fr] Vous entendez le texte deux fois. Choisissez la bonne réponse.';

const SOURCES: Record<string, VariantSource[]> = {
  A1: [
    {
      title: 'Sujet A', theme: 'Einkaufen und Essen',
      lesen: [
        [LESEN_1, 'Hallo Anna,\nich gehe heute nach der Arbeit in den Supermarkt. Brauchst du Milch oder Brot? Ich koche heute Abend Nudeln mit Tomatensoße. Kommst du um sieben Uhr?\nViele Grüße\nPaul',
          [rf('Paul geht heute einkaufen.', true), rf('Paul kocht heute Abend Reis.', false)]],
        [LESEN_2, 'Bäckerei Krume\nMontag bis Freitag: 6 bis 18 Uhr\nSamstag: 7 bis 13 Uhr\nSonntag geschlossen\nHeute im Angebot: 6 Brötchen für 2 Euro',
          [['Wann ist die Bäckerei am Samstag offen?', ['Von 6 bis 18 Uhr', 'Von 7 bis 13 Uhr', 'Sie ist geschlossen'], 1],
            ['Was kosten heute sechs Brötchen?', ['Einen Euro', 'Zwei Euro', 'Sechs Euro'], 1]]],
      ],
      hoeren: [
        [HOEREN, 'Am Marktstand', [['Was kauft die Frau?', ['Äpfel', 'Tomaten', 'Kartoffeln'], 0], ['Wie viel bezahlt sie?', ['3 Euro', '4 Euro', '5 Euro'], 2]]],
        [HOEREN, 'Im Café', [['Was trinkt der Mann?', ['Einen Tee', 'Einen Kaffee', 'Ein Wasser'], 1], ['Was isst er dazu?', ['Ein Stück Kuchen', 'Ein Brötchen', 'Nichts'], 0]]],
      ],
      schreiben: 'Sie möchten am Samstag mit Freunden kochen. Schreiben Sie Ihrer Freundin Lena eine kurze Nachricht (etwa 30 Wörter).\n- Wann und wo?\n- Was kochen Sie?\n- Was soll Lena mitbringen?\n[fr] Écrivez un court message à votre amie Lena (environ 30 mots) : quand et où, ce que vous cuisinez, ce qu’elle doit apporter.',
      sprechen: [
        ['Sich vorstellen', 'Stellen Sie sich vor: Name, Alter, Land, Wohnort, Sprachen, Beruf, Hobby. [fr] Présentez-vous : nom, âge, pays, ville, langues, métier, loisir.'],
        ['Um etwas bitten', 'Sie sind im Supermarkt. Bitten Sie um drei Dinge und fragen Sie nach dem Preis. [fr] Au supermarché, demandez trois produits et leur prix.'],
      ],
    },
    {
      title: 'Sujet B', theme: 'Wohnen und Nachbarn',
      lesen: [
        [LESEN_1, 'Liebe Nachbarn,\nam Freitag feiere ich meinen Geburtstag. Die Party beginnt um acht Uhr. Es wird vielleicht ein bisschen laut. Sie sind herzlich eingeladen!\nIhre Sophie, 2. Stock',
          [rf('Sophie hat am Freitag Geburtstag.', true), rf('Die Party beginnt um sechs Uhr.', false)]],
        [LESEN_2, 'Wohnung zu vermieten\n2 Zimmer, Küche, Bad, Balkon\n55 m², 3. Stock, mit Aufzug\nMiete: 620 Euro\nTelefon: 0171 448 29 03 (ab 17 Uhr)',
          [['Wie viele Zimmer hat die Wohnung?', ['Ein Zimmer', 'Zwei Zimmer', 'Drei Zimmer'], 1],
            ['Wann kann man anrufen?', ['Am Morgen', 'Ab 17 Uhr', 'Nur am Wochenende'], 1]]],
      ],
      hoeren: [
        [HOEREN, 'Im Treppenhaus', [['Wo wohnt Herr Becker?', ['Im ersten Stock', 'Im zweiten Stock', 'Im Erdgeschoss'], 0], ['Was braucht er?', ['Einen Schlüssel', 'Eine Leiter', 'Zucker'], 2]]],
        [HOEREN, 'Eine Nachricht auf dem Anrufbeantworter', [['Wann kommt der Techniker?', ['Am Montag', 'Am Dienstag', 'Am Mittwoch'], 1], ['Um wie viel Uhr?', ['Um 9 Uhr', 'Um 10 Uhr', 'Um 11 Uhr'], 2]]],
      ],
      schreiben: 'Sie sind neu im Haus. Schreiben Sie Ihrem Nachbarn Herrn Wolf eine kurze Nachricht (etwa 30 Wörter).\n- Wer sind Sie?\n- In welcher Wohnung wohnen Sie?\n- Laden Sie ihn zu einem Kaffee ein.\n[fr] Écrivez un court message à votre voisin (environ 30 mots) : qui vous êtes, votre appartement, une invitation à prendre un café.',
      sprechen: [
        ['Sich vorstellen', 'Stellen Sie sich vor: Name, Alter, Land, Wohnort, Sprachen, Beruf, Hobby. [fr] Présentez-vous : nom, âge, pays, ville, langues, métier, loisir.'],
        ['Meine Wohnung', 'Beschreiben Sie Ihre Wohnung: Zimmer, Möbel, was Ihnen gefällt. [fr] Décrivez votre logement : pièces, meubles, ce qui vous plaît.'],
      ],
    },
    {
      title: 'Sujet C', theme: 'Termine und Freizeit',
      lesen: [
        [LESEN_1, 'Hallo Jonas,\nam Sonntag spielen wir Fußball im Park. Wir treffen uns um zehn Uhr am Eingang. Danach essen wir zusammen Pizza. Hast du Zeit?\nBis bald\nMilan',
          [rf('Milan und seine Freunde spielen am Sonntag Fußball.', true), rf('Sie treffen sich am Bahnhof.', false)]],
        [LESEN_2, 'Volkshochschule – neue Kurse\nGitarre für Anfänger: dienstags, 18 bis 19.30 Uhr\nYoga: donnerstags, 9 bis 10 Uhr\nAnmeldung im Büro, Zimmer 4',
          [['Wann ist der Gitarrenkurs?', ['Am Dienstagabend', 'Am Donnerstagmorgen', 'Am Samstag'], 0],
            ['Wo meldet man sich an?', ['Im Internet', 'Am Telefon', 'Im Büro'], 2]]],
      ],
      hoeren: [
        [HOEREN, 'Beim Arzt', [['Wann hat Frau Schulz einen Termin?', ['Am Montag', 'Am Donnerstag', 'Am Freitag'], 1], ['Um wie viel Uhr?', ['Um 8.30 Uhr', 'Um 14 Uhr', 'Um 16.30 Uhr'], 2]]],
        [HOEREN, 'Am Bahnhof', [['Wohin fährt der Zug?', ['Nach Köln', 'Nach Bonn', 'Nach Hamburg'], 0], ['Auf welchem Gleis?', ['Gleis 3', 'Gleis 5', 'Gleis 7'], 1]]],
      ],
      schreiben: 'Sie können am Mittwoch nicht zum Deutschkurs kommen. Schreiben Sie Ihrer Lehrerin Frau Klein eine kurze E-Mail (etwa 30 Wörter).\n- Warum kommen Sie nicht?\n- Fragen Sie nach den Hausaufgaben.\n- Wann kommen Sie wieder?\n[fr] Écrivez un court courriel à votre professeure (environ 30 mots) : pourquoi vous êtes absent, les devoirs, votre retour.',
      sprechen: [
        ['Sich vorstellen', 'Stellen Sie sich vor: Name, Alter, Land, Wohnort, Sprachen, Beruf, Hobby. [fr] Présentez-vous : nom, âge, pays, ville, langues, métier, loisir.'],
        ['Einen Termin machen', 'Sie möchten mit einer Freundin ins Kino gehen. Schlagen Sie einen Tag und eine Uhrzeit vor. [fr] Proposez un jour et une heure pour aller au cinéma.'],
      ],
    },
  ],
  A2: [
    {
      title: 'Sujet A', theme: 'Arbeit und Alltag',
      lesen: [
        [LESEN_1, 'Liebe Kolleginnen und Kollegen,\nab nächster Woche ist die Kantine wegen Renovierung geschlossen. In dieser Zeit können Sie im Café gegenüber mit Ihrer Firmenkarte zehn Prozent günstiger essen. Die Kantine öffnet wieder am 3. März.\nIhre Personalabteilung',
          [rf('Die Kantine ist ab nächster Woche geschlossen.', true), rf('Im Café gegenüber ist das Essen kostenlos.', false)]],
        [LESEN_2, 'Wir suchen eine Aushilfe für unser Blumengeschäft: zwei Tage pro Woche, auch samstags. Sie sind freundlich und arbeiten gern im Team? Erfahrung ist nicht nötig. Schicken Sie Ihre Bewerbung per E-Mail an Blumen Hartmann.',
          [['Was sucht das Geschäft?', ['Eine Aushilfe', 'Einen Chef', 'Eine Fahrerin'], 0],
            ['Was ist für die Stelle nicht nötig?', ['Freundlichkeit', 'Teamarbeit', 'Erfahrung'], 2]]],
      ],
      hoeren: [
        [HOEREN, 'Eine Durchsage im Kaufhaus', [['Was gibt es heute günstiger?', ['Schuhe', 'Jacken', 'Taschen'], 1], ['Bis wann gilt das Angebot?', ['Bis 14 Uhr', 'Bis 18 Uhr', 'Bis 20 Uhr'], 2]]],
        [HOEREN, 'Ein Gespräch unter Kollegen', [['Warum kommt Herr Lang später?', ['Er ist krank.', 'Sein Zug hat Verspätung.', 'Er hat einen Termin.'], 1], ['Was soll die Kollegin machen?', ['Die Besprechung beginnen', 'Kaffee kochen', 'Ihn anrufen'], 0]]],
      ],
      schreiben: 'Ihre Kollegin Jana hat nächste Woche Geburtstag. Sie organisieren ein kleines Fest im Büro. Schreiben Sie eine E-Mail an Ihre Kollegen (etwa 50 Wörter).\n- Wann und wo ist das Fest?\n- Was möchten Sie zusammen kaufen?\n- Wer kann etwas mitbringen?\n[fr] Écrivez un courriel à vos collègues (environ 50 mots) pour organiser l’anniversaire de Jana : quand et où, le cadeau commun, qui apporte quoi.',
      sprechen: [
        ['Fragen zur Person', 'Stellen Sie Fragen zu den Themen Arbeit, Wochenende und Urlaub und beantworten Sie die Fragen Ihres Partners. [fr] Posez des questions sur le travail, le week-end et les vacances, et répondez à celles de votre partenaire.'],
        ['Über das eigene Leben erzählen', 'Erzählen Sie: Wie sieht ein normaler Arbeitstag bei Ihnen aus? [fr] Racontez une journée de travail ordinaire.'],
      ],
    },
    {
      title: 'Sujet B', theme: 'Reisen und Verkehr',
      lesen: [
        [LESEN_1, 'Hallo Mia,\nviele Grüße aus Salzburg! Das Wetter ist leider nicht so gut, es regnet seit zwei Tagen. Gestern waren wir im Museum und am Abend in einem Konzert. Morgen fahren wir mit dem Zug weiter nach Wien.\nDeine Clara',
          [rf('In Salzburg ist das Wetter schön.', false), rf('Clara fährt morgen mit dem Zug nach Wien.', true)]],
        [LESEN_2, 'Hinweis der Stadtwerke: Wegen Bauarbeiten fährt die Straßenbahnlinie 4 vom 10. bis 24. Mai nicht zwischen Hauptbahnhof und Rathaus. Bitte nehmen Sie den Bus 14. Er fährt alle zehn Minuten.',
          [['Warum fährt die Linie 4 nicht?', ['Wegen Bauarbeiten', 'Wegen eines Festes', 'Wegen des Wetters'], 0],
            ['Wie oft fährt der Bus 14?', ['Alle fünf Minuten', 'Alle zehn Minuten', 'Jede Stunde'], 1]]],
      ],
      hoeren: [
        [HOEREN, 'Am Flughafen', [['Was ist mit dem Flug nach Rom?', ['Er ist pünktlich.', 'Er hat Verspätung.', 'Er fällt aus.'], 1], ['Wohin sollen die Fluggäste gehen?', ['Zu Ausgang B 12', 'Zur Information', 'Zum Check-in'], 0]]],
        [HOEREN, 'Im Reisebüro', [['Wohin möchte die Frau reisen?', ['Ans Meer', 'In die Berge', 'In eine große Stadt'], 1], ['Wie lange möchte sie bleiben?', ['Ein Wochenende', 'Eine Woche', 'Zwei Wochen'], 1]]],
      ],
      schreiben: 'Sie haben im Hotel „Seeblick“ ein Zimmer gebucht, aber Sie kommen einen Tag später an. Schreiben Sie dem Hotel eine E-Mail (etwa 50 Wörter).\n- Warum kommen Sie später?\n- Wann kommen Sie an?\n- Fragen Sie nach einem Parkplatz.\n[fr] Écrivez à l’hôtel (environ 50 mots) : la raison de votre retard, votre heure d’arrivée, une question sur le parking.',
      sprechen: [
        ['Fragen zur Person', 'Stellen Sie Fragen zu den Themen Reisen, Wohnort und Freizeit und beantworten Sie die Fragen Ihres Partners. [fr] Posez des questions sur les voyages, le lieu de vie et les loisirs, et répondez à celles de votre partenaire.'],
        ['Über das eigene Leben erzählen', 'Erzählen Sie von Ihrer letzten Reise: Wohin, mit wem, was haben Sie gemacht? [fr] Racontez votre dernier voyage.'],
      ],
    },
    {
      title: 'Sujet C', theme: 'Gesundheit und Sport',
      lesen: [
        [LESEN_1, 'Praxis Dr. Albers\nLiebe Patientinnen und Patienten,\nvom 2. bis 16. August ist unsere Praxis wegen Urlaub geschlossen. In dringenden Fällen gehen Sie bitte zu Dr. Seidel in der Gartenstraße 8.\nIhr Praxisteam',
          [rf('Die Praxis ist im August zwei Wochen geschlossen.', true), rf('Dr. Seidel arbeitet in der Bahnhofstraße.', false)]],
        [LESEN_2, 'Neu im Sportverein Grün-Weiß: Laufgruppe für Anfänger! Wir laufen jeden Mittwoch um 18 Uhr im Stadtpark, etwa fünf Kilometer. Für Mitglieder ist das Training kostenlos, Gäste zahlen drei Euro.',
          [['Wann trifft sich die Laufgruppe?', ['Jeden Montag', 'Jeden Mittwoch', 'Jeden Samstag'], 1],
            ['Was kostet das Training für Gäste?', ['Nichts', 'Drei Euro', 'Fünf Euro'], 1]]],
      ],
      hoeren: [
        [HOEREN, 'In der Apotheke', [['Was hat der Mann?', ['Kopfschmerzen', 'Husten', 'Bauchschmerzen'], 1], ['Wie oft soll er den Saft nehmen?', ['Einmal am Tag', 'Zweimal am Tag', 'Dreimal am Tag'], 2]]],
        [HOEREN, 'Ein Anruf beim Fitnessstudio', [['Was möchte die Frau?', ['Einen Kurs buchen', 'Ihren Vertrag kündigen', 'Eine Trainerin sprechen'], 0], ['Wann beginnt der Kurs?', ['Heute', 'Morgen', 'Nächste Woche'], 2]]],
      ],
      schreiben: 'Sie sind krank und können am Samstag nicht zum Tennis kommen. Schreiben Sie Ihrem Freund Max eine E-Mail (etwa 50 Wörter).\n- Was haben Sie?\n- Was sagt der Arzt?\n- Schlagen Sie einen neuen Termin vor.\n[fr] Écrivez à votre ami Max (environ 50 mots) : ce que vous avez, ce que dit le médecin, une nouvelle date.',
      sprechen: [
        ['Fragen zur Person', 'Stellen Sie Fragen zu den Themen Sport, Essen und Gesundheit und beantworten Sie die Fragen Ihres Partners. [fr] Posez des questions sur le sport, l’alimentation et la santé, et répondez à celles de votre partenaire.'],
        ['Über das eigene Leben erzählen', 'Erzählen Sie: Was machen Sie für Ihre Gesundheit? [fr] Racontez ce que vous faites pour votre santé.'],
      ],
    },
  ],
};

interface BankQuestion { id: string; prompt: string; options: { id: string; label: string }[]; answer: string }
interface BankPart {
  id: string; section: Section; teil: number; competence: string; mode: 'closed' | 'written' | 'oral'; title: string; instructions: string;
  instructionsDe?: string; maxPoints: number; questions: BankQuestion[]; criteria: { id: string; label: string; maxPoints: number }[];
  placements: { assetId: string; assetVersion: number; usage: 'audio' | 'illustration'; alt: string | null; caption: string | null; decorative: boolean; questionId: string | null; optionId: string | null }[];
}
interface SectionDef { section: Section; label: string; minutes: number; maxPoints: number; passPercent: number; strategies: string }
interface Variant { number: number; label: string; title: string; description: string; sections: SectionDef[]; parts: BankPart[] }

const WRITING_CRITERIA = [{ id: 'aufgabe', label: 'Erfüllung der Aufgabe', maxPoints: 8 }, { id: 'wortschatz', label: 'Wortschatz', maxPoints: 6 },
  { id: 'grammatik', label: 'Grammatik und Rechtschreibung', maxPoints: 6 }];
const SPEAKING_CRITERIA = [{ id: 'aufgabe', label: 'Erfüllung der Aufgabe', maxPoints: 4 }, { id: 'aussprache', label: 'Aussprache', maxPoints: 3 },
  { id: 'sprache', label: 'Wortschatz und Grammatik', maxPoints: 3 }];
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

function buildVariant(level: string, number: number, source: VariantSource): Variant {
  const key = `${level.toLowerCase()}-${number}`;
  const closed = (section: Section, teil: number, title: string, instructions: string, questions: Q[], text: string | null, caption: string | null): BankPart => {
    const id = `${key}-${section}-${teil}`;
    // Comme l'import (EVO-128) : consigne française, paragraphe de tête allemand à part (instructionsDe).
    const consigne = germanLeadFields(text ? `${instructions}\n\n${text}` : instructions);
    return {
      id, section, teil, competence: COMPETENCES[section], mode: 'closed', title,
      instructions: consigne.fr, ...(consigne.de ? { instructionsDe: consigne.de } : {}),
      maxPoints: questions.length * POINTS_PER_QUESTION, criteria: [],
      questions: questions.map(([prompt, options, answer], index) => ({
        id: `q${index + 1}`, prompt, options: options.map((label, position) => ({ id: 'abc'[position], label })), answer: 'abc'[answer],
      })),
      placements: caption ? [{ assetId: `${id}-audio`, assetVersion: 1, usage: 'audio', alt: null, caption, decorative: false, questionId: null, optionId: null }] : [],
    };
  };
  const parts: BankPart[] = [
    ...source.lesen.map(([instructions, text, questions], index) => closed('lesen', index + 1, LESEN_TITLES[index] ?? 'Texte', instructions, questions, text, null)),
    ...source.hoeren.map(([instructions, caption, questions], index) => closed('hoeren', index + 1, caption, instructions, questions, null, caption)),
    { id: `${key}-schreiben-1`, section: 'schreiben', teil: 1, competence: COMPETENCES.schreiben, mode: 'written', title: level === 'A1' ? 'Eine Nachricht schreiben' : 'Eine E-Mail schreiben',
      instructions: source.schreiben, maxPoints: sum(WRITING_CRITERIA.map((item) => item.maxPoints)), questions: [], criteria: WRITING_CRITERIA, placements: [] },
    ...source.sprechen.map(([title, instructions], index): BankPart => ({
      id: `${key}-sprechen-${index + 1}`, section: 'sprechen', teil: index + 1, competence: COMPETENCES.sprechen, mode: 'oral',
      title, instructions, maxPoints: sum(SPEAKING_CRITERIA.map((item) => item.maxPoints)),
      questions: [], criteria: SPEAKING_CRITERIA, placements: [],
    })),
  ];
  return {
    number, label: source.title, title: `Examen de passage ${level} · ${source.title}`, description: `Thème : ${source.theme}.`,
    sections: SECTIONS.map((section) => ({
      section, label: SECTION_LABELS[section], minutes: MINUTES[level][section],
      maxPoints: sum(parts.filter((part) => part.section === section).map((part) => part.maxPoints)), passPercent: PASS_PERCENT, strategies: STRATEGIES[section],
    })),
    parts,
  };
}

const BANKS: Record<string, Variant[]> = Object.fromEntries(Object.entries(SOURCES).map(([level, sources]) => [level,
  sources.map((source, index) => buildVariant(level, index + 1, source))]));
const VERSION_IDS: Record<string, string> = { A1: 'e0000000-0000-4000-8000-0000000000a1', A2: 'e0000000-0000-4000-8000-0000000000a2' };

// ---------------------------------------------------------------------------------------------------------------------
// État
// ---------------------------------------------------------------------------------------------------------------------

/** État d'une épreuve, comme le service (ExamRules) : `startBy` (limite pour commencer une épreuve prête), réouverture, fermeture. */
interface SectionRec {
  section: Section; minutes: number; status: Status; startBy: string | null; startedAt: string | null; deadline: string | null; submittedAt: string | null;
  extraMinutes: number; reopenedAt: string | null; reopenReason: string | null; closedAt: string | null;
}
const freshSection = (section: Section, minutes: number, status: Status, startBy: string | null): SectionRec => ({
  section, minutes, status, startBy, startedAt: null, deadline: null, submittedAt: null, extraMinutes: 0, reopenedAt: null, reopenReason: null, closedAt: null,
});
interface ResultRec {
  percent: number; decision: 'validated' | 'to_consolidate'; gradedAt: string; feedback: string | null; comments: Record<string, string>;
  scores: Record<string, { points: number; max: number; percent: number }>;
  sectionScores: { section: Section; points: number; max: number; percent: number; passed: boolean; parts: { id: string; title: string; teil: number; points: number; max: number; percent: number }[] }[];
  review: { activityId: string; title: string; moduleTitle: string }[];
  points: Record<string, Record<string, number>>;
}
interface AttemptRec {
  id: string; enrollmentId: string; learnerId: string; levelCode: string; number: number; status: 'in_progress' | 'submitted' | 'graded';
  versionId: string; variant: number; sections: SectionRec[]; answers: Record<string, Record<string, string>>; texts: Record<string, string>;
  recordings: { partId: string; productionId: string; mimeType: string }[]; reservations: { id: string; partId: string; mimeType: string }[];
  startedAt: string; submittedAt: string | null; dueAt: string | null; result: ResultRec | null; retakeAfter: string | null;
  reopenings: { section: Section; extraMinutes: number; reason: string; by: string; at: string }[];
}
interface BankRec { versionId: string; number: number; status: 'draft' | 'published' | 'retired'; publishedAt: string | null; retiredAt: string | null; updatedAt: string }
interface ExamState { banks: Record<string, BankRec>; attempts: AttemptRec[] }

const iso = (ms: number) => new Date(ms).toISOString();
const ms = (value: string) => new Date(value).getTime();
const keyOf = (attempt: { levelCode: string; variant: number }) => `${attempt.levelCode.toLowerCase()}-${attempt.variant}`;
const variantOf = (attempt: AttemptRec) => BANKS[attempt.levelCode][attempt.variant - 1];
const percentOf = (points: number, max: number) => (max ? Math.round((points / max) * 100) : 0);

function examState(): ExamState {
  return extensionState<ExamState>('mock-exams', () => {
    const created = `${addDays(today(), -40)}T08:00:00.000Z`;
    const data: ExamState = {
      banks: Object.fromEntries(Object.keys(BANKS).map((level) => [level, { versionId: VERSION_IDS[level], number: 1, status: 'published', publishedAt: created, retiredAt: null, updatedAt: created }])),
      attempts: [],
    };
    seedAwa(data);
    seedYanis(data);
    return data;
  });
}

/**
 * Yanis (A1, suivi par Marie Weber) : sujet B remis il y a deux jours, compréhensions justes, écrit et oral déposés ; la
 * copie attend un correcteur indépendant (droit `certificates.grade`), jamais son professeur référent. Réussie, elle
 * délivre le certificat LinguaKarl A1 (mock-certificates).
 */
function seedYanis(data: ExamState) {
  const path = state().paths.find((item) => item.learnerId === IDS.yanis);
  const step = path?.steps.find((item) => item.status === 'active' && item.levelCode === 'A1');
  if (!path || !step?.enrollmentId) return;
  const day = (offset: number, hour: number) => `${addDays(today(), offset)}T${String(hour).padStart(2, '0')}:00:00.000Z`;
  const variant = BANKS.A1[1];
  const attempt: AttemptRec = {
    id: EXAM_IDS.yanis, enrollmentId: step.enrollmentId, learnerId: IDS.yanis, levelCode: 'A1', number: 1, status: 'submitted', versionId: VERSION_IDS.A1, variant: 2,
    sections: SECTIONS.map((section, index) => {
      const startedAt = section === 'sprechen' ? day(-2, 16) : day(-3, 9 + index);
      const minutes = MINUTES.A1[section];
      return { ...freshSection(section, minutes, 'done', null), startedAt, deadline: iso(ms(startedAt) + minutes * 60_000), submittedAt: iso(ms(startedAt) + (minutes - 3) * 60_000) };
    }),
    answers: {}, texts: {}, recordings: [], reservations: [], startedAt: day(-3, 9), submittedAt: day(-2, 16), dueAt: day(2, 16), result: null, retakeAfter: null, reopenings: [],
  };
  for (const part of variant.parts.filter((item) => item.mode === 'closed')) {
    attempt.answers[part.id] = Object.fromEntries(part.questions.map((question) => [question.id, question.answer]));
  }
  for (const part of variant.parts.filter((item) => item.mode === 'written')) {
    attempt.texts[part.id] = 'Hallo Tim,\nam Samstag habe ich Geburtstag. Ich mache eine Party bei mir zu Hause, um 19 Uhr. Kannst du kommen? Bitte bring Musik mit!\nViele Grüße\nYanis';
  }
  for (const part of variant.parts.filter((item) => item.mode === 'oral')) attempt.recordings.push({ partId: part.id, productionId: newId(), mimeType: 'audio/webm' });
  data.attempts.push(attempt);
  step.goalStatus = 'awaiting_grading';
}
/** Copies d'exemple à identifiant fixe (recettes). */
export const EXAM_IDS = { yanis: 'e5a00000-0000-4000-8000-000000000a01' } as const;

/** Awa (A2) : sujet A passé, Hören sous le seuil ; corrigé il y a trois jours, nouvel essai dans quatre jours. */
function seedAwa(data: ExamState) {
  const path = state().paths.find((item) => item.learnerId === IDS.awa);
  const step = path?.steps.find((item) => item.status === 'active' && item.levelCode === 'A2');
  if (!path || !step?.enrollmentId) return;
  const day = (offset: number, hour: number) => `${addDays(today(), offset)}T${String(hour).padStart(2, '0')}:00:00.000Z`;
  const variant = BANKS.A2[0];
  const attempt: AttemptRec = {
    id: newId(), enrollmentId: step.enrollmentId, learnerId: IDS.awa, levelCode: 'A2', number: 1, status: 'submitted', versionId: VERSION_IDS.A2, variant: 1,
    sections: SECTIONS.map((section, index) => {
      const startedAt = section === 'sprechen' ? day(-5, 9) : day(-6, 8 + index);
      const minutes = MINUTES.A2[section];
      return { ...freshSection(section, minutes, 'done', null), startedAt, deadline: iso(ms(startedAt) + minutes * 60_000), submittedAt: iso(ms(startedAt) + (minutes - 4) * 60_000) };
    }),
    answers: {}, texts: {}, recordings: [], reservations: [], startedAt: day(-6, 8), submittedAt: day(-5, 9), dueAt: day(1, 11), result: null, retakeAfter: null, reopenings: [],
  };
  // Lesen : tout juste ; Hören : une seule bonne réponse sur quatre.
  for (const part of variant.parts.filter((item) => item.mode === 'closed')) {
    attempt.answers[part.id] = Object.fromEntries(part.questions.map((question, index) => [question.id,
      part.section === 'lesen' || (part.teil === 1 && index === 0) ? question.answer : question.options.find((option) => option.id !== question.answer)?.id ?? 'a']));
  }
  attempt.texts[`${keyOf(attempt)}-schreiben-1`] = 'Liebe Kolleginnen und Kollegen,\nnächsten Freitag hat Jana Geburtstag. Wir feiern um 15 Uhr im Besprechungsraum. Ich möchte zusammen ein Buch und Blumen kaufen. Wer kann einen Kuchen mitbringen? Bitte antwortet mir bis Mittwoch.\nViele Grüße\nAwa';
  for (const part of variant.parts.filter((item) => item.mode === 'oral')) attempt.recordings.push({ partId: part.id, productionId: newId(), mimeType: 'audio/webm' });
  data.attempts.push(attempt);
  grade(attempt, {
    [`${keyOf(attempt)}-schreiben-1`]: { points: { aufgabe: 7, wortschatz: 5, grammatik: 4 }, comment: 'Tous les points de la consigne sont traités. Attention à la place du verbe après « dann ».' },
    [`${keyOf(attempt)}-sprechen-1`]: { points: { aufgabe: 3, aussprache: 2, sprache: 2 }, comment: '' },
    [`${keyOf(attempt)}-sprechen-2`]: { points: { aufgabe: 3, aussprache: 2, sprache: 2 }, comment: '' },
  }, 'L’écrit et l’oral sont solides. L’écoute reste à travailler : réécoutez les documents des modules et entraînez-vous aux annonces.', day(-3, 10));
  step.goalStatus = 'to_consolidate';
  step.finalDecision = 'to_consolidate';
}

// ---------------------------------------------------------------------------------------------------------------------
// Règles
// ---------------------------------------------------------------------------------------------------------------------

function pathOf(enrollmentId: string): { path: PathRec; step: StepRec } {
  const path = state().paths.find((item) => item.steps.some((step) => step.enrollmentId === enrollmentId));
  const step = path?.steps.find((item) => item.enrollmentId === enrollmentId);
  if (!path || !step) throw notFound('Inscription introuvable.');
  return { path, step };
}
const publishedBank = (level: string) => {
  const bank = examState().banks[level];
  return bank?.status === 'published' && BANKS[level] ? bank : null;
};
const sectionOf = (attempt: AttemptRec, section: string) => {
  const found = attempt.sections.find((item) => item.section === section);
  if (!found) throw notFound('Épreuve inconnue.');
  return found;
};
const started = (attempt: AttemptRec) => attempt.sections.some((section) => section.startedAt);
const canStaff = (actor: UserRec, learnerId: string) => isReferent(actor, learnerById(learnerId)) || (actor.permissions.includes('correction') && actor.role !== 'learner');
const longDay = (value: string) => new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(value));

const closedAtOf = (section: SectionRec) => {
  const submitted = section.submittedAt ? ms(section.submittedAt) : null;
  const expired = section.closedAt ? ms(section.closedAt) : null;
  if (submitted === null) return expired;
  return expired !== null && expired > submitted ? expired : submitted;
};
function submitAttempt(attempt: AttemptRec) {
  if (attempt.status !== 'in_progress') return;
  attempt.status = 'submitted';
  attempt.submittedAt = now();
  const { step } = pathOf(attempt.enrollmentId);
  step.goalStatus = 'awaiting_grading';
}
function close(attempt: AttemptRec, section: SectionRec, at: string) {
  section.status = 'done';
  section.submittedAt = at;
  section.startBy = null;
  settle(attempt);
}
/**
 * Fait avancer les épreuves jusqu'à maintenant, comme le service (ExamRules.refresh) : une épreuve échue se ferme après le
 * délai de grâce ; l'épreuve écrite suivante, prête et pas commencée à la fin de la pause, commence seule ; Sprechen non
 * commencée dans les 7 jours, ou une épreuve rouverte non reprise, se ferme ; la première épreuve verrouillée devient prête
 * quand la précédente se ferme (pause de 10 minutes, 7 jours avant Sprechen). Toutes fermées : la tentative est remise.
 */
function settle(attempt: AttemptRec) {
  if (attempt.status !== 'in_progress') return;
  const current = Date.now();
  let progress = true;
  while (progress) {
    progress = false;
    for (const [index, section] of attempt.sections.entries()) {
      if (section.status === 'running' && section.deadline) {
        const grace = section.section === 'sprechen' ? RECORDING_GRACE_MS : ANSWER_GRACE_MS;
        if (current > ms(section.deadline) + grace) {
          Object.assign(section, { status: 'done', submittedAt: section.deadline, startBy: null });
          progress = true;
        }
      } else if (section.status === 'ready' && section.startBy && current > ms(section.startBy)) {
        const startBy = section.startBy;
        if (section.reopenedAt && section.submittedAt) Object.assign(section, { status: 'done', closedAt: startBy, startBy: null });
        else if (section.section === 'sprechen' || section.reopenedAt) Object.assign(section, { status: 'done', submittedAt: startBy, startBy: null });
        else if (index > 0) Object.assign(section, { status: 'running', startedAt: startBy, deadline: iso(ms(startBy) + section.minutes * 60_000), startBy: null });
        else continue;
        progress = true;
      }
    }
    if (!progress && !attempt.sections.some((section) => section.status === 'ready' || section.status === 'running')) {
      const closedAt = Math.max(...attempt.sections.filter((section) => section.status === 'done').map((section) => closedAtOf(section) ?? 0));
      const locked = attempt.sections.find((section) => section.status === 'locked');
      if (locked && closedAt > 0) {
        Object.assign(locked, { status: 'ready', startBy: iso(closedAt + (locked.section === 'sprechen' ? WINDOW_MS : BREAK_MS)) });
        if (locked.section === 'sprechen') attempt.dueAt = locked.startBy;
        progress = true;
      }
    }
  }
  if (attempt.sections.every((section) => section.status === 'done')) submitAttempt(attempt);
}

/** Correction : questions fermées (5 points chacune), grilles des productions, décision par épreuve. */
function grade(attempt: AttemptRec, given: Record<string, { points?: Record<string, number>; comment?: string }>, feedback: string | null, at = now()) {
  const variant = variantOf(attempt);
  const partScore = (part: BankPart) => {
    if (part.mode === 'closed') {
      const correct = part.questions.filter((question) => attempt.answers[part.id]?.[question.id] === question.answer).length;
      return { points: correct * POINTS_PER_QUESTION, max: part.maxPoints };
    }
    const missing = part.mode === 'written' ? !attempt.texts[part.id]?.trim() : !attempt.recordings.some((item) => item.partId === part.id);
    const points = missing ? 0 : sum(part.criteria.map((criterion) => Math.min(criterion.maxPoints, Math.max(0, Math.round(Number(given[part.id]?.points?.[criterion.id] ?? 0))))));
    return { points, max: part.maxPoints };
  };
  const sectionScores = variant.sections.map((def) => {
    const parts = variant.parts.filter((part) => part.section === def.section).map((part) => {
      const score = partScore(part);
      return { id: part.id, title: part.title, teil: part.teil, ...score, percent: percentOf(score.points, score.max) };
    });
    const points = sum(parts.map((part) => part.points));
    const max = sum(parts.map((part) => part.max));
    const percent = percentOf(points, max);
    return { section: def.section, points, max, percent, passed: percent >= def.passPercent, parts };
  });
  const points = sum(sectionScores.map((score) => score.points));
  const max = sum(sectionScores.map((score) => score.max));
  const decision = sectionScores.every((score) => score.passed) ? 'validated' as const : 'to_consolidate' as const;
  // Activités du cours à revoir : celles des compétences des épreuves échouées.
  const failed = new Set(sectionScores.filter((score) => !score.passed).map((score) => COMPETENCES[score.section]));
  const content = levelContent(attempt.levelCode);
  const review = !content ? [] : content.modules.flatMap((module) => module.activities.filter(([, kind, , , competences]) => kind === 'exercise'
    && competences.some((competence) => failed.has(competence))).map(([activityId, , title]) => ({ activityId, title, moduleTitle: module.title }))).slice(0, 4);
  attempt.status = 'graded';
  attempt.result = {
    percent: percentOf(points, max), decision, gradedAt: at, feedback: feedback?.trim() || null,
    comments: Object.fromEntries(Object.entries(given).filter(([, value]) => value.comment?.trim()).map(([partId, value]) => [partId, (value.comment ?? '').trim()])),
    scores: Object.fromEntries(sectionScores.map((score) => [COMPETENCES[score.section], { points: score.points, max: score.max, percent: score.percent }])),
    sectionScores, review,
    points: Object.fromEntries(Object.entries(given).map(([partId, value]) => [partId, value.points ?? {}])),
  };
  attempt.retakeAfter = decision === 'to_consolidate' ? iso(ms(at) + RETAKE_DAYS * DAY_MS) : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Vues
// ---------------------------------------------------------------------------------------------------------------------

/** Son muet de quelques secondes : les documents sonores ne sont pas servis par le simulateur. */
let silence: string | null | undefined;
function silentAudio(): string | null {
  if (silence !== undefined) return silence;
  if (typeof URL === 'undefined' || typeof Blob === 'undefined' || !('createObjectURL' in URL)) return (silence = null);
  const rate = 8000;
  const size = rate * 3;
  const bytes = new Uint8Array(44 + size);
  const view = new DataView(bytes.buffer);
  const text = (offset: number, value: string) => [...value].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + size, true); text(8, 'WAVE'); text(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true);
  view.setUint32(28, rate, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true); text(36, 'data'); view.setUint32(40, size, true);
  bytes.fill(128, 44);
  return (silence = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' })));
}

const servedPart = (part: BankPart) => ({
  id: part.id, section: part.section, teil: part.teil, competence: part.competence, mode: part.mode, title: part.title, instructions: part.instructions,
  maxPoints: part.maxPoints, criteria: part.criteria, placements: part.placements,
  questions: part.questions.map(({ id, prompt, options }) => ({ id, prompt, options })),
});

function attemptView(attempt: AttemptRec, actor: UserRec) {
  settle(attempt);
  const variant = variantOf(attempt);
  const learner = actor.id === attempt.learnerId;
  const staff = !learner;
  const running = attempt.sections.find((section) => section.status === 'running');
  // L'élève ne reçoit que les parties de l'épreuve en cours ; l'équipe, toute la copie.
  const parts = staff ? variant.parts : running ? variant.parts.filter((part) => part.section === running.section) : [];
  const ids = new Set(parts.map((part) => part.id));
  const pick = <T>(record: Record<string, T>) => Object.fromEntries(Object.entries(record).filter(([partId]) => ids.has(partId)));
  const audio = silentAudio() ?? '';
  const closed = staff && attempt.status !== 'in_progress' ? Object.fromEntries(variant.parts.filter((part) => part.mode === 'closed').map((part) => {
    const correct = part.questions.filter((question) => attempt.answers[part.id]?.[question.id] === question.answer).length;
    const points = correct * POINTS_PER_QUESTION;
    return [part.id, { points, max: part.maxPoints, percent: percentOf(points, part.maxPoints) }];
  })) : null;
  const scores = new Map((attempt.result?.sectionScores ?? []).map((score) => [score.section, score]));
  const result = attempt.result ? {
    scores: attempt.result.scores, percent: attempt.result.percent, decision: attempt.result.decision, review: attempt.result.review,
    feedback: attempt.result.feedback, comments: attempt.result.comments, gradedAt: attempt.result.gradedAt, sectionScores: attempt.result.sectionScores,
  } : null;
  return {
    id: attempt.id, enrollmentId: attempt.enrollmentId, learnerId: attempt.learnerId, kind: 'final', number: attempt.number, status: attempt.status,
    rule: 'passage', variantLabel: variant.label,
    definition: {
      title: `Examen de passage ${attempt.levelCode}`,
      description: 'Quatre épreuves chronométrées : Lesen, Hören et Schreiben d’une traite, puis Sprechen dans les sept jours.',
      passPercent: PASS_PERCENT, levelCode: attempt.levelCode, sections: variant.sections,
      // Hören servi à l'élève : deux écoutes par son, comptées par média.
      parts: parts.map((part) => (learner && part.section === 'hoeren' ? { ...servedPart(part), maxPlays: MAX_PLAYS } : servedPart(part))),
    },
    // Épreuves servies : libellé, points et seuil ; scores après la correction seulement ; motif de réouverture pour l'équipe.
    sections: attempt.sections.map((section) => {
      const def = variant.sections.find((item) => item.section === section.section);
      const score = scores.get(section.section);
      const { reopenReason, ...rest } = section;
      return { ...rest, label: def?.label ?? section.section, maxPoints: def?.maxPoints ?? 0, passPercent: def?.passPercent ?? PASS_PERCENT,
        ...(learner ? {} : { reopenReason }),
        ...(attempt.status === 'graded' && score ? { points: score.points, max: score.max, percent: score.percent, passed: score.passed, parts: score.parts } : {}) };
    }),
    answers: pick(attempt.answers), texts: pick(attempt.texts),
    recordings: attempt.recordings.filter((item) => ids.has(item.partId)).map((item) => ({ ...item, url: audio || null })),
    media: Object.fromEntries(parts.flatMap((part) => part.placements).map((placement) => [`${placement.assetId}@${placement.assetVersion}`, audio])),
    closedScores: closed, dueAt: attempt.dueAt, startedAt: attempt.startedAt, submittedAt: attempt.submittedAt, onTime: true,
    canGrade: attempt.status === 'submitted' && staff && canStaff(actor, attempt.learnerId),
    result, retakeAfter: attempt.retakeAfter,
  };
}
const summaryOf = (attempt: AttemptRec) => ({
  id: attempt.id, kind: 'final', number: attempt.number, status: attempt.status, title: `Examen de passage ${attempt.levelCode}`, startedAt: attempt.startedAt,
  submittedAt: attempt.submittedAt, dueAt: attempt.dueAt, gradedAt: attempt.result?.gradedAt ?? null, onTime: true, percent: attempt.result?.percent ?? null,
  decision: attempt.result?.decision ?? null, rule: 'passage', variantLabel: variantOf(attempt).label, retakeAfter: attempt.retakeAfter,
  sectionScores: attempt.status === 'graded' ? attempt.result?.sectionScores ?? null : null,
});

function findAttempt(actor: UserRec, id: string) {
  const attempt = examState().attempts.find((item) => item.id === id);
  if (attempt) readable(actor, attempt.learnerId);
  return attempt;
}
function ownAttempt(actor: UserRec, id: string) {
  const attempt = findAttempt(actor, id);
  if (!attempt) throw notFound('Tentative introuvable.');
  if (attempt.learnerId !== actor.id) throw forbidden('Seul l’élève passe son examen.');
  settle(attempt);
  return attempt;
}

// ---------------------------------------------------------------------------------------------------------------------
// Ouverture et tirage
// ---------------------------------------------------------------------------------------------------------------------

function openPassage({ actor, body, next }: Context) {
  if (body.kind !== 'final' || typeof body.enrollmentId !== 'string') return next();
  const { path, step } = pathOf(body.enrollmentId);
  const bank = publishedBank(step.levelCode);
  if (!bank) return next();
  if (actor.role !== 'learner' || path.learnerId !== actor.id) throw forbidden('Cette action est réservée à l’élève du parcours.');
  const data = examState();
  const mine = data.attempts.filter((item) => item.enrollmentId === body.enrollmentId).sort((a, b) => b.number - a.number);
  mine.forEach(settle);
  const open = mine.find((item) => item.status === 'in_progress');
  if (open) return attemptView(open, actor);
  const latest = mine[0];
  if (latest?.status === 'submitted') throw conflict('Votre copie attend sa correction : le résultat s’affichera ici.');
  if (latest?.result?.decision === 'validated') throw conflict('Ce niveau est déjà validé.');
  if (step.status !== 'active') throw conflict('Ce niveau est terminé.');
  if (latest?.retakeAfter && Date.now() < ms(latest.retakeAfter)) throw conflict(`Nouvel essai possible à partir du ${longDay(latest.retakeAfter)}.`);
  // Sujets jamais commencés par l'élève (tous parcours) ; tous passés : le plus ancien après 30 jours.
  const variants = BANKS[step.levelCode];
  const history = data.attempts.filter((item) => item.learnerId === actor.id && item.levelCode === step.levelCode && started(item));
  const fresh = variants.filter((variant) => !history.some((item) => item.variant === variant.number));
  let variant = fresh.length ? fresh[Math.floor(Math.random() * fresh.length)] : undefined;
  if (!variant) {
    const lastUse = (number: number) => Math.max(...history.filter((item) => item.variant === number).map((item) => ms(item.startedAt)));
    const oldest = [...variants].sort((a, b) => lastUse(a.number) - lastUse(b.number))[0];
    if (oldest && Date.now() - lastUse(oldest.number) >= REUSE_AFTER_DAYS * DAY_MS) variant = oldest;
  }
  if (!variant) throw conflict('Vous avez déjà passé les trois sujets de ce niveau : votre professeur vous indiquera la suite.');
  const finals = state().exams.filter((exam) => exam.enrollmentId === body.enrollmentId && exam.kind === 'final').length;
  const attempt: AttemptRec = {
    id: newId(), enrollmentId: body.enrollmentId, learnerId: actor.id, levelCode: step.levelCode, number: finals + mine.length + 1, status: 'in_progress',
    versionId: bank.versionId, variant: variant.number,
    sections: variant.sections.map((def, index) => freshSection(def.section, def.minutes, index === 0 ? 'ready' : 'locked', index === 0 ? iso(Date.now() + WINDOW_MS) : null)),
    answers: {}, texts: {}, recordings: [], reservations: [], startedAt: now(), submittedAt: null, dueAt: null, result: null, retakeAfter: null, reopenings: [],
  };
  data.attempts.push(attempt);
  return { status: 201, body: attemptView(attempt, actor) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Épreuves
// ---------------------------------------------------------------------------------------------------------------------

function startSection(actor: UserRec, id: string, name: string) {
  const attempt = ownAttempt(actor, id);
  const section = sectionOf(attempt, name);
  if (attempt.status !== 'in_progress') throw conflict('Cette tentative est déjà remise.');
  if (section.status === 'running') throw conflict('Cette épreuve est déjà commencée.');
  if (section.status === 'done') throw conflict('Cette épreuve est déjà remise.');
  if (section.status === 'locked') throw conflict('Cette épreuve n’est pas encore ouverte : terminez d’abord la précédente.');
  if (section.startBy && Date.now() > ms(section.startBy)) throw conflict('Le délai pour commencer cette épreuve est passé : rouvrez l’examen.');
  // Épreuve rouverte : les minutes accordées ; ses réponses sont gardées.
  const minutes = section.reopenedAt ? section.extraMinutes : section.minutes;
  section.status = 'running';
  section.startedAt ??= now();
  section.deadline = iso(Date.now() + minutes * 60_000);
  section.submittedAt = null;
  section.startBy = null;
  return attemptView(attempt, actor);
}

function submitSection(actor: UserRec, id: string, name: string) {
  const attempt = ownAttempt(actor, id);
  const section = sectionOf(attempt, name);
  if (section.status === 'done') return attemptView(attempt, actor);
  if (section.status !== 'running') throw conflict('Cette épreuve n’est pas commencée.');
  close(attempt, section, section.deadline && Date.now() > ms(section.deadline) ? section.deadline : now());
  return attemptView(attempt, actor);
}

function reopenSection(actor: UserRec, id: string, name: string, body: Json) {
  const attempt = findAttempt(actor, id);
  if (!attempt) throw notFound('Tentative introuvable.');
  if (actor.role === 'learner' || !isReferent(actor, learnerById(attempt.learnerId))) throw forbidden('La réouverture revient au professeur référent ou à l’administration.');
  const extra = Number(body.extraMinutes);
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (!Number.isInteger(extra) || extra < 1 || extra > 30) throw invalid('Accordez de 1 à 30 minutes.');
  if (!reason || reason.length > 500) throw invalid('Indiquez l’incident en 500 caractères au plus.');
  settle(attempt);
  if (attempt.status === 'graded') throw conflict('Cette tentative est déjà corrigée.');
  const section = sectionOf(attempt, name);
  if (section.status !== 'done') throw conflict('Seule une épreuve terminée se rouvre.');
  if (section.reopenedAt) throw conflict('Cette épreuve a déjà été rouverte une fois.');
  const after = attempt.sections.slice(attempt.sections.indexOf(section) + 1);
  if (after.some((item) => item.startedAt || item.status === 'done')) throw conflict('Une épreuve suivante est déjà commencée : celle-ci ne se rouvre plus.');
  // L'épreuve repasse « prête » : l'élève la relance dans les 7 jours avec les minutes accordées ; la suite se reverrouille.
  Object.assign(section, { status: 'ready', startBy: iso(Date.now() + WINDOW_MS), extraMinutes: extra, reopenedAt: now(), reopenReason: reason, closedAt: null });
  for (const item of after) Object.assign(item, { status: 'locked', startBy: null });
  attempt.reopenings.push({ section: section.section, extraMinutes: extra, reason, by: actor.id, at: now() });
  if (attempt.status === 'submitted') {
    attempt.status = 'in_progress';
    attempt.submittedAt = null;
    pathOf(attempt.enrollmentId).step.goalStatus = 'active';
  }
  return attemptView(attempt, actor);
}

function saveAnswers(actor: UserRec, id: string, body: Json) {
  const attempt = ownAttempt(actor, id);
  if (attempt.status !== 'in_progress') throw conflict('Cet examen n’est plus modifiable.');
  const running = attempt.sections.find((section) => section.status === 'running');
  if (!running?.deadline || Date.now() > ms(running.deadline) + ANSWER_GRACE_MS) throw conflict('Le temps de cette épreuve est écoulé : vos réponses enregistrées ont été remises.');
  const allowed = new Set(variantOf(attempt).parts.filter((part) => part.section === running.section).map((part) => part.id));
  const answers = (typeof body.answers === 'object' && body.answers ? body.answers : {}) as Record<string, Record<string, string>>;
  const texts = (typeof body.texts === 'object' && body.texts ? body.texts : {}) as Record<string, string>;
  const foreign = [...Object.keys(answers), ...Object.keys(texts)].find((partId) => !allowed.has(partId)
    && JSON.stringify(answers[partId] ?? texts[partId]) !== JSON.stringify(attempt.answers[partId] ?? attempt.texts[partId]));
  if (foreign) throw conflict('Cette partie appartient à une autre épreuve : elle ne se modifie plus.');
  for (const partId of allowed) {
    if (answers[partId]) attempt.answers[partId] = { ...answers[partId] };
    if (typeof texts[partId] === 'string') attempt.texts[partId] = texts[partId].slice(0, 8000);
  }
  return attemptView(attempt, actor);
}

function reserveRecording(actor: UserRec, id: string, body: Json) {
  const attempt = ownAttempt(actor, id);
  const part = variantOf(attempt).parts.find((item) => item.id === body.partId);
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

async function gradeAttempt({ actor, params, body, request }: Context, attempt: AttemptRec) {
  settle(attempt);
  if (!canStaff(actor, attempt.learnerId)) throw forbidden('Correction réservée au professeur référent, au correcteur ou à l’administration.');
  if (attempt.status !== 'submitted') throw conflict('Cette copie n’attend pas de correction.');
  const given = (typeof body.parts === 'object' && body.parts ? body.parts : {}) as Record<string, { points?: Record<string, number>; comment?: string }>;
  for (const part of variantOf(attempt).parts.filter((item) => item.mode !== 'closed')) {
    const present = part.mode === 'written' ? Boolean(attempt.texts[part.id]?.trim()) : attempt.recordings.some((item) => item.partId === part.id);
    if (present && part.criteria.some((criterion) => typeof given[part.id]?.points?.[criterion.id] !== 'number')) {
      throw invalid(`Notez chaque critère de « ${part.title} ».`);
    }
  }
  grade(attempt, given, typeof body.feedback === 'string' ? body.feedback : null);
  const { path, step } = pathOf(attempt.enrollmentId);
  const decision = attempt.result?.decision ?? 'to_consolidate';
  step.goalStatus = decision;
  step.finalDecision = decision;
  // Réussite : le niveau suivant s'ouvre (ou le parcours se termine au dernier niveau) ; échec : le niveau reste ouvert.
  if (decision === 'validated' && step.status === 'active') {
    const hasNext = path.steps.some((item) => item.status === 'planned');
    if (hasNext) await request(`/learning/paths/${path.id}/advance`, { method: 'POST', body: {} });
    else {
      step.status = 'completed';
      step.completedAt = now();
      path.status = 'completed';
      path.endedAt = now();
    }
  }
  void params;
  return attemptView(attempt, actor);
}

// ---------------------------------------------------------------------------------------------------------------------
// Catalogue : genre `exam`
// ---------------------------------------------------------------------------------------------------------------------

interface CatalogueLevelRow { id: string; code: string; title: string; versions: Json[] }
const bankLevelOf = (versionId: string) => Object.keys(VERSION_IDS).find((level) => VERSION_IDS[level] === versionId);
function requireCatalogue(actor: UserRec) {
  if (actor.role !== 'admin' && !actor.permissions.includes('catalogue')) throw forbidden('Le catalogue est réservé aux éditeurs.');
}
const versionSummary = (level: string) => {
  const bank = examState().banks[level];
  return { id: bank.versionId, number: bank.number, status: bank.status, publishedAt: bank.publishedAt, retiredAt: bank.retiredAt, updatedAt: bank.updatedAt, kind: 'exam' };
};
async function versionDoc({ actor, request }: Context, level: string) {
  requireCatalogue(actor);
  const levels = await request<CatalogueLevelRow[]>('/catalogue/levels');
  const row = levels.find((item) => item.code === level);
  const bank = examState().banks[level];
  const settings = levelContent(level)?.settings ?? { reviewMinutes: 10, midtermMinutes: 30, finalMinutes: 60, passPercent: PASS_PERCENT };
  return {
    id: bank.versionId, levelId: row?.id ?? level, levelCode: level, levelTitle: row?.title ?? `Allemand ${level}`, number: bank.number, status: bank.status,
    publishedAt: bank.publishedAt, updatedAt: bank.updatedAt, kind: 'exam', settings, diagnostic: null, modules: [], assessments: [],
    variants: BANKS[level].map((variant) => ({
      number: variant.number, label: variant.label, title: variant.title, description: variant.description, sections: variant.sections,
      parts: variant.parts.map((part) => ({ ...servedPart(part), questions: part.questions.map((question) => ({
        id: question.id, prompt: question.prompt, options: question.options.map((option) => ({ ...option, correct: option.id === question.answer })),
      })) })),
    })),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------------------------------------------------

const EXAM = `^/assessments/exams/${UUID}`;
const SECTION = '(lesen|hoeren|schreiben|sprechen)';
const mineOr = (context: Context, run: (attempt: AttemptRec) => unknown) => {
  const attempt = findAttempt(context.actor, context.params[0]);
  return attempt ? run(attempt) : context.next();
};

export const examRoutes: Route[] = [
  // Données de départ posées avant toute lecture (statut d'Awa dans les listes).
  ['GET', /^\/(learning|tracking|assessments)\//, ({ next }) => { examState(); return next(); }],

  ['POST', /^\/assessments\/exams$/, openPassage],
  ['GET', /^\/assessments\/exams$/, async ({ actor, query, next }) => {
    const enrollmentId = query.get('enrollmentId') ?? '';
    const base = await next() as { number: number }[];
    const mine = examState().attempts.filter((item) => item.enrollmentId === enrollmentId);
    if (mine.length) readable(actor, mine[0].learnerId);
    mine.forEach(settle);
    return [...base, ...mine.map(summaryOf)].sort((a, b) => b.number - a.number);
  }],
  ['GET', new RegExp(`${EXAM}$`), (context) => mineOr(context, (attempt) => attemptView(attempt, context.actor))],
  ['PUT', new RegExp(`${EXAM}/answers$`), (context) => mineOr(context, () => saveAnswers(context.actor, context.params[0], context.body))],
  ['POST', new RegExp(`${EXAM}/submit$`), (context) => mineOr(context, (attempt) => {
    if (attempt.status !== 'in_progress') return attemptView(attempt, context.actor);
    throw conflict('L’examen de passage se remet épreuve par épreuve.');
  })],
  ['POST', new RegExp(`${EXAM}/sections/${SECTION}/start$`), ({ actor, params }) => startSection(actor, params[0], params[1])],
  ['POST', new RegExp(`${EXAM}/sections/${SECTION}/submit$`), ({ actor, params }) => submitSection(actor, params[0], params[1])],
  ['POST', new RegExp(`${EXAM}/sections/${SECTION}/reopen$`), ({ actor, params, body }) => reopenSection(actor, params[0], params[1], body)],
  ['POST', new RegExp(`${EXAM}/recordings$`), (context) => mineOr(context, () => reserveRecording(context.actor, context.params[0], context.body))],
  ['POST', new RegExp(`${EXAM}/recordings/${UUID}/finalize$`), (context) => mineOr(context, () => finalizeRecording(context.actor, context.params[0], context.params[1]))],
  ['POST', new RegExp(`${EXAM}/grading$`), (context) => mineOr(context, (attempt) => gradeAttempt(context, attempt))],
  ['GET', /^\/assessments\/grading$/, async ({ actor, next }) => {
    const base = await next() as Json[];
    const mine = examState().attempts.filter((item) => { settle(item); return item.status === 'submitted' && canStaff(actor, item.learnerId); });
    return [...base, ...mine.map((item) => ({
      id: item.id, learnerId: item.learnerId, learnerName: userById(item.learnerId)?.displayName ?? 'Élève', kind: 'final', number: item.number,
      levelCode: item.levelCode, title: `Examen de passage ${item.levelCode}`, submittedAt: item.submittedAt, dueAt: item.dueAt, onTime: true,
      rule: 'passage', variantLabel: variantOf(item).label,
    }))];
  }],

  // Parcours : l'élève n'ouvre pas seul le niveau suivant tant que l'examen de passage n'est pas réussi (Q11).
  ['POST', new RegExp(`^/learning/paths/${UUID}/advance$`), ({ actor, params, next }) => {
    const path = state().paths.find((item) => item.id === params[0]);
    if (path && actor.id === path.learnerId && blocked(path)) throw conflict('Le niveau suivant s’ouvre après la réussite de l’examen de passage.');
    return next();
  }],
  ['GET', /^\/learning\/path$/, async ({ actor, next }) => {
    const view = await next() as { id: string; learnerId: string; permissions: { canAdvance: boolean } } | null;
    const path = view ? state().paths.find((item) => item.id === view.id) : undefined;
    if (view && path && actor.id === view.learnerId && blocked(path)) view.permissions = { ...view.permissions, canAdvance: false };
    return view;
  }],

  // Éditeur du catalogue : versions `exam` (lecture des sujets, contrôles, publication, retrait).
  ['GET', /^\/catalogue\/levels$/, async ({ next }) => {
    const levels = await next() as CatalogueLevelRow[];
    return levels.map((level) => (BANKS[level.code] ? { ...level, versions: [...level.versions, versionSummary(level.code)] } : level));
  }],
  ['GET', new RegExp(`^/catalogue/versions/${UUID}$`), (context) => {
    const level = bankLevelOf(context.params[0]);
    return level ? versionDoc(context, level) : context.next();
  }],
  ['GET', new RegExp(`^/catalogue/versions/${UUID}/checks$`), (context) => {
    const level = bankLevelOf(context.params[0]);
    if (!level) return context.next();
    requireCatalogue(context.actor);
    return { publishable: BANKS[level].length >= 3, issues: [] };
  }],
  ['POST', new RegExp(`^/catalogue/versions/${UUID}/(publish|retire)$`), (context) => {
    const level = bankLevelOf(context.params[0]);
    if (!level) return context.next();
    requireCatalogue(context.actor);
    const bank = examState().banks[level];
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

/** Niveau en cours d'un parcours dont l'examen de passage a une tentative non réussie. */
function blocked(path: PathRec) {
  const step = path.steps.find((item) => item.status === 'active');
  if (!step?.enrollmentId) return false;
  const attempts = examState().attempts.filter((item) => item.enrollmentId === step.enrollmentId).sort((a, b) => b.number - a.number);
  return Boolean(publishedBank(step.levelCode)) && attempts[0]?.result?.decision !== 'validated';
}

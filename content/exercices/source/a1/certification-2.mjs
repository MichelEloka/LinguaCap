// Certification A1 · modèle 2 « Familie, Freunde und Arbeit » (lot R7, EVO-045). Même structure et même difficulté que le
// modèle 1 (format public des épreuves de type Goethe-Zertifikat A1, telc Deutsch A1, ÖSD A1 imité), autres situations :
// famille, loisirs, travail, logement. Contenus originaux ; aucun sujet ni Modellsatz lu ni repris (Q18, Q23).
import {
  GRILLES, MENTION_CERTIFICATION, adapte, choice, epreuve, image, lignes, paragraphes, pause, richtigFalsch, son, support, thema,
} from '../../lib.mjs';

// --- Lesen ---------------------------------------------------------------------------------------------------------------

const NACHRICHT_JAN = ['Hallo Karin,', 'ich bin heute krank und komme nicht ins Büro. Ich habe Kopfschmerzen und Husten. Um zehn Uhr '
  + 'habe ich einen Termin mit Herrn Wolf. Kannst du ihn bitte anrufen? Seine Telefonnummer ist auf meinem Schreibtisch. Morgen '
  + 'bin ich wieder da.', 'Danke und viele Grüße', 'Jan'];
const EINLADUNG_MILA = ['Liebe Familie, liebe Freunde,', 'unsere Tochter Mila wird am 3. Oktober ein Jahr alt! Das möchten wir '
  + 'feiern: am Sonntag, 5. Oktober, um 15 Uhr bei uns zu Hause, Ringstraße 8. Es gibt Kaffee und Kuchen. Bitte schreibt uns bis '
  + 'Mittwoch: Kommt ihr?', 'Viele Grüße', 'Anna und Ben'];

const SCHILDER = [
  { key: 'a1-c2-lesen-3-zahnarzt', title: 'Zahnarztpraxis Dr. Ulrich', icon: 'map-pin',
    lines: ['Wir haben eine neue Adresse!', 'Ab 1. März finden Sie uns am Marktplatz 7, 2. Stock.', 'Unsere Telefonnummer bleibt gleich.'],
    alt: 'Affiche d’un cabinet dentaire : nouvelle adresse à partir du 1er mars, Marktplatz 7, deuxième étage ; le numéro de téléphone ne change pas.' },
  { key: 'a1-c2-lesen-3-buero', title: 'Büro der Sprachschule', icon: 'door-closed',
    lines: ['Heute Nachmittag ist das Büro geschlossen.', 'Morgen sind wir ab 8 Uhr wieder für Sie da.'],
    alt: 'Panneau sur la porte du bureau de l’école de langues : fermé cet après-midi, de nouveau ouvert demain à partir de 8 heures.' },
  { key: 'a1-c2-lesen-3-hallenbad', title: 'Hallenbad Ost', icon: 'waves',
    lines: ['Mittwoch von 8 bis 13 Uhr: nur für Schulklassen.', 'Ab 13 Uhr: für alle.'],
    alt: 'Panneau de la piscine Est : le mercredi de 8 h à 13 h, réservée aux classes ; à partir de 13 h, ouverte à tous.' },
  { key: 'a1-c2-lesen-3-mittagessen', title: 'Mittagessen heute', icon: 'soup',
    lines: ['Gemüsesuppe mit Brot: 5,50 Euro', 'Ein Kaffee zur Suppe: gratis!'],
    alt: 'Ardoise d’un restaurant : soupe de légumes avec du pain à 5,50 euros ; un café offert avec la soupe.' },
  { key: 'a1-c2-lesen-3-zug', title: 'Information', icon: 'train-front',
    lines: ['Dieser Zug fährt nicht weiter.', 'Bitte alle aussteigen!'],
    alt: 'Écran dans un train : ce train ne va pas plus loin, tous les voyageurs doivent descendre.' },
];
const schildText = (schild, index) => lignes(`SCHILD ${index + 1}`, `${schild.title} · ${schild.lines.join(' ')}`);

// --- Hören ---------------------------------------------------------------------------------------------------------------

const GESPRAECHE = [
  ['a1-c2-hoeren-1-geburtstag', 'Kurzes Gespräch 1 · Geburtstage', [
    ['mann3', 'Maria, wann hast du Geburtstag?', 'Ali'], pause(0.5),
    ['frau', 'Am zwölften Juni. Und du, Ali?', 'Maria'], pause(0.5),
    ['mann3', 'Ich habe im Juli Geburtstag, am zwanzigsten Juli.', 'Ali'], pause(0.5),
    ['frau', 'Toll, dann feiern wir im Sommer zweimal!', 'Maria'],
  ]],
  ['a1-c2-hoeren-1-fruehstueck', 'Kurzes Gespräch 2 · Das Frühstück', [
    ['frau2', 'Peter, was isst du am Morgen?', 'Hanna'], pause(0.5),
    ['mann2', 'Am Morgen? Nicht viel. Ich trinke einen Kaffee und esse einen Apfel.', 'Peter'], pause(0.5),
    ['frau2', 'Kein Brötchen? Kein Ei?', 'Hanna'], pause(0.5),
    ['mann2', 'Nein. Am Morgen habe ich keinen Hunger.', 'Peter'],
  ]],
  ['a1-c2-hoeren-1-kinder', 'Kurzes Gespräch 3 · Kinder', [
    ['mann', 'Haben Sie Kinder, Frau Arslan?', 'Herr Weiß'], pause(0.5),
    ['frau3', 'Ja, drei. Zwei Söhne und eine Tochter.', 'Frau Arslan'], pause(0.5),
    ['mann', 'Und wie alt sind sie?', 'Herr Weiß'], pause(0.5),
    ['frau3', 'Die Söhne sind zehn und acht, und die Tochter ist fünf.', 'Frau Arslan'],
  ]],
  ['a1-c2-hoeren-1-beruf', 'Kurzes Gespräch 4 · Der Beruf', [
    ['frau', 'Sind Sie Lehrer, Herr Schulz?', 'Frau Roth'], pause(0.5),
    ['mann2', 'Nein, ich bin Busfahrer. Meine Frau ist Lehrerin.', 'Herr Schulz'], pause(0.5),
    ['frau', 'Und fahren Sie gern Bus?', 'Frau Roth'], pause(0.5),
    ['mann2', 'Ja, sehr gern!', 'Herr Schulz'],
  ]],
  ['a1-c2-hoeren-1-handy', 'Kurzes Gespräch 5 · Wo ist das Handy?', [
    ['mann3', 'Wo ist mein Handy? Ist es in der Tasche?', 'Tim'], pause(0.5),
    ['frau2', 'Nein, in der Tasche ist es nicht. Im Bad ist es auch nicht.', 'Eva'], pause(0.5),
    ['mann3', 'Hm. Ah, hier ist es! In der Küche.', 'Tim'],
  ]],
  ['a1-c2-hoeren-1-rad', 'Kurzes Gespräch 6 · Eine Radtour', [
    ['frau3', 'Fahren wir am Samstag Rad?', 'Jana'], pause(0.5),
    ['mann', 'Am Samstag regnet es leider. Aber am Sonntag scheint die Sonne.', 'Paul'], pause(0.5),
    ['frau3', 'Gut, dann fahren wir am Sonntag. Um zehn Uhr?', 'Jana'], pause(0.5),
    ['mann', 'Ja, um zehn. Das passt.', 'Paul'],
  ]],
];

const DURCHSAGEN = [
  ['a1-c2-hoeren-2-kaufhaus', 'Durchsage 1 · Im Kaufhaus', [
    ['sprecher', 'Liebe Kundinnen und Kunden! Unser Kaufhaus schließt heute schon um achtzehn Uhr. '
      + 'Morgen sind wir wieder ab neun Uhr für Sie da.'],
  ]],
  ['a1-c2-hoeren-2-bus', 'Durchsage 2 · Im Bus', [
    ['sprecherin', 'Liebe Fahrgäste! Die Linie zwölf fährt heute nicht zum Bahnhof. '
      + 'Zum Bahnhof fahren Sie bitte mit der Linie acht. Vielen Dank.'],
  ]],
  ['a1-c2-hoeren-2-fest', 'Durchsage 3 · Im Radio', [
    ['sprecher', 'Am Samstag ist im Stadtpark ein großes Familienfest. Es beginnt um elf Uhr. Es gibt Musik, Spiele und Essen. '
      + 'Kinder bezahlen nichts, Erwachsene bezahlen drei Euro.'],
  ]],
  ['a1-c2-hoeren-2-praxis', 'Durchsage 4 · Am Telefon der Praxis', [
    ['sprecherin', 'Guten Tag, Sie sind bei der Praxis Doktor Brandt. Die Praxis ist jetzt geschlossen. Unsere Öffnungszeiten: '
      + 'Montag bis Freitag von acht bis zwölf Uhr, und am Donnerstag auch von fünfzehn bis achtzehn Uhr.'],
  ]],
];

const ANRUFE = [
  ['a1-c2-hoeren-3-ole', 'Nachricht 1 · Ole ruft an', [
    ['mann', 'Hallo Sina, hier ist Ole. Ich kaufe heute für die Party ein. Brot und Käse habe ich schon. '
      + 'Kannst du bitte noch Obst und Saft kaufen? Danke, bis heute Abend!', 'Ole'],
  ]],
  ['a1-c2-hoeren-3-firma', 'Nachricht 2 · Eine Firma ruft an', [
    ['frau', 'Guten Tag, Herr Demir, hier ist Frau Bauer von der Firma Kessler. Sie beginnen am Montag bei uns. '
      + 'Bitte kommen Sie um halb acht ins Büro, Zimmer zwölf. Bis Montag!', 'Frau Bauer'],
  ]],
  ['a1-c2-hoeren-3-clara', 'Nachricht 3 · Clara ruft ihre Mutter an', [
    ['frau2', 'Hallo Mama, hier ist Clara. Ich komme heute nicht zum Abendessen nach Hause. Ich lerne mit Tim in der Bibliothek, '
      + 'und dann esse ich bei Tim. Ich komme um zehn Uhr. Tschüs!', 'Clara'],
  ]],
  ['a1-c2-hoeren-3-fahrrad', 'Nachricht 4 · Der Fahrradladen ruft an', [
    ['mann2', 'Guten Tag, Herr Lee, hier ist der Fahrradladen Speiche. Ihr Fahrrad ist fertig. Sie können es heute bis neunzehn Uhr '
      + 'abholen. Das macht fünfunddreißig Euro.', 'Fahrradladen'],
  ]],
  ['a1-c2-hoeren-3-lisa', 'Nachricht 5 · Lisa ruft an', [
    ['frau3', 'Hallo Mehmet, hier ist Lisa. Wir spielen am Freitag um fünf Uhr Fußball im Park. Kommst du auch? '
      + 'Und am Samstag gehen wir dann ins Kino. Ruf mich bitte an!', 'Lisa'],
  ]],
];

const hoerSupports = (list) => list.map(([key], index) => support(key, { questionId: `q${index + 1}` }));
const hoerMedia = (list) => list.map(([key, title, script]) => son(key, title, script));

// --- Schreiben -----------------------------------------------------------------------------------------------------------

const MEI = 'Mei Chen wohnt mit ihrem Mann und ihrem Sohn Leo in Freiburg, Gartenstraße 4, 79100 Freiburg. Leo ist sieben Jahre alt. '
  + 'Er kann noch nicht schwimmen und möchte es lernen. Von Montag bis Freitag hat Leo Schule und am Nachmittag Fußball. '
  + 'Er hat nur am Samstag Zeit. Meis Handynummer ist 0176 5544321.';

export default {
  model: 2,
  title: 'Familie, Freunde und Arbeit',
  objective: 'Modèle 2 « Familie, Freunde und Arbeit » : s’entraîner aux quatre épreuves d’une certification de niveau A1 (Lesen, '
    + `Hören, Schreiben, Sprechen), avec durées, barème et seuil indicatifs. ${MENTION_CERTIFICATION}`,
  passPercent: 60,
  sections: [
    epreuve('lesen', {
      minutes: 25,
      strategies: lignes(
        '• Lisez d’abord la consigne, puis les affirmations ou les situations : elles disent ce qu’il faut chercher.',
        '• Cherchez les mots-clés : un nom, une date, une heure, un prix. Vous n’avez pas besoin de comprendre tous les mots.',
        '• Vrai ou faux : comparez mot à mot ; un seul détail différent (un autre jour, une autre personne) et l’affirmation est fausse.',
        '• Gérez le temps : 8 minutes environ par partie ; gardez 2 minutes à la fin pour vérifier vos réponses.',
        '• Mots utiles des annonces : sucht, nur, ab, bis, gratis, neue Adresse, geschlossen, für alle.'),
      parts: [
        {
          teil: 1, title: 'Zwei Nachrichten', estimatedMinutes: 8, tags: [thema('arbeit'), thema('familie')],
          lesson: { description: paragraphes(
            'Lisez les deux textes. Les affirmations 1 à 5 sont-elles vraies (Richtig) ou fausses (Falsch) ?',
            lignes('TEXT 1 · NACHRICHT', ...NACHRICHT_JAN),
            lignes('TEXT 2 · EINLADUNG', ...EINLADUNG_MILA)) },
          questions: [
            richtigFalsch('q1', 'Text 1 · Jan arbeitet heute nicht im Büro.', 'richtig',
              'Jan écrit : « ich bin heute krank und komme nicht ins Büro ».'),
            richtigFalsch('q2', 'Text 1 · Jan hat am Nachmittag einen Termin mit Herrn Wolf.', 'falsch',
              'Le rendez-vous est le matin : « Um zehn Uhr habe ich einen Termin mit Herrn Wolf. »'),
            richtigFalsch('q3', 'Text 1 · Karin findet die Telefonnummer von Herrn Wolf auf Jans Schreibtisch.', 'richtig',
              '« Seine Telefonnummer ist auf meinem Schreibtisch. »'),
            richtigFalsch('q4', 'Text 2 · Das Fest für Mila ist am 3. Oktober.', 'falsch',
              'Mila a un an le 3 octobre, mais la fête a lieu « am Sonntag, 5. Oktober, um 15 Uhr ».'),
            richtigFalsch('q5', 'Text 2 · Anna und Ben möchten bis Mittwoch eine Antwort.', 'richtig',
              '« Bitte schreibt uns bis Mittwoch: Kommt ihr? »'),
          ],
        },
        {
          teil: 2, title: 'Wo finden Sie Informationen?', estimatedMinutes: 9, tags: [thema('arbeit'), thema('freizeit')],
          lesson: { description: lignes(
            'Lisez les situations 1 à 5 et les trois petites annonces de chaque situation.',
            'Quelle annonce convient ? Choisissez a, b ou c.') },
          questions: [
            choice('q1', 'Sie suchen eine Arbeit. Sie haben nur am Wochenende Zeit. Welche Anzeige passt?', [
              ['Bäckerei Krüger sucht Verkäufer/-in · Samstag und Sonntag, 6–12 Uhr', true],
              ['Firma Brandt sucht Fahrer/-in · Montag bis Freitag, 8–17 Uhr'],
              ['Buchladen Lesezeit sucht Verkäufer/-in · Montag bis Freitag, 14–19 Uhr'],
            ], 'Seule la boulangerie Krüger cherche quelqu’un le week-end (« Samstag und Sonntag »). Les deux autres postes sont du lundi au vendredi.'),
            choice('q2', 'Sie möchten am Sonntag mit Ihren Kindern etwas machen. Wo finden Sie Informationen?', [
              ['Tanzkurs ab 18 Jahren · Sonntag, 19–21 Uhr'],
              ['Malkurs für Kinder im Museum · Montag bis Freitag, 15 Uhr'],
              ['Kino am Markt · Sonntag 11 Uhr: Kinderfilm, Kinder 4 Euro', true],
            ], 'Le cinéma propose un film pour enfants le dimanche. Le cours de danse est réservé aux plus de 18 ans ; le cours de peinture n’a lieu qu’en semaine.'),
            choice('q3', 'Sie möchten am Abend mit Freunden essen gehen. Sie essen kein Fleisch. Wohin gehen Sie?', [
              ['Restaurant Adler · Fleisch und Fisch · täglich 12–22 Uhr'],
              ['Restaurant Grün · nur Gemüse, Nudeln und Salat · bis 23 Uhr', true],
              ['Café Mai · Frühstück und Kuchen · täglich 8–17 Uhr'],
            ], 'Le restaurant Grün ne sert que des légumes, des pâtes et de la salade, et il est ouvert le soir. Adler sert de la viande ; le café Mai ferme à 17 heures.'),
            choice('q4', 'Sie suchen ein Geschenk für Ihre Schwester. Sie liest sehr gern. Wo kaufen Sie das Geschenk?', [
              ['Blumen Lotte · Blumen für jedes Fest · Montag bis Samstag'],
              ['Buchladen Lesezeit · neue Bücher und Kalender · Montag bis Samstag', true],
              ['Sport Kraft · Fahrräder und Bälle · Montag bis Samstag'],
            ], 'Votre sœur aime lire : la librairie Lesezeit vend des livres. Les fleurs et le magasin de sport ne correspondent pas à ce goût.'),
            choice('q5', 'Sie suchen eine Wohnung mit Balkon. Welche Anzeige passt?', [
              ['2 Zimmer, Küche, Bad, 3. Stock, ohne Balkon, 550 Euro'],
              ['3 Zimmer, Küche, Bad, Garten, kein Balkon, 800 Euro'],
              ['1 Zimmer, Küche, Bad, großer Balkon, 450 Euro', true],
            ], 'Seul l’appartement d’une pièce a un balcon (« großer Balkon »). Les deux autres annonces disent « ohne Balkon » et « kein Balkon ».'),
          ],
        },
        {
          teil: 3, title: 'Schilder und Aushänge', estimatedMinutes: 8, tags: [thema('stadt'), thema('sante')],
          lesson: { description: paragraphes(
            'Lisez les cinq panneaux et les affirmations. Vrai (Richtig) ou faux (Falsch) ?',
            ...SCHILDER.map(schildText)) },
          questions: [
            richtigFalsch('q1', 'Schild 1 · Ab März ist die Zahnarztpraxis am Marktplatz.', 'richtig',
              '« Ab 1. März finden Sie uns am Marktplatz 7. » Seul le numéro de téléphone ne change pas.'),
            richtigFalsch('q2', 'Schild 2 · Sie können heute um 15 Uhr ins Büro gehen.', 'falsch',
              'Le bureau est fermé cet après-midi (« Heute Nachmittag ist das Büro geschlossen ») ; il rouvre demain à 8 heures.'),
            richtigFalsch('q3', 'Schild 3 · Am Mittwoch um 10 Uhr können alle im Hallenbad schwimmen.', 'falsch',
              'Le mercredi de 8 h à 13 h, la piscine est réservée aux classes ; elle est ouverte à tous à partir de 13 heures.'),
            richtigFalsch('q4', 'Schild 4 · Zur Suppe gibt es heute einen Kaffee. Er kostet nichts.', 'richtig',
              '« Ein Kaffee zur Suppe: gratis! » : gratis veut dire que le café ne coûte rien.'),
            richtigFalsch('q5', 'Schild 5 · Mit diesem Zug können Sie weiterfahren.', 'falsch',
              '« Dieser Zug fährt nicht weiter. Bitte alle aussteigen! » : il faut descendre.'),
          ],
          placements: SCHILDER.map((schild, index) => support(schild.key, { questionId: `q${index + 1}` })),
        },
      ],
    }),
    epreuve('hoeren', {
      minutes: 20,
      strategies: lignes(
        '• Lisez la question et les réponses avant d’écouter : cherchez ce qui change d’une réponse à l’autre (un jour, un nombre, un lieu).',
        '• À l’examen, les parties 1 et 3 s’entendent deux fois, la partie 2 une seule fois : dans l’application, essayez de répondre après une seule écoute.',
        '• Attention : on entend souvent plusieurs réponses possibles ; écoutez jusqu’au bout, la dernière information compte.',
        '• Pour les nombres, écoutez bien la fin : vierzehn (14) et vierzig (40), dreizehn (13) et dreißig (30).',
        '• Ne restez pas bloqué : choisissez une réponse et passez à la question suivante.'),
      parts: [
        {
          teil: 1, title: 'Kurze Gespräche', estimatedMinutes: 7, tags: [thema('familie'), thema('alltag')],
          lesson: { description: lignes('Vous entendez six petites conversations. Pour chaque conversation, lisez la question, puis écoutez.',
            'Choisissez la bonne réponse : a, b ou c. À l’examen, vous entendez chaque conversation deux fois.') },
          questions: [
            choice('q1', 'Wann hat Maria Geburtstag?', [['Am 12. Juni', true], ['Am 20. Juni'], ['Am 12. Juli']],
              'Maria : « Am zwölften Juni. » Le 20 juillet, c’est l’anniversaire d’Ali.'),
            choice('q2', 'Was isst Peter am Morgen?', [['Ein Brötchen mit Käse'], ['Ein Ei und Brot'], ['Einen Apfel', true]],
              'Peter : « Ich trinke einen Kaffee und esse einen Apfel. » Il ne mange ni petit pain ni œuf.'),
            choice('q3', 'Wie viele Kinder hat Frau Arslan?', [['Zwei'], ['Drei', true], ['Fünf']],
              'Elle a trois enfants : « zwei Söhne und eine Tochter ». Cinq est l’âge de sa fille.'),
            choice('q4', 'Was ist Herr Schulz von Beruf?', [['Lehrer'], ['Verkäufer'], ['Busfahrer', true]],
              '« Ich bin Busfahrer. » C’est sa femme qui est enseignante.'),
            choice('q5', 'Wo ist das Handy?', [['In der Tasche'], ['In der Küche', true], ['Im Bad']],
              'Le téléphone n’est ni dans le sac ni dans la salle de bains : « Ah, hier ist es! In der Küche. »'),
            choice('q6', 'Wann fahren Jana und Paul Rad?', [['Am Sonntag', true], ['Am Samstag'], ['Heute']],
              'Samedi, il pleut ; ils partent dimanche à dix heures (« dann fahren wir am Sonntag »).'),
          ],
          placements: hoerSupports(GESPRAECHE),
        },
        {
          teil: 2, title: 'Durchsagen', estimatedMinutes: 5, tags: [thema('stadt'), thema('transports')],
          lesson: { description: lignes('Vous entendez quatre annonces. Lisez d’abord l’affirmation, puis écoutez.',
            'Vrai (Richtig) ou faux (Falsch) ? À l’examen, vous entendez chaque annonce une seule fois.') },
          questions: [
            richtigFalsch('q1', 'Das Kaufhaus ist heute bis 20 Uhr geöffnet.', 'falsch',
              '« Unser Kaufhaus schließt heute schon um achtzehn Uhr. »'),
            richtigFalsch('q2', 'Mit der Linie 8 kommen Sie heute zum Bahnhof.', 'richtig',
              'La ligne 12 ne va pas à la gare aujourd’hui : « Zum Bahnhof fahren Sie bitte mit der Linie acht. »'),
            richtigFalsch('q3', 'Kinder bezahlen beim Familienfest drei Euro.', 'falsch',
              '« Kinder bezahlen nichts, Erwachsene bezahlen drei Euro. »'),
            richtigFalsch('q4', 'Am Donnerstag ist die Praxis auch am Nachmittag geöffnet.', 'richtig',
              '« … und am Donnerstag auch von fünfzehn bis achtzehn Uhr. »'),
          ],
          placements: hoerSupports(DURCHSAGEN),
        },
        {
          teil: 3, title: 'Nachrichten am Telefon', estimatedMinutes: 8, tags: [thema('arbeit'), thema('freizeit')],
          lesson: { description: lignes('Vous entendez cinq messages sur un répondeur. Lisez la question, puis écoutez.',
            'Choisissez la bonne réponse : a, b ou c. À l’examen, vous entendez chaque message deux fois.') },
          questions: [
            choice('q1', 'Was kauft Sina?', [['Brot und Käse'], ['Obst und Saft', true], ['Kuchen und Kaffee']],
              'Ole a déjà le pain et le fromage ; il demande : « Kannst du bitte noch Obst und Saft kaufen? »'),
            choice('q2', 'Wann beginnt Herr Demir am Montag?', [['Um 7.30 Uhr', true], ['Um 8.30 Uhr'], ['Um 12.00 Uhr']],
              '« Bitte kommen Sie um halb acht ins Büro », soit 7 h 30. Douze est le numéro du bureau, pas l’heure.'),
            choice('q3', 'Wo isst Clara heute Abend?', [['Zu Hause'], ['In der Bibliothek'], ['Bei Tim', true]],
              'Clara étudie à la bibliothèque, « und dann esse ich bei Tim ». Elle ne dîne pas à la maison.'),
            choice('q4', 'Wie viel bezahlt Herr Lee?', [['19 Euro'], ['35 Euro', true], ['53 Euro']],
              '« Das macht fünfunddreißig Euro. » Dix-neuf heures est l’heure de fermeture du magasin.'),
            choice('q5', 'Was macht Lisa am Freitag?', [['Sie spielt Fußball.', true], ['Sie geht ins Kino.'], ['Sie geht schwimmen.']],
              '« Wir spielen am Freitag um fünf Uhr Fußball im Park. » Le cinéma, c’est samedi.'),
          ],
          placements: hoerSupports(ANRUFE),
        },
      ],
    }),
    epreuve('schreiben', {
      minutes: 20,
      strategies: lignes(
        '• Teil 1 : lisez le formulaire, puis cherchez chaque information dans le texte. Recopiez exactement les nombres (âge, code postal, téléphone).',
        '• Une case oui ou non, ou un choix entre deux jours ? Écrivez seulement le mot qui convient.',
        '• Teil 2 : écrivez sur les trois points ; une question simple suffit pour demander une information (« Wann …? », « Wie viel …? »).',
        '• Registre poli : Sehr geehrte Damen und Herren, … Mit freundlichen Grüßen ; utilisez Sie et Ihr.',
        '• Relisez : verbe en deuxième position, infinitif à la fin après « Können Sie … », majuscule des noms.'),
      parts: [
        {
          teil: 1, kind: 'mission', title: 'Ein Formular ausfüllen', estimatedMinutes: 8, maxPoints: 5, tags: [thema('familie'), thema('zahlen')],
          lesson: { description: paragraphes(
            'Votre amie Mei Chen veut inscrire son fils Leo à un cours de natation. Vous l’aidez à remplir le formulaire. Cinq informations manquent (1 à 5).',
            lignes('TEXT', MEI),
            lignes('FORMULAR · SCHWIMMSCHULE DELFIN · ANMELDUNG KINDERKURS', 'Name: Chen · Vorname: Leo', '(1) Alter: …',
              'Straße, Hausnummer: Gartenstraße 4', '(2) Postleitzahl, Wohnort: …', '(3) Telefon der Eltern: …',
              '(4) Kurstag (Mittwoch oder Samstag): …', '(5) Kann Ihr Kind schon schwimmen? (ja oder nein): …')) },
          mission: {
            oral: null,
            written: { prompt: 'Écrivez les cinq informations manquantes, une par ligne, avec le numéro du champ (par exemple « 1. … »).',
              maxChars: 300, minWords: 5 },
            checklist: ['J’ai écrit cinq informations, une par ligne, avec le numéro du champ.',
              'J’ai recopié les nombres exactement (âge, code postal, téléphone).', 'J’ai répondu par un seul mot aux champs 4 et 5.'],
            criteria: adapte(GRILLES.a1.ecrit, {
              aufgabe: 'Tâche : les cinq informations sont justes et chacune est dans le bon champ',
              wortschatz: 'Mots : jour et réponse écrits correctement (Samstag, nein), ville sans faute',
              strukturen: 'Forme : nombres, code postal et téléphone exacts ; une information par champ' }),
          },
          placements: [support('a1-c2-schreiben-1-formular')],
        },
        {
          teil: 2, kind: 'mission', title: 'Eine Anfrage schreiben', estimatedMinutes: 12, maxPoints: 10, tags: [thema('essen'), thema('montants')],
          lesson: { description: lignes('Vous voulez suivre un cours de cuisine à l’école de cuisine « Kochschule Pfeffer ». Vous ne connaissez personne là-bas.',
            'Vous écrivez un message à l’école.') },
          mission: {
            oral: null,
            written: { prompt: 'Écrivez un message d’environ 30 mots à l’école (registre poli : Sie). Écrivez sur chaque point : '
              + '1) dites pourquoi vous écrivez ; 2) demandez quand le cours a lieu ; 3) demandez combien il coûte.',
            maxChars: 600, minWords: 20 },
            checklist: ['Je commence par « Sehr geehrte Damen und Herren » et je termine par « Mit freundlichen Grüßen » et mon nom.',
              'Je dis que je voudrais suivre un cours de cuisine.', 'Je demande le jour et l’heure du cours.', 'Je demande le prix.'],
            criteria: adapte(GRILLES.a1.ecrit, {
              aufgabe: 'Tâche : raison du message, question sur le jour et l’heure, question sur le prix ; formules polies' }),
          },
        },
      ],
    }),
    epreuve('sprechen', {
      minutes: 15,
      strategies: lignes(
        '• Teil 1 : une phrase par mot-clé suffit (« Ich heiße …. Ich bin … Jahre alt. Ich komme aus … »). Entraînez-vous à épeler votre prénom et à dire votre code postal.',
        '• Teil 2 : avec le mot de la carte, posez une vraie question : W-Frage (« Was …? », « Wann …? ») ou question oui-non (« Machst du gern …? »).',
        '• Teil 3 : demandez poliment (« Kannst du mir bitte … geben? », « Ich möchte bitte … ») et réagissez (« Ja, klar. Hier, bitte. », « Tut mir leid, … »).',
        '• Gérez le temps : à l’examen, chaque partie dure environ 5 minutes ; répondez court et clair.',
        '• Dans l’application : écoutez d’abord le son en entier, puis enregistrez votre réponse en une seule fois.'),
      parts: [
        {
          teil: 1, kind: 'mission', title: 'Sich vorstellen', estimatedMinutes: 5, maxPoints: 3, tags: [thema('hallo'), thema('zahlen')],
          lesson: { description: paragraphes(
            'Écoutez l’examinateur. Ensuite, enregistrez-vous : présentez-vous avec les mots-clés, épelez votre prénom et dites votre code postal (vous pouvez l’inventer).',
            lignes('MOTS-CLÉS', 'Name? · Alter? · Land? · Wohnort? · Sprachen? · Beruf? · Hobby?', 'Vorname buchstabieren · Postleitzahl')) },
          mission: {
            oral: { prompt: 'Présentez-vous en six à huit phrases à partir des mots-clés, épelez votre prénom, puis dites votre code postal.',
              maxSeconds: 90 },
            written: null,
            checklist: ['Je dis mon nom, mon âge, mon pays et ma ville.', 'Je parle de mes langues, de mon métier et d’un loisir.',
              'J’épelle mon prénom lettre par lettre.', 'Je dis un code postal (cinq chiffres).'],
            criteria: adapte(GRILLES.a1.oral, { aufgabe: 'Tâche : les sept mots-clés, le prénom épelé et le code postal' }),
          },
          placements: [support('a1-c2-sprechen-1-pruefung')],
        },
        {
          teil: 2, kind: 'mission', title: 'Fragen stellen und antworten', estimatedMinutes: 5, maxPoints: 6, tags: [thema('freizeit')],
          lesson: { description: paragraphes(
            'Thème : Freizeit (les loisirs). Écoutez les deux questions d’Ines, votre interlocutrice. Ensuite, enregistrez-vous : répondez à ses deux questions, puis posez-lui deux questions avec vos cartes.',
            lignes('VOS CARTES', 'Thema: Freizeit · Sport', 'Thema: Freizeit · Musik')) },
          mission: {
            oral: { prompt: 'Répondez aux deux questions d’Ines par des phrases complètes, puis posez-lui une question avec chacune de vos cartes (Sport, Musik).',
              maxSeconds: 90 },
            written: null,
            checklist: ['Je dis ce que je fais le week-end.', 'Je réponds à la question sur le cinéma.',
              'Je pose une question avec le mot « Sport ».', 'Je pose une question avec le mot « Musik ».'],
            criteria: adapte(GRILLES.a1.oral, { aufgabe: 'Tâche : deux réponses complètes et deux questions justes avec les cartes' }),
          },
          placements: [support('a1-c2-sprechen-2-ines'), support('a1-c2-sprechen-2-karten')],
        },
        {
          teil: 3, kind: 'mission', title: 'Um etwas bitten und reagieren', estimatedMinutes: 5, maxPoints: 6, tags: [thema('essen'), thema('freizeit')],
          lesson: { description: paragraphes(
            'Écoutez Karim, votre interlocuteur : il vous demande deux choses. Ensuite, enregistrez-vous : réagissez à ses deux demandes, puis demandez-lui quelque chose avec chacune de vos deux images.',
            lignes('VOS IMAGES', 'Karte 1 : une tasse de café · Karte 2 : un vélo')) },
          mission: {
            oral: { prompt: 'Réagissez aux deux demandes de Karim, puis formulez une demande polie pour chacune de vos deux images.',
              maxSeconds: 90 },
            written: null,
            checklist: ['Je réagis à la demande d’ouvrir la porte.', 'Je réagis à la demande de téléphone (oui ou non, avec une phrase).',
              'Je demande un café poliment (bitte).', 'Je demande à emprunter le vélo poliment.'],
            criteria: adapte(GRILLES.a1.oral, { aufgabe: 'Tâche : deux réactions adaptées et deux demandes polies et compréhensibles' }),
          },
          placements: [support('a1-c2-sprechen-3-karim'), support('a1-c2-sprechen-3-karten')],
        },
      ],
    }),
  ],
  media: [
    ...SCHILDER.map((schild) => image(schild.key, `Schild · ${schild.title}`, schild.alt,
      { layout: 'document', icon: schild.icon, title: schild.title, lines: schild.lines.map((text) => ({ text })), size: 34, center: true })),
    ...hoerMedia(GESPRAECHE), ...hoerMedia(DURCHSAGEN), ...hoerMedia(ANRUFE),
    image('a1-c2-schreiben-1-formular', 'Formular · Anmeldung Schwimmschule Delfin',
      'Formulaire d’inscription à un cours de natation pour enfants : nom Chen, prénom Leo, rue Gartenstraße 4 ; cinq cases vides '
      + 'numérotées : âge, code postal et ville, téléphone des parents, jour du cours, l’enfant sait-il nager.', {
        layout: 'form', icon: 'waves', title: 'Anmeldung Kinderkurs', subtitle: 'Schwimmschule Delfin',
        fields: [
          { label: 'Name', value: 'Chen' }, { label: 'Vorname', value: 'Leo' },
          { label: 'Alter', note: '1', value: null }, { label: 'Straße, Hausnummer', value: 'Gartenstraße 4' },
          { label: 'Postleitzahl, Wohnort', note: '2', value: null }, { label: 'Telefon der Eltern', note: '3', value: null },
          { label: 'Kurstag: Mittwoch oder Samstag?', note: '4', value: null },
          { label: 'Kann Ihr Kind schon schwimmen? Ja oder nein?', note: '5', value: null, wide: true },
        ], size: 25 }),
    son('a1-c2-sprechen-1-pruefung', 'Sich vorstellen · consigne de l’examinateur', [
      ['sprecher', 'Guten Tag! Wir beginnen mit Teil eins. Bitte stellen Sie sich vor.', 'Prüfer'], pause(1),
      ['sprecher', 'Sagen Sie bitte: Wie heißen Sie? Wie alt sind Sie? Woher kommen Sie? Wo wohnen Sie?', 'Prüfer'], pause(1),
      ['sprecher', 'Welche Sprachen sprechen Sie? Was sind Sie von Beruf? Und was machen Sie gern in Ihrer Freizeit?', 'Prüfer'], pause(1.5),
      ['sprecher', 'Danke. Buchstabieren Sie bitte Ihren Vornamen.', 'Prüfer'], pause(1.5),
      ['sprecher', 'Und wie ist Ihre Postleitzahl?', 'Prüfer'],
    ]),
    son('a1-c2-sprechen-2-ines', 'Fragen stellen und antworten · les questions d’Ines', [
      ['sprecher', 'Teil zwei. Das Thema ist: Freizeit. Ihre Gesprächspartnerin heißt Ines. Hören Sie ihre Fragen und antworten Sie.', 'Prüfer'],
      pause(1),
      ['frau2', 'Was machst du gern am Wochenende?', 'Ines'], pause(3),
      ['frau2', 'Gehst du oft ins Kino?', 'Ines'], pause(3),
      ['sprecher', 'Danke. Jetzt fragen Sie Ines. Ihre Karten sind: Sport und Musik.', 'Prüfer'],
    ]),
    image('a1-c2-sprechen-2-karten', 'Karten · Thema Freizeit',
      'Deux cartes du thème « Freizeit » : la première porte le mot « Sport », la seconde le mot « Musik ».', {
        layout: 'cards', size: 34, cards: [
          { icon: 'volleyball', title: 'Thema: Freizeit', lines: [{ text: 'Sport' }] },
          { icon: 'music', title: 'Thema: Freizeit', lines: [{ text: 'Musik' }] },
        ] }),
    son('a1-c2-sprechen-3-karim', 'Um etwas bitten · les demandes de Karim', [
      ['sprecher', 'Teil drei. Ihr Gesprächspartner heißt Karim. Karim bittet Sie um etwas. Reagieren Sie bitte.', 'Prüfer'], pause(1),
      ['mann3', 'Meine Tasche ist so schwer. Kannst du bitte die Tür aufmachen?', 'Karim'], pause(3),
      ['mann3', 'Kann ich bitte mal dein Handy haben? Ich möchte kurz telefonieren.', 'Karim'], pause(3),
      ['sprecher', 'Danke. Jetzt bitten Sie Karim um etwas. Sehen Sie Ihre zwei Bilder an.', 'Prüfer'],
    ]),
    image('a1-c2-sprechen-3-karten', 'Bildkarten · Um etwas bitten',
      'Deux cartes illustrées : une tasse de café sur la carte 1, un vélo sur la carte 2.', {
        layout: 'grid', items: [{ icon: 'coffee', label: 'Karte 1' }, { icon: 'bike', label: 'Karte 2' }] }),
  ],
};

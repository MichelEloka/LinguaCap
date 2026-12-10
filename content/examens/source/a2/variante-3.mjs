// Examen de passage A2 · variante 3 « Familie, Schule und Feste » (lot R10, EVO-017, plan vague 3 §8.9).
// Structure imposée par _level.mjs (formes parallèles des variantes 1 et 2) ; situations tirées de variantes[3].themes :
// fête de la crèche et de l'école, garde d'enfants, anniversaire et mariage, bibliothèque et devoirs, sortie en famille,
// grands-parents et voisins qui s'entraident. Textes, écoutes et tâches originaux, rédigés pour l'examen (formats publics
// imités, aucun sujet ni Modellsatz officiel lu ou repris) ; aucun sujet ni prénom de dejaPris. Sons : nombres, heures et prix
// écrits comme on les dit.
import { GRILLES, adapte, choice, cles, epreuve, image, lignes, paragraphes, pause, richtigFalsch, son, support } from '../../lib.mjs';

/**
 * Lot G2 : prononciation imposée d’une réplique (say, lu par la synthèse seulement ; texte, transcription et contrôles
 * inchangés) : chaque mot de « graphies » est remplacé par une graphie que la voix lit correctement.
 */
const dit = ([voice, text, name], graphies) => [voice, text, name ?? '', Object.entries(graphies)
  .reduce((say, [mot, graphie]) => say.replace(new RegExp(`(?<!\\p{L})${mot}(?!\\p{L})`, 'gu'), graphie), text)];

const k = cles('a2', 3);

// --- Lesen ---------------------------------------------------------------------------------------------------------------

const ARTIKEL = [
  'Am Samstag hat die Kita „Pusteblume“ ihren 25. Geburtstag gefeiert. Fast 300 Gäste sind gekommen: Kinder, Eltern, Großeltern '
    + 'und auch viele junge Erwachsene, die früher selbst hier im Kindergarten waren. Die Kinder haben auf einer kleinen Bühne Lieder '
    + 'gesungen und einen Tanz gezeigt. Danach gab es ein großes Kuchenbuffet: Die Eltern haben über vierzig Kuchen gebacken. Bei '
    + 'schönem Wetter haben alle bis zum Abend im Garten gefeiert.',
  'Mit dem Verkauf der Kuchen hat die Kita 1.200 Euro verdient. „Davon kaufen wir ein Spielhaus für den Garten“, sagt die Leiterin, '
    + 'Sabine Krämer (61). Für sie war es das letzte große Fest: Im Herbst geht sie in Rente. Thomas Engler (31) war mit seiner '
    + 'Tochter da. „Ich war als Kind selbst drei Jahre hier“, erzählt er. „Und meine alte Erzieherin hat mich sofort erkannt!“',
];

/** Panneau d'orientation d'une bibliothèque municipale (partie 2) : niveau, rayons et services, pictogramme. */
const WEGWEISER = [
  ['3. Stock', 'Lernräume für Gruppen · Computerplätze · Drucker und Kopierer', 'printer'],
  ['2. Stock', 'Romane · Krimis · Sachbücher · Bücher in anderen Sprachen', 'book-open'],
  ['1. Stock', 'Kinder- und Jugendbibliothek: Bilderbücher, Comics, Spiele · Hausaufgabenhilfe', 'puzzle'],
  ['Erdgeschoss', 'Information und Anmeldung · Ausleihe und Rückgabe · Zeitungen und Zeitschriften · Café', 'info'],
  ['Untergeschoss', 'Musik und Filme · Veranstaltungssaal · Garderobe', 'film'],
];

const MAIL = ['Liebe Mareike,', 'du hast nach der Hochzeit von meinem Bruder gefragt. Es war ein wunderschöner Tag! Am Vormittag '
  + 'waren wir nur mit der Familie im Standesamt. Danach haben wir mit achtzig Gästen auf einem Bauernhof gefeiert. Zuerst hat es '
  + 'stark geregnet, aber am Nachmittag ist die Sonne gekommen. Meine Tochter Lotta durfte die Ringe tragen. Sie war so stolz! Am '
  + 'Abend haben wir in einer alten Scheune gegessen und bis drei Uhr nachts getanzt. Am nächsten Tag bin ich erst um elf aufgewacht!',
'In den Sommerferien möchten wir euch endlich besuchen, vom 3. bis zum 6. August. Passt euch das? Wir schlafen im Hotel, das ist '
  + 'kein Problem. Wir möchten auch gern den Hafen sehen. Und die Kinder freuen sich schon sehr auf euren Hund!', 'Liebe Grüße', 'Tanja'];

const ANZEIGEN = [
  ['A', 'Erfahrene Babysitterin (19), Studentin, mit Erste-Hilfe-Kurs. Abends und am Wochenende, 12 Euro pro Stunde. Bitte nach 18 Uhr anrufen.'],
  ['B', 'Kinderflohmarkt in der Turnhalle der Grundschule: Kleidung, Spielsachen, Kinderwagen. Sonntag, 10 bis 13 Uhr. Mit Kaffee und Kuchen.'],
  ['C', 'Hausaufgabenhilfe für Kinder der Klassen 1 bis 4: montags bis donnerstags von 14 bis 16 Uhr in der Stadtbibliothek. Kostenlos!'],
  ['D', 'Partyraum zu vermieten: 60 Quadratmeter, mit Küche und Garten, für Geburtstage und Familienfeste bis 40 Personen. 150 Euro pro Tag.'],
  ['E', 'Ferien auf dem Bauernhof: Tiere füttern, Traktor fahren, im Heu spielen. Für Familien mit Kindern, im Juli und August. Zimmer ab 70 Euro.'],
  ['F', 'Leih-Oma gesucht! Unsere Zwillinge (4) freuen sich auf eine liebe Oma, die einmal pro Woche mit ihnen spielt und ihnen vorliest.'],
];

// --- Hören ---------------------------------------------------------------------------------------------------------------

const ANSAGEN = [
  [k('hoeren', 1, 'kita'), 'Text 1 · Nachricht von der Kita', [
    dit(['frau3', 'Hallo Frau Kaminski, hier ist Ute von der Kita Pusteblume. Ihr Sohn Leon hat seit dem Mittagessen ein bisschen Fieber. '
      + 'Er schläft gerade, es geht ihm nicht schlecht. Aber holen Sie ihn bitte heute schon um vierzehn Uhr ab. Danke schön!', 'Kita'], { Pusteblume: 'Puhste-Bluhme' }),
  ]],
  [k('hoeren', 1, 'schulfest'), 'Text 2 · Information der Schule', [
    dit(['sprecher', 'Liebe Eltern, für unser Schulfest am Freitag suchen wir noch Helfer für den Grill und für die Spiele. Kuchen haben '
      + 'wir schon genug! Bitte tragen Sie sich bis Mittwoch in die Liste vor dem Lehrerzimmer ein. Vielen Dank für Ihre Hilfe!'], { Schulfest: 'Schul-Fest' }),
  ]],
  [k('hoeren', 1, 'zoo'), 'Text 3 · Durchsage im Zoo', [
    ['sprecherin', 'Liebe Besucherinnen und Besucher, um fünfzehn Uhr dreißig füttern wir die Pinguine. Kommen Sie zum Wasserbecken '
      + 'neben dem Eingang Nord! Bitte geben Sie den Tieren selbst kein Futter. Der Zoo schließt heute um achtzehn Uhr.'],
  ]],
  [k('hoeren', 1, 'oma'), 'Text 4 · Nachricht von Oma', [
    ['frau2', 'Hallo Kathrin, hier ist Oma. Am Sonntag habe ich Geburtstag, und es gibt Kaffee und Kuchen. Bringt bitte keine '
      + 'Geschenke mit! Aber könnt ihr ein paar Stühle mitbringen? Ich habe nur sechs. Ich freue '
      + 'mich auf euch. Bis Sonntag, mein Schatz!', 'Oma'],
  ]],
  [k('hoeren', 1, 'vorlesetag'), 'Text 5 · Tipp im Radio', [
    ['sprecherin', 'Ein Tipp für Familien: Am Samstag ist in der Stadtbibliothek Vorlesetag. Von zehn bis zwölf Uhr lesen Großeltern '
      + 'aus dem Stadtteil Geschichten für Kinder ab vier Jahren vor. Der Eintritt kostet nichts, und man muss sich nicht anmelden.'],
  ]],
];

const GEBURTSTAG = [k('hoeren', 2, 'geburtstag'), 'Gespräch · Opas Geburtstag', [
  ['frau', 'Matthias, wir müssen das Fest für Opas siebzigsten Geburtstag planen. Was macht Tante Gabi? Sie backt doch so gern.',
    'Lisa'], pause(0.5),
  ['mann3', 'Dieses Mal nicht, sie hat sich an der Hand verletzt. Gabi schreibt lieber die Einladungen am Computer.', 'Matthias'],
  pause(0.5),
  ['frau', 'Gut, dann backt Mama den Kuchen. Und Onkel Peter?', 'Lisa'], pause(0.5),
  ['mann3', 'Peter hat ein großes Auto. Er holt die Tische und Stühle vom Sportverein.', 'Matthias'], pause(0.5),
  ['frau', 'Und unsere Cousine Hanna? Sie spielt doch Gitarre.', 'Lisa'], pause(0.5),
  ['mann3', 'Genau, Hanna macht die Musik. Und ich mache die Fotos.', 'Matthias'], pause(0.5),
  ['frau', 'Und ich? Soll ich die Getränke kaufen?', 'Lisa'], pause(0.5),
  ['mann3', 'Nein, die Getränke kauft Papa. Du schmückst mit den Kindern den Raum.', 'Matthias'], pause(0.5),
  ['frau', 'Super, dann ist ja alles klar. Opa wird sich bestimmt freuen!', 'Lisa'],
]];

const GESPRAECHE = [
  [k('hoeren', 3, 'babysitter'), 'Gespräch 1 · Am Telefon', [
    ['mann', 'Hallo Josefine, kannst du am Samstagabend auf Mia und Ben aufpassen? Wir gehen ins Theater.', 'Vater'], pause(0.5),
    ['frau2', 'Am Samstag habe ich leider schon etwas vor. Aber am Freitagabend hätte ich Zeit.', 'Josefine'], pause(0.5),
    ['mann', 'Schade, die Karten sind für Samstag. Dann frage ich meine Schwester.', 'Vater'],
  ]],
  [k('hoeren', 3, 'elterngespraech'), 'Gespräch 2 · In der Schule', [
    ['frau3', 'Ihr Sohn ist ein guter Schüler, Herr Demir. Nur in Englisch hat er im Moment Probleme.', 'Lehrerin'], pause(0.5),
    ['mann2', 'Ja, das sagt er auch. Was können wir tun?', 'Herr Demir'], pause(0.5),
    ['frau3', 'Er sollte jeden Tag zehn Minuten Vokabeln lernen. In der Bibliothek gibt es auch Hausaufgabenhilfe.', 'Lehrerin'],
  ]],
  [k('hoeren', 3, 'kino'), 'Gespräch 3 · An der Kinokasse', [
    ['frau', 'Zwei Erwachsene und drei Kinder für den Film um drei, bitte. Gibt es eine Familienkarte?', 'Kundin'], pause(0.5),
    ['mann3', 'Ja, die Familienkarte kostet zweiundvierzig Euro, für zwei Erwachsene und alle Kinder. Einzeln zahlen Sie mehr.',
      'Verkäufer'], pause(0.5),
    ['frau', 'Dann nehme ich natürlich die Familienkarte.', 'Kundin'],
  ]],
  [k('hoeren', 3, 'nachbar'), 'Gespräch 4 · Im Treppenhaus', [
    ['frau2', 'Ach, Herr Sommer, gut, dass ich Sie sehe! Mein Fernseher funktioniert nicht mehr. Können Sie ihn sich mal ansehen?',
      'Nachbarin'], pause(0.5),
    ['mann2', 'Heute Abend gern, so gegen sieben. Jetzt muss ich leider zur Arbeit.', 'Herr Sommer'], pause(0.5),
    ['frau2', 'Wunderbar! Dann koche ich uns eine Suppe.', 'Nachbarin'],
  ]],
  [k('hoeren', 3, 'geschenk'), 'Gespräch 5 · Im Spielwarengeschäft', [
    ['mann', 'Ich suche ein Geschenk für meine Nichte. Sie wird acht.', 'Kunde'], pause(0.5),
    ['frau3', 'Wie wäre es mit einem Puzzle oder einem Buch?', 'Verkäuferin'], pause(0.5),
    ['mann', 'Bücher hat sie schon so viele, und Puzzles mag sie nicht. Sie spielt lieber draußen.', 'Kunde'], pause(0.5),
    ['frau3', 'Dann nehmen Sie doch einen Ball.', 'Verkäuferin'], pause(0.5),
    ['mann', 'Ein Ball ist eine gute Idee!', 'Kunde'],
  ]],
];

const INTERVIEW = [k('hoeren', 4, 'interview'), 'Interview · Ein Leih-Opa', [
  ['sprecherin', 'Herzlich willkommen bei „Zusammen leben“. Heute ist Gerhard Winter bei uns. Herr Winter, Sie sind einundsiebzig '
    + 'Jahre alt und seit zwei Jahren Leih-Opa. Was ist das?', 'Moderatorin'], pause(0.6),
  ['mann3', 'Ein Leih-Opa hilft Familien, wenn die Großeltern weit weg wohnen. Ich bin für eine Familie mit zwei Kindern da, '
    + 'Emil und Frida. Ihre Großeltern leben in Kiel.', 'Gerhard Winter'], pause(0.6),
  ['sprecherin', 'Wie oft sehen Sie die Kinder?', 'Moderatorin'], pause(0.6),
  ['mann3', 'Jeden Mittwoch hole ich sie vom Kindergarten ab. Dann gehen wir auf den Spielplatz oder in die Bücherei. Die Eltern '
    + 'arbeiten beide bis zum Abend.', 'Gerhard Winter'], pause(0.6),
  ['sprecherin', 'Bekommen Sie dafür Geld?', 'Moderatorin'], pause(0.6),
  ['mann3', 'Nein, Geld möchte ich nicht. Aber ich bin oft zum Essen eingeladen, und an Weihnachten feiern wir zusammen.',
    'Gerhard Winter'], pause(0.6),
  ['sprecherin', 'Was gefällt Ihnen am meisten?', 'Moderatorin'], pause(0.6),
  ['mann3', 'Meine eigenen Enkel sind schon groß. Mit Emil und Frida fühle ich mich wieder jung. Und von Frida lerne ich gerade '
    + 'Flöte spielen.', 'Gerhard Winter'],
]];

// --- Sprechen ------------------------------------------------------------------------------------------------------------

const KARTEN = ['Hochzeit?', 'Schule?', 'Großeltern?', 'Feiertage?'];
const PUNKTE = ['Welches Fest?', 'Mit wem?', 'Essen und Geschenke?', 'Ein besonderes Fest?'];
const KALENDER = [
  ['8.30–10.30 Uhr', 'Fußballtraining von Ben'],
  ['10.30–12.00 Uhr', 'Einkaufen'],
  ['12.00–13.00 Uhr', 'Mittagessen'],
  ['13.00–16.30 Uhr', 'frei'],
  ['16.30–18.00 Uhr', 'Kindergeburtstag bei Familie Ostermann'],
  ['ab 19.00 Uhr', 'Essen mit Freunden'],
];

export default {
  variante: 3,
  title: 'Familie, Schule und Feste',
  sections: [
    epreuve('lesen', {
      parts: [
        {
          teil: 1, title: 'Ein Zeitungsartikel',
          lesson: { description: paragraphes(lignes('EIN FEST ZUM 25. GEBURTSTAG', 'Kirchberg.'), ...ARTIKEL) },
          questions: [
            choice('q1', 'Warum gab es am Samstag ein Fest?', [
              ['Die Kita hat einen neuen Garten bekommen.'], ['Die Kita ist 25 Jahre alt geworden.', true], ['Die Leiterin hatte Geburtstag.'],
            ], '« … hat die Kita „Pusteblume“ ihren 25. Geburtstag gefeiert » : la crèche a 25 ans. La directrice part à la retraite, ce '
              + 'n’est pas son anniversaire.'),
            choice('q2', 'Was haben die Kinder beim Fest gemacht?', [
              ['Sie haben Kuchen gebacken.'], ['Sie haben ein Theaterstück gespielt.'], ['Sie haben gesungen und getanzt.', true],
            ], 'Les enfants ont chanté sur une petite scène et montré une danse. Les gâteaux ont été faits par les parents.'),
            choice('q3', 'Was kauft die Kita mit dem Geld?', [
              ['Etwas zum Spielen im Garten', true], ['Neue Bücher für die Kinder'], ['Eine Bühne für die Feste'],
            ], '« Davon kaufen wir ein Spielhaus für den Garten. » La scène existait déjà.'),
            choice('q4', 'Was passiert im Herbst?', [
              ['Die Kita feiert wieder ein Fest.'], ['Die Leiterin hört auf zu arbeiten.', true], ['Thomas Engler wird Erzieher.'],
            ], '« Im Herbst geht sie in Rente » : Sabine Krämer arrête de travailler. C’était sa dernière grande fête.'),
            choice('q5', 'Was erzählt Thomas Engler?', [
              ['Seine alte Erzieherin kennt ihn noch.', true], ['Er arbeitet jetzt selbst in der Kita.'], ['Seine Tochter hat dort heute gesungen.'],
            ], 'Il est allé à cette crèche enfant, et « meine alte Erzieherin hat mich sofort erkannt ». Il ne parle pas du chant de sa fille.'),
          ],
          placements: [support(k('lesen', 1, 'fest'))],
        },
        {
          teil: 2, title: 'In der Stadtbibliothek',
          lesson: { description: lignes('STADTBIBLIOTHEK AM MARKT · WEGWEISER', ...WEGWEISER.map(([etage, text]) => `${etage}: ${text}`)) },
          questions: [
            choice('q1', 'Ihre Tochter ist neun Jahre alt und braucht Hilfe bei den Hausaufgaben.', [['1. Stock', true], ['3. Stock'], ['Erdgeschoss']],
              'L’aide aux devoirs (« Hausaufgabenhilfe ») est au 1er étage, avec la bibliothèque des enfants. Les salles du 3e servent au travail en groupe.'),
            choice('q2', 'Sie möchten zum ersten Mal Bücher ausleihen und brauchen einen Bibliotheksausweis.', [['2. Stock'], ['Erdgeschoss', true], ['3. Stock']],
              'On s’inscrit au rez-de-chaussée (« Information und Anmeldung »).'),
            choice('q3', 'Sie suchen einen Film für einen Familienabend.', [['1. Stock'], ['Erdgeschoss'], ['Untergeschoss', true]],
              'Musique et films sont au sous-sol (« Musik und Filme »).'),
            choice('q4', 'Ihr Sohn muss für die Schule ein paar Seiten drucken.', [['3. Stock', true], ['1. Stock'], ['Untergeschoss']],
              'Les imprimantes et photocopieuses (« Drucker und Kopierer ») sont au 3e étage.'),
            choice('q5', 'Ihre Mutter möchte einen spannenden Kriminalroman lesen.', [['Erdgeschoss'], ['2. Stock', true], ['1. Stock']],
              'Les romans policiers (« Krimis ») sont au 2e étage. Au rez-de-chaussée, il y a des journaux et des magazines.'),
          ],
          placements: [support(k('lesen', 2, 'wegweiser'))],
        },
        {
          teil: 3, title: 'Eine E-Mail',
          lesson: { description: lignes(...MAIL) },
          questions: [
            choice('q1', 'Wer war am Vormittag im Standesamt?', [['Alle achtzig Gäste'], ['Nur die Familie', true], ['Nur das Brautpaar']],
              '« Am Vormittag waren wir nur mit der Familie im Standesamt. » Les quatre-vingts invités sont venus après, à la ferme.'),
            choice('q2', 'Wie war das Wetter?', [['Den ganzen Tag schön'], ['Am Abend ein Gewitter'], ['Zuerst Regen, dann Sonne', true]],
              '« Zuerst hat es stark geregnet, aber am Nachmittag ist die Sonne gekommen. »'),
            choice('q3', 'Was hat Lotta auf der Hochzeit gemacht?', [
              ['Sie hat die Ringe getragen.', true], ['Sie hat ein Lied gesungen.'], ['Sie hat lange getanzt.'],
            ], '« Meine Tochter Lotta durfte die Ringe tragen. » Ce sont les adultes qui ont dansé jusqu’à trois heures.'),
            choice('q4', 'Was möchte Tanja im August machen?', [['Auf eine Hochzeit gehen'], ['Mareike besuchen', true], ['Einen Hund kaufen']],
              '« In den Sommerferien möchten wir euch endlich besuchen, vom 3. bis zum 6. August. »'),
            choice('q5', 'Wo möchte Tanjas Familie schlafen?', [['Bei Mareike'], ['Auf einem Bauernhof'], ['In einem Hotel', true]],
              '« Wir schlafen im Hotel, das ist kein Problem. » La ferme, c’était le lieu du mariage.'),
          ],
        },
        {
          teil: 4, title: 'Anzeigen',
          lesson: { description: paragraphes(...ANZEIGEN.map(([letter, text]) => lignes(`ANZEIGE ${letter}`, text))) },
          questions: [
            choice('q1', 'Familie Neumann möchte den 70. Geburtstag von Opa feiern. Es kommen 35 Gäste.', [
              ['Anzeige B'], ['Anzeige D', true], ['Anzeige E'], ['Keine Anzeige'],
            ], 'Annonce D : salle à louer pour les fêtes de famille, jusqu’à quarante personnes.'),
            choice('q2', 'Frau Baumann ist Rentnerin. Ihre Enkel wohnen weit weg, und sie möchte gern Zeit mit kleinen Kindern verbringen.', [
              ['Anzeige A'], ['Anzeige C'], ['Anzeige F', true], ['Keine Anzeige'],
            ], 'Annonce F : une famille cherche une « Leih-Oma » qui joue avec ses jumeaux une fois par semaine.'),
            choice('q3', 'Aylin geht in die dritte Klasse. Ihre Eltern arbeiten nachmittags und können ihr bei den Hausaufgaben nicht helfen.', [
              ['Anzeige C', true], ['Anzeige A'], ['Anzeige F'], ['Keine Anzeige'],
            ], 'Annonce C : aide aux devoirs gratuite pour les classes 1 à 4, l’après-midi, à la bibliothèque.'),
            choice('q4', 'Herr Weiß sucht für Freitagabend einen Babysitter. Er möchte höchstens 10 Euro pro Stunde bezahlen.', [
              ['Anzeige A'], ['Anzeige C'], ['Anzeige F'], ['Keine Anzeige', true],
            ], 'La baby-sitter de l’annonce A demande 12 euros de l’heure, plus que les 10 euros de Herr Weiß : aucune annonce ne convient.'),
            choice('q5', 'Familie Friedrich möchte in den Sommerferien Urlaub mit Tieren machen.', [
              ['Anzeige B'], ['Anzeige D'], ['Anzeige E', true], ['Keine Anzeige'],
            ], 'Annonce E : vacances à la ferme en juillet et en août, on y nourrit les animaux.'),
          ],
        },
      ],
    }),
    epreuve('hoeren', {
      parts: [
        {
          teil: 1, title: 'Ansagen und Nachrichten',
          lesson: { description: 'Nachrichten auf dem Anrufbeantworter, Durchsagen und ein Tipp im Radio.' },
          questions: [
            choice('q1', 'Wann soll Frau Kaminski Leon abholen?', [['Um 12 Uhr'], ['Um 14 Uhr', true], ['Um 16 Uhr']],
              '« Aber holen Sie ihn bitte heute schon um vierzehn Uhr ab. » Leon a un peu de fièvre depuis le déjeuner.'),
            choice('q2', 'Bis wann sollen sich die Helfer melden?', [['Bis Freitag'], ['Bis heute Abend'], ['Bis Mittwoch', true]],
              '« Bitte tragen Sie sich bis Mittwoch in die Liste … ein. » La fête a lieu vendredi.'),
            choice('q3', 'Was passiert um 15.30 Uhr?', [
              ['Die Pinguine bekommen Futter.', true], ['Der Zoo schließt.'], ['Die Kinder dürfen die Tiere füttern.'],
            ], '« um fünfzehn Uhr dreißig füttern wir die Pinguine » ; les visiteurs ne doivent rien donner aux animaux, et le zoo ferme à dix-huit heures.'),
            choice('q4', 'Was soll Kathrin zum Geburtstag mitbringen?', [['Ein Geschenk'], ['Ein paar Stühle', true], ['Einen Kuchen']],
              'Pas de cadeaux, mais « könnt ihr ein paar Stühle mitbringen? Ich habe nur sechs. »'),
            choice('q5', 'Wer liest am Samstag vor?', [['Kinder ab vier Jahren'], ['Eine Bibliothekarin'], ['Großeltern aus dem Stadtteil', true]],
              '« … lesen Großeltern aus dem Stadtteil Geschichten für Kinder ab vier Jahren vor. »'),
          ],
          placements: ANSAGEN.map(([key], index) => support(key, { questionId: `q${index + 1}`, caption: `Text ${index + 1}` })),
        },
        {
          teil: 2, title: 'Opas Geburtstag',
          lesson: { description: 'Lisa und Matthias planen ein Familienfest. Wer macht was?' },
          questions: [
            choice('q1', 'Was macht Tante Gabi?', [['Kuchen backen'], ['Einladungen schreiben', true], ['Tische und Stühle holen'], ['Fotos machen']],
              'Elle aime faire des gâteaux, mais elle s’est blessée à la main : « Gabi schreibt lieber die Einladungen am Computer. »'),
            choice('q2', 'Was macht Onkel Peter?', [['Getränke kaufen'], ['Musik machen'], ['Tische und Stühle holen', true], ['Kuchen backen']],
              '« Er holt die Tische und Stühle vom Sportverein. »'),
            choice('q3', 'Was macht Hanna?', [['Musik machen', true], ['Fotos machen'], ['Einladungen schreiben'], ['Getränke kaufen']],
              'La cousine joue de la guitare : « Hanna macht die Musik. »'),
            choice('q4', 'Was macht Matthias?', [['Den Raum schmücken'], ['Tische und Stühle holen'], ['Getränke kaufen'], ['Fotos machen', true]],
              '« Und ich mache die Fotos. »'),
            choice('q5', 'Was macht Lisa?', [['Getränke kaufen'], ['Den Raum schmücken', true], ['Einladungen schreiben'], ['Musik machen']],
              'Elle propose d’acheter les boissons, mais c’est papa qui s’en charge : « Du schmückst mit den Kindern den Raum. »'),
          ],
          placements: [support(GEBURTSTAG[0])],
        },
        {
          teil: 3, title: 'Kurze Gespräche',
          lesson: { description: 'Gespräche am Telefon, in der Schule, im Kino, im Haus und im Geschäft.' },
          questions: [
            choice('q1', 'Was macht der Vater jetzt?', [
              ['Er tauscht die Theaterkarten.'], ['Er fragt seine Schwester.', true], ['Er bleibt mit den Kindern zu Hause.'],
            ], 'Josefine n’est libre que vendredi, et les billets sont pour samedi : « Dann frage ich meine Schwester. »'),
            choice('q2', 'In welchem Fach hat der Sohn Probleme?', [['In Englisch', true], ['In Mathematik'], ['In Deutsch']],
              '« Nur in Englisch hat er im Moment Probleme. »'),
            choice('q3', 'Wie viel bezahlt die Frau?', [['24 Euro'], ['32 Euro'], ['42 Euro', true]],
              'Elle prend la carte famille à « zweiundvierzig Euro ».'),
            choice('q4', 'Wann kommt Herr Sommer zu der Nachbarin?', [['Jetzt gleich'], ['Morgen früh'], ['Am Abend', true]],
              'Il doit partir au travail : « Heute Abend gern, so gegen sieben. »'),
            choice('q5', 'Was kauft der Mann?', [['Ein Puzzle'], ['Einen Ball', true], ['Ein Buch']],
              'Sa nièce a déjà beaucoup de livres et n’aime pas les puzzles : « Ein Ball ist eine gute Idee! »'),
          ],
          placements: GESPRAECHE.map(([key], index) => support(key, { questionId: `q${index + 1}`, caption: `Gespräch ${index + 1}` })),
        },
        {
          teil: 4, title: 'Ein Interview im Radio',
          lesson: { description: 'Die Sendung „Zusammen leben“ stellt Gerhard Winter vor.' },
          questions: [
            richtigFalsch('q1', 'Herr Winter ist der Großvater von Emil und Frida.', 'falsch',
              'Il est leur « Leih-Opa » ; leurs vrais grands-parents habitent à Kiel.'),
            richtigFalsch('q2', 'Er holt die Kinder jeden Mittwoch vom Kindergarten ab.', 'richtig',
              '« Jeden Mittwoch hole ich sie vom Kindergarten ab. »'),
            richtigFalsch('q3', 'Herr Winter bekommt für seine Hilfe Geld.', 'falsch',
              '« Nein, Geld möchte ich nicht. » Il est seulement invité à manger.'),
            richtigFalsch('q4', 'An Weihnachten feiert er mit der Familie.', 'richtig',
              '« … und an Weihnachten feiern wir zusammen. »'),
            richtigFalsch('q5', 'Mit den Kindern fühlt sich Herr Winter wieder jung.', 'richtig',
              '« Mit Emil und Frida fühle ich mich wieder jung. »'),
          ],
          placements: [support(INTERVIEW[0])],
        },
      ],
    }),
    epreuve('schreiben', {
      parts: [
        {
          teil: 1, title: 'Eine Nachricht an Carina',
          lesson: { description: 'Vous avez promis à votre voisine Carina de garder sa fille Ella, cinq ans, jeudi après-midi. Mais '
            + 'votre chef vous demande de travailler plus longtemps ce jour-là. Vous envoyez un message à Carina.' },
          mission: {
            written: { prompt: 'Votre message (du) doit contenir : 1) vous ne pouvez pas garder Ella jeudi, avec la raison ; '
              + '2) une autre solution (un autre jour ou une autre personne) ; 3) une demande de réponse rapide.' },
            criteria: adapte(GRILLES.a2.ecrit, {
              aufgabe: 'Tâche : empêchement et raison, autre solution, demande de réponse ; registre du, salutation et fin' }),
          },
        },
        {
          teil: 2, title: 'Eine E-Mail an einen Bauernhof',
          lesson: { description: 'Pour l’anniversaire de votre fils, qui va avoir huit ans, vous voulez organiser une visite d’une '
            + 'ferme pédagogique avec dix enfants de sa classe. Sur internet, vous avez trouvé l’adresse du « Hof Sonnental », '
            + 'à vingt minutes de chez vous.' },
          mission: {
            written: { prompt: 'Votre courriel au Hof Sonnental (registre Sie, une quarantaine de mots) aborde trois points : '
              + '1) qui vous êtes, ce que vous voulez et pour combien d’enfants ; 2) le prix et les activités pour les enfants ; '
              + '3) une date (un samedi de mai) : est-ce possible ?' },
            criteria: adapte(GRILLES.a2.ecrit, {
              aufgabe: 'Tâche : demande de visite pour dix enfants, prix et activités, date proposée ; registre Sie et formules du courriel' }),
          },
        },
      ],
    }),
    epreuve('sprechen', {
      parts: [
        {
          teil: 1, title: 'Fragen zur Person',
          lesson: { description: lignes('Votre interlocuteur s’appelle Jannik. Il vous pose quatre questions sur la famille et les fêtes.', '',
            'VOS CARTES · FAMILIE UND FESTE', KARTEN.join(' · ')) },
          mission: {
            oral: { prompt: 'Donnez une réponse à chaque question de Jannik. Puis demandez-lui à votre tour quelque chose sur chacune de vos cartes.' },
          },
          placements: [support(k('sprechen', 1, 'jannik')), support(k('sprechen', 1, 'karten'))],
        },
        {
          teil: 2, title: 'Über sich sprechen',
          lesson: { description: lignes('VOTRE CARTE · FESTE IN IHRER FAMILIE', PUNKTE.join(' · ')) },
          mission: {
            oral: { prompt: 'Présentez les fêtes de votre famille point par point, avec des exemples ; pour finir, l’examinatrice veut '
              + 'savoir comment vous fêtiez votre anniversaire quand vous étiez enfant.' },
            criteria: adapte(GRILLES.a2.oral, { aufgabe: 'Tâche : les quatre mots-clés traités avec des détails, réponse à la question finale' }),
          },
          placements: [support(k('sprechen', 2, 'pruefung')), support(k('sprechen', 2, 'karte'))],
        },
        {
          teil: 3, title: 'Einen Ausflug planen',
          lesson: { description: paragraphes(
            'Votre voisine Merle et vous voulez emmener vos enfants au zoo samedi, pour environ trois heures sur place. Le zoo est '
              + 'ouvert de 9 h à 18 h, et vous y allez ensemble.',
            lignes('VOTRE AGENDA · SAMSTAG', ...KALENDER.map(([zeit, termin]) => `${zeit}: ${termin}`))) },
          mission: {
            oral: { prompt: 'Dites à Merle ce qui est possible pour vous d’après votre agenda, fixez avec elle l’heure du départ, puis '
              + 'choisissez le moyen de transport et ce que vous emportez à manger.' },
            criteria: adapte(GRILLES.a2.oral, { aufgabe: 'Tâche : réactions aux propositions, heure de départ commune, accord sur le trajet et le pique-nique' }),
          },
          placements: [support(k('sprechen', 3, 'merle')), support(k('sprechen', 3, 'kalender'))],
        },
      ],
    }),
  ],
  media: [
    image(k('lesen', 1, 'fest'), 'Das Kita-Fest', 'Pictogramme d’un gâteau d’anniversaire avec des bougies, sur fond clair.',
      { layout: 'single', icon: 'cake' }),
    image(k('lesen', 2, 'wegweiser'), 'Wegweiser · Stadtbibliothek am Markt',
      'Panneau d’une bibliothèque sur cinq niveaux : salles de travail, ordinateurs et imprimantes au 3e ; romans et livres en '
        + 'langues étrangères au 2e ; bibliothèque des enfants et aide aux devoirs au 1er ; accueil, prêt et journaux au '
        + 'rez-de-chaussée ; musique, films et salle au sous-sol.', {
        layout: 'table', icon: 'signpost', title: 'Stadtbibliothek · Wegweiser', columns: ['Etage', 'Bereiche'],
        rows: WEGWEISER.map(([etage, text]) => [etage, text]), rowIcons: WEGWEISER.map(([, , icon]) => icon), size: 24 }),
    ...ANSAGEN.map(([key, title, script]) => son(key, title, script)),
    son(...GEBURTSTAG),
    ...GESPRAECHE.map(([key, title, script]) => son(key, title, script)),
    son(...INTERVIEW),
    son(k('sprechen', 1, 'jannik'), 'Fragen zur Person · les questions de Jannik', [
      ['sprecherin', 'Teil eins. Sie sprechen mit Jannik. Er stellt Ihnen nun vier Fragen über Familie und Feste. Bitte antworten Sie.',
        'Prüferin'], pause(1),
      ['mann', 'Wie feierst du deinen Geburtstag?', 'Jannik'], pause(3),
      ['mann', 'Wer gehört zu deiner Familie?', 'Jannik'], pause(3),
      ['mann', 'Was hast du als Kind gern gespielt?', 'Jannik'], pause(3),
      ['mann', 'Welches Fest magst du am liebsten?', 'Jannik'], pause(3),
      ['sprecherin', 'Danke. Jetzt sind Sie dran und fragen Jannik. Ihre Karten sind: Hochzeit, Schule, Großeltern und Feiertage.',
        'Prüferin'],
    ]),
    image(k('sprechen', 1, 'karten'), 'Karten · Familie und Feste',
      'Quatre cartes « Familie und Feste » : mariage, école, grands-parents, jours fériés.', {
        layout: 'cards', size: 30, cards: [
          { icon: 'heart', title: 'Familie und Feste', lines: [{ text: KARTEN[0] }] },
          { icon: 'school', title: 'Familie und Feste', lines: [{ text: KARTEN[1] }] },
          { icon: 'users', title: 'Familie und Feste', lines: [{ text: KARTEN[2] }] },
          { icon: 'calendar-days', title: 'Familie und Feste', lines: [{ text: KARTEN[3] }] },
        ] }),
    son(k('sprechen', 2, 'pruefung'), 'Über sich sprechen · consigne de l’examinatrice', [
      ['sprecherin', 'Teil zwei. Ihre Karte hat das Thema: Feste in Ihrer Familie. Erzählen Sie bitte, wie Sie feiern.', 'Prüferin'],
      pause(1),
      ['sprecherin', 'Die Punkte auf der Karte: Welches Fest? Mit wem? Essen und Geschenke? Und ein besonderes Fest.', 'Prüferin'],
      pause(1.5),
      ['sprecherin', 'Zuletzt möchte ich noch wissen: Wie haben Sie als Kind Ihren Geburtstag gefeiert?', 'Prüferin'],
    ]),
    image(k('sprechen', 2, 'karte'), 'Karte · Feste in Ihrer Familie',
      'Carte « Feste in Ihrer Familie » avec quatre mots-clés : quelle fête, avec qui, repas et cadeaux, une fête particulière.', {
        layout: 'document', icon: 'party-popper', title: 'Feste in Ihrer Familie', lines: PUNKTE.map((text) => ({ text })), size: 34, center: true }),
    son(k('sprechen', 3, 'merle'), 'Einen Ausflug planen · les propositions de Merle', [
      ['sprecherin', 'Teil drei. Sie und Merle möchten am Samstag mit Ihren Kindern in den Zoo fahren, für ungefähr drei Stunden. '
        + 'Finden Sie eine Zeit.', 'Prüferin'],
      pause(1),
      ['frau2', 'Hallo! Wollen wir am Samstag schon um neun losfahren? Dann ist es im Zoo noch nicht so voll.', 'Merle'],
      pause(3),
      ['frau2', 'Am Nachmittag kann ich ab eins. Aber um fünf muss ich zurück sein, meine Tochter hat Ballett.', 'Merle'],
      pause(3),
      ['frau2', 'Fahren wir mit dem Auto oder mit dem Bus? Und was nehmen wir zum Essen mit?', 'Merle'],
    ]),
    image(k('sprechen', 3, 'kalender'), 'Ihr Kalender · Samstag',
      'Agenda du samedi : de 8 h 30 à 10 h 30 entraînement de foot de Ben ; courses jusqu’à midi ; déjeuner jusqu’à 13 h ; aucun '
        + 'rendez-vous de 13 h à 16 h 30 ; goûter d’anniversaire chez les Ostermann jusqu’à 18 h ; dîner entre amis dès 19 h.', {
        layout: 'table', icon: 'calendar-days', title: 'Samstag', subtitle: 'Mein Kalender', columns: ['Zeit', 'Termin'],
        rows: KALENDER, size: 28 }),
  ],
};

// Examen de passage A2 · variante 2 « Gesundheit, Sport und Ernährung » (lot R10, EVO-017, plan vague 3 §8.9).
// Structure imposée par _level.mjs (formes parallèles des variantes 1 et 3) ; situations tirées de variantes[2].themes :
// natation pour adultes, manger sainement et cours de cuisine, chez le médecin, randonnée et course populaire, semaine sans
// voiture, sommeil, pauses et stress au travail. Textes, écoutes et tâches originaux, rédigés pour l'examen (formats publics
// imités, aucun sujet ni Modellsatz officiel lu ou repris) ; aucun sujet ni prénom de dejaPris. Sons : nombres, heures et prix
// écrits comme on les dit.
import { GRILLES, adapte, choice, cles, epreuve, image, lignes, paragraphes, pause, richtigFalsch, son, support } from '../../lib.mjs';

/**
 * Lot G2 : prononciation imposée d’une réplique (say, lu par la synthèse seulement ; texte, transcription et contrôles
 * inchangés) : chaque mot de « graphies » est remplacé par une graphie que la voix lit correctement.
 */
const dit = ([voice, text, name], graphies) => [voice, text, name ?? '', Object.entries(graphies)
  .reduce((say, [mot, graphie]) => say.replace(new RegExp(`(?<!\\p{L})${mot}(?!\\p{L})`, 'gu'), graphie), text)];

const k = cles('a2', 2);

// --- Lesen ---------------------------------------------------------------------------------------------------------------

const ARTIKEL = [
  'Am Dienstagabend ist es im Hallenbad von Neustadt ganz ruhig. Dann gehört das kleine Becken zehn Erwachsenen: Sie lernen '
    + 'schwimmen. „Viele Erwachsene möchten nicht, dass andere ihnen dabei zusehen“, sagt Trainerin Birgit Lorenz (45). Deshalb '
    + 'gibt es keine Zuschauer, und das Wasser ist nur einen Meter zwanzig tief. Der Kurs dauert zehn Wochen und kostet 90 Euro.',
  'Kemal Arslan (52) ist zum ersten Mal dabei. „Meine Enkel fahren jeden Sommer an den See. Ich habe immer nur am Ufer gesessen“, '
    + 'erzählt er. „Am Anfang hatte ich große Angst, aber Frau Lorenz ist sehr geduldig.“ Nach vier Wochen kann er schon fünf '
    + 'Meter allein schwimmen. Im Juli möchte er zusammen mit seinen Enkeln ins Wasser gehen. Der nächste Kurs beginnt im '
    + 'September. Anmelden kann man sich an der Kasse des Hallenbads.',
];

/** Panneau d'orientation d'un centre de sport et de santé (partie 2) : niveau, salles et services, pictogramme. */
const WEGWEISER = [
  ['3. Stock', 'Physiotherapie · Massage · Ernährungsberatung · Ruheraum', 'hand-heart'],
  ['2. Stock', 'Kursräume: Yoga, Rückengymnastik, Tanzen · Kletterwand für Kinder und Erwachsene', 'person-standing'],
  ['1. Stock', 'Fitnessraum mit Geräten · Umkleiden und Duschen · Kinderbetreuung', 'dumbbell'],
  ['Erdgeschoss', 'Empfang und Anmeldung · Café mit frischen Säften · Sportgeschäft', 'info'],
  ['Untergeschoss', 'Schwimmbad · Sauna · Fahrradkeller mit Ladestation', 'waves'],
];

const MAIL = ['Liebe Steffi,', 'danke für deine Karte! Entschuldige, dass ich erst jetzt antworte. Im Winter ging es mir nicht so '
  + 'gut. Bei der Arbeit hatte ich sehr viel Stress, und nachts habe ich schlecht geschlafen. Oft hatte ich auch Kopfschmerzen. '
  + 'Eine Kollegin hat mir dann einen Tipp gegeben: jeden Tag eine richtige Mittagspause, ohne Computer und ohne Handy. Jetzt gehen '
  + 'wir beide jeden Mittag eine halbe Stunde im Park spazieren. Am Abend lasse ich mein Handy in der Küche. Und stell dir vor: Ich '
  + 'schlafe viel besser!',
'Am 18. Mai macht unsere Firma beim Stadtlauf mit, fünf Kilometer rund um den See. Wir sind schon sieben Leute, aber für zwei '
  + 'Gruppen fehlt noch eine Person. Läufst du mit? Du bist doch so sportlich!', 'Viele Grüße', 'Miriam'];

const ANZEIGEN = [
  ['A', 'Gesund kochen für Berufstätige: schnelle Rezepte mit viel Gemüse. Vier Abende, mittwochs von 18 bis 21 Uhr in der '
    + 'Volkshochschule. 60 Euro.'],
  ['B', 'Laufschuhe, Größe 42, nur zweimal getragen, wie neu. Für 35 Euro abzugeben. Abholung in der Uhlandstraße, gern auch am Abend.'],
  ['C', 'Yoga am Morgen im Stadtpark: jeden Samstag um 8 Uhr, bei jedem Wetter. Die Teilnahme ist kostenlos. Bitte eine Decke mitbringen.'],
  ['D', 'Rückenschule für Büroangestellte: Übungen für den Arbeitsplatz und gegen Stress. Dienstags von 12.15 bis 12.45 Uhr, in der Mittagspause.'],
  ['E', 'Fahrradwerkstatt am Bahnhof: Inspektion und kleine Reparaturen, auch am Samstag. Leihräder ab 8 Euro am Tag.'],
  ['F', 'Tischtennisverein sucht neue Mitglieder! Training für Erwachsene montags und freitags ab 19 Uhr in der Turnhalle der Gesamtschule.'],
];

// --- Hören ---------------------------------------------------------------------------------------------------------------

const ANSAGEN = [
  [k('hoeren', 1, 'hallenbad'), 'Text 1 · Durchsage im Hallenbad', [
    ['sprecherin', 'Liebe Badegäste, heute ist das große Becken ab sechzehn Uhr geschlossen, denn dort trainiert die '
      + 'Schwimmmannschaft. Das kleine Becken und die Sauna sind wie immer bis zweiundzwanzig Uhr für Sie geöffnet. Wir wünschen Ihnen einen schönen Abend!'],
  ]],
  [k('hoeren', 1, 'kochkurs'), 'Text 2 · Nachricht von Bernd', [
    ['mann2', 'Hallo Anja, hier ist Bernd. Der Kochkurs am Donnerstag fällt leider aus, denn die Köchin ist krank. Wir kochen eine '
      + 'Woche später, am Donnerstag, dem zwölften. Messer gibt es dort, aber bring bitte eine Schürze mit. Bis dann!', 'Bernd'],
  ]],
  [k('hoeren', 1, 'volkslauf'), 'Text 3 · Verkehrsinformation im Radio', [
    ['sprecher', 'Am Sonntag ist wieder der Volkslauf rund um den Stadtsee. Deshalb ist die Seestraße von acht bis vierzehn Uhr '
      + 'gesperrt. Autofahrer fahren bitte über die Ringstraße. Start ist um neun Uhr, und Zuschauer sind herzlich willkommen.'],
  ]],
  [k('hoeren', 1, 'probetraining'), 'Text 4 · Nachricht vom Sportzentrum', [
    dit(['frau3', 'Guten Tag, Herr Schulte, hier ist der Empfang vom Sportzentrum am See. Ihr Probetraining ist nicht am Mittwoch, '
      + 'sondern am Donnerstag um siebzehn Uhr. Bringen Sie bitte Sportschuhe und ein Handtuch mit. Bis Donnerstag und einen schönen Tag noch!', 'Sportzentrum'], { Sportzentrum: 'Sport-Zentrum' }),
  ]],
  [k('hoeren', 1, 'gesundheitstipp'), 'Text 5 · Tipp im Radio', [
    ['sprecherin', 'Und jetzt unser Gesundheitstipp: Viele Menschen trinken im Winter zu wenig. Trinken Sie jeden Tag mindestens '
      + 'anderthalb Liter Wasser oder Tee, auch ohne Durst. Kaffee und Saft zählen dabei nicht. Am besten stellen Sie morgens eine große '
      + 'Flasche auf den Tisch.'],
  ]],
];

const OHNE_AUTO = [k('hoeren', 2, 'ohne-auto'), 'Gespräch · Eine Woche ohne Auto', [
  ['frau', 'Niklas, nächste Woche macht unsere Familie bei der Aktion „Eine Woche ohne Auto“ mit. Wie kommst du zur Schule?',
    'Mutter'], pause(0.5),
  ['mann2', 'Das ist einfach: mit dem Fahrrad, wie immer. Und Papa?', 'Niklas'], pause(0.5),
  ['frau', 'Papa wollte zuerst auch mit dem Rad fahren. Aber zu seiner Firma sind es dreißig Kilometer. Er nimmt lieber den Zug.',
    'Mutter'], pause(0.5),
  ['mann2', 'Und Oma? Sie muss doch am Mittwoch zum Arzt.', 'Niklas'], pause(0.5),
  ['frau', 'Sie wollte erst ein Taxi rufen. Aber jetzt fährt sie mit dem Bus, der hält direkt vor ihrem Haus.', 'Mutter'], pause(0.5),
  ['mann2', 'Und du, Mama? Dein Büro ist doch ziemlich weit weg.', 'Niklas'], pause(0.5),
  ['frau', 'Ich fahre mit der Straßenbahn. Mit dem Fahrrad brauche ich zu lange.', 'Mutter'], pause(0.5),
  ['mann2', 'Und Onkel Theo? Er wohnt diese Woche doch bei uns.', 'Niklas'], pause(0.5),
  ['frau', 'Theo geht zu Fuß. Seine Arbeit ist nur zwei Straßen weiter.', 'Mutter'],
]];

const GESPRAECHE = [
  [k('hoeren', 3, 'erkaeltung'), 'Gespräch 1 · In der Arztpraxis', [
    ['mann3', 'Guten Tag, Frau Doktor. Ich habe seit gestern Husten und Halsschmerzen, aber kein Fieber.', 'Patient'], pause(0.5),
    ['frau2', 'Dann ist es nur eine Erkältung. Sie brauchen keine Tabletten. Trinken Sie viel heißen Tee und gehen Sie heute früh '
      + 'ins Bett.', 'Ärztin'],
  ]],
  [k('hoeren', 3, 'yogakurs'), 'Gespräch 2 · Eine Anmeldung', [
    ['frau3', 'Ich möchte mich und meinen Mann für den Yogakurs am Abend anmelden. Was kostet das?', 'Kundin'], pause(0.5),
    ['mann2', 'Neunzehn Euro pro Person. Für Sie beide sind das also achtunddreißig Euro.', 'Volkshochschule'], pause(0.5),
    ['frau3', 'Gut, dann bezahle ich gleich.', 'Kundin'],
  ]],
  [k('hoeren', 3, 'wanderung'), 'Gespräch 3 · Pläne für Sonntag', [
    ['mann', 'Kommst du am Sonntag mit zur Wanderung am Fluss? Wir gehen fünfzehn Kilometer.', 'Freund'], pause(0.5),
    ['frau', 'Ich würde gern mitkommen, aber mein Knie tut noch weh. Ich komme lieber nur zum Picknick am Ende. Wo trefft ihr euch dann?',
      'Freundin'], pause(0.5),
    ['mann', 'Um eins an der Brücke beim alten Bahnhof.', 'Freund'],
  ]],
  [k('hoeren', 3, 'mittagspause'), 'Gespräch 4 · Im Büro', [
    ['frau', 'Kommst du mit? Wir gehen in der Mittagspause eine Runde um den See.', 'Kollegin'], pause(0.5),
    ['mann', 'Heute geht es leider nicht. Ich muss bis zwei Uhr einen Bericht fertig schreiben.', 'Kollege'], pause(0.5),
    ['frau', 'Du arbeitest zu viel! Dann bringe ich dir wenigstens einen Apfel mit.', 'Kollegin'],
  ]],
  [k('hoeren', 3, 'zehnerkarte'), 'Gespräch 5 · Am Empfang', [
    ['mann2', 'Ich möchte im Fitnessraum trainieren. Muss ich dafür gleich Mitglied werden?', 'Kunde'], pause(0.5),
    ['frau3', 'Nein, Sie können auch eine Zehnerkarte kaufen. Die kostet fünfundfünfzig Euro und ist ein halbes Jahr gültig.',
      'Empfang'], pause(0.5),
    ['mann2', 'Dann nehme ich erst einmal die Zehnerkarte.', 'Kunde'],
  ]],
];

const INTERVIEW = [k('hoeren', 4, 'interview'), 'Interview · Bewegung im Büro', [
  ['sprecher', 'Herzlich willkommen bei „Gesund durch den Tag“. Unser Gast ist heute Andrea Kessler. Frau Kessler, Sie sind '
    + 'Physiotherapeutin und besuchen Firmen. Was machen Sie dort?', 'Moderator'], pause(0.6),
  ['frau2', 'Ich zeige den Mitarbeitern kleine Übungen für den Rücken und den Nacken. Viele Menschen sitzen acht Stunden am '
    + 'Schreibtisch und bewegen sich fast gar nicht. Das ist nicht gesund.', 'Andrea Kessler'], pause(0.6),
  ['sprecher', 'Wie lange dauert so eine Übung?', 'Moderator'], pause(0.6),
  ['frau2', 'Nur fünf Minuten. Man braucht keine Sportkleidung und keine Matte. Die Übungen macht man im Stehen, direkt neben dem '
    + 'Schreibtisch.', 'Andrea Kessler'], pause(0.6),
  ['sprecher', 'Machen die Leute gern mit?', 'Moderator'], pause(0.6),
  ['frau2', 'Am Anfang lachen viele. Aber nach zwei, drei Wochen wollen sie die Pause nicht mehr verpassen. Eine Firma macht jetzt '
    + 'sogar jeden Morgen zusammen Gymnastik.', 'Andrea Kessler'], pause(0.6),
  ['sprecher', 'Haben Sie noch einen Tipp für unsere Hörer?', 'Moderator'], pause(0.6),
  ['frau2', 'Ja: Nehmen Sie die Treppe, nicht den Aufzug. Und telefonieren Sie im Stehen. Das ist ganz einfach.', 'Andrea Kessler'],
]];

// --- Sprechen ------------------------------------------------------------------------------------------------------------

const KARTEN = ['Verein?', 'Kochen?', 'Fahrrad?', 'Wandern?'];
const PUNKTE = ['Welcher Sport?', 'Wie oft?', 'Allein oder in der Gruppe?', 'Ihr Weg zur Arbeit?'];
const KALENDER = [
  ['8.30–10.00 Uhr', 'Schwimmen'],
  ['10.00–11.30 Uhr', 'frei'],
  ['11.30–14.00 Uhr', 'Mittagessen bei den Eltern'],
  ['14.00–15.30 Uhr', 'frei'],
  ['15.30–17.00 Uhr', 'Yoga im Park'],
  ['ab 18.00 Uhr', 'Grillen mit den Nachbarn'],
];

export default {
  variante: 2,
  title: 'Gesundheit, Sport und Ernährung',
  sections: [
    epreuve('lesen', {
      parts: [
        {
          teil: 1, title: 'Ein Zeitungsartikel',
          lesson: { description: paragraphes(lignes('NIE ZU ALT ZUM SCHWIMMEN', 'Neustadt.'), ...ARTIKEL) },
          questions: [
            choice('q1', 'Wer ist am Dienstagabend im kleinen Becken?', [
              ['Kinder, die einen Schwimmkurs machen'], ['Erwachsene, die schwimmen lernen', true], ['Die Mitglieder eines Vereins'],
            ], 'Le mardi soir, le petit bassin « gehört … zehn Erwachsenen: Sie lernen schwimmen ».'),
            choice('q2', 'Warum gibt es im Kurs keine Zuschauer?', [
              ['Das Becken ist sehr klein.'], ['Das Bad ist abends für Gäste geschlossen.'], ['Die Teilnehmer möchten das so.', true],
            ], 'La monitrice explique que beaucoup d’adultes ne veulent pas qu’on les regarde ; « Deshalb gibt es keine Zuschauer ».'),
            choice('q3', 'Warum lernt Kemal Arslan schwimmen?', [
              ['Er möchte mit seinen Enkeln baden.', true], ['Er möchte im See Wettkämpfe schwimmen.'], ['Sein Arzt hat es ihm geraten.'],
            ], 'Ses petits-enfants vont au lac chaque été ; en juillet, il veut entrer dans l’eau avec eux. Il ne parle ni de médecin ni de compétition.'),
            choice('q4', 'Wie war es für Kemal Arslan am Anfang?', [
              ['Das Wasser war ihm viel zu kalt.'], ['Er hatte Angst vor dem Wasser.', true], ['Der Kurs war ihm zu teuer.'],
            ], '« Am Anfang hatte ich große Angst. » Ni le froid ni le prix ne sont un problème pour lui.'),
            choice('q5', 'Wo kann man sich für den nächsten Kurs anmelden?', [
              ['Bei Frau Lorenz'], ['Auf der Internetseite der Stadt'], ['An der Kasse des Bads', true],
            ], '« Anmelden kann man sich an der Kasse des Hallenbads. »'),
          ],
          placements: [support(k('lesen', 1, 'schwimmen'))],
        },
        {
          teil: 2, title: 'Im Sportzentrum',
          lesson: { description: lignes('SPORT- UND GESUNDHEITSZENTRUM AM SEE · WEGWEISER', ...WEGWEISER.map(([etage, text]) => `${etage}: ${text}`)) },
          questions: [
            choice('q1', 'Ihr Rücken tut oft weh. Ihr Arzt sagt: Sie brauchen sechs Behandlungen bei einem Physiotherapeuten.', [
              ['2. Stock'], ['3. Stock', true], ['1. Stock'],
            ], 'La kinésithérapie (« Physiotherapie ») est au 3e étage. Au 2e, la gymnastique du dos est un cours collectif, pas un soin prescrit.'),
            choice('q2', 'Sie sind mit dem Fahrrad gekommen und suchen einen Platz für Ihr Rad.', [
              ['Untergeschoss', true], ['Erdgeschoss'], ['1. Stock'],
            ], 'Le local à vélos (« Fahrradkeller ») est au sous-sol.'),
            choice('q3', 'Sie haben nach dem Training Durst und möchten etwas trinken.', [['1. Stock'], ['Erdgeschoss', true], ['3. Stock']],
              'Le café aux jus de fruits frais est au rez-de-chaussée.'),
            choice('q4', 'Sie möchten wissen, wie Sie gesünder essen können.', [['Erdgeschoss'], ['2. Stock'], ['3. Stock', true]],
              'Les conseils en nutrition (« Ernährungsberatung ») sont au 3e étage. Le café du rez-de-chaussée vend des boissons.'),
            choice('q5', 'Sie möchten an den Fitnessgeräten trainieren. Ihre kleine Tochter braucht so lange eine Betreuung.', [
              ['1. Stock', true], ['2. Stock'], ['Untergeschoss'],
            ], 'Au 1er étage, il y a à la fois la salle de fitness avec appareils et la garde d’enfants (« Kinderbetreuung »).'),
          ],
          placements: [support(k('lesen', 2, 'wegweiser'))],
        },
        {
          teil: 3, title: 'Eine E-Mail',
          lesson: { description: lignes(...MAIL) },
          questions: [
            choice('q1', 'Was war im Winter Miriams Problem?', [
              ['Sie war lange erkältet und lag im Bett.'], ['Sie hatte Ärger mit einer Kollegin.'], ['Sie hatte Stress und schlief schlecht.', true],
            ], '« Bei der Arbeit hatte ich sehr viel Stress, und nachts habe ich schlecht geschlafen. » La collègue l’a aidée, elle ne l’a pas fâchée.'),
            choice('q2', 'Wer hat Miriam einen Tipp gegeben?', [['Eine Kollegin', true], ['Ihr Arzt'], ['Steffi']],
              '« Eine Kollegin hat mir dann einen Tipp gegeben. » Aucun médecin n’est mentionné.'),
            choice('q3', 'Was macht Miriam jetzt in der Mittagspause?', [['Sie isst im Park.'], ['Sie geht spazieren.', true], ['Sie liest ihre E-Mails.']],
              '« Jetzt gehen wir beide jeden Mittag eine halbe Stunde im Park spazieren. » La pause se fait sans ordinateur ni téléphone.'),
            choice('q4', 'Wo ist Miriams Handy am Abend?', [['Im Schlafzimmer'], ['Im Büro'], ['In der Küche', true]],
              '« Am Abend lasse ich mein Handy in der Küche. »'),
            choice('q5', 'Was möchte Miriam von Steffi?', [
              ['Steffi soll beim Lauf mitmachen.', true], ['Steffi soll beim Lauf zuschauen.'], ['Steffi soll eine Gruppe suchen.'],
            ], 'Il manque une personne dans le groupe de l’entreprise : « Läufst du mit? »'),
          ],
        },
        {
          teil: 4, title: 'Anzeigen',
          lesson: { description: paragraphes(...ANZEIGEN.map(([letter, text]) => lignes(`ANZEIGE ${letter}`, text))) },
          questions: [
            choice('q1', 'Herr Becker arbeitet im Büro und hat oft Rückenschmerzen. Er hat nur in der Mittagspause Zeit.', [
              ['Anzeige A'], ['Anzeige C'], ['Anzeige D', true], ['Keine Anzeige'],
            ], 'Annonce D : exercices pour le dos des employés de bureau, le mardi de 12 h 15 à 12 h 45, pendant la pause de midi.'),
            choice('q2', 'Frau Yıldız möchte lernen, wie man schnell und gesund kocht. Sie arbeitet jeden Tag bis 17 Uhr.', [
              ['Anzeige A', true], ['Anzeige D'], ['Anzeige F'], ['Keine Anzeige'],
            ], 'Annonce A : cuisine saine et rapide, le mercredi de 18 h à 21 h, donc après son travail.'),
            choice('q3', 'Lars möchte am Samstag mit Freunden eine Radtour machen. Er braucht dafür ein Fahrrad.', [
              ['Anzeige B'], ['Anzeige E', true], ['Anzeige F'], ['Keine Anzeige'],
            ], 'Annonce E : l’atelier loue des vélos (« Leihräder ») et ouvre aussi le samedi.'),
            choice('q4', 'Frau Hahn sucht einen Sportkurs am Sonntagvormittag.', [
              ['Anzeige C'], ['Anzeige D'], ['Anzeige F'], ['Keine Anzeige', true],
            ], 'Le yoga du parc (C) a lieu le samedi, le tennis de table (F) le lundi et le vendredi soir : aucune annonce ne propose le dimanche.'),
            choice('q5', 'Henrik möchte in einem Verein Sport machen, am liebsten abends nach der Arbeit.', [
              ['Anzeige C'], ['Anzeige E'], ['Anzeige F', true], ['Keine Anzeige'],
            ], 'Annonce F : le club de tennis de table cherche des membres ; entraînement des adultes à partir de 19 h.'),
          ],
        },
      ],
    }),
    epreuve('hoeren', {
      parts: [
        {
          teil: 1, title: 'Ansagen und Nachrichten',
          lesson: { description: 'Durchsagen, Nachrichten auf dem Anrufbeantworter und Informationen im Radio.' },
          questions: [
            choice('q1', 'Was ist heute ab 16 Uhr geschlossen?', [['Die Sauna'], ['Das große Becken', true], ['Das kleine Becken']],
              'Le grand bassin ferme à seize heures pour l’entraînement ; le petit bassin et le sauna restent ouverts jusqu’à vingt-deux heures.'),
            choice('q2', 'Was soll Anja zum Kochkurs mitbringen?', [['Ein Messer'], ['Einen Kuchen'], ['Eine Schürze', true]],
              '« Messer gibt es dort, aber bring bitte eine Schürze mit. »'),
            choice('q3', 'Was sollen Autofahrer am Sonntag machen?', [
              ['Über die Ringstraße fahren', true], ['Erst ab neun Uhr losfahren'], ['Am Stadtsee parken'],
            ], 'La Seestraße est fermée : « Autofahrer fahren bitte über die Ringstraße. » Neuf heures, c’est le départ de la course.'),
            choice('q4', 'Wann ist das Probetraining?', [['Am Mittwoch um 17 Uhr'], ['Am Donnerstag um 7 Uhr'], ['Am Donnerstag um 17 Uhr', true]],
              '« nicht am Mittwoch, sondern am Donnerstag um siebzehn Uhr ».'),
            choice('q5', 'Was rät die Sprecherin?', [['Mehr Saft trinken'], ['Wasser oder Tee trinken', true], ['Keinen Kaffee trinken']],
              'Il faut boire au moins un litre et demi d’eau ou de thé par jour. Le café et le jus ne comptent pas, mais elle ne les interdit pas.'),
          ],
          placements: ANSAGEN.map(([key], index) => support(key, { questionId: `q${index + 1}`, caption: `Text ${index + 1}` })),
        },
        {
          teil: 2, title: 'Eine Woche ohne Auto',
          lesson: { description: 'Niklas und seine Mutter planen die Woche. Wer fährt womit?' },
          questions: [
            choice('q1', 'Wie kommt Niklas zur Schule?', [['Mit dem Bus'], ['Mit dem Fahrrad', true], ['Zu Fuß'], ['Mit der Straßenbahn']],
              'Niklas : « mit dem Fahrrad, wie immer ».'),
            choice('q2', 'Wie kommt der Vater zur Arbeit?', [['Mit dem Fahrrad'], ['Mit dem Bus'], ['Mit dem Zug', true], ['Mit dem Taxi']],
              'Il voulait d’abord prendre le vélo, mais son entreprise est à trente kilomètres : « Er nimmt lieber den Zug. »'),
            choice('q3', 'Wie fährt die Oma am Mittwoch zum Arzt?', [['Mit dem Bus', true], ['Mit dem Taxi'], ['Mit dem Zug'], ['Zu Fuß']],
              'Elle voulait appeler un taxi, « Aber jetzt fährt sie mit dem Bus ».'),
            choice('q4', 'Wie kommt die Mutter ins Büro?', [['Mit dem Fahrrad'], ['Zu Fuß'], ['Mit dem Bus'], ['Mit der Straßenbahn', true]],
              '« Ich fahre mit der Straßenbahn. Mit dem Fahrrad brauche ich zu lange. »'),
            choice('q5', 'Wie kommt Onkel Theo zur Arbeit?', [['Mit dem Zug'], ['Zu Fuß', true], ['Mit der Straßenbahn'], ['Mit dem Taxi']],
              '« Theo geht zu Fuß. Seine Arbeit ist nur zwei Straßen weiter. »'),
          ],
          placements: [support(OHNE_AUTO[0])],
        },
        {
          teil: 3, title: 'Kurze Gespräche',
          lesson: { description: 'Gespräche in der Arztpraxis, im Büro, unter Freunden und im Sportzentrum.' },
          questions: [
            choice('q1', 'Was soll der Mann machen?', [['Tabletten nehmen'], ['Fieber messen'], ['Viel Tee trinken', true]],
              'Simple rhume : « Sie brauchen keine Tabletten. Trinken Sie viel heißen Tee … »'),
            choice('q2', 'Wie viel bezahlt die Frau?', [['19 Euro'], ['38 Euro', true], ['48 Euro']],
              'Dix-neuf euros par personne, pour elle et son mari : « achtunddreißig Euro ».'),
            choice('q3', 'Was macht die Frau am Sonntag?', [
              ['Sie wandert fünfzehn Kilometer.'], ['Sie kommt nur zum Picknick.', true], ['Sie geht wegen ihres Knies zum Arzt.'],
            ], 'Son genou lui fait encore mal : « Ich komme lieber nur zum Picknick am Ende. »'),
            choice('q4', 'Was macht der Mann in der Mittagspause?', [['Er geht um den See.'], ['Er kauft Obst.'], ['Er arbeitet weiter.', true]],
              'Il doit finir un rapport avant deux heures ; c’est sa collègue qui lui rapporte une pomme.'),
            choice('q5', 'Was kauft der Mann?', [['Eine Zehnerkarte', true], ['Eine Tageskarte'], ['Eine Mitgliedschaft']],
              'Il ne veut pas devenir membre tout de suite : « Dann nehme ich erst einmal die Zehnerkarte. »'),
          ],
          placements: GESPRAECHE.map(([key], index) => support(key, { questionId: `q${index + 1}`, caption: `Gespräch ${index + 1}` })),
        },
        {
          teil: 4, title: 'Ein Interview im Radio',
          lesson: { description: 'Die Sendung „Gesund durch den Tag“ stellt Andrea Kessler vor.' },
          questions: [
            richtigFalsch('q1', 'Frau Kessler arbeitet in einem Krankenhaus.', 'falsch',
              'Elle est kinésithérapeute et va dans les entreprises (« besuchen Firmen »).'),
            richtigFalsch('q2', 'Für die Übungen braucht man keine Sportkleidung.', 'richtig',
              '« Man braucht keine Sportkleidung und keine Matte. »'),
            richtigFalsch('q3', 'Am Anfang machen alle Mitarbeiter gern mit.', 'falsch',
              '« Am Anfang lachen viele » : c’est seulement après deux ou trois semaines qu’ils ne veulent plus manquer la pause.'),
            richtigFalsch('q4', 'In einer Firma machen die Mitarbeiter jetzt jeden Morgen Gymnastik.', 'richtig',
              '« Eine Firma macht jetzt sogar jeden Morgen zusammen Gymnastik. »'),
            richtigFalsch('q5', 'Frau Kessler sagt: Man soll lieber den Aufzug nehmen.', 'falsch',
              'C’est l’inverse : « Nehmen Sie die Treppe, nicht den Aufzug. »'),
          ],
          placements: [support(INTERVIEW[0])],
        },
      ],
    }),
    epreuve('schreiben', {
      parts: [
        {
          teil: 1, title: 'Eine Nachricht an Jule',
          lesson: { description: 'Samedi matin, vous avez entraînement de volley avec votre équipe. Mais depuis hier, vous avez de la '
            + 'fièvre et vous ne pouvez pas venir. Vous écrivez à Jule, une joueuse de votre équipe.' },
          mission: {
            written: { prompt: 'Envoyez à Jule un message amical (du) sur ces trois points : 1) vous ne venez pas samedi, et pour '
              + 'quelle raison ; 2) elle peut prévenir l’entraîneur pour vous ? 3) à quelle date a lieu le prochain entraînement ?' },
            criteria: adapte(GRILLES.a2.ecrit, {
              aufgabe: 'Tâche : absence et raison, service demandé, question sur le prochain entraînement ; registre du, salutation et fin' }),
          },
        },
        {
          teil: 2, title: 'Eine E-Mail an die Arztpraxis',
          lesson: { description: 'Vous prenez chaque jour un médicament contre l’hypertension, et il ne vous en reste que pour une '
            + 'semaine. Il vous faut une nouvelle ordonnance. Vous écrivez au cabinet de votre médecin, la docteure Albrecht.' },
          mission: {
            written: { prompt: 'Rédigez pour le cabinet un courriel poli (Sie) d’une quarantaine de mots, sur ces trois points : '
              + '1) qui vous êtes et ce dont vous avez besoin ; 2) quand vous pouvez passer prendre l’ordonnance ; 3) un '
              + 'rendez-vous de contrôle, avec vos disponibilités.' },
            criteria: adapte(GRILLES.a2.ecrit, {
              aufgabe: 'Tâche : ordonnance demandée, question sur le retrait, rendez-vous de contrôle et disponibilités ; registre Sie et formules du courriel' }),
          },
        },
      ],
    }),
    epreuve('sprechen', {
      parts: [
        {
          teil: 1, title: 'Fragen zur Person',
          lesson: { description: lignes('Votre interlocuteur s’appelle Malte. Il vous pose quatre questions sur la santé et le sport.', '',
            'VOS CARTES · GESUNDHEIT UND SPORT', KARTEN.join(' · ')) },
          mission: {
            oral: { prompt: 'Répondez aux questions de Malte. Ensuite, c’est votre tour : formulez une question à partir de chaque carte.' },
          },
          placements: [support(k('sprechen', 1, 'malte')), support(k('sprechen', 1, 'karten'))],
        },
        {
          teil: 2, title: 'Über sich sprechen',
          lesson: { description: lignes('VOTRE CARTE · BEWEGUNG IM ALLTAG', PUNKTE.join(' · ')) },
          mission: {
            oral: { prompt: 'Racontez comment vous bougez au quotidien en reprenant chaque mot-clé ; à la fin, l’examinatrice vous '
              + 'demande ce que vous faites quand vous êtes très stressé(e).' },
            criteria: adapte(GRILLES.a2.oral, { aufgabe: 'Tâche : les quatre mots-clés traités avec des détails, réponse à la question finale' }),
          },
          placements: [support(k('sprechen', 2, 'pruefung')), support(k('sprechen', 2, 'karte'))],
        },
        {
          teil: 3, title: 'Einen Besuch planen',
          lesson: { description: paragraphes(
            'Votre amie Clara est à l’hôpital après une opération du genou. Ronja et vous voulez aller la voir dimanche, pendant '
              + 'environ une heure. Visites : de 10 h à 12 h et de 14 h à 18 h.',
            lignes('VOTRE AGENDA · SONNTAG', ...KALENDER.map(([zeit, termin]) => `${zeit}: ${termin}`))) },
          mission: {
            oral: { prompt: 'Comparez les propositions de Ronja avec votre agenda, choisissez ensemble l’heure de la visite, puis '
              + 'décidez ce que vous apportez à Clara.' },
            criteria: adapte(GRILLES.a2.oral, { aufgabe: 'Tâche : réactions aux propositions, heure de visite commune, accord sur ce que l’on apporte' }),
          },
          placements: [support(k('sprechen', 3, 'ronja')), support(k('sprechen', 3, 'kalender'))],
        },
      ],
    }),
  ],
  media: [
    image(k('lesen', 1, 'schwimmen'), 'Im Hallenbad', 'Pictogramme de vagues stylisées, pour une piscine, sur fond clair.',
      { layout: 'single', icon: 'waves' }),
    image(k('lesen', 2, 'wegweiser'), 'Wegweiser · Sport- und Gesundheitszentrum am See',
      'Panneau d’un centre de sport et de santé sur cinq niveaux : kinésithérapie, massage et nutrition au 3e ; cours et mur '
        + 'd’escalade au 2e ; fitness, vestiaires et garde d’enfants au 1er ; accueil, café et magasin de sport au rez-de-chaussée ; '
        + 'piscine, sauna et vélos au sous-sol.', {
        layout: 'table', icon: 'signpost', title: 'Sportzentrum am See · Wegweiser', columns: ['Etage', 'Räume und Angebote'],
        rows: WEGWEISER.map(([etage, text]) => [etage, text]), rowIcons: WEGWEISER.map(([, , icon]) => icon), size: 24 }),
    ...ANSAGEN.map(([key, title, script]) => son(key, title, script)),
    son(...OHNE_AUTO),
    ...GESPRAECHE.map(([key, title, script]) => son(key, title, script)),
    son(...INTERVIEW),
    son(k('sprechen', 1, 'malte'), 'Fragen zur Person · les questions de Malte', [
      ['sprecherin', 'Teil eins. Ihr Gesprächspartner ist Malte. Er hat vier Fragen zum Thema Gesundheit und Sport. Antworten Sie '
        + 'bitte.', 'Prüferin'], pause(1),
      ['mann2', 'Welchen Sport machst du gern?', 'Malte'], pause(3),
      ['mann2', 'Was isst du am liebsten zum Frühstück?', 'Malte'], pause(3),
      ['mann2', 'Wie viele Stunden schläfst du in der Nacht?', 'Malte'], pause(3),
      ['mann2', 'Was machst du, wenn du krank bist?', 'Malte'], pause(3),
      ['sprecherin', 'Danke schön. Nun stellen Sie Malte Fragen. Ihre vier Karten heißen: Verein, Kochen, Fahrrad und Wandern.',
        'Prüferin'],
    ]),
    image(k('sprechen', 1, 'karten'), 'Karten · Gesundheit und Sport',
      'Quatre cartes « Gesundheit und Sport » : club, cuisine, vélo, randonnée.', {
        layout: 'cards', size: 30, cards: [
          { icon: 'users', title: 'Gesundheit und Sport', lines: [{ text: KARTEN[0] }] },
          { icon: 'cooking-pot', title: 'Gesundheit und Sport', lines: [{ text: KARTEN[1] }] },
          { icon: 'bike', title: 'Gesundheit und Sport', lines: [{ text: KARTEN[2] }] },
          { icon: 'mountain', title: 'Gesundheit und Sport', lines: [{ text: KARTEN[3] }] },
        ] }),
    son(k('sprechen', 2, 'pruefung'), 'Über sich sprechen · consigne de l’examinatrice', [
      ['sprecherin', 'Teil zwei. Das Thema Ihrer Karte heißt: Bewegung im Alltag. Bitte erzählen Sie, wie Sie sich bewegen.', 'Prüferin'],
      pause(1),
      ['sprecherin', 'Ihre Stichwörter sind: Welcher Sport? Wie oft? Allein oder in der Gruppe? Und Ihr Weg zur Arbeit.', 'Prüferin'],
      pause(1.5),
      ['sprecherin', 'Und am Ende meine Frage an Sie: Was machen Sie, wenn Sie viel Stress haben?', 'Prüferin'],
    ]),
    image(k('sprechen', 2, 'karte'), 'Karte · Bewegung im Alltag',
      'Carte « Bewegung im Alltag » avec quatre mots-clés : quel sport, à quelle fréquence, seul ou en groupe, le trajet jusqu’au travail.', {
        layout: 'document', icon: 'activity', title: 'Bewegung im Alltag', lines: PUNKTE.map((text) => ({ text })), size: 34, center: true }),
    son(k('sprechen', 3, 'ronja'), 'Einen Besuch planen · les propositions de Ronja', [
      ['sprecherin', 'Teil drei. Ihre Freundin Clara liegt nach einer Operation im Krankenhaus. Sie und Ronja möchten Clara am '
        + 'Sonntag besuchen. Finden Sie eine Zeit.', 'Prüferin'],
      pause(1),
      ['frau3', 'Hallo! Am Sonntagvormittag laufe ich beim Volkslauf mit, der ist erst um zwölf zu Ende. Am Nachmittag habe ich Zeit.',
        'Ronja'],
      pause(3),
      ['frau3', 'Wollen wir um vier ins Krankenhaus gehen? Die Besuchszeit ist bis achtzehn Uhr.', 'Ronja'],
      pause(3),
      dit(['frau3', 'Und was bringen wir Clara mit? Blumen sind im Krankenhaus leider nicht erlaubt. Hast du eine Idee?', 'Ronja'], { Blumen: 'Bluhmen' }),
    ]),
    image(k('sprechen', 3, 'kalender'), 'Ihr Kalender · Sonntag',
      'Agenda du dimanche : 8 h 30 à 10 h piscine ; 10 h à 11 h 30 rien de prévu ; 11 h 30 à 14 h déjeuner chez les parents ; '
        + '14 h à 15 h 30 rien de prévu ; 15 h 30 à 17 h yoga au parc ; dès 18 h barbecue avec les voisins.', {
        layout: 'table', icon: 'calendar-days', title: 'Sonntag', subtitle: 'Mein Kalender', columns: ['Zeit', 'Termin'],
        rows: KALENDER, size: 28 }),
  ],
};

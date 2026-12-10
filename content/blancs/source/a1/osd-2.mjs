// Examen blanc A1 · sujet 2 « Freizeit und Wetter » (lot R16, EVO-018 et EVO-020), format de type ÖSD Zertifikat A1 (ZA1) :
// Lesen (25 min), Hören (ca. 10 min), Schreiben (20 min), Sprechen (ca. 10 min, examinatrice simulée). Structure imposée par
// _level.mjs ; situations tirées de sujets[2].themes (week-end, temps et saisons, cours du soir, ludothèque, fête de quartier
// et marché de Noël, animaux domestiques). Textes, écoutes et tâches originaux : format public imité, aucun sujet officiel,
// Modellsatz ni manuel lu ou repris ; aucun thème, texte ni prénom de dejaPris. Lexique d'Autriche ou de Suisse dans cinq
// des douze sons (Glace, Kassa, Semmeln et Marillen, Jänner, Velo), expliqué dans le corrigé ; la synthèse n'imite aucun
// accent. Sons : nombres, heures et prix écrits comme on les dit.
import { GRILLES, adapte, choice, cles, epreuve, image, lignes, paragraphes, partagee, pause, richtigFalsch, son, support } from '../../lib.mjs';

/**
 * Prononciation imposée d'une réplique (say, lue par la synthèse seulement ; texte, transcription et contrôles inchangés) :
 * chaque mot de « graphies » est remplacé par une graphie que la voix lit à la manière suisse (Velo : [v] et non [f] ;
 * Glace : [ˈɡlasə]).
 */
const dit = ([voice, text, name], graphies) => [voice, text, name ?? '', Object.entries(graphies)
  .reduce((say, [mot, graphie]) => say.replace(new RegExp(`(?<!\\p{L})${mot}(?!\\p{L})`, 'gu'), graphie), text)];

const k = cles('a1', 2);

// --- Lesen ---------------------------------------------------------------------------------------------------------------

const SMS = 'Hallo Sonja, am Sonntag soll es warm und sonnig sein. Gehen wir am Nachmittag im Stadtpark spazieren? Danach gehen wir '
  + 'ins Museum, am Sonntag kostet der Eintritt nichts. Ich hole dich um zwei ab. Bring deine Sonnenbrille mit! Kathi';
const ZETTEL = 'Liebe Frau Moser, ich fahre am Freitag für drei Tage zu meiner Schwester. Können Sie bitte meine Katze Minka füttern? '
  + 'Das Futter steht in der Küche. Minka bekommt morgens und abends eine kleine Dose. Den Schlüssel bringe ich Ihnen am '
  + 'Donnerstag. Danke! Hans Lechner';
const AUSHANG = 'Kochkurs „Suppen für den Winter“: Nächsten Mittwoch kochen wir nicht in der Schulküche, sondern in Raum 12 im ersten '
  + 'Stock. Wir beginnen wie immer um 18 Uhr.';

/** Annonces de la partie 2 : titre, texte. */
const AUSHAENGE = [
  ['Ludothek im Stadtteilzentrum', 'Spiele ausleihen statt kaufen! Brettspiele und Puzzles für Kinder und Erwachsene. Ein Spiel kostet '
    + '1 Euro pro Woche. Geöffnet: Dienstag und Freitag, 15 bis 18 Uhr.'],
  ['Fotokurs am Abend', 'Schöne Fotos mit dem Handy: fünf Abende, immer donnerstags von 18.30 bis 20 Uhr. Preis: 45 Euro. Sie '
    + 'brauchen keine Kamera, nur Ihr Handy.'],
  ['Kino unter Sternen', 'Im Juli zeigen wir jeden Freitag um 21.30 Uhr einen Film im Schlosspark. Karten nur an der Abendkasse: '
    + 'Erwachsene 6 Euro, Kinder bis 12 Jahre 3 Euro.'],
  ['Stadtpark', 'Achtung, Sturm! Der Park ist ab heute geschlossen, denn es fallen Äste von den Bäumen. Ab Montag ist der Park wieder offen.'],
  ['Straßenfest in der Lindengasse', 'Am Samstag ab 14 Uhr: Musik, Spiele für Kinder und Essen aus vielen Ländern. Bitte bringen '
    + 'Sie Ihre eigenen Teller und Becher mit, wir wollen keinen Müll!'],
];

/** Petites annonces de la partie 3 (a à f). */
const ANGEBOTE = [
  ['a', 'Malkurs für Kinder von 7 bis 12 Jahren: jeden Samstag von 10 bis 12 Uhr im Jugendzentrum. Farben und Pinsel bekommen Sie bei uns.'],
  ['b', 'Spieleabend in der Stadtbibliothek: jeden Freitag ab 19 Uhr, nur für Erwachsene. Wir spielen Brettspiele und Karten. Neue Leute '
    + 'sind herzlich willkommen!'],
  ['c', 'Sie fahren weg? Ich (45) füttere Ihre Katze oder gehe mit Ihrem Hund spazieren, auch in den Sommerferien.'],
  ['d', 'Familiensonntag im Stadtmuseum: Jeden Sonntag basteln Kinder ab 6 Jahren mit Papier und Holz. Die Eltern trinken in der Zeit '
    + 'Kaffee im Museumscafé.'],
  ['e', 'Verkaufe warme Winterjacke für Herren, Größe L, blau, fast neu. Nur 30 Euro!'],
  ['f', 'Unser Chor sucht neue Sängerinnen und Sänger! Wir singen jeden Donnerstag um 19.30 Uhr im Gemeindehaus. Sie müssen keine Noten '
    + 'lesen können.'],
];
const ANZEIGEN = partagee(ANGEBOTE.map(([letter]) => `Anzeige ${letter}`));

// --- Hören : scripts (transcriptions jamais servies) ---------------------------------------------------------------------

const DURCHSAGEN = [
  ['freibad', 'Durchsage 1 · Im Freibad', [
    dit(['sprecherin', 'Liebe Badegäste! Heute ist es sehr heiß. Darum ist das Freibad bis einundzwanzig Uhr offen. Und am '
      + 'Kiosk bekommen alle Kinder eine Glace gratis!', 'Durchsage'], { Glace: 'Glasse' }),
  ]],
  ['bergbahn', 'Durchsage 2 · An der Bergbahn', [
    ['sprecher', 'Liebe Gäste, wegen Sturm fährt die Bergbahn heute leider nicht. Ihr Geld für die Karten bekommen Sie an der Kassa '
      + 'zurück. Morgen fahren wir wieder ab acht Uhr.', 'Durchsage'],
  ]],
  ['weihnachtsmarkt', 'Durchsage 3 · Auf dem Weihnachtsmarkt', [
    ['sprecherin', 'Liebe Gäste auf dem Weihnachtsmarkt! Um achtzehn Uhr singt der Kinderchor vor der Kirche. Und am Stand neben '
      + 'dem Rathaus gibt es heißen Tee für nur einen Euro.', 'Durchsage'],
  ]],
  ['hundekurs', 'Durchsage 4 · Beim Hundekurs', [
    ['sprecher', 'Eine Information für alle Hundebesitzer: Es regnet sehr stark. Der Hundekurs ist heute nicht auf der Wiese, sondern '
      + 'in der Halle neben dem Parkplatz. Wir beginnen wie immer um zehn Uhr.', 'Durchsage'],
  ]],
];

const AUSFLUG = [k('hoeren', 2, 'sonntag'), 'Gespräch · Hannes und Resi planen den Sonntag', [
  ['mann', 'Servus, Resi! Hast du am Sonntag schon etwas vor?', 'Hannes'], pause(0.5),
  ['frau', 'Servus, Hannes! Nein, noch nicht. Im Radio sagen sie, am Sonntag wird es warm, fast zwanzig Grad.', 'Resi'], pause(0.5),
  ['mann', 'Super! Gehen wir dann im Wald spazieren? Und zu Mittag machen wir ein Picknick am Bach.', 'Hannes'], pause(0.5),
  ['frau', 'Gute Idee! Ich bringe Semmeln mit Käse und ein paar Marillen mit.', 'Resi'], pause(0.5),
  ['mann', 'Fein, und ich bringe etwas zu trinken. Treffen wir uns um zehn an der Bushaltestelle?', 'Hannes'], pause(0.5),
  ['frau', 'Um zehn? Das ist mir zu früh, am Sonntag schlafe ich gern lang. Sagen wir um elf?', 'Resi'], pause(0.5),
  ['mann', 'Gut, dann um elf. Nimmst du deinen Hund mit?', 'Hannes'], pause(0.5),
  ['frau', 'Natürlich! Bello läuft doch so gern im Wald.', 'Resi'], pause(0.5),
  ['mann', 'Und was machen wir, wenn es am Sonntag doch regnet?', 'Hannes'], pause(0.5),
  ['frau', 'Dann kommst du zu mir. Wir trinken Kaffee und spielen Karten.', 'Resi'], pause(0.5),
  ['mann', 'Abgemacht! Bis Sonntag, Resi.', 'Hannes'],
]];

const NACHRICHTEN = [
  ['tanzschule', 'Nachricht 1 · Für Frau Steiner', [
    ['frau2', 'Grüß Gott, Frau Steiner, hier ist die Tanzschule am Hauptplatz. Ihr Walzerkurs beginnt nicht am zwölften Dezember, '
      + 'sondern erst am zwölften Jänner. Die Uhrzeit bleibt gleich, neunzehn Uhr. Auf Wiederhören!', 'Tanzschule'],
  ]],
  ['reto', 'Nachricht 2 · Für Selina', [
    dit(['mann3', 'Hallo Selina, hier ist Reto. Kommst du am Samstag mit ins Kino im Park? Ich fahre mit dem Velo hin, das geht '
      + 'schnell. Treffen wir uns um acht vor dem Eingang? Und nimm eine warme Jacke mit!', 'Reto'], { Velo: 'Welo' }),
  ]],
  ['magdalena', 'Nachricht 3 · Für Herrn Gruber', [
    ['frau3', 'Hallo, Herr Gruber, hier ist Magdalena, Ihre Nachbarin. Ich gehe morgen gern mit Ihrem Hund spazieren. Aber ich kann '
      + 'erst um fünf, nicht um drei. Ich arbeite bis vier Uhr. Ist das in Ordnung?', 'Magdalena'],
  ]],
  ['ludothek', 'Nachricht 4 · Für Herrn Aigner', [
    ['mann2', 'Guten Tag, Herr Aigner, hier ist die Ludothek. Sie haben eines unserer Spiele schon seit drei Wochen zu Hause. Bitte '
      + 'bringen Sie es bis Freitag zurück, denn andere Familien warten schon darauf. Danke!', 'Ludothek'],
  ]],
];

/** Un son par question (« Durchsage 1 »…) ; clés k('hoeren', teil, suffixe). */
const hoerSupports = (teil, list, label) => list.map(([suffix], index) => support(k('hoeren', teil, suffix),
  { questionId: `q${index + 1}`, caption: `${label} ${index + 1}` }));
const hoerMedia = (teil, list) => list.map(([suffix, title, script]) => son(k('hoeren', teil, suffix), title, script));

// --- Schreiben -----------------------------------------------------------------------------------------------------------

const AYUMI = 'Ayumi Tanaka kommt aus Japan. Sie wohnt mit ihrem Mann und ihren zwei Söhnen in der Gartenstraße 12. Die Familie spielt '
  + 'sehr gern zusammen. Darum möchte Ayumi eine Familienkarte für die Ludothek. Die Karte kostet 20 Euro im Jahr. Ayumi bezahlt '
  + 'nicht bar, sondern mit Karte. Die Spiele holt sie am liebsten am Freitag ab, denn am Wochenende hat die ganze Familie Zeit.';

export default {
  sujet: 2,
  format: 'osd-a1',
  title: 'Freizeit und Wetter',
  sections: [
    epreuve('lesen', { parts: [
      {
        teil: 1, title: 'Nachrichten für das Wochenende',
        lesson: { description: paragraphes(lignes('TEXT 1 · SMS', SMS), lignes('TEXT 2 · ZETTEL AN DER TÜR', ZETTEL),
          lignes('TEXT 3 · AUSHANG IN DER VOLKSHOCHSCHULE', AUSHANG)) },
        questions: [
          richtigFalsch('q1', 'Text 1 · Sonja und Kathi gehen am Sonntagvormittag spazieren.', 'falsch',
            'Kathi propose la promenade « am Nachmittag », l’après-midi : elle passe chercher Sonja à deux heures.'),
          richtigFalsch('q2', 'Text 1 · Am Sonntag bezahlt man im Museum nichts.', 'richtig',
            '« am Sonntag kostet der Eintritt nichts » : le dimanche, l’entrée du musée est gratuite.'),
          richtigFalsch('q3', 'Text 2 · Herr Lechner ist am Wochenende nicht zu Hause.', 'richtig',
            'Il part vendredi pour trois jours chez sa sœur : vendredi, samedi et dimanche, il n’est pas là.'),
          richtigFalsch('q4', 'Text 2 · Minka bekommt nur am Abend Futter.', 'falsch',
            '« Minka bekommt morgens und abends eine kleine Dose » : la chatte mange matin et soir.'),
          richtigFalsch('q5', 'Text 3 · Nächste Woche ist der Kochkurs in einem anderen Raum.', 'richtig',
            'Mercredi prochain, le cours n’a pas lieu dans la cuisine de l’école, mais « in Raum 12 im ersten Stock ». L’heure ne change pas.'),
        ],
      },
      {
        teil: 2, title: 'Anzeigen in der Stadt',
        lesson: { description: paragraphes(...AUSHAENGE.map(([title, text], index) => lignes(`ANZEIGE ${index + 1} · ${title}`, text))) },
        questions: [
          choice('q1', 'Anzeige 1 · Wann kann man in der Ludothek Spiele ausleihen?', [
            ['Am Dienstagnachmittag', true], ['Am Montagvormittag'], ['Jeden Tag bis 18 Uhr'],
          ], 'La ludothèque est ouverte « Dienstag und Freitag, 15 bis 18 Uhr » : le mardi après-midi, c’est possible. Elle n’ouvre ni le lundi ni tous les jours.'),
          choice('q2', 'Anzeige 2 · Was braucht man für den Fotokurs?', [['Eine gute Kamera'], ['Einen Computer'], ['Ein Handy', true]],
            '« Sie brauchen keine Kamera, nur Ihr Handy » : le cours apprend à photographier avec son téléphone portable.'),
          choice('q3', 'Anzeige 3 · Sie gehen mit Ihrem Sohn ins Kino. Er ist zehn Jahre alt. Was kostet seine Karte?', [
            ['Nichts'], ['3 Euro', true], ['6 Euro'],
          ], 'Les enfants jusqu’à 12 ans paient 3 euros (« Kinder bis 12 Jahre 3 Euro ») ; 6 euros, c’est le prix pour un adulte.'),
          choice('q4', 'Anzeige 4 · Wann können Sie wieder in den Park gehen?', [['Heute Abend'], ['Am Wochenende'], ['Ab Montag', true]],
            'À cause de la tempête, le parc est fermé dès aujourd’hui : « Ab Montag ist der Park wieder offen. »'),
          choice('q5', 'Anzeige 5 · Was sollen die Gäste zum Straßenfest mitbringen?', [
            ['Teller und Becher', true], ['Kuchen und Salat'], ['Spiele für Kinder'],
          ], '« Bitte bringen Sie Ihre eigenen Teller und Becher mit » : la fête ne veut pas de déchets. Les jeux pour enfants sont prévus sur place.'),
        ],
      },
      {
        teil: 3, title: 'Freizeitangebote',
        lesson: { description: paragraphes(...ANGEBOTE.map(([letter, text]) => lignes(`ANZEIGE ${letter}`, text))) },
        sharedOptions: ANZEIGEN.sharedOptions,
        questions: [
          ANZEIGEN.question('q1', 'Person 1 · Livia ist neun Jahre alt und malt sehr gern. Ihre Mutter sucht für sie einen Kurs am Samstag.',
            'Anzeige a', 'Annonce a : un cours de peinture pour les enfants de 7 à 12 ans, chaque samedi matin. L’atelier du musée (d) a lieu le dimanche et on y bricole.'),
          ANZEIGEN.question('q2', 'Person 2 · Herr Wimmer singt gern, aber er kann keine Noten lesen. Am Donnerstagabend hat er Zeit.',
            'Anzeige f', 'Annonce f : la chorale chante le jeudi à 19 h 30, et « Sie müssen keine Noten lesen können ».'),
          ANZEIGEN.question('q3', 'Person 3 · Kilian fährt im August zwei Wochen weg. Er sucht jemanden für seine Katze.',
            'Anzeige c', 'Annonce c : une dame nourrit les chats et promène les chiens, « auch in den Sommerferien », donc aussi en août.'),
          ANZEIGEN.question('q4', 'Person 4 · Theresa spielt gern Karten. Sie möchte am Abend neue Leute kennenlernen.',
            'Anzeige b', 'Annonce b : soirée jeux de société et de cartes à la bibliothèque, le vendredi soir ; « Neue Leute sind herzlich willkommen! »'),
          ANZEIGEN.question('q5', 'Person 5 · Valentin friert im Winter. Er braucht eine warme Jacke, aber er hat nicht viel Geld.',
            'Anzeige e', 'Annonce e : une veste d’hiver chaude, presque neuve, pour seulement 30 euros. L’annonce d reste sans personne.'),
        ],
      },
    ] }),
    epreuve('hoeren', { parts: [
      {
        teil: 1, title: 'Durchsagen in der Freizeit',
        lesson: { description: lignes(...DURCHSAGEN.map(([, title]) => title.replace(/^Durchsage (\d) · /u, 'DURCHSAGE $1 · '))) },
        questions: [
          choice('q1', 'Was bekommen Kinder heute gratis?', [['Ein Getränk'], ['Ein Eis', true], ['Eine Eintrittskarte']],
            '« Am Kiosk bekommen alle Kinder eine Glace gratis » : « die Glace » est le mot suisse pour « das Eis », la glace. Seule la glace est offerte, et seulement aux enfants.'),
          choice('q2', 'Wo bekommen die Gäste ihr Geld zurück?', [['An der Kasse', true], ['Im Restaurant'], ['Oben am Berg']],
            '« Ihr Geld … bekommen Sie an der Kassa zurück » : « die Kassa » est le mot autrichien pour « die Kasse », la caisse. La remontée mécanique ne fonctionne pas à cause de la tempête.'),
          choice('q3', 'Was gibt es um 18 Uhr?', [['Tee für einen Euro'], ['Ein Konzert von Kindern', true], ['Ein Fest im Rathaus']],
            '« Um achtzehn Uhr singt der Kinderchor vor der Kirche » : une chorale d’enfants chante. Pour le thé à un euro, l’annonce ne donne pas d’heure ; il n’y a pas de fête à la mairie.'),
          choice('q4', 'Wo ist der Hundekurs heute?', [['Auf der Wiese'], ['Auf dem Parkplatz'], ['In der Halle', true]],
            'Il pleut trop : le cours n’est pas « auf der Wiese, sondern in der Halle neben dem Parkplatz ». Le parking sert seulement de repère.'),
        ],
        placements: hoerSupports(1, DURCHSAGEN, 'Durchsage'),
      },
      {
        teil: 2, title: 'Ein Ausflug am Sonntag',
        lesson: { description: 'Hannes und Resi telefonieren. Sie planen den Sonntag.' },
        questions: [
          richtigFalsch('q1', 'Am Sonntag soll es kalt sein.', 'falsch',
            'À la radio, on annonce du temps chaud : « am Sonntag wird es warm, fast zwanzig Grad ».'),
          richtigFalsch('q2', 'Resi bringt Brötchen und Obst mit.', 'richtig',
            '« Ich bringe Semmeln mit Käse und ein paar Marillen mit » : en Autriche, « die Semmel » est un petit pain (Brötchen) et « die Marille » un abricot (Aprikose).'),
          richtigFalsch('q3', 'Hannes und Resi treffen sich um zehn Uhr.', 'falsch',
            'Dix heures, c’est trop tôt pour Resi : ils se retrouvent « um elf », à onze heures.'),
          richtigFalsch('q4', 'Resis Hund kommt auch mit.', 'richtig',
            '« Natürlich! Bello läuft doch so gern im Wald » : Resi emmène son chien.'),
        ],
        placements: ['q1', 'q2', 'q3', 'q4'].map((questionId) => support(AUSFLUG[0], { questionId, caption: 'Gespräch' })),
      },
      {
        teil: 3, title: 'Nachrichten auf der Mailbox',
        lesson: { description: lignes(...NACHRICHTEN.map(([, title]) => title.replace(/^Nachricht (\d) · /u, 'NACHRICHT $1 · '))) },
        questions: [
          choice('q1', 'Wann beginnt der Walzerkurs?', [['Am 12. Dezember'], ['Am 2. Januar'], ['Am 12. Januar', true]],
            '« nicht am zwölften Dezember, sondern erst am zwölften Jänner » : « Jänner » est le mot autrichien pour « Januar », janvier. Le 12 décembre était l’ancienne date.'),
          choice('q2', 'Wie fährt Reto ins Kino?', [['Mit dem Bus'], ['Mit dem Fahrrad', true], ['Mit dem Auto']],
            '« Ich fahre mit dem Velo hin » : en Suisse, « das Velo » est le vélo (das Fahrrad).'),
          choice('q3', 'Wann geht Magdalena morgen mit dem Hund spazieren?', [['Um fünf Uhr', true], ['Um drei Uhr'], ['Um vier Uhr']],
            '« Aber ich kann erst um fünf, nicht um drei » : elle travaille jusqu’à quatre heures, puis elle promène le chien à cinq heures.'),
          choice('q4', 'Was soll Herr Aigner machen?', [['Ein neues Spiel kaufen'], ['Das Spiel zurückbringen', true], ['Am Freitag anrufen']],
            '« Bitte bringen Sie es bis Freitag zurück » : il garde un jeu de la ludothèque depuis trois semaines, et d’autres familles l’attendent.'),
        ],
        placements: hoerSupports(3, NACHRICHTEN, 'Nachricht'),
      },
    ] }),
    epreuve('schreiben', { parts: [
      {
        teil: 1, title: 'Anmeldung in der Ludothek',
        lesson: { description: paragraphes(
          'Votre voisine japonaise Ayumi Tanaka veut une carte de la ludothèque. Elle vous demande de l’aider à remplir le formulaire.',
          lignes('TEXT', AYUMI),
          lignes('FORMULAR · LUDOTHEK · ANMELDUNG', 'Name: Tanaka · Vorname: Ayumi', '(1) Land: …', '(2) Straße und Hausnummer: …',
            '(3) Personen in der Familie: …', '(4) Bezahlung, bar oder mit Karte: …', '(5) Abholtag: …')) },
        mission: {
          criteria: adapte(GRILLES.a1.ecrit, {
            aufgabe: 'Tâche : cinq réponses exactes, chacune à sa place (pays, adresse, nombre de personnes, paiement, jour)',
            wortschatz: 'Mots : informations recopiées sans faute (Japan, Gartenstraße 12, Freitag)',
            strukturen: 'Forme : une réponse par ligne, précédée du numéro du champ ; nombre écrit en chiffres ou en lettres' }),
        },
        placements: [support(k('schreiben', 1, 'formular'))],
      },
      {
        teil: 2, title: 'Eine Nachricht an Jasmin',
        lesson: { description: 'Votre amie Jasmin vous propose un pique-nique au bord du lac samedi midi. Mais la météo annonce de la '
          + 'pluie et seulement dix degrés. Vous lui écrivez un message.' },
        mission: {
          written: { prompt: 'Votre message parle de ces trois points : 1) remerciez Jasmin pour son idée ; 2) proposez une autre '
            + 'activité pour samedi, à l’intérieur ; 3) demandez à quelle heure et où vous vous retrouvez.' },
          criteria: adapte(GRILLES.a1.ecrit, {
            aufgabe: 'Tâche : remerciement, autre activité proposée, question sur l’heure et le lieu ; salutation et formule finale avec du' }),
        },
      },
    ] }),
    epreuve('sprechen', { parts: [
      {
        teil: 1, title: 'Sich vorstellen',
        lesson: { description: lignes('STICHWÖRTER', 'Name · Alter · Land · Wohnort · Sprachen · Beruf · Hobbys') },
        placements: [support(k('sprechen', 1, 'pruefung'))],
      },
      {
        teil: 2, title: 'Ein Wintertag im Park',
        lesson: { description: 'Regardez l’image « Ein Wintertag im Park ». Dites qui vous voyez, où sont les personnes, quel temps il '
          + 'fait et quels objets vous voyez. Pour finir, l’examinatrice vous pose une question sur vous.' },
        mission: {
          criteria: adapte(GRILLES.a1.oral, { aufgabe: 'Tâche : description de l’image (personnes, lieu, temps, objets) et réponse à la question sur l’hiver' }),
        },
        placements: [support(k('sprechen', 2, 'pruefung')), support(k('sprechen', 2, 'bild'))],
      },
      {
        teil: 3, title: 'Am Eislaufplatz',
        lesson: { description: lignes('SITUATIONSKARTE', 'Ort: Eislaufplatz, an der Kassa', 'Sie möchten: Schlittschuhe leihen',
          'Fragen Sie: Was kostet das? · Wie lange ist der Eislaufplatz heute offen?',
          'L’examinatrice joue l’employée de la caisse (« Kassa » : la caisse, en Autriche).') },
        mission: {
          criteria: adapte(GRILLES.a1.oral, { aufgabe: 'Tâche : demande polie, deux questions (prix, horaires), réponse sur la pointure, remerciement' }),
        },
        placements: [support(k('sprechen', 3, 'pruefung')), support(k('sprechen', 3, 'karte'))],
      },
    ] }),
  ],
  media: [
    ...hoerMedia(1, DURCHSAGEN),
    son(...AUSFLUG),
    ...hoerMedia(3, NACHRICHTEN),
    image(k('schreiben', 1, 'formular'), 'Formular · Ludothek, Anmeldung',
      'Formulaire d’inscription à une ludothèque : nom Tanaka, prénom Ayumi ; cinq cases vides numérotées : pays, rue et numéro, '
        + 'nombre de personnes dans la famille, paiement en espèces ou par carte, jour de retrait des jeux.', {
        layout: 'form', icon: 'dices', title: 'Anmeldung', subtitle: 'Ludothek im Stadtteilzentrum · Familienkarte',
        fields: [
          { label: 'Name', value: 'Tanaka' }, { label: 'Vorname', value: 'Ayumi' },
          { label: 'Land', note: '1', value: null }, { label: 'Straße und Hausnummer', note: '2', value: null },
          { label: 'Personen in der Familie', note: '3', value: null }, { label: 'Bezahlung: bar oder mit Karte?', note: '4', value: null },
          { label: 'Abholtag', note: '5', value: null },
        ], size: 25 }),
    son(k('sprechen', 1, 'pruefung'), 'Sich vorstellen · consigne de l’examinatrice', [
      ['sprecherin', 'Grüß Gott und herzlich willkommen! Wir beginnen mit Teil eins.', 'Prüferin'], pause(1),
      ['sprecherin', 'Bitte stellen Sie sich kurz vor. Wie heißen Sie, wie alt sind Sie, und aus welchem Land kommen Sie?', 'Prüferin'], pause(1),
      ['sprecherin', 'Erzählen Sie auch: Wo wohnen Sie, welche Sprachen sprechen Sie, was arbeiten Sie, und was machen Sie gern am '
        + 'Wochenende?', 'Prüferin'], pause(1),
      ['sprecherin', 'Sie haben ungefähr eine Minute Zeit. Bitte beginnen Sie jetzt.', 'Prüferin'],
    ]),
    son(k('sprechen', 2, 'pruefung'), 'Ein Wintertag im Park · question de l’examinatrice', [
      ['sprecherin', 'Teil zwei. Sehen Sie sich bitte das Bild an. Was sehen Sie? Wer ist auf dem Bild, und wie ist das Wetter?', 'Prüferin'],
      pause(3),
      ['sprecherin', 'Und jetzt noch eine Frage an Sie: Was machen Sie im Winter gern?', 'Prüferin'],
    ]),
    image(k('sprechen', 2, 'bild'), 'Bild · Ein Wintertag im Park',
      'Un parc en hiver : Severin a froid et dit « Brrr, ist das kalt! » ; Michaela appelle son chien : « Komm, Rex! ». '
        + 'Pictogrammes : flocon de neige, chien, thermomètre.', {
        layout: 'scene', setting: 'park', people: [{ name: 'Severin', say: 'Brrr, ist das kalt!' }, { name: 'Michaela', say: 'Komm, Rex!' }],
        items: ['snowflake', 'dog', 'thermometer'] }),
    son(k('sprechen', 3, 'pruefung'), 'Am Eislaufplatz · répliques de l’examinatrice', [
      ['sprecherin', 'Teil drei. Wir spielen eine Szene. Sie sind am Eislaufplatz und möchten Schlittschuhe leihen. Ich arbeite an der '
        + 'Kassa. Bitte beginnen Sie.', 'Prüferin'], pause(3),
      ['sprecherin', 'Grüß Gott! Die Schlittschuhe kosten vier Euro für zwei Stunden. Welche Schuhgröße haben Sie?', 'Prüferin'], pause(3),
      ['sprecherin', 'Gut, hier, bitte. Wir haben heute bis einundzwanzig Uhr offen. Viel Spaß!', 'Prüferin'],
    ]),
    image(k('sprechen', 3, 'karte'), 'Situationskarte · Am Eislaufplatz',
      'Carte de situation : lieu, la caisse de la patinoire ; but, louer des patins ; deux questions à poser, le prix et l’heure de fermeture.', {
        layout: 'cards', size: 30, cards: [
          { icon: 'map-pin', title: 'Ort', lines: [{ text: 'Eislaufplatz, Kassa' }] },
          { icon: 'snowflake', title: 'Sie möchten', lines: [{ text: 'Schlittschuhe leihen' }] },
          { icon: 'wallet', title: 'Fragen Sie', lines: [{ text: 'Preis?' }] },
          { icon: 'clock', title: 'Fragen Sie', lines: [{ text: 'Wie lange offen?' }] },
        ] }),
  ],
};

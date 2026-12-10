// Examen de passage A1 · variante 1 « Wohnen und Nachbarschaft » (lot R9, EVO-017). Formats publics des épreuves de type
// Goethe-Zertifikat A1, telc Deutsch A1, ÖSD A1 imités ; textes, écoutes et tâches originaux, rédigés pour l'examen (aucun
// sujet officiel ni Modellsatz lu ou repris, aucun texte des cours ni des modèles P2). Structure imposée : _level.mjs ;
// situations tirées de variantes[1].themes. Forme parallèle des variantes 2 et 3 (même ordre des tâches dans chaque partie).
import { GRILLES, adapte, choice, cles, epreuve, image, lignes, paragraphes, pause, richtigFalsch, son, support } from '../../lib.mjs';

/**
 * Lot G2 : prononciation imposée d’une réplique (say, lu par la synthèse seulement ; texte, transcription et contrôles
 * inchangés) : chaque mot de « graphies » est remplacé par une graphie que la voix lit correctement.
 */
const dit = ([voice, text, name], graphies) => [voice, text, name ?? '', Object.entries(graphies)
  .reduce((say, [mot, graphie]) => say.replace(new RegExp(`(?<!\\p{L})${mot}(?!\\p{L})`, 'gu'), graphie), text)];

const k = cles('a1', 1);

// --- Lesen ---------------------------------------------------------------------------------------------------------------

const MAIL = ['Hallo Bastian,', 'am Samstag ziehe ich um! Meine neue Wohnung ist in der Lindenallee, nur zehn Minuten vom Park. '
  + 'Sie hat drei Zimmer und eine große Küche. Kannst du mir am Samstag helfen? Wir beginnen um acht Uhr. Mein Bruder bringt '
  + 'ein Auto mit. Am Abend koche ich Spaghetti für alle.', 'Viele Grüße', 'Mira'];
const ZETTEL = ['Liebe Frau Kowalski,', 'Ihr Paket ist bei mir. Ich wohne im ersten Stock, links. Heute bin ich bis 17 Uhr im Büro, '
  + 'aber am Abend bin ich zu Hause. Sie können das Paket dann bis 21 Uhr bei mir abholen. Morgen geht es leider nicht, da '
  + 'fahre ich nach Dresden.', 'Viele Grüße', 'Emil Demir'];

/** Panneaux de la partie 3 : suffixe de la clé, titre, lignes, pictogramme, texte alternatif. */
const SCHILDER = [
  { key: 'aufzug', title: 'Aufzug', icon: 'arrow-up-down',
    lines: ['Der Aufzug ist kaputt.', 'Am Montag kommt ein Techniker.', 'Bitte nehmen Sie bis dahin die Treppe.'],
    alt: 'Affiche dans l’entrée d’un immeuble : l’ascenseur est en panne, un technicien vient lundi ; prendre l’escalier jusque-là.' },
  { key: 'muell', title: 'Unser Müll', icon: 'trash',
    lines: ['Blaue Tonne: Papier', 'Gelbe Tonne: Plastik', 'Glas bitte nicht hier! Glascontainer an der Bushaltestelle'],
    alt: 'Panneau au local à poubelles : poubelle bleue pour le papier, jaune pour le plastique ; le verre va au conteneur de l’arrêt de bus.' },
  { key: 'waschkeller', title: 'Waschkeller', icon: 'washing-machine',
    lines: ['Waschen nur von Montag bis Samstag, 7–21 Uhr.', 'Am Sonntag bleibt der Waschkeller zu.'],
    alt: 'Panneau de la buanderie de la cave : lessive de 7 h à 21 h, du lundi au samedi ; fermée le dimanche.' },
  { key: 'park', title: 'Stadtpark', icon: 'trees',
    lines: ['Fußball spielen: nur auf der großen Wiese.', 'Grillen verboten!', 'Hunde bitte an die Leine.'],
    alt: 'Panneau à l’entrée du parc municipal : football seulement sur la grande pelouse, barbecue interdit, chiens en laisse.' },
  { key: 'wohnung', title: 'Wohnung frei!', icon: 'key-round',
    lines: ['3 Zimmer, Küche, Bad, 2. Stock', 'Frei ab 1. Juni', 'Besichtigung: Samstag, 10–12 Uhr', 'Telefon 0170 5562381'],
    alt: 'Affichette dans une vitrine : appartement de trois pièces au deuxième étage, libre au 1er juin, visite le samedi de 10 h à 12 h, numéro de téléphone.' },
];
const schildText = (schild, index) => lignes(`SCHILD ${index + 1}`, schild.title, ...schild.lines);

// --- Hören : scripts (transcriptions jamais servies) ---------------------------------------------------------------------

const GESPRAECHE = [
  ['wohnung', 'Gespräch 1 · Eine Wohnung im Ahornweg', [
    dit(['frau', 'Guten Tag, ich rufe wegen der Wohnung im Ahornweg an. Hat sie drei Zimmer?', 'Anruferin'], { Ahornweg: 'Aahornweg' }), pause(0.5),
    ['mann', 'Nein, nur zwei. Aber das Wohnzimmer ist sehr groß.', 'Vermieter'], pause(0.5),
    ['frau', 'Gibt es auch einen Balkon?', 'Anruferin'], pause(0.5),
    ['mann', 'Nein, leider nicht. Aber hinter dem Haus ist ein Garten.', 'Vermieter'],
  ]],
  ['lampe', 'Gespräch 2 · Im Lampengeschäft', [
    ['frau3', 'Entschuldigung, was kostet die weiße Lampe hier?', 'Kundin'], pause(0.5),
    ['mann3', 'Die weiße kostet neunundfünfzig Euro. Die graue ist billiger, nur vierunddreißig Euro.', 'Verkäufer'], pause(0.5),
    ['frau3', 'Die graue ist auch schön. Sie passt gut in mein Schlafzimmer. Die nehme ich.', 'Kundin'], pause(0.5),
    ['mann3', 'Gern. Die Kasse ist dort vorne.', 'Verkäufer'],
  ]],
  ['baeckerei', 'Gespräch 3 · In der Bäckerei', [
    ['frau2', 'Guten Morgen! Sechs Brötchen und ein Brot, bitte.', 'Kundin'], pause(0.5),
    ['mann', 'Gern. Das macht sechs Euro vierzig.', 'Verkäufer'], pause(0.5),
    ['frau2', 'Oh, ich habe nur fünf Euro dabei. Dann bitte nur die Brötchen.', 'Kundin'], pause(0.5),
    ['mann', 'Kein Problem. Das macht dann zwei Euro siebzig.', 'Verkäufer'],
  ]],
  ['nachbar', 'Gespräch 4 · Im Treppenhaus', [
    ['mann2', 'Guten Abend! Ich bin Yusuf Kaya, Ihr neuer Nachbar.', 'Yusuf Kaya'], pause(0.5),
    ['frau', 'Hallo, herzlich willkommen! Ich bin Greta Haas. Wohnen Sie auch hier im zweiten Stock?', 'Greta Haas'], pause(0.5),
    ['mann2', 'Nein, im dritten. Die Wohnung links, mit dem kleinen Balkon.', 'Yusuf Kaya'], pause(0.5),
    ['frau', 'Schön! Dann trinken wir bald mal zusammen einen Kaffee.', 'Greta Haas'],
  ]],
  ['haltestelle', 'Gespräch 5 · An der Haltestelle', [
    ['frau3', 'Entschuldigung, fährt hier eine Straßenbahn zum Stadtpark?', 'Frau'], pause(0.5),
    ['mann2', 'Ja, die Linie vier. Aber heute fährt sie nur alle zwanzig Minuten.', 'Mann'], pause(0.5),
    ['frau3', 'Oh. Und wann kommt die nächste?', 'Frau'], pause(0.5),
    ['mann2', 'Um Viertel nach drei. Jetzt ist es fünf vor drei.', 'Mann'],
  ]],
  ['schrank', 'Gespräch 6 · Der Umzug', [
    ['mann3', 'So, hier ist der Schrank. Wohin kommt er? Ins Schlafzimmer?', 'Bastian'], pause(0.5),
    ['frau2', 'Nein, das Schlafzimmer ist zu klein. Der Schrank kommt in den Flur.', 'Mira'], pause(0.5),
    ['mann3', 'In den Flur? Gut. Und das Regal?', 'Bastian'], pause(0.5),
    ['frau2', 'Das Regal kommt ins Wohnzimmer, neben das Fenster.', 'Mira'],
  ]],
];

const DURCHSAGEN = [
  ['moebelhaus', 'Durchsage 1 · Im Möbelhaus', [
    dit(['sprecherin', 'Liebe Kundinnen und Kunden im Möbelhaus Nord! Heute im ersten Stock: alle Stühle für nur neunzehn Euro '
      + 'neunundneunzig. Unser Restaurant im Erdgeschoss ist bis achtzehn Uhr geöffnet.'], { Erdgeschoss: 'Erd-Geschoss' }),
  ]],
  ['strassenbahn', 'Durchsage 2 · Eine Information für Fahrgäste', [
    ['sprecher', 'Eine Information für alle Fahrgäste: Die Straßenbahn Linie drei fährt bis Sonntag nicht zum Hauptbahnhof. '
      + 'Bitte nehmen Sie dort den Bus, Linie dreizehn. Er fährt alle zehn Minuten.'],
  ]],
  ['baumarkt', 'Durchsage 3 · Im Baumarkt', [
    ['sprecherin', 'Achtung, liebe Kunden! Heute schließt unser Baumarkt schon um siebzehn Uhr. Bitte kommen Sie jetzt zur '
      + 'Kasse. Am Samstag haben wir wie immer von acht bis zwanzig Uhr geöffnet.'],
  ]],
  ['strassenfest', 'Durchsage 4 · Ein Tipp im Radio', [
    dit(['sprecher', 'Und hier ein Tipp für das Wochenende: Am Sonntag feiert die Altstadt ihr Straßenfest, mit Musik, Essen und '
      + 'Spielen für Kinder. Das Fest beginnt um elf Uhr am Rathausplatz.'], { Straßenfest: 'Straßen-Fest' }),
  ]],
];

const ANRUFE = [
  ['hausverwaltung', 'Nachricht 1 · Die Hausverwaltung ruft an', [
    ['mann', 'Guten Tag, Frau Brückner, hier ist Klaus Wendt von der Hausverwaltung. Ihr Mietvertrag ist fertig. Kommen Sie bitte '
      + 'am Freitag ins Büro und bringen Sie Ihren Pass mit. Die Miete zahlen Sie erst ab Juni.', 'Herr Wendt'],
  ]],
  ['fabian', 'Nachricht 2 · Fabian ruft Mira an', [
    ['mann2', 'Hallo Mira, hier ist Fabian. Ich helfe dir am Samstag gern! Aber bis halb zehn spiele ich noch Fußball. Ich '
      + 'komme dann um zehn, nicht um acht. Soll ich Getränke mitbringen? Ruf mich an!', 'Fabian'],
  ]],
  ['schluessel', 'Nachricht 3 · Die Nachbarin ruft an', [
    ['frau2', 'Hallo Herr Kaya, hier ist Greta Haas aus dem zweiten Stock. Ich stehe vor dem Haus, und mein Schlüssel ist in '
      + 'der Wohnung! Sie haben doch meinen zweiten Schlüssel. Ich warte im Café gegenüber.', 'Greta Haas'],
  ]],
  ['hausmeister', 'Nachricht 4 · Der Hausmeister ruft an', [
    ['mann3', 'Hallo, hier ist Lorenz, der Hausmeister. Eine Information für alle Mieter: Diese Woche holt die Stadt den Müll '
      + 'nicht am Montag ab, sondern erst am Mittwoch. Bitte stellen Sie die Tonnen am Dienstagabend vor das Haus.', 'Herr Lorenz'],
  ]],
  ['mama', 'Nachricht 5 · Miras Mutter ruft an', [
    ['frau3', 'Hallo Mira, hier ist Mama. Du brauchst doch noch eine Lampe für die neue Wohnung. Eine Lampe habe ich leider '
      + 'nicht, aber eine Kaffeemaschine, fast neu. Möchtest du sie? Papa bringt sie dir am Sonntag.', 'Mama'],
  ]],
];

/** Un son par question ; légende « Gespräch 1 »… ; clés k('hoeren', teil, suffixe). */
const hoerSupports = (teil, list, label) => list.map(([suffix], index) => support(k('hoeren', teil, suffix),
  { questionId: `q${index + 1}`, caption: `${label} ${index + 1}` }));
const hoerMedia = (teil, list) => list.map(([suffix, title, script]) => son(k('hoeren', teil, suffix), title, script));

// --- Schreiben -----------------------------------------------------------------------------------------------------------

const ANA = 'Ana Ferreira ist 34 Jahre alt und kommt aus Brasilien. Seit dem 1. März wohnt sie in Neustadt, Ahornweg 3, im zweiten '
  + 'Stock. Ihre Tochter Lina ist acht Jahre alt und wohnt auch bei ihr. Ana arbeitet als Krankenschwester im Krankenhaus am '
  + 'Markt. Am Abend ist sie oft nicht zu Hause. Am besten rufen Sie sie am Vormittag an: Ihre Handynummer ist 0157 3849210.';

export default {
  variante: 1,
  title: 'Wohnen und Nachbarschaft',
  sections: [
    epreuve('lesen', { parts: [
      {
        teil: 1, title: 'Eine E-Mail und ein Zettel',
        lesson: { description: paragraphes(lignes('TEXT 1 · E-MAIL', ...MAIL), lignes('TEXT 2 · ZETTEL AN DER TÜR', ...ZETTEL)) },
        questions: [
          richtigFalsch('q1', 'Text 1 · Miras neue Wohnung hat zwei Zimmer.', 'falsch',
            'Mira écrit : « Sie hat drei Zimmer und eine große Küche. » L’appartement a trois pièces.'),
          richtigFalsch('q2', 'Text 1 · Miras Bruder kommt am Samstag mit einem Auto.', 'richtig',
            '« Mein Bruder bringt ein Auto mit » : le frère vient avec une voiture le jour du déménagement.'),
          richtigFalsch('q3', 'Text 1 · Bastian soll am Abend für alle kochen.', 'falsch',
            'C’est Mira qui cuisine : « Am Abend koche ich Spaghetti für alle. » Bastian doit seulement aider.'),
          richtigFalsch('q4', 'Text 2 · Frau Kowalski kann ihr Paket heute Abend bei Herrn Demir holen.', 'richtig',
            'M. Demir est au bureau jusqu’à 17 h, mais chez lui le soir : « Sie können das Paket dann bis 21 Uhr bei mir abholen. »'),
          richtigFalsch('q5', 'Text 2 · Herr Demir ist morgen zu Hause.', 'falsch',
            '« Morgen geht es leider nicht, da fahre ich nach Dresden » : demain, il n’est pas là.'),
        ],
      },
      {
        teil: 2, title: 'Informationen für die neue Wohnung',
        lesson: { description: lignes('Sie sind neu in Neustadt.', 'Sie suchen Informationen für Ihre Wohnung und für Ihre Straße.') },
        questions: [
          choice('q1', 'Sie suchen eine Wohnung mit zwei Zimmern. Sie möchten nicht mehr als 600 Euro im Monat bezahlen.', [
            ['Zwei Zimmer, Küche, Bad, Balkon · 52 m² · 540 Euro im Monat', true],
            ['Drei Zimmer, Küche, Bad, Garten · 78 m² · 590 Euro im Monat'],
            ['Zwei Zimmer, neue Küche, Bad · 60 m² · 720 Euro im Monat'],
          ], 'Seule l’annonce a réunit deux pièces et un loyer sous 600 euros. L’annonce b a trois pièces ; l’annonce c coûte 720 euros.'),
          choice('q2', 'Es ist Sonntag, acht Uhr. Sie möchten frische Brötchen kaufen.', [
            ['Bäckerei Hansen · Montag bis Samstag 6–18 Uhr · Sonntag geschlossen'],
            ['Kiosk am Markt · Zeitungen, Getränke, Eis · Sonntag 8–20 Uhr'],
            ['Café Morgenrot · Brot, Brötchen, Kuchen · Sonntag 7–12 Uhr', true],
          ], 'Le café Morgenrot vend des petits pains et ouvre le dimanche à 7 h. La boulangerie Hansen est fermée le dimanche ; le kiosque ouvert le dimanche ne vend pas de pain.'),
          choice('q3', 'Die Heizung in Ihrer Wohnung ist kaputt. Es ist Freitag, 22 Uhr. Wen rufen Sie an?', [
            ['Hausmeister Lorenz · Montag bis Freitag 8–16 Uhr · Telefon 0341 229011'],
            ['Notdienst Heizung und Wasser · Tag und Nacht · Telefon 0800 334455', true],
            ['Elektro Wagner · Lampen und Kabel · Montag bis Samstag 9–18 Uhr'],
          ], 'À 22 h, seul le service d’urgence pour le chauffage répond (« Tag und Nacht »). Le gardien travaille jusqu’à 16 h ; l’électricien ne s’occupe pas du chauffage.'),
          choice('q4', 'Ihr altes Radio ist kaputt. Sie möchten kein neues Radio kaufen.', [
            ['Reparatur-Café · jeden Samstag 10–14 Uhr · Lampen, Radios, Toaster', true],
            ['Elektro-Markt Sonne · neue Radios und Fernseher schon ab 29 Euro'],
            ['Radio Neustadt · Musik und Nachrichten · jeden Tag 6–22 Uhr'],
          ], 'On répare les radios au Reparatur-Café. Le magasin d’électroménager vend des radios neuves ; Radio Neustadt est une station de radio.'),
          choice('q5', 'Sie möchten eine Zeitung in Ihrer Sprache lesen.', [
            ['Kiosk Parkstraße · Getränke, Eis und Zeitschriften für Kinder'],
            ['Kiosk am Bahnhof · Zeitungen aus 30 Ländern · täglich geöffnet', true],
            ['Buchladen Lesezeichen · Bücher und Kalender auf Deutsch'],
          ], 'Le kiosque de la gare vend des journaux de 30 pays. Le kiosque de la Parkstraße n’a que des magazines pour enfants ; la librairie vend des livres en allemand.'),
        ],
      },
      {
        teil: 3, title: 'Schilder im Haus und in der Straße',
        lesson: { description: paragraphes(...SCHILDER.map(schildText)) },
        questions: [
          richtigFalsch('q1', 'Schild 1 · Der Aufzug funktioniert im Moment nicht.', 'richtig',
            '« Der Aufzug ist kaputt » : l’ascenseur ne marche pas, il faut prendre l’escalier jusqu’au passage du technicien lundi.'),
          richtigFalsch('q2', 'Schild 2 · Flaschen aus Glas kommen in die gelbe Tonne.', 'falsch',
            'La poubelle jaune est pour le plastique ; le verre ne va pas ici, mais au conteneur près de l’arrêt de bus.'),
          richtigFalsch('q3', 'Schild 3 · Am Sonntag können Sie im Keller waschen.', 'falsch',
            'On fait la lessive du lundi au samedi ; « Am Sonntag bleibt der Waschkeller zu. »'),
          richtigFalsch('q4', 'Schild 4 · Auf der großen Wiese dürfen Kinder Fußball spielen.', 'richtig',
            '« Fußball spielen: nur auf der großen Wiese » : le football est permis sur la grande pelouse, et seulement là.'),
          richtigFalsch('q5', 'Schild 5 · Sie können die Wohnung am Samstagvormittag ansehen.', 'richtig',
            'La visite a lieu « Samstag, 10–12 Uhr », donc le samedi matin.'),
        ],
        placements: SCHILDER.map((schild, index) => support(k('lesen', 3, schild.key), { questionId: `q${index + 1}`, caption: `Schild ${index + 1}` })),
      },
    ] }),
    epreuve('hoeren', { parts: [
      {
        teil: 1, title: 'Kurze Gespräche',
        lesson: { description: lignes(...GESPRAECHE.map(([, title]) => title.replace(/^Gespräch (\d) · /u, 'GESPRÄCH $1 · '))) },
        questions: [
          choice('q1', 'Was hat die Wohnung im Ahornweg?', [['Drei Zimmer und ein Bad'], ['Einen kleinen Balkon'], ['Ein großes Wohnzimmer', true]],
            'Le propriétaire : « nur zwei », « das Wohnzimmer ist sehr groß » ; pas de balcon (« leider nicht »), mais un jardin.'),
          choice('q2', 'Welche Lampe kauft die Frau?', [['Die weiße Lampe für 59 Euro'], ['Die graue Lampe für 34 Euro', true], ['Die graue Lampe für 43 Euro']],
            'La lampe grise coûte « vierunddreißig Euro » (34) et la cliente dit « Die nehme ich ». Attention à l’inversion 34 / 43.'),
          choice('q3', 'Wie viel bezahlt die Frau?', [['2,70 Euro', true], ['5,00 Euro'], ['6,40 Euro']],
            'Six petits pains et un pain font 6,40 euros ; elle n’a que 5 euros et ne prend que les petits pains : « zwei Euro siebzig ».'),
          choice('q4', 'Wo wohnt Herr Kaya?', [['Im zweiten Stock'], ['Im dritten Stock', true], ['Im vierten Stock']],
            'Mme Haas demande s’il habite aussi au deuxième ; il répond « Nein, im dritten ».'),
          choice('q5', 'Wann kommt die nächste Straßenbahn zum Stadtpark?', [['Um zwanzig nach drei'], ['Um fünf vor drei'], ['Um Viertel nach drei', true]],
            '« Um Viertel nach drei. Jetzt ist es fünf vor drei. » Le tram passe toutes les vingt minutes, d’où le piège « zwanzig ».'),
          choice('q6', 'Wohin kommt der Schrank?', [['Ins Schlafzimmer'], ['In den Flur', true], ['Ins Wohnzimmer']],
            'La chambre est trop petite : « Der Schrank kommt in den Flur. » C’est l’étagère qui va dans le salon.'),
        ],
        placements: hoerSupports(1, GESPRAECHE, 'Gespräch'),
      },
      {
        teil: 2, title: 'Durchsagen',
        lesson: { description: lignes(...DURCHSAGEN.map(([, title]) => title.replace(/^Durchsage (\d) · /u, 'DURCHSAGE $1 · '))) },
        questions: [
          richtigFalsch('q1', 'Die Stühle sind heute im Erdgeschoss.', 'falsch',
            'Les chaises en promotion sont « im ersten Stock » ; au rez-de-chaussée, il y a le restaurant.'),
          richtigFalsch('q2', 'Bis Sonntag fahren die Fahrgäste mit dem Bus zum Hauptbahnhof.', 'richtig',
            'Le tram 3 ne va pas à la gare centrale jusqu’à dimanche : « Bitte nehmen Sie den Bus, Linie dreizehn. »'),
          richtigFalsch('q3', 'Der Baumarkt ist heute bis 20 Uhr geöffnet.', 'falsch',
            'Aujourd’hui, le magasin ferme « schon um siebzehn Uhr » ; 20 h, c’est l’horaire du samedi.'),
          richtigFalsch('q4', 'Das Straßenfest beginnt am Sonntagvormittag.', 'richtig',
            'La fête a lieu dimanche et commence « um elf Uhr » : c’est le matin.'),
        ],
        placements: hoerSupports(2, DURCHSAGEN, 'Durchsage'),
      },
      {
        teil: 3, title: 'Nachrichten auf dem Anrufbeantworter',
        lesson: { description: lignes(...ANRUFE.map(([, title]) => title.replace(/^Nachricht (\d) · /u, 'NACHRICHT $1 · '))) },
        questions: [
          choice('q1', 'Was soll Frau Brückner am Freitag mitbringen?', [['Die erste Miete'], ['Ihren Pass', true], ['Den Mietvertrag']],
            '« Bringen Sie Ihren Pass mit. » Le contrat est prêt au bureau ; le loyer ne se paie qu’à partir de juin.'),
          choice('q2', 'Wann kommt Fabian am Samstag?', [['Um acht Uhr'], ['Um halb zehn'], ['Um zehn Uhr', true]],
            'Il joue au football jusqu’à 9 h 30 et vient « um zehn, nicht um acht ».'),
          choice('q3', 'Wo wartet Frau Haas?', [['Im Café gegenüber', true], ['Vor dem Haus'], ['Bei Herrn Kaya']],
            'Elle est devant l’immeuble au moment de l’appel, mais elle attend « im Café gegenüber ».'),
          choice('q4', 'Wann holt die Stadt diese Woche den Müll ab?', [['Am Mittwoch', true], ['Am Montag'], ['Am Dienstag']],
            '« nicht am Montag …, sondern erst am Mittwoch ». Le mardi soir, on sort seulement les poubelles.'),
          choice('q5', 'Was bringt Miras Vater am Sonntag?', [['Einen Kühlschrank'], ['Eine neue Lampe'], ['Eine Kaffeemaschine', true]],
            'La mère n’a pas de lampe, mais une machine à café presque neuve : « Papa bringt sie dir am Sonntag. »'),
        ],
        placements: hoerSupports(3, ANRUFE, 'Nachricht'),
      },
    ] }),
    epreuve('schreiben', { parts: [
      {
        teil: 1, title: 'Ein Formular für die Hausverwaltung',
        lesson: { description: paragraphes(
          'Votre voisine Ana Ferreira vient d’emménager. Vous l’aidez à remplir le formulaire de la gérance de l’immeuble.',
          lignes('TEXT', ANA),
          lignes('FORMULAR · HAUSVERWALTUNG WENDT · NEUE MIETER', 'Name: Ferreira · Vorname: Ana', 'Herkunftsland: Brasilien',
            'Straße, Hausnummer: Ahornweg 3', '(1) Wohnung im … Stock', '(2) Einzug am: …', '(3) Personen in der Wohnung: …',
            '(4) Beruf: …', '(5) Handynummer: …')) },
        mission: {
          criteria: adapte(GRILLES.a1.ecrit, {
            aufgabe: 'Tâche : les cinq informations sont justes, chacune dans le bon champ (étage, date, deux personnes, métier, numéro)',
            wortschatz: 'Mots : informations recopiées sans faute (Krankenschwester, März)',
            strukturen: 'Forme : date et numéro exacts, chaque réponse sur sa ligne, précédée du numéro du champ' }),
        },
        placements: [support(k('schreiben', 1, 'formular'))],
      },
      {
        teil: 2, title: 'Eine Nachricht an den Hausmeister',
        lesson: { description: lignes('Dans votre appartement, la lumière de la salle de bains ne marche plus.',
          'Vous écrivez un message au gardien de l’immeuble, M. Lorenz.') },
        mission: {
          written: { prompt: 'Traitez les trois points : 1) la panne, qu’est-ce qui ne marche pas ? 2) une question : quel jour '
            + 'M. Lorenz peut-il passer ? 3) vos disponibilités : quand êtes-vous chez vous cette semaine ?' },
          criteria: adapte(GRILLES.a1.ecrit, {
            aufgabe: 'Tâche : la panne, la question sur sa venue et vos disponibilités ; salutation et formule finale avec Sie' }),
        },
      },
    ] }),
    epreuve('sprechen', { parts: [
      {
        teil: 1, title: 'Sich vorstellen',
        lesson: { description: lignes('STICHWÖRTER', 'Name · Land · Wohnort · Alter · Sprachen · Beruf · Hobby') },
        placements: [support(k('sprechen', 1, 'pruefung'))],
      },
      {
        teil: 2, title: 'Fragen zum Thema Wohnen',
        lesson: { description: lignes('THEMA · WOHNEN', 'Karte 1 · Küche', 'Karte 2 · Nachbarn', 'Karte 3 · Miete', 'Karte 4 · Balkon',
          'Votre interlocuteur s’appelle Jannik.') },
        mission: {
          criteria: adapte(GRILLES.a1.oral, { aufgabe: 'Tâche : quatre questions justes avec les cartes et une réponse complète à Jannik' }),
        },
        placements: [support(k('sprechen', 2, 'jannik')), support(k('sprechen', 2, 'karten'))],
      },
      {
        teil: 3, title: 'Bitten unter Nachbarn',
        lesson: { description: lignes('VOS CARTES', 'Karte 1 : une clé · Karte 2 : une lampe · Karte 3 : un marteau · Karte 4 : du lait',
          'Votre interlocutrice s’appelle Rosa. C’est votre voisine.') },
        mission: {
          criteria: adapte(GRILLES.a1.oral, { aufgabe: 'Tâche : quatre demandes polies avec les cartes et une réaction adaptée à la demande de Rosa' }),
        },
        placements: [support(k('sprechen', 3, 'rosa')), support(k('sprechen', 3, 'karten'))],
      },
    ] }),
  ],
  media: [
    ...SCHILDER.map((schild) => image(k('lesen', 3, schild.key), `Schild · ${schild.title}`, schild.alt,
      { layout: 'document', variant: 'sign', icon: schild.icon, title: schild.title, lines: schild.lines.map((text) => ({ text })), size: 34 })),
    ...hoerMedia(1, GESPRAECHE), ...hoerMedia(2, DURCHSAGEN), ...hoerMedia(3, ANRUFE),
    image(k('schreiben', 1, 'formular'), 'Formular · Hausverwaltung Wendt, neue Mieter',
      'Formulaire de la gérance pour les nouveaux locataires : nom Ferreira, prénom Ana, pays d’origine Brésil, adresse Ahornweg 3 ; '
        + 'cinq cases vides numérotées : étage, date d’emménagement, nombre de personnes, métier, numéro de portable.', {
        layout: 'form', icon: 'house', title: 'Neue Mieter', subtitle: 'Hausverwaltung Wendt · Neustadt',
        fields: [
          { label: 'Name', value: 'Ferreira' }, { label: 'Vorname', value: 'Ana' },
          { label: 'Herkunftsland', value: 'Brasilien' }, { label: 'Straße, Hausnummer', value: 'Ahornweg 3' },
          { label: 'Wohnung im … Stock', note: '1', value: null }, { label: 'Einzug am', note: '2', value: null },
          { label: 'Personen in der Wohnung', note: '3', value: null }, { label: 'Beruf', note: '4', value: null },
          { label: 'Handynummer', note: '5', value: null, wide: true },
        ], size: 25 }),
    son(k('sprechen', 1, 'pruefung'), 'Sich vorstellen · consigne de l’examinatrice', [
      ['sprecherin', 'Guten Tag und herzlich willkommen! Wir fangen mit dem ersten Teil an.', 'Prüferin'], pause(1),
      ['sprecherin', 'Erzählen Sie bitte etwas über sich: Wie ist Ihr Name, und aus welchem Land kommen Sie?', 'Prüferin'], pause(1),
      ['sprecherin', 'In welcher Stadt wohnen Sie? Wie alt sind Sie, und welche Sprachen sprechen Sie?', 'Prüferin'], pause(1),
      ['sprecherin', 'Was machen Sie beruflich, und was machen Sie gern am Wochenende? Bitte beginnen Sie jetzt.', 'Prüferin'],
    ]),
    son(k('sprechen', 2, 'jannik'), 'Fragen zum Thema Wohnen · la question de Jannik', [
      ['sprecherin', 'Teil zwei. Das Thema ist: Wohnen. Hören Sie zuerst die Frage von Jannik.', 'Prüferin'], pause(1),
      ['mann3', 'Hallo! Sag mal, wie ist deine Wohnung? Wie viele Zimmer hat sie?', 'Jannik'], pause(2),
      ['sprecherin', 'Danke. Stellen Sie jetzt mit jeder Karte eine Frage: Küche, Nachbarn, Miete und Balkon. Antworten Sie dann auf die Frage von Jannik.', 'Prüferin'],
    ]),
    image(k('sprechen', 2, 'karten'), 'Karten · Thema Wohnen',
      'Quatre cartes du thème « Wohnen » : Küche (cuisine), Nachbarn (voisins), Miete (loyer), Balkon (balcon).', {
        layout: 'cards', size: 34, cards: [
          { icon: 'cooking-pot', title: 'Thema: Wohnen', lines: [{ text: 'Küche' }] },
          { icon: 'users', title: 'Thema: Wohnen', lines: [{ text: 'Nachbarn' }] },
          { icon: 'euro', title: 'Thema: Wohnen', lines: [{ text: 'Miete' }] },
          { icon: 'flower', title: 'Thema: Wohnen', lines: [{ text: 'Balkon' }] },
        ] }),
    son(k('sprechen', 3, 'rosa'), 'Bitten unter Nachbarn · la demande de Rosa', [
      ['sprecherin', 'Teil drei. Ihre Gesprächspartnerin heißt Rosa, sie ist Ihre Nachbarin. Hören Sie zuerst ihre Bitte.', 'Prüferin'], pause(1),
      ['frau2', 'Hallo! Ich trage gerade einen Tisch in den dritten Stock. Kannst du mir bitte helfen? Der Tisch ist so schwer!', 'Rosa'], pause(2),
      ['sprecherin', 'Danke. Bitten Sie jetzt Rosa um etwas, einmal mit jeder Karte. Reagieren Sie auch auf ihre Bitte.', 'Prüferin'],
    ]),
    image(k('sprechen', 3, 'karten'), 'Bildkarten · Bitten unter Nachbarn',
      'Quatre cartes illustrées : une clé (carte 1), une lampe (carte 2), un marteau (carte 3), du lait (carte 4).', {
        layout: 'grid', items: [{ icon: 'key-round', label: 'Karte 1' }, { icon: 'lamp', label: 'Karte 2' },
          { icon: 'hammer', label: 'Karte 3' }, { icon: 'milk', label: 'Karte 4' }] }),
  ],
};

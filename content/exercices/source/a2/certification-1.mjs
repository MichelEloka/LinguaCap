// Certification A2 · modèle 1 « Wohnen und Arbeiten » (lot R7, EVO-045). Format public des épreuves de type
// Goethe-Zertifikat A2 imité (Durchführungsbestimmungen publiques : Lesen 4 parties, 20 items, 30 min ; Hören 4 parties,
// 20 items, 30 min ; Schreiben 2 parties, 30 min ; Sprechen 3 parties, 15 min). Tous les textes, écoutes et tâches sont
// originaux ; aucun sujet ni Modellsatz n'a été lu ni repris (décisions Q18 et Q23 du plan P2).
import {
  GRILLES, MENTION_CERTIFICATION, adapte, choice, epreuve, gram, image, lignes, paragraphes, pause, richtigFalsch, son, support, thema,
} from '../../lib.mjs';

// --- Lesen ---------------------------------------------------------------------------------------------------------------

const ARTIKEL = [
  'Früher war der Hof hinter dem Haus in der Kantstraße grau und leer. Heute wachsen dort Tomaten, Salat und Blumen. Die Idee '
    + 'hatte Sandra Vogel (34). „Ich wohne seit drei Jahren hier, aber ich habe meine Nachbarn kaum gekannt“, erzählt sie. Im '
    + 'letzten Frühling hat sie einen Zettel an die Haustür gehängt: Wer möchte mitmachen? Zwölf Nachbarn haben sich gemeldet.',
  'Jetzt arbeiten sie jeden Samstagvormittag zusammen im Garten. Die Hausverwaltung hat die Erde und das Wasser bezahlt, die '
    + 'Pflanzen haben die Nachbarn selbst gekauft. Im August feiern alle zusammen ein Gartenfest. „Wir sind jetzt fast wie eine '
    + 'große Familie“, sagt Herbert Lang (71). „Und unsere Tomaten schmecken viel besser als die aus dem Supermarkt.“',
];

/** Wegweiser d'un magasin de meubles (partie 2) : étage, rayons, pictogramme. */
const WEGWEISER = [
  ['3. Stock', 'Büro: Schreibtische, Bürostühle, Lampen für den Schreibtisch · Restaurant', 'briefcase'],
  ['2. Stock', 'Schlafzimmer: Betten, Schränke · Kinderzimmer: Kinderbetten, Spielsachen', 'bed'],
  ['1. Stock', 'Wohnzimmer: Sofas, Sessel, Regale, Fernsehtische', 'sofa'],
  ['Erdgeschoss', 'Information · Kundenservice: Umtausch und Reklamation · Lieferservice · Küchen', 'info'],
  ['Untergeschoss', 'Teppiche, Vorhänge, Spiegel · Kasse für Abholer', 'shopping-cart'],
];

const MAIL_TOBIAS = ['Liebe Johanna,', 'vielen Dank für deine Nachricht! Entschuldige, dass ich erst jetzt antworte. Die letzten Wochen '
  + 'waren sehr anstrengend: Im Oktober habe ich eine neue Stelle bei einer Firma in Stuttgart angefangen. Die Arbeit gefällt mir '
  + 'gut und meine Kollegen sind sehr nett. Aber ich muss jeden Tag eine Stunde mit dem Zug fahren, und das ist mir zu viel. '
  + 'Deshalb suche ich jetzt eine Wohnung in Stuttgart, am liebsten mit zwei Zimmern und nicht zu teuer. Das ist nicht leicht! '
  + 'Am Wochenende habe ich drei Wohnungen angesehen, aber sie waren alle zu klein oder zu dunkel.',
'Am 15. November habe ich Geburtstag. Ich möchte nicht groß feiern, aber vielleicht gehen wir zusammen essen? Hast du am '
  + 'Samstag, dem 16., Zeit? Ich lade dich ein!', 'Viele Grüße', 'Tobias'];

const ANZEIGEN = [
  ['A', 'Deutsch für den Beruf (B1): Bewerbung, Telefon, E-Mails. Dienstag und Donnerstag, 18 bis 20.30 Uhr, im Bürgerhaus Süd.'],
  ['B', 'Sozialkaufhaus „Zweite Chance“: Wir holen gut erhaltene Möbel kostenlos bei Ihnen ab und verkaufen sie günstig weiter.'],
  ['C', 'Lieferservice sucht Fahrer/-in für Samstag und Sonntag. Sie brauchen einen Führerschein (Auto). Gute Bezahlung!'],
  ['D', 'WG-Zimmer frei: 18 m², hell, mit Balkon, 520 Euro mit Nebenkosten, ab 1. Dezember. Wir sind drei Studentinnen.'],
  ['E', 'Umzüge und Transporte – schnell und günstig! Wir tragen auch schwere Möbel und bauen Schränke und Betten wieder auf.'],
  ['F', 'Reparatur-Café: Jeden ersten Samstag im Monat reparieren wir zusammen Lampen, Radios und Fahrräder. Kaffee gratis!'],
];

// --- Hören ---------------------------------------------------------------------------------------------------------------

const ANSAGEN = [
  ['a2-c1-hoeren-1-hausverwaltung', 'Ansage 1 · Die Hausverwaltung', [
    ['frau', 'Guten Tag, hier ist die Hausverwaltung Sommerfeld, Frau Kaiser. Am Dienstag kommt der Techniker und kontrolliert die '
      + 'Heizungen. Er kommt zwischen acht und zehn Uhr. Bitte seien Sie in dieser Zeit zu Hause, oder geben Sie Ihren Schlüssel '
      + 'bei einem Nachbarn ab. Vielen Dank!', 'Frau Kaiser'],
  ]],
  ['a2-c1-hoeren-1-sbahn', 'Ansage 2 · Im Radio', [
    ['sprecher', 'Eine Information für alle Fahrgäste: Am Wochenende fährt die S-Bahn-Linie drei nicht zwischen Hauptbahnhof und '
      + 'Flughafen, denn dort gibt es Bauarbeiten. Es fahren Busse. Sie fahren alle zehn Minuten vor dem Hauptbahnhof ab.'],
  ]],
  ['a2-c1-hoeren-1-bewerbung', 'Ansage 3 · Eine Firma ruft an', [
    ['mann2', 'Guten Tag, Frau Ilić, hier spricht Herr Brandner von der Firma Lindhoff. Vielen Dank für Ihre Bewerbung. Wir möchten '
      + 'Sie gern kennenlernen. Können Sie am Donnerstag um vierzehn Uhr zu einem Vorstellungsgespräch kommen? Bitte bringen Sie '
      + 'Ihre Zeugnisse mit. Ihren Lebenslauf haben wir schon. Rufen Sie mich bitte bis Mittwoch zurück.', 'Herr Brandner'],
  ]],
  ['a2-c1-hoeren-1-jobmesse', 'Ansage 4 · Veranstaltungstipp', [
    ['sprecherin', 'Unser Tipp für Samstag: In der Stadthalle ist die große Jobmesse. Über achtzig Firmen aus der Region suchen dort '
      + 'neue Mitarbeiter und Auszubildende. Die Messe ist von zehn bis sechzehn Uhr geöffnet, und der Eintritt ist frei.'],
  ]],
  ['a2-c1-hoeren-1-besprechung', 'Ansage 5 · Nachricht von einer Kollegin', [
    ['frau3', 'Hallo Stefan, hier ist Marie. Die Besprechung morgen ist nicht um neun, sondern erst um elf Uhr. Und sie ist nicht in '
      + 'Raum zwei, sondern im Büro von Herrn Kühn, im dritten Stock. Kannst du bitte die Präsentation mitbringen? Danke!', 'Marie'],
  ]],
];

const PUTZPLAN = ['a2-c1-hoeren-2-putzplan', 'Gespräch · Der Putzplan in der WG', [
  ['mann2', 'Lena, wir müssen den Putzplan für diese Woche machen. Mira ist bis Mittwoch nicht da, oder?', 'Jakob'], pause(0.5),
  ['frau', 'Genau, sie ist bei ihren Eltern. Dann kann sie am Wochenende einkaufen. Das macht sie sowieso gern.', 'Lena'], pause(0.5),
  ['mann2', 'Okay, Mira kauft ein. Und Tom? Letzte Woche hat er das Bad geputzt.', 'Jakob'], pause(0.5),
  ['frau', 'Dann macht Tom diese Woche die Küche. Das Bad putze ich.', 'Lena'], pause(0.5),
  ['mann2', 'Gut. Und Selin? Sie hat im Moment so viele Prüfungen.', 'Jakob'], pause(0.5),
  ['frau', 'Ja, Selin bringt nur den Müll weg. Das geht schnell.', 'Lena'], pause(0.5),
  ['mann2', 'Und was mache ich?', 'Jakob'], pause(0.5),
  ['frau', 'Du putzt den Flur. Und gieß bitte auch die Blumen auf dem Balkon, die brauchen viel Wasser!', 'Lena'], pause(0.5),
  ['mann2', 'Na gut. Aber nächste Woche mache ich nicht wieder den Flur!', 'Jakob'],
]];

const GESPRAECHE = [
  ['a2-c1-hoeren-3-kantine', 'Gespräch 1 · In der Kantine', [
    ['mann', 'Nimmst du auch die Gemüsesuppe?', 'Kollege'], pause(0.5),
    ['frau2', 'Nein, heute nicht. Die Suppe ist mir zu scharf. Ich nehme den Salat mit Hähnchen. Und du?', 'Kollegin'], pause(0.5),
    ['mann', 'Ich nehme die Nudeln mit Tomatensoße.', 'Kollege'],
  ]],
  ['a2-c1-hoeren-3-miete', 'Gespräch 2 · Eine Wohnung besichtigen', [
    ['frau', 'Wie hoch ist die Miete für die Wohnung?', 'Interessentin'], pause(0.5),
    ['mann3', 'Die Wohnung kostet sechshundertfünfzig Euro kalt.', 'Vermieter'], pause(0.5),
    ['frau', 'Und mit Nebenkosten?', 'Interessentin'], pause(0.5),
    ['mann3', 'Mit Nebenkosten sind es siebenhundertachtzig Euro im Monat. Dazu kommen zwei Monatsmieten Kaution.', 'Vermieter'],
  ]],
  ['a2-c1-hoeren-3-verspaetung', 'Gespräch 3 · Wo ist Herr Yilmaz?', [
    ['frau3', 'Wo ist eigentlich Herr Yilmaz? Die Besprechung beginnt gleich.', 'Frau Hofmann'], pause(0.5),
    ['mann2', 'Er hat gerade angerufen. Er ist nicht krank, keine Sorge. Aber sein Zug ist ausgefallen, und jetzt wartet er auf den '
      + 'nächsten. Er kommt in zwanzig Minuten.', 'Herr Wagner'],
  ]],
  ['a2-c1-hoeren-3-waschmaschine', 'Gespräch 4 · Die Waschmaschine ist kaputt', [
    ['frau2', 'Guten Tag, meine Waschmaschine funktioniert nicht mehr. Können Sie heute noch kommen?', 'Kundin'], pause(0.5),
    ['mann', 'Heute geht es leider nicht. Und morgen Vormittag haben wir auch keine Zeit. Aber morgen Nachmittag, so um drei Uhr, '
      + 'das geht.', 'Techniker'], pause(0.5),
    ['frau2', 'Morgen um drei? Ja, das passt.', 'Kundin'],
  ]],
  ['a2-c1-hoeren-3-paket', 'Gespräch 5 · Die neue Nachbarin', [
    ['frau3', 'Entschuldigung, ich bin Ihre neue Nachbarin aus dem zweiten Stock. Ich bekomme morgen ein Paket, aber ich bin '
      + 'nicht zu Hause. Können Sie es vielleicht für mich annehmen?', 'Nachbarin'], pause(0.5),
    ['mann3', 'Ja, natürlich, kein Problem. Ich bin morgen den ganzen Tag da.', 'Nachbar'], pause(0.5),
    ['frau3', 'Super, vielen Dank! Dann lade ich Sie bald mal zum Kaffee ein.', 'Nachbarin'],
  ]],
];

const INTERVIEW = ['a2-c1-hoeren-4-interview', 'Interview · Menschen in unserer Stadt', [
  ['sprecher', 'Willkommen bei „Menschen in unserer Stadt“. Heute ist Amira Haddad bei uns. Frau Haddad, Sie sind Tischlerin. '
    + 'Seit wann machen Sie diesen Beruf?', 'Moderator'], pause(0.6),
  ['frau2', 'Seit vier Jahren. Ich bin vor neun Jahren aus Syrien nach Deutschland gekommen. Zuerst habe ich zwei Jahre Deutsch '
    + 'gelernt. Dann habe ich hier eine Ausbildung als Tischlerin gemacht, drei Jahre lang.', 'Amira Haddad'], pause(0.6),
  ['sprecher', 'Warum gerade Tischlerin?', 'Moderator'], pause(0.6),
  ['frau2', 'Schon als Kind habe ich gern mit Holz gearbeitet. Mein Vater hatte eine kleine Werkstatt, und ich habe ihm oft geholfen.',
    'Amira Haddad'], pause(0.6),
  ['sprecher', 'Gibt es viele Frauen in Ihrem Beruf?', 'Moderator'], pause(0.6),
  ['frau2', 'Nein, leider nicht. In meinem Betrieb arbeiten zwölf Leute, aber nur zwei Frauen. Am Anfang war das nicht leicht. '
    + 'Aber jetzt sind meine Kollegen fast wie Freunde.', 'Amira Haddad'], pause(0.6),
  ['sprecher', 'Und was sind Ihre Pläne?', 'Moderator'], pause(0.6),
  ['frau2', 'Ich möchte gern Meisterin werden, das ist die nächste Prüfung in meinem Beruf. Dann kann ich später selbst junge Leute '
    + 'ausbilden. Ich beginne nächstes Jahr, am Abend und am Wochenende.', 'Amira Haddad'],
]];

// --- Sprechen ------------------------------------------------------------------------------------------------------------

const KALENDER = [
  ['8.00–10.00 Uhr', 'Sport im Fitnessstudio'],
  ['10.00–12.00 Uhr', '–'],
  ['12.00–13.00 Uhr', 'Mittagessen bei Oma'],
  ['13.00–15.00 Uhr', '–'],
  ['15.00–17.00 Uhr', 'Deutschkurs'],
  ['ab 18.00 Uhr', 'Kino mit Max'],
];

export default {
  model: 1,
  title: 'Wohnen und Arbeiten',
  objective: 'Modèle 1 « Wohnen und Arbeiten » : s’entraîner aux quatre épreuves d’une certification de niveau A2 (Lesen, Hören, '
    + `Schreiben, Sprechen), avec durées, barème et seuil indicatifs. ${MENTION_CERTIFICATION}`,
  passPercent: 60,
  sections: [
    epreuve('lesen', {
      minutes: 30,
      strategies: lignes(
        '• Lisez d’abord les questions et les trois réponses, puis le texte : vous lisez alors avec un but précis.',
        '• Les questions suivent en général l’ordre du texte ; repérez les mots-clés (noms, dates, nombres) et lisez attentivement la phrase qui les contient.',
        '• Méfiez-vous des réponses qui reprennent un mot du texte : elles changent souvent un détail (qui, quand, combien).',
        '• Teil 4 : lisez d’abord les six annonces en entier ; pour une personne, aucune annonce ne convient.',
        '• Gérez le temps : environ 7 à 8 minutes par partie, et 2 minutes à la fin pour vérifier.'),
      parts: [
        {
          teil: 1, title: 'Ein Zeitungsartikel', estimatedMinutes: 8, tags: [thema('wohnen'), thema('beziehungen')],
          lesson: { description: paragraphes(
            'Lisez l’article de journal, puis choisissez la bonne réponse : a, b ou c.',
            lignes('EIN GARTEN FÜR ALLE', 'Leipzig.'), ...ARTIKEL) },
          questions: [
            choice('q1', 'Wie war der Hof früher?', [['Grau und leer', true], ['Voller Blumen'], ['Ein Parkplatz für Autos']],
              'Première phrase : « Früher war der Hof … grau und leer. » Les fleurs, c’est aujourd’hui.'),
            choice('q2', 'Warum hatte Sandra Vogel die Idee für den Garten?', [
              ['Sie wollte billiges Gemüse.'], ['Sie kannte ihre Nachbarn kaum.', true], ['Sie hatte keinen Balkon.'],
            ], 'Elle raconte : « Ich wohne seit drei Jahren hier, aber ich habe meine Nachbarn kaum gekannt. » Le jardin devait rapprocher les voisins.'),
            choice('q3', 'Wann arbeiten die Nachbarn zusammen im Garten?', [['Jeden Abend'], ['Im August'], ['Am Samstagvormittag', true]],
              '« Jetzt arbeiten sie jeden Samstagvormittag zusammen im Garten. » En août, ils font la fête du jardin.'),
            choice('q4', 'Wer hat die Pflanzen bezahlt?', [['Die Hausverwaltung'], ['Die Nachbarn', true], ['Sandra Vogel allein']],
              '« … die Pflanzen haben die Nachbarn selbst gekauft. » La gérance a payé la terre et l’eau, pas les plantes.'),
            choice('q5', 'Was sagt Herbert Lang?', [
              ['Die Nachbarn sind jetzt fast wie eine Familie.', true], ['Die Tomaten aus dem Supermarkt sind besser.'],
              ['Er hat keine Zeit für den Garten.'],
            ], '« Wir sind jetzt fast wie eine große Familie. » Il dit aussi que leurs tomates sont meilleures que celles du supermarché, et non l’inverse.'),
          ],
          placements: [support('a2-c1-lesen-1-artikel')],
        },
        {
          teil: 2, title: 'Im Möbelhaus', estimatedMinutes: 7, tags: [thema('wohnen'), thema('einkaufen')],
          lesson: { description: paragraphes(
            'Vous êtes dans le magasin de meubles « Wohnwelt ». Lisez le panneau d’orientation et les situations 1 à 5. Où allez-vous ? Choisissez a, b ou c.',
            lignes('WOHNWELT · WEGWEISER', ...WEGWEISER.map(([etage, text]) => `${etage}: ${text}`))) },
          questions: [
            choice('q1', 'Sie möchten einen neuen Schreibtisch für Ihr Arbeitszimmer kaufen.', [['Erdgeschoss'], ['1. Stock'], ['3. Stock', true]],
              'Les bureaux et chaises de bureau sont au 3e étage (« Büro: Schreibtische, Bürostühle »).'),
            choice('q2', 'Ihr neues Regal ist kaputt. Sie möchten es umtauschen.', [['Erdgeschoss', true], ['1. Stock'], ['Untergeschoss']],
              'Pour un échange, on va au service clients, au rez-de-chaussée (« Kundenservice: Umtausch und Reklamation »). Les étagères sont au 1er étage, mais on n’y échange rien.'),
            choice('q3', 'Ihr Sohn ist sechs Jahre alt. Er braucht ein neues Bett.', [['1. Stock'], ['2. Stock', true], ['3. Stock']],
              'Les lits, y compris les lits d’enfants, sont au 2e étage (« Kinderzimmer: Kinderbetten »).'),
            choice('q4', 'Sie suchen einen Teppich für Ihr Wohnzimmer.', [['Untergeschoss', true], ['1. Stock'], ['2. Stock']],
              'Les tapis sont au sous-sol (« Teppiche, Vorhänge, Spiegel »). Le 1er étage s’appelle « Wohnzimmer », mais on n’y vend pas de tapis.'),
            choice('q5', 'Sie haben Hunger und möchten etwas essen.', [['Erdgeschoss'], ['2. Stock'], ['3. Stock', true]],
              'Le restaurant est au 3e étage, avec le rayon bureau.'),
          ],
          placements: [support('a2-c1-lesen-2-wegweiser')],
        },
        {
          teil: 3, title: 'Eine E-Mail', estimatedMinutes: 8, tags: [thema('arbeit'), thema('wohnen')],
          lesson: { description: paragraphes(
            'Lisez le courriel de Tobias à Johanna, puis choisissez la bonne réponse : a, b ou c.', lignes(...MAIL_TOBIAS)) },
          questions: [
            choice('q1', 'Was hat Tobias im Oktober gemacht?', [
              ['Er hat eine neue Arbeit begonnen.', true], ['Er ist nach Stuttgart umgezogen.'], ['Er hat eine Wohnung gekauft.'],
            ], '« Im Oktober habe ich eine neue Stelle … angefangen. » Il cherche encore un appartement à Stuttgart : il n’a pas encore déménagé.'),
            choice('q2', 'Was findet Tobias nicht gut?', [['Seine neuen Kollegen'], ['Den langen Weg zur Arbeit', true], ['Seine Arbeit in Stuttgart']],
              'Le travail et les collègues lui plaisent ; mais il fait une heure de train chaque jour, « und das ist mir zu viel ».'),
            choice('q3', 'Was für eine Wohnung sucht Tobias?', [['Zwei Zimmer, nicht zu teuer', true], ['Drei Zimmer mit Garten'], ['Ein Zimmer am Bahnhof']],
              '« … am liebsten mit zwei Zimmern und nicht zu teuer ».'),
            choice('q4', 'Wie waren die Wohnungen vom Wochenende?', [['Zu teuer und zu weit weg'], ['Zu laut und zu alt'], ['Zu klein oder zu dunkel', true]],
              '« … aber sie waren alle zu klein oder zu dunkel. »'),
            choice('q5', 'Was möchte Tobias am 16. November machen?', [['Eine große Party feiern'], ['Mit Johanna essen gehen', true], ['Eine Wohnung ansehen']],
              'Il ne veut pas faire une grande fête : « vielleicht gehen wir zusammen essen? Hast du am Samstag, dem 16., Zeit? »'),
          ],
        },
        {
          teil: 4, title: 'Anzeigen', estimatedMinutes: 7, tags: [thema('arbeit'), thema('wohnen')],
          lesson: { description: paragraphes(
            'Cinq personnes cherchent quelque chose. Lisez les six annonces A à F. Quelle annonce convient à chaque personne ? Pour une personne, aucune annonce ne convient : choisissez alors « Keine Anzeige ».',
            ...ANZEIGEN.map(([letter, text]) => lignes(`ANZEIGE ${letter}`, text))) },
          questions: [
            choice('q1', 'Malik möchte am Wochenende Geld verdienen. Er hat einen Führerschein.', [
              ['Anzeige A'], ['Anzeige C', true], ['Anzeige E'], ['Keine Anzeige'],
            ], 'Annonce C : un service de livraison cherche un chauffeur le samedi et le dimanche, avec permis de conduire. Les déménageurs (E) ne cherchent personne.'),
            choice('q2', 'Frau Novak braucht für ihre Arbeit besseres Deutsch. Sie hat nur am Abend Zeit.', [
              ['Anzeige A', true], ['Anzeige D'], ['Anzeige F'], ['Keine Anzeige'],
            ], 'Annonce A : « Deutsch für den Beruf », le mardi et le jeudi de 18 h à 20 h 30, donc le soir.'),
            choice('q3', 'Familie Weber zieht in eine neue Wohnung. Sie braucht Hilfe mit den Möbeln.', [
              ['Anzeige B'], ['Anzeige C'], ['Anzeige E', true], ['Keine Anzeige'],
            ], 'Annonce E : « Umzüge und Transporte » ; ils portent aussi les meubles lourds. Le Sozialkaufhaus (B) vient chercher des meubles, mais pour les revendre.'),
            choice('q4', 'Ines sucht ein Zimmer in einer WG. Sie kann höchstens 400 Euro bezahlen.', [
              ['Anzeige B'], ['Anzeige D'], ['Anzeige F'], ['Keine Anzeige', true],
            ], 'La seule chambre en colocation (D) coûte 520 euros, plus que les 400 euros d’Ines : aucune annonce ne convient.'),
            choice('q5', 'Herr Albers hat ein altes Sofa. Es ist noch gut, aber er braucht es nicht mehr. Er möchte es nicht selbst wegbringen.', [
              ['Anzeige B', true], ['Anzeige E'], ['Anzeige F'], ['Keine Anzeige'],
            ], 'Annonce B : le Sozialkaufhaus vient chercher gratuitement les meubles en bon état. Les déménageurs (E) font payer le transport ; le Reparatur-Café (F) répare des objets.'),
          ],
        },
      ],
    }),
    epreuve('hoeren', {
      minutes: 30,
      strategies: lignes(
        '• Avant chaque écoute, lisez la question et les réponses ; demandez-vous ce qui les distingue (une heure, un lieu, une personne).',
        '• À l’examen, les parties 1, 3 et 4 s’entendent deux fois, la partie 2 une seule fois : dans l’application, essayez de répondre après une écoute, puis vérifiez.',
        '• Les distracteurs sont souvent dans le texte : on entend « nicht um neun, sondern um elf ». Repérez nicht … sondern, aber, doch.',
        '• Teil 2 : lisez les noms et les tâches avant d’écouter ; chaque personne apparaît dans l’ordre du dialogue.',
        '• Teil 4 : les affirmations suivent l’ordre de l’interview ; une affirmation vraie reprend le sens, pas forcément les mêmes mots.'),
      parts: [
        {
          teil: 1, title: 'Ansagen und Nachrichten', estimatedMinutes: 8, tags: [thema('arbeit'), thema('reparations')],
          lesson: { description: lignes('Vous entendez cinq textes courts : messages au téléphone et annonces à la radio.',
            'Lisez la question, écoutez, puis choisissez la bonne réponse : a, b ou c. À l’examen, vous entendez chaque texte deux fois.') },
          questions: [
            choice('q1', 'Was sollen die Mieter am Dienstag machen?', [
              ['Zu Hause sein oder den Schlüssel abgeben', true], ['Die Heizung selbst kontrollieren'], ['Die Hausverwaltung anrufen'],
            ], 'Frau Kaiser demande d’être à la maison entre 8 h et 10 h, ou de laisser sa clé chez un voisin. C’est le technicien qui contrôle le chauffage.'),
            choice('q2', 'Wie kommen die Fahrgäste am Wochenende zum Flughafen?', [['Mit der S-Bahn'], ['Mit dem Bus', true], ['Mit dem Taxi']],
              'Le RER (S-Bahn) ne circule pas ce week-end : « Es fahren Busse. » Ils partent devant la gare centrale.'),
            choice('q3', 'Was soll Frau Ilić zum Gespräch mitbringen?', [['Ihren Lebenslauf'], ['Ihre Zeugnisse', true], ['Ein Foto']],
              '« Bitte bringen Sie Ihre Zeugnisse mit. Ihren Lebenslauf haben wir schon. »'),
            choice('q4', 'Wie viel kostet der Eintritt zur Jobmesse?', [['Nichts', true], ['Zehn Euro'], ['Sechzehn Euro']],
              '« … der Eintritt ist frei » : l’entrée est gratuite. Dix et seize sont les heures d’ouverture.'),
            choice('q5', 'Wo ist die Besprechung morgen?', [['In Raum zwei'], ['Im Büro von Marie'], ['Im dritten Stock', true]],
              'Pas en salle deux, « sondern im Büro von Herrn Kühn, im dritten Stock ».'),
          ],
          placements: ANSAGEN.map(([key], index) => support(key, { questionId: `q${index + 1}` })),
        },
        {
          teil: 2, title: 'Der Putzplan', estimatedMinutes: 7, tags: [thema('wohnen'), gram('verbes-separables')],
          lesson: { description: lignes('Jakob et Lena habitent en colocation. Ils font le planning du ménage de la semaine.',
            'Quelle tâche a chaque personne ? Lisez d’abord les questions, puis écoutez. À l’examen, vous entendez la conversation une seule fois.') },
          questions: [
            choice('q1', 'Welche Aufgabe hat Mira diese Woche?', [['Bad putzen'], ['Einkaufen', true], ['Wäsche waschen'], ['Küche putzen']],
              'Mira est chez ses parents jusqu’à mercredi ; Lena propose : « Dann kann sie am Wochenende einkaufen. »'),
            choice('q2', 'Welche Aufgabe hat Tom diese Woche?', [['Bad putzen'], ['Müll wegbringen'], ['Küche putzen', true], ['Einkaufen']],
              'Tom a nettoyé la salle de bains la semaine dernière ; cette semaine, « macht Tom … die Küche ».'),
            choice('q3', 'Welche Aufgabe hat Lena diese Woche?', [['Bad putzen', true], ['Flur putzen'], ['Blumen gießen'], ['Wäsche waschen']],
              'Lena : « Das Bad putze ich. »'),
            choice('q4', 'Welche Aufgabe hat Selin diese Woche?', [['Einkaufen'], ['Wäsche waschen'], ['Flur putzen'], ['Müll wegbringen', true]],
              'Selin a beaucoup d’examens : « Selin bringt nur den Müll weg. »'),
            choice('q5', 'Welche Aufgabe hat Jakob diese Woche?', [['Küche putzen'], ['Flur putzen', true], ['Müll wegbringen'], ['Bad putzen']],
              'Lena : « Du putzt den Flur » ; il arrose aussi les fleurs du balcon.'),
          ],
          placements: [support(PUTZPLAN[0])],
        },
        {
          teil: 3, title: 'Kurze Gespräche', estimatedMinutes: 8, tags: [thema('wohnen'), thema('arbeit')],
          lesson: { description: lignes('Vous entendez cinq petites conversations. Lisez la question, puis écoutez.',
            'Choisissez la bonne réponse : a, b ou c. À l’examen, vous entendez chaque conversation deux fois.') },
          questions: [
            choice('q1', 'Was isst die Frau heute?', [['Die Gemüsesuppe'], ['Den Salat', true], ['Die Nudeln']],
              'La soupe est trop épicée pour elle : « Ich nehme den Salat mit Hähnchen. » Les pâtes, c’est pour son collègue.'),
            choice('q2', 'Wie viel kostet die Wohnung im Monat mit Nebenkosten?', [['780 Euro', true], ['650 Euro'], ['1300 Euro']],
              '650 euros sans les charges ; « Mit Nebenkosten sind es siebenhundertachtzig Euro im Monat. »'),
            choice('q3', 'Warum kommt Herr Yilmaz später?', [['Er hat verschlafen.'], ['Er ist krank.'], ['Sein Zug fährt nicht.', true]],
              '« Er ist nicht krank … Aber sein Zug ist ausgefallen. » Son train est supprimé ; il attend le suivant.'),
            choice('q4', 'Wann kommt der Techniker?', [['Morgen Nachmittag', true], ['Heute'], ['Morgen Vormittag']],
              'Ni aujourd’hui ni demain matin : « Aber morgen Nachmittag, so um drei Uhr, das geht. »'),
            choice('q5', 'Was möchte die neue Nachbarin?', [
              ['Sie möchte Hilfe beim Umzug.'], ['Er soll ein Paket für sie annehmen.', true], ['Sie möchte ihn heute zum Kaffee einladen.'],
            ], 'Elle reçoit un colis demain et ne sera pas là : « Können Sie es vielleicht für mich annehmen? » L’invitation au café viendra plus tard.'),
          ],
          placements: GESPRAECHE.map(([key], index) => support(key, { questionId: `q${index + 1}` })),
        },
        {
          teil: 4, title: 'Ein Interview im Radio', estimatedMinutes: 7, tags: [thema('arbeit'), gram('perfekt-haben-sein')],
          lesson: { description: lignes('Vous entendez une interview à la radio. Lisez d’abord les affirmations 1 à 5.',
            'Vrai (Richtig) ou faux (Falsch) ? À l’examen, vous entendez l’interview deux fois.') },
          questions: [
            richtigFalsch('q1', 'Frau Haddad arbeitet seit vier Jahren als Tischlerin.', 'richtig',
              '« Seit wann machen Sie diesen Beruf? » – « Seit vier Jahren. » Neuf ans, c’est depuis son arrivée en Allemagne.'),
            richtigFalsch('q2', 'Sie hat ihre Ausbildung in Syrien gemacht.', 'falsch',
              'Elle a d’abord appris l’allemand deux ans, puis « hier », en Allemagne, elle a fait sa formation de menuisière.'),
            richtigFalsch('q3', 'Ihr Vater hatte eine Werkstatt.', 'richtig',
              '« Mein Vater hatte eine kleine Werkstatt, und ich habe ihm oft geholfen. »'),
            richtigFalsch('q4', 'In ihrem Betrieb arbeiten viele Frauen.', 'falsch',
              'Sur douze personnes, il n’y a que deux femmes (« nur zwei Frauen »).'),
            richtigFalsch('q5', 'Frau Haddad möchte später junge Leute ausbilden.', 'richtig',
              'Elle veut devenir maître artisan : « Dann kann ich später selbst junge Leute ausbilden. »'),
          ],
          placements: [support(INTERVIEW[0])],
        },
      ],
    }),
    epreuve('schreiben', {
      minutes: 30,
      strategies: lignes(
        '• Lisez la consigne deux fois et traitez les trois points, dans l’ordre : chacun rapporte des points.',
        '• Choisissez le bon registre : du et Liebe … / Hallo … pour un ami ; Sie et Sehr geehrte Frau … / Mit freundlichen Grüßen pour une administration.',
        '• Reliez vos phrases : und, aber, denn, deshalb, weil (verbe à la fin) ; une phrase de début et une phrase de fin.',
        '• Gérez le temps : environ 12 minutes pour le message court, 18 minutes pour le courriel, dont 3 minutes pour relire.',
        '• Formules utiles : Leider kann ich nicht …, Könnten Sie bitte …?, Ich würde gern …, Vielen Dank im Voraus.'),
      parts: [
        {
          teil: 1, kind: 'mission', title: 'Eine kurze Nachricht schreiben', estimatedMinutes: 12, maxPoints: 10,
          tags: [thema('arbeit'), gram('weil-dass-verbe-final')],
          lesson: { description: lignes('Vous avez rendez-vous à midi avec votre collègue Paul pour déjeuner au restaurant « Zur Linde ».',
            'Vous êtes en retard. Vous lui écrivez un SMS.') },
          mission: {
            oral: null,
            written: { prompt: 'Écrivez un message de 20 à 30 mots à Paul. Écrivez sur chaque point : '
              + '1) excusez-vous : vous arrivez plus tard ; 2) expliquez pourquoi ; 3) proposez une solution (nouvelle heure ou autre lieu).',
            maxChars: 500, minWords: 20 },
            checklist: ['Je commence par « Hallo Paul » ou « Lieber Paul » et je termine par une salutation.',
              'Je m’excuse et je dis que j’arrive plus tard.', 'J’explique la raison avec weil ou denn.', 'Je propose une nouvelle heure ou un autre lieu.'],
            criteria: adapte(GRILLES.a2.ecrit, {
              aufgabe: 'Tâche : excuse, raison du retard, proposition ; registre du, salutation et fin' }),
          },
        },
        {
          teil: 2, kind: 'mission', title: 'Eine E-Mail an die Hausverwaltung', estimatedMinutes: 18, maxPoints: 10,
          tags: [thema('reparations'), gram('demande-polie-koennte-waere')],
          lesson: { description: lignes('Dans votre appartement, le robinet de la cuisine goutte depuis une semaine, et la lumière du couloir ne marche plus.',
            'Vous écrivez un courriel à la gérance de l’immeuble, Frau Kaiser.') },
          mission: {
            oral: null,
            written: { prompt: 'Écrivez un courriel d’environ 40 mots à Frau Kaiser (registre poli : Sie). Écrivez sur chaque point : '
              + '1) décrivez les deux problèmes ; 2) demandez quand un technicien peut venir ; 3) dites quand vous êtes à la maison.',
            maxChars: 800, minWords: 30 },
            checklist: ['Je commence par « Sehr geehrte Frau Kaiser » et je termine par « Mit freundlichen Grüßen » et mon nom.',
              'Je décris les deux problèmes (robinet, lumière) et depuis quand.', 'Je demande poliment quand un technicien peut venir.',
              'Je donne les jours et les heures où je suis à la maison.'],
            criteria: adapte(GRILLES.a2.ecrit, {
              aufgabe: 'Tâche : les deux pannes, la demande de rendez-vous, les disponibilités ; registre Sie et formules du courriel' }),
          },
        },
      ],
    }),
    epreuve('sprechen', {
      minutes: 15,
      strategies: lignes(
        '• Teil 1 : avec chaque carte, posez une vraie question (« Wo wohnst du? », « Was machst du am Wochenende? ») ; répondez aux questions en deux phrases.',
        '• Teil 2 : servez-vous des quatre mots-clés comme d’un plan ; racontez avec des exemples et le Perfekt (« Letztes Jahr bin ich … umgezogen »).',
        '• Teil 3 : proposez (« Wollen wir …? », « Hast du um … Zeit? »), refusez avec une raison (« Da kann ich nicht, da habe ich … ») et mettez-vous d’accord.',
        '• Formules utiles : Wie bitte? Kannst du das noch einmal sagen? · Das ist eine gute Idee. · Einverstanden!',
        '• Dans l’application : écoutez d’abord le son en entier, puis enregistrez votre réponse en une seule fois, sans lire un texte écrit.'),
      parts: [
        {
          teil: 1, kind: 'mission', title: 'Fragen zur Person', estimatedMinutes: 4, maxPoints: 4, tags: [thema('beziehungen'), gram('registre-du-sie')],
          lesson: { description: paragraphes(
            'Écoutez Sven, votre interlocuteur : il vous pose quatre questions. Ensuite, enregistrez-vous : répondez à ses questions, puis posez-lui quatre questions avec vos cartes.',
            lignes('VOS CARTES', 'Wohnort? · Beruf? · Sprachen? · Wochenende?')) },
          mission: {
            oral: { prompt: 'Répondez aux quatre questions de Sven, puis posez-lui une question avec chacune de vos quatre cartes.', maxSeconds: 150 },
            written: null,
            checklist: ['Je réponds aux quatre questions de Sven par une ou deux phrases.', 'Je pose une question avec chaque carte (quatre questions).',
              'Je tutoie Sven (du) du début à la fin.'],
            criteria: adapte(GRILLES.a2.oral, { aufgabe: 'Tâche : quatre réponses adaptées et quatre questions justes avec les cartes' }),
          },
          placements: [support('a2-c1-sprechen-1-sven'), support('a2-c1-sprechen-1-karten')],
        },
        {
          teil: 2, kind: 'mission', title: 'Über sich sprechen', estimatedMinutes: 5, maxPoints: 8, tags: [thema('wohnen')],
          lesson: { description: paragraphes(
            'Écoutez l’examinatrice. Ensuite, enregistrez-vous : parlez de votre logement pendant une à deux minutes, à l’aide des quatre mots-clés, puis répondez à sa dernière question.',
            lignes('VOTRE CARTE · WIE WOHNEN SIE?', 'Wohnung oder Haus? · Wie viele Zimmer? · Lieblingszimmer? · Nachbarn?')) },
          mission: {
            oral: { prompt: 'Parlez de votre logement à l’aide des quatre mots-clés, puis répondez à la question de l’examinatrice : comment aimeriez-vous habiter un jour ?',
              maxSeconds: 180 },
            written: null,
            checklist: ['Je parle des quatre mots-clés.', 'Je donne des détails ou un exemple (une pièce, un voisin, un souvenir).',
              'Je relie mes phrases (und, aber, denn, weil).', 'Je réponds à la dernière question de l’examinatrice.'],
            criteria: adapte(GRILLES.a2.oral, { aufgabe: 'Tâche : les quatre mots-clés traités avec des détails, réponse à la question finale' }),
          },
          placements: [support('a2-c1-sprechen-2-pruefung'), support('a2-c1-sprechen-2-karte')],
        },
        {
          teil: 3, kind: 'mission', title: 'Gemeinsam etwas planen', estimatedMinutes: 6, maxPoints: 8, tags: [thema('beziehungen'), gram('vor-seit-von-bis')],
          lesson: { description: paragraphes(
            'Votre amie Paula déménage samedi. Julia et vous voulez l’aider pendant deux heures. Écoutez Julia, votre interlocutrice. Ensuite, enregistrez-vous : regardez votre agenda, répondez à ses propositions, proposez une heure qui vous convient à tous les deux, puis dites ce que vous apportez.',
            lignes('VOTRE AGENDA · SAMSTAG', ...KALENDER.map(([zeit, termin]) => `${zeit}: ${termin === '–' ? 'frei' : termin}`))) },
          mission: {
            oral: { prompt: 'Réagissez aux propositions de Julia en vous servant de votre agenda, proposez un moment où vous êtes libres tous les deux, puis dites ce que vous apportez pour Paula.',
              maxSeconds: 180 },
            written: null,
            checklist: ['Je réponds à Julia avec mon agenda (je peux, je ne peux pas, pourquoi).', 'Je propose une heure où nous sommes libres tous les deux.',
              'Je dis ce que j’apporte (à manger, à boire, des outils…).', 'Je conclus : nous sommes d’accord.'],
            criteria: adapte(GRILLES.a2.oral, { aufgabe: 'Tâche : réactions aux propositions, heure commune trouvée, ce que l’on apporte' }),
          },
          placements: [support('a2-c1-sprechen-3-julia'), support('a2-c1-sprechen-3-kalender')],
        },
      ],
    }),
  ],
  media: [
    image('a2-c1-lesen-1-artikel', 'Zeitungsartikel · Ein Garten für alle',
      'Article de journal « Ein Garten für alle » : à Leipzig, des voisins ont transformé une cour grise en jardin partagé.', {
        layout: 'article', kicker: 'Leipzig', title: 'Ein Garten für alle', paragraphs: ARTIKEL, icon: 'sprout' }),
    image('a2-c1-lesen-2-wegweiser', 'Wegweiser · Möbelhaus Wohnwelt',
      'Panneau d’orientation d’un magasin de meubles sur cinq niveaux : bureau et restaurant au 3e, chambres au 2e, salon au 1er, '
      + 'information et service clients au rez-de-chaussée, tapis au sous-sol.', {
        layout: 'table', icon: 'signpost', title: 'Wohnwelt · Wegweiser', columns: ['Etage', 'Abteilungen'],
        rows: WEGWEISER.map(([etage, text]) => [etage, text]), rowIcons: WEGWEISER.map(([, , icon]) => icon), size: 24 }),
    ...ANSAGEN.map(([key, title, script]) => son(key, title, script)),
    son(...PUTZPLAN),
    ...GESPRAECHE.map(([key, title, script]) => son(key, title, script)),
    son(...INTERVIEW),
    son('a2-c1-sprechen-1-sven', 'Fragen zur Person · les questions de Sven', [
      ['sprecherin', 'Teil eins. Ihr Gesprächspartner heißt Sven. Er stellt Ihnen vier Fragen. Antworten Sie bitte.', 'Prüferin'], pause(1),
      ['mann3', 'Wo arbeitest du?', 'Sven'], pause(3),
      ['mann3', 'Wie lange lernst du schon Deutsch?', 'Sven'], pause(3),
      ['mann3', 'Was kochst du gern?', 'Sven'], pause(3),
      ['mann3', 'Hast du Geschwister?', 'Sven'], pause(3),
      ['sprecherin', 'Danke. Jetzt fragen Sie Sven. Ihre Karten sind: Wohnort, Beruf, Sprachen und Wochenende.', 'Prüferin'],
    ]),
    image('a2-c1-sprechen-1-karten', 'Karten · Fragen zur Person',
      'Quatre cartes « Fragen zur Person » : Wohnort, Beruf, Sprachen, Wochenende.', {
        layout: 'cards', size: 30, cards: [
          { icon: 'house', title: 'Fragen zur Person', lines: [{ text: 'Wohnort?' }] },
          { icon: 'briefcase', title: 'Fragen zur Person', lines: [{ text: 'Beruf?' }] },
          { icon: 'languages', title: 'Fragen zur Person', lines: [{ text: 'Sprachen?' }] },
          { icon: 'calendar-days', title: 'Fragen zur Person', lines: [{ text: 'Wochenende?' }] },
        ] }),
    son('a2-c1-sprechen-2-pruefung', 'Über sich sprechen · consigne de l’examinatrice', [
      ['sprecherin', 'Teil zwei. Ihre Karte hat das Thema: Wie wohnen Sie? Erzählen Sie bitte etwas über Ihre Wohnung oder Ihr Haus.', 'Prüferin'],
      pause(1),
      ['sprecherin', 'Sprechen Sie über diese Punkte: Wohnung oder Haus? Wie viele Zimmer? Ihr Lieblingszimmer? Und Ihre Nachbarn?', 'Prüferin'],
      pause(1.5),
      ['sprecherin', 'Am Ende habe ich noch eine Frage: Wie möchten Sie später einmal wohnen?', 'Prüferin'],
    ]),
    image('a2-c1-sprechen-2-karte', 'Karte · Wie wohnen Sie?',
      'Carte « Wie wohnen Sie? » avec quatre mots-clés : appartement ou maison, nombre de pièces, pièce préférée, voisins.', {
        layout: 'document', icon: 'house', title: 'Wie wohnen Sie?',
        lines: [{ text: 'Wohnung oder Haus?' }, { text: 'Wie viele Zimmer?' }, { text: 'Lieblingszimmer?' }, { text: 'Nachbarn?' }],
        size: 34, center: true }),
    son('a2-c1-sprechen-3-julia', 'Gemeinsam etwas planen · les propositions de Julia', [
      ['sprecherin', 'Teil drei. Ihre Freundin Paula zieht am Samstag um. Sie und Julia möchten ihr zwei Stunden helfen. Finden Sie eine Zeit.', 'Prüferin'],
      pause(1),
      ['frau', 'Hallo! Paula zieht ja am Samstag um. Wann hast du Zeit? Ich muss am Vormittag bis elf Uhr arbeiten.', 'Julia'], pause(3),
      ['frau', 'Von elf bis vier Uhr habe ich Zeit. Danach muss ich meinen Sohn vom Fußball abholen. Geht es bei dir um elf?', 'Julia'],
      pause(3),
      ['frau', 'Und was bringen wir mit? Paula hat bestimmt keine Zeit zum Kochen. Was meinst du?', 'Julia'],
    ]),
    image('a2-c1-sprechen-3-kalender', 'Ihr Kalender · Samstag',
      'Votre agenda de samedi : sport de 8 h à 10 h, libre de 10 h à 12 h, déjeuner chez la grand-mère de 12 h à 13 h, libre de 13 h à 15 h, '
      + 'cours d’allemand de 15 h à 17 h, cinéma avec Max à partir de 18 h.', {
        layout: 'table', icon: 'calendar-days', title: 'Samstag', subtitle: 'Mein Kalender', columns: ['Zeit', 'Termin'],
        rows: KALENDER, size: 28 }),
  ],
};

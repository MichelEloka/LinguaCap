// Examen de passage A2 · variante 1 « Einkaufen und Dienstleistungen » (lot R10, EVO-017, plan vague 3 §8.9).
// Structure imposée par _level.mjs (formes parallèles des variantes 2 et 3) ; situations tirées de variantes[1].themes :
// soldes et échange, services du quartier, marché aux puces, commande en ligne et livraison, banque et objets trouvés,
// nouveau commerce. Textes, écoutes et tâches originaux, rédigés pour l'examen (formats publics imités, aucun sujet ni
// Modellsatz officiel lu ou repris) ; aucun sujet ni prénom de dejaPris. Sons : nombres, heures et prix écrits comme on les dit.
import { GRILLES, adapte, choice, cles, epreuve, image, lignes, paragraphes, pause, richtigFalsch, son, support } from '../../lib.mjs';

/**
 * Lot G2 : prononciation imposée d’une réplique (say, lu par la synthèse seulement ; texte, transcription et contrôles
 * inchangés) : chaque mot de « graphies » est remplacé par une graphie que la voix lit correctement.
 */
const dit = ([voice, text, name], graphies) => [voice, text, name ?? '', Object.entries(graphies)
  .reduce((say, [mot, graphie]) => say.replace(new RegExp(`(?<!\\p{L})${mot}(?!\\p{L})`, 'gu'), graphie), text)];

const k = cles('a2', 1);

// --- Lesen ---------------------------------------------------------------------------------------------------------------

const ARTIKEL = [
  'Zwei Jahre lang gab es in Birkenbach kein Geschäft. Wer Brot oder Milch brauchte, musste mit dem Auto in die nächste Stadt '
    + 'fahren. Für viele ältere Menschen im Dorf war das schwer. Seit dem 1. März hat Birkenbach wieder einen Laden. Hier verkaufen '
    + 'zwanzig Frauen und Männer aus dem Dorf Brot, Obst, Gemüse, Käse und Eier von Bauernhöfen aus der Region. Für ihre Arbeit '
    + 'bekommen sie kein Geld.',
  '„Jeder hilft zwei oder drei Stunden pro Woche“, erklärt Monika Seidel (58). Die Idee kam von ihr. Der Laden ist '
    + 'von Montag bis Samstag vormittags geöffnet, am Mittwoch und am Freitag auch nachmittags. In einer Ecke stehen außerdem zwei '
    + 'Tische: Dort gibt es Kaffee und Kuchen. „Ich komme jeden Tag her“, sagt Werner Roth (79). „Nicht nur zum Einkaufen. Hier '
    + 'sehe ich endlich wieder meine Nachbarn.“',
];

/** Panneau d'orientation d'un centre commercial (partie 2) : niveau, commerces et services, pictogramme. */
const WEGWEISER = [
  ['3. Stock', 'Friseur · Bank mit Geldautomat · Fundbüro · Restaurant mit Terrasse', 'scissors'],
  ['2. Stock', 'Elektronik: Handys, Computer, Fernseher · Handy-Reparatur · Spielwaren', 'smartphone'],
  ['1. Stock', 'Mode für Damen, Herren und Kinder · Schuhe · Sportartikel', 'shirt'],
  ['Erdgeschoss', 'Information · Bäckerei · Apotheke · Blumen · Schlüsseldienst und Schuhreparatur', 'info'],
  ['Untergeschoss', 'Supermarkt · Getränkemarkt · Reinigung · Parkplätze', 'shopping-cart'],
];

const MAIL = ['Lieber Daniel,', 'wie geht es dir? Ich muss dir unbedingt etwas erzählen. Letzte Woche habe ich im Internet einen '
  + 'Wintermantel bestellt. Das Paket ist am Donnerstag gekommen, aber ich war nicht zu Hause. Deshalb hat der Paketbote es zum '
  + 'Kiosk an der Ecke gebracht. Am Abend habe ich den Mantel dann anprobiert: Er war viel zu groß! Ich habe ihn sofort '
  + 'zurückgeschickt. Am Samstag bin ich mit meiner Schwester über den Flohmarkt am Fluss gegangen, und dort habe ich einen '
  + 'schönen blauen Mantel gefunden. Er ist fast neu und hat nur fünfzehn Euro gekostet!',
'Am 14. Oktober ist wieder Flohmarkt. Dieses Mal möchte ich selbst etwas verkaufen: alte Bücher, Spiele und Geschirr. Kannst du '
  + 'mich morgens mit dem Auto abholen? Die Kisten sind nämlich ziemlich schwer.', 'Liebe Grüße', 'Katja'];

const ANZEIGEN = [
  ['A', 'Schuhmacherei Brenner: Wir reparieren Schuhe, Taschen und Gürtel, meistens in zwei Tagen. Montag bis Freitag von 9 bis 18 Uhr.'],
  ['B', 'Flohmarkt in der alten Markthalle: jeden ersten Sonntag im Monat. Sie möchten selbst verkaufen? Ein Tisch kostet 10 Euro.'],
  ['C', 'Handy oder Tablet kaputt? Wir reparieren schnell und günstig, auch ohne Termin. Ein neues Display gibt es ab 49 Euro.'],
  ['D', 'Verkaufe Kinderwagen, ein Jahr alt, sehr guter Zustand, Farbe Grau. Preis: 120 Euro. Abholung in der Gartenstraße.'],
  ['E', 'Änderungsschneiderei am Markt: Hose zu lang? Rock zu weit? Wir ändern Ihre Kleidung in drei Tagen. Auch samstags geöffnet.'],
  ['F', 'Einkaufsservice für Senioren: Wir kaufen für Sie im Supermarkt ein und bringen alles nach Hause. Bestellung bis 10 Uhr, '
    + 'Lieferung am Nachmittag.'],
];

// --- Hören ---------------------------------------------------------------------------------------------------------------

const ANSAGEN = [
  [k('hoeren', 1, 'kaufhaus'), 'Text 1 · Durchsage im Kaufhaus', [
    dit(['sprecherin', 'Liebe Kundinnen und Kunden, nur heute bis achtzehn Uhr: Alle Wintermäntel und Jacken im ersten Stock kosten die '
      + 'Hälfte. Und an der Kasse im Erdgeschoss bekommen Sie bei einem Einkauf ab fünfzig Euro einen Regenschirm geschenkt.'], { Erdgeschoss: 'Erd-Geschoss' }),
  ]],
  [k('hoeren', 1, 'handyservice'), 'Text 2 · Nachricht vom Handyservice', [
    ['mann2', 'Guten Tag, Herr Aydin, hier ist der Handyservice am Marktplatz. Ihr Handy ist fertig. Das neue Display kostet nur '
      + 'neunundfünfzig Euro, nicht neunundsiebzig, wie wir zuerst gesagt haben. Sie können das Handy ab morgen um zehn Uhr abholen.',
    'Handyservice'],
  ]],
  [k('hoeren', 1, 'bank'), 'Text 3 · Information der Bank', [
    ['sprecher', 'Liebe Kundinnen und Kunden, ab dem ersten Juli ist unsere Filiale in der Bergstraße geschlossen. Sie finden uns '
      + 'dann im neuen Haus am Bahnhofsplatz. Den Geldautomaten in der Bergstraße gibt es aber weiter, und unsere Öffnungszeiten '
      + 'bleiben gleich.'],
  ]],
  [k('hoeren', 1, 'fundbuero'), 'Text 4 · Nachricht vom Fundbüro', [
    ['frau3', 'Guten Tag, hier ist das Fundbüro der Stadt. Eine Frau hat Ihre Geldbörse in der Straßenbahn gefunden. Sie können sie '
      + 'von Montag bis Donnerstag zwischen acht und zwölf Uhr bei uns abholen. Bringen Sie bitte Ihren Personalausweis mit.', 'Fundbüro'],
  ]],
  [k('hoeren', 1, 'eroeffnung'), 'Text 5 · Tipp im Radio', [
    ['sprecherin', 'Und hier noch ein Tipp für Samstag: In der Marktstraße eröffnet ein neues Geschäft für gebrauchte Bücher, mit '
      + 'einem kleinen Café. Zur Eröffnung gibt es von zehn bis zwölf Uhr Kaffee gratis, und jedes Kind bekommt ein Buch geschenkt.'],
  ]],
];

const ERLEDIGUNGEN = [k('hoeren', 2, 'erledigungen'), 'Gespräch · Erledigungen für die Woche', [
  ['mann', 'Petra, du hast doch diese Woche Urlaub. Kannst du ein paar Sachen für mich erledigen?', 'Uwe'], pause(0.5),
  ['frau', 'Klar, was denn?', 'Petra'], pause(0.5),
  ['mann', 'Meine braunen Schuhe müssen zum Schuster. Geht das am Montag?', 'Uwe'], pause(0.5),
  ['frau', 'Am Montag hat der Schuster zu. Ich bringe sie am Dienstag hin. Am Montag gehe ich zum Friseur, da habe ich schon einen '
    + 'Termin.', 'Petra'], pause(0.5),
  ['mann', 'Gut. Und die Lampe aus dem Internet? Die ist kaputt angekommen. Wir müssen sie zurückschicken.', 'Uwe'], pause(0.5),
  ['frau', 'Das mache ich am Mittwoch. Da komme ich sowieso an der Post vorbei.', 'Petra'], pause(0.5),
  ['mann', 'Prima. Mein Handy ist ab Donnerstag in der Werkstatt fertig.', 'Uwe'], pause(0.5),
  ['frau', 'Am Donnerstag besuche ich meine Mutter. Ich hole es am Freitag ab.', 'Petra'], pause(0.5),
  ['mann', 'Und die Getränke für meinen Geburtstag?', 'Uwe'], pause(0.5),
  ['frau', 'Die kaufen wir am Samstag zusammen.', 'Petra'],
]];

const GESPRAECHE = [
  [k('hoeren', 3, 'umtausch'), 'Gespräch 1 · Im Schuhgeschäft', [
    ['frau2', 'Guten Tag, ich habe diese Schuhe letzte Woche gekauft, aber sie sind mir zu klein. Kann ich sie umtauschen?',
      'Kundin'], pause(0.5),
    ['mann', 'Natürlich. Aber in Größe vierzig haben wir dieses Modell leider nicht mehr. Möchten Sie einen Gutschein oder Ihr Geld '
      + 'zurück?', 'Verkäufer'], pause(0.5),
    ['frau2', 'Dann nehme ich lieber das Geld.', 'Kundin'],
  ]],
  [k('hoeren', 3, 'friseur'), 'Gespräch 2 · Ein Termin', [
    ['mann3', 'Guten Tag, ich möchte gern am Freitag zum Haareschneiden kommen.', 'Kunde'], pause(0.5),
    ['frau', 'Am Freitag sind wir leider schon voll. Geht es am Samstag um neun?', 'Friseurin'], pause(0.5),
    ['mann3', 'Samstags arbeite ich. Und am Donnerstagabend?', 'Kunde'], pause(0.5),
    ['frau', 'Ja, um halb sieben ist noch ein Termin frei.', 'Friseurin'], pause(0.5),
    ['mann3', 'Prima, dann bis Donnerstag!', 'Kunde'],
  ]],
  [k('hoeren', 3, 'automat'), 'Gespräch 3 · In der Bank', [
    ['frau3', 'Entschuldigung, der Geldautomat gibt mir meine Karte nicht zurück!', 'Kundin'], pause(0.5),
    ['mann2', 'Oh, das tut mir leid. Der Automat hat heute schon zweimal nicht funktioniert. Ich hole Ihre Karte. Warten Sie bitte '
      + 'einen Moment hier am Schalter.', 'Bankangestellter'],
  ]],
  [k('hoeren', 3, 'schluessel'), 'Gespräch 4 · Beim Schlüsseldienst', [
    ['mann', 'Guten Tag, ich brauche noch einen Schlüssel für meine Wohnungstür. Was kostet das?', 'Kunde'], pause(0.5),
    ['frau2', 'Sechs Euro fünfzig. Das dauert ungefähr zehn Minuten. Sie können hier warten oder später wiederkommen.', 'Verkäuferin'],
    pause(0.5),
    ['mann', 'Dann trinke ich in der Zeit nebenan einen Kaffee.', 'Kunde'],
  ]],
  [k('hoeren', 3, 'bestellung'), 'Gespräch 5 · Am Telefon', [
    ['frau', 'Guten Tag, ich habe vor zwei Wochen einen Staubsauger bestellt, aber er ist immer noch nicht da.', 'Kundin'],
    pause(0.5),
    ['mann3', 'Es tut mir leid, er kommt erst am nächsten Dienstag.', 'Kundenservice'], pause(0.5),
    ['frau', 'So lange kann ich nicht warten. Dann kaufe ich ihn lieber im Geschäft.', 'Kundin'], pause(0.5),
    ['mann3', 'In Ordnung. Sie bekommen Ihr Geld in drei Tagen zurück.', 'Kundenservice'],
  ]],
];

const INTERVIEW = [k('hoeren', 4, 'interview'), 'Interview · Ein Laden für Reparaturen', [
  ['sprecherin', 'Willkommen bei „Unsere Nachbarschaft“. Heute ist Felix Hartung bei uns. Herr Hartung, Sie haben '
    + 'vor einem Jahr in der Bahnhofstraße einen kleinen Laden aufgemacht. Was machen Sie dort?', 'Moderatorin'], pause(0.6),
  dit(['mann2', 'Ich repariere Handys, Tablets und Laptops. Vorher habe ich zehn Jahre bei einer Bank gearbeitet. Aber schon als '
    + 'Schüler habe ich alte Radios und Computer repariert.', 'Felix Hartung'], { Handys: 'Händis' }), pause(0.6),
  ['sprecherin', 'Was bringen die Kunden am häufigsten?', 'Moderatorin'], pause(0.6),
  dit(['mann2', 'Handys mit einem kaputten Display. Viele Leute wollen dann gleich ein neues Handy kaufen. Aber eine Reparatur ist viel '
    + 'billiger, und sie ist auch besser für die Umwelt.', 'Felix Hartung'], { Handys: 'Händis' }), pause(0.6),
  ['sprecherin', 'Wie lange muss man denn auf eine Reparatur warten?', 'Moderatorin'], pause(0.6),
  ['mann2', 'Meistens nur eine Stunde. In der Zeit können die Kunden in Ruhe einkaufen gehen.', 'Felix Hartung'],
  pause(0.6),
  ['sprecherin', 'Und was planen Sie für die Zukunft?', 'Moderatorin'], pause(0.6),
  ['mann2', 'Ab Januar gebe ich jeden Dienstagabend einen Kurs für ältere Leute. Dort lernen sie, wie man mit dem Handy Fotos '
    + 'verschickt oder eine Fahrkarte kauft.', 'Felix Hartung'],
]];

// --- Sprechen ------------------------------------------------------------------------------------------------------------

const KARTEN = ['Lieblingsgeschäft?', 'Flohmarkt?', 'Geschenke?', 'Wochenmarkt?'];
const PUNKTE = ['Wo kaufen Sie ein?', 'Wie oft?', 'Im Geschäft oder im Internet?', 'Ein besonderer Einkauf?'];
const KALENDER = [
  ['9.00–10.30 Uhr', 'Wohnung putzen'],
  ['10.30–12.00 Uhr', 'frei'],
  ['12.00–13.30 Uhr', 'Mittagessen bei Tante Rosi'],
  ['13.30–15.00 Uhr', 'frei'],
  ['15.00–16.30 Uhr', 'Fahrrad aus der Werkstatt holen'],
  ['ab 18.00 Uhr', 'Konzert im Park'],
];

export default {
  variante: 1,
  title: 'Einkaufen und Dienstleistungen',
  sections: [
    epreuve('lesen', {
      parts: [
        {
          teil: 1, title: 'Ein Zeitungsartikel',
          lesson: { description: paragraphes(lignes('DER DORFLADEN IST ZURÜCK', 'Birkenbach.'), ...ARTIKEL) },
          questions: [
            choice('q1', 'Was war in Birkenbach zwei Jahre lang ein Problem?', [
              ['Es gab keinen Bus in die Stadt.'], ['Man konnte im Dorf nichts kaufen.', true], ['Die Bauernhöfe haben geschlossen.'],
            ], '« Zwei Jahre lang gab es in Birkenbach kein Geschäft » : on ne pouvait rien acheter au village. Le bus n’est pas '
              + 'mentionné ; il fallait prendre la voiture.'),
            choice('q2', 'Wer arbeitet im neuen Laden?', [
              ['Leute aus dem Dorf, ohne Lohn', true], ['Bauern aus der Region'], ['Monika Seidel und ihre Familie'],
            ], 'Vingt habitants du village y travaillent et « Für ihre Arbeit bekommen sie kein Geld ». Les fermes de la région '
              + 'fournissent seulement les produits.'),
            choice('q3', 'Wann ist der Laden auch am Nachmittag geöffnet?', [
              ['Von Montag bis Samstag'], ['Nur am Samstag'], ['Am Mittwoch und am Freitag', true],
            ], 'Du lundi au samedi, le magasin ouvre le matin ; « am Mittwoch und am Freitag auch nachmittags ».'),
            choice('q4', 'Was kann man im Laden außerdem machen?', [['Pakete abholen'], ['Kaffee trinken', true], ['Brot backen']],
              '« In einer Ecke stehen außerdem zwei Tische: Dort gibt es Kaffee und Kuchen. » Le pain est vendu, pas cuit sur place.'),
            choice('q5', 'Was sagt Werner Roth?', [
              ['Im Laden trifft er wieder andere Leute.', true], ['Er kauft lieber in der Stadt ein.'], ['Er möchte gern im Laden mithelfen.'],
            ], '« Nicht nur zum Einkaufen. Hier sehe ich endlich wieder meine Nachbarn. » Il ne dit pas qu’il veut y travailler.'),
          ],
          placements: [support(k('lesen', 1, 'laden'))],
        },
        {
          teil: 2, title: 'Im Einkaufszentrum',
          lesson: { description: lignes('EINKAUFSZENTRUM LINDENHOF · WEGWEISER', ...WEGWEISER.map(([etage, text]) => `${etage}: ${text}`)) },
          questions: [
            choice('q1', 'Ihre Winterstiefel haben ein Loch. Sie möchten sie reparieren lassen.', [['1. Stock'], ['Untergeschoss'], ['Erdgeschoss', true]],
              'La réparation de chaussures est au rez-de-chaussée (« Schlüsseldienst und Schuhreparatur »). Au 1er étage, on vend des chaussures.'),
            choice('q2', 'Sie haben gestern im Einkaufszentrum Ihren Schal verloren.', [['3. Stock', true], ['1. Stock'], ['2. Stock']],
              'Un objet perdu se réclame au bureau des objets trouvés, au 3e étage (« Fundbüro »). Le rayon mode du 1er étage ne convient pas.'),
            choice('q3', 'Ihr Sohn hat bald Geburtstag. Sie suchen ein Spiel für ihn.', [['1. Stock'], ['2. Stock', true], ['3. Stock']],
              'Les jouets (« Spielwaren ») sont au 2e étage. Au 1er étage, il y a seulement des vêtements pour enfants.'),
            choice('q4', 'Ihr Mantel ist schmutzig. Sie möchten ihn reinigen lassen.', [['Erdgeschoss'], ['1. Stock'], ['Untergeschoss', true]],
              'Le pressing (« Reinigung ») est au sous-sol, avec le supermarché.'),
            choice('q5', 'Sie haben kein Bargeld mehr und möchten Geld abheben.', [['Erdgeschoss'], ['3. Stock', true], ['Untergeschoss']],
              'Le distributeur est à la banque, au 3e étage (« Bank mit Geldautomat »).'),
          ],
          placements: [support(k('lesen', 2, 'wegweiser'))],
        },
        {
          teil: 3, title: 'Eine E-Mail',
          lesson: { description: lignes(...MAIL) },
          questions: [
            choice('q1', 'Wohin hat der Paketbote das Paket gebracht?', [['Zur Post'], ['Zu einem Kiosk', true], ['Zu Katjas Nachbarin']],
              '« Deshalb hat der Paketbote es zum Kiosk an der Ecke gebracht. » Ni la poste ni une voisine ne sont mentionnées.'),
            choice('q2', 'Warum hat Katja den Mantel zurückgeschickt?', [['Er hatte die falsche Farbe.'], ['Er war kaputt.'], ['Er war ihr zu groß.', true]],
              '« Er war viel zu groß! Ich habe ihn sofort zurückgeschickt. » Le manteau bleu est celui du marché aux puces.'),
            choice('q3', 'Was hat Katja am Samstag gemacht?', [
              ['Sie hat einen Mantel gekauft.', true], ['Sie hat ihre Schwester besucht.'], ['Sie hat alte Bücher verkauft.'],
            ], 'Au marché aux puces, elle a trouvé un manteau bleu pour quinze euros. Elle y était avec sa sœur, sans lui rendre visite ; '
              + 'vendre ses livres, c’est pour le 14 octobre.'),
            choice('q4', 'Was möchte Katja am 14. Oktober machen?', [['Einen Mantel umtauschen'], ['Alte Sachen verkaufen', true], ['Bücher und Spiele kaufen']],
              '« Dieses Mal möchte ich selbst etwas verkaufen: alte Bücher, Spiele und Geschirr. »'),
            choice('q5', 'Was soll Daniel machen?', [['Katja mit dem Auto abholen', true], ['Am Stand Bücher verkaufen'], ['Kisten für Katja kaufen']],
              '« Kannst du mich morgens mit dem Auto abholen? Die Kisten sind nämlich ziemlich schwer. »'),
          ],
        },
        {
          teil: 4, title: 'Anzeigen',
          lesson: { description: paragraphes(...ANZEIGEN.map(([letter, text]) => lignes(`ANZEIGE ${letter}`, text))) },
          questions: [
            choice('q1', 'Herr Lindner hat eine neue Hose gekauft. Sie ist ihm zu lang.', [
              ['Anzeige A'], ['Anzeige E', true], ['Anzeige F'], ['Keine Anzeige'],
            ], 'Annonce E : la retoucherie raccourcit les pantalons (« Hose zu lang? »). La cordonnerie (A) répare chaussures, sacs et ceintures.'),
            choice('q2', 'Frau Schubert ist 84 Jahre alt. Sie kann keine schweren Taschen mehr tragen. Jemand soll ihr die Lebensmittel nach Hause bringen.', [
              ['Anzeige B'], ['Anzeige D'], ['Anzeige F', true], ['Keine Anzeige'],
            ], 'Annonce F : le service fait les courses pour les personnes âgées et les livre à domicile.'),
            choice('q3', 'Jonas möchte an einem Sonntag seine alten Comics und CDs verkaufen.', [
              ['Anzeige B', true], ['Anzeige C'], ['Anzeige E'], ['Keine Anzeige'],
            ], 'Annonce B : le marché aux puces a lieu le premier dimanche du mois, et on peut y louer une table pour vendre.'),
            choice('q4', 'Frau Okafor sucht einen gebrauchten Kinderwagen. Sie möchte nicht mehr als 80 Euro bezahlen.', [
              ['Anzeige A'], ['Anzeige D'], ['Anzeige F'], ['Keine Anzeige', true],
            ], 'La poussette de l’annonce D coûte 120 euros, plus que les 80 euros de Frau Okafor : aucune annonce ne convient.'),
            choice('q5', 'Emres Tablet ist vom Tisch gefallen. Jetzt ist das Display kaputt, und er hat keine Zeit für einen Termin.', [
              ['Anzeige A'], ['Anzeige C', true], ['Anzeige E'], ['Keine Anzeige'],
            ], 'Annonce C : réparation de téléphones et de tablettes, « auch ohne Termin ».'),
          ],
        },
      ],
    }),
    epreuve('hoeren', {
      parts: [
        {
          teil: 1, title: 'Ansagen und Nachrichten',
          lesson: { description: 'Durchsagen, Nachrichten auf dem Anrufbeantworter und ein Tipp im Radio.' },
          questions: [
            choice('q1', 'Was ist heute im ersten Stock billiger?', [['Schuhe und Stiefel'], ['Regenschirme'], ['Mäntel und Jacken', true]],
              '« Alle Wintermäntel und Jacken im ersten Stock kosten die Hälfte. » Le parapluie est offert à la caisse, il n’est pas en solde.'),
            choice('q2', 'Wie viel kostet die Reparatur?', [['59 Euro', true], ['79 Euro'], ['10 Euro']],
              '« nur neunundfünfzig Euro, nicht neunundsiebzig » ; dix heures, c’est l’heure à partir de laquelle on peut venir chercher le téléphone.'),
            choice('q3', 'Was gibt es in der Bergstraße auch nach dem ersten Juli?', [['Die Bankfiliale'], ['Einen Geldautomaten', true], ['Neue Öffnungszeiten']],
              'L’agence déménage, mais « Den Geldautomaten in der Bergstraße gibt es aber weiter ». Les horaires ne changent pas.'),
            choice('q4', 'Wann kann man die Geldbörse abholen?', [['Am Montagvormittag', true], ['Am Freitagvormittag'], ['Am Donnerstagabend']],
              'Du lundi au jeudi, entre huit heures et midi : le lundi matin convient. Le vendredi et le soir ne conviennent pas.'),
            choice('q5', 'Was bekommen Kinder am Samstag?', [['Einen Kakao'], ['Ein Eis'], ['Ein Buch', true]],
              '« … und jedes Kind bekommt ein Buch geschenkt. » Le café gratuit est pour les adultes.'),
          ],
          placements: ANSAGEN.map(([key], index) => support(key, { questionId: `q${index + 1}`, caption: `Text ${index + 1}` })),
        },
        {
          teil: 2, title: 'Erledigungen für die Woche',
          lesson: { description: 'Uwe und Petra sprechen über die Woche. Was macht Petra wann?' },
          questions: [
            choice('q1', 'Was macht Petra am Montag?', [
              ['Schuhe zum Schuster bringen'], ['Zum Friseur gehen', true], ['Ein Paket zur Post bringen'], ['Das Handy abholen'],
            ], 'Le lundi, le cordonnier est fermé ; Petra : « Am Montag gehe ich zum Friseur, da habe ich schon einen Termin. »'),
            choice('q2', 'Was macht Petra am Dienstag?', [
              ['Schuhe zum Schuster bringen', true], ['Zum Friseur gehen'], ['Getränke für das Fest kaufen'], ['Ihre Mutter besuchen'],
            ], 'Uwe propose lundi, mais le cordonnier est fermé : « Ich bringe sie am Dienstag hin. »'),
            choice('q3', 'Was macht Petra am Mittwoch?', [
              ['Das Handy abholen'], ['Ihre Mutter besuchen'], ['Zum Friseur gehen'], ['Ein Paket zur Post bringen', true],
            ], 'Elle renvoie la lampe abîmée : « Das mache ich am Mittwoch. Da komme ich sowieso an der Post vorbei. »'),
            choice('q4', 'Was macht Petra am Donnerstag?', [
              ['Getränke für das Fest kaufen'], ['Das Handy abholen'], ['Ihre Mutter besuchen', true], ['Schuhe zum Schuster bringen'],
            ], 'Le téléphone est prêt jeudi, mais « Am Donnerstag besuche ich meine Mutter. »'),
            choice('q5', 'Was macht Petra am Freitag?', [
              ['Das Handy abholen', true], ['Getränke für das Fest kaufen'], ['Ein Paket zur Post bringen'], ['Ihre Mutter besuchen'],
            ], '« Ich hole es am Freitag ab » : elle va chercher le téléphone vendredi. Les boissons, ils les achètent samedi ensemble.'),
          ],
          placements: [support(ERLEDIGUNGEN[0])],
        },
        {
          teil: 3, title: 'Kurze Gespräche',
          lesson: { description: 'Gespräche im Geschäft, in der Bank und am Telefon.' },
          questions: [
            choice('q1', 'Was bekommt die Kundin?', [['Die Schuhe in Größe vierzig'], ['Einen Gutschein'], ['Ihr Geld zurück', true]],
              'Le modèle n’existe plus en 40 ; entre le bon d’achat et le remboursement, elle choisit : « Dann nehme ich lieber das Geld. »'),
            choice('q2', 'Wann geht der Mann zum Friseur?', [['Am Freitag'], ['Am Donnerstag', true], ['Am Samstag']],
              'Vendredi est complet et il travaille le samedi : il vient jeudi soir, à six heures et demie.'),
            choice('q3', 'Was soll die Frau machen?', [['Am Schalter warten', true], ['Eine neue Karte bestellen'], ['Morgen wiederkommen']],
              'L’employé va chercher la carte : « Warten Sie bitte einen Moment hier am Schalter. »'),
            choice('q4', 'Wie viel kostet der Schlüssel?', [['10 Euro'], ['16,50 Euro'], ['6,50 Euro', true]],
              '« Sechs Euro fünfzig. » Dix, ce sont les minutes d’attente.'),
            choice('q5', 'Was macht die Frau jetzt?', [
              ['Sie wartet bis nächsten Dienstag.'], ['Sie kauft ihn in einem Geschäft.', true], ['Sie bestellt ein anderes Gerät.'],
            ], 'L’aspirateur n’arrive que mardi : « So lange kann ich nicht warten. Dann kaufe ich ihn lieber im Geschäft. »'),
          ],
          placements: GESPRAECHE.map(([key], index) => support(key, { questionId: `q${index + 1}`, caption: `Gespräch ${index + 1}` })),
        },
        {
          teil: 4, title: 'Ein Interview im Radio',
          lesson: { description: 'Die Sendung „Unsere Nachbarschaft“ stellt Felix Hartung vor.' },
          questions: [
            richtigFalsch('q1', 'Herr Hartung hat früher in einer Bank gearbeitet.', 'richtig',
              '« Vorher habe ich zehn Jahre bei einer Bank gearbeitet. »'),
            richtigFalsch('q2', 'Er interessiert sich erst seit einem Jahr für Technik.', 'falsch',
              'Il a ouvert son magasin il y a un an, mais il réparait déjà de vieilles radios et des ordinateurs quand il était élève.'),
            richtigFalsch('q3', 'Am häufigsten repariert er Laptops.', 'falsch',
              'Ce qu’on lui apporte le plus souvent, ce sont des téléphones à l’écran cassé (« Handys mit einem kaputten Display »).'),
            richtigFalsch('q4', 'Eine Reparatur dauert oft nur eine Stunde.', 'richtig',
              '« Meistens nur eine Stunde. » Pendant ce temps, les clients peuvent faire leurs courses.'),
            richtigFalsch('q5', 'Im Kurs lernen ältere Leute, wie man ein Handy repariert.', 'falsch',
              'Dans le cours, ils apprennent à envoyer des photos ou à acheter un billet avec le téléphone, pas à le réparer.'),
          ],
          placements: [support(INTERVIEW[0])],
        },
      ],
    }),
    epreuve('schreiben', {
      parts: [
        {
          teil: 1, title: 'Eine Nachricht an Simon',
          lesson: { description: 'Votre collègue Simon a cassé l’écran de son téléphone. Il cherche un bon magasin de réparation. Le mois '
            + 'dernier, vous avez fait réparer un appareil dans un magasin de votre quartier et vous avez été très content(e).' },
          mission: {
            written: { prompt: 'Écrivez un message à Simon (registre du). Traitez les trois points : 1) où se trouve le magasin ; '
              + '2) ce que vous y avez fait réparer et pourquoi vous avez été content(e) ; 3) les horaires d’ouverture ou le prix.' },
            criteria: adapte(GRILLES.a2.ecrit, {
              aufgabe: 'Tâche : adresse du magasin, réparation et satisfaction, horaires ou prix ; registre du, salutation et fin' }),
          },
        },
        {
          teil: 2, title: 'Eine E-Mail an einen Online-Shop',
          lesson: { description: 'Il y a dix jours, vous avez commandé une machine à café sur le site d’une boutique en ligne. '
            + 'Le colis est arrivé hier, mais la machine ne fonctionne pas : elle ne chauffe pas l’eau. Vous écrivez au service clients.' },
          mission: {
            written: { prompt: 'Écrivez un courriel d’environ 40 mots au service clients (registre poli : Sie). Traitez les trois '
              + 'points : 1) ce que vous avez commandé et quand ; 2) le problème ; 3) ce que vous souhaitez (un échange ou le '
              + 'remboursement), et demandez comment renvoyer l’appareil.' },
            criteria: adapte(GRILLES.a2.ecrit, {
              aufgabe: 'Tâche : commande, panne décrite, échange ou remboursement et question sur le renvoi ; registre Sie et formules du courriel' }),
          },
        },
      ],
    }),
    epreuve('sprechen', {
      parts: [
        {
          teil: 1, title: 'Fragen zur Person',
          lesson: { description: lignes('Votre interlocuteur s’appelle Ole. Il vous pose quatre questions sur vos achats.', '',
            `VOS CARTES · EINKAUFEN`, KARTEN.join(' · ')) },
          mission: {
            oral: { prompt: 'Répondez aux quatre questions d’Ole, puis interrogez-le à votre tour : une question par carte.' },
          },
          placements: [support(k('sprechen', 1, 'ole')), support(k('sprechen', 1, 'karten'))],
        },
        {
          teil: 2, title: 'Über sich sprechen',
          lesson: { description: lignes('VOTRE CARTE · EINKAUFEN IM ALLTAG', PUNKTE.join(' · ')) },
          mission: {
            oral: { prompt: 'Parlez de vos achats en suivant les quatre mots-clés ; répondez ensuite à la question de l’examinatrice : '
              + 'avez-vous déjà échangé ou renvoyé un article, et quel était le problème ?' },
            criteria: adapte(GRILLES.a2.oral, { aufgabe: 'Tâche : les quatre mots-clés traités avec des détails, réponse à la question finale' }),
          },
          placements: [support(k('sprechen', 2, 'pruefung')), support(k('sprechen', 2, 'karte'))],
        },
        {
          teil: 3, title: 'Ein Geschenk kaufen',
          lesson: { description: paragraphes(
            'Votre collègue Ralf part bientôt à la retraite. Avec Greta, vous cherchez samedi en ville un cadeau commun pour son départ : '
              + 'il vous faut environ une heure et demie.',
            lignes('VOTRE AGENDA · SAMSTAG', ...KALENDER.map(([zeit, termin]) => `${zeit}: ${termin}`))) },
          mission: {
            oral: { prompt: 'Répondez à Greta en consultant votre agenda, trouvez un créneau libre pour vous deux, puis '
              + 'mettez-vous d’accord sur le cadeau et sur la somme à dépenser.' },
            criteria: adapte(GRILLES.a2.oral, { aufgabe: 'Tâche : réactions aux propositions, moment commun trouvé, accord sur le cadeau et le prix' }),
          },
          placements: [support(k('sprechen', 3, 'greta')), support(k('sprechen', 3, 'kalender'))],
        },
      ],
    }),
  ],
  media: [
    image(k('lesen', 1, 'laden'), 'Der Dorfladen', 'Pictogramme d’une petite boutique avec son auvent, sur fond clair.',
      { layout: 'single', icon: 'store' }),
    image(k('lesen', 2, 'wegweiser'), 'Wegweiser · Einkaufszentrum Lindenhof',
      'Panneau d’un centre commercial sur cinq niveaux : coiffeur, banque, objets trouvés et restaurant au 3e ; électronique et '
        + 'jouets au 2e ; mode et chaussures au 1er ; information, pharmacie et cordonnerie au rez-de-chaussée ; supermarché, '
        + 'pressing et parking au sous-sol.', {
        layout: 'table', icon: 'signpost', title: 'Lindenhof · Wegweiser', columns: ['Etage', 'Geschäfte und Service'],
        rows: WEGWEISER.map(([etage, text]) => [etage, text]), rowIcons: WEGWEISER.map(([, , icon]) => icon), size: 24 }),
    ...ANSAGEN.map(([key, title, script]) => son(key, title, script)),
    son(...ERLEDIGUNGEN),
    ...GESPRAECHE.map(([key, title, script]) => son(key, title, script)),
    son(...INTERVIEW),
    son(k('sprechen', 1, 'ole'), 'Fragen zur Person · les questions d’Ole', [
      ['sprecherin', 'Teil eins. Ihr Gesprächspartner heißt Ole. Er möchte etwas über Ihre Einkäufe wissen. Bitte antworten Sie.',
        'Prüferin'], pause(1),
      ['mann3', 'Wo kaufst du am liebsten Kleidung?', 'Ole'], pause(3),
      ['mann3', 'Was hast du zuletzt im Internet bestellt?', 'Ole'], pause(3),
      ['mann3', 'Welche Geschäfte gibt es in deiner Straße?', 'Ole'], pause(3),
      ['mann3', 'Bringst du kaputte Sachen zur Reparatur, oder kaufst du lieber neue?', 'Ole'], pause(3),
      ['sprecherin', 'Vielen Dank. Jetzt fragen Sie Ole. Auf Ihren Karten stehen: Lieblingsgeschäft, Flohmarkt, Geschenke und Wochenmarkt.',
        'Prüferin'],
    ]),
    image(k('sprechen', 1, 'karten'), 'Karten · Einkaufen',
      'Quatre cartes « Einkaufen » : magasin préféré, marché aux puces, cadeaux, marché hebdomadaire.', {
        layout: 'cards', size: 30, cards: [
          { icon: 'store', title: 'Einkaufen', lines: [{ text: KARTEN[0] }] },
          { icon: 'tag', title: 'Einkaufen', lines: [{ text: KARTEN[1] }] },
          { icon: 'gift', title: 'Einkaufen', lines: [{ text: KARTEN[2] }] },
          { icon: 'shopping-basket', title: 'Einkaufen', lines: [{ text: KARTEN[3] }] },
        ] }),
    son(k('sprechen', 2, 'pruefung'), 'Über sich sprechen · consigne de l’examinatrice', [
      ['sprecherin', 'Teil zwei. Auf Ihrer Karte steht das Thema: Einkaufen im Alltag. Erzählen Sie bitte, wie Sie einkaufen.', 'Prüferin'],
      pause(1),
      ['sprecherin', 'Die vier Punkte sind: Wo kaufen Sie ein? Wie oft? Lieber im Geschäft oder im Internet? Und ein besonderer Einkauf.',
        'Prüferin'],
      pause(1.5),
      ['sprecherin', 'Zum Schluss noch eine Frage: Haben Sie schon einmal etwas umgetauscht oder zurückgeschickt? Was war das Problem?',
        'Prüferin'],
    ]),
    image(k('sprechen', 2, 'karte'), 'Karte · Einkaufen im Alltag',
      'Carte « Einkaufen im Alltag » avec quatre mots-clés : où vous faites vos achats, à quelle fréquence, en magasin ou sur '
        + 'internet, un achat particulier.', {
        layout: 'document', icon: 'shopping-bag', title: 'Einkaufen im Alltag', lines: PUNKTE.map((text) => ({ text })), size: 34, center: true }),
    son(k('sprechen', 3, 'greta'), 'Ein Geschenk kaufen · les propositions de Greta', [
      ['sprecherin', 'Teil drei. Ihr Kollege Ralf geht bald in Rente. Sie und Greta möchten am Samstag zusammen ein Geschenk für ihn '
        + 'kaufen. Finden Sie einen Termin.', 'Prüferin'],
      pause(1),
      ['frau', 'Hallo! Wann gehen wir am Samstag in die Stadt? Am Vormittag kann ich leider nicht, da arbeite ich bis zwölf.', 'Greta'],
      pause(3),
      ['frau', 'Um zwölf hätte ich Zeit. Geht das bei dir? Um vier muss ich dann aber zu Hause sein.', 'Greta'],
      pause(3),
      ['frau', 'Und was schenken wir Ralf? Er liest gern und fährt viel Fahrrad. Wie viel Geld wollen wir ausgeben?', 'Greta'],
    ]),
    image(k('sprechen', 3, 'kalender'), 'Ihr Kalender · Samstag',
      'Agenda du samedi en six lignes : ménage jusqu’à 10 h 30, puis une plage libre jusqu’à midi ; déjeuner chez tante Rosi '
        + 'jusqu’à 13 h 30, puis une plage libre jusqu’à 15 h ; vélo à récupérer à l’atelier jusqu’à 16 h 30 ; concert au parc dès 18 h.', {
        layout: 'table', icon: 'calendar-days', title: 'Samstag', subtitle: 'Mein Kalender', columns: ['Zeit', 'Termin'],
        rows: KALENDER, size: 28 }),
  ],
};

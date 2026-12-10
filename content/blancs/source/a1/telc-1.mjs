// Examen blanc A1 · sujet 1 « Einkaufen und Essen » (lot R13, EVO-018 et EVO-020). Format de type Start Deutsch 1 /
// telc Deutsch A1 (content/blancs/formats.mjs) : Hören d'abord, puis Lesen et Schreiben dans un bloc de 45 minutes, puis
// Sprechen en groupe simulé (partenaires enregistrés). Structure imposée : _level.mjs (structures['telc-a1']) ; situations
// tirées de sujets[0].themes, sans thème ni texte des sujets de passage ni des modèles P2 (dejaPris). Textes, écoutes et
// tâches originaux, rédigés pour cet examen blanc : aucun sujet officiel, Modellsatz ni manuel lu ou repris.
import { GRILLES, adapte, choice, cles, epreuve, image, lignes, paragraphes, pause, richtigFalsch, son, support } from '../../lib.mjs';

const k = cles('a1', 1);

// --- Hören : scripts (transcriptions jamais servies) ---------------------------------------------------------------------

const GESPRAECHE = [
  ['supermarkt', 'Gespräch 1 · Im Supermarkt', [
    ['frau', 'Entschuldigung, wo finde ich hier Reis?', 'Kundin'], pause(0.5),
    ['mann', 'Reis ist hinten links, neben den Nudeln.', 'Verkäufer'], pause(0.5),
    ['frau', 'Hinten links, gut. Und wo ist der Kaffee?', 'Kundin'], pause(0.5),
    ['mann', 'Der Kaffee steht vorne, gleich neben dem Brot.', 'Verkäufer'],
  ]],
  ['cafe', 'Gespräch 2 · Im Café', [
    ['frau3', 'Guten Tag! Was möchten Sie trinken?', 'Kellnerin'], pause(0.5),
    ['mann2', 'Einen Orangensaft, bitte. Ach nein, heute ist es so kalt. Lieber einen Tee mit Zitrone.', 'Gast'], pause(0.5),
    ['frau3', 'Gern. Möchten Sie auch ein Stück Kuchen? Der Schokoladenkuchen ist heute ganz frisch.', 'Kellnerin'], pause(0.5),
    ['mann2', 'Nein, danke. Nur den Tee, bitte.', 'Gast'],
  ]],
  ['rechnung', 'Gespräch 3 · Im Restaurant', [
    ['mann3', 'Entschuldigung, wir möchten bitte zahlen.', 'Gast'], pause(0.5),
    ['frau2', 'Gern. Zwei Pizzen und zwei Wasser, das macht zweiundzwanzig Euro achtzig.', 'Kellnerin'], pause(0.5),
    ['mann3', 'Hier sind fünfundzwanzig Euro. Stimmt so.', 'Gast'], pause(0.5),
    ['frau2', 'Vielen Dank! Einen schönen Abend noch.', 'Kellnerin'],
  ]],
  ['reservierung', 'Gespräch 4 · Am Telefon', [
    ['frau', 'Gasthaus zur Mühle, guten Tag.', 'Gasthaus'], pause(0.5),
    ['mann', 'Guten Tag. Ich möchte für Freitag um acht einen Tisch für vier Personen reservieren.', 'Anrufer'], pause(0.5),
    ['frau', 'Freitag um acht ist leider alles voll. Um halb sieben geht es.', 'Gasthaus'], pause(0.5),
    ['mann', 'Das ist zu früh. Und Samstag um acht?', 'Anrufer'], pause(0.5),
    ['frau', 'Samstag um acht ist noch ein Tisch frei.', 'Gasthaus'], pause(0.5),
    ['mann', 'Gut, den nehme ich.', 'Anrufer'],
  ]],
  ['pullover', 'Gespräch 5 · Im Kaufhaus', [
    ['frau2', 'Guten Tag. Ich möchte diesen Pullover umtauschen. Er ist zu groß.', 'Kundin'], pause(0.5),
    ['mann2', 'Kein Problem. Welche Größe brauchen Sie?', 'Verkäufer'], pause(0.5),
    // Quatrième élément (say, synthèse seulement) : la lettre M seule était entendue « N » ; « Emm » se prononce comme la lettre.
    ['frau2', 'Das ist Größe L. Ich brauche M.', 'Kundin', 'Das ist Größe L. Ich brauche Emm!'], pause(0.5),
    ['mann2', 'In M haben wir den Pullover leider nicht mehr in Rot, nur noch in Blau.', 'Verkäufer',
      'In Emm haben wir den Pullover leider nicht mehr in Rot, nur noch in Blau.'], pause(0.5),
    ['frau2', 'Blau ist auch schön. Dann nehme ich den blauen.', 'Kundin'],
  ]],
  ['suppe', 'Gespräch 6 · In der Küche', [
    ['mann3', 'Was brauchen wir noch für die Suppe heute Abend?', 'Mann'], pause(0.5),
    ['frau3', 'Kartoffeln haben wir. Aber wir brauchen noch Zwiebeln und Sahne.', 'Frau'], pause(0.5),
    ['mann3', 'Zwiebeln habe ich gestern gekauft. Sie sind im Keller.', 'Mann'], pause(0.5),
    ['frau3', 'Ach ja, stimmt. Dann kauf bitte nur die Sahne.', 'Frau'],
  ]],
];

const DURCHSAGEN = [
  ['fisch', 'Durchsage 1 · Im Supermarkt', [
    ['sprecherin', 'Liebe Kundinnen und Kunden! Unsere Fischtheke ist heute leider geschlossen. Frischen Fisch finden Sie heute '
      + 'im Kühlregal, gleich neben den Getränken. Vielen Dank!', 'Durchsage'],
  ]],
  ['markthalle', 'Durchsage 2 · In der Markthalle', [
    ['sprecher', 'Liebe Gäste der Markthalle! Heute können Sie an Stand zwölf Käse aus den Bergen probieren. Das Probieren ist '
      + 'kostenlos. Stand zwölf finden Sie direkt am Eingang.', 'Durchsage'],
  ]],
  ['fest', 'Durchsage 3 · Ein Tipp im Radio', [
    ['sprecherin', 'Und jetzt ein Tipp für Samstag: Im Stadtpark gibt es das Fest „Essen aus aller Welt“, mit Spezialitäten '
      + 'aus zwanzig Ländern. Das Fest beginnt um zwölf Uhr. Der Eintritt ist frei.', 'Radio'],
  ]],
  ['kantine', 'Durchsage 4 · In der Firma', [
    ['sprecher', 'Liebe Kolleginnen und Kollegen! Die Kantine ist heute nur bis vierzehn Uhr geöffnet. Heute gibt es Nudeln '
      + 'mit Gemüse oder Hähnchen mit Reis. Guten Appetit!', 'Durchsage'],
  ]],
];

const ANRUFE = [
  ['schuhe', 'Nachricht 1 · Das Schuhgeschäft ruft an', [
    ['mann', 'Guten Tag, Frau Petersen, hier ist das Schuhhaus Brandt. Ihre Schuhe in Größe neununddreißig sind jetzt da. '
      + 'Morgen, am Dienstag, haben wir geschlossen. Sie können die Schuhe ab Mittwoch abholen.', 'Herr Brandt'],
  ]],
  ['einkauf', 'Nachricht 2 · Rieke ruft Timo an', [
    ['frau2', 'Hallo Timo, hier ist Rieke. Ich bin noch im Büro. Kannst du bitte für heute Abend einkaufen? Wir brauchen '
      + 'Nudeln und Käse. Ach ja, und eine Flasche Wein für meine Eltern. Sie kommen um sieben. Danke!', 'Rieke'],
  ]],
  ['gasthaus', 'Nachricht 3 · Das Gasthaus ruft an', [
    ['frau3', 'Guten Tag, Herr Albers, hier ist das Gasthaus zur Post. Sie haben für heute Abend einen Tisch reserviert. '
      + 'Leider ist unser Koch krank, und wir haben heute geschlossen. Morgen Abend haben wir noch einen Tisch für Sie. '
      + 'Bitte rufen Sie uns zurück.', 'Gasthaus zur Post'],
  ]],
  ['nachtisch', 'Nachricht 4 · Anja ruft Kerem an', [
    ['frau', 'Hallo Kerem, hier ist Anja. Wir kochen doch morgen zusammen für das Team. Ich mache den Salat und die Suppe. '
      + 'Kannst du bitte den Nachtisch machen? Vielleicht einen Obstsalat? Bis morgen!', 'Anja'],
  ]],
  ['lieferung', 'Nachricht 5 · Der Lieferservice ruft an', [
    ['mann3', 'Guten Tag, hier ist der Lieferservice vom Supermarkt Kornfeld. Ihre Bestellung kommt heute leider nicht um '
      + 'sechzehn Uhr. Wir sind erst um achtzehn Uhr bei Ihnen. Bitte rufen Sie uns an, wenn das nicht geht.', 'Lieferservice'],
  ]],
];

/** Liste des documents d'une partie d'écoute (« GESPRÄCH 1 · Im Supermarkt »…). */
const titres = (list, label) => lignes(...list.map(([, title]) => title.replace(new RegExp(`^${label} (\\d) · `, 'u'), `${label.toUpperCase()} $1 · `)));
/** Un son par question ; légende « Gespräch 1 »… ; clés k('hoeren', teil, suffixe). */
const hoerSupports = (teil, list, label) => list.map(([suffix], index) => support(k('hoeren', teil, suffix),
  { questionId: `q${index + 1}`, caption: `${label} ${index + 1}` }));
const hoerMedia = (teil, list) => list.map(([suffix, title, script]) => son(k('hoeren', teil, suffix), title, script));

// --- Lesen ---------------------------------------------------------------------------------------------------------------

const MAIL = ['Hallo Ben,', 'am Samstag koche ich für meine Freunde. Kommst du auch? Es gibt eine Gemüsesuppe und danach Fisch '
  + 'mit Kartoffeln. Meine Schwester backt einen Apfelkuchen. Wir essen um sieben Uhr, aber du kannst gern schon um sechs kommen. '
  + 'Bringst du bitte Brot mit? Getränke habe ich genug.', 'Bis Samstag!', 'Katja'];
const ZETTEL = ['Lieber Jan,', 'ich arbeite heute bis 19 Uhr. Kannst du bitte einkaufen gehen? Wir brauchen Milch, sechs Eier, Reis '
  + 'und Käse. Das Geld liegt in der Küche auf dem Tisch. Achtung: Der kleine Laden an der Ecke hat heute geschlossen. Der '
  + 'Supermarkt am Bahnhof ist bis 22 Uhr offen.', 'Danke!', 'Mama'];

/** Panneaux de la partie 3 : suffixe de la clé, titre, lignes, pictogramme, texte alternatif. */
const SCHILDER = [
  { key: 'sale', title: 'Modehaus Berger', icon: 'percent',
    lines: ['SALE: Alle T-Shirts und Hosen 30 % billiger!', 'Nur bis Samstag.'],
    alt: 'Affiche dans la vitrine d’un magasin de vêtements : tous les t-shirts et pantalons 30 % moins chers, jusqu’à samedi seulement.' },
  { key: 'restaurant', title: 'Restaurant Zur Linde', icon: 'utensils',
    lines: ['Bitte warten Sie hier.', 'Wir bringen Sie an Ihren Tisch.', 'Mittagessen: 11.30–14.30 Uhr'],
    alt: 'Panneau à l’entrée d’un restaurant : attendre ici, le personnel conduit les clients à leur table ; déjeuner de 11 h 30 à 14 h 30.' },
  { key: 'kasse', title: 'Kasse 3', icon: 'credit-card',
    lines: ['Hier nur mit Karte bezahlen.', 'Kein Bargeld, bitte!'],
    alt: 'Panneau au-dessus de la caisse 3 d’un supermarché : paiement par carte seulement, pas d’espèces.' },
  { key: 'baeckerei', title: 'Bäckerei Hafer', icon: 'croissant',
    lines: ['Brot von gestern: halber Preis!', 'Jeden Tag ab 16 Uhr.'],
    alt: 'Affichette dans une boulangerie : le pain de la veille à moitié prix, tous les jours à partir de 16 h.' },
  { key: 'kochkurs', title: 'Kochkurs: Kochen für Gäste', icon: 'chef-hat',
    lines: ['Donnerstag, 18–21 Uhr', 'Preis: 25 Euro, mit Essen und Getränken', 'Anmeldung an der Kasse'],
    alt: 'Affiche d’un cours de cuisine « cuisiner pour des invités » : jeudi de 18 h à 21 h, 25 euros repas et boissons compris, inscription à la caisse.' },
];
const schildText = (schild, index) => lignes(`SCHILD ${index + 1}`, schild.title, ...schild.lines);

// --- Schreiben -----------------------------------------------------------------------------------------------------------

const SOFIA = 'Sofia Martins kommt aus Portugal und wohnt seit drei Jahren in Deutschland. Sie kocht sehr gern für ihre Freunde. '
  + 'Jetzt möchte sie bei der Kochschule Pfeffer einen Kurs machen: „Pasta selbst machen“. Der Kurs ist am Freitag, dem 16. Mai, '
  + 'von 18 bis 21 Uhr. Ihr Mann Rui kommt auch mit. Sofia und Rui essen kein Fleisch. Sie bezahlen den Kurs mit Karte. Sofias '
  + 'Handynummer ist 0176 28491357.';

// --- Sprechen ------------------------------------------------------------------------------------------------------------

const KARTEN_THEMA = ['Kochen', 'Restaurant', 'Kaffee', 'Abendessen'];

export default {
  sujet: 1,
  format: 'telc-a1',
  title: 'Einkaufen und Essen',
  description: 'Sujet 1 : faire les courses, aller au café et au restaurant, cuisiner pour des invités, échanger un vêtement.',
  sections: [
    epreuve('hoeren', { parts: [
      {
        teil: 1, title: 'Kurze Gespräche',
        lesson: { description: titres(GESPRAECHE, 'Gespräch') },
        questions: [
          choice('q1', 'Wo findet die Frau den Reis?', [['Neben den Nudeln', true], ['Neben dem Brot'], ['Vorne an der Kasse']],
            'Le vendeur : « Reis ist hinten links, neben den Nudeln. » C’est le café qui se trouve à côté du pain.'),
          choice('q2', 'Was bestellt der Mann?', [['Einen Orangensaft'], ['Einen Tee mit Zitrone', true], ['Ein Stück Kuchen']],
            'Il commence par un jus d’orange, puis change d’avis : « Lieber einen Tee mit Zitrone. » Il refuse le gâteau : « Nur den Tee, bitte. »'),
          choice('q3', 'Was kostet alles zusammen?', [['22,80 Euro', true], ['25,00 Euro'], ['28,20 Euro']],
            'Pizzas et eaux : « Das macht zweiundzwanzig Euro achtzig. » L’homme donne 25 euros et laisse le reste en pourboire (« Stimmt so »). '
              + 'Attention à l’inversion 22,80 / 28,20.'),
          choice('q4', 'Wann isst der Mann im Gasthaus?', [['Am Freitag um acht'], ['Am Freitag um halb sieben'], ['Am Samstag um acht', true]],
            'Vendredi à 20 h, c’est complet, et 18 h 30 est trop tôt pour lui. Il prend la table de « Samstag um acht ».'),
          choice('q5', 'Was bekommt die Frau?', [['Einen roten Pullover in M'], ['Einen blauen Pullover in M', true], ['Einen blauen Pullover in L']],
            'Elle échange la taille L contre la taille M ; en M, il n’y a plus de rouge : « Dann nehme ich den blauen. »'),
          choice('q6', 'Was kauft der Mann?', [['Kartoffeln'], ['Zwiebeln'], ['Sahne', true]],
            'Il y a déjà des pommes de terre, et les oignons sont à la cave. La femme conclut : « Dann kauf bitte nur die Sahne. »'),
        ],
        placements: hoerSupports(1, GESPRAECHE, 'Gespräch'),
      },
      {
        teil: 2, title: 'Durchsagen',
        lesson: { description: titres(DURCHSAGEN, 'Durchsage') },
        questions: [
          richtigFalsch('q1', 'Heute kann man im Supermarkt keinen Fisch kaufen.', 'falsch',
            'Le comptoir poisson est fermé, mais le poisson frais est au rayon frais : « im Kühlregal, gleich neben den Getränken ».'),
          richtigFalsch('q2', 'Das Probieren an Stand 12 kostet nichts.', 'richtig',
            '« Das Probieren ist kostenlos » : goûter le fromage au stand 12 est gratuit.'),
          richtigFalsch('q3', 'Das Fest im Stadtpark beginnt am Samstagabend.', 'falsch',
            'La fête commence samedi « um zwölf Uhr », donc à midi, pas le soir.'),
          richtigFalsch('q4', 'In der Kantine gibt es heute auch ein Essen ohne Fleisch.', 'richtig',
            'Au menu : « Nudeln mit Gemüse » (des pâtes aux légumes, sans viande) ou du poulet avec du riz.'),
        ],
        placements: hoerSupports(2, DURCHSAGEN, 'Durchsage'),
      },
      {
        teil: 3, title: 'Nachrichten auf dem Anrufbeantworter',
        lesson: { description: titres(ANRUFE, 'Nachricht') },
        questions: [
          choice('q1', 'Wann kann Frau Petersen ihre Schuhe abholen?', [['Ab Dienstag'], ['Ab Mittwoch', true], ['Ab Donnerstag']],
            'Le magasin est fermé demain, mardi : « Sie können die Schuhe ab Mittwoch abholen. »'),
          choice('q2', 'Was soll Timo kaufen?', [['Nudeln, Käse und Wein', true], ['Nudeln, Käse und Saft'], ['Brot, Käse und Wein']],
            'Rieke demande « Nudeln und Käse » et, pour ses parents, « eine Flasche Wein ». Elle ne parle ni de jus ni de pain.'),
          choice('q3', 'Was ist das Problem?', [['Das Gasthaus hat heute zu.', true], ['Das Gasthaus ist heute voll.'], ['Der Tisch ist heute zu klein.']],
            'Le cuisinier est malade : « wir haben heute geschlossen ». Le restaurant n’est pas complet : il propose même une table pour demain soir.'),
          choice('q4', 'Was soll Kerem machen?', [['Den Salat'], ['Die Suppe'], ['Den Nachtisch', true]],
            'Anja prépare la salade et la soupe ; Kerem doit faire le dessert (« den Nachtisch »), par exemple une salade de fruits.'),
          choice('q5', 'Wann kommt die Bestellung?', [['Um 16 Uhr'], ['Um 18 Uhr', true], ['Um 19 Uhr']],
            'La livraison n’arrive pas à 16 h comme prévu : « Wir sind erst um achtzehn Uhr bei Ihnen. »'),
        ],
        placements: hoerSupports(3, ANRUFE, 'Nachricht'),
      },
    ] }),
    epreuve('lesen', { parts: [
      {
        teil: 1, title: 'Eine Einladung und ein Zettel',
        lesson: { description: paragraphes(lignes('TEXT 1 · E-MAIL', ...MAIL), lignes('TEXT 2 · ZETTEL AM KÜHLSCHRANK', ...ZETTEL)) },
        questions: [
          richtigFalsch('q1', 'Text 1 · Bei Katja gibt es am Samstag Fleisch.', 'falsch',
            'Katja écrit : « Es gibt eine Gemüsesuppe und danach Fisch mit Kartoffeln. » Il y a du poisson (Fisch), pas de viande (Fleisch).'),
          richtigFalsch('q2', 'Text 1 · Ben kann schon vor dem Essen kommen.', 'richtig',
            'Le repas est à 19 h, mais Katja écrit : « du kannst gern schon um sechs kommen ». Ben peut arriver une heure avant.'),
          richtigFalsch('q3', 'Text 1 · Ben soll Getränke mitbringen.', 'falsch',
            'Katja demande du pain (« Bringst du bitte Brot mit? ») ; des boissons, elle en a assez : « Getränke habe ich genug. »'),
          richtigFalsch('q4', 'Text 2 · Das Geld für den Einkauf liegt in der Küche.', 'richtig',
            '« Das Geld liegt in der Küche auf dem Tisch. » Jan trouve l’argent des courses sur la table de la cuisine.'),
          richtigFalsch('q5', 'Text 2 · Jan kann heute im Laden an der Ecke einkaufen.', 'falsch',
            'Le petit magasin du coin est fermé aujourd’hui (« hat heute geschlossen ») ; Jan doit aller au supermarché de la gare, ouvert jusqu’à 22 h.'),
        ],
      },
      {
        teil: 2, title: 'Einkaufen und essen gehen',
        lesson: { description: lignes('Sie möchten in der Stadt einkaufen oder essen gehen.', 'Sie suchen Geschäfte, Restaurants und Angebote.') },
        questions: [
          choice('q1', 'Sie möchten am Sonntag mit Ihrer Familie zu Mittag essen.', [
            ['Gasthaus Krone · Mittagessen Montag bis Freitag 11.30–14 Uhr'],
            ['Restaurant Seeblick · Sonntag ab 12 Uhr · bitte Tisch reservieren', true],
            ['Pizzeria Sole · Sonntag ab 17 Uhr · Pizza auch zum Mitnehmen'],
          ], 'Le restaurant Seeblick ouvre le dimanche à midi. Le Gasthaus Krone sert le déjeuner du lundi au vendredi seulement ; '
            + 'la pizzeria n’ouvre le dimanche qu’à 17 h.'),
          choice('q2', 'Ihre neue Hose ist zu klein. Sie haben noch den Kassenbon. Sie möchten eine andere Größe.', [
            ['Mode Lindner · Umtausch mit Kassenbon bis 14 Tage nach dem Kauf', true],
            ['Schneiderei Arslan · Wir machen Ihre Hose kürzer oder länger'],
            ['Kleidermarkt · Wir kaufen Ihre alte Kleidung · Mo–Fr 10–18 Uhr'],
          ], 'Chez Mode Lindner, on échange un vêtement avec le ticket de caisse pendant 14 jours. La couturière raccourcit ou rallonge, '
            + 'elle ne change pas la taille ; le Kleidermarkt achète des vêtements d’occasion.'),
          choice('q3', 'Es ist Donnerstag, 21 Uhr. Sie möchten noch Lebensmittel kaufen.', [
            ['Biomarkt Sonnenblume · Obst, Gemüse, Brot · Mo–Sa 8–20 Uhr'],
            ['Waschsalon Blitz · Waschen und Trocknen · Mo–Sa 7–22 Uhr'],
            ['Frischemarkt · Lebensmittel und Getränke · Mo–Sa 7–22 Uhr', true],
          ], 'À 21 h, le Frischemarkt est encore ouvert (jusqu’à 22 h) et vend de l’alimentation. Le Biomarkt ferme à 20 h ; '
            + 'la laverie est ouverte, mais ne vend pas d’aliments.'),
          choice('q4', 'Sie brauchen Kaffee für zu Hause. Sie möchten wenig bezahlen.', [
            ['Café Mohn · Kaffee und Kuchen im Garten · jeden Tag 9–18 Uhr'],
            ['Supermarkt Kornfeld · Gutschein: 1 kg Kaffee 3 Euro billiger', true],
            ['Teeladen Blatt · Diese Woche: alle Teesorten 20 % billiger'],
          ], 'Avec le bon du supermarché Kornfeld, un kilo de café coûte 3 euros de moins. Au café, on boit son café sur place ; '
            + 'au Teeladen, la réduction porte sur le thé.'),
          choice('q5', 'Sie lernen Deutsch in der Sprachschule. Sie haben am Mittag 30 Minuten Pause und wenig Geld.', [
            ['Kantine der Sprachschule · Mittagessen 4,50 Euro · Mo–Fr 12–14 Uhr', true],
            ['Restaurant Goldener Hirsch · Abendessen ab 18 Uhr · Menü 29 Euro'],
            ['Imbiss am Bahnhof · Currywurst und Pommes · täglich ab 17 Uhr'],
          ], 'La cantine de l’école sert un déjeuner à 4,50 euros entre 12 h et 14 h, sur place. Le restaurant n’ouvre que le soir '
            + 'et coûte cher ; le snack de la gare n’ouvre qu’à 17 h.'),
        ],
      },
      {
        teil: 3, title: 'Schilder in Geschäften und Restaurants',
        lesson: { description: paragraphes(...SCHILDER.map(schildText)) },
        questions: [
          richtigFalsch('q1', 'Schild 1 · Im Moment kosten die Hosen hier weniger.', 'richtig',
            '« Alle T-Shirts und Hosen 30 % billiger! Nur bis Samstag. » En ce moment, et jusqu’à samedi, les pantalons coûtent moins cher.'),
          richtigFalsch('q2', 'Schild 2 · Im Restaurant suchen Sie selbst einen Tisch.', 'falsch',
            'À l’entrée, on attend : « Bitte warten Sie hier. Wir bringen Sie an Ihren Tisch. » Le personnel conduit les clients à leur table.'),
          richtigFalsch('q3', 'Schild 3 · An Kasse 3 können Sie bar bezahlen.', 'falsch',
            '« Hier nur mit Karte bezahlen. Kein Bargeld, bitte! » À la caisse 3, on paie seulement par carte, pas en espèces (bar).'),
          richtigFalsch('q4', 'Schild 4 · Um 17 Uhr kostet das Brot von gestern nur die Hälfte.', 'richtig',
            'L’offre vaut « jeden Tag ab 16 Uhr » : à 17 h, le pain de la veille est à moitié prix (« halber Preis »).'),
          richtigFalsch('q5', 'Schild 5 · Der Kochkurs ist am Donnerstagvormittag.', 'falsch',
            'Le cours a lieu jeudi « 18–21 Uhr », donc le soir, pas le matin (Vormittag).'),
        ],
        placements: SCHILDER.map((schild, index) => support(k('lesen', 3, schild.key), { questionId: `q${index + 1}`, caption: `Schild ${index + 1}` })),
      },
      {
        skill: 'schreiben', teil: 1, title: 'Anmeldung für einen Kochkurs',
        lesson: { description: paragraphes(
          'Votre amie Sofia Martins veut suivre un cours de cuisine. Vous remplissez pour elle sa fiche d’inscription.',
          lignes('TEXT', SOFIA),
          lignes('FORMULAR · KOCHSCHULE PFEFFER · ANMELDUNG', 'Name: Martins · Vorname: Sofia', 'Kurs: Pasta selbst machen',
            '(1) Datum: …', '(2) Personen: …', '(3) Essen: mit Fleisch / ohne Fleisch', '(4) Bezahlung: bar / mit Karte',
            '(5) Handynummer: …')) },
        mission: {
          criteria: adapte(GRILLES.a1.ecrit, {
            aufgabe: 'Tâche : les cinq informations sont justes, chacune dans son champ (date, deux personnes, sans viande, carte, numéro)',
            wortschatz: 'Mots : informations recopiées sans faute (Mai, ohne Fleisch, mit Karte)',
            strukturen: 'Forme : date et numéro de téléphone exacts, une réponse par ligne avec le numéro du champ' }),
        },
        placements: [support(k('schreiben', 1, 'formular'))],
      },
      {
        skill: 'schreiben', teil: 2, title: 'Eine Nachricht an Bettina',
        lesson: { description: lignes('Vous avez un nouveau travail. Vous voulez fêter cela au restaurant avec votre amie Bettina.',
          'Vous lui écrivez un message.') },
        mission: {
          written: { prompt: 'Traitez les trois points : 1) pourquoi vous l’invitez ; 2) quel jour et à quelle heure ; 3) une question : '
            + 'quel restaurant préfère-t-elle ? Bettina est une amie : écrivez-lui avec du.' },
          criteria: adapte(GRILLES.a1.ecrit, {
            aufgabe: 'Tâche : la raison de l’invitation, le jour et l’heure, la question sur le restaurant ; salutation et formule finale avec du' }),
        },
      },
    ] }),
    epreuve('sprechen', { parts: [
      {
        teil: 1, title: 'Sich vorstellen',
        lesson: { description: lignes('Vous passez l’oral en groupe : trois autres participants sont enregistrés.', '',
          'STICHWÖRTER', 'Name · Alter · Land · Wohnort · Sprachen · Beruf · Hobby') },
        placements: [support(k('sprechen', 1, 'gruppe'))],
      },
      {
        teil: 2, title: 'Fragen zum Thema Essen und Trinken',
        lesson: { description: lignes('THEMA · ESSEN UND TRINKEN', ...KARTEN_THEMA.map((wort, index) => `Karte ${index + 1} · ${wort}`),
          'Votre partenaire s’appelle Pavel. Il vous pose d’abord une question.') },
        mission: {
          criteria: adapte(GRILLES.a1.oral, { aufgabe: 'Tâche : une réponse complète à Pavel et quatre questions justes avec les cartes' }),
        },
        placements: [support(k('sprechen', 2, 'pavel')), support(k('sprechen', 2, 'karten'))],
      },
      {
        teil: 3, title: 'Bitten beim Einkaufen',
        lesson: { description: lignes('VOS CARTES',
          'Karte 1 : un chariot · Karte 2 : de la monnaie · Karte 3 : une liste de courses · Karte 4 : un sac',
          'Vous faites les courses au supermarché avec Ingrid, une participante du groupe.') },
        mission: {
          criteria: adapte(GRILLES.a1.oral, { aufgabe: 'Tâche : une réaction adaptée à la demande d’Ingrid et quatre demandes polies avec les cartes' }),
        },
        placements: [support(k('sprechen', 3, 'ingrid')), support(k('sprechen', 3, 'karten'))],
      },
    ] }),
  ],
  media: [
    ...hoerMedia(1, GESPRAECHE), ...hoerMedia(2, DURCHSAGEN), ...hoerMedia(3, ANRUFE),
    ...SCHILDER.map((schild) => image(k('lesen', 3, schild.key), `Schild · ${schild.title}`, schild.alt,
      { layout: 'document', variant: 'sign', icon: schild.icon, title: schild.title, lines: schild.lines.map((text) => ({ text })), size: 34 })),
    image(k('schreiben', 1, 'formular'), 'Formular · Kochschule Pfeffer, Anmeldung',
      'Formulaire d’inscription de l’école de cuisine : nom Martins, prénom Sofia, cours « Pasta selbst machen » ; cinq cases '
        + 'vides numérotées : date, nombre de personnes, repas avec ou sans viande, paiement en espèces ou par carte, numéro de portable.', {
        layout: 'form', icon: 'chef-hat', title: 'Anmeldung', subtitle: 'Kochschule Pfeffer · Kochkurse',
        fields: [
          { label: 'Name', value: 'Martins' }, { label: 'Vorname', value: 'Sofia' },
          { label: 'Kurs', value: 'Pasta selbst machen', wide: true },
          { label: 'Datum', note: '1', value: null }, { label: 'Personen', note: '2', value: null },
          { label: 'Essen: mit Fleisch / ohne Fleisch', note: '3', value: null }, { label: 'Bezahlung: bar / mit Karte', note: '4', value: null },
          { label: 'Handynummer', note: '5', value: null, wide: true },
        ], size: 25 }),
    son(k('sprechen', 1, 'gruppe'), 'Sich vorstellen · consigne de l’examinatrice', [
      ['sprecherin', 'Guten Tag und herzlich willkommen! Wir sind heute vier Personen in der Gruppe.', 'Prüferin'], pause(1),
      ['sprecherin', 'Zuerst stellen sich bitte alle kurz vor. Auf dem Bildschirm sehen Sie sieben Stichwörter: Name, Alter, Land, Wohnort, '
        + 'Sprachen, Beruf und Hobby.', 'Prüferin'], pause(1),
      ['frau3', 'Gut, dann fange ich an. Ich heiße Ingrid, ich komme aus Schweden und wohne jetzt hier in der Stadt.', 'Ingrid'], pause(1),
      ['sprecherin', 'Danke, Ingrid. Und jetzt Sie, bitte. Erzählen Sie etwas über sich.', 'Prüferin'],
    ]),
    son(k('sprechen', 2, 'pavel'), 'Fragen zum Thema Essen und Trinken · la question de Pavel', [
      ['sprecherin', 'Teil zwei. Das Thema ist: Essen und Trinken. Pavel hat eine Karte und fragt Sie zuerst.', 'Prüferin'], pause(1),
      ['mann2', 'Meine Karte ist: Obst. Welches Obst isst du am liebsten?', 'Pavel'], pause(2),
      ['sprecherin', 'Danke. Jetzt sind Sie dran: Fragen Sie Pavel etwas zu Ihren vier Karten, also Kochen, Restaurant, Kaffee '
        + 'und Abendessen. Antworten Sie dann auf seine Frage.', 'Prüferin'],
    ]),
    image(k('sprechen', 2, 'karten'), 'Karten · Thema Essen und Trinken',
      'Quatre cartes du thème « Essen und Trinken » : Kochen (cuisiner), Restaurant, Kaffee (café), Abendessen (dîner).', {
        layout: 'cards', size: 34, cards: [
          { icon: 'cooking-pot', title: 'Thema: Essen und Trinken', lines: [{ text: KARTEN_THEMA[0] }] },
          { icon: 'utensils', title: 'Thema: Essen und Trinken', lines: [{ text: KARTEN_THEMA[1] }] },
          { icon: 'coffee', title: 'Thema: Essen und Trinken', lines: [{ text: KARTEN_THEMA[2] }] },
          { icon: 'soup', title: 'Thema: Essen und Trinken', lines: [{ text: KARTEN_THEMA[3] }] },
        ] }),
    son(k('sprechen', 3, 'ingrid'), 'Bitten beim Einkaufen · la demande d’Ingrid', [
      ['sprecherin', 'Teil drei. Sie sind mit Ingrid im Supermarkt. Hören Sie zuerst ihre Bitte.', 'Prüferin'], pause(1),
      ['frau3', 'Ach, ich habe mein Handy zu Hause vergessen. Kann ich bitte kurz mit deinem Handy telefonieren?', 'Ingrid'], pause(2),
      ['sprecherin', 'Danke. Bitten Sie Ingrid jetzt viermal um etwas: zu jeder Karte eine Bitte. Danach reagieren Sie auf '
        + 'ihre Bitte.', 'Prüferin'],
    ]),
    image(k('sprechen', 3, 'karten'), 'Bildkarten · Bitten beim Einkaufen',
      'Quatre cartes illustrées : un chariot de supermarché (carte 1), des pièces de monnaie (carte 2), une liste de courses (carte 3), '
        + 'un sac (carte 4).', {
        layout: 'grid', items: [{ icon: 'shopping-cart', label: 'Karte 1' }, { icon: 'coins', label: 'Karte 2' },
          { icon: 'clipboard-list', label: 'Karte 3' }, { icon: 'shopping-bag', label: 'Karte 4' }] }),
  ],
};

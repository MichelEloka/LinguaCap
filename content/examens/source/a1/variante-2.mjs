// Examen de passage A1 · variante 2 « Gesundheit und Sport » (lot R9, EVO-017). Formats publics des épreuves de type
// Goethe-Zertifikat A1, telc Deutsch A1, ÖSD A1 imités ; textes, écoutes et tâches originaux, rédigés pour l'examen (aucun
// sujet officiel ni Modellsatz lu ou repris, aucun texte des cours ni des modèles P2). Structure imposée : _level.mjs ;
// situations tirées de variantes[2].themes. Forme parallèle des variantes 1 et 3 (même ordre des tâches dans chaque partie).
import { GRILLES, adapte, choice, cles, epreuve, image, lignes, paragraphes, pause, richtigFalsch, son, support } from '../../lib.mjs';

/**
 * Lot G2 : prononciation imposée d’une réplique (say, lu par la synthèse seulement ; texte, transcription et contrôles
 * inchangés) : chaque mot de « graphies » est remplacé par une graphie que la voix lit correctement.
 */
const dit = ([voice, text, name], graphies) => [voice, text, name ?? '', Object.entries(graphies)
  .reduce((say, [mot, graphie]) => say.replace(new RegExp(`(?<!\\p{L})${mot}(?!\\p{L})`, 'gu'), graphie), text)];

const k = cles('a1', 2);

// --- Lesen ---------------------------------------------------------------------------------------------------------------

const MAIL = ['Liebe Selin,', 'ich laufe jetzt jeden Sonntag mit einer Gruppe im Stadtwald. Wir laufen langsam, nur fünf Kilometer, '
  + 'und danach trinken wir zusammen Tee. Möchtest du auch mitkommen? Wir treffen uns um neun Uhr am Parkplatz vor dem Wald. Du '
  + 'brauchst nur gute Schuhe und eine Flasche Wasser. Die Gruppe kostet nichts.', 'Bis bald', 'Leonie'];
const SMS = ['Hallo Amira,', 'ich koche heute Abend eine Gemüsesuppe für uns. Kannst du nach der Arbeit auf dem Markt Karotten und '
  + 'Zwiebeln kaufen? Kartoffeln habe ich noch. Der Markt ist nur bis 18 Uhr offen. Brot brauchen wir nicht, das kaufe ich. Ich '
  + 'bin ab 19 Uhr zu Hause.', 'Danke!', 'Jakob'];

/** Panneaux de la partie 3 : suffixe de la clé, titre, lignes, pictogramme, texte alternatif. */
const SCHILDER = [
  { key: 'turnhalle', title: 'Turnhalle', icon: 'footprints',
    lines: ['Bitte nur mit sauberen Sportschuhen!', 'Straßenschuhe bleiben hier an der Tür.'],
    alt: 'Panneau à l’entrée d’un gymnase : seulement avec des chaussures de sport propres ; les chaussures de ville restent à la porte.' },
  { key: 'apotheke', title: 'Rosen-Apotheke', icon: 'pill',
    lines: ['Mittagspause: 13–15 Uhr', 'Ab 15 Uhr sind wir wieder da.', 'Samstag: 9–13 Uhr'],
    alt: 'Panneau sur la porte de la pharmacie des Roses : pause de midi de 13 h à 15 h, de nouveau ouverte à 15 h ; le samedi de 9 h à 13 h.' },
  { key: 'sportplatz', title: 'Sportplatz Süd', icon: 'activity',
    lines: ['Laufbahn: täglich 7–20 Uhr für alle', 'Samstag 10–14 Uhr: nur für Vereine'],
    alt: 'Panneau du terrain de sport Sud : piste ouverte à tous chaque jour de 7 h à 20 h ; le samedi de 10 h à 14 h, réservée aux clubs.' },
  { key: 'gemuese', title: 'Gemüse vom Hof', icon: 'carrot',
    lines: ['Karotten: 1 kg 1,80 Euro', 'Salat: 1 Stück 1,20 Euro', 'Heute: Erdbeeren, 500 g nur 2,99 Euro'],
    alt: 'Ardoise d’un stand de légumes de la ferme : carottes 1,80 euro le kilo, salade 1,20 euro la pièce ; aujourd’hui, fraises à 2,99 euros les 500 grammes.' },
  { key: 'fitness', title: 'Fitnessstudio Aktiv', icon: 'dumbbell',
    lines: ['Neu: Probetraining gratis!', 'Montag bis Freitag, 10–16 Uhr', 'Bitte bringen Sie ein Handtuch mit.'],
    alt: 'Affiche d’une salle de sport : nouvelle séance d’essai gratuite du lundi au vendredi de 10 h à 16 h ; apporter une serviette.' },
];
const schildText = (schild, index) => lignes(`SCHILD ${index + 1}`, schild.title, ...schild.lines);

// --- Hören : scripts (transcriptions jamais servies) ---------------------------------------------------------------------

const GESPRAECHE = [
  ['fitness', 'Gespräch 1 · Ein Anruf im Fitnessstudio', [
    ['frau', 'Guten Tag, ich habe eine Frage. Gibt es bei Ihnen auch einen Yogakurs?', 'Anruferin'], pause(0.5),
    ['mann', 'Nein, Yoga haben wir leider nicht. Aber wir haben einen Tanzkurs, immer am Dienstag.', 'Mitarbeiter'], pause(0.5),
    ['frau', 'Und kann man bei Ihnen auch schwimmen?', 'Anruferin'], pause(0.5),
    ['mann', 'Nein, ein Schwimmbad haben wir nicht. Tut mir leid.', 'Mitarbeiter'],
  ]],
  ['apotheke', 'Gespräch 2 · In der Apotheke', [
    ['mann3', 'Guten Tag, meine Augen sind oft so trocken. Haben Sie etwas dagegen?', 'Kunde'], pause(0.5),
    ['frau3', 'Ja, diese Tropfen. Die kleine Flasche kostet fünf Euro achtzig, die große acht Euro fünfzig.', 'Apothekerin'], pause(0.5),
    ['mann3', 'Ich brauche die Tropfen jeden Tag. Dann nehme ich die große.', 'Kunde'], pause(0.5),
    ['frau3', 'Gern. Bitte zweimal am Tag zwei Tropfen.', 'Apothekerin'],
  ]],
  ['gemuesestand', 'Gespräch 3 · Am Gemüsestand', [
    ['frau2', 'Guten Tag! Zwei Kilo Birnen und einen Salat, bitte.', 'Kundin'], pause(0.5),
    ['mann', 'Gern. Das macht vier Euro achtzig.', 'Verkäufer'], pause(0.5),
    ['frau2', 'Ach, Salat habe ich noch zu Hause. Dann bitte nur die Birnen.', 'Kundin'], pause(0.5),
    ['mann', 'Kein Problem. Dann sind es drei Euro sechzig.', 'Verkäufer'],
  ]],
  ['training', 'Gespräch 4 · Beim Fußballtraining', [
    ['frau', 'Nils, du spielst heute nicht mit? Tut dein Fuß noch weh?', 'Trainerin'], pause(0.5),
    ['mann2', 'Nein, der Fuß ist wieder gut. Aber jetzt tut mein Knie weh.', 'Nils'], pause(0.5),
    ['frau', 'Oh je! Dann mach heute bitte keinen Sport.', 'Trainerin'], pause(0.5),
    ['mann2', 'Ja, ich gehe nach Hause und lege das Bein hoch.', 'Nils'],
  ]],
  ['joggen', 'Gespräch 5 · Eine Verabredung zum Joggen', [
    ['mann3', 'Wollen wir morgen früh zusammen joggen? Um sieben?', 'Mann'], pause(0.5),
    ['frau3', 'Um sieben? Das ist mir zu früh. Geht es um halb neun?', 'Frau'], pause(0.5),
    ['mann3', 'Um halb neun bin ich schon im Büro. Und am Abend, um sechs?', 'Mann'], pause(0.5),
    ['frau3', 'Ja, um sechs passt gut. Bis morgen!', 'Frau'],
  ]],
  ['radtour', 'Gespräch 6 · Eine Radtour am Sonntag', [
    ['frau2', 'Am Sonntag machen wir eine Radtour, oder? Fahren wir zum See?', 'Frau'], pause(0.5),
    ['mann', 'Zum See? Da sind am Sonntag so viele Leute. Lieber in den Wald.', 'Mann'], pause(0.5),
    ['frau2', 'Gut, dann fahren wir in den Wald. Und danach kochen wir bei mir?', 'Frau'], pause(0.5),
    ['mann', 'Ja, gern. Ich bringe einen Salat mit.', 'Mann'],
  ]],
];

const DURCHSAGEN = [
  ['sportzentrum', 'Durchsage 1 · Im Sportzentrum', [
    dit(['sprecherin', 'Liebe Besucherinnen und Besucher des Sportzentrums! Heute Abend ist die große Halle geschlossen. Der '
      + 'Basketballkurs ist deshalb in Halle zwei, im Keller. Er beginnt wie immer um neunzehn Uhr.'], { Sportzentrums: 'Sport-Zentrums' }),
  ]],
  ['radio', 'Durchsage 2 · Ein Gesundheitstipp im Radio', [
    ['sprecher', 'Und jetzt ein Tipp für Ihre Gesundheit: Heute wird es sehr heiß, bis zu fünfunddreißig Grad. Trinken Sie '
      + 'viel Wasser, und machen Sie am Mittag keinen Sport.'],
  ]],
  ['stadtlauf', 'Durchsage 3 · Beim Stadtlauf', [
    ['sprecherin', 'Achtung, liebe Läuferinnen und Läufer! Der Stadtlauf beginnt heute nicht um zehn Uhr, sondern erst um '
      + 'halb elf. Bitte kommen Sie dann zum Start am Marktplatz.'],
  ]],
  ['gesundheitstag', 'Durchsage 4 · Gesundheitstag im Rathaus', [
    ['sprecher', 'Am Samstag ist Gesundheitstag im Rathaus! Ärztinnen und Ärzte beantworten Ihre Fragen. Es gibt auch '
      + 'gesundes Essen und Tipps für Sport. Der Eintritt ist frei.'],
  ]],
];

const ANRUFE = [
  ['praxis', 'Nachricht 1 · Die Arztpraxis ruft an', [
    ['frau', 'Guten Tag, Herr Brenner, hier ist die Praxis Doktor Sander. Ihr Termin ist morgen um neun Uhr. Bitte essen Sie '
      + 'am Morgen nichts. Und bringen Sie bitte Ihre Krankenkassenkarte mit. Vielen Dank!', 'Praxis Doktor Sander'],
  ]],
  ['leonie', 'Nachricht 2 · Leonie ruft Selin an', [
    ['frau3', 'Hallo Selin, hier ist Leonie. Kommst du am Sonntag mit zum Laufen? Wir treffen uns diesmal nicht um neun, '
      + 'sondern schon um acht Uhr. Am Mittag wird es zu heiß. Bis Sonntag!', 'Leonie'],
  ]],
  ['amira', 'Nachricht 3 · Amira ruft Jakob an', [
    ['frau2', 'Hallo Jakob, hier ist Amira. Ich hole dich nach dem Arzt ab. Vor der Praxis kann ich leider nicht parken. '
      + 'Ich warte mit dem Auto beim Supermarkt an der Ecke. Bis gleich!', 'Amira'],
  ]],
  ['turnverein', 'Nachricht 4 · Der Turnverein ruft an', [
    ['frau', 'Guten Tag, hier ist Frau Engel vom Turnverein. Das Kindertraining ist nächste Woche nicht am Dienstag, '
      + 'sondern am Donnerstag. Die Zeit bleibt gleich, sechzehn Uhr. Bitte sagen Sie es auch Ihrer Tochter.', 'Frau Engel'],
  ]],
  ['nils', 'Nachricht 5 · Nils ruft Malte an', [
    dit(['mann2', 'Hallo Malte, hier ist Nils. Du suchst doch Inlineskates für deinen Sohn. Die habe ich leider nicht, aber ich '
      + 'habe noch einen Basketball, ganz neu. Möchtest du ihn? Ich bringe ihn am Freitag zum Training mit.', 'Nils'], { Inlineskates: 'Inlainskehts' }),
  ]],
];

/** Un son par question ; légende « Gespräch 1 »… ; clés k('hoeren', teil, suffixe). */
const hoerSupports = (teil, list, label) => list.map(([suffix], index) => support(k('hoeren', teil, suffix),
  { questionId: `q${index + 1}`, caption: `${label} ${index + 1}` }));
const hoerMedia = (teil, list) => list.map(([suffix, title, script]) => son(k('hoeren', teil, suffix), title, script));

// --- Schreiben -----------------------------------------------------------------------------------------------------------

const TOBIAS = 'Tobias Lehmann ist am 14. Mai 1998 geboren. Er wohnt in Bergheim, im Kastanienweg 15. Tobias arbeitet als Koch in '
  + 'einem Restaurant. Am Abend muss er arbeiten, darum hat er nur am Vormittag Zeit für Sport. Er möchte im Sportverein Blau-Weiß '
  + 'Volleyball spielen. Er möchte jeden Monat bezahlen, nicht jedes Jahr. Seine E-Mail-Adresse ist tobi.lehmann@mail-beispiel.de.';

export default {
  variante: 2,
  title: 'Gesundheit und Sport',
  sections: [
    epreuve('lesen', { parts: [
      {
        teil: 1, title: 'Eine E-Mail und eine SMS',
        lesson: { description: paragraphes(lignes('TEXT 1 · E-MAIL', ...MAIL), lignes('TEXT 2 · SMS', ...SMS)) },
        questions: [
          richtigFalsch('q1', 'Text 1 · Leonie läuft am Sonntag mit anderen Leuten.', 'richtig',
            'Leonie court « jeden Sonntag mit einer Gruppe » : avec d’autres personnes, le dimanche.'),
          richtigFalsch('q2', 'Text 1 · Die Gruppe läuft zehn Kilometer.', 'falsch',
            'Le groupe court lentement, « nur fünf Kilometer ».'),
          richtigFalsch('q3', 'Text 1 · Nach dem Laufen trinkt die Gruppe zusammen Tee.', 'richtig',
            '« … und danach trinken wir zusammen Tee. »'),
          richtigFalsch('q4', 'Text 2 · Amira soll Kartoffeln kaufen.', 'falsch',
            'Jakob demande des carottes et des oignons ; « Kartoffeln habe ich noch ».'),
          richtigFalsch('q5', 'Text 2 · Amira kann auch um 19 Uhr noch auf dem Markt einkaufen.', 'falsch',
            'Le marché n’est ouvert « nur bis 18 Uhr ». 19 h, c’est l’heure où Jakob rentre à la maison.'),
        ],
      },
      {
        teil: 2, title: 'Gesund leben in Bergheim',
        lesson: { description: lignes('Sie möchten gesund leben und mehr Sport machen.', 'Sie suchen Informationen in Bergheim, Ihrer Stadt.') },
        questions: [
          choice('q1', 'Es ist Mittwoch, 23 Uhr. Ihr Kind hat Fieber. Sie brauchen schnell ein Medikament.', [
            ['Apotheke am Rathaus · Montag bis Samstag 8–20 Uhr · Sonntag geschlossen'],
            ['Linden-Apotheke · heute Nachtdienst von 20 bis 8 Uhr', true],
            ['Kinderarztpraxis Sonnenschein · Montag bis Freitag 8–12 Uhr'],
          ], 'À 23 h, seule la pharmacie de garde (« Nachtdienst von 20 bis 8 Uhr ») est ouverte. L’autre pharmacie ferme à 20 h ; le cabinet du pédiatre ne reçoit que le matin.'),
          choice('q2', 'Sie möchten Sport machen, aber Sie haben nur am Wochenende Zeit. Sie möchten wenig bezahlen.', [
            ['Sportclub Ost · nur Samstag und Sonntag · 15 Euro im Monat', true],
            ['Fitness Mitte · jeden Tag 6–23 Uhr · 39 Euro im Monat'],
            ['Fitness Mitte · Montag bis Freitag 6–16 Uhr · 19 Euro im Monat'],
          ], 'Le Sportclub Ost est ouvert le week-end et coûte le moins cher. Fitness Mitte tous les jours coûte 39 euros ; la formule à 19 euros ne vaut que du lundi au vendredi.'),
          choice('q3', 'Sie möchten Obst und Gemüse direkt vom Bauernhof kaufen.', [
            ['Supermarkt am Ring · Obst aus Spanien und Italien · täglich 8–22 Uhr'],
            ['Kochkurs · gesund kochen mit Gemüse · Donnerstag 18–21 Uhr'],
            ['Bauernmarkt · Obst und Gemüse vom Hof · Dienstag und Freitag 7–13 Uhr', true],
          ], 'Au Bauernmarkt, les fruits et légumes viennent « vom Hof », de la ferme. Le supermarché vend des fruits importés ; le cours de cuisine ne vend rien.'),
          choice('q4', 'Sie sitzen den ganzen Tag im Büro. Sie möchten am Abend einen Kurs für den Rücken machen.', [
            ['Gesunder Rücken · Dienstag 19–20 Uhr · Volkshochschule', true],
            ['Yoga für den Rücken · Montag 10–11 Uhr · Turnhalle Nord'],
            ['Fußball für Männer · Mittwoch 19–21 Uhr · Sportplatz Süd'],
          ], 'Le cours « Gesunder Rücken » a lieu le soir (19–20 Uhr). Le yoga pour le dos a lieu le matin ; le football n’est pas un cours pour le dos.'),
          choice('q5', 'Sie möchten am Samstag mit einer Gruppe wandern.', [
            ['Radtour am See · Samstag 10 Uhr · Treffpunkt Bahnhof'],
            ['Wandergruppe Grün · jeden Samstag 9 Uhr · 12 km im Wald', true],
            ['Laufgruppe Schnell · Samstag 8 Uhr · 15 km in einer Stunde'],
          ], 'Seule la Wandergruppe propose de la randonnée le samedi. Les autres annonces concernent le vélo et la course.'),
        ],
      },
      {
        teil: 3, title: 'Schilder zu Sport und Gesundheit',
        lesson: { description: paragraphes(...SCHILDER.map(schildText)) },
        questions: [
          richtigFalsch('q1', 'Schild 1 · Mit Straßenschuhen dürfen Sie nicht in die Turnhalle.', 'richtig',
            '« Straßenschuhe bleiben hier an der Tür » : on entre seulement avec des chaussures de sport propres.'),
          richtigFalsch('q2', 'Schild 2 · Um 14 Uhr können Sie in der Rosen-Apotheke einkaufen.', 'falsch',
            'De 13 h à 15 h, c’est la pause de midi : la pharmacie rouvre à 15 h.'),
          richtigFalsch('q3', 'Schild 3 · Am Samstag um 11 Uhr können Vereine auf der Laufbahn trainieren.', 'richtig',
            'Le samedi de 10 h à 14 h, la piste est « nur für Vereine » : les clubs peuvent s’y entraîner.'),
          richtigFalsch('q4', 'Schild 4 · Heute kostet ein Kilo Erdbeeren 2,99 Euro.', 'falsch',
            'Le prix de 2,99 euros vaut pour 500 grammes de fraises, pas pour un kilo.'),
          richtigFalsch('q5', 'Schild 5 · Für das Probetraining brauchen Sie ein Handtuch.', 'richtig',
            '« Bitte bringen Sie ein Handtuch mit. »'),
        ],
        placements: SCHILDER.map((schild, index) => support(k('lesen', 3, schild.key), { questionId: `q${index + 1}`, caption: `Schild ${index + 1}` })),
      },
    ] }),
    epreuve('hoeren', { parts: [
      {
        teil: 1, title: 'Kurze Gespräche',
        lesson: { description: lignes(...GESPRAECHE.map(([, title]) => title.replace(/^Gespräch (\d) · /u, 'GESPRÄCH $1 · '))) },
        questions: [
          choice('q1', 'Welchen Kurs gibt es im Fitnessstudio?', [['Einen Tanzkurs', true], ['Einen Yogakurs'], ['Einen Schwimmkurs']],
            '« Yoga haben wir leider nicht. Aber wir haben einen Tanzkurs » ; il n’y a pas de piscine.'),
          choice('q2', 'Was kauft der Mann?', [['Die kleine Flasche für 5,80 Euro'], ['Die große Flasche für 8,50 Euro', true], ['Die große Flasche für 5,80 Euro']],
            'Il prend le grand flacon (« Dann nehme ich die große »), à « acht Euro fünfzig ». 5,80 euros, c’est le petit flacon.'),
          choice('q3', 'Wie viel bezahlt die Frau?', [['1,20 Euro'], ['4,80 Euro'], ['3,60 Euro', true]],
            'Avec la salade, cela fait 4,80 euros ; elle ne prend que les poires : « drei Euro sechzig ».'),
          choice('q4', 'Was tut Nils weh?', [['Das Knie', true], ['Der Fuß'], ['Der Rücken']],
            '« Der Fuß ist wieder gut. Aber jetzt tut mein Knie weh. »'),
          choice('q5', 'Wann joggen die beiden?', [['Morgen früh um sieben'], ['Morgen um halb neun'], ['Morgen Abend um sechs', true]],
            'Sept heures est trop tôt pour elle, à 8 h 30 il est au bureau ; ils choisissent « am Abend, um sechs ».'),
          choice('q6', 'Wohin fahren die beiden am Sonntag?', [['Zum See'], ['In den Wald', true], ['In die Stadt']],
            'Il y a trop de monde au lac : « Lieber in den Wald. » — « Gut, dann fahren wir in den Wald. »'),
        ],
        placements: hoerSupports(1, GESPRAECHE, 'Gespräch'),
      },
      {
        teil: 2, title: 'Durchsagen',
        lesson: { description: lignes(...DURCHSAGEN.map(([, title]) => title.replace(/^Durchsage (\d) · /u, 'DURCHSAGE $1 · '))) },
        questions: [
          richtigFalsch('q1', 'Der Basketballkurs ist heute in der großen Halle.', 'falsch',
            'La grande salle est fermée ce soir : le cours a lieu « in Halle zwei, im Keller ».'),
          richtigFalsch('q2', 'Am Mittag soll man heute keinen Sport machen.', 'richtig',
            '« … machen Sie am Mittag keinen Sport » : il fait très chaud aujourd’hui.'),
          richtigFalsch('q3', 'Der Stadtlauf beginnt heute um 10 Uhr.', 'falsch',
            '« nicht um zehn Uhr, sondern erst um halb elf » : la course commence à 10 h 30.'),
          richtigFalsch('q4', 'Am Samstag kann man im Rathaus Ärzte etwas fragen.', 'richtig',
            'Journée de la santé : « Ärztinnen und Ärzte beantworten Ihre Fragen. »'),
        ],
        placements: hoerSupports(2, DURCHSAGEN, 'Durchsage'),
      },
      {
        teil: 3, title: 'Nachrichten auf dem Anrufbeantworter',
        lesson: { description: lignes(...ANRUFE.map(([, title]) => title.replace(/^Nachricht (\d) · /u, 'NACHRICHT $1 · '))) },
        questions: [
          choice('q1', 'Was soll Herr Brenner mitbringen?', [['Ein kleines Frühstück'], ['Seine Krankenkassenkarte', true], ['Seine Tabletten']],
            '« Bringen Sie bitte Ihre Krankenkassenkarte mit. » Il ne doit rien manger le matin.'),
          choice('q2', 'Wann trifft sich die Laufgruppe am Sonntag?', [['Um acht Uhr', true], ['Um neun Uhr'], ['Am Mittag']],
            '« diesmal nicht um neun, sondern schon um acht Uhr », car à midi il fera trop chaud.'),
          choice('q3', 'Wo wartet Amira?', [['Vor der Praxis'], ['An der Apotheke'], ['Beim Supermarkt', true]],
            'Elle ne peut pas se garer devant le cabinet : « Ich warte mit dem Auto beim Supermarkt an der Ecke. »'),
          choice('q4', 'Wann ist das Kindertraining nächste Woche?', [['Am Donnerstag', true], ['Am Dienstag'], ['Am Mittwoch']],
            '« nicht am Dienstag, sondern am Donnerstag » ; l’heure ne change pas.'),
          choice('q5', 'Was bringt Nils am Freitag mit?', [['Inlineskates'], ['Einen Basketball', true], ['Einen Fußball']],
            'Il n’a pas de rollers, mais un ballon de basket tout neuf : « Ich bringe ihn am Freitag zum Training mit. »'),
        ],
        placements: hoerSupports(3, ANRUFE, 'Nachricht'),
      },
    ] }),
    epreuve('schreiben', { parts: [
      {
        teil: 1, title: 'Ein Formular für den Sportverein',
        lesson: { description: paragraphes(
          'Votre collègue Tobias Lehmann veut s’inscrire à un club de sport. Vous remplissez pour lui la fiche d’inscription.',
          lignes('TEXT', TOBIAS),
          lignes('FORMULAR · SPORTVEREIN BLAU-WEISS BERGHEIM · ANMELDUNG', 'Name: Lehmann · Vorname: Tobias', '(1) Geburtsdatum: …',
            'Adresse: Kastanienweg 15, Bergheim', '(2) Beruf: …', '(3) Sportart: …', '(4) Training: Vormittag oder Abend? …',
            '(5) Bezahlung: monatlich oder jährlich? …')) },
        mission: {
          criteria: adapte(GRILLES.a1.ecrit, {
            aufgabe: 'Tâche : les cinq informations sont justes, chacune dans le bon champ (date, métier, sport, matin, chaque mois)',
            wortschatz: 'Mots : informations recopiées sans faute (Koch, Volleyball, Vormittag)',
            strukturen: 'Forme : date de naissance exacte, chaque réponse sur sa ligne, précédée du numéro du champ' }),
        },
        placements: [support(k('schreiben', 1, 'formular'))],
      },
      {
        teil: 2, title: 'Eine Nachricht an Arne',
        lesson: { description: lignes('Samedi, vous voulez faire une sortie à vélo avec votre ami Arne. Mais vous êtes malade.',
          'Vous lui écrivez un message.') },
        mission: {
          written: { prompt: 'Votre message parle de trois choses : 1) vous ne venez pas samedi ; 2) ce que vous avez : où avez-vous mal ? '
            + '3) un autre jour pour la sortie à vélo : lequel ?' },
          criteria: adapte(GRILLES.a1.ecrit, {
            aufgabe: 'Tâche : l’annulation, ce que vous avez et un autre jour proposé ; salutation et formule finale avec du' }),
        },
      },
    ] }),
    epreuve('sprechen', { parts: [
      {
        teil: 1, title: 'Sich vorstellen',
        lesson: { description: lignes('STICHWÖRTER', 'Name · Alter · Wohnort · Land · Beruf · Sprachen · Hobby') },
        placements: [support(k('sprechen', 1, 'pruefung'))],
      },
      {
        teil: 2, title: 'Fragen zum Thema Sport und Gesundheit',
        lesson: { description: lignes('THEMA · SPORT UND GESUNDHEIT', 'Karte 1 · Obst', 'Karte 2 · Schlafen', 'Karte 3 · Laufen',
          'Karte 4 · Fitnessstudio', 'Votre interlocuteur s’appelle Timo.') },
        mission: {
          criteria: adapte(GRILLES.a1.oral, { aufgabe: 'Tâche : quatre questions justes avec les cartes et une réponse complète à Timo' }),
        },
        placements: [support(k('sprechen', 2, 'timo')), support(k('sprechen', 2, 'karten'))],
      },
      {
        teil: 3, title: 'Bitten im Sportverein',
        lesson: { description: lignes('VOS CARTES', 'Karte 1 : des comprimés · Karte 2 : un thermomètre · Karte 3 : un pansement · Karte 4 : un ballon',
          'Votre interlocutrice s’appelle Ella. Vous êtes ensemble au club de sport.') },
        mission: {
          criteria: adapte(GRILLES.a1.oral, { aufgabe: 'Tâche : quatre demandes polies avec les cartes et une réaction adaptée à la demande d’Ella' }),
        },
        placements: [support(k('sprechen', 3, 'ella')), support(k('sprechen', 3, 'karten'))],
      },
    ] }),
  ],
  media: [
    ...SCHILDER.map((schild) => image(k('lesen', 3, schild.key), `Schild · ${schild.title}`, schild.alt,
      { layout: 'document', variant: 'sign', icon: schild.icon, title: schild.title, lines: schild.lines.map((text) => ({ text })), size: 34 })),
    ...hoerMedia(1, GESPRAECHE), ...hoerMedia(2, DURCHSAGEN), ...hoerMedia(3, ANRUFE),
    image(k('schreiben', 1, 'formular'), 'Formular · Sportverein Blau-Weiß Bergheim, Anmeldung',
      'Formulaire d’inscription d’un club de sport : nom Lehmann, prénom Tobias, adresse Kastanienweg 15 à Bergheim ; cinq cases '
        + 'vides numérotées : date de naissance, métier, sport, entraînement le matin ou le soir, paiement mensuel ou annuel.', {
        layout: 'form', icon: 'dumbbell', title: 'Anmeldung', subtitle: 'Sportverein Blau-Weiß Bergheim',
        fields: [
          { label: 'Name', value: 'Lehmann' }, { label: 'Vorname', value: 'Tobias' },
          { label: 'Geburtsdatum', note: '1', value: null }, { label: 'Adresse', value: 'Kastanienweg 15, Bergheim' },
          { label: 'Beruf', note: '2', value: null }, { label: 'Sportart', note: '3', value: null },
          { label: 'Training: Vormittag oder Abend?', note: '4', value: null },
          { label: 'Bezahlung: monatlich oder jährlich?', note: '5', value: null },
        ], size: 25 }),
    son(k('sprechen', 1, 'pruefung'), 'Sich vorstellen · consigne de l’examinatrice', [
      ['sprecherin', 'Hallo und guten Tag! Das ist der erste Teil der Prüfung.', 'Prüferin'], pause(1),
      ['sprecherin', 'Bitte sagen Sie uns: Wer sind Sie? Wie heißen Sie, und wie alt sind Sie?', 'Prüferin'], pause(1),
      ['sprecherin', 'Wo wohnen Sie jetzt? Woher kommen Sie, und was sind Sie von Beruf?', 'Prüferin'], pause(1),
      ['sprecherin', 'Welche Sprachen können Sie, und welches Hobby haben Sie? Sie können jetzt anfangen.', 'Prüferin'],
    ]),
    son(k('sprechen', 2, 'timo'), 'Fragen zum Thema Sport und Gesundheit · la question de Timo', [
      ['sprecherin', 'Teil zwei. Unser Thema ist: Sport und Gesundheit. Zuerst hören Sie eine Frage von Timo.', 'Prüferin'], pause(1),
      ['mann2', 'Hi! Machst du gern Sport? Welchen Sport machst du am liebsten?', 'Timo'], pause(2),
      ['sprecherin', 'Danke. Fragen Sie jetzt Timo, einmal mit jeder Karte: Obst, Schlafen, Laufen und Fitnessstudio. Antworten Sie dann auf seine Frage.', 'Prüferin'],
    ]),
    image(k('sprechen', 2, 'karten'), 'Karten · Thema Sport und Gesundheit',
      'Quatre cartes du thème « Sport und Gesundheit » : Obst (fruits), Schlafen (dormir), Laufen (courir), Fitnessstudio (salle de sport).', {
        layout: 'cards', size: 34, cards: [
          { icon: 'apple', title: 'Thema: Sport und Gesundheit', lines: [{ text: 'Obst' }] },
          { icon: 'bed', title: 'Thema: Sport und Gesundheit', lines: [{ text: 'Schlafen' }] },
          { icon: 'footprints', title: 'Thema: Sport und Gesundheit', lines: [{ text: 'Laufen' }] },
          { icon: 'dumbbell', title: 'Thema: Sport und Gesundheit', lines: [{ text: 'Fitnessstudio' }] },
        ] }),
    son(k('sprechen', 3, 'ella'), 'Bitten im Sportverein · la demande d’Ella', [
      ['sprecherin', 'Teil drei. Sie sind im Sportverein. Ihre Gesprächspartnerin heißt Ella. Hören Sie zuerst, was Ella möchte.', 'Prüferin'], pause(1),
      ['frau3', 'Puh, das Training ist vorbei! Aber jetzt ist mir kalt. Kannst du mir bitte deine Jacke geben?', 'Ella'], pause(2),
      ['sprecherin', 'Danke. Jetzt möchten Sie etwas von Ella: Machen Sie zu jeder Karte eine Bitte. Reagieren Sie dann auch auf Ellas Bitte.', 'Prüferin'],
    ]),
    image(k('sprechen', 3, 'karten'), 'Bildkarten · Bitten im Sportverein',
      'Quatre cartes illustrées : des comprimés (carte 1), un thermomètre (carte 2), un pansement (carte 3), un ballon (carte 4).', {
        layout: 'grid', items: [{ icon: 'pill', label: 'Karte 1' }, { icon: 'thermometer', label: 'Karte 2' },
          { icon: 'bandage', label: 'Karte 3' }, { icon: 'volleyball', label: 'Karte 4' }] }),
  ],
};

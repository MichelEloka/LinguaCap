// Examen de passage A1 · variante 3 « Reisen und Urlaub » (lot R9, EVO-017). Formats publics des épreuves de type
// Goethe-Zertifikat A1, telc Deutsch A1, ÖSD A1 imités ; textes, écoutes et tâches originaux, rédigés pour l'examen (aucun
// sujet officiel ni Modellsatz lu ou repris, aucun texte des cours ni des modèles P2). Structure imposée : _level.mjs ;
// situations tirées de variantes[3].themes. Forme parallèle des variantes 1 et 2 (même ordre des tâches dans chaque partie).
import { GRILLES, adapte, choice, cles, epreuve, image, lignes, paragraphes, pause, richtigFalsch, son, support } from '../../lib.mjs';

/**
 * Lot G2 : prononciation imposée d’une réplique (say, lu par la synthèse seulement ; texte, transcription et contrôles
 * inchangés) : chaque mot de « graphies » est remplacé par une graphie que la voix lit correctement.
 */
const dit = ([voice, text, name], graphies) => [voice, text, name ?? '', Object.entries(graphies)
  .reduce((say, [mot, graphie]) => say.replace(new RegExp(`(?<!\\p{L})${mot}(?!\\p{L})`, 'gu'), graphie), text)];

const k = cles('a1', 3);

// --- Lesen ---------------------------------------------------------------------------------------------------------------

const POSTKARTE = ['Liebe Svenja,', 'viele Grüße von der Ostsee! Wir wohnen in einer kleinen Pension direkt am Meer. Das Wetter ist '
  + 'super: Jeden Tag scheint die Sonne, und das Wasser ist schön warm. Am Vormittag liegen wir am Strand. Morgen fahren wir mit '
  + 'dem Schiff auf eine Insel. Am Samstag kommen wir wieder nach Hause.', 'Bis bald', 'Tarek'];
const ZETTEL = ['Hallo Luca,', 'ich bin schon unten im Café. Der Bus zum Schloss fährt um zehn Uhr, nicht um neun. Ich kaufe schon '
  + 'die Fahrkarten. Bitte bring meinen Regenschirm mit, er liegt neben dem Fenster. Heute Nachmittag regnet es vielleicht. Den '
  + 'Zimmerschlüssel gibst du bitte an der Rezeption ab.', 'Lotte'];

/** Panneaux de la partie 3 : suffixe de la clé, titre, lignes, pictogramme, texte alternatif. */
const SCHILDER = [
  { key: 'rezeption', title: 'Jugendherberge · Rezeption', icon: 'hotel',
    lines: ['Geöffnet: 7–22 Uhr', 'Sie kommen später an? Bitte rufen Sie vorher an.', 'Telefon 07531 448210'],
    alt: 'Panneau de l’accueil d’une auberge de jeunesse : ouvert de 7 h à 22 h ; en cas d’arrivée plus tardive, téléphoner avant ; numéro de téléphone.' },
  { key: 'strand', title: 'Strandbad Seehausen', icon: 'waves',
    lines: ['Baden: täglich 9–19 Uhr', 'Liegestuhl: 5 Euro pro Tag', 'Hunde bitte nicht an den Strand!'],
    alt: 'Panneau de la plage de Seehausen : baignade chaque jour de 9 h à 19 h, chaise longue à 5 euros par jour, pas de chiens sur la plage.' },
  { key: 'checkin', title: 'Check-in', icon: 'plane',
    lines: ['Schalter 10–15: Flüge nach Spanien und Portugal', 'Bitte zeigen Sie hier Ihren Pass.'],
    alt: 'Panneau d’enregistrement à l’aéroport : guichets 10 à 15 pour les vols vers l’Espagne et le Portugal ; montrer son passeport.' },
  { key: 'autovermietung', title: 'Autovermietung am Bahnhof', icon: 'car',
    lines: ['Heute geschlossen!', 'Ihr Mietauto bekommen Sie heute im Büro am Flughafen.'],
    alt: 'Affiche sur la porte d’une agence de location de voitures à la gare : fermée aujourd’hui ; la voiture de location est à retirer au bureau de l’aéroport.' },
  { key: 'information', title: 'Tourist-Information', icon: 'map',
    lines: ['Stadtpläne gratis!', 'Montag bis Freitag 9–18 Uhr', 'Samstag 9–13 Uhr, Sonntag geschlossen'],
    alt: 'Panneau de l’office de tourisme : plans de la ville gratuits ; ouvert en semaine de 9 h à 18 h et le samedi matin jusqu’à 13 h, fermé le dimanche.' },
];
const schildText = (schild, index) => lignes(`SCHILD ${index + 1}`, schild.title, ...schild.lines);

// --- Hören : scripts (transcriptions jamais servies) ---------------------------------------------------------------------

const GESPRAECHE = [
  ['rezeption', 'Gespräch 1 · An der Hotelrezeption', [
    ['frau', 'Guten Abend, ich habe ein Zimmer reserviert. Kann man vom Zimmer den See sehen?', 'Gast'], pause(0.5),
    ['mann', 'Nein, leider nicht. Das Zimmer ist hinten, zum Hof. Aber es hat ein großes Bad.', 'Rezeption'], pause(0.5),
    ['frau', 'Und gibt es einen Fernseher?', 'Gast'], pause(0.5),
    ['mann', 'Nein, in den Zimmern nicht. Aber unten im Café gibt es einen.', 'Rezeption'],
  ]],
  ['stadtplan', 'Gespräch 2 · In der Tourist-Information', [
    ['frau3', 'Entschuldigung, was kostet der große Stadtplan hier?', 'Touristin'], pause(0.5),
    ['mann3', 'Der große kostet sieben Euro neunzig. Wir haben auch einen kleinen für zwei Euro fünfzig.', 'Mitarbeiter'], pause(0.5),
    ['frau3', 'Ich bin nur zwei Tage hier. Der kleine ist genug, den nehme ich.', 'Touristin'], pause(0.5),
    ['mann3', 'Gern. Möchten Sie auch eine Postkarte?', 'Mitarbeiter'],
  ]],
  ['boot', 'Gespräch 3 · Am Bootsverleih', [
    ['mann2', 'Guten Tag, was kostet ein Ruderboot für eine Stunde?', 'Kunde'], pause(0.5),
    ['frau2', 'Eine Stunde kostet zwölf Euro, zwei Stunden zwanzig Euro.', 'Verleih'], pause(0.5),
    ['mann2', 'Dann nehmen wir das Boot für zwei Stunden. Das Wetter ist so schön!', 'Kunde'], pause(0.5),
    ['frau2', 'Gern. Bitte bringen Sie das Boot bis siebzehn Uhr zurück.', 'Verleih'],
  ]],
  ['camping', 'Gespräch 4 · Auf dem Campingplatz', [
    ['frau', 'Hallo! Bist du auch neu hier auf dem Campingplatz?', 'Wiebke'], pause(0.5),
    ['mann', 'Ja, ich bin seit gestern hier. Mein Zelt steht ganz hinten, neben den Duschen.', 'Henrik'], pause(0.5),
    ['frau', 'Ach so. Unser Zelt steht direkt am See, unter dem großen Baum.', 'Wiebke'], pause(0.5),
    ['mann', 'Schön! Dann komme ich heute Abend mal zu euch.', 'Henrik'],
  ]],
  ['flughafenbus', 'Gespräch 5 · An der Bushaltestelle', [
    ['frau3', 'Entschuldigung, wann fährt der nächste Bus zum Flughafen?', 'Frau'], pause(0.5),
    ['mann2', 'Um halb sieben, und dann wieder um Viertel nach sieben.', 'Mann'], pause(0.5),
    ['frau3', 'Mein Flug ist um neun. Ist der Bus um Viertel nach sieben gut?', 'Frau'], pause(0.5),
    ['mann2', 'Ja, der Bus braucht nur vierzig Minuten.', 'Mann'], pause(0.5),
    ['frau3', 'Prima, dann nehme ich den.', 'Frau'],
  ]],
  ['regen', 'Gespräch 6 · Ein Tag mit Regen', [
    ['frau2', 'Es regnet schon wieder. Gehen wir heute ins Stadtmuseum?', 'Frau'], pause(0.5),
    ['mann', 'Das Stadtmuseum ist heute geschlossen, es ist Montag. Gehen wir doch ins Aquarium am Hafen.', 'Mann'], pause(0.5),
    ['frau2', 'Gute Idee! Und am Abend vielleicht ins Kino?', 'Frau'], pause(0.5),
    ['mann', 'Lieber nicht, ich bin heute Abend sicher müde.', 'Mann'],
  ]],
];

const DURCHSAGEN = [
  ['schiff', 'Durchsage 1 · Auf dem Schiff', [
    ['sprecher', 'Liebe Gäste, unser Schiff fährt in zehn Minuten zur Insel Rosenau. Bitte steigen Sie jetzt ein. Fahrräder '
      + 'bitte nur unten. Hunde sind auf dem Schiff leider nicht erlaubt.'],
  ]],
  ['fernbus', 'Durchsage 2 · Im Fernbus', [
    ['sprecherin', 'Liebe Fahrgäste, herzlich willkommen im Fernbus nach Hamburg. Wir machen um zwölf Uhr eine Pause von '
      + 'zwanzig Minuten. Dort können Sie etwas essen und trinken.'],
  ]],
  ['campingplatz', 'Durchsage 3 · Auf dem Campingplatz', [
    ['sprecher', 'Eine Information für alle Gäste auf dem Campingplatz: Heute Abend um acht Uhr gibt es ein Konzert am Strand. '
      + 'Bei Regen ist das Konzert im Restaurant.'],
  ]],
  ['stadtfuehrung', 'Durchsage 4 · In der Tourist-Information', [
    ['sprecherin', 'Liebe Besucherinnen und Besucher, die Stadtführung beginnt heute schon um vierzehn Uhr, nicht um '
      + 'fünfzehn Uhr. Treffpunkt ist wie immer der Brunnen vor dem Rathaus.'],
  ]],
];

const ANRUFE = [
  ['hotel', 'Nachricht 1 · Das Hotel ruft an', [
    dit(['frau', 'Guten Tag, Frau Albrecht, hier ist das Hotel Seeblick. Sie kommen morgen an. Handtücher haben wir für Sie. Bitte '
      + 'bringen Sie Ihre Buchungsnummer mit. Bezahlen können Sie bei der Abreise.', 'Hotel Seeblick'], { Hotel: 'Hotell' }),
  ]],
  ['svenja', 'Nachricht 2 · Svenja ruft Pia an', [
    ['frau3', 'Hallo Pia, hier ist Svenja. Unser Fernbus kommt morgen nicht um elf an, sondern erst um halb eins. Kannst du '
      + 'uns dann am Busbahnhof abholen? Ruf mich bitte zurück!', 'Svenja'],
  ]],
  ['papa', 'Nachricht 3 · Oskars Vater ruft an', [
    ['mann', 'Hallo Oskar, hier ist Papa. Wir sind schon am Flughafen. Wir warten nicht am Ausgang, da sind so viele Leute. '
      + 'Wir sind bei der Information, gleich neben dem Blumenladen. Bis gleich!', 'Papa'],
  ]],
  ['information', 'Nachricht 4 · Die Tourist-Information ruft an', [
    ['frau2', 'Guten Tag, hier ist die Tourist-Information Seehausen. Ihre Schifffahrt zur Insel ist nicht am Freitag, sondern '
      + 'schon am Donnerstag. Am Freitag ist das Wetter schlecht. Das Schiff fährt um zehn Uhr.', 'Tourist-Information'],
  ]],
  ['tarek', 'Nachricht 5 · Tarek ruft Moritz an', [
    ['mann3', 'Hallo Moritz, hier ist Tarek. Du fährst doch nächste Woche in die Berge. Meine Skier kann ich dir leider nicht '
      + 'geben, die sind kaputt. Aber du kannst meinen großen Rucksack haben. Ich bringe ihn dir morgen.', 'Tarek'],
  ]],
];

/** Un son par question ; légende « Gespräch 1 »… ; clés k('hoeren', teil, suffixe). */
const hoerSupports = (teil, list, label) => list.map(([suffix], index) => support(k('hoeren', teil, suffix),
  { questionId: `q${index + 1}`, caption: `${label} ${index + 1}` }));
const hoerMedia = (teil, list) => list.map(([suffix, title, script]) => son(k('hoeren', teil, suffix), title, script));

// --- Schreiben -----------------------------------------------------------------------------------------------------------

const MARTA = 'Marta Nowicka kommt aus Polen und wohnt in Posen. Im Sommer macht sie mit ihrem Mann und ihren zwei Kindern eine Woche '
  + 'Urlaub am See. Die Familie kommt am 3. August an und fährt am 10. August wieder nach Hause. Sie möchten ein Zimmer mit vier '
  + 'Betten. Die Familie fährt nicht mit dem Zug, sie kommt mit dem Auto.';

export default {
  variante: 3,
  title: 'Reisen und Urlaub',
  sections: [
    epreuve('lesen', { parts: [
      {
        teil: 1, title: 'Eine Postkarte und ein Zettel',
        lesson: { description: paragraphes(lignes('TEXT 1 · POSTKARTE', ...POSTKARTE), lignes('TEXT 2 · ZETTEL IM ZIMMER', ...ZETTEL)) },
        questions: [
          richtigFalsch('q1', 'Text 1 · Tarek wohnt im Urlaub in einem großen Hotel.', 'falsch',
            'Tarek écrit : « Wir wohnen in einer kleinen Pension direkt am Meer » : une petite pension, pas un grand hôtel.'),
          richtigFalsch('q2', 'Text 1 · An der Ostsee ist das Wetter schön.', 'richtig',
            '« Das Wetter ist super: Jeden Tag scheint die Sonne. »'),
          richtigFalsch('q3', 'Text 1 · Tarek fährt morgen mit dem Bus auf eine Insel.', 'falsch',
            'Demain, ils vont sur une île « mit dem Schiff », en bateau.'),
          richtigFalsch('q4', 'Text 2 · Lotte und Luca fahren um neun Uhr zum Schloss.', 'falsch',
            '« Der Bus zum Schloss fährt um zehn Uhr, nicht um neun. »'),
          richtigFalsch('q5', 'Text 2 · Luca soll Lottes Regenschirm mitbringen.', 'richtig',
            '« Bitte bring meinen Regenschirm mit » : il pleuvra peut-être l’après-midi.'),
        ],
      },
      {
        teil: 2, title: 'Urlaub in Seehausen',
        lesson: { description: lignes('Sie machen eine Woche Urlaub am See, in Seehausen.', 'Sie suchen Informationen für Ihre Reise.') },
        questions: [
          choice('q1', 'Sie suchen für drei Nächte ein Bett. Sie haben nicht viel Geld.', [
            ['Hotel Seeblick · Doppelzimmer mit Balkon · 120 Euro pro Nacht'],
            ['Jugendherberge am Hafen · Bett im Zimmer ab 29 Euro pro Nacht', true],
            ['Ferienhaus Sonnenhof · nur ab sieben Nächten · 70 Euro pro Nacht'],
          ], 'L’auberge de jeunesse est la moins chère (29 euros la nuit). L’hôtel coûte 120 euros ; la maison de vacances se loue au moins sept nuits.'),
          choice('q2', 'Sie möchten am Sonntag eine Führung durch die Altstadt machen. Sie verstehen nur Englisch.', [
            ['Stadtführung auf Deutsch · Samstag und Sonntag 11 Uhr · Treffpunkt Rathaus'],
            ['Stadtführung auf Englisch · nur samstags 14 Uhr · Treffpunkt Hafen'],
            ['Stadtführung auf Deutsch und Englisch · sonntags 10 Uhr · Rathaus', true],
          ], 'Il faut une visite en anglais le dimanche : seule la c, en allemand et en anglais, a lieu « sonntags ». La b est en anglais mais seulement le samedi.'),
          choice('q3', 'Sie möchten am Montag mit dem Schiff von Seehausen nach Rosenau fahren.', [
            ['Schiff Seehausen – Rosenau · täglich, jede Stunde ab 9 Uhr', true],
            ['Schiff Seehausen – Birkendorf · Montag bis Freitag, 10 und 15 Uhr'],
            ['Bus Seehausen – Rosenau · nur Samstag und Sonntag'],
          ], 'Le bateau pour Rosenau circule tous les jours, donc aussi le lundi. L’autre bateau va à Birkendorf ; le bus ne roule que le week-end.'),
          choice('q4', 'Sie möchten am Nachmittag mit einem Ruderboot auf den See.', [
            ['Fahrradverleih am Bahnhof · Räder für Kinder und Erwachsene'],
            ['Segelschule Wind · Segelkurse für Anfänger · nur am Vormittag, 9–12 Uhr'],
            ['Bootsverleih Möwe · Ruderboote · 1 Stunde 12 Euro · bis 19 Uhr', true],
          ], 'Le loueur de bateaux Möwe loue des barques jusqu’à 19 h. L’école de voile ne donne que des cours le matin ; l’autre annonce loue des vélos.'),
          choice('q5', 'Sie möchten mit Ihrem Zelt direkt am See übernachten.', [
            ['Campingplatz Waldblick · nur für Wohnmobile · 3 km vom See'],
            ['Campingplatz am Ufer · für Zelte und Wohnmobile · direkt am See', true],
            ['Hotel am Ufer · Zimmer mit Blick auf den See · ab 89 Euro pro Nacht'],
          ], 'Le camping « am Ufer » accepte les tentes, au bord du lac. Le camping Waldblick n’accepte que les camping-cars, loin du lac ; l’hôtel n’est pas un camping.'),
        ],
      },
      {
        teil: 3, title: 'Schilder auf der Reise',
        lesson: { description: paragraphes(...SCHILDER.map(schildText)) },
        questions: [
          richtigFalsch('q1', 'Schild 1 · Um 23 Uhr ist die Rezeption noch geöffnet.', 'falsch',
            'L’accueil ouvre de 7 h à 22 h ; plus tard, il faut téléphoner avant.'),
          richtigFalsch('q2', 'Schild 2 · Für einen Liegestuhl bezahlen Sie fünf Euro am Tag.', 'richtig',
            '« Liegestuhl: 5 Euro pro Tag ».'),
          richtigFalsch('q3', 'Schild 3 · Am Schalter 12 können Sie für einen Flug nach Spanien einchecken.', 'richtig',
            'Les guichets 10 à 15 sont pour les vols vers l’Espagne et le Portugal : le guichet 12 en fait partie.'),
          richtigFalsch('q4', 'Schild 4 · Heute holen Sie Ihr Mietauto am Bahnhof ab.', 'falsch',
            'L’agence de la gare est fermée aujourd’hui : la voiture est à prendre « im Büro am Flughafen ».'),
          richtigFalsch('q5', 'Schild 5 · Ein Stadtplan kostet in der Tourist-Information nichts.', 'richtig',
            '« Stadtpläne gratis! »'),
        ],
        placements: SCHILDER.map((schild, index) => support(k('lesen', 3, schild.key), { questionId: `q${index + 1}`, caption: `Schild ${index + 1}` })),
      },
    ] }),
    epreuve('hoeren', { parts: [
      {
        teil: 1, title: 'Kurze Gespräche',
        lesson: { description: lignes(...GESPRAECHE.map(([, title]) => title.replace(/^Gespräch (\d) · /u, 'GESPRÄCH $1 · '))) },
        questions: [
          choice('q1', 'Was hat das Zimmer?', [['Einen Blick auf den See'], ['Einen Fernseher'], ['Ein großes Bad', true]],
            'La chambre donne sur la cour, sans vue sur le lac ; pas de télévision dans les chambres, mais « ein großes Bad ».'),
          choice('q2', 'Was kauft die Frau?', [['Den kleinen Plan für 2,50 Euro', true], ['Den großen Plan für 7,90 Euro'], ['Den kleinen Plan für 5,20 Euro']],
            'Elle ne reste que deux jours : « Der kleine ist genug, den nehme ich. » Le petit plan coûte « zwei Euro fünfzig ».'),
          choice('q3', 'Wie viel bezahlt der Mann?', [['12 Euro'], ['24 Euro'], ['20 Euro', true]],
            'Il loue la barque pour deux heures : « zwei Stunden zwanzig Euro ». 24 euros serait deux fois le prix d’une heure.'),
          choice('q4', 'Wo steht Henriks Zelt?', [['Direkt am See'], ['Neben den Duschen', true], ['Unter dem großen Baum']],
            'Henrik : « Mein Zelt steht ganz hinten, neben den Duschen. » La tente au bord du lac, sous l’arbre, est celle de Wiebke.'),
          choice('q5', 'Wann fährt die Frau zum Flughafen?', [['Um Viertel nach sieben', true], ['Um halb sieben'], ['Um neun Uhr']],
            'Le bus de 7 h 15 suffit (le trajet dure quarante minutes) : « dann nehme ich den ». 9 h, c’est l’heure du vol.'),
          choice('q6', 'Wohin gehen die beiden heute?', [['Ins Stadtmuseum'], ['Ins Kino'], ['Ins Aquarium', true]],
            'Le musée municipal est fermé le lundi : ils vont « ins Aquarium am Hafen ». Le cinéma, il ne veut pas : « Lieber nicht ».'),
        ],
        placements: hoerSupports(1, GESPRAECHE, 'Gespräch'),
      },
      {
        teil: 2, title: 'Durchsagen',
        lesson: { description: lignes(...DURCHSAGEN.map(([, title]) => title.replace(/^Durchsage (\d) · /u, 'DURCHSAGE $1 · '))) },
        questions: [
          richtigFalsch('q1', 'Hunde dürfen mit auf das Schiff.', 'falsch',
            '« Hunde sind auf dem Schiff leider nicht erlaubt. » Les vélos, eux, vont en bas.'),
          richtigFalsch('q2', 'Der Bus macht um 12 Uhr eine Pause.', 'richtig',
            '« Wir machen um zwölf Uhr eine Pause von zwanzig Minuten. »'),
          richtigFalsch('q3', 'Bei Regen ist das Konzert am Strand.', 'falsch',
            'Le concert est prévu sur la plage, mais « Bei Regen ist das Konzert im Restaurant ».'),
          richtigFalsch('q4', 'Die Stadtführung beginnt am Brunnen vor dem Rathaus.', 'richtig',
            '« Treffpunkt ist wie immer der Brunnen vor dem Rathaus. » Seule l’heure change (14 h au lieu de 15 h).'),
        ],
        placements: hoerSupports(2, DURCHSAGEN, 'Durchsage'),
      },
      {
        teil: 3, title: 'Nachrichten auf dem Anrufbeantworter',
        lesson: { description: lignes(...ANRUFE.map(([, title]) => title.replace(/^Nachricht (\d) · /u, 'NACHRICHT $1 · '))) },
        questions: [
          choice('q1', 'Was soll Frau Albrecht mitbringen?', [['Ihre Buchungsnummer', true], ['Handtücher'], ['Das Geld für das Zimmer']],
            '« Bitte bringen Sie Ihre Buchungsnummer mit. » L’hôtel fournit les serviettes ; on paie au départ.'),
          choice('q2', 'Wann kommt der Fernbus morgen an?', [['Um elf Uhr'], ['Um halb eins', true], ['Um halb zwölf']],
            '« nicht um elf an, sondern erst um halb eins » : à 12 h 30.'),
          choice('q3', 'Wo wartet Oskars Vater?', [['Am Ausgang'], ['Im Blumenladen'], ['Bei der Information', true]],
            'Il y a trop de monde à la sortie : « Wir sind bei der Information, gleich neben dem Blumenladen. »'),
          choice('q4', 'Wann fährt das Schiff zur Insel?', [['Am Donnerstag', true], ['Am Freitag'], ['Am Mittwoch']],
            '« nicht am Freitag, sondern schon am Donnerstag » : vendredi, il fera mauvais.'),
          choice('q5', 'Was bekommt Moritz von Tarek?', [['Seine Skier'], ['Seinen Rucksack', true], ['Seinen kleinen Koffer']],
            'Les skis de Tarek sont cassés ; il prête son grand sac à dos : « Ich bringe ihn dir morgen. »'),
        ],
        placements: hoerSupports(3, ANRUFE, 'Nachricht'),
      },
    ] }),
    epreuve('schreiben', { parts: [
      {
        teil: 1, title: 'Ein Formular für die Pension',
        lesson: { description: paragraphes(
          'Votre amie polonaise Marta Nowicka réserve une chambre pour ses vacances. Elle vous demande de compléter la fiche de la pension.',
          lignes('TEXT', MARTA),
          lignes('FORMULAR · PENSION SEEROSE · RESERVIERUNG', 'Name: Nowicka · Vorname: Marta', 'Wohnort: Posen', '(1) Land: …',
            '(2) Anreise am: …', '(3) Abreise am: …', '(4) Personen: …', '(5) Ankunft mit: Auto, Bahn oder Bus? …')) },
        mission: {
          criteria: adapte(GRILLES.a1.ecrit, {
            aufgabe: 'Tâche : les cinq informations sont justes, chacune dans le bon champ (pays, deux dates, quatre personnes, voiture)',
            wortschatz: 'Mots : informations recopiées sans faute (Polen, August, Auto)',
            strukturen: 'Forme : dates exactes, chaque réponse sur sa ligne, précédée du numéro du champ' }),
        },
        placements: [support(k('schreiben', 1, 'formular'))],
      },
      {
        teil: 2, title: 'Eine Nachricht an Ida',
        lesson: { description: lignes('Vous êtes en vacances au camping « Am Ufer », au bord du lac. Samedi, votre amie Ida vient vous voir.',
          'Écrivez-lui pour préparer sa visite.') },
        mission: {
          written: { prompt: 'Dans votre message, écrivez sur ces trois points : 1) le trajet : comment venir au camping (bus, bateau…) ? 2) une chose à '
            + 'apporter : laquelle ? 3) une activité pour dimanche : que faites-vous ensemble ?' },
          criteria: adapte(GRILLES.a1.ecrit, {
            aufgabe: 'Tâche : le trajet, la chose à apporter et l’activité proposée ; salutation et formule finale avec du' }),
        },
      },
    ] }),
    epreuve('sprechen', { parts: [
      {
        teil: 1, title: 'Sich vorstellen',
        lesson: { description: lignes('STICHWÖRTER', 'Name · Wohnort · Land · Sprachen · Alter · Hobby · Beruf') },
        placements: [support(k('sprechen', 1, 'pruefung'))],
      },
      {
        teil: 2, title: 'Fragen zum Thema Reisen',
        lesson: { description: lignes('THEMA · REISEN', 'Karte 1 · Meer', 'Karte 2 · Hotel', 'Karte 3 · Koffer', 'Karte 4 · Flugzeug',
          'Votre interlocuteur s’appelle Finn.') },
        mission: {
          criteria: adapte(GRILLES.a1.oral, { aufgabe: 'Tâche : quatre questions justes avec les cartes et une réponse complète à Finn' }),
        },
        placements: [support(k('sprechen', 2, 'finn')), support(k('sprechen', 2, 'karten'))],
      },
      {
        teil: 3, title: 'Bitten im Urlaub',
        lesson: { description: lignes('VOS CARTES', 'Karte 1 : un plan · Karte 2 : un appareil photo · Karte 3 : un parapluie · Karte 4 : une lampe de poche',
          'Votre interlocutrice s’appelle Nele. Vous êtes ensemble en vacances.') },
        mission: {
          criteria: adapte(GRILLES.a1.oral, { aufgabe: 'Tâche : quatre demandes polies avec les cartes et une réaction adaptée à la demande de Nele' }),
        },
        placements: [support(k('sprechen', 3, 'nele')), support(k('sprechen', 3, 'karten'))],
      },
    ] }),
  ],
  media: [
    ...SCHILDER.map((schild) => image(k('lesen', 3, schild.key), `Schild · ${schild.title}`, schild.alt,
      { layout: 'document', variant: 'sign', icon: schild.icon, title: schild.title, lines: schild.lines.map((text) => ({ text })), size: 34 })),
    ...hoerMedia(1, GESPRAECHE), ...hoerMedia(2, DURCHSAGEN), ...hoerMedia(3, ANRUFE),
    image(k('schreiben', 1, 'formular'), 'Formular · Pension Seerose, Reservierung',
      'Formulaire de réservation d’une pension : nom Nowicka, prénom Marta, ville Posen ; cinq cases vides numérotées : pays, date '
        + 'd’arrivée, date de départ, nombre de personnes, moyen de transport.', {
        layout: 'form', icon: 'hotel', title: 'Reservierung', subtitle: 'Pension Seerose · Seehausen',
        fields: [
          { label: 'Name', value: 'Nowicka' }, { label: 'Vorname', value: 'Marta' },
          { label: 'Wohnort', value: 'Posen' }, { label: 'Land', note: '1', value: null },
          { label: 'Anreise am', note: '2', value: null }, { label: 'Abreise am', note: '3', value: null },
          { label: 'Personen', note: '4', value: null }, { label: 'Ankunft mit: Auto, Bahn oder Bus?', note: '5', value: null },
        ], size: 25 }),
    son(k('sprechen', 1, 'pruefung'), 'Sich vorstellen · consigne de l’examinatrice', [
      ['sprecherin', 'Guten Morgen! Zuerst kommt Teil eins: Sie stellen sich vor.', 'Prüferin'], pause(1),
      ['sprecherin', 'Wie heißen Sie, und woher kommen Sie? In welcher Stadt leben Sie jetzt?', 'Prüferin'], pause(1),
      ['sprecherin', 'Welche Sprachen sprechen Sie, und wie alt sind Sie?', 'Prüferin'], pause(1),
      ['sprecherin', 'Was ist Ihr Beruf, und was machen Sie in Ihrer Freizeit? Sie können jetzt beginnen.', 'Prüferin'],
    ]),
    son(k('sprechen', 2, 'finn'), 'Fragen zum Thema Reisen · la question de Finn', [
      ['sprecherin', 'Teil zwei. Heute sprechen wir über das Thema Reisen. Finn hat zuerst eine Frage an Sie.', 'Prüferin'], pause(1),
      ['mann3', 'Hallo! Was machst du gern im Urlaub?', 'Finn'], pause(2),
      dit(['sprecherin', 'Danke. Jetzt sind Sie dran: Fragen Sie Finn etwas zu jeder Karte, zu Meer, Hotel, Koffer und Flugzeug. Antworten Sie danach auf Finns Frage.', 'Prüferin'], { Hotel: 'Hotell' }),
    ]),
    image(k('sprechen', 2, 'karten'), 'Karten · Thema Reisen',
      'Quatre cartes du thème « Reisen » : Meer (mer), Hotel (hôtel), Koffer (valise), Flugzeug (avion).', {
        layout: 'cards', size: 34, cards: [
          { icon: 'waves', title: 'Thema: Reisen', lines: [{ text: 'Meer' }] },
          { icon: 'hotel', title: 'Thema: Reisen', lines: [{ text: 'Hotel' }] },
          { icon: 'luggage', title: 'Thema: Reisen', lines: [{ text: 'Koffer' }] },
          { icon: 'plane', title: 'Thema: Reisen', lines: [{ text: 'Flugzeug' }] },
        ] }),
    son(k('sprechen', 3, 'nele'), 'Bitten im Urlaub · la demande de Nele', [
      ['sprecherin', 'Teil drei. Sie sind mit Nele im Urlaub. Nele möchte etwas von Ihnen. Hören Sie gut zu.', 'Prüferin'], pause(1),
      ['frau2', 'Ich möchte ein Eis kaufen, aber ich habe kein Geld dabei. Kannst du mir bitte fünf Euro geben?', 'Nele'], pause(2),
      ['sprecherin', 'Danke. Sie haben vier Karten: Bitten Sie Nele mit jeder Karte um etwas. Und reagieren Sie auf Neles Bitte.', 'Prüferin'],
    ]),
    image(k('sprechen', 3, 'karten'), 'Bildkarten · Bitten im Urlaub',
      'Quatre cartes illustrées : un plan (carte 1), un appareil photo (carte 2), un parapluie (carte 3), une lampe de poche (carte 4).', {
        layout: 'grid', items: [{ icon: 'map', label: 'Karte 1' }, { icon: 'camera', label: 'Karte 2' },
          { icon: 'umbrella', label: 'Karte 3' }, { icon: 'flashlight', label: 'Karte 4' }] }),
  ],
};

// Certification A1 · modèle 1 « In der Stadt » (lot R7, EVO-045). Format public des épreuves de type Goethe-Zertifikat A1,
// telc Deutsch A1, ÖSD A1 imité (nombre de parties, durées, types de tâches, barème) ; tous les textes, écoutes et tâches
// sont originaux, aucun sujet ni Modellsatz n'a été lu ni repris (décisions Q18 et Q23 du plan P2).
// Lesen 3 parties (15 items, 25 min) · Hören 3 parties (15 items, 20 min) · Schreiben formulaire et message (20 min) ·
// Sprechen se présenter, poser des questions, demander quelque chose (15 min, interaction simulée).
import {
  GRILLES, MENTION_CERTIFICATION, adapte, choice, epreuve, image, lignes, paragraphes, pause, richtigFalsch, son, support, thema,
} from '../../lib.mjs';

// --- Lesen ---------------------------------------------------------------------------------------------------------------

const MAIL_ELIF = ['Hallo Paula,', 'ich bin jetzt in Hamburg! Meine Wohnung ist klein, aber sehr schön: zwei Zimmer, eine Küche, ein Bad '
  + 'und ein Balkon. Der Bahnhof ist ganz nah. Am Montag beginnt mein Deutschkurs. Der Kurs ist von Montag bis Donnerstag, immer '
  + 'von neun bis zwölf Uhr. Am Freitag habe ich frei. Kommst du im Mai nach Hamburg? Dann zeige ich dir die Stadt.',
'Liebe Grüße', 'Elif'];
const BRIEF_NACHBARN = ['Liebe Nachbarn,', 'am Samstag, 14. Juni, feiern wir im Garten ein Sommerfest. Wir beginnen um 16 Uhr. Es gibt '
  + 'Kaffee, Kuchen und Musik. Bitte bringen Sie einen Salat oder etwas zu trinken mit. Kinder sind herzlich willkommen! Regnet es? '
  + 'Dann feiern wir im Café Linde, Gartenstraße 3.', 'Familie Brandt, 2. Stock'];

/** Schilder und Aushänge de la partie 3 : clé du média, titre, lignes, pictogramme, texte alternatif. */
const SCHILDER = [
  { key: 'a1-c1-lesen-3-baeckerei', title: 'Bäckerei Sommer', icon: 'croissant',
    lines: ['Wir machen Urlaub!', 'Vom 1. bis 15. August geschlossen.', 'Ab 16. August sind wir wieder für Sie da.'],
    alt: 'Affiche sur la porte de la boulangerie Sommer : fermée du 1er au 15 août pour les vacances, de nouveau ouverte à partir du 16 août.' },
  { key: 'a1-c1-lesen-3-praxis', title: 'Praxis Dr. Albers', icon: 'stethoscope',
    lines: ['Öffnungszeiten', 'Montag, Dienstag, Donnerstag: 8–12 Uhr und 15–18 Uhr', 'Mittwoch und Freitag: 8–12 Uhr'],
    alt: 'Plaque d’un cabinet médical : ouvert lundi, mardi et jeudi de 8 h à 12 h et de 15 h à 18 h ; mercredi et vendredi de 8 h à 12 h.' },
  { key: 'a1-c1-lesen-3-gleis', title: 'Gleis 3', icon: 'train-front',
    lines: ['Achtung!', 'Heute fährt der Zug nach München nicht von Gleis 3.', 'Bitte gehen Sie zu Gleis 5.'],
    alt: 'Panneau sur le quai 3 : aujourd’hui, le train pour Munich ne part pas du quai 3 ; il faut aller au quai 5.' },
  { key: 'a1-c1-lesen-3-kino', title: 'Kino Lumen', icon: 'ticket',
    lines: ['Dienstag ist Kinotag!', 'Alle Filme nur 5 Euro.', 'Mittwoch bis Montag: 9 Euro'],
    alt: 'Affiche du cinéma Lumen : le mardi, tous les films coûtent 5 euros ; du mercredi au lundi, 9 euros.' },
  { key: 'a1-c1-lesen-3-bibliothek', title: 'Stadtbibliothek', icon: 'library',
    lines: ['Liebe Besucher,', 'bitte hier nicht essen und nicht trinken.', 'Wasser in Flaschen ist erlaubt.'],
    alt: 'Panneau de la bibliothèque municipale : ne pas manger ni boire ici ; l’eau en bouteille est permise.' },
];
const schildText = (schild, index) => lignes(`SCHILD ${index + 1}`, `${schild.title} · ${schild.lines.join(' ')}`);

// --- Hören : scripts (le texte s'affiche après la réponse) -------------------------------------------------------------

const GESPRAECHE = [
  ['a1-c1-hoeren-1-film', 'Kurzes Gespräch 1 · Wann beginnt der Film?', [
    ['frau', 'Du, wann beginnt der Film heute Abend? Um acht?', 'Nora'], pause(0.5),
    ['mann', 'Nein, um acht Uhr essen wir noch zusammen im Restaurant. Der Film beginnt um halb zehn.', 'Felix'], pause(0.5),
    ['frau', 'Um halb zehn? Gut. Und nach dem Film fahren wir mit dem Taxi nach Hause.', 'Nora'],
  ]],
  ['a1-c1-hoeren-1-fahrkarte', 'Kurzes Gespräch 2 · Am Fahrkartenschalter', [
    ['mann2', 'Guten Tag. Eine Fahrkarte nach Bremen, bitte. Nur hin.', 'Kunde'], pause(0.5),
    ['frau2', 'Heute? Das macht zweiundzwanzig Euro.', 'Verkäuferin'], pause(0.5),
    ['mann2', 'Und hin und zurück? Was kostet das?', 'Kunde'], pause(0.5),
    ['frau2', 'Hin und zurück kostet vierzig Euro.', 'Verkäuferin'], pause(0.5),
    ['mann2', 'Hm. Am Sonntag fahre ich mit meinem Bruder im Auto zurück. Dann nur hin, bitte.', 'Kunde'],
  ]],
  ['a1-c1-hoeren-1-supermarkt', 'Kurzes Gespräch 3 · Wo ist der Supermarkt?', [
    ['frau3', 'Entschuldigung, gibt es hier einen Supermarkt?', 'Frau'], pause(0.5),
    ['mann3', 'Ja. Gehen Sie hier geradeaus bis zur Ampel. Dann links. Der Supermarkt ist gegenüber von der Post.', 'Mann'], pause(0.5),
    ['frau3', 'Also bis zur Ampel und dann links. Vielen Dank!', 'Frau'], pause(0.5),
    ['mann3', 'Bitte schön!', 'Mann'],
  ]],
  ['a1-c1-hoeren-1-termin', 'Kurzes Gespräch 4 · Ein Termin beim Arzt', [
    ['frau', 'Praxis Doktor Lenz, guten Tag.', 'Praxis'], pause(0.5),
    ['mann', 'Guten Tag, hier ist Marco Rossi. Ich habe Halsschmerzen. Ich brauche einen Termin, bitte.', 'Herr Rossi'], pause(0.5),
    ['frau', 'Heute geht es leider nicht. Geht es am Donnerstag um zehn Uhr?', 'Praxis'], pause(0.5),
    ['mann', 'Am Donnerstag arbeite ich. Haben Sie morgen einen Termin? Morgen ist Mittwoch.', 'Herr Rossi'], pause(0.5),
    ['frau', 'Ja, morgen um elf Uhr geht es.', 'Praxis'], pause(0.5),
    ['mann', 'Super, das passt. Vielen Dank!', 'Herr Rossi'],
  ]],
  ['a1-c1-hoeren-1-markt', 'Kurzes Gespräch 5 · Auf dem Markt', [
    ['mann2', 'Guten Tag! Was möchten Sie?', 'Verkäufer'], pause(0.5),
    ['frau', 'Ein Kilo Tomaten, bitte. Und haben Sie Kartoffeln?', 'Kundin'], pause(0.5),
    ['mann2', 'Kartoffeln haben wir heute leider nicht. Möchten Sie Äpfel? Die sind sehr gut.', 'Verkäufer'], pause(0.5),
    ['frau', 'Nein, danke. Äpfel habe ich zu Hause. Nur die Tomaten, bitte.', 'Kundin'],
  ]],
  ['a1-c1-hoeren-1-arbeit', 'Kurzes Gespräch 6 · Der Weg zur Arbeit', [
    ['frau2', 'Lukas, fährst du mit dem Bus zur Arbeit?', 'Kollegin'], pause(0.5),
    ['mann3', 'Nein, der Bus ist zu langsam. Und ein Auto habe ich nicht. Ich fahre jeden Tag mit dem Fahrrad.', 'Lukas'], pause(0.5),
    ['frau2', 'Auch im Winter?', 'Kollegin'], pause(0.5),
    ['mann3', 'Ja, auch im Winter!', 'Lukas'],
  ]],
];

const DURCHSAGEN = [
  ['a1-c1-hoeren-2-zug', 'Durchsage 1 · Am Bahnhof', [
    ['sprecherin', 'Achtung am Gleis sieben! Der Zug nach Hannover fährt heute nicht um zehn Uhr fünfzehn. '
      + 'Er fährt erst um zehn Uhr fünfunddreißig. Wir bitten um Entschuldigung.'],
  ]],
  ['a1-c1-hoeren-2-supermarkt', 'Durchsage 2 · Im Supermarkt', [
    ['sprecher', 'Liebe Kundinnen und Kunden! Heute besonders billig: Bananen, das Kilo nur ein Euro neunundzwanzig. '
      + 'Und frischer Fisch, zweihundert Gramm für nur drei Euro neunundneunzig.'],
  ]],
  ['a1-c1-hoeren-2-kaufhaus', 'Durchsage 3 · Im Kaufhaus', [
    ['sprecherin', 'Liebe Kundinnen und Kunden! Besuchen Sie unser Café im dritten Stock. Heute kosten ein Stück Apfelkuchen '
      + 'und ein Kaffee zusammen nur vier Euro. Das Café ist bis neunzehn Uhr geöffnet.'],
  ]],
  ['a1-c1-hoeren-2-wetter', 'Durchsage 4 · Das Wetter im Radio', [
    ['sprecher', 'Und jetzt das Wetter für morgen, Samstag. Am Vormittag regnet es noch. Am Nachmittag scheint dann die Sonne, '
      + 'und es wird warm: bis zu vierundzwanzig Grad.'],
  ]],
];

const ANRUFE = [
  ['a1-c1-hoeren-3-sabine', 'Nachricht 1 · Sabine ruft an', [
    ['frau3', 'Hallo Tom, hier ist Sabine. Wir gehen am Samstag nicht ins Kino, wir gehen schwimmen! Das Wetter ist so schön. '
      + 'Wir treffen uns um zwei Uhr am Schwimmbad, nicht bei mir. Bring bitte etwas zu trinken mit. Bis Samstag!', 'Sabine'],
  ]],
  ['a1-c1-hoeren-3-sofa', 'Nachricht 2 · Ein Möbelladen ruft an', [
    ['mann', 'Guten Tag, Frau Petrova, hier ist Möbel Berger. Ihr Sofa ist da! Wir bringen es am Freitag, am Vormittag. '
      + 'Am Nachmittag und am Samstag geht es leider nicht. Bis Freitag!', 'Möbel Berger'],
  ]],
  ['a1-c1-hoeren-3-lena', 'Nachricht 3 · Lena ruft ihren Vater an', [
    ['frau2', 'Hallo Papa, ich bin es, Lena. Mein Zug kommt heute nicht um sechs Uhr an, sondern erst um halb acht. '
      + 'Kannst du mich am Bahnhof abholen? Ich warte vor dem Bahnhof. Bis später!', 'Lena'],
  ]],
  ['a1-c1-hoeren-3-kurs', 'Nachricht 4 · Der Deutschlehrer ruft an', [
    ['mann2', 'Guten Tag, Frau Okafor, hier ist Thomas Weber vom Deutschkurs. Ich bin krank. Morgen ist leider kein Kurs. '
      + 'Wir machen am Montag weiter, wie immer um neun Uhr in Raum vier. Bis Montag!', 'Herr Weber'],
  ]],
  ['a1-c1-hoeren-3-bibliothek', 'Nachricht 5 · Die Bibliothek ruft an', [
    ['frau', 'Guten Tag, Herr Novak, hier ist die Stadtbibliothek. Ihre Bücher sind jetzt da. Sie können sie bis Freitag abholen. '
      + 'Wir sind von Montag bis Freitag von zehn bis achtzehn Uhr da.', 'Stadtbibliothek'],
  ]],
];

const hoerSupports = (list) => list.map(([key], index) => support(key, { questionId: `q${index + 1}` }));
const hoerMedia = (list) => list.map(([key, title, script]) => son(key, title, script));

// --- Schreiben -----------------------------------------------------------------------------------------------------------

const AHMAD = 'Ahmad Karimi ist 29 Jahre alt. Er kommt aus Afghanistan. Jetzt wohnt er mit seiner Frau und seinem Sohn in Köln, '
  + 'Bergstraße 12, 50739 Köln. Ahmad arbeitet als Fahrer bei einer Firma, immer am Nachmittag und am Abend. Er möchte einen '
  + 'Deutschkurs am Vormittag machen. Er spricht Dari und Englisch.';

// --- Sprechen ------------------------------------------------------------------------------------------------------------

const STICHWORTE = 'Name? · Alter? · Land? · Wohnort? · Sprachen? · Beruf? · Hobby?';

export default {
  model: 1,
  title: 'In der Stadt',
  objective: 'Modèle 1 « In der Stadt » : s’entraîner aux quatre épreuves d’une certification de niveau A1 (Lesen, Hören, '
    + `Schreiben, Sprechen), avec durées, barème et seuil indicatifs. ${MENTION_CERTIFICATION}`,
  passPercent: 60,
  sections: [
    epreuve('lesen', {
      minutes: 25,
      strategies: lignes(
        '• Lisez d’abord la consigne et les affirmations ou les situations : vous savez ce que vous cherchez.',
        '• Repérez les mots-clés (jour, heure, lieu, prix) et retrouvez-les dans le texte ; inutile de comprendre chaque mot.',
        '• Vrai ou faux : l’affirmation est fausse dès qu’un seul détail ne correspond pas (un autre jour, une autre heure).',
        '• Gérez le temps : environ 8 minutes par partie. Une question difficile ? Passez à la suivante et revenez-y à la fin.',
        '• Mots utiles des annonces : geöffnet, geschlossen, von … bis …, täglich, nur, ab, heute, Urlaub.'),
      parts: [
        {
          teil: 1, title: 'Zwei Nachrichten', estimatedMinutes: 8, tags: [thema('stadt'), thema('freizeit')],
          lesson: { description: paragraphes(
            'Lisez les deux textes. Les affirmations 1 à 5 sont-elles vraies (Richtig) ou fausses (Falsch) ?',
            lignes('TEXT 1 · E-MAIL', ...MAIL_ELIF),
            lignes('TEXT 2 · AUSHANG IM TREPPENHAUS', ...BRIEF_NACHBARN)) },
          questions: [
            richtigFalsch('q1', 'Text 1 · Elifs Wohnung hat zwei Zimmer und einen Balkon.', 'richtig',
              'Elif écrit : « zwei Zimmer, eine Küche, ein Bad und ein Balkon ». L’appartement est petit, mais il a bien deux pièces et un balcon.'),
            richtigFalsch('q2', 'Text 1 · Elif hat am Freitag Deutschkurs.', 'falsch',
              'Le cours a lieu « von Montag bis Donnerstag » ; Elif ajoute : « Am Freitag habe ich frei. »'),
            richtigFalsch('q3', 'Text 1 · Elif möchte Paula im Mai die Stadt zeigen.', 'richtig',
              'Elif demande « Kommst du im Mai nach Hamburg? » et propose : « Dann zeige ich dir die Stadt. »'),
            richtigFalsch('q4', 'Text 2 · Das Fest beginnt am Samstag um 14 Uhr.', 'falsch',
              'La fête est bien le samedi 14 juin, mais elle commence « um 16 Uhr ». Le nombre 14 est la date, pas l’heure.'),
            richtigFalsch('q5', 'Text 2 · Die Nachbarn können einen Salat zum Fest mitbringen.', 'richtig',
              'Familie Brandt écrit : « Bitte bringen Sie einen Salat oder etwas zu trinken mit. »'),
          ],
        },
        {
          teil: 2, title: 'Wo finden Sie Informationen?', estimatedMinutes: 9, tags: [thema('stadt'), thema('transports')],
          lesson: { description: lignes(
            'Lisez les situations 1 à 5 et les trois petites annonces de chaque situation.',
            'Où trouvez-vous l’information qui convient ? Choisissez a, b ou c.') },
          questions: [
            choice('q1', 'Sie möchten am Sonntag schwimmen gehen. Wo finden Sie Informationen?', [
              ['Schwimmbad Mitte · Montag bis Samstag 7–21 Uhr · Sonntag geschlossen'],
              ['Schwimmbad am See · täglich 9–20 Uhr, auch Samstag und Sonntag', true],
              ['Sportpark Nord · Fußball und Tennis · Sonntag 10–18 Uhr'],
            ], 'Seul le Schwimmbad am See est ouvert le dimanche (« täglich … auch Samstag und Sonntag »). Le Schwimmbad Mitte est fermé le dimanche ; le Sportpark ne propose pas la natation.'),
            choice('q2', 'Sie sind krank. Es ist Sonntag. Wo bekommen Sie heute Hilfe?', [
              ['Praxis Dr. Weber · Termine nur Montag bis Freitag, 8–12 Uhr'],
              ['Apotheke am Markt · Montag bis Samstag · Sonntag geschlossen'],
              ['Stadt-Apotheke · auch am Sonntag geöffnet: 10–18 Uhr', true],
            ], 'Le dimanche, seule la Stadt-Apotheke est ouverte (« auch am Sonntag geöffnet »). Le cabinet du docteur Weber ne reçoit que du lundi au vendredi.'),
            choice('q3', 'Sie möchten Deutsch lernen. Sie arbeiten von Montag bis Freitag bis 18 Uhr. Welcher Kurs passt?', [
              ['Deutschkurs A1 · Samstag · 10–14 Uhr', true],
              ['Deutschkurs A1 · Montag bis Freitag · 9–12 Uhr'],
              ['Englischkurs A1 · Samstag · 10–14 Uhr'],
            ], 'Vous travaillez en semaine : il faut un cours d’allemand le samedi. Le cours de 9 h à 12 h a lieu pendant votre travail ; l’autre cours du samedi est un cours d’anglais.'),
            choice('q4', 'Sie brauchen einen Tisch für Ihre Küche. Er muss billig sein. Welche Anzeige passt?', [
              ['Laden Krone · neue Tische aus Italien ab 199 Euro'],
              ['Verkaufe Tisch, weiß, zwei Jahre alt, nur 25 Euro', true],
              ['Verkaufe Sofa, blau, sehr schön, nur 40 Euro'],
            ], 'L’annonce « Verkaufe Tisch … nur 25 Euro » propose une table bon marché. Le magasin Krone vend des tables à partir de 199 euros ; la dernière annonce vend un canapé.'),
            choice('q5', 'Sie möchten am Samstag mit dem Zug von Köln nach Bonn fahren. Wo finden Sie Informationen?', [
              ['Bus 7 nach Bonn · Montag bis Freitag, alle 30 Minuten'],
              ['Zug nach Düsseldorf · Samstag und Sonntag, jede Stunde'],
              ['Zug nach Bonn · täglich, auch am Samstag, jede Stunde', true],
            ], 'Il faut un train pour Bonn qui roule le samedi : « Zug nach Bonn · täglich, auch am Samstag ». Le bus 7 ne circule pas le samedi ; l’autre train va à Düsseldorf.'),
          ],
        },
        {
          teil: 3, title: 'Schilder und Aushänge', estimatedMinutes: 8, tags: [thema('stadt'), thema('alltag')],
          lesson: { description: paragraphes(
            'Lisez les cinq panneaux et les affirmations. Vrai (Richtig) ou faux (Falsch) ?',
            ...SCHILDER.map(schildText)) },
          questions: [
            richtigFalsch('q1', 'Schild 1 · Sie können am 10. August bei der Bäckerei Sommer Brötchen kaufen.', 'falsch',
              'La boulangerie est fermée « vom 1. bis 15. August » : le 10 août, elle est fermée.'),
            richtigFalsch('q2', 'Schild 2 · Am Dienstagnachmittag ist die Praxis geöffnet.', 'richtig',
              'Le mardi, le cabinet est ouvert de 8 h à 12 h et de 15 h à 18 h. C’est le mercredi et le vendredi qu’il ferme à midi.'),
            richtigFalsch('q3', 'Schild 3 · Der Zug nach München fährt heute von Gleis 3.', 'falsch',
              'Le panneau dit : « Heute fährt der Zug nach München nicht von Gleis 3. Bitte gehen Sie zu Gleis 5. »'),
            richtigFalsch('q4', 'Schild 4 · Am Dienstag kostet ein Film im Kino Lumen 5 Euro.', 'richtig',
              '« Dienstag ist Kinotag! Alle Filme nur 5 Euro. » Les autres jours, le film coûte 9 euros.'),
            richtigFalsch('q5', 'Schild 5 · In der Bibliothek können Sie Kaffee trinken.', 'falsch',
              'On ne doit ni manger ni boire (« nicht essen und nicht trinken ») ; seule l’eau en bouteille est permise, pas le café.'),
          ],
          placements: SCHILDER.map((schild, index) => support(schild.key, { questionId: `q${index + 1}` })),
        },
      ],
    }),
    epreuve('hoeren', {
      minutes: 20,
      strategies: lignes(
        '• Avant chaque écoute, lisez la question et les trois réponses : vous savez quoi écouter (une heure, un prix, un lieu, un jour).',
        '• À l’examen, les parties 1 et 3 s’entendent deux fois, la partie 2 une seule fois : entraînez-vous à répondre après une écoute.',
        '• Attention aux pièges : on entend souvent deux heures ou deux prix ; la bonne réponse est la solution finalement choisie.',
        '• Retenez tout de suite les nombres et les jours, puis choisissez la réponse.',
        '• Gérez le temps : une question = une écoute courte ; ne restez pas bloqué, passez à la suivante.'),
      parts: [
        {
          teil: 1, title: 'Kurze Gespräche', estimatedMinutes: 7, tags: [thema('alltag'), thema('montants')],
          lesson: { description: lignes('Vous entendez six petites conversations. Pour chaque conversation, lisez la question, puis écoutez.',
            'Choisissez la bonne réponse : a, b ou c. À l’examen, vous entendez chaque conversation deux fois.') },
          questions: [
            choice('q1', 'Wann beginnt der Film?', [['Um 8.00 Uhr'], ['Um 9.30 Uhr', true], ['Um 10.30 Uhr']],
              'Felix dit : « Der Film beginnt um halb zehn », soit 9 h 30. À huit heures, ils mangent au restaurant.'),
            choice('q2', 'Wie viel bezahlt der Mann für die Fahrkarte?', [['22 Euro', true], ['40 Euro'], ['44 Euro']],
              'Il prend un aller simple (« Dann nur hin, bitte ») : 22 euros. L’aller-retour coûte 40 euros.'),
            choice('q3', 'Wo ist der Supermarkt?', [['An der Ampel rechts'], ['Gegenüber von der Post', true], ['Gleich hier links']],
              'L’homme explique : tout droit jusqu’au feu, puis à gauche ; « Der Supermarkt ist gegenüber von der Post. »'),
            choice('q4', 'Wann hat Herr Rossi einen Termin?', [['Heute'], ['Am Donnerstag'], ['Am Mittwoch', true]],
              'Jeudi, il travaille. Il prend le rendez-vous de demain, mercredi, à 11 heures (« Morgen ist Mittwoch »).'),
            choice('q5', 'Was kauft die Frau?', [['Tomaten', true], ['Kartoffeln'], ['Äpfel']],
              'Il n’y a pas de pommes de terre aujourd’hui, et elle refuse les pommes : « Nur die Tomaten, bitte. »'),
            choice('q6', 'Wie fährt Lukas zur Arbeit?', [['Mit dem Bus'], ['Mit dem Auto'], ['Mit dem Fahrrad', true]],
              'Lukas : « Ich fahre jeden Tag mit dem Fahrrad. » Le bus est trop lent et il n’a pas de voiture.'),
          ],
          placements: hoerSupports(GESPRAECHE),
        },
        {
          teil: 2, title: 'Durchsagen', estimatedMinutes: 5, tags: [thema('transports'), thema('montants')],
          lesson: { description: lignes('Vous entendez quatre annonces. Lisez d’abord l’affirmation, puis écoutez.',
            'Vrai (Richtig) ou faux (Falsch) ? À l’examen, vous entendez chaque annonce une seule fois.') },
          questions: [
            richtigFalsch('q1', 'Der Zug nach Hannover fährt heute um 10.15 Uhr.', 'falsch',
              'L’annonce dit : « Der Zug … fährt heute nicht um zehn Uhr fünfzehn. Er fährt erst um zehn Uhr fünfunddreißig. »'),
            richtigFalsch('q2', 'Ein Kilo Bananen kostet heute 1,29 Euro.', 'richtig',
              '« Bananen, das Kilo nur ein Euro neunundzwanzig. » Le prix de 3,99 euros est celui du poisson.'),
            richtigFalsch('q3', 'Das Café ist im dritten Stock.', 'richtig', '« Besuchen Sie unser Café im dritten Stock. »'),
            richtigFalsch('q4', 'Morgen regnet es den ganzen Tag.', 'falsch',
              'Il pleut seulement le matin : « Am Nachmittag scheint dann die Sonne. »'),
          ],
          placements: hoerSupports(DURCHSAGEN),
        },
        {
          teil: 3, title: 'Nachrichten am Telefon', estimatedMinutes: 8, tags: [thema('freizeit'), thema('familie')],
          lesson: { description: lignes('Vous entendez cinq messages sur un répondeur. Lisez la question, puis écoutez.',
            'Choisissez la bonne réponse : a, b ou c. À l’examen, vous entendez chaque message deux fois.') },
          questions: [
            choice('q1', 'Wo treffen sich Sabine und Tom?', [['Am Kino'], ['Am Schwimmbad', true], ['Bei Sabine']],
              '« Wir treffen uns um zwei Uhr am Schwimmbad, nicht bei mir. » Le cinéma est annulé.'),
            choice('q2', 'Wann bringt Möbel Berger das Sofa?', [['Am Freitagvormittag', true], ['Am Freitagnachmittag'], ['Am Samstagvormittag']],
              '« Wir bringen es am Freitag, am Vormittag. » L’après-midi et le samedi ne sont pas possibles.'),
            choice('q3', 'Wann kommt Lenas Zug an?', [['Um 6.00 Uhr'], ['Um 7.00 Uhr'], ['Um 7.30 Uhr', true]],
              'Le train n’arrive pas à six heures, « sondern erst um halb acht », soit 7 h 30.'),
            choice('q4', 'Was ist morgen?', [['Der Kurs ist in Raum vier.'], ['Es gibt keinen Kurs.', true], ['Der Kurs beginnt später.']],
              'Le professeur est malade : « Morgen ist leider kein Kurs. » Le cours reprend lundi, en salle quatre.'),
            choice('q5', 'Was kann Herr Novak in der Bibliothek machen?', [['Seine Bücher abholen', true], ['Neue Bücher kaufen'], ['Am Samstag lesen']],
              '« Ihre Bücher sind jetzt da. Sie können sie bis Freitag abholen. » On n’y achète pas de livres ; la bibliothèque est ouverte du lundi au vendredi.'),
          ],
          placements: hoerSupports(ANRUFE),
        },
      ],
    }),
    epreuve('schreiben', {
      minutes: 20,
      strategies: lignes(
        '• Teil 1 : lisez d’abord le texte, puis le formulaire. Cherchez chaque information manquante et recopiez-la sans faute (nom, nombre, code postal).',
        '• Écrivez une information par ligne, avec le numéro du champ : « 1. … ».',
        '• Teil 2 : traitez les trois points de la consigne, chacun rapporte des points ; une ou deux phrases simples par point suffisent.',
        '• Formules utiles : Liebe … / Lieber … (ami), Sehr geehrte Frau … (registre poli) ; Viele Grüße, Bis bald.',
        '• Gardez deux minutes pour relire : verbe en deuxième position, majuscule des noms, du ou Sie.'),
      parts: [
        {
          teil: 1, kind: 'mission', title: 'Ein Formular ausfüllen', estimatedMinutes: 8, maxPoints: 5, tags: [thema('zahlen'), thema('hallo')],
          lesson: { description: paragraphes(
            'Votre ami Ahmad Karimi veut s’inscrire à un cours d’allemand. Il ne parle pas encore bien allemand : vous remplissez le formulaire pour lui. Cinq informations manquent (1 à 5).',
            lignes('TEXT', AHMAD),
            lignes('FORMULAR · ANMELDUNG SPRACHSCHULE LINDENHOF', 'Name: Karimi · Vorname: Ahmad',
              '(1) Alter: …', '(2) Herkunftsland: …', 'Straße, Hausnummer: Bergstraße 12', '(3) Postleitzahl, Wohnort: …', '(4) Beruf: …',
              '(5) Kurszeit (Vormittag oder Abend): …', 'Sprachen: Dari, Englisch')) },
          mission: {
            oral: null,
            written: { prompt: 'Écrivez les cinq informations manquantes, une par ligne, avec le numéro du champ (par exemple « 1. … »).',
              maxChars: 300, minWords: 5 },
            checklist: ['J’ai écrit cinq informations, une par ligne, avec le numéro du champ.',
              'J’ai vérifié chaque information dans le texte (nombres, code postal, ville).',
              'J’ai écrit les noms avec une majuscule.'],
            criteria: adapte(GRILLES.a1.ecrit, {
              aufgabe: 'Tâche : les cinq informations sont justes et chacune est dans le bon champ',
              wortschatz: 'Mots : les informations sont recopiées sans faute (pays, ville, métier)',
              strukturen: 'Forme : nombres et code postal exacts, majuscules des noms, une information par champ' }),
          },
          placements: [support('a1-c1-schreiben-1-formular')],
        },
        {
          teil: 2, kind: 'mission', title: 'Eine Einladung schreiben', estimatedMinutes: 12, maxPoints: 10, tags: [thema('stadt'), thema('familie')],
          lesson: { description: lignes('Vous avez un nouvel appartement à Hambourg. Vous voulez fêter cela avec votre amie Julia.',
            'Vous lui écrivez un message.') },
          mission: {
            oral: null,
            written: { prompt: 'Écrivez un message d’environ 30 mots à Julia. Écrivez sur chaque point : '
              + '1) parlez de votre nouvel appartement ; 2) invitez Julia à une fête : jour et heure ; 3) demandez-lui d’apporter quelque chose.',
            maxChars: 600, minWords: 20 },
            checklist: ['Je commence par « Liebe Julia » et je termine par une salutation et mon prénom.',
              'Je dis quelque chose sur mon nouvel appartement.', 'J’écris le jour et l’heure de la fête.',
              'Je demande à Julia d’apporter quelque chose.'],
            criteria: adapte(GRILLES.a1.ecrit, {
              aufgabe: 'Tâche : appartement, invitation avec jour et heure, chose à apporter ; salutation et formule finale' }),
          },
        },
      ],
    }),
    epreuve('sprechen', {
      minutes: 15,
      strategies: lignes(
        '• Teil 1 : préparez quelques phrases à partir des mots-clés (Name, Alter, Land, Wohnort, Sprachen, Beruf, Hobby). Entraînez-vous à épeler votre nom et à dire un numéro chiffre par chiffre.',
        '• Teil 2 : un mot-clé = une question complète (« Wo kaufst du …? », « Kaufst du gern …? »). Répondez par une phrase entière.',
        '• Teil 3 : pour demander : « Kannst du mir bitte … geben? », « Können Sie bitte …? » ; pour réagir : « Ja, gern. Hier, bitte. », « Nein, leider nicht. ».',
        '• Vous n’avez pas compris ? « Wie bitte? Noch einmal, bitte. » Parlez lentement et clairement.',
        '• Dans l’application : écoutez d’abord le son en entier, puis enregistrez votre réponse en une seule fois.'),
      parts: [
        {
          teil: 1, kind: 'mission', title: 'Sich vorstellen', estimatedMinutes: 5, maxPoints: 3, tags: [thema('hallo'), thema('abc')],
          lesson: { description: paragraphes(
            'Écoutez l’examinatrice. Ensuite, enregistrez-vous : présentez-vous avec les mots-clés, épelez votre nom de famille et dites votre numéro de téléphone (vous pouvez inventer le numéro).',
            lignes('MOTS-CLÉS', STICHWORTE, 'Nachname buchstabieren · Telefonnummer')) },
          mission: {
            oral: { prompt: 'Présentez-vous en six à huit phrases à partir des mots-clés, épelez votre nom de famille, puis dites un numéro de téléphone.',
              maxSeconds: 90 },
            written: null,
            checklist: ['Je dis mon nom, mon âge, mon pays et ma ville.', 'Je parle de mes langues, de mon métier et d’un loisir.',
              'J’épelle mon nom de famille lettre par lettre.', 'Je dis un numéro de téléphone chiffre par chiffre.'],
            criteria: adapte(GRILLES.a1.oral, { aufgabe: 'Tâche : les sept mots-clés, le nom épelé et le numéro de téléphone' }),
          },
          placements: [support('a1-c1-sprechen-1-pruefung')],
        },
        {
          teil: 2, kind: 'mission', title: 'Fragen stellen und antworten', estimatedMinutes: 5, maxPoints: 6, tags: [thema('essen'), thema('stadt')],
          lesson: { description: paragraphes(
            'Thème : Einkaufen (faire les courses). Écoutez les deux questions de Daniel, votre interlocuteur. Ensuite, enregistrez-vous : répondez à ses deux questions, puis posez-lui deux questions avec vos cartes.',
            lignes('VOS CARTES', 'Thema: Einkaufen · Brot', 'Thema: Einkaufen · Supermarkt')) },
          mission: {
            oral: { prompt: 'Répondez aux deux questions de Daniel par des phrases complètes, puis posez-lui une question avec chacune de vos cartes (Brot, Supermarkt).',
              maxSeconds: 90 },
            written: null,
            checklist: ['Je réponds à la question « Wo kaufst du gern ein? ».', 'Je réponds à la question « Wann gehst du einkaufen? ».',
              'Je pose une question avec le mot « Brot ».', 'Je pose une question avec le mot « Supermarkt ».'],
            criteria: adapte(GRILLES.a1.oral, { aufgabe: 'Tâche : deux réponses complètes et deux questions justes avec les cartes' }),
          },
          placements: [support('a1-c1-sprechen-2-daniel'), support('a1-c1-sprechen-2-karten')],
        },
        {
          teil: 3, kind: 'mission', title: 'Um etwas bitten und reagieren', estimatedMinutes: 5, maxPoints: 6, tags: [thema('kurs')],
          lesson: { description: paragraphes(
            'Écoutez Sophie, votre interlocutrice : elle vous demande deux choses. Ensuite, enregistrez-vous : réagissez à ses deux demandes, puis demandez-lui quelque chose avec chacune de vos deux images.',
            lignes('VOS IMAGES', 'Karte 1 : un stylo · Karte 2 : un verre d’eau')) },
          mission: {
            oral: { prompt: 'Réagissez aux deux demandes de Sophie, puis formulez une demande polie pour chacune de vos deux images.',
              maxSeconds: 90 },
            written: null,
            checklist: ['Je réagis à la demande de dictionnaire (oui ou non, avec une phrase).',
              'Je réagis à la demande d’ouvrir la fenêtre.', 'Je demande un stylo poliment (bitte).', 'Je demande un verre d’eau poliment.'],
            criteria: adapte(GRILLES.a1.oral, { aufgabe: 'Tâche : deux réactions adaptées et deux demandes polies et compréhensibles' }),
          },
          placements: [support('a1-c1-sprechen-3-sophie'), support('a1-c1-sprechen-3-karten')],
        },
      ],
    }),
  ],
  media: [
    ...SCHILDER.map((schild) => image(schild.key, `Schild · ${schild.title}`, schild.alt,
      { layout: 'document', icon: schild.icon, title: schild.title, lines: schild.lines.map((text) => ({ text })), size: 34, center: true })),
    ...hoerMedia(GESPRAECHE), ...hoerMedia(DURCHSAGEN), ...hoerMedia(ANRUFE),
    image('a1-c1-schreiben-1-formular', 'Formular · Anmeldung Sprachschule Lindenhof',
      'Formulaire d’inscription à un cours d’allemand : nom Karimi, prénom Ahmad, rue Bergstraße 12, langues dari et anglais ; '
      + 'cinq cases vides numérotées : âge, pays d’origine, code postal et ville, métier, horaire du cours.', {
        layout: 'form', icon: 'clipboard-list', title: 'Anmeldung', subtitle: 'Sprachschule Lindenhof · Deutschkurs A1',
        fields: [
          { label: 'Name', value: 'Karimi' }, { label: 'Vorname', value: 'Ahmad' },
          { label: 'Alter', note: '1', value: null }, { label: 'Herkunftsland', note: '2', value: null },
          { label: 'Straße, Hausnummer', value: 'Bergstraße 12' }, { label: 'Postleitzahl, Wohnort', note: '3', value: null },
          { label: 'Beruf', note: '4', value: null }, { label: 'Kurszeit: Vormittag oder Abend?', note: '5', value: null },
          { label: 'Sprachen', value: 'Dari, Englisch', wide: true },
        ], size: 25 }),
    son('a1-c1-sprechen-1-pruefung', 'Sich vorstellen · consigne de l’examinatrice', [
      ['sprecherin', 'Guten Tag! Wir beginnen mit Teil eins. Bitte stellen Sie sich vor.', 'Prüferin'], pause(1),
      ['sprecherin', 'Sagen Sie bitte: Wie heißen Sie? Wie alt sind Sie? Woher kommen Sie? Wo wohnen Sie?', 'Prüferin'], pause(1),
      ['sprecherin', 'Welche Sprachen sprechen Sie? Was sind Sie von Beruf? Und was ist Ihr Hobby?', 'Prüferin'], pause(1.5),
      ['sprecherin', 'Danke. Buchstabieren Sie bitte Ihren Familiennamen.', 'Prüferin'], pause(1.5),
      ['sprecherin', 'Und zum Schluss: Wie ist Ihre Telefonnummer?', 'Prüferin'],
    ]),
    son('a1-c1-sprechen-2-daniel', 'Fragen stellen und antworten · les questions de Daniel', [
      ['sprecherin', 'Teil zwei. Das Thema ist: Einkaufen. Ihr Gesprächspartner heißt Daniel. Hören Sie seine Fragen und antworten Sie.', 'Prüferin'],
      pause(1),
      ['mann2', 'Wo kaufst du gern ein?', 'Daniel'], pause(3),
      ['mann2', 'Und wann gehst du einkaufen? Am Morgen oder am Abend?', 'Daniel'], pause(3),
      ['sprecherin', 'Danke. Jetzt fragen Sie Daniel. Ihre Karten sind: Brot und Supermarkt.', 'Prüferin'],
    ]),
    image('a1-c1-sprechen-2-karten', 'Karten · Thema Einkaufen',
      'Deux cartes du thème « Einkaufen » : la première porte le mot « Brot », la seconde le mot « Supermarkt ».', {
        layout: 'cards', size: 34, cards: [
          { icon: 'shopping-basket', title: 'Thema: Einkaufen', lines: [{ text: 'Brot' }] },
          { icon: 'shopping-cart', title: 'Thema: Einkaufen', lines: [{ text: 'Supermarkt' }] },
        ] }),
    son('a1-c1-sprechen-3-sophie', 'Um etwas bitten · les demandes de Sophie', [
      ['sprecherin', 'Teil drei. Ihre Gesprächspartnerin heißt Sophie. Sophie bittet Sie um etwas. Reagieren Sie bitte.', 'Prüferin'], pause(1),
      ['frau3', 'Kannst du mir bitte dein Wörterbuch geben?', 'Sophie'], pause(3),
      ['frau3', 'Es ist so warm hier. Kannst du bitte das Fenster aufmachen?', 'Sophie'], pause(3),
      ['sprecherin', 'Danke. Jetzt bitten Sie Sophie um etwas. Sehen Sie Ihre zwei Bilder an.', 'Prüferin'],
    ]),
    image('a1-c1-sprechen-3-karten', 'Bildkarten · Um etwas bitten',
      'Deux cartes illustrées : un stylo sur la carte 1, un verre d’eau sur la carte 2.', {
        layout: 'grid', items: [{ icon: 'pen', label: 'Karte 1' }, { icon: 'glass-water', label: 'Karte 2' }] }),
  ],
};

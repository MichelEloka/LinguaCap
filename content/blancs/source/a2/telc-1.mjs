// Examen blanc A2 · sujet 1 « Lernen und Weiterbildung » (lot R13, EVO-018 et EVO-020). Format de type Start Deutsch 2 /
// telc Deutsch A2 (content/blancs/formats.mjs) : Hören d'abord, puis Lesen et Schreiben dans un bloc de 50 minutes, puis
// Sprechen en binôme simulé (partenaire enregistrée). Structure imposée : _level.mjs (structures['telc-a2']) ; situations
// tirées de sujets[0].themes, sans thème ni texte des sujets de passage ni des modèles P2 (dejaPris). Textes, écoutes et
// tâches originaux, rédigés pour cet examen blanc : aucun sujet officiel, Modellsatz ni manuel lu ou repris.
import { GRILLES, adapte, choice, cles, epreuve, image, lignes, paragraphes, partagee, pause, richtigFalsch, son, support } from '../../lib.mjs';

const k = cles('a2', 1);

// --- Hören : scripts (transcriptions jamais servies) ---------------------------------------------------------------------

const ANSAGEN = [
  ['raum', 'Ansage 1 · Im Bildungszentrum', [
    ['sprecherin', 'Achtung, eine Information zum Kurs „Fotos bearbeiten am Computer“: Der Kurs '
      + 'ist heute nicht in Raum hundertvier, sondern in Raum zweihundertzehn im zweiten Stock. Der Aufzug ist leider kaputt. '
      + 'Bitte nehmen Sie die Treppe neben der Cafeteria.', 'Ansage'],
  ]],
  ['bibliothek', 'Ansage 2 · Ein Tipp im Radio', [
    ['sprecher', 'Ein Tipp aus der Stadtbibliothek: Ab Montag können alle Leserinnen und Leser mit ihrem Bibliotheksausweis '
      + 'kostenlos Online-Kurse machen, zum Beispiel Englisch, Fotografie oder Gitarre. Der Ausweis kostet weiterhin zehn Euro im '
      + 'Jahr, und auch die Öffnungszeiten bleiben gleich.', 'Radio'],
  ]],
  ['verkehr', 'Ansage 3 · Verkehr im Radio', [
    ['sprecherin', 'Und jetzt die Verkehrsinformationen: In der Gartenstraße gibt es bis Freitag eine Baustelle. Deshalb halten '
      + 'die Busse der Linie acht nicht an der Haltestelle „Bildungszentrum“. Bitte steigen Sie am Marktplatz aus. Zum '
      + 'Bildungszentrum gehen Sie dann noch etwa fünf Minuten.', 'Radio'],
  ]],
  ['mediathek', 'Ansage 4 · In der Mediathek', [
    ['sprecherin', 'Liebe Besucherinnen und Besucher, die Mediathek schließt in fünfzehn Minuten. Möchten Sie noch Bücher '
      + 'ausleihen? Dann kommen Sie bitte jetzt zur Ausleihe. Morgen öffnen wir nicht wie immer um zehn Uhr, sondern erst '
      + 'um dreizehn Uhr, denn am Vormittag haben wir eine Veranstaltung.', 'Ansage'],
  ]],
  ['infotag', 'Ansage 5 · Ein Termin im Radio', [
    ['sprecher', 'Sie möchten etwas Neues lernen? Am Samstag ist Infotag in der Volkshochschule. Von zehn bis sechzehn Uhr '
      + 'können Sie Kurse ansehen und mit den Kursleiterinnen und Kursleitern sprechen. Sie müssen sich nicht anmelden, kommen '
      + 'Sie einfach vorbei!', 'Radio'],
  ]],
];

const GESPRAECH = [k('hoeren', 2, 'pruefung'), 'Ein Gespräch · Dilara und Konstantin', [
  ['mann2', 'Hallo Dilara! Na, wie geht es dir? Bist du schon nervös wegen der Prüfung?', 'Konstantin'], pause(0.5),
  ['frau2', 'Hallo Konstantin! Ein bisschen schon. Die Prüfung ist ja in drei Wochen. Lesen und Hören finde ich okay, aber das '
    + 'Schreiben ist für mich wirklich schwer.', 'Dilara'], pause(0.5),
  ['mann2', 'Bei mir ist es das Sprechen. Im Kurs sage ich fast nie etwas. Sollen wir zusammen lernen? Marta und Rafael aus unserem Kurs möchten auch mitmachen.',
    'Konstantin'], pause(0.5),
  ['frau2', 'Gute Idee! Zu viert macht das mehr Spaß. Wann hast du denn Zeit?', 'Dilara'], pause(0.5),
  ['mann2', 'Ich arbeite jeden Tag bis vier. Am Dienstag oder am Donnerstag kann ich ab fünf.', 'Konstantin'], pause(0.5),
  ['frau2', 'Dienstags gehe ich immer zum Yoga, das geht leider nicht. Aber Donnerstag passt mir gut.', 'Dilara'], pause(0.5),
  ['mann2', 'Prima, dann Donnerstag um fünf. Und wo? Meine Wohnung ist leider sehr klein.', 'Konstantin'], pause(0.5),
  ['frau2', 'In der Mediathek kann man einen Gruppenraum reservieren. Das kostet nichts. Ich gehe morgen hin und frage.', 'Dilara'],
  pause(0.5),
  ['mann2', 'Super, die Mediathek ist ja gleich neben meiner Arbeit. Dann schreibe ich Marta und Rafael eine Nachricht. Ich habe auch ein Übungsbuch mit Prüfungsaufgaben, das '
    + 'bringe ich mit.', 'Konstantin'], pause(0.5),
  ['frau2', 'Toll, dann bis Donnerstag!', 'Dilara'],
]];

const ANRUFE = [
  ['spanisch', 'Nachricht 1 · Die Volkshochschule ruft an', [
    ['mann', 'Guten Tag, Frau Okafor, hier ist Bernd Schuster von der Volkshochschule. Ihr Spanischkurs am Mittwoch fällt leider '
      + 'aus, die Kursleiterin ist krank. Die Stunde ist dann am Freitag, zur gleichen Zeit. Wenn Sie am Freitag nicht können, '
      + 'rufen Sie mich bitte zurück.', 'Herr Schuster'],
  ]],
  ['englisch', 'Nachricht 2 · Henrike ruft Yasemin an', [
    ['frau3', 'Hallo Yasemin, hier ist Henrike aus dem Englischkurs. Hast du es schon gehört? Ab nächster Woche haben wir einen '
      + 'neuen Lehrer, Herrn Dorn. Er hat zehn Jahre in Kanada gelebt. Der Raum und die Uhrzeit bleiben aber gleich. Bis Montag!',
    'Henrike'],
  ]],
  ['schulung', 'Nachricht 3 · Eine Nachricht von der Arbeit', [
    ['frau', 'Guten Morgen, Herr Ivanov, hier ist Frau Reinholz aus der Personalabteilung. Ihre Schulung für das neue '
      + 'Kassensystem beginnt am Montag um acht Uhr. Bitte kommen Sie nicht ins Büro, sondern direkt in den Schulungsraum im '
      + 'Erdgeschoss. Und bringen Sie bitte einen Kugelschreiber mit.', 'Frau Reinholz'],
  ]],
  ['lerngruppe', 'Nachricht 4 · Carla ruft Emre an', [
    ['frau2', 'Hallo Emre, hier ist Carla. Heute treffen wir uns nicht in der Bibliothek, die ist geschlossen, sondern im Café '
      + 'neben der Schule. Bring bitte dein Heft mit den Notizen mit. Einen Laptop brauchst du nicht, ich habe meinen dabei.', 'Carla'],
  ]],
  ['abholen', 'Nachricht 5 · Die Bibliothek ruft an', [
    ['mann2', 'Guten Tag, hier ist die Stadtbibliothek. Das Wörterbuch für Deutsch und Arabisch, das Sie bestellt haben, ist '
      + 'jetzt da. Heute ist der zweite März. Sie können das Buch bis zum zwölften März abholen. Bringen Sie bitte Ihren '
      + 'Bibliotheksausweis mit.', 'Bibliothek'],
  ]],
];

/** Liste des documents d'une partie d'écoute (« ANSAGE 1 · Im Bildungszentrum »…). */
const titres = (list, label) => lignes(...list.map(([, title]) => title.replace(new RegExp(`^${label} (\\d) · `, 'u'), `${label.toUpperCase()} $1 · `)));
/** Un son par question ; légende « Ansage 1 »… ; clés k('hoeren', teil, suffixe). */
const hoerSupports = (teil, list, label) => list.map(([suffix], index) => support(k('hoeren', teil, suffix),
  { questionId: `q${index + 1}`, caption: `${label} ${index + 1}` }));
const hoerMedia = (teil, list) => list.map(([suffix, title, script]) => son(k('hoeren', teil, suffix), title, script));

// --- Lesen ---------------------------------------------------------------------------------------------------------------

const WEGWEISER = [
  'BILDUNGSZENTRUM AM STADTPARK · WEGWEISER',
  'Öffnungszeiten: Montag bis Freitag 8–21 Uhr, Samstag 9–14 Uhr',
  '4. Stock: Computerräume 401–404 · Kurse „Internet und Büro“ · Hilfe bei Lernprogrammen',
  '3. Stock: Sprachkurse in den Räumen 301–310 · Prüfungsbüro (Termine und Zeugnisse)',
  '2. Stock: Anmeldung · Kursberatung · Kasse · Fundbüro',
  '1. Stock: Mediathek · Lernzentrum mit Gruppenräumen und Einzelplätzen',
  'Erdgeschoss: Information · Cafeteria · Kinderbetreuung (Kinder von 2 bis 6 Jahren)',
  'Untergeschoss: Lehrküche für Kochkurse · Holzwerkstatt · Schließfächer',
];

const ARTIKEL = [
  'LOKALZEITUNG · MENSCHEN IN UNSEREM VIERTEL',
  'Mit 34 Jahren wieder in der Schule',
  'Tagsüber repariert Arash Nouri Autos, abends sitzt er im Klassenzimmer. Seit September geht der 34-Jährige dreimal pro Woche '
    + 'in die Abendschule in der Rosenstraße. Sein Ziel ist der Realschulabschluss. „In meiner Heimat musste ich schon mit fünfzehn '
    + 'arbeiten. Für die Schule hatte ich damals keine Zeit“, erzählt er.',
  'Vor sechs Jahren ist Arash nach Deutschland gekommen. Deutsch hat er zuerst in einem Kurs gelernt, später allein mit Büchern '
    + 'und Filmen. Leicht ist sein Alltag nicht: Der Unterricht dauert von 18 bis 21.30 Uhr, und am Wochenende lernt er oft mit '
    + 'zwei Freunden aus seiner Klasse. Am schwersten findet er Mathematik, am liebsten hat er Biologie.',
  'Seine Chefin in der Werkstatt hilft ihm: Freitags darf Arash schon um 15 Uhr nach Hause gehen. Nach dem Abschluss möchte er '
    + 'eine Ausbildung als Mechaniker machen. „Und vielleicht habe ich später einmal eine eigene Werkstatt“, sagt er.',
];

/** Petites annonces de la partie 3 (a à h) ; trois annonces ne conviennent à personne (d, f, g). */
const ANZEIGEN = [
  'Computer für Einsteiger: E-Mails schreiben, im Internet suchen, Fotos speichern. Montags 9–11 Uhr, 6 Wochen, 48 Euro. '
    + 'Volkshochschule, Raum 12.',
  'Italienisch für die Reise (für Anfänger): im Restaurant bestellen, nach dem Weg fragen, ein Hotelzimmer buchen. Dienstag '
    + 'und Donnerstag 18.30–20 Uhr, 10 Wochen, 140 Euro.',
  'Lerngruppe sucht Mitglieder! Wir lernen für die Deutschprüfung B1 im Juni. Treffen samstags um 10 Uhr in der Mediathek. '
    + 'Kostenlos. Telefon 0151 22039481.',
  'Online-Kurs „Tabellen leicht gemacht“: Lernen Sie zu Hause, wann Sie wollen. 8 Lektionen mit Videos, Hilfe per Chat. 29 Euro.',
  'Nachhilfe in Mathe und Deutsch für die Klassen 5 bis 10. Eine Studentin kommt zu Ihnen nach Hause. 15 Euro pro Stunde.',
  'Praktikum in unserer Bäckerei: zwei Wochen in den Sommerferien, Brot und Brötchen backen. Arbeitszeit 5–11 Uhr. Für '
    + 'Jugendliche ab 16 Jahren.',
  'Erste-Hilfe-Kurs am Wochenende: Samstag und Sonntag, 9–16 Uhr. Für den Führerschein oder den Beruf. 60 Euro, mit Bescheinigung.',
  'Sprachcafé in der Mediathek: jeden Mittwoch ab 17 Uhr Deutsch sprechen mit Muttersprachlern, bei Kaffee und Tee. Ohne '
    + 'Anmeldung, kostenlos.',
];
const LISTE = partagee(ANZEIGEN.map((_, index) => `Anzeige ${'abcdefgh'[index]}`));

// --- Schreiben -----------------------------------------------------------------------------------------------------------

const JOANNA = 'Joanna Nowak möchte im Herbst einen Computerkurs an der Volkshochschule machen. Sie ist am 3. Juli 1984 geboren '
  + 'und arbeitet als Kassiererin in einem Supermarkt. Am Vormittag hat sie keine Zeit, deshalb wählt sie den Abendkurs „Texte '
  + 'und Tabellen am Computer“ mit der Kursnummer 214B. Die Kursgebühr möchte sie nicht bar bezahlen, sondern überweisen. Bei '
  + 'Fragen soll die Volkshochschule sie anrufen, aber erst nach 18 Uhr. Ihre Handynummer ist 0162 7359048.';

// --- Sprechen ------------------------------------------------------------------------------------------------------------

const KARTEN = ['Schule', 'Sprachen', 'Kurs', 'Internet'];
const KALENDER = [
  ['9:00–12:00', 'Arbeit im Blumenladen'],
  ['12:00–13:00', 'frei'],
  ['13:00–15:30', 'Fahrradtour mit den Nachbarn'],
  ['15:30–18:30', 'frei'],
  ['ab 19:00', 'Geburtstagsessen bei Onkel Kurt'],
];

export default {
  sujet: 1,
  format: 'telc-a2',
  title: 'Lernen und Weiterbildung',
  description: 'Sujet 1 : cours à l’université populaire, médiathèque et cours en ligne, formation au travail, groupe d’étude, '
    + 'parcours scolaire et projets.',
  sections: [
    epreuve('hoeren', { parts: [
      {
        teil: 1, title: 'Ansagen und Informationen',
        lesson: { description: titres(ANSAGEN, 'Ansage') },
        questions: [
          choice('q1', 'Wo ist der Kurs „Fotos bearbeiten am Computer“ heute?', [['In Raum 104'], ['In Raum 210', true], ['In Raum 201']],
            '« nicht in Raum hundertvier, sondern in Raum zweihundertzehn » : aujourd’hui, le cours a lieu salle 210, au deuxième étage.'),
          choice('q2', 'Was ist in der Stadtbibliothek ab Montag neu?', [['Ein billigerer Ausweis'], ['Längere Öffnungszeiten'],
            ['Kostenlose Online-Kurse', true]],
            'Avec la carte de bibliothèque, on peut suivre gratuitement des cours en ligne. Le prix de la carte (10 euros par an) et '
              + 'les horaires ne changent pas.'),
          choice('q3', 'Wo halten die Busse der Linie 8 bis Freitag?', [['Am Marktplatz', true], ['Am Bildungszentrum'], ['In der Gartenstraße']],
            'À cause du chantier, les bus ne s’arrêtent pas à l’arrêt « Bildungszentrum » : « Bitte steigen Sie am Marktplatz aus. »'),
          choice('q4', 'Wann öffnet die Mediathek morgen?', [['Um 10 Uhr'], ['Um 13 Uhr', true], ['Um 15 Uhr']],
            '« nicht wie immer um zehn Uhr, sondern erst um dreizehn Uhr ». Les « fünfzehn Minuten » concernent la fermeture d’aujourd’hui.'),
          choice('q5', 'Was muss man für den Infotag tun?', [['Sich vorher anmelden'], ['Eine Eintrittskarte kaufen'], ['Einfach hingehen', true]],
            '« Sie müssen sich nicht anmelden, kommen Sie einfach vorbei! » : ni inscription ni billet, on vient directement.'),
        ],
        placements: hoerSupports(1, ANSAGEN, 'Ansage'),
      },
      {
        teil: 2, title: 'Zusammen lernen',
        lesson: { description: lignes('Dilara und Konstantin sind im selben Deutschkurs.', 'Sie sprechen über die Prüfung.') },
        questions: [
          richtigFalsch('q1', 'Dilara findet das Schreiben schwierig.', 'richtig',
            '« das Schreiben ist für mich wirklich schwer » ; la lecture et l’écoute, elle les trouve correctes (« okay »).'),
          richtigFalsch('q2', 'Die Prüfung ist nächste Woche.', 'falsch',
            'Dilara dit : « Die Prüfung ist ja in drei Wochen. » Ce n’est donc pas la semaine prochaine.'),
          richtigFalsch('q3', 'Die Lerngruppe trifft sich am Dienstag.', 'falsch',
            'Le mardi, Dilara va au yoga. Ils fixent la séance au jeudi à 17 h : « dann Donnerstag um fünf ».'),
          richtigFalsch('q4', 'Für den Gruppenraum in der Mediathek muss man nichts bezahlen.', 'richtig',
            'On peut réserver une salle de groupe à la médiathèque : « Das kostet nichts. »'),
          richtigFalsch('q5', 'Konstantin bringt ein Übungsbuch mit.', 'richtig',
            'Il a un livre d’exercices avec des sujets d’examen : « das bringe ich mit ».'),
        ],
        placements: [support(GESPRAECH[0])],
      },
      {
        teil: 3, title: 'Nachrichten am Telefon',
        lesson: { description: titres(ANRUFE, 'Nachricht') },
        questions: [
          choice('q1', 'Wann ist die nächste Spanischstunde?', [['Am Mittwoch'], ['Am Donnerstag'], ['Am Freitag', true]],
            'Le cours de mercredi est annulé (« fällt leider aus ») ; il a lieu vendredi, à la même heure.'),
          choice('q2', 'Was ist im Englischkurs neu?', [['Der Lehrer', true], ['Der Raum'], ['Die Uhrzeit']],
            '« Ab nächster Woche haben wir einen neuen Lehrer » ; la salle et l’heure ne changent pas (« bleiben aber gleich »).'),
          choice('q3', 'Wohin soll Herr Ivanov am Montag gehen?', [['Ins Büro'], ['In den Schulungsraum', true], ['In die Personalabteilung']],
            '« Bitte kommen Sie nicht ins Büro, sondern direkt in den Schulungsraum im Erdgeschoss. »'),
          choice('q4', 'Was soll Emre mitbringen?', [['Sein Heft', true], ['Seinen Laptop'], ['Sein Lehrbuch']],
            '« Bring bitte dein Heft mit den Notizen mit. » Il n’a pas besoin d’ordinateur : Carla apporte le sien.'),
          choice('q5', 'Bis wann kann man das Wörterbuch abholen?', [['Bis zum 2. März'], ['Bis zum 12. März', true], ['Bis zum 20. März']],
            'Aujourd’hui, c’est le 2 mars ; le dictionnaire attend à la bibliothèque « bis zum zwölften März ».'),
        ],
        placements: hoerSupports(3, ANRUFE, 'Nachricht'),
      },
    ] }),
    epreuve('lesen', { parts: [
      {
        teil: 1, title: 'Wegweiser im Bildungszentrum',
        lesson: { description: lignes(...WEGWEISER) },
        questions: [
          choice('q1', 'Sie möchten einen Deutschkurs machen. Sie wissen aber nicht, welcher Kurs zu Ihnen passt.',
            [['Erdgeschoss'], ['2. Stock', true], ['3. Stock']],
            'Le conseil pour choisir un cours (« Kursberatung ») est au 2e étage. Au 3e, il n’y a que les salles des cours de langue ; '
              + 'au rez-de-chaussée, l’accueil ne donne que des informations générales.'),
          choice('q2', 'Sie haben Ihre Prüfung bestanden und möchten Ihr Zeugnis abholen.', [['1. Stock'], ['2. Stock'], ['3. Stock', true]],
            'Le « Prüfungsbüro (Termine und Zeugnisse) », au 3e étage, remet les certificats de réussite.'),
          choice('q3', 'Ihr Sohn ist vier Jahre alt. Während Ihres Kurses soll jemand auf ihn aufpassen.',
            [['Erdgeschoss', true], ['1. Stock'], ['Untergeschoss']],
            'La garde d’enfants (« Kinderbetreuung », de 2 à 6 ans) se trouve au rez-de-chaussée.'),
          choice('q4', 'Sie möchten mit drei Freunden in Ruhe zusammen lernen.', [['1. Stock', true], ['4. Stock'], ['Erdgeschoss']],
            'Le centre d’apprentissage du 1er étage a des salles de groupe (« Gruppenräume »). La cafétéria du rez-de-chaussée n’est '
              + 'pas un endroit calme.'),
          choice('q5', 'Sie haben sich schon für einen Kochkurs angemeldet. Heute ist die erste Stunde.',
            [['Erdgeschoss'], ['2. Stock'], ['Untergeschoss', true]],
            'Les cours de cuisine ont lieu dans la « Lehrküche für Kochkurse », au sous-sol. Au 2e étage, on s’inscrit seulement, '
              + 'et l’inscription est déjà faite.'),
        ],
      },
      {
        teil: 2, title: 'Abends in die Schule',
        lesson: { description: paragraphes(...ARTIKEL) },
        questions: [
          richtigFalsch('q1', 'Arash Nouri geht nur am Wochenende zur Schule.', 'falsch',
            'Il va à l’école du soir « dreimal pro Woche » ; le week-end, il révise avec des amis de sa classe.'),
          richtigFalsch('q2', 'In seiner Heimat konnte Arash nicht lange zur Schule gehen.', 'richtig',
            'Il a dû travailler dès quinze ans : « Für die Schule hatte ich damals keine Zeit. »'),
          richtigFalsch('q3', 'Deutsch hat Arash nur in einem Kurs gelernt.', 'falsch',
            'Il a d’abord suivi un cours, puis il a appris seul, « mit Büchern und Filmen ».'),
          richtigFalsch('q4', 'Mathematik ist für Arash das schwierigste Fach.', 'richtig',
            '« Am schwersten findet er Mathematik » : c’est la matière la plus difficile pour lui ; il préfère la biologie.'),
          richtigFalsch('q5', 'Am Freitag arbeitet Arash länger als an anderen Tagen.', 'falsch',
            'Sa cheffe l’aide : le vendredi, il peut rentrer « schon um 15 Uhr », donc plus tôt, pas plus tard.'),
        ],
      },
      {
        teil: 3, title: 'Kurse und Angebote',
        lesson: { description: paragraphes(...ANZEIGEN.map((text, index) => lignes(`ANZEIGE ${'ABCDEFGH'[index]}`, text))) },
        sharedOptions: LISTE.sharedOptions,
        questions: [
          LISTE.question('q1', 'Person 1 · Wei möchte mit anderen Leuten Deutsch sprechen. Sie hat nur am Mittwochabend Zeit.', 'Anzeige h',
            'Le café des langues (h) a lieu chaque mercredi à partir de 17 h, sans inscription : on y parle allemand avec des germanophones.'),
          LISTE.question('q2', 'Person 2 · Herr Lenz ist 67 und hat zum ersten Mal einen Computer. Er möchte seinen Enkeln E-Mails schreiben.',
            'Anzeige a', 'Le cours a est fait pour les débutants (« für Einsteiger ») et apprend à écrire des e-mails, le lundi matin. '
              + 'Le cours en ligne d suppose de savoir déjà se servir d’un ordinateur.'),
          LISTE.question('q3', 'Person 3 · Familie Seidel sucht Hilfe für ihre Tochter. Sie ist in der 7. Klasse und hat Probleme in Mathe.',
            'Anzeige e', 'L’annonce e propose du soutien en maths pour les classes 5 à 10, à domicile.'),
          LISTE.question('q4', 'Person 4 · Frau Adeyemi fährt im Sommer nach Italien und möchte ein bisschen Italienisch lernen. Sie arbeitet '
            + 'jeden Tag bis 17 Uhr.', 'Anzeige b', 'Le cours b, pour débutants, prépare au voyage en Italie ; il a lieu le soir à 18 h 30, '
              + 'donc après son travail.'),
          LISTE.question('q5', 'Person 5 · Bogdan macht im Juni eine Deutschprüfung. Er möchte nicht allein lernen und hat wenig Geld.',
            'Anzeige c', 'Le groupe c prépare l’examen de juin, gratuitement. Le café des langues h est gratuit aussi, mais il ne prépare '
              + 'pas à un examen.'),
        ],
      },
      {
        skill: 'schreiben', teil: 1, title: 'Anmeldung zum Computerkurs',
        lesson: { description: paragraphes(
          'Votre voisine Joanna Nowak s’inscrit à un cours de l’université populaire. Elle vous demande de compléter sa demande d’inscription.',
          lignes('TEXT', JOANNA),
          lignes('FORMULAR · VOLKSHOCHSCHULE · KURSANMELDUNG', 'Name: Nowak · Vorname: Joanna', '(1) Geburtsdatum: …',
            '(2) Beruf: …', '(3) Kursnummer: …', '(4) Zahlung: bar / Überweisung', '(5) Telefon: …')) },
        mission: {
          criteria: adapte(GRILLES.a2.ecrit, {
            aufgabe: 'Tâche : les cinq informations sont justes, chacune dans son champ (naissance, métier, cours, virement, téléphone)',
            kohaerenz: 'Présentation : une réponse par ligne, précédée du numéro du champ',
            wortschatz: 'Mots : informations recopiées sans faute (Kassiererin, Überweisung)',
            strukturen: 'Exactitude : date de naissance, numéro du cours et numéro de téléphone recopiés sans erreur' }),
        },
        placements: [support(k('schreiben', 1, 'formular'))],
      },
      {
        skill: 'schreiben', teil: 2, title: 'Eine Nachricht an Ilja',
        lesson: { description: lignes('Vous préparez un examen avec un petit groupe d’étude. Samedi, vous ne pouvez pas venir à la séance '
          + 'chez Ilja.', 'Vous lui écrivez un message.') },
        mission: {
          written: { prompt: 'Écrivez à Ilja avec du. Traitez les trois points : 1) excusez-vous et dites pourquoi vous ne pouvez pas '
            + 'venir ; 2) proposez un autre jour pour réviser ensemble ; 3) demandez-lui de vous envoyer les exercices de samedi.' },
          criteria: adapte(GRILLES.a2.ecrit, {
            aufgabe: 'Tâche : excuse et raison, autre jour proposé, demande des exercices ; registre du, salutation et formule finale' }),
        },
      },
    ] }),
    epreuve('sprechen', { parts: [
      {
        teil: 1, title: 'Fragen zur Person',
        lesson: { description: lignes('Votre partenaire s’appelle Rebekka. Écoutez sa question, posez-lui ensuite une question avec '
          + 'chaque carte, puis répondez à sa question.', '', 'VOS CARTES · LERNEN', KARTEN.join(' · ')) },
        placements: [support(k('sprechen', 1, 'rebekka')), support(k('sprechen', 1, 'karten'))],
      },
      {
        teil: 2, title: 'Schule und Lernen',
        lesson: { description: lignes('THEMA · SCHULE UND LERNEN', 'Fragen zur Hilfe:',
          '• Wo und wie lange sind Sie zur Schule gegangen?', '• Was haben Sie gern gelernt, was nicht so gern?',
          '• Was möchten Sie in Zukunft noch lernen, und warum?') },
        mission: {
          criteria: adapte(GRILLES.a2.oral, {
            aufgabe: 'Tâche : l’école (où, combien de temps), ce que vous aimiez ou non, un projet d’apprentissage, avec des exemples' }),
        },
        placements: [support(k('sprechen', 2, 'rebekka'))],
      },
      {
        teil: 3, title: 'Eine Präsentation vorbereiten',
        lesson: { description: paragraphes(
          'Avec Rebekka, vous devez préparer une petite présentation pour votre cours d’allemand. Il vous faut environ deux heures, samedi.',
          lignes('VOTRE AGENDA · SAMSTAG', ...KALENDER.map(([zeit, termin]) => `${zeit}: ${termin}`))) },
        mission: {
          oral: { prompt: 'Regardez votre agenda et répondez aux propositions de Rebekka : dites si l’heure vous va ou non, et '
            + 'pourquoi. Quand l’heure est fixée, choisissez avec elle l’endroit du travail.' },
          criteria: adapte(GRILLES.a2.oral, {
            aufgabe: 'Tâche : réponses aux propositions avec une raison, moment commun trouvé (à partir de 16 h), accord sur le lieu' }),
        },
        placements: [support(k('sprechen', 3, 'rebekka')), support(k('sprechen', 3, 'kalender'))],
      },
    ] }),
  ],
  media: [
    ...hoerMedia(1, ANSAGEN), son(...GESPRAECH), ...hoerMedia(3, ANRUFE),
    image(k('schreiben', 1, 'formular'), 'Formular · Volkshochschule, Kursanmeldung',
      'Formulaire d’inscription de l’université populaire : nom Nowak, prénom Joanna ; cinq cases vides numérotées : date de '
        + 'naissance, métier, numéro du cours, paiement en espèces ou par virement, téléphone.', {
        layout: 'form', icon: 'graduation-cap', title: 'Kursanmeldung', subtitle: 'Volkshochschule · Herbstsemester',
        fields: [
          { label: 'Name', value: 'Nowak' }, { label: 'Vorname', value: 'Joanna' },
          { label: 'Geburtsdatum', note: '1', value: null }, { label: 'Beruf', note: '2', value: null },
          { label: 'Kursnummer', note: '3', value: null }, { label: 'Zahlung: bar / Überweisung', note: '4', value: null },
          { label: 'Telefon', note: '5', value: null, wide: true },
        ], size: 25 }),
    son(k('sprechen', 1, 'rebekka'), 'Fragen zur Person · la question de Rebekka', [
      ['sprecherin', 'Teil eins. Ihre Partnerin heißt Rebekka. Hören Sie zuerst ihre Frage.', 'Prüferin'], pause(1),
      ['frau', 'Ich habe eine Karte. Darauf steht: Zukunft. Also: Was möchtest du in fünf Jahren beruflich machen?', 'Rebekka'],
      pause(2),
      ['sprecherin', 'Danke. Stellen Sie Rebekka jetzt vier Fragen, eine mit jeder Karte: Schule, Sprachen, Kurs und Internet. '
        + 'Antworten Sie dann auf ihre Frage.', 'Prüferin'],
    ]),
    image(k('sprechen', 1, 'karten'), 'Karten · Lernen',
      'Quatre cartes du thème « Lernen » : Schule (école), Sprachen (langues), Kurs (cours), Internet.', {
        layout: 'cards', size: 30, cards: [
          { icon: 'school', title: 'Lernen', lines: [{ text: KARTEN[0] }] },
          { icon: 'languages', title: 'Lernen', lines: [{ text: KARTEN[1] }] },
          { icon: 'presentation', title: 'Lernen', lines: [{ text: KARTEN[2] }] },
          { icon: 'laptop', title: 'Lernen', lines: [{ text: KARTEN[3] }] },
        ] }),
    son(k('sprechen', 2, 'rebekka'), 'Schule und Lernen · la question de Rebekka', [
      ['sprecherin', 'Teil zwei. Das Thema ist: Schule und Lernen. Rebekka stellt Ihnen eine Frage. Erzählen Sie dann etwa '
        + 'eineinhalb Minuten.', 'Prüferin'], pause(1),
      ['frau', 'Erzähl doch mal: Wie war deine Schulzeit? Und was möchtest du in Zukunft noch lernen?', 'Rebekka'],
    ]),
    son(k('sprechen', 3, 'rebekka'), 'Eine Präsentation vorbereiten · les propositions de Rebekka', [
      ['sprecherin', 'Teil drei. Sie und Rebekka bereiten zusammen eine Präsentation für Ihren Deutschkurs vor. Sie brauchen dafür '
        + 'etwa zwei Stunden. Finden Sie einen Termin am Samstag.', 'Prüferin'], pause(1),
      ['frau', 'Hallo! Wann treffen wir uns am Samstag? Ich schlage zehn Uhr vor.', 'Rebekka'], pause(3),
      // say (synthèse seulement) : « Schade. » seul en tête de réplique sortait mal (« Fertig », « Scheide ») ; l'exclamation le rend net.
      ['frau', 'Schade. Und mittags, so um zwölf? Hast du da Zeit?', 'Rebekka', 'Schade! Und mittags, so um zwölf? Hast du da Zeit?'], pause(3),
      ['frau', 'Okay, eine Stunde ist zu kurz. Ab vier bin ich wieder zu Hause. Wie sieht es dann bei dir aus?', 'Rebekka'], pause(3),
      ['frau', 'Super. Und wo arbeiten wir? In der Mediathek oder bei mir?', 'Rebekka'],
    ]),
    image(k('sprechen', 3, 'kalender'), 'Mein Samstag · Termine',
      'Agenda du samedi en cinq lignes : travail chez le fleuriste de 9 h à 12 h ; libre de 12 h à 13 h ; balade à vélo avec les '
        + 'voisins de 13 h à 15 h 30 ; libre de 15 h 30 à 18 h 30 ; dîner d’anniversaire chez l’oncle Kurt à partir de 19 h.', {
        layout: 'table', icon: 'calendar-days', title: 'Mein Samstag', subtitle: 'Termine', columns: ['Uhrzeit', 'Was?'],
        rows: KALENDER, size: 28 }),
  ],
};

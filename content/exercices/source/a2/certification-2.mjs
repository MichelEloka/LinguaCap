// Certification A2 · modèle 2 « Reisen und Freizeit » (lot R7, EVO-045). Même format que le modèle 1 (Lesen 4 parties,
// 20 items, 30 min ; Hören 4 parties, 20 items, 30 min ; Schreiben 2 parties, 30 min ; Sprechen 3 parties, 15 min), même
// barème, thèmes différents. Tous les textes, écoutes et tâches sont originaux ; aucun sujet ni Modellsatz n'a été lu ni
// repris (décisions Q18 et Q23 du plan P2).
import {
  GRILLES, MENTION_CERTIFICATION, adapte, choice, epreuve, gram, image, lignes, paragraphes, pause, richtigFalsch, son, support, thema,
} from '../../lib.mjs';

// --- Lesen ---------------------------------------------------------------------------------------------------------------

const ARTIKEL = [
  'Viele Familien fahren in den Sommerferien mit dem Auto in den Urlaub. Familie Berger aus Freiburg hat es dieses Jahr anders '
    + 'gemacht: Die Eltern und ihre zwei Kinder, Lina (10) und Moritz (13), sind mit dem Fahrrad an den Bodensee gefahren. Für die '
    + '160 Kilometer haben sie vier Tage gebraucht. „Am ersten Tag hat es den ganzen Tag geregnet, und die Kinder wollten wieder '
    + 'nach Hause“, erzählt die Mutter, Katrin Berger. „Aber dann ist das Wetter besser geworden.“',
  'Am Abend haben sie auf Campingplätzen oder in kleinen Pensionen geschlafen. Das Gepäck war schwer, deshalb haben sie nur wenige '
    + 'Kleider mitgenommen. Am schönsten war für Moritz das Baden im See, für Lina das Eis jeden Tag. Zurück sind sie mit dem Zug '
    + 'gefahren. „Nächstes Jahr fahren wir wieder mit dem Rad“, sagt der Vater. „Dann vielleicht an die Ostsee.“',
];

/** Wegweiser d'un centre culturel (partie 2) : étage, salles, pictogramme. */
const WEGWEISER = [
  ['3. Stock', 'Kursräume: Malen, Fotografie, Nähen · Dachterrasse', 'palette'],
  ['2. Stock', 'Tanzsaal: Salsa, Hip-Hop, Tanzen für Senioren · Yoga', 'music'],
  ['1. Stock', 'Bibliothek: Bücher, Zeitungen, Filme · Computerraum mit Internet', 'library'],
  ['Erdgeschoss', 'Information · Anmeldung für alle Kurse · Konzertsaal', 'info'],
  ['Untergeschoss', 'Café „Mühlrad“ · Garderobe · Toiletten', 'coffee'],
];

const MAIL_NELE = ['Liebe Carla,', 'viele Grüße aus Salzburg! Ich bin seit Dienstag hier, zusammen mit meiner Schwester Jana. Die Reise mit '
  + 'dem Zug hat sieben Stunden gedauert, aber das war okay: Ich habe ein ganzes Buch gelesen. Unser Hotel liegt mitten in der '
  + 'Altstadt. Leider war unser erstes Zimmer direkt über einer Bar, und wir konnten nachts nicht schlafen. Zum Glück haben wir am '
  + 'nächsten Tag ein anderes Zimmer bekommen, zum Hof. Jetzt ist alles super!',
'Das Wetter ist nicht so gut, es regnet fast jeden Tag. Deshalb waren wir oft in Museen und Cafés. Morgen wollen wir aber auf '
  + 'einen Berg fahren, wenn es nicht regnet.',
'Ich komme am Sonntag um 18.40 Uhr am Hauptbahnhof an. Kannst du mich vielleicht abholen? Mein Koffer ist sehr schwer!',
'Liebe Grüße', 'Nele'];

const ANZEIGEN = [
  ['A', 'Fahrradverleih am Bahnhof: Stadträder und E-Bikes ab 12 Euro pro Tag. Täglich von 8 bis 20 Uhr geöffnet.'],
  ['B', 'Die „Wanderfreunde Nord“ suchen neue Mitglieder! Wir wandern jeden zweiten Sonntag in den Bergen. Alle sind willkommen.'],
  ['C', 'Ferienwohnung an der Nordsee: zwei Zimmer, für vier Personen, Haustiere erlaubt. Noch frei im Juli und im September.'],
  ['D', 'Kochkurs „Küche aus Italien“: Samstag von 10 bis 14 Uhr. Wir kochen zusammen ein Menü mit vier Gängen. 45 Euro.'],
  ['E', 'Ferienprogramm für Kinder von 6 bis 12 Jahren: Spiele, Ausflüge und Basteln, Montag bis Freitag, 8 bis 16 Uhr.'],
  ['F', 'Gitarrenunterricht für Anfänger und Fortgeschrittene, auch online. Die erste Stunde ist kostenlos!'],
];

// --- Hören ---------------------------------------------------------------------------------------------------------------

const ANSAGEN = [
  ['a2-c2-hoeren-1-gleis', 'Ansage 1 · Am Bahnhof', [
    ['sprecher', 'Achtung an Gleis vier: Der Regionalexpress nach Würzburg, Abfahrt zehn Uhr zwölf, fährt heute von Gleis sieben. '
      + 'Ich wiederhole: Der Regionalexpress nach Würzburg fährt heute von Gleis sieben.'],
  ]],
  ['a2-c2-hoeren-1-praxis', 'Ansage 2 · Am Telefon', [
    ['frau', 'Guten Tag, Sie sind verbunden mit der Praxis Dr. Seidel. Wir haben vom ersten bis zum vierzehnten August Urlaub. '
      + 'Wenn Sie schnell einen Arzt brauchen, gehen Sie bitte zu Dr. Petersen in der Bahnhofstraße zwölf. Ab dem fünfzehnten '
      + 'August sind wir wieder für Sie da.', 'Praxis Dr. Seidel'],
  ]],
  ['a2-c2-hoeren-1-wetter', 'Ansage 3 · Im Radio', [
    ['sprecherin', 'Und jetzt das Wetter für das Wochenende: Am Samstag bleibt es trocken, aber kühl, mit nur zwölf Grad. Am '
      + 'Sonntag scheint dann endlich die Sonne, und es wird warm, bis zu zwanzig Grad. Nur im Norden kann es am Abend regnen.'],
  ]],
  ['a2-c2-hoeren-1-flug', 'Ansage 4 · Nachricht von Ulla', [
    ['frau2', 'Hallo Kemal, hier ist Ulla. Ich habe gerade im Internet geschaut: Der Flug nach Lissabon ist im Mai viel zu teuer. '
      + 'Was meinst du, fliegen wir im Juni? Da kostet er nur hundertzwanzig Euro. Im Herbst habe ich leider keinen Urlaub. Ruf mich '
      + 'bitte heute Abend an!', 'Ulla'],
  ]],
  ['a2-c2-hoeren-1-museum', 'Ansage 5 · Im Museum', [
    ['sprecher', 'Liebe Besucherinnen und Besucher, das Museum schließt in fünfzehn Minuten. Bitte gehen Sie langsam zum Ausgang. '
      + 'Unser Café im Erdgeschoss ist heute noch bis neunzehn Uhr geöffnet. Morgen, am Montag, bleibt das Museum geschlossen.'],
  ]],
];

const HAMBURG = ['a2-c2-hoeren-2-hamburg', 'Gespräch · Eine Woche in Hamburg', [
  ['mann3', 'Hallo Sara! Du warst doch letzte Woche in Hamburg. Wie war es?', 'Tim'], pause(0.5),
  ['frau2', 'Super! Am Montag wollte ich eigentlich eine Hafenrundfahrt machen, aber es hat stark geregnet. Deshalb bin ich ins '
    + 'Museum gegangen.', 'Sara'], pause(0.5),
  ['mann3', 'Und die Hafenrundfahrt?', 'Tim'], pause(0.5),
  ['frau2', 'Die habe ich dann am Dienstag gemacht. Da war das Wetter wieder schön.', 'Sara'], pause(0.5),
  ['mann3', 'Warst du auch im Musical?', 'Tim'], pause(0.5),
  ['frau2', 'Nein, die Karten waren mir zu teuer. Aber am Mittwoch war ich auf einem Konzert im Park. Das war kostenlos!', 'Sara'],
  pause(0.5),
  ['mann3', 'Und am Donnerstag?', 'Tim'], pause(0.5),
  ['frau2', 'Am Donnerstag habe ich meine alte Freundin Birgit besucht. Sie wohnt jetzt in Hamburg. Wir haben zusammen gekocht.', 'Sara'],
  pause(0.5),
  ['mann3', 'Und Freitag war dein letzter Tag?', 'Tim'], pause(0.5),
  ['frau2', 'Ja. Am Vormittag habe ich noch Geschenke für meine Familie gekauft, und am Nachmittag bin ich mit dem Zug '
    + 'zurückgefahren.', 'Sara'], pause(0.5),
  ['mann3', 'Das klingt wirklich toll!', 'Tim'],
]];

const GESPRAECHE = [
  ['a2-c2-hoeren-3-fruehstueck', 'Gespräch 1 · Im Hotel', [
    ['mann', 'Guten Abend. Wann gibt es morgen Frühstück?', 'Gast'], pause(0.5),
    ['frau3', 'Von halb sieben bis zehn Uhr. Am Wochenende gibt es Frühstück bis elf Uhr.', 'Rezeption'], pause(0.5),
    ['mann', 'Morgen ist Samstag, oder? Prima, dann kann ich lange schlafen.', 'Gast'],
  ]],
  ['a2-c2-hoeren-3-fahrkarte', 'Gespräch 2 · Am Fahrkartenschalter', [
    ['frau2', 'Eine Fahrkarte nach Köln, bitte. Hin und zurück.', 'Kundin'], pause(0.5),
    ['mann2', 'Das kostet achtundfünfzig Euro. Sind Sie Studentin? Dann gibt es eine Ermäßigung.', 'Verkäufer'], pause(0.5),
    ['frau2', 'Ja, hier ist mein Studentenausweis.', 'Kundin'], pause(0.5),
    ['mann2', 'Gut, dann kostet die Fahrkarte nur neununddreißig Euro.', 'Verkäufer'],
  ]],
  ['a2-c2-hoeren-3-apotheke', 'Gespräch 3 · In der Apotheke', [
    ['frau', 'Wie oft muss ich die Tabletten nehmen?', 'Kundin'], pause(0.5),
    ['mann3', 'Dreimal am Tag, immer nach dem Essen. Und bitte nicht länger als fünf Tage.', 'Apotheker'], pause(0.5),
    ['frau', 'Gut, vielen Dank.', 'Kundin'],
  ]],
  ['a2-c2-hoeren-3-jacke', 'Gespräch 4 · Im Kleidergeschäft', [
    ['frau3', 'Entschuldigung, haben Sie diese Jacke auch in Größe achtunddreißig?', 'Kundin'], pause(0.5),
    ['frau', 'In Blau leider nicht mehr. Wir haben sie nur noch in Schwarz und in Rot.', 'Verkäuferin'], pause(0.5),
    ['frau3', 'Eine schwarze Jacke habe ich schon. Dann nehme ich die rote.', 'Kundin'],
  ]],
  ['a2-c2-hoeren-3-ferien', 'Gespräch 5 · Pläne für den Sommer', [
    ['mann2', 'Fahren wir im Sommer wieder an die Ostsee?', 'Mann'], pause(0.5),
    ['frau2', 'Ach nein, da waren wir schon dreimal. Ich möchte mal in die Berge.', 'Frau'], pause(0.5),
    ['mann2', 'In die Berge? Na gut. Aber nicht in die Schweiz, das ist zu teuer. Lieber nach Österreich.', 'Mann'], pause(0.5),
    ['frau2', 'Einverstanden!', 'Frau'],
  ]],
];

const INTERVIEW = ['a2-c2-hoeren-4-interview', 'Interview · Sport für alle', [
  ['sprecher', 'Heute ist Doris Engel bei uns. Frau Engel, Sie leiten jeden Mittwoch einen Lauftreff im Stadtpark. Seit wann laufen '
    + 'Sie?', 'Moderator'], pause(0.6),
  ['frau3', 'Ich habe erst mit fünfzig Jahren angefangen, also vor acht Jahren. Vorher habe ich nie Sport gemacht. Aber mein Arzt hat '
    + 'gesagt: Sie müssen mehr für Ihre Gesundheit tun.', 'Doris Engel'], pause(0.6),
  ['sprecher', 'Und war das am Anfang schwer?', 'Moderator'], pause(0.6),
  ['frau3', 'Sehr! In der ersten Woche konnte ich nur fünf Minuten laufen. Aber ich bin jeden zweiten Tag gelaufen, und nach drei '
    + 'Monaten habe ich schon dreißig Minuten geschafft.', 'Doris Engel'], pause(0.6),
  ['sprecher', 'Wer kommt zu Ihrem Lauftreff?', 'Moderator'], pause(0.6),
  ['frau3', 'Alle! Junge und alte Leute, Studenten, Rentner. Die jüngste Läuferin ist neunzehn, der älteste Läufer ist '
    + 'einundachtzig. Man muss nicht schnell sein: Wir laufen langsam und reden dabei.', 'Doris Engel'], pause(0.6),
  ['sprecher', 'Was kostet das?', 'Moderator'], pause(0.6),
  ['frau3', 'Nichts. Man muss sich auch nicht anmelden. Man kommt einfach am Mittwoch um achtzehn Uhr zum Eingang vom Stadtpark.',
    'Doris Engel'],
]];

// --- Sprechen ------------------------------------------------------------------------------------------------------------

const KALENDER = [
  ['8.00–13.00 Uhr', 'Arbeit'],
  ['13.00–14.30 Uhr', '–'],
  ['14.30–15.30 Uhr', 'Friseur'],
  ['15.30–17.00 Uhr', '–'],
  ['17.00–18.00 Uhr', 'Schwimmen mit Emma'],
  ['ab 19.00 Uhr', 'Geburtstagsparty bei Lea'],
];

export default {
  model: 2,
  title: 'Reisen und Freizeit',
  objective: 'Modèle 2 « Reisen und Freizeit » : s’entraîner aux quatre épreuves d’une certification de niveau A2 (Lesen, Hören, '
    + `Schreiben, Sprechen), avec durées, barème et seuil indicatifs. ${MENTION_CERTIFICATION}`,
  passPercent: 60,
  sections: [
    epreuve('lesen', {
      minutes: 30,
      strategies: lignes(
        '• Commencez par les questions : soulignez mentalement le mot important (qui ? quand ? pourquoi ? combien ?), puis cherchez-le dans le texte.',
        '• Les questions suivent l’ordre du texte : si vous ne trouvez pas une réponse, passez à la suivante et revenez-y à la fin.',
        '• Attention aux pièges : une réponse fausse reprend souvent un mot du texte (un âge, un lieu, un jour) dans une autre situation.',
        '• Teil 2 : le nom d’un étage ne suffit pas ; lisez toute la ligne (où s’inscrire, où acheter, où manger).',
        '• Teil 4 : vérifiez chaque détail de la situation (prix, jour, âge, animal) ; pour une personne, aucune annonce ne convient.',
        '• Gérez le temps : environ 7 à 8 minutes par partie, et 2 minutes à la fin pour vérifier.'),
      parts: [
        {
          teil: 1, title: 'Ein Zeitungsartikel', estimatedMinutes: 8, tags: [thema('reisen'), gram('perfekt-haben-sein')],
          lesson: { description: paragraphes(
            'Lisez l’article de journal, puis choisissez la bonne réponse : a, b ou c.',
            lignes('MIT DEM FAHRRAD AN DEN BODENSEE', 'Freiburg.'), ...ARTIKEL) },
          questions: [
            choice('q1', 'Wie ist Familie Berger an den Bodensee gefahren?', [['Mit dem Auto'], ['Mit dem Fahrrad', true], ['Mit dem Zug']],
              '« … sind mit dem Fahrrad an den Bodensee gefahren. » Le train, c’est pour le retour.'),
            choice('q2', 'Wie lange haben sie für den Weg gebraucht?', [['Vier Tage', true], ['Zehn Tage'], ['Dreizehn Tage']],
              '« Für die 160 Kilometer haben sie vier Tage gebraucht. » Dix et treize sont les âges des enfants.'),
            choice('q3', 'Was war am ersten Tag?', [['Die Kinder waren krank.'], ['Die Fahrräder waren kaputt.'], ['Das Wetter war schlecht.', true]],
              '« Am ersten Tag hat es den ganzen Tag geregnet » : il a plu toute la journée.'),
            choice('q4', 'Warum hatten sie nur wenige Kleider dabei?', [
              ['Sie konnten im Hotel waschen.'], ['Das Gepäck war schwer.', true], ['Es war sehr warm.'],
            ], '« Das Gepäck war schwer, deshalb haben sie nur wenige Kleider mitgenommen. » Deshalb introduit la conséquence.'),
            choice('q5', 'Was hat Lina am besten gefallen?', [['Das Eis', true], ['Das Baden im See'], ['Der Campingplatz']],
              '« Am schönsten war für Moritz das Baden im See, für Lina das Eis jeden Tag. » La baignade, c’est pour son frère.'),
          ],
          placements: [support('a2-c2-lesen-1-artikel')],
        },
        {
          teil: 2, title: 'Im Kulturzentrum', estimatedMinutes: 7, tags: [thema('verbes-prepositions'), gram('wechselpraepositionen-wo-wohin')],
          lesson: { description: paragraphes(
            'Vous êtes au centre culturel « Alte Mühle ». Lisez le panneau d’orientation et les situations 1 à 5. Où allez-vous ? Choisissez a, b ou c.',
            lignes('KULTURZENTRUM ALTE MÜHLE · WEGWEISER', ...WEGWEISER.map(([etage, text]) => `${etage}: ${text}`))) },
          questions: [
            choice('q1', 'Sie möchten einen Fotokurs machen und sich dafür anmelden.', [['3. Stock'], ['Erdgeschoss', true], ['1. Stock']],
              'On s’inscrit à tous les cours au rez-de-chaussée (« Anmeldung für alle Kurse »). Le cours de photo a lieu au 3e étage, mais on ne s’y inscrit pas.'),
            choice('q2', 'Sie möchten eine Zeitung lesen.', [['Untergeschoss'], ['2. Stock'], ['1. Stock', true]],
              'Les journaux sont à la bibliothèque, au 1er étage (« Bibliothek: Bücher, Zeitungen, Filme »).'),
            choice('q3', 'Ihre Mutter ist siebzig Jahre alt und möchte gern tanzen.', [['2. Stock', true], ['3. Stock'], ['Erdgeschoss']],
              'La salle de danse est au 2e étage, avec un cours « Tanzen für Senioren ».'),
            choice('q4', 'Sie haben Durst und möchten etwas trinken.', [['Erdgeschoss'], ['Untergeschoss', true], ['3. Stock']],
              'Le café « Mühlrad » est au sous-sol.'),
            choice('q5', 'Sie möchten lernen, wie man Kleidung selbst näht. Sie sind schon angemeldet.', [['1. Stock'], ['Erdgeschoss'], ['3. Stock', true]],
              'Vous êtes déjà inscrit : vous allez directement en salle de cours, au 3e étage (« Kursräume: … Nähen »).'),
          ],
          placements: [support('a2-c2-lesen-2-wegweiser')],
        },
        {
          teil: 3, title: 'Eine E-Mail', estimatedMinutes: 8, tags: [thema('reisen'), gram('connecteurs-weil-denn-deshalb-trotzdem')],
          lesson: { description: paragraphes(
            'Lisez le courriel de Nele à Carla, puis choisissez la bonne réponse : a, b ou c.', lignes(...MAIL_NELE)) },
          questions: [
            choice('q1', 'Mit wem ist Nele in Salzburg?', [['Mit ihrer Freundin Carla'], ['Mit ihrer Schwester', true], ['Mit ihrer Mutter']],
              '« … zusammen mit meiner Schwester Jana ». Carla est l’amie à qui elle écrit.'),
            choice('q2', 'Was hat Nele im Zug gemacht?', [['Sie hat gelesen.', true], ['Sie hat geschlafen.'], ['Sie hat gegessen.']],
              '« Ich habe ein ganzes Buch gelesen. » Elle n’a pas pu dormir, mais c’était à l’hôtel.'),
            choice('q3', 'Warum haben die beiden ein anderes Zimmer bekommen?', [
              ['Das Zimmer war zu klein.'], ['Das Zimmer war zu teuer.'], ['Es war nachts zu laut.', true],
            ], 'La première chambre était juste au-dessus d’un bar : « wir konnten nachts nicht schlafen ».'),
            choice('q4', 'Was haben Nele und Jana bei Regen oft gemacht?', [
              ['Sie sind im Hotel geblieben.'], ['Sie waren in Museen und Cafés.', true], ['Sie sind auf einen Berg gefahren.'],
            ], '« Deshalb waren wir oft in Museen und Cafés. » La montagne, c’est pour demain, s’il ne pleut pas.'),
            choice('q5', 'Was soll Carla am Sonntag machen?', [['Einen Koffer kaufen'], ['Nach Salzburg fahren'], ['Nele am Bahnhof abholen', true]],
              '« Ich komme am Sonntag um 18.40 Uhr am Hauptbahnhof an. Kannst du mich vielleicht abholen? »'),
          ],
        },
        {
          teil: 4, title: 'Anzeigen', estimatedMinutes: 7, tags: [thema('reisen'), thema('verbes-prepositions')],
          lesson: { description: paragraphes(
            'Cinq personnes cherchent quelque chose. Lisez les six annonces A à F. Quelle annonce convient à chaque personne ? Pour une personne, aucune annonce ne convient : choisissez alors « Keine Anzeige ».',
            ...ANZEIGEN.map(([letter, text]) => lignes(`ANZEIGE ${letter}`, text))) },
          questions: [
            choice('q1', 'Familie Okafor möchte im Juli eine Woche Urlaub am Meer machen. Ihr Hund soll mitkommen.', [
              ['Anzeige A'], ['Anzeige C', true], ['Anzeige D'], ['Keine Anzeige'],
            ], 'Annonce C : un logement de vacances au bord de la mer du Nord, libre en juillet, où les animaux sont acceptés (« Haustiere erlaubt »).'),
            choice('q2', 'Herr Reiter ist neu in der Stadt. Er möchte am Wochenende in der Natur sein und neue Leute kennenlernen.', [
              ['Anzeige B', true], ['Anzeige D'], ['Anzeige F'], ['Keine Anzeige'],
            ], 'Annonce B : un groupe de randonnée qui marche le dimanche en montagne et cherche de nouveaux membres.'),
            choice('q3', 'Frau Lund arbeitet im Sommer. Ihr Sohn ist acht Jahre alt und hat Ferien. Er soll am Tag nicht allein zu Hause sein.', [
              ['Anzeige A'], ['Anzeige B'], ['Anzeige E', true], ['Keine Anzeige'],
            ], 'Annonce E : un programme de vacances pour les enfants de 6 à 12 ans, du lundi au vendredi, de 8 h à 16 h.'),
            choice('q4', 'Ben möchte Klavier spielen lernen.', [
              ['Anzeige C'], ['Anzeige D'], ['Anzeige F'], ['Keine Anzeige', true],
            ], 'L’annonce F propose des cours de guitare, pas de piano : aucune annonce ne convient à Ben.'),
            choice('q5', 'Sara und Ali sind zwei Tage in der Stadt. Sie möchten sie mit dem Fahrrad ansehen, aber sie haben keine Fahrräder dabei.', [
              ['Anzeige A', true], ['Anzeige B'], ['Anzeige E'], ['Keine Anzeige'],
            ], 'Annonce A : une location de vélos à la gare, ouverte tous les jours.'),
          ],
        },
      ],
    }),
    epreuve('hoeren', {
      minutes: 30,
      strategies: lignes(
        '• Lisez la question avant d’écouter et cherchez ce qui change d’une réponse à l’autre : un jour, un prix, un lieu, une couleur.',
        '• À l’examen, les parties 1, 3 et 4 s’entendent deux fois, la partie 2 une seule fois : dans l’application, répondez après une écoute, puis vérifiez.',
        '• On entend souvent plusieurs informations : la première n’est pas toujours la bonne (« in Blau leider nicht mehr … dann nehme ich die rote »).',
        '• Teil 2 : notez rapidement un mot par jour pendant l’écoute ; les jours viennent dans l’ordre.',
        '• Teil 4 : lisez les cinq affirmations avant l’écoute ; elles suivent l’ordre de l’interview.'),
      parts: [
        {
          teil: 1, title: 'Ansagen und Nachrichten', estimatedMinutes: 8, tags: [thema('reisen'), gram('vor-seit-von-bis')],
          lesson: { description: lignes('Vous entendez cinq textes courts : annonces, message au téléphone, radio.',
            'Lisez la question, écoutez, puis choisissez la bonne réponse : a, b ou c. À l’examen, vous entendez chaque texte deux fois.') },
          questions: [
            choice('q1', 'Von welchem Gleis fährt heute der Zug nach Würzburg?', [['Gleis 4'], ['Gleis 7', true], ['Gleis 12']],
              '« … fährt heute von Gleis sieben. » L’annonce est faite sur le quai 4 ; 10 h 12 est l’heure du départ.'),
            choice('q2', 'Ab wann ist die Praxis wieder geöffnet?', [['Ab dem 1. August'], ['Ab dem 14. August'], ['Ab dem 15. August', true]],
              'Le cabinet est fermé du 1er au 14 août : « Ab dem fünfzehnten August sind wir wieder für Sie da. »'),
            choice('q3', 'Wie wird das Wetter am Sonntag?', [['Sonnig und warm', true], ['Kühl und trocken'], ['Regnerisch und kalt']],
              '« Am Sonntag scheint dann endlich die Sonne, und es wird warm. » Frais et sec, c’est samedi.'),
            choice('q4', 'Wann möchte Ulla nach Lissabon fliegen?', [['Im Mai'], ['Im Juni', true], ['Im Herbst']],
              'En mai, le vol est trop cher ; en automne, elle n’a pas de congés : « fliegen wir im Juni? »'),
            choice('q5', 'Was können die Besucher heute noch bis 19 Uhr machen?', [
              ['Die Ausstellung ansehen'], ['Karten für Montag kaufen'], ['Im Café etwas trinken', true],
            ], 'Le musée ferme dans quinze minutes et reste fermé lundi ; seul le café est ouvert « bis neunzehn Uhr ».'),
          ],
          placements: ANSAGEN.map(([key], index) => support(key, { questionId: `q${index + 1}` })),
        },
        {
          teil: 2, title: 'Eine Woche in Hamburg', estimatedMinutes: 7, tags: [thema('reisen'), gram('perfekt-haben-sein')],
          lesson: { description: lignes('Sara raconte à Tim sa semaine à Hambourg.',
            'Qu’a-t-elle fait chaque jour ? Lisez d’abord les questions, puis écoutez. À l’examen, vous entendez la conversation une seule fois.') },
          questions: [
            choice('q1', 'Was hat Sara am Montag gemacht?', [
              ['Sie hat eine Hafenrundfahrt gemacht.'], ['Sie ist ins Museum gegangen.', true], ['Sie ist im Hotel geblieben.'],
              ['Sie ist ins Musical gegangen.'],
            ], 'Elle voulait faire le tour du port, mais il pleuvait : « Deshalb bin ich ins Museum gegangen. »'),
            choice('q2', 'Was hat Sara am Dienstag gemacht?', [
              ['Sie hat eine Freundin besucht.'], ['Sie ist ins Museum gegangen.'], ['Sie hat Geschenke gekauft.'],
              ['Sie hat eine Hafenrundfahrt gemacht.', true],
            ], '« Die habe ich dann am Dienstag gemacht » : le tour du port, le mardi, quand il a fait beau.'),
            choice('q3', 'Was hat Sara am Mittwoch gemacht?', [
              ['Sie war auf einem Konzert.', true], ['Sie ist ins Musical gegangen.'], ['Sie ist Fahrrad gefahren.'],
              ['Sie hat eine Freundin besucht.'],
            ], 'Les billets de la comédie musicale étaient trop chers ; mercredi, elle était à un concert gratuit dans le parc.'),
            choice('q4', 'Was hat Sara am Donnerstag gemacht?', [
              ['Sie hat Geschenke gekauft.'], ['Sie ist ins Museum gegangen.'], ['Sie hat eine Freundin besucht.', true],
              ['Sie ist im Hotel geblieben.'],
            ], '« Am Donnerstag habe ich meine alte Freundin Birgit besucht. »'),
            choice('q5', 'Was hat Sara am Freitag gemacht?', [
              ['Sie ist ins Musical gegangen.'], ['Sie hat Geschenke gekauft.', true], ['Sie hat eine Hafenrundfahrt gemacht.'],
              ['Sie ist Fahrrad gefahren.'],
            ], 'Vendredi matin, elle a acheté des cadeaux pour sa famille, puis elle est rentrée en train.'),
          ],
          placements: [support(HAMBURG[0])],
        },
        {
          teil: 3, title: 'Kurze Gespräche', estimatedMinutes: 8, tags: [thema('reisen'), thema('einkaufen')],
          lesson: { description: lignes('Vous entendez cinq petites conversations. Lisez la question, puis écoutez.',
            'Choisissez la bonne réponse : a, b ou c. À l’examen, vous entendez chaque conversation deux fois.') },
          questions: [
            choice('q1', 'Bis wann gibt es morgen Frühstück?', [['Bis 6.30 Uhr'], ['Bis 10 Uhr'], ['Bis 11 Uhr', true]],
              'En semaine jusqu’à 10 h, le week-end jusqu’à 11 h ; demain, c’est samedi.'),
            choice('q2', 'Wie viel bezahlt die Frau für die Fahrkarte?', [['58 Euro'], ['39 Euro', true], ['29 Euro']],
              'Le prix normal est de 58 euros ; elle est étudiante : « dann kostet die Fahrkarte nur neununddreißig Euro ».'),
            choice('q3', 'Wie oft soll die Frau die Tabletten nehmen?', [['Dreimal am Tag', true], ['Fünfmal am Tag'], ['Einmal am Tag']],
              '« Dreimal am Tag, immer nach dem Essen. » Cinq, c’est le nombre de jours au maximum.'),
            choice('q4', 'Welche Jacke kauft die Frau?', [['Die blaue'], ['Die schwarze'], ['Die rote', true]],
              'Il n’y en a plus en bleu, et elle a déjà une veste noire : « Dann nehme ich die rote. »'),
            choice('q5', 'Wohin fahren die beiden im Sommer?', [['Nach Österreich', true], ['An die Ostsee'], ['In die Schweiz']],
              'Ils sont déjà allés trois fois à la Baltique, et la Suisse est trop chère : « Lieber nach Österreich. » – « Einverstanden! »'),
          ],
          placements: GESPRAECHE.map(([key], index) => support(key, { questionId: `q${index + 1}` })),
        },
        {
          teil: 4, title: 'Ein Interview im Radio', estimatedMinutes: 7, tags: [thema('gesundheit'), gram('praeteritum-modalverben-sein-haben')],
          lesson: { description: lignes('Vous entendez une interview à la radio. Lisez d’abord les affirmations 1 à 5.',
            'Vrai (Richtig) ou faux (Falsch) ? À l’examen, vous entendez l’interview deux fois.') },
          questions: [
            richtigFalsch('q1', 'Frau Engel macht schon seit ihrer Kindheit Sport.', 'falsch',
              'Elle a commencé à courir à cinquante ans : « Vorher habe ich nie Sport gemacht. »'),
            richtigFalsch('q2', 'Ihr Arzt hat gesagt, sie soll mehr für ihre Gesundheit tun.', 'richtig',
              '« … mein Arzt hat gesagt: Sie müssen mehr für Ihre Gesundheit tun. »'),
            richtigFalsch('q3', 'Am Anfang konnte sie nur kurz laufen.', 'richtig',
              '« In der ersten Woche konnte ich nur fünf Minuten laufen. »'),
            richtigFalsch('q4', 'Beim Lauftreff laufen alle sehr schnell.', 'falsch',
              '« Man muss nicht schnell sein: Wir laufen langsam und reden dabei. »'),
            richtigFalsch('q5', 'Man muss für den Lauftreff nichts bezahlen.', 'richtig',
              '« Was kostet das? » – « Nichts. » Il n’y a pas non plus d’inscription.'),
          ],
          placements: [support(INTERVIEW[0])],
        },
      ],
    }),
    epreuve('schreiben', {
      minutes: 30,
      strategies: lignes(
        '• Avant d’écrire, notez pour chacun des trois points deux ou trois mots allemands : c’est votre plan.',
        '• Registre : du, Liebe … / Hallo … et Viele Grüße pour une amie ; Sie, Sehr geehrte Frau … et Mit freundlichen Grüßen pour une enseignante ou une administration.',
        '• Pour raconter, utilisez le Perfekt (Ich habe … besucht, Wir sind … gefahren) ; pour expliquer, weil ou denn.',
        '• Gérez le temps : environ 12 minutes pour le message, 18 minutes pour le courriel, dont 3 minutes pour relire (verbe en 2e position, majuscules aux noms).',
        '• Formules utiles : Vielen Dank für …, Leider kann ich nicht kommen, weil …, Könnten Sie mir bitte sagen, …?'),
      parts: [
        {
          teil: 1, kind: 'mission', title: 'Eine kurze Nachricht schreiben', estimatedMinutes: 12, maxPoints: 10,
          tags: [thema('reisen'), gram('perfekt-haben-sein')],
          lesson: { description: lignes('Vous êtes en vacances. Votre voisine Anke arrose les plantes de votre appartement.',
            'Vous lui écrivez un SMS.') },
          mission: {
            oral: null,
            written: { prompt: 'Écrivez un message de 20 à 30 mots à Anke. Écrivez sur chaque point : '
              + '1) remerciez-la pour son aide ; 2) racontez vos vacances (temps, une activité) ; 3) dites quand vous rentrez.',
            maxChars: 500, minWords: 20 },
            checklist: ['Je commence par « Hallo Anke » ou « Liebe Anke » et je termine par une salutation.',
              'Je remercie Anke pour les plantes.', 'Je raconte mes vacances avec le temps et une activité (au Perfekt).',
              'Je donne le jour de mon retour.'],
            criteria: adapte(GRILLES.a2.ecrit, {
              aufgabe: 'Tâche : remerciement, récit des vacances, date de retour ; registre du, salutation et fin' }),
          },
        },
        {
          teil: 2, kind: 'mission', title: 'Eine E-Mail an die Kursleiterin', estimatedMinutes: 18, maxPoints: 10,
          tags: [thema('verbes-prepositions'), gram('demande-polie-koennte-waere')],
          lesson: { description: lignes('Votre professeure d’allemand, Frau Roth, organise samedi une excursion en montagne avec le cours.',
            'Vous ne pouvez pas venir. Vous lui écrivez un courriel.') },
          mission: {
            oral: null,
            written: { prompt: 'Écrivez un courriel d’environ 40 mots à Frau Roth (registre poli : Sie). Écrivez sur chaque point : '
              + '1) remerciez pour l’invitation et dites que vous ne pouvez pas venir ; 2) expliquez pourquoi ; '
              + '3) demandez s’il y aura une autre excursion plus tard.',
            maxChars: 800, minWords: 30 },
            checklist: ['Je commence par « Sehr geehrte Frau Roth » et je termine par « Mit freundlichen Grüßen » et mon nom.',
              'Je remercie pour l’invitation et je dis que je ne peux pas venir.', 'J’explique la raison (weil ou denn).',
              'Je pose poliment ma question sur une autre excursion.'],
            criteria: adapte(GRILLES.a2.ecrit, {
              aufgabe: 'Tâche : remerciement et refus, raison, question sur une autre excursion ; registre Sie et formules du courriel' }),
          },
        },
      ],
    }),
    epreuve('sprechen', {
      minutes: 15,
      strategies: lignes(
        '• Teil 1 : transformez chaque carte en vraie question (« Wann hast du Geburtstag? », « Reist du gern? ») ; répondez en deux phrases, pas en un mot.',
        '• Teil 2 : les quatre mots-clés sont votre plan ; racontez au Perfekt (« Ich bin nach … gefahren », « Wir haben … besucht ») et donnez un détail par point.',
        '• Teil 3 : regardez d’abord votre agenda ; refusez avec une raison (« Um halb drei geht es leider nicht, da bin ich beim Friseur ») et proposez autre chose.',
        '• Formules utiles : Wie wäre es um …? · Das passt mir gut. · Was meinst du? · Gute Idee, so machen wir es!',
        '• Dans l’application : écoutez d’abord le son en entier, puis enregistrez votre réponse en une seule fois, sans lire un texte écrit.'),
      parts: [
        {
          teil: 1, kind: 'mission', title: 'Fragen zur Person', estimatedMinutes: 4, maxPoints: 4, tags: [thema('beziehungen'), gram('registre-du-sie')],
          lesson: { description: paragraphes(
            'Écoutez Nadia, votre interlocutrice : elle vous pose quatre questions. Ensuite, enregistrez-vous : répondez à ses questions, puis posez-lui quatre questions avec vos cartes.',
            lignes('VOS CARTES', 'Geburtstag? · Reisen? · Lieblingsessen? · Sport?')) },
          mission: {
            oral: { prompt: 'Répondez aux quatre questions de Nadia, puis posez-lui une question avec chacune de vos quatre cartes.', maxSeconds: 150 },
            written: null,
            checklist: ['Je réponds aux quatre questions de Nadia par une ou deux phrases.', 'Je pose une question avec chaque carte (quatre questions).',
              'Je tutoie Nadia (du) du début à la fin.'],
            criteria: adapte(GRILLES.a2.oral, { aufgabe: 'Tâche : quatre réponses adaptées et quatre questions justes avec les cartes' }),
          },
          placements: [support('a2-c2-sprechen-1-nadia'), support('a2-c2-sprechen-1-karten')],
        },
        {
          teil: 2, kind: 'mission', title: 'Über sich sprechen', estimatedMinutes: 5, maxPoints: 8, tags: [thema('reisen'), gram('perfekt-haben-sein')],
          lesson: { description: paragraphes(
            'Écoutez l’examinatrice. Ensuite, enregistrez-vous : parlez de vos dernières vacances pendant une à deux minutes, à l’aide des quatre mots-clés, puis répondez à sa dernière question.',
            lignes('VOTRE CARTE · IHR LETZTER URLAUB', 'Wohin? · Mit wem? · Was gemacht? · Wetter?')) },
          mission: {
            oral: { prompt: 'Racontez vos dernières vacances à l’aide des quatre mots-clés, puis répondez à la question de l’examinatrice : où aimeriez-vous voyager un jour, et pourquoi ?',
              maxSeconds: 180 },
            written: null,
            checklist: ['Je parle des quatre mots-clés.', 'Je raconte au Perfekt avec des détails (un lieu, une activité, un souvenir).',
              'Je relie mes phrases (und, aber, denn, deshalb).', 'Je réponds à la dernière question avec une raison.'],
            criteria: adapte(GRILLES.a2.oral, { aufgabe: 'Tâche : les quatre mots-clés traités avec des détails, réponse à la question finale' }),
          },
          placements: [support('a2-c2-sprechen-2-pruefung'), support('a2-c2-sprechen-2-karte')],
        },
        {
          teil: 3, kind: 'mission', title: 'Gemeinsam etwas planen', estimatedMinutes: 6, maxPoints: 8, tags: [thema('beziehungen'), gram('vor-seit-von-bis')],
          lesson: { description: paragraphes(
            'Votre amie Lea fête son anniversaire vendredi soir. Lukas et vous voulez lui acheter un cadeau ensemble, vendredi après-midi (il faut environ une heure). Écoutez Lukas, votre interlocuteur. Ensuite, enregistrez-vous : regardez votre agenda, répondez à ses propositions, trouvez un moment libre pour vous deux, puis proposez un cadeau.',
            lignes('VOTRE AGENDA · FREITAG', ...KALENDER.map(([zeit, termin]) => `${zeit}: ${termin === '–' ? 'frei' : termin}`))) },
          mission: {
            oral: { prompt: 'Réagissez aux propositions de Lukas en vous servant de votre agenda, proposez un moment où vous êtes libres tous les deux, puis proposez un cadeau pour Lea.',
              maxSeconds: 180 },
            written: null,
            checklist: ['Je réponds à Lukas avec mon agenda (je peux, je ne peux pas, pourquoi).', 'Je propose un moment où nous sommes libres tous les deux.',
              'Je propose un cadeau et je dis pourquoi il plaira à Lea.', 'Je conclus : nous sommes d’accord.'],
            criteria: adapte(GRILLES.a2.oral, { aufgabe: 'Tâche : réactions aux propositions, moment commun trouvé, idée de cadeau' }),
          },
          placements: [support('a2-c2-sprechen-3-lukas'), support('a2-c2-sprechen-3-kalender')],
        },
      ],
    }),
  ],
  media: [
    image('a2-c2-lesen-1-artikel', 'Zeitungsartikel · Mit dem Fahrrad an den Bodensee',
      'Article de journal « Mit dem Fahrrad an den Bodensee » : une famille de Fribourg-en-Brisgau part en vacances à vélo.', {
        layout: 'article', kicker: 'Freiburg', title: 'Mit dem Fahrrad an den Bodensee', paragraphs: ARTIKEL, icon: 'bike' }),
    image('a2-c2-lesen-2-wegweiser', 'Wegweiser · Kulturzentrum Alte Mühle',
      'Panneau d’orientation d’un centre culturel sur cinq niveaux : salles de cours au 3e, danse au 2e, bibliothèque au 1er, '
      + 'information et inscriptions au rez-de-chaussée, café et vestiaire au sous-sol.', {
        layout: 'table', icon: 'signpost', title: 'Alte Mühle · Wegweiser', columns: ['Etage', 'Räume'],
        rows: WEGWEISER.map(([etage, text]) => [etage, text]), rowIcons: WEGWEISER.map(([, , icon]) => icon), size: 24 }),
    ...ANSAGEN.map(([key, title, script]) => son(key, title, script)),
    son(...HAMBURG),
    ...GESPRAECHE.map(([key, title, script]) => son(key, title, script)),
    son(...INTERVIEW),
    son('a2-c2-sprechen-1-nadia', 'Fragen zur Person · les questions de Nadia', [
      ['sprecherin', 'Teil eins. Ihre Gesprächspartnerin heißt Nadia. Sie stellt Ihnen vier Fragen. Antworten Sie bitte.', 'Prüferin'], pause(1),
      ['frau2', 'Wann stehst du am Morgen auf?', 'Nadia'], pause(3),
      ['frau2', 'Wie kommst du zur Arbeit oder zum Kurs?', 'Nadia'], pause(3),
      ['frau2', 'Was ist deine Lieblingsjahreszeit?', 'Nadia'], pause(3),
      ['frau2', 'Was hast du gestern Abend gemacht?', 'Nadia'], pause(3),
      ['sprecherin', 'Danke. Jetzt fragen Sie Nadia. Ihre Karten sind: Geburtstag, Reisen, Lieblingsessen und Sport.', 'Prüferin'],
    ]),
    image('a2-c2-sprechen-1-karten', 'Karten · Fragen zur Person',
      'Quatre cartes « Fragen zur Person » : Geburtstag, Reisen, Lieblingsessen, Sport.', {
        layout: 'cards', size: 30, cards: [
          { icon: 'cake', title: 'Fragen zur Person', lines: [{ text: 'Geburtstag?' }] },
          { icon: 'plane', title: 'Fragen zur Person', lines: [{ text: 'Reisen?' }] },
          { icon: 'utensils', title: 'Fragen zur Person', lines: [{ text: 'Lieblingsessen?' }] },
          { icon: 'dumbbell', title: 'Fragen zur Person', lines: [{ text: 'Sport?' }] },
        ] }),
    son('a2-c2-sprechen-2-pruefung', 'Über sich sprechen · consigne de l’examinatrice', [
      ['sprecherin', 'Teil zwei. Ihre Karte hat das Thema: Ihr letzter Urlaub. Erzählen Sie bitte von Ihrem letzten Urlaub.', 'Prüferin'],
      pause(1),
      ['sprecherin', 'Sprechen Sie über diese Punkte: Wohin sind Sie gefahren? Mit wem? Was haben Sie gemacht? Und wie war das Wetter?', 'Prüferin'],
      pause(1.5),
      ['sprecherin', 'Am Ende habe ich noch eine Frage: Wohin möchten Sie gern einmal reisen, und warum?', 'Prüferin'],
    ]),
    image('a2-c2-sprechen-2-karte', 'Karte · Ihr letzter Urlaub',
      'Carte « Ihr letzter Urlaub » avec quatre mots-clés : où, avec qui, ce que vous avez fait, le temps qu’il faisait.', {
        layout: 'document', icon: 'luggage', title: 'Ihr letzter Urlaub',
        lines: [{ text: 'Wohin?' }, { text: 'Mit wem?' }, { text: 'Was gemacht?' }, { text: 'Wetter?' }],
        size: 34, center: true }),
    son('a2-c2-sprechen-3-lukas', 'Gemeinsam etwas planen · les propositions de Lukas', [
      ['sprecherin', 'Teil drei. Ihre Freundin Lea hat am Freitag Geburtstag. Sie und Lukas möchten am Freitagnachmittag zusammen ein '
        + 'Geschenk kaufen. Finden Sie eine Zeit.', 'Prüferin'],
      pause(1),
      ['mann', 'Hallo! Lea hat ja am Freitag Geburtstag. Ich arbeite am Freitag bis zwei Uhr. Geht es bei dir um halb drei?', 'Lukas'],
      pause(3),
      ['mann', 'Schade. Ich habe bis fünf Uhr Zeit, dann muss ich zum Zahnarzt. Wann kannst du denn?', 'Lukas'], pause(3),
      ['mann', 'Gut. Und was schenken wir Lea? Sie liest gern und mag Pflanzen. Was meinst du?', 'Lukas'],
    ]),
    image('a2-c2-sprechen-3-kalender', 'Ihr Kalender · Freitag',
      'Votre agenda de vendredi : travail de 8 h à 13 h, libre de 13 h à 14 h 30, coiffeur de 14 h 30 à 15 h 30, libre de 15 h 30 à 17 h, '
      + 'piscine avec Emma de 17 h à 18 h, fête d’anniversaire chez Lea à partir de 19 h.', {
        layout: 'table', icon: 'calendar-days', title: 'Freitag', subtitle: 'Mein Kalender', columns: ['Zeit', 'Termin'],
        rows: KALENDER, size: 28 }),
  ],
};

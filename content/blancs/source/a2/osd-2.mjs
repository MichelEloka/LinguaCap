// Examen blanc A2 · sujet 2 « Natur, Wetter und Umwelt » (lot R16, EVO-018 et EVO-020), format de type ÖSD Zertifikat A2
// (ZA2) : Lesen (30 min, 2 tâches), Hören (ca. 15 min, 3 tâches), Schreiben (30 min, courriel personnel), Sprechen (ca. 10 min,
// 2 tâches, examinatrice simulée). Structure imposée par _level.mjs ; situations tirées de sujets[2].themes (prévisions et
// sortie au lac, tri des déchets, jardin sur le balcon, vélo et transports en commun, orage et route fermée, visite guidée en
// forêt). Textes, écoutes et tâches originaux : format public imité, aucun sujet officiel, Modellsatz ni manuel lu ou repris ;
// aucun thème, texte ni prénom de dejaPris. Lexique d'Autriche ou de Suisse dans cinq des neuf sons (Billett, Gehsteig, Velo,
// heuer et Paradeiser, Znüni et Velogeschäft) et dans la consigne orale (Jause), expliqué dans le corrigé ; la synthèse
// n'imite aucun accent. Sons : nombres, heures et prix écrits comme on les dit.
import { GRILLES, adapte, choice, cles, epreuve, image, lignes, paragraphes, partagee, pause, richtigFalsch, son, support } from '../../lib.mjs';

/**
 * Prononciation imposée d'une réplique (say, lue par la synthèse seulement ; texte, transcription et contrôles inchangés) :
 * chaque mot de « graphies » est remplacé par une graphie que la voix lit à la manière suisse (Velo : [v] et non [f]).
 */
const dit = ([voice, text, name], graphies) => [voice, text, name ?? '', Object.entries(graphies)
  .reduce((say, [mot, graphie]) => say.replace(new RegExp(`(?<!\\p{L})${mot}(?!\\p{L})`, 'gu'), graphie), text)];

const k = cles('a2', 2);

// --- Lesen ---------------------------------------------------------------------------------------------------------------

/** Textes courts de la partie 1, dans l'ordre (1 à 5). */
const MELDUNGEN = [
  'Bis Sonntag wird es jeden Tag über 30 Grad heiß. Ärztinnen und Ärzte raten: Trinken Sie viel Wasser und bleiben Sie mittags '
    + 'lieber im Schatten. Die Stadt stellt in den Parks zehn neue Trinkbrunnen auf. Dort gibt es kostenlos frisches Wasser.',
  'Ab 1. März holt die Stadt den Biomüll jede Woche ab, nicht mehr nur alle zwei Wochen. Bitte werfen Sie keine Plastiktüten in '
    + 'die braune Tonne. Papiertüten für Küchenabfälle bekommen Sie kostenlos im Rathaus.',
  'Am Samstag haben sechzig Freiwillige den Stadtpark aufgeräumt. In vier Stunden haben sie 35 Säcke Müll gesammelt: Flaschen, '
    + 'Dosen, Papier und sogar ein altes Fahrrad. Danach gab es für alle Helferinnen und Helfer eine warme Suppe.',
  'Nach dem Gewitter gestern Abend ist die Straße durch den Wald bis Freitag gesperrt, denn mehrere Bäume liegen auf der Fahrbahn. '
    + 'Autos müssen einen Umweg über die Autobahn fahren. Für Fußgänger und Radfahrer bleibt der Weg am Bach offen.',
  'Ab Juni fährt jeden Samstag und Sonntag ein Bus vom Bahnhof direkt zum See, von 8 bis 19 Uhr jede Stunde. Kinder unter 14 Jahren '
    + 'fahren gratis. Fahrräder kann man im Bus kostenlos mitnehmen.',
];
const TITEL = partagee(['Neue Regeln für den Biomüll', 'Der Stadtpark bleibt geschlossen', 'Am Wochenende mit dem Bus zum See',
  'Heiße Tage: Tipps gegen die Hitze', 'Straße nach dem Unwetter gesperrt', 'Neue Radwege in der Stadt',
  'Viele Helfer für einen sauberen Park']);

const ARTIKEL = [
  'Von Mai bis September bietet der Naturpark jeden Samstag eine besondere Führung an: Zwei Stunden lang geht die Försterin Agnes '
    + 'Kofler mit Besucherinnen und Besuchern durch den Wald. Treffpunkt ist um acht Uhr am Parkplatz beim Besucherzentrum. Die '
    + 'Führung kostet nichts. Man muss sich aber bis Donnerstag anmelden, denn es dürfen nur zwanzig Personen mitgehen.',
  'Am letzten Samstag waren viele Familien dabei. Zuerst hat Frau Kofler den Kindern gezeigt, wie man das Alter eines Baumes '
    + 'erkennt. Der älteste Baum auf dem Weg ist eine Eiche, über dreihundert Jahre alt. Danach haben alle am Bach ganz still '
    + 'gewartet, und wirklich: Nach zehn Minuten ist ein Reh aus dem Wald gekommen und hat getrunken. '
    + '„Früh am Morgen sieht man die meisten Tiere“, erklärt die Försterin. „Deshalb beginnen wir so früh.“',
  'Frau Kofler erzählt auch von den Problemen im Wald. Die Sommer sind oft sehr heiß und trocken, und viele Fichten werden krank. '
    + '„Wir pflanzen jetzt mehr Buchen und Eichen, denn diese Bäume brauchen weniger Wasser.“ Ein Problem ist auch der Müll: Jede '
    + 'Woche findet sie im Wald Flaschen und Plastiktüten. „Das ist gefährlich für die Tiere“, sagt sie.',
  'Wichtig für alle Gäste: Kinder ab sechs Jahren sind herzlich willkommen. Man soll feste Schuhe tragen und etwas zu trinken '
    + 'mitnehmen. Hunde dürfen mitkommen, aber sie müssen '
    + 'immer an der Leine bleiben. Bei Gewitter gibt es keine Führung. Informationen und Anmeldung im Besucherzentrum, täglich von '
    + '9 bis 17 Uhr.',
];

// --- Hören : scripts (transcriptions jamais servies) ---------------------------------------------------------------------

const DURCHSAGEN = [
  ['bahnhof', 'Durchsage 1 · Am Bahnhof', [
    ['sprecherin', 'Information zum Regionalzug um sechzehn Uhr zwölf: Wegen eines Baumes auf den Gleisen fällt dieser Zug heute '
      + 'aus. Ein Ersatzbus fährt um sechzehn Uhr zwanzig vor dem Bahnhof ab. Ihr Billett gilt auch im Bus.', 'Durchsage'],
  ]],
  ['schnee', 'Durchsage 2 · Im Radio', [
    ['sprecher', 'Eine Information der Stadt: Heute Nacht kommen bis zu zwanzig Zentimeter Neuschnee. Bitte räumen Sie morgen bis '
      + 'sieben Uhr früh den Schnee vom Gehsteig vor Ihrem Haus. Und parken Sie Ihr Auto nicht auf der Straße.', 'Radio'],
  ]],
  ['wertstoffhof', 'Durchsage 3 · Information der Stadt', [
    ['sprecherin', 'Liebe Bürgerinnen und Bürger, der Wertstoffhof ist am Samstag wegen Bauarbeiten geschlossen. Altes Glas, Papier '
      + 'und kaputte Elektrogeräte können Sie ab Montag wieder bringen, wie immer von acht bis achtzehn Uhr.', 'Durchsage'],
  ]],
  ['pfand', 'Durchsage 4 · Im Supermarkt', [
    ['sprecher', 'Liebe Kundinnen und Kunden, unser Automat für Pfandflaschen ist leider kaputt. Leere Flaschen nehmen wir heute an '
      + 'der Information beim Eingang zurück. Ab morgen funktioniert der Automat wieder. Wir danken für Ihr Verständnis!', 'Durchsage'],
  ]],
  ['schiff', 'Durchsage 5 · Auf dem Schiff', [
    dit(['sprecherin', 'Liebe Fahrgäste, heute ist der Wind sehr stark. Deshalb fährt unser Schiff nicht über den See, sondern nur bis '
      + 'zum Strandbad. Velos dürfen heute leider nicht mit auf das Schiff. Vielen Dank für Ihr Verständnis.', 'Durchsage'], { Velos: 'Wellos' }),
  ]],
];

const BALKON = [k('hoeren', 2, 'balkon'), 'Gespräch · Zwei Balkone', [
  ['mann2', 'Servus, Michaela! Wow, dein Balkon ist ja ein richtiger kleiner Garten!', 'Christoph'], pause(0.5),
  ['frau', 'Servus, Christoph! Ja, heuer habe ich zum ersten Mal Gemüse gepflanzt: Paradeiser, Salat und ein paar Kräuter.',
    'Michaela'], pause(0.5),
  ['mann2', 'Und, wachsen die Paradeiser gut? Ich habe es letztes Jahr auch probiert, aber mein Balkon hat fast keine Sonne.',
    'Christoph'], pause(0.5),
  ['frau', 'Meiner hat Sonne vom Morgen bis zum Abend. Das ist toll für die Pflanzen, aber im Sommer muss ich jeden Tag gießen.',
    'Michaela'], pause(0.5),
  ['mann2', 'Jeden Tag? Das ist aber viel Wasser!', 'Christoph'], pause(0.5),
  ['frau', 'Ich sammle das Regenwasser in einer alten Tonne. Wasser aus der Leitung brauche ich fast nie.', 'Michaela'], pause(0.5),
  ['mann2', 'Und welche Kräuter hast du da?', 'Christoph'], pause(0.5),
  ['frau', 'Basilikum, Schnittlauch und Minze. Aus der Minze mache ich Tee, der schmeckt im Sommer auch kalt sehr gut.', 'Michaela'],
  pause(0.5),
  ['mann2', 'Gute Idee. Und was machst du mit den Küchenabfällen? Kommen die in den Biomüll?', 'Christoph'], pause(0.5),
  ['frau', 'Nein, ich mache selbst Erde daraus, in einer kleinen Kiste auf dem Balkon. Das ist ganz einfach.', 'Michaela'], pause(0.5),
  ['mann2', 'Interessant! Du, ich fahre im August zwei Wochen ans Meer. Könntest du in der Zeit meine Blumen gießen?', 'Christoph'],
  pause(0.5),
  ['frau', 'Natürlich, gern. Gib mir einfach vorher deinen Schlüssel. Und als Dank kochst du mir im Herbst eine Suppe!', 'Michaela'],
  pause(0.5),
  ['mann2', 'Abgemacht!', 'Christoph'],
]];

const INTERVIEW = [k('hoeren', 3, 'interview'), 'Interview · Eine Hüttenwirtin erzählt', [
  ['sprecher', 'Grüezi und herzlich willkommen zu unserer Sendung über das Leben in den Bergen. Heute ist Corinne Gasser bei uns. '
    + 'Sie ist seit acht Jahren Hüttenwirtin, auf zweitausend Metern Höhe. Frau Gasser, wie beginnt Ihr Tag?', 'Moderator'], pause(0.6),
  ['frau3', 'Ich stehe jeden Morgen um fünf Uhr auf und backe zuerst Brot für den ganzen Tag. Um acht kommen schon die ersten '
    + 'Wanderer. Viele essen bei uns ein Znüni, also eine kleine Mahlzeit am Vormittag, zum Beispiel Brot mit Käse und dazu einen '
    + 'Kaffee.', 'Corinne Gasser'], pause(0.6),
  ['sprecher', 'Wie viele Gäste haben Sie denn?', 'Moderator'], pause(0.6),
  ['frau3', 'An einem schönen Samstag kommen bis zu zweihundert Wanderer vorbei. Und dreißig Gäste können bei uns übernachten.',
    'Corinne Gasser'], pause(0.6),
  ['sprecher', 'Zu Ihrer Hütte gibt es keine Straße. Wie kommen denn die Lebensmittel nach oben?', 'Moderator'], pause(0.6),
  ['frau3', 'Einmal pro Woche bringt ein Helikopter das Essen und die Getränke. Auf dem Rückweg nimmt er den Abfall mit ins Tal. Das '
    + 'ist teuer. Darum bitte ich alle Gäste: Nehmen Sie Ihren eigenen Abfall wieder mit nach Hause.', 'Corinne Gasser'], pause(0.6),
  ['sprecher', 'Ist das Wetter in den Bergen manchmal gefährlich?', 'Moderator'], pause(0.6),
  ['frau3', 'Ja, im Sommer gibt es am Nachmittag oft Gewitter. Ich sage den Wanderern immer: Gehen Sie früh am Morgen los, dann sind '
    + 'Sie vor dem Gewitter wieder im Tal.', 'Corinne Gasser'], pause(0.6),
  ['sprecher', 'Und was machen Sie im Winter?', 'Moderator'], pause(0.6),
  dit(['frau3', 'Von Oktober bis Juni ist die Hütte geschlossen. Dann wohne ich unten im Dorf und arbeite in einem Velogeschäft. Velos '
    + 'reparieren, das ist mein zweites Hobby! Aber im Juni freue ich mich immer sehr auf die Berge.', 'Corinne Gasser'],
  { Velogeschäft: 'Welogeschäft', Velos: 'Welos' }), pause(0.6),
  ['sprecher', 'Frau Gasser, vielen Dank für das Gespräch und eine schöne Saison!', 'Moderator'],
]];

/** Un son par question (« Durchsage 1 »…) ; un son unique est placé sur chaque question de sa partie. */
const hoerSupports = (teil, list, label) => list.map(([suffix], index) => support(k('hoeren', teil, suffix),
  { questionId: `q${index + 1}`, caption: `${label} ${index + 1}` }));
const aufJederFrage = (key, caption) => ['q1', 'q2', 'q3', 'q4', 'q5'].map((questionId) => support(key, { questionId, caption }));

// --- Schreiben und Sprechen ----------------------------------------------------------------------------------------------

const BERNADETTE = ['Hallo,', 'wie geht es dir? Unser Naturschutzverein plant für Samstag, den 14. Oktober, einen Aktionstag im '
  + 'Stadtwald: Am Vormittag pflanzen wir junge Bäume, am Nachmittag bauen wir Häuschen für Vögel. Am Abend grillen wir zusammen '
  + 'beim Waldspielplatz. Wir brauchen noch Helferinnen und Helfer! Hast du Lust mitzumachen? Du kannst gern auch jemanden mitbringen.',
'Liebe Grüße', 'Bernadette'];
const THEMEN = [['house', 'Wohnen'], ['users', 'Familie'], ['briefcase', 'Arbeit oder Schule'], ['trees', 'Freizeit'], ['languages', 'Sprachen']];
const PUNKTE = [['clock', 'Wann fahren wir los?', 'Uhrzeit'], ['map-pin', 'Wo treffen wir uns?', 'Treffpunkt'],
  ['backpack', 'Was nehmen wir mit?', 'Essen, Kleidung …'], ['train-front', 'Wie fahren wir hin?', 'Zug, Bus, Fahrrad …']];

export default {
  sujet: 2,
  format: 'osd-a2',
  title: 'Natur, Wetter und Umwelt',
  sections: [
    epreuve('lesen', { parts: [
      {
        teil: 1, title: 'Kurze Meldungen aus der Stadt',
        lesson: { description: paragraphes(...MELDUNGEN.map((text, index) => lignes(`TEXT ${index + 1}`, text))) },
        sharedOptions: TITEL.sharedOptions,
        questions: [
          TITEL.question('q1', 'Text 1 · Welche Überschrift passt?', 'Heiße Tage: Tipps gegen die Hitze',
            'Le texte annonce plus de 30 degrés jusqu’à dimanche et donne des conseils : boire beaucoup, rester à l’ombre à midi ; la ville installe aussi des fontaines.'),
          TITEL.question('q2', 'Text 2 · Welche Überschrift passt?', 'Neue Regeln für den Biomüll',
            'Les déchets bio sont ramassés chaque semaine à partir du 1er mars, et les sacs en plastique sont interdits dans la poubelle brune : ce sont de nouvelles règles.'),
          TITEL.question('q3', 'Text 3 · Welche Überschrift passt?', 'Viele Helfer für einen sauberen Park',
            'Soixante bénévoles (« Freiwillige ») ont nettoyé le parc et rempli 35 sacs. Le parc n’est pas fermé : le titre b ne convient pas.'),
          TITEL.question('q4', 'Text 4 · Welche Überschrift passt?', 'Straße nach dem Unwetter gesperrt',
            'Après l’orage (« Gewitter », un « Unwetter »), des arbres sont tombés sur la route : elle est fermée (« gesperrt ») jusqu’à vendredi.'),
          TITEL.question('q5', 'Text 5 · Welche Überschrift passt?', 'Am Wochenende mit dem Bus zum See',
            'Un bus relie la gare au lac le samedi et le dimanche. On peut y prendre son vélo, mais le texte ne parle pas de nouvelles pistes cyclables (titre f).'),
        ],
      },
      {
        teil: 2, title: 'Ein Artikel aus dem Naturpark',
        lesson: { description: paragraphes('MIT DER FÖRSTERIN DURCH DEN WALD', ...ARTIKEL) },
        questions: [
          choice('q1', 'Was muss man vor der Führung machen?', [
            ['Eine Karte im Besucherzentrum kaufen'], ['Sich bis Donnerstag anmelden', true], ['Um sieben Uhr am Parkplatz sein'],
          ], '« Man muss sich aber bis Donnerstag anmelden », car vingt personnes seulement peuvent venir. La visite est gratuite, et le rendez-vous est à huit heures.'),
          choice('q2', 'Was haben die Kinder zuerst gelernt?', [
            ['Wie man das Alter eines Baumes erkennt', true], ['Wie man junge Bäume im Wald richtig pflanzt'], ['Welche Tiere am Bach Wasser trinken'],
          ], '« Zuerst hat Frau Kofler den Kindern gezeigt, wie man das Alter eines Baumes erkennt. » Le chevreuil au ruisseau vient ensuite ; il n’y a pas eu de plantation.'),
          choice('q3', 'Warum beginnt die Führung so früh?', [
            ['Weil es am Nachmittag oft Gewitter gibt'], ['Weil das Besucherzentrum früh öffnet'], ['Weil man am Morgen mehr Tiere sieht', true],
          ], '« Früh am Morgen sieht man die meisten Tiere … Deshalb beginnen wir so früh. » Les orages annulent la visite, mais ils n’expliquent pas l’heure.'),
          choice('q4', 'Warum werden viele Fichten krank?', [
            ['Weil es im Sommer zu viel regnet'], ['Weil die Sommer heiß und trocken sind', true], ['Weil zu viele Rehe im Wald leben'],
          ], '« Die Sommer sind oft sehr heiß und trocken, und viele Fichten werden krank. » Il ne pleut pas trop : c’est le contraire.'),
          choice('q5', 'Welche Bäume pflanzt man jetzt mehr?', [
            ['Bäume, die wenig Wasser brauchen', true], ['Junge Fichten aus der eigenen Baumschule'], ['Bäume, die sehr schnell wachsen'],
          ], 'On plante des hêtres et des chênes, « denn diese Bäume brauchen weniger Wasser ». Les épicéas, eux, tombent malades.'),
          choice('q6', 'Was findet Frau Kofler jede Woche im Wald?', [
            ['Kranke und verletzte Tiere'], ['Pilze und frische Beeren'], ['Flaschen und Plastiktüten', true],
          ], '« Jede Woche findet sie im Wald Flaschen und Plastiktüten » : des déchets, dangereux pour les animaux.'),
          choice('q7', 'Was gilt für Hunde?', [
            ['Sie dürfen nicht mitkommen.'], ['Sie müssen an der Leine bleiben.', true], ['Sie dürfen im Wald frei laufen.'],
          ], '« Hunde dürfen mitkommen, aber sie müssen immer an der Leine bleiben » : les chiens viennent, mais en laisse.'),
        ],
      },
    ] }),
    epreuve('hoeren', { parts: [
      {
        teil: 1, title: 'Durchsagen bei Wind und Wetter',
        lesson: { description: lignes(...DURCHSAGEN.map(([, title]) => title.replace(/^Durchsage (\d) · /u, 'DURCHSAGE $1 · '))) },
        questions: [
          choice('q1', 'Was sagt die Durchsage über die Fahrkarten?', [
            ['Man kann sie auch im Bus benutzen.', true], ['Man bekommt am Schalter das Geld zurück.'], ['Man muss eine neue Karte kaufen.'],
          ], '« Ihr Billett gilt auch im Bus » : « das Billett » est le mot suisse pour « die Fahrkarte », le billet. Le train est supprimé à cause d’un arbre sur la voie ; un bus de remplacement part à 16 h 20.'),
          choice('q2', 'Was sollen die Leute morgen früh machen?', [
            ['Den Schnee vom Gehweg räumen', true], ['Den Schnee von der Straße räumen'], ['Ihr Auto auf die Straße stellen'],
          ], '« Bitte räumen Sie … den Schnee vom Gehsteig vor Ihrem Haus » : en Autriche et dans le sud de l’Allemagne, « der Gehsteig » est le trottoir (der Gehweg, der Bürgersteig). La rue, elle, doit rester libre : on ne s’y gare pas.'),
          choice('q3', 'Wann ist der Wertstoffhof wieder offen?', [
            ['Am Samstag um acht Uhr'], ['Am Sonntag um acht Uhr'], ['Am Montag um acht Uhr', true],
          ], 'La déchetterie (« Wertstoffhof ») est fermée samedi pour travaux ; on peut y revenir « ab Montag », de huit à dix-huit heures.'),
          choice('q4', 'Wo kann man heute leere Flaschen abgeben?', [
            ['Am Automaten beim Eingang'], ['An der Kasse'], ['An der Information', true],
          ], 'L’automate pour les bouteilles consignées est en panne : « Leere Flaschen nehmen wir heute an der Information beim Eingang zurück. »'),
          choice('q5', 'Was dürfen die Fahrgäste heute nicht mitnehmen?', [['Große Koffer'], ['Ihre Fahrräder', true], ['Ihre Kinderwagen']],
            '« Velos dürfen heute leider nicht mit auf das Schiff » : en Suisse, « das Velo » est le vélo (das Fahrrad). À cause du vent, le bateau s’arrête à la plage.'),
        ],
        placements: hoerSupports(1, DURCHSAGEN, 'Durchsage'),
      },
      {
        teil: 2, title: 'Zwei Balkone',
        lesson: { description: 'Christoph und seine Nachbarin Michaela sprechen über ihre Balkone.' },
        questions: [
          richtigFalsch('q1', 'Michaela hat dieses Jahr zum ersten Mal Tomaten auf dem Balkon.', 'richtig',
            '« heuer habe ich zum ersten Mal Gemüse gepflanzt: Paradeiser … » : en Autriche, « heuer » veut dire « dieses Jahr » (cette année) et « der Paradeiser » est la tomate (die Tomate).'),
          richtigFalsch('q2', 'Christophs Balkon bekommt viel Sonne.', 'falsch',
            '« mein Balkon hat fast keine Sonne » : c’est le balcon de Michaela qui est au soleil du matin au soir.'),
          richtigFalsch('q3', 'Michaela gießt ihre Pflanzen meistens mit Regenwasser.', 'richtig',
            'Elle récupère l’eau de pluie dans un vieux tonneau : « Wasser aus der Leitung brauche ich fast nie. »'),
          richtigFalsch('q4', 'Michaela wirft ihre Küchenabfälle in den Biomüll.', 'falsch',
            '« Nein, ich mache selbst Erde daraus » : elle fait son propre compost dans une caisse sur le balcon.'),
          richtigFalsch('q5', 'Christoph soll Michaela im Herbst etwas kochen.', 'richtig',
            'Pour la remercier d’arroser ses fleurs en août : « Und als Dank kochst du mir im Herbst eine Suppe! » — « Abgemacht! »'),
        ],
        placements: aufJederFrage(BALKON[0], 'Gespräch'),
      },
      {
        teil: 3, title: 'Ein Interview im Radio',
        lesson: { description: 'Eine Radiosendung über das Leben in den Bergen stellt die Hüttenwirtin Corinne Gasser vor.' },
        questions: [
          choice('q1', 'Was ist ein „Znüni“?', [['Ein warmes Essen am Mittag'], ['Ein kleines Essen am Vormittag', true], ['Ein Getränk nach dem Wandern']],
            '« ein Znüni, also eine kleine Mahlzeit am Vormittag » : en Suisse, le « Znüni » est la collation de neuf heures (du pain, du fromage, un café).'),
          choice('q2', 'Wie kommen die Lebensmittel auf die Hütte?', [['Mit einem Helikopter', true], ['Mit einer kleinen Seilbahn'], ['Mit einem Lastwagen']],
            'Il n’y a pas de route : « Einmal pro Woche bringt ein Helikopter das Essen und die Getränke. » Il n’est pas question de téléphérique.'),
          choice('q3', 'Worum bittet Frau Gasser die Gäste?', [
            ['Früh ein Bett zu reservieren'], ['Kein eigenes Essen mitzubringen'], ['Ihren Abfall wieder mitzunehmen', true],
          ], 'Descendre les déchets en hélicoptère coûte cher : « Nehmen Sie Ihren eigenen Abfall wieder mit nach Hause. »'),
          choice('q4', 'Was rät Frau Gasser den Wanderern?', [
            ['Früh am Morgen loszugehen', true], ['Nur bei Sonne zu wandern'], ['Am Nachmittag auf der Hütte zu bleiben'],
          ], 'Les orages arrivent souvent l’après-midi : « Gehen Sie früh am Morgen los, dann sind Sie vor dem Gewitter wieder im Tal. »'),
          choice('q5', 'Was macht Frau Gasser im Winter?', [
            ['Sie arbeitet in einem Skigebiet.'], ['Sie arbeitet in einem Fahrradgeschäft.', true], ['Sie macht lange Urlaub am Meer.'],
          ], '« Dann … arbeite ich in einem Velogeschäft » : en Suisse, « das Velo » est le vélo ; elle répare des vélos au village.'),
        ],
        placements: aufJederFrage(INTERVIEW[0], 'Interview'),
      },
    ] }),
    epreuve('schreiben', { parts: [
      {
        teil: 1, title: 'Eine E-Mail an Bernadette',
        lesson: { description: paragraphes('Vous recevez ce courriel de votre amie Bernadette, membre d’une association de protection de la nature.',
          lignes('E-MAIL', ...BERNADETTE)) },
        mission: {
          written: { prompt: 'Répondez à Bernadette (registre du). Votre courriel traite ces quatre points : 1) remerciez-la pour '
            + 'l’invitation ; 2) dites si vous venez le matin ou l’après-midi, et pourquoi pas toute la journée ; 3) proposez d’apporter '
            + 'quelque chose pour le barbecue ; 4) demandez comment aller au lieu de rendez-vous.' },
          criteria: adapte(GRILLES.a2.ecrit, {
            aufgabe: 'Tâche : remerciement, réponse avec une raison, proposition pour le barbecue, question sur le trajet ; registre du' }),
        },
      },
    ] }),
    epreuve('sprechen', { parts: [
      {
        teil: 1, title: 'Sich vorstellen',
        lesson: { description: lignes('THEMEN', THEMEN.map(([, label]) => label).join(' · ')) },
        mission: {
          criteria: adapte(GRILLES.a2.oral, { aufgabe: 'Tâche : les cinq thèmes, deux ou trois phrases chacun, puis réponse à la question sur la nature' }),
        },
        placements: [support(k('sprechen', 1, 'pruefung')), support(k('sprechen', 1, 'themen'))],
      },
      {
        teil: 2, title: 'Ein Ausflug an den See',
        lesson: { description: paragraphes(
          'Dimanche, l’examinatrice et vous voulez faire une excursion au lac. La météo annonce des orages pour l’après-midi. '
            + 'L’examinatrice parle d’une « Jause » : en Autriche, c’est un casse-croûte.',
          lignes('VIER PUNKTE', PUNKTE.map(([, title]) => title).join(' · '))) },
        mission: {
          criteria: adapte(GRILLES.a2.oral, { aufgabe: 'Tâche : les quatre points réglés (départ, rendez-vous, provisions, trajet), avec propositions et réactions' }),
        },
        placements: [support(k('sprechen', 2, 'pruefung')), support(k('sprechen', 2, 'punkte'))],
      },
    ] }),
  ],
  media: [
    ...DURCHSAGEN.map(([suffix, title, script]) => son(k('hoeren', 1, suffix), title, script)),
    son(...BALKON),
    son(...INTERVIEW),
    son(k('sprechen', 1, 'pruefung'), 'Sich vorstellen · consigne de l’examinatrice', [
      ['sprecherin', 'Grüß Gott! Schön, dass Sie da sind. Im ersten Teil möchte ich Sie gern kennenlernen.', 'Prüferin'], pause(1),
      ['sprecherin', 'Sie sehen fünf Themen: Wohnen, Familie, Arbeit oder Schule, Freizeit und Sprachen. Sagen Sie zu jedem Thema zwei '
        + 'oder drei Sätze.', 'Prüferin'], pause(2),
      ['sprecherin', 'Am Ende habe ich noch eine Frage an Sie: Sind Sie gern in der Natur? Was machen Sie dort am liebsten?', 'Prüferin'],
    ]),
    image(k('sprechen', 1, 'themen'), 'Themen · Sich vorstellen',
      'Cinq thèmes pour se présenter : le logement, la famille, le travail ou l’école, les loisirs, les langues.', {
        layout: 'grid', items: THEMEN.map(([icon, label]) => ({ icon, label })) }),
    son(k('sprechen', 2, 'pruefung'), 'Ein Ausflug an den See · propositions de l’examinatrice', [
      ['sprecherin', 'Teil zwei. Wir planen zusammen einen Ausflug an den See, am Sonntag. Ich mache Vorschläge, und Sie antworten.',
        'Prüferin'], pause(1),
      ['sprecherin', 'Der Wetterbericht sagt: Am Nachmittag kommen Gewitter. Fahren wir deshalb schon um acht Uhr los? Oder ist das zu '
        + 'früh für Sie?', 'Prüferin'], pause(3),
      ['sprecherin', 'Ich habe leider kein Auto. Nehmen wir den Zug, oder fahren wir mit dem Rad? Was meinen Sie?', 'Prüferin'], pause(3),
      ['sprecherin', 'Ich mache uns eine Jause, mit Broten und Obst. Was können Sie mitbringen?', 'Prüferin'], pause(3),
      ['sprecherin', 'Und wo treffen wir uns? Am Bahnhof oder bei mir zu Hause?', 'Prüferin'],
    ]),
    image(k('sprechen', 2, 'punkte'), 'Vier Punkte · Ein Ausflug an den See',
      'Quatre cartes pour préparer l’excursion au lac : l’heure du départ, le lieu de rendez-vous, ce qu’on emporte (repas, vêtements), '
        + 'le moyen de transport (train, bus, vélo).', {
        layout: 'cards', size: 30, cards: PUNKTE.map(([icon, title, hint]) => ({ icon, title, lines: [{ text: hint }] })) }),
  ],
};

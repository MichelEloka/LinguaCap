// Examen blanc B1 · sujet 2 « Vereine, Ehrenamt und Freizeit » (lot R15, EVO-018 et EVO-020), format de type Zertifikat
// Deutsch / telc Deutsch B1 : Lesen et Sprachbausteine dans un bloc de 90 minutes, Hören, une lettre, oral en binôme simulé
// après 20 minutes de préparation. Textes, écoutes et tâches originaux ; structure, consignes et minutes imposées par
// _level.mjs ; format public imité, aucun sujet officiel repris ; thèmes de sujets[1].themes, aucun sujet ni prénom de dejaPris.
// Thèmes : aide aux devoirs, théâtre amateur, cotisation, tandem, distribution alimentaire (Lesen 1) ; guides d’accueil des
// nouveaux habitants (Lesen 2) ; poterie, salles, cars, bénévolat (Lesen 3) ; réclamation à une agence de cars
// (Sprachbausteine 1) ; fête d’été d’un club (Sprachbausteine 2) ; tandem (Hören 2) ; exposition d’une association
// (Schreiben) ; bénévolat ponctuel et fête d’adieu (Sprechen).
import { GRILLES, adapte, bi, choice, cles, epreuve, lignes, niveau, partagee, pause, son, support } from '../../lib.mjs';

const { richtigFalsch } = niveau('b1');
const k = cles('b1', 2);

// Lesen, Teil 1 : dix titres, cinq de trop.
const TITEL = partagee([
  'Freiwillige für die Hausaufgabenhilfe gesucht',
  'Turnverein wählt einen neuen Vorstand',
  'Ein Theaterstück über die eigene Ortsgeschichte',
  'Sprachpartner für Spanisch dringend gesucht',
  'Spenden machen ein Kühlfahrzeug möglich',
  'Bücherei bietet jetzt bezahlte Nachhilfe an',
  'Der Mitgliedsbeitrag steigt ab Januar',
  'Laienbühne sucht neue Mitspieler',
  'Aus einem Sprachpartner wurde ein Freund',
  'Supermärkte spenden immer weniger Lebensmittel',
]);
const text = (id, nummer, juste, explanation) => TITEL.question(id, bi(`Text ${nummer}: Welche Überschrift passt?`,
  `Texte ${nummer} : quel titre convient ?`), juste, explanation);

// Lesen, Teil 3 : douze annonces, deux de trop.
const ANZEIGE = partagee('abcdefghijkl'.split('').map((letter) => `Anzeige ${letter}`));
const situation = (id, nummer, person, name, juste, explanation) => ANZEIGE.question(id, bi(`Situation ${nummer} · ${person} `
  + 'Welche Anzeige passt?', `Situation ${nummer} : quelle annonce convient à ${name} ?`), `Anzeige ${juste}`, explanation);

// Sprachbausteine, Teil 1 : trois formes par trou.
const luecke = (id, nummer, options, explanation) => choice(id, bi(`Lücke ${nummer}`, `Trou ${nummer}`), options, explanation);

// Sprachbausteine, Teil 2 : quinze mots, cinq de trop.
const WOERTER = partagee(['Liste', 'seit', 'zeigen', 'deshalb', 'frei', 'obwohl', 'an', 'Termin', 'während', 'Freiwillige',
  'pünktlich', 'Wetter', 'bis', 'Mannschaft', 'mit']);
const wort = (id, nummer, juste, explanation) => WOERTER.question(id, bi(`Lücke ${nummer}`, `Trou ${nummer}`), juste, explanation);

// Hören, Teil 1 et 3 : un son par question.
const NACHRICHTEN = ['Nachricht 1', 'Nachricht 2', 'Nachricht 3', 'Nachricht 4', 'Nachricht 5'];
const KURZTEXTE = ['Text 1 · Ein Anruf', 'Text 2 · Eine Durchsage im Bus', 'Text 3 · Ein Tipp im Radio',
  'Text 4 · Eine Sprachnachricht', 'Text 5 · Eine Durchsage auf dem Sportplatz'];

export default {
  sujet: 2,
  format: 'telc-b1',
  title: 'Vereine, Ehrenamt und Freizeit',
  sections: [
    // --- LESEN UND SPRACHBAUSTEINE -----------------------------------------------------------------------------------------
    epreuve('lesen', { parts: [
      {
        teil: 1, title: 'Meldungen aus der Lokalzeitung',
        lesson: { description: lignes(
          'Text 1',
          'Seit drei Jahren machen jeden Dienstag- und Donnerstagnachmittag Schulkinder in der Stadtbücherei gemeinsam ihre Hausaufgaben. Dabei helfen ihnen Ehrenamtliche, vor allem Studierende und Menschen im Ruhestand. Das Angebot ist kostenlos und so beliebt, dass inzwischen zwölf Kinder auf einer Warteliste stehen. Das Team bittet deshalb um Unterstützung: Wer pro Woche zwei Stunden übrig hat und sich besonders in Mathematik sicher fühlt, kann sich direkt an der Ausleihtheke melden.',
          '',
          'Text 2',
          'Zum ersten Mal spielt die Theatergruppe des Heimatvereins ein Stück, das ihre Mitglieder selbst geschrieben haben. Es erzählt, wie das Dorf vor hundert Jahren seine erste Schule bekam. Zwei Jahre lang haben die Spielerinnen und Spieler dafür alte Briefe, Fotos und Zeitungsartikel gesammelt und ältere Nachbarn befragt. Viele Szenen beruhen auf wahren Geschichten. Die Premiere findet am 14. März in der Mehrzweckhalle statt, Karten gibt es ab sofort im Rathaus.',
          '',
          'Text 3',
          'Auf der Jahresversammlung des Turnvereins wurde am Freitagabend lange diskutiert. Am Ende stimmte eine knappe Mehrheit dafür, den Beitrag für Erwachsene ab Januar von acht auf elf Euro im Monat zu erhöhen. Der Vorstand begründete den Schritt mit den gestiegenen Kosten für Strom und Heizung in der vereinseigenen Halle. Für Kinder, Schüler und Familien bleibt es bei den bisherigen Tarifen. Wer den neuen Betrag nicht zahlen kann, darf sich vertraulich an die Kassenwartin wenden.',
          '',
          'Text 4',
          'Vor zwei Jahren habe ich eine Anzeige für ein Sprachtandem aufgegeben, weil ich mein Spanisch verbessern wollte. Gemeldet hat sich Rodrigo, der Deutsch lernen wollte. Wir haben uns jede Woche in einem Café getroffen: eine Stunde auf Deutsch, eine Stunde auf Spanisch. Bald haben wir auch zusammen gekocht und Ausflüge gemacht. Mein Spanisch ist heute ganz ordentlich, aber viel wichtiger ist etwas anderes: Ich habe einen echten Freund gewonnen. Im Sommer war ich sogar Gast auf seiner Hochzeit.',
          'Ines W.',
          '',
          'Text 5',
          'Gute Nachricht für die Lebensmittelausgabe in der Bahnhofstraße: Dank vieler Spenden konnte der Verein ein gebrauchtes Kühlfahrzeug kaufen. Bisher haben die Ehrenamtlichen Obst, Gemüse und Milchprodukte mit ihren eigenen Autos bei Bäckereien und Supermärkten abgeholt. Vor allem im Sommer wurde dabei manches schnell schlecht und musste weggeworfen werden. Mit dem neuen Wagen bleiben die Waren nun auch auf längeren Fahrten frisch. Allen Spenderinnen und Spendern dankt der Verein herzlich.',
        ) },
        sharedOptions: TITEL.sharedOptions,
        questions: [
          text('q1', 1, 'Freiwillige für die Hausaufgabenhilfe gesucht',
            'Le texte présente l’aide aux devoirs gratuite de la bibliothèque et lance un appel : « Das Team bittet deshalb um Unterstützung ». Il ne s’agit pas de cours payants (titre f).'),
          text('q2', 2, 'Ein Theaterstück über die eigene Ortsgeschichte',
            'La troupe joue une pièce écrite par ses membres sur la première école du village, il y a cent ans : l’histoire du lieu. Elle ne cherche pas de nouveaux acteurs (titre h).'),
          text('q3', 3, 'Der Mitgliedsbeitrag steigt ab Januar',
            'L’assemblée a voté « den Beitrag … ab Januar von acht auf elf Euro im Monat zu erhöhen ». Le comité explique la hausse ; aucune élection n’est mentionnée (titre b).'),
          text('q4', 4, 'Aus einem Sprachpartner wurde ein Freund',
            'L’essentiel pour l’auteure : « Ich habe einen echten Freund gewonnen ». Elle a trouvé son partenaire il y a deux ans et n’en cherche plus (titre d).'),
          text('q5', 5, 'Spenden machen ein Kühlfahrzeug möglich',
            '« Dank vieler Spenden konnte der Verein ein gebrauchtes Kühlfahrzeug kaufen. » Rien n’indique que les supermarchés donnent moins (titre j).'),
        ],
      },
      {
        teil: 2, title: 'Ein Zeitungsartikel: Lotsen für den Neuanfang',
        lesson: { description: lignes(
          'LOTSEN FÜR DEN NEUANFANG',
          '',
          'Wer in eine fremde Stadt zieht, hat viele Fragen: Wo melde ich mich an? Welche Kinderärztin nimmt noch neue Patienten? Und wie lernt man hier Leute kennen? Seit zwei Jahren gibt es in unserer Stadt Antworten auf zwei Beinen: Rund vierzig ehrenamtliche „Willkommenslotsen“ begleiten Menschen, die neu hierhergezogen sind, durch ihre ersten Monate.',
          '',
          'Die Idee stammt vom Bürgerverein. „Viele kommen wegen einer Arbeitsstelle zu uns, manche aus dem Ausland, andere aus einem anderen Bundesland“, erzählt die Koordinatorin Annegret Sauer. „Die Arbeit ist meistens kein Problem. Schwierig ist alles andere.“ Die Lotsen helfen deshalb nicht beim Deutschlernen und auch nicht bei der Wohnungssuche, sondern im Alltag: Sie erklären Formulare, gehen mit zum Bürgeramt oder zeigen, wo man am Samstag frisches Gemüse bekommt. Bevor sie anfangen, besuchen alle Freiwilligen eine Schulung an drei Abenden. Dort erfahren sie zum Beispiel, wo es Beratungsstellen gibt und wann sie besser Fachleute um Hilfe bitten. Außerdem verpflichten sie sich, „ihre“ Neubürger sechs Monate lang mindestens alle zwei Wochen zu treffen.',
          '',
          'Eine, die das Angebot genutzt hat, ist Farida Haidari. Die Krankenpflegerin kam vor einem Jahr mit ihrem Mann und zwei Kindern in die Stadt. Ihr Lotse war Günter Reinholz, ein pensionierter Lehrer. „Am meisten hat mir geholfen, dass er mich zum ersten Elternabend in der Schule begleitet hat“, erzählt sie. „Allein hätte ich mich nicht getraut, etwas zu fragen.“ Die offizielle Begleitung war nach sechs Monaten zu Ende. Trotzdem treffen sich die beiden Familien bis heute manchmal zum Grillen.',
          '',
          'Ganz ohne Probleme läuft das Projekt aber nicht. Es melden sich deutlich mehr Neubürger, als Lotsen zur Verfügung stehen. Zurzeit warten etwa zwanzig Familien auf eine Begleitung. „Uns fehlen vor allem Berufstätige, die abends oder am Wochenende Zeit haben“, sagt Annegret Sauer. Die meisten Lotsen sind nämlich Rentnerinnen und Rentner, die eher vormittags können. Die Koordinatorin hofft deshalb auf Firmen in der Region, die ihren Beschäftigten ein paar Stunden im Monat für ein Ehrenamt freigeben.',
          '',
          'Für das kommende Jahr gibt es trotzdem gute Nachrichten: Die Stadt übernimmt die Kosten für eine halbe Stelle, sodass Annegret Sauer ihre Arbeit nicht mehr ehrenamtlich machen muss. Und Farida Haidari möchte selbst Lotsin werden. „Ich weiß ja jetzt, wie es sich anfühlt, neu zu sein.“',
        ) },
        questions: [
          choice('q1', bi('Wobei helfen die Willkommenslotsen?', 'Pour quoi les guides d’accueil apportent-ils leur aide ?'),
            [['bei Fragen und Wegen im Alltag', true], ['bei der Suche nach einer Wohnung'], ['beim Lernen der deutschen Sprache']],
            'Les guides aident « im Alltag » : formulaires, démarches à la mairie, marché du samedi. Le texte précise qu’ils n’aident ni à apprendre l’allemand ni à chercher un logement.'),
          choice('q2', bi('Was müssen die Freiwilligen vor ihrem ersten Einsatz tun?', 'Que doivent faire les bénévoles avant leur première mission ?'),
            [['eine Prüfung beim Bürgeramt ablegen'], ['an drei Abenden eine Schulung besuchen', true], ['sechs Monate lang einen Kurs machen']],
            '« Bevor sie anfangen, besuchen alle Freiwilligen eine Schulung an drei Abenden. » Six mois, c’est la durée de l’accompagnement ; aucun examen n’est demandé.'),
          choice('q3', bi('Was war für Farida Haidari besonders hilfreich?', 'Qu’est-ce qui a été particulièrement utile à Farida Haidari ?'),
            [['Ihr Lotse hat ihr bei der Suche nach Arbeit geholfen.'], ['Ihr Lotse ist mit ihr zu einem Elternabend gegangen.', true],
              ['Ihr Lotse hat ihren Kindern Nachhilfe gegeben.']],
            '« Am meisten hat mir geholfen, dass er mich zum ersten Elternabend in der Schule begleitet hat. » Le texte ne parle ni de recherche d’emploi ni de cours pour les enfants.'),
          choice('q4', bi('Welches Problem hat das Projekt?', 'Quel problème le projet rencontre-t-il ?'),
            [['Viele Lotsen hören nach kurzer Zeit wieder auf.'], ['Die Neubürger nehmen das Angebot kaum an.'],
              ['Es gibt nicht genug Lotsen für alle Anfragen.', true]],
            '« Es melden sich deutlich mehr Neubürger, als Lotsen zur Verfügung stehen » : une vingtaine de familles attendent. Il manque surtout des bénévoles libres le soir ou le week-end.'),
          choice('q5', bi('Was ändert sich im nächsten Jahr?', 'Qu’est-ce qui change l’année prochaine ?'),
            [['Die Koordinatorin wird für ihre Arbeit bezahlt.', true], ['Die Begleitung dauert künftig ein ganzes Jahr.'],
              ['Die Stadt übernimmt das Projekt vom Bürgerverein.']],
            'La ville finance un mi-temps, « sodass Annegret Sauer ihre Arbeit nicht mehr ehrenamtlich machen muss » : elle sera rémunérée. La ville paie un poste, elle ne reprend pas le projet.'),
        ],
      },
      {
        teil: 3, title: 'Anzeigen: Freizeit, Räume und Ehrenamt',
        lesson: { description: lignes(
          'ANZEIGEN',
          '',
          'a) Reisebusse für Gruppen: Ob Vereinsausflug, Klassenfahrt oder Hochzeit, wir bringen Ihre Gruppe sicher ans Ziel. Unsere Busse haben 20 bis 50 Sitzplätze und fahren immer mit erfahrenem Fahrer. Ein unverbindliches Angebot bekommen Sie innerhalb von 24 Stunden.',
          'b) Offene Töpferwerkstatt: Jeden Dienstag von 18 bis 21 Uhr steht unsere Werkstatt allen offen, die schon Erfahrung mit Ton haben. Drehscheiben und Brennofen sind vorhanden, den Ton bringen Sie mit oder kaufen ihn bei uns. 8 Euro pro Abend, ohne Anmeldung.',
          'c) Die Lebensmittelausgabe sucht Verstärkung! Jeden Samstag von 9 bis 12 Uhr sortieren wir gespendete Lebensmittel und geben sie an Menschen mit wenig Geld aus. Sie arbeiten gern im Team? Dann kommen Sie einfach vorbei, eine Einführung gibt es am ersten Tag.',
          'd) Gemeindesaal zu vermieten: Unser Saal im Gemeindezentrum bietet Platz für bis zu 80 Personen und hat eine voll ausgestattete Küche. Ideal für Familienfeiern, Vereinsfeste und Versammlungen. Miete am Wochenende 250 Euro pro Tag. Laute Musik ist nur bis 22 Uhr erlaubt.',
          'e) Sprachen tauschen statt bezahlen: Unsere Tandembörse bringt Menschen zusammen, die voneinander lernen möchten. Sie bieten Ihre Muttersprache an und üben dafür eine andere Sprache im Gespräch. Das Formular liegt im Bürgerhaus aus, die Vermittlung ist kostenlos.',
          'f) Töpfern für Einsteiger: Sie haben noch nie mit Ton gearbeitet? In unserem Wochenendkurs (Samstag und Sonntag, jeweils 10 bis 16 Uhr) lernen Sie Schritt für Schritt, Schalen und Becher herzustellen. Material und Brennen sind im Preis von 140 Euro enthalten.',
          'g) Unser Fotoclub trifft sich am ersten Montag im Monat. Wir sprechen über unsere Bilder und machen gemeinsame Fototouren. Einmal im Jahr zeigen wir die besten Fotos in einer Ausstellung im Rathaus. Gäste sind jederzeit willkommen, eine eigene Kamera ist nötig.',
          'h) Kleinbus zu vermieten: Neunsitzer mit großem Kofferraum, ideal für Mannschaften und kleine Gruppen. Sie fahren selbst, ein normaler Autoführerschein reicht. Ab 79 Euro pro Tag, am Wochenende 199 Euro von Freitag bis Montag.',
          'i) Unsere Theatergruppe probt für ein neues Stück und sucht Hilfe hinter den Kulissen: Wer kann Kostüme nähen, beim Bühnenbild helfen oder sich um Licht und Ton kümmern? Wir proben mittwochs ab 19.30 Uhr im Jugendhaus. Erfahrung ist nicht nötig.',
          'j) Fußball ohne Leistungsdruck: Unsere Hobbymannschaft für Frauen sucht Verstärkung. Wir trainieren donnerstags um 19 Uhr und spielen ab und zu gegen andere Freizeitteams, aber nicht in einer Liga. Mitgliedsbeitrag: 6 Euro im Monat.',
          'k) Lernpaten gesucht: Als Lernpatin oder Lernpate treffen Sie einmal pro Woche am Nachmittag ein Grundschulkind und üben mit ihm Lesen oder Rechnen. Sie brauchen keine pädagogische Ausbildung, nur Geduld und Zuverlässigkeit. Eine Einführung bekommen Sie bei uns.',
          'l) Grillhütte am Waldsportplatz: Die Hütte bietet Platz für 30 Personen, davor liegt ein großer Grillplatz mit Tischen und Bänken. Strom und Toiletten sind vorhanden, die Holzkohle bringen Sie selbst mit. 90 Euro pro Tag, Reservierung im Bürgerbüro.',
        ) },
        sharedOptions: ANZEIGE.sharedOptions,
        questions: [
          situation('q1', 1, 'Leonie möchte töpfern lernen. Sie hat noch nie mit Ton gearbeitet, und unter der Woche fehlt ihr die Zeit.', 'Leonie', 'f',
            'Annonce f : stage du week-end pour débutants (« Sie haben noch nie mit Ton gearbeitet? »). L’atelier libre b a lieu le mardi soir et s’adresse aux personnes expérimentées.'),
          situation('q2', 2, 'Herr Ostermann hat früher jahrelang getöpfert. Er möchte wieder an der Drehscheibe arbeiten, aber keinen Kurs besuchen.', 'M. Ostermann', 'b',
            'Annonce b : atelier ouvert aux personnes qui ont déjà de l’expérience, sans cours ni inscription. Le stage f s’adresse aux débutants.'),
          situation('q3', 3, 'Carla näht gern und interessiert sich für Theater. Selbst auf der Bühne stehen möchte sie aber nicht.', 'Carla', 'i',
            'Annonce i : la troupe cherche de l’aide « hinter den Kulissen », notamment pour coudre des costumes.'),
          situation('q4', 4, 'Ein Sportverein sucht für seine Weihnachtsfeier einen Raum für etwa 70 Gäste, in dem man auch kochen kann.', 'un club de sport', 'd',
            'Annonce d : salle pour 80 personnes avec une cuisine équipée. La cabane l n’accueille que 30 personnes.'),
          situation('q5', 5, 'Familie Brückner möchte im Sommer mit 25 Gästen den Geburtstag der Großmutter feiern, am liebsten draußen und mit Würstchen vom Grill.', 'la famille Brückner', 'l',
            'Annonce l : cabane pour 30 personnes avec un grand barbecue en plein air. La salle d est une salle intérieure, sans barbecue.'),
          situation('q6', 6, 'Ein Schachclub fährt mit 40 Mitgliedern zu einem Turnier in eine andere Stadt. Niemand möchte selbst fahren.', 'un club d’échecs', 'a',
            'Annonce a : cars de 20 à 50 places, « immer mit erfahrenem Fahrer ». Le minibus h n’a que neuf places et se conduit soi-même.'),
          situation('q7', 7, 'Ein Trainer möchte mit sieben Jugendlichen zu einem Turnier fahren. Er hat einen normalen Führerschein und will das Fahrzeug selbst fahren.', 'un entraîneur', 'h',
            'Annonce h : minibus de neuf places que l’on conduit soi-même avec un permis voiture. Les cars a se louent toujours avec chauffeur.'),
          situation('q8', 8, 'Martin studiert und hat nachmittags Zeit. Er möchte sich ehrenamtlich engagieren, am liebsten mit Kindern.', 'Martin', 'k',
            'Annonce k : parrainage d’un écolier une fois par semaine l’après-midi, sans formation pédagogique. La distribution alimentaire c a lieu le samedi matin et ne concerne pas les enfants.'),
          situation('q9', 9, 'Herr Nakamura möchte sein Deutsch im Gespräch verbessern. Er kann dafür Japanisch anbieten, aber für einen Kurs möchte er kein Geld ausgeben.', 'M. Nakamura', 'e',
            'Annonce e : la bourse aux tandems met en relation des personnes qui échangent leurs langues, et « die Vermittlung ist kostenlos ».'),
          situation('q10', 10, 'Sophie hat als Jugendliche im Verein Fußball gespielt. Jetzt möchte sie wieder in einem Team spielen, aber ohne Wettkampfstress.', 'Sophie', 'j',
            'Annonce j : équipe de loisir féminine, « Fußball ohne Leistungsdruck », qui ne joue pas en championnat (« nicht in einer Liga »).'),
        ],
      },
      {
        skill: 'sprachbausteine', teil: 1, title: 'Eine Beschwerde an ein Busunternehmen',
        lesson: { description: lignes(
          'Sehr geehrte Damen und Herren,',
          '',
          'am 14. Juni haben 38 Mitglieder unseres Heimatvereins einen Tagesausflug gemacht, (1) wir bei Ihnen gebucht hatten. Leider war der Tag (2) so schön, wie wir gehofft hatten.',
          '',
          'Der Bus sollte uns um 7 Uhr am Marktplatz abholen, kam aber erst (3) Viertel nach acht. (4) wir so spät losgefahren sind, haben wir die Führung durch die Burg verpasst. Außerdem funktionierte die Klimaanlage nicht, (5) es im Bus sehr heiß war. Einige ältere Mitglieder haben sich (6) nicht wohlgefühlt. Ihr Fahrer war zwar freundlich, konnte uns aber nicht sagen, (7) wen wir uns mit unserer Beschwerde wenden sollen.',
          '',
          'Für den Ausflug haben wir insgesamt 1520 Euro bezahlt. Wir bitten Sie deshalb, uns einen Teil dieses Betrags (8). Gern würden wir auch im nächsten Jahr wieder mit Ihnen fahren, (9) wir uns auf eine pünktliche Abfahrt verlassen können.',
          '',
          'Ich freue mich auf (10) Antwort.',
          '',
          'Mit freundlichen Grüßen',
          'Waltraud Fiedler, Schriftführerin des Heimatvereins',
        ) },
        questions: [
          luecke('q1', 1, [['dem'], ['der'], ['den', true]],
            'Pronom relatif masculin à l’accusatif : on a réservé « den Tagesausflug » (buchen + accusatif). « dem » serait un datif, « der » un nominatif.'),
          luecke('q2', 2, [['nicht', true], ['kein'], ['keine']],
            '« nicht » nie l’adjectif « so schön ». « kein » et « keine » ne nient qu’un nom.'),
          luecke('q3', 3, [['am'], ['um', true], ['im']],
            'L’heure se donne avec « um » : « um Viertel nach acht ». « am » s’emploie avec les jours, « im » avec les mois.'),
          luecke('q4', 4, [['Weil', true], ['Obwohl'], ['Damit']],
            'Cause : le départ tardif explique la visite manquée. « Obwohl » marquerait une opposition, « Damit » un but.'),
          luecke('q5', 5, [['damit'], ['obwohl'], ['sodass', true]],
            'Conséquence : la climatisation en panne a pour effet la chaleur dans le bus. « damit » exprime un but, « obwohl » une opposition.'),
          luecke('q6', 6, [['trotzdem'], ['deshalb', true], ['sondern']],
            'Conséquence de la chaleur : « deshalb » (c’est pourquoi). « trotzdem » dirait le contraire ; « sondern » ne s’emploie qu’après une négation.'),
          luecke('q7', 7, [['für'], ['bei'], ['an', true]],
            'sich an jemanden wenden (s’adresser à quelqu’un) : « an wen wir uns … wenden sollen ».'),
          luecke('q8', 8, [['zurückzuzahlen', true], ['zurückzahlen'], ['zurückgezahlt']],
            'Après « jemanden bitten », infinitif avec « zu » ; avec un verbe à particule séparable, « zu » se place entre la particule et le verbe : « zurückzuzahlen ».'),
          luecke('q9', 9, [['ob'], ['wenn', true], ['als']],
            'Condition (« si », « à condition que ») : « wenn ». « ob » introduit une question indirecte, « als » un fait unique du passé.'),
          luecke('q10', 10, [['Ihrer'], ['Ihren'], ['Ihre', true]],
            'sich freuen auf + accusatif ; « Antwort » est féminin : « auf Ihre Antwort ».'),
        ],
      },
      {
        skill: 'sprachbausteine', teil: 2, title: 'Eine Einladung zum Sommerfest',
        lesson: { description: lignes(
          'Liebe Vereinsmitglieder,',
          '',
          'in diesem Jahr wird unser Tischtennisverein 50 Jahre alt. (1) laden wir euch alle am Samstag, dem 12. Juli, zu einem großen Sommerfest ein. Los geht es um 11 Uhr mit einem Turnier, (2) dem alle teilnehmen können, auch Gäste. Bitte meldet euch (3) zum 30. Juni bei unserer Jugendwartin an.',
          '',
          '(4) die Großen spielen, gibt es für die Kinder eine Hüpfburg und einen Malwettbewerb. Am Nachmittag (5) unsere jüngsten Mitglieder, was sie im Training gelernt haben.',
          '',
          'Für das Büfett brauchen wir noch Kuchen und Salate. Wer etwas mitbringen möchte, trägt sich bitte in die (6) am Schwarzen Brett ein. Außerdem suchen wir (7) für den Auf- und Abbau. Der Eintritt ist (8), über Spenden für neue Tischtennisplatten freuen wir uns aber sehr.',
          '',
          'Das Fest findet bei jedem (9) statt: Falls es regnet, ziehen wir einfach in die Halle um.',
          '',
          'Wir freuen uns auf einen schönen Tag (10) euch!',
          'Euer Vorstand',
        ) },
        sharedOptions: WOERTER.sharedOptions,
        questions: [
          wort('q1', 1, 'deshalb',
            'Le club a 50 ans : c’est la raison de l’invitation, d’où « deshalb », suivi du verbe en deuxième position (« laden wir »). « obwohl » ou « seit » exigeraient le verbe à la fin.'),
          wort('q2', 2, 'an',
            'teilnehmen an + datif : « ein Turnier, an dem alle teilnehmen können ».'),
          wort('q3', 3, 'bis',
            'Date limite : « bis zum 30. Juni » (jusqu’au 30 juin).'),
          wort('q4', 4, 'während',
            'Simultanéité : pendant que les adultes jouent, les enfants ont leurs activités. « während » introduit une subordonnée, verbe à la fin (« spielen »).'),
          wort('q5', 5, 'zeigen',
            'Il manque le verbe conjugué de la phrase : les plus jeunes « zeigen », montrent ce qu’ils ont appris à l’entraînement.'),
          wort('q6', 6, 'Liste',
            'Nom féminin après « in die » : on s’inscrit sur une liste (« sich in eine Liste eintragen ») affichée au tableau.'),
          wort('q7', 7, 'Freiwillige',
            'On cherche des personnes pour monter et démonter : « Freiwillige » (des bénévoles), pluriel sans article.'),
          wort('q8', 8, 'frei',
            '« Der Eintritt ist frei » : l’entrée est gratuite ; les dons restent bienvenus.'),
          wort('q9', 9, 'Wetter',
            '« bei jedem Wetter » : quel que soit le temps ; la suite parle de la pluie.'),
          wort('q10', 10, 'mit',
            '« einen schönen Tag mit euch » : une belle journée avec vous (mit + datif).'),
        ],
      },
    ] }),

    // --- HÖREN -------------------------------------------------------------------------------------------------------------
    epreuve('hoeren', { parts: [
      {
        teil: 1, title: 'Nachrichten aus dem Regionalradio',
        lesson: { description: lignes(NACHRICHTEN) },
        questions: [
          richtigFalsch('q1', 'Nachricht 1: Man kann sich selbst für den Preis vorschlagen.', 'falsch',
            'La présentatrice le précise : « Man kann nur andere Personen vorschlagen, nicht sich selbst. »'),
          richtigFalsch('q2', 'Nachricht 2: Die Musikschule verkauft die Instrumente günstig an Familien.', 'falsch',
            'Les instruments sont réparés puis « an Kinder ausgeliehen » : ils sont prêtés, pas vendus.'),
          richtigFalsch('q3', 'Nachricht 3: Am Wochenende fahren zwei Buslinien einen anderen Weg.', 'richtig',
            '« Die Buslinien 3 und 5 fahren in dieser Zeit eine Umleitung über den Bahnhof. »'),
          richtigFalsch('q4', 'Nachricht 4: Die Ausstellung kann man auch am Wochenende besuchen.', 'falsch',
            'L’exposition est ouverte « von Montag bis Freitag », aux heures d’ouverture de la mairie.'),
          richtigFalsch('q5', 'Nachricht 5: Die Mannschaften trainieren zurzeit an einem anderen Ort.', 'richtig',
            'Les vestiaires restent fermés ; les équipes s’entraînent « auf dem Platz des Nachbarvereins ».'),
        ],
        placements: NACHRICHTEN.map((caption, index) => support(k('hoeren', 1, `nachricht${index + 1}`), { questionId: `q${index + 1}`, caption })),
      },
      {
        teil: 2, title: 'Ein Interview: Sprachen lernen im Tandem',
        lesson: { description: bi('Sie hören ein Interview mit Svenja Martens. Sie betreut das Tandemprogramm der Volkshochschule.',
          'Vous entendez un entretien avec Svenja Martens, qui s’occupe du programme de tandem de l’université populaire.') },
        questions: [
          richtigFalsch('q1', 'In einem Tandem gibt eine Lehrkraft den Plan vor.', 'falsch',
            '« Es gibt keinen Lehrer und keinen Stundenplan, die beiden entscheiden alles selbst. »'),
          richtigFalsch('q2', 'Bei der Suche nach einem Partner spielen auch die Hobbys eine Rolle.', 'richtig',
            'Le questionnaire demande les loisirs, car « wer gemeinsame Interessen hat, hat sich mehr zu erzählen ».'),
          richtigFalsch('q3', 'Für die Vermittlung muss man eine kleine Gebühr bezahlen.', 'falsch',
            '« Die Vermittlung kostet nichts. »'),
          richtigFalsch('q4', 'Manche Teilnehmende hören auf, ohne Bescheid zu sagen.', 'richtig',
            '« Leider melden sich manche einfach nicht mehr » : le partenaire attend alors pour rien.'),
          richtigFalsch('q5', 'Für Spanisch und Italienisch gibt es mehr Partner als Interessenten.', 'falsch',
            'C’est l’inverse : « Da haben wir mehr Interessenten als Partner. »'),
          richtigFalsch('q6', 'Frau Martens wünscht sich mehr Deutsche, die Arabisch oder Polnisch lernen.', 'richtig',
            'Trop peu d’Allemands veulent apprendre ces langues : « Das finde ich schade. »'),
          richtigFalsch('q7', 'Das erste Treffen muss in der Volkshochschule stattfinden.', 'falsch',
            'La salle de l’université populaire est seulement recommandée (« empfehlen wir ») ; ensuite, les tandems se retrouvent où ils veulent.'),
          richtigFalsch('q8', 'Frau Martens rät, beim Treffen jeden Fehler sofort zu korrigieren.', 'falsch',
            'Elle conseille au contraire « nicht jeden Fehler korrigieren » et de noter deux ou trois erreurs importantes pour en parler à la fin.'),
          richtigFalsch('q9', 'Frau Martens hat Portugiesisch ohne Sprachkurs gelernt.', 'richtig',
            '« Einen Kurs habe ich nie besucht » : elle a appris en tandem avec une étudiante brésilienne.'),
          richtigFalsch('q10', 'Ein Tandem ist auch für Menschen ohne Vorkenntnisse gut geeignet.', 'falsch',
            'Pas pour les grands débutants : « Wer noch gar nichts versteht, sollte zuerst einen Grundkurs machen. »'),
        ],
        placements: [support(k('hoeren', 2, 'interview'), { caption: 'Interview mit Svenja Martens' })],
      },
      {
        teil: 3, title: 'Kurze Texte aus dem Vereinsleben',
        lesson: { description: lignes(KURZTEXTE) },
        questions: [
          richtigFalsch('q1', 'Text 1: Herr Lindqvist kann den Schlüssel am Freitagnachmittag abholen.', 'richtig',
            'Mme Hausmann dit : « Den Schlüssel können Sie am Freitag zwischen 16 und 18 Uhr bei mir im Büro abholen. »'),
          richtigFalsch('q2', 'Text 2: Die Fahrgäste können während der Fahrt die Toilette im Bus benutzen.', 'falsch',
            '« Leider ist die Toilette hier im Bus heute außer Betrieb » : il faut profiter de l’aire d’autoroute.'),
          richtigFalsch('q3', 'Text 3: Bei der Veranstaltung kann man verschiedene Sportarten selbst ausprobieren.', 'richtig',
            'Canoë, échecs, gymnastique : « an vielen Ständen dürfen Sie gleich mitmachen und ausprobieren ».'),
          richtigFalsch('q4', 'Text 4: Die Probe findet diese Woche an einem anderen Tag statt.', 'richtig',
            'La répétition du mercredi est annulée : « Wir proben stattdessen am Donnerstag zur gleichen Zeit. »'),
          richtigFalsch('q5', 'Text 5: Die Siegerehrung findet in der Sporthalle statt.', 'falsch',
            'La remise des prix a lieu « auf der Bühne vor der Halle », devant la salle et non dedans.'),
        ],
        placements: KURZTEXTE.map((caption, index) => support(k('hoeren', 3, `text${index + 1}`), { questionId: `q${index + 1}`, caption })),
      },
    ] }),

    // --- SCHREIBEN ---------------------------------------------------------------------------------------------------------
    epreuve('schreiben', { parts: [
      {
        teil: 1, title: 'Ein Brief an den Kulturverein',
        lesson: { description: lignes(
          'SITUATION',
          bi('Sie sind seit einem Jahr Mitglied im Kulturverein Ihrer Stadt. Die Vorsitzende, Frau Hollerbach, hat allen Mitgliedern diese E-Mail geschrieben:',
            'Vous êtes membre de l’association culturelle de votre ville depuis un an. La présidente, Mme Hollerbach, a écrit ce courriel à tous les membres :'),
          '',
          'Liebe Mitglieder,',
          'im September zeigen wir im Bürgerhaus unsere erste große Ausstellung: Bilder, Fotos und Keramik von Menschen aus unserer Stadt. Für die Vorbereitung und für die drei Ausstellungstage brauchen wir noch Hilfe. Wer hat Zeit und Lust? Bitte schreiben Sie mir bis Ende Juli.',
          'Herzliche Grüße',
          'Marlene Hollerbach',
          '',
          'AUFGABE',
          bi('Antworten Sie Frau Hollerbach. Schreiben Sie etwas zu allen vier Punkten:', 'Répondez à Mme Hollerbach en traitant les quatre points :'),
          `• ${bi('Ob und wann Sie helfen können', 'si vous pouvez aider, et quand')}`,
          `• ${bi('Welche Aufgabe Sie übernehmen möchten und warum', 'quelle tâche vous aimeriez prendre et pourquoi')}`,
          `• ${bi('Eine Frage zur Organisation', 'une question sur l’organisation')}`,
          `• ${bi('Ein Vorschlag für die Ausstellung', 'une proposition pour l’exposition')}`,
          bi('Denken Sie an Anrede, Einleitung, Schluss und Gruß.', 'Pensez à l’appel, à l’introduction, à la conclusion et à la salutation.'),
        ) },
        mission: {
          criteria: adapte(GRILLES.b1.ecrit, {
            aufgabe: 'Tâche : les quatre points (disponibilité, tâche choisie et raison, question sur l’organisation, proposition), registre semi-formel (Sie), appel et salutation',
          }),
        },
      },
    ] }),

    // --- SPRECHEN ----------------------------------------------------------------------------------------------------------
    epreuve('sprechen', { parts: [
      {
        teil: 1, title: 'Sich kennenlernen',
        lesson: { description: lignes(
          bi('Sie sind auf einem Kennenlernabend für neue Mitglieder eines Sportvereins. Ihre Partnerin Teresa spricht Sie an.',
            'Vous êtes à une soirée d’accueil des nouveaux membres d’un club de sport. Votre partenaire Teresa vous aborde.'),
          '',
          'STICHWÖRTER',
          '• Herkunft',
          '• Wohnort',
          '• Arbeit oder Ausbildung',
          '• Sprachen',
          '• Freizeit und Vereine',
        ) },
        mission: {
          criteria: adapte(GRILLES.b1.oral, {
            aufgabe: 'Tâche : présentation (origine, lieu de vie, travail, langues, loisirs), réponses aux deux questions de Teresa, une question en retour',
          }),
        },
        placements: [support(k('sprechen', 1, 'partnerin'), { caption: 'Teresa stellt sich vor' })],
      },
      {
        teil: 2, title: 'Über ein Thema sprechen: Ehrenamt auf Zeit',
        lesson: { description: lignes(
          'INFORMATION AUS DER ZEITUNG',
          '',
          'Ehrenamt auf Zeit',
          'Immer weniger Menschen übernehmen ein festes Amt in einem Verein, zum Beispiel als Kassenwart oder als Trainerin. Viele wollen sich nicht für Jahre verpflichten. Trotzdem engagieren sich heute nicht weniger Menschen als früher: Sie helfen lieber bei einzelnen Projekten, etwa bei einem Fest, einer Sammelaktion oder für ein paar Wochen in einer Kleiderkammer. Die Vereine müssen sich darauf einstellen.',
          '',
          bi('Berichten Sie kurz, was Sie gelesen haben. Sagen Sie Ihre Meinung und erzählen Sie von Ihren Erfahrungen. Antworten Sie dann auf die Frage von Teresa.',
            'Résumez brièvement ce que vous avez lu. Donnez votre avis et parlez de vos expériences. Répondez ensuite à la question de Teresa.'),
        ) },
        mission: {
          criteria: adapte(GRILLES.b1.oral, {
            aufgabe: 'Tâche : résumé de l’information, avis personnel, expérience, réaction à Teresa et réponse à sa question',
          }),
        },
        placements: [support(k('sprechen', 2, 'partnerin'), { caption: 'Teresa fragt nach Ihrem Text' })],
      },
      {
        teil: 3, title: 'Gemeinsam eine Abschiedsfeier planen',
        lesson: { description: lignes(
          'SITUATION',
          bi('Frau Ehrlich hat zwanzig Jahre lang die Kindergruppe Ihres Sportvereins geleitet. Im Juni hört sie auf. Sie und Teresa möchten für sie eine Abschiedsfeier organisieren.',
            'Mme Ehrlich a dirigé le groupe des enfants de votre club pendant vingt ans. Elle arrête en juin. Teresa et vous voulez lui organiser une fête d’adieu.'),
          '',
          'PLANUNG',
          '• Wann und wo feiern?',
          '• Wen einladen?',
          '• Welches Geschenk?',
          '• Essen und Getränke: Wer bringt was mit?',
        ) },
        mission: {
          criteria: adapte(GRILLES.b1.oral, {
            aufgabe: 'Tâche : propositions et réactions sur les quatre points (date et lieu, invités, cadeau, repas), accord final avec Teresa',
          }),
        },
        placements: [support(k('sprechen', 3, 'partnerin'), { caption: 'Teresa macht Vorschläge' })],
      },
    ] }),
  ],

  media: [
    // Hören, Teil 1 : cinq brèves, une voix chacune.
    son(k('hoeren', 1, 'nachricht1'), 'Nachricht 1 · Ein Preis für das Ehrenamt', [
      ['sprecherin', 'Die Stadt vergibt in diesem Jahr zum ersten Mal einen Preis für ehrenamtliches Engagement. Ausgezeichnet werden Menschen, die sich in ihrer Freizeit für andere einsetzen, zum Beispiel in Vereinen oder in der Nachbarschaft. Vorschläge können bis zum 31. März im Rathaus abgegeben werden.', 'Sprecherin'],
      ['sprecherin', 'Wichtig: Man kann nur andere Personen vorschlagen, nicht sich selbst. Eine Jury aus fünf Personen wählt die Preisträger aus. Der Preis ist mit tausend Euro verbunden und wird im Juni verliehen.', 'Sprecherin'],
    ]),
    son(k('hoeren', 1, 'nachricht2'), 'Nachricht 2 · Instrumente für Kinder', [
      ['sprecher', 'Die Musikschule sammelt ab Montag gebrauchte Instrumente. Gesucht werden vor allem Geigen, Flöten und Trompeten, die zu Hause nicht mehr gespielt werden. Ein Fachmann repariert die Instrumente. Dann werden sie an Kinder ausgeliehen, deren Eltern sich kein eigenes Instrument leisten können. Abgeben kann man sie montags bis freitags zwischen vierzehn und achtzehn Uhr im Sekretariat.', 'Sprecher'],
      ['sprecher', 'Auch Instrumente mit kleinen Schäden sind willkommen. Die Aktion läuft bis zu den Sommerferien.', 'Sprecher'],
    ]),
    son(k('hoeren', 1, 'nachricht3'), 'Nachricht 3 · Stadtfest und Verkehr', [
      ['sprecherin', 'Wegen des Stadtfests ist die Hauptstraße am kommenden Wochenende von Freitagabend bis Sonntagnacht für den Verkehr gesperrt. Die Buslinien 3 und 5 fahren in dieser Zeit eine Umleitung über den Bahnhof. Besucherinnen und Besucher sollen ihr Auto am besten zu Hause lassen, denn auf dem Parkplatz am Stadion gibt es nur wenige freie Plätze.', 'Sprecherin'],
      ['sprecherin', 'Das Fest beginnt am Freitag um achtzehn Uhr mit einem Konzert auf dem Marktplatz.', 'Sprecherin'],
    ]),
    son(k('hoeren', 1, 'nachricht4'), 'Nachricht 4 · Keramik im Rathaus', [
      ['sprecher', 'Die Töpfergruppe der Volkshochschule zeigt ab Montag ihre Arbeiten im Foyer des Rathauses. Zu sehen sind Vasen, Schalen und kleine Figuren aus den letzten zwei Jahren. Die Ausstellung ist bis Ende des Monats von Montag bis Freitag während der Öffnungszeiten des Rathauses geöffnet. Der Eintritt ist frei. Viele Stücke kann man auch kaufen, das Geld bekommt ein Kinderheim in der Stadt.', 'Sprecher'],
      ['sprecher', 'Am Eröffnungsabend zeigt die Gruppe außerdem, wie man an der Drehscheibe arbeitet.', 'Sprecher'],
    ]),
    son(k('hoeren', 1, 'nachricht5'), 'Nachricht 5 · Sturmschaden am Vereinsheim', [
      ['sprecherin', 'Gute Nachricht für den Fußballverein im Ortsteil Nord: Nach dem Sturm in der vergangenen Woche ist das Dach des Vereinsheims inzwischen repariert. Die Umkleiden bleiben allerdings bis Ende Mai geschlossen. So lange trainieren die Mannschaften auf dem Platz des Nachbarvereins im Ortsteil Süd. Die Heimspiele finden aber wie geplant statt.', 'Sprecherin'],
      ['sprecherin', 'Der Verein bedankt sich bei allen Mitgliedern, die beim Aufräumen geholfen haben. Den größten Teil des Schadens zahlt die Versicherung.', 'Sprecherin'],
    ]),
    // Hören, Teil 2 : entretien radiophonique.
    son(k('hoeren', 2, 'interview'), 'Interview · Sprachen lernen im Tandem', [
      ['mann', 'Guten Tag und willkommen bei „Treffpunkt Stadt“. Sprachen lernen ohne Kurs und ohne Geld, das verspricht das Tandemprogramm der Volkshochschule. Bei mir im Studio ist Svenja Martens, die das Programm seit vier Jahren betreut. Frau Martens, vielleicht für alle, die das Wort noch nie gehört haben: Wie funktioniert so ein Tandem?', 'Moderator'],
      ['frau3', 'Ganz einfach: Zwei Menschen mit verschiedenen Muttersprachen treffen sich regelmäßig und bringen sich gegenseitig ihre Sprache bei. Die eine Hälfte der Zeit spricht man zum Beispiel Deutsch, die andere Hälfte Italienisch. Es gibt keinen Lehrer und keinen Stundenplan, die beiden entscheiden alles selbst.', 'Svenja Martens'],
      ['mann', 'Und wie findet man einen Partner?', 'Moderator'],
      ['frau3', 'Man füllt bei uns einen Fragebogen aus: Welche Sprache spricht man, welche möchte man lernen, wann hat man Zeit? Wir fragen auch nach Hobbys, denn wer gemeinsame Interessen hat, hat sich mehr zu erzählen. Dann suchen wir ein passendes Paar zusammen. Das dauert meistens zwei bis drei Wochen.', 'Svenja Martens'],
      ['mann', 'Wie viele Tandems gibt es im Moment?', 'Moderator'],
      ['frau3', 'Zurzeit sind es ungefähr hundertzwanzig Paare. Die jüngste Teilnehmerin ist siebzehn, der älteste Teilnehmer ist über achtzig. Er lernt Griechisch, weil er jeden Sommer auf einer kleinen Insel Urlaub macht und sich dort endlich mit den Nachbarn unterhalten möchte.', 'Svenja Martens'],
      ['mann', 'Ist das Angebot wirklich kostenlos?', 'Moderator'],
      ['frau3', 'Ja, die Vermittlung kostet nichts. Wir bitten nur um eine Sache: Wer nicht mehr mitmachen möchte, soll uns Bescheid sagen. Leider melden sich manche einfach nicht mehr, und dann wartet der Partner vergeblich.', 'Svenja Martens'],
      ['mann', 'Welche Sprachen sind denn besonders gefragt?', 'Moderator'],
      ['frau3', 'Spanisch und Italienisch, und das schon seit Jahren. Da haben wir mehr Interessenten als Partner. Bei Arabisch oder Polnisch ist es umgekehrt: Viele Menschen möchten ihr Deutsch verbessern und bieten diese Sprachen an, aber es gibt zu wenige Deutsche, die sie lernen wollen. Das finde ich schade.', 'Svenja Martens'],
      ['mann', 'Wo treffen sich die Tandems?', 'Moderator'],
      ['frau3', 'Wo sie möchten: im Café, im Park oder bei jemandem zu Hause. Für das erste Treffen empfehlen wir aber unseren Raum in der Volkshochschule. Dann bin ich auch da, stelle die beiden einander vor und gebe ein paar Tipps.', 'Svenja Martens'],
      ['mann', 'Was für Tipps sind das?', 'Moderator'],
      ['frau3', 'Zum Beispiel: die Zeit wirklich gerecht teilen. Sonst sprechen viele fast nur Deutsch, weil das leichter ist. Und: nicht jeden Fehler korrigieren. Besser ist es, sich zwei oder drei wichtige Fehler zu merken und am Ende des Treffens darüber zu sprechen.', 'Svenja Martens'],
      ['mann', 'Und wie oft sollte man sich treffen?', 'Moderator'],
      ['frau3', 'Am besten einmal pro Woche, und dann mindestens eine Stunde. Wer sich nur alle paar Wochen sieht, vergisst zu viel. Außerdem hilft es, vorher ein Thema auszumachen, zum Beispiel Kochen, Musik oder die eigene Stadt. Dann gehen einem die Wörter nicht so schnell aus.', 'Svenja Martens'],
      ['mann', 'Haben Sie selbst Erfahrungen mit einem Tandem?', 'Moderator'],
      ['frau3', 'Oh ja. Ich habe während des Studiums Portugiesisch gelernt, mit einer Studentin aus Brasilien. Einen Kurs habe ich nie besucht. Wir haben uns jeden Mittwoch in der Mensa getroffen. Nach einem Jahr konnte ich mich gut unterhalten, und wir sind bis heute befreundet.', 'Svenja Martens'],
      ['mann', 'Zum Schluss: Für wen ist ein Tandem nicht das Richtige?', 'Moderator'],
      ['frau3', 'Für absolute Anfänger. Wer noch gar nichts versteht, sollte zuerst einen Grundkurs machen. Ein Tandem ist ideal, wenn man schon ein bisschen sprechen kann und mehr Praxis braucht.', 'Svenja Martens'],
      ['mann', 'Und wo bekommt man den Fragebogen?', 'Moderator'],
      ['frau3', 'An der Anmeldung im Erdgeschoss der Volkshochschule. Man kann ihn dort gleich ausfüllen und abgeben, und bei Fragen helfen die Kolleginnen gern weiter.', 'Svenja Martens'],
      ['mann', 'Frau Martens, vielen Dank für das Gespräch.', 'Moderator'],
    ]),
    // Hören, Teil 3 : cinq documents courts.
    son(k('hoeren', 3, 'text1'), 'Text 1 · Anruf aus dem Gemeindezentrum', [
      ['frau2', 'Guten Tag, Herr Lindqvist, hier ist Gisela Hausmann vom Gemeindezentrum. Sie hatten nach dem großen Saal für Samstag, den 8. November, gefragt. Der Saal ist an diesem Tag noch frei, und ich habe ihn bis Mittwoch für Sie reserviert.', 'Gisela Hausmann'],
      ['frau2', 'Den Schlüssel können Sie am Freitag zwischen 16 und 18 Uhr bei mir im Büro abholen. Bringen Sie dann bitte auch die Kaution von hundert Euro in bar mit. Und noch ein Hinweis zur Musik: Ab zweiundzwanzig Uhr bitte nur noch leise. Auf Wiederhören!', 'Gisela Hausmann'],
    ]),
    son(k('hoeren', 3, 'text2'), 'Text 2 · Durchsage im Reisebus', [
      ['sprecher', 'Liebe Fahrgäste, in wenigen Minuten erreichen wir die Raststätte. Wir machen dort eine halbe Stunde Pause. Bitte seien Sie pünktlich um Viertel nach elf wieder am Bus, denn wir möchten rechtzeitig zur Stadtführung ankommen. Von der Raststätte sind es danach noch etwa fünfzig Minuten.', 'Busfahrer'],
      ['sprecher', 'Leider ist die Toilette hier im Bus heute außer Betrieb. Nutzen Sie also bitte die Gelegenheit an der Raststätte. Lassen Sie außerdem keine Wertsachen im Bus liegen. Vielen Dank!', 'Busfahrer'],
    ]),
    son(k('hoeren', 3, 'text3'), 'Text 3 · Veranstaltungstipp im Radio', [
      ['mann3', 'Und hier noch ein Tipp für Sonntag: Im Bürgerhaus stellen sich von elf bis siebzehn Uhr mehr als vierzig Vereine aus unserer Stadt vor.', 'Moderator'],
      ['mann3', 'Die Bürgermeisterin eröffnet den Tag um elf Uhr mit einer kurzen Begrüßung. Ob Kanu, Schach oder Kunstturnen: An vielen Ständen dürfen Sie gleich mitmachen und ausprobieren. Für Kinder gibt es eine Rallye mit kleinen Preisen. Der Eintritt ist frei, und wer sich direkt anmeldet, bekommt bei vielen Vereinen den ersten Monat geschenkt.', 'Moderator'],
    ]),
    son(k('hoeren', 3, 'text4'), 'Text 4 · Sprachnachricht der Theatergruppe', [
      ['mann2', 'Hallo, hier ist Konstantin von der Theatergruppe. Kurze Info an alle: Die Probe am Mittwoch fällt aus, weil der Saal renoviert wird. Wir proben stattdessen am Donnerstag zur gleichen Zeit, also um halb acht. Und bringt diesmal bitte eure Kostüme mit, denn wir spielen das Stück zum ersten Mal ganz durch, mit Licht und Musik.', 'Konstantin'],
      ['mann2', 'Wer am Donnerstag nicht kann, schreibt mir bitte bis morgen Abend eine kurze Nachricht. Bis Donnerstag!', 'Konstantin'],
    ]),
    son(k('hoeren', 3, 'text5'), 'Text 5 · Durchsage auf dem Sportplatz', [
      ['frau', 'Achtung, eine Durchsage: Die Siegerehrung des Tischtennisturniers beginnt um siebzehn Uhr auf der Bühne vor der Halle. Außerdem bitten wir den Fahrer oder die Fahrerin des roten Kleinwagens, der vor der Einfahrt zum Sportplatz steht, das Auto sofort wegzufahren. Der Lieferwagen mit den Getränken kann sonst nicht durchfahren.', 'Durchsage'],
      ['frau', 'Und noch eine Bitte: Fundsachen geben Sie bitte am Turniertisch neben dem Eingang ab. Vielen Dank!', 'Durchsage'],
    ]),
    // Sprechen : partenaire simulée (Teresa).
    son(k('sprechen', 1, 'partnerin'), 'Sich kennenlernen · Teresa', [
      ['frau2', 'Hallo! Ich glaube, wir kennen uns noch nicht. Ich bin Teresa. Ich komme aus Portugal und wohne seit zwei Jahren hier in der Stadt. Ich arbeite als Physiotherapeutin in einer Praxis am Marktplatz. Und du? Erzähl doch mal: Woher kommst du, und was machst du beruflich?', 'Teresa'],
      pause(3),
      ['frau2', 'Ah, interessant! Und wie ist das mit Hobbys, was machst du am Wochenende? Welche Sprachen sprichst du eigentlich?', 'Teresa'],
    ]),
    son(k('sprechen', 2, 'partnerin'), 'Ehrenamt auf Zeit · Teresa', [
      ['frau2', 'Du hast ja einen Text über das Ehrenamt gelesen. Erzähl doch mal: Worum geht es da, und was denkst du darüber?', 'Teresa'],
      pause(3),
      ['frau2', 'Das kann ich gut verstehen. Ich habe letzten Sommer beim Fest unseres Vereins am Kuchenstand geholfen, aber nur an einem Wochenende. Ein festes Amt möchte ich im Moment nicht, dafür habe ich neben der Arbeit keine Zeit. Wie ist das bei dir: Hast du dich schon einmal ehrenamtlich engagiert?', 'Teresa'],
    ]),
    son(k('sprechen', 3, 'partnerin'), 'Abschiedsfeier planen · Vorschläge von Teresa', [
      ['frau2', 'Also, ich finde, wir sollten direkt nach dem letzten Training feiern, an einem Samstagnachmittag in der Turnhalle. Was meinst du?', 'Teresa'],
      pause(3),
      ['frau2', 'Gut. Und wen laden wir ein? Nur die Kinder, oder auch die Eltern und die anderen Trainer?', 'Teresa'],
      pause(3),
      ['frau2', 'Beim Geschenk bin ich unsicher. Vielleicht ein Fotobuch mit Bildern aus zwanzig Jahren? Oder hast du eine bessere Idee?', 'Teresa'],
      pause(3),
      ['frau2', 'Und zum Essen: Ich kann einen Kuchen backen. Was könntest du mitbringen? Und wer kümmert sich um die Getränke?', 'Teresa'],
    ]),
  ],
};

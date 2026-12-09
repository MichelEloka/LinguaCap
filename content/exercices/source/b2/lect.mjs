// Banque B2 · compréhension écrite (lot R3, EVO-045) : douze textes originaux de 350 à 600 mots (portrait, forum,
// commentaire, article de magazine avec graphique, règlement, reportage, lettres de lecteurs, article économique, article
// scientifique, interview, échange de courriels, programme de festival), six questions chacun : position de l'auteur,
// détail, « Richtig / Falsch / Steht nicht im Text », titres et paragraphes, intention, inférence à quatre options.
// Consignes, énoncés et explications en allemand avec aide française repliée ([fr?]).
// Les numéros b2-x-lect-13 et suivants sont réservés aux textes adaptés ajoutés par le lot M1 (_media.mjs).
import { aide, choice, fill, image, lignes, match, niveau, support } from '../../lib.mjs';

const { K, richtigFalsch } = niveau('b2');
const rfn = (id, statement, answer, explanation) => richtigFalsch(id, statement, answer, explanation, { troisieme: 'text' });

// Textes repris dans la description et dans les documents rendus.
const FORUM = [
  ['Jonas_HR', 'Unsere Geschäftsführung überlegt, ab dem nächsten Jahr eine Vier-Tage-Woche einzuführen, bei vollem Gehalt und mit 36 '
    + 'statt 40 Stunden. Ich arbeite in der Personalabteilung und soll bis Ende des Monats Argumente sammeln. Bei uns gibt es '
    + 'Büroarbeitsplätze, aber auch einen Kundenservice, der von Montag bis Freitag erreichbar sein muss. Wer hat so ein Modell schon '
    + 'ausprobiert? Was hat funktioniert, was nicht?'],
  ['Birgit_S', 'Wir haben vor zwei Jahren umgestellt, und ich möchte nicht mehr zurück. Der freie Freitag ist für mich echte Erholung, '
    + 'nicht nur Zeit für Einkäufe und Arzttermine. Das Erstaunliche: Wir schaffen in vier Tagen fast genauso viel wie früher in fünf. '
    + 'Allerdings haben wir dafür auch unsere Besprechungen radikal gekürzt. Wer früher drei Meetings am Tag hatte, hat heute vielleicht '
    + 'eins. Das dürfte der eigentliche Grund für den Erfolg sein.'],
  ['Murat_K', 'Ich will niemandem die Freude verderben, aber bei uns hat es nicht geklappt. Wir sind ein kleines Handwerksunternehmen, '
    + 'und unsere Kunden wollen nun mal auch freitags jemanden erreichen. Am Ende haben die Kollegen ihre freien Tage untereinander '
    + 'getauscht, und keiner wusste mehr, wer wann da ist. Nach einem Jahr haben wir das Experiment beendet. Für Büros mag das Modell '
    + 'passen, für Betriebe wie unseren eher nicht.'],
  ['Frau_Lindqvist', '@Jonas_HR: Der Kundenservice muss kein Hindernis sein. Bei uns sind die freien Tage gestaffelt: Die eine Hälfte '
    + 'des Teams hat montags frei, die andere freitags. So sind wir an fünf Tagen erreichbar. Wichtig ist nur, dass das gut geplant und '
    + 'von Anfang an klar geregelt wird. Und noch ein Tipp: Führt das Modell zuerst für sechs Monate als Pilotphase ein und fragt '
    + 'danach alle Beteiligten. Dann kann man immer noch nachsteuern.'],
  ['Paul_R', 'Mal eine kritische Stimme: 36 Stunden in vier Tagen bedeuten neun Stunden pro Tag. Das muss man erst einmal durchhalten. Ich '
    + 'habe zwei kleine Kinder und muss jeden Nachmittag um vier an der Kita sein. Ein langer Arbeitstag ist für mich schwieriger als '
    + 'ein kurzer Arbeitstag mehr. Ich würde mir eher wünschen, dass man zwischen verschiedenen Modellen wählen kann.'],
  ['Jonas_HR', 'Danke euch allen! Die gestaffelten freien Tage und die Pilotphase werde ich auf jeden Fall vorschlagen. Und Pauls Punkt '
    + 'ist berechtigt: Vielleicht bieten wir am Ende beides an.'],
];
const LESERBRIEFE = [
  ['A', 'Dr. Karin Seidel, Hohenfeld', 'Ich unterstütze die Energiewende, und zwar nicht erst seit gestern: Auf unserem Dach liegt seit '
    + 'Jahren eine Solaranlage. Gerade deshalb ärgere ich mich über die Art, wie dieses Projekt geplant wurde. Die Bürgerinnen und Bürger '
    + 'haben aus der Zeitung davon erfahren, als die Verträge mit dem Betreiber schon fast unterschrieben waren. Bis heute weiß niemand '
    + 'genau, wie hoch die Anlagen werden und wie weit sie von den ersten Häusern entfernt stehen sollen. Auch wenn die Windräder am '
    + 'Ende sinnvoll sein sollten: Ein solches Vorgehen zerstört Vertrauen. Ich fordere den Gemeinderat auf, vor einer Entscheidung eine '
    + 'Bürgerversammlung einzuberufen.'],
  ['B', 'Thomas Engel, Ortsteil Mühlbach', 'Wer am Eichenberg spazieren geht, weiß, was hier auf dem Spiel steht. Für jedes Windrad '
    + 'müsste fast ein Hektar Wald gerodet werden, dazu kämen breite Zufahrtswege für die Baufahrzeuge. Im Gutachten ist von einem '
    + 'Rotmilan-Paar die Rede, das in unmittelbarer Nähe brütet. Außerdem würde man die Anlagen bei klarem Wetter von fast jedem Punkt '
    + 'im Tal aus sehen. Ich bin nicht grundsätzlich gegen Windkraft, aber warum muss es ausgerechnet ein Wald sein? Entlang der '
    + 'Autobahn gibt es genügend Flächen, auf denen niemand spazieren geht.'],
  ['C', 'Leonie Brandt, 17, Hohenfeld', 'Ich lese in diesem Streit viel über Spazierwege, aber wenig über die Zukunft. Selbst wenn ein '
    + 'Stück Wald verloren geht: Die Folgen der Erderwärmung werden für den Wald viel schlimmer sein. Schon heute sterben am Eichenberg '
    + 'die Fichten, weil die Sommer zu trocken sind. Außerdem bekäme die Gemeinde jedes Jahr Geld vom Betreiber, das sie zum Beispiel '
    + 'in die Sanierung der Schule stecken könnte. Meine Generation wird mit den Entscheidungen leben müssen, die jetzt getroffen werden. '
    + 'Ich hoffe, dass der Gemeinderat den Mut hat, Ja zu sagen.'],
  ['D', 'Werner Haas, Landwirt, Hohenfeld', 'In der ganzen Diskussion fehlt mir ein Punkt: Wer verdient eigentlich an den Windrädern? '
    + 'Bisher soll das Projekt von einem großen Energieunternehmen gebaut werden, das auch die Gewinne erhält. In anderen Gemeinden '
    + 'haben sich Bürgerinnen und Bürger zu einer Energiegenossenschaft zusammengeschlossen und die Anlagen selbst finanziert. Dann '
    + 'bleibt das Geld im Ort, und die Akzeptanz ist erfahrungsgemäß viel höher. Ich selbst würde mich sofort beteiligen, auch wenn ich '
    + 'dem Projekt bisher eher skeptisch gegenüberstand. Warum versuchen wir das nicht auch?'],
];
const PROGRAMM = [
  ['Fr 19.00', 'Stadthalle', 'Eröffnung: Lesung „Siebzehn Koffer“, danach Empfang', '12 €'],
  ['Fr 21.30', 'Kino Lichtspiel', 'Spielfilm „Winter in Kautokeino“ (OmU, 104 Min.)', '9 €'],
  ['Sa 10.30', 'Stadtbibliothek', '„Erste Seiten“: Jugendliche ab 14 lesen eigene Texte', 'frei, mit Anmeldung'],
  ['Sa 15.00', 'Kino Lichtspiel', '„Vom Buch zum Film“: Gespräch', '6 €'],
  ['Sa 20.00', 'Seebühne', '„Kino unter Sternen“: Stummfilm mit Klaviertrio', '14 €'],
  ['So 11.00', 'Café Ufer', 'Literarisches Frühstück', '18 €, nur Vorverkauf'],
  ['So 16.00', 'Kino Lichtspiel', 'Kurzfilme aus der Region', 'frei, Spende erbeten'],
];

export default {
  type: 'lect',
  objective: 'Comprendre des textes de 350 à 600 mots (portrait, forum, commentaire, règlement, lettres de lecteurs, articles, '
    + 'interview, courriels, programme) : position de l’auteur, arguments, informations précises, intentions et sous-entendus.',
  series: [
    // 01 · Portrait : une famille trilingue (Konjunktiv II passé)
    {
      id: 'b2-x-lect-01', title: 'Porträt: Drei Sprachen am Küchentisch', tags: ['thema:lebenswege', 'gram:konjunktiv2-vergangenheit'],
      difficulty: 2, estimatedMinutes: 14,
      lesson: { description: lignes(K.lesen,
        aide('Situation: Ein Familienmagazin stellt eine mehrsprachige Familie vor.', 'Situation : un magazine pour les familles présente une famille plurilingue.'), '',
        'DREI SPRACHEN AM KÜCHENTISCH', '',
        '(A) Beim Abendessen der Familie Nowak-Ferreira in Leipzig geht es lebhaft zu. Der siebenjährige Tomás erzählt seiner Mutter auf '
          + 'Portugiesisch von der Schule, fragt seinen Vater auf Polnisch nach dem Salz und streitet sich mit seiner Schwester Ana auf '
          + 'Deutsch darüber, wer morgen mit dem Hund rausgehen muss. „Für Besucher klingt das chaotisch“, sagt die Mutter, Juliana '
          + 'Ferreira, die vor zwölf Jahren aus Brasilien nach Deutschland kam. „Für uns ist es ganz normal.“', '',
        '(B) Selbstverständlich war das nicht immer. Als Tomás mit drei Jahren kaum sprach, riet eine Kinderärztin den Eltern, sich auf '
          + 'eine einzige Sprache zu konzentrieren. „Hätten wir damals auf sie gehört, hätten wir zu Hause nur noch Deutsch gesprochen, '
          + 'eine Sprache, die keiner von uns beiden wirklich gut beherrschte“, erinnert sich der Vater, Piotr Nowak. Stattdessen holten sich '
          + 'die Eltern Rat bei einer Sprachtherapeutin. Ihre Einschätzung: Mehrsprachigkeit verursacht keine Sprachstörungen. Manche '
          + 'Kinder beginnen etwas später zu sprechen, holen den Rückstand aber in der Regel schnell auf. Ein halbes Jahr später redete Tomás '
          + 'ohne Pause, und zwar in drei Sprachen.', '',
        '(C) Seitdem folgt die Familie einer einfachen Regel: Jeder Elternteil spricht mit den Kindern seine eigene Muttersprache. '
          + 'Untereinander sprechen Juliana und Piotr Deutsch, weil das die Sprache ist, in der sie sich kennengelernt haben, in einem '
          + 'Integrationskurs. Fachleute nennen dieses Modell „eine Person, eine Sprache“. Es funktioniere aber nur, wenn die Kinder genug '
          + 'Kontakt mit jeder Sprache hätten, betont die Sprachtherapeutin. Deshalb telefonieren die Kinder jeden Sonntag per Video mit den '
          + 'Großeltern in Porto Alegre und Krakau, und in den Sommerferien reist die Familie abwechselnd nach Polen und nach Brasilien.', '',
        '(D) Doch Mehrsprachigkeit ist auch Arbeit. Ana, die mittlerweile zwölf ist, antwortet ihrer Mutter immer öfter auf Deutsch. „Das '
          + 'ist typisch für dieses Alter“, sagt Juliana. „Die Sprache der Freunde wird plötzlich wichtiger als die Sprache der Familie.“ Sie '
          + 'besteht trotzdem darauf, dass zu Hause Portugiesisch gesprochen wird, und hat für Ana eine brasilianische Jugendserie gefunden, '
          + 'von der ihre Tochter inzwischen begeistert ist.', '',
        '(E) Ob sich der Aufwand lohnt? Piotr muss nicht lange überlegen. „Unsere Kinder können mit ihren Großeltern über alles reden, nicht '
          + 'nur über das Wetter. Das ist für mich das wichtigste Argument.“ Und Ana hat ihre eigene Antwort gefunden: Sie möchte später '
          + 'Dolmetscherin werden.') },
      questions: [
        match('q1', aide('Welche Überschrift passt zu welchem Absatz? Ordnen Sie zu.', 'Quel intertitre convient à quel paragraphe ? Associez.'), [
          ['Absatz A', 'Ein ganz normales Abendessen'], ['Absatz B', 'Ein Rat, dem die Eltern nicht folgten'], ['Absatz C', 'Eine Regel für alle'],
          ['Absatz D', 'Wenn die Kinder größer werden'], ['Absatz E', 'Warum sich die Mühe lohnt']],
          aide('A beschreibt eine typische Szene beim Essen, B den Rat der Kinderärztin und die Entscheidung der Eltern, C das Modell „eine '
            + 'Person, eine Sprache“, D die Schwierigkeiten mit der zwölfjährigen Ana, E die Bilanz der Familie.',
            'Scène du dîner, conseil non suivi, règle familiale, adolescence, bilan.')),
        rfn('q2', 'Die Kinderärztin hatte den Eltern empfohlen, mit Tomás nur eine Sprache zu sprechen.', 'richtig',
          aide('Richtig: Sie „riet … den Eltern, sich auf eine einzige Sprache zu konzentrieren“.', 'Vrai : la pédiatre conseillait une seule langue.')),
        choice('q3', aide('Was drückt Piotr Nowak mit dem Satz „Hätten wir damals auf sie gehört, …“ aus?', 'Qu’exprime Piotr Nowak avec cette phrase ?'), [
          ['Die Eltern bedauern, dass sie dem Rat der Ärztin gefolgt sind.'], ['Die Eltern sind froh, dass sie dem Rat nicht gefolgt sind.', true],
          ['Die Eltern sprechen heute zu Hause nur noch Deutsch.'], ['Die Eltern konnten damals überhaupt kein Deutsch.']],
          aide('Der Konjunktiv II der Vergangenheit („hätten … gehört, hätten … gesprochen“) beschreibt etwas, das nicht passiert ist. Die '
            + 'Eltern haben nicht auf die Ärztin gehört, und Piotr erklärt, warum das gut war: Sie hätten sonst in einer Sprache gesprochen, '
            + 'die sie nicht gut beherrschten. Ganz ohne Deutsch waren sie nicht, sie haben sich ja in einem Integrationskurs kennengelernt.',
            'Konjunktiv II passé : une situation qui ne s’est pas produite. Les parents n’ont pas suivi le conseil, et s’en félicitent.')),
        rfn('q4', 'Juliana und Piotr haben sich in Leipzig kennengelernt.', 'nicht',
          aide('Steht nicht im Text: Wir erfahren nur, dass sie sich in einem Integrationskurs kennengelernt haben. In welcher Stadt das war, '
            + 'sagt der Artikel nicht.', 'Non mentionné : on sait seulement qu’ils se sont rencontrés dans un cours d’intégration.')),
        choice('q5', aide('Unter welcher Bedingung funktioniert das Modell „eine Person, eine Sprache“ laut der Sprachtherapeutin?',
          'À quelle condition le modèle « une personne, une langue » fonctionne-t-il selon l’orthophoniste ?'), [
          ['Wenn die Kinder mit jeder Sprache genug Kontakt haben.', true], ['Wenn die Eltern untereinander dieselbe Sprache sprechen.'],
          ['Wenn die Kinder früh eine zweisprachige Schule besuchen.']],
          aide('Die Therapeutin wird in indirekter Rede zitiert: „Es funktioniere aber nur, wenn die Kinder genug Kontakt mit jeder Sprache '
            + 'hätten.“ Deshalb die Videotelefonate und die Reisen.', 'Il faut un contact suffisant avec chaque langue : d’où les appels vidéo et les voyages.')),
        choice('q6', aide('Wie reagiert Juliana darauf, dass Ana ihr oft auf Deutsch antwortet?', 'Comment Juliana réagit-elle quand Ana lui répond souvent en allemand ?'), [
          ['Sie akzeptiert es einfach, weil es für das Alter typisch ist.'], ['Sie spricht seitdem selbst Deutsch mit ihrer Tochter.'],
          ['Sie verbietet Ana den Kontakt mit deutschen Freunden.'], ['Sie bleibt beim Portugiesischen und sucht neue Anreize.', true]],
          aide('Juliana findet das Verhalten zwar „typisch für dieses Alter“, „besteht trotzdem darauf“, dass zu Hause Portugiesisch '
            + 'gesprochen wird, und motiviert Ana mit einer brasilianischen Jugendserie. Sie akzeptiert es also nicht einfach.',
            'Elle comprend, mais maintient le portugais et motive sa fille avec une série brésilienne.')),
      ],
    },

    // 02 · Forum : la semaine de quatre jours (verbes de modalité au sens subjectif)
    {
      id: 'b2-x-lect-02', title: 'Forum: Vier Tage arbeiten, und dann?', tags: ['thema:arbeitswelt', 'gram:modalverben-subjektiv'],
      difficulty: 1, estimatedMinutes: 13,
      lesson: { description: lignes(K.lesen,
        aide('Situation: In einem Forum für Berufstätige diskutieren Nutzerinnen und Nutzer über die Vier-Tage-Woche.',
          'Situation : sur un forum de professionnels, des utilisateurs discutent de la semaine de quatre jours.'), '',
        'FORUM ARBEITSLEBEN: VIER-TAGE-WOCHE – WER HAT ERFAHRUNGEN?', '',
        ...FORUM.flatMap(([author, text]) => [`${author}: ${text}`, '']).slice(0, -1)) },
      questions: [
        choice('q1', aide('Warum schreibt Jonas den ersten Beitrag?', 'Pourquoi Jonas écrit-il le premier message ?'), [
          ['Er sammelt Erfahrungen für eine Entscheidung in seiner Firma.', true], ['Er möchte seine Chefs von der Vier-Tage-Woche überzeugen.'],
          ['Er sucht eine neue Stelle mit einer Vier-Tage-Woche.'], ['Er beschwert sich über zu lange Arbeitstage in seiner Firma.']],
          aide('Jonas „soll bis Ende des Monats Argumente sammeln“, weil die Geschäftsführung die Vier-Tage-Woche „überlegt“. Er fragt nach '
            + 'Erfahrungen, nicht nach Unterstützung für eine eigene Meinung.', 'Il rassemble des arguments pour une décision de sa direction.')),
        match('q2', aide('Wer sagt was? Ordnen Sie zu.', 'Qui dit quoi ? Associez.'), [
          ['Birgit', 'Weniger Besprechungen haben das Modell möglich gemacht.'], ['Murat', 'In meinem Betrieb wurde das Modell wieder abgeschafft.'],
          ['Frau Lindqvist', 'Man kann die freien Tage im Team verteilen.'], ['Paul', 'Lange Arbeitstage passen schlecht zu meinem Familienleben.']],
          aide('Birgit nennt die gekürzten Besprechungen, Murat berichtet vom Ende des Experiments, Frau Lindqvist von gestaffelten freien '
            + 'Tagen, Paul von seinen Kindern und der Kita um vier Uhr.', 'Réunions réduites, essai abandonné, jours libres échelonnés, contraintes familiales.')),
        choice('q3', aide('Wie ist Birgits Satz „Das dürfte der eigentliche Grund für den Erfolg sein“ zu verstehen?',
          'Comment comprendre la phrase de Birgit ?'), [
          ['Sie ist sicher, dass der freie Freitag der Grund für den Erfolg ist.'], ['Sie fordert, dass alle Firmen weniger Besprechungen erlauben.'],
          ['Sie vermutet, dass vor allem die kürzeren Besprechungen entscheidend sind.', true]],
          aide('„Dürfte“ drückt hier eine Vermutung aus, keine Erlaubnis: Birgit hält es für wahrscheinlich, dass die gekürzten Besprechungen '
            + 'den Erfolg erklären. Sicher ist sie sich nicht, und eine Forderung stellt sie auch nicht.',
            'dürfte = supposition (« cela doit sans doute être… »), pas une permission.')),
        rfn('q4', 'Murats Firma hat die Vier-Tage-Woche nach einem Jahr wieder beendet.', 'richtig',
          aide('Richtig: „Nach einem Jahr haben wir das Experiment beendet.“', 'Vrai : l’essai a pris fin au bout d’un an.')),
        rfn('q5', 'In Frau Lindqvists Firma hat das ganze Team freitags frei.', 'falsch',
          aide('Falsch: Die freien Tage sind „gestaffelt“, die eine Hälfte hat montags frei, die andere freitags. So bleibt die Firma an fünf '
            + 'Tagen erreichbar.', 'Faux : une moitié de l’équipe a son lundi, l’autre son vendredi.')),
        choice('q6', aide('Welche Haltung zeigt Jonas am Ende der Diskussion?', 'Quelle attitude Jonas montre-t-il à la fin de la discussion ?'), [
          ['Er hält die Vier-Tage-Woche inzwischen für unrealistisch.'], ['Er will nur das Modell von Birgits Firma übernehmen.'],
          ['Er wartet zuerst die Entscheidung der Geschäftsführung ab.'], ['Er greift Ideen aus mehreren Beiträgen auf.', true]],
          aide('Jonas will die gestaffelten Tage (Frau Lindqvist) und die Pilotphase vorschlagen und hält Pauls Einwand für berechtigt. Er '
            + 'übernimmt also Vorschläge von mehreren Personen.', 'Il reprend des idées de plusieurs participants.')),
      ],
    },

    // 03 · Commentaire : interdire le téléphone à l'école (cohésion du texte)
    {
      id: 'b2-x-lect-03', title: 'Kommentar: Handyverbot an Schulen', tags: ['thema:bildung', 'gram:textkohaerenz'], difficulty: 3,
      estimatedMinutes: 15,
      lesson: { description: lignes(K.lesen,
        aide('Situation: In einer Tageszeitung kommentiert eine Redakteurin einen Beschluss der Landesregierung.',
          'Situation : dans un quotidien, une journaliste commente une décision du gouvernement régional.'), '',
        'WEG MIT DEM HANDY – UND DANN?', 'Ein Kommentar von Sabine Rehwald', '',
        '(1) Ab dem kommenden Schuljahr sollen Smartphones an allen Schulen des Landes tabu sein, im Unterricht ebenso wie in den Pausen. So '
          + 'hat es die Landesregierung in der vergangenen Woche beschlossen. Eltern und Lehrkräfte reagieren überwiegend erleichtert, und auf '
          + 'den ersten Blick ist das verständlich: Wer einmal gesehen hat, wie eine ganze Klasse in der großen Pause schweigend auf '
          + 'Bildschirme starrt, wünscht sich den Schulhof von früher zurück.', '',
        '(2) Tatsächlich sprechen einige Argumente für das Verbot. Lehrerinnen und Lehrer berichten seit Jahren, dass die Konzentration '
          + 'ihrer Schüler nachlässt, sobald ein Handy auf dem Tisch liegt, selbst dann, wenn es ausgeschaltet ist. Hinzu kommt das Problem '
          + 'des Cybermobbings: Beleidigende Fotos und Videos entstehen nicht selten auf dem Schulgelände und verbreiten sich innerhalb von '
          + 'Minuten. Ein Verbot kann solche Fälle zumindest erschweren. Manche Schulen, die Handys bereits verbannt haben, berichten außerdem, '
          + 'dass in den Pausen wieder mehr gespielt und geredet wird.', '',
        '(3) Und doch macht es sich die Landesregierung zu leicht. Denn das eigentliche Problem verschwindet nicht, nur weil das Handy '
          + 'morgens in der Tasche bleibt. Spätestens um 13 Uhr ist es wieder da, und mit ihm alles, was Kinder und Jugendliche überfordert: '
          + 'endlose Videos, Gruppenchats, in denen niemand eingreift, und Nachrichten, deren Herkunft keiner prüft. Wer Schülern das Handy '
          + 'wegnimmt, ohne ihnen zu zeigen, wie man verantwortungsvoll damit umgeht, schiebt die Verantwortung lediglich an die Eltern '
          + 'weiter. Viele von ihnen sind damit ebenso überfordert wie ihre Kinder.', '',
        '(4) Dabei zeigen Schulen, die schon länger eigene Regeln haben, wie es besser gehen könnte. An einer Gesamtschule in '
          + 'Norddeutschland etwa haben Schüler, Eltern und Lehrkräfte gemeinsam eine Handyordnung erarbeitet. In den unteren Klassen '
          + 'bleiben die Geräte im Schließfach, ab Klasse neun dürfen sie im Unterricht gezielt eingesetzt werden, zum Beispiel für '
          + 'Recherchen. Gleichzeitig gibt es in jedem Jahrgang Stunden, in denen über Datenschutz, Werbung und Falschmeldungen gesprochen '
          + 'wird. Weil die Regeln gemeinsam beschlossen wurden, werden sie auch eher eingehalten.', '',
        '(5) Ein landesweites Verbot mag ein sinnvoller erster Schritt sein. Ein Ersatz für Medienbildung ist es nicht. Wenn die '
          + 'Landesregierung es ernst meint, muss sie den Schulen Zeit, Geld und gut ausgebildete Lehrkräfte geben, damit sie Kinder auf ein '
          + 'Leben vorbereiten können, zu dem das Smartphone nun einmal dazugehört.') },
      questions: [
        choice('q1', aide('Welche Position vertritt die Autorin?', 'Quelle position l’autrice défend-elle ?'), [
          ['Das Verbot ist falsch, weil Handys im Unterricht nützlich sind.'], ['Das Verbot allein reicht nicht, Schulen brauchen Medienbildung.', true],
          ['Das Verbot sollte auch nach dem Unterricht gelten.'], ['Über Handyregeln sollten allein die Eltern entscheiden.']],
          aide('Die Autorin erkennt Vorteile des Verbots an (Absatz 2) und nennt es in Absatz 5 „einen sinnvollen ersten Schritt“. Ihr '
            + 'Hauptargument lautet aber: „Ein Ersatz für Medienbildung ist es nicht.“', 'Une première étape utile, mais pas un substitut à l’éducation aux médias.')),
        rfn('q2', 'Laut Absatz 2 kann ein Handy Schüler sogar ablenken, wenn es ausgeschaltet ist.', 'richtig',
          aide('Richtig: Die Konzentration lässt nach, „sobald ein Handy auf dem Tisch liegt, selbst dann, wenn es ausgeschaltet ist“.',
            'Vrai : même éteint, le téléphone posé sur la table gêne la concentration.')),
        choice('q3', aide('Worauf bezieht sich „mit ihm“ in Absatz 3?', 'À quoi renvoie « mit ihm » dans le paragraphe 3 ?'), [
          ['auf das Handy', true], ['auf das eigentliche Problem'], ['auf den Nachmittag']],
          aide('Im Satz davor steht: „Spätestens um 13 Uhr ist es wieder da.“ Gemeint ist das Handy, das morgens in der Tasche bleibt. „Mit '
            + 'ihm“ (= mit dem Handy) kommen auch Videos, Gruppenchats und ungeprüfte Nachrichten zurück.',
            'Renvoi : « es » puis « mit ihm » désignent le téléphone.')),
        choice('q4', aide('Was kritisiert die Autorin mit dem Satz, die Landesregierung schiebe die Verantwortung „an die Eltern weiter“?',
          'Que critique l’autrice en disant que la responsabilité est renvoyée aux parents ?'), [
          ['Dass Eltern ihren Kindern zu früh ein Handy kaufen.'], ['Dass Eltern bei den Regeln nicht mitentscheiden dürfen.'],
          ['Dass Lehrkräfte die Handys einsammeln müssen.'], ['Dass das Problem bei oft überforderten Familien landet.', true]],
          aide('Wenn die Schule nur verbietet und nicht erklärt, müssen die Familien den Umgang mit dem Handy allein vermitteln. Der nächste '
            + 'Satz zeigt, warum das ein Problem ist: Viele Eltern „sind damit ebenso überfordert wie ihre Kinder“.',
            'Le problème retombe sur des familles souvent elles-mêmes dépassées.')),
        rfn('q5', 'An der Gesamtschule in Norddeutschland gibt es seit der neuen Handyordnung weniger Cybermobbing.', 'nicht',
          aide('Steht nicht im Text: Der Absatz sagt nur, dass die Regeln „eher eingehalten“ werden. Über Cybermobbing an dieser Schule '
            + 'erfahren wir nichts.', 'Non mentionné : on sait seulement que les règles sont mieux respectées.')),
        choice('q6', aide('Warum funktionieren die Regeln an der Gesamtschule laut der Autorin gut?', 'Pourquoi les règles fonctionnent-elles bien dans cette école ?'), [
          ['Weil sie besonders streng kontrolliert werden.'], ['Weil die Schüler ihre Handys nie brauchen.'],
          ['Weil alle Beteiligten sie gemeinsam beschlossen haben.', true]],
          aide('„Weil die Regeln gemeinsam beschlossen wurden, werden sie auch eher eingehalten.“ Schüler, Eltern und Lehrkräfte haben die '
            + 'Handyordnung zusammen erarbeitet. Ab Klasse neun werden die Handys im Unterricht sogar genutzt.',
            'Parce que les règles ont été élaborées ensemble.')),
      ],
    },

    // 04 · Magazine santé avec graphique : décrocher après le travail (équivalents du passif)
    {
      id: 'b2-x-lect-04', title: 'Magazin: Feierabend, aber richtig', tags: ['thema:gesundheit', 'gram:passiversatz'], difficulty: 2,
      estimatedMinutes: 15,
      lesson: { description: lignes(K.lesen,
        aide('Situation: Ein Gesundheitsmagazin berichtet über eine Befragung zum Thema Erholung. Sehen Sie sich auch die Grafik an.',
          'Situation : un magazine santé présente une enquête sur la récupération. Regardez aussi le graphique.'), '',
        'ABSCHALTEN WILL GELERNT SEIN', '',
        'Der Laptop ist zugeklappt, die Bürotür geschlossen, und trotzdem kreisen die Gedanken weiter um die Arbeit. So geht es vielen: In '
          + 'einer Online-Befragung, die ein Forschungsteam einer Universitätsklinik im vergangenen Herbst unter 2.400 Berufstätigen '
          + 'durchgeführt hat, gaben 48 Prozent an, nach Feierabend nur schwer abschalten zu können. Fast jeder Dritte liest abends '
          + 'regelmäßig dienstliche E-Mails, viele tun das auch am Wochenende.', '',
        'Dass das auf Dauer nicht gesund ist, lässt sich gut belegen. Wer gedanklich nie von der Arbeit loskommt, schläft schlechter, ist '
          + 'häufiger gereizt und fühlt sich am nächsten Morgen weniger erholt. Fachleute sprechen von „fehlender Distanzierung“: Der Körper '
          + 'sitzt zwar auf dem Sofa, der Kopf aber noch im Büro. Betroffen sind oft gerade Menschen, die ihre Arbeit sehr mögen, denn sie '
          + 'merken häufig gar nicht, dass sie ständig daran denken.', '',
        'Kann man den Stress der Woche also einfach im Urlaub ausgleichen? Ganz so einfach ist es nicht. Zwar fühlen sich die meisten '
          + 'Menschen nach zwei Wochen am Meer deutlich besser. Doch der Effekt ist nicht von Dauer: Schon nach wenigen Arbeitstagen ist er '
          + 'oft kaum noch zu messen. Die Folgen von Dauerstress, etwa ein höheres Risiko für Bluthochdruck, sind mit einem langen Urlaub im '
          + 'Jahr nicht aus der Welt zu schaffen.', '',
        'Was ist also zu tun? Die Psychologin Dr. Miriam Ostendorf, die die Befragung geleitet hat, empfiehlt kleine Rituale, die den '
          + 'Arbeitstag bewusst beenden: den Schreibtisch aufräumen, eine Liste für den nächsten Tag schreiben oder ein Stück zu Fuß nach '
          + 'Hause gehen. Wer im Homeoffice arbeitet, sollte den Laptop nach Feierabend außer Sichtweite stellen. Besonders gut erhole man '
          + 'sich bei Tätigkeiten, die den Kopf ganz in Anspruch nähmen, etwa beim Sport, beim Musizieren oder beim Kochen für Freunde. Das '
          + 'Smartphone dagegen sei ein „Erholungskiller“: „Wer auf dem Sofa noch kurz die Mails liest, holt die Arbeit zurück ins '
          + 'Wohnzimmer.“', '',
        'Auch Arbeitgeber könnten einen Beitrag leisten, meint Ostendorf. In Betrieben mit klaren Regeln zur Erreichbarkeit, zum Beispiel '
          + 'ohne E-Mails nach 19 Uhr, fiel es 37 Prozent der Beschäftigten schwer abzuschalten, in Betrieben ohne solche Regeln 54 Prozent. '
          + 'Am höchsten lag der Wert bei Führungskräften, nämlich bei 61 Prozent. Eine klare Regel sei für viele wirksamer als jeder '
          + 'Ratgeber.') },
      questions: [
        choice('q1', aide('Worum geht es in dem Artikel vor allem?', 'De quoi parle surtout l’article ?'), [
          ['Um die Vorteile eines langen Urlaubs.'], ['Um neue Gesetze für das Homeoffice.'],
          ['Um Erholung nach der Arbeit und Wege dazu.', true]],
          aide('Der Artikel beschreibt das Problem (nach Feierabend nicht abschalten können), erklärt die Folgen und gibt Ratschläge. Den '
            + 'Urlaub erwähnt er nur, um zu zeigen, dass er allein nicht reicht; von Gesetzen ist keine Rede.',
            'Décrocher après le travail : problème, conséquences, conseils.')),
        fill('q2', aide('Ergänzen Sie die Angaben aus dem Text.', 'Complétez avec les informations du texte.'),
          '[[1]] Prozent der Befragten können nach Feierabend nur schwer abschalten. Fast jeder [[2]] liest abends regelmäßig dienstliche '
            + 'E-Mails.',
          [['48', 'achtundvierzig'], ['Dritte', 'dritte']],
          aide('„… gaben 48 Prozent an, nach Feierabend nur schwer abschalten zu können. Fast jeder Dritte liest abends regelmäßig '
            + 'dienstliche E-Mails.“', '48 % ont du mal à décrocher ; près d’un sur trois lit ses courriels le soir.')),
        choice('q3', aide('Was bedeutet „fehlende Distanzierung“ in diesem Text?', 'Que signifie « fehlende Distanzierung » dans ce texte ?'), [
          ['Zu wenig Kontakt mit Kollegen nach der Arbeit.'], ['Man ist zu Hause, denkt aber weiter an die Arbeit.', true],
          ['Ein zu langer Weg zwischen Wohnung und Büro.'], ['Stress, der durch Streit in der Familie entsteht.']],
          aide('Der Text erklärt den Begriff gleich selbst: „Der Körper sitzt zwar auf dem Sofa, der Kopf aber noch im Büro.“ Es geht um '
            + 'gedankliche, nicht um räumliche Distanz.', 'Le corps est à la maison, la tête encore au bureau.')),
        rfn('q4', 'Ein langer Urlaub gleicht alle Folgen von Dauerstress aus.', 'falsch',
          aide('Falsch: Die Folgen von Dauerstress „sind mit einem langen Urlaub im Jahr nicht aus der Welt zu schaffen“. „Sein … zu“ ersetzt '
            + 'hier ein Passiv mit „können“: Sie können nicht beseitigt werden.', 'Faux : sein … zu = ne peuvent pas être effacées.')),
        rfn('q5', 'Dr. Ostendorf arbeitet selbst im Homeoffice.', 'nicht',
          aide('Steht nicht im Text: Wir erfahren nur, dass sie die Befragung geleitet hat und welche Ratschläge sie gibt, nicht aber, wie '
            + 'sie selbst arbeitet.', 'Non mentionné : rien sur sa propre façon de travailler.')),
        choice('q6', aide('Welche Aussage passt zu den Ergebnissen der Befragung?', 'Quelle affirmation correspond aux résultats de l’enquête ?'), [
          ['Ohne Regeln zur Erreichbarkeit fällt das Abschalten leichter.'], ['Weniger als ein Drittel aller Befragten kann schlecht abschalten.'],
          ['Mit klaren Regeln hat niemand mehr ein Problem damit.'], ['Führungskräften fällt das Abschalten am schwersten.', true]],
          aide('Text und Grafik zeigen: Führungskräfte 61 Prozent, Betriebe ohne Regeln 54 Prozent, alle Befragten 48 Prozent, Betriebe mit '
            + 'Regeln 37 Prozent. Regeln helfen also, lösen das Problem aber nicht für alle.',
            'Cadres 61 %, sans règles 54 %, ensemble 48 %, avec règles 37 %.')),
      ],
      placements: [support('b2-x-lect-04-grafik', { caption: 'Ergebnisse der Befragung' })],
    },

    // 05 · Règlement d'une coopérative d'habitation (style nominal)
    {
      id: 'b2-x-lect-05', title: 'Nutzungsordnung: Gästewohnung und Gemeinschaftsraum', tags: ['thema:wohnen', 'gram:nominalstil', 'gram:passiversatz'],
      difficulty: 2, estimatedMinutes: 14,
      lesson: { description: lignes(K.lesen,
        aide('Situation: Sie sind neues Mitglied einer Wohnungsgenossenschaft und lesen die Regeln für die gemeinsamen Räume.',
          'Situation : vous êtes nouveau membre d’une coopérative d’habitation et vous lisez le règlement des espaces communs.'), '',
        'NUTZUNGSORDNUNG FÜR GEMEINSCHAFTSRAUM UND GÄSTEWOHNUNG', 'Wohnungsgenossenschaft Lindenhof, gültig ab 1. März', '',
        'Die Wohnungsgenossenschaft Lindenhof bietet ihren Mitgliedern nicht nur Wohnungen mit dauerhaft bezahlbaren Mieten, sondern auch '
          + 'Räume für ein lebendiges Miteinander. Damit diese Räume allen zur Verfügung stehen und in gutem Zustand bleiben, gelten die '
          + 'folgenden Regeln. Sie wurden von der Mitgliederversammlung beschlossen und sind für alle Nutzerinnen und Nutzer verbindlich.', '',
        '§ 1 Nutzungsberechtigung',
        'Der Gemeinschaftsraum und die Gästewohnung können von allen Mitgliedern genutzt werden, die in einem der Häuser der Genossenschaft '
          + 'wohnen. Eine Weitergabe der Nutzung an Dritte, zum Beispiel an Freunde oder Vereine ohne Mitgliedschaft, ist nicht gestattet. '
          + 'Ausnahmen bedürfen der Zustimmung des Vorstands.', '',
        '§ 2 Reservierung',
        'Die Reservierung erfolgt über das Buchungsportal der Genossenschaft oder persönlich im Büro der Hausverwaltung. Eine Buchung ist '
          + 'frühestens sechs Monate im Voraus möglich. Zur Gewährleistung einer gerechten Verteilung darf jeder Haushalt die Gästewohnung '
          + 'höchstens dreimal pro Kalenderjahr für jeweils bis zu sieben Nächte buchen. Liegen mehrere Anfragen für denselben Zeitraum vor, '
          + 'werden Haushalte bevorzugt, die die Gästewohnung im laufenden Jahr noch nicht genutzt haben. Eine Stornierung ist bis 14 Tage vor dem Termin '
          + 'kostenlos; danach wird die Hälfte der Gebühr fällig.', '',
        '§ 3 Gebühren',
        'Für die Nutzung werden folgende Gebühren erhoben:',
        '• Gästewohnung: 25 Euro pro Nacht, zuzüglich einer einmaligen Reinigungspauschale von 30 Euro',
        '• Gemeinschaftsraum, private Feier: 40 Euro pro Tag',
        '• Gemeinschaftsraum, offene Angebote für alle Mitglieder (Spieleabend, Sprachcafé, Reparaturtreff): kostenlos',
        'Die Einnahmen werden ausschließlich für die Instandhaltung und Ausstattung der Räume verwendet.', '',
        '§ 4 Ruhezeiten und Ordnung',
        'Im Gemeinschaftsraum ist ab 22 Uhr auf Zimmerlautstärke zu achten; Veranstaltungen müssen spätestens um Mitternacht beendet sein. '
          + 'Der Raum ist nach der Nutzung besenrein zu übergeben, das Geschirr gespült in die Schränke zurückzustellen. Abfälle sind von den '
          + 'Nutzenden selbst zu entsorgen. Das Rauchen ist in allen Gemeinschaftsräumen untersagt, Haustiere sind in der Gästewohnung nicht '
          + 'erlaubt.', '',
        '§ 5 Schlüssel und Haftung',
        'Die Schlüssel werden am Tag der Nutzung im Büro der Hausverwaltung ausgegeben und sind am folgenden Werktag bis 10 Uhr '
          + 'zurückzugeben. Bei Verlust eines Schlüssels haftet die Person, die gebucht hat, für die Kosten einer neuen Schließanlage. Schäden '
          + 'an Einrichtung und Inventar sind unverzüglich zu melden.', '',
        '§ 6 Verstöße',
        'Bei wiederholten oder schweren Verstößen gegen diese Ordnung kann der Vorstand ein Nutzungsverbot von bis zu zwölf Monaten '
          + 'aussprechen.') },
      questions: [
        choice('q1', aide('Wozu dient diese Nutzungsordnung vor allem?', 'À quoi sert surtout ce règlement ?'), [
          ['Sie erklärt, wie man Mitglied der Genossenschaft wird.'], ['Sie informiert über eine Erhöhung der Mieten.'],
          ['Sie regelt die faire Nutzung der gemeinsamen Räume.', true], ['Sie lädt die Mitglieder zu offenen Angeboten ein.']],
          aide('Die Einleitung nennt das Ziel: Die Räume sollen „allen zur Verfügung stehen und in gutem Zustand bleiben“. Die Paragrafen '
            + 'regeln Buchung, Gebühren, Ordnung und Schlüssel. Die offenen Angebote werden nur als Beispiel für kostenlose Nutzung genannt.',
            'Il organise l’usage équitable et soigneux des espaces communs.')),
        choice('q2', aide('Familie Kaya bucht die Gästewohnung für drei Nächte. Wie viel bezahlt sie insgesamt?',
          'La famille Kaya réserve le logement d’invités pour trois nuits. Combien paie-t-elle en tout ?'), [
          ['75 Euro'], ['105 Euro', true], ['120 Euro'], ['55 Euro']],
          aide('Drei Nächte zu je 25 Euro ergeben 75 Euro. Dazu kommt die einmalige Reinigungspauschale von 30 Euro („zuzüglich“): 105 Euro.',
            '3 × 25 € + 30 € de forfait ménage = 105 €.')),
        rfn('q3', 'Ein Mitglied darf den Gemeinschaftsraum ohne Weiteres seinem Sportverein überlassen.', 'falsch',
          aide('Falsch: Eine „Weitergabe der Nutzung an Dritte“, etwa an Vereine ohne Mitgliedschaft, „ist nicht gestattet“. Ausnahmen '
            + '„bedürfen der Zustimmung des Vorstands“, also nicht „ohne Weiteres“.', 'Faux : interdit, sauf accord du conseil d’administration.')),
        rfn('q4', 'Wer eine Woche vor dem Termin storniert, muss die Hälfte der Gebühr bezahlen.', 'richtig',
          aide('Richtig: Kostenlos ist eine Stornierung nur „bis 14 Tage vor dem Termin; danach wird die Hälfte der Gebühr fällig“.',
            'Vrai : gratuit seulement jusqu’à 14 jours avant.')),
        match('q5', aide('In welchem Paragrafen finden diese Personen eine Antwort? Ordnen Sie zu.', 'Dans quel article ces personnes trouvent-elles une réponse ? Associez.'), [
          ['Jemand hat den Schlüssel verloren.', '§ 5'], ['Ein Nachbar möchte im Mai schon für Dezember buchen.', '§ 2'],
          ['Nach einer Feier steht der Müll noch im Raum.', '§ 4'], ['Ein Mitglied hat mehrmals gegen die Regeln verstoßen.', '§ 6'],
          ['Jemand fragt, wofür die Gebühren verwendet werden.', '§ 3']],
          aide('§ 5 regelt Schlüssel und Haftung, § 2 die Buchung (höchstens sechs Monate im Voraus, Mai für Dezember ist also zu früh), § 4 '
            + 'die Ordnung und den Müll, § 6 die Verstöße, § 3 die Gebühren und ihre Verwendung.', 'Clés, réservation, ordre, infractions, redevances.')),
        choice('q6', aide('Was lässt sich aus der Ordnung über die Genossenschaft schließen?', 'Que peut-on en déduire sur la coopérative ?'), [
          ['Die Mitglieder bestimmen wichtige Regeln selbst mit.', true], ['Die Gästewohnung ist vor allem für Touristen gedacht.'],
          ['Die Genossenschaft verdient mit den Räumen viel Geld.'], ['Im Gemeinschaftsraum finden nur private Feiern statt.']],
          aide('Die Regeln „wurden von der Mitgliederversammlung beschlossen“: Die Mitglieder entscheiden also mit. Die Einnahmen fließen '
            + '„ausschließlich“ in die Räume, und es gibt auch offene, kostenlose Angebote.', 'Les règles sont votées par l’assemblée des membres.')),
      ],
      placements: [support('b2-x-lect-05-ordnung', { caption: 'Nutzungsordnung: das Wichtigste' })],
    },

    // 06 · Reportage : l'arnaque aux voix imitées (Konjunktiv I)
    {
      id: 'b2-x-lect-06', title: 'Bericht: Wenn die Stimme am Telefon lügt', tags: ['thema:medien', 'gram:konjunktiv1-redewiedergabe'], difficulty: 2,
      estimatedMinutes: 14,
      lesson: { description: lignes(K.lesen,
        aide('Situation: Eine Regionalzeitung berichtet über eine neue Betrugsmasche.', 'Situation : un journal régional présente une nouvelle forme d’escroquerie.'), '',
        'DER ENKELTRICK BEKOMMT EINE NEUE STIMME', '',
        'Als am vergangenen Dienstag gegen 19 Uhr das Telefon klingelte, war Helga M. sofort beunruhigt. Am anderen Ende war ihr Enkel '
          + 'Felix, zumindest klang es so. Er habe einen Unfall gehabt, schluchzte die Stimme, eine Frau sei verletzt, und er brauche sofort '
          + '8.000 Euro für einen Anwalt. Dann übernahm ein angeblicher Polizeibeamter das Gespräch. Die 78-Jährige hatte das Geld bereits '
          + 'bei ihrer Bank abgehoben, als ihre Tochter zufällig anrief. Felix, so stellte sich heraus, saß zu diesem Zeitpunkt entspannt in '
          + 'einer Vorlesung in Münster.', '',
        'Fälle wie dieser häufen sich, wie die Polizei auf Nachfrage bestätigte. Neu sei vor allem die Qualität der Täuschung, erklärt ein '
          + 'Sprecher. Mit frei verfügbaren Programmen ließen sich Stimmen inzwischen so echt nachahmen, dass selbst enge Verwandte den '
          + 'Unterschied kaum bemerkten. Dafür genügten oft schon wenige Sekunden Tonmaterial, etwa aus einem Video, das jemand in sozialen '
          + 'Netzwerken veröffentlicht habe. Früher hätten solche Fälschungen teure Technik und viel Fachwissen erfordert, heute reiche ein '
          + 'gewöhnlicher Laptop.', '',
        'Für die Täter ist das ein großer Fortschritt. Beim klassischen Enkeltrick mussten sie hoffen, dass ihre Opfer die Stimme am '
          + 'Telefon nicht genau erkannten oder Unterschiede auf eine schlechte Verbindung schoben. Heute können sie die Stimme eines '
          + 'bestimmten Familienmitglieds verwenden. Hinzu kommt, dass die Anrufer gezielt Zeitdruck erzeugen: Wer glaubt, ein Angehöriger '
          + 'sei in Gefahr, denkt nicht lange nach.', '',
        'Wie kann man sich schützen? Die Polizei rät, bei überraschenden Geldforderungen grundsätzlich misstrauisch zu sein, auch dann, wenn '
          + 'die Stimme vertraut klingt. Man solle das Gespräch beenden und die betreffende Person unter der bekannten Nummer zurückrufen. '
          + 'Als besonders wirksam gilt ein Familienpasswort: ein Wort, das nur die engsten Angehörigen kennen und das in einem echten Notfall '
          + 'jeder nennen könnte. Wichtig sei außerdem, dass Familien offen über solche Betrugsversuche sprächen. Viele Opfer schämten sich '
          + 'und meldeten sich deshalb erst spät oder gar nicht.', '',
        'Helga M. hat aus ihrem Erlebnis Konsequenzen gezogen. Ihre Familie hat inzwischen ein Passwort vereinbart, und Felix hat die '
          + 'Videos, in denen er spricht, aus seinen Profilen gelöscht. „Ich habe immer gedacht, so etwas passiert nur anderen“, sagt sie. '
          + '„Jetzt erzähle ich jedem davon, damit es nicht noch mehr Leuten passiert.“ Auch ihre Freundinnen aus dem Seniorentreff hat sie '
          + 'inzwischen gewarnt.') },
      questions: [
        choice('q1', aide('Worum geht es in dem Bericht?', 'De quoi parle ce reportage ?'), [
          ['Um eine neue Form des Telefonbetrugs mit nachgeahmten Stimmen.', true], ['Um einen Verkehrsunfall, an dem ein Student beteiligt war.'],
          ['Um ein neues Programm, mit dem die Polizei Täter findet.'], ['Um die Gefahren sozialer Netzwerke für Kinder.']],
          aide('Der Fall von Helga M. ist ein Beispiel für den „Enkeltrick“ mit einer täuschend echt nachgeahmten Stimme. Den Unfall hat es '
            + 'nie gegeben, und die Programme werden von den Tätern benutzt, nicht von der Polizei.',
            'Une escroquerie téléphonique avec des voix imitées ; l’accident n’a jamais eu lieu.')),
        rfn('q2', 'Helga M. hatte das geforderte Geld schon von der Bank geholt.', 'richtig',
          aide('Richtig: „Die 78-Jährige hatte das Geld bereits bei ihrer Bank abgehoben, als ihre Tochter zufällig anrief.“ Das '
            + 'Plusquamperfekt zeigt: Das Abheben war vor dem Anruf der Tochter.', 'Vrai : elle avait déjà retiré l’argent.')),
        choice('q3', aide('Was ist laut Polizei neu an dieser Betrugsmasche?', 'Qu’est-ce qui est nouveau dans cette arnaque selon la police ?'), [
          ['Die Täter geben sich am Telefon als Polizisten aus.'], ['Die Täter rufen vor allem am späten Abend an.'],
          ['Die Stimmen klingen täuschend echt.', true]],
          aide('Der Sprecher wird im Konjunktiv I zitiert: „Neu sei vor allem die Qualität der Täuschung“; Stimmen „ließen sich … so echt '
            + 'nachahmen“. Falsche Polizisten gehören schon zum klassischen Trick.', 'La nouveauté : des voix imitées de façon très réaliste.')),
        rfn('q4', 'Die Täter im Fall von Helga M. wurden inzwischen gefasst.', 'nicht',
          aide('Steht nicht im Text: Der Bericht sagt nichts darüber, ob die Polizei die Anrufer gefunden hat.', 'Non mentionné : rien sur une arrestation.')),
        choice('q5', aide('Warum gilt ein Familienpasswort als besonders wirksam?', 'Pourquoi un mot de passe familial est-il jugé particulièrement efficace ?'), [
          ['Weil die Polizei damit jeden Anruf prüfen kann.'], ['Weil man damit das Telefon für Fremde sperrt.'], ['Weil es die Stimme des Anrufers verändert.'],
          ['Weil nur echte Angehörige es kennen.', true]],
          aide('Es ist „ein Wort, das nur die engsten Angehörigen kennen“. Eine nachgeahmte Stimme kann echt klingen, das Passwort kennen die '
            + 'Täter aber nicht.', 'Seuls les vrais proches le connaissent, pas les escrocs.')),
        choice('q6', aide('Warum erzählt Helga M. heute jedem von ihrem Erlebnis?', 'Pourquoi Helga M. raconte-t-elle aujourd’hui son histoire à tout le monde ?'), [
          ['Weil sie sich für ihr Verhalten schämt.'], ['Weil sie andere Menschen warnen möchte.', true],
          ['Weil die Polizei sie darum gebeten hat.'], ['Weil sie ihr Geld zurückbekommen möchte.']],
          aide('„… damit es nicht noch mehr Leuten passiert“: „damit“ nennt ihr Ziel. Sie macht damit genau das, was die Polizei empfiehlt, '
            + 'und schweigt nicht wie viele Opfer, die sich schämen.', 'Elle veut prévenir les autres (damit = but).')),
      ],
    },

    // 07 · Lettres de lecteurs : des éoliennes en forêt (concession)
    {
      id: 'b2-x-lect-07', title: 'Leserbriefe: Windräder am Waldrand', tags: ['thema:umwelt', 'gram:konzessiv-auch-wenn'], difficulty: 2,
      estimatedMinutes: 14,
      lesson: { description: lignes(K.lesen,
        aide('Situation: Die Gemeinde Hohenfeld plant vier Windräder in einem Waldgebiet, dem Eichenberg. Die Lokalzeitung druckt Briefe ihrer '
          + 'Leserinnen und Leser zu diesem Thema.', 'Situation : la commune de Hohenfeld prévoit quatre éoliennes dans une forêt. Le journal '
          + 'local publie des lettres de lecteurs.'), '',
        'LESERBRIEFE: VIER WINDRÄDER FÜR DEN EICHENBERG?', '',
        ...LESERBRIEFE.flatMap(([letter, author, text]) => [`Brief ${letter}: ${text}`, `– ${author}`, '']).slice(0, -1)) },
      questions: [
        match('q1', aide('Welche Aussage passt zu welchem Brief? Ordnen Sie zu.', 'Quelle affirmation correspond à quelle lettre ? Associez.'), [
          ['Brief A', 'Die Bürger wurden viel zu spät informiert.'], ['Brief B', 'Es gibt bessere Standorte als den Wald.'],
          ['Brief C', 'Der Klimawandel schadet dem Wald mehr als die Windräder.'], ['Brief D', 'Die Menschen im Ort sollten selbst an den Anlagen verdienen.']],
          aide('A kritisiert, dass die Bürger „aus der Zeitung davon erfahren“ haben; B schlägt Flächen an der Autobahn vor; C sagt, die '
            + 'Erderwärmung werde für den Wald „viel schlimmer sein“; D wünscht sich eine Energiegenossenschaft.',
            'Information tardive, autre emplacement, climat, coopérative citoyenne.')),
        rfn('q2', 'Frau Seidel ist grundsätzlich gegen erneuerbare Energien.', 'falsch',
          aide('Falsch: Sie schreibt „Ich unterstütze die Energiewende“ und hat selbst eine Solaranlage. Sie kritisiert nur die Art, wie das '
            + 'Projekt geplant wurde.', 'Faux : elle soutient la transition énergétique, mais critique la méthode.')),
        choice('q3', aide('Was befürchtet Herr Engel?', 'Que craint M. Engel ?'), [
          ['Dass die Strompreise in Hohenfeld steigen.'], ['Dass die Autobahn ausgebaut werden muss.'],
          ['Dass Wald zerstört und Tiere gestört werden.', true], ['Dass die Gemeinde zu wenig Geld bekommt.']],
          aide('Er nennt die Rodung von „fast einem Hektar Wald“ pro Windrad, die Zufahrtswege und das brütende Rotmilan-Paar. Die Autobahn '
            + 'erwähnt er nur als besseren Standort.', 'Il craint le défrichement et la gêne pour les oiseaux (milan royal).')),
        rfn('q4', 'Leonie Brandt engagiert sich in einer Umweltgruppe.', 'nicht',
          aide('Steht nicht im Text: Wir kennen nur ihr Alter, ihren Wohnort und ihre Meinung, nicht aber ihr Engagement.', 'Non mentionné : rien sur un engagement associatif.')),
        choice('q5', aide('Welche Haltung hat Werner Haas zu den Windrädern?', 'Quelle position Werner Haas a-t-il sur les éoliennes ?'), [
          ['Er wäre unter anderen Bedingungen dafür.', true], ['Er lehnt sie ab, weil er als Landwirt Flächen verliert.'],
          ['Er ist begeistert und will sofort mit dem Bau beginnen.'], ['Er interessiert sich vor allem für den Schutz der Vögel.']],
          aide('Er war „bisher eher skeptisch“, würde sich aber „sofort beteiligen“, wenn die Bürger die Anlagen über eine Genossenschaft '
            + 'selbst finanzieren. Seine Zustimmung hängt also von einer Bedingung ab. „Auch wenn“ leitet hier einen Gegensatz ein.',
            'Il serait pour, à condition que les habitants en profitent.')),
        choice('q6', aide('In welchem Punkt sind sich Frau Seidel und Herr Haas einig?', 'Sur quel point Mme Seidel et M. Haas sont-ils d’accord ?'), [
          ['Die Windräder sollten an der Autobahn stehen.'], ['Die Bürger sollten stärker beteiligt werden.', true],
          ['Der Wald ist wichtiger als der Klimaschutz.']],
          aide('Frau Seidel fordert eine Bürgerversammlung vor der Entscheidung, Herr Haas eine Bürgergenossenschaft. Beide wollen, dass die '
            + 'Einwohner mehr mitreden oder mitmachen können.', 'Tous deux veulent davantage associer les habitants.')),
      ],
    },

    // 08 · Article économique avec graphique : les retours de colis (je … desto)
    {
      id: 'b2-x-lect-08', title: 'Wirtschaft: Die Reise der zurückgeschickten Pakete', tags: ['thema:wirtschaft', 'gram:je-desto-umso', 'gram:nominalisierung'],
      difficulty: 3, estimatedMinutes: 15,
      lesson: { description: lignes(K.lesen,
        aide('Situation: Ein Wirtschaftsmagazin beschäftigt sich mit Rücksendungen im Onlinehandel. Sehen Sie sich auch die Grafik an.',
          'Situation : un magazine économique s’intéresse aux retours dans le commerce en ligne. Regardez aussi le graphique.'), '',
        'HIN UND ZURÜCK', '',
        '(A) Drei Paar Schuhe bestellen, eins behalten, zwei zurückschicken: Für viele Kundinnen und Kunden ist das längst normal. Die '
          + 'Rücksendung ist bei den meisten Händlern kostenlos, und wer im Internet einkauft, kann die Ware vorher weder anfassen noch '
          + 'anprobieren. Kleidung wird deshalb oft gleich in mehreren Größen bestellt. Nach einer Befragung, die ein Marktforschungsinstitut für dieses Magazin unter 30 Onlinehändlern durchgeführt hat, '
          + 'kommt im Bereich Mode und Schuhe inzwischen fast jedes zweite Paket zurück, genauer gesagt 46 Prozent. Bei Möbeln und '
          + 'Wohnaccessoires sind es rund zwölf Prozent, bei Elektronik zehn und bei Büchern nur vier Prozent.', '',
        '(B) Was für die Kundschaft bequem ist, verursacht für die Händler erhebliche Kosten. Jedes zurückgeschickte Paket muss geöffnet, '
          + 'geprüft, gegebenenfalls gereinigt und neu verpackt werden. Je günstiger ein Artikel ist, desto weniger lohnt sich dieser '
          + 'Aufwand. Hinzu kommen die Versandkosten für den Rückweg, die fast immer der Händler trägt. Für ein T-Shirt, das zehn Euro kostet, kann die Bearbeitung einer Rücksendung teurer sein als das Produkt selbst. '
          + 'Manche Händler verkaufen solche Waren deshalb kistenweise an Restpostenhändler weiter, andere spenden sie.', '',
        '(C) Auch die Umwelt zahlt einen Preis. Zurückgeschickte Pakete legen zusätzliche Kilometer zurück, und viele Artikel werden zweimal '
          + 'verpackt. Besonders problematisch ist, dass ein Teil der Ware gar nicht mehr verkauft, sondern entsorgt wird. Wie groß dieser '
          + 'Anteil ist, lässt sich nur schätzen, denn die meisten Unternehmen veröffentlichen dazu keine Zahlen. Fachleute gehen aber davon '
          + 'aus, dass jedes Jahr mehrere Millionen zurückgeschickte Artikel im Müll landen, darunter auch neuwertige.', '',
        '(D) Inzwischen versuchen viele Händler gegenzusteuern. Einige verlangen eine Gebühr für Rücksendungen, was allerdings riskant ist: '
          + 'Wer zahlen muss, bestellt womöglich bei der Konkurrenz. Erfolgversprechender scheint ein anderer Ansatz zu sein. Ausführliche '
          + 'Größentabellen, Fotos der Ware an Menschen mit unterschiedlicher Figur und Bewertungen wie „fällt klein aus“ helfen der '
          + 'Kundschaft, gleich das Richtige zu bestellen. Ein Händler für Outdoor-Kleidung berichtet, er habe die Rücksendungen auf diese '
          + 'Weise innerhalb eines Jahres um ein Viertel gesenkt.', '',
        '(E) Am Ende liegt es aber auch an uns selbst. Wer bewusst bestellt, nur die Größe wählt, die er wirklich braucht, und nicht schon '
          + 'bei der Bestellung die Rücksendung einplant, spart nicht nur den Händlern Kosten. Denn eines ist klar: Kostenlos ist eine '
          + 'Rücksendung nur für den, der sie verschickt.') },
      questions: [
        match('q1', aide('Welche Überschrift passt zu welchem Absatz? Ordnen Sie zu.', 'Quel intertitre convient à quel paragraphe ? Associez.'), [
          ['Absatz A', 'Wer wie viel zurückschickt'], ['Absatz B', 'Teurer als das Produkt'], ['Absatz C', 'Die ökologischen Folgen'],
          ['Absatz D', 'Bessere Informationen statt Gebühren'], ['Absatz E', 'Die Verantwortung der Kundschaft']],
          aide('A nennt die Quoten nach Warengruppen, B die Kosten der Bearbeitung, C die Folgen für die Umwelt, D die Lösungen der Händler '
            + '(Gebühr riskant, Informationen wirksamer), E den Appell an die Käufer.', 'Chiffres, coûts, environnement, solutions, appel aux clients.')),
        choice('q2', aide('Welche Aussage stimmt laut Text und Grafik?', 'Quelle affirmation est juste d’après le texte et le graphique ?'), [
          ['Bücher werden am seltensten zurückgeschickt.', true], ['Bei Elektronik kommt fast jedes zweite Paket zurück.'],
          ['Möbel werden häufiger zurückgeschickt als Kleidung.'], ['In allen Warengruppen liegt der Anteil unter zehn Prozent.']],
          aide('Bücher haben mit vier Prozent den niedrigsten Wert. „Fast jedes zweite Paket“ (46 Prozent) betrifft Mode und Schuhe, nicht '
            + 'Elektronik (zehn Prozent); Möbel liegen bei zwölf Prozent.', 'Livres 4 %, mode 46 %, meubles 12 %, électronique 10 %.')),
        rfn('q3', 'Je billiger ein Artikel ist, desto weniger lohnt sich die Bearbeitung einer Rücksendung.', 'richtig',
          aide('Richtig: „Je günstiger ein Artikel ist, desto weniger lohnt sich dieser Aufwand.“ Beispiel: Beim T-Shirt für zehn Euro kann '
            + 'die Bearbeitung mehr kosten als das Produkt.', 'Vrai : je … desto, plus l’article est bon marché, moins le traitement est rentable.')),
        rfn('q4', 'Es ist genau bekannt, wie viele zurückgeschickte Artikel entsorgt werden.', 'falsch',
          aide('Falsch: Der Anteil „lässt sich nur schätzen“, weil die meisten Unternehmen keine Zahlen veröffentlichen. „Sich lassen“ '
            + 'ersetzt hier ein Passiv mit „können“.', 'Faux : on ne peut que l’estimer.')),
        choice('q5', aide('Warum ist eine Gebühr für Rücksendungen für Händler riskant?', 'Pourquoi des frais de retour sont-ils risqués pour les commerçants ?'), [
          ['Weil sie gesetzlich nicht erlaubt ist.'], ['Weil Kunden dann woanders bestellen könnten.', true],
          ['Weil ihre Verwaltung zu teuer ist.']],
          aide('„Wer zahlen muss, bestellt womöglich bei der Konkurrenz.“ Händler könnten also Kunden verlieren. Von einem Verbot ist im '
            + 'Text keine Rede.', 'Les clients pourraient aller chez un concurrent.')),
        choice('q6', aide('Was meint der Autor mit dem letzten Satz?', 'Que veut dire l’auteur avec la dernière phrase ?'), [
          ['Händler sollten für jede Rücksendung Geld verlangen.'], ['Rücksendungen kosten die Kunden in Wahrheit viel Geld.'],
          ['Nur große Händler können kostenlose Rücksendungen anbieten.'], ['Andere tragen die Kosten: Händler und Umwelt.', true]],
          aide('Für den Kunden ist die Rücksendung kostenlos, aber die Händler zahlen die Bearbeitung (Absatz B) und die Umwelt die '
            + 'zusätzlichen Transporte und den Müll (Absatz C). Eine Gebühr fordert der Autor nicht, er nennt sie sogar riskant.',
            'Le retour n’est gratuit que pour le client ; les commerçants et l’environnement paient.')),
      ],
      placements: [support('b2-x-lect-08-grafik', { caption: 'Rücksendungen nach Warengruppe' })],
    },

    // 09 · Article scientifique : le chant des oiseaux en ville (participe épithète)
    {
      id: 'b2-x-lect-09', title: 'Wissenschaft: Warum Stadtvögel anders singen', tags: ['thema:wissenschaft', 'gram:partizipialattribut'],
      difficulty: 3, estimatedMinutes: 15,
      lesson: { description: lignes(K.lesen,
        aide('Situation: In einem Wissensmagazin lesen Sie einen Artikel über ein Forschungsprojekt.', 'Situation : dans un magazine scientifique, vous lisez un article sur un projet de recherche.'), '',
        'KONZERT GEGEN DEN LÄRM', '',
        'Wer früh morgens durch eine Großstadt geht, hört sie überall: Amseln auf Dachrinnen, Meisen in Parks, Rotkehlchen zwischen parkenden '
          + 'Autos. Doch der Gesang dieser Stadtvögel unterscheidet sich deutlich von dem ihrer Artgenossen auf dem Land. Das ist das Ergebnis '
          + 'einer seit drei Jahren laufenden Untersuchung, an der die Biologin Dr. Lena Hartwig und ihr Team gemeinsam mit mehreren hundert '
          + 'Freiwilligen arbeiten.', '',
        'Für das Projekt nehmen Bürgerinnen und Bürger in zwölf Städten und den umliegenden Dörfern mit ihren Smartphones Vogelstimmen auf '
          + 'und laden die Aufnahmen auf eine Plattform hoch. Dort werden sie von einem eigens entwickelten Programm analysiert, das die Art '
          + 'erkennt und Tonhöhe und Lautstärke misst; Ort und Uhrzeit werden bei jeder Aufnahme automatisch gespeichert. Mehr als 60.000 Aufnahmen sind auf diese Weise bereits zusammengekommen, '
          + 'eine Datenmenge, die ein Forschungsteam allein nie hätte sammeln können.', '',
        'Die Auswertung zeigt ein klares Muster. Die in der Stadt lebenden Amseln singen im Durchschnitt höher und lauter als die auf dem '
          + 'Land beobachteten Tiere. „Der Verkehrslärm besteht vor allem aus tiefen Tönen“, erklärt Hartwig. „Wer höher singt, wird trotz '
          + 'des Lärms gehört.“ Manche Vögel haben zudem ihre Gesangszeiten verschoben: In der Nähe stark befahrener Straßen beginnen '
          + 'Rotkehlchen oft schon mitten in der Nacht zu singen, wenn es noch ruhig ist. Bei Kohlmeisen und Buchfinken fanden die Forschenden '
          + 'ähnliche Unterschiede, wenn auch weniger deutlich.', '',
        'Ob diese Anpassung den Tieren nützt, ist allerdings umstritten. Auf der einen Seite gelingt es ihnen so, Weibchen anzulocken und '
          + 'ihr Revier zu verteidigen. Auf der anderen Seite kostet lautes Singen viel Energie, und ein höherer Gesang wird von Weibchen '
          + 'möglicherweise als weniger attraktiv empfunden. Erste Hinweise darauf haben Versuche mit Kohlmeisen ergeben, die allerdings noch '
          + 'bestätigt werden müssen. Hinzu kommt, dass Vögel, die nachts singen, weniger Zeit zum Ausruhen haben.', '',
        'Für Hartwig ist das Projekt auch in anderer Hinsicht ein Erfolg. Viele Teilnehmende hätten berichtet, dass sie ihre Umgebung seitdem '
          + 'bewusster wahrnähmen. Eine Lehrerin aus Kassel habe mit ihrer Klasse sogar eine Karte der Vogelstimmen ihres Viertels erstellt. '
          + '„Die Forschung profitiert von den Daten, die Menschen von der Aufmerksamkeit“, sagt Hartwig. Im nächsten Jahr soll das Projekt '
          + 'auf Fledermäuse ausgeweitet werden, deren Rufe sich mit speziellen Mikrofonen aufnehmen lassen.') },
      questions: [
        choice('q1', aide('Was ist das Hauptergebnis der Untersuchung?', 'Quel est le résultat principal de l’étude ?'), [
          ['In den Städten gibt es immer weniger Vögel.'], ['Vögel auf dem Land singen vor allem nachts.'],
          ['Stadtvögel singen anders als Vögel auf dem Land.', true], ['Verkehrslärm macht Vögel auf Dauer krank.']],
          aide('Schon der erste Absatz nennt das Ergebnis: Der Gesang der Stadtvögel „unterscheidet sich deutlich von dem ihrer Artgenossen '
            + 'auf dem Land“. Nachts singen manche Rotkehlchen in der Stadt, nicht auf dem Land.', 'Les oiseaux des villes chantent différemment.')),
        rfn('q2', 'Die Aufnahmen werden von Freiwilligen mit ihren Smartphones gemacht.', 'richtig',
          aide('Richtig: „Bürgerinnen und Bürger … nehmen mit ihren Smartphones Vogelstimmen auf.“ Ein Programm analysiert sie danach.',
            'Vrai : des citoyens enregistrent avec leur smartphone.')),
        choice('q3', aide('Warum singen Amseln in der Stadt höher?', 'Pourquoi les merles chantent-ils plus aigu en ville ?'), [
          ['Weil sie in der Stadt kleiner sind als auf dem Land.'], ['Weil hohe Töne sich vom tiefen Verkehrslärm abheben.', true],
          ['Weil sie die Gesänge anderer Vogelarten nachahmen.']],
          aide('Hartwig erklärt: Der Verkehrslärm „besteht vor allem aus tiefen Tönen. Wer höher singt, wird trotz des Lärms gehört.“',
            'Le bruit de la circulation est grave ; un chant aigu s’entend mieux.')),
        rfn('q4', 'Dass Weibchen hohen Gesang weniger attraktiv finden, ist bereits sicher bewiesen.', 'falsch',
          aide('Falsch: Der Text sagt „möglicherweise“ und spricht von „ersten Hinweisen“, die „noch bestätigt werden müssen“. Es handelt sich '
            + 'also um eine Vermutung.', 'Faux : ce n’est qu’une hypothèse à confirmer.')),
        choice('q5', aide('Was bedeutet der Ausdruck „eine seit drei Jahren laufende Untersuchung“?', 'Que signifie cette expression ?'), [
          ['eine Untersuchung, die vor drei Jahren beendet wurde'], ['eine Untersuchung, die drei Jahre dauern soll'],
          ['eine Untersuchung, die alle drei Jahre wiederholt wird'], ['eine Untersuchung, die vor drei Jahren begann und noch dauert', true]],
          aide('Im Partizipialattribut steht das Partizip I „laufend“: Die Untersuchung läuft noch. Als Relativsatz: eine Untersuchung, die '
            + 'seit drei Jahren läuft. „Seit“ zeigt, dass sie vor drei Jahren begonnen hat und bis heute andauert.',
            'Participe I épithète = action en cours : une étude qui dure depuis trois ans.')),
        choice('q6', aide('Was meint Hartwig mit dem Satz „Die Forschung profitiert von den Daten, die Menschen von der Aufmerksamkeit“?',
          'Que veut dire Hartwig avec cette phrase ?'), [
          ['Beide Seiten haben einen Nutzen von dem Projekt.', true], ['Die Freiwilligen werden für ihre Daten bezahlt.'],
          ['Die Forscher brauchen mehr Aufmerksamkeit der Medien.'], ['Nur aufmerksame Menschen dürfen am Projekt teilnehmen.']],
          aide('Im zweiten Teil des Satzes fehlt das Verb, es gilt weiter: Die Menschen profitieren von der Aufmerksamkeit. Die Forschung '
            + 'bekommt Daten, die Teilnehmenden nehmen ihre Umgebung bewusster wahr.', 'Les deux parties y gagnent : données pour la recherche, attention pour les participants.')),
      ],
    },

    // 10 · Interview : une assemblée citoyenne tirée au sort (locutions verbo-nominales)
    {
      id: 'b2-x-lect-10', title: 'Interview: Ausgelost und mittendrin', tags: ['thema:gesellschaft', 'gram:nomen-verb-verbindungen'], difficulty: 1,
      estimatedMinutes: 14,
      lesson: { description: lignes(K.lesen,
        aide('Situation: Die Stadt Waldbrück hat einen Bürgerrat zur Zukunft der Innenstadt eingerichtet. Das Stadtmagazin spricht mit '
          + 'einer Teilnehmerin.', 'Situation : la ville de Waldbrück a créé une assemblée citoyenne sur l’avenir du centre-ville. Le magazine '
          + 'municipal interroge une participante.'), '',
        '„ICH HÄTTE NIE GEDACHT, DASS MAN MICH FRAGT“', '',
        'Im Frühjahr hat die Stadt per Los 40 Einwohnerinnen und Einwohner ausgewählt, die an sechs Samstagen Vorschläge zur Zukunft der '
          + 'Innenstadt erarbeitet haben. Eine von ihnen ist Sevgi Arslan, 46, Krankenpflegerin und Mutter von zwei Kindern.', '',
        'Frau Arslan, wie haben Sie reagiert, als der Brief von der Stadt kam?',
        'Ehrlich gesagt hielt ich ihn zuerst für Werbung. Dann habe ich gelesen, dass ich zufällig ausgewählt worden war, und dachte: Warum '
          + 'ausgerechnet ich? Ich war nie in einer Partei und bin nicht einmal regelmäßig wählen gegangen. Mein Mann hat mich schließlich '
          + 'überredet, die Einladung anzunehmen.', '',
        'Wie lief die Arbeit im Bürgerrat ab?',
        'Am Anfang haben uns Fachleute informiert, zum Beispiel über den Verkehr, über leerstehende Geschäfte und über die Finanzen der '
          + 'Stadt. Danach haben wir in kleinen Gruppen diskutiert, immer mit einer Moderatorin, die darauf geachtet hat, dass alle zu Wort '
          + 'kommen. Zwischen den Treffen konnten wir außerdem Fragen an die Verwaltung schicken, die bis zum nächsten Samstag beantwortet '
          + 'wurden. Das war wichtig, denn in meiner Gruppe saßen ein Student, ein Rentner, eine Unternehmerin und ein Busfahrer. Wir hätten '
          + 'uns sonst wahrscheinlich nie kennengelernt.', '',
        'Gab es Streit?',
        'Natürlich, vor allem beim Thema Parkplätze. Die Unternehmerin hatte Angst, dass ohne Parkplätze keine Kunden mehr kommen. Der '
          + 'Student wollte die Innenstadt am liebsten ganz für Autos sperren. Am Ende haben wir einen Kompromiss gefunden: weniger '
          + 'Parkplätze auf der Straße, dafür ein günstigeres Parkhaus am Rand der Altstadt und kostenlose Busse am Samstag. Was mich '
          + 'beeindruckt hat: Keiner hat den anderen lächerlich gemacht. Man hat zugehört, auch wenn man anderer Meinung war.', '',
        'Was passiert jetzt mit Ihren Vorschlägen?',
        'Wir haben dem Stadtrat einen Bericht mit zwölf Empfehlungen übergeben. Der Stadtrat ist nicht verpflichtet, sie umzusetzen, aber er '
          + 'muss zu jeder Empfehlung öffentlich Stellung nehmen. Das finde ich fair. Wenn eine Idee abgelehnt wird, wollen wir wenigstens '
          + 'wissen, warum.', '',
        'Hat sich durch den Bürgerrat etwas für Sie verändert?',
        'Ja. Ich lese die Lokalzeitung jetzt viel aufmerksamer, und bei der letzten Kommunalwahl bin ich zum ersten Mal seit Jahren wieder '
          + 'wählen gegangen. Ich habe gemerkt, dass Politik nicht nur etwas für andere ist. Und meinen Kindern kann ich jetzt erklären, wie '
          + 'in unserer Stadt Entscheidungen getroffen werden.') },
      questions: [
        choice('q1', aide('Wie wurden die Mitglieder des Bürgerrats ausgewählt?', 'Comment les membres de l’assemblée citoyenne ont-ils été choisis ?'), [
          ['Sie wurden zufällig ausgelost.', true], ['Sie wurden von den Einwohnern gewählt.'], ['Sie haben sich bei der Stadt beworben.'],
          ['Sie wurden von den Parteien vorgeschlagen.']],
          aide('„Im Frühjahr hat die Stadt per Los 40 Einwohnerinnen und Einwohner ausgewählt“; Frau Arslan sagt selbst, sie sei „zufällig '
            + 'ausgewählt worden“.', 'Par tirage au sort (per Los).')),
        rfn('q2', 'Frau Arslan war vor dem Bürgerrat politisch sehr aktiv.', 'falsch',
          aide('Falsch: Sie war „nie in einer Partei“ und ist „nicht einmal regelmäßig wählen gegangen“.', 'Faux : ni parti, ni vote régulier.')),
        choice('q3', aide('Welche Aufgabe hatte die Moderatorin?', 'Quel était le rôle de la modératrice ?'), [
          ['Sie hat die Fachleute zu den Treffen eingeladen.'], ['Sie hat am Ende über die Vorschläge entschieden.'],
          ['Sie hat dafür gesorgt, dass jeder mitreden konnte.', true]],
          aide('Sie hat „darauf geachtet, dass alle zu Wort kommen“. „Zu Wort kommen“ ist eine Nomen-Verb-Verbindung und bedeutet: die '
            + 'Möglichkeit haben zu sprechen.', 'zu Wort kommen = avoir la parole.')),
        match('q4', aide('Was passt zu wem? Ordnen Sie zu.', 'Qu’est-ce qui correspond à qui ? Associez.'), [
          ['die Unternehmerin', 'befürchtete, dass die Kunden wegbleiben'], ['der Student', 'wollte eine autofreie Innenstadt'],
          ['der Stadtrat', 'muss zu jeder Empfehlung Stellung nehmen'], ['Frau Arslans Mann', 'hat sie zum Mitmachen überredet']],
          aide('Die Unternehmerin hatte Angst, „dass ohne Parkplätze keine Kunden mehr kommen“; der Student wollte die Innenstadt „ganz für '
            + 'Autos sperren“; der Stadtrat „muss … öffentlich Stellung nehmen“; der Mann hat sie „überredet, die Einladung anzunehmen“.',
            'La cheffe d’entreprise, l’étudiant, le conseil municipal, le mari.')),
        rfn('q5', 'Der Stadtrat hat bereits mehrere Empfehlungen umgesetzt.', 'nicht',
          aide('Steht nicht im Text: Der Bericht wurde übergeben, aber ob schon etwas umgesetzt wurde, sagt Frau Arslan nicht.', 'Non mentionné : on ne sait pas ce qui a été réalisé.')),
        choice('q6', aide('Was zeigt das Ende des Interviews?', 'Que montre la fin de l’interview ?'), [
          ['Frau Arslan möchte jetzt in eine Partei eintreten.'], ['Frau Arslan ist von der Politik enttäuscht.'],
          ['Frau Arslan will selbst in den Stadtrat.'], ['Der Bürgerrat hat Frau Arslans Interesse an Politik geweckt.', true]],
          aide('Sie liest die Lokalzeitung „viel aufmerksamer“ und ist „zum ersten Mal seit Jahren wieder wählen gegangen“. Von einer Partei '
            + 'oder einem Amt im Stadtrat spricht sie nicht.', 'L’expérience a éveillé son intérêt pour la politique.')),
      ],
    },

    // 11 · Échange de courriels : fumée sur le balcon et médiation (diplomatie)
    {
      id: 'b2-x-lect-11', title: 'E-Mails: Streit um den Balkon', tags: ['thema:zusammenleben', 'gram:diplomatie-konjunktiv2'], difficulty: 2,
      estimatedMinutes: 14,
      lesson: { description: lignes(K.lesen,
        aide('Situation: Herr Albers fühlt sich durch den Zigarettenrauch seiner Nachbarin gestört und schreibt an die Hausverwaltung. Lesen '
          + 'Sie seine E-Mail und die Antwort.', 'Situation : M. Albers est gêné par la fumée de cigarette de sa voisine et écrit à la gérance. '
          + 'Lisez son courriel et la réponse.'), '',
        'E-MAIL 1', 'Betreff: Zigarettenrauch, Wohnung 2. OG links', '',
        'Sehr geehrte Damen und Herren,',
        'ich wende mich an Sie, weil ich mir nicht mehr anders zu helfen weiß. Seit etwa einem halben Jahr raucht die Mieterin der Wohnung '
          + 'unter uns mehrmals täglich auf ihrem Balkon, auch spät abends. Der Rauch zieht direkt in unser Schlafzimmer, sodass wir im '
          + 'Sommer kaum noch lüften können. Unsere Tochter ist zwei Jahre alt und hat Asthma.',
        'Ich habe inzwischen sogar ein Protokoll geführt: Allein in der letzten Woche hat sie an fünf Abenden nach 22 Uhr auf dem Balkon '
          + 'geraucht. Ich habe die Nachbarin zweimal freundlich angesprochen. Beim ersten Mal hat sie versprochen, Rücksicht zu nehmen, beim zweiten Mal '
          + 'hat sie mir einfach die Tür vor der Nase zugemacht. Ich erwarte, dass Sie ihr das Rauchen auf dem Balkon untersagen. '
          + 'Andernfalls behalte ich mir vor, die Miete zu mindern.',
        'Mit freundlichen Grüßen',
        'Jan Albers', '',
        'E-MAIL 2', 'Betreff: AW: Zigarettenrauch, Wohnung 2. OG links', '',
        'Sehr geehrter Herr Albers,',
        'vielen Dank für Ihre Nachricht. Wir können gut nachvollziehen, dass die Situation für Ihre Familie belastend ist, gerade mit Blick '
          + 'auf die Gesundheit Ihrer Tochter. Auch uns liegt viel daran, dass in unseren Häusern ein gutes Miteinander herrscht.',
        'Wir müssen Sie allerdings darauf hinweisen, dass das Rauchen auf dem eigenen Balkon grundsätzlich erlaubt ist. Wir können es der '
          + 'Mieterin daher nicht einfach verbieten. Gerichte haben in Einzelfällen zwar feste rauchfreie Zeiten festgelegt, wenn Nachbarn '
          + 'erheblich beeinträchtigt waren. Ein solches Verfahren dauert jedoch lange und belastet das Verhältnis im Haus meist dauerhaft. '
          + 'Auch von einer Mietminderung würden wir Ihnen abraten, solange die Frage nicht geklärt ist, da Sie damit unter Umständen einen '
          + 'Rechtsstreit mit uns riskieren.',
        'Wir würden Ihnen stattdessen gern ein Gespräch mit einer neutralen Person vorschlagen. Die Stadt bietet eine kostenlose '
          + 'Nachbarschaftsmediation an, die in vielen Fällen erfolgreich ist: Beide Seiten schildern ihre Sicht, und gemeinsam wird nach '
          + 'einer Lösung gesucht, etwa nach festen Zeiten, in denen nicht geraucht wird. Ein erstes Gespräch ist in der Regel innerhalb von drei '
          + 'bis vier Wochen möglich. Ihr Protokoll ist dabei übrigens sehr hilfreich; bitte führen Sie es weiter. Wären Sie bereit, an einem solchen Gespräch '
          + 'teilzunehmen? Dann würden wir uns auch an Ihre Nachbarin wenden.',
        'Mit freundlichen Grüßen',
        'Claudia Reimers, Hausverwaltung Nordring') },
      questions: [
        choice('q1', aide('Was verlangt Herr Albers von der Hausverwaltung?', 'Qu’exige M. Albers de la gérance ?'), [
          ['Dass sie ihm eine andere Wohnung anbietet.'], ['Dass sie ein Gespräch mit der Nachbarin organisiert.'],
          ['Dass sie seine Miete sofort senkt.'], ['Dass sie der Nachbarin das Rauchen auf dem Balkon verbietet.', true]],
          aide('„Ich erwarte, dass Sie ihr das Rauchen auf dem Balkon untersagen.“ Die Mietminderung ist nur eine Drohung für den Fall, dass '
            + 'die Hausverwaltung nichts tut; das Gespräch schlägt erst Frau Reimers vor.', 'Il exige l’interdiction de fumer sur le balcon.')),
        rfn('q2', 'Herr Albers hat noch nie mit der Nachbarin über das Problem gesprochen.', 'falsch',
          aide('Falsch: Er hat sie „zweimal freundlich angesprochen“; beim zweiten Mal hat sie die Tür zugemacht.', 'Faux : il lui a parlé deux fois.')),
        choice('q3', aide('Welche Funktion hat der Satz „Andernfalls behalte ich mir vor, die Miete zu mindern“?', 'Quelle est la fonction de cette phrase ?'), [
          ['Herr Albers bittet höflich um Rat.'], ['Herr Albers übt Druck auf die Hausverwaltung aus.', true],
          ['Herr Albers entschuldigt sich für seine Beschwerde.']],
          aide('„Andernfalls“ bedeutet: wenn Sie das nicht tun. Herr Albers kündigt eine Konsequenz an, um die Hausverwaltung zum Handeln zu '
            + 'bewegen. Das ist eine Drohung, keine Bitte.', 'C’est une menace : « sinon, je me réserve le droit de réduire le loyer ».')),
        rfn('q4', 'Laut Hausverwaltung ist das Rauchen auf dem eigenen Balkon grundsätzlich erlaubt.', 'richtig',
          aide('Richtig: „… dass das Rauchen auf dem eigenen Balkon grundsätzlich erlaubt ist.“ Nur in Einzelfällen haben Gerichte '
            + 'rauchfreie Zeiten festgelegt.', 'Vrai : c’est permis en principe.')),
        choice('q5', aide('Wie antwortet Frau Reimers auf die Forderung von Herrn Albers?', 'Comment Mme Reimers répond-elle à la demande de M. Albers ?'), [
          ['Sie lehnt sie höflich ab und schlägt eine Alternative vor.', true], ['Sie lehnt sie ab und beendet den Kontakt.'],
          ['Sie erfüllt die Forderung sofort.'], ['Sie leitet die Beschwerde an ein Gericht weiter.']],
          aide('Sie zeigt Verständnis, erklärt, warum sie das Rauchen nicht verbieten kann, und schlägt eine Mediation vor. Der Konjunktiv II '
            + '(„würden … abraten“, „würden … vorschlagen“, „Wären Sie bereit“) macht Ablehnung und Vorschlag höflicher.',
            'Refus poli et proposition de médiation ; le Konjunktiv II adoucit le ton.')),
        rfn('q6', 'Die Nachbarin hat sich ihrerseits auch schon über Herrn Albers beschwert.', 'nicht',
          aide('Steht nicht im Text: Wir erfahren nichts über eine Beschwerde der Nachbarin. Die Hausverwaltung will sich erst an sie wenden, '
            + 'wenn Herr Albers einverstanden ist.', 'Non mentionné : rien sur une plainte de la voisine.')),
      ],
    },

    // 12 · Programme d'un festival du livre et du film (relatives avec wer / was)
    {
      id: 'b2-x-lect-12', title: 'Programm: Buch- und Filmtage am See', tags: ['thema:kultur', 'gram:relativsaetze-wer-was'], difficulty: 1,
      estimatedMinutes: 14,
      lesson: { description: lignes(K.lesen,
        aide('Situation: Sie planen ein Wochenende bei den Buch- und Filmtagen in Uferbach und lesen das Programm mit den Hinweisen der '
          + 'Veranstalter.', 'Situation : vous prévoyez un week-end au festival du livre et du film d’Uferbach et lisez le programme et les '
          + 'informations pratiques.'), '',
        'BUCH- UND FILMTAGE AM SEE – 12. BIS 14. SEPTEMBER', '',
        'Zum zehnten Mal laden die Buch- und Filmtage in die Kleinstadt Uferbach ein. Im Mittelpunkt steht in diesem Jahr das Thema '
          + '„Aufbrüche“: Geschichten von Menschen, die ihr Leben neu beginnen, freiwillig oder gezwungenermaßen. Neben Lesungen und '
          + 'Filmvorführungen gibt es Gespräche, bei denen das Publikum ausdrücklich zum Mitdiskutieren eingeladen ist. Wer Literatur und '
          + 'Kino gleichermaßen liebt, kommt hier voll auf seine Kosten. Die meisten Veranstaltungen dauern etwa 90 Minuten, sodass man an einem '
          + 'Tag gut drei oder vier davon besuchen kann.', '',
        'FREITAG, 12. SEPTEMBER',
        '• 19.00 Uhr, Stadthalle: Eröffnung mit der Lesung „Siebzehn Koffer“. Die Autorin erzählt von einer Familie, die nach dem Krieg ihr '
          + 'Dorf verlassen musste. Anschließend Empfang im Foyer. 12 Euro.',
        '• 21.30 Uhr, Kino Lichtspiel: „Winter in Kautokeino“ (Spielfilm, 104 Minuten), über eine junge Ärztin, die in ein Dorf im hohen '
          + 'Norden zieht. Originalfassung mit deutschen Untertiteln. 9 Euro.',
        'SAMSTAG, 13. SEPTEMBER',
        '• 10.30 Uhr, Stadtbibliothek: „Erste Seiten“. Jugendliche ab 14 Jahren lesen eigene Texte und bekommen Rückmeldungen von einer '
          + 'Lektorin. Eintritt frei, Anmeldung erforderlich.',
        '• 15.00 Uhr, Kino Lichtspiel: „Vom Buch zum Film“. Gespräch mit einer Drehbuchautorin und einem Romanautor darüber, was bei einer '
          + 'Verfilmung verloren geht und was dazukommt. 6 Euro.',
        '• 20.00 Uhr, Seebühne: „Kino unter Sternen“. Ein restaurierter Stummfilm aus dem Jahr 1927 über eine Auswandererfamilie, live '
          + 'begleitet von einem Klaviertrio. 14 Euro. Bei Regen in der Stadthalle.',
        'SONNTAG, 14. SEPTEMBER',
        '• 11.00 Uhr, Café Ufer: Literarisches Frühstück. Buchhändlerinnen stellen ihre Lieblingsromane des Jahres vor. 18 Euro mit '
          + 'Frühstück, nur im Vorverkauf.',
        '• 16.00 Uhr, Kino Lichtspiel: Kurzfilme aus der Region, ausgewählt vom Publikum. Eintritt frei, Spenden erbeten.', '',
        'HINWEISE',
        'Ein Festivalpass für alle Veranstaltungen kostet 45 Euro (ermäßigt 30 Euro für Schüler, Studierende und Menschen mit Behinderung) '
          + 'und gilt nicht für das Literarische Frühstück. Karten gibt es im Vorverkauf in der Buchhandlung am Markt und online; Restkarten '
          + 'an der Abendkasse, die jeweils eine Stunde vor Beginn öffnet. Alle Veranstaltungsorte sind barrierefrei zugänglich, mit '
          + 'Ausnahme des Café Ufer, das nur über eine Treppe zu erreichen ist. Für Gäste mit Hörbehinderung werden die Gespräche am Samstag '
          + 'in Gebärdensprache übersetzt. Zwischen dem Bahnhof und der Seebühne fährt an allen drei Tagen ein kostenloser Pendelbus, und wer '
          + 'mit dem Fahrrad kommt, findet an allen Veranstaltungsorten Abstellplätze.') },
      questions: [
        match('q1', aide('Welche Veranstaltung passt zu welcher Person? Ordnen Sie zu.', 'Quel événement convient à quelle personne ? Associez.'), [
          ['Mira, 15, schreibt Gedichte und möchte sie vorstellen.', '„Erste Seiten“'],
          ['Herr Wolff interessiert sich dafür, wie aus einem Roman ein Film wird.', '„Vom Buch zum Film“'],
          ['Frau Demir liebt alte Filme und Live-Musik.', '„Kino unter Sternen“'],
          ['Familie Huber sucht Tipps für neue Bücher und frühstückt gern gemütlich.', 'Literarisches Frühstück'],
          ['Jonas möchte Filme aus seiner Gegend sehen und hat wenig Geld.', 'Kurzfilme aus der Region']],
          aide('„Erste Seiten“ ist für Jugendliche ab 14 mit eigenen Texten; „Vom Buch zum Film“ behandelt Verfilmungen; „Kino unter Sternen“ '
            + 'zeigt einen Stummfilm mit Klaviertrio; beim Frühstück werden Romane vorgestellt; die Kurzfilme aus der Region sind kostenlos.',
            'Lecture de jeunes, adaptation, film muet en musique, petit-déjeuner littéraire, courts métrages gratuits.')),
        choice('q2', aide('Eine Studentin kauft einen Festivalpass und möchte auch zum Literarischen Frühstück. Wie viel bezahlt sie insgesamt?',
          'Une étudiante achète un pass et veut aussi aller au petit-déjeuner littéraire. Combien paie-t-elle en tout ?'), [
          ['30 Euro'], ['48 Euro', true], ['63 Euro'], ['45 Euro']],
          aide('Der ermäßigte Pass kostet 30 Euro, gilt aber „nicht für das Literarische Frühstück“. Dafür kommen 18 Euro dazu: 48 Euro.',
            'Pass réduit 30 € + petit-déjeuner 18 € = 48 €.')),
        rfn('q3', 'Der Spielfilm am Freitagabend läuft in der Originalsprache mit deutschen Untertiteln.', 'richtig',
          aide('Richtig: „Originalfassung mit deutschen Untertiteln“; in der Tabelle steht dafür die Abkürzung OmU (Original mit Untertiteln).',
            'Vrai : version originale sous-titrée en allemand.')),
        rfn('q4', 'Das Literarische Frühstück ist für Rollstuhlfahrer gut erreichbar.', 'falsch',
          aide('Falsch: Alle Orte sind barrierefrei, „mit Ausnahme des Café Ufer, das nur über eine Treppe zu erreichen ist“. Dort findet das '
            + 'Frühstück statt.', 'Faux : le Café Ufer n’est accessible que par un escalier.')),
        choice('q5', aide('Was passiert, wenn es am Samstagabend regnet?', 'Que se passe-t-il s’il pleut samedi soir ?'), [
          ['Die Vorführung fällt aus.'], ['Sie wird auf Sonntag verschoben.'], ['Sie findet in der Stadthalle statt.', true]],
          aide('Beim „Kino unter Sternen“ auf der Seebühne steht: „Bei Regen in der Stadthalle.“ Die Vorführung wird also nur verlegt.',
            'Elle a lieu à la Stadthalle.')),
        rfn('q6', 'Die Autorin der Eröffnungslesung stammt selbst aus einer Familie, die ihr Dorf verlassen musste.', 'nicht',
          aide('Steht nicht im Text: Wir wissen nur, wovon ihr Buch erzählt, nicht, ob die Geschichte etwas mit ihrer eigenen Familie zu tun '
            + 'hat.', 'Non mentionné : on connaît le sujet du livre, pas la biographie de l’autrice.')),
      ],
      placements: [support('b2-x-lect-12-programm', { caption: 'Programm der Buch- und Filmtage' })],
    },
  ],

  media: [
    image('b2-x-lect-04-grafik', 'Graphique : difficulté à décrocher après le travail', 'Un graphique en barres : part des actifs qui ont du mal '
      + 'à décrocher après le travail, 37 % avec des règles sur la joignabilité, 54 % sans règles, 61 % chez les cadres, 48 % pour '
      + 'l’ensemble.', {
      layout: 'chart', title: 'Nach Feierabend schwer abschalten', unit: '%', highlight: 3,
      bars: [{ label: 'mit Regeln zur Erreichbarkeit', value: 37 }, { label: 'ohne Regeln', value: 54 }, { label: 'Führungskräfte', value: 61 },
        { label: 'alle Befragten', value: 48 }],
      source: 'Online-Befragung von 2.400 Berufstätigen, Forschungsteam einer Universitätsklinik',
    }),
    image('b2-x-lect-05-ordnung', 'Règlement : l’essentiel', 'Un encadré du règlement de la coopérative : tarifs du logement d’invités et de la '
      + 'salle commune, réservation au plus six mois à l’avance et trois fois par an, calme à partir de 22 heures, clés à rendre le jour '
      + 'ouvré suivant avant 10 heures.', {
      layout: 'document', title: 'Gemeinschaftsraum und Gästewohnung', subtitle: 'Wohnungsgenossenschaft Lindenhof · das Wichtigste',
      icon: 'key-round', size: 22,
      rows: [['Gästewohnung', '25 € pro Nacht + 30 € Reinigung'], ['Gemeinschaftsraum, Feier', '40 € pro Tag'], ['Offene Angebote', 'kostenlos']],
      lines: [
        { icon: 'calendar', text: 'Buchung höchstens 6 Monate im Voraus, Gästewohnung höchstens 3-mal pro Jahr' },
        { icon: 'moon', text: 'Ab 22 Uhr Zimmerlautstärke, Ende spätestens um Mitternacht' },
        { icon: 'clock', text: 'Schlüssel am nächsten Werktag bis 10 Uhr zurückgeben' },
      ],
      footer: 'Stornierung bis 14 Tage vorher kostenlos, danach 50 % der Gebühr',
    }),
    image('b2-x-lect-08-grafik', 'Graphique : retours de colis selon le type de produit', 'Un graphique en barres : part des commandes renvoyées, '
      + '46 % pour la mode et les chaussures, 12 % pour les meubles et la décoration, 10 % pour l’électronique, 4 % pour les livres.', {
      layout: 'chart', title: 'Anteil zurückgeschickter Bestellungen', unit: '%', highlight: 0,
      bars: [{ label: 'Mode und Schuhe', value: 46 }, { label: 'Möbel und Wohnen', value: 12 }, { label: 'Elektronik', value: 10 },
        { label: 'Bücher', value: 4 }],
      source: 'Befragung von 30 Onlinehändlern durch ein Marktforschungsinstitut',
    }),
    image('b2-x-lect-12-programm', 'Programme du festival du livre et du film', 'Un tableau du programme du 12 au 14 septembre : jour et heure, '
      + 'lieu, événement et prix, de la lecture d’ouverture du vendredi aux courts métrages gratuits du dimanche.', {
      layout: 'table', title: 'Buch- und Filmtage am See', subtitle: '12. bis 14. September · Festivalpass 45 € (ermäßigt 30 €)',
      icon: 'clapperboard', size: 19,
      columns: ['Wann', 'Wo', 'Was', 'Eintritt'],
      rows: PROGRAMM,
    }),
  ],
};

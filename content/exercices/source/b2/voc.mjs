// Banque B2 · vocabulaire (lot R1, EVO-045) : 16 séries de 10 questions. Douze séries suivent les thèmes du cours B2
// (lexique des modules content/b/source/b2), quatre travaillent le vocabulaire de façon transversale : Nomen-Verb-
// Verbindungen et Funktionsverbgefüge, adjectifs et noms à préposition, registres et style nominal, expressions imagées.
// Formes : choix, association, phrases à compléter. Titres, énoncés et explications en allemand, aide française repliée
// ([fr?], aide()) ; jamais [fr]. Pas de média au B2.
import { aide, choice, fill, match } from '../../lib.mjs';

const serie = ({ id, title, tags, difficulty, minutes, description, questions }) => ({
  id, title, tags, difficulty, estimatedMinutes: minutes, lesson: { description }, questions,
});
// Consigne, puis l'encadré MERKEN : une puce par point, allemand puis aide repliée.
const merken = (de, fr, ...points) => [aide(de, fr), '', 'MERKEN', ...points.map(([point, hilfe]) => `• ${point} [fr?] ${hilfe}`)].join('\n');

const VERB = aide('Welches Verb passt? Ordnen Sie zu.', 'Quel verbe convient ? Associez.');
const ERKLAERUNG = aide('Ordnen Sie die Wörter den Erklärungen zu.', 'Associez les mots aux définitions.');
const PRAEPS = aide('Ergänzen Sie die Präpositionen.', 'Complétez avec les prépositions.');

export default {
  type: 'voc',
  objective: 'Élargir et préciser le vocabulaire du cours B2 (parcours de vie, travail, formation, santé, logement, médias, '
    + 'climat, consommation, recherche, démocratie, culture, médiation) : collocations, locutions verbo-nominales, '
    + 'prépositions, familles de mots, registres et expressions imagées.',
  series: [
    // 01 · Lebenswege
    serie({
      id: 'b2-x-voc-01', title: 'Lebenswege: auswandern, ankommen, Fuß fassen', tags: ['thema:lebenswege', 'gram:konjunktiv2-vergangenheit'],
      difficulty: 1, minutes: 12,
      description: merken('Lernen Sie Wörter rund um Lebenswege und Migration.', 'Apprenez le vocabulaire des parcours de vie et de la migration.',
        ['auswandern, die Auswanderung, die Rückkehr, die Herkunft', 'émigrer, l’émigration, le retour, l’origine'],
        ['Fuß fassen, sich einleben, sich zugehörig fühlen', 's’implanter, s’acclimater, se sentir chez soi'],
        ['bereuen, bedauern; rückblickend, im Nachhinein', 'regretter ; avec le recul']),
      questions: [
        match('q1', ERKLAERUNG, [['auswandern', 'das eigene Land verlassen, um woanders zu leben'], ['die Rückkehr', 'das Zurückkommen in die Heimat'],
          ['die Herkunft', 'das Land oder die Familie, aus der man stammt'], ['mehrsprachig', 'im Alltag mit mehreren Sprachen lebend'],
          ['die Umschulung', 'eine Ausbildung für einen neuen Beruf']],
        aide('Auswandern ist das Gegenteil von einwandern. Die Rückkehr kommt von zurückkehren. Die Herkunft bezeichnet den Ursprung '
          + 'eines Menschen. Mehrsprachig (die Mehrsprachigkeit) sind Menschen, die mehrere Sprachen verwenden. Eine Umschulung macht '
          + 'man, wenn man den Beruf wechselt.', 'émigrer, le retour, l’origine, plurilingue, la reconversion professionnelle.')),
        choice('q2', aide('Was bedeutet „in einem neuen Land Fuß fassen“?', 'Que signifie cette expression ?'), [
          ['sich dort eine stabile Existenz aufbauen', true], ['das ganze Land zu Fuß und ohne Auto erkunden'], ['dort nur kurze Zeit bleiben'],
          ['schnell wieder abreisen wollen']],
        aide('„Fuß fassen“ heißt: an einem neuen Ort oder in einem neuen Beruf heimisch und erfolgreich werden, etwa durch Arbeit, '
          + 'Wohnung und Freunde. Mit Wandern hat die Wendung nichts zu tun.', 's’implanter, trouver sa place.')),
        choice('q3', aide('Welches Verb passt? „Rückblickend … ich nur, dass ich nicht früher Deutsch gelernt habe.“', 'Quel verbe convient ?'), [
          ['bewerte'], ['bereue', true], ['beweise'], ['bewahre']],
        aide('„Etwas bereuen“ heißt: traurig sein, dass man etwas getan oder nicht getan hat; ein Synonym ist „bedauern“. Bewerten '
          + '(beurteilen), beweisen (zeigen, dass etwas wahr ist) und bewahren (behalten) passen nicht.', 'regretter.')),
        fill('q4', aide('Ergänzen Sie mit Wörtern aus: den Schritt wagen, sich einleben, sich zugehörig fühlen.',
          'Complétez avec la bonne forme de ces expressions.'),
          'Lange hat Amal gezögert, dann hat sie den Schritt [[1]] und ist nach Graz gezogen. Nach einem Jahr hatte sie sich gut [[2]], aber erst seit sie im Chor singt, fühlt sie sich wirklich [[3]].',
          [['gewagt'], ['eingelebt'], ['zugehörig']],
          aide('Den Schritt wagen (Partizip II: gewagt) heißt, sich trotz eines Risikos für etwas Neues zu entscheiden. Sich einleben '
            + '(eingelebt) bedeutet, sich an eine neue Umgebung gewöhnen. Sich zugehörig fühlen: das Gefühl haben, Teil einer Gruppe zu '
            + 'sein.', 'oser franchir le pas, s’acclimater, se sentir appartenir à un groupe.')),
        choice('q5', aide('Was bedeutet „ins kalte Wasser springen“?', 'Que signifie cette expression ?'), [
          ['im Winter schwimmen gehen'], ['etwas Neues ohne Vorbereitung beginnen', true], ['aus Angst einen Fehler nicht zugeben wollen'],
          ['vorsichtig und langsam anfangen']],
        aide('Wer „ins kalte Wasser springt“, beginnt etwas Neues, ohne genau zu wissen, was ihn erwartet, zum Beispiel eine Stelle im '
          + 'Ausland ohne Sprachkenntnisse. Das Gegenteil wäre, vorsichtig und gut vorbereitet anzufangen.', 'se jeter à l’eau.')),
        match('q6', aide('Welches Nomen gehört zu welchem Verb oder Adjektiv?', 'Quel nom correspond à quel verbe ou adjectif ?'), [
          ['auswandern', 'die Auswanderung'], ['anerkennen', 'die Anerkennung'], ['mehrsprachig', 'die Mehrsprachigkeit'],
          ['zurückkehren', 'die Rückkehr'], ['herkommen', 'die Herkunft']],
        aide('-ung bildet Nomen aus Verben: die Auswanderung, die Anerkennung. Aus Adjektiven auf -ig wird ein Nomen auf -keit: die '
          + 'Mehrsprachigkeit. Unregelmäßig sind die Rückkehr und die Herkunft (von kommen).',
          'émigration, reconnaissance, plurilinguisme, retour, origine.')),
        choice('q7', aide('„Die Anerkennung ihres Abschlusses hat über ein Jahr gedauert.“ Was ist gemeint?', 'Que veut dire la phrase ?'), [
          ['Sie hat ein Jahr lang für den Abschluss gelernt.'], ['Alle haben ihr zum Abschluss gratuliert.'],
          ['Sie hat ihr Diplom im Ausland verloren.'], ['Ihr Diplom gilt jetzt offiziell auch hier.', true]],
        aide('Die Anerkennung eines Abschlusses ist ein offizielles Verfahren: Eine Behörde prüft, ob ein ausländisches Diplom einem '
          + 'deutschen entspricht. „Anerkennung“ kann auch Wertschätzung bedeuten, hier geht es aber um das Verfahren.',
          'la reconnaissance (l’équivalence) d’un diplôme.')),
        choice('q8', aide('Welches Wort passt? „Seine Kindheit auf dem Bauernhof hat ihn stark …“', 'Quel mot convient ?'), [
          ['geprüft'], ['gepflegt'], ['geprägt', true], ['gedrückt']],
        aide('„Jemanden prägen“ heißt: seinen Charakter oder seine Art zu denken dauerhaft beeinflussen. Eine Kindheit, eine Begegnung '
          + 'oder ein Land kann einen Menschen prägen.', 'marquer, façonner.')),
        fill('q9', aide('Ergänzen Sie: Heimweh, im Nachhinein, Wendepunkt.', 'Complétez avec : Heimweh, im Nachhinein, Wendepunkt.'),
          'Die ersten Monate in Kanada waren schwer, ich hatte oft [[1]]. Die neue Stelle war dann der [[2]]: Plötzlich hatte ich Kollegen und Freunde. [[3]] bin ich froh, dass ich geblieben bin.',
          [['Heimweh'], ['Wendepunkt'], ['Im Nachhinein']],
          aide('Heimweh haben: die Heimat vermissen. Der Wendepunkt: der Moment, ab dem sich alles ändert. Im Nachhinein (rückblickend): '
            + 'wenn man später zurückschaut.', 'le mal du pays, le tournant, avec le recul.')),
        choice('q10', aide('Welcher Satz drückt Bedauern über die Vergangenheit aus?', 'Quelle phrase exprime un regret sur le passé ?'), [
          ['Ich hätte früher die Sprache lernen sollen.', true], ['Ich werde bald die Sprache lernen müssen.'],
          ['Ich habe früher die Sprache lernen dürfen.'], ['Ich kann jetzt die Sprache gut sprechen.']],
        aide('Konjunktiv II der Vergangenheit mit Modalverb: „Ich hätte … lernen sollen“ bedeutet, dass man es nicht getan hat und es '
          + 'bedauert. Die anderen Sätze sprechen über die Zukunft, eine Erlaubnis oder die Gegenwart.', 'j’aurais dû apprendre la langue plus tôt.')),
      ],
    }),

    // 02 · Arbeitswelt
    serie({
      id: 'b2-x-voc-02', title: 'Arbeitswelt: Homeoffice, Erreichbarkeit, Automatisierung', tags: ['thema:arbeitswelt'], difficulty: 1, minutes: 12,
      description: merken('Lernen Sie Wörter rund um die Arbeitswelt von heute.', 'Apprenez le vocabulaire du monde du travail actuel.',
        ['der Feierabend, die Überstunden, die Kernarbeitszeit', 'la fin de journée, les heures supplémentaires, les plages fixes'],
        ['der Betriebsrat, die Geschäftsleitung, die Beschäftigten', 'le comité d’entreprise, la direction, les salariés'],
        ['eine Regelung treffen, eine Software einführen, Beschäftigte schulen', 'fixer une règle, introduire un logiciel, former']),
      questions: [
        match('q1', ERKLAERUNG, [['der Feierabend', 'das Ende des Arbeitstages'], ['die Überstunden', 'Arbeit über die vereinbarte Zeit hinaus'],
          ['der Betriebsrat', 'gewählte Vertretung der Beschäftigten'], ['die Kernarbeitszeit', 'Zeit, in der alle anwesend sein müssen'],
          ['der Fachkräftemangel', 'Es fehlen qualifizierte Arbeitskräfte.']],
        aide('Nach Feierabend beginnt die Freizeit. Überstunden kann man oft später abbauen. Der Betriebsrat verhandelt mit der '
          + 'Geschäftsleitung. In der Kernarbeitszeit, etwa von 10 bis 15 Uhr, sind alle da. Beim Fachkräftemangel finden Firmen kaum '
          + 'qualifiziertes Personal.', 'fin de journée, heures sup., comité d’entreprise, plage fixe, pénurie de main-d’œuvre qualifiée.')),
        choice('q2', aide('Was bedeutet „nach Feierabend abschalten“?', 'Que signifie cette expression ?'), [
          ['den Computer im Büro ausmachen'], ['früher als die Kollegen gehen'], ['sich nach der Arbeit gedanklich erholen', true],
          ['abends noch schnell die letzten E-Mails beantworten']],
        aide('„Abschalten“ heißt hier im übertragenen Sinn: nicht mehr an die Arbeit denken, sich entspannen. Wörtlich bedeutet es auch '
          + '„ein Gerät ausmachen“, aber in dieser Wendung geht es um den Kopf.', 'décrocher, se détendre.')),
        fill('q3', aide('Ergänzen Sie: automatisiert, ersetzt, geschult.', 'Complétez avec : automatisiert, ersetzt, geschult.'),
          'Viele Routinetätigkeiten werden heute [[1]]. Der Mensch wird dadurch aber nicht einfach [[2]]. Allerdings müssen die Beschäftigten für die neuen Programme [[3]] werden.',
          [['automatisiert'], ['ersetzt'], ['geschult']],
          aide('Passiv mit „werden“ und Partizip II: automatisiert (von Maschinen erledigt), ersetzt (durch etwas anderes abgelöst), '
            + 'geschult (ausgebildet). Mit Modalverb steht „werden“ am Ende: müssen … geschult werden.', 'automatiser, remplacer, former.')),
        choice('q4', aide('Welches Nomen passt? „Die Geschäftsleitung und der Betriebsrat haben eine … zum Homeoffice unterschrieben.“', 'Quel nom convient ?'), [
          ['Vereinbarung', true], ['Bereitschaft'], ['Erschöpfung'], ['Erreichbarkeit']],
        aide('Eine Vereinbarung (von vereinbaren) ist ein schriftliches Abkommen zwischen zwei Seiten; im Betrieb heißt sie '
          + 'Betriebsvereinbarung. Bereitschaft, Erschöpfung und Erreichbarkeit kann man nicht unterschreiben.', 'un accord.')),
        choice('q5', aide('„Die Erreichbarkeit nach 18 Uhr ist freiwillig.“ Was heißt das?', 'Que signifie cette phrase ?'), [
          ['Das Büro ist nach 18 Uhr geschlossen.'], ['Wer abends noch arbeitet, bekommt dafür mehr Geld.'],
          ['Nach 18 Uhr darf niemand mehr arbeiten.'], ['Abends muss niemand ans Telefon gehen.', true]],
        aide('Erreichbarkeit (von erreichbar sein) bedeutet, dass man per Telefon oder E-Mail kontaktiert werden kann. Freiwillig heißt: '
          + 'Man darf, muss aber nicht. Es gibt also keine Pflicht, abends zu antworten, aber auch kein Verbot zu arbeiten.',
          'la joignabilité est facultative.')),
        match('q6', VERB, [['eine Regelung', 'treffen'], ['Überstunden', 'abbauen'], ['eine neue Software', 'einführen'], ['die Beschäftigten', 'schulen'],
          ['den Fachkräftemangel', 'bekämpfen']],
        aide('Feste Verbindungen: eine Regelung treffen (festlegen), Überstunden abbauen (durch freie Zeit ausgleichen), eine Software '
          + 'einführen (neu verwenden), Beschäftigte schulen (ausbilden), den Fachkräftemangel bekämpfen.',
          'fixer une règle, récupérer des heures, introduire, former, lutter contre la pénurie.')),
        choice('q7', aide('Welches Adjektiv passt? „Die Entscheidung der Chefin war für alle …: Sie hat ihre Gründe genau erklärt.“', 'Quel adjectif convient ?'), [
          ['bevormundet'], ['nachvollziehbar', true], ['erschöpft'], ['unverkennbar']],
        aide('„Nachvollziehbar“ heißt: Man kann verstehen, warum etwas so ist, weil es gut begründet ist. „Bevormundet“ beschreibt '
          + 'Menschen, denen andere Entscheidungen abnehmen; „unverkennbar“ heißt eindeutig erkennbar.', 'compréhensible.')),
        choice('q8', aide('Ein Mitarbeiter sagt: „Ich lasse mich nicht bevormunden!“ Was meint er?', 'Que veut dire ce salarié ?'), [
          ['Er will selbst entscheiden, wie er arbeitet.', true], ['Er möchte keine Überstunden mehr machen.'],
          ['Er braucht mehr Hilfe von seinem Team.'], ['Er will nicht mehr im Homeoffice arbeiten.']],
        aide('„Jemanden bevormunden“ heißt, ihm vorschreiben, was er tun soll, als wäre er nicht selbstständig. Der Mitarbeiter wehrt '
          + 'sich also gegen zu viel Kontrolle.', 'infantiliser, mettre sous tutelle.')),
        fill('q9', aide('Ergänzen Sie: Beschäftigte, Erschöpfung, Viertagewoche.', 'Complétez avec : Beschäftigte, Erschöpfung, Viertagewoche.'),
          'In einer Umfrage gaben viele [[1]] an, dass sie sich am Freitag oft müde fühlen. Die Firma testet deshalb die [[2]], um die [[3]] der Mitarbeitenden zu verringern.',
          [['Beschäftigte'], ['Viertagewoche'], ['Erschöpfung']],
          aide('Die Beschäftigten (nominalisiertes Partizip: viele Beschäftigte) sind die Angestellten. Die Viertagewoche: vier statt fünf '
            + 'Arbeitstage. Die Erschöpfung: sehr starke Müdigkeit.', 'les salariés, la semaine de quatre jours, l’épuisement.')),
        choice('q10', aide('Was ist eine „Routinetätigkeit“?', 'Qu’est-ce qu’une « Routinetätigkeit » ?'), [
          ['eine Arbeit, für die man viel Kreativität braucht'], ['eine Aufgabe, die sich immer gleich wiederholt', true],
          ['eine Tätigkeit für erfahrene Fachkräfte'], ['eine Aufgabe, die nur einmal vorkommt']],
        aide('Die Routine ist das, was man immer wieder gleich macht. Routinetätigkeiten lassen sich deshalb leicht automatisieren, zum '
          + 'Beispiel Daten eingeben oder Rechnungen prüfen.', 'une tâche répétitive.')),
      ],
    }),

    // 03 · Bildung
    serie({
      id: 'b2-x-voc-03', title: 'Bildung: Ausbildung, Studium, Weiterbildung', tags: ['thema:bildung', 'gram:nominalisierung'], difficulty: 1, minutes: 12,
      description: merken('Lernen Sie Wörter rund um Schule, Ausbildung und Studium.', 'Apprenez le vocabulaire de l’école, de la formation et des études.',
        ['die duale Ausbildung: Ausbildungsbetrieb und Berufsschule', 'la formation en alternance : entreprise et école professionnelle'],
        ['eine Prüfung ablegen, Leistungen anrechnen, Wissen vermitteln', 'passer un examen, valider des acquis, transmettre des savoirs'],
        ['die Chancengleichheit, die Durchlässigkeit, die Akademisierung', 'l’égalité des chances, la perméabilité, l’académisation']),
      questions: [
        match('q1', ERKLAERUNG, [['berufsbegleitend', 'neben der Arbeit'], ['der Quereinsteiger', 'wechselt ohne passende Ausbildung in einen Beruf'],
          ['die Zulassung', 'die Erlaubnis, ein Studium zu beginnen'], ['der Studienabbruch', 'das vorzeitige Beenden eines Studiums'],
          ['die Studiengebühr', 'Geld, das man für das Studium bezahlen muss']],
        aide('Ein berufsbegleitendes Studium macht man neben dem Job. Quereinsteiger kommen aus einem anderen Bereich. Die Zulassung '
          + 'bekommt man, wenn man die Voraussetzungen erfüllt. Ein Studienabbruch beendet das Studium ohne Abschluss.',
          'en cours d’emploi, personne en reconversion, admission, abandon des études, frais de scolarité.')),
        choice('q2', aide('Welches Verb passt? „Sie hat die Meisterprüfung im letzten Jahr …“', 'Quel verbe convient ?'), [
          ['angerechnet'], ['abgelegt', true], ['vermittelt'], ['zugelassen']],
        aide('„Eine Prüfung ablegen“ ist die formelle Variante von „eine Prüfung machen“. „Bestehen“ bedeutet, dass man sie mit Erfolg '
          + 'abschließt. Zugelassen wird man zu einer Prüfung, man legt sie aber ab.', 'passer un examen.')),
        choice('q3', aide('„Leistungen aus der Ausbildung können auf das Studium angerechnet werden.“ Was bedeutet das?', 'Que signifie cette phrase ?'), [
          ['Sie zählen für das Studium mit.', true], ['Sie kosten im Studium extra.'], ['Sie werden im Studium wiederholt.'],
          ['Sie werden für das Studium verlangt.']],
        aide('„Anrechnen“ heißt: etwas berücksichtigen und mitzählen. Wer schon eine Ausbildung hat, muss manche Kurse im Studium nicht '
          + 'mehr belegen.', 'prendre en compte, valider des acquis.')),
        fill('q4', aide('Bilden Sie die Nomen.', 'Formez les noms.'),
          'gleiche Chancen → die Chancen[[1]] · durchlässig → die [[2]] · akademisieren → die [[3]]',
          [['gleichheit'], ['Durchlässigkeit'], ['Akademisierung']],
          aide('Aus Adjektiven entstehen Nomen auf -heit oder -keit: gleich → die Gleichheit (die Chancengleichheit), durchlässig → die '
            + 'Durchlässigkeit (man kann zwischen Bildungswegen wechseln). Verben auf -ieren bilden Nomen auf -ierung: die Akademisierung.',
            'égalité des chances, perméabilité entre filières, académisation.')),
        choice('q5', aide('Was ist eine Fachkraft?', 'Qu’est-ce qu’une « Fachkraft » ?'), [
          ['ein Lehrer an einer Berufsschule'], ['ein Student im ersten Semester'], ['jemand mit Berufsausbildung oder Studium', true],
          ['eine Person ohne feste Stelle und ohne Vertrag']],
        aide('Eine Fachkraft hat eine Qualifikation in ihrem Bereich, meist eine Berufsausbildung oder ein Studium. Der Fachkräftemangel '
          + 'bedeutet, dass solche Personen fehlen.', 'un professionnel qualifié.')),
        match('q6', VERB, [['Wissen', 'vermitteln'], ['sich für einen Studiengang', 'einschreiben'], ['eine Ausbildung', 'abschließen'],
          ['ein Referat', 'halten'], ['einen Antrag auf Zulassung', 'stellen']],
        aide('Wissen vermitteln (weitergeben), sich einschreiben (sich an der Hochschule anmelden), eine Ausbildung abschließen (beenden), '
          + 'ein Referat halten (vortragen), einen Antrag stellen (offiziell beantragen).',
          'transmettre, s’inscrire, terminer, faire un exposé, déposer une demande.')),
        choice('q7', aide('Welches Wort passt? „Viele junge Menschen stehen nach dem Abitur unter großem …: Studium oder Ausbildung?“', 'Quel mot convient ?'), [
          ['Studienabbruch'], ['Lernzeit'], ['Abschluss'], ['Entscheidungsdruck', true]],
        aide('Der Entscheidungsdruck ist der Druck, eine wichtige Wahl treffen zu müssen. „Unter Druck stehen“ ist eine feste '
          + 'Verbindung.', 'la pression du choix.')),
        choice('q8', aide('„Lebenslanges Lernen“ bedeutet, …', '« Lebenslanges Lernen » signifie …'), [
          ['dass man sein ganzes Leben an der Uni studiert.'], ['dass man sich auch im Beruf immer weiterbildet.', true],
          ['dass Kinder sehr früh in die Schule gehen.'], ['dass man nur aus eigenen Fehlern lernt.']],
        aide('Lebenslanges Lernen heißt, dass Bildung nach Schule und Ausbildung weitergeht, etwa durch Weiterbildungen im Beruf. '
          + 'Man muss dafür nicht an der Universität bleiben.', 'la formation tout au long de la vie.')),
        fill('q9', aide('Ergänzen Sie: Ausbildungsbetrieb, Berufsschule, Hochschule.', 'Complétez avec : Ausbildungsbetrieb, Berufsschule, Hochschule.'),
          'In der dualen Ausbildung arbeitet Jonas drei Tage pro Woche in seinem [[1]] und lernt zwei Tage in der [[2]]. Später möchte er an einer [[3]] Elektrotechnik studieren.',
          [['Ausbildungsbetrieb'], ['Berufsschule'], ['Hochschule']],
          aide('Die duale Ausbildung hat zwei Lernorte: den Ausbildungsbetrieb (Praxis) und die Berufsschule (Theorie). Eine Hochschule '
            + 'ist eine Universität oder Fachhochschule.', 'l’entreprise formatrice, l’école professionnelle, l’établissement supérieur.')),
        choice('q10', aide('Welches Wort passt? „Eine abgeschlossene Ausbildung ist … für die Meisterprüfung.“', 'Quel mot convient ?'), [
          ['eine Voraussetzung', true], ['eine Zulassung'], ['ein Abschluss'], ['eine Durchlässigkeit']],
        aide('Eine Voraussetzung ist eine Bedingung, die man erfüllen muss, bevor man etwas tun darf. Die Zulassung ist dagegen die '
          + 'offizielle Erlaubnis, die man bekommt, wenn man die Voraussetzungen erfüllt.', 'une condition préalable.')),
      ],
    }),

    // 04 · Gesundheit
    serie({
      id: 'b2-x-voc-04', title: 'Gesundheit: Stress, Schlaf und Erholung', tags: ['thema:gesundheit', 'gram:modalverben-subjektiv'], difficulty: 1,
      minutes: 12,
      description: merken('Lernen Sie Wörter rund um Stress, Schlaf und Erholung.', 'Apprenez le vocabulaire du stress, du sommeil et de la récupération.',
        ['die Ursache und die Folge; sich auswirken auf', 'la cause et la conséquence ; avoir des effets sur'],
        ['unter Druck stehen, Stress abbauen, einer Krankheit vorbeugen', 'être sous pression, réduire le stress, prévenir une maladie'],
        ['Er dürfte überarbeitet sein. (Vermutung)', 'Il est sans doute surmené. (supposition)']),
      questions: [
        match('q1', ERKLAERUNG, [['der Schlafmangel', 'zu wenig Schlaf über längere Zeit'], ['der Schichtdienst', 'Arbeit zu wechselnden Zeiten, auch nachts'],
          ['die Notaufnahme', 'Abteilung im Krankenhaus für akute Fälle'], ['die Auszeit', 'eine Pause von mehreren Wochen oder Monaten'],
          ['die Packungsbeilage', 'Informationen, die bei einem Medikament liegen']],
        aide('Schlafmangel entsteht oft durch Schichtdienst. In die Notaufnahme kommt man bei einem Unfall oder akuten Beschwerden. Eine '
          + 'Auszeit nimmt man sich zur Erholung. In der Packungsbeilage stehen Dosierung und Nebenwirkungen.',
          'manque de sommeil, travail posté, urgences, pause longue, notice.')),
        choice('q2', aide('Welche Präposition passt? „Dauerhafter Stress wirkt sich negativ … die Gesundheit aus.“', 'Quelle préposition convient ?'), [
          ['an'], ['über'], ['auf', true], ['für']],
        aide('„Sich auswirken auf“ + Akkusativ: einen Effekt auf etwas haben. Das Nomen dazu ist „die Auswirkung auf“.',
          'avoir des répercussions sur.')),
        fill('q3', aide('Ergänzen Sie: ausgeschlafen, erschöpft, Rhythmus.', 'Complétez avec : ausgeschlafen, erschöpft, Rhythmus.'),
          'Seit sie im Schichtdienst arbeitet, ist ihr [[1]] völlig durcheinander. Morgens ist sie selten [[2]], und abends fühlt sie sich oft [[3]].',
          [['Rhythmus'], ['ausgeschlafen'], ['erschöpft']],
          aide('Der Rhythmus (Schlaf-wach-Rhythmus) gerät bei wechselnden Schichten durcheinander. Ausgeschlafen: nach genug Schlaf '
            + 'erholt. Erschöpft: völlig müde, ohne Kraft.', 'le rythme, reposé, épuisé.')),
        choice('q4', aide('Was bedeutet „gereizt“? „Nach drei Nachtschichten ist Tom oft gereizt.“', 'Que signifie « gereizt » ?'), [
          ['Er wird schnell ärgerlich und ungeduldig.', true], ['Er ist sehr müde und schläft sofort ein.'],
          ['Er hat Lust, etwas Neues zu erleben.'], ['Er hat Schmerzen in den Augen.']],
        aide('„Gereizt“ beschreibt eine schlechte Stimmung: Man reagiert schnell nervös oder ärgerlich. Müdigkeit kann eine Ursache sein, '
          + 'aber das Wort selbst bedeutet „ungeduldig, leicht verärgert“.', 'irritable, à cran.')),
        choice('q5', aide('Welches Nomen ist das Gegenteil von „die Ursache“?', 'Quel nom est le contraire de « die Ursache » ?'), [
          ['die Belastung'], ['der Grund'], ['der Auslöser'], ['die Folge', true]],
        aide('Die Ursache ist der Grund oder Auslöser für etwas, die Folge ist das Ergebnis: Schlafmangel ist eine Ursache, '
          + 'Konzentrationsprobleme sind eine Folge.', 'la cause, la conséquence.')),
        match('q6', aide('Was passt zusammen? Ordnen Sie zu.', 'Qu’est-ce qui va ensemble ? Associez.'), [
          ['unter Druck', 'stehen'], ['Stress', 'abbauen'], ['einer Krankheit', 'vorbeugen'], ['eine Pause', 'einlegen'], ['einen Arzt', 'aufsuchen']],
        aide('Feste Verbindungen: unter Druck stehen, Stress abbauen (verringern), einer Krankheit vorbeugen (mit Dativ), eine Pause '
          + 'einlegen (machen), einen Arzt aufsuchen (zum Arzt gehen, formell).',
          'être sous pression, réduire le stress, prévenir, faire une pause, consulter un médecin.')),
        choice('q7', aide('„Die Wirkung des Mittels ist umstritten.“ Was heißt das?', 'Que signifie cette phrase ?'), [
          ['Die Wirkung ist wissenschaftlich bewiesen.'], ['Fachleute sind sich darüber nicht einig.', true],
          ['Das Mittel ist in Deutschland verboten.'], ['Niemand hat die Wirkung je untersucht.']],
        aide('„Umstritten“ (von streiten) heißt: Es gibt Argumente dafür und dagegen, Fachleute diskutieren noch. Das Gegenteil ist '
          + '„unumstritten“ oder „bewiesen“.', 'controversé.')),
        choice('q8', aide('Was ist ein Bereitschaftsdienst?', 'Qu’est-ce qu’un « Bereitschaftsdienst » ?'), [
          ['Man arbeitet freiwillig und ohne Bezahlung.'], ['Man hat nach einer Nachtschicht frei.'],
          ['Man muss auch nachts für Notfälle bereit sein.', true], ['Man arbeitet nur am Vormittag.']],
        aide('Im Bereitschaftsdienst ist man nicht ständig im Einsatz, muss aber bereit sein, bei einem Notfall sofort zu arbeiten, zum '
          + 'Beispiel als Ärztin im Krankenhaus.', 'la garde, l’astreinte.')),
        fill('q9', aide('Ergänzen Sie: Belastung, Erholung, Warnsignal.', 'Complétez avec : Belastung, Erholung, Warnsignal.'),
          'Dauerhafter Stress ist eine große [[1]] für den Körper. Wer ständig schlecht schläft, sollte das als [[2]] ernst nehmen und sich bewusst Zeit für [[3]] nehmen.',
          [['Belastung'], ['Warnsignal'], ['Erholung']],
          aide('Die Belastung: das, was den Körper oder die Psyche schwer belastet. Das Warnsignal: ein Zeichen, dass etwas nicht stimmt. '
            + 'Die Erholung: die Zeit, in der man wieder Kraft sammelt.', 'la charge, le signal d’alerte, la récupération.')),
        choice('q10', aide('„Er dürfte überarbeitet sein.“ Was drückt „dürfte“ hier aus?', 'Qu’exprime « dürfte » ici ?'), [
          ['eine Vermutung', true], ['eine Erlaubnis'], ['ein Verbot'], ['einen Wunsch']],
        aide('„Dürfte“ (Konjunktiv II von dürfen) drückt hier eine Vermutung aus: Er ist wahrscheinlich überarbeitet. Eine Erlaubnis '
          + 'wäre „Er darf früher gehen“.', 'une supposition : il est probablement surmené.')),
      ],
    }),

    // 05 · Wohnen
    serie({
      id: 'b2-x-voc-05', title: 'Wohnen: Mieten, Viertel und Wohnungsnot', tags: ['thema:wohnen', 'gram:genitivpraepositionen', 'gram:nomen-verb-verbindungen'],
      difficulty: 2, minutes: 12,
      description: merken('Lernen Sie Wörter rund um Wohnungsmarkt und Stadtentwicklung.', 'Apprenez le vocabulaire du marché du logement et de la ville.',
        ['die Kaltmiete, der Mietspiegel, der Leerstand, die Wohnungsnot', 'le loyer hors charges, la grille des loyers, la vacance, la crise du logement'],
        ['aufgrund, infolge, angesichts, innerhalb, außerhalb + Genitiv', 'prépositions suivies du génitif'],
        ['in Kraft treten, in Anspruch nehmen, Kritik üben an', 'entrer en vigueur, recourir à, critiquer']),
      questions: [
        match('q1', ERKLAERUNG, [['die Kaltmiete', 'Miete ohne Heizung und Nebenkosten'], ['der Mietspiegel', 'Übersicht über die üblichen Mieten einer Stadt'],
          ['der Leerstand', 'Wohnungen, in denen niemand wohnt'], ['die Kaution', 'Geld als Sicherheit für den Vermieter'],
          ['der Altbau', 'ein Haus, das vor langer Zeit gebaut wurde']],
        aide('Kaltmiete plus Nebenkosten ergibt die Warmmiete. Der Mietspiegel zeigt, welche Miete ortsüblich ist. Leerstand gibt es eher '
          + 'auf dem Land. Die Kaution bekommt man beim Auszug zurück. Altbauten haben oft hohe Decken.',
          'loyer hors charges, grille des loyers, logements vacants, dépôt de garantie, immeuble ancien.')),
        choice('q2', aide('Was bedeutet „Gentrifizierung“?', 'Que signifie « Gentrifizierung » ?'), [
          ['Eine Stadt baut neue Sozialwohnungen am Stadtrand.'], ['Ein Viertel wird teurer, und ärmere Bewohner müssen wegziehen.', true],
          ['Junge Leute ziehen aufs Land, weil es dort ruhiger ist.'], ['Alte Häuser werden abgerissen und nicht ersetzt.']],
        aide('Bei der Gentrifizierung wird ein Viertel saniert und „angesagt“; die Mieten steigen, und Menschen mit wenig Geld müssen '
          + 'wegziehen. Man sagt auch: Sie werden verdrängt.', 'la gentrification.')),
        fill('q3', aide('Ergänzen Sie: aufgrund, außerhalb, innerhalb.', 'Complétez avec : aufgrund, außerhalb, innerhalb.'),
          '[[1]] der hohen Mieten wohnen viele Familien inzwischen [[2]] der Stadt. [[3]] eines Jahres sind die Preise dort um zehn Prozent gestiegen.',
          [['Aufgrund', 'Wegen', 'Infolge', 'Angesichts'], ['außerhalb'], ['Innerhalb']],
          aide('Alle drei Präpositionen stehen mit dem Genitiv. Aufgrund nennt den Grund (wie „wegen“), außerhalb einen Ort draußen, '
            + 'innerhalb einen Zeitraum oder einen Ort drinnen.', 'en raison de, en dehors de, en l’espace de.')),
        choice('q4', aide('Welches Adjektiv passt? „Die Stadt muss mehr … Wohnungen bauen, damit sich auch Familien mit wenig Einkommen eine Wohnung leisten können.“',
          'Quel adjectif convient ?'), [
          ['bezahlbare', true], ['angesagte'], ['möblierte'], ['leerstehende']],
        aide('„Bezahlbar“ heißt: Man kann es bezahlen, es ist nicht zu teuer. „Sich etwas leisten können“ drückt dasselbe aus Sicht der '
          + 'Mieter aus. „Angesagt“ bedeutet modern und beliebt.', 'abordable.')),
        choice('q5', aide('Was bedeutet „Das Viertel hat eine gute Anbindung“?', 'Que signifie cette phrase ?'), [
          ['Die Nachbarn kennen sich gut und helfen sich.'], ['Es gibt viele Geschäfte und Restaurants.'],
          ['Man kommt mit Bus und Bahn schnell in die Stadt.', true], ['Die Häuser sind gut gegen Kälte gedämmt.']],
        aide('Die Anbindung (an den Verkehr) beschreibt, wie gut ein Ort mit öffentlichen Verkehrsmitteln oder über Straßen erreichbar '
          + 'ist. Pendler achten besonders darauf.', 'la desserte.')),
        match('q6', aide('Was passt zusammen? Ordnen Sie zu.', 'Qu’est-ce qui va ensemble ? Associez.'), [
          ['Die neue Mietpreisbremse tritt', 'im Januar in Kraft.'], ['Viele Mieter nehmen', 'die Beratung des Mietervereins in Anspruch.'],
          ['Die Initiative übt', 'scharfe Kritik an den Plänen.'], ['Der Stadtrat trifft', 'nächste Woche eine Entscheidung.']],
        aide('Nomen-Verb-Verbindungen: in Kraft treten (gültig werden), etwas in Anspruch nehmen (nutzen), Kritik üben an (kritisieren), '
          + 'eine Entscheidung treffen (entscheiden). Die Mietpreisbremse begrenzt die Miete bei neuen Verträgen.',
          'entrer en vigueur, recourir à, critiquer, décider ; l’encadrement des loyers.')),
        choice('q7', aide('„Viele Alteingesessene werden aus dem Viertel verdrängt.“ Was passiert mit ihnen?', 'Que leur arrive-t-il ?'), [
          ['Sie ziehen freiwillig in ein schöneres Viertel.'], ['Sie kaufen ihre Wohnungen von der Stadt.'],
          ['Sie gründen eine Bürgerinitiative.'], ['Sie müssen gegen ihren Willen wegziehen.', true]],
        aide('„Verdrängen“ heißt: jemanden von seinem Platz wegdrücken. Alteingesessene, also Menschen, die schon lange im Viertel '
          + 'wohnen, müssen gehen, oft wegen steigender Mieten.', 'évincer ; les habitants de longue date.')),
        choice('q8', aide('Welche Präposition passt? „… der Bauarbeiten ist die Straße bis Juni gesperrt.“', 'Quelle préposition convient ?'), [
          ['Infolge', true], ['Anstelle'], ['Außerhalb'], ['Innerhalb']],
        aide('„Infolge“ mit Genitiv nennt eine Ursache und ihre Folge, ähnlich wie „aufgrund“ oder „wegen“. Es ist typisch für die '
          + 'Schriftsprache, etwa in Bekanntmachungen.', 'à la suite de.')),
        fill('q9', aide('Ergänzen Sie: Eigentumswohnung, Wohnungsnot, Zuzug.', 'Complétez avec : Eigentumswohnung, Wohnungsnot, Zuzug.'),
          'Durch den starken [[1]] junger Familien wächst die Stadt schnell. Es gibt zu wenige Wohnungen, man spricht schon von [[2]]. Wer genug Geld hat, kauft eine [[3]], statt zu mieten.',
          [['Zuzug'], ['Wohnungsnot'], ['Eigentumswohnung']],
          aide('Der Zuzug (von zuziehen): Menschen ziehen in eine Stadt. Die Wohnungsnot: Es gibt viel zu wenige Wohnungen. Die '
            + 'Eigentumswohnung gehört dem Bewohner selbst.', 'l’arrivée de nouveaux habitants, la crise du logement, l’appartement en propriété.')),
        choice('q10', aide('Was bedeutet „ein Haus sanieren“?', 'Que signifie « ein Haus sanieren » ?'), [
          ['es zuerst verkaufen und danach abreißen'], ['es an Studenten vermieten'], ['es renovieren und modernisieren', true],
          ['es neu bauen lassen']],
        aide('„Sanieren“ heißt, ein altes Gebäude grundlegend instand setzen: neue Fenster, Heizung, Dämmung. Danach steigen oft die '
          + 'Mieten, was die Gentrifizierung verstärkt.', 'rénover, réhabiliter.')),
      ],
    }),

    // 06 · Medien
    serie({
      id: 'b2-x-voc-06', title: 'Medien: Falschmeldungen, Quellen und Daten', tags: ['thema:medien', 'gram:konjunktiv1-redewiedergabe'], difficulty: 2,
      minutes: 12,
      description: merken('Lernen Sie Wörter rund um Nachrichten, soziale Medien und Datenschutz.', 'Apprenez le vocabulaire de l’information, des réseaux et des données.',
        ['behaupten, bestreiten, einräumen, richtigstellen', 'affirmer, contester, admettre, rectifier'],
        ['laut der Studie = der Studie zufolge; angeblich', 'selon l’étude ; soi-disant'],
        ['eine Einwilligung widerrufen, Auskunft verlangen, Daten löschen', 'retirer son consentement, demander des informations, effacer']),
      questions: [
        match('q1', ERKLAERUNG, [['irreführend', 'so, dass man etwas Falsches glaubt'], ['reißerisch', 'übertrieben, um Aufmerksamkeit zu bekommen'],
          ['glaubwürdig', 'so, dass man der Quelle vertrauen kann'], ['der Faktencheck', 'die Überprüfung von Behauptungen'],
          ['die Einwilligung', 'die Zustimmung, etwa zur Nutzung von Daten']],
        aide('Eine irreführende Schlagzeile führt in die Irre, eine reißerische will vor allem Klicks. Glaubwürdige Quellen nennen '
          + 'Belege. Ein Faktencheck prüft Behauptungen. Ohne Einwilligung dürfen persönliche Daten meist nicht genutzt werden.',
          'trompeur, racoleur, crédible, vérification des faits, consentement.')),
        choice('q2', aide('Welches Verb passt? „Der Minister hat den Fehler inzwischen …: Die Zahlen waren falsch.“', 'Quel verbe convient ?'), [
          ['bestritten'], ['eingeräumt', true], ['verbreitet'], ['widerrufen']],
        aide('„Etwas einräumen“ heißt: zugeben, dass etwas stimmt, oft nach anfänglichem Zögern. Das Gegenteil ist „bestreiten“ (sagen, '
          + 'dass etwas nicht stimmt).', 'admettre, reconnaître.')),
        choice('q3', aide('„Der Studie zufolge nutzen Jugendliche täglich drei Stunden soziale Medien.“ Welches Wort hat dieselbe Bedeutung wie „zufolge“?',
          'Quel mot a le même sens que « zufolge » ?'), [
          ['trotz'], ['statt'], ['laut', true], ['wegen']],
        aide('„Zufolge“ steht meist nach dem Nomen und verlangt den Dativ: der Studie zufolge = laut der Studie. Beide Wörter nennen die '
          + 'Quelle einer Information.', 'selon, d’après.')),
        fill('q4', aide('Ergänzen Sie: Auskunft, löschen, widerrufen.', 'Complétez avec : Auskunft, löschen, widerrufen.'),
          'Sie können Ihre Einwilligung jederzeit [[1]]. Außerdem haben Sie das Recht, [[2]] über Ihre gespeicherten Daten zu verlangen und die Daten [[3]] zu lassen.',
          [['widerrufen'], ['Auskunft'], ['löschen']],
          aide('Typische Formulierungen im Datenschutz: eine Einwilligung widerrufen (zurücknehmen), Auskunft verlangen (Informationen '
            + 'fordern), Daten löschen lassen (entfernen lassen).', 'retirer son consentement, demander des informations, faire effacer.')),
        choice('q5', aide('Welcher Satz gibt eine fremde Aussage neutral wieder?', 'Quelle phrase rapporte un propos de façon neutre ?'), [
          ['Der Sprecher sagte, die Meldung sei falsch.', true], ['Der Sprecher sagte, die Meldung ist bestimmt falsch.'],
          ['Der Sprecher behauptete, die Meldung wäre ja falsch.'], ['Der Sprecher sagt, die Meldung war doch falsch.']],
        aide('In der Presse gibt man fremde Aussagen mit dem Konjunktiv I wieder: „die Meldung sei falsch“. So zeigt der Journalist, dass '
          + 'er nur berichtet. „Behauptete“, „bestimmt“ und „doch“ bewerten die Aussage.', 'le Konjunktiv I marque le discours rapporté.')),
        match('q6', aide('Was bedeuten die Verben? Ordnen Sie zu.', 'Que signifient les verbes ? Associez.'), [
          ['behaupten', 'etwas als wahr hinstellen, ohne Beweis'], ['bestreiten', 'sagen, dass etwas nicht stimmt'],
          ['recherchieren', 'Informationen sammeln und prüfen'], ['richtigstellen', 'einen Fehler öffentlich korrigieren'],
          ['kennzeichnen', 'mit einem Hinweis markieren']],
        aide('Journalisten recherchieren, bevor sie berichten. Wer etwas behauptet, muss es belegen; wer es bestreitet, widerspricht. '
          + 'Eine Falschmeldung wird richtiggestellt, Werbung muss gekennzeichnet werden.',
          'affirmer, contester, enquêter, rectifier, signaler.')),
        choice('q7', aide('Was ist ein Algorithmus in sozialen Medien?', 'Qu’est-ce qu’un algorithme sur les réseaux sociaux ?'), [
          ['eine Person, die Falschmeldungen löscht'], ['eine Regel für den Datenschutz in Europa'], ['ein Werbespot vor einem Video'],
          ['ein Programm, das die Beiträge auswählt', true]],
        aide('Ein Algorithmus ist eine Rechenvorschrift. In sozialen Medien bestimmt er, welche Beiträge oben erscheinen, oft nach dem, '
          + 'was man vorher angeklickt hat. Reißerische Inhalte verbreiten sich dadurch schneller.', 'un algorithme de recommandation.')),
        choice('q8', aide('Welches Wort passt? „Der Beitrag war als Werbung nicht …, deshalb musste die Influencerin eine Strafe zahlen.“', 'Quel mot convient ?'), [
          ['gekennzeichnet', true], ['recherchiert'], ['beleidigt'], ['gelöscht']],
        aide('„Kennzeichnen“ heißt: deutlich markieren, zum Beispiel mit dem Hinweis „Anzeige“ oder „Werbung“. Wer Werbung nicht '
          + 'kennzeichnet, führt das Publikum in die Irre.', 'signaler comme publicité.')),
        fill('q9', aide('Ergänzen Sie: Anonymität, Meinungsfreiheit, Zensur.', 'Complétez avec : Anonymität, Meinungsfreiheit, Zensur.'),
          'Manche fordern eine Klarnamenpflicht im Netz. Kritiker sagen, die [[1]] schütze Menschen, die sonst Angst hätten. Wenn Plattformen zu viele Beiträge löschen, sprechen andere von [[2]]. Beide Seiten berufen sich auf die [[3]].',
          [['Anonymität'], ['Zensur'], ['Meinungsfreiheit']],
          aide('Die Anonymität: Man schreibt ohne seinen echten Namen (Klarname). Die Zensur: Inhalte werden unterdrückt. Die '
            + 'Meinungsfreiheit: das Recht, seine Meinung frei zu sagen.', 'l’anonymat, la censure, la liberté d’expression.')),
        choice('q10', aide('„Angeblich hat der Bürgermeister den Bericht nie gelesen.“ Was zeigt „angeblich“?', 'Que montre « angeblich » ?'), [
          ['Die Information ist offiziell bestätigt.'], ['Die Information ist nicht überprüft.', true],
          ['Der Bürgermeister hat es selbst gesagt.'], ['Die Zeitung ist gegen den Bürgermeister.']],
        aide('„Angeblich“ zeigt, dass jemand etwas behauptet, der Sprecher aber nicht garantiert, dass es stimmt. Ähnlich wirkt „soll“ im '
          + 'subjektiven Sinn: Er soll den Bericht nie gelesen haben.', 'soi-disant, à ce qu’on dit.')),
      ],
    }),

    // 07 · Umwelt
    serie({
      id: 'b2-x-voc-07', title: 'Umwelt: Klima, Energie und Sanierung', tags: ['thema:umwelt', 'gram:futur2-vermutung'], difficulty: 2, minutes: 12,
      description: merken('Lernen Sie Wörter rund um Klimaschutz und Energiewende.', 'Apprenez le vocabulaire de la protection du climat et de la transition énergétique.',
        ['die Energiewende, erneuerbare Energien, die Wärmepumpe, der Ausstoß', 'la transition énergétique, les renouvelables, la pompe à chaleur, les émissions'],
        ['dämmen ≠ dämpfen; fördern ≠ fordern', 'isoler ≠ atténuer ; soutenir ≠ exiger'],
        ['sich auszahlen, in Kauf nehmen, auf lange Sicht', 'être rentable, accepter un inconvénient, à long terme']),
      questions: [
        match('q1', ERKLAERUNG, [['die Energiewende', 'Umstieg von Kohle und Öl auf erneuerbare Energien'], ['die Wärmepumpe', 'Heizung, die Wärme aus Luft oder Erde nutzt'],
          ['der Ausstoß', 'die Menge an Gasen, die in die Luft gelangt'], ['die Genossenschaft', 'Zusammenschluss von Mitgliedern mit gemeinsamen Zielen'],
          ['das Gutachten', 'Bewertung durch einen Experten']],
        aide('Zur Energiewende gehören Windräder, Solaranlagen und Wärmepumpen. Der CO2-Ausstoß soll sinken. Eine Energiegenossenschaft '
          + 'gehört ihren Mitgliedern. Vor einer Sanierung erstellt ein Experte oft ein Gutachten.',
          'transition énergétique, pompe à chaleur, émissions, coopérative, expertise.')),
        choice('q2', aide('Welches Verb passt? „Wir haben das Dach … und sparen jetzt viel Heizenergie.“', 'Quel verbe convient ?'), [
          ['gefördert'], ['geschätzt'], ['gedämmt', true], ['gedämpft']],
        aide('„Dämmen“ heißt, ein Haus gegen Wärmeverlust schützen (die Dämmung). „Dämpfen“ bedeutet dagegen leiser oder schwächer '
          + 'machen, etwa Geräusche, oder Gemüse im Dampf garen.', 'isoler thermiquement ; dämpfen = atténuer.')),
        choice('q3', aide('„Die Investition zahlt sich auf lange Sicht aus.“ Was bedeutet das?', 'Que signifie cette phrase ?'), [
          ['Sie lohnt sich nach einigen Jahren.', true], ['Sie muss sofort bezahlt werden.'], ['Sie kostet am Ende mehr als geplant.'],
          ['Sie wird vom Staat ganz bezahlt.']],
        aide('„Sich auszahlen“ heißt: sich lohnen, einen Gewinn bringen. „Auf lange Sicht“ bedeutet: nicht sofort, sondern nach längerer '
          + 'Zeit.', 'être rentable à long terme.')),
        fill('q4', PRAEPS,
          'Viele Menschen verzichten [[1]] Flugreisen. Die Maßnahmen wirken sich positiv [[2]] das Klima aus. Die Bürgerinitiative setzt sich [[3]] mehr Windräder ein.',
          [['auf'], ['auf'], ['für']],
          aide('verzichten auf + Akkusativ (etwas nicht nehmen oder tun), sich auswirken auf + Akkusativ (Folgen haben für), sich '
            + 'einsetzen für + Akkusativ (kämpfen für).', 'renoncer à, avoir des effets sur, s’engager pour.')),
        choice('q5', aide('„Für günstigen Ökostrom nehmen wir ein Windrad in der Nähe in Kauf.“ Was bedeutet „in Kauf nehmen“?',
          'Que signifie « in Kauf nehmen » ?'), [
          ['etwas besonders günstig kaufen'], ['einen Nachteil akzeptieren', true], ['etwas selbst bezahlen'], ['etwas strikt ablehnen']],
        aide('„In Kauf nehmen“ heißt, einen Nachteil bewusst akzeptieren, weil man etwas anderes will. Mit Einkaufen hat die Wendung '
          + 'nichts zu tun.', 'accepter un inconvénient.')),
        match('q6', aide('Was bedeuten die Adjektive? Ordnen Sie zu.', 'Que signifient les adjectifs ? Associez.'), [
          ['klimaneutral', 'ohne zusätzliche Treibhausgase in der Bilanz'], ['erneuerbar', 'immer wieder neu verfügbar, wie Sonne oder Wind'],
          ['sanierungsbedürftig', 'in schlechtem Zustand, muss renoviert werden'], ['energieeffizient', 'braucht für die gleiche Leistung wenig Energie']],
        aide('Komposita erklären sich oft selbst: klima + neutral, Sanierung + bedürftig (etwas brauchen), Energie + effizient. '
          + 'Treibhausgase wie CO2 erwärmen das Klima.', 'neutre en carbone, renouvelable, à rénover, économe en énergie.')),
        choice('q7', aide('Welches Verb passt? „Der Staat … den Einbau von Wärmepumpen mit Zuschüssen.“', 'Quel verbe convient ?'), [
          ['fordert'], ['verzichtet'], ['dämmt'], ['fördert', true]],
        aide('„Fördern“ (mit ö) heißt unterstützen, oft mit Geld (die Förderung). „Fordern“ (mit o) bedeutet verlangen. Die beiden '
          + 'Verben werden oft verwechselt.', 'soutenir financièrement ≠ exiger.')),
        choice('q8', aide('„Wir müssen ohnehin ein neues Dach bauen.“ Was bedeutet „ohnehin“?', 'Que signifie « ohnehin » ?'), [
          ['trotzdem'], ['sowieso', true], ['vielleicht'], ['ohne Hilfe']],
        aide('„Ohnehin“ bedeutet „sowieso“: Das ist auf jeden Fall nötig, unabhängig von anderen Gründen. Darum kann man die Dämmung '
          + 'gleich mitmachen.', 'de toute façon.')),
        fill('q9', aide('Ergänzen Sie: einsparen, erneuerbare, Verbrauch.', 'Complétez avec : einsparen, erneuerbare, Verbrauch.'),
          'Seit wir die Wärmepumpe haben, ist unser [[1]] an Gas auf null gesunken. Wir konnten etwa 800 Euro pro Jahr [[2]] und nutzen fast nur noch [[3]] Energien.',
          [['Verbrauch'], ['einsparen'], ['erneuerbare']],
          aide('Der Verbrauch (von verbrauchen) an Gas. Einsparen: weniger ausgeben oder verbrauchen. Erneuerbare Energien (Plural, '
            + 'ohne Artikel: Endung -e) stammen aus Sonne, Wind oder Wasser.', 'la consommation, économiser, les énergies renouvelables.')),
        choice('q10', aide('„Die Nachbarn werden die Solaranlage wohl schon bestellt haben.“ Was drückt der Satz aus?', 'Qu’exprime cette phrase ?'), [
          ['eine Vermutung über etwas Vergangenes', true], ['einen festen Plan für die nahe Zukunft'], ['eine höfliche Bitte an die Nachbarn'],
          ['eine sichere Tatsache']],
        aide('Futur II mit „wohl“ drückt eine Vermutung über die Vergangenheit aus: Ich nehme an, dass die Nachbarn die Anlage schon '
          + 'bestellt haben. Eine sichere Tatsache stünde im Perfekt ohne „wohl“.', 'une supposition sur le passé.')),
      ],
    }),

    // 08 · Wirtschaft
    serie({
      id: 'b2-x-voc-08', title: 'Wirtschaft: Werbung, Verträge und Verbraucherrechte', tags: ['thema:wirtschaft', 'gram:als-ob'], difficulty: 2,
      minutes: 12,
      description: merken('Lernen Sie Wörter rund um Konsum, Werbung und Verträge.', 'Apprenez le vocabulaire de la consommation, de la publicité et des contrats.',
        ['das Widerrufsrecht, die Kündigungsfrist, die Mindestlaufzeit', 'le droit de rétractation, le préavis, la durée minimale'],
        ['werben mit, den Eindruck erwecken, hereinfallen auf', 'faire valoir, donner l’impression, se faire avoir'],
        ['Es sieht aus, als ob es natürlich wäre.', 'On dirait que c’est naturel (mais ce ne l’est pas).']),
      questions: [
        match('q1', ERKLAERUNG, [['das Widerrufsrecht', 'das Recht, einen Kauf innerhalb einer Frist rückgängig zu machen'],
          ['die Mindestlaufzeit', 'die kürzeste Dauer eines Vertrags'], ['die Kündigungsfrist', 'die Zeit zwischen Kündigung und Vertragsende'],
          ['die Selbstbeteiligung', 'der Teil des Schadens, den man selbst bezahlt'], ['das Siegel', 'ein Zeichen, das eine bestimmte Qualität garantieren soll']],
        aide('Beim Onlinekauf gilt meist ein Widerrufsrecht von 14 Tagen. Ein Handyvertrag hat oft eine Mindestlaufzeit und eine '
          + 'Kündigungsfrist. Bei einer Versicherung zahlt man eine Selbstbeteiligung. Siegel sollen Qualität zeigen.',
          'droit de rétractation, durée minimale, préavis, franchise, label.')),
        choice('q2', aide('Was bedeutet „Der Schein trügt“?', 'Que signifie « Der Schein trügt » ?'), [
          ['Etwas sieht besser aus, als es wirklich ist.', true], ['Ein gefälschter Geldschein ist im Umlauf.'],
          ['Die Rechnung des Händlers ist nicht korrekt.'], ['Die Lampe im Schaufenster ist zu hell.']],
        aide('„Der Schein“ ist hier der äußere Eindruck, „trügen“ heißt täuschen. Die Redewendung warnt: Was gut aussieht, muss nicht gut '
          + 'sein, zum Beispiel ein Produkt mit grüner Verpackung.', 'les apparences sont trompeuses.')),
        fill('q3', aide('Ergänzen Sie: erwecken, hereinfallen, werben.', 'Complétez avec : erwecken, hereinfallen, werben.'),
          'Viele Firmen [[1]] mit Begriffen wie „natürlich“. Sie wollen den Eindruck [[2]], das Produkt sei besonders umweltfreundlich. Wer nicht genau hinsieht, kann leicht darauf [[3]].',
          [['werben'], ['erwecken'], ['hereinfallen']],
          aide('werben mit + Dativ (mit etwas Reklame machen), den Eindruck erwecken (entstehen lassen), auf etwas hereinfallen (sich '
            + 'täuschen lassen). Nach „wollen“ und „kann“ steht der Infinitiv am Ende.', 'faire valoir, donner l’impression, se faire avoir.')),
        choice('q4', aide('Welches Wort passt? „Der Händler hat uns aus … einen Gutschein gegeben, obwohl die Garantie abgelaufen war.“', 'Quel mot convient ?'), [
          ['Gewährleistung'], ['Selbstbeteiligung'], ['Kulanz', true], ['Frist']],
        aide('„Aus Kulanz“ heißt: freiwillig, aus Entgegenkommen, ohne gesetzliche Pflicht. Die Gewährleistung ist dagegen ein Recht des '
          + 'Käufers, das zwei Jahre gilt.', 'par geste commercial.')),
        choice('q5', aide('„Die Verpackung sieht aus, als ob das Produkt aus reiner Natur wäre.“ Was meint der Satz?', 'Que veut dire la phrase ?'), [
          ['Das Produkt ist garantiert natürlich.'], ['Der Eindruck ist wahrscheinlich falsch.', true], ['Die Verpackung ist aus Papier.'],
          ['Das Produkt kommt direkt vom Bauernhof.']],
        aide('„Als ob“ mit Konjunktiv II beschreibt einen irrealen Vergleich: Es scheint so, ist aber wahrscheinlich nicht so. Der Satz '
          + 'kritisiert also eine irreführende Verpackung.', 'comme si : comparaison irréelle.')),
        match('q6', VERB, [['einen Vertrag', 'kündigen'], ['eine Frist', 'einhalten'], ['einen Streit', 'beilegen'], ['dem Kunden', 'entgegenkommen'],
          ['einen Antrag', 'stellen']],
        aide('einen Vertrag kündigen (beenden), eine Frist einhalten (respektieren), einen Streit beilegen (beenden), jemandem '
          + 'entgegenkommen (Kompromissbereitschaft zeigen), einen Antrag stellen.', 'résilier, respecter un délai, régler un litige, faire un geste, déposer une demande.')),
        choice('q7', aide('Welches Adjektiv passt? „Seit dem Skandal sind viele Verbraucher … gegenüber Siegeln.“', 'Quel adjectif convient ?'), [
          ['abhängig'], ['verantwortlich'], ['zufrieden'], ['misstrauisch', true]],
        aide('„Misstrauisch gegenüber“ mit Dativ: kein Vertrauen haben. „Gegenüber“ kann vor oder nach dem Nomen stehen: gegenüber '
          + 'Siegeln oder Siegeln gegenüber.', 'méfiant envers.')),
        choice('q8', aide('Was ist die „Lebensdauer“ eines Geräts?', 'Qu’est-ce que la « Lebensdauer » d’un appareil ?'), [
          ['die Zeit, in der es funktioniert', true], ['die Zeit, bis es geliefert wird'], ['die Zeit, in der man es umtauschen darf'],
          ['die Zeit, die man zum Aufbau braucht']],
        aide('Die Lebensdauer ist die Zeit, in der ein Produkt benutzt werden kann, bevor es kaputtgeht. Eine kurze Lebensdauer ist '
          + 'schlecht für die Umwelt und für die Verbraucher.', 'la durée de vie.')),
        fill('q9', aide('Ergänzen Sie: Hersteller, Kaufentscheidung, Verbraucher.', 'Complétez avec : Hersteller, Kaufentscheidung, Verbraucher.'),
          'Laut einer Umfrage spielt der Preis für viele [[1]] die wichtigste Rolle bei der [[2]]. Deshalb versuchen [[3]], ihre Produkte möglichst günstig anzubieten.',
          [['Verbraucher'], ['Kaufentscheidung'], ['Hersteller']],
          aide('Der Verbraucher (die Verbraucherin) kauft und nutzt Produkte. Die Kaufentscheidung: die Wahl, etwas zu kaufen. Der '
            + 'Hersteller produziert die Ware.', 'le consommateur, la décision d’achat, le fabricant.')),
        choice('q10', aide('Welcher Satz passt in eine formelle Reklamation?', 'Quelle phrase convient dans une réclamation formelle ?'), [
          ['Sonst schalte ich sofort meinen Anwalt ein, verstanden?'], ['Wenn nicht, dann ist das echt nicht mehr lustig.'],
          ['Andernfalls sehe ich mich gezwungen, einen Anwalt einzuschalten.', true], ['Ansonsten melde ich mich halt wieder bei Ihnen.']],
        aide('„Andernfalls sehe ich mich gezwungen, … zu …“ ist eine höfliche, aber klare Ankündigung von Konsequenzen in formellen '
          + 'Briefen. Die anderen Sätze sind umgangssprachlich oder drohen unhöflich.', 'Faute de quoi, je me verrai contraint de…')),
      ],
    }),

    // 09 · Wissenschaft
    serie({
      id: 'b2-x-voc-09', title: 'Wissenschaft: Studien, Daten und Ergebnisse', tags: ['thema:wissenschaft', 'gram:zustandspassiv'], difficulty: 2,
      minutes: 12,
      description: merken('Lernen Sie Wörter rund um Forschung und Studien.', 'Apprenez le vocabulaire de la recherche et des études scientifiques.',
        ['Daten erheben, auswerten; einen Effekt nachweisen', 'collecter, analyser des données ; démontrer un effet'],
        ['der Zusammenhang ist noch keine Ursache', 'une corrélation n’est pas une cause'],
        ['Die Daten sind anonymisiert. (Zustandspassiv)', 'Les données sont anonymisées. (état)']),
      questions: [
        match('q1', ERKLAERUNG, [['die Stichprobe', 'eine ausgewählte Gruppe, die untersucht wird'], ['die Kontrollgruppe', 'Gruppe ohne Behandlung, zum Vergleich'],
          ['der Laie', 'jemand ohne Fachwissen'], ['die Fachzeitschrift', 'Zeitschrift für Fachleute eines Gebiets'],
          ['die Erkenntnis', 'neues Wissen, das man gewonnen hat']],
        aide('Eine Studie untersucht eine Stichprobe und vergleicht sie mit einer Kontrollgruppe. Die Ergebnisse erscheinen in einer '
          + 'Fachzeitschrift. Laien verstehen Fachbegriffe oft nicht. Eine Erkenntnis ist ein neues Wissen.',
          'échantillon, groupe témoin, profane, revue spécialisée, connaissance.')),
        choice('q2', aide('Welches Verb passt? „Die Forschenden haben Daten von 2000 Personen …“', 'Quel verbe convient ?'), [
          ['erhöht'], ['erhoben', true], ['erzogen'], ['ernannt']],
        aide('„Daten erheben“ heißt, Daten systematisch sammeln, etwa durch Fragebögen oder Messungen (die Erhebung). „Erhöhen“ bedeutet '
          + 'größer machen.', 'collecter des données.')),
        fill('q3', aide('Ergänzen Sie das Partizip II von: auswerten, begutachten, nachweisen.', 'Complétez avec le participe passé de ces verbes.'),
          'Zuerst müssen die Daten [[1]] werden. Dann wird der Artikel von anderen Fachleuten [[2]]. Erst wenn ein Effekt mehrmals [[3]] wurde, gilt er als sicher.',
          [['ausgewertet'], ['begutachtet'], ['nachgewiesen']],
          aide('Passiv mit Partizip II: ausgewertet (analysiert), begutachtet (von Fachleuten geprüft, im sogenannten Peer-Review), '
            + 'nachgewiesen (bewiesen). Bei trennbaren Verben steht -ge- in der Mitte.', 'analyser, évaluer par des pairs, démontrer.')),
        choice('q4', aide('„Ein Zusammenhang ist noch keine Ursache.“ Was bedeutet das?', 'Que signifie cette phrase ?'), [
          ['Eine Studie braucht mindestens zwei Gruppen, um gültig zu sein.'], ['Wer keine Ursache findet, hat schlecht geforscht und muss neu anfangen.'],
          ['Jede Ursache hat immer mehrere Folgen, die man messen kann.'], ['Zwei Dinge können zusammen auftreten, ohne dass eins das andere bewirkt.', true]],
        aide('Ein Zusammenhang (eine Korrelation) bedeutet nur, dass zwei Dinge gemeinsam vorkommen. Ob das eine das andere verursacht, '
          + 'muss man erst nachweisen, etwa mit einer Kontrollgruppe.', 'une corrélation n’est pas une causalité.')),
        choice('q5', aide('Welches Wort passt? „Die Studie kommt zu dem …, dass Bewegung das Gedächtnis verbessert.“', 'Quel mot convient ?'), [
          ['Schluss', true], ['Ende'], ['Ziel'], ['Abschluss']],
        aide('„Zu dem Schluss kommen, dass …“ heißt: etwas als Ergebnis feststellen. Man sagt auch „zu dem Ergebnis kommen“. „Schluss“ '
          + 'bedeutet hier Folgerung, nicht Ende; „Abschluss“ ist das Ende einer Ausbildung oder eines Projekts.', 'conclure que.')),
        match('q6', aide('Welches Nomen gehört zu welchem Verb? Ordnen Sie zu.', 'Quel nom correspond à quel verbe ? Associez.'), [
          ['untersuchen', 'die Untersuchung'], ['erkennen', 'die Erkenntnis'], ['erfinden', 'die Erfindung'], ['forschen', 'die Forschung'],
          ['ergeben', 'das Ergebnis']],
        aide('Nomen auf -ung sind feminin: die Untersuchung, die Erfindung, die Forschung. Nomen auf -nis sind neutral oder feminin: '
          + 'das Ergebnis, aber die Erkenntnis.', 'examen, connaissance, invention, recherche, résultat.')),
        choice('q7', aide('„Die Daten sind anonymisiert.“ Was bedeutet das?', 'Que signifie cette phrase ?'), [
          ['Die Daten wurden von den Forschenden noch nicht ausgewertet.'], ['Die Daten sind inzwischen gelöscht worden.'],
          ['Man kann nicht erkennen, zu welcher Person sie gehören.', true], ['Niemand darf die Daten lesen.']],
        aide('Das Zustandspassiv (sein + Partizip II) beschreibt das Ergebnis einer Handlung: Die Daten wurden anonymisiert, jetzt sind '
          + 'sie anonymisiert. Namen und andere persönliche Merkmale sind entfernt.', 'anonymisé : état qui résulte d’une action.')),
        choice('q8', aide('Was ist „Bürgerwissenschaft“?', 'Qu’est-ce que la « Bürgerwissenschaft » ?'), [
          ['Laien sammeln Daten für die Forschung, etwa über Vögel.', true], ['Bürger stimmen darüber ab, welche Forschung der Staat bezahlt.'],
          ['Wissenschaftler erklären ihre Ergebnisse in einfacher Sprache.'], ['Studenten forschen an der Universität für ihre Abschlussarbeit.']],
        aide('Bei der Bürgerwissenschaft beteiligen sich Laien an echten Forschungsprojekten, indem sie zum Beispiel Beobachtungen '
          + 'melden oder Daten sammeln.', 'les sciences participatives.')),
        fill('q9', aide('Ergänzen Sie: Ergebnisse, Studie, veröffentlicht.', 'Complétez avec : Ergebnisse, Studie, veröffentlicht.'),
          'Die [[1]] wurde letzte Woche in einer Fachzeitschrift [[2]]. Die [[3]] überraschen: Kinder, die viel draußen spielen, sehen besser.',
          [['Studie'], ['veröffentlicht'], ['Ergebnisse']],
          aide('Eine Studie wird veröffentlicht (öffentlich gemacht, publiziert). Die Ergebnisse (Plural) zeigen, was die Forschenden '
            + 'herausgefunden haben.', 'l’étude, publiée, les résultats.')),
        choice('q10', aide('Welches Verb passt? „Die neue Methode hat sich in der Praxis noch nicht …“', 'Quel verbe convient ?'), [
          ['herausgestellt'], ['durchgesetzt', true], ['erfolgt'], ['überprüft']],
        aide('„Sich durchsetzen“ heißt: allgemein akzeptiert und verwendet werden. Neue Erfindungen brauchen oft Jahre, bis sie sich '
          + 'durchsetzen. „Sich herausstellen“ bedeutet sich zeigen: Es hat sich herausgestellt, dass …', 's’imposer.')),
      ],
    }),

    // 10 · Gesellschaft
    serie({
      id: 'b2-x-voc-10', title: 'Gesellschaft: Beteiligung und Demokratie', tags: ['thema:gesellschaft', 'gram:relativsaetze-wer-was'], difficulty: 2,
      minutes: 12,
      description: merken('Lernen Sie Wörter rund um Demokratie und Bürgerbeteiligung.', 'Apprenez le vocabulaire de la démocratie et de la participation citoyenne.',
        ['der Bürgerrat, das Losverfahren, die Petition, die Wahlbeteiligung', 'l’assemblée citoyenne, le tirage au sort, la pétition, la participation'],
        ['einen Beschluss fassen, zu Wort kommen, Stellung nehmen zu', 'prendre une décision, prendre la parole, prendre position'],
        ['Wer sich engagiert, wird gehört.', 'Celui qui s’engage est entendu.']),
      questions: [
        match('q1', ERKLAERUNG, [['der Bürgerrat', 'ausgewählte Bürger beraten über ein Thema'], ['das Losverfahren', 'Auswahl durch Zufall'],
          ['die Wahlbeteiligung', 'Anteil der Wahlberechtigten, die wählen'], ['die Petition', 'schriftliche Bitte an ein Parlament, mit Unterschriften'],
          ['die Politikverdrossenheit', 'Enttäuschung und Desinteresse an der Politik']],
        aide('Die Mitglieder eines Bürgerrats werden oft im Losverfahren bestimmt. Eine niedrige Wahlbeteiligung kann ein Zeichen von '
          + 'Politikverdrossenheit sein. Eine Petition braucht viele Unterschriften.',
          'assemblée citoyenne, tirage au sort, taux de participation, pétition, désaffection pour la politique.')),
        choice('q2', aide('„Die Empfehlung des Bürgerrats ist nicht bindend.“ Was bedeutet das?', 'Que signifie cette phrase ?'), [
          ['Der Stadtrat muss ihr nicht folgen.', true], ['Die Empfehlung wurde noch nicht geschrieben.'],
          ['Alle Bürger müssen sich daran halten.'], ['Der Bürgerrat hat keine Empfehlung gegeben.']],
        aide('„Bindend“ heißt verpflichtend. Eine nicht bindende Empfehlung ist ein Rat: Die Politik kann ihr folgen, muss aber nicht.',
          'contraignant ; ici, simple recommandation.')),
        fill('q3', PRAEPS,
          'Viele Jugendliche wollen sich stärker [[1]] Entscheidungen beteiligen und Einfluss [[2]] die Politik nehmen. Sie setzen sich vor allem [[3]] den Klimaschutz ein.',
          [['an'], ['auf'], ['für']],
          aide('sich beteiligen an + Dativ (mitmachen bei), Einfluss nehmen auf + Akkusativ (beeinflussen), sich einsetzen für + '
            + 'Akkusativ (kämpfen für).', 'participer à, influer sur, s’engager pour.')),
        choice('q4', aide('Welches Verb passt? „Der Stadtrat hat einstimmig einen Beschluss …“', 'Quel verbe convient ?'), [
          ['gestellt'], ['gehalten'], ['gefasst', true], ['gegeben']],
        aide('„Einen Beschluss fassen“ heißt, offiziell etwas entscheiden, etwa in einem Gremium. „Einstimmig“ bedeutet: Alle stimmen '
          + 'dafür. Bei einer Entscheidung sagt man dagegen „eine Entscheidung treffen“.', 'prendre une décision (en assemblée).')),
        choice('q5', aide('Was ist eine Enthaltung bei einer Abstimmung?', 'Qu’est-ce qu’une « Enthaltung » lors d’un vote ?'), [
          ['Man stimmt gegen den Antrag und begründet das.'], ['Man stimmt für den Antrag.'], ['Man darf nicht abstimmen.'],
          ['Man stimmt weder dafür noch dagegen.', true]],
        aide('Wer sich enthält (die Enthaltung), gibt keine Stimme für oder gegen einen Antrag ab. Das Ergebnis lautet dann zum Beispiel: '
          + 'zehn Ja-Stimmen, zwei Nein-Stimmen, eine Enthaltung.', 'l’abstention.')),
        match('q6', aide('Was passt zusammen? Ordnen Sie zu.', 'Qu’est-ce qui va ensemble ? Associez.'), [
          ['zu Wort', 'kommen'], ['Stellung', 'nehmen'], ['Verantwortung', 'übernehmen'], ['eine Petition', 'unterschreiben'], ['eine Sitzung', 'vertagen']],
        aide('zu Wort kommen (sprechen dürfen), Stellung nehmen zu (seine Meinung sagen), Verantwortung übernehmen, eine Petition '
          + 'unterschreiben, eine Sitzung vertagen (auf später verschieben).', 'prendre la parole, prendre position, assumer, signer, ajourner.')),
        choice('q7', aide('Welches Wort passt? „Ihr … gegen das Projekt ist berechtigt: Die Kosten wurden nie genau berechnet.“', 'Quel mot convient ?'), [
          ['Auftrag'], ['Einwand', true], ['Beitrag'], ['Einfluss']],
        aide('Ein Einwand (von einwenden) ist ein Gegenargument. „Berechtigt“ heißt: Es gibt gute Gründe dafür. Typisch: „Der Einwand ist '
          + 'berechtigt, aber …“.', 'une objection fondée.')),
        choice('q8', aide('„Wer sich engagiert, wird gehört.“ Was bedeutet der Satz?', 'Que signifie cette phrase ?'), [
          ['Jeder, der sich engagiert, wird gehört.', true], ['Nur wer wählt, darf sich engagieren.'], ['Man muss sich engagieren, um zu wählen.'],
          ['Niemand hört auf engagierte Menschen.']],
        aide('Ein Relativsatz mit „wer“ bezeichnet eine allgemeine Person: „Wer sich engagiert, …“ = „Jeder, der sich engagiert, …“. Der '
          + 'Hauptsatz folgt nach dem Komma.', 'celui qui… = toute personne qui…')),
        fill('q9', aide('Ergänzen Sie: Kompromiss, Mehrheit, Stimme.', 'Complétez avec : Kompromiss, Mehrheit, Stimme.'),
          'Bei der Abstimmung hatte keine Seite die [[1]]. Am Ende fand man einen [[2]]: Der Park bleibt, aber ein kleiner Teil wird bebaut. Jede [[3]] hat gezählt.',
          [['Mehrheit'], ['Kompromiss'], ['Stimme']],
          aide('Die Mehrheit: mehr als die Hälfte der Stimmen. Der Kompromiss: eine Lösung, bei der beide Seiten nachgeben. Die Stimme: '
            + 'das, was jede Person bei einer Wahl abgibt.', 'la majorité, le compromis, la voix.')),
        choice('q10', aide('Welches Wort passt? „Die Stadt stellt den Vereinen kostenlos Räume zur …“', 'Quel mot convient ?'), [
          ['Sprache'], ['Verfügung', true], ['Rede'], ['Beteiligung']],
        aide('„Etwas zur Verfügung stellen“ heißt, etwas anbieten, damit andere es benutzen können. „Zur Sprache bringen“ (ein Thema '
          + 'ansprechen) und „jemanden zur Rede stellen“ (eine Erklärung verlangen) sind andere feste Verbindungen.', 'mettre à disposition.')),
      ],
    }),

    // 11 · Kultur
    serie({
      id: 'b2-x-voc-11', title: 'Kultur: Bücher, Filme und Kritiken', tags: ['thema:kultur', 'gram:modalpartikeln'], difficulty: 2, minutes: 12,
      description: merken('Lernen Sie Wörter, um über Bücher und Filme zu sprechen.', 'Apprenez le vocabulaire pour parler de livres et de films.',
        ['fesselnd, vielschichtig ≠ langatmig, vorhersehbar, kitschig', 'captivant, riche ≠ long, prévisible, mièvre'],
        ['handeln von, abweichen von, Kritik üben an', 'traiter de, s’écarter de, critiquer'],
        ['den Nerv der Zeit treffen, zum Nachdenken anregen', 'être dans l’air du temps, faire réfléchir']),
      questions: [
        match('q1', ERKLAERUNG, [['fesselnd', 'so spannend, dass man nicht aufhören kann'], ['langatmig', 'zu lang und deshalb langweilig'],
          ['vorhersehbar', 'man weiß schon vorher, wie es endet'], ['vielschichtig', 'mit vielen Ebenen und Bedeutungen'],
          ['kitschig', 'übertrieben gefühlvoll und süßlich']],
        aide('Diese Adjektive sind typisch für Rezensionen. Positiv: fesselnd, vielschichtig. Negativ: langatmig, vorhersehbar, kitschig.',
          'captivant, long et ennuyeux, prévisible, riche et complexe, mièvre.')),
        choice('q2', aide('Was ist die „Vorlage“ einer Verfilmung?', 'Qu’est-ce que la « Vorlage » d’une adaptation ?'), [
          ['die erste öffentliche Vorführung im Kino'], ['das Buch, auf dem der Film beruht', true], ['die Werbung vor dem Film'],
          ['die Liste der Schauspieler']],
        aide('Die Vorlage ist das Original, meist ein Roman, nach dem ein Film gedreht wird. Der Film weicht oft von der Vorlage ab, zum '
          + 'Beispiel beim Ende.', 'l’œuvre originale adaptée.')),
        fill('q3', PRAEPS,
          'Der Roman handelt [[1]] einer Familie im Krieg. Die Regisseurin weicht stark [[2]] der Vorlage ab, und der Kritiker übt deutliche Kritik [[3]] ihrer Version.',
          [['von'], ['von'], ['an']],
          aide('handeln von + Dativ (zum Thema haben), abweichen von + Dativ (anders sein als), Kritik üben an + Dativ (kritisieren).',
            'traiter de, s’écarter de, critiquer.')),
        choice('q4', aide('Was bedeutet „eine Lanze für jemanden brechen“?', 'Que signifie cette expression ?'), [
          ['jemanden öffentlich verteidigen', true], ['mit jemandem einen Streit beginnen'], ['jemanden heftig kritisieren'],
          ['jemanden zu einem Kampf auffordern']],
        aide('Die Redewendung kommt aus der Ritterzeit. Heute heißt „eine Lanze für jemanden oder etwas brechen“: sich öffentlich dafür '
          + 'einsetzen, es verteidigen.', 'prendre la défense de quelqu’un.')),
        choice('q5', aide('„Der Film trifft den Nerv der Zeit.“ Was bedeutet das?', 'Que signifie cette phrase ?'), [
          ['Er ist für viele Zuschauer viel zu brutal.'], ['Er spielt in der Vergangenheit.'], ['Er behandelt ein sehr aktuelles Thema.', true],
          ['Er macht die Zuschauer nervös.']],
        aide('„Den Nerv der Zeit treffen“ heißt: genau das ausdrücken, was die Menschen im Moment bewegt. Mit Nervosität hat die Wendung '
          + 'nichts zu tun.', 'être en phase avec son époque.')),
        match('q6', ERKLAERUNG, [['die Handlung', 'was in einer Geschichte passiert'], ['die Hauptfigur', 'die wichtigste Person einer Geschichte'],
          ['die Rezension', 'eine Kritik in einer Zeitung'], ['das Debüt', 'das erste Werk einer Künstlerin'],
          ['die Leinwand', 'die Fläche, auf der der Film im Kino läuft']],
        aide('Die Handlung spielt an einem Ort, die Hauptfigur steht im Mittelpunkt. Eine Rezension bewertet ein Werk. Ein Debüt ist der '
          + 'erste Roman oder Film. Im Kino sieht man den Film auf der Leinwand.',
          'l’intrigue, le personnage principal, la critique, la première œuvre, l’écran.')),
        choice('q7', aide('Welches Wort passt? „Der Roman ist nicht nur unterhaltsam, er regt auch zum … an.“', 'Quel mot convient ?'), [
          ['Nachgeben'], ['Nachlassen'], ['Nachholen'], ['Nachdenken', true]],
        aide('„Zum Nachdenken anregen“ heißt: Man denkt nach dem Lesen über ein Thema weiter nach. „Anregen zu“ mit Dativ bedeutet '
          + 'motivieren zu.', 'faire réfléchir.')),
        choice('q8', aide('Was bedeutet „Diesen Film sollte man sich nicht entgehen lassen“?', 'Que signifie cette phrase ?'), [
          ['Man sollte ihn unbedingt sehen.', true], ['Man sollte früh aus dem Kino gehen.'], ['Man sollte ihn lieber nicht sehen.'],
          ['Man sollte ihn zweimal hintereinander sehen.']],
        aide('„Sich etwas nicht entgehen lassen“ heißt: eine Gelegenheit nicht verpassen. Die Kritik empfiehlt den Film also sehr. '
          + 'Synonym: Der Film ist sehenswert.', 'à ne pas manquer.')),
        fill('q9', aide('Ergänzen Sie: Drehbuch, Hauptrolle, Untertiteln.', 'Complétez avec : Drehbuch, Hauptrolle, Untertiteln.'),
          'Die junge Schauspielerin spielt die [[1]] wirklich überzeugend. Das [[2]] stammt von der Autorin des Romans selbst. Im Kino läuft der Film im Original mit [[3]].',
          [['Hauptrolle'], ['Drehbuch'], ['Untertiteln']],
          aide('Die Hauptrolle spielt die wichtigste Figur. Das Drehbuch ist der Text, nach dem der Film gedreht wird. Untertitel '
            + '(Dativ Plural nach „mit“: Untertiteln) zeigen den Text unten im Bild.', 'le rôle principal, le scénario, les sous-titres.')),
        choice('q10', aide('Welche Modalpartikel passt? „Das ist … ein großartiges Buch, das musst du lesen!“', 'Quelle particule modale convient ?'), [
          ['denn'], ['ja', true], ['etwa'], ['bloß']],
        aide('„Ja“ in einem Aussagesatz drückt Erstaunen oder Nachdruck aus: „Das ist ja toll!“. „Denn“ und „etwa“ stehen in Fragen, '
          + '„bloß“ verstärkt eine Warnung oder einen Wunsch.', 'particule d’étonnement ou d’insistance.')),
      ],
    }),

    // 12 · Zusammenleben
    serie({
      id: 'b2-x-voc-12', title: 'Zusammenleben: Konflikte ansprechen und lösen', tags: ['thema:zusammenleben', 'gram:diplomatie-konjunktiv2'],
      difficulty: 2, minutes: 12,
      description: merken('Lernen Sie Wörter, um Konflikte sachlich anzusprechen.', 'Apprenez le vocabulaire pour aborder un conflit de façon factuelle.',
        ['die Mediation, das Anliegen, die Sichtweise, das Bedürfnis', 'la médiation, la demande, le point de vue, le besoin'],
        ['in Konflikt geraten, zur Sprache bringen, in Frage stellen', 'entrer en conflit, aborder, remettre en question'],
        ['Wäre es denkbar, dass …? Ich habe den Eindruck, dass …', 'Serait-il envisageable que… ? J’ai l’impression que…']),
      questions: [
        match('q1', ERKLAERUNG, [['die Mediation', 'Konfliktlösung mit einer neutralen dritten Person'], ['das Vorurteil', 'eine Meinung über andere, ohne sie zu kennen'],
          ['das Gegenüber', 'die Person, mit der man spricht'], ['die Ich-Botschaft', 'man spricht über eigene Gefühle statt über Fehler der anderen'],
          ['das Bedürfnis', 'etwas, das man braucht oder sich wünscht']],
        aide('In der Mediation hilft eine neutrale Person beiden Seiten. Vorurteile erschweren das Gespräch. Mit einer Ich-Botschaft '
          + 'beschreibt man das eigene Bedürfnis, ohne das Gegenüber anzugreifen.', 'médiation, préjugé, interlocuteur, message en « je », besoin.')),
        choice('q2', aide('Welche Formulierung ist eine Ich-Botschaft?', 'Quelle formulation est un message en « je » ?'), [
          ['Sie sind wirklich der lauteste Nachbar im ganzen Haus.'], ['Sie nehmen nie Rücksicht auf die anderen.'],
          ['Ich kann schlecht schlafen, wenn es nachts laut ist.', true], ['Man weiß ja, dass Sie immer feiern.']],
        aide('Eine Ich-Botschaft beschreibt die eigene Situation und das eigene Gefühl („Ich kann schlecht schlafen …“), ohne den anderen '
          + 'anzugreifen. „Sie sind …“ und „Sie nehmen nie …“ sind Vorwürfe.', 'un message en « je ».')),
        choice('q3', aide('Was bedeutet „jemanden in eine Schublade stecken“?', 'Que signifie cette expression ?'), [
          ['jemanden nach einem Vorurteil beurteilen', true], ['jemanden aus der Gruppe ausschließen wollen'], ['jemandem ein Geheimnis verraten'],
          ['jemanden vor anderen verstecken']],
        aide('Wer andere „in eine Schublade steckt“, ordnet sie einer Kategorie zu, ohne sie wirklich zu kennen, also aufgrund eines '
          + 'Vorurteils.', 'mettre quelqu’un dans une case.')),
        fill('q4', aide('Ergänzen Sie: gebracht, geraten, gestellt.', 'Complétez avec : gebracht, geraten, gestellt.'),
          'Herr Kühn ist mit seiner Nachbarin in Konflikt [[1]]. In der Mediation hat er das Problem endlich zur Sprache [[2]]. Die Nachbarin hat seine Darstellung aber in Frage [[3]].',
          [['geraten'], ['gebracht'], ['gestellt']],
          aide('Funktionsverbgefüge: in Konflikt geraten (mit), etwas zur Sprache bringen (ansprechen), etwas in Frage stellen '
            + '(bezweifeln). Das Partizip II steht am Satzende; „geraten“ bildet das Perfekt mit „sein“.',
            'entrer en conflit, aborder, remettre en question.')),
        choice('q5', aide('Welcher Satz ist am diplomatischsten?', 'Quelle phrase est la plus diplomatique ?'), [
          ['Stellen Sie die Musik ab 22 Uhr endlich leiser!'], ['Wäre es denkbar, die Musik ab 22 Uhr leiser zu stellen?', true],
          ['Die Musik muss ab 22 Uhr leiser sein, das wissen Sie.'], ['Warum ist Ihre Musik nach 22 Uhr immer so laut?']],
        aide('Der Konjunktiv II („Wäre es denkbar, …?“) macht eine Bitte vorsichtig und lässt dem anderen Raum. Imperativ, „muss“ und eine '
          + 'vorwurfsvolle Frage wirken dagegen konfrontativ.', 'Serait-il envisageable de… ?')),
        match('q6', VERB, [['zwischen zwei Parteien', 'vermitteln'], ['aufeinander', 'zugehen'], ['einen Streit', 'schlichten'],
          ['seinen Ärger', 'herunterschlucken'], ['ein Missverständnis', 'aufklären']],
        aide('vermitteln zwischen (als neutrale Person helfen), aufeinander zugehen (sich annähern), einen Streit schlichten (beenden), '
          + 'seinen Ärger herunterschlucken (nicht zeigen), ein Missverständnis aufklären (klären).',
          'servir de médiateur, faire un pas l’un vers l’autre, apaiser, ravaler sa colère, dissiper.')),
        choice('q7', aide('Die Mediatorin sagt: „Ich habe den Eindruck, dass Sie sich übergangen fühlen.“ Was macht sie?', 'Que fait la médiatrice ?'), [
          ['Sie macht der Person einen Vorwurf.'], ['Sie beendet das Gespräch.'], ['Sie gibt einer Seite recht.'],
          ['Sie spricht ein Gefühl vorsichtig an.', true]],
        aide('„Ich habe den Eindruck, dass …“ formuliert eine Beobachtung vorsichtig, nicht als Tatsache. „Sich übergangen fühlen“ heißt: '
          + 'das Gefühl haben, dass man nicht beachtet wird.', 'j’ai l’impression que vous vous sentez ignoré.')),
        choice('q8', aide('Was bedeutet „sachlich bleiben“?', 'Que signifie « sachlich bleiben » ?'), [
          ['ruhig über Fakten sprechen, ohne Beleidigungen', true], ['möglichst schnell das Thema des Gesprächs wechseln'],
          ['nur über Dinge und nie über Menschen sprechen'], ['seine Meinung für sich behalten']],
        aide('„Sachlich“ heißt: an der Sache, also an den Fakten orientiert, nicht emotional oder persönlich. Das Gegenteil ist '
          + '„unsachlich“ oder „persönlich werden“.', 'rester factuel.')),
        fill('q9', aide('Ergänzen Sie: Anliegen, Sichtweise, Vereinbarung.', 'Complétez avec : Anliegen, Sichtweise, Vereinbarung.'),
          'Zuerst erklärt jede Seite ihre [[1]]. Dann formulieren beide ihr wichtigstes [[2]]. Am Ende schreiben sie eine [[3]], die beide unterschreiben.',
          [['Sichtweise'], ['Anliegen'], ['Vereinbarung']],
          aide('Die Sichtweise: wie jemand eine Situation sieht. Das Anliegen: das, worum man bittet. Die Vereinbarung: die schriftliche '
            + 'Einigung am Ende der Mediation.', 'le point de vue, la demande, l’accord.')),
        choice('q10', aide('Welches Adjektiv passt? „Bei Kritik reagiert er sehr …: Schon kleine Bemerkungen verletzen ihn.“', 'Quel adjectif convient ?'), [
          ['sachlich'], ['neutral'], ['empfindlich', true], ['einverstanden']],
        aide('„Empfindlich“ heißt: Man wird leicht verletzt oder gekränkt. „Sachlich“ und „neutral“ beschreiben eine ruhige, unparteiische '
          + 'Haltung; „einverstanden“ heißt zustimmend.', 'susceptible.')),
      ],
    }),

    // 13 · Funktionsverbgefüge (transversal)
    serie({
      id: 'b2-x-voc-13', title: 'Wortschatz: Nomen-Verb-Verbindungen', tags: ['thema:arbeitswelt', 'gram:funktionsverbgefuege', 'gram:nomen-verb-verbindungen'],
      difficulty: 3, minutes: 14,
      description: merken('Lernen Sie feste Verbindungen aus Nomen und Verb: Sie sind typisch für formelle Texte.',
        'Apprenez les locutions nom + verbe, typiques des textes formels.',
        ['in Kraft treten, in Anspruch nehmen, zur Verfügung stellen', 'entrer en vigueur, recourir à, mettre à disposition'],
        ['Das Nomen trägt die Bedeutung, das Verb ist fast leer.', 'Le nom porte le sens, le verbe est presque vide.'],
        ['Kritik üben an = kritisieren; Einfluss nehmen auf = beeinflussen', 'équivalents verbaux simples']),
      questions: [
        match('q1', VERB, [['Bezug', 'nehmen auf'], ['etwas in Erwägung', 'ziehen'], ['Wert', 'legen auf'], ['zur Debatte', 'stehen'],
          ['einer Sache', 'Rechnung tragen']],
        aide('Bezug nehmen auf (sich beziehen auf), etwas in Erwägung ziehen (überlegen), Wert legen auf (wichtig finden), zur Debatte '
          + 'stehen (diskutiert werden), einer Sache Rechnung tragen (sie berücksichtigen).',
          'se référer à, envisager, accorder de l’importance à, être en discussion, tenir compte de.')),
        choice('q2', aide('Welches einfache Verb entspricht „etwas zur Sprache bringen“?', 'Quel verbe simple correspond à « etwas zur Sprache bringen » ?'), [
          ['versprechen'], ['ansprechen', true], ['widersprechen'], ['nachsprechen']],
        aide('„Etwas zur Sprache bringen“ heißt, ein Thema ansprechen, also zum ersten Mal erwähnen. Versprechen (zusagen), widersprechen '
          + '(das Gegenteil sagen) und nachsprechen (wiederholen) bedeuten etwas anderes.', 'aborder un sujet.')),
        fill('q3', aide('Ergänzen Sie das Funktionsverb im Partizip II.', 'Complétez avec le verbe support au participe passé.'),
          'Die neue Regel ist am 1. März in Kraft [[1]]. Viele Beschäftigte haben das Angebot schon in Anspruch [[2]]. Die Firma hat allen einen Laptop zur Verfügung [[3]].',
          [['getreten'], ['genommen'], ['gestellt']],
          aide('in Kraft treten (gültig werden; Perfekt mit „sein“: ist … getreten), in Anspruch nehmen (nutzen), zur Verfügung stellen '
            + '(geben, bereitstellen).', 'entrer en vigueur, recourir à, mettre à disposition.')),
        choice('q4', aide('Welches Verb passt? „Die Diskussion ist völlig außer Kontrolle …“', 'Quel verbe convient ?'), [
          ['geraten', true], ['gekommen'], ['gegangen'], ['gestellt']],
        aide('„Geraten“ zeigt in Funktionsverbgefügen, dass man ungewollt in einen meist negativen Zustand kommt: außer Kontrolle '
          + 'geraten, in Streit geraten, in Schwierigkeiten geraten.', 'échapper à tout contrôle.')),
        choice('q5', aide('„Die Stadt hat den Bau einer neuen Schule in Angriff genommen.“ Was bedeutet das?', 'Que signifie cette phrase ?'), [
          ['Die Stadt hat den Bau abgelehnt.'], ['Die Stadt hat den Bau kritisiert.'], ['Die Stadt hat mit dem Bau begonnen.', true],
          ['Die Stadt hat den Bau verschoben.']],
        aide('„Etwas in Angriff nehmen“ heißt, mit einer größeren Aufgabe beginnen. Trotz des Wortes „Angriff“ hat die Wendung nichts mit '
          + 'Kampf oder Kritik zu tun.', 'entreprendre, s’attaquer à.')),
        match('q6', aide('Welches einfache Verb hat dieselbe Bedeutung? Ordnen Sie zu.', 'Quel verbe simple a le même sens ? Associez.'), [
          ['Kritik üben an', 'kritisieren'], ['eine Frage stellen', 'fragen'], ['Hilfe leisten', 'helfen'], ['zum Abschluss bringen', 'abschließen'],
          ['Einfluss nehmen auf', 'beeinflussen']],
        aide('Funktionsverbgefüge drücken oft dasselbe aus wie ein einfaches Verb, klingen aber formeller: Kritik üben an = kritisieren, '
          + 'zum Abschluss bringen = abschließen, Einfluss nehmen auf = beeinflussen.', 'équivalents verbaux simples.')),
        choice('q7', aide('Welches Nomen passt? „Die Mitarbeitenden haben ihre Unzufriedenheit deutlich zum … gebracht.“', 'Quel nom convient ?'), [
          ['Abschluss'], ['Einsatz'], ['Anlass'], ['Ausdruck', true]],
        aide('„Etwas zum Ausdruck bringen“ heißt, etwas deutlich zeigen oder sagen. „Zum Einsatz bringen“ (einsetzen) und „zum Abschluss '
          + 'bringen“ (beenden) passen nicht zu einem Gefühl.', 'exprimer.')),
        fill('q8', aide('Ergänzen Sie das passende Nomen.', 'Complétez avec le nom qui convient.'),
          'Bitte nehmen Sie zur [[1]], dass das Büro am Freitag geschlossen ist. Ihr Vorschlag kommt für uns leider nicht in [[2]].',
          [['Kenntnis'], ['Frage']],
          aide('Etwas zur Kenntnis nehmen (registrieren, formell). Nicht in Frage kommen (nicht möglich oder nicht akzeptabel sein).',
            'prendre acte ; être hors de question.')),
        choice('q9', aide('Welches Verb passt? „Die Kollegin hat mich mit ihren Fragen ziemlich in Verlegenheit …“', 'Quel verbe convient ?'), [
          ['gebracht', true], ['gestellt'], ['genommen'], ['geraten']],
        aide('„Jemanden in Verlegenheit bringen“ heißt, ihn in eine peinliche Situation bringen. Mit „geraten“ ändert sich die '
          + 'Perspektive: Ich bin in Verlegenheit geraten (Perfekt mit „sein“, ohne Objekt).', 'mettre dans l’embarras.')),
        choice('q10', aide('„Das Thema findet in der Öffentlichkeit kaum Beachtung.“ Was bedeutet das?', 'Que signifie cette phrase ?'), [
          ['Das Thema ist streng geheim.'], ['Kaum jemand interessiert sich dafür.', true], ['Viele Menschen protestieren dagegen.'],
          ['Darüber wird täglich berichtet.']],
        aide('„Beachtung finden“ ist die passivische Variante von „beachten“: Etwas wird beachtet. „Kaum Beachtung finden“ heißt also, '
          + 'dass sich nur wenige dafür interessieren.', 'ne guère retenir l’attention.')),
      ],
    }),

    // 14 · Adjectifs et noms à préposition (transversal)
    serie({
      id: 'b2-x-voc-14', title: 'Wortschatz: Adjektive und Nomen mit Präposition', tags: ['thema:wirtschaft', 'gram:adjektive-mit-praepositionen'],
      difficulty: 3, minutes: 14,
      description: merken('Lernen Sie Adjektive und Nomen immer mit ihrer Präposition.', 'Apprenez toujours les adjectifs et les noms avec leur préposition.',
        ['abhängig von, stolz auf, interessiert an, zufrieden mit', 'dépendant de, fier de, intéressé par, satisfait de'],
        ['bekannt für, verantwortlich für, gespannt auf', 'connu pour, responsable de, impatient de découvrir'],
        ['die Angst vor, die Sorge um, die Nachfrage nach', 'la peur de, le souci de, la demande de']),
      questions: [
        match('q1', aide('Welche Präposition passt zum Adjektiv? Ordnen Sie zu.', 'Quelle préposition va avec l’adjectif ? Associez.'), [
          ['abhängig', 'von'], ['stolz', 'auf'], ['beliebt', 'bei'], ['typisch', 'für'], ['interessiert', 'an']],
        aide('abhängig von + Dativ, stolz auf + Akkusativ, beliebt bei + Dativ, typisch für + Akkusativ, interessiert an + Dativ. Diese '
          + 'Präpositionen lernt man am besten mit einem Beispielsatz.', 'dépendant de, fier de, apprécié de, typique de, intéressé par.')),
        fill('q2', PRAEPS,
          'Die Firma ist [[1]] ausländische Fachkräfte angewiesen. Viele Bewerber sind [[2]] einem Umzug bereit, wenn sie [[3]] dem Gehalt zufrieden sind.',
          [['auf'], ['zu'], ['mit']],
          aide('angewiesen sein auf + Akkusativ (brauchen), bereit sein zu + Dativ oder mit zu-Infinitiv, zufrieden sein mit + Dativ.',
            'dépendre de, prêt à, satisfait de.')),
        choice('q3', aide('Welche Präposition passt? „Die Verbraucher sind zunehmend überzeugt … der Qualität regionaler Produkte.“', 'Quelle préposition convient ?'), [
          ['von', true], ['über'], ['an'], ['für']],
        aide('Überzeugt sein von + Dativ: etwas für richtig oder gut halten. Das Nomen dazu lautet „die Überzeugung von“.', 'convaincu de.')),
        choice('q4', aide('Welcher Satz ist richtig?', 'Quelle phrase est correcte ?'), [
          ['Die Region ist mit ihrem Wein bekannt.'], ['Die Region ist für ihren Wein bekannt.', true], ['Die Region ist von ihrem Wein bekannt.'],
          ['Die Region ist an ihrem Wein bekannt.']],
        aide('Bekannt für + Akkusativ: berühmt wegen etwas. „Bekannt mit“ + Dativ heißt dagegen, eine Person kennen: Ich bin mit ihr '
          + 'bekannt.', 'connu pour.')),
        match('q5', aide('Welche Präposition passt zum Nomen? Ordnen Sie zu.', 'Quelle préposition va avec le nom ? Associez.'), [
          ['die Nachfrage', 'nach'], ['die Angst', 'vor'], ['der Einfluss', 'auf'], ['die Kritik', 'an'], ['die Sorge', 'um']],
        aide('Nomen behalten oft die Präposition des Verbs oder Adjektivs: die Nachfrage nach (fragen nach), die Angst vor, der Einfluss '
          + 'auf, die Kritik an, die Sorge um (sich sorgen um).', 'la demande de, la peur de, l’influence sur, la critique de, le souci de.')),
        choice('q6', aide('Welche Präposition passt? „Wir sind Ihnen sehr dankbar … Ihre schnelle Hilfe.“', 'Quelle préposition convient ?'), [
          ['über'], ['an'], ['für', true], ['mit']],
        aide('Dankbar sein für + Akkusativ (die Sache), die Person steht im Dativ: Ich bin Ihnen dankbar für Ihre Hilfe.', 'reconnaissant pour.')),
        fill('q7', aide('Ergänzen Sie die passenden Präpositionen.', 'Complétez avec les prépositions qui conviennent.'),
          'Viele Kunden sind enttäuscht [[1]] dem neuen Modell. Der Hersteller ist aber offen [[2]] Verbesserungsvorschläge und reagiert empfindlich [[3]] Kritik.',
          [['von'], ['für'], ['auf', 'gegenüber']],
          aide('enttäuscht von + Dativ (oder über + Akkusativ: über das neue Modell), offen für + Akkusativ, empfindlich auf + Akkusativ '
            + 'reagieren (oder empfindlich gegenüber + Dativ).', 'déçu par, ouvert à, sensible à.')),
        choice('q8', aide('Welches Adjektiv passt? „Die Kunden sind … auf das neue Smartphone.“', 'Quel adjectif convient ?'), [
          ['interessiert'], ['zufrieden'], ['überzeugt'], ['gespannt', true]],
        aide('Gespannt sein auf + Akkusativ: neugierig auf etwas Zukünftiges warten. Die anderen Adjektive verlangen andere Präpositionen: '
          + 'interessiert an, zufrieden mit, überzeugt von.', 'impatient de découvrir.')),
        choice('q9', aide('Welcher Satz ist richtig?', 'Quelle phrase est correcte ?'), [
          ['Wer ist für die Bestellung verantwortlich?', true], ['Wer ist an der Bestellung verantwortlich?'],
          ['Wer ist über die Bestellung verantwortlich?'], ['Wer ist mit der Bestellung verantwortlich?']],
        aide('Verantwortlich für + Akkusativ: zuständig sein, die Verantwortung tragen. Auch das Nomen behält die Präposition: die '
          + 'Verantwortung für.', 'responsable de.')),
        choice('q10', aide('Welche Präposition passt? „Im Vergleich … dem Vorjahr ist der Umsatz gestiegen.“', 'Quelle préposition convient ?'), [
          ['von'], ['zu', true], ['an'], ['über']],
        aide('„Im Vergleich zu“ (seltener: mit) + Dativ dient dazu, Zahlen zu vergleichen, etwa in Grafiken. Synonym: verglichen mit.',
          'par rapport à.')),
      ],
    }),

    // 15 · Registres et style nominal (transversal)
    serie({
      id: 'b2-x-voc-15', title: 'Wortschatz: Register und Nominalstil', tags: ['thema:wissenschaft', 'gram:nominalstil'], difficulty: 3, minutes: 14,
      description: merken('Unterscheiden Sie Alltagssprache, formelle Sprache und Nominalstil.', 'Distinguez langue courante, langue soutenue et style nominal.',
        ['erläutern, betonen, veranschaulichen, erfolgen', 'expliquer, souligner, illustrer, avoir lieu'],
        ['nachdem → nach, während → bei, obwohl → trotz, um … zu → zu', 'conjonction → préposition + nom'],
        ['umgangssprachlich: abhauen, kriegen, echt krass', 'familier']),
      questions: [
        match('q1', aide('Welcher formelle Ausdruck entspricht dem Alltagsausdruck? Ordnen Sie zu.', 'Quelle expression soutenue correspond à l’expression courante ? Associez.'), [
          ['zeigen, wie etwas funktioniert', 'veranschaulichen'], ['einfacher machen', 'vereinfachen'], ['kurz und klar sagen', 'auf den Punkt bringen'],
          ['kaufen', 'erwerben'], ['schicken', 'übermitteln']],
        aide('In Vorträgen und Berichten klingen diese Verben formeller: veranschaulichen (mit Beispielen zeigen), vereinfachen, etwas auf '
          + 'den Punkt bringen (das Wesentliche sagen), erwerben (kaufen), übermitteln (senden).', 'illustrer, simplifier, résumer l’essentiel, acquérir, transmettre.')),
        choice('q2', aide('Welche Formulierung passt in einen wissenschaftlichen Bericht?', 'Quelle formulation convient dans un rapport scientifique ?'), [
          ['Die Ergebnisse deuten darauf hin, dass …', true], ['Wir haben echt krasse Sachen herausgefunden: …'], ['Ich glaube einfach mal, dass …'],
          ['Jeder weiß doch eigentlich, dass …']],
        aide('In wissenschaftlichen Texten formuliert man vorsichtig und unpersönlich: „Die Ergebnisse deuten darauf hin, dass …“. '
          + 'Umgangssprache („echt krass“), persönliche Meinungen und Verallgemeinerungen („Jeder weiß …“) passen nicht.',
          'Les résultats laissent penser que…')),
        choice('q3', aide('Welche Wendung ist die Nominalisierung von „Nachdem die Daten ausgewertet worden waren, …“?', 'Quelle tournure nominale correspond ?'), [
          ['Bei der Auswertung der Daten …'], ['Nach der Auswertung der Daten …', true], ['Vor der Auswertung der Daten …'],
          ['Trotz der Auswertung der Daten …']],
        aide('Im Nominalstil wird ein Nebensatz zu einer Präpositionalgruppe: nachdem → nach + Dativ, während → bei, bevor → vor, obwohl → '
          + 'trotz. Aus dem Verb „auswerten“ wird „die Auswertung“.', 'style nominal : nachdem → nach + nom.')),
        fill('q4', aide('Formen Sie in den Nominalstil um: Ergänzen Sie die Nomen.', 'Passez au style nominal : complétez avec les noms.'),
          'weil die Kosten gestiegen sind → wegen des [[1]] der Kosten · wenn man die Regeln nicht einhält → bei [[2]] der Regeln · bevor das Projekt beginnt → vor [[3]] des Projekts',
          [['Anstiegs', 'Anstieges'], ['Nichteinhaltung'], ['Beginn', 'dem Beginn']],
          aide('wegen + Genitiv: wegen des Anstiegs (steigen → der Anstieg); bei Nichteinhaltung (einhalten → die Einhaltung, verneint mit '
            + '„Nicht-“); vor Beginn (beginnen → der Beginn). Typisch für Verträge und Berichte.', 'hausse, non-respect, début.')),
        choice('q5', aide('Welche Formulierung passt in eine Sitzung mit der Geschäftsleitung?', 'Quelle formulation convient lors d’une réunion avec la direction ?'), [
          ['Lass uns das mal später machen, okay?'], ['Das Thema nervt, wir hören jetzt auf.'], ['Ich würde vorschlagen, das Thema zu vertagen.', true],
          ['Vertagen Sie das Thema, und zwar sofort.']],
        aide('„Ich würde vorschlagen, … zu …“ ist ein höflicher, sachlicher Vorschlag im Konjunktiv II. Die anderen Sätze sind '
          + 'umgangssprachlich, unhöflich oder ein direkter Befehl.', 'Je proposerais de reporter ce point.')),
        match('q6', aide('Was passt zusammen? Ordnen Sie zu.', 'Qu’est-ce qui va ensemble ? Associez.'), [
          ['wenn man den Antrag annimmt', 'bei Annahme des Antrags'], ['während das Gebäude saniert wird', 'während der Sanierung des Gebäudes'],
          ['obwohl es Proteste gab', 'trotz der Proteste'], ['um Kosten zu sparen', 'zur Einsparung von Kosten']],
        aide('Typische Umformungen: wenn → bei, während → während + Genitiv, obwohl → trotz, um … zu → zu + Nomen (zur Einsparung). Der '
          + 'Nominalstil ist kompakter, aber schwerer zu lesen.', 'équivalences entre style verbal et style nominal.')),
        choice('q7', aide('Welches Verb ist umgangssprachlich?', 'Quel verbe est familier ?'), [
          ['weggehen'], ['sich entfernen'], ['aufbrechen'], ['abhauen', true]],
        aide('„Abhauen“ ist salopp und bedeutet schnell weggehen oder fliehen. „Weggehen“ ist neutral, „sich entfernen“ und „aufbrechen“ '
          + 'klingen eher gehoben oder schriftsprachlich.', 'familier : se tirer.')),
        choice('q8', aide('Ein Referent sagt: „Mit anderen Worten: …“. Was folgt?', 'Un conférencier dit « Mit anderen Worten: … ». Que suit-il ?'), [
          ['dieselbe Idee, einfacher gesagt', true], ['ein völlig neues Thema des Vortrags'], ['eine Frage an das Publikum'],
          ['die Zusammenfassung am Schluss']],
        aide('„Mit anderen Worten“ kündigt eine Umformulierung an: Der Sprecher sagt dasselbe noch einmal, meist einfacher. Eine '
          + 'Zusammenfassung am Ende leitet man mit „Zusammenfassend lässt sich sagen …“ ein.', 'autrement dit.')),
        fill('q9', aide('Ergänzen Sie: betont, erfolgt, erläutert.', 'Complétez avec : betont, erfolgt, erläutert.'),
          'Im ersten Teil [[1]] die Referentin die Methode. Dabei [[2]] sie, dass die Daten anonymisiert sind. Die Veröffentlichung der Ergebnisse [[3]] im Herbst.',
          [['erläutert'], ['betont'], ['erfolgt']],
          aide('Formelle Verben in Berichten: erläutern (genau erklären), betonen (als wichtig hervorheben), erfolgen (stattfinden, '
            + 'geschehen; typisch im Nominalstil: Die Veröffentlichung erfolgt im Herbst).', 'expliquer, souligner, avoir lieu.')),
        choice('q10', aide('Welcher Satz ist im Nominalstil?', 'Quelle phrase est au style nominal ?'), [
          ['Wir führen das neue System im Mai ein.'], ['Im Mai wird das neue System eingeführt.'], ['Die Einführung des neuen Systems erfolgt im Mai.', true],
          ['Das neue System kommt im Mai.']],
        aide('Im Nominalstil steht die Handlung im Nomen („die Einführung“), das Verb ist schwach („erfolgt“). Die anderen Sätze sind '
          + 'verbal: aktiv, passiv oder umgangssprachlich.', 'style nominal.')),
      ],
    }),

    // 16 · Expressions imagées (transversal)
    serie({
      id: 'b2-x-voc-16', title: 'Wortschatz: Redewendungen im Alltag', tags: ['thema:lebenswege'], difficulty: 3, minutes: 14,
      description: merken('Lernen Sie häufige Redewendungen und ihre Bedeutung.', 'Apprenez des expressions imagées courantes et leur sens.',
        ['Da ist etwas dran. Das ist nicht von der Hand zu weisen.', 'Il y a du vrai là-dedans. C’est indéniable.'],
        ['unterm Strich, unter vier Augen, auf dem Laufenden', 'au bout du compte, en tête-à-tête, au courant'],
        ['das Handtuch werfen, den Kopf in den Sand stecken', 'jeter l’éponge, faire l’autruche']),
      questions: [
        match('q1', aide('Was bedeuten die Redewendungen? Ordnen Sie zu.', 'Que signifient les expressions ? Associez.'), [
          ['die Nase voll haben', 'genug von etwas haben'], ['jemandem auf die Nerven gehen', 'jemanden stören und ärgern'],
          ['ins Fettnäpfchen treten', 'aus Versehen etwas Peinliches sagen'], ['den Faden verlieren', 'nicht mehr wissen, was man sagen wollte'],
          ['auf keinen grünen Zweig kommen', 'keinen Erfolg haben']],
        aide('Diese Bilder sind im Alltag sehr häufig. Die Nase voll haben: genug haben. Auf die Nerven gehen: nerven. Ins Fettnäpfchen '
          + 'treten: etwas Unpassendes sagen. Den Faden verlieren: nicht mehr weiterwissen. Auf keinen grünen Zweig kommen: keinen Erfolg haben.',
          'en avoir assez, taper sur les nerfs, faire une gaffe, perdre le fil, ne pas réussir.')),
        choice('q2', aide('„Unterm Strich hat sich die Reise gelohnt.“ Was bedeutet „unterm Strich“?', 'Que signifie « unterm Strich » ?'), [
          ['ganz am Anfang'], ['alles in allem', true], ['nur knapp'], ['im Geheimen']],
        aide('„Unterm Strich“ kommt aus der Buchhaltung: Unter dem Strich steht das Ergebnis einer Rechnung. Die Wendung bedeutet „alles '
          + 'in allem, am Ende“.', 'au bout du compte.')),
        choice('q3', aide('Ihr Kollege bringt ein gutes Gegenargument. Wie reagieren Sie anerkennend?', 'Comment réagissez-vous pour reconnaître l’argument ?'), [
          ['Da ist etwas dran.', true], ['Da ist nichts zu machen.'], ['Das ist mir zu hoch.'], ['Das geht Sie nichts an.']],
        aide('„Da ist etwas dran“ heißt: Das Argument ist teilweise richtig. Formeller: „Das ist nicht von der Hand zu weisen.“ „Das ist '
          + 'mir zu hoch“ bedeutet dagegen, dass man etwas nicht versteht.', 'il y a du vrai là-dedans.')),
        fill('q4', aide('Ergänzen Sie das fehlende Wort der Redewendung.', 'Complétez avec le mot qui manque dans l’expression.'),
          'Statt das Problem zu lösen, steckt er den Kopf in den [[1]]. Nach drei Absagen wollte sie schon das [[2]] werfen, aber dann hat es doch geklappt.',
          [['Sand'], ['Handtuch']],
          aide('Den Kopf in den Sand stecken: ein Problem nicht sehen wollen. Das Handtuch werfen (aus dem Boxsport): aufgeben.',
            'faire l’autruche ; jeter l’éponge.')),
        choice('q5', aide('„Mit dem Fahrrad zur Arbeit: So schlage ich zwei Fliegen mit einer Klappe.“ Was meint die Person?', 'Que veut dire la personne ?'), [
          ['Sie ärgert sich über die Insekten unterwegs.'], ['Sie fährt doppelt so schnell wie mit dem Bus.'],
          ['Sie erreicht zwei Ziele mit einer Handlung.', true], ['Sie muss zweimal am Tag zur Arbeit fahren.']],
        aide('„Zwei Fliegen mit einer Klappe schlagen“ heißt: mit einer Sache zwei Vorteile erreichen, hier Bewegung und Arbeitsweg.',
          'faire d’une pierre deux coups.')),
        match('q6', aide('Welche Redewendung passt zur Situation? Ordnen Sie zu.', 'Quelle expression convient à la situation ? Associez.'), [
          ['Lena sieht die Brille nicht, obwohl sie direkt vor ihr liegt.', 'Sie hat Tomaten auf den Augen.'],
          ['Die Firma verschweigt einen Fehler.', 'Sie kehrt ihn unter den Teppich.'],
          ['Tom ist heute von Anfang an schlecht gelaunt.', 'Er ist mit dem falschen Fuß aufgestanden.'],
          ['Mia informiert sich jeden Tag über die Projekte.', 'Sie bleibt auf dem Laufenden.']],
        aide('Tomaten auf den Augen haben: etwas Offensichtliches nicht sehen. Etwas unter den Teppich kehren: etwas verheimlichen. Mit '
          + 'dem falschen Fuß aufstehen: schlechte Laune haben. Auf dem Laufenden bleiben: immer informiert sein.',
          'ne pas voir l’évidence, étouffer une affaire, se lever du pied gauche, rester informé.')),
        choice('q7', aide('„Ich nehme dir das nicht übel.“ Was bedeutet der Satz?', 'Que signifie cette phrase ?'), [
          ['Ich finde das nicht schlecht.'], ['Ich nehme dein Geschenk nicht an.'], ['Mir geht es nicht schlecht.'], ['Ich bin dir nicht böse.', true]],
        aide('„Jemandem etwas übel nehmen“ heißt, wegen etwas verärgert oder gekränkt sein. Verneint bedeutet es: Ich verzeihe dir, ich bin '
          + 'dir nicht böse.', 'je ne t’en veux pas.')),
        choice('q8', aide('Welche Wendung passt? „Seit Monaten schiebt die Stadt die Renovierung …“', 'Quelle expression convient ?'), [
          ['auf die lange Bank', true], ['unter den Teppich'], ['in den Sand'], ['aus der Hand']],
        aide('„Etwas auf die lange Bank schieben“ heißt: etwas immer wieder verschieben, nicht erledigen. Man „kehrt“ etwas unter den '
          + 'Teppich und „setzt“ etwas in den Sand (man scheitert damit).', 'remettre à plus tard, indéfiniment.')),
        fill('q9', aide('Ergänzen Sie das fehlende Wort der Redewendung.', 'Complétez avec le mot qui manque dans l’expression.'),
          'Das Argument ist nicht von der [[1]] zu weisen. Darüber sollten wir aber lieber unter vier [[2]] sprechen.',
          [['Hand'], ['Augen']],
          aide('„Das ist nicht von der Hand zu weisen“ (formell): Das kann man nicht ablehnen, es stimmt. „Unter vier Augen“: nur zu zweit, '
            + 'vertraulich.', 'c’est indéniable ; en tête-à-tête.')),
        choice('q10', aide('Welche Redewendung bedeutet „viel Glück haben“?', 'Quelle expression signifie « avoir beaucoup de chance » ?'), [
          ['einen Kater haben'], ['Schwein haben', true], ['einen Vogel haben'], ['einen Bärenhunger haben']],
        aide('„Schwein haben“ heißt umgangssprachlich: Glück haben. „Einen Kater haben“ bedeutet Kopfschmerzen nach zu viel Alkohol, '
          + '„einen Vogel haben“ verrückt sein, „einen Bärenhunger haben“ sehr hungrig sein.',
          'avoir de la chance ; avoir la gueule de bois ; être fou ; avoir une faim de loup.')),
      ],
    }),
  ],
};

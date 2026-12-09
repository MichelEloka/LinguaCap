// Banque B2 · production orale (lot R6) : huit tâches enregistrées et corrigées sur la grille B2 : quatre exposés de quatre
// minutes suivis d’une question, quatre prises de position après une écoute (micro-trottoir, podcast, émission de radio).
// Sons de synthèse (Kerstin, Thorsten et leurs variantes) ; consignes en allemand, aide française repliée (aide(), [fr?]).
import { GRILLES, adapte, aide, image, lignes, paragraphes, pause, son, support } from '../../lib.mjs';

/** Bloc titré : intertitre allemand, son aide repliée, puis les lignes. */
const bloc = (titre, traduction, ...contenu) => lignes(titre, `[fr?] ${traduction}`, ...contenu);
const formules = (items) => items.map((item) => `• ${item}`);
const etapes = (items) => items.map(([de, fr], index) => `${index + 1}. ${aide(de, fr)}`);

const VORBEREITUNG = bloc('VORBEREITUNG', 'Préparation', ...etapes([
  ['Bereiten Sie sich etwa zehn Minuten vor: Überlegen Sie sich zu jedem Punkt zwei oder drei Stichpunkte.',
    'Préparez-vous une dizaine de minutes : deux ou trois mots-clés par point.'],
  ['Sprechen Sie frei und lesen Sie keinen ausformulierten Text ab.', 'Parlez librement, sans lire un texte rédigé.'],
  ['Hören Sie sich Ihre Aufnahme an und prüfen Sie sie mit der Checkliste.', 'Réécoutez votre enregistrement et vérifiez-le avec la liste.'],
]));

/** Exposé : situation, document éventuel, cinq parties, question à écouter avant l’enregistrement, formules, préparation. */
const vortrag = ({ situation, document = null, teile, frage, redemittel }) => paragraphes(
  bloc('SITUATION', 'La situation', aide(...situation)),
  document,
  bloc('IHR VORTRAG', 'Votre exposé', ...etapes(teile)),
  bloc('DIE FRAGE', 'La question', aide(`Hören Sie sich vor der Aufnahme die Frage von ${frage[0]} an. Beantworten Sie sie am Ende Ihres Vortrags in einigen Sätzen.`,
    `Écoutez la question de ${frage[1]} avant d’enregistrer. Répondez-y en quelques phrases à la fin de votre exposé.`)),
  bloc('REDEMITTEL', 'Formules utiles', ...formules(redemittel)),
  VORBEREITUNG,
);

/** Prise de position : situation, écoute, document éventuel, points à traiter, formules, préparation. */
const stellungnahme = ({ situation, document = null, teile, redemittel }) => paragraphes(
  bloc('SITUATION', 'La situation', aide(...situation)),
  document,
  bloc('IHRE STELLUNGNAHME', 'Votre prise de position', ...etapes(teile)),
  bloc('REDEMITTEL', 'Formules utiles', ...formules(redemittel)),
  VORBEREITUNG,
);

/** Listes de vérification communes, complétées d’un point propre à la tâche. */
const checklistVortrag = (point) => [
  aide('Einleitung mit Thema und Gliederung', 'Introduction avec le sujet et le plan'),
  aide('Alle fünf Teile, klar miteinander verbunden', 'Les cinq parties, bien enchaînées'),
  point,
  aide('Begründete Meinung mit Beispielen', 'Avis justifié, avec des exemples'),
  aide('Schluss und Antwort auf die Frage', 'Conclusion et réponse à la question'),
];
const checklistStellungnahme = (point) => [
  aide('Beide Meinungen kurz und genau wiedergegeben', 'Les deux avis résumés brièvement et fidèlement'),
  aide('Meine Position mit mindestens zwei Gründen', 'Ma position avec au moins deux raisons'),
  point,
  aide('Vergleich oder eigenes Beispiel', 'Comparaison ou exemple personnel'),
  aide('Vorschlag und kurzes Fazit', 'Proposition et brève conclusion'),
];
const criteresVortrag = adapte(GRILLES.b2.oral, { aufgabe: aide('Aufgabe: alle fünf Teile in etwa vier Minuten, begründete Meinung, Antwort auf die Frage',
  'Tâche : les cinq parties en quatre minutes environ, avis justifié, réponse à la question') });
const criteresStellungnahme = adapte(GRILLES.b2.oral, { aufgabe: aide('Aufgabe: Wiedergabe beider Meinungen, begründete Position, Vergleich, Vorschlag',
  'Tâche : les deux avis rapportés, position justifiée, comparaison, proposition') });

/** Graphique de l’exposé 6 : valeurs d’exemple, reprises en texte dans la description. */
const BILDSCHIRM = [['14 bis 19 Jahre', 3.5, 5.2], ['20 bis 39 Jahre', 3.1, 4.3], ['40 bis 59 Jahre', 2.4, 3.0], ['ab 60 Jahre', 2.0, 2.2]];
const stunden = (value) => `${String(value).replace('.', ',')} Std.`;

export default {
  type: 'oral',
  objective: 'S’exprimer à l’oral au niveau B2 : présenter un exposé structuré de quatre minutes et répondre à une question, '
    + 'rapporter deux avis entendus puis prendre position de façon argumentée et nuancée.',
  series: [
    {
      id: 'b2-x-oral-01', kind: 'mission', title: 'Vortrag: Noten in der Grundschule abschaffen?', tags: ['thema:bildung', 'gram:nominalisierung'],
      difficulty: 1, estimatedMinutes: 25,
      lesson: { description: vortrag({
        situation: ['In Ihrem Deutschkurs hält jede Person einen Vortrag von etwa vier Minuten. Ihr Thema: „Sollten Grundschulen auf Noten verzichten?“ Nach dem Vortrag stellt Ihnen die Kursleiterin, Frau Wendt, eine Frage.',
          'Dans votre cours d’allemand, chacun présente un exposé d’environ quatre minutes. Votre sujet : « Les écoles primaires devraient-elles renoncer aux notes ? » Ensuite, la professeure, Mme Wendt, vous pose une question.'],
        teile: [['Einleitung: Nennen Sie das Thema und stellen Sie die Gliederung vor.', 'Introduction : présentez le sujet et le plan.'],
          ['Beschreiben Sie, wie Leistungen in Ihrem Herkunftsland bewertet werden.', 'Décrivez comment les résultats sont évalués dans votre pays d’origine.'],
          ['Erläutern Sie Vor- und Nachteile von Noten für Kinder, Eltern und Lehrkräfte.', 'Exposez les avantages et inconvénients des notes pour les enfants, les parents et les enseignants.'],
          ['Nehmen Sie Stellung und begründen Sie Ihre Meinung mit Beispielen.', 'Prenez position et justifiez votre avis par des exemples.'],
          ['Schluss: Fassen Sie zusammen und bedanken Sie sich.', 'Conclusion : résumez et remerciez.']],
        frage: ['Frau Wendt', 'Mme Wendt'],
        redemittel: ['Ich spreche heute über die Frage, ob …', 'Mein Vortrag gliedert sich in drei Teile: Zunächst …, anschließend …, zum Schluss …',
          'In meinem Herkunftsland erfolgt die Bewertung in der Grundschule …', 'Für die Abschaffung der Noten spricht vor allem, dass …',
          'Gegen eine Abschaffung lässt sich einwenden, dass …', 'Damit komme ich zum Schluss: …'],
      }) },
      placements: [support('b2-x-oral-01-frage', { caption: 'Die Frage von Frau Wendt' })],
      mission: {
        oral: { prompt: aide('Halten Sie Ihren Vortrag (etwa vier Minuten) und folgen Sie den fünf Punkten. Beantworten Sie am Ende die Frage von Frau Wendt.',
          'Présentez votre exposé (environ quatre minutes) en suivant les cinq points, puis répondez à la question de Mme Wendt.'),
        maxSeconds: 300 },
        written: null,
        checklist: checklistVortrag(aide('Nominalisierungen: die Bewertung, die Abschaffung der Noten', 'Nominalisations : die Bewertung, die Abschaffung der Noten')),
        criteria: criteresVortrag,
      },
    },
    {
      id: 'b2-x-oral-02', kind: 'mission', title: 'Stellung nehmen: Tempo 30 in der ganzen Stadt?', tags: ['thema:umwelt', 'gram:konjunktiv1-redewiedergabe'],
      difficulty: 2, estimatedMinutes: 20,
      lesson: { description: stellungnahme({
        situation: ['Ihre Stadt prüft, ob künftig auf fast allen Straßen Tempo 30 gelten soll, um Lärm und Abgase zu verringern. Ein Lokalsender hat dazu eine Umfrage gemacht. Der Sender bittet seine Hörerinnen und Hörer, ihre Meinung als Sprachnachricht zu schicken.',
          'Votre ville étudie la limitation à 30 km/h sur presque toutes les rues pour réduire le bruit et les gaz d’échappement. Une radio locale a interrogé des passants et invite ses auditeurs à envoyer leur avis par message vocal.'],
        teile: [['Hören Sie die Umfrage und geben Sie die beiden Meinungen kurz wieder.', 'Écoutez le micro-trottoir et rapportez brièvement les deux avis.'],
          ['Nehmen Sie Stellung: Was spricht für Tempo 30, was dagegen?', 'Prenez position : qu’est-ce qui plaide pour et contre la limitation ?'],
          ['Vergleichen Sie mit der Situation in Ihrem Herkunftsland oder in Ihrer Stadt.', 'Comparez avec la situation dans votre pays ou votre ville.'],
          ['Schlagen Sie eine Lösung vor, die möglichst viele überzeugen könnte.', 'Proposez une solution qui pourrait convaincre le plus grand nombre.']],
        redemittel: ['Herr Vogt meint, er brauche für jede Fahrt länger.', 'Frau Brandl dagegen ist der Ansicht, langsamere Autos seien sicherer.',
          'Ich kann beide Seiten verstehen, halte aber … für überzeugender.', 'Entscheidend ist für mich, dass …',
          'Bei uns in … gilt in Wohngebieten …', 'Ein möglicher Kompromiss wäre, …'],
      }) },
      placements: [support('b2-x-oral-02-umfrage', { caption: 'Die Umfrage des Lokalsenders' })],
      mission: {
        oral: { prompt: aide('Nehmen Sie Ihre Sprachnachricht für den Sender auf (etwa zweieinhalb Minuten). Geben Sie die beiden Meinungen wieder, nehmen Sie begründet Stellung, vergleichen Sie und schlagen Sie eine Lösung vor.',
          'Enregistrez votre message pour la radio (environ deux minutes et demie) : les deux avis, votre position justifiée, une comparaison et une solution.'),
        maxSeconds: 180 },
        written: null,
        checklist: checklistStellungnahme(aide('Redewiedergabe im Konjunktiv I: er brauche, sie seien', 'Discours rapporté au subjonctif I : er brauche, sie seien')),
        criteria: criteresStellungnahme,
      },
    },
    {
      id: 'b2-x-oral-03', kind: 'mission', title: 'Stellung nehmen: nach Feierabend nicht erreichbar?', tags: ['thema:gesundheit', 'gram:adjektive-mit-praepositionen'],
      difficulty: 2, estimatedMinutes: 20,
      lesson: { description: stellungnahme({
        situation: ['Sie hören einen Podcast über Gesundheit am Arbeitsplatz. Es geht um die Frage, ob Firmen ihren Beschäftigten verbieten sollten, abends und am Wochenende dienstliche E-Mails zu lesen. Am Ende der Folge können Hörerinnen und Hörer eine Sprachnachricht schicken.',
          'Vous écoutez un podcast sur la santé au travail : les entreprises devraient-elles interdire à leurs salariés de lire leurs courriels professionnels le soir et le week-end ? À la fin de l’épisode, les auditeurs peuvent envoyer un message vocal.'],
        teile: [['Fassen Sie die Positionen von Frau Hartmann und Herrn Kowalski kurz zusammen.', 'Résumez brièvement les positions de Mme Hartmann et de M. Kowalski.'],
          ['Nehmen Sie Stellung und begründen Sie Ihre Meinung.', 'Prenez position et justifiez votre avis.'],
          ['Berichten Sie, wie Sie selbst Arbeit oder Studium und Freizeit trennen.', 'Racontez comment vous séparez vous-même travail ou études et temps libre.'],
          ['Schlagen Sie eine Regel vor, die an Ihrem Arbeitsplatz oder in Ihrer Ausbildung passen würde.', 'Proposez une règle adaptée à votre lieu de travail ou à votre formation.']],
        redemittel: ['Frau Hartmann ist davon überzeugt, dass ständige Erreichbarkeit krank macht.',
          'Herr Kowalski hält dagegen, jeder sei selbst für seine Grenzen verantwortlich.', 'Ich bin mir nicht sicher, ob man allen dieselbe Regel vorschreiben kann.',
          'Viele sind abhängig von ihrem Diensthandy, ohne es zu merken.', 'Ich persönlich bin froh über …',
          'Eine sinnvolle Regel wäre zum Beispiel, dass …'],
      }) },
      placements: [support('b2-x-oral-03-podcast', { caption: 'Der Ausschnitt aus dem Podcast' })],
      mission: {
        oral: { prompt: aide('Nehmen Sie Ihre Sprachnachricht für den Podcast auf (etwa zweieinhalb Minuten). Fassen Sie beide Positionen zusammen, nehmen Sie Stellung, berichten Sie von Ihren Erfahrungen und schlagen Sie eine Regel vor.',
          'Enregistrez votre message pour le podcast (environ deux minutes et demie) : les deux positions, votre avis, votre expérience et une règle.'),
        maxSeconds: 180 },
        written: null,
        checklist: checklistStellungnahme(aide('Adjektive mit Präposition: abhängig von, verantwortlich für, froh über', 'Adjectifs à préposition : abhängig von, verantwortlich für, froh über')),
        criteria: criteresStellungnahme,
      },
    },
    {
      id: 'b2-x-oral-04', kind: 'mission', title: 'Vortrag: Bürgerräte – sollen ausgeloste Menschen mitreden?', tags: ['thema:gesellschaft', 'gram:relativsaetze-wer-was'],
      difficulty: 2, estimatedMinutes: 25,
      lesson: { description: vortrag({
        situation: ['Die Stadt überlegt, einen Bürgerrat einzurichten: Vierzig zufällig ausgeloste Einwohnerinnen und Einwohner sollen Empfehlungen zur Verkehrsplanung erarbeiten. Im Stadtteilzentrum findet dazu ein Diskussionsabend statt. Sie halten den Einführungsvortrag. Danach stellt Ihnen der Moderator, Herr Brückner, eine Frage.',
          'La ville envisage de créer une assemblée citoyenne : quarante habitants tirés au sort formuleraient des recommandations sur les transports. Une soirée-débat a lieu au centre de quartier et vous présentez l’exposé d’ouverture. Ensuite, l’animateur, M. Brückner, vous pose une question.'],
        teile: [['Einleitung: Nennen Sie das Thema und stellen Sie die Gliederung vor.', 'Introduction : présentez le sujet et le plan.'],
          ['Erklären Sie, was ein Bürgerrat ist und wie er arbeitet.', 'Expliquez ce qu’est une assemblée citoyenne et comment elle fonctionne.'],
          ['Erläutern Sie Chancen und Grenzen dieses Modells.', 'Exposez les chances et les limites de ce modèle.'],
          ['Berichten Sie, wie sich Bürgerinnen und Bürger in Ihrem Herkunftsland beteiligen können.', 'Racontez comment les citoyens peuvent participer dans votre pays d’origine.'],
          ['Schluss: Sagen Sie Ihre Meinung und eröffnen Sie die Diskussion.', 'Conclusion : donnez votre avis et ouvrez le débat.']],
        frage: ['Herrn Brückner', 'M. Brückner'],
        redemittel: ['Ich möchte Ihnen heute ein Modell vorstellen, über das zurzeit viel gesprochen wird.',
          'Ein Bürgerrat ist ein Gremium, in dem ausgeloste Menschen gemeinsam Empfehlungen erarbeiten.',
          'Wer ausgelost wird, kann teilnehmen, muss aber nicht.', 'Was mich an diesem Modell überzeugt, ist …',
          'Einerseits …, andererseits …', 'Ich komme zum Schluss und freue mich auf die Diskussion.'],
      }) },
      placements: [support('b2-x-oral-04-frage', { caption: 'Die Frage von Herrn Brückner' })],
      mission: {
        oral: { prompt: aide('Halten Sie den Einführungsvortrag (etwa vier Minuten) und folgen Sie den fünf Punkten. Beantworten Sie am Ende die Frage von Herrn Brückner.',
          'Présentez l’exposé d’ouverture (environ quatre minutes) en suivant les cinq points, puis répondez à la question de M. Brückner.'),
        maxSeconds: 300 },
        written: null,
        checklist: checklistVortrag(aide('Relativsätze mit wer und was: Wer ausgelost wird, …', 'Relatives avec wer et was : Wer ausgelost wird, …')),
        criteria: criteresVortrag,
      },
    },
    {
      id: 'b2-x-oral-05', kind: 'mission', title: 'Stellung nehmen: eine Prämie für den Wohnungstausch?', tags: ['thema:wohnen', 'gram:partizipialattribut'],
      difficulty: 2, estimatedMinutes: 20,
      lesson: { description: stellungnahme({
        situation: ['Ihre Stadt hat ein neues Programm gestartet: Wer in einer Wohnung lebt, die für den eigenen Haushalt zu groß geworden ist, und in eine kleinere zieht, bekommt eine Umzugsprämie. Eine Radiosendung hat dazu Hörerinnen und Hörer befragt. Sie möchten sich ebenfalls mit einer Sprachnachricht äußern.',
          'Votre ville a lancé un programme : qui quitte un logement devenu trop grand pour son foyer et s’installe dans un plus petit reçoit une prime. Une émission de radio a interrogé des auditeurs ; vous voulez vous aussi donner votre avis par message vocal.'],
        document: bloc('DAS INFORMATIONSBLATT', 'La fiche d’information',
          'Umzugsprämie: Tauschen Sie Ihre Wohnung! · Wohnungsamt der Stadt',
          'Wer? Mieterinnen und Mieter mit mehr als 40 m² pro Person · Was? Umzug in eine kleinere Wohnung im selben Viertel',
          'Prämie: 2.000 Euro und Hilfe beim Umzug · Miete: pro Quadratmeter nicht höher als bisher',
          'Die frei werdenden Wohnungen werden an Familien vermietet.'),
        teile: [['Erklären Sie kurz das Programm der Stadt.', 'Expliquez brièvement le programme de la ville.'],
          ['Geben Sie die beiden Meinungen aus der Sendung wieder.', 'Rapportez les deux avis de l’émission.'],
          ['Nehmen Sie Stellung: Ist das Programm fair und sinnvoll?', 'Prenez position : le programme est-il juste et utile ?'],
          ['Nennen Sie weitere Ideen, wie Familien leichter eine passende Wohnung finden könnten.', 'Proposez d’autres idées pour que les familles trouvent plus facilement un logement adapté.']],
        redemittel: ['Die von der Stadt angebotene Prämie soll große Wohnungen für Familien frei machen.',
          'Frau Scholz will ihre seit vierzig Jahren bewohnte Wohnung nicht verlassen.', 'Herr Aksoy betont, dass niemand gezwungen werden soll.',
          'Ich halte das Programm grundsätzlich für sinnvoll, allerdings …', 'Man darf nicht unterschätzen, wie wichtig …',
          'Eine weitere Möglichkeit wäre, …'],
      }) },
      placements: [support('b2-x-oral-05-infoblatt', { caption: 'Das Informationsblatt der Stadt' }),
        support('b2-x-oral-05-sendung', { caption: 'Die Radiosendung' })],
      mission: {
        oral: { prompt: aide('Nehmen Sie Ihre Sprachnachricht für die Sendung auf (etwa zweieinhalb Minuten). Erklären Sie das Programm, geben Sie die beiden Meinungen wieder, nehmen Sie Stellung und nennen Sie weitere Ideen.',
          'Enregistrez votre message pour l’émission (environ deux minutes et demie) : le programme, les deux avis, votre position et d’autres idées.'),
        maxSeconds: 180 },
        written: null,
        checklist: checklistStellungnahme(aide('Partizipialattribute: die angebotene Prämie, die frei werdende Wohnung', 'Participes épithètes : die angebotene Prämie, die frei werdende Wohnung')),
        criteria: adapte(GRILLES.b2.oral, { aufgabe: aide('Aufgabe: Programm erklärt, beide Meinungen wiedergegeben, begründete Position, weitere Ideen',
          'Tâche : programme expliqué, deux avis rapportés, position justifiée, autres idées') }),
      },
    },
    {
      id: 'b2-x-oral-06', kind: 'mission', title: 'Vortrag mit Grafik: Bildschirmzeit in der Freizeit', tags: ['thema:medien', 'gram:nominalstil'],
      difficulty: 3, estimatedMinutes: 25,
      lesson: { description: vortrag({
        situation: ['Sie besuchen an der Volkshochschule ein Seminar zur Medienkompetenz. Alle Teilnehmenden stellen eine Grafik vor und sprechen etwa vier Minuten über das Thema. Danach stellt Ihnen die Seminarleiterin, Frau Lehmann, eine Frage.',
          'Vous suivez un séminaire sur l’éducation aux médias à l’université populaire. Chaque participant présente un graphique et parle environ quatre minutes du sujet. Ensuite, l’animatrice, Mme Lehmann, vous pose une question.'],
        document: bloc('DIE GRAFIK', 'Le graphique',
          'Bildschirmzeit in der Freizeit pro Tag, nach Altersgruppen (Beispielwerte, keine Statistik): vor fünf Jahren und heute',
          BILDSCHIRM.map(([gruppe, vorher, heute]) => `${gruppe}: ${stunden(vorher)} → ${stunden(heute)}`).join(' · ')),
        teile: [['Einleitung: Nennen Sie das Thema und stellen Sie die Gliederung vor.', 'Introduction : présentez le sujet et le plan.'],
          ['Beschreiben Sie die Grafik: Was fällt besonders auf?', 'Décrivez le graphique : qu’est-ce qui frappe le plus ?'],
          ['Nennen Sie mögliche Gründe für diese Entwicklung.', 'Avancez des raisons possibles de cette évolution.'],
          ['Erläutern Sie positive und negative Folgen und berichten Sie von Ihren eigenen Gewohnheiten.', 'Exposez les conséquences positives et négatives et parlez de vos propres habitudes.'],
          ['Schluss: Sagen Sie Ihre Meinung und geben Sie einen Tipp für einen bewussteren Umgang.', 'Conclusion : donnez votre avis et un conseil pour un usage plus réfléchi.']],
        frage: ['Frau Lehmann', 'Mme Lehmann'],
        redemittel: ['Die Grafik zeigt die tägliche Bildschirmzeit in der Freizeit, aufgeteilt nach Altersgruppen.',
          'Auffällig ist der starke Anstieg bei den Jugendlichen: von dreieinhalb auf über fünf Stunden.',
          'Bei den über Sechzigjährigen ist kaum eine Veränderung zu erkennen.', 'Ein Grund für diese Entwicklung dürfte … sein.',
          'Die Folgen reichen von … bis …', 'Abschließend möchte ich Ihnen einen Tipp geben: …'],
      }) },
      placements: [support('b2-x-oral-06-grafik', { caption: 'Die Grafik' }), support('b2-x-oral-06-frage', { caption: 'Die Frage von Frau Lehmann' })],
      mission: {
        oral: { prompt: aide('Halten Sie Ihren Vortrag (etwa vier Minuten): Beschreiben Sie die Grafik, erklären Sie die Entwicklung und folgen Sie den fünf Punkten. Beantworten Sie am Ende die Frage von Frau Lehmann.',
          'Présentez votre exposé (environ quatre minutes) : décrivez et expliquez le graphique en suivant les cinq points, puis répondez à la question de Mme Lehmann.'),
        maxSeconds: 300 },
        written: null,
        checklist: checklistVortrag(aide('Grafik genau beschrieben: der Anstieg, die Veränderung, im Vergleich zu', 'Graphique décrit précisément : der Anstieg, die Veränderung, im Vergleich zu')),
        criteria: adapte(GRILLES.b2.oral, { aufgabe: aide('Aufgabe: Grafik beschrieben und erklärt, Folgen, eigene Gewohnheiten, Meinung, Antwort auf die Frage',
          'Tâche : graphique décrit et expliqué, conséquences, habitudes, avis, réponse à la question') }),
      },
    },
    {
      id: 'b2-x-oral-07', kind: 'mission', title: 'Stellung nehmen: Bibliotheken auch sonntags öffnen?', tags: ['thema:kultur', 'gram:zustandspassiv'],
      difficulty: 3, estimatedMinutes: 20,
      lesson: { description: stellungnahme({
        situation: ['Ihre Stadtbibliothek ist sonntags geschlossen. Der Kulturausschuss diskutiert, ob sie künftig auch am Sonntag öffnen soll. Ein Lokalsender hat zwei Fachleute befragt. Sie schicken dem Sender Ihre Meinung als Sprachnachricht.',
          'Votre bibliothèque municipale est fermée le dimanche. La commission culturelle se demande si elle devrait ouvrir aussi ce jour-là. Une radio locale a interrogé deux spécialistes ; vous envoyez votre avis par message vocal.'],
        teile: [['Geben Sie die Meinungen von Frau Roth und Herrn Engel kurz wieder.', 'Rapportez brièvement les avis de Mme Roth et de M. Engel.'],
          ['Nehmen Sie Stellung und wägen Sie die Argumente ab.', 'Prenez position en pesant les arguments.'],
          ['Berichten Sie, welche Rolle Bibliotheken in Ihrem Leben oder in Ihrem Herkunftsland spielen.', 'Racontez quel rôle les bibliothèques jouent dans votre vie ou dans votre pays.'],
          ['Machen Sie einen Vorschlag, der beide Seiten berücksichtigt.', 'Faites une proposition qui tienne compte des deux parties.']],
        redemittel: ['Frau Roth zufolge könnte die Bibliothek sonntags ein Treffpunkt für alle sein.',
          'Herr Engel gibt zu bedenken, dass dann Beschäftigte am Wochenende arbeiten müssten.', 'Bisher ist die Bibliothek ausgerechnet dann geschlossen, wenn …',
          'Für mich überwiegen die Vorteile, sofern …', 'In meinem Herkunftsland sind Bibliotheken …',
          'Wie wäre es, wenn die Bibliothek nur nachmittags geöffnet wäre?'],
      }) },
      placements: [support('b2-x-oral-07-beitrag', { caption: 'Der Radiobeitrag' })],
      mission: {
        oral: { prompt: aide('Nehmen Sie Ihre Sprachnachricht für den Sender auf (etwa zweieinhalb Minuten). Geben Sie beide Meinungen wieder, wägen Sie ab, berichten Sie von Ihren Erfahrungen und machen Sie einen Vorschlag.',
          'Enregistrez votre message pour la radio (environ deux minutes et demie) : les deux avis, votre pesée des arguments, votre expérience et une proposition.'),
        maxSeconds: 180 },
        written: null,
        checklist: checklistStellungnahme(aide('Zustandspassiv: ist geschlossen, wäre geöffnet', 'Passif d’état : ist geschlossen, wäre geöffnet')),
        criteria: criteresStellungnahme,
      },
    },
    {
      id: 'b2-x-oral-08', kind: 'mission', title: 'Vortrag: Leihen statt kaufen?', tags: ['thema:wirtschaft', 'gram:indem-sodass'],
      difficulty: 3, estimatedMinutes: 25,
      lesson: { description: vortrag({
        situation: ['Ihr Betrieb veranstaltet eine Woche der Nachhaltigkeit. In der Mittagspause halten Kolleginnen und Kollegen kurze Vorträge. Ihr Thema: „Leihen statt kaufen – eine Idee mit Zukunft?“ Danach stellt Ihnen Ihr Kollege Herr Krämer eine Frage.',
          'Votre entreprise organise une semaine du développement durable ; à la pause de midi, des collègues présentent de courts exposés. Votre sujet : « Emprunter plutôt qu’acheter, une idée d’avenir ? » Ensuite, votre collègue M. Krämer vous pose une question.'],
        teile: [['Einleitung: Nennen Sie das Thema und stellen Sie die Gliederung vor.', 'Introduction : présentez le sujet et le plan.'],
          ['Stellen Sie Beispiele vor: Werkzeug, Kleidung, Autos oder Bücher leihen und tauschen.', 'Présentez des exemples : emprunter ou échanger des outils, des vêtements, des voitures, des livres.'],
          ['Erläutern Sie die Vorteile für Umwelt und Geldbeutel, aber auch die Grenzen.', 'Exposez les avantages pour l’environnement et le porte-monnaie, mais aussi les limites.'],
          ['Berichten Sie von eigenen Erfahrungen oder von der Situation in Ihrem Herkunftsland.', 'Parlez de votre expérience ou de la situation dans votre pays d’origine.'],
          ['Schluss: Sagen Sie Ihre Meinung und machen Sie einen Vorschlag für den Betrieb.', 'Conclusion : donnez votre avis et faites une proposition pour l’entreprise.']],
        frage: ['Herrn Krämer', 'M. Krämer'],
        redemittel: ['Indem man Dinge leiht, statt sie zu kaufen, spart man Geld und Ressourcen.',
          'Viele Geräte liegen die meiste Zeit ungenutzt im Keller, sodass sich ein Kauf kaum lohnt.', 'Das Angebot ist oft so klein, dass …',
          'Bei uns in … ist es üblich, …', 'Mein Vorschlag für unseren Betrieb wäre, …', 'Vielen Dank für Ihre Aufmerksamkeit. Ich freue mich auf Ihre Fragen.'],
      }) },
      placements: [support('b2-x-oral-08-frage', { caption: 'Die Frage von Herrn Krämer' })],
      mission: {
        oral: { prompt: aide('Halten Sie Ihren Vortrag (etwa vier Minuten) und folgen Sie den fünf Punkten. Beantworten Sie am Ende die Frage von Herrn Krämer.',
          'Présentez votre exposé (environ quatre minutes) en suivant les cinq points, puis répondez à la question de M. Krämer.'),
        maxSeconds: 300 },
        written: null,
        checklist: checklistVortrag(aide('Mittel und Folge: indem, sodass, so … dass', 'Moyen et conséquence : indem, sodass, so … dass')),
        criteria: criteresVortrag,
      },
    },
  ],
  media: [
    son('b2-x-oral-01-frage', 'La question de Mme Wendt', [
      ['frau', 'Vielen Dank für Ihren Vortrag! Angenommen, die Noten werden tatsächlich abgeschafft: Wie sollten Lehrkräfte den Eltern '
        + 'dann zeigen, wo ihr Kind steht?', 'Frau Wendt'],
    ]),
    son('b2-x-oral-02-umfrage', 'Le micro-trottoir de la radio locale', [
      ['sprecherin', 'Die Stadt prüft, ob künftig auf fast allen Straßen Tempo dreißig gelten soll. So sollen Lärm und Abgase sinken und '
        + 'die Straßen sicherer werden. Wir haben Passantinnen und Passanten gefragt, was sie davon halten.', 'Moderatorin'],
      pause(0.8),
      ['mann2', 'Ich fahre seit zwanzig Jahren Taxi. Wenn überall Tempo dreißig gilt, brauche ich für jede Fahrt länger, und am Ende zahlt '
        + 'die Kundschaft mehr. Außerdem stehen die Autos dann noch länger im Stau, und das ist auch nicht gut für die Luft.', 'Herr Vogt'],
      pause(0.8),
      ['frau3', 'Ich finde die Idee super. Meine Kinder fahren mit dem Rad zur Schule, und bei Tempo fünfzig habe ich jeden Tag Angst. '
        + 'Langsamere Autos sind leiser, und es passieren weniger schwere Unfälle.', 'Frau Brandl'],
    ]),
    son('b2-x-oral-03-podcast', 'L’extrait du podcast', [
      ['sprecher', 'Immer mehr Beschäftigte lesen auch abends und am Wochenende dienstliche E-Mails. Manche Firmen leiten deshalb nach '
        + 'Feierabend keine Nachrichten mehr weiter. Ist das eine gute Idee? Dazu zwei Stimmen.', 'Moderator'],
      pause(0.8),
      ['frau2', 'Ich bin Ärztin, und in meiner Praxis sehe ich immer mehr Menschen, die schlecht schlafen, weil sie abends noch ihre '
        + 'Mails lesen. Wer ständig erreichbar ist, kann sich nicht richtig erholen. Klare Regeln schützen die Gesundheit.', 'Frau Hartmann'],
      pause(0.8),
      ['mann3', 'Ein starres Verbot passt nicht zu jedem. In meiner kleinen Firma holen einige ihre Kinder nachmittags ab und arbeiten '
        + 'lieber abends weiter. Wichtig ist, dass jeder selbst für seine Grenzen verantwortlich ist.', 'Herr Kowalski'],
    ]),
    son('b2-x-oral-04-frage', 'La question de M. Brückner', [
      ['mann', 'Danke für Ihren Vortrag! Was passiert eigentlich, wenn der Gemeinderat die Empfehlungen des Bürgerrats einfach ignoriert? '
        + 'Wäre die ganze Arbeit dann nicht umsonst?', 'Herr Brückner'],
    ]),
    image('b2-x-oral-05-infoblatt', 'La fiche d’information sur la prime', 'Une fiche du service du logement : prime de 2 000 euros et aide '
      + 'au déménagement pour qui occupe plus de 40 m² par personne et emménage dans un logement plus petit du même quartier.', {
      layout: 'document', title: 'Umzugsprämie: Tauschen Sie Ihre Wohnung!', subtitle: 'Wohnungsamt der Stadt · Informationsblatt', icon: 'key',
      rows: [['Wer?', 'Mieterinnen und Mieter mit mehr als 40 m² pro Person'], ['Was?', 'Umzug in eine kleinere Wohnung im selben Viertel'],
        ['Prämie', '2.000 Euro und Hilfe beim Umzug'], ['Miete', 'pro Quadratmeter nicht höher als bisher']],
      lines: [{ text: 'Die frei werdenden Wohnungen werden an Familien vermietet.', icon: 'users' }],
    }),
    son('b2-x-oral-05-sendung', 'L’émission de radio', [
      ['sprecherin', 'Die Stadt zahlt eine Prämie, wenn Menschen aus einer großen Wohnung in eine kleinere ziehen. Was halten unsere '
        + 'Hörerinnen und Hörer davon?', 'Moderatorin'],
      pause(0.8),
      ['frau', 'Ich bin vierundsiebzig und wohne seit über vierzig Jahren in meiner Vierzimmerwohnung. Ja, für mich allein ist sie eigentlich '
        + 'zu groß. Aber hier habe ich meine Nachbarn, meinen Bäcker und meine Erinnerungen. Das kann man mit zweitausend Euro nicht bezahlen.',
      'Frau Scholz'],
      pause(0.8),
      ['mann3', 'Wir sind zu fünft in drei Zimmern, und seit zwei Jahren finden wir keine größere Wohnung. Natürlich soll niemand gezwungen '
        + 'werden. Aber wer freiwillig tauscht, hilft Familien wie uns enorm.', 'Herr Aksoy'],
    ]),
    image('b2-x-oral-06-grafik', 'Le graphique sur le temps d’écran', 'Un graphique en barres groupées : temps d’écran quotidien de loisir '
      + 'par tranche d’âge, il y a cinq ans et aujourd’hui ; forte hausse chez les 14-19 ans (de 3,5 à 5,2 heures), presque aucune après 60 ans.', {
      layout: 'chart', title: 'Bildschirmzeit in der Freizeit pro Tag', unit: 'Stunden', source: 'Beispielwerte, keine Statistik',
      series: ['vor fünf Jahren', 'heute'], bars: BILDSCHIRM.map(([label, vorher, heute]) => ({ label, values: [vorher, heute] })), highlight: 0,
    }),
    son('b2-x-oral-06-frage', 'La question de Mme Lehmann', [
      ['frau3', 'Vielen Dank! Eine Frage noch: Sollten Eltern die Bildschirmzeit ihrer Kinder begrenzen, und wenn ja, wie?', 'Frau Lehmann'],
    ]),
    son('b2-x-oral-07-beitrag', 'Le reportage de la radio locale', [
      ['sprecher', 'Soll die Stadtbibliothek künftig auch sonntags öffnen? Darüber berät der Kulturausschuss. Wir haben zwei Fachleute '
        + 'gefragt.', 'Moderator'],
      pause(0.8),
      ['frau2', 'Am Sonntag haben die meisten Menschen frei. Genau dann könnte die Bibliothek ein Treffpunkt für alle sein: für Familien, '
        + 'für Studierende, für ältere Menschen, die sonst allein zu Hause sitzen. Viele Städte in anderen Ländern machen das schon lange.',
      'Frau Roth'],
      pause(0.8),
      ['mann', 'Der Sonntag ist für die Beschäftigten ein wichtiger freier Tag. Wenn die Bibliothek sonntags geöffnet ist, müssen '
        + 'Kolleginnen und Kollegen am Wochenende arbeiten. Und ich fürchte, die Stadt will am Ende nur Personal sparen und Automaten '
        + 'einsetzen.', 'Herr Engel'],
    ]),
    son('b2-x-oral-08-frage', 'La question de M. Krämer', [
      ['mann2', 'Klingt überzeugend! Aber Hand aufs Herz: Würden Sie selbst auf ein eigenes Auto verzichten?', 'Herr Krämer'],
    ]),
  ],
};

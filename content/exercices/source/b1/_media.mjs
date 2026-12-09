// Banque B1 · ressources libres (lot M1, EVO-045) : trois textes adaptés de Wikinews en allemand (CC BY 2.5), ajoutés
// comme séries complètes de compréhension écrite après les douze textes originaux du lot R3 (b1-x-lect-13 à 15).
// Sources téléchargées dans resource-langue/libre/wikinews/ (hors dépôt, wikitexte de la révision citée) et inscrites au
// registre content/exercices/libre/registre.json (empreintes, révision, licence, modifications) ; la construction ajoute
// l'attribution à la fin du texte et aux crédits. Adaptation : faits et chiffres de la source conservés, phrases
// simplifiées pour le B1, aucun nom de personne, de marque ni de coordonnées. Questions et explications originales.
// Consignes en allemand simple avec la traduction ([fr]), explications en français.
import { C, bi, choice, lignes, niveau } from '../../lib.mjs';

const { richtigFalsch } = niveau('b1');

/** Stratégie de lecture commune aux trois articles (encadré exclu du décompte des mots). */
const strategie = (...extra) => lignes('STRATEGIE', '[fr] Stratégie',
  bi('Lesen Sie zuerst den Titel und den ersten Absatz: Worum geht es?', 'Lisez d’abord le titre et le premier paragraphe : de quoi s’agit-il ?'),
  bi('Lesen Sie dann eine Frage und suchen Sie die passende Stelle im Text.', 'Lisez ensuite une question et cherchez le passage qui y répond.'),
  ...extra);

/** Série de lecture ajoutée à la fin du module b1-x-lect. */
const serie = (activity) => ({ module: 'b1-x-lect', activity: { difficulty: 2, estimatedMinutes: 12, ...activity } });

export default [
  // 13 · Article : la Commission européenne et les sacs plastique (Wikinews, mai 2011)
  serie({
    id: 'b1-x-lect-13', title: 'Article : la fin du sac plastique ?', tags: ['thema:umwelt', 'gram:passiv'],
    credits: ['libre/wikinews/eu-plastiktuete.txt'],
    lesson: {
      description: lignes(C.lesen, '',
        strategie(bi('Achten Sie auf Zahlen: Wofür steht jede Zahl genau?', 'Attention aux nombres : à quoi correspond exactement chacun ?')), '',
        'Kommt das Aus für die Plastiktüte?', '',
        '(1) Im Mai 2011 hat die Europäische Kommission in Brüssel eine Online-Befragung gestartet. Alle Bürgerinnen und Bürger der EU, '
          + 'aber auch Firmen, die Verpackungen herstellen, konnten im Internet ihre Meinung sagen. Die Frage war: Was soll die EU gegen '
          + 'die vielen Plastiktüten tun?', '',
        '(2) Nach der Statistik benutzte damals jeder Mensch in der EU pro Jahr etwa 500 Plastiktüten. Die meisten Tüten wurden nur ein '
          + 'einziges Mal benutzt und landeten danach im Müll. Allein im Jahr 2008 wurden in Europa 3,4 Millionen Tonnen Plastik nur für Tragetaschen '
          + 'produziert.', '',
        '(3) Das ist ein Problem für die Umwelt, denn Plastik hält sehr lange. Auch wenn man eine alte Tüte schon lange nicht mehr erkennt, '
          + 'bleiben kleine Plastikteile im Boden und im Wasser. Die Kommission hat ausgerechnet, dass allein im Mittelmeer etwa 250 Milliarden '
          + 'kleine Plastikteile schwimmen. Zusammen wiegen sie rund 500 Tonnen. Die Kommission erklärte dazu: „Vor 50 Jahren kannte man '
          + 'Plastiktüten für den einmaligen Gebrauch praktisch nicht. Heute benutzen wir sie für ein paar Minuten, danach belasten sie '
          + 'jahrzehntelang unsere Umwelt.“', '',
        '(4) Ob es bald höhere Steuern auf Plastiktüten oder sogar ein Verbot geben würde, war damals noch offen. Das hing davon ab, ob sich '
          + 'die Mitgliedsstaaten der EU einigen konnten.', '',
        '(5) In Deutschland gab es schon eine Verordnung für Verpackungen: Die Firmen, die Plastiktüten herstellten, mussten für die '
          + 'Entsorgung und das Recycling bezahlen. Deshalb kostete eine Tüte im Geschäft bis zu 30 Cent. Das Ergebnis: In Deutschland '
          + 'benutzte jeder Mensch nur etwa 65 Tüten pro Jahr, also viel weniger als der Durchschnitt in der EU.'),
    },
    questions: [
      choice('q1', bi('Worum geht es in dem Text?', 'De quoi parle le texte ?'), [
        ['Die EU hat Plastiktüten in allen Ländern verboten.'],
        ['Die EU fragt, was man gegen Plastiktüten tun kann.', true],
        ['Deutschland will Plastiktüten teurer machen als andere.'],
      ], 'Le paragraphe 1 pose le sujet : la Commission lance une consultation en ligne (« Online-Befragung ») pour savoir quoi faire '
        + 'contre les sacs plastique. Aucune interdiction n’est décidée : « war damals noch offen » (paragraphe 4). En Allemagne, le prix '
        + 'existe déjà, ce n’est pas un projet.'),
      richtigFalsch('q2', 'Bei der Online-Befragung konnten auch Firmen ihre Meinung sagen.', 'richtig',
        'Vrai : « Alle Bürgerinnen und Bürger der EU, aber auch Firmen, die Verpackungen herstellen, konnten im Internet ihre Meinung '
          + 'sagen. » Les fabricants d’emballages étaient donc consultés eux aussi.', { troisieme: 'text' }),
      richtigFalsch('q3', 'Die meisten Plastiktüten wurden mehrmals benutzt.', 'falsch',
        'Faux : « Die meisten Tüten wurden nur ein einziges Mal benutzt » (paragraphe 2). Le passif « wurden … benutzt » décrit ce qui '
          + 'arrivait aux sacs : on ne les utilisait qu’une fois.', { troisieme: 'text' }),
      choice('q4', bi('Welche Aussage über die Zahlen im Text ist richtig?', 'Quelle affirmation sur les nombres du texte est juste ?'), [
        ['Ein Mensch in der EU benutzte pro Jahr etwa 500 Tüten.', true],
        ['Ein Mensch in Deutschland benutzte pro Jahr 500 Tüten.'],
        ['Im Mittelmeer schwimmen 500 Milliarden Plastikteile.'],
      ], 'Le nombre 500 apparaît deux fois : 500 sacs par personne et par an dans l’UE (paragraphe 2) et 500 tonnes, le poids total des '
        + 'particules en Méditerranée (paragraphe 3). Il y a 250 milliards de particules, et un Allemand n’utilise qu’environ 65 sacs par an.'),
      richtigFalsch('q5', 'Die meisten Deutschen nehmen zum Einkaufen eine eigene Tasche mit.', 'nicht',
        'Non mentionné : le texte explique pourquoi on utilise peu de sacs en Allemagne (ils coûtent jusqu’à 30 centimes), mais il ne dit '
          + 'rien sur des sacs personnels. Ne déduisez pas ce que le texte ne dit pas.', { troisieme: 'text' }),
      choice('q6', bi('Warum benutzte man in Deutschland weniger Tüten als im EU-Durchschnitt?', 'Pourquoi utilisait-on moins de sacs en Allemagne que la moyenne de l’UE ?'), [
        ['Weil die Geschäfte keine Plastiktüten mehr anboten.'],
        ['Weil Plastiktüten in Deutschland schon verboten waren.'],
        ['Weil die Tüten im Geschäft bis zu 30 Cent kosteten.', true],
      ], 'Paragraphe 5 : les fabricants paient pour l’élimination et le recyclage, « deshalb kostet eine Tüte im Geschäft bis zu 30 Cent ». '
        + '« Das Ergebnis » introduit la conséquence : environ 65 sacs par personne. Le texte ne parle ni d’interdiction ni de magasins sans sacs.'),
    ],
  }),

  // 14 · Reportage : un cabinet médical sur roues pour les sans-abri (Wikinews, février 2008)
  serie({
    id: 'b1-x-lect-14', title: 'Reportage : un cabinet médical sur roues', tags: ['thema:gesellschaft', 'thema:gesundheit'],
    credits: ['libre/wikinews/arzt-mobil.txt'],
    lesson: {
      description: lignes(C.lesen, '',
        strategie(bi('Suchen Sie im Text Wörter wie „deshalb“, „trotzdem“ und „weil“: Sie zeigen Gründe und Folgen.', 'Repérez « deshalb », « trotzdem » et « weil » : ils indiquent les causes et les conséquences.')), '',
        'Eine Arztpraxis auf Rädern', '',
        '(1) Viele obdachlose Menschen gehen nicht zum Arzt, obwohl sie krank sind. Sie haben oft offene Wunden an den Beinen, Probleme '
          + 'mit der Haut oder Läuse. Trotzdem gehen sie nicht in eine normale Praxis, weil sie sich schämen: Sie möchten ihren kranken '
          + 'Körper keinem Hausarzt zeigen. Ein kirchlicher Sozialverband in Nordrhein-Westfalen hatte deshalb eine Idee: Wenn die Menschen '
          + 'nicht zum Arzt kommen, fährt der Arzt eben zu den Menschen.', '',
        '(2) Im Oktober 2007 startete der Verband in der Stadt Witten sein Arzt-Mobil. Es fuhr regelmäßig zu den Orten, an denen sich '
          + 'Obdachlose aufhielten. Dort konnten sie sich untersuchen und behandeln lassen. Ab Februar 2008 sollte das Arzt-Mobil auch nach '
          + 'Hagen und in den Süden des Ennepe-Ruhr-Kreises fahren. Eine Beratungsstelle für Wohnungslose schätzte damals, dass allein im '
          + 'Süden des Kreises etwa 700 Menschen ohne Wohnung lebten.', '',
        '(3) Das Fahrzeug hat der Verband nicht selbst gekauft. Eine soziale Einrichtung aus Essen hatte einen neuen Wagen bekommen und '
          + 'hat ihren alten Kleinbus verschenkt. Er war schon 15 Jahre alt. Danach wurde er zu einem kleinen Behandlungszimmer umgebaut.', '',
        '(4) Trotzdem kostete das Projekt Geld: Versicherung, Benzin, Reparaturen und medizinisches Material kosteten zusammen etwa '
          + '10.000 Euro im Jahr. Dieses Geld sollte vor allem durch Spenden zusammenkommen.', '',
        '(5) Außerdem brauchte das Arzt-Mobil Menschen, die mitmachen. Der Verband suchte deshalb freiwillige Helfer, vor allem zwei '
          + 'Ärztinnen oder Ärzte und zwei medizinische Assistentinnen oder Assistenten. Wer helfen wollte, konnte sich direkt beim '
          + 'Verband melden.'),
    },
    questions: [
      choice('q1', bi('Was war das Ziel des Arzt-Mobils?', 'Quel était le but du cabinet médical mobile ?'), [
        ['Es sollte kranke Obdachlose schnell ins Krankenhaus bringen.'],
        ['Es sollte ärztliche Hilfe zu Menschen auf der Straße bringen.', true],
        ['Es sollte für obdachlose Menschen eine neue Wohnung finden.'],
      ], 'Paragraphes 1 et 2 : les sans-abri ne vont pas chez le médecin, donc le médecin vient à eux ; l’Arzt-Mobil allait là où ils se '
        + 'trouvaient (« zu den Orten, an denen sich Obdachlose aufhielten ») et on les y soignait. Le texte ne parle ni d’hôpital ni de logement.'),
      choice('q2', bi('Warum gehen viele Obdachlose nicht in eine normale Arztpraxis?', 'Pourquoi beaucoup de sans-abri ne vont-ils pas dans un cabinet ordinaire ?'), [
        ['Weil Arztpraxen keine Obdachlosen behandeln dürfen.'],
        ['Weil ein Besuch beim Hausarzt sehr viel Geld kostet.'],
        ['Weil sie sich schämen, ihren kranken Körper zu zeigen.', true],
      ], 'Paragraphe 1 : « weil sie sich schämen: Sie möchten ihren kranken Körper keinem Hausarzt zeigen ». Le texte ne parle ni '
        + 'd’interdiction ni du prix d’une consultation : ne répondez pas avec ce que vous imaginez.'),
      richtigFalsch('q3', 'Das Arzt-Mobil fuhr zuerst nur in Witten.', 'richtig',
        'Vrai : « Im Oktober 2007 startete der Verband in der Stadt Witten sein Arzt-Mobil » (paragraphe 2). Hagen et le sud du district '
          + 'devaient s’ajouter seulement à partir de février 2008 (« ab Februar 2008 sollte … auch … »).', { troisieme: 'text' }),
      richtigFalsch('q4', 'Der Verband hat für das Projekt einen neuen Kleinbus gekauft.', 'falsch',
        'Faux : « Das Fahrzeug hat der Verband nicht selbst gekauft. » C’est un minibus de 15 ans, offert par un organisme social d’Essen, '
          + 'puis transformé en salle de soins (paragraphe 3).', { troisieme: 'text' }),
      richtigFalsch('q5', 'Die meisten Obdachlosen in der Region sind Männer.', 'nicht',
        'Non mentionné : le texte donne seulement une estimation, environ 700 personnes sans logement dans le sud du district, sans dire '
          + 's’il s’agit surtout d’hommes ou de femmes.', { troisieme: 'text' }),
      choice('q6', bi('Wofür brauchte das Projekt etwa 10.000 Euro im Jahr?', 'À quoi servent les quelque 10 000 euros par an ?'), [
        ['Für Versicherung, Benzin, Reparaturen und Material.', true],
        ['Für den Lohn der Ärztinnen und Ärzte im Arzt-Mobil.'],
        ['Für den Kauf eines neuen Fahrzeugs in einigen Jahren.'],
      ], 'Paragraphe 4 : « Versicherung, Benzin, Reparaturen und medizinisches Material kosteten zusammen etwa 10.000 Euro im Jahr. » '
        + 'Les médecins recherchés sont des bénévoles (« freiwillige Helfer »), et le véhicule a été offert.'),
    ],
  }),

  // 15 · Article : soixante jours au lit pour la recherche spatiale (Wikinews, décembre 2004)
  serie({
    id: 'b1-x-lect-15', title: 'Article : soixante jours au lit pour la recherche', tags: ['thema:gesundheit', 'gram:praeteritum-perfekt'],
    credits: ['libre/wikinews/esa-liegestudie.txt'],
    lesson: {
      description: lignes(C.lesen, '',
        strategie(bi('Der Text erzählt im Präteritum: suchte, sollten, blieben, mussten.', 'Le texte raconte au prétérit : suchte, sollten, blieben, mussten.')), '',
        '60 Tage im Bett – für die Raumfahrt', '',
        '(1) Im Dezember 2004 suchte die Europäische Weltraumagentur Freiwillige für eine ungewöhnliche Studie: Frauen zwischen 25 und '
          + '40 Jahren sollten 60 Tage lang im Bett liegen. Die Studie sollte ab Ende Februar 2005 in Toulouse in Frankreich stattfinden. '
          + 'Die Europäer arbeiteten dabei mit Weltraumagenturen aus den USA, aus Frankreich und aus Kanada zusammen.', '',
        '(2) Warum liegt man für die Raumfahrt im Bett? Wer sehr lange liegt, verliert Muskeln und Knochenmasse, und auch Blutdruck und '
          + 'Herzschlag verändern sich. Ähnliches passiert bei Astronautinnen und Astronauten, die lange im Weltraum sind, zum Beispiel '
          + 'auf einem Flug zum Mars. Die Forscher wollten herausfinden, ob Ernährung und Sportübungen diese Veränderungen bremsen können, '
          + 'besonders bei Frauen.', '',
        '(3) Nicht jede Frau konnte mitmachen. Die Teilnehmerinnen durften nicht rauchen, mussten gesund sein und eine Reihe von '
          + 'psychologischen Tests bestehen. Denn die Studie ist nur sinnvoll, wenn alle bis zum Ende durchhalten.', '',
        '(4) Zwei Monate lang blieben die Frauen 24 Stunden am Tag in speziellen Betten. Das Kopfende war sechs Grad nach unten geneigt. '
          + 'Alles mussten sie im Liegen machen: essen, duschen und auch ihre Freizeit verbringen. Jede Teilnehmerin hatte einen Fernseher, '
          + 'einen Laptop mit Internet und ein Telefon. Immer zwei Frauen teilten sich ein Zimmer, und Krankenschwestern waren immer da, wenn '
          + 'jemand Hilfe brauchte. Die Organisatoren empfahlen, die Zeit mit geistigen Aktivitäten zu füllen.', '',
        '(5) Leicht war das nicht. Der Leiter des Forschungsinstituts warnte: Die ersten Tage können unangenehm sein, und manche Menschen '
          + 'bekommen am Anfang Kopf- oder Bauchschmerzen. Deshalb wurden die Frauen die ganze Zeit von Ärzten überwacht.', '',
        '(6) Die Forscher hofften, dass die Ergebnisse nicht nur der Raumfahrt helfen, sondern auch Menschen, die wegen einer Krankheit '
          + 'lange im Bett liegen müssen, und allen, die bei der Arbeit sehr viel sitzen.'),
    },
    questions: [
      choice('q1', bi('Was wollten die Forscher mit der Studie herausfinden?', 'Que voulaient découvrir les chercheurs avec cette étude ?'), [
        ['Ob Frauen besser schlafen, wenn das Bett geneigt ist.'],
        ['Wie viele Frauen zwei Monate im Bett bleiben möchten.'],
        ['Ob Essen und Sport den Körper beim Liegen schützen.', true],
      ], 'Paragraphe 2 : « Die Forscher wollten herausfinden, ob Ernährung und Sportübungen diese Veränderungen bremsen können » ; les '
        + 'changements sont la perte de muscles et d’os, la tension et le rythme cardiaque. Le lit incliné est un moyen de l’étude, pas sa question.'),
      richtigFalsch('q2', 'Auch Männer konnten sich für die Studie melden.', 'falsch',
        'Faux : l’agence cherchait des « Frauen zwischen 25 und 40 Jahren » (paragraphe 1), et l’étude voulait des résultats « besonders '
          + 'bei Frauen » (paragraphe 2).', { troisieme: 'text' }),
      choice('q3', bi('Warum mussten die Teilnehmerinnen psychologische Tests machen?', 'Pourquoi les participantes devaient-elles passer des tests psychologiques ?'), [
        ['Weil die Studie nur sinnvoll ist, wenn alle bis zum Ende bleiben.', true],
        ['Weil die Frauen später als Astronautinnen zum Mars fliegen sollten.'],
        ['Weil die Forscher vor allem Gefühle im Weltraum messen wollten.'],
      ], 'Paragraphe 3 : « Denn die Studie ist nur sinnvoll, wenn alle bis zum Ende durchhalten. » « Denn » donne la raison des tests. '
        + 'Le Mars n’est cité que comme exemple de long voyage (paragraphe 2) : les participantes ne partent pas dans l’espace.'),
      richtigFalsch('q4', 'Jede Teilnehmerin hatte einen Laptop mit Internet.', 'richtig',
        'Vrai : « Jede Teilnehmerin hatte einen Fernseher, einen Laptop mit Internet und ein Telefon » (paragraphe 4).', { troisieme: 'text' }),
      richtigFalsch('q5', 'Die Teilnehmerinnen bekamen für die Studie Geld.', 'nicht',
        'Non mentionné : le texte décrit les conditions (âge, santé, tests, chambre, matériel), mais ne dit pas si les participantes étaient '
          + 'payées. C’est plausible, mais le texte n’en dit rien.', { troisieme: 'text' }),
      choice('q6', bi('Wem sollen die Ergebnisse außerdem helfen?', 'À qui les résultats doivent-ils aussi servir ?'), [
        ['Ärzten, die in der Nacht im Krankenhaus arbeiten.'],
        ['Kranken, die lange im Bett liegen müssen.', true],
        ['Sportlerinnen, die nach einer Verletzung trainieren.'],
      ], 'Paragraphe 6 : les résultats doivent aussi aider « Menschen, die wegen einer Krankheit lange im Bett liegen müssen », et les '
        + 'personnes qui restent beaucoup assises au travail. Le texte ne parle ni du travail de nuit ni des sportives blessées.'),
    ],
  }),
];

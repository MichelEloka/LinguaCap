// Banque B1 · compréhension écrite (lot R3, EVO-045) : douze textes originaux de 200 à 400 mots (blog, courrier des
// lecteurs, courrier d'une gérance, article de conseils, enquête avec graphique, forum, avis aux voyageurs, magazine de
// consommateurs, presse locale, règlement communal, interview, programme culturel), six questions chacun : idée globale,
// détail, « Richtig / Falsch / Steht nicht im Text », titres et paragraphes, intention de l'auteur, inférence.
// Consignes et énoncés en allemand avec traduction ([fr]), explications en français.
// Les numéros b1-x-lect-13 et suivants sont réservés aux textes adaptés ajoutés par le lot M1 (_media.mjs).
import { bi, choice, fill, image, lignes, match, niveau, support } from '../../lib.mjs';

const { K, richtigFalsch } = niveau('b1');
const rfn = (id, statement, answer, explanation) => richtigFalsch(id, statement, answer, explanation, { troisieme: 'text' });

// Textes repris dans la description et dans les documents rendus.
/** Début d'un message du forum (phrases entières, 170 caractères au plus) pour l'image du fil. */
function forumExcerpt(text) {
  const sentences = text.match(/[^.!?]+[.!?]+/g) ?? [text];
  let excerpt = sentences[0].trim();
  for (const sentence of sentences.slice(1)) {
    if ((excerpt + sentence).length > 170) break;
    excerpt += sentence;
  }
  return excerpt.length < text.length ? `${excerpt} …` : excerpt;
}

const FORUM = [
  ['Tarek_B', 'Hallo zusammen! Ich bin 34, arbeite Vollzeit als Elektriker und überlege, neben dem Beruf ein Fernstudium in '
    + 'Elektrotechnik anzufangen. Meine Frau findet die Idee gut, aber wir haben zwei kleine Kinder. Ist das realistisch? Wie viele '
    + 'Stunden pro Woche muss man lernen? Und lohnt sich das am Ende wirklich? Danke für eure Erfahrungen!'],
  ['Miriam K.', 'Ich habe mein Fernstudium letztes Jahr abgeschlossen, nach viereinhalb Jahren statt drei. Ehrlich gesagt: Mit einem '
    + 'Vollzeitjob braucht man mindestens 15 Stunden pro Woche. Ich habe jeden Morgen vor der Arbeit gelernt, weil ich abends zu müde '
    + 'war. Geholfen hat mir auch eine Lerngruppe im Internet. Es war anstrengend, aber heute bin ich Teamleiterin und verdiene '
    + 'deutlich mehr.'],
  ['Uwe63', 'Ich rate eher ab, zumindest mit kleinen Kindern. Ich habe nach zwei Semestern aufgehört, weil ich meine Familie kaum noch '
    + 'gesehen habe. Vielleicht wäre eine kürzere Weiterbildung besser, zum Beispiel zum Meister. Die dauert neben dem Beruf etwa zwei '
    + 'Jahre, und oft gibt es dafür finanzielle Hilfe. Studieren kannst du später immer noch, wenn die Kinder größer sind.'],
  ['Sofia_R', 'Bevor du dich entscheidest, sprich unbedingt mit deinem Chef! Bei mir hat die Firma die Hälfte der Kosten übernommen, '
    + 'und vor Prüfungen habe ich ein paar Tage frei bekommen. Obwohl es oft stressig war, habe ich es nie bereut. Bei manchen '
    + 'Hochschulen kann man außerdem vier Wochen kostenlos testen.'],
];
const BAUPLAN = [['3. bis 7. Juni', 'Keller und Erdgeschoss'], ['10. bis 14. Juni', 'erster und zweiter Stock'],
  ['17. bis 21. Juni', 'dritter Stock und Dachgeschoss']];
const KULTURNACHT = [
  ['Stadtmuseum', '18–24 Uhr', 'Führungen „Unsere Stadt im Mittelalter“ zu jeder vollen Stunde, um 21 Uhr Vortrag über die alte Stadtmauer'],
  ['Theater am Fluss', '19 und 22 Uhr', 'Kurzstücke junger Autorinnen, je 45 Minuten; Platzkarten nur an der Abendkasse, die Plätze sind begrenzt'],
  ['Galerie Lichthof', '18–23 Uhr', 'Fotografien aus 50 Jahren Stadtgeschichte; um 20 Uhr spricht der Fotograf über seine Arbeit'],
  ['Musikschule', '18–21 Uhr', 'Instrumente ausprobieren für Kinder und Erwachsene, Mitmachkonzert um 20 Uhr'],
  ['Stadtbibliothek', '20–24 Uhr', '„Krimis bei Kerzenlicht“ – Lesungen im Halbdunkel, nicht für Kinder unter 14 Jahren'],
];

export default {
  type: 'lect',
  objective: 'Comprendre des textes de 200 à 400 mots (blog, courrier, article, forum, avis, règlement, interview) : idée '
    + 'principale, informations précises, opinions et intentions, distinguer ce que le texte dit de ce qu’il ne dit pas.',
  series: [
    // 01 · Blog : une année dans une nouvelle ville
    {
      id: 'b1-x-lect-01', title: 'Un blog : ma première année à Graz', tags: ['thema:neuanfang', 'gram:praeteritum-perfekt'], difficulty: 1,
      estimatedMinutes: 12,
      lesson: { description: lignes(K.lesen,
        bi('Situation: Daniela ist vor einem Jahr aus Portugal nach Österreich gezogen. In ihrem Blog erzählt sie von ihren Erfahrungen.',
          'Situation : Daniela s’est installée en Autriche il y a un an. Sur son blog, elle raconte son expérience.'), '',
        'EIN JAHR IN GRAZ – WAS ICH GELERNT HABE', '',
        'Vor genau einem Jahr bin ich mit zwei Koffern aus Porto nach Graz gekommen. Ich hatte eine Stelle als Ingenieurin in einer '
          + 'kleinen Firma gefunden, aber ich kannte niemanden in der Stadt. Mein Deutsch war damals ziemlich schlecht: Ich hatte nur '
          + 'einen Kurs von drei Monaten gemacht.', '',
        'Die ersten Wochen waren schwierig. Die Wohnungssuche dauerte länger, als ich gedacht hatte, deshalb wohnte ich zuerst in einem '
          + 'kleinen Zimmer bei einer älteren Dame. Frau Hofer war sehr streng: Nach zweiundzwanzig Uhr durfte ich nicht mehr duschen! '
          + 'Trotzdem bin ich ihr heute dankbar, denn sie hat jeden Abend mit mir Deutsch gesprochen und mir viele österreichische '
          + 'Wörter erklärt. Hier sagt man zum Beispiel „Paradeiser“ statt „Tomaten“.', '',
        'Bei der Arbeit war das Problem nicht die Sprache, sondern die Kultur. In meiner alten Firma in Porto haben sich alle geduzt, hier '
          + 'sagten die Kollegen am Anfang „Sie“ zu mir. Ich fand das zuerst ziemlich kalt. Heute weiß ich, dass es nur höflich ist: Nach zwei Monaten hat mir mein '
          + 'Chef das Du angeboten, und seitdem ist alles viel lockerer.', '',
        'Freunde zu finden war nicht leicht. Geholfen hat mir am Ende ein Chor. Ich singe nicht besonders gut, aber dort trifft man jede '
          + 'Woche die gleichen Leute, und nach der Probe gehen wir oft zusammen etwas trinken.', '',
        'Mein Tipp für alle, die neu in einer Stadt sind: Sucht euch ein Hobby mit festen Terminen, zum Beispiel in einem Verein oder einem '
          + 'Kurs. Ein einziges Fest oder ein '
          + 'Abend in einer Bar reicht nicht, um Leute wirklich kennenzulernen. Und habt Geduld, mit euch selbst und mit der neuen Sprache.') },
      questions: [
        choice('q1', bi('Worum geht es in dem Text vor allem?', 'De quoi parle surtout le texte ?'), [
          ['Um die Probleme bei der Wohnungssuche in Österreich.'], ['Um Unterschiede zwischen dem Deutsch in Österreich und in Deutschland.'],
          ['Um das erste Jahr einer Frau in einer neuen Stadt.', true]],
        'Daniela fait le bilan de sa première année à Graz : logement, travail, amis, avec un conseil final. Le logement et les mots '
          + 'autrichiens ne sont que des parties du texte.'),
        rfn('q2', 'Daniela hatte schon vor ihrer Ankunft in Graz eine Arbeitsstelle.', 'richtig', '« Ich hatte eine Stelle als Ingenieurin '
          + '… gefunden » : le plus-que-parfait montre que le poste était trouvé avant son arrivée.'),
        choice('q3', bi('Warum ist Daniela Frau Hofer heute dankbar?', 'Pourquoi Daniela est-elle aujourd’hui reconnaissante envers Mme Hofer ?'), [
          ['Weil sie jeden Abend mit ihr Deutsch gesprochen hat.', true], ['Weil sie ihr eine günstige Wohnung gesucht hat.'],
          ['Weil sie ihr abends das Duschen erlaubt hat.']],
        '« Trotzdem bin ich ihr heute dankbar, denn sie hat jeden Abend mit mir Deutsch gesprochen » : denn donne la raison. Au '
          + 'contraire, Mme Hofer interdisait de se doucher après 22 heures.'),
        rfn('q4', 'In Danielas Firma in Graz duzen sich alle Kollegen vom ersten Tag an.', 'falsch', '« … hier sagten die Kollegen am Anfang '
          + '„Sie“ zu mir » : au début, on la vouvoyait. Le chef a proposé le tutoiement (das Du anbieten) seulement après deux mois.'),
        rfn('q5', 'Im Chor hat Daniela auch andere Portugiesen kennengelernt.', 'nicht', 'Daniela dit qu’on y retrouve chaque semaine les '
          + 'mêmes personnes, mais elle ne dit rien de leur nationalité : l’information n’est pas dans le texte.'),
        choice('q6', bi('Was möchte die Autorin mit dem letzten Absatz erreichen?', 'Que veut obtenir l’autrice avec le dernier paragraphe ?'), [
          ['Sie möchte andere Neuankömmlinge zu einem Fest einladen.'], ['Sie möchte erklären, warum sie nach Portugal zurückgeht.'],
          ['Sie möchte zeigen, dass Bars der beste Ort für Kontakte sind.'], ['Sie möchte Menschen in ihrer Lage praktische Tipps geben.', true]],
        'Le paragraphe commence par « Mein Tipp für alle, die neu in einer Stadt sind » : elle conseille un loisir régulier et de la '
          + 'patience. Elle dit au contraire qu’une soirée dans un bar ne suffit pas.'),
      ],
    },

    // 02 · Courrier des lecteurs et réponse d'une conseillère
    {
      id: 'b1-x-lect-02', title: 'Courrier des lecteurs : une amitié qui change', tags: ['thema:beziehungen', 'gram:reflexive-verben'],
      difficulty: 2, estimatedMinutes: 13,
      lesson: { description: lignes(K.lesen,
        bi('Situation: In einer Zeitschrift beantwortet eine Psychologin Briefe von Leserinnen und Lesern.',
          'Situation : dans un magazine, une psychologue répond aux lettres des lecteurs.'), '',
        'SEIT IHRER HOCHZEIT MELDET SICH MEINE BESTE FREUNDIN KAUM NOCH', '',
        'Liebe Frau Brückner,',
        'ich kenne meine Freundin Nina seit der Grundschule. Wir haben zusammen Abitur gemacht, sind zusammen nach Hamburg gezogen und '
          + 'haben drei Jahre in einer WG gewohnt. Seit sie vor einem Jahr geheiratet hat, hat sich alles verändert. Früher haben wir fast '
          + 'jeden Tag telefoniert, heute antwortet sie auf meine Nachrichten oft erst nach Tagen. Letzten Monat hatte ich Geburtstag, '
          + 'und sie hat mir nur eine kurze Nachricht geschickt. Ich ärgere mich darüber, aber ich bin auch traurig. Soll ich ihr sagen, '
          + 'dass sie mich verletzt hat, oder mache ich dann alles noch schlimmer?',
        'Jana, 29', '',
        'Liebe Jana,',
        'ich kann gut verstehen, dass Sie enttäuscht sind. Eine so lange Freundschaft ist etwas sehr Wertvolles. Trotzdem ist es ganz '
          + 'normal, dass sich Freundschaften verändern, wenn sich das Leben eines Menschen verändert. Eine Heirat, ein neuer Job oder ein '
          + 'Kind kosten viel Zeit und Energie. Das bedeutet nicht unbedingt, dass Nina Sie weniger mag.',
        'Ich rate Ihnen, offen mit ihr zu sprechen, aber nicht per Nachricht, sondern bei einem Treffen. Machen Sie ihr keine Vorwürfe, '
          + 'sondern erzählen Sie von Ihren Gefühlen: „Ich vermisse dich“ klingt ganz anders als „Du meldest dich nie“. Fragen Sie sie '
          + 'auch, wie es ihr geht. Vielleicht hat sie selbst Sorgen, von denen Sie nichts wissen.',
        'Und noch etwas: Warten Sie nicht nur darauf, dass Nina sich meldet. Pflegen Sie auch Ihre anderen Kontakte. Dann hängt Ihr '
          + 'Glück nicht von einer einzigen Person ab.',
        'Herzliche Grüße, Ihre Karin Brückner') },
      questions: [
        choice('q1', bi('Warum schreibt Jana an Frau Brückner?', 'Pourquoi Jana écrit-elle à Mme Brückner ?'), [
          ['Ihre beste Freundin hat seit der Hochzeit wenig Zeit für sie.', true], ['Sie hat Streit mit ihrem Mann und sucht Hilfe.'],
          ['Sie möchte wissen, wie man eine Hochzeit organisiert.']],
        'Le titre résume le problème : depuis son mariage, la meilleure amie de Jana « meldet sich kaum noch » (ne donne presque plus '
          + 'de nouvelles). C’est Nina qui s’est mariée, pas Jana.'),
        rfn('q2', 'Jana und Nina haben früher zusammen gewohnt.', 'richtig', '« … und haben drei Jahre in einer WG gewohnt » : elles ont '
          + 'partagé un appartement pendant trois ans à Hambourg.'),
        rfn('q3', 'Nina hat Janas Geburtstag ganz vergessen.', 'falsch', 'Nina n’a pas oublié l’anniversaire : « sie hat mir nur eine kurze '
          + 'Nachricht geschickt ». Jana est déçue que ce soit seulement un court message.'),
        choice('q4', bi('Was rät Frau Brückner?', 'Que conseille Mme Brückner ?'), [
          ['Jana soll Nina eine lange Nachricht schreiben.'], ['Jana soll Nina eine Zeit lang nicht kontaktieren.'],
          ['Jana soll Nina treffen und von ihren Gefühlen erzählen.', true]],
        '« Ich rate Ihnen, offen mit ihr zu sprechen, aber nicht per Nachricht, sondern bei einem Treffen » et « erzählen Sie von Ihren '
          + 'Gefühlen ». Elle déconseille justement le message écrit.'),
        choice('q5', bi('Warum nennt Frau Brückner das Beispiel „Ich vermisse dich“?', 'Pourquoi Mme Brückner donne-t-elle l’exemple « Ich vermisse dich » ?'), [
          ['Um zu zeigen, dass Jana zu viele Nachrichten schreibt.'], ['Um zu zeigen, wie man ohne Vorwürfe über Gefühle spricht.', true],
          ['Um zu erklären, wie sich Jana entschuldigen soll.']],
        'La phrase précédente dit « Machen Sie ihr keine Vorwürfe, sondern erzählen Sie von Ihren Gefühlen ». « Je te manque » parle '
          + 'de soi ; « Du meldest dich nie » est un reproche.'),
        choice('q6', bi('Welche Meinung vertritt Frau Brückner insgesamt?', 'Quelle opinion Mme Brückner défend-elle dans l’ensemble ?'), [
          ['Nina hat keine Lust mehr auf diese Freundschaft.'], ['Jana sollte nach dieser Enttäuschung neue Freunde suchen.'],
          ['Verheiratete Menschen haben keine Zeit für Freunde.'], ['Freundschaften ändern sich, aber man kann darüber sprechen.', true]],
        'Pour elle, il est « ganz normal, dass sich Freundschaften verändern », et elle conseille d’en parler. Elle conseille aussi '
          + 'd’entretenir d’autres amitiés, mais en plus, pas à la place de Nina.'),
      ],
    },

    // 03 · Courrier de la gérance : travaux dans l'immeuble (passif)
    {
      id: 'b1-x-lect-03', title: 'Un courrier de la gérance : des travaux', tags: ['thema:wohnen', 'gram:passiv'], difficulty: 2,
      estimatedMinutes: 12,
      lesson: { description: lignes(K.lesen,
        bi('Situation: Alle Mieter im Haus haben diesen Brief von der Hausverwaltung bekommen.',
          'Situation : tous les locataires de l’immeuble ont reçu cette lettre de la gérance.'), '',
        'INFORMATION ZUR ERNEUERUNG DER WASSERLEITUNGEN', '',
        'Sehr geehrte Mieterinnen und Mieter der Ahornstraße 5,',
        'wie wir Ihnen schon im Frühjahr angekündigt haben, werden in unserem Haus ab Montag, dem 3. Juni, die alten Wasserleitungen '
          + 'erneuert. Die Leitungen sind über sechzig Jahre alt, und in den letzten Monaten gab es mehrere Wasserschäden.',
        'Die Arbeiten dauern voraussichtlich drei Wochen und werden in drei Abschnitten durchgeführt:',
        ...BAUPLAN.map(([when, where]) => `• ${when}: ${where}`),
        'In der Woche, in der Ihre Wohnung an der Reihe ist, wird das Wasser jeweils von 8 bis 16 Uhr abgestellt. Am Abend und am '
          + 'Wochenende haben Sie normal Wasser. Bitte füllen Sie morgens einige Flaschen mit Trinkwasser ab.',
        'Damit die Handwerker in Ihr Bad und Ihre Küche kommen können, muss in dieser Woche jemand zu Hause sein, oder Sie geben uns einen '
          + 'Schlüssel. Die Schlüssel können bis zum 31. Mai bei Herrn Wolf, unserem Hausmeister, abgegeben werden (Erdgeschoss links, '
          + 'Montag bis Freitag von 7 bis 9 Uhr).',
        'Während der Arbeiten kann es laut werden, und es wird Staub geben. Die Firma schützt Ihre Möbel mit Folie. Kleine Schränke im Bad '
          + 'sollten Sie vorher ausräumen.',
        'Als Ausgleich für die Unannehmlichkeiten wird Ihre Miete im Juni um zehn Prozent reduziert. Bei Fragen erreichen Sie uns telefonisch '
          + 'von Montag bis Donnerstag zwischen 9 und 12 Uhr.',
        'Mit freundlichen Grüßen',
        'Ihre Hausverwaltung Kessler') },
      questions: [
        choice('q1', bi('Was ist das Ziel dieses Briefes?', 'Quel est le but de cette lettre ?'), [
          ['Die Mieter zu einer Versammlung über die Leitungen einladen.'], ['Die Mieter um Hilfe bei den Reparaturen im Keller bitten.'],
          ['Die Mieter über Bauarbeiten im Haus und ihre Folgen informieren.', true]],
        'La lettre annonce le remplacement des conduites d’eau et explique ce que cela change pour les locataires : coupures d’eau, '
          + 'clés, bruit, réduction de loyer. Il n’y a ni réunion ni demande d’aide.'),
        choice('q2', bi('Frau Ilić wohnt im zweiten Stock. Wann hat sie tagsüber kein Wasser?', 'Mme Ilić habite au deuxième étage. Quand n’a-t-elle pas d’eau dans la journée ?'), [
          ['Vom 3. bis 7. Juni, von 8 bis 16 Uhr'], ['Vom 10. bis 14. Juni, von 8 bis 16 Uhr', true], ['Vom 17. bis 21. Juni, den ganzen Tag'],
          ['Vom 10. bis 14. Juni, auch am Abend']],
        'Le deuxième étage est traité « 10. bis 14. Juni : erster und zweiter Stock », et l’eau est coupée « jeweils von 8 bis 16 Uhr ». '
          + 'Le soir, l’eau revient normalement.'),
        rfn('q3', 'Am Wochenende haben die Mieter normal Wasser.', 'richtig', '« Am Abend und am Wochenende haben Sie normal Wasser » : l’eau '
          + 'n’est coupée qu’en semaine, de 8 h à 16 h.'),
        rfn('q4', 'Wer tagsüber arbeitet, muss sich in dieser Woche Urlaub nehmen.', 'falsch', 'Il y a une autre solution : laisser une clé '
          + 'au concierge (« oder Sie geben uns einen Schlüssel ») jusqu’au 31 mai.'),
        rfn('q5', 'Die Firma putzt nach den Arbeiten alle Wohnungen.', 'nicht', 'La lettre parle de bruit, de poussière et de bâches pour '
          + 'protéger les meubles, mais pas d’un nettoyage après les travaux.'),
        choice('q6', bi('Was bekommen die Mieter als Ausgleich?', 'Que reçoivent les locataires en compensation ?'), [
          ['Zehn Prozent weniger Miete im Juni', true], ['Eine kostenlose Reinigung der Wohnung'], ['Einen Monat ohne Miete']],
        '« Als Ausgleich … wird Ihre Miete im Juni um zehn Prozent reduziert » : le loyer de juin baisse de 10 %. C’est un passif : '
          + 'wird … reduziert.'),
      ],
      placements: [support('b1-x-lect-03-hausverwaltung', { caption: 'Brief der Hausverwaltung' })],
    },

    // 04 · Article de conseils : l'entretien d'embauche (titres et paragraphes)
    {
      id: 'b1-x-lect-04', title: 'Des conseils pour l’entretien d’embauche', tags: ['thema:arbeit', 'gram:sollte-ratschlag'], difficulty: 2,
      estimatedMinutes: 13,
      lesson: { description: lignes(K.lesen,
        bi('Situation: Sie haben bald ein Vorstellungsgespräch und lesen dazu einen Ratgeber in einer Zeitschrift.',
          'Situation : vous avez bientôt un entretien d’embauche et vous lisez des conseils dans un magazine.'), '',
        'SO GELINGT IHR VORSTELLUNGSGESPRÄCH', '',
        'Eine Einladung zum Vorstellungsgespräch ist schon ein Erfolg: Ihre Bewerbung hat überzeugt. Jetzt kommt es darauf an, auch '
          + 'persönlich einen guten Eindruck zu machen. Die Karriereberaterin Sabine Krull hat für uns die wichtigsten Tipps gesammelt.', '',
        '(A) „Viele Bewerber lesen die Internetseite der Firma erst am Abend vorher“, erzählt Krull. „Das ist zu spät.“ Wer weiß, was die '
          + 'Firma herstellt, wer die Kunden sind und welche Pläne es gibt, kann bessere Fragen stellen und zeigt echtes Interesse.', '',
        '(B) Fast immer kommt die Frage nach den eigenen Stärken und Schwächen. Hier sollte man ehrlich sein, aber nicht naiv. Eine gute '
          + 'Antwort nennt eine echte Schwäche und erklärt, was man dagegen tut: „Ich bin manchmal ungeduldig, deshalb plane ich meine '
          + 'Projekte heute genauer.“', '',
        '(C) Pünktlichkeit ist selbstverständlich, aber zu früh zu kommen ist auch nicht ideal. Zehn Minuten vorher am Empfang zu sein, '
          + 'reicht völlig. Wer den Weg nicht kennt, sollte ihn am Tag vorher einmal ausprobieren.', '',
        '(D) Am Ende des Gesprächs fragen die meisten Personalchefs: „Haben Sie noch Fragen?“ Wer jetzt „Nein“ sagt, verschenkt eine '
          + 'Chance. Fragen Sie zum Beispiel, wie die Einarbeitung aussieht oder wie ein typischer Arbeitstag im Team abläuft. Nach dem '
          + 'Gehalt fragt man besser erst im zweiten Gespräch.', '',
        '(E) Und wenn es trotzdem nicht klappt? „Dann bitten Sie freundlich um eine Rückmeldung“, rät Krull. „Viele Firmen erklären gern, '
          + 'warum sie sich für jemand anderen entschieden haben. Daraus lernt man am meisten.“') },
      questions: [
        match('q1', bi('Welche Überschrift passt zu welchem Absatz? Ordnen Sie zu.', 'Quel titre convient à quel paragraphe ? Associez.'), [
          ['Absatz A', 'Sich gut über die Firma informieren'], ['Absatz B', 'Ehrlich über Schwächen sprechen'],
          ['Absatz C', 'Zur richtigen Zeit da sein'], ['Absatz D', 'Selbst Fragen stellen'], ['Absatz E', 'Aus einer Absage lernen']],
        'A : bien connaître l’entreprise ; B : la question des points faibles ; C : la ponctualité (dix minutes avant) ; D : les '
          + 'questions du candidat à la fin ; E : demander un retour après un refus (die Absage).'),
        rfn('q2', 'Laut Frau Krull reicht es, die Internetseite der Firma am Abend vor dem Gespräch zu lesen.', 'falsch', 'Krull dit '
          + 'justement que beaucoup de candidats le font et ajoute « Das ist zu spät » : c’est trop tard.'),
        choice('q3', bi('Wie sollte man auf die Frage nach den Schwächen antworten?', 'Comment faut-il répondre à la question sur les points faibles ?'), [
          ['Man sagt, dass man eigentlich keine Schwächen hat.'], ['Man nennt eine echte Schwäche und sagt, was man dagegen tut.', true],
          ['Man spricht lieber nur über seine Stärken.']],
        '« Eine gute Antwort nennt eine echte Schwäche und erklärt, was man dagegen tut ». sollte exprime le conseil : « Hier sollte man '
          + 'ehrlich sein, aber nicht naiv ».'),
        rfn('q4', 'Man sollte etwa zehn Minuten vor dem Termin ankommen.', 'richtig', '« Zehn Minuten vorher am Empfang zu sein, reicht '
          + 'völlig » : arriver trop tôt n’est pas idéal non plus.'),
        choice('q5', bi('Welche Frage stellt man im ersten Gespräch besser noch nicht?', 'Quelle question vaut-il mieux ne pas encore poser au premier entretien ?'), [
          ['Wie sieht ein typischer Arbeitstag aus?'], ['Wie läuft die Einarbeitung ab?'], ['Wie viel verdient man in dieser Position?', true],
          ['Mit wem arbeite ich im Team zusammen?']],
        '« Nach dem Gehalt fragt man besser erst im zweiten Gespräch » : das Gehalt, le salaire. Les autres questions sont justement '
          + 'conseillées dans le paragraphe D.'),
        rfn('q6', 'Frau Krull hat früher selbst als Personalchefin gearbeitet.', 'nicht', 'Le texte la présente seulement comme « Karriereberaterin » '
          + '(conseillère de carrière) ; son passé professionnel n’est pas mentionné.'),
      ],
    },

    // 05 · Enquête avec graphique : les jeunes et l'activité physique
    {
      id: 'b1-x-lect-05', title: 'Une enquête : les jeunes bougent-ils assez ?', tags: ['thema:gesundheit', 'gram:je-desto'], difficulty: 3,
      estimatedMinutes: 13,
      lesson: { description: lignes(K.lesen,
        bi('Situation: Eine Lokalzeitung berichtet über ein Schulprojekt. Sehen Sie sich auch die Grafik an.',
          'Situation : un journal local présente un projet scolaire. Regardez aussi le graphique.'), '',
        'BEWEGEN SICH JUGENDLICHE ZU WENIG?', '',
        'Eine Stunde Bewegung am Tag: Das empfehlen Ärztinnen und Ärzte für Kinder und Jugendliche. Doch wie viele schaffen das wirklich? '
          + 'Schülerinnen und Schüler einer Gesamtschule in Kiel wollten es genau wissen. Im Rahmen eines Projekts haben sie 600 '
          + 'Jugendliche zwischen 11 und 17 Jahren an ihrer Schule und an drei Nachbarschulen befragt.', '',
        'Das Ergebnis: Nur 28 Prozent der Befragten bewegen sich an jedem Tag mindestens eine Stunde. Bei den 11- bis 13-Jährigen sind es '
          + 'noch 41 Prozent, bei den 14- bis 15-Jährigen 25 Prozent und bei den 16- bis 17-Jährigen nur noch 17 Prozent. Je älter die '
          + 'Jugendlichen werden, desto weniger bewegen sie sich also.', '',
        'Als Gründe nannten die älteren Schüler vor allem Zeitmangel: Sie haben mehr Unterricht, mehr Hausaufgaben und oft schon einen '
          + 'Nebenjob. Viele hören außerdem mit ihrem Vereinssport auf, weil Training und Schule schwer zusammenpassen. Fast die Hälfte '
          + 'sagte, sie würde gern mehr Sport machen, wenn es mehr Angebote am späten Abend gäbe.', '',
        'Überrascht hat die Projektgruppe ein anderes Ergebnis: Wer mit dem Fahrrad zur Schule fährt, erreicht die empfohlene Stunde viel '
          + 'häufiger als Jugendliche, die mit dem Bus oder dem Auto kommen. „Der Schulweg ist eine einfache Möglichkeit, jeden Tag aktiv '
          + 'zu sein“, sagt die Lehrerin Marion Thiel, die das Projekt betreut hat. Die Schule will deshalb mehr sichere Fahrradständer '
          + 'aufstellen und im Herbst eine Fahrradwoche organisieren. Die Ergebnisse wurden auch dem Stadtrat vorgestellt, der nun über neue '
          + 'Radwege in der Nähe der Schulen diskutiert.') },
      questions: [
        choice('q1', bi('Wer hat die Befragung durchgeführt?', 'Qui a mené l’enquête ?'), [
          ['Eine Gruppe von Kinderärztinnen und -ärzten.'], ['Der Stadtrat und mehrere Sportvereine.'],
          ['Schülerinnen und Schüler im Rahmen eines Projekts.', true]],
        '« Schülerinnen und Schüler einer Gesamtschule in Kiel … haben … befragt » : ce sont des élèves, dans le cadre d’un projet. '
          + 'Les médecins donnent seulement la recommandation d’une heure par jour.'),
        choice('q2', bi('Wie viel Prozent der 14- bis 15-Jährigen bewegen sich jeden Tag mindestens eine Stunde?',
          'Quel pourcentage des 14-15 ans bouge au moins une heure par jour ?'), [['41 Prozent'], ['28 Prozent'], ['17 Prozent'], ['25 Prozent', true]],
        'Le texte et le graphique donnent 25 % pour les 14-15 ans. 41 % concerne les 11-13 ans, 17 % les 16-17 ans et 28 % l’ensemble '
          + 'des jeunes interrogés.'),
        rfn('q3', 'Je älter die Jugendlichen sind, desto mehr Sport treiben sie.', 'falsch', 'C’est l’inverse : « Je älter die Jugendlichen '
          + 'werden, desto weniger bewegen sie sich ». Le pourcentage passe de 41 % à 17 %.'),
        choice('q4', bi('Was würde vielen Jugendlichen helfen, mehr Sport zu machen?', 'Qu’est-ce qui aiderait beaucoup de jeunes à faire plus de sport ?'), [
          ['Mehr Sportangebote am späten Abend', true], ['Weniger Hausaufgaben am Wochenende'], ['Kostenlose Kurse in einem Verein']],
        '« … sie würde gern mehr Sport machen, wenn es mehr Angebote am späten Abend gäbe » : c’est un Konjunktiv II (würde, gäbe) '
          + 'qui exprime une condition irréelle.'),
        rfn('q5', 'Wer mit dem Fahrrad zur Schule kommt, erreicht die empfohlene Stunde öfter.', 'richtig', '« Wer mit dem Fahrrad zur '
          + 'Schule fährt, erreicht die empfohlene Stunde viel häufiger » que ceux qui viennent en bus ou en voiture.'),
        rfn('q6', 'Marion Thiel unterrichtet an der Schule Sport.', 'nicht', 'Marion Thiel est présentée comme « die Lehrerin …, die das '
          + 'Projekt betreut hat ». La matière qu’elle enseigne n’est pas indiquée.'),
      ],
      placements: [support('b1-x-lect-05-grafik', { caption: 'Ergebnisse der Befragung' })],
    },

    // 06 · Forum : études à distance et travail
    {
      id: 'b1-x-lect-06', title: 'Un forum : étudier en travaillant', tags: ['thema:lernen', 'gram:obwohl-trotzdem'], difficulty: 2,
      estimatedMinutes: 12,
      lesson: { description: lignes(K.lesen,
        bi('Situation: Tarek überlegt, neben dem Beruf zu studieren. Er fragt in einem Forum nach Erfahrungen.',
          'Situation : Tarek pense à faire des études tout en travaillant. Il demande l’avis d’autres personnes sur un forum.'), '',
        'FORUM: FERNSTUDIUM NEBEN DEM BERUF – EURE ERFAHRUNGEN?', '',
        ...FORUM.flatMap(([author, text]) => [`${author}: ${text}`, '']).slice(0, -1)) },
      questions: [
        choice('q1', bi('Was möchte Tarek von den anderen wissen?', 'Que veut savoir Tarek ?'), [
          ['Welche Hochschule das beste Fernstudium anbietet.'], ['Wie er als Elektriker eine neue Stelle findet.'],
          ['Ob ein Fernstudium neben Beruf und Familie machbar ist.', true]],
        'Tarek demande « Ist das realistisch? », combien d’heures il faut et si cela vaut la peine, avec un emploi à plein temps et '
          + 'deux jeunes enfants. Il ne cherche ni école précise ni nouvel emploi.'),
        match('q2', bi('Wer sagt was? Ordnen Sie zu.', 'Qui dit quoi ? Associez.'), [
          ['Miriam', 'Ich habe länger gebraucht als geplant.'], ['Uwe', 'Ich habe das Studium abgebrochen.'],
          ['Sofia', 'Mein Arbeitgeber hat mich unterstützt.']],
        'Miriam a terminé « nach viereinhalb Jahren statt drei » ; Uwe a arrêté après deux semestres (« habe … aufgehört ») ; '
          + 'l’entreprise de Sofia a payé la moitié des frais.'),
        rfn('q3', 'Miriam hat abends nach der Arbeit gelernt.', 'falsch', '« Ich habe jeden Morgen vor der Arbeit gelernt, weil ich abends '
          + 'zu müde war » : elle étudiait le matin.'),
        choice('q4', bi('Was schlägt Uwe vor?', 'Que propose Uwe ?'), [
          ['Eine kürzere Weiterbildung statt eines Studiums', true], ['Ein Studium an einer Hochschule in der Nähe'],
          ['Weniger Stunden in der Woche zu arbeiten']],
        '« Vielleicht wäre eine kürzere Weiterbildung besser, zum Beispiel zum Meister » : environ deux ans en travaillant, souvent '
          + 'avec une aide financière. Il ne parle pas de réduire son temps de travail.'),
        rfn('q5', 'Sofias Firma hat einen Teil des Studiums bezahlt.', 'richtig', '« Bei mir hat die Firma die Hälfte der Kosten übernommen » : '
          + 'die Hälfte, la moitié.'),
        choice('q6', bi('Was haben Miriam und Sofia gemeinsam?', 'Qu’ont en commun Miriam et Sofia ?'), [
          ['Sie raten Tarek wegen der Kinder vom Studium ab.'], ['Sie meinen, man muss nur wenige Stunden lernen.'],
          ['Sie fanden das Studium anstrengend, aber lohnend.', true], ['Sie haben schneller als geplant abgeschlossen.']],
        'Miriam : « Es war anstrengend, aber heute … verdiene deutlich mehr » ; Sofia : « Obwohl es oft stressig war, habe ich es nie '
          + 'bereut ». C’est Uwe qui déconseille les études avec de jeunes enfants.'),
      ],
      placements: [support('b1-x-lect-06-forum', { caption: 'Forum: Fernstudium neben dem Beruf' })],
    },

    // 07 · Avis aux voyageurs : travaux sur une ligne de train
    {
      id: 'b1-x-lect-07', title: 'Un avis aux voyageurs : bus de remplacement', tags: ['thema:unterwegs', 'gram:passiv'], difficulty: 3,
      estimatedMinutes: 12,
      lesson: { description: lignes(K.lesen,
        bi('Situation: Sie fahren jeden Tag mit dem Zug zur Arbeit. Am Bahnhof hängt diese Information.',
          'Situation : vous allez au travail en train tous les jours. Cet avis est affiché à la gare.'), '',
        'FAHRGASTINFORMATION: BAUARBEITEN ZWISCHEN NEUSTADT UND WIESENFELD', '',
        'Liebe Fahrgäste,',
        'vom 8. bis zum 26. Juli wird die Strecke zwischen Neustadt und Wiesenfeld modernisiert. Die Signale stammen noch aus den '
          + '1970er-Jahren; neue Gleise und Signale sorgen danach für schnellere und pünktlichere Verbindungen. Während der Bauarbeiten fahren zwischen den '
          + 'beiden Städten keine Züge. Stattdessen setzen wir Busse ein.',
        'Was bedeutet das für Sie?',
        '• Die Busse fahren auf dem Bahnhofsvorplatz ab, nicht am Busbahnhof. Folgen Sie den gelben Schildern.',
        '• Die Fahrt mit dem Bus dauert etwa 25 Minuten länger. Bitte planen Sie mehr Zeit ein, besonders wenn Sie in Wiesenfeld einen '
          + 'Anschlusszug erreichen müssen.',
        '• Fahrräder können in den Bussen leider nicht mitgenommen werden. Für Radfahrer gibt es nur am Wochenende einen Sonderbus mit '
          + 'Anhänger (Abfahrt in Neustadt um 9.15 und um 15.15 Uhr).',
        '• Rollstuhlfahrer melden sich bitte mindestens einen Tag vorher bei unserem Service-Telefon, damit wir einen passenden Bus '
          + 'schicken können.',
        '• Ihre Fahrkarten und Monatskarten gelten auch in den Bussen.',
        'Wegen Arbeiten an einer Straßenbrücke fällt in der Nacht vom 19. auf den 20. Juli auch der letzte Bus um 23.40 Uhr aus. Fahrgäste '
          + 'können dann ein Taxi nehmen; die Kosten werden gegen Quittung bis 50 Euro erstattet.',
        'Wir bitten um Ihr Verständnis und wünschen Ihnen trotz allem eine gute Fahrt.') },
      questions: [
        choice('q1', bi('Warum fahren im Juli keine Züge zwischen Neustadt und Wiesenfeld?', 'Pourquoi n’y a-t-il pas de trains en juillet entre Neustadt et Wiesenfeld ?'), [
          ['Weil zu wenige Fahrgäste mitfahren.'], ['Weil die Strecke modernisiert wird.', true], ['Weil viele Lokführer krank sind.']],
        '« … wird die Strecke zwischen Neustadt und Wiesenfeld modernisiert » : on pose de nouvelles voies et de nouveaux signaux. '
          + 'Passif : wird … modernisiert.'),
        rfn('q2', 'Die Ersatzbusse fahren am Busbahnhof ab.', 'falsch', '« Die Busse fahren auf dem Bahnhofsvorplatz ab, nicht am Busbahnhof » : '
          + 'ils partent du parvis de la gare, signalés par des panneaux jaunes.'),
        choice('q3', bi('Herr Lang möchte an einem Dienstag mit Bus und Fahrrad nach Wiesenfeld fahren. Was stimmt?',
          'M. Lang veut aller à Wiesenfeld un mardi, en bus avec son vélo. Qu’est-ce qui est juste ?'), [
          ['Er nimmt den Sonderbus um 9.15 Uhr.'], ['Er nimmt das Fahrrad im normalen Bus mit.'], ['Das ist an einem Dienstag nicht möglich.', true],
          ['Er muss sich einen Tag vorher anmelden.']],
        'Les vélos ne vont pas dans les bus normaux, et le bus spécial avec remorque circule « nur am Wochenende ». La réservation la '
          + 'veille concerne les personnes en fauteuil roulant.'),
        rfn('q4', 'Mit einer Monatskarte darf man auch die Busse benutzen.', 'richtig', '« Ihre Fahrkarten und Monatskarten gelten auch in den '
          + 'Bussen » : gelten, être valable.'),
        choice('q5', bi('Was sollen Rollstuhlfahrer tun?', 'Que doivent faire les personnes en fauteuil roulant ?'), [
          ['Sich spätestens am Vortag telefonisch melden', true], ['Ein Taxi nehmen und die Quittung schicken'], ['Den Sonderbus am Wochenende nehmen']],
        '« Rollstuhlfahrer melden sich bitte mindestens einen Tag vorher bei unserem Service-Telefon » : au moins un jour avant, donc '
          + 'au plus tard la veille, pour avoir un bus adapté.'),
        choice('q6', bi('Was passiert in der Nacht vom 19. auf den 20. Juli?', 'Que se passe-t-il dans la nuit du 19 au 20 juillet ?'), [
          ['Es fahren wieder Züge, weil die Arbeiten ruhen.'], ['Der letzte Bus fährt später als sonst.'], ['Alle Busse sind in dieser Nacht kostenlos.'],
          ['Der letzte Bus fällt aus, ein Taxi wird bezahlt.', true]],
        '« … fällt … auch der letzte Bus um 23.40 Uhr aus » ; le taxi est remboursé sur quittance jusqu’à 50 euros (« gegen Quittung '
          + 'bis 50 Euro erstattet »).'),
      ],
      placements: [support('b1-x-lect-07-aushang', { caption: 'Aushang am Bahnhof' })],
    },

    // 08 · Magazine de consommateurs : téléphones reconditionnés
    {
      id: 'b1-x-lect-08', title: 'Un téléphone d’occasion : bonne idée ?', tags: ['thema:konsum', 'gram:partizip-als-adjektiv'], difficulty: 2,
      estimatedMinutes: 12,
      lesson: { description: lignes(K.lesen,
        bi('Situation: Ihr Handy ist kaputt. In einer Verbraucherzeitschrift lesen Sie diesen Artikel.',
          'Situation : votre téléphone est cassé. Vous lisez cet article dans un magazine de consommateurs.'), '',
        'AUS ZWEITER HAND: LOHNT SICH EIN GEBRAUCHTES HANDY?', '',
        'Ein neues Smartphone kostet heute schnell 800 Euro oder mehr. Kein Wunder, dass immer mehr Menschen zu sogenannten '
          + '„generalüberholten“ Geräten greifen. Das sind gebrauchte Handys, die von Fachfirmen geprüft, gereinigt und, wenn nötig, '
          + 'repariert wurden. Sie sind oft 30 bis 50 Prozent günstiger als neue Geräte.', '',
        'Auch für die Umwelt ist das eine gute Nachricht. Für die Herstellung eines Smartphones braucht man viel Energie, Wasser und seltene '
          + 'Metalle. Wer sein Handy zwei Jahre länger nutzt oder ein gebrauchtes kauft, spart also nicht nur Geld.', '',
        'Doch es gibt auch Risiken. Unsere Testerinnen und Tester haben bei fünf Händlern je drei Geräte bestellt. Die meisten Handys waren '
          + 'in gutem Zustand. Bei zwei Geräten war der Akku aber so schwach, dass er nicht einmal einen Tag hielt. Ein Händler hatte '
          + 'außerdem verschwiegen, dass das Display schon einmal ausgetauscht worden war.', '',
        'Worauf sollte man also achten? Erstens: Kaufen Sie nur bei Händlern, die mindestens zwölf Monate Garantie geben. Zweitens: Die '
          + 'Kapazität des Akkus sollte bei mindestens 85 Prozent liegen; seriöse Händler geben diesen Wert an. Drittens: Prüfen Sie, wie '
          + 'lange der Hersteller noch Updates für das Modell anbietet. Ein günstiges Handy ohne Sicherheitsupdates kann am Ende teuer werden.', '',
        'Unser Fazit: Ein generalüberholtes Handy ist für die meisten Menschen eine gute Wahl. Wer aber unbedingt das allerneueste Modell '
          + 'möchte, muss weiterhin den vollen Preis bezahlen.') },
      questions: [
        choice('q1', bi('Was ist ein „generalüberholtes“ Handy?', 'Qu’est-ce qu’un téléphone « generalüberholt » ?'), [
          ['Ein gebrauchtes Handy, das geprüft und repariert wurde.', true], ['Ein neues Handy mit einem kleinen Fehler.'],
          ['Ein altes Modell, das man nicht mehr kaufen kann.']],
        'Le texte le définit : « gebrauchte Handys, die von Fachfirmen geprüft, gereinigt und, wenn nötig, repariert wurden » : un '
          + 'téléphone d’occasion reconditionné par des professionnels.'),
        rfn('q2', 'Generalüberholte Handys sind immer mindestens 50 Prozent billiger als neue.', 'falsch', 'Ils sont « oft 30 bis 50 Prozent '
          + 'günstiger » : souvent de 30 à 50 % moins chers, donc pas toujours la moitié du prix.'),
        choice('q3', bi('Warum ist ein gebrauchtes Handy gut für die Umwelt?', 'Pourquoi un téléphone d’occasion est-il bon pour l’environnement ?'), [
          ['Weil es weniger Strom verbraucht.'], ['Weil es aus recycelten Teilen besteht.'], ['Weil weniger neue Geräte hergestellt werden.', true]],
        'La fabrication d’un téléphone consomme « viel Energie, Wasser und seltene Metalle » : acheter d’occasion évite d’en fabriquer '
          + 'un neuf. Le texte ne parle ni de consommation électrique ni de pièces recyclées.'),
        rfn('q4', 'Bei dem Test hatten zwei Handys einen schwachen Akku.', 'richtig', '« Bei zwei Geräten war der Akku aber so schwach, dass er '
          + 'nicht einmal einen Tag hielt. »'),
        fill('q5', bi('Ergänzen Sie die Zahlen aus dem Text.', 'Complétez avec les nombres du texte.'),
          'Garantie: mindestens [[1]] Monate. Kapazität des Akkus: mindestens [[2]] Prozent.',
          [['12', 'zwölf'], ['85', 'fünfundachtzig']],
          'Les deux premiers conseils : une garantie d’au moins douze mois (« mindestens zwölf Monate Garantie ») et une batterie à au '
            + 'moins 85 % de sa capacité.'),
        choice('q6', bi('Welche Meinung vertritt der Artikel?', 'Quelle opinion l’article défend-il ?'), [
          ['Man sollte nie ein gebrauchtes Handy kaufen.'], ['Ein gebrauchtes Handy lohnt sich, mit etwas Vorsicht.', true],
          ['Nur das neueste Modell ist sicher genug.'], ['Fast alle Händler verschweigen Mängel.']],
        'Le « Fazit » dit qu’un téléphone reconditionné est « für die meisten Menschen eine gute Wahl », à condition de suivre les trois '
          + 'conseils. Un seul vendeur sur cinq avait caché un défaut.'),
      ],
    },

    // 09 · Presse locale : un podcast d'élèves (vérifier une information)
    {
      id: 'b1-x-lect-09', title: 'La presse locale : un podcast d’élèves', tags: ['thema:medien', 'gram:dass-ob-redewiedergabe'], difficulty: 3,
      estimatedMinutes: 13,
      lesson: { description: lignes(K.lesen,
        bi('Situation: Eine Lokalzeitung stellt ein Schulprojekt vor.', 'Situation : un journal local présente un projet scolaire.'), '',
        'SCHÜLER MACHEN RADIO FÜR IHR VIERTEL', '',
        'Jeden zweiten Freitag erscheint eine neue Folge von „Hörbar Nordstadt“. Der Podcast wird nicht von Journalisten gemacht, sondern von '
          + 'zwölf Schülerinnen und Schülern der neunten Klasse einer Realschule. In jeder Folge stellen sie Menschen aus ihrem Stadtteil '
          + 'vor: den Bäcker, der seit vierzig Jahren um drei Uhr aufsteht, eine Hebamme oder einen jungen Mann, der ein Reparatur-Café '
          + 'gegründet hat.', '',
        'Die Idee hatte ihre Deutschlehrerin, Katrin Albrecht. „Viele Jugendliche informieren sich nur noch über kurze Videos“, sagt sie. '
          + '„Ich wollte, dass sie selbst erleben, wie viel Arbeit hinter einer guten Nachricht steckt.“ Die Schüler lernen, Interviews '
          + 'vorzubereiten, Fragen zu stellen und Informationen zu überprüfen. Bevor eine Folge online geht, müssen jede Zahl und jeder Name '
          + 'von mindestens zwei Personen kontrolliert werden.', '',
        'Dass das wichtig ist, haben sie selbst erfahren. In der dritten Folge behaupteten sie, dass das alte Schwimmbad im Viertel '
          + 'abgerissen wird. Sie hatten das von einem Nachbarn gehört, aber nicht nachgefragt. Am nächsten Tag rief jemand von der Stadt an: '
          + 'Das Schwimmbad wird nicht abgerissen, sondern renoviert. „Das war peinlich“, erzählt die fünfzehnjährige Leonie. „Aber seitdem '
          + 'fragen wir immer bei der offiziellen Stelle nach.“', '',
        'Inzwischen hören rund 800 Menschen jede Folge. Besonders stolz sind die Jugendlichen auf eine Folge über ältere Menschen, die allein '
          + 'leben: Danach haben sich mehrere Nachbarn gemeldet, die nun regelmäßig Besuche machen. Im nächsten Schuljahr soll das Projekt '
          + 'weitergehen, dann mit einer neuen Klasse.') },
      questions: [
        choice('q1', bi('Wer macht den Podcast „Hörbar Nordstadt“?', 'Qui réalise le podcast « Hörbar Nordstadt » ?'), [
          ['Eine Schulklasse mit ihrer Lehrerin', true], ['Junge Journalisten einer Lokalzeitung'], ['Ältere Menschen aus dem Viertel']],
        '« Der Podcast wird nicht von Journalisten gemacht, sondern von zwölf Schülerinnen und Schülern der neunten Klasse », avec leur '
          + 'professeure d’allemand, qui a eu l’idée.'),
        rfn('q2', 'Vor jeder Veröffentlichung prüfen mindestens zwei Personen die Fakten.', 'richtig', '« Bevor eine Folge online geht, müssen '
          + 'jede Zahl und jeder Name von mindestens zwei Personen kontrolliert werden. »'),
        choice('q3', bi('Was war der Fehler in der dritten Folge?', 'Quelle a été l’erreur du troisième épisode ?'), [
          ['Die Schüler haben einen falschen Namen genannt.'], ['Sie haben das Schwimmbad ohne Erlaubnis besucht.'],
          ['Sie haben eine Information nicht überprüft.', true]],
        'Ils avaient entendu la nouvelle d’un voisin, « aber nicht nachgefragt » : ils n’ont pas vérifié. La piscine n’est pas démolie '
          + 'mais rénovée.'),
        rfn('q4', 'Das alte Schwimmbad im Viertel wird abgerissen.', 'falsch', 'La ville a corrigé l’information : « Das Schwimmbad wird '
          + 'nicht abgerissen, sondern renoviert. »'),
        choice('q5', bi('Was haben die Schüler aus dem Fehler gelernt?', 'Qu’ont appris les élèves de cette erreur ?'), [
          ['Sie sprechen nicht mehr mit Nachbarn.'], ['Sie fragen jetzt immer bei offiziellen Stellen nach.', true],
          ['Sie machen keine Folgen mehr über die Stadt.']],
        'Leonie : « Aber seitdem fragen wir immer bei der offiziellen Stelle nach » : depuis, ils vérifient auprès de la source officielle.'),
        choice('q6', bi('Welche Wirkung hatte die Folge über ältere Menschen?', 'Quel effet a eu l’épisode sur les personnes âgées ?'), [
          ['Mehr Menschen haben den Podcast abonniert.'], ['Die Stadt hat ein Seniorenzentrum geplant.'], ['Die Schüler haben einen Preis gewonnen.'],
          ['Einige Nachbarn besuchen jetzt ältere Menschen.', true]],
        '« Danach haben sich mehrere Nachbarn gemeldet, die nun regelmäßig Besuche machen » : l’épisode a eu un effet concret dans le quartier.'),
      ],
    },

    // 10 · Règlement communal : la poubelle bio
    {
      id: 'b1-x-lect-10', title: 'Une information de la commune : le tri bio', tags: ['thema:umwelt', 'gram:passiv'], difficulty: 1,
      estimatedMinutes: 11,
      lesson: { description: lignes(K.lesen,
        bi('Situation: Diese Information der Gemeinde liegt in Ihrem Briefkasten.', 'Situation : cette information de la commune est dans votre boîte aux lettres.'), '',
        'AB 1. JANUAR: DIE BIOTONNE KOMMT', '',
        'Liebe Bürgerinnen und Bürger,',
        'ab dem 1. Januar bekommt jeder Haushalt in unserer Gemeinde eine braune Biotonne. Bisher landen Essensreste und Gartenabfälle oft '
          + 'im Restmüll. Dort werden sie verbrannt, obwohl man aus ihnen wertvollen Kompost und sogar Biogas herstellen kann. Nach unseren '
          + 'Messungen besteht fast ein Drittel unseres Restmülls aus solchen Abfällen.', '',
        'WAS GEHÖRT IN DIE BIOTONNE?',
        '• Obst- und Gemüsereste, Kaffeesatz und Teebeutel',
        '• Reste von gekochtem Essen, auch Fleisch und Fisch in kleinen Mengen',
        '• Rasenschnitt, Laub und kleine Zweige', '',
        'WAS GEHÖRT NICHT HINEIN?',
        '• Plastiktüten, auch sogenannte „Bio-Plastiktüten“',
        '• Katzenstreu, Asche und Windeln', '',
        'HÄUFIGE FRAGEN',
        'Muss ich mehr bezahlen? Nein. Die Gebühr für die Biotonne ist schon in der Müllgebühr enthalten. Wer weniger Restmüll hat, kann '
          + 'sogar eine kleinere graue Tonne bestellen und dadurch sparen.',
        'Wann wird die Biotonne geleert? Von April bis Oktober jede Woche, von November bis März alle zwei Wochen, jeweils am Dienstag.',
        'Was hilft gegen schlechten Geruch? Wickeln Sie Essensreste in Zeitungspapier, und stellen Sie die Tonne in den Schatten.',
        'Kann die Tonne im Winter draußen bleiben? Ja. Damit der Inhalt nicht am Boden festfriert, legen Sie am besten etwas Zeitungspapier '
          + 'oder Laub unten in die Tonne.',
        'Ich habe einen eigenen Komposthaufen. Brauche ich trotzdem eine Biotonne? Wer im eigenen Garten kompostiert, kann sich von der '
          + 'Biotonne befreien lassen. Dafür genügt ein kurzes Formular auf unserer Internetseite.',
        'Ihre Gemeindeverwaltung') },
      questions: [
        choice('q1', bi('Warum führt die Gemeinde die Biotonne ein?', 'Pourquoi la commune introduit-elle la poubelle bio ?'), [
          ['Damit Bioabfälle verwertet werden.', true], ['Weil der Restmüll teurer wird.'], ['Weil die Gärten zu viel Laub haben.']],
        'Aujourd’hui, les déchets alimentaires sont brûlés avec les ordures ménagères, « obwohl man aus ihnen wertvollen Kompost und sogar '
          + 'Biogas herstellen kann » : la commune veut les valoriser.'),
        choice('q2', bi('Was darf man in die Biotonne werfen?', 'Que peut-on mettre dans la poubelle bio ?'), [
          ['Eine Bio-Plastiktüte mit Gemüseresten'], ['Asche aus dem Kamin'], ['Gebrauchte Windeln'], ['Teebeutel und Kaffeesatz', true]],
        'Les sachets de thé et le marc de café (der Kaffeesatz) sont dans la première liste. Les sacs plastiques, même « bio », la cendre '
          + 'et les couches sont interdits.'),
        rfn('q3', 'Für die Biotonne muss man extra bezahlen.', 'falsch', '« Die Gebühr für die Biotonne ist schon in der Müllgebühr enthalten » : '
          + 'elle est comprise dans la taxe sur les déchets.'),
        rfn('q4', 'Im Winter wird die Biotonne seltener geleert als im Sommer.', 'richtig', 'D’avril à octobre, elle est vidée chaque semaine ; '
          + 'de novembre à mars, seulement toutes les deux semaines.'),
        choice('q5', bi('Was empfiehlt die Gemeinde gegen schlechten Geruch?', 'Que conseille la commune contre les mauvaises odeurs ?'), [
          ['Die Tonne jeden Tag zu waschen'], ['Essensreste in Zeitung einzupacken', true], ['Nur Gartenabfälle hineinzuwerfen']],
        '« Wickeln Sie Essensreste in Zeitungspapier » : envelopper les restes dans du papier journal, et mettre la poubelle à l’ombre.'),
        choice('q6', bi('Herr Weiß kompostiert seine Abfälle im eigenen Garten. Was kann er tun?', 'M. Weiß fait son compost dans son jardin. Que peut-il faire ?'), [
          ['Seinen Kompost in die Biotonne werfen.'], ['Eine größere graue Tonne bestellen.'], ['Ein Formular ausfüllen und keine Biotonne nehmen.', true]],
        '« Wer im eigenen Garten kompostiert, kann sich von der Biotonne befreien lassen » grâce à un court formulaire en ligne. sich '
          + 'befreien lassen, se faire dispenser.'),
      ],
      placements: [support('b1-x-lect-10-biotonne', { caption: 'Information der Gemeinde' })],
    },

    // 11 · Interview d'un bénévole (relatives)
    {
      id: 'b1-x-lect-11', title: 'Une interview : lire avec des enfants', tags: ['thema:gesellschaft', 'gram:relativsaetze'], difficulty: 2,
      estimatedMinutes: 12,
      lesson: { description: lignes(K.lesen,
        bi('Situation: Im Gemeindeblatt erscheint ein Interview mit einem Mann, der sich ehrenamtlich engagiert.',
          'Situation : le bulletin municipal publie l’interview d’un homme qui fait du bénévolat.'), '',
        '„DIE KINDER WARTEN SCHON AUF MICH“', '',
        'Seit drei Jahren ist Gerhard Brenner, 71, Lesepate an einer Grundschule in Augsburg. Jeden Dienstag liest er mit Kindern, die beim '
          + 'Lesen noch Schwierigkeiten haben. Wir haben mit ihm gesprochen.', '',
        'Herr Brenner, wie sind Sie Lesepate geworden?',
        'Als ich in Rente gegangen bin, hatte ich plötzlich sehr viel Zeit. Meine Enkel wohnen in Kanada, deshalb sehe ich sie nur einmal im Jahr. In der '
          + 'Zeitung habe ich dann eine Anzeige gesehen: Die Schule suchte Menschen, die Kindern beim Lesen helfen. Ich habe sofort angerufen.', '',
        'Wie läuft so ein Vormittag ab?',
        'Ich arbeite immer mit zwei Kindern, jeweils eine halbe Stunde. Zuerst lesen wir zusammen eine Geschichte, dann sprechen wir darüber. '
          + 'Am Anfang wollte ein Junge kein einziges Wort laut lesen. Heute bringt er mir Bücher mit, die er selbst ausgesucht hat. Das ist '
          + 'für mich der schönste Lohn.', '',
        'Braucht man dafür eine besondere Ausbildung?',
        'Nein. Man muss Kinder mögen und geduldig sein. Die Schule bietet aber am Anfang einen kurzen Kurs an, in dem man Tipps bekommt, zum '
          + 'Beispiel, wie man ein Kind lobt. Wichtig ist auch, dass man regelmäßig kommt. Die Kinder verlassen sich auf einen.', '',
        'Was würden Sie Menschen sagen, die noch zögern?',
        'Probieren Sie es aus! Man gibt ein bis zwei Stunden pro Woche und bekommt so viel zurück. Viele denken, sie hätten nichts zu bieten. Aber '
          + 'Zeit und Aufmerksamkeit sind für diese Kinder sehr wertvoll.', '',
        'Die Schule sucht noch weitere Lesepatinnen und Lesepaten. Interessierte können sich im Sekretariat melden.') },
      questions: [
        choice('q1', bi('Was ist ein Lesepate?', 'Qu’est-ce qu’un « Lesepate » ?'), [
          ['Ein Rentner, der Bücher für eine Schule kauft.'], ['Ein Lehrer, der Kurse für Senioren gibt.'],
          ['Ein Freiwilliger, der mit Kindern das Lesen übt.', true]],
        'M. Brenner lit chaque mardi avec des enfants « die beim Lesen noch Schwierigkeiten haben », bénévolement. Pate veut dire parrain.'),
        rfn('q2', 'Herr Brenner hat durch eine Zeitungsanzeige von dem Projekt erfahren.', 'richtig', '« In der Zeitung habe ich dann eine Anzeige '
          + 'gesehen » : une annonce de l’école qui cherchait des bénévoles.'),
        rfn('q3', 'Herr Brenner sieht seine Enkel jede Woche.', 'falsch', 'Ses petits-enfants vivent au Canada : « deshalb sehe ich sie nur '
          + 'einmal im Jahr ».'),
        choice('q4', bi('Worüber freut sich Herr Brenner besonders?', 'Qu’est-ce qui fait particulièrement plaisir à M. Brenner ?'), [
          ['Ein Junge bringt ihm jetzt selbst Bücher mit.', true], ['Die Schule bezahlt ihn für seine Arbeit.'], ['Die Kinder lesen ihm jeden Tag vor.']],
        'Le garçon qui refusait de lire « bringt … mir Bücher mit, die er selbst ausgesucht hat. Das ist für mich der schönste Lohn. » '
          + 'Le Lohn (récompense) est ici symbolique : il n’est pas payé.'),
        choice('q5', bi('Was braucht man laut Herrn Brenner als Lesepate?', 'Selon M. Brenner, de quoi a-t-on besoin pour être « Lesepate » ?'), [
          ['Eine pädagogische Ausbildung'], ['Geduld und Regelmäßigkeit', true], ['Gute Kenntnisse in Literatur'], ['Viel freie Zeit am Wochenende']],
        '« Man muss Kinder mögen und geduldig sein » et « Wichtig ist auch, dass man regelmäßig kommt ». Il répond « Nein » à la question '
          + 'sur une formation particulière.'),
        rfn('q6', 'Herr Brenner war früher Lehrer von Beruf.', 'nicht', 'L’interview dit seulement qu’il est à la retraite (« Als ich in '
          + 'Rente gegangen bin ») ; son ancien métier n’est pas mentionné.'),
      ],
    },

    // 12 · Programme d'une nuit de la culture
    {
      id: 'b1-x-lect-12', title: 'Le programme d’une nuit de la culture', tags: ['thema:kultur', 'gram:wenn-falls'], difficulty: 1,
      estimatedMinutes: 11,
      lesson: { description: lignes(K.lesen,
        bi('Situation: Sie möchten am Samstagabend etwas unternehmen und lesen das Programm der Kulturnacht.',
          'Situation : vous voulez sortir samedi soir et vous lisez le programme de la nuit de la culture.'), '',
        'LANGE NACHT DER KULTUR – SAMSTAG, 14. SEPTEMBER', '',
        'Einmal im Jahr öffnen Museen, Theater und Galerien in unserer Stadt bis Mitternacht ihre Türen. Mit einem einzigen Ticket für '
          + '12 Euro (ermäßigt 8 Euro, Kinder unter 12 Jahren frei) können Sie alle Veranstaltungen besuchen. Zwischen den Orten fahren '
          + 'kostenlose Shuttlebusse alle 15 Minuten.',
        ...KULTURNACHT.map(([place, time, what]) => `• ${place}, ${time}: ${what}.`),
        'Tickets bekommen Sie in der Touristeninformation am Marktplatz und an allen Veranstaltungsorten. Wer mit dem Auto kommt, parkt am '
          + 'besten kostenlos am Stadion und nimmt von dort den Shuttlebus. Bis auf die Galerie Lichthof, die im ersten Stock liegt und '
          + 'keinen Aufzug hat, sind alle Orte für Rollstuhlfahrer gut zugänglich.',
        'Falls es regnet, finden alle Programmpunkte wie geplant statt; nur das Feuerwerk am Fluss um Mitternacht fällt dann aus. Unser '
          + 'Tipp: Planen Sie nicht zu viel! Wer drei oder vier Orte in Ruhe besucht, hat meistens mehr von dem Abend.') },
      questions: [
        match('q1', bi('Welcher Ort passt zu welcher Person? Ordnen Sie zu.', 'Quel lieu convient à quelle personne ? Associez.'), [
          ['Frau Ito möchte mit ihrer achtjährigen Tochter Musik machen.', 'Musikschule'],
          ['Herr Kral interessiert sich für die Stadt im Mittelalter.', 'Stadtmuseum'],
          ['Lena, 16, liebt spannende Kriminalgeschichten.', 'Stadtbibliothek'],
          ['Paul sieht gern neue Theaterstücke.', 'Theater am Fluss']],
        'École de musique : instruments à essayer pour enfants et adultes ; musée : visites sur le Moyen Âge ; bibliothèque : romans '
          + 'policiers, à partir de 14 ans (Lena a 16 ans) ; théâtre : pièces courtes de jeunes autrices.'),
        choice('q2', bi('Wie viel bezahlt eine Familie mit zwei Erwachsenen und einem zehnjährigen Kind?',
          'Combien paie une famille de deux adultes et un enfant de dix ans ?'), [['32 Euro'], ['36 Euro'], ['24 Euro', true], ['20 Euro']],
        'Chaque adulte paie 12 euros et les enfants de moins de 12 ans entrent gratuitement (« Kinder unter 12 Jahren frei ») : 2 × 12 = '
          + '24 euros.'),
        rfn('q3', 'Für die Shuttlebusse braucht man ein extra Ticket.', 'falsch', 'Les navettes entre les lieux sont « kostenlos », gratuites.'),
        rfn('q4', 'Im Theater kann man die Plätze nicht im Voraus reservieren.', 'richtig', '« Platzkarten nur an der Abendkasse » : les places '
          + 'se prennent seulement à la caisse, le soir même.'),
        choice('q5', bi('Was passiert, wenn es am Abend regnet?', 'Que se passe-t-il s’il pleut ce soir-là ?'), [
          ['Nur das Feuerwerk fällt aus.', true], ['Die ganze Kulturnacht wird verschoben.'], ['Man bekommt sein Geld zurück.']],
        '« Falls es regnet, finden alle Programmpunkte wie geplant statt; nur das Feuerwerk … fällt dann aus. » falls introduit une '
          + 'condition, comme wenn.'),
        choice('q6', bi('Um wie viel Uhr kann man den Fotografen hören?', 'À quelle heure peut-on écouter le photographe ?'), [
          ['Um 18 Uhr'], ['Um 20 Uhr', true], ['Um 21 Uhr'], ['Um 23 Uhr']],
        'À la Galerie Lichthof, « um 20 Uhr spricht der Fotograf über seine Arbeit ». À 21 heures, c’est la conférence du musée.'),
      ],
      placements: [support('b1-x-lect-12-programm', { caption: 'Programm der Kulturnacht' })],
    },
  ],

  media: [
    image('b1-x-lect-03-hausverwaltung', 'Courrier de la gérance', 'Une lettre de la gérance : remplacement des conduites d’eau du 3 au '
      + '21 juin, étage par étage ; eau coupée de 8 h à 16 h la semaine concernée ; clés à laisser au concierge avant le 31 mai ; loyer de '
      + 'juin réduit de 10 %.', {
      layout: 'document', title: 'Erneuerung der Wasserleitungen', subtitle: 'Hausverwaltung Kessler · Ahornstraße 5', icon: 'wrench', size: 24,
      rows: BAUPLAN,
      lines: [
        { icon: 'droplets', text: 'Wasser in Ihrer Woche jeweils von 8 bis 16 Uhr abgestellt' },
        { icon: 'key-round', text: 'Schlüssel bis 31. Mai bei Herrn Wolf (Hausmeister) abgeben' },
        { icon: 'piggy-bank', text: 'Miete im Juni 10 Prozent niedriger' },
      ],
    }),
    image('b1-x-lect-05-grafik', 'Graphique : jeunes qui bougent une heure par jour', 'Un graphique en barres : part des jeunes qui bougent '
      + 'au moins une heure par jour, 41 % chez les 11-13 ans, 25 % chez les 14-15 ans, 17 % chez les 16-17 ans, 28 % pour l’ensemble.', {
      layout: 'chart', title: 'Mindestens eine Stunde Bewegung pro Tag', unit: '%', highlight: 3,
      bars: [{ label: '11–13 Jahre', value: 41 }, { label: '14–15 Jahre', value: 25 }, { label: '16–17 Jahre', value: 17 },
        { label: 'alle Befragten', value: 28 }],
      source: 'Befragung von 600 Jugendlichen, Projektgruppe einer Kieler Gesamtschule',
    }),
    image('b1-x-lect-06-forum', 'Forum : études à distance', 'Un fil de forum : Tarek demande s’il peut étudier en travaillant avec deux '
      + 'jeunes enfants ; Miriam a réussi en quatre ans et demi ; Uwe a abandonné et conseille une formation courte ; Sofia a été aidée '
      + 'par son employeur.', {
      layout: 'forum', title: 'Fernstudium neben dem Beruf – eure Erfahrungen?', icon: 'graduation-cap', size: 19,
      // Le fil complet est dans la description de la série ; l'image n'en montre que le début de chaque message.
      posts: FORUM.map(([author, text]) => ({ author, text: forumExcerpt(text) })),
    }),
    image('b1-x-lect-07-aushang', 'Avis aux voyageurs', 'Un avis de la gare : pas de trains entre Neustadt et Wiesenfeld du 8 au 26 juillet, '
      + 'bus de remplacement depuis le parvis, 25 minutes de plus, pas de vélos sauf bus spécial le week-end, billets valables.', {
      layout: 'document', variant: 'sign', title: 'Bauarbeiten 8.–26. Juli', subtitle: 'Neustadt – Wiesenfeld: Busse statt Züge', icon: 'bus',
      size: 24,
      lines: [
        { icon: 'map-pin', text: 'Abfahrt auf dem Bahnhofsvorplatz (gelbe Schilder)' },
        { icon: 'clock', text: 'Fahrt etwa 25 Minuten länger' },
        { icon: 'bike', text: 'Fahrräder nur im Sonderbus am Wochenende (9.15 und 15.15 Uhr)' },
        { icon: 'phone', text: 'Rollstuhlfahrer: bitte einen Tag vorher anmelden' },
        { icon: 'ticket', text: 'Fahrkarten und Monatskarten gelten auch im Bus' },
      ],
    }),
    image('b1-x-lect-10-biotonne', 'Information sur la poubelle bio', 'Un dépliant de la commune : la poubelle bio arrive au 1er janvier ; ce '
      + 'qui peut y aller (épluchures, thé, café, restes cuits, herbe) et ce qui est interdit (sacs plastiques, litière, cendre, couches).', {
      layout: 'document', title: 'Die Biotonne kommt', subtitle: 'ab 1. Januar · Ihre Gemeindeverwaltung', icon: 'recycle', size: 24,
      rows: [['Ja', 'Obst, Gemüse, Kaffeesatz, Teebeutel, Essensreste, Rasenschnitt, Laub'],
        ['Nein', 'Plastiktüten (auch „Bio“), Katzenstreu, Asche, Windeln'], ['Leerung', 'dienstags: April–Oktober jede Woche, sonst alle zwei Wochen']],
      footer: 'Keine Extrakosten · Eigener Kompost? Befreiung mit Formular möglich',
    }),
    image('b1-x-lect-12-programm', 'Programme de la nuit de la culture', 'Un tableau du programme de la nuit de la culture du 14 septembre : '
      + 'musée, théâtre, galerie, école de musique et bibliothèque, avec horaires et activités ; billet unique à 12 euros.', {
      layout: 'table', title: 'Lange Nacht der Kultur', subtitle: 'Samstag, 14. September · Ticket 12 Euro', icon: 'theater', size: 21,
      columns: ['Ort', 'Zeit', 'Programm'],
      rows: KULTURNACHT.map(([place, time, what]) => [place, time, what]),
    }),
  ],
};

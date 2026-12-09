// Banque B1 · production orale (lot R6) : huit tâches enregistrées et corrigées sur grille : quatre planifications à partir
// du message vocal d’un interlocuteur et quatre présentations en cinq parties suivies d’une question (sons de synthèse,
// Kerstin, Thorsten et leurs variantes, débit b1-suite). Consignes en allemand simple avec leur traduction ([fr], bi()).
import { GRILLES, adapte, bi, lignes, paragraphes, son, support } from '../../lib.mjs';

/** Bloc titré : intertitre allemand, sa traduction, puis les lignes. */
const bloc = (titre, traduction, ...contenu) => lignes(titre, `[fr] ${traduction}`, ...contenu);
const formules = (items) => items.map((item) => `• ${item}`);
const etapes = (items) => items.map(([de, fr], index) => `${index + 1}. ${bi(de, fr)}`);

/** Planifier ensemble : situation, points à organiser, démarche, formules utiles. */
const planifier = ({ situation, points, interlocuteur, redemittel }) => paragraphes(
  bloc('SITUATION', 'La situation', bi(...situation)),
  bloc('WAS SIE PLANEN MÜSSEN', 'Ce qu’il faut organiser', ...points.map((point) => `• ${point}`)),
  bloc('SO GEHEN SIE VOR', 'Démarche', ...etapes([
    [`Hören Sie die Nachricht von ${interlocuteur[0]}. Sie können sie mehrmals hören.`, `Écoutez le message de ${interlocuteur[1]}. Vous pouvez l’écouter plusieurs fois.`],
    ['Überlegen Sie sich zu jedem Punkt Stichwörter.', 'Préparez des mots-clés pour chaque point.'],
    ['Nehmen Sie Ihre Antwort auf: Reagieren Sie auf jeden Vorschlag und machen Sie eigene Vorschläge.', 'Enregistrez votre réponse : réagissez à chaque proposition et faites les vôtres.'],
  ])),
  bloc('REDEMITTEL', 'Formules utiles', ...formules(redemittel)),
);

/** Présenter un sujet : situation, cinq parties, question de la personne qui écoute, formules utiles. */
const presenter = ({ situation, sujet, frage, redemittel }) => paragraphes(
  bloc('SITUATION', 'La situation', bi(...situation)),
  bloc('IHRE PRÄSENTATION', 'Votre présentation', ...etapes([
    [`Stellen Sie das Thema „${sujet[0]}“ vor und nennen Sie den Aufbau.`, `Présentez le sujet « ${sujet[1]} » et annoncez le plan.`],
    ['Erzählen Sie von Ihren eigenen Erfahrungen.', 'Parlez de votre expérience.'],
    ['Beschreiben Sie die Situation in Ihrem Heimatland.', 'Décrivez la situation dans votre pays d’origine.'],
    ['Nennen Sie Vor- und Nachteile und sagen Sie Ihre Meinung.', 'Citez des avantages et des inconvénients, puis donnez votre avis.'],
    ['Beenden Sie die Präsentation und bedanken Sie sich.', 'Concluez et remerciez.'],
  ])),
  bloc('DANACH', 'Ensuite', bi(`Hören Sie die Frage von ${frage[0]} und antworten Sie mit zwei oder drei Sätzen.`,
    `Écoutez la question de ${frage[1]} et répondez en deux ou trois phrases.`)),
  bloc('REDEMITTEL', 'Formules utiles', ...formules(redemittel)),
);

/** Liste de vérification commune aux présentations, complétée d’un point propre au sujet. */
const checklistPresentation = (point) => [
  bi('Einleitung mit Thema und Aufbau', 'Introduction avec le sujet et le plan'),
  bi('Eigene Erfahrung und Situation im Heimatland', 'Expérience personnelle et situation dans mon pays'),
  bi('Vor- und Nachteile, dann meine Meinung', 'Avantages et inconvénients, puis mon avis'),
  point,
  bi('Schluss, Dank und Antwort auf die Frage', 'Conclusion, remerciements et réponse à la question'),
];
const criteresPresentation = adapte(GRILLES.b1.oral, {
  aufgabe: 'Tâche : cinq parties de la présentation (sujet et plan, expérience, pays d’origine, pour et contre avec avis, conclusion) et réponse à la question' });

export default {
  type: 'oral',
  objective: 'S’exprimer à l’oral au niveau B1 : planifier avec quelqu’un en réagissant à ses propositions, présenter un '
    + 'sujet du quotidien en cinq parties et répondre à une question, en deux à quatre minutes.',
  series: [
    {
      id: 'b1-x-oral-01', kind: 'mission', title: 'Organiser le pot de départ d’une collègue', tags: ['thema:arbeit', 'gram:konjunktiv2-hoeflichkeit'],
      difficulty: 1, estimatedMinutes: 15,
      lesson: { description: planifier({
        situation: ['Ihre Kollegin Frau Krüger geht nach 25 Jahren in Rente. Sie und Ihr Kollege Malte möchten eine kleine Abschiedsfeier organisieren. Sie wissen: Freitags arbeiten viele im Team nur bis 13 Uhr. Malte hat Ihnen eine Sprachnachricht geschickt.',
          'Votre collègue Mme Krüger part à la retraite après 25 ans. Avec votre collègue Malte, vous voulez organiser un petit pot de départ. Vous savez que, le vendredi, beaucoup dans l’équipe travaillent seulement jusqu’à 13 heures. Malte vous a envoyé un message vocal.'],
        points: ['Wann? (Tag und Uhrzeit)', 'Wo?', 'Essen und Getränke', 'Geschenk', 'Wer macht was?'],
        interlocuteur: ['Malte', 'Malte'],
        redemittel: ['Danke für deine Nachricht! Die Idee mit … finde ich super.', 'Freitagnachmittag ist leider schlecht, weil … Wie wäre es mit …?',
          'Ich hätte noch eine andere Idee: Wir könnten …', 'Was hältst du davon, wenn wir …?',
          'Ich kümmere mich um …, könntest du … übernehmen?', 'Also, fassen wir zusammen: …'],
      }) },
      placements: [support('b1-x-oral-01-malte', { caption: 'Le message de Malte' })],
      mission: {
        oral: { prompt: bi('Antworten Sie Malte mit einer Sprachnachricht (etwa zwei Minuten). Reagieren Sie auf seine Vorschläge, machen Sie eigene Vorschläge zu allen Punkten und verteilen Sie die Aufgaben.',
          'Répondez à Malte par un message vocal (environ deux minutes) : réagissez à ses propositions, faites les vôtres sur tous les points et répartissez les tâches.'),
        maxSeconds: 180 },
        written: null,
        checklist: [bi('Ich reagiere auf alle Vorschläge von Malte.', 'Je réagis à toutes les propositions de Malte.'),
          bi('Ich schlage einen besseren Termin vor.', 'Je propose un meilleur moment.'),
          bi('Höfliche Vorschläge: Wir könnten …, Wie wäre es mit …?', 'Propositions polies : Wir könnten …, Wie wäre es mit … ?'),
          bi('Am Ende fasse ich zusammen, wer was macht.', 'Je résume à la fin qui fait quoi.')],
        criteria: adapte(GRILLES.b1.oral, {
          aufgabe: 'Tâche : réaction à chaque proposition, moment adapté à l’équipe, idées pour le lieu, le repas et le cadeau, répartition des tâches' }),
      },
    },
    {
      id: 'b1-x-oral-02', kind: 'mission', title: 'Présenter : faire ses courses au marché, au supermarché ou en ligne ?', tags: ['thema:konsum', 'gram:komparativ-attributiv'],
      difficulty: 2, estimatedMinutes: 20,
      lesson: { description: presenter({
        situation: ['In Ihrem Deutschkurs hält jede Person eine kurze Präsentation. Nach der Präsentation stellt Ihnen Ihre Kursleiterin, Frau Hoffmann, eine Frage.',
          'Dans votre cours d’allemand, chacun fait une courte présentation. Ensuite, votre professeure, Mme Hoffmann, vous pose une question.'],
        sujet: ['Einkaufen – auf dem Markt, im Supermarkt oder online?', 'Faire ses courses : au marché, au supermarché ou en ligne ?'],
        frage: ['Frau Hoffmann', 'Mme Hoffmann'],
        redemittel: ['Mein Thema heute ist … Zuerst erzähle ich …, dann …, und am Ende …', 'Ich persönlich kaufe am liebsten …, weil …',
          'In meinem Heimatland ist es ganz anders: Dort …', 'Ein großer Vorteil von Online-Shops ist …, ein Nachteil ist …',
          'Auf dem Markt bekommt man frischeres Obst, aber es ist oft teurer als im Supermarkt.',
          'Zum Schluss möchte ich sagen, dass … Vielen Dank fürs Zuhören!'],
      }) },
      placements: [support('b1-x-oral-02-frage', { caption: 'La question de Mme Hoffmann' })],
      mission: {
        oral: { prompt: bi('Halten Sie Ihre Präsentation (etwa drei Minuten) und folgen Sie den fünf Punkten. Beantworten Sie danach die Frage von Frau Hoffmann.',
          'Faites votre présentation (environ trois minutes) en suivant les cinq points, puis répondez à la question de Mme Hoffmann.'),
        maxSeconds: 240 },
        written: null,
        checklist: checklistPresentation(bi('Vergleiche: frischere Produkte, billiger als, am bequemsten', 'Comparaisons : frischere Produkte, billiger als, am bequemsten')),
        criteria: criteresPresentation,
      },
    },
    {
      id: 'b1-x-oral-03', kind: 'mission', title: 'Planifier une randonnée avec le club', tags: ['thema:unterwegs', 'gram:wenn-falls'],
      difficulty: 2, estimatedMinutes: 15,
      lesson: { description: planifier({
        situation: ['Sie sind Mitglied in einem Wanderverein. Sie und Tobias organisieren den Ausflug im Oktober für zwölf Personen. Sie wissen: Zwei Mitglieder haben kein Auto, und Frau Berger hat Probleme mit dem Knie. Tobias hat Ihnen eine Sprachnachricht geschickt.',
          'Vous êtes membre d’un club de randonnée. Avec Tobias, vous organisez la sortie d’octobre pour douze personnes. Vous savez que deux membres n’ont pas de voiture et que Mme Berger a mal au genou. Tobias vous a envoyé un message vocal.'],
        points: ['Wann?', 'Welche Tour, wie lang?', 'Anreise', 'Übernachtung', 'Was machen wir bei schlechtem Wetter?'],
        interlocuteur: ['Tobias', 'Tobias'],
        redemittel: ['Die Idee mit den Bergen gefällt mir, aber zwanzig Kilometer sind für manche zu viel.',
          'Wie wäre es mit einer kürzeren Tour? Oder wir bilden zwei Gruppen.', 'Da nicht alle ein Auto haben, sollten wir lieber mit dem Zug fahren.',
          'Falls es regnet, könnten wir … / Wenn das Wetter schlecht ist, …', 'Ich kümmere mich um die Fahrkarten. Kannst du die Hütte reservieren?',
          'Also, abgemacht: …'],
      }) },
      placements: [support('b1-x-oral-03-tobias', { caption: 'Le message de Tobias' })],
      mission: {
        oral: { prompt: bi('Antworten Sie Tobias mit einer Sprachnachricht (etwa zwei Minuten). Reagieren Sie auf seine Ideen, denken Sie an alle Mitglieder und planen Sie eine Lösung für schlechtes Wetter.',
          'Répondez à Tobias par un message vocal (environ deux minutes) : réagissez à ses idées, pensez à tous les membres et prévoyez une solution en cas de mauvais temps.'),
        maxSeconds: 180 },
        written: null,
        checklist: [bi('Ich reagiere auf die Tour, die Anreise und die Übernachtung.', 'Je réagis au parcours, au trajet et à l’hébergement.'),
          bi('Ich denke an die Mitglieder ohne Auto und an Frau Berger.', 'Je pense aux membres sans voiture et à Mme Berger.'),
          bi('Plan B mit wenn oder falls, Verb am Ende', 'Plan B avec wenn ou falls, verbe à la fin'),
          bi('Aufgaben verteilen und zusammenfassen', 'Répartir les tâches et résumer')],
        criteria: adapte(GRILLES.b1.oral, {
          aufgabe: 'Tâche : réaction aux trois idées de Tobias, solutions pour tous les membres, plan B en cas de pluie, répartition des tâches' }),
      },
    },
    {
      id: 'b1-x-oral-04', kind: 'mission', title: 'Présenter : vivre seul ou en colocation ?', tags: ['thema:wohnen', 'gram:relativsaetze'],
      difficulty: 2, estimatedMinutes: 20,
      lesson: { description: presenter({
        situation: ['In Ihrem Deutschkurs hält jede Person eine kurze Präsentation. Nach der Präsentation stellt Ihnen Ihr Kursleiter, Herr Lang, eine Frage.',
          'Dans votre cours d’allemand, chacun fait une courte présentation. Ensuite, votre professeur, M. Lang, vous pose une question.'],
        sujet: ['Allein wohnen oder in einer Wohngemeinschaft?', 'Vivre seul ou en colocation ?'],
        frage: ['Herrn Lang', 'M. Lang'],
        redemittel: ['In meiner Präsentation geht es um … Ich spreche zuerst über …, danach …',
          'Ich habe zwei Jahre in einer WG gewohnt, die direkt neben der Uni lag.', 'Bei uns ist es üblich, dass junge Leute lange bei den Eltern wohnen.',
          'Ein Mitbewohner, mit dem man sich gut versteht, ist fast wie ein Freund.', 'Der größte Nachteil ist für mich, dass …',
          'Zusammenfassend kann ich sagen, dass … Danke für Ihre Aufmerksamkeit!'],
      }) },
      placements: [support('b1-x-oral-04-frage', { caption: 'La question de M. Lang' })],
      mission: {
        oral: { prompt: bi('Halten Sie Ihre Präsentation (etwa drei Minuten) und folgen Sie den fünf Punkten. Beantworten Sie danach die Frage von Herrn Lang.',
          'Faites votre présentation (environ trois minutes) en suivant les cinq points, puis répondez à la question de M. Lang.'),
        maxSeconds: 240 },
        written: null,
        checklist: checklistPresentation(bi('Relativsätze: die WG, in der ich gewohnt habe', 'Relatives : die WG, in der ich gewohnt habe')),
        criteria: criteresPresentation,
      },
    },
    {
      id: 'b1-x-oral-05', kind: 'mission', title: 'Organiser une journée de nettoyage du parc', tags: ['thema:umwelt', 'gram:um-zu-damit'],
      difficulty: 3, estimatedMinutes: 15,
      lesson: { description: planifier({
        situation: ['Im Park in Ihrem Viertel liegt viel Müll. Ihre Nachbarin Frau Aydin möchte mit Ihnen einen Aufräumtag organisieren. Sie hat Ihnen eine Sprachnachricht hinterlassen. Sie sprechen sie mit „Sie“ an.',
          'Dans le parc de votre quartier, il y a beaucoup de déchets. Votre voisine, Mme Aydin, veut organiser avec vous une journée de nettoyage. Elle vous a laissé un message vocal. Vous la vouvoyez.'],
        points: ['Termin und Uhrzeit', 'Treffpunkt', 'Material (Handschuhe, Säcke)', 'Wie erfahren die Nachbarn davon?', 'Und danach?'],
        interlocuteur: ['Frau Aydin', 'Mme Aydin'],
        redemittel: ['Vielen Dank für Ihre Nachricht, Frau Aydin! Ich mache gern mit.', 'Acht Uhr ist am Sonntag vielleicht etwas früh. Was halten Sie von zehn Uhr?',
          'Um genug Handschuhe zu haben, könnten wir den Baumarkt um eine Spende bitten.',
          'Wir hängen ein Plakat ins Treppenhaus, damit alle Nachbarn Bescheid wissen.', 'Nach der Aktion könnten wir zusammen picknicken.',
          'Ich übernehme …, könnten Sie …?'],
      }) },
      placements: [support('b1-x-oral-05-aydin', { caption: 'Le message de Mme Aydin' })],
      mission: {
        oral: { prompt: bi('Rufen Sie Frau Aydin zurück und sprechen Sie auf ihre Mailbox (etwa zwei Minuten). Reagieren Sie auf ihre Vorschläge, machen Sie Vorschläge zu allen Punkten und sagen Sie, was Sie übernehmen.',
          'Rappelez Mme Aydin et laissez-lui un message (environ deux minutes) : réagissez à ses propositions, faites des propositions sur tous les points et dites ce dont vous vous chargez.'),
        maxSeconds: 180 },
        written: null,
        checklist: [bi('Ich reagiere auf Termin, Material und Information der Nachbarn.', 'Je réagis à la date, au matériel et à l’information des voisins.'),
          bi('Ziele mit um … zu oder damit', 'Buts avec um … zu ou damit'),
          bi('Ich spreche Frau Aydin mit „Sie“ an.', 'Je vouvoie Mme Aydin.'),
          bi('Ich sage, was ich übernehme.', 'Je dis ce dont je me charge.')],
        criteria: adapte(GRILLES.b1.oral, {
          aufgabe: 'Tâche : réaction aux propositions, solutions pour la date, le matériel et l’information des voisins, idée pour la suite ; registre « Sie »' }),
      },
    },
    {
      id: 'b1-x-oral-06', kind: 'mission', title: 'Présenter : manger sainement avec peu de temps', tags: ['thema:gesundheit', 'gram:sollte-ratschlag'],
      difficulty: 3, estimatedMinutes: 20,
      lesson: { description: presenter({
        situation: ['In einem Gesundheitskurs der Volkshochschule halten alle Teilnehmenden eine kurze Präsentation. Nach Ihrer Präsentation stellt Ihnen die Kursleiterin, Frau Brenner, eine Frage.',
          'Dans un cours sur la santé d’une université populaire, chaque participant fait une courte présentation. Ensuite, l’animatrice, Mme Brenner, vous pose une question.'],
        sujet: ['Gesund essen – auch mit wenig Zeit?', 'Manger sainement, même avec peu de temps ?'],
        frage: ['Frau Brenner', 'Mme Brenner'],
        redemittel: ['Mein Thema lautet … Ich gehe in drei Schritten vor: …', 'Bei mir ist es so: Mittags habe ich nur eine halbe Stunde Pause.',
          'In meinem Heimatland isst man mittags meistens warm, und zwar mit der Familie.', 'Ein Vorteil von Fertiggerichten ist …, aber sie enthalten oft viel Salz.',
          'Man sollte am Wochenende vorkochen. / Es lohnt sich, …', 'Mein Fazit: … Vielen Dank fürs Zuhören!'],
      }) },
      placements: [support('b1-x-oral-06-frage', { caption: 'La question de Mme Brenner' })],
      mission: {
        oral: { prompt: bi('Halten Sie Ihre Präsentation (etwa drei Minuten) und folgen Sie den fünf Punkten. Beantworten Sie danach die Frage von Frau Brenner.',
          'Faites votre présentation (environ trois minutes) en suivant les cinq points, puis répondez à la question de Mme Brenner.'),
        maxSeconds: 240 },
        written: null,
        checklist: checklistPresentation(bi('Ratschläge mit „man sollte …“', 'Conseils avec « man sollte … »')),
        criteria: criteresPresentation,
      },
    },
    {
      id: 'b1-x-oral-07', kind: 'mission', title: 'Planifier le week-end d’une amie en visite', tags: ['thema:kultur', 'gram:temporale-nebensaetze'],
      difficulty: 2, estimatedMinutes: 15,
      lesson: { description: planifier({
        situation: ['Ihre Freundin Inès kommt für ein Wochenende zu Besuch. Sie und Ihr Mitbewohner Jan planen das Programm. Sie wissen: Der Zug von Inès kommt am Freitag um 20.10 Uhr an, und am Sonntag fährt sie um 16 Uhr zurück. Sie liebt Musik und Natur, aber Museen findet sie langweilig.',
          'Votre amie Inès vient passer un week-end chez vous. Avec votre colocataire Jan, vous préparez le programme. Vous savez que son train arrive vendredi à 20 h 10 et qu’elle repart dimanche à 16 h. Elle adore la musique et la nature, mais trouve les musées ennuyeux.'],
        points: ['Freitagabend', 'Samstag', 'Sonntag', 'Wer holt Inès vom Bahnhof ab?', 'Was kochen oder essen wir?'],
        interlocuteur: ['Jan', 'Jan'],
        redemittel: ['Das Konzert ist eine schöne Idee, aber Inès kommt erst um 20.10 Uhr an.',
          'Bevor wir ausgehen, sollten wir ihr Gepäck nach Hause bringen.', 'Sobald sie da ist, könnten wir …',
          'Ins Museum möchte sie bestimmt nicht. Wie wäre es stattdessen mit einer Bootsfahrt?',
          'Während du sie vom Bahnhof abholst, koche ich etwas.', 'Also, dann machen wir es so: …'],
      }) },
      placements: [support('b1-x-oral-07-jan', { caption: 'Le message de Jan' })],
      mission: {
        oral: { prompt: bi('Antworten Sie Jan mit einer Sprachnachricht (etwa zwei Minuten). Reagieren Sie auf seine Ideen, denken Sie an die Zeiten und an die Wünsche von Inès und machen Sie eigene Vorschläge.',
          'Répondez à Jan par un message vocal (environ deux minutes) : réagissez à ses idées, tenez compte des horaires et des goûts d’Inès et faites vos propositions.'),
        maxSeconds: 180 },
        written: null,
        checklist: [bi('Ich reagiere auf alle drei Ideen von Jan.', 'Je réagis aux trois idées de Jan.'),
          bi('Mein Programm passt zu den Zeiten von Inès.', 'Mon programme respecte les horaires d’Inès.'),
          bi('Nebensätze mit bevor, sobald oder während', 'Subordonnées avec bevor, sobald ou während'),
          bi('Wer holt Inès ab? Am Ende fasse ich zusammen.', 'Qui va chercher Inès ? Je résume à la fin.')],
        criteria: adapte(GRILLES.b1.oral, {
          aufgabe: 'Tâche : réaction aux idées de Jan, programme compatible avec les horaires et les goûts d’Inès, accueil à la gare, résumé' }),
      },
    },
    {
      id: 'b1-x-oral-08', kind: 'mission', title: 'Présenter : comment s’informer aujourd’hui ?', tags: ['thema:medien', 'gram:dass-ob-redewiedergabe'],
      difficulty: 3, estimatedMinutes: 20,
      lesson: { description: presenter({
        situation: ['In Ihrem Deutschkurs hält jede Person eine kurze Präsentation. Nach der Präsentation stellt Ihnen ein Kursteilnehmer, Herr Demir, eine Frage.',
          'Dans votre cours d’allemand, chacun fait une courte présentation. Ensuite, un participant, M. Demir, vous pose une question.'],
        sujet: ['Nachrichten: Zeitung, Radio oder soziale Medien?', 'Les nouvelles : journal, radio ou réseaux sociaux ?'],
        frage: ['Herrn Demir', 'M. Demir'],
        redemittel: ['Ich möchte heute über … sprechen. Meine Präsentation hat drei Teile.', 'Ich informiere mich meistens über …, weil …',
          'In meinem Heimatland hören viele Leute noch Radio, besonders im Auto.', 'Viele sagen, dass soziale Medien schneller sind. Aber man weiß nicht immer, ob …',
          'Ich frage mich oft, ob eine Nachricht wirklich stimmt.', 'Zum Schluss: … Haben Sie noch Fragen?'],
      }) },
      placements: [support('b1-x-oral-08-frage', { caption: 'La question de M. Demir' })],
      mission: {
        oral: { prompt: bi('Halten Sie Ihre Präsentation (etwa drei Minuten) und folgen Sie den fünf Punkten. Beantworten Sie danach die Frage von Herrn Demir.',
          'Faites votre présentation (environ trois minutes) en suivant les cinq points, puis répondez à la question de M. Demir.'),
        maxSeconds: 240 },
        written: null,
        checklist: checklistPresentation(bi('Andere Meinungen wiedergeben: viele sagen, dass …; ob …', 'Rapporter d’autres avis : viele sagen, dass … ; ob …')),
        criteria: criteresPresentation,
      },
    },
  ],
  media: [
    son('b1-x-oral-01-malte', 'Le message vocal de Malte', [
      ['mann2', 'Hallo, hier ist Malte. Du weißt ja, Frau Krüger hört Ende des Monats auf. Ich dachte, wir machen am letzten Freitag eine '
        + 'kleine Feier, so um drei Uhr nachmittags im Besprechungsraum. Was meinst du?', 'Malte'],
      ['mann2', 'Fürs Essen könnten wir einfach Pizza bestellen. Und als Geschenk vielleicht einen Gutschein für ein Restaurant? Sie geht '
        + 'doch so gern essen. Sag mir Bescheid, was du denkst!', 'Malte'],
    ]),
    son('b1-x-oral-02-frage', 'La question de Mme Hoffmann', [
      ['frau', 'Vielen Dank für Ihre Präsentation! Ich habe noch eine Frage: Kaufen Sie auch Lebensmittel im Internet? Warum oder warum nicht?',
        'Frau Hoffmann'],
    ]),
    son('b1-x-oral-03-tobias', 'Le message vocal de Tobias', [
      ['mann', 'Hallo, Tobias hier! Wegen unseres Ausflugs: Ich würde gern am ersten Oktoberwochenende in die Berge fahren.', 'Tobias'],
      ['mann', 'Wir könnten eine lange Tour machen, ungefähr zwanzig Kilometer, mit vielen Höhenmetern. Wir fahren mit unseren Autos und '
        + 'übernachten in einer Berghütte. Was meinst du? Schick mir einfach eine Nachricht!', 'Tobias'],
    ]),
    son('b1-x-oral-04-frage', 'La question de M. Lang', [
      ['sprecher', 'Danke schön! Eine Frage noch: Was ist für Sie das größte Problem, wenn man mit anderen Menschen zusammenwohnt?', 'Herr Lang'],
    ]),
    son('b1-x-oral-05-aydin', 'Le message vocal de Mme Aydin', [
      ['frau2', 'Hallo, hier ist Elif Aydin aus dem dritten Stock. Haben Sie auch den vielen Müll im Park gesehen? Ich finde, wir sollten '
        + 'etwas tun! Wie wäre es mit einem Aufräumtag am Sonntag, dem zwölften, um acht Uhr morgens?', 'Frau Aydin'],
      ['frau2', 'Ich habe schon mit der Stadt telefoniert: Die Stadt bringt Müllsäcke und holt sie danach wieder ab. Handschuhe müssen wir '
        + 'aber selbst organisieren. Und wie sagen wir es den anderen Nachbarn? Rufen Sie mich doch zurück!', 'Frau Aydin'],
    ]),
    son('b1-x-oral-06-frage', 'La question de Mme Brenner', [
      ['frau3', 'Vielen Dank! Was würden Sie einer Person raten, die mittags nur zwanzig Minuten Pause hat?', 'Frau Brenner'],
    ]),
    son('b1-x-oral-07-jan', 'Le message vocal de Jan', [
      ['mann3', 'Hey, hier ist Jan! Wegen Inès habe ich mir Folgendes überlegt: Am Freitagabend gehen wir direkt ins Jazzkonzert im Stadtpark, '
        + 'das beginnt um zwanzig Uhr.', 'Jan'],
      ['mann3', 'Am Samstag könnten wir den ganzen Tag ins Kunstmuseum gehen, und am Sonntag frühstücken wir lange, bevor sie abfährt. '
        + 'Was meinst du?', 'Jan'],
    ]),
    son('b1-x-oral-08-frage', 'La question de M. Demir', [
      ['mann2', 'Danke für die Präsentation! Mich interessiert noch eins: Woran erkennen Sie, ob eine Nachricht im Internet wirklich stimmt?',
        'Herr Demir'],
    ]),
  ],
};

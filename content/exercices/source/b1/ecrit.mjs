// Banque B1 · production écrite (lot R6) : huit tâches corrigées sur grille : courriels personnels et contributions de forum
// de 80 à 120 mots, messages formels de 60 à 80 mots. Consignes en allemand simple avec leur traduction ([fr], bi()).
import { GRILLES, adapte, bi, image, lignes, paragraphes, support } from '../../lib.mjs';

/** Bloc titré : intertitre allemand, sa traduction, puis les lignes. */
const bloc = (titre, traduction, ...contenu) => lignes(titre, `[fr] ${traduction}`, ...contenu);
const puces = (items) => items.map(([de, fr]) => `• ${bi(de, fr)}`);
const formules = (items) => items.map((item) => `• ${item}`);

/** Description : situation, document éventuel, points à traiter, formules utiles. */
const tache = ({ situation, document = null, points, titrePoints = ['IHR TEXT', 'Votre texte'], redemittel }) => paragraphes(
  bloc('SITUATION', 'La situation', bi(...situation)),
  document,
  bloc(...titrePoints, ...puces(points)),
  bloc('REDEMITTEL', 'Formules utiles', ...formules(redemittel)),
);

export default {
  type: 'ecrit',
  objective: 'Écrire au niveau B1 des courriels personnels et des contributions de forum de 80 à 120 mots, et de courts '
    + 'messages formels : raconter, remercier, s’excuser, donner son avis et l’argumenter, résilier un contrat.',
  series: [
    {
      id: 'b1-x-ecrit-01', kind: 'mission', title: 'Raconter son installation dans une nouvelle ville', tags: ['thema:neuanfang', 'gram:praeteritum-perfekt'],
      difficulty: 1, estimatedMinutes: 25,
      lesson: { description: tache({
        situation: ['Sie sind vor drei Monaten für eine neue Stelle nach Leipzig gezogen. Ihre frühere Kollegin Jana schreibt Ihnen und möchte wissen, wie es Ihnen geht.',
          'Vous avez déménagé à Leipzig il y a trois mois pour un nouveau poste. Votre ancienne collègue Jana vous écrit : elle veut savoir comment vous allez.'],
        document: bloc('DIE E-MAIL VON JANA', 'Le courriel de Jana', 'Hallo! Wie geht es dir in Leipzig? Hast du dich schon gut eingelebt? '
          + 'Ich bin neugierig: Wie ist die neue Stelle, wie ist die Wohnung, und hast du schon Leute kennengelernt? Hier im Büro ist alles '
          + 'wie immer, wir vermissen dich! Liebe Grüße, Jana'),
        titrePoints: ['IHRE E-MAIL', 'Votre courriel'],
        points: [['Wie war der Umzug, und wie waren die ersten Wochen?', 'Comment se sont passés le déménagement et les premières semaines ?'],
          ['Was gefällt Ihnen in Leipzig, und was ist noch schwierig?', 'Qu’est-ce qui vous plaît à Leipzig, et qu’est-ce qui est encore difficile ?'],
          ['Haben Sie schon neue Kontakte? Wie haben Sie die Leute kennengelernt?', 'Avez-vous de nouveaux contacts ? Comment avez-vous rencontré ces personnes ?'],
          ['Laden Sie Jana ein und schlagen Sie einen Termin vor.', 'Invitez Jana et proposez une date.']],
        redemittel: ['Liebe Jana, vielen Dank für deine Nachricht! Entschuldige, dass ich erst jetzt antworte.',
          'Der Umzug war anstrengend, aber alles hat gut geklappt.', 'In den ersten Wochen kannte ich hier niemanden. Inzwischen …',
          'Besonders gut gefällt mir …, nur … ist noch ein Problem.', 'Über meinen Sportverein habe ich schon ein paar nette Leute kennengelernt.',
          'Hast du Lust, mich im Mai zu besuchen? Wie wäre es mit dem langen Wochenende?', 'Ich freue mich auf deine Antwort. Viele Grüße, …'],
      }) },
      mission: {
        oral: null,
        written: { prompt: bi('Schreiben Sie Jana eine E-Mail (80 bis 120 Wörter). Erzählen Sie vom Umzug und von den ersten Wochen, sagen Sie, was Ihnen gefällt und was noch schwierig ist, erzählen Sie von neuen Kontakten und laden Sie Jana ein.',
          'Écrivez à Jana un courriel de 80 à 120 mots : le déménagement et les premières semaines, ce qui vous plaît et ce qui est difficile, vos nouveaux contacts, et une invitation.'),
        maxChars: 1500, minWords: 80 },
        checklist: [bi('Anrede, Einleitung und Grußformel', 'Formule d’appel, introduction et formule finale'),
          bi('Alle vier Punkte sind behandelt.', 'Les quatre points sont traités.'),
          bi('Präteritum (war, hatte, kannte) und Perfekt richtig gebildet', 'Prétérit (war, hatte, kannte) et Perfekt bien formés'),
          bi('Konnektoren: zuerst, inzwischen, aber, deshalb', 'Connecteurs : zuerst, inzwischen, aber, deshalb'),
          bi('Ein konkreter Vorschlag für einen Besuch', 'Une proposition concrète de visite')],
        criteria: adapte(GRILLES.b1.ecrit, {
          aufgabe: 'Tâche : déménagement et premières semaines, points positifs et difficultés, nouveaux contacts, invitation avec une date ; registre « du »' }),
      },
    },
    {
      id: 'b1-x-ecrit-02', kind: 'mission', title: 'Forum : les devoirs à la maison sont-ils utiles ?', tags: ['thema:lernen', 'gram:obwohl-trotzdem'],
      difficulty: 2, estimatedMinutes: 25,
      lesson: { description: tache({
        situation: ['Im Forum einer Elternzeitschrift wird diskutiert: „Hausaufgaben – sinnvoll oder Zeitverschwendung?“ Sie lesen zwei Beiträge und schreiben dann Ihre Meinung.',
          'Sur le forum d’un magazine pour parents, on discute : « Les devoirs : utiles ou perte de temps ? » Vous lisez deux contributions, puis vous donnez votre avis.'],
        document: bloc('DIE BEITRÄGE', 'Les contributions',
          'Martina_K: Unsere Tochter sitzt jeden Abend zwei Stunden an den Hausaufgaben. Für Sport oder Freunde bleibt kaum Zeit. Die Kinder sollten in der Schule üben, nicht zu Hause.',
          'Paul_1985: Ich finde Hausaufgaben wichtig. Die Kinder lernen, selbstständig zu arbeiten, und die Eltern sehen, was in der Schule passiert.'),
        titrePoints: ['IHR BEITRAG', 'Votre contribution'],
        points: [['Sagen Sie Ihre Meinung zum Thema.', 'Donnez votre avis sur le sujet.'],
          ['Reagieren Sie auf einen der beiden Beiträge.', 'Réagissez à l’une des deux contributions.'],
          ['Begründen Sie Ihre Meinung mit einem Beispiel aus Ihrer Erfahrung.', 'Justifiez votre avis avec un exemple de votre expérience.'],
          ['Machen Sie zum Schluss einen Vorschlag.', 'Faites une proposition pour finir.']],
        redemittel: ['Ich bin der Meinung, dass … / Meiner Meinung nach …', 'Ich stimme Paul zu, denn … / Martina hat recht, wenn sie schreibt, dass …',
          'Obwohl Hausaufgaben manchmal anstrengend sind, … / Hausaufgaben sind anstrengend. Trotzdem …',
          'Als ich zur Schule gegangen bin, … / In meinem Heimatland …', 'Ich schlage vor, dass … / Es wäre besser, wenn …'],
      }) },
      placements: [support('b1-x-ecrit-02-forum', { caption: 'Le forum du magazine' })],
      mission: {
        oral: null,
        written: { prompt: bi('Schreiben Sie einen Beitrag für das Forum (80 bis 120 Wörter): Ihre Meinung, eine Reaktion auf einen Beitrag, ein Beispiel aus Ihrer Erfahrung und ein Vorschlag.',
          'Écrivez une contribution de 80 à 120 mots : votre avis, une réaction à une contribution, un exemple vécu et une proposition.'),
        maxChars: 1500, minWords: 80 },
        checklist: [bi('Meine Meinung steht am Anfang.', 'Mon avis est donné dès le début.'),
          bi('Ich nenne Martina oder Paul und reagiere.', 'Je cite Martina ou Paul et je réagis.'),
          bi('Ein Beispiel aus meiner Erfahrung', 'Un exemple tiré de mon expérience'),
          bi('obwohl (Verb am Ende) und trotzdem (Verb direkt danach)', 'obwohl (verbe à la fin) et trotzdem (verbe juste après)'),
          bi('Ein Vorschlag zum Schluss', 'Une proposition pour finir')],
        criteria: adapte(GRILLES.b1.ecrit, {
          aufgabe: 'Tâche : avis clair, réaction à une contribution, exemple vécu, proposition ; registre adapté au forum' }),
      },
    },
    {
      id: 'b1-x-ecrit-03', kind: 'mission', title: 'Annuler sa participation à un séminaire', tags: ['thema:arbeit', 'gram:konjunktiv2-hoeflichkeit'],
      difficulty: 1, estimatedMinutes: 20,
      lesson: { description: tache({
        situation: ['Sie haben sich für das Wochenendseminar „Zeitmanagement im Beruf“ am 14. und 15. November angemeldet. Leider können Sie nicht teilnehmen. Sie schreiben an die Organisatorin, Frau Richter.',
          'Vous êtes inscrit(e) au séminaire de week-end « Gérer son temps au travail » des 14 et 15 novembre. Vous ne pouvez malheureusement pas y participer. Vous écrivez à l’organisatrice, Mme Richter.'],
        document: bloc('DIE ANMELDEBESTÄTIGUNG', 'La confirmation d’inscription',
          'Seminar „Zeitmanagement im Beruf“ · 14. und 15. November, 9 bis 16 Uhr',
          'Teilnahmegebühr: 180 Euro (bezahlt) · nächster Termin: 23. und 24. Januar',
          'Bei einer Absage bis eine Woche vorher: Erstattung oder Umbuchung möglich.'),
        titrePoints: ['IHRE NACHRICHT', 'Votre message'],
        points: [['Entschuldigen Sie sich und nennen Sie den Grund.', 'Excusez-vous et donnez la raison.'],
          ['Fragen Sie, ob Sie im Januar teilnehmen können.', 'Demandez si vous pouvez participer en janvier.'],
          ['Fragen Sie sonst nach der Erstattung der Gebühr.', 'Sinon, demandez le remboursement des frais.']],
        redemittel: ['Sehr geehrte Frau Richter,', 'leider muss ich meine Teilnahme am Seminar „Zeitmanagement im Beruf“ absagen, weil …',
          'Es tut mir sehr leid, aber …', 'Wäre es möglich, am Termin im Januar teilzunehmen?',
          'Falls das nicht geht, könnten Sie mir die Gebühr bitte zurücküberweisen?', 'Vielen Dank für Ihr Verständnis. Mit freundlichen Grüßen'],
      }) },
      placements: [support('b1-x-ecrit-03-bestaetigung', { caption: 'La confirmation d’inscription' })],
      mission: {
        oral: null,
        written: { prompt: bi('Schreiben Sie Frau Richter eine kurze Nachricht (60 bis 80 Wörter). Entschuldigen Sie sich höflich, nennen Sie den Grund und fragen Sie nach einer Lösung.',
          'Écrivez à Mme Richter un court message de 60 à 80 mots : excusez-vous poliment, donnez la raison et demandez une solution.'),
        maxChars: 1000, minWords: 60 },
        checklist: [bi('Formelle Anrede und Grußformel', 'Formules d’appel et finale formelles'),
          bi('Entschuldigung und Grund (weil …)', 'Excuse et raison (weil …)'),
          bi('Höfliche Bitte: Wäre es möglich …? Könnten Sie …?', 'Demande polie : Wäre es möglich … ? Könnten Sie … ?'),
          bi('Immer „Sie“ und „Ihr“', 'Toujours « Sie » et « Ihr »')],
        criteria: adapte(GRILLES.b1.ecrit, {
          aufgabe: 'Tâche : excuse, raison, demande de participation en janvier, sinon de remboursement ; registre formel (Sie)' }),
      },
    },
    {
      id: 'b1-x-ecrit-04', kind: 'mission', title: 'Remercier ses hôtes et raconter le retour', tags: ['thema:unterwegs', 'gram:plusquamperfekt-nachdem'],
      difficulty: 2, estimatedMinutes: 25,
      lesson: { description: tache({
        situation: ['Sie haben eine Woche bei Ihren Freunden Lisa und Ben in Hamburg verbracht. Die Rückfahrt mit dem Zug war chaotisch. Jetzt sind Sie wieder zu Hause und schreiben den beiden eine E-Mail.',
          'Vous avez passé une semaine chez vos amis Lisa et Ben à Hambourg. Le retour en train a été chaotique. De retour chez vous, vous leur écrivez.'],
        titrePoints: ['IHRE E-MAIL', 'Votre courriel'],
        points: [['Bedanken Sie sich für die Woche.', 'Remerciez-les pour la semaine.'],
          ['Was hat Ihnen am besten gefallen?', 'Qu’est-ce qui vous a le plus plu ?'],
          ['Erzählen Sie von der Rückfahrt: Was ist passiert?', 'Racontez le retour : que s’est-il passé ?'],
          ['Laden Sie die beiden zu sich ein.', 'Invitez-les chez vous.']],
        redemittel: ['Liebe Lisa, lieber Ben, ich möchte mich noch einmal herzlich für die schöne Woche bedanken.',
          'Am besten hat mir der Ausflug an die Ostsee gefallen.',
          'Die Rückfahrt war ein echtes Abenteuer: Nachdem der Zug eine Stunde auf der Strecke gestanden hatte, mussten wir in Hannover umsteigen.',
          'Als ich endlich zu Hause ankam, war es schon nach Mitternacht.', 'Wann habt ihr Zeit, mich zu besuchen? Im Sommer ist es hier am schönsten.',
          'Ganz liebe Grüße und bis bald, …'],
      }) },
      mission: {
        oral: null,
        written: { prompt: bi('Schreiben Sie Lisa und Ben eine E-Mail (80 bis 120 Wörter). Bedanken Sie sich, sagen Sie, was Ihnen am besten gefallen hat, erzählen Sie von der Rückfahrt und laden Sie die beiden ein.',
          'Écrivez à Lisa et Ben un courriel de 80 à 120 mots : remerciements, ce qui vous a le plus plu, le récit du retour et une invitation.'),
        maxChars: 1500, minWords: 80 },
        checklist: [bi('Anrede an beide und Grußformel', 'Formule d’appel pour les deux et formule finale'),
          bi('Dank und ein konkretes Erlebnis', 'Remerciements et un souvenir précis'),
          bi('nachdem mit Plusquamperfekt für die Reihenfolge', 'nachdem et plus-que-parfait pour l’ordre des faits'),
          bi('Eine Einladung mit Zeitangabe', 'Une invitation avec une période')],
        criteria: adapte(GRILLES.b1.ecrit, {
          aufgabe: 'Tâche : remerciements, ce qui a le plus plu, récit du retour, invitation ; registre « ihr »' }),
      },
    },
    {
      id: 'b1-x-ecrit-05', kind: 'mission', title: 'Forum : une journée végétarienne à la cantine ?', tags: ['thema:umwelt', 'gram:wenn-falls'],
      difficulty: 3, estimatedMinutes: 25,
      lesson: { description: tache({
        situation: ['Die Kantine Ihrer Firma will einmal pro Woche einen „Veggie-Tag“ einführen: Dann gibt es nur vegetarische Gerichte. Im Forum der Firma wird heftig diskutiert. Sie schreiben auch einen Beitrag.',
          'La cantine de votre entreprise veut instaurer une « journée végétarienne » par semaine. Sur le forum de l’entreprise, la discussion est vive. Vous écrivez vous aussi une contribution.'],
        document: bloc('DIE BEITRÄGE', 'Les contributions',
          'Holger_M: Ich arbeite acht Stunden in der Werkstatt. Da brauche ich mittags ein richtiges Essen mit Fleisch. Jeder soll selbst entscheiden!',
          'Aylin_S: Endlich! Weniger Fleisch ist gut für das Klima und für die Gesundheit. Und das Gemüse kommt sogar aus der Region.'),
        titrePoints: ['IHR BEITRAG', 'Votre contribution'],
        points: [['Sagen Sie Ihre Meinung zum Veggie-Tag.', 'Donnez votre avis sur la journée végétarienne.'],
          ['Nennen Sie ein Argument dafür und ein Argument dagegen.', 'Citez un argument pour et un argument contre.'],
          ['Reagieren Sie auf Holger oder Aylin.', 'Réagissez à Holger ou à Aylin.'],
          ['Machen Sie einen Kompromissvorschlag.', 'Proposez un compromis.']],
        redemittel: ['Ich finde die Idee gut / nicht so gut, weil …', 'Einerseits …, andererseits …',
          'Holger, ich verstehe dich, aber … / Aylin hat recht: …', 'Wenn die Gerichte gut schmecken, merken viele gar nicht, dass das Fleisch fehlt.',
          'Falls nicht alle einverstanden sind, könnte man …', 'Mein Vorschlag wäre: …'],
      }) },
      placements: [support('b1-x-ecrit-05-forum', { caption: 'Le forum de l’entreprise' })],
      mission: {
        oral: null,
        written: { prompt: bi('Schreiben Sie einen Beitrag für das Forum (80 bis 120 Wörter): Ihre Meinung, ein Argument dafür und eines dagegen, eine Reaktion auf einen Beitrag und ein Kompromissvorschlag.',
          'Écrivez une contribution de 80 à 120 mots : votre avis, un argument pour et un contre, une réaction à une contribution et un compromis.'),
        maxChars: 1500, minWords: 80 },
        checklist: [bi('Meine Meinung ist klar.', 'Mon avis est clair.'),
          bi('Ein Argument dafür, ein Argument dagegen', 'Un argument pour, un argument contre'),
          bi('Ich reagiere auf Holger oder Aylin.', 'Je réagis à Holger ou à Aylin.'),
          bi('Bedingung mit wenn oder falls, Verb am Ende', 'Condition avec wenn ou falls, verbe à la fin'),
          bi('Ein Kompromiss zum Schluss', 'Un compromis pour conclure')],
        criteria: adapte(GRILLES.b1.ecrit, {
          aufgabe: 'Tâche : avis, un argument pour et un contre, réaction à une contribution, compromis ; ton respectueux' }),
      },
    },
    {
      id: 'b1-x-ecrit-06', kind: 'mission', title: 'Féliciter une amie et s’excuser de ne pas venir', tags: ['thema:beziehungen', 'gram:konjunktiv2-irreal'],
      difficulty: 2, estimatedMinutes: 25,
      lesson: { description: tache({
        situation: ['Ihre Freundin Carla heiratet am 6. Juni und hat Sie zur Hochzeit eingeladen. An diesem Tag haben Sie aber Ihre Abschlussprüfung. Sie schreiben Carla eine E-Mail.',
          'Votre amie Carla se marie le 6 juin et vous a invité(e). Mais ce jour-là, vous passez votre examen final. Vous lui écrivez un courriel.'],
        titrePoints: ['IHRE E-MAIL', 'Votre courriel'],
        points: [['Gratulieren Sie Carla und bedanken Sie sich für die Einladung.', 'Félicitez Carla et remerciez-la pour l’invitation.'],
          ['Erklären Sie, warum Sie nicht kommen können.', 'Expliquez pourquoi vous ne pouvez pas venir.'],
          ['Schlagen Sie vor, wie Sie trotzdem dabei sein können.', 'Proposez une façon d’être présent(e) malgré tout.'],
          ['Schlagen Sie ein Treffen nach der Hochzeit vor.', 'Proposez une rencontre après le mariage.']],
        redemittel: ['Liebe Carla, herzlichen Glückwunsch! Ich freue mich so für euch beide.', 'Vielen Dank für die schöne Einladung.',
          'Leider kann ich nicht kommen, weil ich genau an diesem Tag meine Abschlussprüfung habe.',
          'Wenn die Prüfung an einem anderen Tag wäre, würde ich natürlich sofort kommen.',
          'Ich könnte euch eine Videobotschaft schicken, die ihr auf dem Fest zeigen könnt.',
          'Wie wäre es, wenn wir uns nach eurer Hochzeitsreise treffen?', 'Alles Liebe, …'],
      }) },
      mission: {
        oral: null,
        written: { prompt: bi('Schreiben Sie Carla eine E-Mail (80 bis 120 Wörter). Gratulieren Sie, erklären Sie, warum Sie nicht kommen können, machen Sie einen Vorschlag für den Hochzeitstag und schlagen Sie ein Treffen vor.',
          'Écrivez à Carla un courriel de 80 à 120 mots : félicitations, raison de votre absence, une idée pour le jour du mariage et une proposition de rencontre.'),
        maxChars: 1500, minWords: 80 },
        checklist: [bi('Glückwunsch und Dank am Anfang', 'Félicitations et remerciements au début'),
          bi('Ein klarer Grund für meine Absage', 'Une raison claire à mon refus'),
          bi('Konjunktiv II: wäre, würde, könnte', 'Subjonctif II : wäre, würde, könnte'),
          bi('Ein Vorschlag für den Tag und ein Treffen danach', 'Une idée pour le jour J et une rencontre après')],
        criteria: adapte(GRILLES.b1.ecrit, {
          aufgabe: 'Tâche : félicitations et remerciements, raison de l’absence, idée pour le jour du mariage, rencontre proposée ; registre « du »' }),
      },
    },
    {
      id: 'b1-x-ecrit-07', kind: 'mission', title: 'Résilier un abonnement de salle de sport', tags: ['thema:konsum', 'gram:genitiv-praepositionen'],
      difficulty: 2, estimatedMinutes: 20,
      lesson: { description: tache({
        situation: ['Sie ziehen Ende März aus beruflichen Gründen nach Bremen. Sie haben einen Vertrag mit dem Fitnessstudio „Aktiv“ in Ihrer Stadt (Mitgliedsnummer 20417).',
          'Fin mars, vous déménagez à Brême pour votre travail. Vous avez un contrat avec la salle de sport « Aktiv » de votre ville (numéro de membre 20417).'],
        document: bloc('AUS DEM VERTRAG', 'Extrait du contrat',
          '§ 6 Kündigung: Die Mitgliedschaft kann mit einer Frist von drei Monaten gekündigt werden. Bei einem Umzug in eine andere Stadt '
          + 'ist eine Kündigung zum Monatsende möglich. Bitte legen Sie eine Meldebescheinigung bei.'),
        titrePoints: ['IHRE NACHRICHT', 'Votre message'],
        points: [['Nennen Sie Ihre Mitgliedsnummer und kündigen Sie zum 31. März.', 'Donnez votre numéro de membre et résiliez au 31 mars.'],
          ['Begründen Sie die Kündigung.', 'Justifiez la résiliation.'],
          ['Sagen Sie, welches Dokument Sie mitschicken.', 'Dites quel document vous joignez.'],
          ['Bitten Sie um eine schriftliche Bestätigung.', 'Demandez une confirmation écrite.']],
        redemittel: ['Sehr geehrte Damen und Herren,', 'hiermit kündige ich meine Mitgliedschaft (Mitgliedsnummer 20417) zum 31. März.',
          'Wegen meines Umzugs nach Bremen kann ich das Studio leider nicht mehr nutzen.',
          'Laut § 6 Ihres Vertrags ist in diesem Fall eine Kündigung zum Monatsende möglich.',
          'Eine Kopie meiner Meldebescheinigung finden Sie im Anhang.', 'Ich bitte Sie, mir die Kündigung schriftlich zu bestätigen.',
          'Mit freundlichen Grüßen'],
      }) },
      mission: {
        oral: null,
        written: { prompt: bi('Schreiben Sie dem Fitnessstudio eine Nachricht (60 bis 80 Wörter). Kündigen Sie Ihren Vertrag, nennen Sie den Grund und das Dokument im Anhang und bitten Sie um eine Bestätigung.',
          'Écrivez à la salle de sport un message de 60 à 80 mots : résiliez votre contrat, donnez la raison et le document joint, et demandez une confirmation.'),
        maxChars: 1000, minWords: 60 },
        checklist: [bi('Betreff oder klare erste Zeile: Kündigung', 'Objet ou première ligne claire : résiliation'),
          bi('Mitgliedsnummer und Datum', 'Numéro de membre et date'),
          bi('Grund mit wegen und Genitiv: wegen meines Umzugs', 'Raison avec wegen et le génitif : wegen meines Umzugs'),
          bi('Bitte um Bestätigung und formelle Grußformel', 'Demande de confirmation et formule finale formelle')],
        criteria: adapte(GRILLES.b1.ecrit, {
          aufgabe: 'Tâche : résiliation datée, numéro de membre, raison, document joint, demande de confirmation ; registre formel' }),
      },
    },
    {
      id: 'b1-x-ecrit-08', kind: 'mission', title: 'Forum : une année de service obligatoire pour les jeunes ?', tags: ['thema:gesellschaft', 'gram:zu-infinitiv'],
      difficulty: 3, estimatedMinutes: 25,
      lesson: { description: tache({
        situation: ['Ein Nachrichtenportal fragt seine Leserinnen und Leser: „Sollen alle jungen Menschen nach der Schule ein Jahr lang einen sozialen Dienst machen, zum Beispiel im Krankenhaus, im Altenheim oder im Naturschutz?“ Sie schreiben einen Beitrag.',
          'Un site d’information demande à ses lecteurs : « Tous les jeunes doivent-ils faire, après l’école, une année de service social, par exemple à l’hôpital, en maison de retraite ou dans la protection de la nature ? » Vous écrivez une contribution.'],
        document: bloc('DIE BEITRÄGE', 'Les contributions',
          'Jonas_17: Ich will nach dem Abitur sofort studieren. Ein Pflichtjahr kostet mich ein ganzes Jahr!',
          'Renate_W: Mein Sohn hat freiwillig ein Jahr in einem Altenheim gearbeitet. Danach wusste er genau, was er beruflich machen will.'),
        titrePoints: ['IHR BEITRAG', 'Votre contribution'],
        points: [['Sagen Sie, was Sie von einem Pflichtjahr halten.', 'Dites ce que vous pensez d’une année obligatoire.'],
          ['Nennen Sie Vor- und Nachteile.', 'Citez des avantages et des inconvénients.'],
          ['Erzählen Sie, wie es in Ihrem Heimatland ist.', 'Racontez comment cela se passe dans votre pays d’origine.'],
          ['Reagieren Sie auf Jonas oder Renate.', 'Réagissez à Jonas ou à Renate.']],
        redemittel: ['Ich halte ein Pflichtjahr für eine gute Idee, weil …', 'Es ist wichtig, schon jung Verantwortung zu übernehmen.',
          'Ein Vorteil ist, dass … Ein Nachteil ist allerdings, dass …', 'In meinem Heimatland gibt es …',
          'Jonas, ich kann dich verstehen, aber …', 'Statt alle zu verpflichten, könnte man …'],
      }) },
      placements: [support('b1-x-ecrit-08-forum', { caption: 'Le forum du site d’information' })],
      mission: {
        oral: null,
        written: { prompt: bi('Schreiben Sie einen Beitrag für das Forum (80 bis 120 Wörter): Ihre Meinung, Vor- und Nachteile, die Situation in Ihrem Heimatland und eine Reaktion auf einen Beitrag.',
          'Écrivez une contribution de 80 à 120 mots : votre avis, des avantages et des inconvénients, la situation dans votre pays et une réaction à une contribution.'),
        maxChars: 1500, minWords: 80 },
        checklist: [bi('Meine Meinung mit einer Begründung', 'Mon avis avec une justification'),
          bi('Mindestens ein Vorteil und ein Nachteil', 'Au moins un avantage et un inconvénient'),
          bi('Die Situation in meinem Heimatland', 'La situation dans mon pays d’origine'),
          bi('Infinitiv mit zu: Es ist wichtig, … zu …', 'Infinitif avec zu : Es ist wichtig, … zu …'),
          bi('Eine Reaktion auf Jonas oder Renate', 'Une réaction à Jonas ou à Renate')],
        criteria: adapte(GRILLES.b1.ecrit, {
          aufgabe: 'Tâche : avis justifié, avantages et inconvénients, situation dans votre pays, réaction à une contribution' }),
      },
    },
  ],
  media: [
    image('b1-x-ecrit-02-forum', 'Forum : les devoirs à la maison', 'Un forum de magazine pour parents : Martina trouve que les devoirs '
      + 'prennent trop de temps à sa fille ; Paul pense qu’ils apprennent aux enfants à travailler seuls.', {
      layout: 'forum', title: 'Hausaufgaben – sinnvoll oder Zeitverschwendung?', subtitle: 'Forum · Elternzeitschrift',
      posts: [{ author: 'Martina_K', date: 'gestern, 21:14', text: 'Unsere Tochter sitzt jeden Abend zwei Stunden an den Hausaufgaben. Für Sport oder Freunde bleibt kaum Zeit. Die Kinder sollten in der Schule üben, nicht zu Hause.' },
        { author: 'Paul_1985', date: 'heute, 07:42', text: 'Ich finde Hausaufgaben wichtig. Die Kinder lernen, selbstständig zu arbeiten, und die Eltern sehen, was in der Schule passiert.' }],
    }),
    image('b1-x-ecrit-03-bestaetigung', 'Confirmation d’inscription au séminaire', 'Une confirmation d’inscription : séminaire « Gérer son '
      + 'temps au travail » les 14 et 15 novembre, 180 euros payés, prochaine session les 23 et 24 janvier, remboursement ou report possible.', {
      layout: 'document', title: 'Anmeldebestätigung', subtitle: 'Seminar „Zeitmanagement im Beruf“', icon: 'calendar-check',
      rows: [['Termin', '14. und 15. November, 9–16 Uhr'], ['Teilnahmegebühr', '180 Euro (bezahlt)'], ['Nächster Termin', '23. und 24. Januar']],
      lines: [{ text: 'Bei einer Absage bis eine Woche vorher: Erstattung oder Umbuchung möglich.', icon: 'info' }],
      footer: 'Ihre Ansprechpartnerin: Frau Richter',
    }),
    image('b1-x-ecrit-05-forum', 'Forum : la journée végétarienne', 'Le forum d’une entreprise : Holger veut de la viande à midi et '
      + 'laisser chacun choisir ; Aylin trouve qu’une journée sans viande est bonne pour le climat et la santé.', {
      layout: 'forum', title: 'Veggie-Tag in der Kantine?', subtitle: 'Forum für alle Mitarbeitenden',
      posts: [{ author: 'Holger_M', date: 'Montag, 12:05', text: 'Ich arbeite acht Stunden in der Werkstatt. Da brauche ich mittags ein richtiges Essen mit Fleisch. Jeder soll selbst entscheiden!' },
        { author: 'Aylin_S', date: 'Montag, 12:31', text: 'Endlich! Weniger Fleisch ist gut für das Klima und für die Gesundheit. Und das Gemüse kommt sogar aus der Region.' }],
    }),
    image('b1-x-ecrit-08-forum', 'Forum : une année de service obligatoire', 'Le forum d’un site d’information : Jonas, 17 ans, refuse de '
      + 'perdre une année ; Renate raconte que l’année volontaire de son fils l’a aidé à choisir son métier.', {
      layout: 'forum', title: 'Ein Pflichtjahr für alle jungen Menschen?', subtitle: 'Leserforum',
      posts: [{ author: 'Jonas_17', date: 'heute, 16:20', text: 'Ich will nach dem Abitur sofort studieren. Ein Pflichtjahr kostet mich ein ganzes Jahr!' },
        { author: 'Renate_W', date: 'heute, 17:03', text: 'Mein Sohn hat freiwillig ein Jahr in einem Altenheim gearbeitet. Danach wusste er genau, was er beruflich machen will.' }],
    }),
  ],
};

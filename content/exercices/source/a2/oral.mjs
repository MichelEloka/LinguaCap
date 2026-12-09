// Banque A2 · production orale (lot R6) : huit tâches enregistrées et corrigées sur grille : parler de soi, raconter
// (voyage, première semaine de travail, perte d’un sac), décrire des symptômes, organiser (cadeau, déménagement) et comparer.
// Les répliques de l’interlocuteur sont des sons de synthèse (Kerstin, Thorsten et leurs variantes, débit a2-suite).
import { GRILLES, adapte, image, lignes, paragraphes, pause, son, support } from '../../lib.mjs';

/** Description d’une tâche : situation, document éventuel, points à traiter, phrases et connecteurs utiles. */
const tache = ({ situation, document = null, points, phrases }) => paragraphes(
  situation,
  document,
  lignes('À FAIRE', ...points.map((point) => `• ${point}`)),
  lignes('PHRASES UTILES', ...phrases.map((phrase) => `• ${phrase}`)),
);

export default {
  type: 'oral',
  objective: 'S’exprimer à l’oral au niveau A2 : parler de soi, raconter au passé, décrire un problème, organiser avec '
    + 'quelqu’un et comparer pour choisir, en une à deux minutes et demie.',
  series: [
    {
      id: 'a2-x-oral-01', kind: 'mission', title: 'Parler de soi au café des langues', tags: ['thema:verbes-prepositions', 'gram:verbes-prepositions-cas'],
      difficulty: 1, estimatedMinutes: 10,
      lesson: { description: tache({
        situation: 'Vous venez pour la première fois à un café des langues. L’animatrice, Svenja, pose cinq questions à chaque '
          + 'nouvelle personne. Écoutez ses questions, puis répondez-y dans l’ordre.',
        points: ['Répondez aux cinq questions, avec au moins deux phrases pour chacune.', 'Donnez un détail ou un exemple à chaque fois.',
          'Terminez par une question à Svenja.'],
        phrases: ['Ich wohne seit zwei Jahren hier. Vorher habe ich in Tunis gewohnt.',
          'Ich lerne Deutsch, weil ich hier arbeite. / …, weil meine Frau Deutsche ist.',
          'Ich interessiere mich für Musik und Fotografie.', 'Letztes Wochenende bin ich ins Kino gegangen und habe Freunde getroffen.',
          'Ich freue mich auf meinen Urlaub im Sommer.', 'Und du, Svenja? Wofür interessierst du dich?'],
      }) },
      placements: [support('a2-x-oral-01-svenja', { caption: 'Les questions de Svenja' })],
      mission: {
        oral: { prompt: 'Répondez aux cinq questions de Svenja dans l’ordre, avec un détail pour chacune (une minute et demie environ), '
          + 'puis posez-lui une question.', maxSeconds: 120 },
        written: null,
        checklist: ['Je réponds aux cinq questions, dans l’ordre.', 'J’emploie « sich interessieren für » et « sich freuen auf ».',
          'Je raconte mon dernier week-end au Perfekt.', 'Je pose une question à Svenja.'],
        criteria: adapte(GRILLES.a2.oral, {
          aufgabe: 'Tâche : réponses aux cinq questions avec un détail chacune, et une question à Svenja' }),
      },
    },
    {
      id: 'a2-x-oral-02', kind: 'mission', title: 'Raconter un voyage plein d’imprévus', tags: ['thema:reisen', 'gram:perfekt-haben-sein'],
      difficulty: 2, estimatedMinutes: 12,
      lesson: { description: tache({
        situation: 'Vous rentrez d’un week-end à Vienne : rien ne s’est passé comme prévu ! Votre ami Lukas vous a laissé un message '
          + 'vocal. Vous lui répondez par un message vocal. Les images vous rappellent le week-end.',
        document: lignes('VOTRE WEEK-END', '• Vendredi : le train a deux heures de retard.', '• Arrivée : la valise est restée dans le train.',
          '• Samedi : il pleut, visite d’un musée.', '• Dimanche : grand soleil, promenade au bord du Danube.'),
        points: ['Dites quand et comment vous êtes parti(e).', 'Racontez les deux problèmes et ce que vous avez fait.',
          'Racontez le samedi et le dimanche.', 'Donnez votre bilan, puis proposez à Lukas de vous voir.'],
        phrases: ['Hallo Lukas, danke für deine Nachricht!', 'Am Freitag bin ich mit dem Zug nach Wien gefahren.',
          'Leider hatte der Zug zwei Stunden Verspätung.', 'Dann habe ich meinen Koffer im Zug vergessen! Zum Glück hat ihn eine Frau gefunden.',
          'Am Samstag hat es geregnet, deshalb sind wir ins Museum gegangen.', 'Am Sonntag hat die Sonne geschienen.',
          'Trotzdem war das Wochenende super!', 'Wollen wir uns am Mittwoch treffen? Dann zeige ich dir die Fotos.'],
      }) },
      placements: [support('a2-x-oral-02-lukas', { caption: 'Le message de Lukas' }),
        support('a2-x-oral-02-wochenende', { caption: 'Votre week-end à Vienne' })],
      mission: {
        oral: { prompt: 'Enregistrez votre réponse à Lukas (une minute et demie à deux minutes) : le voyage, les deux problèmes et '
          + 'leur solution, le samedi et le dimanche, votre bilan et une proposition de rendez-vous.', maxSeconds: 150 },
        written: null,
        checklist: ['Je raconte dans l’ordre avec zuerst, dann, danach, am Ende.', 'J’emploie le Perfekt avec « haben » ou « sein ».',
          'J’emploie « war » et « hatte » pour décrire.', 'Je donne mon bilan avec « trotzdem » et je propose un rendez-vous.'],
        criteria: adapte(GRILLES.a2.oral, {
          aufgabe: 'Tâche : voyage raconté dans l’ordre, deux problèmes et leur solution, le week-end, bilan, proposition à Lukas' }),
      },
    },
    {
      id: 'a2-x-oral-03', kind: 'mission', title: 'Raconter sa première semaine de travail', tags: ['thema:arbeit', 'gram:praeteritum-modalverben-sein-haben'],
      difficulty: 2, estimatedMinutes: 12,
      lesson: { description: tache({
        situation: 'Vous venez de commencer un nouveau travail (dans un hôtel, un bureau, un hôpital : à vous de choisir). Votre tante '
          + 'Birgit vous appelle et veut tout savoir. Écoutez ses questions, puis répondez-lui.',
        points: ['Dites où vous travaillez et ce que vous faites.', 'Racontez ce que vous avez dû apprendre cette semaine.',
          'Parlez des collègues et de votre chef ou cheffe.', 'Donnez vos horaires.', 'Dites ce qui vous plaît et ce qui est difficile.'],
        phrases: ['Ich arbeite jetzt als Rezeptionistin in einem Hotel.', 'Am ersten Tag war ich sehr nervös.',
          'Ich musste viel lernen: das Computerprogramm, die Zimmer, die Preise.',
          'Am Anfang konnte ich nicht alles verstehen, aber die Kollegen waren sehr nett.', 'Meine Chefin hat mir viel geholfen.',
          'Ich arbeite von acht bis halb fünf.', 'Die Arbeit gefällt mir, aber der Weg ist lang.'],
      }) },
      placements: [support('a2-x-oral-03-birgit', { caption: 'Les questions de tante Birgit' })],
      mission: {
        oral: { prompt: 'Répondez à tante Birgit (une minute et demie environ) : votre poste, ce que vous avez dû apprendre, les '
          + 'collègues, vos horaires, un point positif et une difficulté.', maxSeconds: 120 },
        written: null,
        checklist: ['J’emploie war, hatte, musste et konnte pour raconter.', 'Je réponds à toutes les questions de tante Birgit.',
          'J’emploie « gefallen » avec le datif : « Die Arbeit gefällt mir ».', 'Je relie mes idées avec aber, deshalb, und.'],
        criteria: adapte(GRILLES.a2.oral, {
          aufgabe: 'Tâche : poste et lieu, tâches de la semaine, collègues, horaires, un point positif et une difficulté' }),
      },
    },
    {
      id: 'a2-x-oral-04', kind: 'mission', title: 'Organiser un cadeau commun', tags: ['thema:beziehungen', 'gram:demande-polie-koennte-waere'],
      difficulty: 2, estimatedMinutes: 12,
      lesson: { description: tache({
        situation: 'Votre amie Nadia fête ses 30 ans dans deux semaines. Avec votre ami Tim, vous voulez lui offrir un cadeau ensemble. '
          + 'Tim vous laisse un message vocal avec deux idées. Regardez votre agenda de samedi, puis répondez-lui par un message vocal.',
        document: lignes('VOTRE AGENDA DE SAMEDI', '• 9 h – 10 h 30 : coiffeur', '• 10 h 30 – 12 h : libre',
          '• 12 h – 14 h 30 : déjeuner chez votre grand-mère', '• 14 h 30 – 16 h : libre', '• 16 h : entraînement de football'),
        points: ['Donnez votre avis sur les deux idées de Tim.', 'Choisissez un cadeau (ou proposez une autre idée) et dites pourquoi.',
          'Proposez une heure pour faire les achats ensemble, d’après votre agenda.', 'Proposez un lieu de rendez-vous et un budget.'],
        phrases: ['Hallo Tim, danke für deine Nachricht!', 'Ich finde die Idee mit dem Konzert super, denn Nadia liebt Jazz.',
          'Ein Kochkurs ist auch schön, aber sie kocht nicht so gern.', 'Wie wäre es mit …? / Wir könnten auch …',
          'Am Samstag kann ich erst ab halb elf, vorher bin ich beim Friseur.', 'Treffen wir uns um halb elf vor dem Kaufhaus?',
          'Jeder zahlt 30 Euro. Passt dir das?'],
      }) },
      placements: [support('a2-x-oral-04-tim', { caption: 'Le message de Tim' }),
        support('a2-x-oral-04-kalender', { caption: 'Votre agenda de samedi' })],
      mission: {
        oral: { prompt: 'Répondez à Tim par un message vocal (une minute et demie environ) : votre avis sur ses deux idées, votre '
          + 'choix et pourquoi, une heure possible d’après votre agenda, le lieu du rendez-vous et le budget.', maxSeconds: 120 },
        written: null,
        checklist: ['Je donne mon avis sur les deux idées avec « Ich finde … » et une raison (denn, weil).',
          'Je fais une proposition avec « Wir könnten … » ou « Wie wäre es mit … ? ».',
          'Je propose une heure où Tim et moi sommes libres tous les deux.', 'Je propose un lieu et un budget.'],
        criteria: adapte(GRILLES.a2.oral, {
          aufgabe: 'Tâche : avis sur les deux idées, choix justifié, heure compatible avec les deux agendas, lieu et budget' }),
      },
    },
    {
      id: 'a2-x-oral-05', kind: 'mission', title: 'Décrire ses symptômes chez le médecin', tags: ['thema:gesundheit', 'gram:verbes-datif'],
      difficulty: 1, estimatedMinutes: 10,
      lesson: { description: tache({
        situation: 'Vous êtes malade depuis trois jours. Vous êtes chez le médecin, le docteur Petersen. Écoutez ses questions, '
          + 'puis répondez-lui.',
        points: ['Décrivez deux ou trois symptômes.', 'Dites depuis quand vous êtes malade et comment cela a commencé.',
          'Parlez de la fièvre et de ce que vous avez déjà pris.', 'Parlez de votre travail et demandez un arrêt de travail.',
          'Posez une question sur le traitement.'],
        phrases: ['Mir tut der Hals weh, und ich habe Kopfschmerzen.', 'Seit Montag fühle ich mich nicht gut. Es hat mit Husten angefangen.',
          'Gestern Abend hatte ich 38,5 Grad Fieber.', 'Ich habe schon viel Tee getrunken und eine Tablette genommen.',
          'Ich arbeite in einem Kindergarten. Können Sie mich bitte krankschreiben?', 'Wie oft soll ich die Tabletten nehmen?'],
      }) },
      placements: [support('a2-x-oral-05-arzt', { caption: 'Les questions du docteur Petersen' })],
      mission: {
        oral: { prompt: 'Répondez aux questions du docteur Petersen (une minute et demie environ) : symptômes, depuis quand, fièvre '
          + 'et médicaments, travail et arrêt de travail, puis une question sur le traitement.', maxSeconds: 120 },
        written: null,
        checklist: ['Je décris mes symptômes avec « Mir tut … weh » et « Ich habe … ».', 'Je dis depuis quand avec « seit ».',
          'Je demande un arrêt de travail poliment.', 'Je pose une question sur le traitement.'],
        criteria: adapte(GRILLES.a2.oral, {
          aufgabe: 'Tâche : symptômes, durée, fièvre et médicaments, travail et arrêt demandé, une question au médecin' }),
      },
    },
    {
      id: 'a2-x-oral-06', kind: 'mission', title: 'Organiser un déménagement entre amis', tags: ['thema:wohnen', 'gram:wechselpraepositionen-wo-wohin'],
      difficulty: 3, estimatedMinutes: 12,
      lesson: { description: tache({
        situation: 'Vous déménagez samedi prochain, de la Goethestraße 5 au Ahornweg 2. Trois amis vous aident : Aylin, Ben et Chris. '
          + 'Vous leur envoyez un message vocal pour tout organiser. Regardez votre liste.',
        document: lignes('VOTRE LISTE', '• Camionnette (der Transporter) à prendre à 8 h : Aylin a le permis.',
          '• Armoire à démonter : Ben a des outils.', '• Caisses à porter : tout le monde ! Ancien appartement au 3e étage, sans ascenseur.',
          '• Chris est libre seulement à partir de midi : le déjeuner ?', '• Nouvel appartement : canapé dans le salon, caisses à la cave.'),
        points: ['Remerciez et donnez l’heure et le lieu du rendez-vous.', 'Donnez une tâche à chaque ami.',
          'Dites où vont le canapé et les caisses dans le nouvel appartement.', 'Donnez un conseil pratique et proposez quelque chose pour le soir.'],
        phrases: ['Hallo ihr drei! Vielen Dank, dass ihr mir beim Umzug helft.',
          'Wir treffen uns am Samstag um neun Uhr vor meiner alten Wohnung in der Goethestraße 5.',
          'Aylin, kannst du bitte um acht Uhr den Transporter abholen?', 'Ben, bring bitte dein Werkzeug mit: Wir müssen den Schrank abbauen.',
          'Chris, kannst du um zwölf Uhr Pizza für alle mitbringen?', 'Das Sofa stellen wir ins Wohnzimmer, die Kisten bringen wir in den Keller.',
          'Zieht bequeme Schuhe an! Am Abend lade ich euch zum Essen ein.'],
      }) },
      placements: [support('a2-x-oral-06-liste', { caption: 'Votre liste pour le déménagement' })],
      mission: {
        oral: { prompt: 'Enregistrez un message vocal pour Aylin, Ben et Chris (une minute et demie à deux minutes) : rendez-vous, '
          + 'une tâche pour chacun, la place des meubles dans le nouvel appartement, un conseil et une invitation pour le soir.',
        maxSeconds: 150 },
        written: null,
        checklist: ['Je donne l’heure et le lieu du rendez-vous.', 'Je donne une tâche précise à chacun des trois amis.',
          'Pour dire où vont les meubles, j’emploie l’accusatif : ins Wohnzimmer, in den Keller.', 'Je remercie mes amis.'],
        criteria: adapte(GRILLES.a2.oral, {
          aufgabe: 'Tâche : rendez-vous (heure et lieu), une tâche pour chaque ami, place des meubles, conseil et remerciement' }),
      },
    },
    {
      id: 'a2-x-oral-07', kind: 'mission', title: 'Déclarer un sac perdu', tags: ['thema:demarches', 'gram:adjektivendungen'],
      difficulty: 2, estimatedMinutes: 12,
      lesson: { description: tache({
        situation: 'Hier soir, vous avez oublié votre sac dans le bus en rentrant chez vous. Vous appelez le bureau des objets trouvés '
          + '(das Fundbüro) de votre ville. Écoutez l’employé, puis répondez à ses questions.',
        points: ['Dites ce que vous avez perdu.', 'Dites quand et où, avec la ligne de bus.', 'Décrivez le sac : taille, couleur, matière, détail.',
          'Dites ce qu’il y avait dedans (trois objets).', 'Donnez vos coordonnées et remerciez.'],
        phrases: ['Guten Tag, ich habe gestern meine Tasche im Bus vergessen.', 'Ich bin um 18 Uhr mit der Linie 12 vom Bahnhof nach Hause gefahren.',
          'Es ist eine kleine schwarze Tasche aus Leder mit einem roten Anhänger.',
          'In der Tasche waren mein Geldbeutel, ein blauer Schal und ein Buch.', 'Sie erreichen mich unter der Nummer 0176 …',
          'Vielen Dank für Ihre Hilfe!'],
      }) },
      placements: [support('a2-x-oral-07-fundbuero', { caption: 'L’employé du bureau des objets trouvés' })],
      mission: {
        oral: { prompt: 'Répondez à l’employé (une minute et demie environ) : l’objet perdu, quand et où, une description précise du '
          + 'sac et de son contenu, vos coordonnées, un remerciement.', maxSeconds: 120 },
        written: null,
        checklist: ['Je dis quand et où au Perfekt.', 'Je décris le sac avec au moins deux adjectifs bien accordés (eine kleine schwarze Tasche).',
          'Je cite trois objets avec la bonne terminaison (einen blauen Schal).', 'Je donne mon numéro et je remercie.'],
        criteria: adapte(GRILLES.a2.oral, {
          aufgabe: 'Tâche : objet, moment et lieu de la perte, description précise, contenu, coordonnées, remerciement' }),
      },
    },
    {
      id: 'a2-x-oral-08', kind: 'mission', title: 'Choisir entre deux vélos d’occasion', tags: ['thema:einkaufen', 'gram:comparatif-superlatif'],
      difficulty: 3, estimatedMinutes: 12,
      lesson: { description: tache({
        situation: 'Vous cherchez un vélo d’occasion pour aller au travail, à huit kilomètres de chez vous. Vous avez trouvé deux '
          + 'annonces. Votre amie Mira s’y connaît en vélos : vous lui envoyez un message vocal pour comparer les offres et lui dire '
          + 'votre choix.',
        document: lignes('LES DEUX ANNONCES', '• Vélo A : 180 €, six ans, trois vitesses, 17 kg, sans éclairage ni antivol, '
          + 'à prendre aujourd’hui à 15 km', '• Vélo B : 250 €, deux ans, 21 vitesses, 13 kg, éclairage et antivol, à prendre samedi, '
          + 'tout près de chez vous'),
        points: ['Expliquez ce dont vous avez besoin.', 'Comparez les deux vélos sur au moins trois points.',
          'Dites quel vélo vous préférez et pourquoi.', 'Demandez à Mira son avis ou son aide.'],
        phrases: ['Hallo Mira, ich brauche deinen Rat!', 'Ich suche ein Fahrrad für den Weg zur Arbeit, das sind acht Kilometer.',
          'Fahrrad A ist billiger als Fahrrad B, aber es ist schon sechs Jahre alt.', 'Fahrrad B ist leichter und hat mehr Gänge.',
          'Am wichtigsten ist für mich das Licht, denn ich fahre auch im Winter.', 'Ich glaube, Fahrrad B ist am besten für mich.',
          'Kannst du am Samstag mitkommen und das Fahrrad ansehen?'],
      }) },
      placements: [support('a2-x-oral-08-angebote', { caption: 'Les deux annonces' })],
      mission: {
        oral: { prompt: 'Enregistrez un message vocal pour Mira (une minute et demie à deux minutes) : votre besoin, trois comparaisons, '
          + 'votre choix avec une raison et une demande d’aide.', maxSeconds: 150 },
        written: null,
        checklist: ['Je fais au moins trois comparaisons avec « -er als » (billiger als, leichter als).',
          'J’emploie un superlatif : am besten, am wichtigsten.', 'Je justifie mon choix avec « denn » ou « weil ».',
          'Je demande à Mira son avis ou son aide.'],
        criteria: adapte(GRILLES.a2.oral, {
          aufgabe: 'Tâche : besoin expliqué, trois comparaisons, choix justifié, demande d’aide à Mira' }),
      },
    },
  ],
  media: [
    son('a2-x-oral-01-svenja', 'Les questions de Svenja au café des langues', [
      ['frau3', 'Hallo und willkommen im Sprachcafé! Schön, dass du da bist. Ich habe fünf Fragen an dich.', 'Svenja'], pause(0.8),
      ['frau3', 'Erstens: Seit wann wohnst du hier in der Stadt?', 'Svenja'], pause(0.8),
      ['frau3', 'Zweitens: Warum lernst du Deutsch?', 'Svenja'], pause(0.8),
      ['frau3', 'Drittens: Wofür interessierst du dich? Was machst du in deiner Freizeit?', 'Svenja'], pause(0.8),
      ['frau3', 'Viertens: Was hast du letztes Wochenende gemacht?', 'Svenja'], pause(0.8),
      ['frau3', 'Und fünftens: Worauf freust du dich in diesem Jahr?', 'Svenja'],
    ]),
    son('a2-x-oral-02-lukas', 'Le message vocal de Lukas', [
      ['mann2', 'Hey, hier ist Lukas! Na, wie war’s in Wien? Du warst doch am Wochenende dort, oder?', 'Lukas'], pause(0.6),
      ['mann2', 'Erzähl mal, ich will alles wissen! Schick mir einfach eine Sprachnachricht. Tschüs!', 'Lukas'],
    ]),
    image('a2-x-oral-02-wochenende', 'Le week-end à Vienne', 'Quatre étapes d’un week-end à Vienne : un train avec deux heures de retard, '
      + 'une valise oubliée dans le train, la pluie le samedi avec un musée, le soleil le dimanche au bord du Danube.', {
      layout: 'route', variant: 'timeline', title: 'Mein Wochenende in Wien', stepWidth: 170,
      steps: [{ icon: 'train-front', label: 'Freitag', sub: 'zwei Stunden\nVerspätung' }, { icon: 'luggage', label: 'Ankunft', sub: 'Koffer im\nZug vergessen' },
        { icon: 'cloud-rain', label: 'Samstag', sub: 'Regen,\nMuseum' }, { icon: 'sun', label: 'Sonntag', sub: 'Sonne,\nan der Donau' }],
    }),
    son('a2-x-oral-03-birgit', 'Les questions de tante Birgit', [
      ['frau2', 'Hallo, hier ist Tante Birgit! Na, wie war deine erste Woche in der neuen Arbeit?', 'Tante Birgit'], pause(0.8),
      ['frau2', 'Was musstest du alles lernen? Und wie sind die Kollegen?', 'Tante Birgit'], pause(0.8),
      ['frau2', 'Wie lange arbeitest du jeden Tag? Und gefällt dir die Arbeit? Erzähl mal!', 'Tante Birgit'],
    ]),
    son('a2-x-oral-04-tim', 'Le message vocal de Tim', [
      ['mann3', 'Hallo, hier ist Tim! Du, Nadia wird ja bald dreißig. Ich habe zwei Ideen für ein Geschenk.', 'Tim'], pause(0.6),
      ['mann3', 'Wir könnten ihr Karten für ein Jazzkonzert schenken, sie liebt doch Jazz. Oder wir schenken ihr einen Kochkurs. '
        + 'Was meinst du?', 'Tim'], pause(0.6),
      ['mann3', 'Wollen wir am Samstag zusammen in die Stadt gehen und das Geschenk kaufen? Ich kann vormittags ab zehn Uhr und '
        + 'nachmittags bis drei. Melde dich!', 'Tim'],
    ]),
    image('a2-x-oral-04-kalender', 'Votre agenda de samedi', 'Un agenda du samedi : coiffeur de 9 h à 10 h 30, libre jusqu’à midi, déjeuner '
      + 'chez la grand-mère jusqu’à 14 h 30, libre jusqu’à 16 h, puis entraînement de football.', {
      layout: 'table', title: 'Samstag', icon: 'calendar-days', columns: ['Uhrzeit', 'Termin'],
      rows: [['9.00 – 10.30', 'Friseur'], ['10.30 – 12.00', 'frei'], ['12.00 – 14.30', 'Mittagessen bei Oma'], ['14.30 – 16.00', 'frei'],
        ['ab 16.00', 'Fußballtraining']],
      highlight: [1, 3],
    }),
    son('a2-x-oral-05-arzt', 'Les questions du docteur Petersen', [
      ['mann', 'Guten Tag! Setzen Sie sich bitte. Was fehlt Ihnen denn?', 'Dr. Petersen'], pause(0.8),
      ['mann', 'Seit wann haben Sie die Beschwerden? Und wie hat es angefangen?', 'Dr. Petersen'], pause(0.8),
      ['mann', 'Haben Sie Fieber? Nehmen Sie schon Medikamente?', 'Dr. Petersen'], pause(0.8),
      ['mann', 'Was machen Sie beruflich? Können Sie im Moment arbeiten?', 'Dr. Petersen'],
    ]),
    image('a2-x-oral-06-liste', 'Liste pour le déménagement', 'Une liste de déménagement : camionnette à 8 heures avec Aylin, armoire à '
      + 'démonter avec les outils de Ben, caisses à porter du 3e étage sans ascenseur, Chris libre à midi, canapé au salon et caisses à la cave.', {
      layout: 'document', title: 'Umzug am Samstag', subtitle: 'Goethestraße 5 → Ahornweg 2', icon: 'truck',
      lines: [{ text: 'Transporter um 8 Uhr abholen: Aylin hat einen Führerschein', icon: 'truck' },
        { text: 'Schrank abbauen: Ben hat Werkzeug', icon: 'wrench' },
        { text: 'Kisten tragen: alle! Dritter Stock, kein Aufzug', icon: 'boxes' },
        { text: 'Chris kann erst ab 12 Uhr: Mittagessen?', icon: 'pizza' },
        { text: 'Neue Wohnung: Sofa → Wohnzimmer, Kisten → Keller', icon: 'sofa' }],
    }),
    son('a2-x-oral-07-fundbuero', 'L’employé du bureau des objets trouvés', [
      ['sprecher', 'Fundbüro der Stadt, guten Tag! Wie kann ich Ihnen helfen?', 'Fundbüro'], pause(0.8),
      ['sprecher', 'Aha. Wann und wo haben Sie die Tasche verloren?', 'Fundbüro'], pause(0.8),
      ['sprecher', 'Wie sieht die Tasche aus? Welche Farbe hat sie, und ist sie groß oder klein?', 'Fundbüro'], pause(0.8),
      ['sprecher', 'Was war in der Tasche? Und wie kann ich Sie erreichen?', 'Fundbüro'],
    ]),
    image('a2-x-oral-08-angebote', 'Deux vélos d’occasion', 'Un tableau compare deux vélos : A à 180 euros, six ans, 3 vitesses, 17 kilos, '
      + 'sans éclairage, à 15 kilomètres ; B à 250 euros, deux ans, 21 vitesses, 13 kilos, avec éclairage et antivol, tout près.', {
      layout: 'table', title: 'Gebrauchte Fahrräder', icon: 'bike', columns: ['', 'Fahrrad A', 'Fahrrad B'],
      rows: [['Preis', '180 €', '250 €'], ['Alter', '6 Jahre', '2 Jahre'], ['Gänge', '3', '21'], ['Gewicht', '17 kg', '13 kg'],
        ['Licht und Schloss', 'nein', 'ja'], ['Abholung', 'heute, 15 km', 'Samstag, in der Nähe']],
    }),
  ],
};

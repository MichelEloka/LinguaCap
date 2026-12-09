// Banque A1 · compréhension écrite (lot R3, EVO-045) : dix documents courts et originaux (fiche, messages, panneau,
// annonces, invitation, avis, ticket de caisse, billet, récit d'une journée, présentation d'une collègue), six questions
// chacun. Consignes, questions et explications en français ; affirmations « Richtig / Falsch » en allemand simple.
// Les numéros a1-x-lect-11 et suivants sont réservés aux textes adaptés ajoutés par le lot M1 (_media.mjs).
import { choice, fill, image, lignes, match, niveau, support } from '../../lib.mjs';

const { richtigFalsch } = niveau('a1');

export default {
  type: 'lect',
  objective: 'Comprendre des documents courts de la vie quotidienne (fiche, message, panneau, annonce, invitation, ticket) : '
    + 'repérer le but du document, les noms, les jours, les heures, les prix et les lieux.',
  series: [
    // 01 · Fiche d'inscription (formulaire)
    {
      id: 'a1-x-lect-01', title: 'Une fiche d’inscription à un cours', tags: ['thema:hallo', 'thema:zahlen'], difficulty: 1,
      estimatedMinutes: 6,
      lesson: { description: lignes('Giulia s’inscrit à un cours d’allemand. Lisez sa fiche, puis répondez aux questions.', '',
        'ANMELDUNG – DEUTSCHKURS A1',
        'Name: Rossi',
        'Vorname: Giulia',
        'Land: Italien',
        'Wohnort: Leipzig, Bahnhofstraße 12',
        'Telefon: 0341 558219',
        'Sprachen: Italienisch, Englisch, ein bisschen Deutsch',
        'Beruf: Köchin',
        'Kurs: Montag und Mittwoch, 18 bis 20 Uhr',
        'Bemerkung: Ich arbeite mittwochs manchmal bis 19 Uhr. Gibt es den Kurs auch am Samstag?') },
      questions: [
        choice('q1', 'Que veut faire Giulia ?', [
          ['Trouver un travail de cuisinière.'], ['Suivre un cours d’allemand.', true], ['Louer un appartement à Leipzig.']],
        'Le titre de la fiche est « Anmeldung – Deutschkurs A1 » : Giulia s’inscrit (anmelden) à un cours d’allemand. Elle est déjà '
          + 'cuisinière (« Beruf: Köchin ») et elle a déjà une adresse à Leipzig.'),
        richtigFalsch('q2', 'Giulia kommt aus Italien.', 'richtig', 'La fiche indique « Land: Italien » : Giulia vient d’Italie. Elle habite '
          + 'aujourd’hui à Leipzig (« Wohnort »).'),
        richtigFalsch('q3', 'Giulia spricht schon sehr gut Deutsch.', 'falsch', 'Elle parle « ein bisschen Deutsch », c’est-à-dire un '
          + 'peu d’allemand. Ses autres langues sont l’italien et l’anglais.'),
        choice('q4', 'Quel est le métier de Giulia ?', [['Elle est cuisinière.', true], ['Elle est professeure.'], ['Elle est étudiante.']],
          '« Beruf: Köchin » : die Köchin, la cuisinière (der Koch au masculin). Au cours d’allemand, Giulia vient comme élève, pas '
            + 'comme professeure.'),
        choice('q5', 'Quand le cours a-t-il lieu ?', [
          ['Le lundi et le samedi, de 18 h à 20 h.'], ['Le mercredi et le samedi, de 18 h à 20 h.'],
          ['Le lundi et le vendredi, de 18 h à 20 h.'], ['Le lundi et le mercredi, de 18 h à 20 h.', true]],
        'La fiche indique « Kurs: Montag und Mittwoch, 18 bis 20 Uhr ». Le samedi apparaît seulement dans la question de Giulia : '
          + 'elle demande si le cours existe aussi ce jour-là.'),
        choice('q6', 'Pourquoi Giulia demande-t-elle s’il y a un cours le samedi ?', [
          ['Elle n’aime pas apprendre le soir.'], ['Elle habite loin de l’école.'], ['Elle travaille parfois tard le mercredi.', true]],
        'Dans sa remarque, elle écrit « Ich arbeite mittwochs manchmal bis 19 Uhr » : le mercredi, elle travaille parfois jusqu’à '
          + '19 h, et le cours commence à 18 h. Rien ne dit qu’elle n’aime pas le soir ni qu’elle habite loin.'),
      ],
      placements: [support('a1-x-lect-01-anmeldung', { caption: 'Anmeldung zum Deutschkurs' })],
    },

    // 02 · Messages : un rendez-vous pour le week-end
    {
      id: 'a1-x-lect-02', title: 'Des messages pour le week-end', tags: ['thema:freizeit'], difficulty: 1, estimatedMinutes: 6,
      lesson: { description: lignes('Lukas écrit à son amie Ana. Lisez leurs messages, puis répondez aux questions.', '',
        'NACHRICHTEN',
        'Lukas: Hallo Ana! Hast du am Samstag Zeit? Ich möchte schwimmen gehen. Kommst du mit?',
        'Ana: Am Samstag kann ich leider nicht. Da besuche ich meine Oma. Aber am Sonntag habe ich Zeit.',
        'Lukas: Super! Das Schwimmbad ist am Sonntag von 10 bis 18 Uhr geöffnet. Treffen wir uns um 14 Uhr am Bahnhof?',
        'Ana: Ja, gern! Ich bringe Obst und Wasser mit.',
        'Lukas: Prima, bis Sonntag!') },
      questions: [
        choice('q1', 'Que propose Lukas à Ana ?', [
          ['D’aller à la piscine.', true], ['De rendre visite à sa grand-mère.'], ['De faire les courses au marché.']],
        'Lukas écrit « Ich möchte schwimmen gehen. Kommst du mit? » : il propose d’aller nager à la piscine (das Schwimmbad). '
          + 'C’est Ana qui rend visite à sa grand-mère, samedi.'),
        richtigFalsch('q2', 'Ana hat am Samstag keine Zeit.', 'richtig', 'Ana répond « Am Samstag kann ich leider nicht » : samedi, elle '
          + 'n’est pas libre.'),
        choice('q3', 'Que fait Ana samedi ?', [
          ['Elle va nager avec Lukas.'], ['Elle travaille toute la journée.'], ['Elle rend visite à sa grand-mère.', true]],
        '« Da besuche ich meine Oma » : da renvoie au samedi ; die Oma, c’est la grand-mère. Ana va nager avec Lukas dimanche, '
          + 'pas samedi.'),
        richtigFalsch('q4', 'Das Schwimmbad ist am Sonntag geschlossen.', 'falsch', 'Lukas écrit que la piscine est « geöffnet » (ouverte) '
          + 'le dimanche, de 10 h à 18 h. geschlossen veut dire « fermé ».'),
        choice('q5', 'Où et quand se retrouvent-ils dimanche ?', [
          ['À 10 h, à la piscine.'], ['À 14 h, à la gare.', true], ['À 18 h, à la gare.'], ['À 14 h, devant la piscine.']],
        '« Treffen wir uns um 14 Uhr am Bahnhof? » : rendez-vous à 14 h à la gare (der Bahnhof), et Ana répond « Ja, gern! ». '
          + '10 h et 18 h sont les heures d’ouverture de la piscine.'),
        choice('q6', 'Qu’est-ce qu’Ana apporte ?', [
          ['Du gâteau et du café.'], ['Des sandwichs et du jus.'], ['Rien : Lukas apporte tout.'], ['Des fruits et de l’eau.', true]],
        '« Ich bringe Obst und Wasser mit » : das Obst, les fruits ; das Wasser, l’eau. Le verbe séparable mitbringen veut dire '
          + '« apporter ».'),
      ],
      placements: [support('a1-x-lect-02-nachrichten', { caption: 'Nachrichten von Lukas und Ana' })],
    },

    // 03 · Panneau d'un cabinet médical
    {
      id: 'a1-x-lect-03', title: 'Le panneau d’un cabinet médical', tags: ['thema:sante', 'gram:imperatif-sie'], difficulty: 2,
      estimatedMinutes: 7,
      lesson: { description: lignes('Vous êtes devant la porte d’un cabinet médical. Lisez le panneau, puis répondez aux questions.', '',
        'PRAXIS DR. ANNA KELLER – ALLGEMEINMEDIZIN',
        'Sprechzeiten:',
        '• Montag, Dienstag und Donnerstag: 8 bis 12 Uhr und 15 bis 18 Uhr',
        '• Mittwoch und Freitag: 8 bis 12 Uhr',
        'Termine bitte nur per Telefon: 030 4471229',
        'Haben Sie Fieber oder Husten? Bitte rufen Sie zuerst an.',
        'Vom 14. bis 25. Juli ist die Praxis geschlossen. Bitte gehen Sie in dieser Zeit zu Dr. Peter Brandt, Gartenstraße 8.') },
      questions: [
        choice('q1', 'Qu’est-ce que ce document ?', [
          ['La publicité d’une pharmacie.'], ['Les horaires d’un cabinet médical.', true], ['Une lettre du médecin à un patient.']],
        'Le panneau donne les « Sprechzeiten » (heures de consultation) de la « Praxis » de Dr. Keller, un cabinet médical. Il ne '
          + 's’adresse pas à un patient en particulier.'),
        richtigFalsch('q2', 'Am Mittwoch ist die Praxis nur am Vormittag geöffnet.', 'richtig', 'Le mercredi et le vendredi, le cabinet '
          + 'est ouvert « 8 bis 12 Uhr », donc seulement le matin (der Vormittag).'),
        choice('q3', 'Comment prend-on rendez-vous ?', [
          ['Uniquement par téléphone.', true], ['Sur place, sans appeler.'], ['Par courriel ou par lettre.']],
        '« Termine bitte nur per Telefon » : les rendez-vous (der Termin) se prennent seulement (nur) par téléphone.'),
        richtigFalsch('q4', 'Die Praxis ist im August geschlossen.', 'falsch', 'Le cabinet est fermé « vom 14. bis 25. Juli », du 14 au '
          + '25 juillet, et non en août.'),
        choice('q5', 'Vous avez de la fièvre. Que faut-il faire d’abord ?', [
          ['Aller directement au cabinet.'], ['Aller chez le docteur Brandt.'], ['Téléphoner au cabinet.', true]],
        '« Haben Sie Fieber oder Husten? Bitte rufen Sie zuerst an. » : en cas de fièvre (das Fieber) ou de toux (der Husten), on '
          + 'appelle d’abord (zuerst). anrufen est un verbe séparable : Sie rufen an.'),
        choice('q6', 'Du 14 au 25 juillet, que conseille le panneau ?', [
          ['Attendre la fin du mois de juillet.'], ['Aller aux urgences de l’hôpital.'], ['Téléphoner au docteur Keller.'],
          ['Consulter le docteur Brandt.', true]],
        '« Bitte gehen Sie in dieser Zeit zu Dr. Peter Brandt » : pendant la fermeture, les patients vont chez le docteur Brandt, '
          + 'Gartenstraße 8. L’hôpital n’est pas mentionné.'),
      ],
      placements: [support('a1-x-lect-03-praxis', { caption: 'Schild an der Praxistür' })],
    },

    // 04 · Petites annonces de logement
    {
      id: 'a1-x-lect-04', title: 'Trois petites annonces de logement', tags: ['thema:stadt'],
      difficulty: 3, estimatedMinutes: 8,
      lesson: { description: lignes('Trois personnes cherchent un logement. Lisez les annonces, puis répondez aux questions.', '',
        'ANZEIGE A',
        'Kleine Wohnung im Zentrum: 1 Zimmer, Küche, Bad, 30 m², 3. Stock. 450 Euro im Monat. Frei ab 1. Mai.',
        '',
        'ANZEIGE B',
        'Zimmer in einer WG, 15 m², ruhig, mit Balkon. Nur 5 Minuten zur Uni. 320 Euro im Monat. Keine Tiere, bitte!',
        '',
        'ANZEIGE C',
        'Große Wohnung für eine Familie: 3 Zimmer, Küche, Bad und Garten. Nicht im Zentrum, aber der Bus fährt direkt in die Stadt. '
          + '890 Euro im Monat.') },
      questions: [
        match('q1', 'Associez chaque personne à l’annonce qui lui convient.', [
          ['Tom, étudiant, n’a pas beaucoup d’argent', 'Anzeige B'],
          ['La famille Novak, avec deux enfants', 'Anzeige C'],
          ['Sara vit seule et veut habiter au centre', 'Anzeige A']],
        'B est une chambre en colocation (WG) bon marché, près de l’université : idéale pour Tom. C a trois pièces et un jardin, pour '
          + 'une famille. A est un petit appartement au centre (« im Zentrum »), pour une personne seule.'),
        choice('q2', 'Combien coûte la chambre en colocation ?', [['450 euros par mois'], ['890 euros par mois'], ['320 euros par mois', true]],
          'L’annonce B (« Zimmer in einer WG ») indique « 320 Euro im Monat ». 450 euros est le prix de l’appartement A, 890 euros '
            + 'celui de l’appartement C.'),
        richtigFalsch('q3', 'Die Wohnung A hat einen Garten.', 'falsch', 'L’appartement A a « 1 Zimmer, Küche, Bad » au troisième étage : '
          + 'pas de jardin. Seule l’annonce C parle d’un jardin (der Garten).'),
        richtigFalsch('q4', 'Das Zimmer B hat einen Balkon.', 'richtig', 'L’annonce B dit « ruhig, mit Balkon » : la chambre est calme et '
          + 'elle a un balcon.'),
        choice('q5', 'Où se trouve l’appartement C ?', [
          ['Au centre, près de l’université.'], ['Hors du centre, avec un bus direct.', true], ['À cinq minutes de la gare.']],
        '« Nicht im Zentrum, aber der Bus fährt direkt in die Stadt » : l’appartement n’est pas au centre, mais un bus va directement '
          + 'en ville. Les cinq minutes concernent la chambre B et l’université.'),
        choice('q6', 'Dans quelle annonce les animaux sont-ils interdits ?', [['Annonce B', true], ['Annonce A'], ['Annonce C']],
          'L’annonce B se termine par « Keine Tiere, bitte! » : pas d’animaux (das Tier). Les annonces A et C ne disent rien sur '
            + 'les animaux.'),
      ],
      placements: [support('a1-x-lect-04-anzeigen', { caption: 'Wohnungsanzeigen' })],
    },

    // 05 · Invitation à un anniversaire
    {
      id: 'a1-x-lect-05', title: 'Une invitation à un anniversaire', tags: ['thema:familie', 'gram:possessivartikel'], difficulty: 1,
      estimatedMinutes: 6,
      lesson: { description: lignes('Ida écrit à son ami Paul. Lisez son courriel, puis répondez aux questions.', '',
        'EINLADUNG',
        'Hallo Paul,',
        'am Samstag, den 12. Oktober, wird meine Tochter Mila sechs Jahre alt. Wir machen eine Party im Garten, von 15 bis 18 Uhr. '
          + 'Kommst du auch? Und dein Sohn Ben natürlich auch! Die Kinder spielen zusammen, und es gibt Kuchen und Saft. '
          + 'Ein Geschenk ist nicht nötig. Kannst du bis Mittwoch antworten?',
        'Liebe Grüße',
        'Ida') },
      questions: [
        choice('q1', 'Pourquoi Ida écrit-elle à Paul ?', [
          ['Pour l’inviter à une fête avec son fils.', true], ['Pour demander un cadeau pour sa fille.'], ['Pour annuler une fête d’enfants.']],
        'Ida annonce l’anniversaire de sa fille et demande « Kommst du auch? Und dein Sohn Ben natürlich auch! » : elle invite Paul '
          + 'et son fils. Elle écrit au contraire qu’un cadeau n’est pas nécessaire.'),
        choice('q2', 'Quel âge Mila va-t-elle avoir ?', [['5 ans'], ['12 ans'], ['15 ans'], ['6 ans', true]],
          '« Meine Tochter Mila wird sechs Jahre alt » : werden + âge, c’est l’âge qu’on va avoir. 12 est la date (le 12 octobre) et '
            + '15 l’heure du début de la fête.'),
        richtigFalsch('q3', 'Die Party ist am Abend.', 'falsch', 'La fête a lieu « von 15 bis 18 Uhr », de 15 h à 18 h : l’après-midi, '
          + 'pas le soir (der Abend).'),
        richtigFalsch('q4', 'Auf der Party gibt es Kuchen.', 'richtig', 'Ida écrit « es gibt Kuchen und Saft » : il y a du gâteau et du jus.'),
        choice('q5', 'Où a lieu la fête ?', [['Au restaurant.'], ['Dans un parc.'], ['Dans le jardin.', true]],
          '« Wir machen eine Party im Garten » : la fête a lieu dans le jardin (der Garten). Ni restaurant ni parc dans le message.'),
        choice('q6', 'Que doit faire Paul d’ici mercredi ?', [['Acheter un cadeau.'], ['Répondre à Ida.', true], ['Faire un gâteau.']],
          '« Kannst du bis Mittwoch antworten? » : Ida demande une réponse jusqu’à mercredi (bis Mittwoch). Le cadeau n’est pas '
            + 'nécessaire (« nicht nötig ») et le gâteau, c’est Ida qui le prépare.'),
      ],
      placements: [support('a1-x-lect-05-einladung', { caption: 'Einladung zu Milas Geburtstag' })],
    },

    // 06 · Avis au tableau d'un cours de langue
    {
      id: 'a1-x-lect-06', title: 'Un avis pour les élèves du cours', tags: ['thema:kurs', 'gram:negation-nicht-kein'], difficulty: 1,
      estimatedMinutes: 6,
      lesson: { description: lignes('La professeure du cours d’allemand a laissé un avis. Lisez-le, puis répondez aux questions.', '',
        'INFO FÜR DEN DEUTSCHKURS A1',
        'Liebe Kursteilnehmerinnen und Kursteilnehmer,',
        'diese Woche ist unser Kurs nicht in Raum 104, sondern in Raum 210, im zweiten Stock. Am Donnerstag ist kein Kurs, '
          + 'ich habe einen Termin beim Arzt. Am Freitag schreiben wir einen Test. Bitte bringen Sie ein Wörterbuch und einen '
          + 'Bleistift mit. Handys sind im Test nicht erlaubt.',
        'Viele Grüße',
        'Petra Brandt') },
      questions: [
        choice('q1', 'À qui s’adresse cet avis ?', [
          ['Aux professeurs de l’école.'], ['Aux parents des élèves.'], ['Aux élèves du cours d’allemand.', true]],
        '« Liebe Kursteilnehmerinnen und Kursteilnehmer » : les participantes et participants du cours, donc les élèves. Petra '
          + 'Brandt est leur professeure.'),
        choice('q2', 'Dans quelle salle est le cours cette semaine ?', [['Salle 104'], ['Salle 210', true], ['Salle 201']],
          '« nicht in Raum 104, sondern in Raum 210 » : nicht … sondern veut dire « non pas … mais ». La salle habituelle est la 104, '
            + 'cette semaine c’est la 210.'),
        richtigFalsch('q3', 'Am Donnerstag gibt es keinen Kurs.', 'richtig', '« Am Donnerstag ist kein Kurs » : la professeure a un '
          + 'rendez-vous chez le médecin ce jour-là.'),
        richtigFalsch('q4', 'Der Test ist am Donnerstag.', 'falsch', 'Le test a lieu vendredi : « Am Freitag schreiben wir einen Test ». '
          + 'Jeudi, il n’y a pas de cours.'),
        fill('q5', 'Complétez avec les mots de l’avis.', 'Für den Test bringen wir ein [[1]] und einen [[2]] mit.',
          [['Wörterbuch', 'ein Wörterbuch'], ['Bleistift', 'einen Bleistift']],
          '« Bitte bringen Sie ein Wörterbuch und einen Bleistift mit » : un dictionnaire (das Wörterbuch) et un crayon (der Bleistift). '
            + 'Les noms allemands prennent toujours une majuscule.'),
        choice('q6', 'Qu’est-ce qui est interdit pendant le test ?', [['Le téléphone portable', true], ['Le dictionnaire'], ['Le crayon']],
          '« Handys sind im Test nicht erlaubt » : das Handy, le téléphone portable ; nicht erlaubt, « pas autorisé ». Le '
            + 'dictionnaire et le crayon, au contraire, sont demandés.'),
      ],
      placements: [support('a1-x-lect-06-info', { caption: 'Info am Kursraum' })],
    },

    // 07 · Ticket de caisse
    {
      id: 'a1-x-lect-07', title: 'Un ticket de caisse', tags: ['thema:montants', 'thema:essen'], difficulty: 2, estimatedMinutes: 7,
      lesson: { description: lignes('Voici le ticket de caisse d’un petit magasin. Lisez-le, puis répondez aux questions.', '',
        'HOFLADEN WIESENGRUND',
        'Lindenweg 3 · Montag bis Freitag 7 bis 19 Uhr, Samstag 7 bis 14 Uhr',
        '• 2 Brötchen: 0,90 €',
        '• 1 Brot: 3,40 €',
        '• 1 Liter Milch: 1,19 €',
        '• 6 Eier: 2,49 €',
        '• 200 Gramm Käse: 2,80 €',
        '• 1 Kilo Äpfel: 2,99 €',
        'Summe: 13,77 €',
        'Bar: 20,00 € · Rückgeld: 6,23 €',
        'Vielen Dank für Ihren Einkauf!') },
      questions: [
        choice('q1', 'Combien coûte le pain ?', [['3,40 €', true], ['0,90 €'], ['2,49 €']],
          'La ligne « 1 Brot: 3,40 € » donne le prix du pain (das Brot). 0,90 € est le prix des deux petits pains (die Brötchen), '
            + '2,49 € celui des œufs.'),
        choice('q2', 'Combien coûtent les achats en tout ?', [['20,00 €'], ['6,23 €'], ['13,77 €', true]],
          '« Summe: 13,77 € » : c’est le total. 20,00 € est le billet donné (bar, en espèces) et 6,23 € la monnaie rendue.'),
        choice('q3', 'Combien d’argent le client reçoit-il en retour ?', [['7,23 €'], ['6,23 €', true], ['3,77 €'], ['13,77 €']],
          '« Rückgeld: 6,23 € » : das Rückgeld, la monnaie rendue. Le client donne 20 € pour 13,77 € d’achats : 20 – 13,77 = 6,23.'),
        richtigFalsch('q4', 'Der Kunde kauft zwei Brötchen.', 'richtig', 'La première ligne du ticket est « 2 Brötchen: 0,90 € » : deux '
          + 'petits pains.'),
        richtigFalsch('q5', 'Am Samstag ist der Laden bis 19 Uhr geöffnet.', 'falsch', 'Le samedi, le magasin ferme à 14 h (« Samstag 7 bis '
          + '14 Uhr »). Il ferme à 19 h du lundi au vendredi.'),
        match('q6', 'Associez chaque produit à son prix.', [
          ['die Milch', '1,19 €'], ['die Eier', '2,49 €'], ['der Käse', '2,80 €'], ['die Äpfel', '2,99 €']],
        'Sur le ticket : 1 Liter Milch 1,19 € ; 6 Eier 2,49 € ; 200 Gramm Käse 2,80 € ; 1 Kilo Äpfel 2,99 €. Lisez la ligne '
          + 'de chaque produit jusqu’au prix.'),
      ],
      placements: [support('a1-x-lect-07-kassenbon', { caption: 'Kassenbon vom Hofladen' })],
    },

    // 08 · Billet de train et message d'une amie
    {
      id: 'a1-x-lect-08', title: 'Un billet de train et un message', tags: ['thema:transports', 'gram:verbes-separables'], difficulty: 3,
      estimatedMinutes: 8,
      lesson: { description: lignes('Mehmet va voir son amie Clara. Lisez son billet de train et le message de Clara, puis répondez '
        + 'aux questions.', '',
        'FAHRKARTE',
        'Von: Köln Hauptbahnhof · Nach: Hamburg Hauptbahnhof',
        'Freitag, 6. Juni · Abfahrt: 9.12 Uhr, Gleis 4 · Ankunft: 13.05 Uhr',
        'Umsteigen: in Bremen · 2. Klasse · Preis: 49,90 €',
        '',
        'NACHRICHT VON CLARA',
        'Hallo Mehmet! Ich hole dich am Bahnhof ab. Ich warte am Ausgang, neben dem Café. Hat der Zug Verspätung? Dann schreibst du '
          + 'mir bitte, ja? Bis Freitag! Clara') },
      questions: [
        choice('q1', 'Où va Mehmet ?', [['À Brême'], ['À Hambourg', true], ['À Cologne']],
          '« Von: Köln … Nach: Hamburg » : il part de Cologne (von) et va à Hambourg (nach). À Brême (Bremen), il change seulement '
            + 'de train.'),
        choice('q2', 'À quelle heure le train part-il ?', [['À 13 h 05'], ['À 11 h 40'], ['À 9 h 40'], ['À 9 h 12', true]],
          '« Abfahrt: 9.12 Uhr » : die Abfahrt, le départ. 13 h 05 est l’heure d’arrivée (die Ankunft).'),
        richtigFalsch('q3', 'Mehmet steigt in Bremen um.', 'richtig', 'Le billet indique « Umsteigen: in Bremen » : Mehmet change de train '
          + 'à Brême. umsteigen est séparable : er steigt um.'),
        richtigFalsch('q4', 'Mehmet fährt in der ersten Klasse.', 'falsch', 'Le billet est en « 2. Klasse », en seconde classe.'),
        choice('q5', 'Où Clara attend-elle Mehmet ?', [
          ['Dans le café de la gare.'], ['Sur le quai, voie 4.'], ['À la sortie, à côté du café.', true]],
        '« Ich warte am Ausgang, neben dem Café » : à la sortie (der Ausgang), à côté du (neben) café, pas dedans. La voie 4 est '
          + 'celle du départ, à Cologne.'),
        choice('q6', 'Que doit faire Mehmet si son train est en retard ?', [
          ['Écrire à Clara.', true], ['Prendre un taxi.'], ['Attendre à Brême.']],
        '« Hat der Zug Verspätung? Dann schreibst du mir bitte » : die Verspätung, le retard. Clara demande un message. Elle ne parle '
          + 'ni de taxi ni d’attendre à Brême.'),
      ],
      placements: [support('a1-x-lect-08-fahrkarte', { caption: 'Fahrkarte von Mehmet' })],
    },

    // 09 · Récit d'une journée (texte suivi)
    {
      id: 'a1-x-lect-09', title: 'La journée d’un boulanger', tags: ['thema:alltag', 'gram:verbes-separables'], difficulty: 2,
      estimatedMinutes: 7,
      lesson: { description: lignes('Daniel parle de sa journée. Lisez son texte, puis répondez aux questions.', '',
        'MEIN TAG',
        'Ich heiße Daniel und ich bin Bäcker. Mein Tag beginnt sehr früh: Ich stehe um drei Uhr auf, und um vier Uhr fange ich in '
          + 'der Bäckerei an. Um zehn Uhr mache ich eine Pause und frühstücke. Ich arbeite bis zwölf Uhr. Am Nachmittag schlafe ich '
          + 'zwei Stunden. Dann hole ich meine Tochter vom Kindergarten ab. Am Abend kochen wir zusammen. Um acht Uhr gehe ich '
          + 'schon ins Bett. Am Sonntag arbeite ich nicht!') },
      questions: [
        choice('q1', 'Quel est le métier de Daniel ?', [['Cuisinier'], ['Boulanger', true], ['Chauffeur de bus']],
          '« Ich bin Bäcker » : der Bäcker, le boulanger ; il travaille « in der Bäckerei », à la boulangerie.'),
        choice('q2', 'À quelle heure Daniel commence-t-il le travail ?', [['À 4 heures', true], ['À 3 heures'], ['À 10 heures']],
          '« Um vier Uhr fange ich in der Bäckerei an » : anfangen (séparable), commencer. À 3 h, il se lève (aufstehen) ; à 10 h, '
            + 'il fait une pause.'),
        richtigFalsch('q3', 'Daniel kocht am Abend allein.', 'falsch', '« Am Abend kochen wir zusammen » : le soir, il cuisine avec sa fille '
          + '(zusammen, ensemble), pas seul (allein).'),
        richtigFalsch('q4', 'Am Nachmittag holt Daniel seine Tochter ab.', 'richtig', 'Après sa sieste, « hole ich meine Tochter vom '
          + 'Kindergarten ab » : il va chercher sa fille au jardin d’enfants. abholen est séparable.'),
        match('q5', 'Associez l’heure et l’activité de Daniel.', [
          ['um 3 Uhr', 'Daniel steht auf.'], ['um 10 Uhr', 'Daniel frühstückt.'], ['um 12 Uhr', 'Die Arbeit ist zu Ende.'],
          ['um 20 Uhr', 'Daniel geht ins Bett.']],
        'Le texte suit la journée : lever à 3 h, petit-déjeuner pendant la pause de 10 h, travail jusqu’à 12 h (bis zwölf Uhr), '
          + 'coucher à 8 h du soir, c’est-à-dire 20 h.'),
        choice('q6', 'Pourquoi Daniel se couche-t-il tôt ?', [
          ['Il travaille aussi le dimanche.'], ['Sa fille se couche aussi à 8 h.'], ['Son travail commence très tôt.', true]],
        'Il se lève à 3 h pour commencer à 4 h : « Mein Tag beginnt sehr früh ». Il ne travaille pas le dimanche, et le texte ne '
          + 'dit pas à quelle heure sa fille se couche.'),
      ],
    },

    // 10 · Présentation d'une nouvelle collègue
    {
      id: 'a1-x-lect-10', title: 'Une nouvelle collègue se présente', tags: ['thema:arbeit', 'thema:hallo'], difficulty: 2,
      estimatedMinutes: 7,
      lesson: { description: lignes('Une entreprise présente une nouvelle collègue sur son site. Lisez le texte, puis répondez aux questions.', '',
        'NEU IM TEAM: LINA PETROVA',
        'Lina kommt aus Bulgarien und wohnt jetzt in Graz. Sie ist 28 Jahre alt und arbeitet seit Montag bei uns im Büro, in Zimmer 12. '
          + 'Lina spricht Bulgarisch, Deutsch und Englisch. Sie arbeitet von Montag bis Donnerstag. Am Freitag studiert sie an der '
          + 'Universität. In ihrer Freizeit spielt sie Volleyball und kocht gern. Herzlich willkommen, Lina!') },
      questions: [
        choice('q1', 'Quel est le but de ce texte ?', [
          ['Proposer un emploi de bureau.'], ['Inviter à un match de volley.'], ['Présenter une nouvelle collègue.', true]],
        'Le titre « Neu im Team » (nouveau dans l’équipe) et la fin « Herzlich willkommen, Lina! » montrent qu’on présente une '
          + 'collègue qui vient d’arriver. Lina a déjà le poste : ce n’est pas une offre d’emploi.'),
        richtigFalsch('q2', 'Lina kommt aus Österreich.', 'falsch', '« Lina kommt aus Bulgarien » : elle vient de Bulgarie. Elle habite '
          + 'maintenant à Graz, en Autriche (Österreich).'),
        richtigFalsch('q3', 'Lina spricht drei Sprachen.', 'richtig', 'Elle parle « Bulgarisch, Deutsch und Englisch » : trois langues.'),
        choice('q4', 'Pourquoi Lina ne travaille-t-elle pas le vendredi ?', [
          ['Elle joue au volley.'], ['Elle étudie à l’université.', true], ['Elle rentre en Bulgarie.']],
        '« Am Freitag studiert sie an der Universität » : le vendredi, elle étudie. Le volley est un loisir ; le texte ne parle pas '
          + 'de voyages en Bulgarie.'),
        choice('q5', 'Où travaille Lina ?', [['Dans un bureau, salle 12', true], ['À l’université'], ['Dans un restaurant']],
          '« Sie arbeitet … bei uns im Büro, in Zimmer 12 » : das Büro, le bureau. Elle étudie à l’université mais n’y travaille pas.'),
        choice('q6', 'Que fait Lina pendant son temps libre ?', [
          ['Du tennis et de la lecture'], ['De la musique et du vélo'], ['Des promenades dans Graz'], ['Du volley et de la cuisine', true]],
        '« In ihrer Freizeit spielt sie Volleyball und kocht gern » : die Freizeit, le temps libre ; gern kochen, aimer cuisiner.'),
      ],
      placements: [support('a1-x-lect-10-team', { caption: 'Neu im Team' })],
    },
  ],

  media: [
    image('a1-x-lect-01-anmeldung', 'Fiche d’inscription de Giulia Rossi', 'Une fiche d’inscription remplie : Giulia Rossi, '
      + 'italienne, habite à Leipzig, parle italien, anglais et un peu allemand, est cuisinière et s’inscrit au cours du lundi et du '
      + 'mercredi de 18 h à 20 h ; elle demande s’il y a un cours le samedi.', {
      layout: 'form', title: 'Anmeldung', subtitle: 'Deutschkurs A1', icon: 'clipboard-list',
      fields: [
        { label: 'Name', value: 'Rossi' }, { label: 'Vorname', value: 'Giulia' },
        { label: 'Land', value: 'Italien' }, { label: 'Wohnort', value: 'Leipzig, Bahnhofstraße 12' },
        { label: 'Telefon', value: '0341 558219' }, { label: 'Beruf', value: 'Köchin' },
        { label: 'Sprachen', value: 'Italienisch, Englisch, ein bisschen Deutsch', wide: true },
        { label: 'Kurs', value: 'Montag und Mittwoch, 18 bis 20 Uhr', wide: true },
      ],
      lines: [{ icon: 'message-circle', text: 'Bemerkung: Ich arbeite mittwochs manchmal bis 19 Uhr. Gibt es den Kurs auch am Samstag?' }],
    }),
    image('a1-x-lect-02-nachrichten', 'Messages de Lukas et Ana', 'Un fil de messages sur un téléphone : Lukas propose d’aller nager samedi ; '
      + 'Ana ne peut pas, elle rend visite à sa grand-mère, mais elle est libre dimanche ; ils se retrouvent dimanche à 14 h à la gare, '
      + 'Ana apporte des fruits et de l’eau.', {
      layout: 'messages', title: 'Ana', icon: 'message-circle',
      messages: [
        { from: 'Lukas', time: '17:05', text: 'Hallo Ana! Hast du am Samstag Zeit? Ich möchte schwimmen gehen. Kommst du mit?', side: 'right' },
        { from: 'Ana', time: '17:20', text: 'Am Samstag kann ich leider nicht. Da besuche ich meine Oma. Aber am Sonntag habe ich Zeit.', side: 'left' },
        { from: 'Lukas', time: '17:22', text: 'Super! Das Schwimmbad ist am Sonntag von 10 bis 18 Uhr geöffnet. Treffen wir uns um 14 Uhr am Bahnhof?', side: 'right' },
        { from: 'Ana', time: '17:30', text: 'Ja, gern! Ich bringe Obst und Wasser mit.', side: 'left' },
        { from: 'Lukas', time: '17:31', text: 'Prima, bis Sonntag!', side: 'right' },
      ],
    }),
    image('a1-x-lect-03-praxis', 'Panneau du cabinet du docteur Keller', 'Le panneau du cabinet du docteur Anna Keller : horaires '
      + 'de consultation, rendez-vous par téléphone seulement, appeler d’abord en cas de fièvre ou de toux ; fermé du 14 au 25 juillet, '
      + 'aller alors chez le docteur Peter Brandt.', {
      layout: 'document', variant: 'sign', title: 'Praxis Dr. Anna Keller', subtitle: 'Allgemeinmedizin', icon: 'stethoscope',
      rows: [['Mo, Di, Do', '8–12 Uhr und 15–18 Uhr'], ['Mi, Fr', '8–12 Uhr'], ['Termine', 'nur per Telefon: 030 4471229']],
      lines: [{ icon: 'thermometer', text: 'Haben Sie Fieber oder Husten? Bitte rufen Sie zuerst an.' }],
      footer: 'Vom 14. bis 25. Juli ist die Praxis geschlossen. Bitte gehen Sie in dieser Zeit zu Dr. Peter Brandt, Gartenstraße 8.',
    }),
    image('a1-x-lect-04-anzeigen', 'Trois annonces de logement', 'Trois annonces : A, studio au centre, 450 euros ; B, chambre '
      + 'en colocation avec balcon près de l’université, 320 euros, pas d’animaux ; C, trois pièces avec jardin pour une famille, hors '
      + 'du centre avec un bus direct, 890 euros.', {
      layout: 'cards',
      cards: [
        { title: 'Anzeige A', subtitle: 'Wohnung im Zentrum', icon: 'building',
          lines: ['1 Zimmer, Küche, Bad', '30 m², 3. Stock', '450 Euro im Monat', 'Frei ab 1. Mai'] },
        { title: 'Anzeige B', subtitle: 'Zimmer in einer WG', icon: 'bed-double',
          lines: ['15 m², ruhig, mit Balkon', '5 Minuten zur Uni', '320 Euro im Monat', 'Keine Tiere, bitte!'] },
        { title: 'Anzeige C', subtitle: 'Wohnung für Familien', icon: 'house',
          lines: ['3 Zimmer, Küche, Bad, Garten', 'Nicht im Zentrum, Bus direkt in die Stadt', '890 Euro im Monat'] },
      ],
    }),
    image('a1-x-lect-05-einladung', 'Invitation d’Ida', 'Un courriel d’Ida à Paul : sa fille Mila a six ans le samedi 12 octobre ; fête '
      + 'dans le jardin de 15 h à 18 h, avec gâteau et jus ; Paul et son fils Ben sont invités ; pas besoin de cadeau ; répondre avant '
      + 'mercredi.', {
      layout: 'document', title: 'Einladung', subtitle: 'Milas Geburtstag', icon: 'party-popper',
      meta: [['Von', 'Ida'], ['An', 'Paul']],
      lines: ['Hallo Paul,', 'am Samstag, den 12. Oktober, wird meine Tochter Mila sechs Jahre alt. Wir machen eine Party im Garten, '
        + 'von 15 bis 18 Uhr. Kommst du auch? Und dein Sohn Ben natürlich auch!', 'Die Kinder spielen zusammen, und es gibt Kuchen '
        + 'und Saft. Ein Geschenk ist nicht nötig. Kannst du bis Mittwoch antworten?', 'Liebe Grüße, Ida'],
    }),
    image('a1-x-lect-06-info', 'Avis de la professeure', 'Un avis affiché pour le cours d’allemand A1 : cette semaine, cours en salle 210 '
      + 'au deuxième étage et non en salle 104 ; pas de cours jeudi ; test vendredi, apporter un dictionnaire et un crayon ; téléphones '
      + 'interdits pendant le test. Signé Petra Brandt.', {
      layout: 'document', title: 'Info für den Deutschkurs A1', subtitle: 'Petra Brandt', icon: 'school',
      lines: [
        { icon: 'map-pin', text: 'Diese Woche: nicht in Raum 104, sondern in Raum 210, im zweiten Stock.' },
        { icon: 'calendar', text: 'Am Donnerstag ist kein Kurs, ich habe einen Termin beim Arzt.' },
        { icon: 'pencil', text: 'Am Freitag schreiben wir einen Test. Bitte bringen Sie ein Wörterbuch und einen Bleistift mit.' },
        { icon: 'phone', text: 'Handys sind im Test nicht erlaubt.' },
      ],
    }),
    image('a1-x-lect-07-kassenbon', 'Ticket de caisse du Hofladen Wiesengrund', 'Un ticket de caisse : 2 petits pains 0,90 € ; 1 pain '
      + '3,40 € ; 1 litre de lait 1,19 € ; 6 œufs 2,49 € ; 200 g de fromage 2,80 € ; 1 kg de pommes 2,99 € ; total 13,77 € ; payé '
      + '20 € en espèces, monnaie rendue 6,23 €. Ouvert du lundi au vendredi de 7 h à 19 h, le samedi de 7 h à 14 h.', {
      layout: 'receipt', title: 'Hofladen Wiesengrund', subtitle: 'Lindenweg 3', icon: 'shopping-basket',
      lines: [['2 Brötchen', '0,90 €'], ['1 Brot', '3,40 €'], ['1 Liter Milch', '1,19 €'], ['6 Eier', '2,49 €'],
        ['200 Gramm Käse', '2,80 €'], ['1 Kilo Äpfel', '2,99 €']],
      total: ['Summe', '13,77 €'],
      notes: ['Bar: 20,00 € · Rückgeld: 6,23 €', 'Mo–Fr 7–19 Uhr · Sa 7–14 Uhr', 'Vielen Dank für Ihren Einkauf!'],
    }),
    image('a1-x-lect-08-fahrkarte', 'Billet de train de Mehmet', 'Un billet de train : de Cologne Hauptbahnhof à Hambourg Hauptbahnhof, '
      + 'vendredi 6 juin, départ 9 h 12 voie 4, arrivée 13 h 05, changement à Brême, seconde classe, 49,90 euros.', {
      layout: 'ticket', title: 'Fahrkarte', subtitle: 'Köln Hbf → Hamburg Hbf', icon: 'train-front', price: '49,90 €', stub: '2. Klasse',
      fields: [['Datum', 'Fr, 6. Juni'], ['Abfahrt', '9.12 Uhr'], ['Gleis', '4'], ['Ankunft', '13.05 Uhr'], ['Umsteigen', 'Bremen'],
        ['Reisende', '1 Erwachsener']],
    }),
    image('a1-x-lect-10-team', 'Présentation de Lina Petrova', 'Une page « Neu im Team » : Lina Petrova, 28 ans, vient de Bulgarie et '
      + 'habite à Graz ; elle travaille au bureau, salle 12, du lundi au jeudi, étudie le vendredi, parle bulgare, allemand et anglais, '
      + 'joue au volley et aime cuisiner.', {
      layout: 'document', title: 'Neu im Team: Lina Petrova', subtitle: 'Herzlich willkommen!', icon: 'users',
      rows: [['Herkunft', 'Bulgarien'], ['Wohnort', 'Graz'], ['Alter', '28 Jahre'], ['Büro', 'Zimmer 12'],
        ['Arbeitstage', 'Montag bis Donnerstag'], ['Sprachen', 'Bulgarisch, Deutsch, Englisch'], ['Hobbys', 'Volleyball, Kochen']],
    }),
  ],
};

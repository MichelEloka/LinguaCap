// Examen de passage A2 (lot C1, EVO-017) : structure imposée aux trois variantes (formes parallèles), thèmes réservés à
// chaque variante, sujets déjà pris par les modèles P2 de l'espace exercices. Rédaction des variantes : lot R10.
// Structure reprise des modèles P2 A2 (content/exercices/source/a2/certification-{1,2}.mjs), elle-même alignée sur les
// descriptions publiques des épreuves (formats imités, jamais copiés) ; profil de contrôle : level-profiles.mjs, a2.bank.exam.
import { MENTION_EXAMEN, fermee, lignes, production } from '../../lib.mjs';

// Partie de 4 points : grille propre de quatre critères (un point chacun une fois ramenée), la grille orale A2 en ayant cinq.
const GRILLE_FRAGEN = [
  { id: 'aufgabe', label: 'Tâche : quatre questions posées avec les mots des cartes, réponses aux questions entendues', maxPoints: 5 },
  { id: 'wortschatz', label: 'Vocabulaire : adapté au thème, formules d’usage', maxPoints: 5 },
  { id: 'strukturen', label: 'Structures : questions bien formées (verbe en tête ou mot interrogatif), verbe à la bonne place', maxPoints: 5 },
  { id: 'aussprache', label: 'Prononciation et intonation : claires, intonation de la question', maxPoints: 5 },
];

export default {
  levelId: 'a2',
  examen: {
    title: 'Examen de passage A2',
    description: 'Examen de fin du niveau A2 : quatre épreuves chronométrées (Lesen 30 min, Hören 30 min, Schreiben 30 min, '
      + `Sprechen 15 min), 20 points chacune ; le niveau est validé avec 60 % dans chaque épreuve. ${MENTION_EXAMEN}`,
    passPercent: 60,
    variants: [1, 2, 3],
    settings: {
      successCriteria: 'Niveau A2 validé avec au moins 60 % des points dans chacune des quatre épreuves (Lesen, Hören, Schreiben, '
        + 'Sprechen). Les productions écrites et orales sont notées sur une grille de 20 points, ramenée aux points de la partie.',
    },
  },

  epreuves: {
    lesen: {
      minutes: 30,
      strategies: lignes(
        '• Comptez environ 7 à 8 minutes par partie ; le chronomètre tourne pour toute l’épreuve, même si vous fermez la page.',
        '• Lisez d’abord les questions : elles suivent en général l’ordre du texte.',
        '• Dans un article ou un courriel, la bonne réponse redit l’information avec d’autres mots ; méfiez-vous d’un choix qui '
          + 'reprend les mots exacts du texte.',
        '• Partie 4 : une annonce ne convient que si toutes les attentes de la personne sont remplies (jour, prix, lieu). Une '
          + 'personne ne trouve aucune annonce.',
        '• Ne laissez aucune question sans réponse : une réponse vide compte comme fausse.'),
      parts: [
        fermee({ teil: 1, title: 'Ein Zeitungsartikel', estimatedMinutes: 8, items: 5, formats: ['c3'], words: [110, 150],
          supports: { images: 1 },
          task: 'Un court article de presse locale (titre, lieu, 110 à 150 mots) sur une initiative ou un événement du quotidien ; '
            + '5 questions à trois choix dans l’ordre du texte ; une image d’illustration du thème (gabarit single ou scene).',
          consigne: 'Lisez l’article, puis répondez aux questions 1 à 5 : choisissez a, b ou c.' }),
        fermee({ teil: 2, title: 'Ein Wegweiser', estimatedMinutes: 7, items: 5, formats: ['c3'], words: [50, 85],
          supports: { images: 1 },
          task: 'Le tableau d’orientation d’un lieu public (grand magasin, centre culturel, mairie, gare, hôpital…) : étages ou '
            + 'services avec ce qu’on y trouve, rendu en image et recopié dans le texte ; 5 situations, trois choix d’étage ou de service.',
          consigne: 'Lisez le panneau d’orientation et les situations 1 à 5. Où allez-vous ? Choisissez a, b ou c.' }),
        fermee({ teil: 3, title: 'Eine E-Mail', estimatedMinutes: 8, items: 5, formats: ['c3'], words: [120, 150],
          task: 'Un courriel personnel (120 à 150 mots) qui raconte au passé et annonce un projet ; 5 questions à trois choix.',
          consigne: 'Lisez le courriel, puis répondez aux questions 1 à 5 : choisissez a, b ou c.' }),
        fermee({ teil: 4, title: 'Anzeigen', estimatedMinutes: 7, items: 5, formats: ['c4'], words: [110, 150],
          task: 'Six petites annonces A à F (offres, cours, objets, services) et cinq personnes ; chaque question propose trois annonces '
            + 'et « Keine Anzeige » ; pour exactement une personne, la réponse est « Keine Anzeige ».',
          consigne: 'Lisez les six annonces A à F et les besoins des personnes 1 à 5. Quelle annonce convient ? Si aucune ne convient, '
            + 'choisissez « Keine Anzeige ».' }),
      ],
    },
    hoeren: {
      minutes: 30,
      strategies: lignes(
        '• Chaque document passe deux fois : à la première écoute, trouvez la réponse ; à la seconde, vérifiez-la.',
        '• Lisez les questions avant l’écoute et imaginez ce que vous allez entendre (un jour, une heure, une raison).',
        '• Partie 2 : notez mentalement qui fait quoi ; une personne peut d’abord refuser une tâche, puis en accepter une autre.',
        '• Partie 4 : une affirmation n’est vraie que si la personne interrogée le dit clairement.',
        '• Répondez juste après chaque document, puis concentrez-vous sur le suivant.'),
      parts: [
        fermee({ teil: 1, title: 'Ansagen und Nachrichten', estimatedMinutes: 8, items: 5, formats: ['c3'], seconds: [70, 90],
          supports: { audio: 5 },
          task: 'Cinq textes courts (14 à 18 s) : messages sur un répondeur et annonces à la radio ou au haut-parleur ; une question à '
            + 'trois choix par texte, rattachée à son son.',
          consigne: 'Vous entendez cinq textes courts, chacun deux fois. Lisez la question, écoutez, puis choisissez a, b ou c.' }),
        fermee({ teil: 2, title: 'Wer macht was?', estimatedMinutes: 7, items: 5, formats: ['c4'], seconds: [40, 60],
          supports: { audio: 1 },
          task: 'Une conversation de deux personnes (40 à 60 s) qui répartissent des tâches ou organisent une semaine (qui fait quoi, '
            + 'quel jour) ; 5 questions à quatre choix sur une même liste d’éléments.',
          consigne: 'Vous entendez une conversation, deux fois. Lisez d’abord les questions 1 à 5, puis écoutez et choisissez a, b, c ou d.' }),
        fermee({ teil: 3, title: 'Kurze Gespräche', estimatedMinutes: 8, items: 5, formats: ['c3'], seconds: [70, 90],
          supports: { audio: 5 },
          task: 'Cinq petites conversations du quotidien (12 à 20 s) : au travail, en magasin, au téléphone ; une question à trois '
            + 'choix par conversation, rattachée à son son.',
          consigne: 'Vous entendez cinq petites conversations, chacune deux fois. Lisez la question, écoutez, puis choisissez a, b ou c.' }),
        fermee({ teil: 4, title: 'Ein Interview im Radio', estimatedMinutes: 7, items: 5, formats: ['rf'], seconds: [50, 65],
          supports: { audio: 1 },
          task: 'Une interview à la radio (50 à 65 s) : une personne parle de son métier, de son loisir ou d’un projet ; 5 affirmations '
            + 'vrai ou faux dans l’ordre de l’interview.',
          consigne: 'Vous entendez une interview à la radio, deux fois. Lisez d’abord les affirmations 1 à 5, puis choisissez Richtig '
            + '(vrai) ou Falsch (faux).' }),
      ],
    },
    schreiben: {
      minutes: 30,
      strategies: lignes(
        '• Lisez la situation deux fois et soulignez mentalement les trois points à traiter : chacun compte dans la note.',
        '• Partie 1 (message à un proche) : du, phrases courtes, une phrase ou deux par point.',
        '• Partie 2 (courriel poli) : Sehr geehrte Frau … / Sehr geehrter Herr …, Sie, et Mit freundlichen Grüßen à la fin.',
        '• Reliez vos idées : und, aber, denn, deshalb, dann ; au passé, le Perfekt (ich habe … gemacht, ich bin … gefahren).',
        '• Gardez trois minutes pour relire : verbe à la bonne place, majuscule des noms, tous les points traités.'),
      parts: [
        production({ teil: 1, title: 'Eine kurze Nachricht schreiben', estimatedMinutes: 12, maxPoints: 10, grille: 'ecrit',
          written: { minWords: 20, maxChars: 500 },
          task: 'Message court (20 à 30 mots) à un ami, un collègue ou un voisin connu : s’excuser, prévenir, demander un service ; '
            + 'trois points imposés dans la consigne (prompt), registre du.',
          consigne: 'Lisez la situation et les trois points. Écrivez votre message (20 à 30 mots) dans le champ ci-dessous.' }),
        production({ teil: 2, title: 'Eine E-Mail schreiben', estimatedMinutes: 18, maxPoints: 10, grille: 'ecrit',
          written: { minWords: 30, maxChars: 800 },
          task: 'Courriel poli (environ 40 mots) à une personne ou un service peu connu (agence, école, club, entreprise) : '
            + 'demander, réclamer, s’inscrire ; trois points imposés, registre Sie.',
          consigne: 'Lisez la situation et les trois points. Écrivez votre courriel (environ 40 mots, registre poli) dans le champ '
            + 'ci-dessous.' }),
      ],
    },
    sprechen: {
      minutes: 15,
      strategies: lignes(
        '• Écoutez toute la consigne enregistrée avant d’enregistrer votre réponse.',
        '• Partie 1 : répondez par des phrases complètes, puis posez vos quatre questions avec les cartes.',
        '• Partie 2 : parlez une à deux minutes ; suivez les mots-clés de la carte et donnez un exemple pour chacun.',
        '• Partie 3 : réagissez à chaque proposition (« Das passt mir gut », « Da kann ich leider nicht »), proposez une autre '
          + 'solution, puis mettez-vous d’accord.',
        '• Parlez sans lire un texte préparé : quelques mots-clés suffisent.'),
      parts: [
        production({ teil: 1, title: 'Fragen zur Person', estimatedMinutes: 4, maxPoints: 4, grille: GRILLE_FRAGEN, oral: { maxSeconds: 150 },
          supports: { audio: 1, images: 1 },
          task: 'Un partenaire simulé (son) pose quatre questions personnelles ; l’élève répond puis lui pose une question avec chacune '
            + 'de ses quatre cartes (image, gabarit cards, recopiées dans la description).',
          consigne: 'Écoutez votre interlocuteur. Répondez à ses questions, puis posez-lui une question avec chacune de vos cartes.' }),
        production({ teil: 2, title: 'Über sich sprechen', estimatedMinutes: 5, maxPoints: 8, grille: 'oral', oral: { maxSeconds: 180 },
          supports: { audio: 1, images: 1 },
          task: 'Une carte de thème avec quatre mots-clés (image, recopiée dans la description) ; l’élève parle une à deux minutes de sa '
            + 'vie sur ce thème, puis répond à la dernière question de l’examinatrice (son).',
          consigne: 'Écoutez l’examinatrice. Parlez ensuite une à deux minutes à l’aide des quatre mots-clés, puis répondez à sa '
            + 'dernière question.' }),
        production({ teil: 3, title: 'Gemeinsam etwas planen', estimatedMinutes: 6, maxPoints: 8, grille: 'oral', oral: { maxSeconds: 180 },
          supports: { audio: 1, images: 1 },
          task: 'Organiser quelque chose avec un partenaire simulé (son) à l’aide de son agenda (image, gabarit list, recopié dans la '
            + 'description) : réagir à ses propositions, proposer un moment libre pour les deux, s’accorder sur un détail pratique.',
          consigne: 'Écoutez votre interlocutrice. Regardez votre agenda, réagissez à ses propositions et trouvez ensemble un moment '
            + 'qui convient à tous les deux.' }),
      ],
    },
  },

  // Thèmes réservés : chaque variante tire ses situations de sa liste, sans emprunter celles d'une autre variante ni des
  // modèles P2 (dejaPris). Les thèmes viennent du cours A2.
  variantes: {
    1: { title: 'Einkaufen und Dienstleistungen', themes: [
      'faire des achats : soldes, échanger un article, garantie', 'services du quartier : coiffeur, cordonnerie, réparation de '
        + 'téléphone', 'marché aux puces et vente d’objets d’occasion', 'commander en ligne et la livraison', 'à la banque ou au '
        + 'bureau des objets trouvés', 'un nouveau commerce ouvre dans la rue'] },
    2: { title: 'Gesundheit, Sport und Ernährung', themes: [
      'un club de sport ou un cours de natation pour adultes', 'manger sainement, un cours de cuisine', 'chez le médecin : '
        + 'symptômes, conseils, ordonnance', 'une randonnée ou une course populaire en groupe', 'une semaine sans voiture, bouger '
        + 'au quotidien', 'prendre soin de soi : sommeil, pauses, stress au travail'] },
    3: { title: 'Familie, Schule und Feste', themes: [
      'la fête de l’école ou de la crèche', 'garde d’enfants et baby-sitting', 'un anniversaire ou un mariage dans la famille',
      'la bibliothèque des enfants et les devoirs', 'une sortie de famille au zoo ou à la ferme', 'grands-parents et voisins qui '
        + 's’entraident'] },
  },

  // Sujets, situations et prénoms des modèles P2 A2 (« Wohnen und Arbeiten », « Reisen und Freizeit ») : à ne pas reprendre.
  dejaPris: {
    titres: ['Wohnen und Arbeiten', 'Reisen und Freizeit'],
    situations: ['jardin partagé dans une cour d’immeuble', 'magasin de meubles « Wohnwelt »', 'courriel de Tobias : nouvel emploi '
      + 'à Stuttgart et recherche d’appartement', 'annonces : cours de langue pour le travail, objets d’occasion, livreur, chambre en '
      + 'colocation', 'gérance : contrôle du chauffage, S-Bahn, candidature, salon de l’emploi, réunion', 'planning du ménage en '
      + 'colocation', 'cantine, loyer, retard, machine à laver, colis', 'interview d’une menuisière', 'SMS de retard au restaurant',
    'courriel à la gérance : robinet et lumière', 'déménagement de Paula', 'centre culturel', 'semaine à Hambourg', 'quai de gare, '
      + 'cabinet médical, météo, vol, musée', 'petit déjeuner, billet, pharmacie, veste, vacances', 'courriel à la professeure du cours'],
    prenoms: ['Sandra Vogel', 'Tobias', 'Johanna', 'Malik', 'Frau Kaiser', 'Herr Brandner', 'Marie', 'Jakob', 'Lena', 'Mira',
      'Amira Haddad', 'Paul', 'Sven', 'Julia', 'Paula', 'Max', 'Ulla', 'Tim', 'Sara', 'Doris Engel', 'Nadia', 'Lukas', 'Frau Hofmann',
      'Herr Wagner'],
  },
};

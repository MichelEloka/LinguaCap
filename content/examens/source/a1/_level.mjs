// Examen de passage A1 (lot C1, EVO-017) : structure imposée aux trois variantes (formes parallèles), thèmes réservés à
// chaque variante, sujets déjà pris par les modèles P2 de l'espace exercices. Rédaction des variantes : lot R9.
// Structure reprise des modèles P2 A1 (content/exercices/source/a1/certification-{1,2}.mjs), elle-même alignée sur les
// descriptions publiques des épreuves (formats imités, jamais copiés) ; profil de contrôle : level-profiles.mjs, a1.bank.exam.
import { MENTION_EXAMEN, fermee, lignes, production } from '../../lib.mjs';

// Partie de 3 points : grille propre de trois critères (un point chacun une fois ramenée), la grille orale A1 en ayant quatre.
const GRILLE_PRESENTATION = [
  { id: 'aufgabe', label: 'Tâche : au moins six informations sur vous (nom, âge, pays, ville, langues, métier, loisirs)', maxPoints: 8 },
  { id: 'sprache', label: 'Langue : mots simples et phrases courtes, verbe à la bonne place', maxPoints: 6 },
  { id: 'aussprache', label: 'Prononciation : compréhensible malgré l’accent', maxPoints: 6 },
];

export default {
  levelId: 'a1',
  examen: {
    title: 'Examen de passage A1',
    description: 'Examen de fin du niveau A1 : quatre épreuves chronométrées (Lesen 25 min, Hören 20 min, Schreiben 20 min, '
      + `Sprechen 15 min), 15 points chacune ; le niveau est validé avec 60 % dans chaque épreuve. ${MENTION_EXAMEN}`,
    passPercent: 60,
    variants: [1, 2, 3],
    settings: {
      successCriteria: 'Niveau A1 validé avec au moins 60 % des points dans chacune des quatre épreuves (Lesen, Hören, Schreiben, '
        + 'Sprechen). Les productions écrites et orales sont notées sur une grille de 20 points, ramenée aux points de la partie.',
    },
  },

  epreuves: {
    lesen: {
      minutes: 25,
      strategies: lignes(
        '• Le chronomètre tourne pour toute l’épreuve : environ 8 minutes par partie. Gardez une minute pour vérifier vos réponses.',
        '• Lisez la consigne et les questions avant le texte : vous savez quelles informations chercher.',
        '• Cherchez les mots importants (jour, heure, prix, lieu). Vous n’avez pas besoin de comprendre chaque mot.',
        '• Vrai ou faux : un seul détail différent (un autre jour, un autre prix) rend l’affirmation fausse.',
        '• Une question difficile ? Choisissez une réponse, passez à la suivante et revenez-y s’il reste du temps.'),
      parts: [
        fermee({ teil: 1, title: 'Zwei Nachrichten', estimatedMinutes: 8, items: 5, formats: ['rf'], words: [90, 140],
          task: 'Deux messages personnels courts (courriel, SMS, mot sur une porte), de 40 à 70 mots chacun, sur la vie de tous les '
            + 'jours ; 5 affirmations vrai ou faux (« Text 1 · … », « Text 2 · … »), au moins deux vraies et deux fausses.',
          consigne: 'Lisez les deux messages, puis les affirmations 1 à 5. Pour chaque affirmation, choisissez Richtig (vrai) '
            + 'ou Falsch (faux).' }),
        fermee({ teil: 2, title: 'Wo finden Sie Informationen?', estimatedMinutes: 9, items: 5, formats: ['c3'],
          task: 'Cinq situations de la vie quotidienne ; chaque question donne trois courtes annonces ou rubriques (horaires, offres, '
            + 'pages d’un site) en choix a, b, c ; une seule répond à la situation, les deux autres s’en approchent (autre jour, '
            + 'autre service, autre lieu).',
          consigne: 'Lisez chaque situation et les trois annonces a, b et c. Quelle annonce donne l’information qui convient ?' }),
        fermee({ teil: 3, title: 'Schilder und Aushänge', estimatedMinutes: 8, items: 5, formats: ['rf'], words: [60, 110],
          supports: { images: 5 },
          task: 'Cinq panneaux ou affichettes (porte d’un magasin, couloir, vitrine, arrêt…), chacun rendu en image (gabarit sign) et '
            + 'recopié dans le texte (« SCHILD 1 » …) ; une affirmation vrai ou faux par panneau, rattachée à son image.',
          consigne: 'Lisez les cinq panneaux. Pour chaque affirmation, choisissez Richtig (vrai) ou Falsch (faux).' }),
      ],
    },
    hoeren: {
      minutes: 20,
      strategies: lignes(
        '• Chaque document passe deux fois. Avant la première écoute, lisez la question et les réponses : vous savez quoi écouter.',
        '• Pendant la première écoute, repérez l’information demandée (heure, prix, jour, lieu) ; vérifiez-la pendant la seconde.',
        '• On entend souvent deux heures ou deux prix : la bonne réponse est celle que les personnes choisissent à la fin.',
        '• Répondez à chaque question tout de suite après le document, puis passez au suivant.'),
      parts: [
        fermee({ teil: 1, title: 'Kurze Gespräche', estimatedMinutes: 7, items: 6, formats: ['c3'], seconds: [90, 130],
          supports: { audio: 6 },
          task: 'Six conversations courtes (deux personnes, 15 à 25 s chacune) : achats, rendez-vous, chemin, horaires ; une question '
            + 'à trois choix par conversation, chacune avec son son (support rattaché à la question).',
          consigne: 'Vous entendez six courtes conversations, chacune deux fois. Lisez la question, écoutez, puis choisissez a, b ou c.' }),
        fermee({ teil: 2, title: 'Durchsagen', estimatedMinutes: 5, items: 4, formats: ['rf'], seconds: [45, 65],
          supports: { audio: 4 },
          task: 'Quatre annonces publiques (gare, magasin, radio, piscine…), 10 à 15 s chacune, une seule voix ; une affirmation vrai '
            + 'ou faux par annonce, rattachée à son son.',
          consigne: 'Vous entendez quatre annonces, chacune deux fois. Pour chaque affirmation, choisissez Richtig (vrai) ou Falsch (faux).' }),
        fermee({ teil: 3, title: 'Nachrichten am Telefon', estimatedMinutes: 8, items: 5, formats: ['c3'], seconds: [65, 85],
          supports: { audio: 5 },
          task: 'Cinq messages laissés sur un répondeur (12 à 18 s chacun) : un changement d’heure, de lieu, une demande ; une question '
            + 'à trois choix par message, rattachée à son son.',
          consigne: 'Vous entendez cinq messages sur un répondeur, chacun deux fois. Lisez la question, écoutez, puis choisissez a, b ou c.' }),
      ],
    },
    schreiben: {
      minutes: 20,
      strategies: lignes(
        '• Partie 1 : cherchez chaque information dans le texte et recopiez-la exactement (nombres, code postal, nom de la ville).',
        '• Partie 2 : écrivez au moins une phrase pour chacun des trois points ; chaque point oublié coûte des points.',
        '• Phrases courtes : sujet, verbe en deuxième position, complément. Commencez par une salutation et terminez par une formule.',
        '• Du ou Sie ? Tutoyez un ami, vouvoyez une personne que vous ne connaissez pas bien.',
        '• Gardez deux minutes pour relire : majuscule des noms, verbe à la bonne place, rien n’oublié.'),
      parts: [
        production({ teil: 1, title: 'Ein Formular ausfüllen', estimatedMinutes: 8, maxPoints: 5, grille: 'ecrit',
          written: { minWords: 5, maxChars: 300 }, supports: { images: 1 },
          task: 'Un court texte (60 à 90 mots) présente une personne ; un formulaire (image, gabarit form) a cinq champs vides (1 à 5) '
            + 'à remplir avec des informations du texte ; le formulaire est aussi recopié dans la description.',
          consigne: 'Lisez le texte, puis le formulaire. Cinq informations manquent : écrivez-les, une par ligne, avec le numéro du champ.' }),
        production({ teil: 2, title: 'Eine Nachricht schreiben', estimatedMinutes: 12, maxPoints: 10, grille: 'ecrit',
          written: { minWords: 20, maxChars: 600 },
          task: 'Situation personnelle simple (inviter, s’excuser, demander quelque chose) ; message d’environ 30 mots à un ami ou à '
            + 'une personne connue, avec trois points imposés dans la consigne (prompt).',
          consigne: 'Lisez la situation et les trois points. Écrivez votre message (environ 30 mots) dans le champ ci-dessous.' }),
      ],
    },
    sprechen: {
      minutes: 15,
      strategies: lignes(
        '• Écoutez la consigne enregistrée jusqu’au bout avant d’appuyer sur « Enregistrer ».',
        '• Parlez lentement et clairement ; une phrase simple et juste vaut mieux qu’une phrase longue.',
        '• Partie 1 : dites au moins six informations sur vous (nom, âge, pays, ville, langues, métier, loisirs).',
        '• Parties 2 et 3 : utilisez le mot de chaque carte dans une question ou une demande complète (« Haben Sie … ? », « Kann ich … ? »).',
        '• Un mot vous manque ? Dites-le autrement et continuez.'),
      parts: [
        production({ teil: 1, title: 'Sich vorstellen', estimatedMinutes: 5, maxPoints: 3, grille: GRILLE_PRESENTATION, oral: { maxSeconds: 90 },
          supports: { audio: 1 },
          task: 'L’examinatrice ou l’examinateur (son) salue et pose les questions de présentation ; l’élève se présente en une '
            + 'minute environ à l’aide de mots-clés affichés (Name, Alter, Land…).',
          consigne: 'Écoutez l’examinatrice. Présentez-vous ensuite en une minute environ : vous pouvez vous aider des mots-clés.' }),
        production({ teil: 2, title: 'Fragen stellen und antworten', estimatedMinutes: 5, maxPoints: 6, grille: 'oral', oral: { maxSeconds: 90 },
          supports: { audio: 1, images: 1 },
          task: 'Un thème (par exemple « Wochenende », « Essen ») et quatre cartes de mots (image, gabarit cards) ; l’élève pose une '
            + 'question avec chaque mot et répond à la question enregistrée d’un partenaire simulé.',
          consigne: 'Regardez le thème et les cartes. Posez une question avec chaque mot, puis répondez à la question enregistrée.' }),
        production({ teil: 3, title: 'Um etwas bitten und reagieren', estimatedMinutes: 5, maxPoints: 6, grille: 'oral', oral: { maxSeconds: 90 },
          supports: { audio: 1, images: 1 },
          task: 'Quatre cartes avec un objet ou une action (pictogrammes, gabarit cards) ; l’élève formule une demande polie pour '
            + 'chaque carte et réagit à la demande enregistrée d’un partenaire simulé.',
          consigne: 'Regardez les quatre cartes. Faites une demande pour chaque carte, puis réagissez à la demande enregistrée.' }),
      ],
    },
  },

  // Thèmes réservés : chaque variante tire ses situations de sa liste, sans emprunter celles d'une autre variante ni des
  // modèles P2 (dejaPris). Les thèmes viennent du cours A1 (alltag, essen, freizeit, familie, stadt, transports, sante…).
  variantes: {
    1: { title: 'Wohnen und Nachbarschaft', themes: [
      'chercher et visiter un appartement, petites annonces de logement', 'déménagement et aide des amis', 'voisins : se présenter, '
        + 'un colis gardé, une clé prêtée', 'le gardien ou la gardienne : poubelles, panne, horaires', 'meubles et objets de la maison '
        + '(lampe, armoire, machine à café)', 'la rue et le quartier : boulangerie, kiosque, parc, arrêt de tram'] },
    2: { title: 'Gesundheit und Sport', themes: [
      'le corps et la santé : avoir mal, rester à la maison', 'la pharmacie et la pharmacie de garde', 'un club de sport ou une '
        + 'salle de gym : horaires, tarifs, cours', 'courir, marcher, faire du vélo avec des amis', 'manger sain : marché, fruits, '
        + 'légumes, recettes simples', 'excuser une absence au travail ou au cours'] },
    3: { title: 'Reisen und Urlaub', themes: [
      'réserver une chambre à l’hôtel ou à l’auberge de jeunesse', 'l’office de tourisme : visites, plans, horaires', 'voyager en '
        + 'car ou en bateau, l’aéroport', 'cartes postales et messages de vacances', 'le camping et la plage, le temps qu’il fait en '
        + 'vacances', 'louer quelque chose sur place : barque, ski, voiture'] },
  },

  // Sujets, situations et prénoms des modèles P2 A1 (« In der Stadt », « Familie, Freunde und Arbeit ») : à ne pas reprendre.
  dejaPris: {
    titres: ['In der Stadt', 'Familie, Freunde und Arbeit'],
    situations: ['nouvel appartement à Hambourg et fête des voisins dans le jardin', 'boulangerie fermée pour vacances',
      'cabinet médical et rendez-vous pour mal de gorge', 'changement de quai à la gare', 'jour du cinéma à 5 euros',
      'bibliothèque : ne pas boire, livres à retirer', 'billet de train aller simple', 'chemin vers le supermarché', 'marché : tomates',
      'aller au travail à vélo', 'annonces : train en retard, bananes en promotion, café du grand magasin, météo de samedi',
      'messages : piscine au lieu du cinéma, livraison d’un canapé, train de Lena, cours annulé', 'formulaire d’inscription à une école '
        + 'de langues', 'invitation pour un nouvel appartement', 'dentiste, bureau, piscine couverte, cantine, anniversaire, petit '
        + 'déjeuner, enfants, métier, téléphone, vélo, bus, fête', 'demande écrite (Anfrage)'],
    prenoms: ['Nora', 'Felix', 'Marco Rossi', 'Lukas', 'Sabine', 'Tom', 'Lena', 'Thomas Weber', 'Elif', 'Paula', 'Ahmad Karimi',
      'Julia', 'Daniel', 'Sophie', 'Ali', 'Maria', 'Hanna', 'Peter', 'Ole', 'Clara', 'Lisa', 'Ines', 'Karim', 'Jonas', 'Mia'],
  },
};

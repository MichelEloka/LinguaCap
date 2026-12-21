// Examens blancs A2 (lot C2, EVO-018 et EVO-020) : sujets prévus et leur format, structure imposée de chaque format,
// thèmes réservés, sujets déjà pris. Formats : content/blancs/formats.mjs (confirmés sur les pages publiques des organismes,
// 10 décembre 2026) ; profil de contrôle : level-profiles.mjs, MOCK_FORMATS. Rédaction : lots R13 (telc-1) et R16 (osd-2).
// Le format de type Goethe-Zertifikat A2 est retiré (structure non confirmée : goethe.de refuse l'accès automatique).
import passage from '../../../examens/source/a2/_level.mjs';
import { fermee, lignes, production } from '../../lib.mjs';

// Partie de 4 points : grille propre de trois critères (la grille orale A2 en a cinq).
const GRILLE_FRAGEN = [
  { id: 'aufgabe', label: 'Tâche : une question complète par carte et une réponse juste à la question du partenaire', maxPoints: 8 },
  { id: 'sprache', label: 'Langue : question bien construite (verbe en tête ou mot interrogatif), mots du thème', maxPoints: 6 },
  { id: 'aussprache', label: 'Prononciation et intonation : claires, intonation de la question', maxPoints: 6 },
];

export default {
  levelId: 'a2',
  banque: {
    title: 'Examens blancs A2',
    description: 'Examens blancs complets du niveau A2, chronométrés comme le jour de l’examen, au format d’un certificat '
      + '(Start Deutsch 2 / telc Deutsch A2, ÖSD Zertifikat A2), avec corrigé détaillé à la fin. Sujets originaux LinguaKarl. '
      + 'LinguaKarl n’est affilié à aucun organisme certificateur.',
  },

  sujets: [
    { numero: 1, format: 'telc-a2', title: 'Lernen und Weiterbildung', themes: [
      'un cours de langue ou d’informatique à l’université populaire : inscription, horaires, prix', 'la médiathèque et les '
        + 'cours en ligne', 'un stage ou une formation courte au travail', 'préparer un examen avec un groupe d’étude',
      'le centre de formation : salle changée, cours annulé, nouveau professeur', 'raconter son parcours scolaire et ses projets'] },
    { numero: 2, format: 'osd-a2', title: 'Natur, Wetter und Umwelt', themes: [
      'une excursion à la montagne ou au lac, les prévisions météo', 'trier les déchets, une journée de nettoyage du parc',
      'jardiner sur un balcon ou dans un jardin partagé', 'le vélo et les transports en commun plutôt que la voiture',
      'un orage, une route fermée, un train supprimé', 'un parc national, une visite guidée en forêt'] },
  ],

  structures: {
    // Start Deutsch 2 / telc Deutsch A2 : Hören (ca. 20 min, 3 parties), Lesen (3 parties) et Schreiben (2 parties) en 50 min,
    // Sprechen (ca. 15 min, 3 parties, binôme, sans préparation).
    'telc-a2': {
      epreuves: {
        hoeren: {
          strategies: lignes(
            '• L’épreuve écrite commence par Hören : chaque document passe deux fois.',
            '• Avant la première écoute, lisez la question et les réponses ; repérez l’information demandée.',
            '• Deux heures, deux prix ou deux lieux sont souvent cités : retenez celui qui est choisi à la fin.',
            '• Répondez tout de suite après chaque document, puis passez au suivant.'),
          parts: [
            fermee({ teil: 1, title: 'Ansagen im Radio', estimatedMinutes: 7, items: 5, formats: ['c3'], seconds: [70, 100],
              supports: { audio: 5 },
              task: 'Cinq courtes informations à la radio ou par haut-parleur (météo, circulation, horaires, offre du jour), 15 à 20 s '
                + 'chacune, une voix ; une question à trois choix par document, rattachée à son son.',
              consigne: 'Vous entendez cinq annonces, chacune deux fois. Lisez la question, écoutez, puis choisissez a, b ou c.' }),
            fermee({ teil: 2, title: 'Ein Gespräch', estimatedMinutes: 6, items: 5, formats: ['rf'], seconds: [60, 90],
              supports: { audio: 1 },
              task: 'Une conversation entre deux personnes qui se connaissent (60 à 90 s) ; 5 affirmations vrai ou faux dans l’ordre '
                + 'du dialogue, le son placé sur chaque question.',
              consigne: 'Vous entendez une conversation deux fois. Pour chaque affirmation, choisissez Richtig (vrai) ou Falsch (faux).' }),
            fermee({ teil: 3, title: 'Nachrichten am Telefon', estimatedMinutes: 7, items: 5, formats: ['c3'], seconds: [70, 100],
              supports: { audio: 5 },
              task: 'Cinq messages sur un répondeur (15 à 20 s chacun) : changement de rendez-vous, demande, information ; une question '
                + 'à trois choix par message, rattachée à son son.',
              consigne: 'Vous entendez cinq messages, chacun deux fois. Lisez la question, écoutez, puis choisissez a, b ou c.' }),
          ],
        },
        lesen: {
          strategies: lignes(
            '• Lesen et Schreiben forment un seul bloc de 50 minutes : environ 30 minutes pour lire, 20 minutes pour écrire.',
            '• Lisez les questions avant les textes ; cherchez seulement les informations utiles.',
            '• Partie 3 : chaque annonce sert au plus une fois ; certaines annonces ne conviennent à personne.',
            '• Formulaire : recopiez exactement les informations ; message : traitez chacun des points demandés.',
            '• Gardez trois minutes pour relire votre message.'),
          parts: [
            fermee({ teil: 1, title: 'Informationen finden', estimatedMinutes: 8, items: 5, formats: ['c3'], words: [60, 110],
              task: 'Un panneau d’information ou un plan d’orientation (étages, services, salles) recopié dans le texte ; cinq '
                + 'situations, chacune avec trois réponses possibles (étage, service ou salle) ; une seule convient.',
              consigne: 'Lisez le panneau d’information et les situations 1 à 5. Où allez-vous ? Choisissez a, b ou c.' }),
            fermee({ teil: 2, title: 'Ein Zeitungstext', estimatedMinutes: 10, items: 5, formats: ['rf'], words: [130, 180],
              task: 'Un court article de journal local ou de magazine (130 à 180 mots) sur un fait de la vie quotidienne ; 5 '
                + 'affirmations vrai ou faux dans l’ordre du texte.',
              consigne: 'Lisez le texte, puis les affirmations 1 à 5. Choisissez Richtig (vrai) ou Falsch (faux).' }),
            fermee({ teil: 3, title: 'Anzeigen', estimatedMinutes: 12, items: 5, formats: ['liste'], liste: 8, words: [150, 220],
              task: 'Cinq situations de personnes (« Person 1 · … ») et huit petites annonces a à h ; liste partagée de huit choix '
                + '(« Anzeige a » … « Anzeige h ») ; chaque annonce sert au plus une fois, trois annonces restent sans personne.',
              consigne: 'Lisez les situations 1 à 5 et les annonces a à h. Quelle annonce convient à chaque personne ?' }),
            production({ skill: 'schreiben', teil: 1, title: 'Ein Formular ergänzen', estimatedMinutes: 8, maxPoints: 5, grille: 'ecrit',
              written: { minWords: 5, maxChars: 300 }, supports: { images: 1 },
              task: 'Un court texte (70 à 100 mots) sur une personne qui s’inscrit quelque part ; formulaire (image, gabarit form) à '
                + 'cinq champs vides (1 à 5), recopié dans la description.',
              consigne: 'Lisez le texte et le formulaire. Cinq informations manquent : écrivez-les, une par ligne, avec le numéro du champ.' }),
            production({ skill: 'schreiben', teil: 2, title: 'Eine Nachricht schreiben', estimatedMinutes: 12, maxPoints: 10, grille: 'ecrit',
              written: { minWords: 30, maxChars: 800 },
              task: 'Situation personnelle ou semi-formelle (s’excuser, demander, proposer) ; message de 30 à 40 mots avec trois '
                + 'points imposés (prompt).',
              consigne: 'Lisez la situation et les trois points. Écrivez votre message (30 à 40 mots) dans le champ ci-dessous.' }),
          ],
        },
        sprechen: {
          strategies: lignes(
            '• L’épreuve orale se passe en binôme : la partenaire est enregistrée ; écoutez-la jusqu’au bout avant de répondre.',
            '• Partie 1 : posez une question complète avec chaque carte et répondez à la question de la partenaire.',
            '• Partie 2 : racontez avec des exemples (quand, où, avec qui) ; reliez vos phrases (und, aber, weil, dann).',
            '• Partie 3 : proposez, acceptez ou refusez poliment, et trouvez ensemble une solution.',
            '• Un mot vous manque ? Expliquez-le autrement et continuez.'),
          parts: [
            production({ teil: 1, title: 'Fragen zur Person', estimatedMinutes: 4, maxPoints: 4, grille: GRILLE_FRAGEN,
              oral: { maxSeconds: 150 }, supports: { audio: 1, images: 1 },
              task: 'Quatre cartes de mots sur la personne (image, gabarit cards : Wohnort, Arbeit, Familie…) ; l’élève pose une '
                + 'question avec chaque mot puis répond à la question enregistrée de la partenaire.',
              consigne: 'Regardez les quatre cartes. Posez une question avec chaque mot, puis répondez à la question de votre partenaire.' }),
            production({ teil: 2, title: 'Über sich erzählen', estimatedMinutes: 5, maxPoints: 5, grille: 'oral',
              oral: { maxSeconds: 180 }, supports: { audio: 1 },
              task: 'Un thème de la vie personnelle et trois questions d’aide (son : la partenaire pose la question de départ) ; '
                + 'l’élève raconte une minute et demie environ.',
              consigne: 'Écoutez la question de votre partenaire. Racontez ensuite : les questions d’aide vous guident.' }),
            production({ teil: 3, title: 'Gemeinsam etwas planen', estimatedMinutes: 6, maxPoints: 6, grille: 'oral',
              oral: { maxSeconds: 180 }, supports: { audio: 1, images: 1 },
              task: 'Trouver un moment commun : agenda de l’élève (image, gabarit grid) ; la partenaire (son) propose des créneaux '
                + 'et réagit ; l’élève propose, refuse avec une raison et conclut.',
              consigne: 'Regardez votre agenda et écoutez votre partenaire. Trouvez ensemble un moment pour l’activité proposée.' }),
          ],
        },
      },
    },

    // ÖSD Zertifikat A2 : Lesen (30 min, 2 tâches de formats différents), Hören (ca. 15 min, 3 tâches), Schreiben (30 min,
    // courriel personnel), Sprechen (ca. 10 min, 2 tâches : se présenter à partir de cinq thèmes, planifier une activité ;
    // examinateur simulé).
    'osd-a2': {
      epreuves: {
        lesen: {
          strategies: lignes(
            '• Deux parties : environ 12 minutes pour la première, 18 pour la seconde.',
            '• Partie 1 : lisez chaque texte en entier, puis choisissez le titre qui résume l’idée principale ; deux titres restent.',
            '• Partie 2 : lisez les questions avant le texte ; la réponse est souvent formulée autrement que dans le texte.',
            '• Répondez à toutes les questions : une réponse vide ne rapporte aucun point.'),
          parts: [
            fermee({ teil: 1, title: 'Überschriften zuordnen', estimatedMinutes: 12, items: 5, formats: ['liste'], liste: 7, words: [150, 220],
              task: 'Cinq textes courts (30 à 45 mots : brèves, messages d’un forum, informations), numérotés 1 à 5 ; liste partagée '
                + 'de sept titres (a à g), deux titres en trop ; compréhension globale.',
              consigne: 'Lisez les textes 1 à 5 et les titres a à g. Quel titre convient à chaque texte ? Deux titres ne conviennent pas.' }),
            fermee({ teil: 2, title: 'Ein längerer Text', estimatedMinutes: 18, items: 7, formats: ['c3'], words: [220, 300],
              task: 'Un texte suivi (article de magazine, page d’information, lettre de lecteur) de 220 à 300 mots ; 7 questions à '
                + 'trois choix dans l’ordre du texte ; compréhension détaillée.',
              consigne: 'Lisez le texte, puis les questions 1 à 7. Choisissez la bonne réponse : a, b ou c.' }),
          ],
        },
        hoeren: {
          strategies: lignes(
            '• Chaque document passe deux fois. Lisez les questions avant d’écouter.',
            '• Les documents viennent d’Allemagne, d’Autriche ou de Suisse : quelques mots changent (Jänner, Matura, Velo, grüezi).',
            '• Partie 2 : les affirmations suivent l’ordre de la conversation.',
            '• Notez un mot-clé pendant la première écoute et vérifiez-le pendant la seconde.'),
          parts: [
            fermee({ teil: 1, title: 'Durchsagen', estimatedMinutes: 5, items: 5, formats: ['c3'], seconds: [60, 90],
              supports: { audio: 5 },
              task: 'Cinq annonces publiques courtes (gare, aéroport, magasin, radio), 12 à 18 s chacune ; une question à trois choix '
                + 'par annonce, rattachée à son son ; au moins deux annonces avec un lexique autrichien ou suisse.',
              consigne: 'Vous entendez cinq annonces, chacune deux fois. Lisez la question, écoutez, puis choisissez a, b ou c.' }),
            fermee({ teil: 2, title: 'Ein Gespräch', estimatedMinutes: 5, items: 5, formats: ['rf'], seconds: [70, 100],
              supports: { audio: 1 },
              task: 'Une conversation de la vie quotidienne (70 à 100 s) entre deux personnes ; 5 affirmations vrai ou faux dans '
                + 'l’ordre du dialogue, le son placé sur chaque question.',
              consigne: 'Vous entendez une conversation deux fois. Pour chaque affirmation, choisissez Richtig (vrai) ou Falsch (faux).' }),
            fermee({ teil: 3, title: 'Ein Interview', estimatedMinutes: 5, items: 5, formats: ['c3'], seconds: [90, 120],
              supports: { audio: 1 },
              task: 'Un court entretien à la radio (90 à 120 s) avec une personne qui parle de son quotidien ou de son métier ; 5 '
                + 'questions à trois choix dans l’ordre de l’entretien, le son placé sur chaque question.',
              consigne: 'Vous entendez un interview deux fois. Lisez les questions, écoutez, puis choisissez a, b ou c.' }),
          ],
        },
        schreiben: {
          strategies: lignes(
            '• Lisez le message reçu en entier : votre réponse doit traiter chacun des points demandés.',
            '• Écrivez 60 à 80 mots : salutation, un paragraphe par point, formule finale.',
            '• Reliez vos phrases (und, aber, denn, weil, deshalb) et variez les temps (présent, Perfekt).',
            '• Gardez cinq minutes pour relire : verbe à la bonne place, majuscules des noms, du ou Sie.'),
          parts: [
            production({ teil: 1, title: 'Eine persönliche E-Mail', estimatedMinutes: 30, maxPoints: 15, grille: 'ecrit',
              written: { minWords: 50, maxChars: 1200 },
              task: 'Un courriel personnel reçu (impulsion de 50 à 80 mots : nouvelle, invitation, demande) ; réponse de 60 à 80 mots '
                + 'avec quatre points imposés (prompt : remercier, répondre, proposer, demander).',
              consigne: 'Lisez le courriel et les quatre points. Écrivez votre réponse (60 à 80 mots) dans le champ ci-dessous.' }),
          ],
        },
        sprechen: {
          strategies: lignes(
            '• L’examinatrice est enregistrée : écoutez chaque question jusqu’au bout avant d’appuyer sur « Enregistrer ».',
            '• Partie 1 : parlez des cinq thèmes, deux ou trois phrases pour chacun.',
            '• Partie 2 : proposez, réagissez aux propositions de l’examinatrice et mettez-vous d’accord.',
            '• Parlez lentement et clairement ; reliez vos phrases.'),
          parts: [
            production({ teil: 1, title: 'Sich vorstellen', estimatedMinutes: 4, maxPoints: 5, grille: 'oral',
              oral: { maxSeconds: 150 }, supports: { audio: 1, images: 1 },
              task: 'Cinq thèmes affichés (image, gabarit cards : Wohnen, Familie, Arbeit oder Schule, Freizeit, Sprachen) ; '
                + 'l’examinatrice (son) invite à se présenter puis pose une question complémentaire.',
              consigne: 'Écoutez l’examinatrice. Présentez-vous à l’aide des cinq thèmes, puis répondez à sa question.' }),
            production({ teil: 2, title: 'Gemeinsam etwas planen', estimatedMinutes: 6, maxPoints: 10, grille: 'oral',
              oral: { maxSeconds: 180 }, supports: { audio: 1, images: 1 },
              task: 'Planifier une activité commune (fête, sortie, cadeau) : quatre points à régler (image, gabarit cards : quand, '
                + 'où, quoi apporter, comment y aller) ; l’examinatrice (son) fait des propositions avec des pauses.',
              consigne: 'Regardez les quatre points et écoutez l’examinatrice. Planifiez ensemble l’activité : proposez, réagissez, '
                + 'décidez.' }),
          ],
        },
      },
    },
  },

  // Sujets, situations et prénoms déjà pris : modèles P2 A2 et examens de passage A2 (titres et thèmes des trois variantes).
  dejaPris: {
    titres: [...passage.dejaPris.titres, ...Object.values(passage.variantes).map((variante) => variante.title)],
    situations: [...passage.dejaPris.situations, ...Object.values(passage.variantes).flatMap((variante) => variante.themes)],
    prenoms: passage.dejaPris.prenoms,
  },
};

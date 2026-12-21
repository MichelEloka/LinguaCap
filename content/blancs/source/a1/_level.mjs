// Examens blancs A1 (lot C2, EVO-018 et EVO-020) : sujets prévus et leur format, structure imposée de chaque format,
// thèmes réservés, sujets déjà pris. Formats : content/blancs/formats.mjs (confirmés sur les pages publiques des organismes,
// 10 décembre 2026) ; profil de contrôle : level-profiles.mjs, MOCK_FORMATS. Rédaction : lots R13 (telc-1) et R16 (osd-2).
// Le format Start Deutsch 1 reprend la structure de l'examen de passage A1 (mêmes parties, consignes et stratégies) :
// seule la disposition change (Hören d'abord, puis Lesen et Schreiben dans un même bloc de 45 minutes).
import passage from '../../../examens/source/a1/_level.mjs';
import { fermee, lignes, production } from '../../lib.mjs';

const { lesen, hoeren, schreiben, sprechen } = passage.epreuves;

// Partie de 3 points : grille propre de trois critères (un point chacun une fois ramenée).
const GRILLE_PRESENTATION = [
  { id: 'aufgabe', label: 'Tâche : au moins six informations sur vous, dans des phrases complètes', maxPoints: 8 },
  { id: 'sprache', label: 'Langue : mots simples et phrases courtes, verbe à la bonne place', maxPoints: 6 },
  { id: 'aussprache', label: 'Prononciation : compréhensible malgré l’accent', maxPoints: 6 },
];

export default {
  levelId: 'a1',
  banque: {
    title: 'Examens blancs A1',
    description: 'Examens blancs complets du niveau A1, chronométrés comme le jour de l’examen, au format d’un certificat '
      + '(Start Deutsch 1 / telc Deutsch A1, ÖSD Zertifikat A1), avec corrigé détaillé à la fin. Sujets originaux LinguaKlar. '
      + 'LinguaKlar n’est affilié à aucun organisme certificateur.',
  },

  sujets: [
    { numero: 1, format: 'telc-a1', title: 'Einkaufen und Essen', themes: [
      'faire les courses : supermarché, boulangerie, marché couvert, liste de courses', 'au café et au restaurant : commander, '
        + 'payer, réserver une table', 'horaires d’ouverture, soldes, bons de réduction', 'cuisiner pour des invités, une recette '
        + 'simple', 'la cantine de l’entreprise ou de l’école de langues', 'rapporter un article, échanger une taille'] },
    { numero: 2, format: 'osd-a1', title: 'Freizeit und Wetter', themes: [
      'le week-end : promenade, musée, cinéma en plein air', 'le temps qu’il fait et les saisons, s’habiller selon la météo',
      'un cours du soir : danse, cuisine, photo', 'la bibliothèque municipale et la ludothèque', 'une fête de quartier ou un '
        + 'marché de Noël', 'les animaux domestiques : promener le chien, garder un chat'] },
  ],

  structures: {
    // Start Deutsch 1 / telc Deutsch A1 : Hören (20 min), Lesen und Schreiben (45 min, sans pause), Sprechen (15 min, groupe).
    'telc-a1': {
      epreuves: {
        hoeren: { strategies: hoeren.strategies, parts: hoeren.parts },
        lesen: {
          strategies: lignes(
            '• Lesen et Schreiben forment un seul bloc de 45 minutes : environ 25 minutes pour lire, 20 minutes pour écrire.',
            '• Lisez la consigne et les questions avant le texte : vous savez quelles informations chercher.',
            '• Cherchez les mots importants (jour, heure, prix, lieu). Vous n’avez pas besoin de comprendre chaque mot.',
            '• Formulaire : recopiez exactement les informations du texte (nombres, noms, code postal).',
            '• Message : au moins une phrase par point demandé, une salutation et une formule finale.',
            '• Gardez deux minutes pour relire vos réponses et votre message.'),
          parts: [...lesen.parts, ...schreiben.parts.map((part) => ({ ...part, skill: 'schreiben' }))],
        },
        sprechen: { strategies: sprechen.strategies, parts: sprechen.parts },
      },
    },

    // ÖSD Zertifikat A1 : Lesen (25 min, 3 tâches), Hören (ca. 10 min, 3 tâches), Schreiben (20 min, formulaire et texte
    // simple), Sprechen (ca. 10 min, 3 tâches : présentation, description d'image, jeu de rôle ; examinateur simulé).
    'osd-a1': {
      epreuves: {
        lesen: {
          strategies: lignes(
            '• Le chronomètre tourne pour toute l’épreuve : environ 8 minutes par partie.',
            '• Lisez d’abord les affirmations ou les situations, puis cherchez la réponse dans le texte.',
            '• Partie 3 : une annonce ne sert qu’une fois et une annonce reste sans situation.',
            '• Un seul détail différent (jour, prix, lieu) rend une affirmation fausse.',
            '• Répondez à toutes les questions : une réponse vide ne rapporte aucun point.'),
          parts: [
            fermee({ teil: 1, title: 'Kurze Mitteilungen', estimatedMinutes: 8, items: 5, formats: ['rf'], words: [90, 140],
              task: 'Deux ou trois messages courts (SMS, courriel, mot affiché), de 30 à 60 mots chacun ; 5 affirmations vrai ou faux '
                + '(« Text 1 · … »), au moins deux vraies et deux fausses ; compréhension globale et détaillée.',
              consigne: 'Lisez les messages, puis les affirmations 1 à 5. Pour chaque affirmation, choisissez Richtig (vrai) ou Falsch (faux).' }),
            fermee({ teil: 2, title: 'Anzeigen und Aushänge', estimatedMinutes: 8, items: 5, formats: ['c3'], words: [100, 160],
              task: 'Cinq courtes annonces ou affichettes (horaires, offres, informations pratiques), recopiées dans le texte '
                + '(« ANZEIGE 1 » …) ; une question à trois choix par annonce, sur un détail (jour, prix, lieu, condition).',
              consigne: 'Lisez les cinq annonces. Pour chaque question, choisissez la bonne réponse : a, b ou c.' }),
            fermee({ teil: 3, title: 'Wer findet was?', estimatedMinutes: 9, items: 5, formats: ['liste'], liste: 6, words: [110, 170],
              task: 'Cinq personnes cherchent quelque chose (une situation par question, « Person 1 · … ») ; six petites annonces '
                + 'a à f dans le texte ; liste partagée de six choix (« Anzeige a » … « Anzeige f ») ; chaque annonce sert au plus '
                + 'une fois, une annonce reste sans personne.',
              consigne: 'Lisez les situations 1 à 5 et les annonces a à f. Quelle annonce convient à chaque personne ? Une annonce '
                + 'ne convient à personne.' }),
          ],
        },
        hoeren: {
          strategies: lignes(
            '• Chaque document passe deux fois. Lisez la question avant la première écoute.',
            '• Repérez l’information demandée pendant la première écoute ; vérifiez-la pendant la seconde.',
            '• On entend souvent deux heures ou deux prix : la bonne réponse est celle qui vaut à la fin.',
            '• Les documents viennent d’Allemagne, d’Autriche ou de Suisse : quelques mots changent (Jänner, Paradeiser, Velo).'),
          parts: [
            fermee({ teil: 1, title: 'Kurze Durchsagen', estimatedMinutes: 3, items: 4, formats: ['c3'], seconds: [40, 60],
              supports: { audio: 4 },
              task: 'Quatre annonces publiques courtes (gare, magasin, piscine, radio), 10 à 15 s chacune, une seule voix ; une '
                + 'question à trois choix par annonce, rattachée à son son. Au moins une annonce dans le lexique autrichien ou suisse.',
              consigne: 'Vous entendez quatre annonces, chacune deux fois. Lisez la question, écoutez, puis choisissez a, b ou c.' }),
            fermee({ teil: 2, title: 'Ein Gespräch', estimatedMinutes: 3, items: 4, formats: ['rf'], seconds: [50, 70],
              supports: { audio: 1 },
              task: 'Une conversation de la vie quotidienne entre deux personnes (50 à 70 s) ; 4 affirmations vrai ou faux dans '
                + 'l’ordre du dialogue, le son placé sur chaque question.',
              consigne: 'Vous entendez une conversation deux fois. Pour chaque affirmation, choisissez Richtig (vrai) ou Falsch (faux).' }),
            fermee({ teil: 3, title: 'Nachrichten am Telefon', estimatedMinutes: 4, items: 4, formats: ['c3'], seconds: [50, 70],
              supports: { audio: 4 },
              task: 'Quatre messages laissés sur un répondeur (12 à 18 s chacun) : un rendez-vous, un changement, une demande ; une '
                + 'question à trois choix par message, rattachée à son son.',
              consigne: 'Vous entendez quatre messages, chacun deux fois. Lisez la question, écoutez, puis choisissez a, b ou c.' }),
          ],
        },
        schreiben: {
          strategies: lignes(
            '• Partie 1 : recopiez chaque information exactement comme dans le texte (nombres, noms, dates).',
            '• Partie 2 : écrivez au moins une phrase pour chacun des trois points ; chaque point oublié coûte des points.',
            '• Commencez par une salutation et terminez par une formule ; tutoyez un ami, vouvoyez un inconnu.',
            '• Gardez deux minutes pour relire : majuscules des noms, verbe à la bonne place.'),
          parts: [
            production({ teil: 1, title: 'Ein Formular ausfüllen', estimatedMinutes: 8, maxPoints: 5, grille: 'ecrit',
              written: { minWords: 5, maxChars: 300 }, supports: { images: 1 },
              task: 'Un court texte (60 à 90 mots) présente une personne et son projet (inscription, abonnement, réservation) ; un '
                + 'formulaire (image, gabarit form) a cinq champs vides (1 à 5), aussi recopié dans la description.',
              consigne: 'Lisez le texte, puis le formulaire. Cinq informations manquent : écrivez-les, une par ligne, avec le numéro du champ.' }),
            production({ teil: 2, title: 'Einen kurzen Text schreiben', estimatedMinutes: 12, maxPoints: 10, grille: 'ecrit',
              written: { minWords: 25, maxChars: 600 },
              task: 'Situation personnelle simple (remercier, proposer, demander une information) ; message d’environ 30 mots avec '
                + 'trois points imposés dans la consigne (prompt).',
              consigne: 'Lisez la situation et les trois points. Écrivez votre message (environ 30 mots) dans le champ ci-dessous.' }),
          ],
        },
        sprechen: {
          strategies: lignes(
            '• Écoutez la question enregistrée de l’examinatrice jusqu’au bout avant d’appuyer sur « Enregistrer ».',
            '• Partie 1 : dites au moins six informations sur vous, en phrases complètes.',
            '• Partie 2 : décrivez ce que vous voyez (personnes, lieu, objets, couleurs) avec « Ich sehe … », « Hier ist … ».',
            '• Partie 3 : jouez la situation de la carte ; posez une question et répondez poliment.',
            '• Un mot vous manque ? Dites-le autrement et continuez.'),
          parts: [
            production({ teil: 1, title: 'Sich vorstellen', estimatedMinutes: 3, maxPoints: 3, grille: GRILLE_PRESENTATION,
              oral: { maxSeconds: 90 }, supports: { audio: 1 },
              task: 'L’examinatrice ou l’examinateur (son) salue et invite à se présenter ; mots-clés affichés (Name, Alter, Land, '
                + 'Wohnort, Sprachen, Beruf, Hobbys).',
              consigne: 'Écoutez l’examinatrice. Présentez-vous ensuite en une minute environ : vous pouvez vous aider des mots-clés.' }),
            production({ teil: 2, title: 'Ein Bild beschreiben', estimatedMinutes: 3, maxPoints: 6, grille: 'oral',
              oral: { maxSeconds: 90 }, supports: { audio: 1, images: 1 },
              task: 'Une image simple de la vie quotidienne (gabarit scene) ; l’examinatrice (son) demande ce qu’on voit et pose une '
                + 'question personnelle liée à l’image.',
              consigne: 'Regardez l’image et écoutez la question. Décrivez l’image, puis répondez à la question.' }),
            production({ teil: 3, title: 'Ein Rollenspiel', estimatedMinutes: 4, maxPoints: 6, grille: 'oral',
              oral: { maxSeconds: 120 }, supports: { audio: 1, images: 1 },
              task: 'Une carte de situation (image, gabarit cards : lieu, but, deux informations à demander) ; l’examinatrice joue '
                + 'l’autre rôle (son : deux répliques avec pauses) ; demander, réagir, remercier.',
              consigne: 'Lisez la carte de situation et écoutez l’examinatrice. Jouez la scène : demandez les informations, puis '
                + 'réagissez à ses réponses.' }),
          ],
        },
      },
    },
  },

  // Sujets, situations et prénoms déjà pris : modèles P2 A1 et examens de passage A1 (titres et thèmes des trois variantes).
  dejaPris: {
    titres: [...passage.dejaPris.titres, ...Object.values(passage.variantes).map((variante) => variante.title)],
    situations: [...passage.dejaPris.situations, ...Object.values(passage.variantes).flatMap((variante) => variante.themes)],
    prenoms: passage.dejaPris.prenoms,
  },
};

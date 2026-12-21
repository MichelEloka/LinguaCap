// Examens blancs d'essai A1 (lot C2, recette EVO-018 et EVO-020) : deux mini-sujets pour éprouver la chaîne (construction,
// contrôle, synthèse, import, ordre des épreuves du format, bloc commun, liste partagée, règle « blocks », corrigé après la
// remise) sans les onze parties des vrais sujets. Format de type Start Deutsch 1 / telc Deutsch A1 (Hören d'abord, Lesen et
// Schreiben dans un bloc de 45 min, oral en groupe simulé) et format de type ÖSD Zertifikat A1 (quatre épreuves, oral avec
// un examinateur simulé). Une partie par compétence notée, trois questions par partie fermée ; durées des épreuves du
// format (la construction les impose). Les écarts au profil des formats n'y sont que des avertissements (« essai: true »).
import { fermee, lignes, production } from '../../../lib.mjs';

// Partie de 3 points : grille propre de trois critères (la grille orale A1 en a quatre).
const GRILLE_COURTE = [
  { id: 'aufgabe', label: 'Tâche : une réponse à chacune des trois questions', maxPoints: 8 },
  { id: 'sprache', label: 'Langue : mots simples et phrases courtes, verbe à la bonne place', maxPoints: 6 },
  { id: 'aussprache', label: 'Prononciation : compréhensible malgré l’accent', maxPoints: 6 },
];

const ORAL_COURT = (title, minutes, task) => production({ teil: 1, title, estimatedMinutes: minutes, maxPoints: 3, grille: GRILLE_COURTE,
  oral: { maxSeconds: 60 }, supports: { audio: 1 }, task,
  consigne: 'Écoutez les trois questions jusqu’au bout, puis répondez par des phrases simples et enregistrez-vous.' });

export default {
  levelId: 'a1',
  banque: {
    title: 'Examens blancs A1 (essai)',
    description: 'Examens blancs d’essai de la recette : deux mini-sujets au format d’un certificat, une partie par compétence. '
      + 'Sujets originaux LinguaKarl. LinguaKarl n’est affilié à aucun organisme certificateur.',
  },

  sujets: [
    { numero: 1, format: 'telc-a1', title: 'Essai · Ein Tag im Zoo', themes: ['visite au zoo', 'horaires et billets'] },
    { numero: 2, format: 'osd-a1', title: 'Essai · Ein Konzert im Park', themes: ['concert en plein air', 'rendez-vous entre amis'] },
  ],

  structures: {
    'telc-a1': {
      epreuves: {
        hoeren: {
          strategies: lignes(
            '• Lisez les trois questions avant d’écouter.',
            '• Vous entendez l’annonce deux fois : d’abord pour répondre, ensuite pour vérifier.'),
          parts: [
            fermee({ teil: 1, title: 'Eine Durchsage', estimatedMinutes: 20, items: 3, formats: ['c3'], seconds: [20, 45],
              supports: { audio: 1 },
              task: 'Une annonce au haut-parleur (20 à 45 s, une voix) ; trois questions à trois choix dans l’ordre de l’annonce.',
              consigne: 'Vous entendez une annonce. Lisez les questions, écoutez, puis choisissez a, b ou c.' }),
          ],
        },
        lesen: {
          strategies: lignes(
            '• Lesen et Schreiben forment un seul bloc : gardez environ vingt minutes pour le message.',
            '• Lisez les trois petits textes, puis les quatre titres : un titre ne sert pas.'),
          parts: [
            fermee({ teil: 1, title: 'Kleine Texte', estimatedMinutes: 25, items: 3, formats: ['liste'], liste: 4, words: [45, 90],
              task: 'Trois petits textes (15 à 30 mots : panneau, affiche, message) numérotés 1 à 3 ; liste partagée de quatre titres '
                + '(a à d), un titre en trop ; chaque titre sert au plus une fois.',
              consigne: 'Lisez les textes 1 à 3 et les titres a à d. Quel titre va avec quel texte ? Un titre ne sert pas.' }),
            production({ skill: 'schreiben', teil: 1, title: 'Eine kurze Nachricht schreiben', estimatedMinutes: 20, maxPoints: 5,
              grille: 'ecrit', written: { minWords: 10, maxChars: 400 },
              task: 'Situation simple en français et trois points en allemand ; message d’environ 20 mots.',
              consigne: 'Lisez la situation et les trois points. Écrivez votre message (environ 20 mots) dans le champ ci-dessous.' }),
          ],
        },
        sprechen: {
          strategies: lignes(
            '• Les autres participants sont enregistrés : écoutez leurs questions jusqu’au bout.',
            '• Répondez à chaque question par une phrase complète.'),
          parts: [
            ORAL_COURT('Fragen in der Gruppe', 15, 'Deux participants enregistrés (sons) posent trois questions sur le thème du sujet ; '
              + 'mots-clés dans la description.'),
          ],
        },
      },
    },

    'osd-a1': {
      epreuves: {
        lesen: {
          strategies: lignes(
            '• Lisez d’abord les affirmations : elles disent quelles informations chercher sur l’affiche.',
            '• Repérez les jours, les heures et les prix ; un seul détail différent rend une affirmation fausse.'),
          parts: [
            fermee({ teil: 1, title: 'Ein Plakat', estimatedMinutes: 25, items: 3, formats: ['rf'], words: [35, 70],
              supports: { images: 1 },
              task: 'Une affiche (35 à 70 mots, aussi rendue en image, gabarit document) ; trois affirmations vrai ou faux.',
              consigne: 'Lisez l’affiche. Les affirmations sont-elles vraies (Richtig) ou fausses (Falsch) ?' }),
          ],
        },
        hoeren: {
          strategies: lignes(
            '• Lisez les trois questions avant d’écouter.',
            '• Certains mots viennent d’Autriche (Jänner, Paradeiser) : le sens reste celui de l’allemand d’Allemagne.'),
          parts: [
            fermee({ teil: 1, title: 'Eine Nachricht', estimatedMinutes: 10, items: 3, formats: ['c3'], seconds: [20, 45],
              supports: { audio: 1 },
              task: 'Un message sur un répondeur (20 à 45 s, une voix), avec un mot du lexique autrichien ; trois questions à trois '
                + 'choix dans l’ordre du message.',
              consigne: 'Vous entendez un message sur un répondeur. Lisez les questions, écoutez, puis choisissez a, b ou c.' }),
          ],
        },
        schreiben: {
          strategies: lignes(
            '• Écrivez au moins une phrase pour chacun des trois points.',
            '• Commencez par une salutation et terminez par une formule (« Liebe Grüße »).'),
          parts: [
            production({ teil: 1, title: 'Eine kurze Nachricht schreiben', estimatedMinutes: 20, maxPoints: 5, grille: 'ecrit',
              written: { minWords: 10, maxChars: 400 },
              task: 'Situation simple en français et trois points en allemand ; message d’environ 20 mots.',
              consigne: 'Lisez la situation et les trois points. Écrivez votre message (environ 20 mots) dans le champ ci-dessous.' }),
          ],
        },
        sprechen: {
          strategies: lignes(
            '• Écoutez les trois questions de l’examinatrice jusqu’au bout avant d’enregistrer.',
            '• Répondez à chaque question par une phrase complète.'),
          parts: [
            ORAL_COURT('Auf Fragen antworten', 10, 'L’examinatrice (son, 20 à 35 s) pose trois questions sur le thème du sujet ; '
              + 'mots-clés dans la description.'),
          ],
        },
      },
    },
  },

  // Essais des examens de passage et du modèle P2 (content/examens/source/_essai/a1, content/exercices/source/_essai/a1).
  dejaPris: {
    titres: ['Essai · Im Haus', 'Essai · Sport', 'Essai · Ferien am See', 'Modèle d’essai'],
    situations: ['travaux dans l’immeuble', 'service entre voisins', 'cours de sport', 'entraînement annulé', 'promenade en bateau',
      'hôtel', 'message de Jonas à Mia (cinéma, café)', 'boulangerie : petits pains et gâteau', 'absence au cours d’allemand'],
    prenoms: ['Jonas', 'Mia', 'Frau Keller', 'Ruth Albers', 'Herr Petersen', 'Herr Brandl', 'Herr Kurz'],
  },
};

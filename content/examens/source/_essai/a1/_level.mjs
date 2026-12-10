// Examens d'essai A1 (lot C1, recette EVO-017) : structure réduite, une partie par épreuve de 5 minutes, pour éprouver la
// chaîne (construction, contrôle, synthèse, import, tirage, chronomètre, correction par épreuve) sans les 33 parties des
// vraies variantes. Les écarts au profil d'examen A1 n'y sont que des avertissements (level.json « essai: true »).
import { MENTION_EXAMEN, fermee, lignes, production } from '../../../lib.mjs';

// Partie de 3 points : grille propre de trois critères (un point chacun une fois ramenée).
const GRILLE_COURTE = [
  { id: 'aufgabe', label: 'Tâche : une réponse à chacune des trois questions', maxPoints: 8 },
  { id: 'sprache', label: 'Langue : mots simples et phrases courtes, verbe à la bonne place', maxPoints: 6 },
  { id: 'aussprache', label: 'Prononciation : compréhensible malgré l’accent', maxPoints: 6 },
];

export default {
  levelId: 'a1',
  examen: {
    title: 'Examen de passage A1 (essai)',
    description: 'Examen d’essai de la recette : une partie par épreuve (Lesen, Hören, Schreiben et Sprechen, 5 minutes chacune) ; '
      + `le niveau est validé avec 60 % dans chaque épreuve. ${MENTION_EXAMEN}`,
    passPercent: 60,
    variants: [1, 2, 3],
    settings: {
      successCriteria: 'Essai : au moins 60 % des points dans chacune des quatre épreuves.',
    },
  },

  epreuves: {
    lesen: {
      minutes: 5,
      strategies: lignes(
        '• Lisez d’abord les questions : elles disent quelles informations chercher sur l’affiche.',
        '• Repérez les jours, les heures et les prix ; un seul détail différent rend une affirmation fausse.'),
      parts: [
        fermee({ teil: 1, title: 'Ein Aushang', estimatedMinutes: 5, items: 3, formats: ['rf', 'rf', 'c3'], words: [35, 70],
          supports: { images: 1 },
          task: 'Une affiche (35 à 70 mots, aussi rendue en image, gabarit document) ; deux affirmations vrai ou faux, puis une '
            + 'question à trois choix.',
          consigne: 'Lisez l’affiche. Questions 1 et 2 : vrai (Richtig) ou faux (Falsch) ? Question 3 : choisissez a, b ou c.' }),
      ],
    },
    hoeren: {
      minutes: 5,
      strategies: lignes(
        '• Vous pouvez écouter le message deux fois : d’abord pour trouver les réponses, ensuite pour les vérifier.',
        '• Lisez les trois questions avant d’écouter.'),
      parts: [
        fermee({ teil: 1, title: 'Eine Nachricht auf dem Anrufbeantworter', estimatedMinutes: 5, items: 3, formats: ['c3'],
          seconds: [15, 45], supports: { audio: 1 },
          task: 'Un message sur un répondeur (15 à 45 s, une voix) ; trois questions à trois choix dans l’ordre du message.',
          consigne: 'Vous entendez un message sur un répondeur. Lisez les questions, écoutez, puis choisissez a, b ou c.' }),
      ],
    },
    schreiben: {
      minutes: 5,
      strategies: lignes(
        '• Écrivez au moins une phrase pour chacun des trois points.',
        '• Commencez par une salutation et terminez par une formule (« Viele Grüße »).'),
      parts: [
        production({ teil: 1, title: 'Eine kurze Nachricht schreiben', estimatedMinutes: 5, maxPoints: 5, grille: 'ecrit',
          written: { minWords: 10, maxChars: 400 },
          task: 'Situation simple en français et trois points en allemand ; message d’environ 20 mots.',
          consigne: 'Lisez la situation et les trois points. Écrivez votre message (environ 20 mots) dans le champ ci-dessous.' }),
      ],
    },
    sprechen: {
      minutes: 5,
      strategies: lignes(
        '• Écoutez les trois questions jusqu’au bout avant d’enregistrer.',
        '• Répondez à chaque question par une phrase complète.'),
      parts: [
        production({ teil: 1, title: 'Auf Fragen antworten', estimatedMinutes: 5, maxPoints: 3, grille: GRILLE_COURTE,
          oral: { maxSeconds: 60 }, supports: { audio: 1 },
          task: 'L’examinatrice (son, 20 à 35 s) pose trois questions sur le thème de la variante ; mots-clés dans la description.',
          consigne: 'Écoutez les trois questions de l’examinatrice, puis répondez par des phrases simples et enregistrez-vous.' }),
      ],
    },
  },

  variantes: {
    1: { title: 'Essai · Im Haus', themes: ['travaux dans l’immeuble', 'service entre voisins'] },
    2: { title: 'Essai · Sport', themes: ['cours de sport', 'entraînement annulé'] },
    3: { title: 'Essai · Ferien am See', themes: ['promenade en bateau', 'hôtel'] },
  },

  // Modèle d'essai P2 (content/exercices/source/_essai/a1) : à ne pas reprendre.
  dejaPris: {
    titres: ['Modèle d’essai'],
    situations: ['message de Jonas à Mia (cinéma, café)', 'boulangerie : petits pains et gâteau', 'absence au cours d’allemand'],
    prenoms: ['Jonas', 'Mia', 'Frau Keller'],
  },
};

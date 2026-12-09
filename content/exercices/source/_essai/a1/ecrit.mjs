// Banque d'essai A1 · production écrite : une tâche remise au référent (recette : file de corrections « Entraînement »).
import { GRILLES, adapte } from '../../../lib.mjs';

export default {
  type: 'ecrit',
  objective: 'Écrire un court message personnel pour répondre à une invitation.',
  series: [
    {
      id: 'a1-x-ecrit-01', kind: 'mission', title: 'Répondre à une invitation', tags: ['thema:freizeit'], difficulty: 1,
      estimatedMinutes: 12,
      lesson: { description: 'Votre amie Mia vous invite au cinéma samedi soir. Vous ne pouvez pas : vous travaillez ce soir-là. '
        + 'Vous lui répondez par un court message.' },
      mission: {
        oral: null,
        written: { prompt: 'Écrivez un message d’environ 30 mots : remerciez Mia, dites que vous ne pouvez pas venir et pourquoi, '
          + 'puis proposez un autre jour et une heure.', maxChars: 600, minWords: 20 },
        checklist: ['Je commence par « Liebe Mia » et je termine par une salutation.', 'Je dis que je ne peux pas venir et pourquoi.',
          'Je propose un autre jour et une heure.'],
        criteria: adapte(GRILLES.a1.ecrit, {
          aufgabe: 'Tâche : remerciement, refus avec sa raison, autre jour et heure, salutation et formule finale' }),
      },
    },
  ],
};

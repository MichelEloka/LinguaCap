// Banque d'essai A1 · grammaire : deux séries courtes (recette : remise, résultat, « À revoir », série suivante).
import { choice, fill, match, order } from '../../../lib.mjs';

export default {
  type: 'gram',
  objective: 'Employer les formes du présent de heißen, kommen et sein, et choisir entre nicht et kein.',
  series: [
    {
      id: 'a1-x-gram-01', title: 'heißen, kommen, sein au présent', tags: ['thema:hallo', 'gram:heissen-kommen-sein'], difficulty: 1,
      estimatedMinutes: 6,
      lesson: { description: 'Complétez avec la bonne forme du verbe.\n\n'
        + 'RAPPEL\nich heiße, du heißt, er/sie heißt, Sie heißen\nich komme, du kommst, er/sie kommt, Sie kommen\n'
        + 'ich bin, du bist, er/sie ist, wir sind, Sie sind' },
      questions: [
        fill('q1', 'Complétez avec heißen.', 'Wie [[1]] du?', ['heißt'],
          'Avec du, le verbe se termine en -st ; après ß, on ajoute seulement -t : du heißt.'),
        fill('q2', 'Complétez avec kommen.', 'Ich [[1]] aus Frankreich.', ['komme'],
          'Avec ich, la terminaison du présent est -e : ich komme.'),
        fill('q3', 'Complétez avec sein.', 'Das [[1]] Frau Müller.', ['ist'],
          'Das ist… présente une personne : sein à la 3e personne du singulier, ist.'),
        choice('q4', 'Choisissez la bonne forme : « Woher … Sie ? »', [['kommt'], ['kommen', true], ['kommst']],
          'Avec Sie (politesse), le verbe a la forme de l’infinitif : Woher kommen Sie ? « kommt » va avec er, sie ou ihr, « kommst » avec du.'),
        order('q5', 'Remettez les mots dans l’ordre.', [['Wie', 'heißen', 'Sie', 'bitte?']],
          'Dans une question avec un mot interrogatif (wie), le verbe vient en deuxième position, puis le sujet : Wie heißen Sie bitte ?'),
        match('q6', 'Associez le pronom et la forme de sein.', [['ich', 'bin'], ['du', 'bist'], ['er', 'ist'], ['wir', 'sind']],
          'Présent de sein : ich bin, du bist, er/sie/es ist, wir sind, ihr seid, sie/Sie sind.'),
      ],
    },
    {
      id: 'a1-x-gram-02', title: 'nicht ou kein', tags: ['thema:essen', 'gram:negation-nicht-kein'], difficulty: 2, estimatedMinutes: 7,
      lesson: { description: 'Choisissez nicht ou kein.\n\n'
        + 'RAPPEL\nkein nie un nom employé avec ein ou sans article : Ich trinke Kaffee. → Ich trinke keinen Kaffee.\n'
        + 'nicht nie le reste : un verbe, un adjectif, gern, un nom avec der, die, das.' },
      questions: [
        choice('q1', '« Ich trinke … Kaffee. »', [['nicht'], ['keinen', true], ['kein']],
          'Kaffee est un nom sans article : on le nie avec kein. Il est masculin et complément d’objet (accusatif) : keinen Kaffee.'),
        choice('q2', '« Das Brot ist … frisch. »', [['nicht', true], ['kein'], ['keine']],
          'frisch est un adjectif : on le nie avec nicht. kein ne nie qu’un nom.'),
        fill('q3', 'Complétez avec kein à la bonne forme.', 'Wir haben heute [[1]] Milch.', ['keine'],
          'Milch est féminin (die Milch) ; à l’accusatif féminin, kein devient keine.'),
        fill('q4', 'Complétez avec nicht ou kein.', 'Ich esse [[1]] gern Fisch.', ['nicht'],
          'gern se nie avec nicht : Ich esse nicht gern Fisch (je n’aime pas le poisson).'),
        order('q5', 'Remettez les mots dans l’ordre.', [['Ich', 'habe', 'keinen', 'Hunger.']],
          'Hunger (der Hunger) est un nom sans article : la négation est keinen, à l’accusatif masculin, devant le nom.'),
        choice('q6', 'Quelle phrase est correcte ?', [['Das ist keine Tee.'], ['Das ist keinen Tee.'], ['Das ist kein Tee.', true]],
          'Tee est masculin (der Tee) et, après sein, au nominatif : kein Tee. « keine » est la forme du féminin, « keinen » celle de l’accusatif.'),
      ],
    },
  ],
};

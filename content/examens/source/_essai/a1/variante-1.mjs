// Examen d'essai A1 · variante 1 « Im Haus » (recette EVO-017) : textes et sons originaux, structure de _level.mjs.
import { choice, cles, epreuve, image, lignes, pause, richtigFalsch, son, support } from '../../../lib.mjs';

const k = cles('a1', 1);
const AUSHANG = ['Liebe Nachbarn,', 'am Dienstag gibt es von 9 bis 13 Uhr kein Wasser im Haus. Ein Techniker arbeitet dann im Keller. '
  + 'Bitte stellen Sie am Montag Wasser in Flaschen bereit. Haben Sie Fragen? Rufen Sie Herrn Brandl an: 0176 554 210.',
'Danke! Ihr Hausmeister'];

export default {
  variante: 1,
  title: 'Essai · Im Haus',
  sections: [
    epreuve('lesen', {
      parts: [{
        teil: 1, title: 'Ein Aushang im Haus',
        lesson: { description: lignes('AUSHANG', '', ...AUSHANG) },
        questions: [
          richtigFalsch('q1', 'Am Dienstagvormittag gibt es kein Wasser.', 'richtig',
            'L’affiche dit : « am Dienstag … von 9 bis 13 Uhr kein Wasser » : mardi matin, il n’y a pas d’eau.'),
          richtigFalsch('q2', 'Der Techniker arbeitet in der Küche.', 'falsch', 'Le technicien travaille « im Keller », à la cave.'),
          choice('q3', 'Was sollen die Nachbarn am Montag machen?',
            [['Herrn Brandl im Büro besuchen'], ['Wasser in Flaschen bereitstellen', true], ['Dem Techniker im Keller helfen']],
            '« Bitte stellen Sie am Montag Wasser in Flaschen bereit. » Herr Brandl, on l’appelle seulement si on a une question.'),
        ],
        placements: [support(k('lesen', 1, 'aushang'))],
      }],
    }),
    epreuve('hoeren', {
      parts: [{
        teil: 1, title: 'Eine Nachricht von Frau Albers',
        lesson: { description: 'Frau Albers wohnt im zweiten Stock. Sie spricht auf den Anrufbeantworter von Herrn Petersen.' },
        questions: [
          choice('q1', 'Wohin fährt Frau Albers?', [['Nach Berlin'], ['Nach Bremen', true], ['Nach Hamburg']],
            'Elle dit : « Ich fahre am Freitag … zu meiner Schwester nach Bremen. »'),
          choice('q2', 'Was soll Herr Petersen machen?', [['Die Blumen gießen', true], ['Die Post holen'], ['Die Katze füttern']],
            'Elle demande : « Können Sie bitte meine Blumen gießen? »'),
          choice('q3', 'Wann bringt Frau Albers den Schlüssel?', [['Am Freitagmorgen'], ['Am Montag'], ['Am Donnerstagabend', true]],
            '« Ich bringe ihn am Donnerstagabend. » Le vendredi, elle part en voyage.'),
        ],
        placements: [support(k('hoeren', 1, 'nachricht'))],
      }],
    }),
    epreuve('schreiben', {
      parts: [{
        teil: 1, title: 'Eine Nachricht an Herrn Kurz',
        lesson: { description: lignes(
          'Samedi, les voisins se retrouvent dans la cour pour nettoyer les vélos et le local à poubelles. Vous ne pouvez pas venir. '
            + 'Écrivez un message à votre voisin, Herr Kurz.',
          '• Sie kommen am Samstag nicht.', '• Warum nicht?', '• Wann können Sie helfen?') },
      }],
    }),
    epreuve('sprechen', {
      parts: [{
        teil: 1, title: 'Fragen zum Thema Wohnen',
        lesson: { description: lignes('Thema: Wohnen', '• Wohnung oder Haus?', '• Wie viele Zimmer?', '• Nachbarn?') },
        placements: [support(k('sprechen', 1, 'pruefung'))],
      }],
    }),
  ],
  media: [
    image(k('lesen', 1, 'aushang'), 'Aushang · Kein Wasser am Dienstag',
      'Affiche dans l’entrée d’un immeuble : pas d’eau mardi de 9 h à 13 h, un technicien travaille à la cave, préparer de l’eau en '
        + 'bouteilles lundi, numéro de téléphone de M. Brandl.',
      { layout: 'document', icon: 'droplets', title: 'Kein Wasser am Dienstag', lines: AUSHANG.map((text) => ({ text })), size: 26 }),
    son(k('hoeren', 1, 'nachricht'), 'Nachricht von Frau Albers', [
      ['frau', 'Hallo Herr Petersen, hier ist Ruth Albers aus dem zweiten Stock.', 'Ruth Albers'], pause(0.5),
      ['frau', 'Ich fahre am Freitag für eine Woche zu meiner Schwester nach Bremen.', 'Ruth Albers'],
      ['frau', 'Können Sie bitte meine Blumen gießen? Der Schlüssel ist bei mir, ich bringe ihn am Donnerstagabend.', 'Ruth Albers'],
      ['frau', 'Vielen Dank und bis bald!', 'Ruth Albers'],
    ]),
    son(k('sprechen', 1, 'pruefung'), 'Fragen zum Thema Wohnen · consigne de l’examinatrice', [
      ['sprecherin', 'Guten Tag! Unser Thema ist: Wohnen. Ich stelle Ihnen drei Fragen.', 'Prüferin'], pause(1),
      ['sprecherin', 'Erstens: Wohnen Sie in einer Wohnung oder in einem Haus?', 'Prüferin'], pause(3),
      ['sprecherin', 'Zweitens: Wie viele Zimmer hat Ihre Wohnung?', 'Prüferin'], pause(3),
      ['sprecherin', 'Und drittens: Wie sind Ihre Nachbarn?', 'Prüferin'],
    ]),
  ],
};

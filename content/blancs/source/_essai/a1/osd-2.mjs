// Examen blanc d'essai A1 · sujet 2 « Ein Konzert im Park » (recette EVO-018), format de type ÖSD Zertifikat A1 : quatre
// épreuves, oral avec une examinatrice simulée ; le message de Hören emploie deux mots du lexique autrichien (Topfen,
// Paradeiser). Textes et sons originaux.
import { choice, cles, epreuve, image, lignes, pause, richtigFalsch, son, support } from '../../../lib.mjs';

const k = cles('a1', 2);
const PLAKAT = ['Sommerkonzert im Park', 'Samstag, 12. Juli, um 19 Uhr', 'Die Musikschule spielt Lieder aus vielen Ländern.',
  'Der Eintritt ist frei.', 'Bei Regen findet das Konzert in der Turnhalle der Schule statt.', 'Bitte bringen Sie keine Hunde mit.'];

export default {
  sujet: 2,
  format: 'osd-a1',
  title: 'Essai · Ein Konzert im Park',
  description: 'Sujet d’essai de la recette : un concert en plein air, une partie par compétence.',
  sections: [
    epreuve('lesen', {
      parts: [{
        teil: 1, title: 'Ein Plakat im Park',
        lesson: { description: lignes('PLAKAT', '', ...PLAKAT) },
        questions: [
          richtigFalsch('q1', 'Das Konzert ist am Samstagabend.', 'richtig', 'L’affiche dit : « Samstag, 12. Juli, um 19 Uhr ».'),
          richtigFalsch('q2', 'Man muss für das Konzert bezahlen.', 'falsch', '« Der Eintritt ist frei » : l’entrée est gratuite.'),
          richtigFalsch('q3', 'Bei Regen gibt es kein Konzert.', 'falsch',
            'S’il pleut, le concert a lieu « in der Turnhalle der Schule » : il n’est pas annulé.'),
        ],
        placements: [support(k('lesen', 1, 'plakat'))],
      }],
    }),
    epreuve('hoeren', {
      parts: [{
        teil: 1, title: 'Eine Nachricht von Paul',
        lesson: { description: 'Paul ruft seine Freundin Anna an. Sie ist nicht zu Hause. Paul spricht auf die Mailbox.' },
        questions: [
          choice('q1', 'Wann beginnt das Konzert?', [['Um halb sieben'], ['Um sieben Uhr', true], ['Um acht Uhr']],
            'Paul dit : « um sieben Uhr am Abend ». À six heures et demie, c’est le rendez-vous.'),
          choice('q2', 'Was bringt Paul mit?', [['Brote und Tomaten', true], ['Kuchen und Kaffee'], ['Wasser und Obst']],
            '« Brote mit Topfen und Paradeiser » : « Paradeiser » est le mot autrichien pour « Tomaten », « Topfen » pour « Quark ».'),
          choice('q3', 'Wo treffen sich Anna und Paul?', [['Vor der Schule'], ['An der Bushaltestelle'], ['Beim Eingang vom Park', true]],
            '« Treffen wir uns um halb sieben beim Eingang vom Park? »'),
        ],
        placements: [support(k('hoeren', 1, 'nachricht'))],
      }],
    }),
    epreuve('schreiben', {
      parts: [{
        teil: 1, title: 'Eine Nachricht an Paul',
        lesson: { description: lignes(
          'Paul vous invite au concert de samedi. Vous ne pouvez pas venir. Écrivez-lui un message.',
          '• Sie kommen nicht zum Konzert.', '• Warum nicht?', '• Vorschlag: ein anderer Tag?') },
      }],
    }),
    epreuve('sprechen', {
      parts: [{
        teil: 1, title: 'Fragen zum Thema Musik',
        lesson: { description: lignes('Thema: Musik', '• Lieblingsmusik?', '• Instrument?', '• Konzert?') },
        placements: [support(k('sprechen', 1, 'pruefung'))],
      }],
    }),
  ],
  media: [
    image(k('lesen', 1, 'plakat'), 'Plakat · Sommerkonzert im Park',
      'Affiche d’un concert d’été dans un parc : samedi 12 juillet à 19 h, l’école de musique joue, entrée gratuite, en cas de '
        + 'pluie dans le gymnase de l’école, pas de chiens.',
      { layout: 'document', icon: 'music', title: 'Sommerkonzert im Park', lines: PLAKAT.slice(1).map((text) => ({ text })), size: 26 }),
    son(k('hoeren', 1, 'nachricht'), 'Nachricht von Paul', [
      ['mann', 'Servus Anna, hier ist Paul.', 'Paul'], pause(0.5),
      ['mann', 'Hast du am Samstag Zeit? Im Park gibt es ein Konzert, um sieben Uhr am Abend.', 'Paul'],
      ['mann', 'Ich nehme etwas zum Essen mit: Brote mit Topfen und Paradeiser.', 'Paul'],
      ['mann', 'Treffen wir uns um halb sieben beim Eingang vom Park? Ruf mich bitte zurück. Bis bald!', 'Paul'],
    ]),
    son(k('sprechen', 1, 'pruefung'), 'Fragen zum Thema Musik · questions de l’examinatrice', [
      ['sprecherin', 'Grüß Gott! Wir sprechen jetzt über Musik. Ich habe drei Fragen an Sie.', 'Prüferin'], pause(1),
      ['sprecherin', 'Erstens: Welche Musik hören Sie gern?', 'Prüferin'], pause(3),
      ['sprecherin', 'Zweitens: Spielen Sie ein Instrument?', 'Prüferin'], pause(3),
      ['sprecherin', 'Und drittens: Gehen Sie gern ins Konzert?', 'Prüferin'],
    ]),
  ],
};

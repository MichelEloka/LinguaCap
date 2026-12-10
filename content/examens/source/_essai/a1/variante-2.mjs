// Examen d'essai A1 · variante 2 « Sport » (recette EVO-017) : textes et sons originaux, structure de _level.mjs.
import { choice, cles, epreuve, image, lignes, pause, richtigFalsch, son, support } from '../../../lib.mjs';

const k = cles('a1', 2);
const AUSHANG = ['Sportverein Blau-Weiß: Neuer Kurs!', 'Yoga für Anfänger, jeden Mittwoch von 18 bis 19 Uhr in der Turnhalle der '
  + 'Ahornschule. Der Kurs kostet 20 Euro im Monat, die erste Stunde ist gratis. Bitte bringen Sie eine Matte und ein Handtuch mit.',
'Anmeldung bei Frau Okoye: 0151 238 774'];

export default {
  variante: 2,
  title: 'Essai · Sport',
  sections: [
    epreuve('lesen', {
      parts: [{
        teil: 1, title: 'Ein Aushang im Sportverein',
        lesson: { description: lignes('AUSHANG', '', ...AUSHANG) },
        questions: [
          richtigFalsch('q1', 'Der Yogakurs ist am Mittwochabend.', 'richtig',
            'Le cours a lieu « jeden Mittwoch von 18 bis 19 Uhr » : le mercredi soir.'),
          richtigFalsch('q2', 'Die erste Stunde kostet 20 Euro.', 'falsch',
            'La première séance est « gratis » ; 20 euros, c’est le prix par mois.'),
          choice('q3', 'Was bringen die Teilnehmer mit?',
            [['Schuhe und eine Flasche Wasser'], ['Ein Foto und 20 Euro'], ['Eine Matte und ein Handtuch', true]],
            '« Bitte bringen Sie eine Matte und ein Handtuch mit. »'),
        ],
        placements: [support(k('lesen', 1, 'aushang'))],
      }],
    }),
    epreuve('hoeren', {
      parts: [{
        teil: 1, title: 'Eine Nachricht von Marek',
        lesson: { description: 'Marek spielt mit Aylin Fußball im Verein. Er spricht auf ihren Anrufbeantworter.' },
        questions: [
          choice('q1', 'Warum gibt es heute kein Training?', [['Der Trainer ist krank.'], ['Der Platz ist zu nass.', true], ['Die Halle ist zu.']],
            'Marek dit : « Der Platz ist zu nass. »'),
          choice('q2', 'Wann ist das nächste Training?', [['Am Samstag um zehn Uhr', true], ['Am Sonntag um zehn Uhr'], ['Heute um acht Uhr']],
            '« Am Samstag um zehn Uhr trainieren wir in der Halle. »'),
          choice('q3', 'Was soll Aylin mitbringen?', [['Einen Ball'], ['Hallenschuhe', true], ['Ein Handtuch']],
            '« Bring bitte Hallenschuhe mit. » Le ballon, c’est Marek qui l’apporte.'),
        ],
        placements: [support(k('hoeren', 1, 'nachricht'))],
      }],
    }),
    epreuve('schreiben', {
      parts: [{
        teil: 1, title: 'Eine Nachricht an Frau Okoye',
        lesson: { description: lignes(
          'Vous êtes inscrit au cours de yoga du mercredi, mais cette semaine vous êtes malade. Écrivez un message à la '
            + 'professeure, Frau Okoye.',
          '• Sie kommen am Mittwoch nicht.', '• Warum nicht?', '• Fragen Sie nach dem nächsten Kurs.') },
      }],
    }),
    epreuve('sprechen', {
      parts: [{
        teil: 1, title: 'Fragen zum Thema Sport',
        lesson: { description: lignes('Thema: Sport', '• Welcher Sport?', '• Wann und wo?', '• Allein oder mit Freunden?') },
        placements: [support(k('sprechen', 1, 'pruefung'))],
      }],
    }),
  ],
  media: [
    image(k('lesen', 1, 'aushang'), 'Aushang · Yoga für Anfänger',
      'Affiche d’un club de sport : nouveau cours de yoga pour débutants le mercredi de 18 h à 19 h au gymnase de l’école, 20 euros '
        + 'par mois, première séance gratuite, apporter un tapis et une serviette, inscription auprès de Mme Okoye.',
      { layout: 'document', icon: 'dumbbell', title: 'Yoga für Anfänger', lines: AUSHANG.map((text) => ({ text })), size: 26 }),
    son(k('hoeren', 1, 'nachricht'), 'Nachricht von Marek', [
      ['mann2', 'Hallo Aylin, hier ist Marek. Das Fußballtraining heute fällt leider aus. Der Platz ist zu nass.', 'Marek'], pause(0.5),
      ['mann2', 'Am Samstag um zehn Uhr trainieren wir in der Halle. Bring bitte Hallenschuhe mit, ich bringe den Ball.', 'Marek'],
      ['mann2', 'Bis Samstag, tschüss!', 'Marek'],
    ]),
    son(k('sprechen', 1, 'pruefung'), 'Fragen zum Thema Sport · consigne de l’examinatrice', [
      ['sprecherin', 'Guten Tag! Unser Thema ist: Sport. Ich stelle Ihnen drei Fragen.', 'Prüferin'], pause(1),
      ['sprecherin', 'Erstens: Welchen Sport machen Sie gern?', 'Prüferin'], pause(3),
      ['sprecherin', 'Zweitens: Wann und wo machen Sie Sport?', 'Prüferin'], pause(3),
      ['sprecherin', 'Und drittens: Machen Sie lieber allein Sport oder mit Freunden?', 'Prüferin'],
    ]),
  ],
};

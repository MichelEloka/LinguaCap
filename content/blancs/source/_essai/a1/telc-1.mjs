// Examen blanc d'essai A1 · sujet 1 « Ein Tag im Zoo » (recette EVO-018), format de type Start Deutsch 1 / telc Deutsch A1 :
// Hören d'abord, puis Lesen et Schreiben dans le même bloc, puis Sprechen en groupe simulé. Textes et sons originaux.
import { choice, cles, epreuve, lignes, partagee, pause, son, support } from '../../../lib.mjs';

const k = cles('a1', 1);
const TITEL = partagee(['Treffpunkt am Eingang', 'Tickets im Internet kaufen', 'Ein Platz zum Spielen', 'Essen und Trinken']);

export default {
  sujet: 1,
  format: 'telc-a1',
  title: 'Essai · Ein Tag im Zoo',
  description: 'Sujet d’essai de la recette : une visite au zoo, une partie par compétence.',
  sections: [
    epreuve('hoeren', {
      parts: [{
        teil: 1, title: 'Eine Durchsage im Zoo',
        lesson: { description: 'Sie sind im Zoo. Sie hören eine Durchsage.' },
        questions: [
          choice('q1', 'Was passiert um 14 Uhr?', [['Die Seehunde bekommen Futter.', true], ['Das Affenhaus macht auf.'],
            ['Der Zoo macht zu.']], 'L’annonce dit : « Um 14 Uhr füttert unsere Tierpflegerin die Seehunde. »'),
          choice('q2', 'Was ist heute geschlossen?', [['Das Zoo-Café'], ['Das Affenhaus', true], ['Der Spielplatz']],
            '« Das Affenhaus ist heute geschlossen » : il y a des travaux. Le café et l’aire de jeux ne sont pas cités.'),
          choice('q3', 'Wann schließt der Zoo heute?', [['Um 16 Uhr'], ['Um 17 Uhr'], ['Um 18 Uhr', true]],
            '« Der Zoo schließt heute um 18 Uhr. »'),
        ],
        placements: [support(k('hoeren', 1, 'durchsage'))],
      }],
    }),
    epreuve('lesen', {
      parts: [
        {
          teil: 1, title: 'Drei kleine Texte im Zoo',
          lesson: { description: lignes(
            'Text 1 · Schild', 'Spielplatz für Kinder von 3 bis 10 Jahren. Eltern bleiben bitte bei ihren Kindern.', '',
            'Text 2 · Plakat', 'Zoo-Café: Pizza, Würstchen und Eis. Jeden Tag von 10 bis 17 Uhr geöffnet.', '',
            'Text 3 · Nachricht', 'Hallo Tim, ich warte vor dem Elefantenhaus, direkt beim Eingang. Bis gleich! Lea') },
          sharedOptions: TITEL.sharedOptions,
          questions: [
            TITEL.question('q1', 'Text 1: Welcher Titel passt?', 'Ein Platz zum Spielen',
              'Le panneau parle d’une aire de jeux (« Spielplatz ») pour les enfants.'),
            TITEL.question('q2', 'Text 2: Welcher Titel passt?', 'Essen und Trinken',
              'L’affiche présente le café du zoo : pizza, saucisses et glaces.'),
            TITEL.question('q3', 'Text 3: Welcher Titel passt?', 'Treffpunkt am Eingang',
              'Lea attend Tim « vor dem Elefantenhaus, direkt beim Eingang » : c’est un lieu de rendez-vous.'),
          ],
        },
        {
          skill: 'schreiben', teil: 1, title: 'Eine Nachricht an Sandra',
          lesson: { description: lignes(
            'Vous êtes au zoo avec votre fils. Votre amie Sandra veut vous rejoindre. Écrivez-lui un message.',
            '• Wo sind Sie?', '• Was machen Sie gerade?', '• Wann und wo treffen Sie Sandra?') },
        },
      ],
    }),
    epreuve('sprechen', {
      parts: [{
        teil: 1, title: 'Fragen zum Thema Tiere',
        lesson: { description: lignes('Thema: Tiere', '• Haustier?', '• Lieblingstier?', '• Zoo?') },
        placements: [support(k('sprechen', 1, 'gruppe'))],
      }],
    }),
  ],
  media: [
    son(k('hoeren', 1, 'durchsage'), 'Durchsage im Zoo', [
      ['sprecherin', 'Liebe Besucherinnen und Besucher, willkommen in unserem Tierpark!', 'Durchsage'], pause(0.5),
      ['sprecherin', 'Um 14 Uhr füttert unsere Tierpflegerin die Seehunde. Kommen Sie zum großen Wasserbecken!', 'Durchsage'],
      ['sprecherin', 'Achtung: Das Affenhaus ist heute geschlossen. Dort gibt es Bauarbeiten.', 'Durchsage'],
      ['sprecherin', 'Der Zoo schließt heute um 18 Uhr. Wir wünschen Ihnen einen schönen Tag!', 'Durchsage'],
    ]),
    son(k('sprechen', 1, 'gruppe'), 'Fragen zum Thema Tiere · questions des participants', [
      ['frau', 'Hallo! Unser Thema heute: Tiere. Ich fange an. Haben Sie ein Haustier?', 'Teilnehmerin'], pause(3),
      ['mann', 'Und meine Frage: Welches Tier finden Sie schön?', 'Teilnehmer'], pause(3),
      ['frau', 'Noch eine Frage zum Schluss: Gehen Sie gern in den Zoo?', 'Teilnehmerin'],
    ]),
  ],
};

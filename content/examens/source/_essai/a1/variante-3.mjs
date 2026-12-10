// Examen d'essai A1 · variante 3 « Ferien am See » (recette EVO-017) : textes et sons originaux, structure de _level.mjs.
import { choice, cles, epreuve, image, lignes, pause, richtigFalsch, son, support } from '../../../lib.mjs';

const k = cles('a1', 3);
const AUSHANG = ['Touristeninformation Seestadt', 'Mit dem Schiff über den See! Das Schiff fährt jeden Tag um 10, 13 und 16 Uhr, '
  + 'die Fahrt dauert eine Stunde. Erwachsene bezahlen 12 Euro, Kinder 6 Euro. Tickets gibt es hier oder am Schiff.',
'Bei Regen fährt das Schiff nur um 13 Uhr.'];

export default {
  variante: 3,
  title: 'Essai · Ferien am See',
  sections: [
    epreuve('lesen', {
      parts: [{
        teil: 1, title: 'Ein Aushang am See',
        lesson: { description: lignes('AUSHANG', '', ...AUSHANG) },
        questions: [
          richtigFalsch('q1', 'Das Schiff fährt dreimal am Tag.', 'richtig', 'Il part « um 10, 13 und 16 Uhr » : trois fois par jour.'),
          richtigFalsch('q2', 'Ein Kind bezahlt 12 Euro.', 'falsch', 'Un enfant paie 6 euros ; 12 euros, c’est le prix pour un adulte.'),
          choice('q3', 'Wann fährt das Schiff bei Regen?', [['Um 10 Uhr'], ['Um 13 Uhr', true], ['Um 16 Uhr']],
            '« Bei Regen fährt das Schiff nur um 13 Uhr. »'),
        ],
        placements: [support(k('lesen', 1, 'aushang'))],
      }],
    }),
    epreuve('hoeren', {
      parts: [{
        teil: 1, title: 'Eine Nachricht vom Hotel',
        lesson: { description: 'Herr Lindqvist hat ein Zimmer im Hotel Möwe reserviert. Das Hotel spricht auf seinen Anrufbeantworter.' },
        questions: [
          choice('q1', 'Wie lange bleibt Herr Lindqvist im Hotel?', [['Von Freitag bis Sonntag', true], ['Von Freitag bis Montag'], ['Nur am Samstag']],
            '« Sie haben ein Zimmer von Freitag bis Sonntag reserviert. »'),
          choice('q2', 'Was ist das Problem?', [['Das Hotel ist am Freitag geschlossen.'], ['Das Frühstück kostet zehn Euro mehr.'], ['Das Zimmer mit Balkon ist nicht frei.', true]],
            '« Leider ist das Doppelzimmer mit Balkon nicht frei. »'),
          choice('q3', 'Das andere Zimmer …', [['hat auch einen Balkon.'], ['ist billiger.', true], ['ist im Erdgeschoss.']],
            'Il coûte « zehn Euro weniger » : il est moins cher. Il donne sur le jardin.'),
        ],
        placements: [support(k('hoeren', 1, 'nachricht'))],
      }],
    }),
    epreuve('schreiben', {
      parts: [{
        teil: 1, title: 'Eine Karte an Konrad',
        lesson: { description: lignes(
          'Vous passez une semaine de vacances au bord d’un lac. Écrivez un court message à votre ami Konrad.',
          '• Wo sind Sie?', '• Wie ist das Wetter?', '• Was machen Sie heute?') },
      }],
    }),
    epreuve('sprechen', {
      parts: [{
        teil: 1, title: 'Fragen zum Thema Reisen',
        lesson: { description: lignes('Thema: Reisen', '• Wohin?', '• Mit dem Zug, dem Auto oder dem Flugzeug?', '• Mit wem?') },
        placements: [support(k('sprechen', 1, 'pruefung'))],
      }],
    }),
  ],
  media: [
    image(k('lesen', 1, 'aushang'), 'Aushang · Mit dem Schiff über den See',
      'Affiche de l’office de tourisme : promenade en bateau sur le lac tous les jours à 10 h, 13 h et 16 h, une heure, 12 euros '
        + 'pour un adulte et 6 pour un enfant, billets à l’office ou au bateau ; s’il pleut, seulement le départ de 13 h.',
      { layout: 'document', icon: 'ship', title: 'Mit dem Schiff über den See', lines: AUSHANG.map((text) => ({ text })), size: 26 }),
    son(k('hoeren', 1, 'nachricht'), 'Nachricht vom Hotel Möwe', [
      ['frau2', 'Guten Tag, Herr Lindqvist, hier ist das Hotel Möwe in Seestadt. Sie haben ein Zimmer von Freitag bis Sonntag reserviert.',
        'Hotel Möwe'], pause(0.5),
      ['frau2', 'Leider ist das Doppelzimmer mit Balkon nicht frei. Wir haben ein Doppelzimmer mit Blick auf den Garten.', 'Hotel Möwe'],
      ['frau2', 'Es kostet zehn Euro weniger. Bitte rufen Sie uns zurück. Danke!', 'Hotel Möwe'],
    ]),
    son(k('sprechen', 1, 'pruefung'), 'Fragen zum Thema Reisen · consigne de l’examinatrice', [
      ['sprecherin', 'Guten Tag! Unser Thema ist: Reisen. Ich stelle Ihnen drei Fragen.', 'Prüferin'], pause(1),
      ['sprecherin', 'Erstens: Wohin reisen Sie gern?', 'Prüferin'], pause(3),
      ['sprecherin', 'Zweitens: Fahren Sie lieber mit dem Zug, mit dem Auto oder mit dem Flugzeug?', 'Prüferin'], pause(3),
      ['sprecherin', 'Und drittens: Mit wem reisen Sie am liebsten?', 'Prüferin'],
    ]),
  ],
};

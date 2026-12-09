// Banque d'essai A1 · modèle réduit de certification : une partie par épreuve (recette : points, pourcentage et seuil par
// épreuve, production écrite et orale remises au référent).
import { GRILLES, adapte, epreuve, image, lignes, pause, richtigFalsch, son, support, choice } from '../../../lib.mjs';

const NACHRICHT = ['Liebe Mia,', 'morgen kann ich leider nicht ins Kino kommen. Ich muss bis 19 Uhr arbeiten. Hast du am Samstag Zeit? '
  + 'Dann können wir um 15 Uhr einen Kaffee trinken, im Café am Markt. Ich bringe auch dein Buch mit.', 'Viele Grüße', 'Jonas'];

export default {
  model: 1,
  title: 'Modèle d’essai',
  passPercent: 60,
  sections: [
    epreuve('lesen', {
      minutes: 5,
      strategies: lignes('Lisez d’abord les affirmations : elles disent ce qu’il faut chercher dans le texte.',
        'Soulignez mentalement les mots-clés (jour, heure, lieu), puis retrouvez-les dans le message.',
        'Une affirmation est fausse dès qu’un seul détail ne correspond pas.'),
      parts: [{
        teil: 1, title: 'Eine Nachricht lesen', estimatedMinutes: 5,
        lesson: { description: lignes('Lisez le message de Jonas. Les affirmations sont-elles vraies (Richtig) ou fausses (Falsch) ?', '',
          ...NACHRICHT) },
        questions: [
          richtigFalsch('q1', 'Jonas kommt morgen ins Kino.', 'falsch',
            'Jonas écrit : « morgen kann ich leider nicht ins Kino kommen » : il ne vient pas au cinéma demain.'),
          richtigFalsch('q2', 'Jonas arbeitet morgen bis 19 Uhr.', 'richtig', 'Il écrit : « Ich muss bis 19 Uhr arbeiten. »'),
          richtigFalsch('q3', 'Jonas möchte Mia am Samstag treffen.', 'richtig',
            'Il demande « Hast du am Samstag Zeit? » et propose un café à 15 heures.'),
          richtigFalsch('q4', 'Das Café ist am Bahnhof.', 'falsch', 'Le café est « am Markt », sur la place du marché, pas à la gare.'),
        ],
        placements: [support('a1-c1-lesen-1-nachricht')],
      }],
    }),
    epreuve('hoeren', {
      minutes: 5,
      strategies: lignes('Lisez les questions avant d’écouter : vous savez alors quels nombres et quels mots attendre.',
        'Notez les nombres dès que vous les entendez.', 'Écoutez une seconde fois pour vérifier vos réponses.'),
      parts: [{
        teil: 1, title: 'In der Bäckerei', estimatedMinutes: 5,
        lesson: { description: 'Écoutez le dialogue, puis choisissez la bonne réponse.' },
        questions: [
          choice('q1', 'Wie viele Brötchen kauft der Mann?', [['Zwei'], ['Vier', true], ['Fünf']],
            'Le client dit : « Ich möchte vier Brötchen, bitte. »'),
          choice('q2', 'Was kauft der Mann noch?', [['Ein Brot mit Käse'], ['Einen Kaffee'], ['Ein Stück Kuchen', true]],
            'Il ajoute : « Ja, ein Stück Apfelkuchen. » Il ne prend ni café ni pain.'),
          choice('q3', 'Wie viel bezahlt der Mann?', [['4,90 Euro', true], ['5,20 Euro'], ['2,50 Euro']],
            'La vendeuse dit : « Das macht vier Euro neunzig. » 2,50 euros est le prix du gâteau seul.'),
        ],
        placements: [support('a1-c1-hoeren-1-dialog')],
      }],
    }),
    epreuve('schreiben', {
      minutes: 10,
      strategies: lignes('Reprenez chaque point de la consigne : chacun rapporte des points.',
        'Écrivez des phrases courtes et simples, avec le verbe en deuxième position.',
        'Relisez la formule d’appel et la formule finale.'),
      parts: [{
        teil: 1, kind: 'mission', title: 'Eine Nachricht schreiben', estimatedMinutes: 10, maxPoints: 10,
        lesson: { description: 'Vous ne pouvez pas venir au cours d’allemand demain. Vous écrivez un court message à votre professeure, '
          + 'Frau Keller.' },
        mission: {
          oral: null,
          written: { prompt: 'Écrivez un message d’environ 30 mots : dites que vous ne venez pas demain, expliquez pourquoi et demandez '
            + 'les devoirs.', maxChars: 600, minWords: 20 },
          checklist: ['J’écris « Liebe Frau Keller » et une formule finale.', 'Je dis que je ne viens pas et pourquoi.',
            'Je demande les devoirs.'],
          criteria: adapte(GRILLES.a1.ecrit, { aufgabe: 'Tâche : absence annoncée, raison, question sur les devoirs, formule d’appel et formule finale' }),
        },
      }],
    }),
    epreuve('sprechen', {
      minutes: 5,
      strategies: lignes('Préparez quelques phrases sur vous avant d’enregistrer : nom, pays, ville, langues, métier, loisirs.',
        'Parlez lentement et clairement ; une phrase simple et juste vaut mieux qu’une phrase longue.',
        'Si un mot vous manque, dites-le autrement.'),
      parts: [{
        teil: 1, kind: 'mission', title: 'Sich vorstellen', estimatedMinutes: 5, maxPoints: 10,
        lesson: { description: 'Écoutez les questions de l’examinatrice. Présentez-vous ensuite en six phrases environ.' },
        mission: {
          oral: { prompt: 'Présentez-vous en une minute environ : nom, pays, ville, langues, métier ou études, loisirs.', maxSeconds: 90 },
          written: null,
          checklist: ['Je dis mon nom, mon pays et ma ville.', 'Je parle de mes langues et de mon métier ou de mes études.',
            'Je dis ce que j’aime faire.'],
          criteria: GRILLES.a1.oral,
        },
        placements: [support('a1-c1-sprechen-1-fragen')],
      }],
    }),
  ],
  media: [
    image('a1-c1-lesen-1-nachricht', 'Message de Jonas à Mia', 'Un message sur un téléphone : Jonas annule le cinéma de demain et propose '
      + 'un café samedi à 15 heures au Café am Markt.', {
      layout: 'messages', title: 'Jonas', icon: 'message-circle',
      messages: [{ text: `${NACHRICHT[0]} ${NACHRICHT[1]} ${NACHRICHT[2]}, ${NACHRICHT[3]}`, side: 'left' }],
    }),
    son('a1-c1-hoeren-1-dialog', 'In der Bäckerei · dialogue', [
      ['frau', 'Guten Morgen! Was darf es sein?', 'Verkäuferin'], pause(0.5),
      ['mann', 'Guten Morgen! Ich möchte vier Brötchen, bitte.', 'Kunde'], pause(0.5),
      ['frau', 'Gern. Möchten Sie noch etwas?', 'Verkäuferin'], pause(0.5),
      ['mann', 'Ja, ein Stück Apfelkuchen. Was kostet der Kuchen?', 'Kunde'], pause(0.5),
      ['frau', 'Ein Stück kostet zwei Euro fünfzig.', 'Verkäuferin'], pause(0.5),
      ['mann', 'Gut. Was macht das zusammen?', 'Kunde'], pause(0.5),
      ['frau', 'Das macht vier Euro neunzig.', 'Verkäuferin'], pause(0.5),
      ['mann', 'Hier, bitte. Auf Wiedersehen!', 'Kunde'], pause(0.5),
      ['frau', 'Danke schön, auf Wiedersehen!', 'Verkäuferin'],
    ]),
    son('a1-c1-sprechen-1-fragen', 'Sich vorstellen · questions de l’examinatrice', [
      ['sprecherin', 'Hallo! Bitte stellen Sie sich vor.'], pause(0.8),
      ['sprecherin', 'Wie heißen Sie? Woher kommen Sie? Wo wohnen Sie?'], pause(0.8),
      ['sprecherin', 'Welche Sprachen sprechen Sie? Was sind Sie von Beruf?'], pause(0.8),
      ['sprecherin', 'Und was machen Sie gern in Ihrer Freizeit?'],
    ]),
  ],
};

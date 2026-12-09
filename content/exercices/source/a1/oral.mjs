// Banque A1 · production orale (lot R6) : six tâches enregistrées et corrigées sur grille : se présenter, parler de sa
// famille, poser des questions, acheter au marché, faire des demandes polies, laisser un message sur un répondeur.
// Les répliques de l’interlocuteur sont des sons de synthèse (Kerstin, Thorsten et leurs variantes, débit a1-suite).
import { GRILLES, adapte, image, lignes, paragraphes, pause, son, support } from '../../lib.mjs';

/** Description d’une tâche : situation, document éventuel, points à traiter et phrases utiles. */
const tache = ({ situation, document = null, points, phrases }) => paragraphes(
  situation,
  document,
  lignes('À FAIRE', ...points.map((point) => `• ${point}`)),
  lignes('PHRASES UTILES', ...phrases.map((phrase) => `• ${phrase}`)),
);

export default {
  type: 'oral',
  objective: 'S’exprimer à l’oral au niveau A1 : se présenter, parler de sa famille, poser des questions simples, acheter, '
    + 'faire une demande polie et laisser un message, en une à deux minutes.',
  series: [
    {
      id: 'a1-x-oral-01', kind: 'mission', title: 'Se présenter au club de volley', tags: ['thema:hallo', 'gram:heissen-kommen-sein'],
      difficulty: 1, estimatedMinutes: 10,
      lesson: { description: tache({
        situation: 'Vous commencez le volley dans un club de sport. Au premier entraînement, Jana, l’entraîneuse, accueille les '
          + 'nouveaux et vous demande de vous présenter. Écoutez d’abord ses questions.',
        points: ['Saluez et donnez votre nom.', 'Dites d’où vous venez et où vous habitez.', 'Parlez de votre métier ou de vos études, '
          + 'puis de vos langues.', 'Dites ce que vous aimez faire.', 'Posez une question à Jana sur l’entraînement (jour, heure ou lieu).'],
        phrases: ['Hallo! Ich heiße … / Ich bin …', 'Ich komme aus … Ich wohne jetzt in …',
          'Ich bin Krankenpfleger. / Ich bin Studentin, ich studiere Informatik.', 'Ich spreche … und ein bisschen Deutsch.',
          'Ich spiele gern Volleyball. Ich lese auch gern.', 'Wann ist das Training? / Wo spielen wir am Samstag?'],
      }) },
      placements: [support('a1-x-oral-01-jana', { caption: 'Les questions de Jana' })],
      mission: {
        oral: { prompt: 'Présentez-vous à Jana et au groupe en une minute environ : nom, pays, ville, métier ou études, langues, '
          + 'loisirs. Terminez par une question sur l’entraînement.', maxSeconds: 90 },
        written: null,
        checklist: ['Je salue et je donne mon nom, mon pays et ma ville.', 'Je parle de mon métier ou de mes études et de mes langues.',
          'Je dis ce que j’aime faire avec « gern ».', 'Je pose une question avec « Wann … ? » ou « Wo … ? ».'],
        criteria: adapte(GRILLES.a1.oral, {
          aufgabe: 'Tâche : nom, origine, ville, métier ou études, langues, loisirs, et une question sur l’entraînement' }),
      },
    },
    {
      id: 'a1-x-oral-02', kind: 'mission', title: 'Parler de sa famille à un collègue', tags: ['thema:familie', 'gram:possessivartikel'],
      difficulty: 2, estimatedMinutes: 10,
      lesson: { description: tache({
        situation: 'Pendant la pause, votre collègue Marco voit une photo de famille sur votre téléphone. Il vous pose des questions. '
          + 'Écoutez-le, puis présentez votre famille (votre vraie famille ou une famille imaginaire).',
        points: ['Présentez au moins trois personnes de la photo.', 'Pour chaque personne, donnez une information : âge, ville ou métier.',
          'Dites si vous êtes marié(e) et si vous avez des enfants.', 'Posez une question à Marco sur sa famille.'],
        phrases: ['Das ist mein Bruder. Er heißt Karim. Er ist 25 Jahre alt.', 'Das ist meine Schwester. Sie wohnt in Lyon, sie ist Lehrerin.',
          'Meine Eltern wohnen in Dakar.', 'Ich bin verheiratet und ich habe eine Tochter. / Ich bin ledig.',
          'Und du, Marco? Hast du Geschwister?'],
      }) },
      placements: [support('a1-x-oral-02-marco', { caption: 'Les questions de Marco' })],
      mission: {
        oral: { prompt: 'Présentez votre famille à Marco en une minute environ : au moins trois personnes, avec une information pour '
          + 'chacune. Posez-lui ensuite une question sur sa famille.', maxSeconds: 90 },
        written: null,
        checklist: ['Je présente au moins trois personnes avec « mein » ou « meine ».', 'Je donne une information pour chaque personne.',
          'J’emploie « er » pour un homme et « sie » pour une femme.', 'Je pose une question à Marco.'],
        criteria: adapte(GRILLES.a1.oral, {
          aufgabe: 'Tâche : au moins trois membres de la famille présentés avec une information chacun, et une question à Marco' }),
      },
    },
    {
      id: 'a1-x-oral-03', kind: 'mission', title: 'Poser des questions à une nouvelle voisine', tags: ['thema:stadt', 'gram:w-fragen'],
      difficulty: 2, estimatedMinutes: 12,
      lesson: { description: tache({
        situation: 'Dans l’entrée de votre immeuble, vous rencontrez votre nouvelle voisine, Frau Novak. Elle se présente. Vous voulez '
          + 'mieux la connaître : vous lui posez une question pour chaque carte, avec « Sie ». Ensuite, vous répondez vous-même aux '
          + 'mêmes questions.',
        document: lignes('LES CARTES', '• Wohnung : Zimmer?', '• Herkunft : Land?', '• Arbeit : Beruf?', '• Freizeit : Wochenende?'),
        points: ['Saluez Frau Novak et dites votre nom.', 'Posez quatre questions, une par carte.',
          'Répondez ensuite vous-même aux quatre questions.'],
        phrases: ['Guten Tag, Frau Novak! Ich heiße … Ich wohne hier im Haus.', 'Wie viele Zimmer hat Ihre Wohnung?',
          'Woher kommen Sie?', 'Was sind Sie von Beruf?', 'Was machen Sie gern am Wochenende?',
          'Question oui ou non : le verbe en premier (Haben Sie Kinder?).'],
      }) },
      placements: [support('a1-x-oral-03-novak', { caption: 'Frau Novak se présente' }),
        support('a1-x-oral-03-karten', { caption: 'Les quatre cartes' })],
      mission: {
        oral: { prompt: 'Saluez Frau Novak, posez-lui quatre questions (une par carte, avec « Sie »), puis répondez vous-même aux '
          + 'quatre questions pour vous présenter.', maxSeconds: 120 },
        written: null,
        checklist: ['Je salue et je me présente en une phrase.', 'Je pose quatre questions, une par carte, avec « Sie ».',
          'Après le mot interrogatif, le verbe vient tout de suite (Woher kommen Sie?).', 'Je réponds aussi aux quatre questions pour moi.'],
        criteria: adapte(GRILLES.a1.oral, {
          aufgabe: 'Tâche : salutation, quatre questions correctes (une par carte, registre « Sie ») et vos quatre réponses' }),
      },
    },
    {
      id: 'a1-x-oral-04', kind: 'mission', title: 'Acheter des fruits au marché', tags: ['thema:montants', 'thema:essen', 'gram:articles-ein-kein-pluriel'],
      difficulty: 2, estimatedMinutes: 10,
      lesson: { description: tache({
        situation: 'Samedi matin, au marché. Vous voulez faire une salade de fruits pour quatre personnes. Deux prix manquent sur le '
          + 'tableau du stand. Écoutez le vendeur, puis enregistrez ce que vous lui dites.',
        document: lignes('LE TABLEAU DU STAND', '• Äpfel : 1 kg, 2,50 €', '• Bananen : 1 kg, 1,90 €', '• Erdbeeren : 500 g, ?',
          '• Orangen : 1 kg, ?', '• Trauben : 500 g, 3,20 €'),
        points: ['Saluez le vendeur.', 'Demandez les deux prix qui manquent.', 'Commandez au moins trois fruits avec une quantité.',
          'Demandez combien vous payez et si vous pouvez payer par carte.', 'Remerciez et prenez congé.'],
        phrases: ['Guten Morgen! Was kosten die Erdbeeren? / Was kostet ein Kilo Orangen?', 'Ich möchte ein Kilo Äpfel, bitte.',
          'Ich nehme drei Bananen und 500 Gramm Trauben.', 'Was macht das zusammen?', 'Kann ich mit Karte bezahlen?',
          'Danke, auf Wiedersehen!'],
      }) },
      placements: [support('a1-x-oral-04-verkaeufer', { caption: 'Le vendeur du stand' }),
        support('a1-x-oral-04-preise', { caption: 'Le tableau des prix' })],
      mission: {
        oral: { prompt: 'Enregistrez vos répliques au stand (une minute environ) : saluez, demandez les deux prix qui manquent, '
          + 'commandez vos fruits avec les quantités, demandez le total et le moyen de paiement, puis prenez congé.', maxSeconds: 90 },
        written: null,
        checklist: ['Je salue et je prends congé poliment.', 'Je demande deux prix avec « Was kostet … ? » ou « Was kosten … ? ».',
          'Je commande au moins trois fruits avec une quantité.', 'Je demande le total et si je peux payer par carte.'],
        criteria: adapte(GRILLES.a1.oral, {
          aufgabe: 'Tâche : salutation, deux prix demandés, trois fruits commandés avec quantité, total et paiement, congé' }),
      },
    },
    {
      id: 'a1-x-oral-05', kind: 'mission', title: 'Faire des demandes polies au cours', tags: ['thema:kurs', 'gram:koennen-wollen'],
      difficulty: 1, estimatedMinutes: 10,
      lesson: { description: tache({
        situation: 'C’est votre premier soir dans un nouveau cours d’allemand. Votre professeur, Herr Brandt, vous accueille. Vous avez '
          + 'quatre petits problèmes : regardez les images et faites une demande polie pour chacune. Herr Brandt a aussi une demande '
          + 'pour vous : écoutez-le et répondez.',
        document: lignes('LES IMAGES', '• Herr Brandt parle trop vite : noch einmal, langsam.', '• Vous n’avez pas de stylo : ein Kuli.',
          '• Votre téléphone n’a pas Internet : das WLAN-Passwort.', '• Vous voulez savoir l’heure de la pause : Pause, wann?'),
        points: ['Faites quatre demandes, une pour chaque image.', 'Dites « bitte » et employez « Können Sie … ? » ou « Haben Sie … ? ».',
          'Répondez à la demande de Herr Brandt.'],
        phrases: ['Können Sie das bitte noch einmal langsam sagen?', 'Haben Sie bitte einen Kuli für mich?',
          'Wie ist das WLAN-Passwort, bitte?', 'Wann machen wir Pause?', 'Ja, gern! / Natürlich! / Kein Problem!'],
      }) },
      placements: [support('a1-x-oral-05-brandt', { caption: 'Herr Brandt' }),
        support('a1-x-oral-05-bitten', { caption: 'Vos quatre demandes' })],
      mission: {
        oral: { prompt: 'Faites quatre demandes polies à Herr Brandt, une pour chaque image, puis répondez à sa demande à lui.',
          maxSeconds: 90 },
        written: null,
        checklist: ['Je fais quatre demandes, une par image.', 'J’emploie « bitte » dans chaque demande.',
          'Avec « können », l’infinitif est à la fin : « Können Sie das bitte wiederholen? ».', 'Je réponds à la demande de Herr Brandt.'],
        criteria: adapte(GRILLES.a1.oral, {
          aufgabe: 'Tâche : quatre demandes polies adaptées aux images, et une réponse à la demande de Herr Brandt' }),
      },
    },
    {
      id: 'a1-x-oral-06', kind: 'mission', title: 'Demander un rendez-vous chez le médecin', tags: ['thema:sante', 'gram:praepositionen-zeit'],
      difficulty: 3, estimatedMinutes: 12,
      lesson: { description: tache({
        situation: 'Vous avez mal à la gorge et vous toussez depuis lundi. Vous appelez le cabinet du docteur Sommer, mais il est '
          + 'fermé : vous tombez sur le répondeur. Écoutez le message, puis laissez le vôtre.',
        points: ['Saluez, dites votre nom et épelez-le.', 'Expliquez votre problème et depuis quand vous l’avez.',
          'Demandez un rendez-vous et proposez deux moments pendant les heures d’ouverture.', 'Donnez votre numéro de téléphone lentement.',
          'Remerciez et dites au revoir.'],
        phrases: ['Guten Tag, hier ist … Ich buchstabiere: …', 'Ich habe seit Montag Halsschmerzen und Husten.',
          'Ich brauche bitte einen Termin.', 'Ich habe am Dienstag um 16 Uhr oder am Freitag um 9 Uhr Zeit.',
          'Meine Telefonnummer ist 0151 2345 678.', 'Vielen Dank! Auf Wiederhören!'],
      }) },
      placements: [support('a1-x-oral-06-anrufbeantworter', { caption: 'Le répondeur du cabinet' })],
      mission: {
        oral: { prompt: 'Laissez votre message sur le répondeur (une minute environ) : nom épelé, problème et depuis quand, demande de '
          + 'rendez-vous avec deux moments possibles, numéro de téléphone, remerciement.', maxSeconds: 90 },
        written: null,
        checklist: ['Je dis mon nom et je l’épelle.', 'J’explique mon problème avec « Ich habe … » et « seit … ».',
          'Je propose deux moments pendant les heures d’ouverture du cabinet.', 'Je donne mon numéro lentement, chiffre par chiffre.'],
        criteria: adapte(GRILLES.a1.oral, {
          aufgabe: 'Tâche : nom épelé, problème et durée, demande de rendez-vous avec deux moments possibles, numéro, remerciement' }),
      },
    },
  ],
  media: [
    son('a1-x-oral-01-jana', 'Les questions de Jana, l’entraîneuse', [
      ['frau', 'Hallo und herzlich willkommen in unserer Volleyballgruppe! Ich bin Jana, die Trainerin.', 'Jana'], pause(0.6),
      ['frau', 'Heute haben wir zwei neue Leute. Bitte stell dich kurz vor.', 'Jana'], pause(0.6),
      ['frau', 'Wie heißt du? Woher kommst du, und wo wohnst du jetzt?', 'Jana'], pause(0.8),
      ['frau', 'Was bist du von Beruf? Welche Sprachen sprichst du?', 'Jana'], pause(0.8),
      ['frau', 'Und was machst du gern in deiner Freizeit?', 'Jana'],
    ]),
    son('a1-x-oral-02-marco', 'Les questions de Marco', [
      ['mann', 'Oh, ist das deine Familie? Das ist ein schönes Foto!', 'Marco'], pause(0.6),
      ['mann', 'Wer ist das hier? Ist das dein Bruder?', 'Marco'], pause(0.8),
      ['mann', 'Hast du Geschwister? Und wo wohnen deine Eltern?', 'Marco'], pause(0.8),
      ['mann', 'Bist du verheiratet? Hast du Kinder? Erzähl mal!', 'Marco'],
    ]),
    son('a1-x-oral-03-novak', 'Frau Novak se présente', [
      ['frau2', 'Guten Tag! Ich bin Irena Novak, Ihre neue Nachbarin.', 'Frau Novak'], pause(0.6),
      ['frau2', 'Ich wohne jetzt hier im Haus, im ersten Stock. Freut mich!', 'Frau Novak'],
    ]),
    image('a1-x-oral-03-karten', 'Quatre cartes pour poser des questions', 'Quatre cartes : Wohnung avec le mot Zimmer, Herkunft avec '
      + 'le mot Land, Arbeit avec le mot Beruf, Freizeit avec le mot Wochenende.', {
      layout: 'cards', center: true,
      cards: [{ title: 'Wohnung', icon: 'house', lines: ['Zimmer?'] }, { title: 'Herkunft', icon: 'globe', lines: ['Land?'] },
        { title: 'Arbeit', icon: 'briefcase', lines: ['Beruf?'] }, { title: 'Freizeit', icon: 'bike', lines: ['Wochenende?'] }],
    }),
    son('a1-x-oral-04-verkaeufer', 'Le vendeur du marché', [
      ['mann2', 'Guten Morgen! Was darf es sein?', 'Verkäufer'], pause(0.6),
      ['mann2', 'Die Äpfel sind heute sehr gut, und die Erdbeeren sind ganz frisch.', 'Verkäufer'], pause(0.6),
      ['mann2', 'Was möchten Sie?', 'Verkäufer'],
    ]),
    image('a1-x-oral-04-preise', 'Les prix du stand de fruits', 'Un tableau de prix de fruits : pommes 2,50 euros le kilo, bananes '
      + '1,90 euro le kilo, fraises et oranges sans prix, raisin 3,20 euros les 500 grammes.', {
      layout: 'table', title: 'Obst vom Hof Lindner', icon: 'apple', columns: ['Obst', 'Menge', 'Preis'],
      rows: [['Äpfel', '1 kg', '2,50 €'], ['Bananen', '1 kg', '1,90 €'], ['Erdbeeren', '500 g', '?'], ['Orangen', '1 kg', '?'],
        ['Trauben', '500 g', '3,20 €']],
      highlight: [2, 3],
    }),
    son('a1-x-oral-05-brandt', 'Herr Brandt accueille le cours', [
      ['mann3', 'Guten Abend und herzlich willkommen im Kurs! Ich bin Herr Brandt.', 'Herr Brandt'], pause(0.6),
      ['mann3', 'Haben Sie Fragen? Bitte fragen Sie!', 'Herr Brandt'], pause(1),
      ['mann3', 'Ach ja, und ich habe auch eine Bitte: Können Sie morgen bitte Ihr Wörterbuch mitbringen?', 'Herr Brandt'],
    ]),
    image('a1-x-oral-05-bitten', 'Quatre demandes au cours', 'Quatre vignettes : une flèche qui tourne (répéter lentement), un '
      + 'stylo, le symbole du wifi et une horloge (l’heure de la pause).', {
      layout: 'grid',
      items: [{ icon: 'repeat', label: 'noch einmal, langsam' }, { icon: 'pencil', label: 'ein Kuli' },
        { icon: 'wifi', label: 'das WLAN-Passwort' }, { icon: 'clock', label: 'Pause: wann?' }],
    }),
    son('a1-x-oral-06-anrufbeantworter', 'Le répondeur du cabinet médical', [
      ['sprecherin', 'Guten Tag, hier ist die Praxis Doktor Sommer. Die Praxis ist im Moment geschlossen.'], pause(0.6),
      ['sprecherin', 'Unsere Sprechzeiten sind Montag bis Freitag von acht bis zwölf Uhr, am Dienstag und am Donnerstag auch von '
        + 'fünfzehn bis achtzehn Uhr.'], pause(0.6),
      ['sprecherin', 'Bitte sagen Sie nach dem Ton Ihren Namen, Ihre Telefonnummer und wann Sie Zeit haben. Wir rufen Sie zurück.'],
    ]),
  ],
};

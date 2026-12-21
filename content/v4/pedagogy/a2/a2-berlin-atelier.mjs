// Couche pédagogique V4 · a2-berlin-atelier (lot A7, contenu A2).
// Une visite de Berlin avec un détour historique : la prise de notes devient un exercice à trous sur la scène,
// la mission est remise dans l’application.

const dialogue = { media: 'a2-berlin-atelier-dialogue', usage: 'audio', transcriptVisibility: 'after_answer', decorative: false };

export default {
  module: 'a2-berlin-atelier',
  grammarFocus: ['itineraire-datif', 'imperatif-politesse', 'praeteritum-sein-koennen'],

  // Scène du kit corrigée : « an der Friedrichstraße aussteigen ». À régénérer.
  media: [
    {
      "key": "a2-berlin-atelier-dialogue",
      "kind": "audio",
      "title": "Composer une visite de Berlin avec un détour · scène",
      "script": [
        {
          "voice": "frau",
          "text": "Entschuldigung, wie komme ich vom Alexanderplatz zum Brandenburger Tor?"
        },
        {
          "voice": "mann",
          "text": "Heute fährt die U-Bahn dort nicht. Nehmen Sie die S-Bahn bis Friedrichstraße."
        },
        {
          "voice": "frau",
          "text": "Und an der Friedrichstraße steige ich aus. Wie geht es dann weiter?"
        },
        {
          "voice": "mann",
          "text": "Gehen Sie bis zur Straße Unter den Linden. Dort biegen Sie rechts ab. Das Tor sehen Sie am Ende der Straße."
        },
        {
          "voice": "frau",
          "text": "Wie lange brauche ich von der Station zu Fuß?"
        },
        {
          "voice": "mann",
          "text": "Ungefähr fünfzehn Minuten. Möchten Sie danach noch etwas über die Berliner Mauer sehen?"
        },
        {
          "voice": "frau",
          "text": "Ja. Meine Großmutter war 1989 in Berlin. Sie hat mir oft davon erzählt."
        },
        {
          "voice": "mann",
          "text": "Dann können Sie später zur Gedenkstätte an der Bernauer Straße fahren."
        }
      ],
      "credit": "LinguaKlar, synthèse Piper avec Thorsten Müller (CC0) et Kerstin, préentraînée sur la voix de Cori Samuel (Hi-Fi TTS, CC BY 4.0)",
      "license": "Jeux de données des voix : CC0 et CC BY 4.0"
    }
  ],

  vocabulary: [
    { id: 'gedenkstaette', word: 'Gedenkstätte', article: 'die', plural: 'Gedenkstätten', partOfSpeech: 'noun', translation: 'le mémorial, le lieu de mémoire',
      example: 'Die Gedenkstätte liegt an der Bernauer Straße.', note: null },
    { id: 'denkmal', word: 'Denkmal', article: 'das', plural: 'Denkmäler', partOfSpeech: 'noun', translation: 'le monument',
      example: 'Vor dem Denkmal machen wir ein Foto.', note: null },
    { id: 'station', word: 'Station', article: 'die', plural: 'Stationen', partOfSpeech: 'noun', translation: 'la station',
      example: 'Von der Station sind es fünfzehn Minuten zu Fuß.', note: null },
    { id: 'ende', word: 'Ende', article: 'das', plural: 'Enden', partOfSpeech: 'noun', translation: 'la fin, le bout',
      example: 'Das Tor sehen Sie am Ende der Straße.', note: 'am Ende der Straße : au bout de la rue' },
    { id: 'ecke', word: 'Ecke', article: 'die', plural: 'Ecken', partOfSpeech: 'noun', translation: 'le coin',
      example: 'Biegen Sie an der nächsten Ecke links ab.', note: null },
    { id: 'umweg', word: 'Umweg', article: 'der', plural: 'Umwege', partOfSpeech: 'noun', translation: 'le détour',
      example: 'Wir machen einen kleinen Umweg zur Mauer.', note: null },
    { id: 'zu-fuss', word: 'zu Fuß', article: null, plural: null, partOfSpeech: 'expression', translation: 'à pied',
      example: 'Wir gehen zu Fuß zum Brandenburger Tor.', note: null },
    { id: 'brauchen', word: 'brauchen', article: null, plural: null, partOfSpeech: 'verb', translation: 'mettre (du temps), avoir besoin de',
      example: 'Wie lange brauche ich zu Fuß?', note: null },
    { id: 'zuerst', word: 'zuerst', article: null, plural: null, partOfSpeech: 'adverb', translation: 'd’abord',
      example: 'Zuerst fahren wir mit der S-Bahn.', note: 'en tête de phrase, le verbe suit directement' },
    { id: 'danach', word: 'danach', article: null, plural: null, partOfSpeech: 'adverb', translation: 'ensuite, après',
      example: 'Danach gehen wir zur Gedenkstätte.', note: 'en tête de phrase, le verbe suit directement' },
    { id: 'ueberqueren', word: 'überqueren', article: null, plural: null, partOfSpeech: 'verb', translation: 'traverser, franchir',
      example: 'Am 9. November 1989 konnten viele Menschen die Grenze wieder überqueren.', note: 'inséparable · Perfekt : hat überquert' },
    { id: 'erzaehlen', word: 'erzählen', article: null, plural: null, partOfSpeech: 'verb', translation: 'raconter',
      example: 'Meine Großmutter kann viel von 1989 erzählen.', note: 'Perfekt : hat erzählt' },
    { id: 'warten', word: 'warten', article: null, plural: null, partOfSpeech: 'verb', translation: 'attendre',
      example: 'Bei Regen warten wir am Bahnhof auf dich.', note: 'warten auf + accusatif' },
    { id: 'grossmutter', word: 'Großmutter', article: 'die', plural: 'Großmütter', partOfSpeech: 'noun', translation: 'la grand-mère',
      example: 'Meine Großmutter war 1989 in Berlin.', note: 'familier : die Oma' },
  ],

  activities: {
    'a2-berlin-atelier-guide': {
      title: 'Découvrir : un itinéraire avec un détour historique',
      estimatedMinutes: 15,
      lesson: {
        title: 'Découvrir : un itinéraire avec un détour historique',
        description: `Lisez cette note envoyée à un visiteur.
« Wir treffen uns am Alexanderplatz. Von dort fahren wir mit der S-Bahn bis Friedrichstraße. Dann gehen wir zu Fuß zum Brandenburger Tor. Bei Regen warten wir am Bahnhof auf dich. »
Repérez les trois étapes : rendez-vous à l’Alexanderplatz, S-Bahn jusqu’à Friedrichstraße, marche jusqu’à la porte de Brandebourg. En cas de pluie, le groupe attend à la gare.

RACONTER UN TRAJET EN ÉTAPES
• Zuerst fahren wir mit der S-Bahn bis Friedrichstraße. Dann gehen wir zu Fuß bis Unter den Linden. Danach biegen wir rechts ab.
• Zuerst, dann et danach occupent la première position : le verbe conjugué suit directement.
• Après mit, on emploie le datif : mit der S-Bahn, mit dem Bus, mit der U-Bahn.
• Pour vérifier le trajet : Wo muss ich aussteigen? Muss ich umsteigen? Biege ich an der nächsten Ecke links ab?

UN DÉTOUR PAR L’HISTOIRE
« Früher war Berlin geteilt. Die Berliner Mauer stand von 1961 bis 1989. Am 9. November 1989 konnten viele Menschen die Grenze wieder überqueren. »
La première phrase décrit une situation (war), la dernière un événement daté (konnten). Sein et les verbes de modalité s’emploient au prétérit, même à l’oral. Repères : 1961, construction du Mur ; 9 novembre 1989, ouverture de la frontière.

À VOUS
Lisez la note à voix haute, puis présentez à voix haute un trajet en trois étapes avec zuerst, dann et danach. Ajoutez une phrase d’histoire : Früher war Berlin geteilt.`,
      },
    },

    'a2-berlin-atelier-pratique': {
      kind: 'exercise',
      title: 'S’entraîner : noter un trajet dans Berlin',
      estimatedMinutes: 12,
      competences: ['ecoute', 'expression-ecrite'],
      lesson: {
        title: 'S’entraîner : noter un trajet dans Berlin',
        description: `Dans la rue, une visiteuse demande son chemin pour aller de l’Alexanderplatz à la porte de Brandebourg. Aujourd’hui, le métro ne circule pas sur ce trajet.

1. Écoutez la scène une première fois sans lire les phrases : où va la visiteuse, et quel transport lui conseille-t-on ?
2. Réécoutez pour compléter ses notes : le moyen de transport, la direction à prendre, la durée de marche et le détour historique proposé.
3. Les deux dernières questions sont des dictées : de nouvelles phrases pour guider un visiteur.
Après validation, la transcription de la scène et l’explication de chaque réponse s’affichent.`,
      },
      placements: { remove: ['a2-berlin-atelier-dialogue'], add: [dialogue] },
      questions: [
        { id: 'q1', type: 'fill', prompt: 'La question de la visiteuse : complétez.',
          text: 'Entschuldigung, wie komme ich vom Alexanderplatz [[1]] Brandenburger Tor?',
          blanks: [{ id: '1', accept: ['zum', 'zu dem'], size: 7, hint: null }],
          explanation: 'Das Brandenburger Tor est neutre : zu + dem = zum. Zu demande toujours le datif, comme vom (von + dem) au début de la question.' },
        { id: 'q2', type: 'fill', prompt: 'Le transport : complétez la réponse du passant.',
          text: 'Heute fährt die [[1]] dort nicht. Nehmen Sie die [[2]] bis Friedrichstraße.',
          blanks: [{ id: '1', accept: ['U-Bahn'], size: 8, hint: null }, { id: '2', accept: ['S-Bahn'], size: 8, hint: null }],
          explanation: 'Le passant explique que le métro (die U-Bahn) ne circule pas aujourd’hui sur ce trajet et conseille le train urbain (die S-Bahn) jusqu’à Friedrichstraße.' },
        { id: 'q3', type: 'fill', prompt: 'La direction à pied : complétez.',
          text: 'Gehen Sie bis zur Straße Unter den Linden. Dort biegen Sie [[1]] [[2]].',
          blanks: [{ id: '1', accept: ['rechts'], size: 8, hint: null }, { id: '2', accept: ['ab'], size: 4, hint: 'abbiegen' }],
          explanation: 'On entend « Dort biegen Sie rechts ab » : tourner à droite. Abbiegen est séparable : la particule ab termine la phrase.' },
        { id: 'q4', type: 'fill', prompt: 'La durée de marche depuis la station : écrivez le nombre en chiffres ou en lettres.',
          text: 'Ungefähr [[1]] Minuten zu Fuß.',
          blanks: [{ id: '1', accept: ['fünfzehn', '15'], size: 9, hint: null }],
          explanation: 'Le passant répond « Ungefähr fünfzehn Minuten » : environ quinze minutes. Fünfzehn (15) se termine par -zehn, fünfzig (50) par -zig.' },
        { id: 'q5', type: 'fill', prompt: 'Le souvenir de la visiteuse : complétez au prétérit.',
          text: 'Meine Großmutter [[1]] 1989 in Berlin. Sie hat mir oft davon erzählt.',
          blanks: [{ id: '1', accept: ['war'], size: 5, hint: 'sein' }],
          explanation: 'Pour une situation passée, sein s’emploie au prétérit : sie war. La phrase suivante, au Perfekt (hat … erzählt), raconte une action répétée.' },
        { id: 'q6', type: 'fill', prompt: 'Le détour historique : complétez.',
          text: 'Dann können Sie später zur [[1]] an der Bernauer Straße fahren.',
          blanks: [{ id: '1', accept: ['Gedenkstätte'], size: 14, hint: null }],
          explanation: 'Die Gedenkstätte est le mémorial du Mur, à la Bernauer Straße. Zur (zu + der) confirme que le nom est féminin.' },
        { id: 'q7', type: 'dictation', prompt: 'Écoutez et écrivez l’indication donnée au visiteur.',
          accept: ['Steigen Sie an der nächsten Station aus.'], voice: 'sprecher',
          explanation: 'Impératif de politesse : le verbe steigen ouvre la phrase et la particule aus la termine. An der nächsten Station : an + datif féminin.' },
        { id: 'q8', type: 'dictation', prompt: 'Écoutez et écrivez la phrase d’histoire.',
          accept: ['Von neunzehnhunderteinundsechzig bis neunzehnhundertneunundachtzig war die Stadt geteilt.', 'Von 1961 bis 1989 war die Stadt geteilt.'],
          voice: 'sprecherin',
          explanation: 'Von … bis délimite la période du Mur. Sein s’emploie au prétérit pour une situation passée : die Stadt war geteilt. Vous pouvez écrire les années en chiffres.' },
      ],
    },

    'a2-berlin-atelier-controle': {
      title: 'Vérifier : le trajet jusqu’à la porte de Brandebourg',
      estimatedMinutes: 10,
      lesson: {
        title: 'Vérifier : le trajet jusqu’à la porte de Brandebourg',
        description: 'Écoutez une première fois la scène pour la situation générale. Lisez les questions, puis réécoutez pour les détails. Les deux dernières questions portent sur la langue : choisissez la phrase correcte sans réécouter. Après validation, la transcription et l’explication de chaque réponse s’affichent.',
      },
      explanations: {
        q1: 'La visiteuse demande « wie komme ich vom Alexanderplatz zum Brandenburger Tor? » : l’Alexanderplatz est le point de départ, la porte de Brandebourg la destination. Le mémorial n’est proposé qu’ensuite.',
        q2: '« Heute fährt die U-Bahn dort nicht. Nehmen Sie die S-Bahn bis Friedrichstraße. » Le métro est justement exclu aujourd’hui, et aucun bus n’est mentionné.',
        q3: '« Dort biegen Sie rechts ab » : rechts abbiegen signifie tourner à droite. Links voudrait dire à gauche ; personne ne parle de faire demi-tour.',
        q4: '« Ungefähr fünfzehn Minuten » : environ quinze minutes à pied. Fünfzehn (15) se distingue de fünfzig (50) par sa fin en -zehn.',
        q5: 'L’impératif de politesse commence par le verbe : Fahren Sie. Mit se construit avec le datif (mit der S-Bahn, et non mit die), et bis marque l’arrêt final ; seit indiquerait une durée.',
        q6: 'Früher occupe la première position, donc le verbe war vient juste après : Früher war Berlin geteilt. Le présent ist présenterait la division comme actuelle.',
      },
    },

    'a2-berlin-atelier-mission': {
      kind: 'mission',
      title: 'Mission : guider un ami dans Berlin',
      estimatedMinutes: 20,
      competences: ['expression-orale', 'expression-ecrite'],
      lesson: {
        title: 'Mission : guider un ami dans Berlin',
        description: `Situation : vous faites visiter Berlin à des amis. Rendez-vous à l’Alexanderplatz, puis S-Bahn jusqu’à Friedrichstraße et environ quinze minutes à pied jusqu’à la porte de Brandebourg : on va jusqu’à Unter den Linden, puis on tourne à droite. Un ami arrivera après le départ du groupe et devra vous rejoindre seul.

Modèles : Zuerst fahren wir mit der S-Bahn bis Friedrichstraße. Du steigst an der Station Friedrichstraße aus. Dann gehst du ungefähr fünfzehn Minuten zu Fuß. Früher war Berlin geteilt. Bei Regen warten wir im Bahnhof.

Préparez quelques mots-clés, puis réalisez les deux parties. Avant d’envoyer, relisez votre message comme si vous étiez votre ami : l’ordre des étapes, l’arrêt et le lieu d’attente sont-ils clairs ?`,
      },
      mission: {
        oral: {
          prompt: 'Présentez le trajet à un ami en le tutoyant (une minute environ) : les étapes avec zuerst, dann et danach, l’arrêt où descendre, la durée de marche, puis un fait d’histoire sur le Mur.',
          maxSeconds: 90,
        },
        written: {
          prompt: 'Écrivez à l’ami qui arrive plus tard un message de 45 à 65 mots : où vous rejoindre, le chemin depuis la gare et un endroit couvert où attendre s’il pleut.',
          maxChars: 900,
          minWords: 45,
        },
        checklist: [
          'Mon trajet suit l’ordre des étapes avec zuerst, dann et danach, chacun suivi du verbe.',
          'J’ai dit où descendre et combien de temps il faut marcher.',
          'Après mit, j’ai employé le datif : mit der S-Bahn, mit dem Bus.',
          'J’ai ajouté un fait d’histoire au prétérit (war, stand ou konnten).',
          'Mon message indique le lieu du rendez-vous et l’endroit où attendre en cas de pluie.',
        ],
      },
    },
  },

  add: [
    {
      after: 'a2-berlin-atelier-controle',
      activity: {
        id: 'a2-berlin-atelier-repeter',
        kind: 'exercise',
        title: 'Répéter à voix haute : guider un visiteur',
        estimatedMinutes: 8,
        competences: ['expression-orale'],
        lesson: {
          title: 'Répéter à voix haute : guider un visiteur',
          description: 'Écoutez chaque modèle, puis dites la phrase à voix haute, comme si vous guidiez un visiteur. Faites entendre la particule à la fin des verbes séparables. Si la reconnaissance vocale ne comprend pas votre phrase, réécoutez le modèle et réessayez.',
          transcript: null,
        },
        placements: [],
        questions: [
          { id: 'q1', type: 'speak', prompt: 'Écoutez, puis demandez combien de temps il faut marcher.',
            text: 'Wie lange brauche ich zu Fuß?', accept: ['Wie lange brauche ich zu Fuß?'], threshold: 75,
            explanation: 'Wie lange demande une durée. Dans brauche, au se prononce « ao » et ch se prononce au fond de la gorge.' },
          { id: 'q2', type: 'speak', prompt: 'Écoutez, puis conseillez un moyen de transport.',
            text: 'Nehmen Sie die S-Bahn bis Friedrichstraße.', accept: ['Nehmen Sie die S-Bahn bis Friedrichstraße.'], threshold: 75,
            explanation: 'Impératif de politesse : le verbe nehmen ouvre la phrase. Dans Straße, le ß se prononce comme un s dur.' },
          { id: 'q3', type: 'speak', prompt: 'Écoutez, puis indiquez la direction.',
            text: 'Dort biegen Sie rechts ab.', accept: ['Dort biegen Sie rechts ab.'], threshold: 75,
            explanation: 'Après dort en tête, le verbe biegen suit, puis Sie ; la particule ab termine la phrase. Le r de rechts se prononce au fond de la gorge.' },
          { id: 'q4', type: 'speak', prompt: 'Écoutez, puis dites où se trouve la porte.',
            text: 'Das Tor sehen Sie am Ende der Straße.', accept: ['Das Tor sehen Sie am Ende der Straße.'], threshold: 75,
            explanation: 'Das Tor est placé en tête pour insister ; le verbe sehen garde la 2e position. Am Ende der Straße : au bout de la rue.' },
          { id: 'q5', type: 'speak', prompt: 'Écoutez, puis répétez : un fait d’histoire.',
            text: 'Früher war Berlin geteilt.', accept: ['Früher war Berlin geteilt.'], threshold: 75,
            explanation: 'Früher est suivi directement du verbe war. Dans geteilt, ei se prononce « aï ».' },
        ],
      },
    },
  ],
};

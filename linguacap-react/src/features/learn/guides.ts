/**
 * Fiches publiques « Apprendre l'allemand » (EVO-088) : contenu original de LinguaKarl, ouvert à tous sans compte, pour
 * les francophones. Chaque fiche explique une notion (grammaire, vocabulaire, prononciation) ou donne des conseils, avec
 * des exemples traduits et, sauf pour les conseils, un exercice d'essai corrigé tout de suite.
 *
 * Texte rédigé en français pour des francophones : il n'est pas traduit dans l'interface anglaise (exclu du relevé des
 * textes, affiché avec `translate="no"`). Les exemples en allemand portent `lang="de"`. Aucun contenu repris d'un
 * organisme de certification ni d'un manuel : exemples et explications écrits pour LinguaKarl.
 */

export type GuideTheme = 'grammaire' | 'vocabulaire' | 'prononciation' | 'conseils';
export type GuideLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'tous';

/** Bloc de texte d'une section : paragraphe, liste, exemples allemand → français, tableau ou astuce. */
export type GuideBlock =
  | string
  | { list: string[] }
  | { examples: { de: string; fr: string }[] }
  | { table: { caption: string; head: string[]; rows: string[][]; /** Colonnes en allemand. */ de: number[] } }
  | { tip: string };

export interface GuideQuestion {
  prompt: string;
  options: string[];
  /** Position de la bonne réponse dans `options`. */
  answer: number;
  /** Explication montrée après correction. */
  why: string;
  /** Propositions en allemand. */
  de?: boolean;
}

/** Libellés d'interface des thèmes et des niveaux (traduits) : `learn-labels.ts`. */
export interface Guide {
  slug: string;
  title: string;
  summary: string;
  level: GuideLevel;
  theme: GuideTheme;
  minutes: number;
  sections: { id: string; title: string; blocks: GuideBlock[] }[];
  exercise?: GuideQuestion[];
}

export const guides: Guide[] = [
  {
    slug: 'genre-des-noms',
    title: 'der, die, das : le genre des noms allemands',
    summary: 'Trois genres, un article pour chacun : comment les reconnaître, les retenir et éviter les pièges les plus courants pour un francophone.',
    level: 'A1',
    theme: 'grammaire',
    minutes: 6,
    sections: [
      {
        id: 'trois-genres',
        title: 'Trois genres au lieu de deux',
        blocks: [
          'En français, un nom est masculin ou féminin. L’allemand ajoute un troisième genre, le neutre. Chaque genre a son article défini au nominatif : der pour le masculin, die pour le féminin, das pour le neutre. Au pluriel, les trois genres prennent le même article : die.',
          { examples: [
            { de: 'der Tisch', fr: 'la table (masculin en allemand)' },
            { de: 'die Lampe', fr: 'la lampe' },
            { de: 'das Buch', fr: 'le livre (neutre)' },
            { de: 'die Bücher', fr: 'les livres' },
          ] },
          'Le genre allemand ne suit pas le genre français : « la table » est masculine en allemand, « le livre » est neutre. Apprenez donc chaque nom avec son article, jamais seul.',
        ],
      },
      {
        id: 'terminaisons',
        title: 'Des terminaisons qui donnent le genre',
        blocks: [
          'Le genre n’est pas toujours logique, mais beaucoup de terminaisons l’indiquent presque à coup sûr.',
          { table: {
            caption: 'Terminaisons et genre',
            head: ['Terminaison', 'Genre', 'Exemples'],
            de: [0, 2],
            rows: [
              ['-ung, -heit, -keit, -schaft', 'féminin (die)', 'die Zeitung, die Freiheit, die Freundschaft'],
              ['-ion, -tät, -ik', 'féminin (die)', 'die Nation, die Universität, die Musik'],
              ['-chen, -lein', 'neutre (das)', 'das Mädchen, das Brötchen'],
              ['-um, -ment', 'neutre (das)', 'das Museum, das Dokument'],
              ['-er (personne ou appareil), -ling, -ismus', 'masculin (der)', 'der Lehrer, der Computer, der Frühling'],
              ['-e', 'le plus souvent féminin (die)', 'die Straße, die Lampe ; mais der Name, das Auge'],
            ],
          } },
        ],
      },
      {
        id: 'familles',
        title: 'Des familles de sens',
        blocks: [
          { list: [
            'Les jours, les mois et les saisons sont masculins : der Montag, der Mai, der Winter.',
            'Les points cardinaux et la plupart des phénomènes météo aussi : der Norden, der Regen, der Schnee.',
            'Les infinitifs employés comme noms sont neutres : das Essen (le repas), das Lernen (l’apprentissage).',
            'La plupart des pays sont neutres et s’emploient sans article : Deutschland, Frankreich, Kamerun. Quelques-uns sont féminins et gardent l’article : die Schweiz, die Türkei.',
          ] },
          'Dans un mot composé, c’est le dernier mot qui décide du genre : das Haus + die Tür donne die Haustür (la porte d’entrée).',
        ],
      },
      {
        id: 'retenir',
        title: 'Comment les retenir',
        blocks: [
          { list: [
            'Notez toujours le nom avec son article et son pluriel : der Tisch, die Tische.',
            'Associez une couleur à chaque genre dans vos fiches de vocabulaire. C’est ce que fait LinguaKarl : chaque article a sa pastille de couleur.',
            'Dites les mots à voix haute avec leur article : l’oreille finit par retenir « der Tisch » d’un seul bloc.',
            'Révisez par petites séries régulières plutôt qu’en une seule fois.',
          ] },
          { tip: 'Le diminutif -chen rend toujours le nom neutre, même pour une personne : das Mädchen (la jeune fille).' },
        ],
      },
    ],
    exercise: [
      { prompt: 'Quel est l’article de « Zeitung » (le journal) ?', options: ['der', 'die', 'das'], answer: 1, de: true,
        why: 'Les noms en -ung sont féminins : die Zeitung.' },
      { prompt: 'Quel est l’article de « Brötchen » (le petit pain) ?', options: ['der', 'die', 'das'], answer: 2, de: true,
        why: 'Le diminutif -chen rend le nom neutre : das Brötchen.' },
      { prompt: 'Quel est l’article de « Montag » (lundi) ?', options: ['der', 'die', 'das'], answer: 0, de: true,
        why: 'Les jours de la semaine sont masculins : der Montag.' },
      { prompt: '« Haus » est neutre et « Tür » est féminin. Quel est l’article de « Haustür » ?', options: ['der', 'die', 'das'], answer: 1, de: true,
        why: 'Dans un mot composé, le dernier mot décide : die Tür, donc die Haustür.' },
    ],
  },
  {
    slug: 'se-presenter',
    title: 'Se présenter en allemand',
    summary: 'Les phrases pour dire qui vous êtes, d’où vous venez et ce que vous faites, avec la différence entre du et Sie.',
    level: 'A1',
    theme: 'vocabulaire',
    minutes: 5,
    sections: [
      {
        id: 'saluer',
        title: 'Saluer et prendre congé',
        blocks: [
          { examples: [
            { de: 'Guten Morgen!', fr: 'Bonjour ! (le matin)' },
            { de: 'Guten Tag!', fr: 'Bonjour !' },
            { de: 'Guten Abend!', fr: 'Bonsoir !' },
            { de: 'Hallo!', fr: 'Salut !' },
            { de: 'Auf Wiedersehen! / Tschüss!', fr: 'Au revoir ! / Salut !' },
          ] },
        ],
      },
      {
        id: 'du-sie',
        title: 'du ou Sie ?',
        blocks: [
          'L’allemand a deux façons de s’adresser à quelqu’un. du correspond au tutoiement : avec la famille, les amis, les enfants, et souvent entre jeunes ou entre collègues. Sie, toujours avec une majuscule, correspond au vouvoiement : avec un inconnu, un client, un supérieur. Dans le doute, commencez par Sie : c’est l’autre qui proposera de se tutoyer.',
          { examples: [
            { de: 'Wie heißt du?', fr: 'Comment tu t’appelles ?' },
            { de: 'Wie heißen Sie?', fr: 'Comment vous appelez-vous ?' },
            { de: 'Woher kommst du?', fr: 'D’où viens-tu ?' },
            { de: 'Woher kommen Sie?', fr: 'D’où venez-vous ?' },
            { de: 'Wir können uns duzen.', fr: 'On peut se tutoyer.' },
          ] },
        ],
      },
      {
        id: 'phrases',
        title: 'Les phrases essentielles',
        blocks: [
          { examples: [
            { de: 'Ich heiße Amina.', fr: 'Je m’appelle Amina.' },
            { de: 'Ich bin 24 Jahre alt.', fr: 'J’ai 24 ans.' },
            { de: 'Ich komme aus Kamerun.', fr: 'Je viens du Cameroun.' },
            { de: 'Ich wohne in Douala.', fr: 'J’habite à Douala.' },
            { de: 'Ich spreche Französisch und Englisch.', fr: 'Je parle français et anglais.' },
            { de: 'Ich lerne Deutsch.', fr: 'J’apprends l’allemand.' },
            { de: 'Ich bin Studentin. / Ich bin Student.', fr: 'Je suis étudiante. / Je suis étudiant.' },
            { de: 'Ich arbeite als Krankenpfleger.', fr: 'Je travaille comme infirmier.' },
          ] },
          'Pour dire son âge, l’allemand emploie « être » et non « avoir » : ich bin 24 Jahre alt. Pour une profession, on ne met pas d’article : ich bin Lehrerin (je suis professeure).',
        ],
      },
      {
        id: 'pays',
        title: 'Pays et langues',
        blocks: [
          'La plupart des pays s’emploient sans article : aus Frankreich, aus Kamerun, aus Belgien. Quelques-uns ont un article, qui se décline après la préposition : aus der Schweiz, aus der Türkei, aus den USA. Les noms de langues s’écrivent avec une majuscule.',
          { examples: [
            { de: 'Kamerun', fr: 'le Cameroun' },
            { de: 'Deutschland', fr: 'l’Allemagne' },
            { de: 'die Schweiz', fr: 'la Suisse' },
            { de: 'Deutsch, Französisch, Englisch', fr: 'l’allemand, le français, l’anglais' },
          ] },
        ],
      },
      {
        id: 'dialogue',
        title: 'Un petit dialogue',
        blocks: [
          { examples: [
            { de: 'Hallo! Ich heiße Paul. Und du?', fr: 'Salut ! Je m’appelle Paul. Et toi ?' },
            { de: 'Ich bin Amina. Ich komme aus Kamerun.', fr: 'Moi, c’est Amina. Je viens du Cameroun.' },
            { de: 'Was machst du hier?', fr: 'Qu’est-ce que tu fais ici ?' },
            { de: 'Ich mache einen Deutschkurs. Ich möchte in Deutschland studieren.', fr: 'Je suis un cours d’allemand. Je voudrais étudier en Allemagne.' },
            { de: 'Super! Viel Erfolg!', fr: 'Super ! Bonne chance !' },
          ] },
        ],
      },
    ],
    exercise: [
      { prompt: 'Vous rencontrez la directrice de l’école. Comment lui demandez-vous son nom ?', options: ['Wie heißt du?', 'Wie heißen Sie?', 'Wer bist du?'], answer: 1, de: true,
        why: 'Avec une personne que l’on ne connaît pas ou un supérieur, on vouvoie : Sie, avec le verbe en -en.' },
      { prompt: 'Comment dit-on « J’ai 30 ans » ?', options: ['Ich habe 30 Jahre.', 'Ich bin 30 Jahre alt.', 'Ich habe 30 Jahre alt.'], answer: 1, de: true,
        why: 'L’âge se dit avec sein (être) : ich bin 30 Jahre alt.' },
      { prompt: 'Complétez : « Ich komme … Schweiz. »', options: ['aus', 'aus der', 'von'], answer: 1, de: true,
        why: 'La Suisse a un article féminin, au datif après aus : aus der Schweiz.' },
      { prompt: '« Ich bin … Lehrer. » Que faut-il mettre ?', options: ['ein', 'der', 'rien'], answer: 2,
        why: 'Pour dire sa profession, on ne met pas d’article : ich bin Lehrer.' },
    ],
  },
  {
    slug: 'verbe-en-deuxieme-position',
    title: 'Le verbe en deuxième position',
    summary: 'La règle d’or de la phrase allemande : le verbe conjugué occupe la deuxième place, quoi que l’on mette en tête.',
    level: 'A1',
    theme: 'grammaire',
    minutes: 6,
    sections: [
      {
        id: 'regle',
        title: 'La règle',
        blocks: [
          'Dans une phrase déclarative, le verbe conjugué est toujours le deuxième élément. Le premier élément peut être le sujet, mais aussi un complément de temps, de lieu ou un objet. Si ce n’est pas le sujet, le sujet se place juste après le verbe.',
          { examples: [
            { de: 'Ich lerne heute Deutsch.', fr: 'J’apprends l’allemand aujourd’hui.' },
            { de: 'Heute lerne ich Deutsch.', fr: 'Aujourd’hui, j’apprends l’allemand.' },
            { de: 'Deutsch lerne ich heute.', fr: 'L’allemand, je l’apprends aujourd’hui.' },
          ] },
          'Un élément peut compter plusieurs mots : « am Montagmorgen » ou « mit meiner Schwester » forment un seul bloc, et le verbe vient juste après.',
          { examples: [{ de: 'Am Montagmorgen fahre ich nach Berlin.', fr: 'Lundi matin, je vais à Berlin.' }] },
        ],
      },
      {
        id: 'piege',
        title: 'Le piège du francophone',
        blocks: [
          'En français, on dit « Demain, je travaille ». Le réflexe est de dire en allemand « Morgen ich arbeite » : c’est faux, car le verbe se retrouve en troisième position. Il faut dire « Morgen arbeite ich ».',
          { examples: [
            { de: 'Morgen arbeite ich.', fr: 'Demain, je travaille.' },
            { de: 'In Yaoundé wohnt meine Familie.', fr: 'Ma famille habite à Yaoundé.' },
          ] },
        ],
      },
      {
        id: 'deux-verbes',
        title: 'Avec deux verbes : la parenthèse',
        blocks: [
          'Quand la phrase contient deux verbes (un verbe de modalité et un infinitif, un auxiliaire et un participe), seul le verbe conjugué reste en deuxième position. L’autre part à la fin de la phrase : c’est la « parenthèse verbale ».',
          { examples: [
            { de: 'Ich kann heute nicht kommen.', fr: 'Je ne peux pas venir aujourd’hui.' },
            { de: 'Wir haben gestern einen Film gesehen.', fr: 'Nous avons vu un film hier.' },
            { de: 'Morgen will ich früh aufstehen.', fr: 'Demain, je veux me lever tôt.' },
          ] },
        ],
      },
      {
        id: 'questions',
        title: 'Et les questions ?',
        blocks: [
          'Avec un mot interrogatif (wer, was, wo, wann, warum, wie…), le verbe reste en deuxième position. Pour une question fermée, à laquelle on répond par oui ou par non, le verbe passe en première position.',
          { examples: [
            { de: 'Wo wohnst du?', fr: 'Où habites-tu ?' },
            { de: 'Wann beginnt der Kurs?', fr: 'Quand commence le cours ?' },
            { de: 'Wohnst du in Yaoundé?', fr: 'Tu habites à Yaoundé ?' },
            { de: 'Kommst du morgen?', fr: 'Tu viens demain ?' },
          ] },
        ],
      },
      {
        id: 'connecteurs',
        title: 'Les mots qui ne comptent pas',
        blocks: [
          'Les conjonctions und, aber, oder, denn et sondern relient deux phrases sans occuper de place : après elles, on recommence à compter.',
          { examples: [
            { de: 'Ich bin müde, aber ich lerne noch.', fr: 'Je suis fatigué, mais j’étudie encore.' },
            { de: 'Ich bleibe zu Hause, denn es regnet.', fr: 'Je reste à la maison, car il pleut.' },
          ] },
          { tip: 'Repérez l’élément de tête et comptez « un », placez le verbe : « deux ». Tout le reste suit.' },
        ],
      },
    ],
    exercise: [
      { prompt: 'Quelle phrase est correcte ?', options: ['Heute ich gehe ins Kino.', 'Heute gehe ich ins Kino.', 'Heute gehe ins Kino ich.'], answer: 1, de: true,
        why: 'Heute occupe la première place ; le verbe gehe vient en deuxième, puis le sujet ich.' },
      { prompt: 'Où se place « gesehen » dans « Wir haben gestern einen Film … » ?', options: ['Juste après haben', 'Avant gestern', 'À la fin de la phrase'], answer: 2,
        why: 'Le participe passé part en fin de phrase : Wir haben gestern einen Film gesehen.' },
      { prompt: 'Quelle question attend une réponse par oui ou par non ?', options: ['Wo arbeitest du?', 'Arbeitest du heute?', 'Wann arbeitest du?'], answer: 1, de: true,
        why: 'Pour une question fermée, le verbe conjugué ouvre la phrase.' },
      { prompt: 'Complétez : « Ich lerne Deutsch, denn … »', options: ['ich möchte in Berlin studieren.', 'möchte ich in Berlin studieren.', 'ich in Berlin studieren möchte.'], answer: 0, de: true,
        why: 'denn ne compte pas : la phrase qui suit garde l’ordre habituel, sujet puis verbe.' },
    ],
  },
  {
    slug: 'prononciation',
    title: 'Les sons de l’allemand qui piègent les francophones',
    summary: 'h prononcé, ch, ü et ö, ei et ie, accent tonique : les points de prononciation à travailler en premier, avec des exemples à répéter.',
    level: 'A1',
    theme: 'prononciation',
    minutes: 6,
    sections: [
      {
        id: 'h',
        title: 'Le h se prononce',
        blocks: [
          'En français, le h est muet. En allemand, il s’entend comme un souffle au début d’un mot ou d’une syllabe : Haus, Hallo, Hund. Après une voyelle, en revanche, il ne se prononce pas et allonge la voyelle : gehen, Sohn, Uhr.',
          { examples: [
            { de: 'das Haus', fr: 'la maison (h soufflé)' },
            { de: 'der Hunger', fr: 'la faim' },
            { de: 'die Uhr', fr: 'l’horloge, l’heure (h muet, u long)' },
          ] },
        ],
      },
      {
        id: 'ch',
        title: 'Les deux ch',
        blocks: [
          'Après a, o, u et au, ch se prononce au fond de la gorge, comme la jota espagnole : Bach, noch, Buch, auch. Après e, i, ä, ö, ü, après une consonne et dans -chen, c’est un son léger, proche d’un « ch » français soufflé sans arrondir les lèvres : ich, nicht, Milch, Mädchen.',
          { examples: [
            { de: 'das Buch', fr: 'le livre (ch du fond de la gorge)' },
            { de: 'ich', fr: 'je (ch léger)' },
            { de: 'die Milch', fr: 'le lait' },
            { de: 'das Mädchen', fr: 'la jeune fille' },
          ] },
        ],
      },
      {
        id: 'trema',
        title: 'ä, ö et ü : les voyelles avec tréma',
        blocks: [
          'Bonne nouvelle : le français possède déjà ces sons. ü se prononce comme le « u » de « rue », ö comme le « eu » de « peu » ou de « peur », ä comme le « è » de « mère ». Le tréma change le sens du mot : schon (déjà) et schön (beau), zahlen (payer) et zählen (compter).',
          { examples: [
            { de: 'müde', fr: 'fatigué' },
            { de: 'schön', fr: 'beau' },
            { de: 'zählen', fr: 'compter' },
            { de: 'die Tür', fr: 'la porte' },
          ] },
        ],
      },
      {
        id: 'ei-ie',
        title: 'ei et ie : l’inversion classique',
        blocks: [
          'ei se prononce « aï » et ie se prononce comme un « i » long. Une astuce : on entend toujours la deuxième lettre. mein (mon) se dit « maïn », Liebe (l’amour) se dit « libe ». Enfin, eu et äu se prononcent « oï » : neu, Häuser.',
          { examples: [
            { de: 'mein', fr: 'mon' },
            { de: 'die Liebe', fr: 'l’amour' },
            { de: 'vier', fr: 'quatre' },
            { de: 'neu', fr: 'nouveau' },
          ] },
        ],
      },
      {
        id: 'consonnes',
        title: 'Les consonnes qui changent',
        blocks: [
          { list: [
            'w se prononce comme le v français : Wasser, Wein.',
            'v se prononce le plus souvent comme f : Vater, viel, vier.',
            'z se prononce « ts » : Zeit, zehn, Zug.',
            's devant une voyelle est doux, comme dans « rose » : Sonne, Saft. En début de mot, sp et st se disent « chp » et « cht » : Sport, Stadt.',
            'En fin de mot, b, d et g s’assourdissent et sonnent p, t et k : gelb, Kind, Tag.',
            '-ig en fin de mot se prononce comme ich : richtig, billig.',
          ] },
        ],
      },
      {
        id: 'accent',
        title: 'L’accent tonique',
        blocks: [
          'En français, on appuie sur la dernière syllabe. En allemand, la plupart des mots portent l’accent sur la première syllabe du radical : ARbeit, SPRAche, FENster. Les verbes à particule séparable accentuent la particule : AUFstehen, ANrufen. Bien placer l’accent rend votre allemand plus clair que n’importe quel détail de voyelle.',
          { tip: 'Enregistrez-vous en lisant ces exemples, puis comparez avec un enregistrement natif. Les leçons de LinguaKarl proposent des voix natives à vitesse réglable pour ce travail.' },
        ],
      },
    ],
    exercise: [
      { prompt: 'Comment se prononce « mein » ?', options: ['« mine », comme en français', '« maïn »', '« mène »'], answer: 1,
        why: 'ei se prononce « aï » : mein, nein, klein.' },
      { prompt: 'Dans quel mot le ch se prononce-t-il au fond de la gorge ?', options: ['ich', 'Milch', 'Buch'], answer: 2, de: true,
        why: 'Après a, o, u et au, ch se prononce au fond de la gorge : Buch, Bach, auch.' },
      { prompt: '« Wasser » commence par le son…', options: ['« v », comme dans « vase »', '« w », comme dans « watt »', '« f », comme dans « fil »'], answer: 0,
        why: 'Le w allemand se prononce comme le v français.' },
      { prompt: '« schon » veut dire « déjà ». Et « schön » ?', options: ['« beau »', '« déjà » aussi', '« chaussure »'], answer: 0,
        why: 'Le tréma change le mot : schön signifie « beau ».' },
    ],
  },
  {
    slug: 'heure-et-dates',
    title: 'Dire l’heure et la date',
    summary: 'Demander l’heure, comprendre « halb acht », donner une date et prendre rendez-vous : les formules courantes et leurs pièges.',
    level: 'A1',
    theme: 'vocabulaire',
    minutes: 6,
    sections: [
      {
        id: 'demander',
        title: 'Demander l’heure',
        blocks: [
          { examples: [
            { de: 'Wie spät ist es?', fr: 'Quelle heure est-il ?' },
            { de: 'Wie viel Uhr ist es?', fr: 'Quelle heure est-il ?' },
            { de: 'Es ist drei Uhr.', fr: 'Il est trois heures.' },
            { de: 'Um wie viel Uhr?', fr: 'À quelle heure ?' },
            { de: 'Um acht Uhr.', fr: 'À huit heures.' },
          ] },
        ],
      },
      {
        id: 'officielle',
        title: 'L’heure officielle',
        blocks: [
          'Dans les horaires de train, à la radio ou pour un rendez-vous formel, on compte sur 24 heures, en disant les heures puis les minutes : 14:30 se dit « vierzehn Uhr dreißig ».',
          { examples: [
            { de: 'sieben Uhr fünfzehn', fr: '7 h 15' },
            { de: 'achtzehn Uhr fünfundvierzig', fr: '18 h 45' },
            { de: 'einundzwanzig Uhr fünf', fr: '21 h 05' },
          ] },
        ],
      },
      {
        id: 'courante',
        title: 'L’heure de tous les jours',
        blocks: [
          'Dans la vie courante, on compte sur 12 heures avec nach (après), vor (avant), Viertel (quart) et halb (demie). Le grand piège : halb annonce la demi-heure qui précède l’heure nommée. « halb acht » signifie donc 7 h 30, et non 8 h 30.',
          { table: {
            caption: 'Lire l’heure courante',
            head: ['Heure', 'On dit', 'Mot à mot'],
            de: [1],
            rows: [
              ['8 h 05', 'fünf nach acht', 'cinq après huit'],
              ['8 h 15', 'Viertel nach acht', 'quart après huit'],
              ['7 h 30', 'halb acht', 'demie vers huit'],
              ['7 h 45', 'Viertel vor acht', 'quart avant huit'],
              ['7 h 55', 'fünf vor acht', 'cinq avant huit'],
              ['7 h 25', 'fünf vor halb acht', 'cinq avant la demie vers huit'],
            ],
          } },
          'La dernière forme s’entend surtout à l’oral. Si elle vous déroute, l’heure officielle (« sieben Uhr fünfundzwanzig ») est toujours comprise.',
        ],
      },
      {
        id: 'dates',
        title: 'Jours, mois et dates',
        blocks: [
          'Les jours et les mois sont masculins. On emploie am devant un jour ou une date, im devant un mois ou une saison. Pour une date, l’allemand utilise un nombre ordinal, écrit avec un point : der 1. Januar se lit « der erste Januar ».',
          { examples: [
            { de: 'am Montag', fr: 'lundi' },
            { de: 'am Wochenende', fr: 'le week-end' },
            { de: 'im Juli', fr: 'en juillet' },
            { de: 'im Winter', fr: 'en hiver' },
            { de: 'Heute ist der 12. Oktober.', fr: 'Nous sommes le 12 octobre (« der zwölfte Oktober »).' },
            { de: 'Ich habe am 20. Juni Geburtstag.', fr: 'Mon anniversaire est le 20 juin (« am zwanzigsten Juni »).' },
          ] },
        ],
      },
      {
        id: 'rendez-vous',
        title: 'Prendre rendez-vous',
        blocks: [
          { examples: [
            { de: 'Hast du am Freitag Zeit?', fr: 'Tu as le temps vendredi ?' },
            { de: 'Passt dir 15 Uhr?', fr: '15 heures, ça te va ?' },
            { de: 'Leider kann ich nicht. Wie wäre es mit Samstag?', fr: 'Malheureusement, je ne peux pas. Et samedi ?' },
            { de: 'Gut, dann bis Samstag!', fr: 'D’accord, alors à samedi !' },
          ] },
        ],
      },
    ],
    exercise: [
      { prompt: '« halb neun » correspond à…', options: ['8 h 30', '9 h 30', '9 h 00'], answer: 0,
        why: 'halb annonce la demi-heure avant l’heure nommée : halb neun, c’est 8 h 30.' },
      { prompt: 'Comment dit-on « en août » ?', options: ['am August', 'im August', 'um August'], answer: 1, de: true,
        why: 'Avec les mois et les saisons, on emploie im.' },
      { prompt: '« Viertel vor zehn » correspond à…', options: ['10 h 15', '9 h 45', '9 h 15'], answer: 1,
        why: 'Un quart d’heure avant dix heures : 9 h 45.' },
      { prompt: 'Comment lit-on « am 3. Mai » ?', options: ['am drei Mai', 'am dritten Mai', 'am dreizehn Mai'], answer: 1, de: true,
        why: 'Les dates se disent avec un ordinal : am dritten Mai.' },
    ],
  },
  {
    slug: 'accusatif-et-datif',
    title: 'Accusatif et datif : qui fait quoi à qui ?',
    summary: 'Les cas de l’allemand expliqués simplement : reconnaître le complément direct et le complément « à qui ? », et choisir le bon article.',
    level: 'A2',
    theme: 'grammaire',
    minutes: 8,
    sections: [
      {
        id: 'cas',
        title: 'Pourquoi des cas ?',
        blocks: [
          'En français, c’est l’ordre des mots qui dit qui fait quoi. En allemand, ce sont surtout les articles qui changent selon le rôle du nom dans la phrase : ce sont les cas. Au niveau A2, trois cas suffisent pour la plupart des phrases : le nominatif (le sujet), l’accusatif (le complément d’objet direct) et le datif (le complément « à qui ? »).',
          { examples: [
            { de: 'Der Lehrer gibt dem Schüler einen Brief.', fr: 'Le professeur donne une lettre à l’élève.' },
            { de: 'Einen Brief gibt der Lehrer dem Schüler.', fr: 'Même sens : les articles suffisent à comprendre qui fait quoi.' },
          ] },
        ],
      },
      {
        id: 'articles',
        title: 'Les articles à connaître',
        blocks: [
          { table: {
            caption: 'Articles définis et indéfinis',
            head: ['', 'Masculin', 'Féminin', 'Neutre', 'Pluriel'],
            de: [1, 2, 3, 4],
            rows: [
              ['Nominatif', 'der / ein', 'die / eine', 'das / ein', 'die / –'],
              ['Accusatif', 'den / einen', 'die / eine', 'das / ein', 'die / –'],
              ['Datif', 'dem / einem', 'der / einer', 'dem / einem', 'den / – (+ n)'],
            ],
          } },
          'Bonne nouvelle : à l’accusatif, seul le masculin change (der devient den). Au datif, tout change, et le nom prend un -n au pluriel : mit den Kindern.',
        ],
      },
      {
        id: 'accusatif',
        title: 'L’accusatif : le complément direct',
        blocks: [
          'On l’emploie pour le complément d’objet direct (wen ? was ? : qui ? quoi ?) et après les prépositions für, durch, gegen, ohne et um.',
          { examples: [
            { de: 'Ich habe einen Bruder.', fr: 'J’ai un frère.' },
            { de: 'Ich suche den Bahnhof.', fr: 'Je cherche la gare.' },
            { de: 'Das Geschenk ist für meinen Vater.', fr: 'Le cadeau est pour mon père.' },
            { de: 'Wir gehen durch den Park.', fr: 'Nous traversons le parc.' },
          ] },
        ],
      },
      {
        id: 'datif',
        title: 'Le datif : à qui ?',
        blocks: [
          'On l’emploie pour la personne à qui l’on donne, montre ou dit quelque chose (wem ? : à qui ?), après des verbes comme helfen, danken, gefallen et gehören, et après les prépositions aus, bei, mit, nach, seit, von et zu.',
          { examples: [
            { de: 'Ich schenke meiner Mutter Blumen.', fr: 'J’offre des fleurs à ma mère.' },
            { de: 'Kannst du mir helfen?', fr: 'Tu peux m’aider ?' },
            { de: 'Das Buch gehört dem Lehrer.', fr: 'Le livre appartient au professeur.' },
            { de: 'Ich fahre mit dem Bus zur Arbeit.', fr: 'Je vais au travail en bus.' },
          ] },
          { tip: 'helfen se construit avec le datif, alors qu’« aider » prend un complément direct en français : ich helfe dir (je t’aide). C’est l’une des erreurs les plus fréquentes.' },
        ],
      },
      {
        id: 'pronoms',
        title: 'Les pronoms personnels',
        blocks: [
          { table: {
            caption: 'Pronoms personnels',
            head: ['Nominatif', 'Accusatif', 'Datif'],
            de: [0, 1, 2],
            rows: [
              ['ich', 'mich', 'mir'],
              ['du', 'dich', 'dir'],
              ['er / sie / es', 'ihn / sie / es', 'ihm / ihr / ihm'],
              ['wir', 'uns', 'uns'],
              ['ihr', 'euch', 'euch'],
              ['sie / Sie', 'sie / Sie', 'ihnen / Ihnen'],
            ],
          } },
        ],
      },
    ],
    exercise: [
      { prompt: 'Complétez : « Ich sehe … Mann. » (der Mann)', options: ['der', 'den', 'dem'], answer: 1, de: true,
        why: 'Le complément direct masculin passe à l’accusatif : den Mann.' },
      { prompt: 'Complétez : « Ich fahre mit … Zug. » (der Zug)', options: ['den', 'der', 'dem'], answer: 2, de: true,
        why: 'mit est toujours suivi du datif : mit dem Zug.' },
      { prompt: 'Comment dit-on « Je t’aide » ?', options: ['Ich helfe dich.', 'Ich helfe dir.', 'Ich helfe du.'], answer: 1, de: true,
        why: 'helfen se construit avec le datif : ich helfe dir.' },
      { prompt: 'Complétez : « Das Geschenk ist für … Schwester. » (die Schwester)', options: ['meine', 'meiner', 'meinem'], answer: 0, de: true,
        why: 'für est suivi de l’accusatif ; au féminin, l’accusatif ne change pas : für meine Schwester.' },
    ],
  },
  {
    slug: 'parfait-haben-sein',
    title: 'Le parfait : haben ou sein ?',
    summary: 'Le temps du passé le plus employé à l’oral : former le participe passé et choisir le bon auxiliaire.',
    level: 'A2',
    theme: 'grammaire',
    minutes: 7,
    sections: [
      {
        id: 'usage',
        title: 'Le temps du récit à l’oral',
        blocks: [
          'Pour raconter ce qui s’est passé, l’allemand parlé emploie surtout le parfait (Perfekt), l’équivalent du passé composé. Il se forme avec l’auxiliaire haben ou sein, conjugué en deuxième position, et le participe passé, placé à la fin de la phrase.',
          { examples: [
            { de: 'Ich habe Deutsch gelernt.', fr: 'J’ai appris l’allemand.' },
            { de: 'Wir sind nach Hamburg gefahren.', fr: 'Nous sommes allés à Hambourg.' },
          ] },
        ],
      },
      {
        id: 'participe',
        title: 'Former le participe passé',
        blocks: [
          { list: [
            'Verbes réguliers : ge- + radical + -t. machen → gemacht, kaufen → gekauft, arbeiten → gearbeitet.',
            'Verbes irréguliers : ge- + radical, souvent modifié, + -en. sehen → gesehen, finden → gefunden, trinken → getrunken.',
            'Verbes à particule séparable : ge- se glisse après la particule. einkaufen → eingekauft, aufstehen → aufgestanden.',
            'Verbes en -ieren et verbes à préfixe inséparable (be-, ver-, er-, ent-, zer-…) : pas de ge-. studieren → studiert, besuchen → besucht, verstehen → verstanden.',
          ] },
        ],
      },
      {
        id: 'auxiliaire',
        title: 'haben ou sein ?',
        blocks: [
          'La grande majorité des verbes prennent haben. Prennent sein : les verbes de déplacement d’un lieu à un autre (gehen, fahren, fliegen, kommen…), les verbes de changement d’état (aufstehen, einschlafen, werden, sterben…), ainsi que sein, bleiben et passieren.',
          { examples: [
            { de: 'Ich habe gut geschlafen.', fr: 'J’ai bien dormi.' },
            { de: 'Ich bin um sieben Uhr aufgestanden.', fr: 'Je me suis levé à sept heures.' },
            { de: 'Sie ist zu Hause geblieben.', fr: 'Elle est restée à la maison.' },
            { de: 'Was ist passiert?', fr: 'Que s’est-il passé ?' },
          ] },
          'Les verbes de déplacement prennent sein même là où le français emploie « avoir » : ich bin gelaufen (j’ai couru), wir sind geschwommen (nous avons nagé).',
        ],
      },
      {
        id: 'preterit',
        title: 'Et le prétérit ?',
        blocks: [
          'À l’écrit (récits, articles), on trouve surtout le prétérit (Präteritum). À l’oral, il reste courant pour quelques verbes très fréquents : sein (ich war), haben (ich hatte) et les verbes de modalité (ich konnte, ich musste, ich wollte).',
          { examples: [
            { de: 'Ich war gestern krank.', fr: 'J’étais malade hier.' },
            { de: 'Wir hatten keine Zeit.', fr: 'Nous n’avions pas le temps.' },
            { de: 'Ich musste lange warten.', fr: 'J’ai dû attendre longtemps.' },
          ] },
          { tip: 'Apprenez chaque verbe irrégulier avec son participe et son auxiliaire : fahren – ist gefahren, essen – hat gegessen.' },
        ],
      },
    ],
    exercise: [
      { prompt: 'Complétez : « Gestern … ich ins Kino gegangen. »', options: ['habe', 'bin', 'hat'], answer: 1, de: true,
        why: 'gehen exprime un déplacement : il se conjugue avec sein. Ich bin gegangen.' },
      { prompt: 'Quel est le participe passé de « einkaufen » ?', options: ['geeinkauft', 'eingekauft', 'eingekaufen'], answer: 1, de: true,
        why: 'Pour un verbe séparable, ge- se place après la particule : eingekauft.' },
      { prompt: 'Quel est le participe passé de « besuchen » ?', options: ['gebesucht', 'besucht', 'besuchen'], answer: 1, de: true,
        why: 'Les verbes à préfixe inséparable (be-) n’ont pas de ge- : besucht.' },
      { prompt: 'Comment dit-on « J’ai bien dormi » ?', options: ['Ich bin gut geschlafen.', 'Ich habe gut geschlafen.', 'Ich habe gut geschlaft.'], answer: 1, de: true,
        why: 'schlafen n’exprime ni déplacement ni changement d’état : haben, avec le participe irrégulier geschlafen.' },
    ],
  },
  {
    slug: 'verbes-separables',
    title: 'Les verbes à particule séparable',
    summary: 'aufstehen, einkaufen, anrufen : pourquoi la particule part à la fin de la phrase, et comment reconnaître les préfixes qui restent attachés.',
    level: 'A2',
    theme: 'grammaire',
    minutes: 6,
    sections: [
      {
        id: 'principe',
        title: 'Le principe',
        blocks: [
          'Beaucoup de verbes allemands se composent d’une particule et d’un verbe de base : auf + stehen donne aufstehen (se lever), ein + kaufen donne einkaufen (faire les courses). Au présent et au prétérit, dans une phrase principale, la particule se détache et va tout à la fin.',
          { examples: [
            { de: 'Ich stehe um sechs Uhr auf.', fr: 'Je me lève à six heures.' },
            { de: 'Wir kaufen am Samstag ein.', fr: 'Nous faisons les courses samedi.' },
            { de: 'Rufst du mich morgen an?', fr: 'Tu m’appelles demain ?' },
            { de: 'Der Zug kommt um 10 Uhr an.', fr: 'Le train arrive à 10 heures.' },
          ] },
        ],
      },
      {
        id: 'particules',
        title: 'Les particules séparables courantes',
        blocks: [
          { table: {
            caption: 'Particules séparables',
            head: ['Particule', 'Exemple', 'Sens'],
            de: [0, 1],
            rows: [
              ['ab-', 'abfahren', 'partir (véhicule)'],
              ['an-', 'anrufen', 'téléphoner'],
              ['auf-', 'aufmachen', 'ouvrir'],
              ['aus-', 'aussteigen', 'descendre (d’un véhicule)'],
              ['ein-', 'einsteigen', 'monter (dans un véhicule)'],
              ['mit-', 'mitkommen', 'venir avec'],
              ['zu-', 'zumachen', 'fermer'],
              ['zurück-', 'zurückkommen', 'revenir'],
              ['fern-', 'fernsehen', 'regarder la télévision'],
            ],
          } },
        ],
      },
      {
        id: 'attachee',
        title: 'Quand la particule reste attachée',
        blocks: [
          'La particule reste collée au verbe quand celui-ci est à l’infinitif ou en fin de phrase : après un verbe de modalité, dans une subordonnée. Au participe passé, ge- se glisse entre la particule et le verbe ; avec zu, la particule l’encadre aussi.',
          { examples: [
            { de: 'Ich muss morgen früh aufstehen.', fr: 'Je dois me lever tôt demain.' },
            { de: 'Ich weiß nicht, wann der Zug ankommt.', fr: 'Je ne sais pas quand le train arrive.' },
            { de: 'Ich habe dich gestern angerufen.', fr: 'Je t’ai appelé hier.' },
            { de: 'Vergiss nicht, die Tür zuzumachen!', fr: 'N’oublie pas de fermer la porte !' },
          ] },
        ],
      },
      {
        id: 'inseparables',
        title: 'Les préfixes qui ne se séparent jamais',
        blocks: [
          'Les préfixes be-, ge-, er-, ver-, zer-, ent-, emp- et miss- ne se détachent jamais et ne sont pas accentués : ich verstehe, ich besuche dich, ich bekomme einen Brief.',
          { tip: 'Écoutez l’accent : une particule séparable est accentuée (AUF-stehen, AN-rufen), un préfixe inséparable ne l’est pas (ver-STE-hen, be-KOM-men).' },
        ],
      },
    ],
    exercise: [
      { prompt: 'Quelle phrase est correcte ? (aufstehen, au présent)', options: ['Ich aufstehe um 7 Uhr.', 'Ich stehe um 7 Uhr auf.', 'Ich stehe auf um 7 Uhr.'], answer: 1, de: true,
        why: 'La particule auf part à la fin de la phrase : Ich stehe um 7 Uhr auf.' },
      { prompt: 'Complétez : « Ich möchte dich morgen … » (anrufen)', options: ['rufen an', 'anrufen', 'angerufen'], answer: 1, de: true,
        why: 'Après un verbe de modalité, l’infinitif reste entier, en fin de phrase.' },
      { prompt: 'Quel verbe ne se sépare jamais ?', options: ['einkaufen', 'verstehen', 'zumachen'], answer: 1, de: true,
        why: 'ver- est un préfixe inséparable : ich verstehe.' },
      { prompt: 'Quel est le participe passé de « aussteigen » ?', options: ['ausgestiegen', 'geaussteigt', 'ausgesteigt'], answer: 0, de: true,
        why: 'ge- se place après la particule, et steigen est irrégulier : ausgestiegen.' },
    ],
  },
  {
    slug: 'au-cafe-et-au-restaurant',
    title: 'Au café et au restaurant',
    summary: 'Commander, demander l’addition, payer et laisser un pourboire : les phrases utiles et les habitudes à connaître dans les pays germanophones.',
    level: 'A2',
    theme: 'vocabulaire',
    minutes: 5,
    sections: [
      {
        id: 'arriver',
        title: 'En arrivant',
        blocks: [
          { examples: [
            { de: 'Haben Sie einen Tisch für zwei Personen?', fr: 'Vous avez une table pour deux personnes ?' },
            { de: 'Ist hier noch frei?', fr: 'Cette place est libre ?' },
            { de: 'Die Speisekarte, bitte.', fr: 'La carte, s’il vous plaît.' },
          ] },
        ],
      },
      {
        id: 'commander',
        title: 'Commander',
        blocks: [
          'Pour commander poliment, on dit ich möchte (je voudrais) ou ich hätte gern (j’aimerais avoir). ich will (je veux) paraît brusque.',
          { examples: [
            { de: 'Ich möchte einen Kaffee, bitte.', fr: 'Je voudrais un café, s’il vous plaît.' },
            { de: 'Ich hätte gern die Tomatensuppe.', fr: 'J’aimerais la soupe de tomates.' },
            { de: 'Für mich ein Mineralwasser, bitte.', fr: 'Pour moi, une eau minérale, s’il vous plaît.' },
            { de: 'Was können Sie empfehlen?', fr: 'Que nous conseillez-vous ?' },
            { de: 'Ist das scharf?', fr: 'C’est épicé ?' },
            { de: 'Ich esse kein Fleisch.', fr: 'Je ne mange pas de viande.' },
          ] },
        ],
      },
      {
        id: 'serveur',
        title: 'Ce que dit le serveur',
        blocks: [
          { examples: [
            { de: 'Was darf es sein?', fr: 'Qu’est-ce que je vous sers ?' },
            { de: 'Was möchten Sie trinken?', fr: 'Que voulez-vous boire ?' },
            { de: 'Sonst noch etwas?', fr: 'Autre chose ?' },
            { de: 'Hat es Ihnen geschmeckt?', fr: 'Cela vous a plu ?' },
          ] },
        ],
      },
      {
        id: 'payer',
        title: 'Payer',
        blocks: [
          'En Allemagne, on paie souvent à table, et chacun peut régler sa part : getrennt (séparément) ou zusammen (ensemble). Le pourboire (das Trinkgeld) tourne autour de 5 à 10 % : on arrondit en annonçant le total au serveur. Dans beaucoup de cafés, les espèces restent très utilisées : demandez si la carte est acceptée.',
          { examples: [
            { de: 'Die Rechnung, bitte. / Zahlen, bitte!', fr: 'L’addition, s’il vous plaît.' },
            { de: 'Zusammen oder getrennt?', fr: 'Ensemble ou séparément ?' },
            { de: 'Getrennt, bitte.', fr: 'Séparément, s’il vous plaît.' },
            { de: 'Das macht 18,50 Euro.', fr: 'Cela fait 18,50 euros.' },
            { de: 'Machen Sie 20.', fr: 'Mettez 20 (le reste est le pourboire).' },
            { de: 'Kann ich mit Karte zahlen?', fr: 'Je peux payer par carte ?' },
          ] },
          { tip: '« Stimmt so ! » (c’est bon comme ça) : on le dit en tendant un billet, quand on laisse la monnaie en pourboire.' },
        ],
      },
      {
        id: 'menu',
        title: 'Les mots du menu',
        blocks: [
          { examples: [
            { de: 'die Vorspeise', fr: 'l’entrée' },
            { de: 'das Hauptgericht', fr: 'le plat principal' },
            { de: 'die Nachspeise', fr: 'le dessert' },
            { de: 'die Beilage', fr: 'l’accompagnement' },
            { de: 'das Getränk', fr: 'la boisson' },
            { de: 'vegetarisch', fr: 'végétarien' },
          ] },
        ],
      },
    ],
    exercise: [
      { prompt: 'Quelle formule est la plus polie pour commander ?', options: ['Ich will einen Tee.', 'Ich hätte gern einen Tee.', 'Gib mir einen Tee.'], answer: 1, de: true,
        why: 'ich hätte gern (ou ich möchte) est la formule polie ; ich will paraît brusque.' },
      { prompt: 'Le serveur demande « Zusammen oder getrennt? ». Il veut savoir…', options: ['si vous voulez une table commune', 'si vous payez ensemble ou chacun sa part', 'si vous prenez un dessert'], answer: 1,
        why: 'Il s’agit de l’addition : une seule pour tous, ou chacun paie sa part.' },
      { prompt: 'Comment demander l’addition ?', options: ['Die Rechnung, bitte.', 'Die Speisekarte, bitte.', 'Das Trinkgeld, bitte.'], answer: 0, de: true,
        why: 'die Rechnung est l’addition ; die Speisekarte est la carte.' },
      { prompt: 'L’addition fait 27 euros. Vous tendez 30 euros en disant « Stimmt so! ». Cela signifie…', options: ['« Rendez-moi la monnaie. »', '« Gardez la monnaie. »', '« Il y a une erreur. »'], answer: 1,
        why: 'Stimmt so : c’est bon comme ça, le serveur garde la différence en pourboire.' },
    ],
  },
  {
    slug: 'subordonnees-weil-dass-wenn-ob',
    title: 'Les subordonnées : weil, dass, wenn, ob',
    summary: 'Dans une subordonnée, le verbe conjugué part à la fin : la règle, les conjonctions les plus utiles et l’ordre des mots quand la subordonnée ouvre la phrase.',
    level: 'B1',
    theme: 'grammaire',
    minutes: 8,
    sections: [
      {
        id: 'regle',
        title: 'Le verbe à la fin',
        blocks: [
          'Une subordonnée commence par une conjonction (weil, dass, wenn, ob, als, obwohl…) et se termine par le verbe conjugué. Une virgule la sépare toujours de la principale.',
          { examples: [
            { de: 'Ich lerne Deutsch, weil ich in Deutschland arbeiten möchte.', fr: 'J’apprends l’allemand parce que je voudrais travailler en Allemagne.' },
            { de: 'Ich glaube, dass der Kurs um neun Uhr beginnt.', fr: 'Je crois que le cours commence à neuf heures.' },
            { de: 'Er hat gesagt, dass er später kommt.', fr: 'Il a dit qu’il viendrait plus tard.' },
          ] },
          'Avec un verbe séparable, la particule se recolle au verbe en fin de phrase : …, weil der Zug später ankommt. Avec deux verbes, c’est le verbe conjugué qui ferme la phrase : …, weil ich heute arbeiten muss ; …, dass sie schon gegangen ist.',
        ],
      },
      {
        id: 'conjonctions',
        title: 'Les conjonctions à connaître',
        blocks: [
          { table: {
            caption: 'Conjonctions de subordination',
            head: ['Conjonction', 'Sens', 'Exemple'],
            de: [0, 2],
            rows: [
              ['weil', 'parce que', 'Ich bleibe zu Hause, weil ich krank bin.'],
              ['dass', 'que', 'Ich hoffe, dass du kommst.'],
              ['wenn', 'si, quand (habitude ou futur)', 'Wenn es regnet, nehme ich den Bus.'],
              ['ob', 'si (question indirecte)', 'Ich weiß nicht, ob er Zeit hat.'],
              ['als', 'quand (une fois, dans le passé)', 'Als ich klein war, wohnte ich in Bafoussam.'],
              ['obwohl', 'bien que', 'Er geht spazieren, obwohl es kalt ist.'],
              ['damit', 'pour que', 'Ich spreche langsam, damit du mich verstehst.'],
            ],
          } },
        ],
      },
      {
        id: 'en-tete',
        title: 'Subordonnée en tête : verbe contre verbe',
        blocks: [
          'Quand la subordonnée ouvre la phrase, elle compte comme premier élément. Le verbe de la principale vient donc juste après la virgule, et les deux verbes se retrouvent côte à côte.',
          { examples: [
            { de: 'Weil ich krank bin, bleibe ich zu Hause.', fr: 'Comme je suis malade, je reste à la maison.' },
            { de: 'Wenn du Zeit hast, ruf mich an.', fr: 'Si tu as le temps, appelle-moi.' },
            { de: 'Als ich in Berlin ankam, regnete es.', fr: 'Quand je suis arrivé à Berlin, il pleuvait.' },
          ] },
        ],
      },
      {
        id: 'pieges',
        title: 'Trois pièges classiques',
        blocks: [
          { list: [
            'weil et denn veulent tous deux dire « parce que », mais denn ne change pas l’ordre des mots : …, denn ich bin krank. Avec weil : …, weil ich krank bin.',
            'wenn ou als ? als pour un événement unique dans le passé, wenn pour le présent, le futur ou une habitude : Immer wenn ich in Hamburg war, habe ich Fisch gegessen.',
            'Le « si » français se traduit par ob dans une question indirecte (Ich frage, ob…) et par wenn dans une condition (Wenn…, dann…).',
          ] },
          { tip: 'À l’oral, beaucoup de germanophones gardent l’ordre de la principale après weil. À l’écrit et aux examens, placez le verbe à la fin.' },
        ],
      },
    ],
    exercise: [
      { prompt: 'Complétez : « Ich bleibe zu Hause, weil ich … »', options: ['bin krank.', 'krank bin.', 'krank.'], answer: 1, de: true,
        why: 'Après weil, le verbe conjugué va à la fin : weil ich krank bin.' },
      { prompt: '« Je ne sais pas s’il vient. »', options: ['Ich weiß nicht, wenn er kommt.', 'Ich weiß nicht, ob er kommt.', 'Ich weiß nicht, dass er kommt.'], answer: 1, de: true,
        why: 'Une question indirecte (« si… ou non ») s’introduit par ob.' },
      { prompt: 'Complétez : « Wenn ich Zeit habe, … »', options: ['ich lese ein Buch.', 'lese ich ein Buch.', 'ich ein Buch lese.'], answer: 1, de: true,
        why: 'La subordonnée occupe la première place : le verbe de la principale suit immédiatement.' },
      { prompt: '« Quand j’étais enfant, j’habitais à Garoua. »', options: ['Wenn ich ein Kind war, …', 'Als ich ein Kind war, …', 'Ob ich ein Kind war, …'], answer: 1, de: true,
        why: 'Pour une période unique du passé, on emploie als.' },
    ],
  },
  {
    slug: 'prepositions-mixtes',
    title: 'Les prépositions mixtes : wo ? ou wohin ?',
    summary: 'in, an, auf, unter… : accusatif pour un mouvement vers un lieu, datif pour une position. La règle, les verbes qui vont avec et les contractions.',
    level: 'B1',
    theme: 'grammaire',
    minutes: 7,
    sections: [
      {
        id: 'question',
        title: 'Une question à se poser',
        blocks: [
          'Neuf prépositions de lieu se construisent tantôt avec l’accusatif, tantôt avec le datif : an, auf, hinter, in, neben, über, unter, vor et zwischen. Tout dépend de la question. wohin ? (vers où ?) exprime un déplacement vers un lieu et appelle l’accusatif ; wo ? (où ?) exprime une position et appelle le datif.',
          { examples: [
            { de: 'Ich gehe in den Park.', fr: 'Je vais au parc (wohin ? accusatif).' },
            { de: 'Ich bin im Park.', fr: 'Je suis au parc (wo ? datif).' },
            { de: 'Er legt das Buch auf den Tisch.', fr: 'Il pose le livre sur la table.' },
            { de: 'Das Buch liegt auf dem Tisch.', fr: 'Le livre est posé sur la table.' },
          ] },
        ],
      },
      {
        id: 'paires',
        title: 'Des paires de verbes',
        blocks: [
          'Plusieurs verbes vont par paires : l’un exprime le mouvement (accusatif), l’autre la position (datif).',
          { table: {
            caption: 'Verbes de mouvement et de position',
            head: ['Mouvement (wohin ? + accusatif)', 'Position (wo ? + datif)'],
            de: [],
            rows: [
              ['legen : poser à plat', 'liegen : être posé à plat'],
              ['stellen : poser debout', 'stehen : être debout'],
              ['setzen : asseoir', 'sitzen : être assis'],
              ['hängen, hängte : accrocher', 'hängen, hing : être accroché'],
            ],
          } },
          { examples: [
            { de: 'Ich stelle die Flasche in den Kühlschrank.', fr: 'Je mets la bouteille au réfrigérateur.' },
            { de: 'Die Flasche steht im Kühlschrank.', fr: 'La bouteille est au réfrigérateur.' },
            { de: 'Sie hängt das Bild an die Wand.', fr: 'Elle accroche le tableau au mur.' },
            { de: 'Das Bild hängt an der Wand.', fr: 'Le tableau est accroché au mur.' },
          ] },
        ],
      },
      {
        id: 'contractions',
        title: 'Les contractions',
        blocks: [
          'Avec l’article défini, certaines prépositions se contractent : in + dem = im, in + das = ins, an + dem = am, an + das = ans. On dit « ins Kino gehen » (aller au cinéma) mais « im Kino sein » (être au cinéma).',
        ],
      },
      {
        id: 'attention',
        title: 'Attention',
        blocks: [
          { list: [
            'Un déplacement à l’intérieur d’un même lieu reste au datif : Wir laufen im Park (nous courons dans le parc).',
            'Pour aller dans une ville ou un pays sans article, on emploie nach : nach Deutschland, nach Douala. Mais in die Schweiz, in die USA.',
            'Pour aller chez quelqu’un, on emploie zu (+ datif) : zum Arzt, zu meiner Freundin. Pour être chez quelqu’un, bei : beim Arzt.',
          ] },
          { tip: 'Visualisez une flèche : une flèche vers le lieu, c’est l’accusatif ; un point immobile, c’est le datif.' },
        ],
      },
    ],
    exercise: [
      { prompt: 'Complétez : « Ich lege das Handy auf … Tisch. »', options: ['den', 'dem', 'der'], answer: 0, de: true,
        why: 'legen exprime un mouvement vers un lieu (wohin ?) : accusatif, den Tisch.' },
      { prompt: 'Complétez : « Das Handy liegt auf … Tisch. »', options: ['den', 'dem', 'die'], answer: 1, de: true,
        why: 'liegen exprime une position (wo ?) : datif, dem Tisch.' },
      { prompt: '« Nous allons au cinéma. »', options: ['Wir gehen im Kino.', 'Wir gehen ins Kino.', 'Wir gehen am Kino.'], answer: 1, de: true,
        why: 'Il y a un déplacement vers le cinéma : in + das = ins.' },
      { prompt: '« Je vais chez le médecin. »', options: ['Ich gehe beim Arzt.', 'Ich gehe zum Arzt.', 'Ich gehe in den Arzt.'], answer: 1, de: true,
        why: 'Pour aller chez une personne, on emploie zu + datif : zum Arzt.' },
    ],
  },
  {
    slug: 'konjunktiv-2',
    title: 'Le Konjunktiv II : politesse, souhaits et hypothèses',
    summary: 'würde, hätte, wäre, könnte : le conditionnel allemand pour demander poliment, exprimer un souhait ou imaginer une autre situation.',
    level: 'B2',
    theme: 'grammaire',
    minutes: 8,
    sections: [
      {
        id: 'formes',
        title: 'Deux façons de le former',
        blocks: [
          'Pour la plupart des verbes, le Konjunktiv II se forme avec würde + infinitif, comme le conditionnel français : ich würde gern reisen (je voyagerais volontiers). Pour quelques verbes très fréquents, on emploie plutôt une forme propre, tirée du prétérit, souvent avec un tréma.',
          { table: {
            caption: 'Formes propres du Konjunktiv II',
            head: ['Infinitif', 'Prétérit', 'Konjunktiv II'],
            de: [0, 1, 2],
            rows: [
              ['sein', 'war', 'wäre'],
              ['haben', 'hatte', 'hätte'],
              ['werden', 'wurde', 'würde'],
              ['können', 'konnte', 'könnte'],
              ['müssen', 'musste', 'müsste'],
              ['dürfen', 'durfte', 'dürfte'],
              ['wissen', 'wusste', 'wüsste'],
              ['sollen', 'sollte', 'sollte'],
            ],
          } },
        ],
      },
      {
        id: 'politesse',
        title: 'Pour être poli',
        blocks: [
          'En situation formelle, le Konjunktiv II adoucit une demande, exactement comme « pourriez-vous » ou « je voudrais » en français.',
          { examples: [
            { de: 'Könnten Sie mir bitte helfen?', fr: 'Pourriez-vous m’aider, s’il vous plaît ?' },
            { de: 'Ich hätte gern einen Termin.', fr: 'J’aimerais avoir un rendez-vous.' },
            { de: 'Würden Sie bitte das Fenster schließen?', fr: 'Voudriez-vous fermer la fenêtre, s’il vous plaît ?' },
            { de: 'Dürfte ich kurz stören?', fr: 'Puis-je vous déranger un instant ?' },
            { de: 'Wäre es möglich, den Termin zu verschieben?', fr: 'Serait-il possible de reporter le rendez-vous ?' },
          ] },
        ],
      },
      {
        id: 'souhaits',
        title: 'Exprimer un souhait',
        blocks: [
          { examples: [
            { de: 'Ich würde gern in München wohnen.', fr: 'J’aimerais bien habiter à Munich.' },
            { de: 'Wenn ich nur mehr Zeit hätte!', fr: 'Si seulement j’avais plus de temps !' },
            { de: 'Ich wäre jetzt lieber am Strand.', fr: 'Je préférerais être à la plage en ce moment.' },
          ] },
        ],
      },
      {
        id: 'hypotheses',
        title: 'Faire une hypothèse',
        blocks: [
          'Une hypothèse irréelle associe une subordonnée en wenn et une principale, toutes deux au Konjunktiv II. Contrairement au français, qui dit « si j’avais… », l’allemand met le Konjunktiv des deux côtés.',
          { examples: [
            { de: 'Wenn ich mehr Geld hätte, würde ich eine Weltreise machen.', fr: 'Si j’avais plus d’argent, je ferais le tour du monde.' },
            { de: 'Wenn es nicht so kalt wäre, könnten wir draußen essen.', fr: 'S’il ne faisait pas si froid, nous pourrions manger dehors.' },
            { de: 'An deiner Stelle würde ich das Angebot annehmen.', fr: 'À ta place, j’accepterais l’offre.' },
          ] },
        ],
      },
      {
        id: 'passe',
        title: 'Et au passé ?',
        blocks: [
          'Pour une hypothèse sur le passé, on emploie hätte ou wäre + participe passé : « Wenn ich das gewusst hätte, wäre ich früher gekommen » (si j’avais su, je serais venu plus tôt). C’est l’équivalent du plus-que-parfait et du conditionnel passé français.',
          { tip: 'Évitez « würde haben » et « würde sein » : dites hätte et wäre. Avec les verbes de modalité aussi, préférez könnte, müsste, dürfte.' },
        ],
      },
    ],
    exercise: [
      { prompt: 'Quelle demande est la plus polie ?', options: ['Helfen Sie mir!', 'Können Sie mir helfen?', 'Könnten Sie mir bitte helfen?'], answer: 2, de: true,
        why: 'Le Konjunktiv II (könnten) et bitte rendent la demande plus polie.' },
      { prompt: '« Si j’avais le temps, je viendrais. »', options: ['Wenn ich Zeit habe, komme ich.', 'Wenn ich Zeit hätte, würde ich kommen.', 'Wenn ich Zeit hatte, kam ich.'], answer: 1, de: true,
        why: 'Hypothèse irréelle : Konjunktiv II des deux côtés, hätte puis würde kommen.' },
      { prompt: 'Complétez : « Ich … gern ein Glas Wasser. »', options: ['hätte', 'habe gehabt', 'hatte'], answer: 0, de: true,
        why: 'Pour une demande polie, on dit ich hätte gern…' },
      { prompt: '« Si j’avais su, je serais venu. »', options: ['Wenn ich das gewusst hätte, wäre ich gekommen.', 'Wenn ich das wüsste, würde ich kommen.', 'Wenn ich das wusste, kam ich.'], answer: 0, de: true,
        why: 'Hypothèse sur le passé : hätte ou wäre + participe passé.' },
    ],
  },
  {
    slug: 'niveaux-a1-a-b2',
    title: 'Du A1 au B2 : ce que l’on sait faire à chaque niveau',
    summary: 'Les niveaux du cadre européen expliqués simplement, avec des repères concrets pour savoir où vous en êtes et vous fixer un objectif.',
    level: 'tous',
    theme: 'conseils',
    minutes: 6,
    sections: [
      {
        id: 'cadre',
        title: 'Un repère commun en Europe',
        blocks: [
          'Le Cadre européen commun de référence pour les langues (CECRL) décrit six niveaux, de A1 (découverte) à C2 (maîtrise). Il ne dit pas quels mots apprendre, mais ce que l’on est capable de faire avec la langue. Les quatre premiers niveaux couvrent l’essentiel des besoins pour voyager, se former ou travailler en Allemagne.',
        ],
      },
      {
        id: 'a1',
        title: 'A1 : se débrouiller au quotidien',
        blocks: [
          'Vous vous présentez, comprenez des phrases simples prononcées lentement, remplissez un formulaire, achetez un billet, demandez votre chemin. Côté grammaire : le présent, le verbe en deuxième position, les articles au nominatif et à l’accusatif.',
        ],
      },
      {
        id: 'a2',
        title: 'A2 : échanger sur des sujets familiers',
        blocks: [
          'Vous racontez votre journée et vos dernières vacances, parlez de votre travail, comprenez l’essentiel d’une annonce ou d’un message court. Côté grammaire : le parfait, le datif, les verbes séparables, les prépositions courantes.',
        ],
      },
      {
        id: 'b1',
        title: 'B1 : se débrouiller seul',
        blocks: [
          'Vous suivez une conversation sur un sujet connu, donnez votre avis et le justifiez, écrivez un courriel cohérent, comprenez l’essentiel d’une émission de radio claire. Côté grammaire : les subordonnées, le prétérit, le passif simple, le Konjunktiv II de politesse. C’est un niveau souvent demandé pour une formation professionnelle en Allemagne.',
        ],
      },
      {
        id: 'b2',
        title: 'B2 : argumenter avec aisance',
        blocks: [
          'Vous comprenez des textes longs et des débats, défendez un point de vue nuancé, parlez avec spontanéité sans chercher vos mots à chaque phrase. C’est le palier à franchir avant de viser des études en allemand, pour lesquelles on demande souvent davantage.',
        ],
      },
      {
        id: 'objectif',
        title: 'Se fixer un objectif',
        blocks: [
          'Le temps nécessaire varie selon le rythme, la langue maternelle et le contact avec l’allemand en dehors des cours. Ce qui compte le plus, c’est la régularité.',
          { list: [
            'Testez votre niveau avant de commencer, pour ne pas refaire ce que vous savez déjà.',
            'Fixez un objectif daté : un niveau, une date, des jours d’étude dans la semaine.',
            'Validez chaque niveau par une évaluation complète : compréhension écrite et orale, expression écrite et orale.',
          ] },
          { tip: 'Les correspondances entre ces niveaux et les certificats officiels sont indicatives : chaque organisme publie ses propres exigences.' },
        ],
      },
    ],
  },
  {
    slug: 'quinze-minutes-par-jour',
    title: 'Progresser avec 15 minutes par jour',
    summary: 'Pourquoi des séances courtes et régulières valent mieux que de longues révisions, et comment organiser un quart d’heure efficace.',
    level: 'tous',
    theme: 'conseils',
    minutes: 5,
    sections: [
      {
        id: 'regularite',
        title: 'Pourquoi la régularité paie',
        blocks: [
          'La mémoire retient mieux ce qu’elle revoit plusieurs fois, à intervalles de plus en plus longs, que ce qu’elle apprend en une seule fois. Quinze minutes par jour, c’est près de deux heures par semaine sans effort de volonté démesuré, et surtout un contact quotidien avec la langue.',
        ],
      },
      {
        id: 'seance',
        title: 'Un quart d’heure type',
        blocks: [
          { list: [
            '3 minutes : revoir les mots de la veille, à voix haute, avec leur article.',
            '5 minutes : découvrir une nouvelle notion (une règle de grammaire, un thème de vocabulaire) avec des exemples.',
            '5 minutes : s’exercer avec un petit exercice corrigé, une écoute ou quelques phrases écrites.',
            '2 minutes : noter ce qui a posé problème, pour le revoir le lendemain.',
          ] },
        ],
      },
      {
        id: 'oreille',
        title: 'Entraîner l’oreille',
        blocks: [
          'Écoutez de l’allemand chaque jour, même sans tout comprendre : podcasts lents, vidéos sous-titrées, chansons. Préférez les sous-titres allemands aux sous-titres français : vous associez ainsi le son et l’écrit.',
        ],
      },
      {
        id: 'parler',
        title: 'Parler dès le début',
        blocks: [
          'N’attendez pas d’être « prêt » pour parler. Répétez les dialogues à voix haute, enregistrez-vous, décrivez ce que vous faites. Les erreurs font partie de l’apprentissage.',
          { examples: [
            { de: 'Ich koche.', fr: 'Je cuisine.' },
            { de: 'Ich trinke einen Kaffee.', fr: 'Je bois un café.' },
            { de: 'Ich gehe jetzt zur Arbeit.', fr: 'Je pars au travail maintenant.' },
          ] },
        ],
      },
      {
        id: 'rythme',
        title: 'Garder le rythme',
        blocks: [
          { list: [
            'Étudiez à heure fixe, accrochée à une habitude existante : après le petit déjeuner, dans le bus.',
            'Suivez votre série de jours d’étude : ne pas la casser devient une motivation en soi.',
            'Fixez des objectifs mesurables : « 20 nouveaux mots cette semaine » plutôt que « progresser ».',
            'Une journée chargée ? Faites 5 minutes : une petite séance vaut mieux que pas de séance.',
          ] },
          { tip: 'C’est le principe de LinguaKarl : un planning qui découpe votre objectif en séances courtes, et un professeur qui suit vos progrès.' },
        ],
      },
    ],
  },
];

export const guideBySlug = (slug: string | undefined): Guide | undefined => guides.find((guide) => guide.slug === slug);

/** Adresse publique d'une fiche. */
export const guidePath = (guide: Pick<Guide, 'slug'>) => `/apprendre/${guide.slug}`;

// Banque A1 · prononciation (lot R5, EVO-045) : huit séries de huit questions. Chaque série suit le même chemin : entendre
// (paire minimale : un mot isolé lu par Thorsten, à reconnaître parmi des mots voisins), comprendre la règle, puis répéter
// à voix haute (répétitions validées, lues en alternance par Kerstin et Thorsten ; seuil du niveau posé par la
// construction). Sons difficiles pour un francophone, expliqués par comparaison avec le français et la position de la bouche.
import { choice, laut, match, niveau, son, support, thema } from '../../lib.mjs';

const { K, speak } = niveau('a1');

/** Répétition validée lue par Kerstin ou par Thorsten (voix fixée pour alterner dans chaque série). */
const kerstin = (id, text, explanation, accept) => ({ ...speak(id, text, explanation, accept), voice: 'sprecherin' });
const thorsten = (id, text, explanation, accept) => ({ ...speak(id, text, explanation, accept), voice: 'sprecher' });

/** Mot isolé à reconnaître, lu par Thorsten au débit lent du début de l’A1. Titre neutre : il ne trahit pas la réponse. */
// voice : « sprecherin » quand la voix masculine fait entendre le distracteur (contrôle par reconnaissance vocale).
const mot = (key, word, title, voice = 'sprecher') => son(key, title, [[voice, word]], { audioProfile: 'a1-debut' });

const CONSIGNE = 'Écoutez chaque mot et choisissez celui que vous entendez. Répondez ensuite à la question sur la règle, '
  + 'puis répétez les phrases à voix haute : écoutez chaque modèle autant de fois que nécessaire.';

export default {
  type: 'pron',
  objective: 'Entendre et prononcer les sons de l’allemand qui posent problème à un francophone : voyelles longues et brèves, '
    + 'ü et ö, diphtongues, les deux ch, le h, z et st, puis l’accent de mot, les nombres et la mélodie des questions.',
  series: [
    // 1 · Voyelles longues et brèves
    {
      id: 'a1-x-pron-01', title: 'Voyelles longues et brèves', tags: [laut('vokallaenge'), thema('voyelles')], difficulty: 1,
      estimatedMinutes: 9,
      lesson: { description: `${CONSIGNE} Tenez les voyelles longues, coupez net les voyelles brèves.

RAPPEL
• En allemand, la durée de la voyelle change le sens du mot : die Miete (le loyer, i long) et die Mitte (le milieu, i bref).
• Voyelle longue : avec un h muet (fahren, Uhr), une voyelle double (Tee, Boot), ie (Miete, hier) ou devant une seule consonne (Tag, Name).
• Voyelle brève : devant une consonne double ou plusieurs consonnes (Bett, kommen, Tisch, Stadt).
• Le e long est un « é » tenu (Tee) ; le e bref ressemble à « è » (Bett). Le o long est fermé comme dans « beau » (Boot) ; le o bref est ouvert comme dans « bol » (kommen).` },
      questions: [
        choice('q1', K.hoerenWaehlen, [['Mitte'], ['Miete', true], ['Matte']],
          'On entend « Miete » (le loyer) : ie note un i long, tenu comme dans « mie ». Dans Mitte (le milieu), le i est bref, coupé par tt ; Matte (le tapis de sol) a un a.'),
        choice('q2', K.hoerenWaehlen, [['Beet'], ['Bad'], ['Bett', true]],
          'On entend « Bett » (le lit) : e bref et ouvert, proche de « è », coupé net par tt. Beet (la plate-bande) a un e long et fermé, comme un « é » tenu ; Bad (la salle de bains) a un a long.'),
        choice('q3', 'Dans quel mot la voyelle accentuée est-elle longue ?', [['fahren', true], ['Stadt'], ['kommen']],
          'Dans fahren, le h muet placé après le a annonce un a long : « faa-ren ». Dans Stadt et kommen, la voyelle est suivie de plusieurs consonnes ou d’une consonne double : elle est brève.'),
        kerstin('q4', 'Die Miete ist nicht teuer.',
          'Tenez le i long de Miete (« mii »), puis coupez court le i de ist et de nicht. Le eu de teuer se dit « oï ».'),
        thorsten('q5', 'Das Bett ist neu und schön.',
          'Bett : e bref, proche de « è », coupé net. Ne l’allongez pas : Beet, avec un e long, est un autre mot (la plate-bande).'),
        kerstin('q6', 'Ich trinke Tee mit Milch.',
          'Tee : e long et fermé, un « é » tenu, comme l’annonce la voyelle double. trinke, mit et Milch ont des i brefs, un peu plus ouverts que le i français.'),
        thorsten('q7', 'Wir kommen morgen um zehn.',
          'kommen et morgen : o bref et ouvert, comme dans « bol ». zehn : e long, le h muet allonge la voyelle (« tséén »).',
          ['Wir kommen morgen um zehn.', 'Wir kommen morgen um 10.']),
        kerstin('q8', 'Wann fährt die Bahn?',
          'Bahn : a long, signalé par le h muet. wann : a bref, coupé par nn. fährt : ä long, comme un « è » tenu.'),
      ],
      placements: [support('a1-x-pron-01-miete', { questionId: 'q1' }), support('a1-x-pron-01-bett', { questionId: 'q2' })],
    },

    // 2 · ü et u
    {
      id: 'a1-x-pron-02', title: 'ü et u : le « u » et le « ou » français', tags: [laut('umlaute'), thema('voyelles')], difficulty: 1,
      estimatedMinutes: 9,
      lesson: { description: `Écoutez chaque mot et choisissez celui que vous entendez, associez les mots à leur sens, puis répétez les phrases à voix haute.

RAPPEL
• Bonne nouvelle : le ü allemand est le « u » français de « lune ». Tür se dit presque comme « tur », avec un u long.
• Le piège est le u sans tréma : il se dit « ou ». Buch et gut se disent avec « ou », jamais avec le u français.
• Le i reste « i » : vier, Kino.
• Les deux points changent le mot : Kuchen (le gâteau) et Küchen (les cuisines), für (pour) et vier (quatre).` },
      questions: [
        choice('q1', K.hoerenWaehlen, [['vier'], ['für', true], ['fuhr']],
          'On entend « für » (pour) : c’est le u français, lèvres arrondies et avancées. vier (quatre) a un i, lèvres écartées ; fuhr (il roulait) a un « ou » long.'),
        choice('q2', K.hoerenWaehlen, [['Küchen'], ['kochen'], ['Kuchen', true]],
          'On entend « Kuchen » (le gâteau) : le u se dit « ou ». Küchen (les cuisines) a un ü, le u français ; kochen (cuisiner) a un o bref.'),
        match('q3', 'Associez chaque mot à sa traduction.', [['die Tür', 'la porte'], ['das Tier', 'l’animal'], ['für', 'pour'], ['vier', 'quatre']],
          'Tür et Tier, für et vier ne diffèrent que par la voyelle : ü (le u français) ou i. Un ü prononcé « i » change donc le sens du mot.'),
        thorsten('q4', 'Die Tür ist grün.',
          'Tür et grün : dites un u français bien long, lèvres arrondies. Le r final de Tür s’entend à peine, comme un a très bref.'),
        kerstin('q5', 'Ich habe fünf Bücher.',
          'fünf : ü bref ; Bücher : ü long. Gardez les lèvres arrondies comme pour le u français. Après ü, le ch de Bücher est un souffle doux, comme dans ich.',
          ['Ich habe fünf Bücher.', 'Ich habe 5 Bücher.']),
        thorsten('q6', 'Das Buch ist gut.',
          'Buch et gut se disent avec « ou », jamais avec le u français. Après u, le ch de Buch se forme au fond de la bouche, comme un r français soufflé.'),
        kerstin('q7', 'Ich bin heute sehr müde.',
          'müde : ü long, comme dans « mur », lèvres arrondies. heute se dit « hoïte », avec un h soufflé ; dans sehr, le h est muet.'),
        thorsten('q8', 'Zum Frühstück esse ich Kuchen.',
          'Frühstück : un ü long (früh), puis un ü bref (stück). Kuchen : « ou » long. Ne le confondez pas avec Küchen, les cuisines.'),
      ],
      placements: [support('a1-x-pron-02-fuer', { questionId: 'q1' }), support('a1-x-pron-02-kuchen', { questionId: 'q2' })],
    },

    // 3 · ö et ä
    {
      id: 'a1-x-pron-03', title: 'ö et ä : schön, spät, Käse', tags: [laut('umlaute'), thema('voyelles'), thema('essen')], difficulty: 2,
      estimatedMinutes: 9,
      lesson: { description: `${CONSIGNE}

RAPPEL
• Le ö allemand est le « eu » français. Long et fermé comme dans « peu » : schön, hören. Bref et ouvert comme dans « peur » : zwölf, möchte.
• Pour le trouver : dites « é », puis arrondissez les lèvres sans bouger la langue.
• Sans tréma, o se dit « o » : schon (déjà) et schön (beau) sont deux mots différents.
• Le ä se dit « è » : long dans spät et Käse, bref dans Äpfel.` },
      questions: [
        choice('q1', K.hoerenWaehlen, [['schön', true], ['schon'], ['Schein']],
          'On entend « schön » (beau) : le ö est le « eu » de « peu », lèvres arrondies. schon (déjà) a un o simple ; Schein (le billet) a la diphtongue ei, « aï ».'),
        choice('q2', K.hoerenWaehlen, [['kennen'], ['kommen'], ['können', true]],
          'On entend « können » (pouvoir) : ö bref, le « eu » de « peur ». kennen (connaître) a un e, lèvres écartées ; kommen (venir) a un o.'),
        choice('q3', 'Quel mot se prononce avec le son « eu » de « peu » ?', [['Hotel'], ['hören', true], ['Herr']],
          'hören (entendre) : le ö long est le « eu » de « peu ». Hotel a un o simple et Herr un e bref. En allemand, c’est le tréma de ö qui annonce ce son.'),
        kerstin('q4', 'Zwei Brötchen, bitte.',
          'Brötchen : ö long, le « eu » de « peu ». Le ch de -chen est un souffle doux près du palais, comme dans ich.',
          ['Zwei Brötchen, bitte.', '2 Brötchen, bitte.']),
        thorsten('q5', 'Ich möchte ein Stück Käse.',
          'möchte : ö bref, le « eu » de « peur ». Stück : ü bref. Käse : ä long, comme un « è » tenu ; le s entre deux voyelles se dit comme un z français.'),
        kerstin('q6', 'Es ist schon spät.',
          'schon garde un o simple, sans l’arrondi de « eu ». spät : ä long, un « è » tenu ; au début du mot, sp se dit « chp ».'),
        thorsten('q7', 'Wir hören gern Musik.',
          'hören : ö long, lèvres arrondies. Musik est accentué sur la fin : mu-SIK, et son u se dit « ou ».'),
        kerstin('q8', 'Meine Tochter ist zwölf.',
          'zwölf : ö bref, le « eu » de « peur », suivi de lf. Tochter : o bref, et après o, le ch se forme au fond de la bouche.',
          ['Meine Tochter ist zwölf.', 'Meine Tochter ist 12.']),
      ],
      placements: [support('a1-x-pron-03-schoen', { questionId: 'q1' }), support('a1-x-pron-03-koennen', { questionId: 'q2' })],
    },

    // 4 · Diphtongues
    {
      id: 'a1-x-pron-04', title: 'ei, ie, eu et au : nein ou neun ?', tags: [laut('diphthonge'), thema('voyelles'), thema('zahlen')],
      difficulty: 1, estimatedMinutes: 9,
      lesson: { description: `Écoutez chaque mot et choisissez celui que vous entendez, associez les mots à leur prononciation, puis répétez les phrases à voix haute.

RAPPEL
• ei se dit « aï » : nein, zwei, klein.
• ie est un i long : sie, vier, hier. Le e ne se prononce pas.
• eu et äu se disent « oï » : neun, heute, Häuser.
• au se dit « aou », d’un seul souffle : Haus, auch, blau.
• Attention aux nombres : nein (non) et neun (neuf) ne diffèrent que par ce son.` },
      questions: [
        choice('q1', K.hoerenWaehlen, [['nein'], ['nun'], ['neun', true]],
          'On entend « neun » (neuf) : eu se dit « oï ». nein (non) se dit « naïn », et nun (maintenant) « noun ».'),
        choice('q2', K.hoerenWaehlen, [['Lieder'], ['leider', true], ['lauter']],
          'On entend « leider » (malheureusement) : ei se dit « aï ». Dans Lieder (les chansons), ie est un i long ; lauter (plus fort) commence par « aou ».'),
        match('q3', 'Associez chaque mot à sa prononciation approchée.', [['nein', '« naïn »'], ['neun', '« noïn »'], ['nun', '« noun »'], ['Haus', '« haous »']],
          'ei se lit « aï », eu « oï », u seul « ou » et au « aou ». nein (non) et neun (neuf) ne se confondent donc pas.'),
        thorsten('q4', 'Mein Haus ist klein.',
          'mein et klein : ei se dit « aï », en un seul son. Haus : au se dit « aou », et le h se souffle.'),
        kerstin('q5', 'Heute habe ich keine Zeit.',
          'heute : eu se dit « oï ». keine et Zeit : ei se dit « aï » ; le z de Zeit se dit « ts ».'),
        thorsten('q6', 'Die Wohnung hat vier Zimmer.',
          'vier : ie est un i long, « fiia » ; le v se dit f. Wohnung : o long, le h ne se prononce pas.',
          ['Die Wohnung hat vier Zimmer.', 'Die Wohnung hat 4 Zimmer.']),
        kerstin('q7', 'Nein, ich komme um neun.',
          'Faites bien la différence : nein (« naïn ») veut dire non, neun (« noïn ») veut dire neuf.',
          ['Nein, ich komme um neun.', 'Nein, ich komme um 9.']),
        thorsten('q8', 'Auf Wiedersehen, bis heute Abend!',
          'auf : « aouf ». Wiedersehen : ie est un i long. heute : « hoïte ». Abend commence par une voyelle bien attaquée, sans liaison avec heute.'),
      ],
      placements: [support('a1-x-pron-04-neun', { questionId: 'q1' }), support('a1-x-pron-04-leider', { questionId: 'q2' })],
    },

    // 5 · ich-Laut et ach-Laut
    {
      id: 'a1-x-pron-05', title: 'ch : le souffle de ich et celui de ach', tags: [laut('ich-ach'), thema('rythme')], difficulty: 2,
      estimatedMinutes: 9,
      lesson: { description: `${CONSIGNE}

RAPPEL
• Après a, o, u et au, le ch se forme au fond de la bouche, à l’endroit du r français, mais sans voix : un r soufflé. Buch, acht, noch, auch.
• Après i, e, ä, ö, ü, ei, eu, et après l, n ou r, c’est un souffle doux près du palais : ich, nicht, Milch, Bücher. Pour le trouver, chuchotez le « y » de « yeux » en soufflant fort.
• Ne dites pas « iche » à la française : Kirche (l’église) deviendrait Kirsche (la cerise).
• -chen se dit toujours avec le ch de ich : Brötchen, Mädchen. chs se dit « ks » : sechs.` },
      questions: [
        choice('q1', K.hoerenWaehlen, [['Kirsche'], ['Kirche', true], ['Küche']],
          'On entend « Kirche » (l’église) : après r, le ch est le souffle doux de ich. Kirsche (la cerise) contient sch, le « ch » de « chat » ; Küche (la cuisine) commence par « kü ».'),
        choice('q2', K.hoerenWaehlen, [['auch', true], ['euch'], ['Bauch']],
          'On entend « auch » (aussi) : après au, le ch se forme au fond de la bouche. euch (vous) a le souffle doux de ich, après eu ; Bauch (le ventre) commence par b.'),
        choice('q3', 'Dans quel mot le ch se prononce-t-il comme dans ich ?', [['Nacht'], ['Buch'], ['Milch', true]],
          'Après l, comme dans Milch, le ch est le souffle doux de ich. Dans Nacht (après a) et Buch (après u), il se forme au fond de la bouche.'),
        kerstin('q4', 'Ich möchte Milch.',
          'Trois fois le même souffle doux : ich, möchte, Milch. La langue reste près du palais, comme pour i ; ne dites pas « iche ».'),
        thorsten('q5', 'Ich suche das Buch.',
          'ich : souffle doux près du palais. suche et Buch : après u, le souffle part du fond de la bouche, comme un r français sans voix.'),
        kerstin('q6', 'Gute Nacht und bis morgen!',
          'Nacht : après a, le ch se forme au fond de la bouche. Soufflez sans faire vibrer la gorge, puis finissez par un t net.'),
        thorsten('q7', 'Um acht Uhr koche ich.',
          'acht et koche : ch du fond de la bouche, après a et o. ich : souffle doux. Uhr se dit « oua », le h est muet.',
          ['Um acht Uhr koche ich.', 'Um 8 Uhr koche ich.']),
        kerstin('q8', 'Wir brauchen sechs Brötchen.',
          'brauchen : après au, ch du fond de la bouche. sechs se dit « zèks » : chs = ks. Brötchen : le ch doux de -chen.',
          ['Wir brauchen sechs Brötchen.', 'Wir brauchen 6 Brötchen.']),
      ],
      placements: [support('a1-x-pron-05-kirche', { questionId: 'q1' }), support('a1-x-pron-05-auch', { questionId: 'q2' })],
    },

    // 6 · h aspiré et attaque vocalique
    {
      id: 'a1-x-pron-06', title: 'Le h soufflé et la voyelle bien attaquée', tags: [laut('h-anlaut'), thema('hallo')], difficulty: 2,
      estimatedMinutes: 9,
      lesson: { description: `${CONSIGNE}

RAPPEL
• En début de mot ou de syllabe, le h s’entend : c’est un souffle, comme quand on rit « ha ha ». Haus, hier, heute, Hallo. Avec la main devant la bouche, vous sentez l’air passer.
• Sans h, c’est un autre mot : heiß (très chaud) et Eis (la glace), Haus (la maison) et aus (hors de).
• Après une voyelle, le h ne se prononce pas : il allonge la voyelle. sehen, gehen, Uhr, fahren.
• Un mot qui commence par une voyelle s’attaque nettement, avec un petit coup de gorge, sans liaison : « Er | ist | alt », jamais « é-ris-talt ».` },
      questions: [
        choice('q1', K.hoerenWaehlen, [['heiß', true], ['Eis'], ['weiß']],
          'On entend « heiß » (très chaud) : le mot commence par un souffle, le h. Eis (la glace) commence directement par la voyelle ; weiß (blanc) commence par un son v.'),
        choice('q2', K.hoerenWaehlen, [['Haus'], ['Maus'], ['aus', true]],
          'On entend « aus » (hors de) : pas de souffle, la voyelle est attaquée nettement. Haus (la maison) commence par le souffle du h ; Maus (la souris) par un m.'),
        choice('q3', 'Dans quel mot le h ne se prononce-t-il pas ?', [['hier'], ['gehen', true], ['heute']],
          'Dans gehen, le h suit une voyelle : on ne le prononce pas, il allonge le e. Dans hier et heute, le h ouvre le mot : on le souffle.'),
        thorsten('q4', 'Hallo, wie heißt du?',
          'Hallo et heißt commencent par un souffle : expirez légèrement avant la voyelle. Ne le supprimez pas comme le h du français.'),
        kerstin('q5', 'Ich habe heute Zeit.',
          'habe et heute : deux h soufflés. Gardez ich court, avec le souffle doux près du palais, puis enchaînez sur le souffle du h.'),
        thorsten('q6', 'Wie viel Uhr ist es?',
          'Uhr : le h ne se prononce pas, il allonge le u (« oua »). Dans « ist es », pas de liaison : attaquez nettement le e de es.'),
        kerstin('q7', 'Er ist alt, aber sehr nett.',
          'Quatre mots commencent par une voyelle : er, ist, alt, aber. Attaquez chacun nettement, sans liaison. Dans sehr, le h est muet.'),
        thorsten('q8', 'Am Abend essen wir zu Hause.',
          'Am, Abend, essen : trois voyelles d’attaque, sans liaison. Hause commence par un h soufflé : on dit « zu Hause », pas « zou ause ».'),
      ],
      placements: [support('a1-x-pron-06-heiss', { questionId: 'q1' }), support('a1-x-pron-06-aus', { questionId: 'q2' })],
    },

    // 7 · z, s, sch, sp, st, w, v
    {
      id: 'a1-x-pron-07', title: 'z, sch, sp, st, w et v : les consonnes du début', tags: [laut('s-laute'), laut('pf-ts'), thema('rythme'), thema('stadt')],
      difficulty: 2, estimatedMinutes: 9,
      lesson: { description: `${CONSIGNE}

RAPPEL
• z se dit « ts » : Zeit, zehn, Zug. Ne le prononcez pas comme le z français.
• s devant une voyelle se dit comme le z français : sieben, Sonntag. ß et ss se disent comme un s dur : Straße, essen.
• sch se dit comme le « ch » de « chat » : Schule, Tisch.
• Au début d’un mot, sp et st se disent « chp » et « cht » : spielen, Stadt. Ailleurs, on dit « sp » et « st » : ist, Fenster.
• w se dit comme le v français : Wasser, wir. v se dit le plus souvent f : vier, Vater.` },
      questions: [
        choice('q1', K.hoerenWaehlen, [['seit'], ['Zeit', true], ['weit']],
          'On entend « Zeit » (le temps) : z se dit « ts ». seit (depuis) commence par un s doux, comme le z français ; weit (loin) commence par un son v.'),
        choice('q2', K.hoerenWaehlen, [['wir'], ['Bier'], ['vier', true]],
          'On entend « vier » (quatre) : le v se dit f. wir (nous) commence par un son v, noté w ; Bier (la bière) commence par b.'),
        choice('q3', 'Dans quel mot entend-on « cht » ?', [['Stadt', true], ['ist'], ['Fenster']],
          'Au début d’un mot, st se dit « cht » : Stadt. Dans ist et Fenster, st n’ouvre pas le mot : on dit « st », comme en français.'),
        kerstin('q4', 'Der Zug kommt um zehn.',
          'Zug et zehn commencent par « ts » : la langue touche les dents, puis l’air siffle. Le g final de Zug se dit presque k.',
          ['Der Zug kommt um zehn.', 'Der Zug kommt um 10.']),
        thorsten('q5', 'Wir spielen am Sonntag.',
          'wir : w se dit comme le v français. spielen : sp au début du mot se dit « chp ». Sonntag : s devant une voyelle se dit comme un z français.'),
        kerstin('q6', 'Die Schule ist in der Stadt.',
          'Schule : sch se dit comme le « ch » de « chat ». Stadt : « cht » au début du mot. Mais ist garde un st simple.'),
        thorsten('q7', 'Sieben Stühle stehen im Zimmer.',
          'sieben : s doux, comme le z français. Stühle et stehen : « cht ». Zimmer : z se dit « ts ».',
          ['Sieben Stühle stehen im Zimmer.', '7 Stühle stehen im Zimmer.']),
        kerstin('q8', 'Mein Vater trinkt gern Wasser.',
          'Vater commence par un son f, Wasser par un son v (la lettre w). Dans Wasser, ss se dit comme un s dur.'),
      ],
      placements: [support('a1-x-pron-07-zeit', { questionId: 'q1' }), support('a1-x-pron-07-vier', { questionId: 'q2' })],
    },

    // 8 · Nombres, accent de mot et mélodie des questions
    {
      id: 'a1-x-pron-08', title: 'Nombres, accent de mot et mélodie des questions',
      tags: [laut('zahlen'), laut('wortakzent'), laut('satzmelodie'), thema('zahlen')], difficulty: 3, estimatedMinutes: 10,
      lesson: { description: `Écoutez les nombres et choisissez celui que vous entendez, répondez aux questions sur l’accent et la mélodie, puis répétez les phrases à voix haute.

RAPPEL
• L’accent tombe le plus souvent sur la première syllabe : WAS-ser, AL-ter, BAHN-hof. Le français accentue la fin du mot : résistez à cette habitude.
• Les préfixes be-, ge- et ver- ne sont jamais accentués : ge-BURTS-tag. Certains mots venus d’autres langues sont accentués plus loin : a-po-THE-ke, mu-SIK.
• De 13 à 19, on entend -zehn : vierzehn (14). Les dizaines finissent par -zig : vierzig (40), mais dreißig (30). Dans vierzehn et vierzig, le i est bref.
• Question avec un mot en W (wo, wann, wie) : la voix descend à la fin. Question fermée (réponse oui ou non) : elle monte.` },
      questions: [
        choice('q1', K.hoerenWaehlen, [['vier'], ['vierzehn'], ['vierhundert'], ['vierzig', true]],
          'On entend « vierzig » (40) : la fin -zig se dit « tsich », avec le ch de ich. vierzehn (14) finit par « tséén », avec un e long ; vierhundert (400) est plus long.'),
        choice('q2', K.hoerenWaehlen, [['dreizehn', true], ['dreißig'], ['dreihundert']],
          'On entend « dreizehn » (13) : -zehn, avec « ts » et un e long. dreißig (30) se dit avec un s dur et finit par « sich » ; dreihundert (300) est plus long.'),
        choice('q3', 'Où tombe l’accent dans Geburtstag ?', [['Sur ge-'], ['Sur -burts-', true], ['Sur -tag']],
          'Geburtstag (l’anniversaire) se dit ge-BURTS-tag : le préfixe ge- n’est jamais accentué. Accentuer -tag, la fin du mot, comme en français, gêne la compréhension.'),
        choice('q4', 'Kommst du heute? À la fin de cette question, que fait la voix ?', [['Elle descend'], ['Elle reste plate'], ['Elle monte', true]],
          'Kommst du heute? attend la réponse oui ou non : la voix monte à la fin. Elle descend dans une question avec un mot en W, comme Wann kommst du?'),
        thorsten('q5', 'Das kostet vierzehn Euro.',
          'VIER-zehn : accent sur vier, avec un i bref, puis « tséén ». Euro se dit « oïro », accentué sur la première syllabe.',
          ['Das kostet vierzehn Euro.', 'Das kostet 14 Euro.']),
        kerstin('q6', 'Meine Mutter ist vierzig.',
          'VIER-zig : accent sur vier, i bref ; -zig se dit « tsich ». Mutter : u se dit « ou », et le -er final comme un a bref.',
          ['Meine Mutter ist vierzig.', 'Meine Mutter ist 40.']),
        thorsten('q7', 'Wo ist die Apotheke?',
          'Question en W : la voix descend à la fin. Apotheke est accentué sur THE : a-po-THE-ke, avec un e long ; th se dit t.'),
        kerstin('q8', 'Haben Sie am Samstag Zeit?',
          'Question fermée : la voix monte sur Zeit. Samstag est accentué sur la première syllabe : SAMS-tag ; le g final se dit presque k.'),
      ],
      placements: [support('a1-x-pron-08-vierzig', { questionId: 'q1' }), support('a1-x-pron-08-dreizehn', { questionId: 'q2' })],
    },
  ],
  media: [
    mot('a1-x-pron-01-miete', 'Miete', 'Mot à reconnaître : voyelle longue ou brève'),
    mot('a1-x-pron-01-bett', 'Bett', 'Mot à reconnaître : voyelle longue ou brève'),
    mot('a1-x-pron-02-fuer', 'für', 'Mot à reconnaître : ü, u ou i'),
    mot('a1-x-pron-02-kuchen', 'Kuchen', 'Mot à reconnaître : ü, u ou o'),
    mot('a1-x-pron-03-schoen', 'schön', 'Mot à reconnaître : ö, o ou ei'),
    mot('a1-x-pron-03-koennen', 'können', 'Mot à reconnaître : ö, e ou o'),
    mot('a1-x-pron-04-neun', 'neun', 'Mot à reconnaître : ei, eu ou u'),
    mot('a1-x-pron-04-leider', 'leider', 'Mot à reconnaître : ei, ie ou au', 'sprecherin'), // Thorsten est entendu « Lieder »
    mot('a1-x-pron-05-kirche', 'Kirche', 'Mot à reconnaître : ch ou sch'),
    mot('a1-x-pron-05-auch', 'auch', 'Mot à reconnaître : les deux ch'),
    mot('a1-x-pron-06-heiss', 'heiß', 'Mot à reconnaître : avec ou sans h'),
    mot('a1-x-pron-06-aus', 'aus', 'Mot à reconnaître : avec ou sans h'),
    mot('a1-x-pron-07-zeit', 'Zeit', 'Mot à reconnaître : z, s ou w'),
    mot('a1-x-pron-07-vier', 'vier', 'Mot à reconnaître : v, w ou b'),
    mot('a1-x-pron-08-vierzig', 'vierzig', 'Nombre à reconnaître'),
    mot('a1-x-pron-08-dreizehn', 'dreizehn', 'Nombre à reconnaître'),
  ],
};

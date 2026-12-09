// Banque A2 · prononciation (lot R5, EVO-045) : huit séries de huit questions. Entendre (paire minimale : un mot isolé lu
// par Thorsten), comprendre la règle, puis répéter à voix haute (répétitions validées, lues en alternance par Kerstin et
// Thorsten ; seuil du niveau posé par la construction). Suite de l’A1 : orthographe et durée des voyelles, tréma du
// pluriel, r vocalisé, consonnes finales assourdies, pf, z, qu, ng et nk, accent de mot, accent de phrase et mélodie.
import { choice, fill, gram, laut, match, niveau, son, support, thema } from '../../lib.mjs';

const { K, speak } = niveau('a2');

/** Répétition validée lue par Kerstin ou par Thorsten (voix fixée pour alterner dans chaque série). */
const kerstin = (id, text, explanation, accept) => ({ ...speak(id, text, explanation, accept), voice: 'sprecherin' });
const thorsten = (id, text, explanation, accept) => ({ ...speak(id, text, explanation, accept), voice: 'sprecher' });

/** Mot isolé à reconnaître, lu par Thorsten au débit posé du début de l’A2. Titre neutre : il ne trahit pas la réponse. */
const mot = (key, word, title) => son(key, title, [['sprecher', word]], { audioProfile: 'a2-debut' });

const ECOUTER = 'Écoutez chaque mot et choisissez celui que vous entendez';
const REPETER = 'puis répétez les phrases à voix haute : écoutez chaque modèle autant de fois que nécessaire.';

export default {
  type: 'pron',
  objective: 'Consolider la prononciation de l’A2 : lire la durée des voyelles dans l’orthographe, entendre le tréma du pluriel, '
    + 'le r vocalisé, les consonnes finales assourdies, pf, z, qu, ng et nk, puis placer l’accent de mot et l’accent de phrase.',
  series: [
    // 1 · Durée des voyelles et orthographe
    {
      id: 'a2-x-pron-01', title: 'Voyelles longues et brèves : lire la durée dans l’orthographe',
      tags: [laut('vokallaenge'), thema('wohnen')], difficulty: 1, estimatedMinutes: 9,
      lesson: { description: `${ECOUTER}, répondez à la question sur l’orthographe, ${REPETER}

RAPPEL
• L’orthographe annonce la durée de la voyelle accentuée. Longue : h muet (Wohnung, nehmen), voyelle double (Saal, Meer), ie (Miete), ou une seule consonne en fin de syllabe (Flur, Hof).
• Brève : consonne double (Keller, Hütte, denn), ck ou tz (Ecke, Platz), ou plusieurs consonnes (Wand, Licht).
• La voyelle brève est aussi plus ouverte : le e bref de denn ressemble à « è », le e long de den est un « é » tenu.
• Les petits mots changent de sens avec la durée : den (le) et denn (car), wen (qui) et wenn (si, quand), ihn (le) et in (dans).` },
      questions: [
        choice('q1', K.hoerenWaehlen, [['Hüte'], ['Hut'], ['Hütte', true]],
          'On entend « Hütte » (la cabane, le refuge) : ü bref, coupé net par tt. Dans Hüte (les chapeaux), le ü est long ; Hut (le chapeau) a un « ou » long.'),
        choice('q2', K.hoerenWaehlen, [['Ratte'], ['Rate', true], ['Rente']],
          'On entend « Rate » (la mensualité) : a long devant un seul t. Ratte (le rat) a un a bref, coupé par tt ; Rente (la retraite) a un e.'),
        choice('q3', 'Quel mot a une voyelle accentuée brève ?', [['der Keller', true], ['der Flur'], ['der Saal']],
          'Dans Keller (la cave), la consonne double ll annonce un e bref. Flur (le couloir) a un u long devant une seule consonne ; Saal (la salle) a un a long, noté par la voyelle double.'),
        kerstin('q4', 'Die Wohnung hat einen langen Flur.',
          'Wohnung : o long, le h est muet. langen : a bref, puis le son ng. Flur : « ou » long et tenu ; le r final s’entend à peine.'),
        thorsten('q5', 'Im Keller stehen zwei Fahrräder.',
          'Keller : e bref, coupé par ll. stehen : e long. Fahrräder : a long (h muet), puis ä long, un « è » tenu ; le premier r s’entend à peine, le second se prononce comme un r français.',
          ['Im Keller stehen zwei Fahrräder.', 'Im Keller stehen 2 Fahrräder.']),
        kerstin('q6', 'Ich nehme ihn, denn er ist billig.',
          'nehme et ihn : voyelles longues, le h est muet. denn : e bref et ouvert, coupé par nn. billig : i bref, et -ig se dit comme dans ich.'),
        thorsten('q7', 'Wann kommt der Techniker? Wen soll ich anrufen?',
          'wann : a bref, coupé par nn. wen (qui) : e long, « véén ». Ne le confondez pas avec wenn (si, quand), au e bref.'),
        kerstin('q8', 'Der Saal ist groß und hell.',
          'Saal : a long, noté par la voyelle double. groß : o long et fermé, comme dans « beau ». hell : e bref et ouvert, coupé par ll.'),
      ],
      placements: [support('a2-x-pron-01-huette', { questionId: 'q1' }), support('a2-x-pron-01-rate', { questionId: 'q2' })],
    },

    // 2 · Le tréma du pluriel
    {
      id: 'a2-x-pron-02', title: 'Le tréma du pluriel : Zahn, Zähne ; Mutter, Mütter',
      tags: [laut('umlaute'), thema('gesundheit'), thema('beziehungen')], difficulty: 2, estimatedMinutes: 9,
      lesson: { description: `Écoutez et complétez avec la voyelle entendue, associez chaque singulier à son pluriel, ${REPETER}

RAPPEL
• Beaucoup de pluriels prennent un tréma : le son de la voyelle change. der Zahn → die Zähne, der Fuß → die Füße, der Kopf → die Köpfe, das Haus → die Häuser.
• a devient ä (« è »), o devient ö (« eu »), u devient ü (le « u » français) et au devient äu (« oï »).
• Parfois, seul le tréma marque le pluriel : die Mutter → die Mütter, der Bruder → die Brüder, die Tochter → die Töchter. Écoutez bien la voyelle.` },
      questions: [
        fill('q1', 'Écoutez et complétez avec la voyelle entendue.', 'die M[[1]]tter', ['ü'],
          'On entend « die Mütter » (les mères) : ü, le u français. Au singulier, die Mutter se dit avec « ou ». L’article die ne distingue pas les deux : seule la voyelle compte.'),
        fill('q2', 'Écoutez et complétez avec la voyelle entendue.', 'die T[[1]]chter', ['o'],
          'On entend « die Tochter » (la fille), au singulier : o bref, sans l’arrondi de « eu ». Le pluriel die Töchter aurait un ö, le « eu » de « peur ».'),
        match('q3', 'Associez chaque singulier à son pluriel.', [['der Zahn', 'die Zähne'], ['der Fuß', 'die Füße'], ['der Kopf', 'die Köpfe'], ['das Haus', 'die Häuser']],
          'a devient ä (« è »), u devient ü (le u français), o devient ö (« eu ») et au devient äu (« oï ») ; une terminaison -e ou -er s’ajoute souvent au tréma.'),
        thorsten('q4', 'Mir tun die Füße weh.',
          'Füße : ü long, le u français, puis ß, un s dur. weh : e long, le h est muet. Au singulier, Fuß se dit avec « ou ».'),
        kerstin('q5', 'Der Zahnarzt sagt, meine Zähne sind gesund.',
          'Zahn : a long ; Zähne : ä long, un « è » tenu. Le z se dit « ts » dans les deux mots, et le s de sagt et de sind est doux, comme un z français.'),
        thorsten('q6', 'In der Praxis arbeiten drei Ärzte.',
          'Ärzte : ä se dit « è », puis rzt : le r s’entend à peine, et l’on enchaîne « tst ». Au singulier, Arzt garde un a.',
          ['In der Praxis arbeiten drei Ärzte.', 'In der Praxis arbeiten 3 Ärzte.']),
        kerstin('q7', 'Die Häuser am Fluss sind sehr alt.',
          'Häuser : äu se dit « oï », comme eu ; au singulier, Haus se dit « aou ». Fluss : u bref. alt : attaquez le a nettement, sans liaison.'),
        thorsten('q8', 'Meine Brüder wohnen in zwei Städten.',
          'Brüder : ü long, le u français ; au singulier, Bruder se dit avec « ou ». Städten : ä bref, « è », puis tt.',
          ['Meine Brüder wohnen in zwei Städten.', 'Meine Brüder wohnen in 2 Städten.']),
      ],
      placements: [support('a2-x-pron-02-muetter', { questionId: 'q1' }), support('a2-x-pron-02-tochter', { questionId: 'q2' })],
    },

    // 3 · Le r
    {
      id: 'a2-x-pron-03', title: 'Le r : rot, vier, Lehrer', tags: [laut('r-laut'), thema('arbeit')], difficulty: 2, estimatedMinutes: 9,
      lesson: { description: `${ECOUTER}, répondez à la question sur le r, ${REPETER}

RAPPEL
• Devant une voyelle, le r allemand ressemble au r français, au fond de la gorge : rot, Brot, Reise, fahren.
• Après une voyelle longue, en fin de mot ou devant une consonne, il devient une sorte de « a » très bref : vier ≈ « fia », Uhr ≈ « oua », hier ≈ « hia ».
• La terminaison -er se dit comme un a bref et léger : Lehrer ≈ « léra », Mutter ≈ « mouta ». Ne dites ni « èr » ni « eu ».
• Comparez la fin des mots : bitte (un e léger, comme dans « le ») et bitter (un a bref) ; Messe et Messer.` },
      questions: [
        choice('q1', K.hoerenWaehlen, [['bitte'], ['bitter', true], ['Bitten']],
          'On entend « bitter » (amer) : la fin -er se dit comme un a bref. bitte (s’il vous plaît) finit par un e léger, comme dans « le » ; Bitten (des demandes) finit par -en.'),
        choice('q2', K.hoerenWaehlen, [['Messer', true], ['Messe'], ['messen']],
          'On entend « Messer » (le couteau) : -er se dit comme un a bref. Messe (le salon, la foire) finit par un e léger ; messen (mesurer) par -en.'),
        choice('q3', 'Dans quel mot le r se prononce-t-il comme le r français ?', [['vier'], ['Uhr'], ['Brot', true]],
          'Dans Brot, le r précède la voyelle : on le prononce comme en français. Dans vier et Uhr, il suit une voyelle longue en fin de mot et devient un a très bref.'),
        kerstin('q4', 'Mein Bruder ist Lehrer.',
          'Bruder et Lehrer finissent par -er : dites un a bref, sans « èr ». Le r de Bruder, juste après b, se prononce comme un r français.'),
        thorsten('q5', 'Ich fahre um vier Uhr nach Hause.',
          'fahre : r devant une voyelle, comme en français. vier et Uhr : le r final devient un a très bref, « fia », « oua ».',
          ['Ich fahre um vier Uhr nach Hause.', 'Ich fahre um 4 Uhr nach Hause.']),
        kerstin('q6', 'Der Techniker repariert die Heizung.',
          'Techniker : -er final, un a bref. repariert : les r de re- et de -ri- se prononcent comme en français, celui de -iert s’entend à peine. Heizung : z se dit « ts ».'),
        thorsten('q7', 'Wir brauchen morgen früh einen Fahrer.',
          'brauchen et früh : r après une consonne, comme en français. morgen : r léger, presque effacé. Fahrer : -er final, un a bref.'),
        kerstin('q8', 'Der Vermieter erklärt es immer wieder.',
          'Vermieter, immer, wieder : trois finales en -er, avec un a bref. ver- et er- : le r s’entend à peine, « fèa », « èa ».'),
      ],
      placements: [support('a2-x-pron-03-bitter', { questionId: 'q1' }), support('a2-x-pron-03-messer', { questionId: 'q2' })],
    },

    // 4 · Consonnes finales assourdies et -ig
    {
      id: 'a2-x-pron-04', title: 'b, d, g en fin de mot : Tag, Hund, gelb',
      tags: [laut('auslautverhaertung'), laut('ich-ach'), thema('reisen')], difficulty: 2, estimatedMinutes: 9,
      lesson: { description: `Écoutez et complétez, répondez aux questions sur la fin des mots, ${REPETER}

RAPPEL
• En fin de mot, b, d et g perdent leur voix : on dit p, t et k. der Tag ≈ « taak », der Hund ≈ « hount », gelb ≈ « gèlp », der Flug ≈ « flouk ».
• C’est aussi le cas en fin de syllabe : die Abfahrt ≈ « apfaat ».
• Quand une voyelle suit, la voix revient : die Tage, die Hunde, gelbe.
• Les mots en -ig finissent par le ch de ich : billig, ruhig, wichtig, zwanzig. Dans le sud de l’Allemagne et en Autriche, on entend aussi « -ik ».
• Rad (la roue, le vélo) et Rat (le conseil) se prononcent donc de la même façon.` },
      questions: [
        fill('q1', 'Écoutez, puis complétez la dernière lettre du mot (il veut dire « jaune »).', 'gel[[1]]', ['b'],
          'On entend « gèlp », mais on écrit gelb : en fin de mot, b se prononce p. La forme longue le confirme : das gelbe Auto, où le b se fait entendre.'),
        choice('q2', 'Quels deux mots se prononcent de la même façon ?', [['Rad et Räder'], ['Rad et Rat', true], ['Rat et Rate']],
          'En fin de mot, d se prononce t : Rad (la roue, le vélo) et Rat (le conseil) se disent tous deux « raat ». Au pluriel, Räder retrouve un d sonore ; Rate (la mensualité) a une syllabe de plus.'),
        choice('q3', 'Comment se prononce la fin de billig en allemand standard ?', [['Comme le g de gut'], ['Comme le ch de Buch'], ['Comme le ch de ich', true]],
          'En allemand standard, -ig final se dit comme le ch de ich : billig ≈ « bilich ». Dans le sud de l’Allemagne et en Autriche, on entend aussi « bilik ». Le ch de Buch, au fond de la bouche, ne vient jamais après i.'),
        thorsten('q4', 'Der Zug fährt jeden Tag.',
          'Zug et Tag finissent par un g qui se dit k : « tsouk », « taak ». Dans jeden, le d est entre deux voyelles : il reste sonore.'),
        kerstin('q5', 'Unser Flug war billig.',
          'Flug : « flouk », g final sourd. billig : -ig se dit comme dans ich. unser : -er final, un a bref.'),
        thorsten('q6', 'Das Kind spielt mit dem Hund.',
          'Kind et Hund finissent par un d qui se dit t : « kint », « hount ». Au pluriel, Kinder et Hunde, le d redevient sonore.'),
        kerstin('q7', 'Die Tage am Meer waren ruhig.',
          'Tage : le g, suivi d’une voyelle, reste sonore, contrairement à Tag. Meer : e long, r final à peine audible. ruhig : -ig comme dans ich.'),
        thorsten('q8', 'Wir sind ab Montag eine Woche weg.',
          'ab se dit « ap », weg « vèk », et Montag finit par « -taak » : en fin de mot, b et g perdent leur voix. eine Woche : attaquez nettement le e de eine.'),
      ],
      placements: [support('a2-x-pron-04-gelb', { questionId: 'q1' })],
    },

    // 5 · pf, z, qu
    {
      id: 'a2-x-pron-05', title: 'pf, z et qu : Kopf, Platz, bequem', tags: [laut('pf-ts'), thema('gesundheit'), thema('einkaufen')],
      difficulty: 1, estimatedMinutes: 9,
      lesson: { description: `${ECOUTER}, répondez à la question sur qu, ${REPETER}

RAPPEL
• pf : fermez les lèvres pour un p, puis ouvrez-les directement sur un f, les dents posées sur la lèvre du bas. Les deux sons s’entendent, en un seul geste : Apfel, Kopf, Pflaster.
• Sans le p, le mot change : das Pferd (le cheval) et er fährt (il conduit).
• z, tz et -tion se disent « ts » : Zahn, Platz, jetzt, Information.
• qu se dit « kv » : bequem, die Quittung.` },
      questions: [
        choice('q1', K.hoerenWaehlen, [['fährt'], ['Pferd', true], ['Wert']],
          'On entend « Pferd » (le cheval) : les lèvres se ferment pour p, puis le f suit aussitôt. fährt (il conduit) commence par f seul ; Wert (la valeur) par un son v.'),
        choice('q2', K.hoerenWaehlen, [['Kurs', true], ['kurz'], ['Kurse']],
          'On entend « Kurs » (le cours) : le mot finit par un s simple. kurz (court) finit par « ts » ; Kurse (les cours) a une syllabe de plus.'),
        choice('q3', 'Comment se prononce qu dans bequem ?', [['« kw », comme dans « quoi »'], ['« k », comme dans « qui »'], ['« kv »', true]],
          'qu se dit « kv » : bequem ≈ « békvém », Quittung ≈ « kvitoung ». Le u se prononce comme un v : ni « w » comme dans « quoi », ni muet comme dans « qui ».'),
        kerstin('q4', 'Ich habe Kopfschmerzen.',
          'Kopfschmerzen : pf (lèvres fermées, puis f), sch, puis « ts » dans -schmerzen. Ne supprimez ni le p ni le t.'),
        thorsten('q5', 'Ich trinke gern Apfelsaft mit Wasser.',
          'Apfelsaft : pf au milieu du mot, puis un s doux. L’accent tombe sur AP-. Wasser : w se dit comme le v français.'),
        kerstin('q6', 'Der Platz ist jetzt frei.',
          'Platz et jetzt finissent par « ts » : la langue touche les dents, puis l’air siffle. frei : r après f, comme en français.'),
        thorsten('q7', 'Haben Sie die Quittung noch?',
          'Quittung : « kvitoung », qu se dit kv et -ung sans g audible. Question fermée : la voix monte à la fin.'),
        kerstin('q8', 'Der Sessel ist sehr bequem.',
          'bequem : « békvém », accent sur -quem. Sessel : le s du début est doux, comme un z français ; ss au milieu est dur.'),
      ],
      placements: [support('a2-x-pron-05-pferd', { questionId: 'q1' }), support('a2-x-pron-05-kurs', { questionId: 'q2' })],
    },

    // 6 · ng et nk
    {
      id: 'a2-x-pron-06', title: 'ng et nk : Zeitung, Bank, danke', tags: [laut('ng-nk'), thema('demarches'), thema('einkaufen')],
      difficulty: 2, estimatedMinutes: 9,
      lesson: { description: `${ECOUTER}, répondez à la question sur ng, ${REPETER}

RAPPEL
• ng note un seul son : le dos de la langue touche le fond du palais et l’air passe par le nez, comme dans « parking » prononcé à l’anglaise. On n’entend pas de g à la fin : die Zeitung, lang, singen.
• Ce n’est pas une voyelle nasale française : lang ne se dit pas « lan », et Wohnung se dit « vo-noung ».
• nk se dit ng, puis k : die Bank, danke, trinken.
• Dans un mot composé, n et g peuvent appartenir à deux parties : der Ein|gang (n, puis g).` },
      questions: [
        choice('q1', K.hoerenWaehlen, [['sinken'], ['Sinne'], ['singen', true]],
          'On entend « singen » (chanter) : ng est un seul son, sans g ni k. sinken (couler) contient nk, avec un k bien net ; Sinne (les sens) a un n simple.'),
        choice('q2', K.hoerenWaehlen, [['Band'], ['Bank', true], ['bang']],
          'On entend « Bank » (la banque, le banc) : ng, puis k. Band (le ruban, le volume d’une série) finit par n et t ; bang (inquiet) finit par ng, sans k.'),
        choice('q3', 'Dans quel mot entend-on un n, puis un g séparés ?', [['Eingang', true], ['Zeitung'], ['lang']],
          'Eingang (l’entrée) est formé de ein et de Gang : on dit n, puis g. Dans Zeitung et lang, ng est un seul son, sans g.'),
        thorsten('q4', 'Ich lese jeden Morgen die Zeitung.',
          'Zeitung : la fin -ung se dit « oung », sans g audible ; z se dit « ts ». jeden : j se dit comme le y de « yaourt ».'),
        kerstin('q5', 'Vielen Dank, das ist sehr freundlich.',
          'Dank : n devient ng devant k, puis le k s’entend nettement. freundlich : eu se dit « oï », et -lich finit par le ch de ich.'),
        thorsten('q6', 'Die Bank ist gleich neben dem Eingang.',
          'Bank : ng, puis k. Eingang : ein, puis Gang ; à la fin, ng sans g. L’accent du mot tombe sur EIN.'),
        kerstin('q7', 'Wie lange dauert die Anmeldung?',
          'lange et Anmeldung : ng, un seul son nasal, sans g. Anmeldung est accentué sur AN. Question en W : la voix descend à la fin.'),
        thorsten('q8', 'Möchten Sie etwas trinken?',
          'trinken : ng, puis un k bien net. Question fermée : la voix monte à la fin. Möchten : ö bref, le « eu » de « peur ».'),
      ],
      placements: [support('a2-x-pron-06-singen', { questionId: 'q1' }), support('a2-x-pron-06-bank', { questionId: 'q2' })],
    },

    // 7 · Accent de mot
    {
      id: 'a2-x-pron-07', title: 'Accent de mot : anrufen, bezahlen, Kühlschrank',
      tags: [laut('wortakzent'), gram('verbes-separables'), thema('reparations')], difficulty: 2, estimatedMinutes: 9,
      lesson: { description: `Répondez aux questions sur l’accent de mot, puis répétez les phrases à voix haute en appuyant sur la bonne syllabe : écoutez chaque modèle autant de fois que nécessaire.

RAPPEL
• Verbes séparables : l’accent tombe sur la particule, même détachée à la fin. ANrufen, EINkaufen, MITbringen ; Ich rufe Sie morgen AN.
• Préfixes inséparables (be-, ge-, er-, ver-, ent-, zer-) : jamais accentués. beZAHlen, verSTEhen, erZÄHlen.
• Mots composés : l’accent principal tombe sur le premier mot. die HAUStür, der KÜHLschrank, die FAHRkarte.
• Mots d’origine étrangère : l’accent tombe souvent vers la fin. repaRIEren, InformaTION, kaPUTT.
• La syllabe accentuée est plus longue et plus forte ; les autres restent courtes et légères.` },
      questions: [
        choice('q1', 'Où tombe l’accent dans einkaufen ?', [['Sur ein-', true], ['Sur -kau-'], ['Sur -fen']],
          'einkaufen est un verbe séparable : l’accent tombe sur la particule, EIN-kaufen. Même détachée, elle reste accentuée : Ich kaufe heute EIN.'),
        choice('q2', 'Où tombe l’accent dans bezahlen ?', [['Sur be-'], ['Sur -zah-', true], ['Sur -len']],
          'be- est un préfixe inséparable, jamais accentué : be-ZAH-len. Accentuer be-, c’est appliquer à tort la règle des verbes séparables.'),
        choice('q3', 'Quel mot porte l’accent sur sa première partie ?', [['verstehen'], ['reparieren'], ['der Kühlschrank', true]],
          'Kühlschrank (le réfrigérateur) est un mot composé : l’accent principal tombe sur le premier mot, KÜHL-schrank. verstehen a un préfixe inaccentué (ver-STE-hen) ; reparieren, d’origine latine, est accentué sur -RIE-.'),
        kerstin('q4', 'Ich rufe Sie morgen an.',
          'La particule an, détachée à la fin, garde l’accent du verbe anrufen : prononcez-la nettement, sans laisser la voix s’éteindre avant elle.'),
        thorsten('q5', 'Können Sie das bitte wiederholen?',
          'wiederholen (répéter) est inséparable : l’accent tombe sur -HO-, wie-der-HO-len. Question fermée polie : la voix monte légèrement à la fin.'),
        kerstin('q6', 'Bringen Sie bitte Ihren Ausweis mit.',
          'mitbringen est séparable : la particule mit, détachée à la fin, garde son accent de mot ; ne l’avalez pas. L’accent principal de la phrase tombe sur AUSweis, composé accentué sur son premier mot.'),
        thorsten('q7', 'Ich verstehe die Rechnung nicht.',
          'verstehe : ver- reste léger, l’accent tombe sur -STE-. Rechnung : accent sur RECH, avec le ch de ich.'),
        kerstin('q8', 'Der Kühlschrank in der Küche ist kaputt.',
          'Kühlschrank : accent sur KÜHL, avec un ü long. kaputt est accentué sur la fin : ka-PUTT, avec un u bref.'),
      ],
      placements: [],
    },

    // 8 · Accent de phrase et mélodie
    {
      id: 'a2-x-pron-08', title: 'Accent de phrase et mélodie : mettre en relief, vérifier, demander poliment',
      tags: [laut('satzakzent'), laut('satzmelodie'), gram('demande-polie-koennte-waere'), thema('reisen')], difficulty: 3,
      estimatedMinutes: 10,
      lesson: { description: `Répondez aux questions sur l’accent de phrase et la mélodie, puis répétez les phrases à voix haute : écoutez chaque modèle autant de fois que nécessaire.

RAPPEL
• Dans une phrase, un mot porte l’accent principal : l’information nouvelle ou importante. Wann kommt der Zug? – Der Zug kommt um SIEben.
• Pour corriger ou opposer, on accentue les mots qui changent : Nicht am MONtag, am DIENStag!
• Question avec un mot en W : la voix descend à la fin. Question fermée (oui ou non) : elle monte.
• Pour vérifier ce qu’on a compris, on reprend le mot avec une voix qui monte nettement : Um acht?` },
      questions: [
        choice('q1', '« Wann kommt der Zug? – Der Zug kommt um sieben. » Pourquoi accentue-t-on sieben ?',
          [['C’est le dernier mot de la phrase'], ['C’est l’information demandée', true], ['C’est un nombre']],
          'sieben répond à la question wann : c’est l’information nouvelle, donc accentuée. Sa place en fin de phrase n’y est pour rien : dans « Um sieben kommt der Zug », l’accent reste sur sieben.'),
        choice('q2', 'Vous corrigez : « Nein, ich wohne in Köln, nicht in Bonn. » Quel mot porte l’accent principal ?', [['Köln', true], ['wohne'], ['nicht']],
          'On oppose deux villes : l’accent principal tombe sur Köln, le mot qui corrige l’information ; Bonn reçoit un second accent, plus faible. wohne et nicht restent sans accent.'),
        choice('q3', 'Vous vérifiez une heure entendue : « Um acht? » Que fait la voix à la fin ?', [['Elle descend'], ['Elle reste plate'], ['Elle monte nettement', true]],
          'Pour vérifier un mot entendu, on le reprend en question : la voix monte nettement, comme pour une question fermée. Si elle descendait, « Um acht. » sonnerait comme une affirmation.'),
        thorsten('q4', 'Wann fährt der nächste Bus?',
          'Question en W : la voix descend à la fin. L’accent principal tombe sur Bus, l’information qui compte. nächste : ä long et ch de ich.'),
        kerstin('q5', 'Haben Sie noch ein Zimmer frei?',
          'Question fermée : la voix monte sur frei. L’accent principal tombe sur ZIMmer ; z se dit « ts ».'),
        thorsten('q6', 'Ich komme nicht heute, ich komme morgen.',
          'On oppose deux jours : accentuez HEUte et MORgen. Les autres mots restent courts et légers.'),
        kerstin('q7', 'Könnten Sie mir bitte helfen?',
          'Demande polie : un ton doux et régulier, l’accent principal sur HELfen. Könnten : ö bref, le « eu » de « peur ».'),
        thorsten('q8', 'Um acht Uhr? Das ist zu früh für mich.',
          'Um acht Uhr? : vous vérifiez l’heure, la voix monte. Dans la phrase suivante, l’accent tombe sur FRÜH et la voix descend à la fin.',
          ['Um acht Uhr? Das ist zu früh für mich.', 'Um 8 Uhr? Das ist zu früh für mich.']),
      ],
      placements: [],
    },
  ],
  media: [
    mot('a2-x-pron-01-huette', 'Hütte', 'Mot à reconnaître : voyelle longue ou brève'),
    mot('a2-x-pron-01-rate', 'Rate', 'Mot à reconnaître : voyelle longue ou brève'),
    mot('a2-x-pron-02-muetter', 'die Mütter', 'Mot à compléter : singulier ou pluriel'),
    mot('a2-x-pron-02-tochter', 'die Tochter', 'Mot à compléter : singulier ou pluriel'),
    mot('a2-x-pron-03-bitter', 'bitter', 'Mot à reconnaître : fin en -e, -er ou -en'),
    mot('a2-x-pron-03-messer', 'Messer', 'Mot à reconnaître : fin en -e, -er ou -en'),
    mot('a2-x-pron-04-gelb', 'gelb', 'Mot à compléter : la consonne finale'),
    mot('a2-x-pron-05-pferd', 'Pferd', 'Mot à reconnaître : pf, f ou w'),
    mot('a2-x-pron-05-kurs', 'Kurs', 'Mot à reconnaître : s ou z en fin de mot'),
    mot('a2-x-pron-06-singen', 'singen', 'Mot à reconnaître : ng, nk ou n'),
    mot('a2-x-pron-06-bank', 'Bank', 'Mot à reconnaître : ng, nk ou nd'),
  ],
};

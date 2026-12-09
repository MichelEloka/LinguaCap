// Banque A1 · grammaire (lot R2, EVO-045) : 14 séries de 10 questions, une notion par série, dans l'ordre du cours A1
// (hallo, zahlen, kurs, alltag, arbeit, essen, freizeit, familie, stadt, transports). Chaque série commence par un rappel
// de la règle ; consignes, rappels et explications en français, sans marqueur. Exercices originaux.
import { choice, fill, gram, match, order, thema } from '../../lib.mjs';

export default {
  type: 'gram',
  objective: 'Consolider la grammaire du niveau A1 : verbes au présent, questions, articles et pluriel, pronoms, place du '
    + 'verbe, verbes séparables, prépositions de temps et de lieu, négation, accusatif, verbes de modalité, possessifs et '
    + 'impératif de politesse.',
  series: [
    // --- 01 · heißen, kommen, sein (a1-hallo) ------------------------------------------------------------------------
    {
      id: 'a1-x-gram-01', title: 'heißen, kommen, sein : se présenter', tags: [thema('hallo'), gram('heissen-kommen-sein')],
      difficulty: 1, estimatedMinutes: 8,
      lesson: { description: 'Choisissez ou écrivez la bonne forme du verbe.\n\n'
        + 'RAPPEL\n'
        + '• heißen : ich heiße, du heißt, er/sie heißt, wir heißen, ihr heißt, sie/Sie heißen.\n'
        + '• kommen : ich komme, du kommst, er/sie kommt, wir kommen, ihr kommt, sie/Sie kommen.\n'
        + '• sein est irrégulier : ich bin, du bist, er/sie ist, wir sind, ihr seid, sie/Sie sind.\n'
        + '• Avec Sie (vous de politesse), le verbe a la forme de l’infinitif : Wie heißen Sie? Woher kommen Sie?' },
      questions: [
        choice('q1', 'Guten Tag, ich … Aylin.', [['heiße', true], ['heißt'], ['heißen']],
          'Avec ich, le verbe se termine par -e : ich heiße. « heißt » va avec du, er ou sie ; « heißen » avec wir, sie (pluriel) ou Sie.'),
        choice('q2', 'Woher … ihr? — Wir kommen aus Spanien.', [['kommst'], ['komme'], ['kommt', true], ['kommen']],
          'ihr (vous, quand on tutoie plusieurs personnes) prend la terminaison -t : ihr kommt. « kommst » va avec du, « kommen » avec wir, sie ou Sie.'),
        choice('q3', 'Lena und Tom … Studenten.', [['ist'], ['sind', true], ['seid']],
          'Lena und Tom = sie (pluriel), donc sind. « seid » est la forme de ihr, « ist » celle d’une seule personne (er, sie).'),
        choice('q4', 'Frau Novak, … Sie Lehrerin?', [['Bist'], ['Ist'], ['Seid'], ['Sind', true]],
          'On vouvoie Frau Novak : Sie, avec la forme sind. Dans une question sans mot interrogatif, le verbe vient en premier : Sind Sie Lehrerin? « Bist » va avec du.'),
        fill('q5', 'Complétez avec heißen.', 'Hallo, ich [[1]] Mehmet. Und wie [[2]] du?', [['heiße'], ['heißt']],
          'ich heiße (terminaison -e). Avec du, on ajoute normalement -st, mais le radical se termine déjà par ß : on ajoute seulement -t, du heißt.'),
        fill('q6', 'Complétez avec kommen.', 'Sofia [[1]] aus Italien. Und woher [[2]] Sie, Herr Becker?', [['kommt'], ['kommen']],
          'Sofia = sie (une personne) : sie kommt. On vouvoie Herr Becker : Sie kommen, comme l’infinitif.'),
        fill('q7', 'Complétez avec sein.', 'Ich [[1]] Paul, und das [[2]] Nora. Wir [[3]] im Deutschkurs.', [['bin'], ['ist'], ['sind']],
          'sein est irrégulier : ich bin, das ist (une personne présentée), wir sind.'),
        order('q8', 'Remettez les mots dans l’ordre pour poser la question.', [['Woher', 'kommen', 'Sie,', 'Herr Becker?']],
          'Question avec un mot interrogatif : woher, puis le verbe (kommen), puis le sujet (Sie). Le nom de la personne vient à la fin, après une virgule.'),
        order('q9', 'Remettez les mots dans l’ordre. Commencez par « Das ».',
          [['Das', 'sind', 'Jonas', 'und', 'Mia', 'aus', 'Berlin.'], ['Das', 'sind', 'Mia', 'und', 'Jonas', 'aus', 'Berlin.']],
          'On présente deux personnes : Das sind… (pluriel), et non Das ist… Les deux prénoms peuvent venir dans un ordre ou dans l’autre.'),
        match('q10', 'Associez le pronom et la forme du verbe.',
          [['du', 'bist'], ['ihr', 'seid'], ['ich', 'heiße'], ['er', 'kommt'], ['wir', 'sind']],
          'du bist, ihr seid, wir sind (sein) ; ich heiße (heißen) ; er kommt (kommen).'),
      ],
    },
    // --- 02 · Questions avec un mot interrogatif (a1-hallo) ------------------------------------------------------------
    {
      id: 'a1-x-gram-02', title: 'Poser une question : wer, was, wo, woher, wie, wann', tags: [thema('hallo'), gram('w-fragen')],
      difficulty: 1, estimatedMinutes: 8,
      lesson: { description: 'Choisissez ou écrivez le mot interrogatif qui convient.\n\n'
        + 'RAPPEL\n'
        + '• wer = qui ; was = quoi, qu’est-ce que ; wie = comment ; wo = où (le lieu) ; woher = d’où (l’origine) ; '
        + 'wann = quand ; wie alt = quel âge ; wie viel = combien.\n'
        + '• Le verbe conjugué vient juste après le mot interrogatif, puis le sujet : Wo wohnst du? Wann beginnt der Kurs?\n'
        + '• Réponses : Wo? → In Berlin. Woher? → Aus Berlin.' },
      questions: [
        choice('q1', '… arbeitet Jonas? — In Köln.', [['Woher'], ['Wann'], ['Wo', true]],
          'La réponse est un lieu où l’on est (In Köln) : on demande avec wo. « Woher » demande l’origine (réponse avec aus), « wann » le moment.'),
        choice('q2', '… kommt Frau Yilmaz? — Aus Österreich.', [['Woher', true], ['Wo'], ['Wie']],
          'La réponse commence par aus (l’origine) : la question est woher. « Wo » demande le lieu où l’on est (réponse avec in).'),
        choice('q3', '… ist das? — Das ist Herr Klein, mein Kollege.', [['Was'], ['Wer', true], ['Wie'], ['Wo']],
          'On demande qui est une personne : wer. « Was » s’emploie pour une chose (Was ist das? — Das ist ein Buch.).'),
        choice('q4', '… beginnt der Deutschkurs? — Am Montag um neun Uhr.', [['Wo'], ['Wie'], ['Wer'], ['Wann', true]],
          'La réponse donne un jour et une heure : on demande le moment avec wann. « Wo » appellerait un lieu.'),
        choice('q5', '… ist das? — Das ist ein Wörterbuch.', [['Wer'], ['Was', true], ['Wann']],
          'La réponse est une chose (ein Wörterbuch) : was. « Wer » ne s’emploie que pour une personne.'),
        fill('q6', 'Complétez avec le mot interrogatif qui convient.', '[[1]] alt bist du? – Ich bin zwanzig.', [['Wie']],
          'Pour demander l’âge, on dit Wie alt bist du? (littéralement : comment vieux es-tu ?). On répond avec sein : Ich bin zwanzig.'),
        fill('q7', 'Complétez les deux questions.', '[[1]] heißen Sie? – Nora Klein. Und [[2]] wohnen Sie? – In Graz.', [['Wie'], ['wo']],
          'Wie heißen Sie? demande le nom. In Graz est un lieu où l’on est : wo wohnen Sie?'),
        fill('q8', 'Complétez la question.', '[[1]] kostet das Heft? – Zwei Euro.', [['Was', 'Wie viel']],
          'Pour un prix, on dit Was kostet…? ou Wie viel kostet…? Les deux sont justes. Le verbe (kostet) suit directement le mot interrogatif.'),
        order('q9', 'Remettez les mots dans l’ordre pour poser la question.', [['Wo', 'wohnen', 'Sie', 'jetzt?']],
          'Mot interrogatif (wo), verbe conjugué (wohnen), sujet (Sie), puis le reste (jetzt).'),
        match('q10', 'Associez chaque question à sa réponse.',
          [['Wer ist das?', 'Das ist Paul.'], ['Wo wohnst du?', 'In Bern.'], ['Woher kommst du?', 'Aus Polen.'],
            ['Wann kommst du?', 'Um acht Uhr.'], ['Wie geht’s?', 'Gut, danke!']],
          'wer → une personne ; wo → un lieu (in) ; woher → une origine (aus) ; wann → un moment ; Wie geht’s? → comment ça va.'),
      ],
    },
    // --- 03 · Présent des verbes réguliers et de haben (a1-zahlen) ---------------------------------------------------
    {
      id: 'a1-x-gram-03', title: 'Le présent : verbes réguliers et haben', tags: [thema('zahlen'), gram('present-verbes-reguliers-haben')],
      difficulty: 1, estimatedMinutes: 8,
      lesson: { description: 'Choisissez ou écrivez la forme du verbe au présent.\n\n'
        + 'RAPPEL\n'
        + '• Verbes réguliers : radical (infinitif sans -en) + terminaison : ich lerne, du lernst, er/sie/es lernt, wir lernen, '
        + 'ihr lernt, sie/Sie lernen.\n'
        + '• Radical en -t (arbeiten, kosten) : on ajoute un -e- devant -st et -t : du arbeitest, er arbeitet, es kostet.\n'
        + '• haben : ich habe, du hast, er/sie/es hat, wir haben, ihr habt, sie/Sie haben.\n'
        + '• Attention : l’âge se dit avec sein, pas avec haben : Ich bin 25 Jahre alt.' },
      questions: [
        choice('q1', 'Wir … in Hamburg. Und ihr?', [['wohnen', true], ['wohnt'], ['wohnst']],
          'Avec wir, la terminaison est -en : wir wohnen. « wohnt » va avec er, sie ou ihr ; « wohnst » avec du.'),
        choice('q2', 'Was … das Fahrrad? — Achtzig Euro.', [['kosten'], ['kostest'], ['kostet', true]],
          'Le sujet est das Fahrrad (= es) : es kostet. Le radical se termine par -t, d’où le -e- : kost-e-t. « kosten » s’emploie avec un pluriel (Was kosten die Hefte?).'),
        choice('q3', '… ihr heute Abend Zeit?', [['Hast'], ['Habt', true], ['Haben'], ['Hat']],
          'haben avec ihr : ihr habt. Dans une question sans mot interrogatif, le verbe vient en premier. « Hast » va avec du, « Hat » avec er ou sie.'),
        choice('q4', 'Mia … von neun bis fünf.', [['arbeiten'], ['arbeitest'], ['arbeit'], ['arbeitet', true]],
          'Mia = sie : sie arbeitet. Le radical arbeit- se termine par -t, on ajoute donc -e- avant la terminaison -t. « arbeit » n’existe pas comme forme conjuguée.'),
        choice('q5', 'Wie alt … du? — Ich bin neunzehn.', [['hast'], ['bist', true], ['ist']],
          'En allemand, on « est » âgé : Wie alt bist du? (sein). Le français « avoir 19 ans » pousse à choisir hast, mais c’est faux.'),
        fill('q6', 'Complétez avec lernen.', 'Wir [[1]] Deutsch. Und was [[2]] du?', [['lernen'], ['lernst']],
          'wir lernen (terminaison -en) ; du lernst (terminaison -st).'),
        fill('q7', 'Complétez avec arbeiten.', 'Du [[1]] in Zürich, und ihr [[2]] in Bern, oder?', [['arbeitest'], ['arbeitet']],
          'Radical en -t : on ajoute -e- devant les terminaisons -st et -t : du arbeitest, ihr arbeitet.'),
        fill('q8', 'Complétez avec haben.', 'Herr Klein, [[1]] Sie eine E-Mail-Adresse? – Ja, und ich [[2]] auch ein Handy.',
          [['haben'], ['habe']],
          'Avec Sie, la forme est celle de l’infinitif : haben Sie…? Avec ich : ich habe.'),
        order('q9', 'Remettez la question dans l’ordre.', [['Was', 'macht', 'ihr', 'heute?']],
          'Mot interrogatif (was), verbe (macht : machen avec ihr prend -t), sujet (ihr), puis heute.'),
        match('q10', 'Associez le sujet et la forme de haben.', [['ich', 'habe'], ['du', 'hast'], ['er', 'hat'], ['ihr', 'habt'], ['wir', 'haben']],
          'haben est presque régulier : seules les formes du et er/sie/es perdent le b (du hast, er hat).'),
      ],
    },
    // --- 04 · Articles, ein, kein et pluriel (a1-kurs) ---------------------------------------------------------------
    {
      id: 'a1-x-gram-04', title: 'der, die, das, ein, kein et le pluriel', tags: [thema('kurs'), gram('articles-ein-kein-pluriel')],
      difficulty: 1, estimatedMinutes: 9,
      lesson: { description: 'Choisissez ou écrivez l’article ou le pluriel qui convient.\n\n'
        + 'RAPPEL\n'
        + '• Chaque nom a un genre : der (masculin), die (féminin), das (neutre). Au pluriel, l’article est toujours die.\n'
        + '• Article indéfini : ein (masculin et neutre), eine (féminin) ; pas d’article indéfini au pluriel.\n'
        + '• Négation d’un nom : kein (masculin et neutre), keine (féminin et pluriel).\n'
        + '• Apprenez chaque nom avec son article et son pluriel : der Stuhl, die Stühle ; die Lampe, die Lampen ; '
        + 'das Buch, die Bücher ; das Fenster, die Fenster.' },
      questions: [
        choice('q1', '… Tür ist offen.', [['Der'], ['Das'], ['Die', true]],
          'Tür est féminin : die Tür. Le genre allemand ne suit pas toujours le français : à apprendre avec chaque nom.'),
        choice('q2', 'Was ist das? — Das ist … Kuli.', [['eine'], ['ein', true], ['einen']],
          'Kuli est masculin (der Kuli) : ein Kuli. Après « Das ist », on emploie le nominatif ; « einen » est une forme de l’accusatif.'),
        choice('q3', 'Das sind … Hefte, das sind Bücher.', [['keine', true], ['kein'], ['nicht'], ['keinen']],
          'Hefte est un pluriel : la négation d’un nom au pluriel est keine. « kein » va avec un nom masculin ou neutre au singulier.'),
        choice('q4', 'Quel est le pluriel de « die Lampe » ?', [['die Lampe'], ['die Lampes'], ['die Lampens'], ['die Lampen', true]],
          'Les noms féminins en -e prennent presque toujours -n au pluriel : die Lampe, die Lampen. Le -s est rare en allemand.'),
        choice('q5', '… Uhr ist kaputt.', [['Der'], ['Die', true], ['Das']],
          'Uhr est féminin : die Uhr, comme die Tür et die Tafel.'),
        fill('q6', 'Complétez avec der, die ou das.', '[[1]] Heft ist blau, [[2]] Kuli ist rot und [[3]] Tasche ist schwarz.',
          [['Das'], ['der'], ['die']],
          'das Heft (neutre), der Kuli (masculin), die Tasche (féminin).'),
        fill('q7', 'Complétez avec ein ou eine.', 'Das ist [[1]] Uhr und das ist [[2]] Handy.', [['eine'], ['ein']],
          'die Uhr → eine Uhr ; das Handy → ein Handy (neutre, comme le masculin).'),
        fill('q8', 'Mettez les noms entre parenthèses au pluriel.', 'Ich brauche zwei [[1]] (das Heft) und drei [[2]] (der Bleistift).',
          [['Hefte'], ['Bleistifte']],
          'das Heft → die Hefte ; der Bleistift → die Bleistifte : ces deux noms prennent -e au pluriel.'),
        match('q9', 'Associez chaque nom à son pluriel.',
          [['das Wörterbuch', 'die Wörterbücher'], ['der Kuli', 'die Kulis'], ['die Tür', 'die Türen'], ['das Handy', 'die Handys'],
            ['der Tisch', 'die Tische']],
          'Plusieurs pluriels : -er avec tréma (Wörterbücher), -s pour des mots courts ou étrangers (Kulis, Handys), -en (Türen), -e (Tische).'),
        order('q10', 'Remettez les mots dans l’ordre : ce n’est pas un cahier, c’est un livre.',
          [['Das', 'ist', 'kein', 'Heft,', 'das', 'ist', 'ein', 'Buch.']],
          'Das ist kein Heft (négation de ein Heft : kein), das ist ein Buch. Heft et Buch sont neutres : ein, kein.'),
      ],
    },
    // --- 05 · Pronoms personnels (a1-kurs) ------------------------------------------------------------------------------
    {
      id: 'a1-x-gram-05', title: 'Les pronoms : er, sie, es et du, ihr, Sie', tags: [thema('kurs'), gram('pronoms-personnels')],
      difficulty: 1, estimatedMinutes: 8,
      lesson: { description: 'Choisissez ou écrivez le pronom qui convient.\n\n'
        + 'RAPPEL\n'
        + '• Pronoms sujets : ich, du, er, sie, es, wir, ihr, sie (ils, elles), Sie (vous de politesse).\n'
        + '• Pour remplacer un nom, le pronom suit le genre allemand : der Tisch → er ; die Lampe → sie ; das Buch → es ; '
        + 'die Bücher → sie.\n'
        + '• du : une personne que l’on tutoie ; ihr : plusieurs personnes que l’on tutoie ; Sie : une ou plusieurs personnes '
        + 'que l’on vouvoie.' },
      questions: [
        choice('q1', 'Wo ist der Kuli? — … ist hier.', [['Sie'], ['Es'], ['Er', true]],
          'der Kuli est masculin : on le remplace par er, même pour un objet. « es » remplace un nom neutre.'),
        choice('q2', 'Ist das Fenster offen? — Ja, … ist offen.', [['es', true], ['er'], ['sie']],
          'das Fenster est neutre : es. En français, on dirait « elle » (la fenêtre), mais c’est le genre allemand qui compte.'),
        choice('q3', 'Wie ist die Lampe? — … ist neu.', [['Er'], ['Sie', true], ['Es']],
          'die Lampe est féminin : sie. Le verbe ist montre qu’il s’agit d’un singulier.'),
        choice('q4', 'Wie teuer sind die Bücher? — … kosten zwanzig Euro.', [['Er'], ['Es'], ['Ihr'], ['Sie', true]],
          'die Bücher est un pluriel : sie (ils), avec le verbe kosten. « Ihr » s’adresse à des personnes que l’on tutoie.'),
        choice('q5', 'Frau Novak, woher kommen …?', [['du'], ['ihr'], ['Sie', true]],
          'On vouvoie Frau Novak : Sie, avec une majuscule. « du » sert à tutoyer une seule personne.'),
        fill('q6', 'Complétez avec er ou sie.', 'Das ist Jonas. [[1]] kommt aus Bremen. Und das ist Lisa. [[2]] kommt aus Linz.',
          [['Er'], ['Sie']],
          'Jonas → er (un homme) ; Lisa → sie (une femme). Le verbe kommt est le même pour er et sie.'),
        fill('q7', 'Complétez avec er, sie ou es.', 'Der Kurs ist gut, aber [[1]] ist teuer. Das Wörterbuch ist neu, und [[2]] ist sehr gut.',
          [['er'], ['es']],
          'der Kurs → er ; das Wörterbuch → es. On reprend le nom par le pronom de son genre.'),
        fill('q8', 'Vous parlez à deux amis. Complétez avec le pronom.', 'Lea und Ben, wo wohnt [[1]]? – [[2]] wohnen in Kiel.',
          [['ihr'], ['Wir']],
          'On tutoie deux personnes : ihr (wo wohnt ihr?). Elles répondent pour elles deux : wir wohnen.'),
        match('q9', 'Associez chaque pronom à son sens.',
          [['du', 'tu'], ['ihr', 'vous (des amis)'], ['Sie', 'vous (politesse)'], ['wir', 'nous'], ['sie (pluriel)', 'ils, elles']],
          'ihr = vous quand on tutoie chaque personne ; Sie = vous de politesse, pour une ou plusieurs personnes.'),
        order('q10', 'Remettez les mots dans l’ordre pour poser la question à votre professeure.', [['Haben', 'Sie', 'heute', 'Zeit?']],
          'On vouvoie la professeure : Sie. Question sans mot interrogatif : le verbe en premier (Haben), puis le sujet (Sie).'),
      ],
    },
    // --- 06 · Place du verbe (a1-alltag) ------------------------------------------------------------------------------
    {
      id: 'a1-x-gram-06', title: 'La place du verbe : 2e position et questions', tags: [thema('alltag'), gram('place-du-verbe')],
      difficulty: 2, estimatedMinutes: 9,
      lesson: { description: 'Choisissez la phrase correcte ou remettez les mots dans l’ordre.\n\n'
        + 'RAPPEL\n'
        + '• Dans une phrase déclarative, le verbe conjugué est toujours en 2e position. Si la phrase commence par un autre '
        + 'élément (une heure, un jour, un lieu…), le sujet vient juste après le verbe : Ich frühstücke um sieben. → Um sieben '
        + 'frühstücke ich.\n'
        + '• Question avec un mot interrogatif : mot interrogatif + verbe + sujet (Wann kommst du?).\n'
        + '• Question fermée (réponse oui ou non) : le verbe en 1re position (Kommst du morgen?).\n'
        + '• und, aber, oder ne comptent pas : Ich arbeite heute, aber am Abend habe ich Zeit.' },
      questions: [
        choice('q1', 'Choisissez la phrase correcte.', [['Am Abend ich koche Nudeln.'], ['Am Abend koche ich Nudeln.', true], ['Am Abend koche Nudeln ich.']],
          'La phrase commence par Am Abend (1re position) : le verbe koche vient en 2e position, puis le sujet ich.'),
        choice('q2', 'Choisissez la question correcte (réponse oui ou non).',
          [['Hast du heute Zeit?', true], ['Hast heute du Zeit?'], ['Du heute hast Zeit?'], ['Heute du hast Zeit?']],
          'Question fermée : le verbe en 1re position, le sujet juste après : Hast du heute Zeit? Le sujet ne se sépare pas du verbe.'),
        choice('q3', 'Complétez : « Am Wochenende … »', [['ich schlafe lange.'], ['lange ich schlafe.'], ['schlafe lange ich.'], ['schlafe ich lange.', true]],
          'Am Wochenende occupe la 1re position : verbe (schlafe), puis sujet (ich), puis le reste (lange).'),
        choice('q4', 'Choisissez la phrase correcte.',
          [['Ich arbeite heute, aber am Abend ich habe Zeit.'], ['Ich arbeite heute, aber habe ich am Abend Zeit.'],
            ['Ich arbeite heute, aber am Abend habe ich Zeit.', true]],
          'aber ne compte pas comme une position : am Abend est en 1re position, habe en 2e, puis ich. Après aber, le verbe ne vient pas directement.'),
        fill('q5', 'Complétez avec frühstücken et ich : le verbe, puis le sujet.', 'Um sieben Uhr [[1]] [[2]].', [['frühstücke'], ['ich']],
          'Um sieben Uhr est en 1re position : le verbe (frühstücke) en 2e, puis le sujet (ich).'),
        fill('q6', 'Complétez la question avec kommen et du.', '[[1]] [[2]] heute Abend? – Ja, gern!', [['Kommst'], ['du']],
          'Réponse oui ou non : le verbe vient en premier (Kommst), puis le sujet (du).'),
        order('q7', 'Remettez les mots dans l’ordre. Commencez par « Am Sonntag ».', [['Am Sonntag', 'kocht', 'Paul', 'für', 'die', 'Familie.']],
          'Am Sonntag (1re position), kocht (verbe en 2e position), Paul (sujet), puis für die Familie.'),
        order('q8', 'Remettez la question dans l’ordre.', [['Wann', 'geht', 'ihr', 'ins Bett?']],
          'Mot interrogatif (wann), verbe (geht), sujet (ihr), puis le complément (ins Bett).'),
        order('q9', 'Remettez les mots dans l’ordre. Commencez par « Heute ».', [['Heute', 'arbeitet', 'Frau Roth', 'bis', 'fünf Uhr.']],
          'Heute en 1re position : le verbe arbeitet en 2e, le sujet Frau Roth en 3e, puis bis fünf Uhr.'),
        match('q10', 'Associez chaque début de phrase à sa fin.',
          [['Um acht Uhr', 'frühstücke ich.'], ['Ich frühstücke', 'um acht Uhr.'], ['Wann', 'frühstückst du?'], ['Frühstückst', 'du auch um acht?']],
          'Le verbe conjugué est toujours en 2e position (Um acht Uhr frühstücke ich), sauf dans la question fermée, où il est en 1re (Frühstückst du…?).'),
      ],
    },
    // --- 07 · Verbes séparables (a1-alltag) -------------------------------------------------------------------------
    {
      id: 'a1-x-gram-07', title: 'Les verbes séparables : aufstehen, einkaufen, anrufen', tags: [thema('alltag'), gram('verbes-separables')],
      difficulty: 2, estimatedMinutes: 9,
      lesson: { description: 'Choisissez, complétez ou remettez dans l’ordre.\n\n'
        + 'RAPPEL\n'
        + '• Un verbe séparable a un préfixe accentué : aufstehen, aufwachen, anfangen, einkaufen, anrufen, fernsehen, mitbringen.\n'
        + '• Au présent, le verbe conjugué est en 2e position et le préfixe va à la fin de la phrase : Ich stehe um sieben auf. '
        + 'Wann rufst du Lea an?\n'
        + '• La base se conjugue comme le verbe simple : fangen → er fängt … an ; sehen → du siehst … fern.' },
      questions: [
        choice('q1', 'Ich … jeden Tag um halb sieben auf.', [['stehe', true], ['aufstehe'], ['stehen']],
          'aufstehen est séparable : le verbe conjugué stehe est en 2e position et auf va à la fin. « aufstehe » réunit à tort le préfixe et le verbe.'),
        choice('q2', 'Die Arbeit … um acht Uhr an.', [['fangt'], ['fängst'], ['fängt', true], ['anfängt']],
          'anfangen : er/sie/es fängt … an (a devient ä avec du et er/sie/es). « anfängt » garde le préfixe collé, ce qui est faux ici.'),
        choice('q3', 'Choisissez la phrase correcte.',
          [['Am Samstag ich kaufe ein.'], ['Am Samstag einkaufe ich.'], ['Am Samstag kaufe ein ich.'], ['Am Samstag kaufe ich ein.', true]],
          'Am Samstag (1re position), kaufe (2e position), ich (sujet), et le préfixe ein à la fin.'),
        choice('q4', 'Tom … am Abend oft fern.', [['seht'], ['sieht', true], ['siehst']],
          'fernsehen : er sieht … fern (e devient ie avec du et er/sie/es). « siehst » va avec du, « seht » avec ihr.'),
        fill('q5', 'Complétez avec anrufen : le verbe, puis le préfixe.', 'Heute Abend [[1]] ich Jonas [[2]].', [['rufe'], ['an']],
          'Heute Abend en 1re position : rufe (2e position), ich, Jonas, puis le préfixe an à la fin.'),
        fill('q6', 'Complétez avec einkaufen.', 'Wann [[1]] du [[2]]? – Am Freitag.', [['kaufst'], ['ein']],
          'Dans la question aussi, le préfixe va à la fin : Wann kaufst du ein?'),
        fill('q7', 'Complétez avec mitbringen.', 'Wir [[1]] Kuchen [[2]]. Und was [[3]] ihr [[4]]?', [['bringen'], ['mit'], ['bringt'], ['mit']],
          'mitbringen se sépare : wir bringen … mit, ihr bringt … mit. Le préfixe mit se place à la fin de chaque phrase.'),
        order('q8', 'Remettez les mots dans l’ordre. Commencez par « Um sieben ».', [['Um sieben', 'wacht', 'Clara', 'auf.']],
          'aufwachen : wacht en 2e position, le sujet Clara, puis le préfixe auf à la fin.'),
        order('q9', 'Remettez la question dans l’ordre.', [['Wann', 'stehst', 'du', 'am Sonntag', 'auf?']],
          'Wann + verbe (stehst) + sujet (du) + complément (am Sonntag) + préfixe à la fin (auf).'),
        match('q10', 'Associez chaque phrase à l’infinitif de son verbe.',
          [['Er sieht am Abend fern.', 'fernsehen'], ['Wir kaufen heute ein.', 'einkaufen'], ['Ich rufe Lisa an.', 'anrufen'],
            ['Der Kurs fängt um neun an.', 'anfangen'], ['Du stehst früh auf.', 'aufstehen']],
          'Pour retrouver l’infinitif, on recolle le préfixe de la fin de la phrase devant le verbe : sieht … fern → fernsehen.'),
      ],
    },
    // --- 08 · Prépositions de temps (a1-arbeit) -------------------------------------------------------------------
    {
      id: 'a1-x-gram-08', title: 'Dire quand : am, um, im, von … bis', tags: [thema('arbeit'), gram('praepositionen-zeit')],
      difficulty: 2, estimatedMinutes: 8,
      lesson: { description: 'Complétez avec la préposition de temps qui convient.\n\n'
        + 'RAPPEL\n'
        + '• um + heure : um acht Uhr, um halb neun.\n'
        + '• am + jour ou moment de la journée : am Montag, am Wochenende, am Abend (mais : in der Nacht).\n'
        + '• im + mois ou saison : im Mai, im Sommer.\n'
        + '• von … bis … : du début à la fin : von neun bis fünf Uhr, von Montag bis Freitag.' },
      questions: [
        choice('q1', 'Ich arbeite … Montag bis Freitag.', [['am'], ['von', true], ['um']],
          'Une durée du début à la fin : von Montag bis Freitag. « am » s’emploie pour un seul jour (am Montag).'),
        choice('q2', 'Der Termin ist … zehn Uhr.', [['am'], ['im'], ['um', true]],
          'Devant une heure, on emploie um : um zehn Uhr. « am » va devant un jour, « im » devant un mois ou une saison.'),
        choice('q3', 'Lena hat … August Geburtstag.', [['im', true], ['am'], ['um']],
          'Devant un mois, on emploie im : im August. « am » s’emploie devant un jour ou une date (am 3. August).'),
        choice('q4', 'Herr Roth arbeitet … Abend im Kino.', [['im'], ['um'], ['an'], ['am', true]],
          'Moment de la journée : am Abend (am = an + dem). Exception à retenir : in der Nacht.'),
        choice('q5', 'Der Kurs ist … neun … elf Uhr.', [['von … bis', true], ['am … um'], ['um … am']],
          'Début et fin d’une durée : von neun bis elf Uhr. « am » ne va jamais devant une heure.'),
        fill('q6', 'Complétez avec am ou um.', 'Wir treffen uns [[1]] Samstag [[2]] drei Uhr.', [['am'], ['um']],
          'am + jour (am Samstag), um + heure (um drei Uhr). On dit d’abord le jour, puis l’heure.'),
        fill('q7', 'Complétez avec von, bis ou am.', 'Die Bibliothek ist [[1]] acht [[2]] zwanzig Uhr offen, aber [[3]] Sonntag nicht.',
          [['von'], ['bis'], ['am']],
          'Horaires d’ouverture : von acht bis zwanzig Uhr. Pour un jour : am Sonntag.'),
        fill('q8', 'Complétez avec im ou am.', '[[1]] Winter ist es kalt. [[2]] Abend trinke ich gern Tee.', [['Im'], ['Am']],
          'Saison : im Winter. Moment de la journée : am Abend.'),
        order('q9', 'Remettez les mots dans l’ordre. Commencez par « Am Dienstag ».', [['Am Dienstag', 'arbeitet', 'Mehmet', 'von acht', 'bis vier.']],
          'Am Dienstag (1re position), le verbe arbeitet (2e position), le sujet Mehmet, puis la durée von acht bis vier.'),
        match('q10', 'Associez chaque préposition à la suite qui convient.',
          [['um', 'halb drei'], ['am', 'Mittwoch'], ['im', 'Oktober'], ['von Montag', 'bis Freitag'], ['in der', 'Nacht']],
          'um + heure, am + jour, im + mois, von … bis pour une durée, et l’exception in der Nacht.'),
      ],
    },
    // --- 09 · Négation nicht / kein (a1-essen) ---------------------------------------------------------------------
    {
      id: 'a1-x-gram-09', title: 'La négation : nicht ou kein', tags: [thema('essen'), gram('negation-nicht-kein')],
      difficulty: 2, estimatedMinutes: 9,
      lesson: { description: 'Choisissez ou écrivez nicht ou kein à la bonne forme.\n\n'
        + 'RAPPEL\n'
        + '• kein nie un nom employé avec ein ou sans article. Il se termine comme ein : kein Tee, keine Milch, kein Brot, '
        + 'keine Äpfel (pluriel) ; keinen Kaffee (masculin à l’accusatif).\n'
        + '• nicht nie le reste : un verbe, un adjectif, un adverbe (gern, heute) ou un nom avec der, die, das : '
        + 'Ich trinke nicht gern Kaffee. Das Brot ist nicht teuer.\n'
        + '• Quand il nie toute la phrase, nicht se place à la fin : Ich komme heute nicht.' },
      questions: [
        choice('q1', 'Ich esse … Fleisch, nur Gemüse.', [['nicht'], ['keine'], ['kein', true]],
          'Fleisch est un nom sans article : on le nie avec kein. Il est neutre (das Fleisch) : kein Fleisch. « nicht » ne nie pas un nom sans article.'),
        choice('q2', 'Die Suppe ist … warm.', [['keine'], ['nicht', true], ['kein']],
          'warm est un adjectif : on le nie avec nicht. kein ne s’emploie que devant un nom.'),
        choice('q3', 'Hast du Zeit? — Nein, heute habe ich … Zeit.', [['keine', true], ['nicht'], ['kein'], ['keinen']],
          'Zeit est un nom féminin sans article (die Zeit) : keine Zeit. « kein » serait la forme du masculin ou du neutre.'),
        choice('q4', 'Kommst du heute? — Nein, ich komme heute …', [['kein'], ['keine'], ['keinen'], ['nicht', true]],
          'On nie le verbe (je ne viens pas) : nicht, à la fin de la phrase. Il n’y a pas de nom à nier, donc pas de kein.'),
        fill('q5', 'Complétez avec kein à la bonne forme.', 'Wir haben [[1]] Käse und [[2]] Eier mehr.', [['keinen'], ['keine']],
          'der Käse, masculin, complément de haben (accusatif) : keinen Käse. die Eier, pluriel : keine Eier.'),
        fill('q6', 'Complétez avec nicht ou kein à la bonne forme.', 'Ich trinke [[1]] gern Milch. Ich möchte [[2]] Saft, nur Wasser.',
          [['nicht'], ['keinen']],
          'gern se nie avec nicht. Saft est un nom masculin sans article, complément de möchte (accusatif) : keinen Saft.'),
        fill('q7', 'Complétez avec nicht ou kein à la bonne forme.', 'Das ist [[1]] Tee, das ist Kaffee. Und der Kaffee ist [[2]] teuer.',
          [['kein'], ['nicht']],
          'der Tee, après « Das ist » (nominatif) : kein Tee. teuer est un adjectif : nicht teuer.'),
        order('q8', 'Remettez les mots dans l’ordre : Samir ne mange pas de poisson. Commencez par « Samir ».', [['Samir', 'isst', 'keinen', 'Fisch.']],
          'Fisch est un nom sans article : keinen Fisch (masculin, accusatif). kein se place juste devant le nom.'),
        order('q9', 'Remettez les mots dans l’ordre : nous n’aimons pas cuisiner. Commencez par « Wir ».', [['Wir', 'kochen', 'nicht', 'gern.']],
          'On nie gern (aimer faire) : nicht gern, après le verbe conjugué.'),
        match('q10', 'Associez chaque phrase à sa négation.',
          [['Ich habe einen Apfel.', 'Ich habe keinen Apfel.'], ['Das ist eine Tomate.', 'Das ist keine Tomate.'],
            ['Ich trinke gern Tee.', 'Ich trinke nicht gern Tee.'], ['Das Brot ist teuer.', 'Das Brot ist nicht teuer.'],
            ['Wir haben Milch.', 'Wir haben keine Milch.']],
          'einen → keinen, eine → keine ; un nom sans article → kein + terminaison (keine Milch) ; gern et un adjectif → nicht.'),
      ],
    },
    // --- 10 · es gibt, kein et l'accusatif (a1-essen, a1-stadt) -----------------------------------------------------
    {
      id: 'a1-x-gram-10', title: 'L’accusatif : einen, eine, ein après es gibt et haben', tags: [thema('stadt'), gram('es-gibt-kein-accusatif')],
      difficulty: 3, estimatedMinutes: 10,
      lesson: { description: 'Choisissez ou écrivez l’article à l’accusatif.\n\n'
        + 'RAPPEL\n'
        + '• Après es gibt, haben, möchten, brauchen, suchen, kaufen, nehmen…, le nom complément est à l’accusatif.\n'
        + '• Seul le masculin change : der → den, ein → einen, kein → keinen. Féminin, neutre et pluriel ne changent pas : '
        + 'eine Küche, ein Bad, zwei Zimmer.\n'
        + '• Exemple : Im Zimmer gibt es einen Tisch, eine Lampe und ein Bett, aber keinen Schrank.' },
      questions: [
        choice('q1', 'Im Zimmer gibt es … Schreibtisch.', [['ein'], ['einen', true], ['eine']],
          'der Schreibtisch est masculin ; après es gibt, il est à l’accusatif : einen Schreibtisch. « ein » serait juste pour un nom neutre.'),
        choice('q2', 'Ich suche … Wohnung in Köln.', [['eine', true], ['einen'], ['ein']],
          'die Wohnung est féminin : à l’accusatif, l’article ne change pas, eine Wohnung. Seul le masculin prend -en.'),
        choice('q3', 'Brauchst du … Kuli? — Ja, danke!', [['eine'], ['ein'], ['einen', true]],
          'der Kuli est masculin, complément de brauchen : einen Kuli. « ein » est la forme du nominatif (Das ist ein Kuli).'),
        choice('q4', 'Wir nehmen … Bus um acht.', [['der'], ['dem'], ['die'], ['den', true]],
          'der Bus, complément de nehmen : à l’accusatif, der devient den. « dem » est une forme du datif (mit dem Bus).'),
        fill('q5', 'Complétez avec einen, eine ou ein.', 'Im Zimmer gibt es [[1]] Bett, [[2]] Tisch und [[3]] Lampe.', [['ein'], ['einen'], ['eine']],
          'das Bett → ein Bett (neutre, inchangé) ; der Tisch → einen Tisch (masculin) ; die Lampe → eine Lampe (féminin, inchangé).'),
        fill('q6', 'Complétez avec keinen ou keine.', 'Hier gibt es [[1]] Supermarkt und [[2]] Apotheke.', [['keinen'], ['keine']],
          'der Supermarkt → keinen Supermarkt (masculin à l’accusatif) ; die Apotheke → keine Apotheke.'),
        fill('q7', 'Complétez la commande avec einen ou ein.', 'Ich möchte [[1]] Saft und [[2]] Brötchen, bitte.', [['einen'], ['ein']],
          'der Saft → einen Saft ; das Brötchen → ein Brötchen. Après möchten, le complément est à l’accusatif.'),
        order('q8', 'Remettez les mots dans l’ordre. Commencez par « In der Stadt ».', [['In der Stadt', 'gibt', 'es', 'einen', 'Bahnhof.']],
          'In der Stadt (1re position), gibt (2e position), es, puis le complément à l’accusatif : einen Bahnhof.'),
        order('q9', 'Remettez les mots dans l’ordre. Commencez par « Ich ».', [['Ich', 'kaufe', 'einen', 'Tisch', 'und', 'eine', 'Lampe.']],
          'der Tisch → einen Tisch ; die Lampe → eine Lampe. Les deux noms sont compléments de kaufen (accusatif).'),
        match('q10', 'Associez chaque nom à la forme qui suit « Ich habe … ».',
          [['der Kuli', 'einen Kuli'], ['die Tasche', 'eine Tasche'], ['das Handy', 'ein Handy'], ['die Hefte', 'zwei Hefte']],
          'Après haben : einen pour le masculin, eine pour le féminin, ein pour le neutre ; au pluriel, pas d’article indéfini.'),
      ],
    },
    // --- 11 · können, wollen, möchten (a1-freizeit) ----------------------------------------------------------------
    {
      id: 'a1-x-gram-11', title: 'können, wollen, möchten', tags: [thema('freizeit'), gram('koennen-wollen')],
      difficulty: 2, estimatedMinutes: 9,
      lesson: { description: 'Choisissez ou écrivez la forme du verbe de modalité.\n\n'
        + 'RAPPEL\n'
        + '• können (pouvoir, savoir faire) : ich kann, du kannst, er/sie kann, wir können, ihr könnt, sie/Sie können.\n'
        + '• wollen (vouloir) : ich will, du willst, er/sie will, wir wollen, ihr wollt, sie/Sie wollen.\n'
        + '• möchten (aimer, vouloir poliment) : ich möchte, du möchtest, er/sie möchte, wir möchten, ihr möchtet, sie/Sie möchten.\n'
        + '• Avec ich et er/sie, pas de terminaison : ich kann, er will. Le deuxième verbe va à la fin, à l’infinitif : '
        + 'Ich kann gut schwimmen.' },
      questions: [
        choice('q1', 'Mia … sehr gut schwimmen.', [['kannst'], ['kann', true], ['können']],
          'Mia = sie : sie kann, sans terminaison (comme ich kann). « kannst » va avec du.'),
        choice('q2', '… ihr am Samstag ins Kino gehen?', [['Willst'], ['Wollen'], ['Wollt', true]],
          'wollen avec ihr : ihr wollt. « Willst » va avec du, « Wollen » avec wir, sie ou Sie.'),
        choice('q3', 'Ich … einen Tee, bitte.', [['möchte', true], ['möchtest'], ['möchten']],
          'ich möchte : forme polie pour commander. « möchtest » va avec du.'),
        choice('q4', 'Choisissez la phrase correcte.',
          [['Wir können heute spielen Tennis.'], ['Wir heute können Tennis spielen.'], ['Wir können spielen heute Tennis.'],
            ['Wir können heute Tennis spielen.', true]],
          'Le verbe de modalité (können) est en 2e position et l’infinitif (spielen) va tout à la fin de la phrase.'),
        fill('q5', 'Complétez avec können.', '[[1]] du Klavier spielen? – Nein, aber ich [[2]] gut tanzen.', [['Kannst'], ['kann']],
          'du kannst (question : le verbe en premier) ; ich kann, sans terminaison.'),
        fill('q6', 'Complétez avec wollen.', 'Lukas [[1]] Rad fahren, aber wir [[2]] lieber schwimmen gehen.', [['will'], ['wollen']],
          'Lukas = er : er will (sans terminaison). wir wollen. Les infinitifs (fahren, gehen) restent à la fin.'),
        fill('q7', 'Complétez avec möchten.', 'Was [[1]] Sie trinken? – Ich [[2]] ein Wasser, bitte.', [['möchten'], ['möchte']],
          'Sie möchten (comme l’infinitif) ; ich möchte.'),
        order('q8', 'Remettez les mots dans l’ordre. Commencez par « Am Sonntag ».',
          [['Am Sonntag', 'will', 'Nora', 'im Park', 'spazieren gehen.']],
          'Am Sonntag (1re position), will (2e position), Nora (sujet), im Park, et l’infinitif spazieren gehen à la fin.'),
        order('q9', 'Remettez la question dans l’ordre.', [['Kannst', 'du', 'morgen um zehn', 'kommen?']],
          'Question fermée : le verbe de modalité en premier (Kannst), le sujet (du), le moment, puis l’infinitif (kommen) à la fin.'),
        match('q10', 'Associez chaque phrase à son sens.',
          [['Ich kann schwimmen.', 'Je sais nager.'], ['Ich will schwimmen.', 'Je veux nager.'],
            ['Ich möchte schwimmen.', 'J’aimerais nager.'], ['Ich schwimme gern.', 'J’aime nager.']],
          'können : capacité ; wollen : volonté ; möchten : souhait poli ; gern + verbe : ce que l’on aime faire.'),
      ],
    },
    // --- 12 · Possessifs (a1-familie) ------------------------------------------------------------------------------
    {
      id: 'a1-x-gram-12', title: 'Les possessifs : mein, dein, sein, ihr…', tags: [thema('familie'), gram('possessivartikel')],
      difficulty: 3, estimatedMinutes: 10,
      lesson: { description: 'Choisissez ou écrivez le possessif qui convient.\n\n'
        + 'RAPPEL\n'
        + '• ich → mein, du → dein, er → sein, sie (elle) → ihr, wir → unser, ihr → euer, sie (ils) → ihr, Sie → Ihr.\n'
        + '• Le possessif se termine comme ein : mein Vater, meine Mutter, mein Kind, meine Eltern (pluriel).\n'
        + '• À l’accusatif, seul le masculin change : Ich besuche meinen Bruder.\n'
        + '• sein = son, sa (à lui) ; ihr = son, sa (à elle) : Paul und seine Schwester ; Lea und ihr Bruder.\n'
        + '• euer perd son e devant une terminaison : eure Tochter.' },
      questions: [
        choice('q1', 'Das ist Jonas und das ist … Schwester Lina.', [['ihre'], ['seine', true], ['sein']],
          'La sœur de Jonas (un homme) : sein ; Schwester est féminin, donc seine. « ihre » renverrait à une femme.'),
        choice('q2', 'Frau Berger, ist das … Tasche?', [['Ihre', true], ['deine'], ['Ihr']],
          'On vouvoie Frau Berger : Ihr, avec une majuscule ; Tasche est féminin, donc Ihre. « deine » s’emploie quand on tutoie.'),
        choice('q3', 'Wir besuchen am Sonntag … Großeltern.', [['unseren'], ['unser'], ['unsere', true]],
          'Großeltern est un pluriel : unsere (comme meine Eltern). « unseren » serait l’accusatif d’un nom masculin singulier.'),
        choice('q4', 'Ich rufe heute … Vater an.', [['mein'], ['meine'], ['meiner'], ['meinen', true]],
          'der Vater est masculin, complément d’anrufen (accusatif) : meinen Vater. « mein » est la forme du nominatif (Das ist mein Vater).'),
        fill('q5', 'Complétez avec mein ou meine.', '[[1]] Bruder heißt Ali und [[2]] Schwester heißt Rana. [[3]] Eltern wohnen in Kassel.',
          [['Mein'], ['meine'], ['Meine']],
          'der Bruder → mein Bruder ; die Schwester → meine Schwester ; die Eltern (pluriel) → meine Eltern.'),
        fill('q6', 'Complétez avec sein ou ihr à la bonne forme.', 'Nina feiert [[1]] Geburtstag. Ihr Freund Leon bringt [[2]] Gitarre mit.',
          [['ihren'], ['seine']],
          'L’anniversaire de Nina (une femme) : ihr ; der Geburtstag, complément de feiern : ihren. La guitare de Leon : sein ; die Gitarre : seine.'),
        fill('q7', 'Complétez avec euer ou dein à la bonne forme.',
          'Max und Ida, wo wohnen [[1]] Großeltern? – In Rostock. Und Tim, wo wohnt [[2]] Tante?', [['eure'], ['deine']],
          'On tutoie Max et Ida : euer, qui perd son e : eure Großeltern (pluriel). On tutoie Tim : dein ; die Tante → deine Tante.'),
        order('q8', 'Remettez les mots dans l’ordre. Commencez par « Am Samstag ».', [['Am Samstag', 'besucht', 'Elif', 'ihren', 'Onkel.']],
          'Le possessif d’Elif (une femme) est ihr ; der Onkel, complément de besuchen, est à l’accusatif : ihren Onkel.'),
        order('q9', 'Remettez la question dans l’ordre.', [['Wie alt', 'ist', 'Ihr', 'Sohn,', 'Herr Lang?']],
          'Wie alt + verbe (ist) + sujet (Ihr Sohn). On vouvoie Herr Lang : Ihr, avec une majuscule.'),
        match('q10', 'Associez chaque pronom à son possessif.', [['ich', 'mein'], ['du', 'dein'], ['er', 'sein'], ['wir', 'unser'], ['ihr', 'euer']],
          'ich → mein, du → dein, er → sein, wir → unser, ihr → euer (et sie, elle → ihr ; Sie → Ihr).'),
      ],
    },
    // --- 13 · Impératif de politesse (a1-stadt) ----------------------------------------------------------------------
    {
      id: 'a1-x-gram-13', title: 'L’impératif de politesse : Gehen Sie geradeaus!', tags: [thema('stadt'), gram('imperatif-sie')],
      difficulty: 2, estimatedMinutes: 9,
      lesson: { description: 'Choisissez ou écrivez l’impératif de politesse.\n\n'
        + 'RAPPEL\n'
        + '• Impératif poli : le verbe à l’infinitif en 1re position, puis Sie : Gehen Sie geradeaus! Nehmen Sie den Bus!\n'
        + '• Verbe séparable : le préfixe va à la fin : Steigen Sie am Rathaus aus! Biegen Sie links ab!\n'
        + '• Pour être plus aimable, on ajoute bitte : Warten Sie bitte hier!' },
      questions: [
        choice('q1', 'Zur Post? … Sie die zweite Straße links.', [['Nimmst'], ['Nehmt'], ['Nehmen', true]],
          'Impératif poli : la forme de l’infinitif (nehmen), puis Sie. « Nimmst » et « Nehmt » sont des formes de du et de ihr.'),
        choice('q2', 'Choisissez la phrase correcte.', [['Geht Sie bitte geradeaus!'], ['Gehen Sie bitte geradeaus!', true], ['Gehen bitte Sie geradeaus!']],
          'Le verbe à l’infinitif (Gehen), puis directement Sie ; bitte vient après Sie. « Geht » est la forme de ihr.'),
        choice('q3', 'Am Rathaus … Sie in die Linie drei um.', [['steigen', true], ['umsteigen'], ['steigt']],
          'umsteigen est séparable : steigen Sie … um, avec le préfixe à la fin. « umsteigen » ne peut pas rester entier ici.'),
        choice('q4', 'Bitte … Sie das noch einmal.', [['wiederholt'], ['wiederholst'], ['wiederhole'], ['wiederholen', true]],
          'Impératif poli : wiederholen Sie (forme de l’infinitif). wiederholen n’est pas séparable : le verbe reste entier.'),
        fill('q5', 'Complétez avec l’impératif poli de warten.', '[[1]] [[2]] bitte hier, Herr Klein!', [['Warten'], ['Sie']],
          'Warten Sie bitte hier! Le verbe à l’infinitif en tête, puis Sie, puis bitte.'),
        fill('q6', 'Complétez avec l’impératif poli d’abbiegen.', '[[1]] Sie an der Ampel rechts [[2]]!', [['Biegen'], ['ab']],
          'abbiegen est séparable : Biegen Sie … ab, avec le préfixe ab à la fin.'),
        fill('q7', 'Complétez avec l’impératif poli d’anrufen.', '[[1]] Sie bitte die Praxis [[2]]!', [['Rufen'], ['an']],
          'anrufen est séparable : Rufen Sie … an. Le complément (die Praxis) se place entre les deux.'),
        order('q8', 'Remettez l’indication dans l’ordre. Commencez par « Fahren ».', [['Fahren', 'Sie', 'mit der U-Bahn', 'bis zum Bahnhof!']],
          'Impératif poli : Fahren Sie en tête, puis le moyen de transport (mit der U-Bahn) et la destination (bis zum Bahnhof).'),
        order('q9', 'Remettez les mots dans l’ordre. Commencez par « Steigen ».',
          [['Steigen', 'Sie', 'bitte', 'am Markt', 'aus!'], ['Steigen', 'Sie', 'am Markt', 'bitte', 'aus!']],
          'aussteigen : Steigen Sie … aus, le préfixe à la fin. bitte peut se placer avant ou après am Markt.'),
        match('q10', 'Associez chaque situation à l’indication.',
          [['Le bus arrive.', 'Steigen Sie ein!'], ['Il faut changer de ligne.', 'Steigen Sie um!'], ['C’est votre arrêt.', 'Steigen Sie aus!'],
            ['Tournez à droite.', 'Biegen Sie rechts ab!']],
          'einsteigen = monter, umsteigen = changer, aussteigen = descendre, abbiegen = tourner : à l’impératif poli, le préfixe va à la fin.'),
      ],
    },
    // --- 14 · Prépositions de lieu (a1-transports) -----------------------------------------------------------------
    {
      id: 'a1-x-gram-14', title: 'Où, d’où, vers où : in, aus, nach, zu', tags: [thema('transports'), gram('praepositionen-ort')],
      difficulty: 3, estimatedMinutes: 10,
      lesson: { description: 'Choisissez ou écrivez la préposition qui convient.\n\n'
        + 'RAPPEL\n'
        + '• Woher? → aus + pays ou ville d’origine : Ich komme aus Polen.\n'
        + '• Wo? → in + lieu où l’on est : Ich wohne in Wien.\n'
        + '• Wohin? → nach + ville ou pays sans article : Ich fahre nach Graz. Et aussi : nach Hause (à la maison, direction).\n'
        + '• Wohin? → zu + personne ou lieu précis : zum Bahnhof (zu + dem), zur Post (zu + der), zu Lea.\n'
        + '• Attention : zu Hause = à la maison (on y est) ; nach Hause = à la maison (on y va).' },
      questions: [
        choice('q1', 'Woher kommt Julia? — Sie kommt … Brasilien.', [['in'], ['nach'], ['aus', true]],
          'Woher? demande l’origine : aus Brasilien. « nach » indique une direction, « in » le lieu où l’on est.'),
        choice('q2', 'Am Freitag fahre ich … Salzburg.', [['nach', true], ['zu'], ['zum']],
          'Direction vers une ville sans article : nach Salzburg. zu (zum) s’emploie pour une personne ou un lieu précis (zum Bahnhof).'),
        choice('q3', 'Entschuldigung, wie komme ich … Bahnhof?', [['zur'], ['zum', true], ['nach']],
          'der Bahnhof est masculin : zu + dem = zum Bahnhof. « zur » s’emploie devant un nom féminin (zur Post).'),
        choice('q4', 'Es ist spät. Ich gehe jetzt …', [['zu Hause'], ['zum Hause'], ['in Hause'], ['nach Hause', true]],
          'On rentre (direction) : nach Hause. « zu Hause » dit où l’on est (Ich bin zu Hause).'),
        fill('q5', 'Complétez avec in, aus ou nach.', 'Pavel kommt [[1]] Prag. Er wohnt jetzt [[2]] Dresden, aber im Sommer fährt er [[3]] Italien.',
          [['aus'], ['in'], ['nach']],
          'Origine : aus Prag. Lieu où l’on habite : in Dresden. Direction vers un pays sans article : nach Italien.'),
        fill('q6', 'Complétez avec zum ou zur.', 'Ich gehe [[1]] Apotheke und dann [[2]] Supermarkt.', [['zur', 'zu der'], ['zum', 'zu dem']],
          'die Apotheke (féminin) : zur Apotheke ; der Supermarkt (masculin) : zum Supermarkt.'),
        fill('q7', 'Complétez avec zu Hause ou nach Hause.', 'Am Abend bin ich [[1]]. Um fünf Uhr fahre ich [[2]].', [['zu Hause', 'zuhause'], ['nach Hause']],
          'On est à la maison : zu Hause (avec sein). On y va : nach Hause (avec fahren ou gehen).'),
        order('q8', 'Remettez les mots dans l’ordre. Commencez par « Morgen ».', [['Morgen', 'fährt', 'Ines', 'mit dem Zug', 'nach Basel.']],
          'Morgen (1re position), fährt (2e position), Ines (sujet), le moyen (mit dem Zug), puis la destination (nach Basel).'),
        order('q9', 'Remettez la question dans l’ordre.', [['Wie', 'komme', 'ich', 'zur', 'Haltestelle?']],
          'Wie komme ich…? demande le chemin. die Haltestelle est féminin : zur Haltestelle.'),
        match('q10', 'Associez chaque question à sa réponse.',
          [['Woher kommst du?', 'Aus Chile.'], ['Wo wohnst du?', 'In Bern.'], ['Wohin fährst du am Wochenende?', 'Nach Linz.']],
          'Woher? → aus ; Wo? → in ; Wohin? → nach (ville ou pays).'),
      ],
    },
  ],
};

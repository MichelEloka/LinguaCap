// Banque A2 · grammaire (lot R2, EVO-045) : 22 séries de 10 questions, une notion par série, dans l'ordre du cours A2
// (reisen, gesundheit, wohnen, réparations, arbeit, connecteurs, beziehungen, verbes à préposition, kultur, berlin,
// einkaufen). Le Perfekt a deux séries ; les verbes séparables, vus en A1, n'ont pas de série propre. Identifiants
// stables : l'ordre d'affichage suit le cours, pas le numéro. Consignes, rappels et explications en français, sans
// marqueur. Exercices originaux.
import { choice, fill, gram, match, order, thema } from '../../lib.mjs';

export default {
  type: 'gram',
  objective: 'Consolider la grammaire du niveau A2 : Perfekt, question indirecte, impératif, verbes de modalité, datif, '
    + 'prépositions mixtes, prépositions de temps, demandes polies, weil et dass, prétérit, connecteurs, terminaisons de '
    + 'l’adjectif, verbes à préposition, comparatif et superlatif, destinations, verbes pronominaux, avis, registre du '
    + 'ou Sie, itinéraire, dieser et welcher.',
  series: [
    // --- 01 · Perfekt avec haben (a2-reisen) ---------------------------------------------------------------------
    {
      id: 'a2-x-gram-01', title: 'Le Perfekt avec haben : gemacht, gesehen', tags: [thema('reisen'), gram('perfekt-haben-sein')],
      difficulty: 1, estimatedMinutes: 9,
      lesson: { description: 'Choisissez ou écrivez la forme du Perfekt.\n\n'
        + 'RAPPEL\n'
        + '• Perfekt = haben (ou sein) conjugué en 2e position + participe passé à la fin de la phrase : Ich habe ein Zimmer gebucht.\n'
        + '• Verbes réguliers : ge- + radical + -t : machen → gemacht, kaufen → gekauft ; radical en -t ou -d : -et '
        + '(arbeiten → gearbeitet, warten → gewartet).\n'
        + '• Verbes irréguliers : ge- + radical, souvent modifié, + -en : sehen → gesehen, schreiben → geschrieben, '
        + 'trinken → getrunken, nehmen → genommen. Ces participes s’apprennent avec le verbe.' },
      questions: [
        choice('q1', 'Gestern habe ich eine Postkarte …', [['geschreibt'], ['geschrieben', true], ['schreibt']],
          'schreiben est irrégulier : participe geschrieben (ge- + radical modifié + -en). « geschreibt » applique à tort la règle des verbes réguliers.'),
        choice('q2', 'Was habt ihr in Wien …?', [['gemacht', true], ['gemachen'], ['machte']],
          'machen est régulier : ge- + mach + -t = gemacht. « machte » est une forme du prétérit, qui ne s’emploie pas après haben.'),
        choice('q3', 'Im Hotel … wir sehr gut geschlafen.', [['hat'], ['sind'], ['haben', true]],
          'schlafen forme son Perfekt avec haben (pas de déplacement) ; avec wir : haben. « hat » va avec er ou sie.'),
        choice('q4', 'Lisa hat im Zug ein Buch …', [['gelest'], ['gelesst'], ['lesen'], ['gelesen', true]],
          'lesen est irrégulier : participe gelesen. Après hat, il faut un participe passé, pas l’infinitif lesen.'),
        fill('q5', 'Complétez au Perfekt : haben, puis le participe de kaufen.', 'Ich [[1]] am Bahnhof eine Fahrkarte [[2]].', [['habe'], ['gekauft']],
          'ich habe (en 2e position) + gekauft (verbe régulier : ge- + kauf + -t) à la fin.'),
        fill('q6', 'Complétez avec les participes de trinken et d’essen.', 'Wir haben viel Wasser [[1]] und ein Eis [[2]].',
          [['getrunken'], ['gegessen']],
          'trinken → getrunken ; essen → gegessen (avec un g ajouté entre ge- et essen). Deux verbes irréguliers à apprendre.'),
        fill('q7', 'Complétez au Perfekt avec nehmen.', '[[1]] du den Koffer [[2]]? Wir fahren gleich los!', [['Hast'], ['genommen']],
          'Question fermée : l’auxiliaire en premier (Hast du…?), le participe à la fin. nehmen → genommen.'),
        fill('q8', 'Complétez avec les participes d’arbeiten et de warten.', 'Paul hat bis sechs Uhr [[1]], und wir haben eine Stunde [[2]].',
          [['gearbeitet'], ['gewartet']],
          'Radical en -t : on ajoute -e- avant le -t final : ge-arbeit-et, ge-wart-et.'),
        order('q9', 'Remettez les mots dans l’ordre. Commencez par « Im Urlaub ».', [['Im Urlaub', 'haben', 'wir', 'viele Fotos', 'gemacht.']],
          'Im Urlaub (1re position), haben (2e position), wir (sujet), le complément, et le participe gemacht à la fin.'),
        match('q10', 'Associez chaque infinitif à son participe passé.',
          [['sehen', 'gesehen'], ['schreiben', 'geschrieben'], ['kaufen', 'gekauft'], ['finden', 'gefunden'], ['schlafen', 'geschlafen']],
          'Réguliers : ge-…-t (gekauft). Irréguliers : ge-…-en, souvent avec une autre voyelle (geschrieben, gefunden).'),
      ],
    },
    // --- 02 · Perfekt : haben ou sein, participes particuliers (a2-reisen) ------------------------------------------
    {
      id: 'a2-x-gram-02', title: 'Perfekt : haben ou sein, participes des séparables et en -ieren',
      tags: [thema('reisen'), gram('perfekt-haben-sein')], difficulty: 2, estimatedMinutes: 10,
      lesson: { description: 'Choisissez l’auxiliaire et écrivez le participe passé.\n\n'
        + 'RAPPEL\n'
        + '• sein avec les verbes de déplacement ou de changement d’état (fahren, fliegen, gehen, kommen, ankommen, umsteigen, '
        + 'aufstehen) et avec sein, bleiben, passieren : Wir sind nach Wien gefahren. Ich bin zu Hause geblieben.\n'
        + '• haben avec les autres verbes, en particulier quand il y a un complément à l’accusatif : Ich habe das Hotel gebucht.\n'
        + '• Verbe séparable : ge- se place entre le préfixe et le verbe : einkaufen → eingekauft, ankommen → angekommen.\n'
        + '• Pas de ge- : verbes en -ieren (reservieren → reserviert) et verbes à préfixe inséparable be-, ver-, er-, über- '
        + '(besuchen → besucht, verpassen → verpasst, übernachten → übernachtet).' },
      questions: [
        choice('q1', 'Letztes Jahr … wir nach Schweden geflogen.', [['haben'], ['hat'], ['sind', true]],
          'fliegen est un verbe de déplacement : Perfekt avec sein. Avec wir : sind geflogen. « haben » serait faux ici.'),
        choice('q2', 'Ich … den Zug leider verpasst.', [['bin'], ['habe', true], ['hat']],
          'verpassen (rater) a un complément à l’accusatif (den Zug) : Perfekt avec haben. Avec ich : habe.'),
        choice('q3', 'Wann seid ihr in Berlin …?', [['angekommen', true], ['geankommen'], ['angekommt'], ['ankommen']],
          'ankommen est séparable : ge- se place entre an et kommen : an-ge-kommen. Le participe de kommen se termine par -en.'),
        choice('q4', 'Wir haben das Zimmer schon im März …', [['gereserviert'], ['reservieren'], ['reservierte'], ['reserviert', true]],
          'Les verbes en -ieren n’ont pas de ge- : reservieren → reserviert. « reservierte » est une forme du prétérit.'),
        fill('q5', 'Complétez au Perfekt avec bleiben : auxiliaire, puis participe.', 'Bei dem Regen [[1]] wir im Hotel [[2]].',
          [['sind'], ['geblieben']],
          'bleiben forme son Perfekt avec sein, même sans déplacement : wir sind geblieben (participe irrégulier).'),
        fill('q6', 'Complétez au Perfekt avec umsteigen.', 'In Köln [[1]] ich in einen anderen Zug [[2]].', [['bin'], ['umgestiegen']],
          'umsteigen : changement de lieu, donc sein (ich bin). Verbe séparable : um-ge-stiegen.'),
        fill('q7', 'Complétez au Perfekt avec besuchen et übernachten.', 'Wir [[1]] das Museum [[2]] und in einer Jugendherberge [[3]].',
          [['haben'], ['besucht'], ['übernachtet']],
          'Deux verbes avec haben et à préfixe inséparable, donc sans ge- : besucht, übernachtet. Un seul auxiliaire suffit pour les deux participes.'),
        fill('q8', 'Complétez au Perfekt avec aufstehen, puis einkaufen.', 'Heute [[1]] ich früh [[2]] und [[3]] auf dem Markt [[4]].',
          [['bin'], ['aufgestanden'], ['habe'], ['eingekauft']],
          'aufstehen : changement d’état, sein (bin aufgestanden). einkaufen : haben (habe eingekauft). ge- entre le préfixe et le verbe.'),
        order('q9', 'Remettez les mots dans l’ordre. Commencez par « Gestern ».',
          [['Gestern', 'ist', 'unser Zug', 'zwei Stunden zu spät', 'angekommen.']],
          'Gestern (1re position), ist (auxiliaire en 2e position : ankommen prend sein), le sujet, le reste, puis le participe à la fin.'),
        match('q10', 'Associez chaque verbe à sa forme au Perfekt.',
          [['fahren', 'ist gefahren'], ['buchen', 'hat gebucht'], ['einsteigen', 'ist eingestiegen'], ['reservieren', 'hat reserviert'],
            ['passieren', 'ist passiert']],
          'Déplacement et passieren : sein. buchen et reservieren : haben. Séparable : ein-ge-stiegen ; -ieren : sans ge-.'),
      ],
    },
    // --- 17 · Destinations : nach, in, an, zu (a2-reisen) ------------------------------------------------------------
    {
      id: 'a2-x-gram-17', title: 'Où allez-vous ? nach, in, an, zu', tags: [thema('reisen'), gram('destinations-nach-in-an')],
      difficulty: 2, estimatedMinutes: 9,
      lesson: { description: 'Choisissez ou écrivez la préposition de destination (Wohin ?).\n\n'
        + 'RAPPEL\n'
        + '• nach : villes, pays sans article, et nach Hause : nach Wien, nach Spanien, nach Hause.\n'
        + '• in + accusatif : pays avec article et lieux où l’on entre : in die Schweiz, in die Türkei, in die USA, ins Kino, in den Supermarkt.\n'
        + '• an + accusatif : bord de l’eau : an den See, ans Meer, an die Ostsee.\n'
        + '• zu + datif : personnes, et beaucoup de lieux précis : zu meiner Tante, zum Arzt, zur Bank, zum Bahnhof.\n'
        + '• Pour dire où l’on est (Wo ?) : in Wien, in der Schweiz, am Meer, bei meiner Tante, zu Hause.' },
      questions: [
        choice('q1', 'Im Sommer fahren wir … Italien.', [['in'], ['nach', true], ['zu']],
          'Italien est un pays sans article : nach Italien. in s’emploie pour les pays avec article (in die Schweiz).'),
        choice('q2', 'Am Wochenende fahren wir … See.', [['an den', true], ['nach dem'], ['auf den']],
          'Au bord de l’eau : an + accusatif (Wohin ?) : an den See (der See, masculin).'),
        choice('q3', 'Meine Eltern fliegen morgen … Schweiz.', [['nach'], ['nach der'], ['in die', true]],
          'die Schweiz a un article : in + accusatif, in die Schweiz. nach ne s’emploie qu’avec les pays sans article.'),
        choice('q4', 'Nach dem Kurs gehe ich noch … Ärztin.', [['nach der'], ['in die'], ['bei der'], ['zur', true]],
          'Chez une personne (Wohin ?) : zu + datif, zur Ärztin (zu der). bei der Ärztin répond à Wo ? : on y est déjà.'),
        fill('q5', 'Complétez avec nach ou in.', 'Wir fliegen zuerst [[1]] Portugal und dann [[2]] die Türkei.', [['nach'], ['in']],
          'Portugal, pays sans article : nach. die Türkei, pays avec article : in die Türkei.'),
        fill('q6', 'Complétez avec la préposition qui convient.', 'Gehst du heute Abend [[1]] Kino? – Nein, ich gehe [[2]] Hause.', [['ins'], ['nach']],
          'On entre dans le cinéma : ins (in das) Kino. Rentrer chez soi : nach Hause (mais : Ich bin zu Hause).'),
        fill('q7', 'Complétez avec la préposition qui convient.', 'Im August fahren wir [[1]] Meer, und am Sonntag fahren wir [[2]] meiner Oma.',
          [['ans'], ['zu']],
          'Au bord de l’eau : ans (an das) Meer. Chez une personne : zu + datif, zu meiner Oma.'),
        fill('q8', 'Wo ou wohin ? Complétez.', 'Letztes Jahr waren wir [[1]] der Schweiz. Dieses Jahr fahren wir [[2]] Österreich.', [['in'], ['nach']],
          'Wo ? avec sein : in der Schweiz (datif). Wohin ? vers un pays sans article : nach Österreich.'),
        order('q9', 'Remettez les mots dans l’ordre. Commencez par « Im Juli ».', [['Im Juli', 'fahren', 'wir', 'mit dem Zug', 'in die Berge.']],
          'Im Juli (1re position), le verbe fahren (2e position), le sujet, le moyen de transport, puis la destination in die Berge à la fin.'),
        match('q10', 'Associez chaque type de destination à un exemple.',
          [['une ville', 'nach Hamburg'], ['un pays avec article', 'in die Niederlande'], ['la mer ou un lac', 'an die Ostsee'],
            ['une personne', 'zu meinem Bruder'], ['chez soi', 'nach Hause']],
          'nach : villes, pays sans article, Hause ; in : pays avec article ; an : bord de l’eau ; zu : personnes.'),
      ],
    },
    // --- 03 · Question indirecte (a2-reisen-atelier) ---------------------------------------------------------------
    {
      id: 'a2-x-gram-03', title: 'La question indirecte : ob, wo, wann…', tags: [thema('reisen'), gram('question-indirecte')],
      difficulty: 2, estimatedMinutes: 10,
      lesson: { description: 'Choisissez ou complétez la question indirecte.\n\n'
        + 'RAPPEL\n'
        + '• Après Können Sie mir sagen, … / Wissen Sie, … / Ich weiß nicht, …, la question devient une subordonnée : '
        + 'le verbe conjugué va à la fin.\n'
        + '• Avec un mot interrogatif, on le garde : Wann fährt der Zug? → Können Sie mir sagen, wann der Zug fährt?\n'
        + '• Question fermée (oui ou non) : on emploie ob : Fährt der Bus heute? → Wissen Sie, ob der Bus heute fährt?\n'
        + '• Le verbe séparable se ressoude à la fin : Ich weiß nicht, wann der Zug ankommt.' },
      questions: [
        choice('q1', 'Question directe : « Fährt der Bus heute? » Complétez : Wissen Sie, … der Bus heute fährt?', [['dass'], ['ob', true], ['wo']],
          'La question directe se répond par oui ou non : la question indirecte commence par ob. « dass » n’introduit pas une question.'),
        choice('q2', 'Choisissez la question indirecte correcte.',
          [['Können Sie mir sagen, wo der Schalter ist?', true], ['Können Sie mir sagen, wo ist der Schalter?'], ['Können Sie mir sagen, ob wo der Schalter ist?']],
          'Dans la question indirecte, le verbe conjugué (ist) va à la fin : …, wo der Schalter ist? On garde le mot interrogatif wo, sans ob.'),
        choice('q3', 'Ich weiß nicht, wann mein Anschluss …', [['fährt ab.'], ['ab fährt.'], ['abfährt.', true]],
          'abfahren est séparable : à la fin de la subordonnée, le préfixe et le verbe se ressoudent : …, wann mein Anschluss abfährt.'),
        choice('q4', 'Question directe : « Wie lange dauert die Fahrt? » Complétez : Weißt du, …?',
          [['wie lange dauert die Fahrt'], ['ob die Fahrt lange dauert'], ['dass die Fahrt lange dauert'], ['wie lange die Fahrt dauert', true]],
          'On garde le mot interrogatif (wie lange) et on place le verbe (dauert) à la fin. « ob » changerait la question (est-ce que c’est long ?).'),
        fill('q5', 'Transformez la question « Ist das Zimmer noch frei? ».', 'Können Sie mir sagen, [[1]] das Zimmer noch frei [[2]]?', [['ob'], ['ist']],
          'Question fermée → ob ; le verbe ist passe à la fin de la subordonnée.'),
        fill('q6', 'Transformez la question « Wo muss ich umsteigen? ».', 'Wissen Sie, [[1]] ich [[2]] [[3]]?', [['wo'], ['umsteigen'], ['muss']],
          'On garde wo. Avec un verbe de modalité, le verbe conjugué (muss) est le dernier, après l’infinitif : …, wo ich umsteigen muss?'),
        fill('q7', 'Transformez la question « Wann kommt der Zug an? ».', 'Ich weiß nicht, [[1]] der Zug [[2]].', [['wann'], ['ankommt']],
          'On garde wann ; ankommen se ressoude à la fin : …, wann der Zug ankommt.'),
        order('q8', 'Remettez la question indirecte dans l’ordre.', [['Können Sie mir sagen,', 'wie viel', 'die Fahrkarte', 'kostet?']],
          'Après Können Sie mir sagen : mot interrogatif (wie viel), sujet (die Fahrkarte), verbe conjugué à la fin (kostet).'),
        order('q9', 'Remettez la question indirecte dans l’ordre.', [['Ich weiß nicht,', 'ob', 'meine Fahrkarte', 'noch', 'gilt.']],
          'Question fermée → ob ; le verbe gilt (gelten : être valable) va à la fin.'),
        match('q10', 'Associez chaque question directe à sa forme indirecte.',
          [['Wo ist Gleis fünf?', 'Ich weiß nicht, wo Gleis fünf ist.'], ['Fährt der Bus?', 'Ich weiß nicht, ob der Bus fährt.'],
            ['Wann beginnt der Kurs?', 'Ich weiß nicht, wann der Kurs beginnt.'], ['Wer hat das Gepäck?', 'Ich weiß nicht, wer das Gepäck hat.']],
          'Le mot interrogatif reste (wo, wann, wer) ; une question fermée prend ob ; le verbe conjugué passe toujours à la fin.'),
      ],
    },
    // --- 04 · Impératif (a2-gesundheit) -----------------------------------------------------------------------------
    {
      id: 'a2-x-gram-04', title: 'L’impératif : du, ihr et Sie', tags: [thema('gesundheit'), gram('imperatif')],
      difficulty: 1, estimatedMinutes: 9,
      lesson: { description: 'Choisissez ou écrivez la forme de l’impératif.\n\n'
        + 'RAPPEL\n'
        + '• du : le radical du verbe, sans -st et sans pronom : du trinkst → Trink! du kommst → Komm!\n'
        + '• Verbes en e → i ou ie : du nimmst → Nimm! du liest → Lies! du isst → Iss! (mais a → ä ne passe pas à '
        + 'l’impératif : du schläfst → Schlaf!)\n'
        + '• ihr : la forme du présent, sans pronom : ihr trinkt → Trinkt!\n'
        + '• Sie : verbe + Sie : Trinken Sie! Bleiben Sie im Bett!\n'
        + '• sein : Sei ruhig! Seid ruhig! Seien Sie ruhig!\n'
        + '• Le préfixe d’un verbe séparable va à la fin : Ruf den Arzt an! Macht das Fenster zu!' },
      questions: [
        choice('q1', 'Du hast Fieber. … bitte viel Tee!', [['Trinkst'], ['Trink', true], ['Trinkt']],
          'On parle à une personne que l’on tutoie : impératif sans -st ni pronom, Trink! « Trinkt » s’adresse à plusieurs personnes (ihr).'),
        choice('q2', 'Kinder, … leise! Papa schläft.', [['Seien'], ['Sei'], ['Seid', true]],
          'On parle à plusieurs enfants (ihr) : Seid leise! « Sei » s’adresse à une seule personne, « Seien » s’emploie avec Sie.'),
        choice('q3', 'Herr Kaya, … Sie diese Tabletten dreimal am Tag.', [['Nehmen', true], ['Nimm'], ['Nehmt']],
          'On vouvoie Herr Kaya : Nehmen Sie… « Nimm » s’adresse à une personne que l’on tutoie.'),
        choice('q4', 'Du bist erkältet. … heute zu Hause!', [['Bleibst'], ['Bleibt'], ['Bleiben'], ['Bleib', true]],
          'Impératif de du : le radical seul, Bleib! « Bleibst » garde la terminaison du présent, ce qui est faux.'),
        fill('q5', 'Donnez un conseil à une amie (du) avec lesen.', '[[1]] doch heute ein Buch und ruh dich aus!', [['Lies']],
          'lesen change e en ie avec du (du liest) : l’impératif garde ce changement, Lies!'),
        fill('q6', 'Le médecin parle à deux enfants (ihr) : essen, puis trinken.', '[[1]] viel Obst und [[2]] genug Wasser!', [['Esst'], ['trinkt']],
          'Impératif de ihr : la forme du présent sans le pronom : ihr esst → Esst! ihr trinkt → trinkt!'),
        fill('q7', 'Donnez un conseil (du) avec anrufen.', 'Dir geht es nicht gut? [[1]] doch den Arzt [[2]]!', [['Ruf', 'Rufe'], ['an']],
          'anrufen est séparable : Ruf … an! (Rufe est aussi correct, un peu plus soutenu). Le préfixe an va à la fin.'),
        fill('q8', 'Complétez avec l’impératif de sein (Sie).', '[[1]] Sie so nett und füllen Sie das Formular aus!', [['Seien']],
          'L’impératif de sein avec Sie est irrégulier : Seien Sie… (et non « Sind Sie »).'),
        order('q9', 'Remettez le conseil dans l’ordre.', [['Geh', 'heute', 'früh', 'ins Bett!']],
          'Impératif en 1re position (Geh), puis le moment (heute früh) et le lieu (ins Bett).'),
        match('q10', 'Associez chaque phrase à la personne à qui elle s’adresse.',
          [['Nimm eine Tablette!', 'à une amie (du)'], ['Nehmt eine Tablette!', 'à deux amis (ihr)'], ['Nehmen Sie eine Tablette!', 'à une patiente (Sie)']],
          'Nimm (du, e → i), Nehmt (ihr, forme du présent), Nehmen Sie (Sie, forme de l’infinitif avec le pronom).'),
      ],
    },
    // --- 05 · müssen, sollen, dürfen (a2-gesundheit) ----------------------------------------------------------------
    {
      id: 'a2-x-gram-05', title: 'müssen, sollen, dürfen : obligation, consigne, permission',
      tags: [thema('gesundheit'), gram('modaux-muessen-sollen-duerfen')], difficulty: 2, estimatedMinutes: 10,
      lesson: { description: 'Choisissez ou écrivez le verbe de modalité qui convient.\n\n'
        + 'RAPPEL\n'
        + '• müssen = être obligé : ich muss, du musst, er muss, wir müssen, ihr müsst, sie/Sie müssen.\n'
        + '• sollen = devoir, quand la consigne vient de quelqu’un d’autre : Der Arzt sagt, ich soll im Bett bleiben. '
        + 'ich soll, du sollst, er soll, wir sollen, ihr sollt.\n'
        + '• dürfen = avoir le droit : ich darf, du darfst, er darf, wir dürfen, ihr dürft.\n'
        + '• Attention : nicht müssen = ne pas être obligé ; nicht dürfen = ne pas avoir le droit.\n'
        + '• Conseil : du solltest, Sie sollten + infinitif à la fin.' },
      questions: [
        choice('q1', 'Hier … man nicht parken.', [['dürfen'], ['darfst'], ['darf', true]],
          'man se conjugue comme er : man darf. Comme pour ich et er, pas de terminaison : darf. « darfst » va avec du.'),
        choice('q2', 'Votre amie est guérie : elle n’est plus obligée de prendre ses médicaments. Choisissez la phrase juste.',
          [['Du darfst die Tabletten nicht mehr nehmen.'], ['Du musst die Tabletten nicht mehr nehmen.', true], ['Du sollst die Tabletten weiter nehmen.']],
          'nicht müssen = ne pas être obligé. « nicht dürfen » voudrait dire qu’elle n’a plus le droit de les prendre, une interdiction.'),
        choice('q3', 'Die Ärztin sagt, ich … drei Tage im Bett bleiben.', [['soll', true], ['sollst'], ['sollen']],
          'La consigne vient de la médecin : sollen, avec ich : soll (sans terminaison). « sollst » va avec du.'),
        choice('q4', 'Ich bin immer müde. — Du … mehr schlafen.', [['solltet'], ['sollten'], ['sollte'], ['solltest', true]],
          'Pour un conseil, on emploie sollte : avec du, solltest. « solltet » va avec ihr, « sollten » avec wir ou Sie.'),
        fill('q5', 'Complétez avec müssen.', 'Ihr [[1]] die Versichertenkarte mitbringen, und ich [[2]] ein Formular ausfüllen.', [['müsst'], ['muss']],
          'ihr müsst ; ich muss (sans terminaison, sans tréma). L’infinitif (mitbringen, ausfüllen) va à la fin.'),
        fill('q6', 'Complétez avec dürfen.', '[[1]] ich hier telefonieren? – Nein, im Wartezimmer [[2]] Sie leider nicht telefonieren.', [['Darf'], ['dürfen']],
          'Demander la permission : Darf ich…? Réponse avec Sie : Sie dürfen nicht = vous n’avez pas le droit.'),
        fill('q7', 'Rapportez les consignes du médecin avec sollen.', 'Der Arzt sagt, wir [[1]] viel trinken, und du [[2]] Tabletten nehmen.',
          [['sollen'], ['sollst']],
          'Consignes données par le médecin : sollen. wir sollen, du sollst.'),
        fill('q8', 'Complétez avec dürfen ou müssen : une interdiction, puis une absence d’obligation.',
          'Mit Fieber [[1]] du nicht arbeiten gehen. Morgen ist Sonntag, du [[2]] also nicht früh aufstehen.', [['darfst'], ['musst']],
          'Interdiction : nicht dürfen (du darfst nicht). Absence d’obligation : nicht müssen (du musst nicht).'),
        order('q9', 'Remettez les mots dans l’ordre. Commencez par « Heute ».', [['Heute', 'darf', 'Jonas', 'nicht', 'Fußball spielen.']],
          'Heute (1re position), le verbe de modalité darf (2e position), le sujet, nicht, et l’infinitif à la fin.'),
        match('q10', 'Associez chaque phrase à son sens.',
          [['Sie müssen nicht kommen.', 'Vous n’êtes pas obligé de venir.'], ['Sie dürfen nicht kommen.', 'Vous n’avez pas le droit de venir.'],
            ['Sie sollen kommen.', 'On vous demande de venir.'], ['Sie sollten kommen.', 'Vous devriez venir.']],
          'müssen : obligation ; dürfen : permission ; sollen : consigne de quelqu’un d’autre ; sollte : conseil.'),
      ],
    },
    // --- 06 · Verbes et pronoms au datif (a2-gesundheit, a2-beziehungen) --------------------------------------------
    {
      id: 'a2-x-gram-06', title: 'Le datif : helfen, gefallen, wehtun et mir, dir…', tags: [thema('gesundheit'), gram('verbes-datif')],
      difficulty: 2, estimatedMinutes: 10,
      lesson: { description: 'Choisissez ou écrivez le pronom ou l’article au datif.\n\n'
        + 'RAPPEL\n'
        + '• Certains verbes ont un complément au datif : helfen, danken, gefallen, gehören, schmecken, passen, wehtun.\n'
        + '• Pronoms au datif : mir, dir, ihm, ihr, uns, euch, ihnen, Ihnen.\n'
        + '• Articles au datif : dem (masculin et neutre), der (féminin), den + -n au pluriel (den Kindern) ; '
        + 'einem, einer ; meinem, meiner.\n'
        + '• Avec wehtun et gefallen, la chose est le sujet : Mir tut der Kopf weh. Die Jacke gefällt mir. '
        + 'Au pluriel : Mir tun die Füße weh.' },
      questions: [
        choice('q1', 'Hilfst du … beim Umzug, Lea?', [['mich'], ['ich'], ['mir', true]],
          'helfen est suivi du datif : jemandem helfen, donc mir. « mich » est l’accusatif, une erreur très fréquente.'),
        choice('q2', 'Wie geht es deiner Mutter? — Nicht so gut, … tut der Rücken weh.', [['Sie'], ['Ihr', true], ['Ihm']],
          'La personne qui a mal est au datif ; pour une femme : ihr. « Ihm » renverrait à un homme, « Sie » est le nominatif.'),
        choice('q3', 'Das Buch gehört … Lehrer, nicht mir.', [['dem', true], ['den'], ['der']],
          'gehören + datif ; der Lehrer (masculin) → dem Lehrer. « den » est l’accusatif masculin.'),
        choice('q4', 'Wie gefällt … die neue Wohnung, Herr Kaya?', [['dir'], ['euch'], ['ihm'], ['Ihnen', true]],
          'On vouvoie Herr Kaya : datif de Sie, Ihnen. Avec gefallen, la chose (die Wohnung) est le sujet et la personne est au datif.'),
        fill('q5', 'Complétez avec wehtun.', 'Ich bin zehn Kilometer gelaufen. Jetzt [[1]] mir die Beine [[2]].', [['tun'], ['weh']],
          'Le sujet est die Beine (pluriel) : tun … weh. La personne qui a mal est au datif (mir).'),
        fill('q6', 'Complétez avec le pronom au datif.', 'Danke für das Geschenk, es gefällt [[1]] sehr! Und deinem Bruder? Gefällt es [[2]] auch?',
          [['mir'], ['ihm']],
          'gefallen + datif : es gefällt mir (à moi), es gefällt ihm (à ton frère, un homme).'),
        fill('q7', 'Complétez avec l’article au datif.', 'Ich danke [[1]] Nachbarin für die Hilfe, und wir helfen [[2]] Kindern bei den Hausaufgaben.',
          [['der'], ['den']],
          'danken + datif : die Nachbarin → der Nachbarin. helfen + datif pluriel : den Kindern (avec -n au nom).'),
        fill('q8', 'Complétez avec le pronom au datif.', 'Kinder, schmeckt [[1]] die Suppe? – Ja, sie schmeckt [[2]] sehr gut!', [['euch'], ['uns']],
          'schmecken + datif. On parle aux enfants (ihr) → euch ; ils répondent pour eux tous (wir) → uns.'),
        order('q9', 'Remettez les mots dans l’ordre. Commencez par « Seit gestern ».', [['Seit gestern', 'tut', 'mir', 'der Zahn', 'weh.']],
          'Seit gestern (1re position), tut (2e position), le pronom au datif mir, le sujet der Zahn, et weh à la fin.'),
        match('q10', 'Associez chaque pronom sujet à son datif.', [['ich', 'mir'], ['du', 'dir'], ['er', 'ihm'], ['wir', 'uns'], ['ihr', 'euch']],
          'ich → mir, du → dir, er → ihm, wir → uns, ihr → euch (et sie, elle → ihr ; sie, ils → ihnen ; Sie → Ihnen).'),
      ],
    },
    // --- 07 · Prépositions mixtes : wo ou wohin (a2-wohnen) ---------------------------------------------------------
    {
      id: 'a2-x-gram-07', title: 'Wo ou wohin ? Les prépositions mixtes', tags: [thema('wohnen'), gram('wechselpraepositionen-wo-wohin')],
      difficulty: 2, estimatedMinutes: 10,
      lesson: { description: 'Choisissez ou écrivez l’article au datif ou à l’accusatif.\n\n'
        + 'RAPPEL\n'
        + '• in, an, auf, über, unter, vor, hinter, neben, zwischen sont des prépositions mixtes.\n'
        + '• Wo? (une position, sans déplacement) → datif : Das Bild hängt an der Wand. Der Koffer steht im Flur.\n'
        + '• Wohin? (un déplacement vers un lieu) → accusatif : Ich hänge das Bild an die Wand. Wir bringen den Koffer in den Flur.\n'
        + '• Datif : dem, der, dem, den ; accusatif : den, die, das, die.\n'
        + '• Contractions : in dem = im, in das = ins, an dem = am, an das = ans.' },
      questions: [
        choice('q1', 'Die Katze schläft … Sofa.', [['aufs'], ['auf dem', true], ['auf das']],
          'Wo schläft die Katze? Une position : datif, auf dem Sofa. « aufs » (auf das) marquerait un déplacement.'),
        choice('q2', 'Wohin gehst du? — … Keller. Ich hole die Fahrräder.', [['In den', true], ['Im'], ['In dem']],
          'Wohin? : déplacement, accusatif. der Keller → in den Keller. « Im » (in dem) répond à Wo?'),
        choice('q3', 'Der Spiegel hängt … Tür.', [['neben die'], ['neben den'], ['neben der', true]],
          'hängen sans complément décrit une position (Wo?) : datif. die Tür → neben der Tür.'),
        choice('q4', 'Ich lege den Schlüssel … Tisch.', [['auf dem'], ['auf der'], ['aufs'], ['auf den', true]],
          'legen est une action (Wohin?) : accusatif. der Tisch → auf den Tisch. « auf dem » décrirait où il est déjà.'),
        fill('q5', 'Complétez avec l’article : un déplacement, puis une position.',
          'Wir tragen den Schreibtisch in [[1]] Arbeitszimmer. Jetzt steht er in [[2]] Arbeitszimmer am Fenster.', [['das'], ['dem']],
          'das Arbeitszimmer. Déplacement (tragen, Wohin?) : in das. Position (steht, Wo?) : in dem.'),
        fill('q6', 'Complétez avec im ou ins.', 'Die Kinder spielen [[1]] Hof. Am Abend gehen sie [[2]] Haus.', [['im', 'in dem'], ['ins', 'in das']],
          'Wo spielen sie? Position : im Hof (in dem). Wohin gehen sie? Déplacement : ins Haus (in das).'),
        fill('q7', 'Complétez avec am ou ans.', 'Wir wohnen direkt [[1]] Meer. Morgen fahren unsere Freunde auch [[2]] Meer.', [['am', 'an dem'], ['ans', 'an das']],
          'wohnen : position, am Meer (an dem). fahren vers la mer : déplacement, ans Meer (an das).'),
        fill('q8', 'Complétez avec l’article après zwischen.',
          'Stell den Sessel bitte zwischen [[1]] Sofa und [[2]] Regal. – Okay, jetzt steht er zwischen [[3]] Sofa und [[4]] Regal.',
          [['das'], ['das'], ['dem'], ['dem']],
          'stellen (Wohin?) : accusatif, das Sofa, das Regal. stehen (Wo?) : datif, dem Sofa, dem Regal.'),
        order('q9', 'Remettez les mots dans l’ordre. Commencez par « Wir ».', [['Wir', 'hängen', 'die Lampe', 'über', 'den Tisch.']],
          'hängen avec un complément (die Lampe) : action, Wohin? → accusatif : über den Tisch.'),
        match('q10', 'Associez chaque groupe à sa contraction.', [['in dem', 'im'], ['in das', 'ins'], ['an dem', 'am'], ['an das', 'ans']],
          'im et am sont des datifs (Wo?) ; ins et ans des accusatifs (Wohin?).'),
      ],
    },
    // --- 08 · stellen/stehen, legen/liegen, hängen (a2-wohnen) ------------------------------------------------------
    {
      id: 'a2-x-gram-08', title: 'stellen ou stehen, legen ou liegen, hängen',
      tags: [thema('wohnen'), gram('stellen-stehen-legen-liegen-haengen')], difficulty: 3, estimatedMinutes: 10,
      lesson: { description: 'Choisissez le verbe et l’article qui conviennent.\n\n'
        + 'RAPPEL\n'
        + '• Action, Wohin? + accusatif : stellen (mettre debout), legen (poser à plat), hängen (accrocher). Ces verbes ont un '
        + 'complément : Ich stelle die Flasche in den Kühlschrank.\n'
        + '• Résultat, Wo? + datif : stehen (être debout), liegen (être posé à plat), hängen (être accroché) : '
        + 'Die Flasche steht im Kühlschrank.\n'
        + '• Un objet posé à plat (un livre, un tapis, un journal) liegt ; un objet debout (une bouteille, une chaise, une lampe) steht.' },
      questions: [
        choice('q1', 'Wo ist die Zeitung? — Sie … auf dem Sofa.', [['legt'], ['steht'], ['liegt', true]],
          'Le journal est posé à plat : liegen. C’est un résultat (Wo?), sans complément : liegt. « legt » décrit l’action de poser.'),
        choice('q2', 'Ich … die Blumen auf den Tisch.', [['stehe'], ['stelle', true], ['steht']],
          'Action avec un complément (die Blumen) et un déplacement (auf den Tisch, accusatif) : stellen. « stehe » décrit une position.'),
        choice('q3', 'Das Foto … über dem Sofa.', [['hängt', true], ['legt'], ['stellt']],
          'Position (über dem Sofa, datif) d’un objet accroché : hängt. legen et stellen sont des actions et demandent un complément.'),
        choice('q4', 'Wohin hast du den Koffer gestellt? — …', [['Im Flur.'], ['Auf dem Schrank.'], ['Unter dem Bett.'], ['In den Flur.', true]],
          'Wohin? appelle l’accusatif : in den Flur. Les autres réponses sont au datif : elles répondent à Wo?'),
        fill('q5', 'Complétez avec legen, puis liegen.', 'Ich [[1]] den Teppich in den Flur. Jetzt [[2]] er im Flur.', [['lege'], ['liegt']],
          'Action (in den Flur, accusatif) : ich lege. Résultat (im Flur, datif) : er liegt.'),
        fill('q6', 'Complétez avec stellen, puis stehen.', 'Wohin [[1]] ihr den Sessel? – Neben das Fenster. Dort [[2]] er schön hell.', [['stellt'], ['steht']],
          'Action, Wohin? : ihr stellt. Position, dort : er steht.'),
        fill('q7', 'Complétez avec l’article.', 'Ich hänge den Spiegel an [[1]] Wand. Jetzt hängt er an [[2]] Wand.', [['die'], ['der']],
          'hängen avec complément : action, accusatif (an die Wand). hängen sans complément : position, datif (an der Wand).'),
        fill('q8', 'Complétez avec l’article.', 'Die Schuhe stehen unter [[1]] Bett. Stell die Tasche bitte auch unter [[2]] Bett.', [['dem'], ['das']],
          'stehen : position, datif (unter dem Bett). stellen : action, accusatif (unter das Bett).'),
        order('q9', 'Remettez les mots dans l’ordre. Commencez par « Leg ».',
          [['Leg', 'die Schlüssel', 'bitte', 'auf', 'den Tisch!'], ['Leg', 'bitte', 'die Schlüssel', 'auf', 'den Tisch!']],
          'Impératif de legen (action) + accusatif : auf den Tisch. bitte peut venir avant ou après le complément.'),
        match('q10', 'Associez l’action et son résultat.',
          [['Ich stelle die Lampe auf den Tisch.', 'Die Lampe steht auf dem Tisch.'], ['Ich lege das Buch auf den Tisch.', 'Das Buch liegt auf dem Tisch.'],
            ['Ich hänge die Uhr an die Wand.', 'Die Uhr hängt an der Wand.']],
          'stellen → stehen, legen → liegen, hängen → hängen ; accusatif pour l’action, datif pour le résultat.'),
      ],
    },
    // --- 09 · Prépositions de temps (a2-reparations, a2-demarches) --------------------------------------------------
    {
      id: 'a2-x-gram-09', title: 'Le temps : vor, seit, bis, zwischen, von … bis', tags: [thema('reparations'), gram('vor-seit-von-bis')],
      difficulty: 2, estimatedMinutes: 9,
      lesson: { description: 'Complétez avec la préposition de temps qui convient.\n\n'
        + 'RAPPEL\n'
        + '• vor + datif = il y a (passé terminé) : vor zwei Wochen, vor einem Jahr.\n'
        + '• seit + datif = depuis (avec le présent, la situation dure encore) : Die Heizung ist seit Montag kaputt.\n'
        + '• von … bis = de … à : von acht bis zwölf Uhr.\n'
        + '• bis = jusqu’à (une limite) : Bitte antworten Sie bis Freitag.\n'
        + '• zwischen … und = entre … et : zwischen neun und elf Uhr.\n'
        + '• Et toujours : am + jour, um + heure, im + mois.' },
      questions: [
        choice('q1', 'Der Wasserhahn tropft … drei Tagen.', [['vor'], ['seit', true], ['von']],
          'Le robinet goutte encore (présent) : seit drei Tagen = depuis trois jours. « vor » s’emploie pour un fait passé et terminé.'),
        choice('q2', 'Der Techniker kommt morgen … zehn und zwölf Uhr.', [['zwischen', true], ['von'], ['seit']],
          'zwischen … und = entre … et. « von » irait avec bis (von zehn bis zwölf Uhr), pas avec und.'),
        choice('q3', 'Wir sind … zwei Jahren nach Leipzig umgezogen.', [['seit'], ['bis'], ['vor', true]],
          'Le déménagement est un fait passé et terminé (Perfekt) : vor zwei Jahren = il y a deux ans. « seit » demanderait une situation qui dure.'),
        choice('q4', 'Bitte schicken Sie die Unterlagen … Ende Mai.', [['seit'], ['zwischen'], ['um'], ['bis', true]],
          'Une date limite : bis Ende Mai = jusqu’à fin mai. « um » s’emploie devant une heure.'),
        fill('q5', 'Complétez avec seit ou vor.',
          'Das Licht im Flur funktioniert [[1]] zehn Tagen nicht. Ich habe schon [[2]] einer Woche bei der Hausverwaltung angerufen.',
          [['seit'], ['vor']],
          'La panne dure encore : seit zehn Tagen. L’appel est terminé (Perfekt) : vor einer Woche.'),
        fill('q6', 'Complétez avec von, bis ou am.', 'Das Bürgeramt ist [[1]] Montag [[2]] Freitag geöffnet, [[3]] Donnerstag sogar bis achtzehn Uhr.',
          [['von'], ['bis'], ['am']],
          'Une période : von Montag bis Freitag. Un jour précis : am Donnerstag.'),
        fill('q7', 'Complétez avec um ou bis.', 'Ihr Termin ist [[1]] neun Uhr. Bitte bestätigen Sie ihn [[2]] morgen.', [['um'], ['bis']],
          'Heure : um neun Uhr. Délai : bis morgen = d’ici demain, au plus tard demain.'),
        fill('q8', 'Complétez avec vor ou seit.', 'Wann sind Sie eingezogen? – [[1]] drei Monaten. – Und [[2]] wann haben Sie Probleme mit der Heizung?',
          [['Vor'], ['seit']],
          'L’emménagement est terminé : vor drei Monaten. Le problème dure encore : seit wann? = depuis quand ?'),
        order('q9', 'Remettez les mots dans l’ordre. Commencez par « Seit Montag ».', [['Seit Montag', 'ist', 'die Klingel', 'kaputt.']],
          'seit + présent pour une situation qui dure. Seit Montag (1re position), ist (2e position), le sujet, puis kaputt.'),
        match('q10', 'Associez chaque expression à son sens.',
          [['vor einer Woche', 'il y a une semaine'], ['seit einer Woche', 'depuis une semaine'], ['in einer Woche', 'dans une semaine'],
            ['bis nächste Woche', 'jusqu’à la semaine prochaine']],
          'vor : dans le passé ; seit : depuis, et cela dure ; in : dans le futur ; bis : jusqu’à une limite.'),
      ],
    },
    // --- 10 · Demandes polies (a2-reparations, a2-einkaufen) --------------------------------------------------------
    {
      id: 'a2-x-gram-10', title: 'Demander poliment : könnten, würden, hätte gern, wäre',
      tags: [thema('reparations'), gram('demande-polie-koennte-waere')], difficulty: 2, estimatedMinutes: 9,
      lesson: { description: 'Choisissez ou complétez la demande polie.\n\n'
        + 'RAPPEL\n'
        + '• Könnten Sie … + infinitif à la fin ? Könnten Sie bitte morgen vorbeikommen?\n'
        + '• Würden Sie … + infinitif à la fin ? Würden Sie mir bitte helfen?\n'
        + '• Ich hätte gern + nom : Ich hätte gern einen Termin.\n'
        + '• Es wäre nett, wenn … ; Wäre es möglich, … ? : Wäre es möglich, den Termin zu verschieben?\n'
        + '• Formes : ich könnte, du könntest, Sie könnten ; ich würde, du würdest, ihr würdet ; ich hätte ; es wäre.' },
      questions: [
        choice('q1', 'Complétez avec la forme la plus polie : … Sie bitte einen Techniker schicken?', [['Konnten'], ['Könnten', true], ['Kannst']],
          'Könnten (avec tréma) est la forme polie de können. « Konnten », sans tréma, est le prétérit (ils pouvaient).'),
        choice('q2', 'Ich … gern einen Termin am Dienstag.', [['hätte', true], ['hatte'], ['habe']],
          'Ich hätte gern… = je voudrais. « hatte » (sans tréma) est le prétérit : j’avais.'),
        choice('q3', 'Würdest du mir bitte …?', [['hilfst'], ['geholfen'], ['hilft'], ['helfen', true]],
          'Avec würde, le second verbe est à l’infinitif, à la fin : Würdest du mir bitte helfen?'),
        choice('q4', 'Au téléphone, vous voulez déplacer un rendez-vous. Quelle phrase est la plus polie ?',
          [['Verschieben Sie den Termin!'], ['Ich will den Termin verschieben.'], ['Wäre es möglich, den Termin zu verschieben?', true]],
          'Wäre es möglich…? est une question au Konjunktiv II : très polie. L’impératif et ich will sont trop directs.'),
        fill('q5', 'Complétez avec könnte à la bonne forme.', '[[1]] Sie morgen vorbeikommen? – Ja, ich [[2]] um neun Uhr da sein.',
          [['Könnten'], ['könnte']],
          'Sie könnten ; ich könnte (comme er : sans terminaison).'),
        fill('q6', 'Complétez avec würde à la bonne forme.', '[[1]] du bitte die Klingel reparieren? Und [[2]] ihr mir beim Tragen helfen?',
          [['Würdest'], ['würdet']],
          'du würdest, ihr würdet. Les infinitifs (reparieren, helfen) vont à la fin.'),
        fill('q7', 'Complétez avec hätte ou wäre.', 'Ich [[1]] gern eine Bestätigung per E-Mail. Es [[2]] nett, wenn Sie mir schnell antworten.',
          [['hätte'], ['wäre']],
          'Ich hätte gern + nom (je voudrais). Es wäre nett, wenn… (ce serait gentil si…).'),
        order('q8', 'Remettez la demande dans l’ordre.',
          [['Könnten', 'Sie', 'mir', 'bitte', 'die Adresse', 'schicken?'], ['Könnten', 'Sie', 'bitte', 'mir', 'die Adresse', 'schicken?']],
          'Könnten en 1re position, puis Sie ; l’infinitif schicken à la fin. bitte se place avant ou après mir.'),
        order('q9', 'Remettez la demande dans l’ordre.', [['Würden', 'Sie', 'den Wasserhahn', 'heute noch', 'reparieren?']],
          'Würden Sie… ? : le verbe conjugué en premier, le sujet, les compléments, et l’infinitif reparieren à la fin.'),
        match('q10', 'Associez chaque demande directe à sa forme polie.',
          [['Kommen Sie morgen!', 'Könnten Sie morgen kommen?'], ['Ich will einen Kaffee.', 'Ich hätte gern einen Kaffee.'],
            ['Helfen Sie mir!', 'Würden Sie mir helfen?'], ['Geht das?', 'Wäre das möglich?']],
          'Le Konjunktiv II (könnten, hätte, würden, wäre) adoucit l’impératif et ich will.'),
      ],
    },
    // --- 11 · weil et dass (a2-arbeit) ---------------------------------------------------------------------------
    {
      id: 'a2-x-gram-11', title: 'weil et dass : le verbe à la fin', tags: [thema('arbeit'), gram('weil-dass-verbe-final')],
      difficulty: 2, estimatedMinutes: 10,
      lesson: { description: 'Choisissez ou complétez la subordonnée.\n\n'
        + 'RAPPEL\n'
        + '• weil (parce que) donne une cause ; dass (que) introduit ce que l’on dit, pense ou sait : Ich glaube, dass …\n'
        + '• Dans la subordonnée, le verbe conjugué va à la fin : …, weil ich mehr verdienen möchte. …, dass die Stelle interessant ist.\n'
        + '• Au Perfekt, l’auxiliaire est le dernier mot : …, weil ich den Bus verpasst habe.\n'
        + '• Le verbe séparable se ressoude : …, weil der Kurs um acht anfängt.\n'
        + '• Une virgule sépare toujours la subordonnée de la principale.' },
      questions: [
        choice('q1', 'Ich komme heute später, … ich einen Termin beim Arzt habe.', [['dass'], ['weil', true], ['aber']],
          'La deuxième partie donne la cause et son verbe (habe) est à la fin : weil. Après aber, le verbe serait en 2e position.'),
        choice('q2', 'Ich finde, … die Arbeitszeiten gut sind.', [['dass', true], ['weil'], ['denn']],
          'Après Ich finde, on introduit une opinion avec dass, verbe à la fin. « denn » demanderait le verbe en 2e position.'),
        choice('q3', 'Choisissez la phrase correcte.',
          [['Er ist müde, weil er hat lange gearbeitet.'], ['Er ist müde, weil er lange hat gearbeitet.'], ['Er ist müde, weil er lange gearbeitet hat.', true]],
          'Après weil, le verbe conjugué est le dernier mot : au Perfekt, le participe d’abord, puis l’auxiliaire (gearbeitet hat).'),
        choice('q4', 'Ich weiß, dass der Chef morgen …', [['ruft an.'], ['an ruft.'], ['anrufen.'], ['anruft.', true]],
          'anrufen est séparable : à la fin d’une subordonnée, le préfixe se ressoude au verbe conjugué : anruft.'),
        fill('q5', 'Complétez avec arbeiten à la bonne forme.', 'Ich bewerbe mich bei dieser Firma, weil ich gern im Team [[1]].', [['arbeite']],
          'Après weil, le verbe conjugué (arbeite, avec ich) va à la fin de la phrase.'),
        fill('q6', 'Complétez avec weil ou dass, puis avec le verbe sein.', 'Meine Kollegin sagt, [[1]] die Besprechung morgen um zehn Uhr [[2]].',
          [['dass'], ['ist']],
          'On rapporte ce que quelqu’un dit : dass. Le verbe ist va à la fin de la subordonnée.'),
        fill('q7', 'Complétez la cause au Perfekt avec verpassen.', 'Ich bin zu spät gekommen, weil ich den Bus [[1]] [[2]].', [['verpasst'], ['habe']],
          'Après weil, au Perfekt : participe (verpasst, sans ge-), puis l’auxiliaire conjugué en dernier (habe).'),
        order('q8', 'Remettez les mots dans l’ordre.', [['Er macht eine Ausbildung,', 'weil', 'er', 'Koch', 'werden', 'möchte.']],
          'weil + sujet + compléments + infinitif (werden) + verbe conjugué à la fin (möchte).'),
        order('q9', 'Remettez les mots dans l’ordre.', [['Ich hoffe,', 'dass', 'ich', 'die Stelle', 'bekomme.']],
          'Après Ich hoffe : dass, le sujet, le complément, puis le verbe conjugué bekomme à la fin.'),
        match('q10', 'Associez chaque début de phrase à sa fin.',
          [['Ich bin müde,', 'weil ich Nachtschicht hatte.'], ['Ich glaube,', 'dass das Gehalt gut ist.'], ['Ich rufe an,', 'weil ich eine Frage habe.'],
            ['Weißt du,', 'dass Paul eine neue Stelle hat?']],
          'weil donne une cause, dass suit un verbe d’opinion ou de savoir (glauben, wissen). Dans les deux cas, le verbe conjugué est à la fin.'),
      ],
    },
    // --- 12 · Prétérit de sein, haben et des verbes de modalité (a2-arbeit, a2-berlin) ------------------------------
    {
      id: 'a2-x-gram-12', title: 'Le prétérit : war, hatte, konnte, musste',
      tags: [thema('arbeit'), gram('praeteritum-modalverben-sein-haben')], difficulty: 2, estimatedMinutes: 9,
      lesson: { description: 'Choisissez ou écrivez la forme du prétérit.\n\n'
        + 'RAPPEL\n'
        + '• sein : ich war, du warst, er war, wir waren, ihr wart, sie/Sie waren.\n'
        + '• haben : ich hatte, du hattest, er hatte, wir hatten, ihr hattet, sie/Sie hatten.\n'
        + '• Verbes de modalité : radical sans tréma + -te : können → ich konnte, müssen → ich musste, dürfen → ich durfte, '
        + 'wollen → ich wollte, sollen → ich sollte.\n'
        + '• ich et er/sie ont la même forme, sans terminaison : ich konnte, er konnte.\n'
        + '• Même à l’oral, on emploie surtout le prétérit pour sein, haben et les verbes de modalité : Gestern war ich krank.' },
      questions: [
        choice('q1', 'Gestern … ich leider keine Zeit.', [['war'], ['hatte', true], ['hätte']],
          'Zeit haben = avoir le temps : prétérit de haben, ich hatte. « hätte », avec tréma, est une forme du Konjunktiv II.'),
        choice('q2', 'Wo … ihr am Wochenende?', [['wart', true], ['waren'], ['warst']],
          'Prétérit de sein avec ihr : ihr wart. « warst » va avec du, « waren » avec wir, sie ou Sie.'),
        choice('q3', 'Als Kind … ich nicht allein in die Stadt fahren.', [['darf'], ['dürfte'], ['durfte', true]],
          'Souvenir d’enfance : prétérit de dürfen, ich durfte (sans tréma). « dürfte », avec tréma, est un Konjunktiv II.'),
        choice('q4', 'Letzte Woche … wir am Freitag bis zwanzig Uhr arbeiten.', [['müssten'], ['musstet'], ['muss'], ['mussten', true]],
          'Prétérit de müssen avec wir : wir mussten (sans tréma). « musstet » va avec ihr.'),
        fill('q5', 'Complétez au prétérit avec sein, puis avec haben.', 'Herr Roth [[1]] gestern nicht im Büro, er [[2]] einen Termin beim Arzt.',
          [['war'], ['hatte']],
          'er war (sein) ; er hatte (haben). ich et er ont la même forme au prétérit.'),
        fill('q6', 'Complétez au prétérit avec können.', '[[1]] du gestern Abend nicht kommen? – Nein, ich [[2]] nicht, ich war krank.',
          [['Konntest'], ['konnte']],
          'du konntest ; ich konnte. Au prétérit, können perd son tréma : konn-te.'),
        fill('q7', 'Complétez au prétérit avec wollen, puis avec müssen.',
          'Wir [[1]] eigentlich ins Kino gehen, aber wir [[2]] zu Hause bleiben, weil das Baby krank war.', [['wollten'], ['mussten']],
          'wir wollten (projet), wir mussten (obligation). Les infinitifs gehen et bleiben restent à la fin.'),
        fill('q8', 'Complétez au prétérit avec sein.', '[[1]] Sie schon einmal in Berlin? – Ja, wir [[2]] letztes Jahr dort.', [['Waren'], ['waren']],
          'Sie waren, wir waren : même forme au pluriel et pour Sie.'),
        order('q9', 'Remettez les mots dans l’ordre. Commencez par « Früher ».', [['Früher', 'durfte', 'man', 'im Büro', 'rauchen.']],
          'Früher (1re position), durfte (2e position), le sujet man, le lieu, et l’infinitif rauchen à la fin.'),
        match('q10', 'Associez chaque infinitif à sa forme du prétérit avec wir.',
          [['sein', 'wir waren'], ['haben', 'wir hatten'], ['dürfen', 'wir durften'], ['müssen', 'wir mussten'], ['sollen', 'wir sollten']],
          'Verbes de modalité : radical sans tréma + -ten (wir durften, wir mussten). sein et haben sont irréguliers : waren, hatten.'),
      ],
    },
    // --- 13 · Connecteurs (a2-connecteurs) -------------------------------------------------------------------------
    {
      id: 'a2-x-gram-13', title: 'denn, deshalb, trotzdem, aber : relier deux phrases',
      tags: [thema('connecteurs'), gram('connecteurs-weil-denn-deshalb-trotzdem')], difficulty: 3, estimatedMinutes: 10,
      lesson: { description: 'Choisissez le connecteur ou remettez la phrase dans l’ordre.\n\n'
        + 'RAPPEL\n'
        + '• Cause : weil + verbe à la fin ; denn + ordre normal (verbe en 2e position) : Der Kurs fällt aus, denn der Lehrer ist krank.\n'
        + '• Conséquence : deshalb occupe la 1re position, le verbe suit : Der Aufzug ist kaputt, deshalb nehmen wir die Treppe.\n'
        + '• Opposition : aber ne compte pas (Es regnet, aber wir gehen spazieren.) ; trotzdem occupe la 1re position, le verbe '
        + 'suit (Es regnet. Trotzdem gehen wir spazieren.).\n'
        + '• Après und, aber, denn, oder, l’ordre ne change pas ; après deshalb et trotzdem : le verbe, puis le sujet.' },
      questions: [
        choice('q1', 'Die Heizung ist kaputt, … ist es im Raum sehr kalt.', [['denn'], ['deshalb', true], ['trotzdem']],
          'Le froid est la conséquence de la panne : deshalb, suivi du verbe (ist). Avec « denn », l’ordre serait sujet + verbe.'),
        choice('q2', 'Der Aufzug funktioniert nicht. … kommt die Lieferung heute.', [['Deshalb'], ['Denn'], ['Trotzdem', true]],
          'Malgré la panne, la livraison arrive : opposition, trotzdem, suivi du verbe (kommt).'),
        choice('q3', 'Wir verschieben die Besprechung, … zwei Kollegen sind krank.', [['denn', true], ['deshalb'], ['weil']],
          'Une cause avec l’ordre normal (zwei Kollegen sind) : denn. Avec weil, le verbe serait à la fin : …, weil zwei Kollegen krank sind.'),
        choice('q4', 'Choisissez la phrase correcte.',
          [['Der Raum ist geschlossen, deshalb wir gehen in Raum zwei.'], ['Der Raum ist geschlossen, weil wir gehen in Raum zwei.'],
            ['Der Raum ist geschlossen, gehen wir deshalb in Raum zwei.'], ['Der Raum ist geschlossen, deshalb gehen wir in Raum zwei.', true]],
          'deshalb occupe la 1re position de la seconde phrase : le verbe (gehen) suit immédiatement, puis le sujet (wir).'),
        fill('q5', 'Complétez avec denn ou deshalb.', 'Ich habe keinen Schlüssel, [[1]] warte ich am Eingang. Bitte komm schnell, [[2]] es ist sehr kalt.',
          [['deshalb'], ['denn']],
          'Conséquence, avec le verbe juste après (warte ich) : deshalb. Cause, avec l’ordre normal (es ist) : denn.'),
        fill('q6', 'Complétez avec aber ou trotzdem.', 'Wir haben einen Aufzug, [[1]] er ist leider kaputt. Wir sind müde. [[2]] tragen wir die Kisten nach oben.',
          [['aber'], ['Trotzdem']],
          'aber ne change pas l’ordre (er ist). trotzdem occupe la 1re position : verbe, puis sujet (tragen wir).'),
        fill('q7', 'Complétez avec denn ou weil.', 'Wir nehmen den Seiteneingang, [[1]] der Haupteingang ist geschlossen. Wir sind zu spät, [[2]] der Bus Verspätung hatte.',
          [['denn'], ['weil']],
          'Le verbe en 2e position (ist geschlossen) → denn. Le verbe à la fin (Verspätung hatte) → weil.'),
        order('q8', 'Die Lieferung kommt erst morgen. Remettez la suite dans l’ordre. Commencez par « Deshalb ».',
          [['Deshalb', 'verschieben', 'wir', 'den Termin.']],
          'deshalb en 1re position, le verbe (verschieben) en 2e, puis le sujet (wir) et le complément.'),
        order('q9', 'Es regnet stark. Remettez la suite dans l’ordre. Commencez par « Trotzdem ».',
          [['Trotzdem', 'findet', 'das Fest', 'wie geplant', 'statt.']],
          'trotzdem en 1re position, findet en 2e, le sujet das Fest ; stattfinden est séparable : statt à la fin.'),
        match('q10', 'Associez chaque connecteur à son emploi.',
          [['weil', 'cause, verbe à la fin'], ['denn', 'cause, verbe en 2e position'], ['deshalb', 'conséquence, verbe juste après'],
            ['trotzdem', 'opposition, verbe juste après'], ['aber', 'opposition, ordre normal']],
          'weil est une conjonction de subordination ; denn et aber ne comptent pas ; deshalb et trotzdem occupent la 1re position.'),
      ],
    },
    // --- 14 · Terminaisons de l'adjectif (a2-beziehungen) -----------------------------------------------------------
    {
      id: 'a2-x-gram-14', title: 'Les terminaisons de l’adjectif', tags: [thema('beziehungen'), gram('adjektivendungen')],
      difficulty: 3, estimatedMinutes: 10,
      lesson: { description: 'Choisissez ou écrivez l’adjectif avec sa terminaison.\n\n'
        + 'RAPPEL\n'
        + '• Après der, die, das : -e au nominatif singulier (der nette Nachbar, die nette Nachbarin, das nette Kind) et à '
        + 'l’accusatif féminin et neutre ; -en partout ailleurs (den netten Nachbarn, mit dem netten Kind, die netten Leute).\n'
        + '• Après ein, eine, kein, mein… : quand l’article ne montre pas le genre, l’adjectif le montre : ein netter Mann, '
        + 'ein nettes Kind, eine nette Frau ; accusatif masculin : einen netten Mann ; datif : -en (mit einem netten Mann).\n'
        + '• Au pluriel après meine, keine, die : -en (meine netten Freunde).' },
      questions: [
        choice('q1', 'Mein Nachbar ist ein sehr … Mann.', [['hilfsbereite'], ['hilfsbereiter', true], ['hilfsbereiten']],
          'ein + nom masculin au nominatif : ein ne montre pas le genre, l’adjectif prend -er : ein hilfsbereiter Mann.'),
        choice('q2', 'Ich habe einen … Kumpel in Hamburg.', [['guten', true], ['guter'], ['gute']],
          'Accusatif masculin (einen) : l’adjectif prend -en : einen guten Kumpel.'),
        choice('q3', 'Wie heißt die … Kollegin?', [['neuen'], ['neuer'], ['neue', true]],
          'die + nom féminin au nominatif : -e (die neue Kollegin). « neuen » serait juste au datif ou au pluriel.'),
        choice('q4', 'Wir treffen uns mit unseren … Freunden.', [['alte'], ['alter'], ['altes'], ['alten', true]],
          'mit + datif pluriel (unseren Freunden) : l’adjectif prend -en, comme au datif singulier.'),
        fill('q5', 'Complétez avec rund, puis avec rot.', 'Lea trägt eine [[1]] Brille und ein [[2]] Kleid.', [['runde'], ['rotes']],
          'eine + féminin à l’accusatif : runde. ein + neutre à l’accusatif : ein ne montre pas le genre, l’adjectif prend -es : rotes.'),
        fill('q6', 'Complétez avec schüchtern, puis avec gesellig.', 'Der [[1]] Junge spricht nicht viel, aber das [[2]] Mädchen redet die ganze Zeit.',
          [['schüchterne'], ['gesellige']],
          'Après der et das au nominatif singulier, l’adjectif prend -e : der schüchterne Junge, das gesellige Mädchen.'),
        fill('q7', 'Complétez avec lustig, puis avec freundlich.', 'Ich wohne mit einem [[1]] Studenten und einer [[2]] Ärztin zusammen.',
          [['lustigen'], ['freundlichen']],
          'mit + datif : après einem et einer, l’adjectif prend toujours -en.'),
        fill('q8', 'Complétez avec groß.', 'Kennst du den [[1]] Mann mit dem Bart?', [['großen']],
          'den Mann : accusatif masculin, l’adjectif prend -en : den großen Mann.'),
        order('q9', 'Remettez les mots dans l’ordre. Commencez par « Ich ».', [['Ich', 'habe', 'eine', 'sehr', 'nette', 'Nachbarin.']],
          'L’adjectif se place entre l’article et le nom ; sehr vient juste devant l’adjectif : eine sehr nette Nachbarin.'),
        match('q10', 'Associez chaque groupe à la forme d’ehrlich qui le complète.',
          [['ein … Kind', 'ehrliches'], ['eine … Antwort', 'ehrliche'], ['ein … Kollege', 'ehrlicher'], ['mit einem … Freund', 'ehrlichen']],
          'Après ein : -es (neutre), -er (masculin) ; après eine : -e ; au datif : -en.'),
      ],
    },
    // --- 18 · Verbes pronominaux (a2-beziehungen) --------------------------------------------------------------------
    {
      id: 'a2-x-gram-18', title: 'Les verbes pronominaux : sich freuen, sich treffen', tags: [thema('beziehungen'), gram('verbes-pronominaux')],
      difficulty: 2, estimatedMinutes: 9,
      lesson: { description: 'Choisissez ou écrivez le pronom réfléchi.\n\n'
        + 'RAPPEL\n'
        + '• Le pronom réfléchi suit le verbe conjugué : ich freue mich, du freust dich, er / sie freut sich, wir freuen uns, '
        + 'ihr freut euch, sie / Sie freuen sich.\n'
        + '• S’il y a déjà un complément à l’accusatif, ich et du prennent mir et dir : Ich wasche mir die Hände. Putz dir die Zähne!\n'
        + '• Verbes fréquents : sich freuen, sich treffen, sich verstehen, sich kennenlernen, sich verabreden, sich ärgern, '
        + 'sich beeilen, sich anziehen.\n'
        + '• Au Perfekt, avec haben : Wir haben uns im Kurs kennengelernt.' },
      questions: [
        choice('q1', 'Ich freue … auf das Wochenende.', [['mir'], ['mich', true], ['sich']],
          'Avec ich, le pronom réfléchi à l’accusatif est mich. « sich » va avec er, sie ou Sie.'),
        choice('q2', 'Wir treffen … um acht vor dem Kino.', [['uns', true], ['euch'], ['sich']],
          'Avec wir : uns. « euch » correspond à ihr.'),
        choice('q3', 'Beeil … ! Der Bus kommt gleich.', [['mich'], ['sich'], ['dich', true]],
          'Impératif avec du : Beeil dich ! Le pronom réfléchi reste celui de du.'),
        choice('q4', 'Ich putze … jeden Abend die Zähne.', [['mich'], ['sich'], ['meine'], ['mir', true]],
          'Il y a déjà un complément à l’accusatif (die Zähne) : le pronom réfléchi est au datif, mir.'),
        fill('q5', 'Complétez avec le pronom réfléchi.', 'Lena und Tom verstehen [[1]] sehr gut. Sie haben [[2]] in der Schule kennengelernt.',
          [['sich'], ['sich']],
          'Avec sie (pluriel) : sich, au présent comme au Perfekt.'),
        fill('q6', 'Complétez avec le pronom réfléchi.', 'Ärgert ihr [[1]] über den Lärm? – Ja, wir ärgern [[2]] jeden Tag!', [['euch'], ['uns']],
          'ihr → euch ; wir → uns.'),
        fill('q7', 'Complétez au Perfekt avec sich verabreden.', 'Gestern [[1]] ich mich mit Sara [[2]].', [['habe'], ['verabredet']],
          'Les verbes pronominaux forment le Perfekt avec haben : ich habe mich verabredet (pas de ge- après le préfixe ver-).'),
        fill('q8', 'Complétez avec mir ou dir.', 'Du bist ganz nass! Zieh [[1]] schnell eine warme Jacke an. Ich wasche [[2]] nur kurz die Hände.',
          [['dir'], ['mir']],
          'Avec un complément à l’accusatif (eine Jacke, die Hände), le pronom réfléchi est au datif : dir pour du, mir pour ich.'),
        order('q9', 'Remettez les mots dans l’ordre.', [['Wir', 'haben', 'uns', 'auf dem Fest', 'kennengelernt.']],
          'Sujet, haben en 2e position, le pronom réfléchi juste après, le complément de lieu, et le participe à la fin.'),
        match('q10', 'Associez chaque début de phrase au pronom réfléchi.',
          [['ich freue', 'mich'], ['du freust', 'dich'], ['er freut', 'sich'], ['wir freuen', 'uns'], ['ihr freut', 'euch']],
          'mich, dich, sich, uns, euch, sich : le pronom change avec le sujet.'),
      ],
    },
    // --- 15 · Verbes à préposition (a2-verbes-prepositions) --------------------------------------------------------
    {
      id: 'a2-x-gram-15', title: 'Les verbes à préposition : warten auf, sich interessieren für',
      tags: [thema('verbes-prepositions'), gram('verbes-prepositions-cas')], difficulty: 3, estimatedMinutes: 10,
      lesson: { description: 'Choisissez ou complétez la préposition, l’article ou la question.\n\n'
        + 'RAPPEL\n'
        + '• Certains verbes ont une préposition fixe, à apprendre avec le verbe : warten auf + accusatif, sich freuen auf + '
        + 'accusatif (une chose à venir), sich freuen über + accusatif (une chose présente), sich interessieren für + accusatif, '
        + 'sich anmelden für + accusatif, sprechen mit + datif, sprechen über + accusatif, träumen von + datif, '
        + 'sich erinnern an + accusatif.\n'
        + '• Question sur une chose : wo(r) + préposition : Worauf wartest du? Wofür interessierst du dich?\n'
        + '• Question sur une personne : préposition + wen ou wem : Auf wen wartest du? Mit wem sprichst du?' },
      questions: [
        choice('q1', 'Wir warten schon zwanzig Minuten … den Bus.', [['für'], ['auf', true], ['an']],
          'warten auf + accusatif : auf den Bus. Le français « attendre » n’a pas de préposition, d’où l’erreur fréquente.'),
        choice('q2', 'Interessierst du dich … Fotografie?', [['für', true], ['über'], ['an']],
          'sich interessieren für + accusatif. « über » s’emploie avec sprechen ou sich freuen, pas avec sich interessieren.'),
        choice('q3', '… wartest du? — Auf meine Schwester.', [['Worauf'], ['Womit'], ['Auf wen', true]],
          'On attend une personne : préposition + wen (accusatif). « Worauf » s’emploie pour une chose.'),
        choice('q4', 'Ich freue mich schon … die Ferien im Sommer.', [['über'], ['für'], ['von'], ['auf', true]],
          'Les vacances sont à venir (schon, im Sommer) : sich freuen auf. « über » s’emploie pour une chose déjà là (un cadeau reçu).'),
        fill('q5', 'Complétez avec la préposition.', 'Ich habe mich [[1]] den Tanzkurs angemeldet. Morgen spreche ich [[2]] dem Kursleiter.',
          [['für'], ['mit']],
          'sich anmelden für + accusatif (den Tanzkurs) ; sprechen mit + datif (dem Kursleiter).'),
        fill('q6', 'Complétez avec l’article (der Kursleiter, der Termin).', 'Ich spreche mit [[1]] Kursleiter über [[2]] Termin.', [['dem'], ['den']],
          'mit est toujours suivi du datif : dem Kursleiter. sprechen über + accusatif : den Termin.'),
        fill('q7', 'Complétez les questions avec wo(r) + préposition.',
          '[[1]] interessierst du dich? – Für Musik und Sport. Und [[2]] freust du dich am meisten? – Auf das Konzert am Samstag.',
          [['Wofür'], ['worauf']],
          'Question sur une chose : wo + für = wofür ; devant une voyelle, on ajoute r : wo + r + auf = worauf.'),
        fill('q8', 'Complétez la question sur une personne.', '[[1]] [[2]] hast du gesprochen? – Mit Frau Lang.', [['Mit'], ['wem']],
          'Pour une personne : préposition + pronom interrogatif. mit + datif : Mit wem…?'),
        order('q9', 'Remettez les mots dans l’ordre. Commencez par « Ich ».', [['Ich', 'freue', 'mich', 'sehr', 'über', 'dein Geschenk.']],
          'Le cadeau est déjà là : sich freuen über + accusatif. Le pronom réfléchi mich suit directement le verbe.'),
        match('q10', 'Associez chaque verbe à sa préposition.',
          [['warten', 'auf'], ['sich interessieren', 'für'], ['sprechen', 'mit'], ['träumen', 'von'], ['sich erinnern', 'an']],
          'warten auf, sich interessieren für, sprechen mit (ou über), träumen von, sich erinnern an : à apprendre ensemble.'),
      ],
    },
    // --- 16 · Comparatif et superlatif (a2-kultur) ------------------------------------------------------------------
    {
      id: 'a2-x-gram-16', title: 'Comparer : plus … que, aussi … que, le plus', tags: [thema('kultur'), gram('comparatif-superlatif')],
      difficulty: 2, estimatedMinutes: 9,
      lesson: { description: 'Choisissez ou écrivez le comparatif ou le superlatif.\n\n'
        + 'RAPPEL\n'
        + '• Comparatif : adjectif + -er, puis als : billiger als, schneller als. Souvent avec tréma : alt → älter, '
        + 'jung → jünger, groß → größer, kalt → kälter.\n'
        + '• Égalité : so + adjectif + wie ; nicht so … wie.\n'
        + '• Superlatif : am + adjectif + -sten (am schnellsten) ; devant un nom : der, die, das + adjectif + -ste '
        + '(der schnellste Zug). Après -t, -d, -s, -ß, -z : -esten (am ältesten).\n'
        + '• Irréguliers : gut, besser, am besten ; gern, lieber, am liebsten ; viel, mehr, am meisten ; hoch, höher, am höchsten.' },
      questions: [
        choice('q1', 'Der Zug ist schneller … der Bus.', [['wie'], ['als', true], ['so']],
          'Après un comparatif (schneller), on emploie als. « wie » s’emploie avec so … wie (égalité).'),
        choice('q2', 'Meine Schwester ist so alt … ich.', [['wie', true], ['als'], ['dann']],
          'Égalité : so + adjectif + wie. « so alt als » est une faute.'),
        choice('q3', 'In Deutschland ist die Eins die … Note.', [['gute'], ['besseren'], ['bestes'], ['beste', true]],
          'La note 1 est la meilleure de toutes : superlatif devant un nom, die beste Note (gut, besser, am besten).'),
        choice('q4', 'Im Winter ist es in Berlin … als in Paris.', [['kältest'], ['kalter'], ['kälter', true]],
          'Comparatif de kalt : -er avec tréma, kälter. « kalter » oublie le tréma, « kältest » est une forme du superlatif.'),
        fill('q5', 'Complétez avec le comparatif d’umweltfreundlich, puis de schnell.',
          'Das Fahrrad ist [[1]] als das Auto, aber das Auto ist [[2]].', [['umweltfreundlicher'], ['schneller']],
          'Comparatif : adjectif + -er (umweltfreundlicher, schneller), même pour un adjectif long.'),
        fill('q6', 'Complétez avec les formes de viel.', 'Paul trennt viel Müll, Lisa trennt [[1]], aber Ben trennt am [[2]].', [['mehr'], ['meisten']],
          'viel est irrégulier : viel, mehr, am meisten.'),
        fill('q7', 'Complétez avec le superlatif de schön, puis de voll.',
          'Der Weihnachtsmarkt in unserer Stadt ist der [[1]] in der Region, und am Sonntag ist er am [[2]].', [['schönste'], ['vollsten']],
          'Devant un nom (sous-entendu ici) : der schönste. Après un verbe : am vollsten (am + -sten).'),
        fill('q8', 'Complétez avec wie ou als.', 'Unser Gymnasium ist nicht so groß [[1]] eure Schule, aber es ist älter [[2]] eure Schule.',
          [['wie'], ['als']],
          'nicht so … wie (égalité niée) ; älter als (comparatif).'),
        order('q9', 'Remettez les mots dans l’ordre. Commencez par « Ich ».', [['Ich', 'trinke', 'lieber', 'Tee', 'als', 'Kaffee.']],
          'lieber est le comparatif de gern : Ich trinke lieber Tee als Kaffee (je préfère le thé au café).'),
        match('q10', 'Associez chaque adjectif à son superlatif.',
          [['gut', 'am besten'], ['hoch', 'am höchsten'], ['gern', 'am liebsten'], ['alt', 'am ältesten'], ['groß', 'am größten']],
          'gut, gern et hoch sont irréguliers. alt prend -esten (après -t) ; groß garde -sten malgré le ß : am größten.'),
      ],
    },
    // --- 19 · Donner son avis (a2-kultur) -----------------------------------------------------------------------------
    {
      id: 'a2-x-gram-19', title: 'Donner son avis : ich finde, dass … ; meiner Meinung nach', tags: [thema('kultur'), gram('avis-dass-meinung')],
      difficulty: 2, estimatedMinutes: 9,
      lesson: { description: 'Choisissez ou écrivez la bonne forme pour donner votre avis.\n\n'
        + 'RAPPEL\n'
        + '• Ich finde, dass … / Ich glaube, dass … / Ich denke, dass … : après dass, le verbe conjugué va à la fin : '
        + 'Ich finde, dass Mülltrennung wichtig ist.\n'
        + '• Sans dass, la deuxième partie garde l’ordre d’une phrase simple : Ich finde, Mülltrennung ist wichtig.\n'
        + '• Meiner Meinung nach occupe la 1re place : le verbe suit directement : Meiner Meinung nach ist das zu kompliziert.\n'
        + '• Pour réagir : Das finde ich auch. Da hast du recht. Das sehe ich anders. Ich bin deiner Meinung.' },
      questions: [
        choice('q1', 'Ich finde, dass Pfand eine gute Idee …', [['ist', true], ['sein'], ['sind']],
          'Après dass, le verbe conjugué va à la fin et s’accorde avec le sujet (Pfand, singulier) : ist.'),
        choice('q2', 'Quelle phrase est correcte ?',
          [['Meiner Meinung nach das System ist zu kompliziert.'], ['Meiner Meinung nach ist das System zu kompliziert.', true],
            ['Meiner Meinung nach, das System ist zu kompliziert.']],
          'Meiner Meinung nach occupe la 1re place : le verbe ist suit directement, puis le sujet. Pas de virgule après nach.'),
        choice('q3', 'Ich glaube, … Schuluniformen keine gute Idee sind.', [['das'], ['ob'], ['dass', true]],
          'Pour donner son avis : glauben, dass… « ob » introduit une question, « das » est un article ou un pronom.'),
        choice('q4', 'Ich finde Mülltrennung wichtig. – … Ich trenne auch alles.',
          [['Das sehe ich anders.'], ['Da bin ich nicht sicher.'], ['Ich bin nicht deiner Meinung.'], ['Das finde ich auch.', true]],
          'La suite (Ich trenne auch alles) montre l’accord : Das finde ich auch. Les autres réponses expriment un désaccord ou un doute.'),
        fill('q5', 'Complétez avec anfangen, puis brauchen.', 'Ich denke, dass die Schule zu früh [[1]]. Meiner Meinung nach [[2]] die Kinder mehr Schlaf.',
          [['anfängt'], ['brauchen']],
          'Après dass, le verbe séparable se ressoude à la fin : anfängt. Après Meiner Meinung nach, le verbe vient en 2e position : brauchen.'),
        fill('q6', 'Complétez avec meiner ou deiner.', '[[1]] Meinung nach ist Radfahren gesund. – Ich bin [[2]] Meinung!', [['Meiner'], ['deiner']],
          'Meiner Meinung nach = à mon avis. Ich bin deiner Meinung = je suis de ton avis.'),
        fill('q7', 'Transformez avec dass : « Ich finde: Das Pfandsystem ist praktisch. »', 'Ich finde, [[1]] das Pfandsystem praktisch [[2]].',
          [['dass'], ['ist']],
          'dass introduit la subordonnée ; le verbe ist passe à la fin.'),
        fill('q8', 'Transformez sans dass : « Ich glaube, dass Lena recht hat. »', 'Ich glaube, Lena [[1]] recht.', [['hat']],
          'Sans dass, la deuxième partie est une phrase simple : le verbe hat vient en 2e position, après le sujet Lena.'),
        order('q9', 'Remettez les mots dans l’ordre. Commencez par « Ich finde ».', [['Ich finde,', 'dass', 'wir', 'mehr', 'Rad', 'fahren', 'müssen.']],
          'Après dass : sujet, compléments, infinitif, puis le verbe conjugué müssen à la fin.'),
        match('q10', 'Associez chaque expression à son sens.',
          [['Das finde ich auch.', 'Moi aussi, je trouve.'], ['Das sehe ich anders.', 'Je vois ça autrement.'], ['Meiner Meinung nach …', 'À mon avis …'],
            ['Ich glaube, dass …', 'Je crois que …'], ['Da hast du recht.', 'Là, tu as raison.']],
          'Ces formules servent à donner son avis et à réagir à celui des autres.'),
      ],
    },
    // --- 20 · Registre : du ou Sie (a2-kultur-atelier) ----------------------------------------------------------------
    {
      id: 'a2-x-gram-20', title: 'Tutoyer ou vouvoyer : du, ihr ou Sie', tags: [thema('kultur'), gram('registre-du-sie')],
      difficulty: 2, estimatedMinutes: 9,
      lesson: { description: 'Choisissez la forme qui convient à la personne à qui vous parlez.\n\n'
        + 'RAPPEL\n'
        + '• du : famille, amis, enfants, souvent entre jeunes et entre collègues ; ihr : plusieurs personnes que l’on tutoie.\n'
        + '• Sie : adultes que l’on ne connaît pas, clients, administration ; pour une ou plusieurs personnes. Sie prend une '
        + 'majuscule et se conjugue comme sie au pluriel : Kommen Sie?\n'
        + '• Possessifs : dein, euer, Ihr. Datif : dir, euch, Ihnen.\n'
        + '• Impératif : Komm! Kommt! Kommen Sie!\n'
        + '• Courriel : Liebe Anna, … Viele Grüße (du) ; Sehr geehrte Frau Weber, … Mit freundlichen Grüßen (Sie).' },
      questions: [
        choice('q1', 'Au guichet de la mairie : « Können … mir bitte helfen? »', [['Sie', true], ['du'], ['ihr']],
          'On vouvoie un employé de l’administration : Können Sie… ? « du » ne s’emploierait pas avec un inconnu.'),
        choice('q2', 'À votre amie Mia : « … du heute Abend Zeit? »', [['Haben'], ['Hast', true], ['Habt']],
          'On tutoie une amie : du hast. « Haben » va avec Sie, « Habt » avec ihr.'),
        choice('q3', 'À deux amis : « Wo habt … euch kennengelernt? »', [['du'], ['Sie'], ['ihr', true]],
          'Deux personnes que l’on tutoie : ihr habt, avec le pronom réfléchi euch.'),
        choice('q4', 'À un client : « Ist das … Koffer? »', [['dein'], ['euer'], ['sein'], ['Ihr', true]],
          'On vouvoie un client : le possessif est Ihr, avec une majuscule.'),
        fill('q5', 'Complétez avec Ihnen ou dir.', 'Frau Weber, darf ich [[1]] eine Frage stellen? – Und du, Paul, soll ich [[2]] helfen?',
          [['Ihnen'], ['dir']],
          'Au datif : Ihnen pour Sie (Frau Weber), dir pour du (Paul).'),
        fill('q6', 'Complétez avec l’impératif de warten : à un ami, puis à une inconnue.', 'Tim, [[1]] bitte kurz! – Entschuldigung, [[2]] Sie bitte einen Moment!',
          [['warte'], ['warten']],
          'Impératif avec du : warte (radical en -t, donc -e). Avec Sie : warten Sie, le verbe en premier.'),
        fill('q7', 'Passez de du à Sie : « Wie heißt du? Woher kommst du? »', 'Wie [[1]] Sie? Woher [[2]] Sie?', [['heißen'], ['kommen']],
          'Avec Sie, le verbe prend la forme du pluriel : heißen, kommen.'),
        fill('q8', 'Passez de Sie à du : « Haben Sie Ihren Schlüssel? »', '[[1]] du [[2]] Schlüssel?', [['Hast'], ['deinen']],
          'Sie haben → du hast ; Ihren → deinen (accusatif masculin, der Schlüssel).'),
        order('q9', 'Remettez les mots dans l’ordre pour une question polie.', [['Können', 'Sie', 'mir', 'Ihre', 'Telefonnummer', 'geben?']],
          'Question polie : verbe de modalité en tête, Sie, le datif mir, le complément, l’infinitif à la fin.'),
        match('q10', 'Associez chaque situation à la formule qui convient.',
          [['courriel à une amie', 'Liebe Anna, … Viele Grüße'], ['lettre à une administration', 'Sehr geehrte Damen und Herren, … Mit freundlichen Grüßen'],
            ['quitter des amis', 'Tschüss, bis bald!'], ['quitter un client', 'Auf Wiedersehen!']],
          'Les formules suivent le registre : familier avec du, formel avec Sie.'),
      ],
    },
    // --- 21 · Indiquer un chemin (a2-berlin) --------------------------------------------------------------------------
    {
      id: 'a2-x-gram-21', title: 'Indiquer le chemin : an der Ampel, gegenüber dem Museum', tags: [thema('berlin'), gram('itineraire-datif')],
      difficulty: 2, estimatedMinutes: 9,
      lesson: { description: 'Choisissez ou écrivez l’article et la préposition pour indiquer un chemin.\n\n'
        + 'RAPPEL\n'
        + '• Pour situer : an, neben, vor, hinter, zwischen, gegenüber + datif : an der Ampel, neben dem Museum, gegenüber der Post, '
        + 'zwischen dem Park und dem Rathaus. Datif : dem (masculin, neutre), der (féminin), den + -n (pluriel).\n'
        + '• Jusqu’à : bis zur Ampel, bis zum Platz (zu + datif ; zum = zu dem, zur = zu der).\n'
        + '• Pour traverser : über, durch + accusatif : über die Brücke, durch den Park.\n'
        + '• Contractions : am = an dem, beim = bei dem, vom = von dem.' },
      questions: [
        choice('q1', 'Gehen Sie geradeaus bis … Ampel.', [['zur', true], ['zum'], ['zu die']],
          'bis zu + datif ; die Ampel est féminin : zu der → zur.'),
        choice('q2', 'Das Café ist gegenüber … Bahnhof.', [['den'], ['dem', true], ['der']],
          'gegenüber + datif ; der Bahnhof est masculin : dem Bahnhof.'),
        choice('q3', 'Biegen Sie an … Kreuzung links ab.', [['die'], ['dem'], ['der', true]],
          'an pour un endroit où l’on se trouve (Wo ?) : datif ; die Kreuzung est féminin : an der Kreuzung.'),
        choice('q4', 'Die Haltestelle ist direkt neben … Museum.', [['den'], ['die'], ['das'], ['dem', true]],
          'neben, pour situer : datif ; das Museum est neutre : dem Museum.'),
        fill('q5', 'Complétez avec une contraction.', 'Gehen Sie bis [[1]] Brandenburger Tor. Das Hotel ist [[2]] Ende der Straße.', [['zum'], ['am']],
          'das Tor (neutre) : zu dem → zum. das Ende : an dem → am.'),
        fill('q6', 'Complétez avec l’article au datif.', 'Der Eingang ist hinter [[1]] Kirche, zwischen [[2]] Park und dem Rathaus.', [['der'], ['dem']],
          'Pour situer, datif : die Kirche → der Kirche ; der Park → dem Park.'),
        fill('q7', 'Complétez avec l’article : attention, on traverse.', 'Gehen Sie über [[1]] Brücke und dann durch [[2]] Park.', [['die'], ['den']],
          'über (traverser) et durch sont ici suivis de l’accusatif : die Brücke, den Park.'),
        fill('q8', 'Complétez avec l’article au datif (das Hotel, die Treppen).', 'Der Bus hält vor [[1]] Hotel. Die Toiletten sind neben [[2]] Treppen.',
          [['dem'], ['den']],
          'vor dem Hotel (neutre) ; neben den Treppen (pluriel : den, et le nom prend -n).'),
        order('q9', 'Remettez les mots dans l’ordre. Commencez par « Gehen Sie ».', [['Gehen Sie', 'an der Kreuzung', 'nach rechts', 'und dann', 'immer geradeaus.']],
          'Impératif avec Sie en tête, le lieu (an der Kreuzung), la direction, puis la suite du chemin.'),
        match('q10', 'Associez chaque contraction à sa forme longue.', [['zum', 'zu dem'], ['zur', 'zu der'], ['am', 'an dem'], ['beim', 'bei dem'], ['vom', 'von dem']],
          'Ces contractions réunissent la préposition et l’article au datif.'),
      ],
    },
    // --- 22 · dieser, welcher (a2-einkaufen) --------------------------------------------------------------------------
    {
      id: 'a2-x-gram-22', title: 'dieser et welcher : ce pull-ci, quelle taille ?', tags: [thema('einkaufen'), gram('dieser-welcher-adjectif')],
      difficulty: 2, estimatedMinutes: 9,
      lesson: { description: 'Choisissez ou écrivez la forme de dieser, de welcher et de l’adjectif.\n\n'
        + 'RAPPEL\n'
        + '• dieser (ce … -ci) et welcher (quel ?) se déclinent comme der : dieser / welcher Rock, diese / welche Jacke, '
        + 'dieses / welches Hemd, diese / welche Schuhe.\n'
        + '• Accusatif masculin : diesen, welchen : Welchen Pullover nimmst du? – Diesen hier.\n'
        + '• Datif : diesem (masculin, neutre), dieser (féminin), diesen + -n (pluriel) : in welcher Größe? mit diesen Schuhen.\n'
        + '• Après dieser et welcher, l’adjectif se termine comme après der : diese blaue Jacke, diesen warmen Mantel.' },
      questions: [
        choice('q1', '… Jacke gefällt dir besser, die rote oder die blaue?', [['Welche', true], ['Welcher'], ['Welches']],
          'die Jacke est féminin, sujet du verbe : welche (comme die).'),
        choice('q2', 'Ich nehme … Pullover hier.', [['dieser'], ['diesen', true], ['dieses']],
          'der Pullover, complément de nehmen : accusatif masculin, diesen (comme den).'),
        choice('q3', 'In … Geschäft hast du die Schuhe gekauft?', [['welchen'], ['welcher'], ['welchem', true]],
          'in pour un lieu (Wo ?) : datif ; das Geschäft est neutre : welchem (comme dem).'),
        choice('q4', 'Wie viel kosten diese … Schuhe?', [['schwarz'], ['schwarzes'], ['schwarzer'], ['schwarzen', true]],
          'Après diese au pluriel, l’adjectif prend -en, comme après die : diese schwarzen Schuhe.'),
        fill('q5', 'Complétez avec welch- et dies-.', '[[1]] Hemd möchten Sie anprobieren? – [[2]] hier, bitte.', [['Welches'], ['Dieses']],
          'das Hemd, neutre, accusatif : welches, dieses (comme das).'),
        fill('q6', 'Complétez avec dieser au datif.', 'Ich suche eine Hose zu [[1]] Bluse. Mit [[2]] Schuhen kann ich nicht laufen.', [['dieser'], ['diesen']],
          'zu et mit + datif : die Bluse → dieser Bluse ; die Schuhe → diesen Schuhen.'),
        fill('q7', 'Complétez avec les adjectifs warm, puis grün.', 'Dieser [[1]] Mantel ist sehr teuer, aber diese [[2]] Mütze ist billig.', [['warme'], ['grüne']],
          'Au nominatif singulier, après dieser ou diese : -e (comme après der et die).'),
        fill('q8', 'Complétez avec les adjectifs rot, puis warm.', 'Ich nehme diesen [[1]] Schal und diese [[2]] Handschuhe.', [['roten'], ['warmen']],
          'Accusatif masculin après diesen : -en. Pluriel après diese : -en.'),
        order('q9', 'Remettez les mots dans l’ordre.', [['In', 'welcher', 'Farbe', 'gibt es', 'diese', 'Jacke', 'noch?']],
          'Question : le groupe In welcher Farbe en 1re position, puis le verbe gibt es, puis le complément diese Jacke.'),
        match('q10', 'Associez chaque nom à la bonne forme de dieser.',
          [['der Mantel (accusatif)', 'diesen Mantel'], ['die Tasche', 'diese Tasche'], ['das Kleid', 'dieses Kleid'], ['die Schuhe (datif)', 'diesen Schuhen'],
            ['der Laden (datif)', 'diesem Laden']],
          'dieser prend les mêmes terminaisons que l’article der : den → diesen, das → dieses, dem → diesem.'),
      ],
    },
  ],
};

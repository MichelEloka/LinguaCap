// Banque B1 · prononciation (lot R5, EVO-045) : six séries de huit questions. Entendre (paire minimale : un mot isolé lu
// par Thorsten), analyser (accent, mélodie, coup de glotte), puis répéter à voix haute des phrases du B1 (répétitions
// validées, lues en alternance par Kerstin et Thorsten ; seuil du niveau posé par la construction). Consignes en allemand
// simple avec leur traduction ([fr]), explications en français, comparées au français et à la position de la bouche.
import { bi, choice, laut, niveau, son, support, thema } from '../../lib.mjs';

const { K, speak, consigne } = niveau('b1');

/** Répétition validée lue par Kerstin ou par Thorsten (voix fixée pour alterner dans chaque série). */
const kerstin = (id, text, explanation, accept) => ({ ...speak(id, text, explanation, accept), voice: 'sprecherin' });
const thorsten = (id, text, explanation, accept) => ({ ...speak(id, text, explanation, accept), voice: 'sprecher' });

/** Mot isolé à reconnaître, lu par Thorsten au débit posé du lexique B1. Titre neutre : il ne trahit pas la réponse. */
const mot = (key, word, title) => son(key, title, [['sprecher', word]], { audioProfile: 'b1-lexique' });

const REGEL = 'REGEL\n[fr] Règle';

export default {
  type: 'pron',
  objective: 'Affiner la prononciation au B1 : voyelles longues et brèves dans les mots du quotidien, les deux ch, chs et les mots '
    + 'empruntés, le coup de glotte sans liaison à la française, l’accent des mots savants et composés, l’accent de phrase et la mélodie.',
  series: [
    // 1 · Voyelles longues et brèves, ü et ö
    {
      id: 'b1-x-pron-01', title: 'Voyelles longues et brèves, ü et ö : Höhle ou Hölle ?',
      tags: [laut('vokallaenge'), laut('umlaute'), thema('wohnen')], difficulty: 1, estimatedMinutes: 9,
      lesson: { description: `${bi('Hören Sie jedes Wort und wählen Sie das Wort, das Sie hören. Sprechen Sie dann die Sätze nach.', 'Écoutez chaque mot et choisissez celui que vous entendez, puis répétez les phrases à voix haute.')}

${REGEL}
• ${bi('Lange Vokale stehen oft vor einem einzelnen Konsonanten oder sind durch h, ie oder einen doppelten Vokal markiert: Höhle, fühlen, Staat.', 'Les voyelles longues précèdent souvent une seule consonne, ou sont marquées par h, ie ou une voyelle double.')}
• ${bi('Kurze Vokale stehen meist vor zwei oder mehr Konsonanten: Hölle, füllen, Stadt.', 'Les voyelles brèves précèdent le plus souvent deux consonnes ou plus.')}
• ${bi('Lange Vokale sind geschlossen, kurze offen: Das lange ö klingt wie „eu“ in „peu“, das kurze wie „eu“ in „peur“.', 'Les voyelles longues sont fermées, les brèves ouvertes : ö long comme dans « peu », ö bref comme dans « peur ».')}
• ${bi('Bei ü und ö bleiben die Lippen rund, auch in langen Wörtern.', 'Pour ü et ö, gardez les lèvres arrondies, même dans les mots longs.')}` },
      questions: [
        choice('q1', K.hoerenWaehlen, [['Höhle'], ['Hölle', true], ['Hülle']],
          'On entend « Hölle » (l’enfer) : ö bref et ouvert, le « eu » de « peur », coupé par ll. Höhle (la grotte) a un ö long et fermé, le « eu » de « peu » ; Hülle (l’enveloppe, la housse) a un ü.'),
        choice('q2', K.hoerenWaehlen, [['fühlen', true], ['füllen'], ['fallen']],
          'On entend « fühlen » (sentir, ressentir) : ü long et tenu, signalé par le h muet. füllen (remplir) a un ü bref devant ll ; fallen (tomber) a un a.'),
        choice('q3', K.hoerenWaehlen, [['Stadt'], ['Stab'], ['Staat', true]],
          'On entend « Staat » (l’État) : a long, noté par la voyelle double. Stadt (la ville) a un a bref et se prononce comme statt ; Stab (le bâton) finit par un son p.'),
        kerstin('q4', 'Wir suchen eine ruhige Wohnung mit Garten.',
          'ruhige : u long, le h est muet ; devant la voyelle de la terminaison, -ig- se dit avec un g sonore. Wohnung : o long et fermé. Garten : a bref, accent sur GAR.'),
        thorsten('q5', 'Die Nachbarn im zweiten Stock sind sehr nett.',
          'Stock et nett : voyelles brèves et ouvertes, coupées net. sehr : e long et fermé, le h est muet. Nachbarn : après a, le ch se forme au fond de la bouche.'),
        kerstin('q6', 'Im Flur stehen schon wieder fremde Fahrräder.',
          'Flur : « ou » long. stehen et wieder : voyelles longues (e, ie). fremde : e bref. Fahrräder : a long, puis ä long, un « è » tenu.'),
        thorsten('q7', 'Ich fühle mich in meiner neuen Wohnung wohl.',
          'fühle : ü long, le u français tenu, lèvres arrondies. wohl : o long, comme dans « beau ». mich : souffle doux de ich, la langue près du palais.'),
        kerstin('q8', 'Könnten Sie bitte die Mülltonnen in den Hof stellen?',
          'Könnten et Mülltonnen : ö et ü brefs, lèvres arrondies, coupés net par la consonne double. Hof : o long et fermé. Question polie : ton doux et régulier.'),
      ],
      placements: [support('b1-x-pron-01-hoelle', { questionId: 'q1' }), support('b1-x-pron-01-fuehlen', { questionId: 'q2' }),
        support('b1-x-pron-01-staat', { questionId: 'q3' })],
    },

    // 2 · ch, chs, sch et les mots empruntés
    {
      id: 'b1-x-pron-02', title: 'ch, chs et sch : welche, wachsen, Chef',
      tags: [laut('ich-ach'), laut('s-laute'), thema('arbeit')], difficulty: 2, estimatedMinutes: 9,
      lesson: { description: `${bi('Hören Sie jedes Wort und wählen Sie das Wort, das Sie hören. Beantworten Sie die Frage und sprechen Sie dann die Sätze nach.', 'Écoutez chaque mot et choisissez celui que vous entendez, répondez à la question, puis répétez les phrases à voix haute.')}

${REGEL}
• ${bi('Nach a, o, u und au spricht man den ch-Laut hinten im Mund: machen, Fach, Buchhaltung.', 'Après a, o, u et au, le ch se forme au fond de la bouche, comme un r français soufflé.')}
• ${bi('Nach den anderen Vokalen und nach l, n, r spricht man ihn vorne, am harten Gaumen: wichtig, Gespräch, welche, durch.', 'Après les autres voyelles et après l, n, r, il se forme à l’avant, contre le palais : un souffle doux, sans le « ch » français.')}
• ${bi('chs spricht man meist wie ks: sechs, wachsen, wechseln.', 'chs se dit le plus souvent « ks ».')}
• ${bi('Am Wortanfang hängt es von der Herkunft ab: Chef und Chance wie sch, Charakter und Chor wie k.', 'En début de mot, tout dépend de l’origine du mot : sch dans Chef, k dans Charakter.')}
• ${bi('Die Endung -ig spricht man wie ich: wichtig, fertig. Folgt ein Vokal, hört man g: wichtige.', 'La fin -ig se dit comme ich ; devant une voyelle, on entend un g.')}` },
      questions: [
        choice('q1', K.hoerenWaehlen, [['Wäsche'], ['Welle'], ['welche', true]],
          'On entend « welche » (lesquels, lesquelles) : après l, le ch est le souffle doux de ich. Wäsche (le linge) contient sch, le « ch » de « chat » ; Welle (la vague) n’a pas de ch.'),
        choice('q2', K.hoerenWaehlen, [['wachsen', true], ['waschen'], ['wachen']],
          'On entend « wachsen » (grandir, augmenter) : chs se dit « ks ». waschen (laver) contient sch ; wachen (veiller) a le ch du fond de la bouche, sans s.'),
        choice('q3', consigne('Wie spricht man das ch in „Chef“ aus?', 'Comment prononce-t-on le ch de « Chef » ?'),
          [['wie k in „Kaffee“'], ['wie sch in „Schule“', true], ['wie ch in „ich“']],
          'Chef vient du français : ch s’y prononce comme sch, « chèf ». Dans Charakter ou Chor, d’origine grecque, il se dit k ; le souffle doux de ich n’apparaît pas dans ce mot.'),
        thorsten('q4', 'Ich habe nächste Woche ein wichtiges Gespräch.',
          'nächste et Gespräch : ä suivi du souffle doux de ich. wichtiges : le premier ch est celui de ich ; devant la voyelle de la terminaison, -ig- se dit avec un g sonore. Woche : ch du fond de la bouche, après o.'),
        kerstin('q5', 'Die Besprechung findet am Mittwoch statt.',
          'Besprechung : après e, souffle doux de ich. Mittwoch : après o, ch du fond de la bouche. statt : au début du mot, st se dit « cht ».'),
        thorsten('q6', 'Wir suchen dringend eine Fachkraft für die Buchhaltung.',
          'suchen, Fachkraft, Buchhaltung : trois ch du fond de la bouche, après u et a. Dans Buchhaltung, soufflez ensuite le h de -haltung.'),
        kerstin('q7', 'Ich möchte gern sechs Monate im Ausland arbeiten.',
          'ich et möchte : souffle doux près du palais. sechs : chs se dit « ks », « zèks ». Ausland : attaquez le au nettement, sans liaison avec im.',
          ['Ich möchte gern sechs Monate im Ausland arbeiten.', 'Ich möchte gern 6 Monate im Ausland arbeiten.']),
        thorsten('q8', 'Das ist eine echte Chance für mich.',
          'echte et mich : souffle doux de ich. Chance, emprunté au français, commence par sch et garde une voyelle nasale : « chanse ».'),
      ],
      placements: [support('b1-x-pron-02-welche', { questionId: 'q1' }), support('b1-x-pron-02-wachsen', { questionId: 'q2' })],
    },

    // 3 · Coup de glotte et enchaînements
    {
      id: 'b1-x-pron-03', title: 'Coup de glotte : pas de liaison à la française',
      tags: [laut('h-anlaut'), laut('rhythmus'), thema('unterwegs')], difficulty: 2, estimatedMinutes: 9,
      lesson: { description: `${bi('Hören Sie das Wort und wählen Sie. Beantworten Sie die Frage und sprechen Sie dann die Sätze nach.', 'Écoutez le mot et choisissez, répondez à la question, puis répétez les phrases à voix haute.')}

${REGEL}
• ${bi('Beginnt ein Wort mit einem Vokal, macht man davor einen kurzen Stopp im Hals: den Knacklaut. Er | arbeitet | am | Abend.', 'Devant un mot qui commence par une voyelle, l’allemand marque un petit arrêt dans la gorge : le coup de glotte.')}
• ${bi('Es gibt keine Bindung wie im Französischen: nicht „e-rarbeitet“, sondern „er | arbeitet“.', 'Pas de liaison ni d’enchaînement comme en français.')}
• ${bi('Den Knacklaut gibt es auch im Wort, vor einem Wortteil mit Vokal: be|achten, ver|ändern, Abend|essen.', 'Le coup de glotte existe aussi à l’intérieur d’un mot, devant une partie qui commence par une voyelle.')}
• ${bi('Er unterscheidet sogar Wörter: vereisen (ver|eisen) und verreisen.', 'Il distingue même des mots : vereisen (geler) et verreisen (partir en voyage).')}` },
      questions: [
        choice('q1', K.hoerenWaehlen, [['vereisen'], ['verweisen'], ['verreisen', true]],
          'On entend « verreisen » (partir en voyage) : le r se prononce au début de -reisen, sans arrêt. Dans vereisen (geler, se couvrir de glace), un petit coup de glotte sépare ver- et -eisen ; verweisen (renvoyer à) contient un v.'),
        choice('q2', consigne('In welchem Wort hört man im Wortinneren einen Knacklaut?', 'Dans quel mot entend-on un coup de glotte à l’intérieur du mot ?'),
          [['beachten', true], ['Bahnhof'], ['gehen']],
          'beachten se compose de be- et de achten : on marque un petit arrêt de gorge devant le a. Dans Bahnhof, le a suit directement le b ; dans gehen, le e suit un h muet, sans arrêt.'),
        kerstin('q3', 'Am Abend essen wir oft im Hotel.',
          'Am, Abend, essen, oft, im : cinq mots qui commencent par une voyelle. Attaquez chacun d’un petit coup de glotte, sans liaison : « am | Abend », jamais « a-mabend ».'),
        thorsten('q4', 'Er ist erst um acht Uhr angekommen.',
          'er, ist, erst, um, acht, Uhr : six attaques vocaliques à la suite. angekommen est accentué sur AN ; ne liez pas um et acht.',
          ['Er ist erst um acht Uhr angekommen.', 'Er ist erst um 8 Uhr angekommen.']),
        kerstin('q5', 'Ich habe meinen Urlaub in Österreich verbracht.',
          'in | Österreich : pas de liaison, attaquez le ö nettement. Urlaub : accent sur UR, le r s’entend à peine. verbracht : ch du fond de la bouche, après a.'),
        thorsten('q6', 'Wir müssen den Termin noch einmal vereinbaren.',
          'vereinbaren : ver | einbaren, avec un petit arrêt devant ein ; l’accent tombe sur EIN. noch | einmal : pas de liaison entre les deux mots.'),
        kerstin('q7', 'Am Ende ist alles anders als erwartet.',
          'Sept mots commencent par une voyelle : am, Ende, ist, alles, anders, als, erwartet. Gardez des attaques nettes mais légères, pour que la phrase reste fluide.'),
        thorsten('q8', 'Bitte beachten Sie die Änderungen im Fahrplan.',
          'beachten : be | achten, coup de glotte devant le a. Änderungen : attaque nette sur le ä, accent sur ÄN. Fahrplan : composé accentué sur FAHR.'),
      ],
      placements: [support('b1-x-pron-03-verreisen', { questionId: 'q1' })],
    },

    // 4 · Accent de mot
    {
      id: 'b1-x-pron-04', title: 'Accent de mot : mots savants, composés et familles de mots',
      tags: [laut('wortakzent'), thema('lernen')], difficulty: 2, estimatedMinutes: 9,
      lesson: { description: `${bi('Beantworten Sie die Fragen zur Betonung. Sprechen Sie dann die Sätze nach und betonen Sie die richtige Silbe.', 'Répondez aux questions sur l’accent, puis répétez les phrases en appuyant sur la bonne syllabe.')}

${REGEL}
• ${bi('Deutsche Wörter betont man meist auf der ersten Silbe: ARbeit, LEben, PRÜfung.', 'Les mots allemands sont le plus souvent accentués sur la première syllabe.')}
• ${bi('Untrennbare Vorsilben (be-, ver-, er-, ent-) sind unbetont: erFAHrung, verSTEhen.', 'Les préfixes inséparables ne sont jamais accentués.')}
• ${bi('Komposita betont man auf dem ersten Wort: ARbeitsplatz, SPRACHschule.', 'Les mots composés sont accentués sur le premier mot.')}
• ${bi('Fremdwörter betont man oft am Ende: UniversiTÄT, InformaTION, stuDIEren, KulTUR.', 'Les mots d’origine étrangère sont souvent accentués vers la fin : -ität, -tion, -ieren.')}
• ${bi('In einer Wortfamilie kann der Akzent wandern: PoliTIK, PoLItiker, poLItisch.', 'Dans une même famille de mots, l’accent peut changer de place.')}` },
      questions: [
        choice('q1', consigne('Wo liegt die Betonung in „Universität“?', 'Où tombe l’accent dans « Universität » ?'),
          [['auf „-tät“', true], ['auf „U-“'], ['auf „-ver-“']],
          'Les mots en -ität portent l’accent sur cette dernière syllabe : universi-TÄT, quali-TÄT. Ici, l’habitude française d’accentuer la fin tombe juste ; accentuer U-, ce serait appliquer à tort la règle des mots allemands.'),
        choice('q2', consigne('Welches Wort betont man auf der ersten Silbe?', 'Quel mot est accentué sur la première syllabe ?'),
          [['die Erfahrung'], ['der Arbeitsplatz', true], ['studieren']],
          'Arbeitsplatz est un mot composé : l’accent tombe sur son premier élément, AR-beitsplatz. Erfahrung a un préfixe inaccentué (er-FAH-rung) ; studieren, en -ieren, est accentué sur -DIE-.'),
        choice('q3', consigne('In welchem Wort liegt die Betonung auf „-tik“?', 'Dans quel mot l’accent tombe-t-il sur « -tik » ?'),
          [['Politiker'], ['politisch'], ['Politik', true]],
          'Politik est accentué sur la dernière syllabe : po-li-TIK. Dans Politiker et politisch, l’accent recule sur -LI- : dans une même famille, il peut changer de place.'),
        kerstin('q4', 'Ich möchte an der Universität Informatik studieren.',
          'Trois mots d’origine étrangère, accentués vers la fin : universi-TÄT, infor-MA-tik, stu-DIE-ren. Les syllabes non accentuées restent courtes et légères.'),
        thorsten('q5', 'Die Ausbildung dauert drei Jahre.',
          'Ausbildung : composé de aus et de Bildung, accentué sur AUS. dauert : accent sur DAU, la fin -ert reste légère.',
          ['Die Ausbildung dauert drei Jahre.', 'Die Ausbildung dauert 3 Jahre.']),
        kerstin('q6', 'Haben Sie schon Erfahrung mit Kunden?',
          'Erfahrung : le préfixe er- reste léger, l’accent tombe sur -FAH-, avec un a long. Kunden : accent sur KUN. Question fermée : la voix monte à la fin.'),
        thorsten('q7', 'Wir organisieren eine Informationsveranstaltung für neue Studenten.',
          'organisieren : accent sur -SIE-. Informationsveranstaltung : l’accent principal tombe sur le premier mot du composé, sur -TION ; -veranstaltung garde un accent plus faible. Studenten : stu-DEN-ten.'),
        kerstin('q8', 'Die Politiker diskutieren über die Bildungspolitik.',
          'Politiker : po-LI-ti-ker. diskutieren : accent sur -TIE-. Bildungspolitik : dans ce composé, l’accent principal tombe sur le premier mot, BIL-dungspolitik.'),
      ],
      placements: [],
    },

    // 5 · Accent de phrase
    {
      id: 'b1-x-pron-05', title: 'Accent de phrase : information nouvelle et contraste',
      tags: [laut('satzakzent'), thema('konsum')], difficulty: 3, estimatedMinutes: 9,
      lesson: { description: `${bi('Beantworten Sie die Fragen zum Satzakzent. Sprechen Sie dann die Sätze nach und betonen Sie das wichtigste Wort.', 'Répondez aux questions sur l’accent de phrase, puis répétez les phrases en mettant en relief le mot le plus important.')}

${REGEL}
• ${bi('Der Satzakzent liegt auf der wichtigsten neuen Information: Ich habe die Jacke letzte WOche gekauft.', 'L’accent de phrase tombe sur l’information nouvelle la plus importante.')}
• ${bi('Bei einem Kontrast betont man die Wörter, die sich unterscheiden: Ich wollte die BLAUe Jacke, nicht die SCHWARze.', 'Pour opposer deux éléments, on accentue les mots qui diffèrent.')}
• ${bi('Artikel, Pronomen und Modalpartikeln wie ja, doch oder mal sind meist unbetont.', 'Articles, pronoms et particules comme ja, doch ou mal restent généralement inaccentués.')}
• ${bi('Die betonte Silbe ist lauter, länger und etwas höher.', 'La syllabe accentuée est plus forte, plus longue et un peu plus haute.')}` },
      questions: [
        choice('q1', consigne('„Wann haben Sie die Jacke gekauft?“ – „Ich habe sie letzte Woche gekauft.“ Welches Wort trägt in der Antwort den Satzakzent?', 'Quel mot porte l’accent de phrase dans la réponse ?'),
          [['habe'], ['Woche', true], ['gekauft']],
          'La question porte sur le moment : l’information nouvelle est « letzte Woche », et l’accent tombe sur Woche. gekauft reprend une information déjà connue : il reste inaccentué.'),
        choice('q2', consigne('„Ich wollte die blaue Jacke, nicht die schwarze.“ Welche Wörter betont man?', 'Quels mots accentue-t-on ?'),
          [['wollte und Jacke'], ['Jacke und nicht'], ['blaue und schwarze', true]],
          'On oppose deux couleurs : blaue et schwarze portent l’accent. Jacke est connu des deux côtés de la phrase : il reste inaccentué.'),
        choice('q3', consigne('Ist „ja“ in „Das ist ja teuer!“ betont?', '« ja » est-il accentué dans cette phrase ?'),
          [['Nein, die Partikel bleibt unbetont', true], ['Ja, sie trägt den Hauptakzent'], ['Ja, wie bei einer Antwort']],
          'Dans « Das ist ja teuer! », ja est une particule qui marque la surprise : elle reste inaccentuée, et l’accent tombe sur TEUer. Accentué, JA serait la réponse « oui ».'),
        thorsten('q4', 'Ich möchte die Jacke umtauschen, sie ist zu klein.',
          'Dans la première partie, l’accent tombe sur JAcke ; dans la seconde, sur KLEIN, la raison de l’échange. umtauschen : verbe séparable, accentué sur UM.'),
        kerstin('q5', 'Nicht der Preis ist das Problem, sondern die Qualität.',
          'On oppose Preis et Qualität : ce sont les deux mots accentués. Qualität : qu se dit « kv », et l’accent tombe sur -TÄT.'),
        thorsten('q6', 'Das ist ja wirklich ärgerlich!',
          'ja reste léger ; l’accent principal tombe sur ÄR-gerlich. wirklich et ärgerlich finissent par le souffle doux de ich.'),
        kerstin('q7', 'Können Sie mir das Geld zurückgeben?',
          'L’accent de phrase tombe sur Geld, l’objet de la demande. zurückgeben : la particule zurück est accentuée sur -RÜCK.'),
        thorsten('q8', 'Ich wollte zwei Hemden bestellen, nicht drei.',
          'On oppose deux nombres : accentuez ZWEI et DREI. Hemden et bestellen restent sans accent fort : ils sont déjà connus.',
          ['Ich wollte zwei Hemden bestellen, nicht drei.', 'Ich wollte 2 Hemden bestellen, nicht 3.']),
      ],
      placements: [],
    },

    // 6 · Mélodie
    {
      id: 'b1-x-pron-06', title: 'Mélodie : questions, énumérations et phrases longues',
      tags: [laut('satzmelodie'), laut('rhythmus'), thema('kultur')], difficulty: 3, estimatedMinutes: 9,
      lesson: { description: `${bi('Beantworten Sie die Fragen zur Satzmelodie. Sprechen Sie dann die Sätze nach.', 'Répondez aux questions sur la mélodie de la phrase, puis répétez les phrases à voix haute.')}

${REGEL}
• ${bi('W-Fragen: Die Stimme fällt am Ende. Ja-Nein-Fragen: Die Stimme steigt.', 'Question en W : la voix descend à la fin. Question fermée : elle monte.')}
• ${bi('Aufzählungen: Die Stimme steigt bei jedem Element und fällt erst beim letzten.', 'Énumération : la voix monte sur chaque élément et ne descend qu’au dernier.')}
• ${bi('Steht der Nebensatz vorne, bleibt die Stimme am Komma oben. Sie fällt erst am Satzende.', 'Quand la subordonnée vient en premier, la voix reste haute à la virgule et ne descend qu’à la fin.')}
• ${bi('Eine indirekte Frage in einer Aussage klingt wie eine Aussage: Ich weiß nicht, wann der Film beginnt.', 'Une question indirecte dans une affirmation a la mélodie d’une affirmation : la voix descend.')}` },
      questions: [
        choice('q1', consigne('Frage: „Kommst du mit ins Konzert?“ Wie endet die Stimme?', 'Comment la voix finit-elle cette question ?'),
          [['Sie steigt', true], ['Sie fällt'], ['Sie bleibt gleich']],
          'Kommst du mit ins Konzert? attend la réponse oui ou non : la voix monte à la fin. Elle descendrait dans une question en W, comme Wann beginnt das Konzert?'),
        choice('q2', consigne('„Wir brauchen Getränke, Teller und Gläser.“ Wo fällt die Stimme?', 'Où la voix descend-elle ?'),
          [['nach „Getränke“'], ['nach „Teller“'], ['am Ende, bei „Gläser“', true]],
          'Dans une énumération, la voix monte sur chaque élément pour annoncer la suite, et ne descend qu’au dernier, Gläser : c’est le signal que la liste est terminée.'),
        choice('q3', consigne('„Wenn es regnet, bleiben wir zu Hause.“ Was macht die Stimme am Komma?', 'Que fait la voix à la virgule ?'),
          [['Sie fällt ganz nach unten'], ['Sie bleibt oben', true], ['Sie steigt stark wie bei einer Frage']],
          'À la virgule, la voix reste en suspens, un peu haute : la phrase n’est pas finie. Elle ne descend qu’à la fin, sur Hause. Si elle descendait à la virgule, on croirait que vous avez terminé.'),
        kerstin('q4', 'Wann beginnt die Vorstellung heute Abend?',
          'Question en W : la voix descend à la fin, sur Abend. Vorstellung : accent sur VOR. Gardez une attaque nette sur le a de Abend.'),
        thorsten('q5', 'Hast du Lust, am Samstag ins Theater zu gehen?',
          'Question fermée : la voix monte à la fin. Theater : th se dit t, et l’accent tombe sur -A- (te-A-ter). Lust : u bref.'),
        kerstin('q6', 'Wir brauchen noch Getränke, Teller und Gläser.',
          'La voix monte légèrement sur Getränke et sur Teller, puis descend sur Gläser : la liste est finie. Getränke : accent sur -TRÄN-.'),
        thorsten('q7', 'Wenn es regnet, findet das Fest im Saal statt.',
          'La voix reste haute sur regnet, à la virgule, puis descend à la fin, sur statt. Fest et Saal portent les accents principaux.'),
        kerstin('q8', 'Ich weiß nicht, wann der Film genau beginnt.',
          'La question indirecte introduite par wann a la mélodie d’une affirmation : la voix descend à la fin, sur beginnt. Le verbe conjugué se place à la fin de la subordonnée.'),
      ],
      placements: [],
    },
  ],
  media: [
    mot('b1-x-pron-01-hoelle', 'Hölle', 'Mot à reconnaître : ö long ou bref'),
    mot('b1-x-pron-01-fuehlen', 'fühlen', 'Mot à reconnaître : ü long ou bref'),
    mot('b1-x-pron-01-staat', 'Staat', 'Mot à reconnaître : a long ou bref'),
    mot('b1-x-pron-02-welche', 'welche', 'Mot à reconnaître : ch ou sch'),
    mot('b1-x-pron-02-wachsen', 'wachsen', 'Mot à reconnaître : chs, sch ou ch'),
    mot('b1-x-pron-03-verreisen', 'verreisen', 'Mot à reconnaître : coup de glotte ou r'),
  ],
};

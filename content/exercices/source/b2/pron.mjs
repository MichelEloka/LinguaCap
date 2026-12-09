// Banque B2 · prononciation (lot R5, EVO-045) : six séries de huit questions. Analyser (réductions, groupes de consonnes,
// accent de mot et de phrase, mélodie des phrases longues), entendre (une phrase chiffrée, une paire de mots lue par
// Thorsten), puis répéter à voix haute des phrases du B2 (répétitions validées, lues en alternance par Kerstin et
// Thorsten ; seuil du niveau posé par la construction). Consignes et explications en allemand avec aide repliée ([fr?]).
import { aide, choice, gram, laut, niveau, son, support, thema } from '../../lib.mjs';

const { K, speak, consigne } = niveau('b2');

/** Répétition validée lue par Kerstin ou par Thorsten (voix fixée pour alterner dans chaque série). */
const kerstin = (id, text, explanation, accept) => ({ ...speak(id, text, explanation, accept), voice: 'sprecherin' });
const thorsten = (id, text, explanation, accept) => ({ ...speak(id, text, explanation, accept), voice: 'sprecher' });

const REGELN = 'REGELN\n[fr?] Règles';

export default {
  type: 'pron',
  objective: 'Parler avec fluidité au B2 : réductions et enchaînements de la langue courante sans liaison à la française, '
    + 'groupes de consonnes, accent des verbes à particule, des composés et des mots savants, accent de contraste et '
    + 'particules modales, pauses et mélodie des phrases longues, nombres et mots techniques.',
  series: [
    // 1 · Réductions et enchaînements
    {
      id: 'b2-x-pron-01', title: 'Reduktionen im Alltag: Endsilben und Verschleifungen',
      tags: [laut('rhythmus'), thema('arbeitswelt')], difficulty: 2, estimatedMinutes: 10,
      lesson: { description: `${aide('Beantworten Sie die Fragen. Sprechen Sie dann die Sätze flüssig nach: Verbinden Sie die Wörter, aber lassen Sie keines weg.', 'Répondez aux questions, puis répétez les phrases avec fluidité : enchaînez les mots sans en supprimer aucun.')}

${REGELN}
• ${aide('In flüssiger Rede wird die Endung „-en“ oft verkürzt: „haben“ klingt wie „habm“, „gesehen“ wie „gesehn“, „morgen“ wie „morgn“.', 'À débit naturel, la terminaison -en s’abrège : « habm », « gesehn », « morgn ».')}
• ${aide('Kurze Wörter verschmelzen: „geht es“ wird zu „geht’s“, „hast du“ zu „haste“, „eine“ zu „’ne“.', 'Les petits mots fusionnent : « geht’s », « haste », « ’ne ».')}
• ${aide('Anders als im Französischen gibt es keine Bindung über die Wortgrenze: Vor einem Vokal setzt man neu an, zum Beispiel „mit | einem“.', 'Contrairement au français, pas de liaison : devant une voyelle, on repart avec un petit coup de glotte (« mit | einem »).')}
• ${aide('Unbetonte Wörter wie „es“, „ein“ oder „mal“ werden kurz und leise, die betonten Silben bleiben deutlich.', 'Les mots inaccentués deviennent brefs et faibles ; les syllabes accentuées restent nettes.')}` },
      questions: [
        choice('q1', consigne('Wie klingt „haben“ meistens, wenn man schnell und natürlich spricht?', 'Comment sonne le plus souvent « haben » à débit rapide et naturel ?'),
          [['wie „habm“: Das „e“ der Endung fällt weg.', true], ['mit deutlichem „e“ wie in „Bett“'], ['mit Betonung auf „-ben“']],
          aide('In flüssiger Rede fällt das „e“ der Endung „-en“ oft weg. Nach „b“ oder „p“ wird das „n“ zu „m“: „habm“. Die Betonung bleibt auf „ha-“. Ein deutliches „e“ klingt hier wie vorgelesen.',
            'À débit naturel, le e de -en tombe ; après b ou p, le n devient m : « habm ». C’est l’allemand courant, pas un relâchement. L’accent reste sur « ha- » ; un e bien prononcé sonne comme une lecture.')),
        choice('q2', consigne('Was bedeutet „Haste mal ’ne Minute?“ in der Alltagssprache?', 'Que signifie « Haste mal ’ne Minute? » en langue familière ?'),
          [['Hattest du eine Minute?'], ['Hast du mal eine Minute?', true], ['Hast du mal einen Moment Zeit gehabt?']],
          aide('„Haste“ steht für „hast du“, „’ne“ für „eine“. Solche Verschleifungen hört man im Alltag ständig, besonders mit „du“ und mit dem Artikel „ein“. Geschrieben werden sie nur in sehr informellen Texten.',
            '« Haste » = « hast du », « ’ne » = « eine », comme « t’as » pour « tu as » en français familier. Il faut les comprendre à l’oral ; à l’écrit, on garde les formes complètes.')),
        kerstin('q3', 'Wir haben uns lange nicht gesehen, wie geht es dir denn so?',
          aide('„haben“ klingt wie „habm“, „gesehen“ wie „gesehn“, „geht es“ wie „geht’s“. Sprechen Sie ohne Pause bis zum Komma und betonen Sie „lange“. „denn“ und „so“ bleiben leicht und unbetont.',
            '« habm », « gesehn », « geht’s » : enchaînez jusqu’à la virgule, accent sur « lange ». « denn so » reste léger. Le r de « dir » se fond en un petit « a ».')),
        thorsten('q4', 'Können wir die Besprechung auf morgen verschieben? Ich schaffe es heute nicht mehr.',
          aide('„Können wir“ klingt fast wie „Könn’ wir“, „morgen“ wie „morgn“. Das „ch“ in „Besprechung“ und „nicht“ ist der weiche Laut von „ich“. Am Ende jedes Satzes fällt die Stimme.',
            '« Können wir » se rapproche de « könn’ wir », « morgen » de « morgn ». ch de « Besprechung », « nicht » : souffle doux contre le palais. « verschieben » : accent sur « -schie- ». La voix descend à la fin de chaque phrase.')),
        kerstin('q5', 'Ich hätte gern noch ein Glas Wasser, wenn es keine Umstände macht.',
          aide('„hätte“ mit kurzem, offenem „ä“, „gern“ mit vokalisiertem „r“. „wenn es“ klingt fast wie „wenn’s“. „Umstände“: neu ansetzen vor „U“, ohne Bindung an „keine“. Die Stimme bleibt freundlich und fällt am Ende.',
            '« hätte » : è bref et ouvert. « gern » : le r se fond en un léger « a ». « wenn es » se lie presque en « wenn’s ». « keine | Umstände » : petit coup de glotte, pas de liaison. Ton aimable, voix descendante.')),
        thorsten('q6', 'Die Kollegen haben sich beschwert, weil die Arbeitszeiten ständig geändert werden.',
          aide('„haben sich“ klingt fast wie „habm sich“. In „beschwert“ und „geändert“ ist das „r“ vokalisiert. „ständig“ endet wie „ich“. Betont sind „beschwert“ und „ständig“.',
            '« haben sich » : « habm sich ». « beschwert », « geändert » : r final vocalisé. « ständig » : -ig se dit comme ich. Accents sur « beschwert » et « ständig ». « Arbeitszeiten » : z = « ts ».')),
        kerstin('q7', 'Am Wochenende haben wir einfach mal nichts gemacht und das Wetter genossen.',
          aide('„Am“ und „einfach“ beginnen mit einem neuen Einsatz, ohne Bindung an das Wort davor. „haben wir“ wird kurz, „mal“ bleibt unbetont, betont ist „nichts“. „genossen“: kurzes „o“ vor „ss“.',
            '« Am », « einfach » : coup de glotte, pas de liaison avec « wir ». « haben wir » s’abrège, « mal » reste faible ; accent sur « nichts ». « genossen » : o bref devant ss.')),
        thorsten('q8', 'Wenn du willst, können wir nachher noch kurz beim Bäcker vorbeigehen.',
          aide('„du“ wird kurz und leise, „können wir“ klingt fast wie „könn’ wir“. „vorbeigehen“ ist auf „-bei-“ betont. „Bäcker“ endet auf ein schwaches „a“, das „r“ ist vokalisiert.',
            '« du » bref et faible, « könn’ wir ». « vorbeigehen » : accent sur « -bei- ». « nachher » : ch du fond de la bouche après a. « Bäcker » : la fin -er se dit comme un « a » léger.')),
      ],
    },

    // 2 · Groupes de consonnes
    {
      id: 'b2-x-pron-02', title: 'Konsonantenhäufungen sicher sprechen',
      tags: [laut('pf-ts'), laut('s-laute'), laut('rhythmus'), thema('wirtschaft')], difficulty: 3, estimatedMinutes: 10,
      lesson: { description: `${aide('Beantworten Sie die Fragen und sprechen Sie dann die Sätze nach. Sprechen Sie alle Konsonanten, ohne ein „e“ einzuschieben.', 'Répondez aux questions, puis répétez les phrases. Prononcez toutes les consonnes sans glisser de « e » entre elles.')}

${REGELN}
• ${aide('Deutsch erlaubt lange Konsonantengruppen: „Herbst“, „kämpfst“, „Arztpraxis“. Schieben Sie kein „e“ dazwischen.', 'L’allemand admet de longs groupes de consonnes. Ne glissez pas de « e » : « Herbst », pas « Herbeste ».')}
• ${aide('Am Silbenende sind „b“, „d“ und „g“ stimmlos: „Herbst“ klingt wie „Herpst“, „Betrieb“ wie „Betriep“.', 'En fin de syllabe, b, d et g s’assourdissent : « Herpst », « Betriep ».')}
• ${aide('Lange Komposita gliedert man nach Wortteilen: „Wirtschafts|wachstum“, „Forschungs|ergebnisse“. Vor einem Vokal setzt man neu an.', 'Découpez les mots composés en leurs éléments ; devant une voyelle, on repart avec un coup de glotte.')}
• ${aide('„pf“ ist ein einziger Laut: Lippen schließen, dann mit „f“ öffnen. „z“ klingt immer wie „ts“, „st“ und „sp“ am Wortanfang wie „scht“ und „schp“.', 'pf : lèvres fermées puis ouverture sur f, en un seul son. z se dit toujours « ts » ; st et sp en début de mot, « cht » et « chp ».')}` },
      questions: [
        choice('q1', consigne('Wie spricht man „Herbststurm“ richtig aus?', 'Comment prononce-t-on correctement « Herbststurm » ?'),
          [['„Herbe-sturm“: mit kurzem „e“ zwischen den Konsonanten'], ['„Herb-sturm“: ohne das „st“ in der Mitte'], ['„Herpst-schturm“: alle Konsonanten, ohne „e“', true]],
          aide('Alle Konsonanten bleiben: „Herbst“ mit stimmlosem „p“ und „st“, dann „Sturm“ mit „scht“ am Wortanfang. Ein eingeschobenes „e“ fügt Silben hinzu, die es im Wort nicht gibt.',
            'Toutes les consonnes restent : « Herbst » avec un p sourd et st, puis « Sturm » avec « cht » au début du second mot. Un e ajouté crée des syllabes en trop, une erreur typique des francophones.')),
        choice('q2', consigne('Wo liegt die Grenze zwischen den Wortteilen in „Wirtschaftswachstum“?', 'Où passe la limite entre les éléments de « Wirtschaftswachstum » ?'),
          [['Wirtschaft | swachstum'], ['Wirtschafts | wachstum', true], ['Wirt | schaftswachstum']],
          aide('Das Fugen-s gehört zum ersten Teil: „Wirtschafts|wachstum“. So spricht man zwei bekannte Wörter nacheinander. „chs“ in „wachs-“ klingt wie „ks“.',
            'Le s de liaison appartient au premier élément : « Wirtschafts | wachstum ». On enchaîne alors deux mots connus. Dans « wachs- », chs se dit « ks ».')),
        thorsten('q3', 'Im Herbst gibt es in der Arztpraxis immer besonders viele Termine.',
          aide('„Herbst“ klingt wie „Herpst“, ohne „e“ vor dem „st“. In „Arztpraxis“ folgen die Konsonanten direkt aufeinander: Das „r“ nach „a“ ist vokalisiert, „z“ klingt wie „ts“. „besonders“ ist auf „-son-“ betont.',
            '« Herbst » = « Herpst », sans e ajouté. « Arztpraxis » : r vocalisé après a, puis « tstpr » d’un seul trait. « besonders » : accent sur « -son- ». « Termine » : accent sur « -mi- ».')),
        kerstin('q4', 'Du kämpfst seit Wochen für dein Projekt, das verdient wirklich Respekt.',
          aide('„kämpfst“: Lippen für „m“ und „p“ schließen, mit „f“ öffnen, dann „st“. „Projekt“ und „Respekt“ sind auf der letzten Silbe betont und enden mit einem harten „kt“. „seit“ beginnt mit einem stimmhaften „s“.',
            '« kämpfst » : lèvres fermées pour m et p, ouverture sur f, puis st, sans voyelle ajoutée. « Projekt », « Respekt » : accent final, -kt bien net. « seit » commence par un s sonore, comme le z français.')),
        thorsten('q5', 'Das Wirtschaftswachstum war im letzten Quartal schwächer als erwartet.',
          aide('Gliedern Sie: „Wirtschafts|wachs|tum“, „chs“ klingt wie „ks“. „Quartal“ beginnt mit „kw“ und ist auf „-tal“ betont. „schwächer“: „schw“, kurzes „ä“, dann der weiche Laut von „ich“.',
            '« Wirtschafts|wachs|tum » : chs = « ks ». « Quartal » : qu = « kv », accent sur « -tal ». « schwächer » : schw, è bref, puis le ch doux de ich. « erwartet » : accent sur « -war- ».')),
        kerstin('q6', 'Die Forschungsergebnisse zeigen deutlich, dass Pflichtfächer nicht immer die beste Lösung sind.',
          aide('„Forschungs|ergebnisse“: Vor „er-“ setzt man neu an, ohne Bindung. „Pflichtfächer“ beginnt mit „pf“ und hat zweimal den weichen Laut von „ich“. „zeigen“: „z“ wie „ts“.',
            '« Forschungs|ergebnisse » : coup de glotte devant « er- », pas de liaison. « Pflichtfächer » : pf, puis deux fois le ch doux de ich. « zeigen » : z = « ts ». « Lösung » : ö long, lèvres arrondies.')),
        thorsten('q7', 'Nach dem Sturm mussten die Feuerwehrleute stundenlang Bäume von der Straße räumen.',
          aide('„Sturm“ und „stundenlang“ beginnen mit „scht“, „Straße“ mit „schtr“. „Feuerwehrleute“ hat zweimal „eu“, „Bäume“ und „räumen“ haben „äu“: Beide klingen wie „oi“.',
            '« Sturm », « stundenlang » : st initial = « cht » ; « Straße » : « chtr ». eu et äu se disent « oï » : « Feuerwehrleute », « Bäume », « räumen ». « Nach » : ch du fond de la bouche.')),
        kerstin('q8', 'In einem Rechtsstaat entscheiden unabhängige Gerichte und nicht die Regierung.',
          aide('„Rechtsstaat“: erst „rechts“, dann „schtaat“ mit langem „a“. „unabhängige“ ist auf „un-“ betont, vor dem „e“ hört man ein „g“. „Regierung“ ist auf „-gie-“ betont, „Gerichte“ auf „-rich-“.',
            '« Rechtsstaat » : « rechts » puis « chtaat », a long. « unabhängige » : accent sur « un- », -ig- devant voyelle avec g sonore. « Regierung » : accent sur « -gie- » ; « Gerichte » : sur « -rich- ».')),
      ],
    },

    // 3 · Accent de mot
    {
      id: 'b2-x-pron-03', title: 'Wortakzent: Präfixverben, Komposita und Fremdwörter',
      tags: [laut('wortakzent'), thema('bildung')], difficulty: 3, estimatedMinutes: 10,
      lesson: { description: `${aide('Beantworten Sie die Fragen und sprechen Sie dann die Sätze nach. Achten Sie auf die betonte Silbe jedes langen Wortes.', 'Répondez aux questions, puis répétez les phrases. Repérez la syllabe accentuée de chaque mot long.')}

${REGELN}
• ${aide('Trennbare Verben sind auf der Partikel betont: „DURCHlesen“, „ANrufen“. Untrennbare Vorsilben wie „be-“, „ver-“ und „er-“ sind nie betont: „verÄNdern“.', 'Verbes séparables : accent sur la particule. Préfixes inséparables (be-, ver-, er-) : jamais accentués.')}
• ${aide('Einige Verben gibt es in beiden Formen, mit anderer Bedeutung: „UMfahren“ und „umFAHren“, „ÜBERsetzen“ und „überSETZen“.', 'Certains verbes existent sous les deux formes, avec un sens différent : l’accent change le sens.')}
• ${aide('Komposita sind auf dem ersten Teil betont: „HOCHschule“, „KRANkenhaus“. Ausnahmen: „JahrHUNdert“, „JahrZEHNT“.', 'Les composés portent l’accent sur le premier élément, sauf exceptions.')}
• ${aide('Viele Fremdwörter sind wie im Französischen am Ende betont: „UniversiTÄT“, „PhilosoPHIE“. Aber: „InforMAtik“, „PRAKtikum“.', 'Beaucoup de mots savants ont l’accent final, comme en français, mais pas tous.')}` },
      questions: [
        choice('q1', consigne('„Der Lieferwagen hat beinahe einen Radfahrer umgefahren.“ Welche Silbe ist in „umgefahren“ betont?', 'Quelle syllabe de « umgefahren » est accentuée ?'),
          [['„um-“', true], ['„-ge-“'], ['„-fah-“']],
          aide('Hier ist „umfahren“ trennbar: jemanden zu Boden fahren. Die Partikel ist betont, das Partizip hat „ge“: „UMgefahren“. Das untrennbare „umFAHren“ (um etwas herumfahren) hat im Partizip kein „ge“.',
            'Ici, « umfahren » est séparable (renverser) : accent sur la particule, participe en ge : « UMgefahren ». L’inséparable « umFAHren » (contourner) n’a pas de ge : « Wir haben den Stau umfahren ».')),
        choice('q2', consigne('In welchem Satz ist „übersetzen“ auf „-set-“ betont?', 'Dans quelle phrase « übersetzen » est-il accentué sur « -set- » ?'),
          [['Die Fähre setzt uns ans andere Ufer über.'], ['Wir sind mit dem Boot übergesetzt.'], ['Sie übersetzt den Vertrag ins Englische.', true]],
          aide('Untrennbares „überSETZen“ heißt: einen Text in eine andere Sprache bringen. Trennbares „ÜBERsetzen“ heißt: ans andere Ufer bringen oder fahren. Es ist auf „über-“ betont, die Partikel steht getrennt oder das Partizip hat „ge“.',
            'Inséparable « überSETZen » : traduire. Séparable « ÜBERsetzen » : faire passer sur l’autre rive, accent sur « über- », particule détachée ou participe en ge (« übergesetzt »).')),
        choice('q3', consigne('Welches Kompositum ist nicht auf dem ersten Teil betont?', 'Quel mot composé n’est pas accentué sur son premier élément ?'),
          [['das Krankenhaus'], ['das Jahrhundert', true], ['der Bürgermeister']],
          aide('Komposita sind meist auf dem ersten Teil betont: „KRANkenhaus“, „BÜRgermeister“. „Jahrhundert“ und „Jahrzehnt“ sind Ausnahmen: „JahrHUNdert“, „JahrZEHNT“.',
            'Les composés portent l’accent sur leur premier élément, sauf quelques exceptions courantes : « JahrHUNdert », « JahrZEHNT ».')),
        kerstin('q4', 'Die Studierenden sollen den Artikel bis Montag gründlich durchlesen.',
          aide('„durchlesen“ ist trennbar und auf „durch-“ betont. „Artikel“ ist auf „-ti-“ betont, „Studierenden“ auf „-die-“. „gründlich“: kurzes „ü“, dann der weiche Laut von „ich“.',
            '« durchlesen » : séparable, accent sur « durch- ». « Artikel » : accent sur « -ti- », pas sur la fin comme en français. « Studierenden » : accent sur « -die- ». « gründlich » : ü bref, -lich avec le ch doux.')),
        thorsten('q5', 'Im letzten Jahrzehnt hat sich die Hochschullandschaft stark verändert.',
          aide('„Jahrzehnt“ ist auf „-zehnt“ betont, „Hochschullandschaft“ auf „Hoch-“. Bei „verändert“ ist die Vorsilbe „ver-“ unbetont, betont ist „-än-“, mit neuem Einsatz davor.',
            '« Jahrzehnt » : accent sur « -zehnt » (exception). « Hochschullandschaft » : accent sur « Hoch- ». « verändert » : ver- inaccentué, accent sur « -än- », précédé d’un petit coup de glotte.')),
        kerstin('q6', 'Die Bibliothek der Universität bietet jetzt auch Kurse zu Philosophie und Informatik an.',
          aide('„Bibliothek“, „Universität“ und „Philosophie“ sind auf der letzten Silbe betont. „Informatik“ ist dagegen auf „-ma-“ betont. „bietet … an“: Die Partikel „an“ am Satzende deutlich sprechen.',
            'Accent final, comme en français : « Bibliothek », « Universität », « Philosophie ». Mais « Informatik » : accent sur « -ma- ». « bietet … an » : verbe séparable, prononcez nettement la particule finale.')),
        thorsten('q7', 'Wer ein Praktikum im Ausland absolviert, verbessert seine Chancen erheblich.',
          aide('„Praktikum“ ist auf der ersten Silbe betont, „absolviert“ auf „-viert“, „Ausland“ auf „Aus-“. Bei „verbessert“ und „erheblich“ sind „ver-“ und „er-“ unbetont.',
            '« Praktikum » : accent initial. « absolviert » : accent sur « -viert ». « Ausland » : sur « Aus- ». « verbessert », « erheblich » : préfixes inaccentués, accent sur la syllabe suivante.')),
        kerstin('q8', 'Ihre Ergebnisse hat die Forscherin in einer internationalen Zeitschrift veröffentlicht.',
          aide('„Ergebnisse“ ist auf „-geb-“ betont, „veröffentlicht“ auf „-öf-“, mit neuem Einsatz nach „ver-“. „internationalen“ ist auf „-na-“ vor der Endung betont, „Zeitschrift“ auf „Zeit-“.',
            '« Ergebnisse » : accent sur « -geb- ». « veröffentlicht » : accent sur « -öf- », petit coup de glotte après « ver- ». « internationalen » : accent sur « -na- » de « -nalen ». « Zeitschrift » : sur « Zeit- ».')),
      ],
    },

    // 4 · Accent de phrase et particules modales
    {
      id: 'b2-x-pron-04', title: 'Satzakzent und Modalpartikeln im Gespräch',
      tags: [laut('satzakzent'), gram('modalpartikeln'), thema('zusammenleben')], difficulty: 3, estimatedMinutes: 10,
      lesson: { description: `${aide('Beantworten Sie die Fragen und sprechen Sie dann die Sätze nach. Betonen Sie die wichtigen Wörter und lassen Sie die Partikeln leicht.', 'Répondez aux questions, puis répétez les phrases. Accentuez les mots importants, gardez les particules légères.')}

${REGELN}
• ${aide('Der Satzakzent liegt auf der neuen oder wichtigen Information. Ein Kontrast „nicht …, sondern …“ betont beide Gegensätze.', 'L’accent de phrase marque l’information nouvelle ou importante ; dans une opposition, les deux éléments opposés.')}
• ${aide('Modalpartikeln wie „doch“, „mal“, „ja“ und „eben“ sind meist unbetont. Sie machen eine Aussage freundlicher oder zeigen eine Haltung.', 'Les particules modales sont le plus souvent inaccentuées ; elles adoucissent ou nuancent.')}
• ${aide('Als Antwort auf eine verneinte Frage ist „Doch!“ betont: Es widerspricht.', 'En réponse à une question négative, « Doch ! » est accentué : c’est le « si ! » français.')}
• ${aide('Im Deutschen markiert die Stimme den Kontrast. Die Wortstellung bleibt oft gleich.', 'L’allemand marque le contraste par la voix, là où le français dit « c’est moi qui… ».')}` },
      questions: [
        choice('q1', consigne('„Kommst du nicht mit?“ – „Doch, ich komme mit!“ Ist „doch“ hier betont?', 'Le « doch » de cette réponse est-il accentué ?'),
          [['Nein, „doch“ ist hier eine unbetonte Partikel.'], ['Ja, denn es widerspricht einer verneinten Frage.', true], ['Nein, betont ist immer nur das Verb.']],
          aide('Als Antwort auf eine verneinte Frage widerspricht „doch“ und trägt den Akzent: „DOCH, ich komme mit!“ Als Modalpartikel mitten im Satz bleibt es dagegen unbetont: „Das ist doch kein Problem.“',
            'En réponse à une question négative, « doch » contredit, comme le « si » français, et porte l’accent. Particule à l’intérieur de la phrase, il reste inaccentué.')),
        choice('q2', consigne('„Das habe nicht ich entschieden, sondern die Geschäftsführung.“ Welche Wörter tragen den Hauptakzent?', 'Quels mots portent l’accent principal ?'),
          [['„habe“ und „entschieden“'], ['„nicht“ und „sondern“'], ['„ich“ und „Geschäftsführung“', true]],
          aide('Bei „nicht …, sondern …“ tragen die beiden Gegensätze den Akzent: „nicht ICH …, sondern die GeSCHÄFTSführung.“ Die Wortstellung bleibt normal, nur die Stimme zeigt den Kontrast.',
            'Dans une opposition nicht … sondern, l’accent marque les deux éléments opposés. Le français dirait « ce n’est pas moi qui ai décidé » ; l’allemand souligne par la voix.')),
        choice('q3', consigne('Welche Rolle spielt „mal“ in „Kannst du mal das Fenster zumachen?“', 'Quel rôle joue « mal » dans cette demande ?'),
          [['Es macht die Bitte freundlicher und bleibt unbetont.', true], ['Es bedeutet „einmal“ und trägt den Satzakzent.'], ['Es drückt Ungeduld aus und wird stark betont.']],
          aide('„mal“ ist hier eine Modalpartikel: Es macht die Bitte weicher. Es bleibt kurz und unbetont, der Akzent liegt auf „Fenster“.',
            '« mal » adoucit la demande, comme « tu peux fermer la fenêtre, s’il te plaît ? ». Il reste bref et inaccentué ; l’accent tombe sur « Fenster ».')),
        thorsten('q4', 'Das ist doch kein Problem, wir finden bestimmt eine Lösung.',
          aide('„doch“ ist hier Modalpartikel und bleibt unbetont. Betont sind „Problem“ und „Lösung“. „bestimmt“ ist auf „-stimmt“ betont. Die Stimme fällt am Satzende.',
            '« doch » rassure (« voyons ») et reste inaccentué. Accents sur « Problem » (-blem) et « Lösung ». « bestimmt » : accent sur « -stimmt ». Voix descendante à la fin.')),
        kerstin('q5', 'Doch, ich habe dich gestern angerufen, aber du hast dich nicht gemeldet.',
          aide('Hier widerspricht „Doch“: stark betont, danach eine kurze Pause. „angerufen“ ist auf „an-“ betont, „gemeldet“ auf „-mel-“. Am Satzende fällt die Stimme.',
            '« Doch » contredit : accent fort, petite pause. « angerufen » : accent sur « an- ». « gemeldet » : sur « -mel- ». La voix descend à la fin.')),
        thorsten('q6', 'Nicht die Lautstärke stört mich, sondern dass niemand Bescheid gesagt hat.',
          aide('Kontrast: „Nicht die LAUTstärke …, sondern dass NIEmand Bescheid gesagt hat.“ Nach „mich“ eine kurze Pause mit leicht steigender Stimme, am Ende fällt sie.',
            'Opposition : accents sur « Lautstärke » et « niemand ». Petite pause après « mich », voix légèrement montante, puis descente à la fin. « stört » : ö long, lèvres arrondies.')),
        kerstin('q7', 'Lass uns doch erst mal in Ruhe darüber reden, bevor wir entscheiden.',
          aide('„doch“ und „mal“ sind hier unbetonte Partikeln und werden schnell gesprochen. Betont sind „Ruhe“ und „entscheiden“. „darüber“ ist auf „-rü-“ betont.',
            '« doch », « mal » : particules inaccentuées, dites vite ; elles rendent la proposition plus douce. Accents sur « Ruhe » et « entscheiden ». « darüber » : accent sur « -rü- ».')),
        thorsten('q8', 'Ich verstehe Ihren Ärger, aber so können wir das Problem nicht lösen.',
          aide('Betont sind „Ärger“ und „so“: „…, aber SO können wir das Problem nicht lösen.“ „Ärger“ beginnt mit neuem Einsatz, ohne Bindung an „Ihren“. Sprechen Sie ruhig und gleichmäßig.',
            'Accent sur « Ärger », puis sur « so » (de cette façon-là). « Ihren | Ärger » : coup de glotte, pas de liaison à la française. Ton calme et posé.')),
      ],
    },

    // 5 · Pauses et mélodie des phrases longues
    {
      id: 'b2-x-pron-05', title: 'Satzmelodie und Pausen in langen Sätzen',
      tags: [laut('satzmelodie'), laut('rhythmus'), thema('medien')], difficulty: 3, estimatedMinutes: 10,
      lesson: { description: `${aide('Beantworten Sie die Fragen und sprechen Sie dann die Sätze nach. Gliedern Sie lange Sätze mit kurzen Pausen.', 'Répondez aux questions, puis répétez les phrases. Découpez les phrases longues par de courtes pauses.')}

${REGELN}
• ${aide('Ein eingeschobener Nebensatz steht zwischen zwei kurzen Pausen. Innerhalb einer Wortgruppe macht man keine Pause.', 'Une subordonnée insérée est encadrée de deux courtes pauses ; pas de pause à l’intérieur d’un groupe.')}
• ${aide('Ein Einschub wie „wie die Studie zeigt“ wird etwas leiser und schneller gesprochen.', 'Une incise se dit un peu plus bas et plus vite, comme une parenthèse.')}
• ${aide('Vor einem Komma steigt die Stimme leicht oder bleibt in der Schwebe: Der Satz geht weiter. Erst am Ende fällt sie.', 'Devant une virgule, la voix monte légèrement ou reste suspendue ; elle ne tombe qu’à la fin.')}
• ${aide('Eine Rückfrage mit „also“ oder „dass“ endet mit steigender Stimme, wie eine Ja-Nein-Frage.', 'Une question de vérification se termine sur une voix montante.')}` },
      questions: [
        choice('q1', consigne('„Viele Nutzer, die täglich soziale Medien verwenden, prüfen ihre Quellen kaum.“ Wo macht man kurze Pausen?', 'Où fait-on de courtes pauses dans cette phrase ?'),
          [['nach „täglich“ und nach „Medien“'], ['nach „Nutzer“ und nach „verwenden“', true], ['nur nach „prüfen“']],
          aide('Der Relativsatz in der Mitte steht zwischen zwei kurzen Pausen: „Viele Nutzer | die täglich soziale Medien verwenden | prüfen ihre Quellen kaum.“ Die Kommas zeigen die Pausen.',
            'La relative insérée est encadrée de deux courtes pauses, là où sont les virgules. Ne coupez pas à l’intérieur d’un groupe de mots.')),
        choice('q2', consigne('Wie spricht man einen Einschub wie „wie die Studie zeigt“?', 'Comment prononce-t-on une incise comme « wie die Studie zeigt » ?'),
          [['lauter und langsamer als der Rest des Satzes'], ['mit steigender Melodie wie eine Ja-Nein-Frage'], ['etwas leiser und schneller, zwischen zwei Pausen', true]],
          aide('Ein Einschub wird etwas leiser und schneller gesprochen, mit kurzen Pausen davor und danach. Danach setzt die Stimme wieder auf der Höhe des Hauptsatzes an.',
            'Une incise se dit un peu plus bas et plus vite, entre deux pauses, comme une parenthèse ; puis la voix reprend au niveau de la phrase principale.')),
        choice('q3', consigne('„Sie meinen also, dass die Zeitung die Zahlen falsch interpretiert hat?“ Welche Melodie passt?', 'Quelle mélodie convient à cette question ?'),
          [['steigend am Ende, denn Sie fragen nach', true], ['fallend am Ende, wie bei einer W-Frage'], ['gleichbleibend, ohne Veränderung']],
          aide('Mit einer Rückfrage prüfen Sie, ob Sie richtig verstanden haben. Obwohl der Satz mit „dass“ weitergeht, steigt die Stimme am Ende wie bei einer Ja-Nein-Frage.',
            'Question de vérification (« si je comprends bien… ? ») : malgré la subordonnée, la voix monte à la fin, comme dans une question fermée.')),
        kerstin('q4', 'Viele Nutzer, die täglich soziale Medien verwenden, prüfen ihre Quellen kaum.',
          aide('Kurze Pausen nach „Nutzer“ und nach „verwenden“. Im Relativsatz bleibt die Stimme in der Schwebe, am Satzende fällt sie deutlich. „prüfen“: langes „ü“ mit runden Lippen.',
            'Pauses après « Nutzer » et « verwenden » ; dans la relative, la voix reste suspendue, elle tombe nettement à la fin. « prüfen » : ü long, lèvres arrondies. « soziale » : s sonore, z = « ts ».')),
        thorsten('q5', 'Die Zahl der Abonnenten ist, wie die Studie zeigt, in fünf Jahren deutlich gesunken.',
          aide('Der Einschub „wie die Studie zeigt“ wird leiser und schneller gesprochen, zwischen zwei kurzen Pausen. Danach geht der Hauptsatz auf derselben Höhe weiter, erst am Ende fällt die Stimme.',
            'L’incise « wie die Studie zeigt » : plus bas, plus vite, entre deux pauses. Puis la phrase reprend au même niveau et ne descend qu’à la fin. « Abonnenten » : accent sur « -nen- ».'),
          ['Die Zahl der Abonnenten ist, wie die Studie zeigt, in fünf Jahren deutlich gesunken.',
            'Die Zahl der Abonnenten ist, wie die Studie zeigt, in 5 Jahren deutlich gesunken.']),
        kerstin('q6', 'Sie meinen also, dass die Zeitung die Zahlen falsch interpretiert hat?',
          aide('Eine Rückfrage: Die Stimme steigt am Ende. „also“ ist kurz und unbetont, „Zeitung“ und „falsch“ tragen Akzente. „interpretiert“ ist auf „-tiert“ betont.',
            'Question de vérification : voix montante sur la fin. « also » bref et inaccentué ; accents sur « Zeitung » et « falsch ». « interpretiert » : accent sur « -tiert ».')),
        thorsten('q7', 'Obwohl die Nachricht schnell geteilt wurde, hat niemand die Quelle überprüft.',
          aide('Der Nebensatz endet auf „wurde“ mit leicht steigender Stimme, dann eine kurze Pause. Im Hauptsatz fällt die Stimme bis „überprüft“, das auf „-prüft“ betont ist.',
            'Subordonnée en tête : voix légèrement montante et courte pause après « wurde », puis descente jusqu’à « überprüft » (accent sur « -prüft »). « Nachricht » : deux ch, celui du fond après a, le doux après i.')),
        kerstin('q8', 'Erstens fehlen Belege, zweitens ist die Quelle unklar, und drittens widerspricht sich der Artikel selbst.',
          aide('Bei einer Aufzählung steigt die Stimme vor jedem Komma leicht: Es geht weiter. Erst nach „selbst“ fällt sie. „widerspricht“ ist auf „-spricht“ betont.',
            'Énumération : la voix remonte légèrement à chaque virgule (« ce n’est pas fini ») et ne descend qu’après « selbst ». Marquez « erstens », « zweitens », « drittens ». « widerspricht » : accent sur « -spricht ».')),
      ],
    },

    // 6 · Sons difficiles dans les mots techniques et les nombres
    {
      id: 'b2-x-pron-06', title: 'Schwierige Laute in Fachwörtern und Zahlen',
      tags: [laut('umlaute'), laut('r-laut'), laut('ich-ach'), laut('zahlen'), thema('umwelt')], difficulty: 2, estimatedMinutes: 10,
      lesson: { description: `${aide('Hören Sie und wählen Sie die richtige Antwort. Sprechen Sie dann die Sätze nach.', 'Écoutez et choisissez la bonne réponse, puis répétez les phrases.')}

${REGELN}
• ${aide('„ö“ und „ü“ unterscheiden Wörter: „Förderung“ ist etwas anderes als „Forderung“. Die Lippen bleiben rund, die Zunge vorne.', 'ö et ü distinguent des mots : lèvres arrondies, langue en avant.')}
• ${aide('Nach einem Vokal ist das „r“ oft vokalisiert: „Natur“, „erneuerbar“. Die Endung „-er“ klingt wie ein schwaches „a“.', 'Après une voyelle, le r se vocalise souvent ; la fin -er se dit comme un « a » léger.')}
• ${aide('Bei Zahlen nennt man die Einer vor den Zehnern: „vierundzwanzig“. Das Komma liest man mit: „vierundzwanzig Komma acht“.', 'Dans les nombres, les unités précèdent les dizaines ; la virgule se lit.')}
• ${aide('Jahreszahlen bis 1999 liest man in Hunderten: „neunzehnhundertneunzig“, ab 2000 mit „zweitausend“.', 'Années : en centaines jusqu’à 1999, avec « zweitausend » à partir de 2000.')}` },
      questions: [
        choice('q1', consigne('Hören Sie den Satz. Um wie viel ist der Anteil gestiegen?', 'Écoutez la phrase. De combien la part a-t-elle augmenté ?'),
          [['um 2,5 %'], ['um 12,15 %'], ['um 12,5 %', true]],
          aide('Man hört „zwölf Komma fünf Prozent“, also 12,5 %. „zwölf“ hat ein kurzes „ö“ und beginnt mit „ts“, „fünf“ hat ein kurzes „ü“.',
            'On entend « zwölf Komma fünf », 12,5 : la virgule décimale se lit, comme en français. « zwölf » : ö bref, lèvres arrondies, z = « ts ». « fünf » : ü bref.')),
        choice('q2', K.hoerenWaehlen, [['Forderung'], ['Förderung', true], ['Fütterung']],
          aide('Man hört „Förderung“ mit „ö“: die Unterstützung, zum Beispiel mit Geld. „Forderung“ mit „o“ ist ein Anspruch, den man stellt. „Fütterung“ hat ein „ü“.',
            '« Förderung » (le soutien, la subvention) : ö, lèvres arrondies, langue en avant. « Forderung » (la revendication) : o. « Fütterung » (le nourrissage des animaux) : ü bref.')),
        choice('q3', consigne('„Seit 1990 ist der Ausstoß gesunken.“ Wie liest man die Jahreszahl?', 'Comment lit-on l’année dans cette phrase ?'),
          [['neunzehnhundertneunzig', true], ['eintausendneunhundertneunzig'], ['neunzehn neunzig']],
          aide('Jahreszahlen bis 1999 liest man in Hunderten: „neunzehnhundertneunzig“. Ab 2000 sagt man „zweitausend…“, zum Beispiel „zweitausendzwanzig“.',
            'Années jusqu’à 1999 : en centaines, « dix-neuf cent quatre-vingt-dix ». À partir de 2000 : « zweitausend… ».')),
        kerstin('q4', 'Die Bürgerbeteiligung bei der Förderung erneuerbarer Energien ist deutlich gewachsen.',
          aide('„Bürgerbeteiligung“: „ü“ mit runden Lippen, „-ger“ endet auf ein schwaches „a“. „erneuerbarer“: „eu“ wie „oi“, das „r“ ist vokalisiert. „gewachsen“: „chs“ wie „ks“.',
            '« Bürgerbeteiligung » : ü arrondi, « -ger » finit sur un léger « a ». « erneuerbarer » : eu = « oï », r vocalisés. « Förderung » : ö bref. « gewachsen » : chs = « ks ».')),
        thorsten('q5', 'Der Fachkräftemangel betrifft vor allem kleinere Betriebe in ländlichen Regionen.',
          aide('„Fachkräfte“: „ch“ hinten nach „a“, dann „kr“ ohne „e“ dazwischen. „ländlichen“: weicher Laut von „ich“. „Regionen“: „g“ wie in „gut“, betont auf „-o-“.',
            '« Fachkräfte » : ch du fond de la bouche après a, puis kr sans voyelle ajoutée. « ländlichen » : ch doux. « Regionen » : g dur comme dans « gâteau », pas comme dans « région ».')),
        kerstin('q6', 'Im Jahr zweitausendzwanzig lag der Anteil bei vierundzwanzig Komma acht Prozent.',
          aide('Lesen Sie die Zahlen flüssig: „zweitausendzwanzig“, „vierundzwanzig Komma acht“. „z“ klingt immer wie „ts“, „acht“ hat den hinteren Laut von „ach“. „Prozent“ ist auf „-zent“ betont.',
            '« zwanzig », « zwei » : z = « ts ». « vierundzwanzig » : les unités avant les dizaines, en un seul mot. « acht » : ch du fond de la bouche. « Prozent » : accent sur « -zent ».'),
          ['Im Jahr zweitausendzwanzig lag der Anteil bei vierundzwanzig Komma acht Prozent.',
            'Im Jahr 2020 lag der Anteil bei 24,8 Prozent.', 'Im Jahr 2020 lag der Anteil bei 24,8 %.',
            'Im Jahr 2020 lag der Anteil bei 24 Komma 8 Prozent.']),
        thorsten('q7', 'Die Wissenschaftler fordern mehr Forschung zu den Folgen des Klimawandels.',
          aide('„fordern“ mit „o“, nicht mit „ö“ wie „Förderung“. „Forschung“ und „Folgen“: kurzes, offenes „o“. „Klimawandels“ ist auf „Kli-“ betont, „w“ klingt wie das französische „v“.',
            '« fordern » : o, pas ö comme dans « Förderung ». « Forschung », « Folgen » : o bref et ouvert. « Klimawandels » : accent sur « Kli- », w = « v ». « Wissenschaftler » : accent sur « Wis- ».')),
        kerstin('q8', 'Wer die Natur schützen möchte, sollte öfter auf das Auto verzichten.',
          aide('„Natur“ ist auf „-tur“ betont, das „r“ am Ende ist vokalisiert. „schützen“: kurzes „ü“, „tz“ wie „ts“. „möchte“ und „öfter“ mit „ö“. „verzichten“ ist auf „-zich-“ betont.',
            '« Natur » : accent final, r vocalisé. « schützen » : ü bref, tz = « ts ». « möchte », « öfter » : ö, lèvres arrondies. « verzichten » : accent sur « -zich- », ch doux.')),
      ],
      placements: [support('b2-x-pron-06-anteil', { questionId: 'q1' }), support('b2-x-pron-06-foerderung', { questionId: 'q2' })],
    },
  ],
  media: [
    son('b2-x-pron-06-anteil', 'Phrase à écouter : un pourcentage', [['sprecher', 'Der Anteil ist um zwölf Komma fünf Prozent gestiegen.']]),
    son('b2-x-pron-06-foerderung', 'Mot à reconnaître : voyelle arrondie', [['sprecher', 'Förderung']], { audioProfile: 'b2-lexique' }),
  ],
};

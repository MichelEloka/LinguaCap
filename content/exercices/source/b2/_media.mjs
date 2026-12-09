// Banque B2 · ressources libres (lot M1, EVO-045) : trois textes adaptés de Wikinews en allemand (CC BY 2.5), ajoutés
// comme séries complètes de compréhension écrite après les douze textes originaux du lot R3 (b2-x-lect-13 à 15).
// Sources téléchargées dans resource-langue/libre/wikinews/ (hors dépôt, wikitexte de la révision citée) et inscrites au
// registre content/exercices/libre/registre.json (empreintes, révision, licence, modifications) ; la construction ajoute
// l'attribution à la fin du texte et aux crédits. Adaptation : faits et chiffres de la source conservés, texte réécrit en
// article de fond (chapeau, paragraphes A à E, discours indirect au Konjunktiv I), aucun nom de personne ni de marque.
// Questions et explications originales ; consignes et explications en allemand avec l'aide repliée ([fr?]).
import { C2, aide, choice, lignes, niveau } from '../../lib.mjs';

const { richtigFalsch } = niveau('b2');

/** Stratégie de lecture d'un article de fond (encadré exclu du décompte des mots). */
const strategie = (...extra) => lignes('STRATEGIE', '[fr?] Stratégie',
  aide('Lesen Sie zuerst Überschrift, Vorspann und den letzten Absatz: Worum geht es, und wohin will der Text?',
    'Lisez d’abord le titre, le chapeau et le dernier paragraphe : de quoi s’agit-il, et où le texte veut-il en venir ?'),
  ...extra);

/** Série de lecture ajoutée à la fin du module b2-x-lect. */
const serie = (activity) => ({ module: 'b2-x-lect', activity: { difficulty: 3, estimatedMinutes: 14, ...activity } });

export default [
  // 13 · Article de fond : deux études sur le manque de sommeil (Wikinews, avril 2006)
  serie({
    id: 'b2-x-lect-13', title: 'Zu wenig Schlaf: Was zwei Studien zeigen', tags: ['thema:gesundheit', 'gram:konjunktiv1-redewiedergabe'],
    credits: ['libre/wikinews/schlafmangel-studien.txt'],
    lesson: {
      description: lignes(C2.lesen, '',
        strategie(aide('Achten Sie auf den Konjunktiv I („gleiche … aus“, „steige“, „solle“): Hier gibt der Text die Thesen der Forscher wieder.',
          'Repérez le subjonctif I : le texte y rapporte les thèses des chercheurs, sans les reprendre à son compte.')), '',
        'WER ZU WENIG SCHLÄFT, ZAHLT DRAUF',
        'Zwei Studien aus Kanada und Deutschland zeigen, wie eng Schlaf, Körpergewicht und Gesundheit zusammenhängen.', '',
        '(A) Dass Schlafmangel müde und unkonzentriert macht, weiß jeder. Zwei Forschergruppen haben im Frühjahr 2006 jedoch Ergebnisse '
          + 'vorgelegt, die weiter gehen: Wer dauerhaft zu wenig oder zur falschen Zeit schläft, riskiert offenbar auch Übergewicht – und '
          + 'greift womöglich eher zur Zigarette.', '',
        '(B) An der Universität Laval im kanadischen Québec untersuchten Wissenschaftler 422 Schulkinder im Alter von fünf bis zehn Jahren. '
          + 'Ihr Befund: Kinder, die weniger als zehn Stunden pro Nacht schlafen, haben ein dreieinhalbmal so hohes Risiko, übergewichtig zu '
          + 'werden, wie Kinder, die mehr als zwölf Stunden schlafen. Als mögliche Ursache nennen die Forscher den Hormonhaushalt: Sowohl '
          + 'das Hormon Leptin, das den Stoffwechsel anregt und das Hungergefühl dämpft, als auch das Hormon Ghrelin, das den Appetit '
          + 'steigert, reagieren auf Schlafmangel.', '',
        '(C) Bemerkenswert ist, was die Studie außerdem prüfte. Die Forscher erfassten auch, wie viel die Kinder fernsahen, am Computer '
          + 'spielten oder Sport trieben, ob die Eltern selbst übergewichtig waren und wie hoch Bildungsstand und Einkommen der Familie '
          + 'waren. Keiner dieser Faktoren spielte jedoch eine so große Rolle wie die Schlafdauer.', '',
        '(D) Zu einem verwandten Ergebnis kamen Fachleute eines Münchner Zentrums für Chronobiologie, die sich mit der „inneren Uhr“ des '
          + 'Menschen beschäftigen. Sie werteten zunächst die Schlafgewohnheiten von 40 000 Menschen aus und befragten anschließend 500 '
          + 'Freiwillige genauer. Ihre These: Wer als Erwachsener zu wenig schläft oder nicht zu den Zeiten, die seine innere Uhr vorgibt, '
          + 'gleiche dieses Defizit auf andere Weise aus – mit Kaffee, mit Alkohol und eben auch mit Nikotin. Zudem steige die '
          + 'Wahrscheinlichkeit, Übergewicht zu bekommen oder an Diabetes zu erkranken, wenn der innere Schlafrhythmus gestört werde.', '',
        '(E) Die Konsequenzen, die beide Gruppen ziehen, fallen unterschiedlich aus. Aus Kanada kommt ein Rat an die Eltern: Sie sollten '
          + 'ihren Kindern genügend Zeit zum Schlafen lassen. Die Münchner Forscher gehen weiter und plädieren für flexiblere Schul- und '
          + 'Arbeitszeiten, damit jeder seinen Schlaf an die eigenen Bedürfnisse anpassen könne. Die Schule solle später beginnen, damit '
          + 'auch die „Nachteulen“, die abends lange wach sind und morgens nur schwer aus dem Bett kommen, durch ihre angeblich „falschen“ '
          + 'Schlafzeiten keine Nachteile hätten.'),
    },
    questions: [
      choice('q1', aide('Was ist die zentrale Aussage des Textes?', 'Quelle est l’idée centrale du texte ?'), [
        ['Schlafmangel hat Folgen, die weit über die Müdigkeit hinausgehen.', true],
        ['Kinder schlafen heute deutlich weniger als noch vor zwanzig Jahren.'],
        ['Übergewicht entsteht vor allem durch Fernsehen und Computerspiele.'],
        ['Erwachsene sollten abends ganz auf Kaffee und Alkohol verzichten.'],
      ], 'Absatz A fasst die These zusammen: Schlafmangel macht nicht nur müde, sondern erhöht offenbar auch das Risiko für Übergewicht '
        + 'und Rauchen. Ein Vergleich mit früheren Jahrzehnten fehlt; Fernsehen und Computerspiele spielen laut Absatz C eine geringere Rolle '
        + 'als die Schlafdauer; und einen Verzicht auf Kaffee empfiehlt niemand. [fr?] « weit über … hinausgehen » : bien au-delà de la '
        + 'simple fatigue, c’est l’idée du chapeau et du paragraphe A.'),
      richtigFalsch('q2', 'An der kanadischen Studie nahmen Kinder zwischen fünf und zehn Jahren teil.', 'richtig',
        'Richtig: „422 Schulkinder im Alter von fünf bis zehn Jahren“ (Absatz B). [fr?] La tranche d’âge est donnée au paragraphe B.',
        { troisieme: 'text' }),
      choice('q3', aide('Welche Rolle spielten Fernsehen, Sport und das Einkommen der Familie in der kanadischen Studie?',
        'Quel rôle la télévision, le sport et le revenu de la famille jouaient-ils dans l’étude canadienne ?'), [
        ['Sie waren für das Gewicht der Kinder wichtiger als der Schlaf.'],
        ['Sie wurden in der Studie bewusst nicht berücksichtigt.'],
        ['Sie waren weniger bedeutsam als die Dauer des Schlafs.', true],
        ['Sie erklärten, warum die Kinder zu wenig geschlafen hatten.'],
      ], 'Absatz C: Die Forscher haben diese Faktoren durchaus erfasst, doch „keiner dieser Faktoren spielte jedoch eine so große Rolle wie '
        + 'die Schlafdauer“. Sie wurden also untersucht, erwiesen sich aber als weniger wichtig. Über die Gründe für den Schlafmangel sagt '
        + 'der Text nichts. [fr?] « keine so große Rolle wie » : un rôle moins important que la durée du sommeil.'),
      choice('q4', aide('Wie wirkt laut Text das Hormon Leptin?', 'Selon le texte, quel est l’effet de la leptine ?'), [
        ['Es steigert den Appetit und lässt Kinder mehr essen.'],
        ['Es regt den Stoffwechsel an und dämpft den Hunger.', true],
        ['Es sorgt dafür, dass man abends schneller einschläft.'],
        ['Es entsteht nur bei Kindern, die lange genug schlafen.'],
      ], 'Absatz B: Leptin ist das Hormon, „das den Stoffwechsel anregt und das Hungergefühl dämpft“. Den Appetit steigert dagegen Ghrelin – '
        + 'die beiden Relativsätze genau unterscheiden! Vom Einschlafen ist nicht die Rede. [fr?] Attention aux deux relatives : la leptine '
        + 'freine la faim, la ghréline augmente l’appétit.'),
      richtigFalsch('q5', 'Die Münchner Forscher raten, abends keinen Kaffee mehr zu trinken.', 'nicht',
        'Steht nicht im Text: Kaffee wird in Absatz D nur als eines der Mittel genannt, mit denen Erwachsene fehlenden Schlaf ausgleichen. '
          + 'Einen Rat dazu geben die Forscher nicht; sie fordern andere Schul- und Arbeitszeiten. [fr?] Le café est cité comme constat, '
          + 'pas comme conseil.', { troisieme: 'text' }),
      choice('q6', aide('Was fordert die Münchner Forschergruppe?', 'Que réclame le groupe de chercheurs munichois ?'), [
        ['Eltern sollten ihre Kinder abends früher ins Bett schicken.'],
        ['Nachteulen sollten ihren Rhythmus an die Schule anpassen.'],
        ['Erwachsene sollten jede Nacht mindestens zehn Stunden schlafen.'],
        ['Schul- und Arbeitszeiten sollten flexibler gestaltet werden.', true],
      ], 'Absatz E: Die Münchner „plädieren für flexiblere Schul- und Arbeitszeiten“, und die Schule solle später beginnen. Nicht die '
        + 'Nachteulen sollen sich also anpassen, sondern die Zeiten. Der Rat an die Eltern kommt aus Kanada, und von zehn Stunden ist nur '
        + 'bei Kindern die Rede. [fr?] « plädieren für » = plaider pour : ce sont les horaires qui doivent s’adapter.'),
    ],
  }),

  // 14 · Article de fond : la disparition des abeilles aux États-Unis (Wikinews, février 2007)
  serie({
    id: 'b2-x-lect-14', title: 'Rätselhaftes Bienensterben in den USA', tags: ['thema:umwelt', 'thema:wirtschaft'],
    credits: ['libre/wikinews/honigbienen-verschwinden.txt'],
    lesson: {
      description: lignes(C2.lesen, '',
        strategie(aide('Unterscheiden Sie: Was ist beobachtet worden, und was sind nur Vermutungen („könnte“, „vermuten“, „wahrscheinlich“)?',
          'Distinguez ce qui a été observé de ce qui n’est qu’hypothèse (« könnte », « vermuten », « wahrscheinlich »).')), '',
        'WO SIND DIE BIENEN GEBLIEBEN?',
        'In vielen Bundesstaaten der USA verschwinden Honigbienen in großer Zahl. Über die Gründe rätseln Imker und Forscher.', '',
        '(A) Im Februar 2007 schlugen Imker in den Vereinigten Staaten Alarm: In 24 Bundesstaaten war die Zahl der Honigbienen stark '
          + 'zurückgegangen. Je nach Region fehlten zwischen 30 und 70 Prozent der Tiere; die größten Verluste meldete Texas. Zum Vergleich: '
          + 'Außerhalb der Saison gilt ein Verlust von etwa 20 Prozent als normal. Ähnliche Auffälligkeiten hatte es zwar schon früher '
          + 'gegeben, doch sie waren stets regional begrenzt geblieben. Die Imker sprachen deshalb von der ersten landesweiten Krise dieser '
          + 'Art.', '',
        '(B) Die Folgen reichen weit über die Imkerei hinaus. Einer Studie zufolge bestäuben Honigbienen in den USA jedes Jahr Pflanzen im '
          + 'Wert von 14 Milliarden Dollar, vor allem Obst, Gemüse und Nüsse. Gefährdet war etwa die einträgliche Mandelernte in '
          + 'Kalifornien. Im Bundesstaat Michigan werden 125 verschiedene Nutzpflanzen angebaut, von denen bis zu 65 auf die Bestäubung '
          + 'durch Bienen angewiesen sind. Für die Imker selbst steht zudem ihr Einkommen auf dem Spiel.', '',
        '(C) Rätselhaft ist vor allem, wie die Bienen verschwinden. Beobachtet wurde, dass die Insekten ihre Stöcke verließen, um Pollen '
          + 'und Nektar zu sammeln, und nicht mehr zurückkehrten. Wissenschaftler halten es für wahrscheinlich, dass sie draußen auf den '
          + 'Feldern sterben – an Erschöpfung, an Kälte oder weil sie die Orientierung verlieren. Ein Bienenexperte aus Florida hält eine '
          + 'andere Frage für entscheidend: Warum verlassen die Tiere ihren Stock überhaupt? Honigbienen seien ausgesprochen soziale '
          + 'Insekten, die ihre Königin und die Brut nicht ohne Weiteres im Stich ließen.', '',
        '(D) An Erklärungsversuchen mangelt es nicht. Manche Forscher vermuten Viren, Pilze oder verunreinigtes Bienenfutter. Untersucht '
          + 'werden auch Pestizide, die in der Europäischen Union bereits verboten sind und den Orientierungssinn der Bienen stören könnten. '
          + 'Ebenso könnte die Zucht eine Rolle spielen: Bienen, die speziell für die schon im Februar blühenden Mandelbäume gezüchtet '
          + 'werden, leben kürzer. Mittel gegen Milben, die die Bienenstöcke befallen, könnten wiederum die Fähigkeit der Königinnen '
          + 'beeinträchtigen, Eier zu legen. Und weil manche Imker ihre Völker von Küste zu Küste quer durch das Land transportieren, könnte '
          + 'deren Immunsystem geschwächt werden; Viren und Milben würden sich so leichter verbreiten.', '',
        '(E) Der Vizepräsident eines amerikanischen Imkerverbands sieht zudem wirtschaftliche Ursachen. Weil Importe aus China und '
          + 'Argentinien die Einnahmen aus dem Honigverkauf stark verringert hätten, sähen sich viele Imker gezwungen, im ganzen Land '
          + 'Verträge mit Landwirten über die Bestäubung ihrer Felder abzuschließen. Seine Bilanz: „Es gibt weniger Imker, weniger Bienen, '
          + 'aber mehr Früchte, die bestäubt werden sollen.“'),
    },
    questions: [
      choice('q1', aide('Was unterschied das Bienensterben von 2007 von früheren Fällen?', 'Qu’est-ce qui distinguait la mortalité de 2007 des cas précédents ?'), [
        ['Zum ersten Mal starben Bienen auch außerhalb der Saison.'],
        ['Es betraf das ganze Land und nicht nur einzelne Regionen.', true],
        ['Die Imker konnten die Ursache erstmals genau bestimmen.'],
        ['Erstmals verschwanden Bienen auch in Texas und Florida.'],
      ], 'Absatz A: Frühere Auffälligkeiten „waren stets regional begrenzt geblieben“; deshalb sprachen die Imker „von der ersten '
        + 'landesweiten Krise dieser Art“. Verluste außerhalb der Saison sind normal (etwa 20 Prozent), und die Ursache ist gerade '
        + 'unbekannt. [fr?] « landesweit » = à l’échelle du pays, par opposition à « regional begrenzt ».'),
      choice('q2', aide('Warum ist das Verschwinden der Bienen auch ein Problem für die Landwirtschaft?',
        'Pourquoi la disparition des abeilles pose-t-elle aussi problème à l’agriculture ?'), [
        ['Weil die Bauern den Honig der Bienen als Futter für ihre Tiere brauchen.'],
        ['Weil die Bienen auf den Feldern gefährliche Schädlinge und Milben fressen.'],
        ['Weil viele Nutzpflanzen auf die Bestäubung durch Bienen angewiesen sind.', true],
        ['Weil Mandelbäume in Kalifornien nur dort wachsen, wo es viele Imker gibt.'],
      ], 'Absatz B: Bienen bestäuben Pflanzen im Wert von 14 Milliarden Dollar; in Michigan sind bis zu 65 von 125 Nutzpflanzen „auf die '
        + 'Bestäubung durch Bienen angewiesen“. Ohne Bestäubung keine Früchte – deshalb ist etwa die Mandelernte gefährdet. Milben schaden '
        + 'den Bienen, sie werden nicht von ihnen gefressen. [fr?] « angewiesen sein auf » = dépendre de.'),
      richtigFalsch('q3', 'Man hat beobachtet, dass Bienen ihren Stock verlassen und nicht zurückkehren.', 'richtig',
        'Richtig: „Beobachtet wurde, dass die Insekten ihre Stöcke verließen … und nicht mehr zurückkehrten“ (Absatz C). Dass sie auf den '
          + 'Feldern sterben, ist dagegen nur eine Vermutung („halten es für wahrscheinlich“). [fr?] Observation, puis hypothèse : le texte '
          + 'les distingue.', { troisieme: 'text' }),
      choice('q4', aide('Warum hält der Experte aus Florida das Verhalten der Bienen für besonders rätselhaft?',
        'Pourquoi l’expert de Floride trouve-t-il le comportement des abeilles particulièrement mystérieux ?'), [
        ['Weil soziale Insekten ihre Königin und Brut normalerweise nicht verlassen.', true],
        ['Weil Bienen bei Kälte grundsätzlich nicht aus ihrem warmen Stock fliegen.'],
        ['Weil die verschwundenen Bienen alle aus derselben speziellen Zucht stammen.'],
        ['Weil in Florida bisher überhaupt keine Bienenvölker verschwunden sind.'],
      ], 'Absatz C, im Konjunktiv I wiedergegeben: Honigbienen „seien ausgesprochen soziale Insekten, die ihre Königin und die Brut nicht '
        + 'ohne Weiteres im Stich ließen“. Gerade deshalb ist ihr Wegfliegen so unerklärlich. Über Florida selbst oder eine gemeinsame Zucht '
        + 'sagt der Text nichts. [fr?] « im Stich lassen » = abandonner.'),
      richtigFalsch('q5', 'Die in der EU verbotenen Pestizide sind nachweislich die Ursache des Bienensterbens.', 'falsch',
        'Falsch: Diese Pestizide „werden untersucht“ und „könnten“ den Orientierungssinn stören (Absatz D). Bewiesen ist nichts; der Text '
          + 'nennt sie als eine von vielen möglichen Erklärungen. [fr?] « könnten » : simple hypothèse, pas une preuve (« nachweislich »).',
        { troisieme: 'text' }),
      choice('q6', aide('Welchen Zusammenhang sieht der Vizepräsident des Imkerverbands?', 'Quel lien le vice-président de l’association d’apiculteurs établit-il ?'), [
        ['Weniger Imker, weil die Landwirte jetzt selbst Bienen halten.'],
        ['Mehr Bienen, weil Honig aus China und Argentinien teurer ist.'],
        ['Weniger Früchte, weil die Landwirte keine Verträge mehr schließen.'],
        ['Mehr Bestäubungsaufträge, weil der Honigverkauf weniger einbringt.', true],
      ], 'Absatz E: Wegen der Importe sind die Einnahmen aus dem Honig gesunken; deshalb schließen viele Imker im ganzen Land '
        + 'Bestäubungsverträge mit Landwirten – mit Folgen für die Bienen (vgl. die Transporte in Absatz D). Mehr Früchte müssen bestäubt '
        + 'werden, nicht weniger. [fr?] Moins de revenus du miel, donc plus de contrats de pollinisation.'),
    ],
  }),

  // 15 · Article de fond : des boules d’herbiers marins contre le plastique (Wikinews, septembre 2025)
  serie({
    id: 'b2-x-lect-15', title: 'Seegraskugeln sammeln Plastik im Mittelmeer', tags: ['thema:wissenschaft', 'thema:umwelt'],
    credits: ['libre/wikinews/neptunbaelle-seegras.txt'],
    lesson: {
      description: lignes(C2.lesen, '',
        strategie(aide('Lesen Sie Zahlen besonders genau: Worauf bezieht sich jede Prozentangabe?',
          'Lisez les chiffres très attentivement : à quoi chaque pourcentage se rapporte-t-il ?')), '',
        'KUGELN AUS SEEGRAS GEGEN PLASTIKMÜLL',
        'Eine Studie aus Barcelona zeigt, wie die Natur im Mittelmeer auf die Verschmutzung der Meere reagiert.', '',
        '(A) Wer an einem Strand des Mittelmeers spazieren geht, findet oft braune, faserige Kugeln im Sand. Man nennt sie „Neptunbälle“. '
          + 'Forscherinnen und Forscher der Universität Barcelona haben herausgefunden, dass diese unscheinbaren Gebilde eine erstaunliche '
          + 'Rolle spielen: Sie nehmen Mikroplastik vom Meeresboden auf und befördern es an Land.', '',
        '(B) Die Kugeln entstehen aus dem Neptungras, einer Seegrasart, die im Mittelmeer ausgedehnte Unterwasserwiesen bildet. Diese '
          + 'Wiesen wirken wie ein natürlicher Filter: Sie verlangsamen die Strömung, sodass Partikel, darunter auch Mikroplastik, auf dem '
          + 'Meeresboden hängen bleiben. Wirft das Seegras im Herbst seine Blätter ab, formen die Wellen aus den faserigen Resten dichte '
          + 'Kugeln, die schließlich an den Strand gespült werden. Die Forscher sprechen von einer Art „Rückgabe des Mülls durch das Meer“.', '',
        '(C) Für ihre Untersuchung sammelte das Team in den Jahren 2018 und 2019 an vier Stränden auf Mallorca angespültes Seegras. In '
          + 'der Hälfte der losen Blätter ließen sich Plastikteilchen nachweisen, und zwar bis zu 600 Stück pro Kilogramm. Bei den '
          + 'Neptunbällen ergab sich ein anderes Bild: Nur 17 Prozent von ihnen enthielten überhaupt Plastik, dafür aber fast 1 500 Teile '
          + 'pro Kilogramm. Hochgerechnet könnten die Seegraswiesen des Mittelmeers jedes Jahr bis zu 900 Millionen Plastikteilchen aus '
          + 'dem Wasser filtern.', '',
        '(D) Die Leiterin der Studie, eine Meeresbiologin, warnt allerdings davor, darin eine Lösung des Plastikproblems zu sehen. Man habe '
          + 'das nie als einen Weg betrachtet, den Müll aus dem Meer zu entfernen. Ansetzen müsse man vielmehr an der Quelle, also bei einer '
          + 'geringeren Produktion von Plastik. Zugleich rät sie davon ab, die angespülten Bälle von den Stränden zu entfernen: Sie brächten '
          + 'Feuchtigkeit und Nährstoffe an den Strand, und wer sie wegwerfe, störe das Ökosystem dort.', '',
        '(E) Die Studie unterstreicht, wie wertvoll Seegraswiesen sind. Sie filtern nicht nur Plastik, sondern senken auch den Gehalt an '
          + 'Kohlendioxid im Wasser, schützen die Küsten und bieten zahlreichen Meereslebewesen einen Lebensraum. Weltweit sind diese '
          + 'Ökosysteme jedoch stark bedroht, durch die Bebauung der Küsten ebenso wie durch die Verschmutzung der Meere.'),
    },
    questions: [
      choice('q1', aide('Was haben die Forscher in Barcelona herausgefunden?', 'Qu’ont découvert les chercheurs de Barcelone ?'), [
        ['Neptunbälle gibt es erst, seit im Mittelmeer Plastikmüll treibt.'],
        ['Seegras zersetzt Plastik im Meerwasser innerhalb weniger Wochen.'],
        ['Neptunbälle befördern Mikroplastik vom Meeresboden an den Strand.', true],
        ['Seegraswiesen geben Mikroplastik an das Wasser ab und verschmutzen es.'],
      ], 'Absatz A: Die Bälle „nehmen Mikroplastik vom Meeresboden auf und befördern es an Land“. Das Seegras zersetzt das Plastik nicht, '
        + 'es hält es nur fest; und die Bälle entstehen aus abgeworfenen Blättern, unabhängig vom Müll. [fr?] Les boules transportent le '
        + 'plastique vers la plage, elles ne le détruisent pas.'),
      choice('q2', aide('Wie entstehen die Neptunbälle?', 'Comment les boules de Neptune se forment-elles ?'), [
        ['Fische bauen aus Seegras und Sand kleine Nester am Meeresboden.'],
        ['Die Wellen formen aus abgeworfenen Seegrasblättern dichte Kugeln.', true],
        ['Seegras wächst an flachen Stränden in einer runden Form nach oben.'],
        ['Strömungen rollen Plastikteile zusammen, an denen Seegras klebt.'],
      ], 'Absatz B: „Wirft das Seegras im Herbst seine Blätter ab, formen die Wellen aus den faserigen Resten dichte Kugeln.“ Das Plastik '
        + 'verfängt sich darin, ist aber nicht der Ausgangsstoff. [fr?] « Wirft das Seegras … ab, … » : condition sans « wenn », verbe en '
        + 'tête (= « Wenn das Seegras … abwirft »).'),
      richtigFalsch('q3', 'Die Studienleiterin sieht in den Neptunbällen eine Lösung für das weltweite Plastikproblem.', 'falsch',
        'Falsch: Sie „warnt allerdings davor, darin eine Lösung des Plastikproblems zu sehen“ (Absatz D). Ansetzen müsse man an der Quelle, '
          + 'bei der Produktion. [fr?] « warnen davor, … zu » : mettre en garde contre.', { troisieme: 'text' }),
      richtigFalsch('q4', 'Auf Mallorca werden die Neptunbälle regelmäßig von den Stränden entfernt.', 'nicht',
        'Steht nicht im Text: Mallorca ist nur der Ort, an dem die Proben gesammelt wurden. Die Forscherin rät davon ab, die Bälle zu '
          + 'entfernen, sagt aber nicht, ob das dort geschieht. [fr?] Un conseil ne dit rien de ce qui se fait réellement.',
        { troisieme: 'text' }),
      choice('q5', aide('Welche Aussage zu den Messwerten trifft zu?', 'Quelle affirmation sur les mesures est exacte ?'), [
        ['Die meisten Neptunbälle enthielten Plastik, die losen Blätter kaum.'],
        ['In den losen Blättern war die Menge pro Kilogramm am höchsten.'],
        ['Bälle und Blätter enthielten etwa gleich viel Plastik pro Kilogramm.'],
        ['Plastik war in den Bällen seltener, dort aber viel stärker konzentriert.', true],
      ], 'Absatz C: Plastik fand sich in der Hälfte der losen Blätter (bis zu 600 Teile pro Kilogramm), aber nur in 17 Prozent der Bälle – '
        + 'in diesen allerdings mit fast 1 500 Teilen pro Kilogramm. „Dafür aber“ markiert den Gegensatz. [fr?] Moins souvent, mais en '
        + 'bien plus grande concentration.'),
      choice('q6', aide('Warum rät die Forscherin, die Bälle am Strand liegen zu lassen?', 'Pourquoi la chercheuse conseille-t-elle de laisser les boules sur la plage ?'), [
        ['Weil sie dem Strand Feuchtigkeit und Nährstoffe bringen.', true],
        ['Weil sie das Plastik sonst wieder an das Meer abgeben.'],
        ['Weil man sie später für weitere Studien sammeln möchte.'],
        ['Weil sie die Badegäste vor dem heißen Sand schützen.'],
      ], 'Absatz D, im Konjunktiv I: Die Bälle „brächten Feuchtigkeit und Nährstoffe an den Strand, und wer sie wegwerfe, störe das '
        + 'Ökosystem dort“. Von weiteren Studien oder Badegästen ist nicht die Rede. [fr?] Elles apportent humidité et nutriments à '
        + 'l’écosystème de la plage.'),
    ],
  }),
];

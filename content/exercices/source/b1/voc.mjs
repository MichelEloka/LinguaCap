// Banque B1 · vocabulaire (lot R1, EVO-045) : 16 séries de 10 questions. Douze séries suivent les thèmes du cours B1
// (lexique des modules content/b/source/b1), quatre travaillent le vocabulaire de façon transversale : familles de mots et
// formation des noms, verbes à préposition et pronoms adverbiaux, registres (formel ou familier), collocations nom + verbe.
// Formes : choix, association, phrases à compléter. Énoncés en allemand simple avec la traduction ([fr], bi()),
// explications en français ; un mot au-dessus du niveau est traduit dans l'explication. Pas de média au B1.
import { bi, choice, fill, match } from '../../lib.mjs';

const serie = ({ id, title, tags, difficulty, minutes, description, questions }) => ({
  id, title, tags, difficulty, estimatedMinutes: minutes, lesson: { description }, questions,
});
// Consigne, puis l'encadré « à retenir » : intertitre allemand, sa traduction, puces.
const rappel = (de, fr, ...points) => [bi(de, fr), '', 'WORTSCHATZ', '[fr] À retenir', ...points.map((point) => `• ${point}`)].join('\n');

const PRAEP = bi('Ergänzen Sie die Präposition.', 'Complétez avec la préposition.');
const PRAEPS = bi('Ergänzen Sie die Präpositionen.', 'Complétez avec les prépositions.');
const BEDEUTUNG = bi('Was bedeutet das? Ordnen Sie zu.', 'Que signifient ces mots ? Associez.');
const NOMEN_VERB = bi('Welches Verb passt zu welchem Nomen? Ordnen Sie zu.', 'Quel verbe va avec quel nom ? Associez.');
const PASST = bi('Was passt zusammen? Ordnen Sie zu.', 'Qu’est-ce qui va ensemble ? Associez.');

export default {
  type: 'voc',
  objective: 'Élargir le vocabulaire du cours B1 (nouveau départ, logement, santé, travail, formation, transports, achats, '
    + 'relations, médias, environnement, engagement, culture) et le réemployer : collocations, familles de mots, verbes à '
    + 'préposition et registres de langue.',
  series: [
    // 01 · Neuanfang
    serie({
      id: 'b1-x-voc-01', title: 'Nouveau départ : déménager et s’installer', tags: ['thema:neuanfang'], difficulty: 1, minutes: 10,
      description: rappel('Lernen Sie Wörter rund um einen Neuanfang: umziehen, ankommen, sich eingewöhnen.',
        'Apprenez les mots d’un nouveau départ : déménager, arriver, s’habituer.',
        'der Umzug (le déménagement) · umziehen (déménager) · sich anmelden (déclarer son domicile)',
        'sich gewöhnen an + accusatif : Ich habe mich an das Wetter gewöhnt.',
        'eine Entscheidung treffen (prendre une décision) · Anschluss finden (nouer des contacts)'),
      questions: [
        match('q1', BEDEUTUNG, [['umziehen', 'déménager'], ['kündigen', 'démissionner, résilier'], ['vermissen', 'regretter l’absence de'],
          ['sich zurechtfinden', 's’y retrouver, s’orienter'], ['sich anmelden', 'déclarer son domicile']],
        'Wir sind nach Leipzig umgezogen. Ich habe meine alte Stelle gekündigt. Ich vermisse meine Freunde (ils me manquent). '
          + 'In der neuen Stadt finde ich mich schon gut zurecht. Beim Bürgeramt melde ich mich an.'),
        choice('q2', bi('Was bedeutet „Heimweh haben“?', 'Que signifie « Heimweh haben » ?'), [
          ['sein Zuhause und seine Heimat vermissen', true], ['keine Lust haben, nach Hause zu gehen'], ['Schmerzen haben, weil man krank ist']],
        'Heimweh haben : avoir le mal du pays (das Heim : le foyer, das Weh : la douleur). Son contraire est das Fernweh, '
          + 'l’envie de partir loin.'),
        fill('q3', PRAEP, 'Am Anfang war alles neu, aber ich habe mich schnell [[1]] das kalte Wetter gewöhnt.', [['an']],
          'sich gewöhnen an + accusatif : s’habituer à. Ich habe mich an das Wetter gewöhnt. On dit aussi : Ich bin an das Wetter gewöhnt.'),
        choice('q4', bi('Lina kennt in der neuen Stadt noch niemanden. Sie möchte …', 'Lina ne connaît encore personne dans la nouvelle ville. Elle voudrait …'), [
          ['einen Anschluss verpassen.'], ['schnell Anschluss finden.', true], ['eine neue Stelle kündigen.']],
        'Anschluss finden : nouer des contacts, se faire des amis. Attention : den Anschluss verpassen signifie rater sa '
          + 'correspondance (en train) ; eine Stelle kündigen, quitter un emploi.'),
        choice('q5', bi('Welches Wort passt? „Der Umzug nach Hamburg war ein … in meinem Leben: Danach war alles anders.“',
          'Quel mot convient ? « Le déménagement à Hambourg a été un … dans ma vie : ensuite, tout a changé. »'), [
          ['Treffpunkt'], ['Zeitpunkt'], ['Wendepunkt', true]],
        'der Wendepunkt : le tournant (wenden : tourner). Après un tournant, tout est différent. der Treffpunkt est le point de '
          + 'rendez-vous, der Zeitpunkt le moment.'),
        choice('q6', bi('Welches Verb passt? „Nach langem Überlegen hat Jonas eine Entscheidung …“',
          'Quel verbe convient ? « Après une longue réflexion, Jonas a … une décision. »'), [
          ['gemacht'], ['getroffen', true], ['genommen']],
        'eine Entscheidung treffen : prendre une décision. Le français « prendre » pousse vers genommen, mais l’allemand dit '
          + 'treffen (treffen, traf, hat getroffen).'),
        match('q7', bi('Welches Wort passt zu welchem Satz? Ordnen Sie zu.', 'Quel mot va avec quelle phrase ? Associez.'), [
          ['Ich vermisse meine Familie und meine Freunde.', 'das Heimweh'],
          ['Eine neue Sprache, ein neuer Job: Das ist nicht leicht!', 'die Herausforderung'],
          ['Ich packe Kisten und bringe die Möbel in die neue Wohnung.', 'der Umzug'],
          ['In einem Jahr im Ausland habe ich viel gelernt.', 'die Erfahrung']],
        'das Heimweh (le mal du pays), die Herausforderung (le défi), der Umzug (le déménagement), die Erfahrung (l’expérience : '
          + 'Erfahrungen sammeln).'),
        choice('q8', bi('Welcher Satz passt zu „sich zurechtfinden“?', 'Quelle phrase illustre « sich zurechtfinden » ?'), [
          ['Nach zwei Wochen kenne ich den Weg zur Arbeit und zum Supermarkt.', true],
          ['Nach zwei Wochen habe ich meinen alten Mietvertrag endlich gekündigt.'],
          ['Nach zwei Wochen fahre ich jedes Wochenende zu meinen Eltern.']],
        'sich zurechtfinden : se repérer, s’y retrouver dans un lieu nouveau. Connaître le chemin du travail et du supermarché, '
          + 'c’est s’y retrouver. Résilier un bail se dit einen Mietvertrag kündigen.'),
        fill('q9', bi('Ergänzen Sie: damals, seitdem.', 'Complétez avec : damals, seitdem.'),
          'Vor drei Jahren bin ich nach Leipzig gezogen. [[1]] hatte ich keine Arbeit. Dann habe ich eine Stelle gefunden, und [[2]] geht es mir viel besser.',
          [['Damals'], ['seitdem']],
          'damals : à l’époque, à ce moment du passé (avec un temps du passé). seitdem : depuis (ce moment-là jusqu’à aujourd’hui), '
          + 'avec le présent : seitdem geht es mir besser.'),
        choice('q10', bi('Welches Verb passt? „In der ersten Zeit war alles fremd, aber inzwischen habe ich mich gut …“',
          'Quel verbe convient ? « Au début, tout m’était étranger, mais entre-temps je me suis bien … »'), [
          ['angemeldet'], ['verändert'], ['eingewöhnt', true]],
        'sich eingewöhnen : s’habituer, s’acclimater à un nouvel environnement. sich anmelden signifie s’inscrire ou déclarer '
          + 'son domicile ; sich verändern, changer.'),
      ],
    }),

    // 02 · Wohnen
    serie({
      id: 'b1-x-voc-02', title: 'Dans l’immeuble : lieux, règlement et voisins', tags: ['thema:wohnen'], difficulty: 1, minutes: 10,
      description: rappel('Lernen Sie die Wörter für das Leben im Mietshaus.', 'Apprenez les mots de la vie dans un immeuble locatif.',
        'die Hausordnung (le règlement intérieur) · die Hausverwaltung (la régie) · der Hausmeister (le gardien)',
        'das Treppenhaus (la cage d’escalier) · der Flur (le couloir) · der Hof (la cour) · der Fahrradkeller (le local à vélos)',
        'Rücksicht nehmen auf + accusatif (avoir des égards pour) · sich einigen auf + accusatif (se mettre d’accord sur)'),
      questions: [
        match('q1', bi('Wo ist das im Haus? Ordnen Sie zu.', 'Où est-ce dans l’immeuble ? Associez.'), [
          ['Hier geht man die Treppe hinauf und hinunter.', 'das Treppenhaus'], ['Hier stehen die Fahrräder der Bewohner.', 'der Fahrradkeller'],
          ['Hier spielen die Kinder hinter dem Haus.', 'der Hof'], ['Von hier geht man in alle Zimmer der Wohnung.', 'der Flur']],
        'das Treppenhaus : la cage d’escalier ; der Fahrradkeller : le local à vélos (au sous-sol) ; der Hof : la cour ; der Flur : '
          + 'le couloir, l’entrée de l’appartement.'),
        choice('q2', bi('Wer ist im Haus für kleine Reparaturen und die Mülltonnen zuständig?',
          'Qui est responsable des petites réparations et des poubelles dans l’immeuble ?'), [
          ['der Mieter'], ['der Hausmeister', true], ['der Bewohner']],
        'der Hausmeister (le gardien, le concierge) répare les petites choses et sort les poubelles. Les locataires (die Mieter) '
          + 'et les habitants (die Bewohner) doivent seulement respecter le règlement.'),
        choice('q3', bi('Was bedeutet „Ruhezeit“ in der Hausordnung?', 'Que signifie « Ruhezeit » dans le règlement intérieur ?'), [
          ['Die Stunden, in denen man leise sein soll.', true], ['Die Stunden, in denen der Hausmeister Pause hat.'],
          ['Die Stunden, in denen man Müll wegbringen darf.']],
        'die Ruhezeit : les heures de calme, souvent de 22 à 6 heures et à midi. Pendant ce temps, pas de musique forte ni de '
          + 'travaux bruyants.'),
        fill('q4', bi('Ergänzen Sie mit der richtigen Form von: abstellen, freihalten, stören.',
          'Complétez avec la bonne forme de : abstellen, freihalten, stören.'),
          'Liebe Bewohner, bitte [[1]] Sie Ihre Fahrräder im Fahrradkeller ab. Das Treppenhaus müssen wir für die Feuerwehr [[2]]. Und denken Sie an die Nachbarn: Laute Musik nach 22 Uhr [[3]] alle.',
          [['stellen'], ['freihalten', 'frei halten'], ['stört']],
          'abstellen (déposer, garer) est séparable : Stellen Sie Ihr Fahrrad ab. freihalten (laisser libre) reste à l’infinitif '
          + 'après müssen. stören (déranger) : le sujet est « laute Musik », donc stört.'),
        choice('q5', bi('Ihr Nachbar macht jeden Abend laute Musik. Was sagen Sie höflich?',
          'Votre voisin met de la musique forte tous les soirs. Que dites-vous poliment ?'), [
          ['Sie müssen jetzt sofort Ihre Musik leiser machen!'], ['Hören Sie doch einfach mit dieser Musik auf!'],
          ['Könnten Sie bitte abends etwas Rücksicht nehmen?', true]],
        'Rücksicht nehmen (auf + accusatif) : faire attention aux autres, avoir des égards. « Könnten Sie bitte … ? » reste poli. '
          + 'Les deux autres phrases sont des ordres.'),
        choice('q6', bi('Was ist ein „Aushang“?', 'Qu’est-ce qu’un « Aushang » ?'), [
          ['ein Zettel mit Informationen im Treppenhaus', true], ['ein Raum unter dem Haus für Fahrräder'],
          ['ein Vertrag zwischen dem Mieter und dem Vermieter']],
        'der Aushang : l’avis affiché (aushängen : afficher), par exemple pour annoncer des travaux. Le local à vélos est der '
          + 'Fahrradkeller ; le bail, der Mietvertrag.'),
        match('q7', bi('Was bedeuten die Sätze? Ordnen Sie zu.', 'Que signifient les phrases ? Associez.'), [
          ['Der Wasserhahn tropft.', 'Le robinet goutte.'], ['Die Tür klemmt.', 'La porte coince.'],
          ['Die Heizung ist kaputt.', 'Le chauffage est en panne.'], ['Im Bad ist Schimmel.', 'Il y a de la moisissure dans la salle de bains.']],
        'tropfen : goutter ; klemmen : coincer, être bloqué ; der Schimmel : la moisissure. Pour signaler le problème à la régie : '
          + 'Ich möchte einen Schaden melden.'),
        choice('q8', bi('Wer kümmert sich um den Mietvertrag, die Nebenkosten und große Reparaturen?',
          'Qui s’occupe du bail, des charges et des grosses réparations ?'), [
          ['der Hausmeister'], ['die Hausverwaltung', true], ['der Bewohner']],
        'die Hausverwaltung (la régie, le gestionnaire) gère l’immeuble pour le propriétaire : contrats, charges, grosses '
          + 'réparations. Le Hausmeister fait les petites réparations sur place.'),
        fill('q9', PRAEP, 'Wir haben uns endlich [[1]] einen Putzplan für das Treppenhaus geeinigt.', [['auf']],
          'sich einigen auf + accusatif : se mettre d’accord sur. Wir haben uns auf einen Plan geeinigt. der Putzplan : le planning '
          + 'de ménage.'),
        choice('q10', bi('Welches Wort passt? „In der … steht, dass man im Hof nicht grillen darf.“',
          'Quel mot convient ? « Dans le …, il est écrit qu’on n’a pas le droit de faire des grillades dans la cour. »'), [
          ['Hausverwaltung'], ['Mülltrennung'], ['Hausordnung', true]],
        'die Hausordnung (le règlement intérieur) est le document qui fixe les règles : heures de calme, poubelles, cour. La '
          + 'Hausverwaltung est la régie qui le fait respecter.'),
      ],
    }),

    // 03 · Gesundheit
    serie({
      id: 'b1-x-voc-03', title: 'Santé : chez le médecin et à la pharmacie', tags: ['thema:gesundheit'], difficulty: 1, minutes: 10,
      description: rappel('Lernen Sie die Wörter für den Arztbesuch und die Apotheke.', 'Apprenez les mots de la consultation et de la pharmacie.',
        'das Rezept (l’ordonnance) · die Überweisung (la lettre pour un spécialiste) · die Krankschreibung (l’arrêt de travail)',
        'sich krankmelden (se déclarer malade) · ein Medikament einnehmen (prendre un médicament)',
        'die Beschwerden (les troubles, les symptômes) · die Nebenwirkung (l’effet secondaire)'),
      questions: [
        match('q1', bi('Welches Dokument ist das? Ordnen Sie zu.', 'De quel document s’agit-il ? Associez.'), [
          ['die Überweisung', 'Damit geht man zu einem Facharzt.'], ['das Rezept', 'Damit bekommt man ein Medikament in der Apotheke.'],
          ['die Krankschreibung', 'Die bekommt der Arbeitgeber, wenn man krank ist.'], ['die Versichertenkarte', 'Die zeigt man am Empfang der Praxis.']],
        'die Überweisung : le courrier pour consulter un spécialiste (der Facharzt) ; das Rezept : l’ordonnance ; die '
          + 'Krankschreibung : l’arrêt de travail ; die Versichertenkarte : la carte d’assurance maladie.'),
        choice('q2', bi('Was bedeutet „nüchtern“? „Kommen Sie morgen nüchtern zur Blutabnahme.“',
          'Que signifie « nüchtern » dans la phrase « Kommen Sie morgen nüchtern zur Blutabnahme » ?'), [
          ['ohne vorher etwas zu essen', true], ['mit der Versichertenkarte'], ['pünktlich und ohne Termin']],
        'nüchtern : à jeun, sans avoir mangé, par exemple pour une prise de sang (die Blutabnahme). Le mot signifie aussi « sobre », '
          + 'qui n’a pas bu d’alcool.'),
        fill('q3', bi('Ergänzen Sie mit der richtigen Form von: verschreiben, einnehmen, sich schonen.',
          'Complétez avec la bonne forme de : verschreiben, einnehmen, sich schonen.'),
          'Die Ärztin hat mir ein Medikament [[1]]. Ich soll es dreimal am Tag nach dem Essen [[2]] und mich ein paar Tage [[3]].',
          [['verschrieben'], ['einnehmen'], ['schonen']],
          'verschreiben (prescrire), participe passé verschrieben ; einnehmen (prendre un médicament) et sich schonen (se ménager) '
          + 'restent à l’infinitif après soll.'),
        choice('q4', bi('Welches Wort passt? „Lesen Sie vor der Einnahme die Packungsbeilage. Dort stehen auch mögliche …“',
          'Quel mot convient ? « Avant de prendre le médicament, lisez la notice. Elle indique aussi les … possibles. »'), [
          ['Untersuchungen'], ['Nebenwirkungen', true], ['Beschwerden']],
        'die Nebenwirkung : l’effet secondaire (neben : à côté). die Packungsbeilage est la notice. Les Beschwerden sont les '
          + 'troubles du patient, pas ceux du médicament.'),
        choice('q5', bi('Tim hat Fieber und kann zwei Tage nicht arbeiten. Was muss er morgens tun?',
          'Tim a de la fièvre et ne peut pas travailler pendant deux jours. Que doit-il faire le matin ?'), [
          ['Er muss sich beim Arbeitgeber entschuldigen.'], ['Er muss sich beim Arbeitgeber bewerben.'],
          ['Er muss sich beim Arbeitgeber krankmelden.', true]],
        'sich krankmelden : se déclarer malade auprès de son employeur, dès le premier jour. Ensuite, le médecin établit une '
          + 'Krankschreibung. sich bewerben, c’est poser sa candidature.'),
        match('q6', BEDEUTUNG, [['ansteckend', 'contagieux'], ['sich erholen', 'se rétablir'], ['die Vorsorge', 'la prévention'],
          ['die Sprechstunde', 'les heures de consultation'], ['husten', 'tousser']],
        'Die Grippe ist ansteckend. Nach der Krankheit muss ich mich erholen. Zur Vorsorge geht man einmal im Jahr zum Arzt. Die '
          + 'Sprechstunde ist von 8 bis 12 Uhr. Er hustet seit drei Tagen.'),
        choice('q7', bi('Welcher Rat passt zu einer starken Erkältung?', 'Quel conseil convient pour un gros rhume ?'), [
          ['Du solltest jeden Tag zwei Stunden joggen.'], ['Du solltest viel trinken und dich ausruhen.', true],
          ['Du solltest heute Abend lange feiern gehen.']],
        'Avec un rhume (die Erkältung), on conseille de boire et de se reposer (sich ausruhen). Le sport intense et les fêtes '
          + 'fatiguent le système immunitaire (das Immunsystem).'),
        fill('q8', bi('Bilden Sie das Nomen aus dem Verb.', 'Formez le nom à partir du verbe.'),
          'sich bewegen → die [[1]] · sich ernähren → die [[2]] · sich erkälten → die [[3]]',
          [['Bewegung'], ['Ernährung'], ['Erkältung']],
          'Le suffixe -ung forme des noms féminins : die Bewegung (l’activité physique), die Ernährung (l’alimentation), die '
          + 'Erkältung (le rhume). Gesunde Ernährung und viel Bewegung stärken das Immunsystem.'),
        choice('q9', bi('Die Ärztin fragt: „Was fehlt Ihnen? Welche … haben Sie?“ – „Kopfschmerzen und Husten.“ Welches Wort passt?',
          'La médecin demande : « Qu’est-ce qui ne va pas ? Quels … avez-vous ? » – « Des maux de tête et de la toux. » Quel mot convient ?'), [
          ['Sprechstunden'], ['Krankschreibungen'], ['Beschwerden', true]],
        'die Beschwerden (pluriel) : les troubles, les symptômes. « Was fehlt Ihnen? » : qu’est-ce qui ne va pas ? Au singulier, '
          + 'die Beschwerde signifie aussi « la plainte, la réclamation ».'),
        choice('q10', bi('Was ist eine Vorsorgeuntersuchung?', 'Qu’est-ce qu’une « Vorsorgeuntersuchung » ?'), [
          ['Man lässt sich untersuchen, obwohl man nicht krank ist.', true], ['Man bekommt ein Rezept für ein starkes Medikament.'],
          ['Man meldet sich beim Arbeitgeber krank.']],
        'die Vorsorgeuntersuchung : l’examen de prévention, de dépistage. On le fait sans être malade, pour découvrir tôt un '
          + 'problème (vorsorgen : prévenir).'),
      ],
    }),

    // 04 · Arbeit
    serie({
      id: 'b1-x-voc-04', title: 'Emploi : annonce, candidature, entretien', tags: ['thema:arbeit'], difficulty: 1, minutes: 10,
      description: rappel('Lernen Sie die Wörter für die Stellensuche.', 'Apprenez les mots de la recherche d’emploi.',
        'die Stellenanzeige (l’offre d’emploi) · die Bewerbung (la candidature) · der Lebenslauf (le CV)',
        'sich bewerben um + accusatif (die Stelle) · sich bewerben als (Verkäufer)',
        'Erfahrung sammeln (acquérir de l’expérience) · einen Termin vereinbaren (convenir d’un rendez-vous)'),
      questions: [
        match('q1', BEDEUTUNG, [['der Lebenslauf', 'le CV'], ['das Zeugnis', 'le certificat de travail'], ['das Gehalt', 'le salaire'],
          ['die Probezeit', 'la période d’essai'], ['das Vorstellungsgespräch', 'l’entretien d’embauche']],
        'Pour une candidature (die Bewerbung), on envoie le Lebenslauf et les Zeugnisse. Après l’entretien (das '
          + 'Vorstellungsgespräch), on parle du salaire (das Gehalt) et de la période d’essai (die Probezeit).'),
        choice('q2', bi('Was bedeutet „in Teilzeit arbeiten“?', 'Que signifie « in Teilzeit arbeiten » ?'), [
          ['weniger Stunden arbeiten als üblich', true], ['nur am Wochenende und nachts arbeiten'], ['für kurze Zeit in einer Firma arbeiten']],
        'in Teilzeit : à temps partiel (par exemple 20 heures par semaine) ; in Vollzeit : à temps plein. Un emploi limité dans le '
          + 'temps est befristet (à durée déterminée).'),
        choice('q3', bi('In der Anzeige steht: „Sie sind belastbar.“ Was bedeutet das?', 'L’annonce dit : « Sie sind belastbar. » Qu’est-ce que cela signifie ?'), [
          ['Sie können schwere Kisten tragen.'], ['Sie arbeiten auch unter Stress gut.', true], ['Sie sind immer pünktlich und genau.']],
        'belastbar : résistant au stress, capable de supporter une forte charge de travail. Être toujours ponctuel et sérieux se '
          + 'dit zuverlässig.'),
        fill('q4', PRAEPS, 'Ich bewerbe mich [[1]] die Stelle als Lagerist und bereite mich gerade [[2]] das Vorstellungsgespräch vor.',
          [['um'], ['auf']],
          'sich bewerben um + accusatif (die Stelle), ou als + métier (der Lagerist : le magasinier). sich vorbereiten auf + '
          + 'accusatif : se préparer à.'),
        choice('q5', bi('Welches Verb passt? „Im Praktikum möchte ich vor allem Erfahrung …“',
          'Quel verbe convient ? « Pendant le stage, je voudrais surtout … de l’expérience. »'), [
          ['treffen'], ['bestehen'], ['sammeln', true]],
        'Erfahrung sammeln : acquérir de l’expérience (sammeln : rassembler, collectionner). On dit eine Entscheidung treffen et '
          + 'eine Prüfung bestehen.'),
        choice('q6', bi('Was passiert in der Einarbeitung?', 'Que se passe-t-il pendant la « Einarbeitung » ?'), [
          ['Man lernt die Aufgaben am neuen Arbeitsplatz kennen.', true], ['Die Firma schreibt eine Stellenanzeige in die Zeitung.'],
          ['Der Chef und die Bewerberin sprechen über das Gehalt.']],
        'die Einarbeitung : la période de formation au poste (sich einarbeiten). Elle commence après la signature du contrat, '
          + 'souvent pendant la période d’essai.'),
        match('q7', bi('Welche Eigenschaft passt? Ordnen Sie zu.', 'Quelle qualité convient ? Associez.'), [
          ['Er kommt nie zu spät und hält immer sein Wort.', 'zuverlässig'], ['Sie arbeitet gern mit anderen zusammen.', 'teamfähig'],
          ['Er hat viele Ideen und findet neue Lösungen.', 'kreativ'], ['Sie bleibt auch bei viel Arbeit ruhig.', 'belastbar']],
        'Qualités fréquentes dans les annonces : zuverlässig (fiable), teamfähig (qui sait travailler en équipe), kreativ '
          + '(créatif), belastbar (résistant au stress).'),
        choice('q8', bi('Sie haben morgen ein Vorstellungsgespräch, sind aber krank. Was schreiben Sie?',
          'Vous avez un entretien d’embauche demain, mais vous êtes malade. Qu’écrivez-vous ?'), [
          ['Ich kann morgen nicht. Bis bald, liebe Grüße!'], ['Könnten wir bitte einen neuen Termin vereinbaren?', true],
          ['Ich habe leider keine Zeit mehr für diese Stelle.']],
        'einen Termin vereinbaren : convenir d’un rendez-vous ; avec « Könnten wir bitte … ? », la demande est polie. « Bis bald, '
          + 'liebe Grüße » est trop familier ; la troisième phrase retire la candidature.'),
        fill('q9', bi('Ergänzen Sie: Arbeitgeber, Gehalt, Kenntnisse.', 'Complétez avec : Arbeitgeber, Gehalt, Kenntnisse.'),
          'Für diese Stelle brauchen Sie gute [[1]] in Englisch. Ihr [[2]] bietet Ihnen ein gutes [[3]] und flexible Arbeitszeiten.',
          [['Kenntnisse'], ['Arbeitgeber'], ['Gehalt']],
          'die Kenntnisse (pluriel) : les connaissances ; der Arbeitgeber : l’employeur (der Arbeitnehmer : le salarié) ; das '
          + 'Gehalt : le salaire.'),
        choice('q10', bi('Welches Wort passt? „Sagen Sie uns bitte bis Freitag …, ob Sie die Stelle annehmen.“',
          'Quel mot convient ? « Dites-nous d’ici vendredi si vous acceptez le poste. »'), [
          ['Auskunft'], ['Meinung'], ['Bescheid', true]],
        'jemandem Bescheid sagen (ou geben) : prévenir quelqu’un, lui donner une réponse. On dit Auskunft geben (renseigner), '
          + 'pas Auskunft sagen.'),
      ],
    }),

    // 05 · Lernen
    serie({
      id: 'b1-x-voc-05', title: 'Formation : cours, inscription, certificat', tags: ['thema:lernen'], difficulty: 2, minutes: 10,
      description: rappel('Lernen Sie die Wörter für Kurse und Weiterbildung.', 'Apprenez les mots des cours et de la formation continue.',
        'die Weiterbildung (la formation continue) · die Kursgebühr (les frais d’inscription) · die Anmeldefrist (le délai d’inscription)',
        'eine Prüfung bestehen (réussir un examen) · ein Ziel erreichen (atteindre un objectif) · Fortschritte machen (progresser)',
        'das Zertifikat (avec examen) · die Teilnahmebestätigung (l’attestation de participation)'),
      questions: [
        match('q1', bi('Was bedeuten die Wörter? Ordnen Sie zu.', 'Que signifient les mots ? Associez.'), [
          ['die Kursgebühr', 'das Geld, das ein Kurs kostet'], ['die Anmeldefrist', 'die Zeit, in der man sich anmelden kann'],
          ['die Ermäßigung', 'ein günstigerer Preis, zum Beispiel für Studenten'], ['der Bildungsurlaub', 'freie Tage für eine Weiterbildung']],
        'die Kursgebühr : les frais de cours ; die Anmeldefrist : le délai d’inscription ; die Ermäßigung : la réduction ; der '
          + 'Bildungsurlaub : le congé de formation, payé par l’employeur.'),
        choice('q2', bi('Was ist ein Präsenzkurs?', 'Qu’est-ce qu’un « Präsenzkurs » ?'), [
          ['ein Kurs, bei dem alle im selben Raum sind', true], ['ein Kurs, den man am Computer zu Hause macht'],
          ['ein Kurs, für den man nichts bezahlen muss']],
        'der Präsenzkurs : le cours en présentiel, dans une salle (die Präsenz : la présence). Son contraire est der Onlinekurs. '
          + 'Un cours gratuit est kostenlos.'),
        fill('q3', bi('Ergänzen Sie das Partizip II von: bestehen, erreichen, machen.', 'Complétez avec le participe passé de : bestehen, erreichen, machen.'),
          'Nach sechs Monaten hat Amira große Fortschritte [[1]]. Im Juni hat sie die B1-Prüfung [[2]] und so ihr Ziel [[3]].',
          [['gemacht'], ['bestanden'], ['erreicht']],
          'Fortschritte machen (progresser), eine Prüfung bestehen (réussir un examen : bestanden), ein Ziel erreichen (atteindre '
          + 'un objectif). « Passer un examen » se dit eine Prüfung machen.'),
        choice('q4', bi('„Ich habe mir für das neue Jahr vorgenommen, jeden Tag zu lesen.“ Was bedeutet „sich vornehmen“?',
          'Que signifie « sich vornehmen » dans cette phrase ?'), [
          ['etwas schnell vergessen'], ['etwas fest planen', true], ['etwas laut vorlesen']],
        'sich etwas vornehmen : prendre une résolution, se fixer un objectif. vorlesen signifie lire à voix haute pour quelqu’un.'),
        choice('q5', bi('Welches Wort passt? „Gute Englischkenntnisse sind eine … für diesen Kurs.“',
          'Quel mot convient ? « De bonnes connaissances en anglais sont une … pour ce cours. »'), [
          ['Ermäßigung'], ['Bestätigung'], ['Voraussetzung', true]],
        'die Voraussetzung : la condition préalable, le prérequis. die Ermäßigung est la réduction de prix ; die Bestätigung, la '
          + 'confirmation.'),
        match('q6', NOMEN_VERB, [['sich für einen Kurs', 'anmelden'], ['an einer Lerngruppe', 'teilnehmen'], ['eine Anzahlung', 'leisten'],
          ['einen Antrag auf Bildungsurlaub', 'stellen']],
        'sich für einen Kurs anmelden (s’inscrire à) ; an + datif teilnehmen (participer à) ; eine Anzahlung leisten (verser un '
          + 'acompte) ; einen Antrag stellen (déposer une demande).'),
        choice('q7', bi('Im Prospekt steht: „Das Lehrbuch ist im Preis enthalten.“ Was bedeutet das?',
          'La brochure dit : « Das Lehrbuch ist im Preis enthalten. » Qu’est-ce que cela signifie ?'), [
          ['Man muss das Buch nicht extra bezahlen.', true], ['Man muss das Buch vor dem Kurs kaufen.'],
          ['Man bekommt das Buch erst nach dem Kurs.']],
        'im Preis enthalten sein : être compris dans le prix. Le manuel (das Lehrbuch) ne coûte rien de plus. Son contraire : '
          + 'Das Buch kostet extra.'),
        fill('q8', bi('Ergänzen Sie: kostenlos, regelmäßig.', 'Complétez avec : kostenlos, regelmäßig.'),
          'Die Lerngruppe in der Bibliothek ist [[1]], man muss nichts bezahlen. Wir treffen uns [[2]], jeden Dienstag um 18 Uhr.',
          [['kostenlos'], ['regelmäßig']],
          'kostenlos : gratuit (die Kosten : les frais, -los : sans). regelmäßig : régulièrement, à intervalles fixes (die Regel : '
          + 'la règle).'),
        choice('q9', bi('Was bekommt man am Ende eines Kurses ohne Prüfung?', 'Que reçoit-on à la fin d’un cours sans examen ?'), [
          ['eine Anmeldebestätigung'], ['eine Teilnahmebestätigung', true], ['eine Anzahlung']],
        'die Teilnahmebestätigung : l’attestation de participation, sans note. Avec un examen réussi, on reçoit un Zertifikat. '
          + 'La Anmeldebestätigung confirme l’inscription, au début.'),
        choice('q10', bi('Welches Wort passt? „Bildung hört nach der Schule nicht auf: Man spricht von … Lernen.“',
          'Quel mot convient ? « La formation ne s’arrête pas après l’école : on parle d’apprentissage tout au long de la vie. »'), [
          ['regelmäßigem'], ['kostenlosem'], ['lebenslangem', true]],
        'das lebenslange Lernen : la formation tout au long de la vie. Après von, datif sans article : von lebenslangem Lernen '
          + '(terminaison -em).'),
      ],
    }),

    // 06 · Unterwegs
    serie({
      id: 'b1-x-voc-06', title: 'Transports : retards, suppressions, correspondances', tags: ['thema:unterwegs', 'gram:genitiv-praepositionen'],
      difficulty: 2, minutes: 10,
      description: rappel('Lernen Sie die Wörter für Probleme unterwegs.', 'Apprenez les mots des imprévus en voyage.',
        'die Verspätung (le retard) · ausfallen (être supprimé) · den Anschluss verpassen (rater la correspondance)',
        'der Ersatzbus (le bus de remplacement) · die Durchsage (l’annonce) · der Bahnsteig (le quai)',
        'wegen einer Störung (à cause d’une panne) : wegen + génitif'),
      questions: [
        match('q1', BEDEUTUNG, [['die Durchsage', 'l’annonce au haut-parleur'], ['der Bahnsteig', 'le quai'], ['der Umweg', 'le détour'],
          ['die Strecke', 'le trajet, la ligne'], ['die Baustelle', 'le chantier']],
        'Achtung, eine Durchsage! Der Zug fährt heute von Bahnsteig 4. Wegen einer Baustelle auf der Strecke nimmt der Bus einen '
          + 'Umweg.'),
        choice('q2', bi('Durchsage: „Der Zug nach Kassel fällt heute aus.“ Was bedeutet das?',
          'Annonce : « Der Zug nach Kassel fällt heute aus. » Qu’est-ce que cela signifie ?'), [
          ['Der Zug fährt heute nicht.', true], ['Der Zug kommt später an.'], ['Der Zug hält heute nicht in Kassel.']],
        'ausfallen : être supprimé, ne pas avoir lieu (der Ausfall). Un retard se dit die Verspätung : Der Zug hat Verspätung, er '
          + 'kommt später an.'),
        fill('q3', bi('Ergänzen Sie: Anschluss, umsteigen, Verspätung.', 'Complétez avec : Anschluss, umsteigen, Verspätung.'),
          'Mein Zug hatte zwanzig Minuten [[1]]. Deshalb habe ich in Fulda den [[2]] verpasst und musste zweimal [[3]].',
          [['Verspätung'], ['Anschluss'], ['umsteigen']],
          'Verspätung haben (avoir du retard) ; den Anschluss verpassen (rater la correspondance) ; umsteigen (changer de train), à '
          + 'l’infinitif après musste.'),
        choice('q4', bi('Was ist ein Pendler?', 'Qu’est-ce qu’un « Pendler » ?'), [
          ['jemand, der oft im Stau steht und deshalb zu spät zur Arbeit kommt'], ['jemand, der täglich zwischen Wohnort und Arbeitsort fährt', true],
          ['jemand, der im Zug die Fahrkarten kontrolliert']],
        'der Pendler, die Pendlerin : personne qui fait chaque jour la navette entre son domicile et son travail (pendeln). Le '
          + 'contrôleur s’appelle der Zugbegleiter.'),
        choice('q5', bi('Welches Wort passt? „Wegen Bauarbeiten fahren zwischen Erfurt und Gotha keine Züge. Bitte nehmen Sie den …“',
          'Quel mot convient ? « En raison de travaux, aucun train ne circule entre Erfurt et Gotha. Veuillez prendre le … »'), [
          ['Bahnsteig'], ['Anschluss'], ['Ersatzbus', true]],
        'der Ersatzbus : le bus de remplacement, pendant les travaux (der Schienenersatzverkehr). Comme aucun train ne circule, il '
          + 'n’y a pas de correspondance (Anschluss) à prendre.'),
        match('q6', PASST, [['Wegen einer Störung', 'fallen heute viele Züge aus.'], ['Auf der Autobahn', 'gibt es jeden Morgen Stau.'],
          ['Mit einer Monatskarte', 'fährt man günstiger.'], ['Bei mehr als einer Stunde Verspätung', 'bekommt man Geld zurück.']],
        'wegen + génitif : wegen einer Störung (à cause d’une panne). der Stau : l’embouteillage. die Monatskarte : l’abonnement '
          + 'mensuel. Les droits des voyageurs (die Fahrgastrechte) prévoient un remboursement partiel après une heure de retard.'),
        choice('q7', bi('„Die Monatskarte gilt auch für die S-Bahn.“ Was bedeutet das?', '« Die Monatskarte gilt auch für die S-Bahn. » Qu’est-ce que cela signifie ?'), [
          ['In der S-Bahn ist sie teurer als sonst.'], ['In der S-Bahn kann man sie nur am Wochenende nutzen.'],
          ['Man kann sie auch in der S-Bahn benutzen.', true]],
        'gelten (gilt, galt, hat gegolten) : être valable. Das Ticket gilt bis Mitternacht. L’adjectif correspondant est gültig.'),
        choice('q8', bi('Sie fahren mit zwei Kollegen jeden Tag in einem Auto zur Arbeit. Das ist eine …',
          'Vous allez au travail tous les jours dans une seule voiture avec deux collègues. C’est un …'), [
          ['Fahrgemeinschaft', true], ['Monatskarte'], ['Verbindung']],
        'die Fahrgemeinschaft : le covoiturage, plusieurs personnes partagent une voiture. die Verbindung est une liaison, un '
          + 'itinéraire en train.'),
        fill('q9', bi('Ergänzen Sie: knapp, rechtzeitig.', 'Complétez avec : knapp, rechtzeitig.'),
          'Der Ersatzbus braucht 40 Minuten. Das wird [[1]], aber vielleicht kommen wir noch [[2]] zum Konzert.',
          [['knapp'], ['rechtzeitig']],
          'knapp : juste (il reste peu de temps). Das wird knapp ! : ça va être juste ! rechtzeitig : à temps.'),
        choice('q10', bi('Ihr Zug hatte zwei Stunden Verspätung. Was können Sie tun?', 'Votre train avait deux heures de retard. Que pouvez-vous faire ?'), [
          ['eine neue Monatskarte für die S-Bahn kaufen'], ['einen Antrag auf Erstattung stellen', true], ['eine Durchsage am Bahnsteig machen']],
        'einen Antrag stellen : faire une demande officielle, ici auf Erstattung (de remboursement). C’est un des droits des '
          + 'voyageurs (die Fahrgastrechte).'),
      ],
    }),

    // 07 · Konsum
    serie({
      id: 'b1-x-voc-07', title: 'Achats : réclamer, échanger, se faire rembourser', tags: ['thema:konsum', 'gram:lassen'], difficulty: 2, minutes: 10,
      description: rappel('Lernen Sie die Wörter für Reklamationen.', 'Apprenez les mots des réclamations.',
        'reklamieren (faire une réclamation) · umtauschen (échanger) · erstatten (rembourser)',
        'der Kassenbon (le ticket de caisse) · die Garantie (la garantie) · der Gutschein (le bon d’achat)',
        'etwas reparieren lassen : faire réparer quelque chose par quelqu’un'),
      questions: [
        match('q1', BEDEUTUNG, [['der Kassenbon', 'le ticket de caisse'], ['der Gutschein', 'le bon d’achat'], ['die Versandkosten', 'les frais de port'],
          ['der Umtausch', 'l’échange'], ['die Lieferung', 'la livraison']],
        'Ohne Kassenbon ist kein Umtausch möglich. Die Lieferung kommt in drei Tagen, die Versandkosten übernehmen wir. Statt Geld '
          + 'bekommen Sie einen Gutschein.'),
        choice('q2', bi('Ihr Wasserkocher ist nach einer Woche kaputtgegangen. Was sagen Sie im Geschäft?',
          'Votre bouilloire est tombée en panne au bout d’une semaine. Que dites-vous au magasin ?'), [
          ['Ich möchte das Gerät bestellen.'], ['Ich möchte das Gerät verschenken.'], ['Ich möchte das Gerät reklamieren.', true]],
        'reklamieren : faire une réclamation pour un produit défectueux (die Reklamation). bestellen signifie commander ; '
          + 'verschenken, offrir.'),
        fill('q3', bi('Ergänzen Sie: erstatten, umtauschen, zurückschicken.', 'Complétez avec : erstatten, umtauschen, zurückschicken.'),
          'Die Jacke ist zu klein. Ich möchte sie gegen Größe L [[1]]. Wenn das nicht geht, möchte ich sie [[2]], und der Händler soll mir den Kaufpreis [[3]].',
          [['umtauschen'], ['zurückschicken', 'zurückgeben'], ['erstatten']],
          'etwas gegen etwas umtauschen : échanger contre ; zurückschicken : renvoyer (par la poste) ; den Kaufpreis erstatten : '
          + 'rembourser le prix d’achat (die Rückerstattung).'),
        choice('q4', bi('Der Online-Shop schreibt: „Die Versandkosten übernehmen wir.“ Was bedeutet das?',
          'La boutique en ligne écrit : « Die Versandkosten übernehmen wir. » Qu’est-ce que cela signifie ?'), [
          ['Die Firma bezahlt den Versand.', true], ['Sie bezahlen den Versand selbst.'], ['Der Versand dauert etwas länger.']],
        'übernehmen : prendre en charge. Les frais d’envoi (die Versandkosten) sont payés par l’entreprise, pas par le client.'),
        choice('q5', bi('Welches Wort passt? „Auf das Gerät haben Sie zwei Jahre …“', 'Quel mot convient ? « Cet appareil a deux ans de … »'), [
          ['Rechnung'], ['Garantie', true], ['Lieferung']],
        'die Garantie : la garantie. Pendant la garantie (ou la Gewährleistung légale de deux ans), le vendeur répare ou remplace '
          + 'un produit défectueux.'),
        match('q6', bi('Was ist das Problem? Ordnen Sie zu.', 'Quel est le problème ? Associez.'), [
          ['Der Karton ist nass, und die Lampe hat Kratzer.', 'Die Ware ist beschädigt.'], ['Im Paket sind fünf statt sechs Gläser.', 'Ein Teil fehlt.'],
          ['Der Drucker druckt seit gestern nichts mehr.', 'Das Gerät ist defekt.'], ['Ich habe 89 Euro statt 69 Euro bezahlt.', 'Die Rechnung ist falsch.']],
        'beschädigt : endommagé (der Kratzer : la rayure) ; fehlen : manquer ; defekt : en panne, qui ne fonctionne plus ; die '
          + 'Rechnung : la facture.'),
        fill('q7', PRAEP, 'Ich bin [[1]] der Reparatur sehr zufrieden.', [['mit']],
          'zufrieden sein mit + datif : être satisfait de. Le français « de » fait penser à von, mais on dit mit : Ich bin mit der '
          + 'Reparatur zufrieden.'),
        choice('q8', bi('Der Kundenservice schreibt: „Bitte drucken Sie das Rücksendeetikett aus.“ Was macht man damit?',
          'Le service client écrit : « Bitte drucken Sie das Rücksendeetikett aus. » Qu’en fait-on ?'), [
          ['Man klebt es auf das Paket.', true], ['Man bezahlt damit im Geschäft.'], ['Man zeigt es an der Kasse.']],
        'das Rücksendeetikett : l’étiquette de retour, à coller (kleben) sur le colis renvoyé. Ce qui sert à payer au magasin est '
          + 'un Gutschein.'),
        choice('q9', bi('Der Händler sagt: „Wir lassen das Handy in unserer Werkstatt prüfen.“ Wer prüft das Handy?',
          'Le vendeur dit : « Wir lassen das Handy in unserer Werkstatt prüfen. » Qui vérifie le téléphone ?'), [
          ['der Kunde selbst'], ['ein Techniker der Werkstatt', true], ['die Verkäuferin im Laden']],
        'etwas machen lassen : faire faire quelque chose par quelqu’un d’autre. Ce n’est pas le vendeur qui vérifie le téléphone, '
          + 'mais un technicien de l’atelier (die Werkstatt).'),
        choice('q10', bi('Welches Wort passt? „Wir können Ihnen das Geld nicht zurückgeben, aber wir bieten Ihnen einen … über 50 Euro an.“',
          'Quel mot convient ? « Nous ne pouvons pas vous rendre l’argent, mais nous vous proposons un … de 50 euros. »'), [
          ['Kassenbon'], ['Mangel'], ['Gutschein', true]],
        'der Gutschein : le bon d’achat, à utiliser dans le magasin. der Kassenbon est le ticket de caisse ; der Mangel, le '
          + 'défaut d’un produit.'),
      ],
    }),

    // 08 · Beziehungen
    serie({
      id: 'b1-x-voc-08', title: 'Relations : sentiments et verbes pronominaux', tags: ['thema:beziehungen', 'gram:reflexive-verben'],
      difficulty: 2, minutes: 10,
      description: rappel('Lernen Sie Wörter für Gefühle und Beziehungen.', 'Apprenez les mots des sentiments et des relations.',
        'sich streiten (se disputer) · sich versöhnen (se réconcilier) · sich entschuldigen bei (s’excuser auprès de)',
        'sich verlassen auf + accusatif (compter sur) ≠ jemanden verlassen (quitter quelqu’un)',
        'enttäuscht (déçu) · erleichtert (soulagé) · stolz (fier) · eifersüchtig (jaloux)'),
      questions: [
        match('q1', bi('Wie fühlt sich die Person? Ordnen Sie zu.', 'Comment la personne se sent-elle ? Associez.'), [
          ['Der Arzt sagt: „Es ist nichts Schlimmes.“', 'erleichtert'], ['Mein bester Freund hat meinen Geburtstag vergessen.', 'enttäuscht'],
          ['Meine Tochter hat heute ihr erstes Konzert gegeben.', 'stolz'], ['Mein Freund tanzt den ganzen Abend mit einer anderen Frau.', 'eifersüchtig']],
        'erleichtert : soulagé (une peur disparaît) ; enttäuscht : déçu ; stolz : fier (de quelqu’un) ; eifersüchtig : jaloux.'),
        fill('q2', bi('Ergänzen Sie das Reflexivpronomen.', 'Complétez avec le pronom réfléchi.'),
          'Gestern haben Tom und ich [[1]] gestritten. Heute habe ich [[2]] bei ihm entschuldigt. Er hat [[3]] sehr darüber gefreut.',
          [['uns'], ['mich'], ['sich']],
          'Tom und ich = wir → uns ; ich → mich ; er → sich. sich streiten (se disputer), sich entschuldigen bei (s’excuser auprès '
          + 'de), sich freuen über (se réjouir de).'),
        choice('q3', bi('Was bedeutet „sich auf jemanden verlassen“?', 'Que signifie « sich auf jemanden verlassen » ?'), [
          ['jemandem vertrauen', true], ['jemanden allein lassen'], ['sich von jemandem trennen']],
        'sich auf jemanden verlassen : compter sur quelqu’un, lui faire confiance. Sans « sich … auf », jemanden verlassen '
          + 'signifie quitter quelqu’un.'),
        choice('q4', bi('Welches Verb passt? „Kannst du dich am Wochenende um meine Katze …?“',
          'Quel verbe convient ? « Tu peux t’… de mon chat ce week-end ? »'), [
          ['ärgern'], ['kümmern', true], ['melden']],
        'sich kümmern um + accusatif : s’occuper de. sich melden (donner des nouvelles) et sich ärgern über (s’énerver contre) ne '
          + 'se construisent pas avec um.'),
        match('q5', bi('Welche Präposition passt? Ordnen Sie zu.', 'Quelle préposition convient ? Associez.'), [
          ['sich bedanken', 'für'], ['sich ärgern', 'über'], ['Angst haben', 'vor'], ['sich verabreden', 'mit']],
        'sich bedanken für (remercier pour), sich ärgern über (s’énerver de), Angst haben vor + datif (avoir peur de), sich '
          + 'verabreden mit (prendre rendez-vous avec).'),
        choice('q6', bi('Lena ist nachtragend. Was bedeutet das?', 'Lena est « nachtragend ». Qu’est-ce que cela signifie ?'), [
          ['Sie hört anderen immer gut zu.'], ['Sie trägt gern die Sachen von anderen.'], ['Sie vergisst einen Streit lange nicht.', true]],
        'nachtragend : rancunier, qui garde longtemps rancune. Le verbe tragen (porter) ne doit pas tromper.'),
        choice('q7', bi('Ihre Freundin erzählt von einem Problem. Sie hören zu und sagen: „Das kann ich gut …“',
          'Votre amie vous parle d’un problème. Vous l’écoutez et dites : « Je … très bien. »'), [
          ['nachvollziehen', true], ['wiedergutmachen'], ['vorschlagen']],
        'Das kann ich gut nachvollziehen : je comprends très bien (ce que tu ressens). wiedergutmachen signifie réparer une faute ; '
          + 'vorschlagen, proposer.'),
        fill('q8', bi('Ergänzen Sie: Missverständnis, Vertrauen, Vorwürfe.', 'Complétez avec : Missverständnis, Vertrauen, Vorwürfe.'),
          'Es war nur ein [[1]]: Ich hatte deine Nachricht falsch verstanden. Ich will dir keine [[2]] mehr machen, denn [[3]] ist für mich das Wichtigste in einer Freundschaft.',
          [['Missverständnis'], ['Vorwürfe'], ['Vertrauen']],
          'das Missverständnis : le malentendu (missverstehen) ; jemandem Vorwürfe machen : faire des reproches à quelqu’un ; das '
          + 'Vertrauen : la confiance.'),
        choice('q9', bi('Sie haben einen Fehler gemacht. Welcher Satz ist eine Entschuldigung?',
          'Vous avez fait une erreur. Quelle phrase est une excuse ?'), [
          ['Das ist ja toll! Ich freue mich so für dich.'], ['Das war nicht so gemeint. Es tut mir leid.', true],
          ['Kopf hoch! Das wird schon wieder gut.']],
        '« Das war nicht so gemeint » (ce n’était pas mon intention) et « Es tut mir leid » servent à s’excuser. « Kopf hoch! » '
          + 'encourage ; « Das ist ja toll! » félicite.'),
        choice('q10', bi('Welches Verb passt? „Nach dem Streit haben wir lange geredet und uns am Ende …: Jetzt sind wir wieder Freunde.“',
          'Quel verbe convient ? « Après la dispute, nous avons longuement parlé et, à la fin, nous nous sommes … : nous sommes de nouveau amis. »'), [
          ['gestritten'], ['verlassen'], ['versöhnt', true]],
        'sich versöhnen : se réconcilier (die Versöhnung). sich streiten est le contraire ; sich verlassen auf signifie compter '
          + 'sur quelqu’un.'),
      ],
    }),

    // 09 · Medien
    serie({
      id: 'b1-x-voc-09', title: 'Médias : sources, rumeurs et vérification', tags: ['thema:medien'], difficulty: 2, minutes: 10,
      description: rappel('Lernen Sie Wörter für Nachrichten und soziale Medien.', 'Apprenez les mots de l’information et des réseaux sociaux.',
        'die Quelle (la source) · das Gerücht (la rumeur) · die Tatsache (le fait) · die Falschmeldung (la fausse information)',
        'bestätigen (confirmer) ≠ behaupten (affirmer sans preuve) · überprüfen (vérifier)',
        'laut + datif : laut einer Umfrage (d’après un sondage) · angeblich (soi-disant)'),
      questions: [
        match('q1', BEDEUTUNG, [['die Schlagzeile', 'le gros titre'], ['das Gerücht', 'la rumeur'], ['die Quelle', 'la source'],
          ['die Falschmeldung', 'la fausse information'], ['der Beitrag', 'la contribution, le post']],
        'Die Schlagzeile war groß, aber die Quelle war unklar: Es war nur ein Gerücht, also eine Falschmeldung. Ein Beitrag in '
          + 'sozialen Medien hatte sie verbreitet.'),
        choice('q2', bi('Was ist eine Tatsache?', 'Qu’est-ce qu’une « Tatsache » ?'), [
          ['etwas, das wirklich passiert ist und das man beweisen kann', true], ['etwas, das eine Person denkt und gut findet'],
          ['etwas, das viele Leute erzählen, aber niemand weiß']],
        'die Tatsache : le fait (vérifiable, beweisen : prouver). Ce qu’une personne pense est une Meinung (opinion) ; ce que tout '
          + 'le monde raconte sans preuve, un Gerücht (rumeur).'),
        choice('q3', bi('„Angeblich schließt das Schwimmbad im Sommer.“ Was bedeutet „angeblich“?',
          '« Angeblich schließt das Schwimmbad im Sommer. » Que signifie « angeblich » ?'), [
          ['Das ist sicher und von der Stadt bestätigt.'], ['Man sagt das, aber es ist nicht sicher.', true],
          ['Das Schwimmbad hat es schon lange geplant.']],
        'angeblich : soi-disant, paraît-il : l’information n’est pas vérifiée. Une information confirmée est bestätigt.'),
        fill('q4', bi('Ergänzen Sie mit der richtigen Form von: verbreiten, überprüfen, veröffentlichen.',
          'Complétez avec la bonne forme de : verbreiten, überprüfen, veröffentlichen.'),
          'Bevor eine Zeitung einen Artikel [[1]], muss sie die Informationen [[2]]. In sozialen Medien [[3]] sich Gerüchte oft sehr schnell.',
          [['veröffentlicht'], ['überprüfen'], ['verbreiten']],
          'veröffentlichen (publier) : verbe à la fin après bevor, sujet « eine Zeitung » → veröffentlicht. überprüfen (vérifier) : '
          + 'infinitif après muss. sich verbreiten (se répandre) : sujet pluriel « Gerüchte ».'),
        choice('q5', bi('Welches Verb passt? „Die Polizei hat die Meldung inzwischen …: Es gab wirklich einen Unfall.“',
          'Quel verbe convient ? « La police a entre-temps … l’information : il y a vraiment eu un accident. »'), [
          ['behauptet'], ['geteilt'], ['bestätigt', true]],
        'bestätigen : confirmer. behaupten signifie affirmer (sans preuve) ; teilen, partager (un message).'),
        match('q6', bi('Was bedeutet das? Ordnen Sie die Verben zu.', 'Que signifient ces verbes ? Associez.'), [
          ['weiterleiten', 'eine Nachricht an andere Personen schicken'], ['behaupten', 'etwas sagen, ohne es zu beweisen'],
          ['richtigstellen', 'einen Fehler in einer Information korrigieren'], ['berichten', 'über ein Ereignis informieren']],
        'weiterleiten : transférer ; behaupten : affirmer, prétendre ; richtigstellen : rectifier ; berichten über : rendre compte '
          + 'de, faire un reportage sur (das Ereignis : l’événement).'),
        choice('q7', bi('Welche Quelle ist am glaubwürdigsten?', 'Quelle source est la plus crédible ?'), [
          ['ein anonymer Beitrag in einem Forum'], ['die Mitteilung der Pressestelle der Stadt', true],
          ['eine Nachricht von einem unbekannten Absender']],
        'glaubwürdig : crédible. Un communiqué officiel (die Mitteilung der Pressestelle : du service de presse) indique qui parle ; '
          + 'un message anonyme ou d’un expéditeur inconnu (der Absender), non.'),
        choice('q8', bi('„Laut einer Umfrage lesen viele junge Leute keine Zeitung mehr.“ Was bedeutet „laut“ hier?',
          'Que signifie « laut » dans la phrase « Laut einer Umfrage lesen viele junge Leute keine Zeitung mehr » ?'), [
          ['so steht es in', true], ['mit lauter Stimme'], ['im Gegensatz zu']],
        'laut + datif : selon, d’après (une source). Laut einer Umfrage : d’après un sondage. Rien à voir ici avec l’adjectif laut '
          + '(bruyant, fort).'),
        fill('q9', bi('Ergänzen Sie: widersprechen, zustimmen.', 'Complétez avec : widersprechen, zustimmen.'),
          'Ich bin nicht deiner Meinung, da muss ich dir [[1]]. Aber in einem Punkt kann ich dir [[2]]: Man sollte Quellen immer prüfen.',
          [['widersprechen'], ['zustimmen']],
          'jemandem widersprechen (contredire quelqu’un) et jemandem zustimmen (être d’accord avec quelqu’un) se construisent avec '
          + 'le datif : dir.'),
        choice('q10', bi('Was ist ein Abonnement?', 'Qu’est-ce qu’un « Abonnement » ?'), [
          ['Man kauft eine Zeitung einmal am Kiosk.'], ['Man schreibt einen Leserbrief an die Zeitung.'],
          ['Man bekommt eine Zeitung regelmäßig gegen Geld.', true]],
        'das Abonnement : l’abonnement, on reçoit régulièrement un journal ou un service contre paiement. On peut le kündigen '
          + '(résilier).'),
      ],
    }),

    // 10 · Umwelt
    serie({
      id: 'b1-x-voc-10', title: 'Environnement : trier, économiser, partager', tags: ['thema:umwelt', 'gram:je-desto'], difficulty: 2, minutes: 10,
      description: rappel('Lernen Sie Wörter für Umwelt und Nachhaltigkeit.', 'Apprenez les mots de l’environnement et du développement durable.',
        'den Müll trennen (trier les déchets) · die Biotonne · der Restmüll · das Pfand (la consigne)',
        'nachhaltig (durable) · umweltfreundlich (écologique) · der Verbrauch (la consommation)',
        'je + comparatif …, desto + comparatif … : Je weniger Verpackung, desto weniger Müll.'),
      questions: [
        match('q1', bi('Wohin gehört der Müll? Ordnen Sie zu.', 'Où vont les déchets ? Associez.'), [
          ['Kartoffelschalen', 'in die Biotonne'], ['eine leere Joghurtverpackung', 'in den gelben Sack'], ['alte Zeitungen', 'in die Papiertonne'],
          ['eine leere Mehrwegflasche', 'zurück in den Laden']],
        'die Biotonne : déchets organiques (die Kartoffelschalen : les épluchures de pommes de terre) ; der gelbe Sack : '
          + 'emballages ; die Papiertonne : papier ; la Mehrwegflasche (bouteille réutilisable) retourne au magasin.'),
        choice('q2', bi('Was ist Pfand?', 'Qu’est-ce que « das Pfand » ?'), [
          ['eine Tonne für Flaschen, die man wegwerfen will'], ['Geld, das man für leere Flaschen zurückbekommt', true],
          ['eine Verpackung aus Glas, die man selbst mitbringt']],
        'das Pfand : la consigne. On paie quelques centimes en plus et on les récupère en rapportant la bouteille (die '
          + 'Pfandflasche).'),
        fill('q3', bi('Bilden Sie das Gegenteil.', 'Formez le contraire.'),
          'der Vorteil ↔ der [[1]] · Energie verbrauchen ↔ Energie [[2]] · ein Lastenrad kaufen ↔ ein Lastenrad für einen Tag [[3]]',
          [['Nachteil'], ['sparen'], ['ausleihen', 'leihen']],
          'der Nachteil (l’inconvénient) ; Energie sparen (économiser l’énergie) ; ausleihen (emprunter) un vélo cargo (das '
          + 'Lastenrad) au lieu de l’acheter.'),
        choice('q4', bi('Was bedeutet „nachhaltig“?', 'Que signifie « nachhaltig » ?'), [
          ['so, dass auch später noch genug für alle da ist', true], ['so, dass man nachher noch lange darüber spricht'],
          ['so, dass alles schnell, billig und bequem geht']],
        'nachhaltig : durable, qui préserve les ressources pour l’avenir (die Nachhaltigkeit). umweltfreundlich (écologique) en '
          + 'est proche.'),
        choice('q5', bi('Welche Präposition passt? „Die Bürgerinitiative setzt sich … mehr Radwege im Stadtteil ein.“',
          'Quelle préposition convient ? « Le collectif de citoyens s’engage … davantage de pistes cyclables dans le quartier. »'), [
          ['an'], ['auf'], ['für', true]],
        'sich einsetzen für + accusatif : s’engager pour, défendre. die Bürgerinitiative : le collectif de citoyens.'),
        choice('q6', bi('Am Sonntag entscheiden alle Bewohner: Soll es einen Gemeinschaftsgarten geben? Sie …',
          'Dimanche, tous les habitants décident s’il doit y avoir un jardin partagé. Ils …'), [
          ['beschweren sich über den Garten.'], ['stimmen über den Garten ab.', true], ['ärgern sich über den Garten.']],
        'abstimmen über + accusatif : voter sur. Chaque habitant donne sa voix (die Stimme). sich beschweren über signifie se '
          + 'plaindre de.'),
        match('q7', BEDEUTUNG, [['die Mehrwegflasche', 'la bouteille réutilisable'], ['das Lastenrad', 'le vélo cargo'],
          ['die Bürgerinitiative', 'le collectif de citoyens'], ['der Gemeinschaftsgarten', 'le jardin partagé']],
        'Noms composés : le dernier mot donne le genre et le sens de base. Mehrweg + die Flasche, Lasten + das Rad, Bürger + die '
          + 'Initiative, Gemeinschaft(s) + der Garten.'),
        fill('q8', bi('Ergänzen Sie: je, desto.', 'Complétez avec : je, desto.'),
          '[[1]] weniger Verpackung wir kaufen, [[2]] weniger Müll müssen wir wegwerfen.',
          [['Je'], ['desto', 'umso']],
          'je + comparatif (verbe à la fin), desto + comparatif + verbe conjugué : plus …, plus … (ici : moins …, moins …). umso '
          + 'est aussi correct à la place de desto.'),
        choice('q9', bi('Eine Grafik zeigt: 50 Prozent des Mülls sind Restmüll. Das ist …',
          'Un graphique montre : 50 % des déchets sont des ordures ménagères. C’est …'), [
          ['die Hälfte.', true], ['ein Viertel.'], ['ein Drittel.']],
        '50 % = die Hälfte (la moitié) ; ein Viertel = 25 % ; ein Drittel ≈ 33 %. der Anteil : la part (Der Anteil liegt bei 50 '
          + 'Prozent).'),
        choice('q10', bi('Welches Wort passt? „Unser … an Strom ist im Winter viel höher als im Sommer.“',
          'Quel mot convient ? « Notre … d’électricité est beaucoup plus élevée en hiver qu’en été. »'), [
          ['Vorschlag'], ['Anteil'], ['Verbrauch', true]],
        'der Verbrauch (la consommation), de verbrauchen : Der Stromverbrauch steigt im Winter. der Vorschlag est la proposition ; '
          + 'der Anteil, la part.'),
      ],
    }),

    // 11 · Gesellschaft
    serie({
      id: 'b1-x-voc-11', title: 'S’engager : associations et bénévolat', tags: ['thema:gesellschaft', 'gram:zweiteilige-konnektoren'],
      difficulty: 2, minutes: 10,
      description: rappel('Lernen Sie Wörter für Ehrenamt und Vereine.', 'Apprenez les mots du bénévolat et des associations.',
        'das Ehrenamt (le bénévolat) · ehrenamtlich (bénévole) · der Verein (l’association) · das Mitglied (le membre)',
        'sich engagieren für + accusatif · teilnehmen an + datif · einem Verein beitreten (adhérer)',
        'sowohl … als auch · weder … noch · entweder … oder · nicht nur …, sondern auch'),
      questions: [
        match('q1', BEDEUTUNG, [['das Ehrenamt', 'le bénévolat'], ['der Mitgliedsbeitrag', 'la cotisation'], ['das Bürgeramt', 'le service des citoyens de la mairie'],
          ['der Freiwilligendienst', 'le service volontaire'], ['die Verantwortung', 'la responsabilité']],
        'Im Verein zahlt jedes Mitglied einen Mitgliedsbeitrag. Ein Ehrenamt bedeutet Verantwortung. Beim Bürgeramt meldet man '
          + 'sich an. Ein Freiwilligendienst dauert oft ein Jahr.'),
        choice('q2', bi('Was bedeutet „ehrenamtlich arbeiten“?', 'Que signifie « ehrenamtlich arbeiten » ?'), [
          ['ohne Bezahlung für andere arbeiten', true], ['in einem Amt bei der Stadt arbeiten'], ['nur an Feiertagen arbeiten']],
        'ehrenamtlich : bénévole, sans salaire (die Ehre : l’honneur). Le mot Amt fait penser à une administration, mais il '
          + 'désigne ici une fonction bénévole.'),
        fill('q3', PRAEPS, 'Mein Bruder engagiert sich [[1]] den Umweltschutz und nimmt jede Woche [[2]] einem Treffen der Gruppe teil.',
          [['für'], ['an']],
          'sich engagieren für + accusatif (den Umweltschutz : la protection de l’environnement) ; teilnehmen an + datif (einem '
          + 'Treffen).'),
        choice('q4', bi('Was bedeutet „einem Verein beitreten“?', 'Que signifie « einem Verein beitreten » ?'), [
          ['einen Verein gründen'], ['Mitglied werden', true], ['aus einem Verein austreten']],
        'beitreten + datif : adhérer, devenir membre. austreten (aus) est le contraire ; gründen signifie fonder.'),
        choice('q5', bi('Eine Kollegin ist krank, und Sie arbeiten heute für sie. Sie …', 'Une collègue est malade et vous travaillez à sa place aujourd’hui. Vous …'), [
          ['treten ihr bei.'], ['geben ihr Bescheid.'], ['springen für sie ein.', true]],
        'einspringen (für + accusatif) : remplacer quelqu’un au pied levé. Bescheid geben signifie prévenir.'),
        match('q6', PASST, [['sowohl', 'als auch'], ['weder', 'noch'], ['entweder', 'oder'], ['nicht nur', 'sondern auch']],
        'sowohl … als auch (aussi bien … que), weder … noch (ni … ni), entweder … oder (soit … soit), nicht nur …, sondern auch '
          + '(non seulement …, mais aussi).'),
        fill('q7', bi('Ergänzen Sie: weder, noch.', 'Complétez avec : weder, noch.'),
          'Für die Hausaufgabenhilfe braucht man [[1]] eine Ausbildung [[2]] viel Erfahrung. Wichtig ist nur, dass man zuverlässig ist.',
          [['weder'], ['noch']],
          'weder … noch : ni … ni. « Wichtig ist nur … » montre qu’aucune des deux conditions n’est demandée. die '
          + 'Hausaufgabenhilfe : l’aide aux devoirs.'),
        choice('q8', bi('Welches Dokument braucht man oft für ein Ehrenamt mit Kindern?', 'Quel document faut-il souvent pour être bénévole auprès d’enfants ?'), [
          ['ein Führungszeugnis', true], ['einen Mitgliedsausweis'], ['eine Krankschreibung']],
        'das Führungszeugnis : l’extrait de casier judiciaire, demandé au Bürgeramt. C’est souvent une condition (Voraussetzung) '
          + 'pour travailler avec des enfants.'),
        choice('q9', bi('„Ich stehe ab März jeden Montag zur Verfügung.“ Was bedeutet das?', '« Ich stehe ab März jeden Montag zur Verfügung. » Qu’est-ce que cela signifie ?'), [
          ['Ich muss ab März montags immer lange arbeiten.'], ['Ich habe montags Zeit und kann helfen.', true], ['Ich bin montags nicht erreichbar.']],
        'zur Verfügung stehen : être disponible. La personne propose son aide le lundi. erreichbar : joignable.'),
        choice('q10', bi('Welches Wort passt? „Vielen Dank für Ihre schnelle …! Wir melden uns bald.“',
          'Quel mot convient ? « Merci beaucoup pour votre … rapide ! Nous vous recontactons bientôt. »'), [
          ['Voraussetzung'], ['Verantwortung'], ['Rückmeldung', true]],
        'die Rückmeldung : la réponse, le retour. On remercie quelqu’un d’avoir répondu vite. die Voraussetzung est une condition ; '
          + 'die Verantwortung, la responsabilité.'),
      ],
    }),

    // 12 · Kultur
    serie({
      id: 'b1-x-voc-12', title: 'Sorties : spectacles, expositions et fêtes', tags: ['thema:kultur'], difficulty: 2, minutes: 10,
      description: rappel('Lernen Sie Wörter für Kultur und Feste.', 'Apprenez les mots des sorties culturelles et des fêtes.',
        'die Ausstellung (l’exposition) · die Aufführung (la représentation) · die Führung (la visite guidée)',
        'stattfinden (avoir lieu) · sich lohnen (valoir la peine) · ausverkauft (complet)',
        'der Brauch (la coutume) · der Feiertag (le jour férié) · sich verkleiden (se déguiser)'),
      questions: [
        match('q1', BEDEUTUNG, [['die Bühne', 'la scène'], ['das Publikum', 'le public'], ['die Kritik', 'la critique'],
          ['der Eintritt', 'l’entrée (le prix)'], ['der Brauch', 'la coutume']],
        'Auf der Bühne stehen die Schauspieler, das Publikum klatscht. Der Eintritt kostet zwölf Euro. In der Zeitung steht eine '
          + 'gute Kritik. Das Osterfeuer ist ein alter Brauch.'),
        choice('q2', bi('An der Kasse hängt ein Schild: „Ausverkauft“. Was bedeutet das?', 'À la caisse, un panneau indique « Ausverkauft ». Qu’est-ce que cela signifie ?'), [
          ['Es gibt keine Karten mehr.', true], ['Die Karten sind heute billiger.'], ['Die Vorstellung fällt heute aus.']],
        'ausverkauft : complet, il n’y a plus de billets. Une représentation annulée fällt aus ; un prix réduit est ermäßigt.'),
        choice('q3', bi('Welches Verb passt? „Das Stadtfest … jedes Jahr im August auf dem Marktplatz …“',
          'Quel verbe convient ? « La fête de la ville … chaque année en août sur la place du marché. »'), [
          ['nimmt … teil'], ['gibt … aus'], ['findet … statt', true]],
        'stattfinden : avoir lieu, verbe séparable : Das Fest findet im August statt. teilnehmen (participer) demande une personne '
          + 'comme sujet ; ausgeben signifie dépenser.'),
        fill('q4', bi('Ergänzen Sie das Adjektiv, wenn nötig mit Endung.', 'Complétez avec l’adjectif, avec une terminaison si nécessaire.'),
          'Für Schüler gibt es [[1]] Karten (ermäßigt). Die Ausstellung ist sehr [[2]] (empfehlenswert).',
          [['ermäßigte'], ['empfehlenswert']],
          'ermäßigte Karten : pluriel sans article, terminaison -e. Après sein (attribut), l’adjectif ne prend pas de terminaison : '
          + 'Die Ausstellung ist empfehlenswert (à recommander).'),
        choice('q5', bi('Welches Verb passt? „Nach der Aufführung hat das Publikum lange …“',
          'Quel verbe convient ? « Après la représentation, le public a longtemps … »'), [
          ['gelohnt'], ['geklatscht', true], ['stattgefunden']],
        'klatschen : applaudir (der Applaus). sich lohnen (valoir la peine) est pronominal ; stattfinden (avoir lieu) ne se dit pas '
          + 'd’un public.'),
        match('q6', bi('Was macht man da? Ordnen Sie zu.', 'Que fait-on ce jour-là ? Associez.'), [
          ['an Karneval', 'sich verkleiden'], ['an Silvester', 'um Mitternacht anstoßen'], ['an Ostern', 'Eier suchen'], ['am Geburtstag', 'Kerzen ausblasen']],
        'An Karneval (ou Fasching) on se déguise (sich verkleiden) et on regarde le défilé (der Umzug). An Silvester (le 31 '
          + 'décembre), on trinque (anstoßen) à minuit. An Ostern, les enfants cherchent des œufs.'),
        choice('q7', bi('Was ist eine Führung im Museum?', 'Qu’est-ce qu’une « Führung » au musée ?'), [
          ['Eine Person zeigt einer Gruppe die Ausstellung.', true], ['Man kauft vorher eine Eintrittskarte an der Kasse.'],
          ['Ein Künstler stellt seine Bilder aus.']],
        'die Führung : la visite guidée (führen : guider). « Ein Künstler stellt seine Bilder aus » décrit une exposition (die '
          + 'Ausstellung).'),
        choice('q8', bi('„Der Film lohnt sich.“ Was bedeutet das?', '« Der Film lohnt sich. » Qu’est-ce que cela signifie ?'), [
          ['Er ist sehr teuer.'], ['Man sollte ihn sehen.', true], ['Er läuft nur noch heute.']],
        'sich lohnen : valoir la peine. Der Film lohnt sich : il vaut le coup, on le recommande (empfehlenswert).'),
        fill('q9', bi('Ergänzen Sie: Brauch, Feiertag, Veranstaltungskalender.', 'Complétez avec : Brauch, Feiertag, Veranstaltungskalender.'),
          'Der 3. Oktober ist in Deutschland ein [[1]]. Im [[2]] der Stadt steht, welche Feste es an diesem Tag gibt. Ein alter [[3]] in unserem Dorf ist das Feuer am Osterabend.',
          [['Feiertag'], ['Veranstaltungskalender'], ['Brauch']],
          'der Feiertag : le jour férié ; der Veranstaltungskalender : l’agenda des manifestations (die Veranstaltung) ; der Brauch '
          + '(pluriel die Bräuche) : la coutume.'),
        choice('q10', bi('Welches Wort passt? „Morgen ist die erste … des neuen Theaterstücks.“',
          'Quel mot convient ? « Demain a lieu la première … de la nouvelle pièce de théâtre. »'), [
          ['Ausstellung'], ['Bühne'], ['Aufführung', true]],
        'die Aufführung (ou die Vorstellung) : la représentation d’une pièce. die Ausstellung est une exposition ; die Bühne, la '
          + 'scène.'),
      ],
    }),

    // 13 · Familles de mots (transversal)
    serie({
      id: 'b1-x-voc-13', title: 'Familles de mots : du verbe et de l’adjectif au nom', tags: ['thema:medien', 'gram:nominalisierung'],
      difficulty: 3, minutes: 12,
      description: rappel('Bilden Sie Nomen aus Verben und Adjektiven.', 'Formez des noms à partir de verbes et d’adjectifs.',
        '-ung (verbe → nom féminin) : entscheiden → die Entscheidung',
        '-heit, -keit (adjectif → nom féminin) : frei → die Freiheit ; möglich → die Möglichkeit (-keit après -lich, -ig, -bar)',
        '-er (la personne) : lesen → der Leser · das + infinitif (l’action) : das Lesen'),
      questions: [
        fill('q1', bi('Bilden Sie das Nomen aus dem Verb.', 'Formez le nom à partir du verbe.'),
          'entscheiden → die [[1]] · meinen → die [[2]] · veröffentlichen → die [[3]]',
          [['Entscheidung'], ['Meinung'], ['Veröffentlichung']],
          '-ung forme des noms féminins d’action sur le radical du verbe : die Entscheidung (la décision), die Meinung (l’opinion), '
          + 'die Veröffentlichung (la publication).'),
        fill('q2', bi('Bilden Sie das Nomen aus dem Adjektiv.', 'Formez le nom à partir de l’adjectif.'),
          'frei → die [[1]] · möglich → die [[2]] · sicher → die [[3]]',
          [['Freiheit'], ['Möglichkeit'], ['Sicherheit']],
          '-heit et -keit forment des noms féminins à partir d’adjectifs. -keit après -lich, -ig, -bar, -sam : die Möglichkeit ; '
          + 'sinon souvent -heit : die Freiheit, die Sicherheit.'),
        choice('q3', bi('Welches Nomen gehört zu „glaubwürdig“?', 'Quel nom correspond à « glaubwürdig » ?'), [
          ['die Glaubwürdigkeit', true], ['die Glaubwürdigheit'], ['die Glaubwürdung']],
        'Après -ig, on ajoute -keit : glaubwürdig → die Glaubwürdigkeit (la crédibilité). De même : pünktlich → die '
          + 'Pünktlichkeit.'),
        choice('q4', bi('Welcher Artikel passt zu allen drei Wörtern? „… Meldung“, „… Freiheit“, „… Möglichkeit“',
          'Quel article convient aux trois mots « Meldung », « Freiheit », « Möglichkeit » ?'), [
          ['der'], ['die', true], ['das']],
        'Les noms en -ung, -heit et -keit sont toujours féminins, avec un pluriel en -en : die Meldung, die Meldungen.'),
        match('q5', bi('Welches Nomen gehört zu welchem Verb? Ordnen Sie zu.', 'Quel nom correspond à quel verbe ? Associez.'), [
          ['berichten', 'der Bericht'], ['beitragen', 'der Beitrag'], ['vorschlagen', 'der Vorschlag'], ['sich beschweren', 'die Beschwerde'],
          ['verkaufen', 'der Verkauf']],
        'Beaucoup de noms masculins sont formés sur le radical, sans suffixe : der Bericht (le compte rendu), der Beitrag (la '
          + 'contribution), der Vorschlag, der Verkauf. sich beschweren donne die Beschwerde.'),
        choice('q6', bi('Welcher Satz bedeutet dasselbe? „Nach dem Umzug haben wir ein Fest gemacht.“',
          'Quelle phrase a le même sens ? « Après le déménagement, nous avons fait une fête. »'), [
          ['Bevor wir umgezogen sind, haben wir ein Fest gemacht.'], ['Weil wir umgezogen sind, haben wir ein Fest gemacht.'],
          ['Nachdem wir umgezogen waren, haben wir ein Fest gemacht.', true]],
        'nach + datif + nom (nach dem Umzug) correspond à une subordonnée avec nachdem, au plus-que-parfait. Le style nominal est '
          + 'fréquent dans les articles : nach der Veröffentlichung.'),
        fill('q7', bi('Ergänzen Sie das passende Nomen.', 'Complétez avec le nom qui convient.'),
          'Die Stadt hat mitgeteilt: Das Schwimmbad bleibt offen. Die [[1]] kam gestern per E-Mail. Viele haben sich gefreut, und ihre [[2]] war groß.',
          [['Mitteilung'], ['Freude']],
          'mitteilen → die Mitteilung (le communiqué) ; sich freuen → die Freude (la joie).'),
        choice('q8', bi('Welches Nomen passt? „Beim … von Nachrichten sollte man vorsichtig sein.“',
          'Quel nom convient ? « Il faut être prudent quand on partage des informations. »'), [
          ['Teilen', true], ['Teilung'], ['Teil']],
        'das + infinitif forme un nom neutre d’action : das Teilen (le fait de partager) ; bei + dem = beim. die Teilung (la '
          + 'division) est féminin : on dirait bei der Teilung.'),
        match('q9', bi('Welches Nomen gehört zu welchem Adjektiv? Ordnen Sie zu.', 'Quel nom correspond à quel adjectif ? Associez.'), [
          ['krank', 'die Krankheit'], ['ehrlich', 'die Ehrlichkeit'], ['schwierig', 'die Schwierigkeit'], ['neu', 'die Neuigkeit'],
          ['wahr', 'die Wahrheit']],
        'die Krankheit (la maladie), die Ehrlichkeit (l’honnêteté), die Schwierigkeit (la difficulté), die Wahrheit (la vérité). '
          + 'Cas particulier : neu → die Neuigkeit (la nouvelle).'),
        choice('q10', bi('Welches Wort bezeichnet eine Person?', 'Quel mot désigne une personne ?'), [
          ['die Lesung'], ['das Lesen'], ['der Leser', true]],
        '-er forme le nom de la personne qui fait l’action : der Leser (le lecteur), die Leserin. die Lesung est une lecture '
          + 'publique ; das Lesen, l’action de lire.'),
      ],
    }),

    // 14 · Verbes à préposition (transversal)
    serie({
      id: 'b1-x-voc-14', title: 'Verbes à préposition et pronoms adverbiaux', tags: ['thema:beziehungen', 'gram:verben-mit-praepositionen',
        'gram:da-wo-pronominaladverb'], difficulty: 3, minutes: 12,
      description: rappel('Lernen Sie Verben immer mit ihrer Präposition.', 'Apprenez toujours les verbes avec leur préposition.',
        'warten auf + accusatif · denken an + accusatif · träumen von + datif · teilnehmen an + datif',
        'une chose : Worauf wartest du? – Ich warte darauf. (r devant voyelle : wo-r-auf, da-r-auf)',
        'une personne : Auf wen wartest du? – Ich warte auf ihn.'),
      questions: [
        match('q1', bi('Welche Präposition und welcher Kasus passen? Ordnen Sie zu.', 'Quelle préposition et quel cas conviennent ? Associez.'), [
          ['sich interessieren', 'für + Akkusativ'], ['träumen', 'von + Dativ'], ['warten', 'auf + Akkusativ'], ['teilnehmen', 'an + Dativ'],
          ['sich erinnern', 'an + Akkusativ']],
        'sich interessieren für + acc. (s’intéresser à), träumen von (rêver de), warten auf + acc. (attendre), teilnehmen an + dat. '
          + '(participer à), sich erinnern an + acc. (se souvenir de). Avec an, le cas dépend du verbe.'),
        fill('q2', PRAEPS, 'Ich denke oft [[1]] meine Großmutter. Sie hat immer gut [[2]] mich gesorgt.', [['an'], ['für']],
          'denken an + accusatif (penser à) ; sorgen für + accusatif (prendre soin de). Attention : sich Sorgen machen um signifie '
          + '« s’inquiéter pour ».'),
        choice('q3', bi('Welches Fragewort passt? „… wartest du? – Auf den Bus.“', 'Quel mot interrogatif convient ? « … attends-tu ? – Le bus. »'), [
          ['Worauf', true], ['Auf wen'], ['Wofür']],
        'Pour une chose, la question se forme avec wo(r) + préposition : Worauf wartest du? Pour une personne : Auf wen wartest '
          + 'du? – Auf meine Schwester.'),
        choice('q4', bi('Welches Wort passt? „Erinnerst du dich an den Urlaub in Kroatien? – Ja, ich erinnere mich gern …“',
          'Quel mot convient ? « Tu te souviens des vacances en Croatie ? – Oui, je m’en souviens volontiers. »'), [
          ['an ihn'], ['daran', true], ['davon']],
        'Pour reprendre une chose après une préposition, on emploie da(r) + préposition : sich erinnern an den Urlaub → sich daran '
          + 'erinnern. an ihn reprendrait une personne (an meinen Opa).'),
        fill('q5', bi('Ergänzen Sie mit da(r) + Präposition.', 'Complétez avec da(r) + préposition.'),
          '„Hast du schon von meinem neuen Job gehört?“ – „Nein, erzähl mir [[1]]!“ – „Ich fange am Montag an. Ich habe lange [[2]] gewartet!“',
          [['davon', 'darüber'], ['darauf']],
          'erzählen von (ou über) → davon, darüber ; warten auf → darauf. Le r s’ajoute devant une voyelle : da + auf = darauf.'),
        choice('q6', bi('Welche Präposition passt? „Wir haben lange … das Problem diskutiert.“',
          'Quelle préposition convient ? « Nous avons longtemps discuté du problème. »'), [
          ['von'], ['an'], ['über', true]],
        'diskutieren über + accusatif : discuter de. Le français « de » pousse vers von, mais on dit über : Wir diskutieren über '
          + 'das Problem.'),
        choice('q7', bi('Welche Frage passt zur Antwort „Ich interessiere mich für Fotografie.“?',
          'Quelle question correspond à la réponse « Ich interessiere mich für Fotografie » ?'), [
          ['Für wen interessierst du dich?'], ['Wofür interessierst du dich?', true], ['Woran interessierst du dich?']],
        'sich interessieren für + accusatif ; pour une chose, wo + für = wofür. Für wen demande une personne ; woran ne va pas '
          + 'avec ce verbe.'),
        match('q8', BEDEUTUNG, [['sich bewerben um', 'poser sa candidature à'], ['sich beschweren über', 'se plaindre de'],
          ['sich unterhalten über', 'parler de, discuter de'], ['sich verabschieden von', 'prendre congé de'], ['sich bedanken für', 'remercier pour']],
        'Ces verbes pronominaux s’apprennent avec leur préposition : Ich bewerbe mich um die Stelle. Wir unterhalten uns über den '
          + 'Film. Sie verabschiedet sich von den Gästen.'),
        fill('q9', bi('Ergänzen Sie das Fragewort mit wo(r) + Präposition.', 'Complétez avec le mot interrogatif wo(r) + préposition.'),
          '[[1]] ärgerst du dich? – Über den Lärm von nebenan. [[2]] denkst du gerade? – An unseren Urlaub.',
          [['Worüber'], ['Woran']],
          'sich ärgern über → worüber ; denken an → woran (r devant voyelle).'),
        choice('q10', bi('Welcher Satz ist richtig?', 'Quelle phrase est correcte ?'), [
          ['Ich warte schon lange dafür, dass du anrufst.'], ['Ich warte schon lange daran, dass du anrufst.'],
          ['Ich warte schon lange darauf, dass du anrufst.', true]],
        'warten auf → darauf, qui annonce ici une subordonnée avec dass : Ich warte darauf, dass du anrufst. dafür et daran ne '
          + 'vont pas avec warten.'),
      ],
    }),

    // 15 · Registres (transversal)
    serie({
      id: 'b1-x-voc-15', title: 'Registres : formel ou familier ?', tags: ['thema:arbeit', 'gram:konjunktiv2-hoeflichkeit'], difficulty: 3, minutes: 12,
      description: rappel('Wählen Sie die passende Sprache: formell oder informell.', 'Choisissez le registre qui convient : formel ou familier.',
        'formel : Sehr geehrte Frau …, / Sehr geehrte Damen und Herren, … Mit freundlichen Grüßen',
        'familier : Liebe Anna, / Hallo Tom, … Viele Grüße, Liebe Grüße',
        'demande polie : Könnten Sie …? · Wäre es möglich, …? · Ich hätte gern …'),
      questions: [
        match('q1', bi('Formell oder informell? Ordnen Sie die Formulierungen mit derselben Funktion zu.', 'Formel ou familier ? Associez les formules qui ont la même fonction.'), [
          ['Sehr geehrte Frau Berger,', 'Liebe Anna,'], ['Mit freundlichen Grüßen', 'Viele Grüße'], ['Könnten Sie mir bitte helfen?', 'Kannst du mir mal helfen?'],
          ['Ich bedanke mich für Ihre Hilfe.', 'Danke dir!']],
        'Lettre officielle : Sehr geehrte … et Sie, formule finale Mit freundlichen Grüßen. Entre amis : Liebe, Lieber … et du, '
          + 'formule finale Viele Grüße ou Liebe Grüße.'),
        choice('q2', bi('Sie schreiben an eine Firma und kennen den Namen der Person nicht. Wie beginnen Sie?',
          'Vous écrivez à une entreprise sans connaître le nom de la personne. Comment commencez-vous ?'), [
          ['Liebe Damen und Herren,'], ['Sehr geehrte Damen und Herren,', true], ['Hallo liebes Team der Firma,']],
        'Sehr geehrte Damen und Herren, : formule standard quand on ne connaît pas le nom. « Liebe Damen und Herren » mélange deux '
          + 'registres ; « Hallo liebes Team » est trop familier pour une première lettre.'),
        choice('q3', bi('Welche Bitte ist am höflichsten?', 'Quelle demande est la plus polie ?'), [
          ['Könnten Sie mir bitte die Unterlagen schicken?', true], ['Schicken Sie mir die Unterlagen, und zwar sofort.'],
          ['Sie müssen mir die Unterlagen heute noch schicken.']],
        'Le Konjunktiv II (Könnten Sie …?) avec bitte est la forme la plus polie. L’impératif et müssen sonnent comme des ordres. '
          + 'die Unterlagen : les documents.'),
        fill('q4', bi('Ergänzen Sie die höfliche Form: hätte, wäre, würde.', 'Complétez avec la forme polie : hätte, wäre, würde.'),
          'Ich [[1]] gern einen Termin am Freitag. [[2]] es möglich, den Termin auf 10 Uhr zu legen? Ich [[3]] mich über eine kurze Antwort freuen.',
          [['hätte'], ['Wäre'], ['würde']],
          'Ich hätte gern … (je voudrais), Wäre es möglich, … zu …? (serait-il possible de…), Ich würde mich über … freuen (je '
          + 'serais heureux de…) : trois formules polies au Konjunktiv II.'),
        choice('q5', bi('Welches Verb ist umgangssprachlich?', 'Quel verbe est familier ?'), [
          ['bekommen'], ['erhalten'], ['kriegen', true]],
        'kriegen est familier (Ich hab’s gekriegt) ; bekommen est neutre ; erhalten est soutenu, fréquent dans les lettres : Ich '
          + 'habe Ihre E-Mail erhalten.'),
        match('q6', bi('Welches Wort ist formeller? Ordnen Sie zu.', 'Quel mot est plus soutenu ? Associez.'), [
          ['sagen', 'mitteilen'], ['schicken', 'zusenden'], ['helfen', 'unterstützen'], ['fragen', 'sich erkundigen'], ['kaufen', 'erwerben']],
        'Dans une lettre formelle : jemandem etwas mitteilen (communiquer), etwas zusenden (envoyer), jemanden unterstützen '
          + '(soutenir), sich erkundigen nach (se renseigner sur), erwerben (acquérir).'),
        choice('q7', bi('Sie schreiben eine Reklamation an einen Online-Shop. Welcher Satz passt am Ende?',
          'Vous écrivez une réclamation à une boutique en ligne. Quelle phrase convient à la fin ?'), [
          ['Ich bitte Sie um eine Antwort bis zum 15. Mai.', true], ['Schreib mir bitte so schnell wie möglich zurück, ja?'],
          ['Melde dich, wenn du Zeit hast!']],
        'Dans une réclamation, on vouvoie et on fixe poliment un délai : Ich bitte Sie um … (je vous prie de…). Le tutoiement '
          + '(schreib, melde dich) ne convient pas.'),
        choice('q8', bi('Welche Formulierung passt in einen formellen Brief?', 'Quelle formulation convient dans une lettre formelle ?'), [
          ['Die Lieferung war echt total daneben, ehrlich gesagt.'], ['Ich möchte mich über die Lieferung beschweren.', true],
          ['Was soll das mit der Lieferung?']],
        '« Ich möchte mich über … beschweren » est neutre et poli. « echt total daneben » (vraiment nul) est familier ; « Was soll '
          + 'das? » est agressif.'),
        fill('q9', bi('Ergänzen Sie: Anhang, Betreff, im Voraus.', 'Complétez avec : Anhang, Betreff, im Voraus.'),
          '[[1]]: Bewerbung als Verkäufer. … Meinen Lebenslauf und meine Zeugnisse finden Sie im [[2]]. Vielen Dank [[3]] für Ihre Antwort!',
          [['Betreff'], ['Anhang'], ['im Voraus']],
          'der Betreff : l’objet du courriel ; im Anhang : en pièce jointe ; vielen Dank im Voraus : merci d’avance.'),
        choice('q10', bi('Ihr Kollege schreibt: „Hast du kurz Zeit?“ Welche Antwort ist zu formell?',
          'Votre collègue écrit : « Hast du kurz Zeit? » Quelle réponse est trop formelle ?'), [
          ['Klar, was gibt’s?'], ['Ja, gleich! Worum geht es?'], ['Gern stehe ich Ihnen zur Verfügung.', true]],
        '« Gern stehe ich Ihnen zur Verfügung » (je suis à votre disposition) est une formule de lettre officielle avec Sie : trop '
          + 'formelle entre collègues qui se tutoient.'),
      ],
    }),

    // 16 · Collocations (transversal)
    serie({
      id: 'b1-x-voc-16', title: 'Collocations : le bon verbe avec le nom', tags: ['thema:lernen'], difficulty: 3, minutes: 12,
      description: rappel('Lernen Sie Nomen und Verb zusammen.', 'Apprenez le nom et le verbe ensemble.',
        'eine Frage stellen (poser une question) · einen Rat geben (donner un conseil) · einen Fehler machen (faire une faute)',
        'Zeit verbringen (passer du temps) · eine Präsentation halten (faire un exposé) · Mut machen (encourager)',
        'eine Rolle spielen (être important) · nicht in Frage kommen (être hors de question)'),
      questions: [
        match('q1', NOMEN_VERB, [['eine Frage', 'stellen'], ['Verantwortung', 'übernehmen'], ['ein Gespräch', 'führen'], ['Platz', 'nehmen'],
          ['Sport', 'treiben']],
        'eine Frage stellen (poser une question), Verantwortung übernehmen (prendre des responsabilités), ein Gespräch führen '
          + '(mener un entretien), Platz nehmen (s’asseoir), Sport treiben (faire du sport).'),
        choice('q2', bi('Welche Präposition passt? „Unsere Lehrerin legt großen Wert … eine gute Aussprache.“',
          'Quelle préposition convient ? « Notre professeure attache une grande importance à une bonne prononciation. »'), [
          ['auf', true], ['an'], ['für']],
        'Wert legen auf + accusatif : attacher de l’importance à. Le français « à » ne se traduit pas ici par an.'),
        fill('q3', bi('Ergänzen Sie das passende Verb im Partizip II.', 'Complétez avec le participe passé du verbe qui convient.'),
          'Vor der Prüfung habe ich viele Fragen [[1]]. Die Kursleiterin hat mir einen guten Rat [[2]], und am Ende habe ich nur zwei kleine Fehler [[3]].',
          [['gestellt'], ['gegeben'], ['gemacht']],
          'eine Frage stellen (poser une question), einen Rat geben (donner un conseil), einen Fehler machen (faire une faute).'),
        choice('q4', bi('Welches Verb passt? „Am Wochenende … ich viel Zeit mit meinen Kindern.“',
          'Quel verbe convient ? « Le week-end, je … beaucoup de temps avec mes enfants. »'), [
          ['verbrauche'], ['verbringe', true], ['vergesse']],
        'Zeit verbringen : passer du temps (avec quelqu’un). verbrauchen signifie consommer (Energie verbrauchen) ; vergessen, '
          + 'oublier.'),
        choice('q5', bi('„Diese Stelle kommt für mich nicht in Frage.“ Was bedeutet das?', '« Diese Stelle kommt für mich nicht in Frage. » Qu’est-ce que cela signifie ?'), [
          ['Ich habe eine Frage zu dieser Stelle.'], ['Ich weiß noch nicht genau, ob ich die Stelle will.'],
          ['Ich nehme diese Stelle auf keinen Fall an.', true]],
        'nicht in Frage kommen : être hors de question. Le mot Frage trompe : il ne s’agit pas de poser une question.'),
        match('q6', bi('Welches Verb passt? Ordnen Sie zu.', 'Quel verbe convient ? Associez.'), [
          ['einen Vertrag', 'unterschreiben'], ['eine Lösung', 'finden'], ['Kontakt', 'aufnehmen'], ['Erste Hilfe', 'leisten'], ['Abschied', 'nehmen']],
        'einen Vertrag unterschreiben (signer un contrat), eine Lösung finden (trouver une solution), Kontakt aufnehmen (prendre '
          + 'contact), Erste Hilfe leisten (porter les premiers secours), Abschied nehmen (faire ses adieux).'),
        choice('q7', bi('Welches Nomen passt? „Die Kursleiterin hat uns … gemacht: Ihr schafft die Prüfung!“',
          'Quel nom convient ? « La formatrice nous a … : vous allez réussir l’examen ! »'), [
          ['Mut', true], ['Angst'], ['Sorgen']],
        'jemandem Mut machen : encourager quelqu’un, lui donner du courage. Angst machen (faire peur) et Sorgen machen (inquiéter) '
          + 'ne vont pas avec la suite positive.'),
        fill('q8', bi('Ergänzen Sie: machen, nehmen, setzen.', 'Complétez avec : machen, nehmen, setzen.'),
          'Darf ich einen Vorschlag [[1]]? Wir [[2]] uns ein konkretes Ziel und [[3]] uns jeden Abend eine halbe Stunde Zeit zum Lernen.',
          [['machen'], ['setzen'], ['nehmen']],
          'einen Vorschlag machen (faire une proposition), sich ein Ziel setzen (se fixer un objectif), sich Zeit nehmen (prendre '
          + 'le temps).'),
        choice('q9', bi('Welches Verb passt? „Jeder Teilnehmer muss im Kurs eine kurze Präsentation …“',
          'Quel verbe convient ? « Chaque participant doit faire un court exposé pendant le cours. »'), [
          ['treiben'], ['halten', true], ['führen']],
        'eine Präsentation halten, comme eine Rede halten (faire un discours). führen va avec ein Gespräch ; treiben avec Sport.'),
        choice('q10', bi('„Pünktlichkeit spielt in unserer Firma eine große Rolle.“ Was bedeutet das?',
          '« Pünktlichkeit spielt in unserer Firma eine große Rolle. » Qu’est-ce que cela signifie ?'), [
          ['Wir spielen oft zusammen Theater.'], ['Pünktlichkeit ist nicht so wichtig.'], ['Pünktlichkeit ist sehr wichtig.', true]],
        'eine (große) Rolle spielen : jouer un (grand) rôle, être important. Rien à voir avec le théâtre, malgré le verbe spielen.'),
      ],
    }),
  ],
};

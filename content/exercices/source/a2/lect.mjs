// Banque A2 · compréhension écrite (lot R3, EVO-045) : douze documents originaux de 80 à 160 mots (courriels, forum,
// règlement d'immeuble, lettre administrative, messages, offre d'emploi, blog, programme, article, offre de visites,
// échange avec un magasin), six questions chacun. Consignes, questions et explications en français ; affirmations
// « Richtig / Falsch » en allemand. Les numéros a2-x-lect-13 et suivants sont réservés aux textes adaptés du lot M1.
import { choice, fill, image, lignes, match, niveau, paragraphes, support } from '../../lib.mjs';

const { richtigFalsch } = niveau('a2');

// Textes repris tels quels dans la description et dans les documents rendus.
const FORUM = [
  ['Mara_K', 'Hallo zusammen! Ich arbeite seit drei Monaten im Büro und sitze acht Stunden am Computer. Jetzt habe ich oft '
    + 'Rückenschmerzen, besonders am Abend. Mein Arzt sagt, ich soll mich mehr bewegen. Aber wie? Ich habe so wenig Zeit. Habt ihr Tipps?'],
  ['Jonas', 'Das Problem kenne ich! Ich fahre jetzt jeden Tag mit dem Fahrrad ins Büro, das sind nur 20 Minuten. Und in der '
    + 'Mittagspause gehe ich eine Runde spazieren. Seitdem geht es mir viel besser.'],
  ['Frau Weber', 'Als Physiotherapeutin sage ich: Stehen Sie jede Stunde kurz auf! Der Bildschirm soll direkt vor Ihren Augen stehen, '
    + 'nicht zu tief. Und bitte nehmen Sie nicht jeden Tag Tabletten gegen die Schmerzen!'],
  ['Mara_K', 'Danke! Ab Montag nehme ich auch das Fahrrad. Und mein Handy erinnert mich jetzt jede Stunde: aufstehen!'],
];
const HAUSORDNUNG = [
  ['Ruhe', 'Von 22 bis 7 Uhr und am Sonntag müssen alle leise sein. Musik und Fernseher bitte nicht zu laut!'],
  ['Müll', 'Bitte trennen Sie den Müll. Papier kommt in die blaue Tonne, Glas bringen Sie zum Container an der Ecke.'],
  ['Fahrräder', 'Fahrräder dürfen nicht im Treppenhaus stehen. Stellen Sie sie bitte in den Keller.'],
  ['Grillen', 'Auf dem Balkon darf man nicht grillen. Im Garten ist Grillen bis 22 Uhr erlaubt.'],
  ['Haustiere', 'Katzen und kleine Hunde sind erlaubt. Bitte sprechen Sie vorher mit der Hausverwaltung.'],
  ['Waschküche', 'Die Waschmaschinen im Keller können Sie täglich von 8 bis 20 Uhr benutzen.'],
];
const HEIZUNG = [
  ['Frau Lehmann', '7:45', 'Guten Morgen, Herr Yılmaz! In meiner Wohnung ist es sehr kalt, weil die Heizung seit gestern Abend nicht '
    + 'mehr funktioniert. Können Sie heute vorbeikommen?'],
  ['Herr Yılmaz', '8:10', 'Guten Morgen, Frau Lehmann. Das tut mir leid! Heute Vormittag muss ich in die Goethestraße, aber um 14 Uhr '
    + 'kann ich kommen. Sind Sie dann zu Hause?'],
  ['Frau Lehmann', '8:15', 'Leider nicht, ich arbeite bis 17 Uhr. Meine Nachbarin, Frau Ito, hat einen Schlüssel. Sie wohnt im Erdgeschoss.'],
  ['Herr Yılmaz', '8:20', 'Gut, dann hole ich den Schlüssel bei Frau Ito. Ich glaube, dass ein Teil kaputt ist. Vielleicht muss ich '
    + 'ein neues bestellen.'],
  ['Frau Lehmann', '8:22', 'Hoffentlich geht es schnell! Bis dahin heize ich mit einem kleinen Elektroofen. Vielen Dank!'],
];
const TOUREN = [
  ['Tour 1: Mauer und Geschichte', 'täglich, 10 Uhr', '3 Stunden, zu Fuß', '15 Euro'],
  ['Tour 2: Berlin mit dem Fahrrad', 'Dienstag bis Sonntag, 11 Uhr', '4 Stunden', '28 Euro mit Fahrrad'],
  ['Tour 3: Berlin am Abend', 'Freitag und Samstag, 20 Uhr', '2 Stunden, mit dem Schiff auf der Spree', '22 Euro'],
  ['Tour 4: Kreuzberg für Kinder', 'Samstag und Sonntag, 14 Uhr', '90 Minuten', 'Kinder 5 Euro, Erwachsene 10 Euro'],
];
const UMWELTTAG = [
  'Am letzten Freitag hatten die Schülerinnen und Schüler der Gesamtschule am Lindenpark keinen normalen Unterricht: Die ganze Schule '
    + 'hat ihren ersten Umwelttag gefeiert.',
  'Die Klassen 5 und 6 haben im Stadtpark Müll gesammelt. Am Ende waren es 34 Säcke! Die Klassen 7 und 8 haben im Schulgarten '
    + 'Bäume gepflanzt.',
  'Die älteren Schüler haben einen Flohmarkt organisiert. Dort konnte man alte Bücher, Spiele und Kleidung kaufen. So sind 620 Euro '
    + 'zusammengekommen. Das Geld bekommt ein Tierheim in der Stadt.',
  'Die Direktorin, Frau Okonkwo, war sehr zufrieden: „Nächstes Jahr machen wir das wieder!“ Viele Schüler wünschen sich aber mehr: '
    + 'Sie möchten, dass die Kantine weniger Plastik benutzt.',
];

export default {
  type: 'lect',
  objective: 'Comprendre des documents courants de 80 à 160 mots (courriels, messages, forum, règlement, lettre officielle, '
    + 'annonce, programme, article) : idée générale, informations précises, raisons et intentions de l’auteur.',
  series: [
    // 01 · Courriel de vacances (Perfekt)
    {
      id: 'a2-x-lect-01', title: 'Des nouvelles de vacances', tags: ['thema:reisen', 'gram:perfekt-haben-sein'], difficulty: 1,
      estimatedMinutes: 8,
      lesson: { description: lignes('Tobias est en vacances. Il écrit à son amie Jana. Lisez son courriel, puis répondez aux questions.', '',
        'Liebe Jana,',
        'viele Grüße von der Insel Rügen! Ich bin am Samstag mit dem Zug angekommen. Die Fahrt hat sechs Stunden gedauert, aber das '
          + 'war kein Problem: Ich habe viel gelesen. Unsere Ferienwohnung liegt direkt am Meer, nur zwei Minuten vom Strand.',
        'Am Sonntag war das Wetter leider schlecht, deshalb sind wir ins Museum gegangen. Gestern hat endlich die Sonne geschienen, und '
          + 'wir sind mit dem Fahrrad nach Binz gefahren. Das Wasser war noch kalt, nur 17 Grad! Trotzdem bin ich geschwommen.',
        'Morgen machen wir eine Schifffahrt, und am Freitag fahre ich zurück nach Dresden. Wollen wir uns am Wochenende treffen? '
          + 'Dann zeige ich dir meine Fotos.',
        'Liebe Grüße',
        'Tobias') },
      questions: [
        choice('q1', 'Pourquoi Tobias écrit-il à Jana ?', [
          ['Pour l’inviter à venir sur l’île de Rügen.'], ['Pour lui demander des conseils de voyage.'],
          ['Pour raconter ses vacances et la revoir.', true]],
        'Tobias raconte son voyage (arrivée, météo, sorties) puis propose : « Wollen wir uns am Wochenende treffen? ». Il rentre à '
          + 'Dresde vendredi : il n’invite pas Jana sur l’île.'),
        richtigFalsch('q2', 'Tobias ist mit dem Auto nach Rügen gefahren.', 'falsch', '« Ich bin am Samstag mit dem Zug angekommen » : il '
          + 'est venu en train (der Zug), pas en voiture.'),
        choice('q3', 'Pourquoi sont-ils allés au musée dimanche ?', [
          ['Parce qu’il faisait mauvais.', true], ['Parce que la plage était fermée.'], ['Parce que Jana aime les musées.']],
        '« Am Sonntag war das Wetter leider schlecht, deshalb sind wir ins Museum gegangen » : deshalb (c’est pourquoi) introduit la '
          + 'conséquence du mauvais temps.'),
        richtigFalsch('q4', 'Das Wasser war kalt, aber Tobias ist geschwommen.', 'richtig', '« Das Wasser war noch kalt, nur 17 Grad! '
          + 'Trotzdem bin ich geschwommen. » : trotzdem veut dire « quand même ». schwimmen forme son Perfekt avec sein.'),
        choice('q5', 'Que fait Tobias demain ?', [
          ['Il rentre en train à Dresde.'], ['Il fait une sortie en bateau.', true], ['Il retourne à Binz à vélo.'], ['Il visite le musée de l’île.']],
        '« Morgen machen wir eine Schifffahrt » : die Schifffahrt, une sortie en bateau. Il rentre à Dresde vendredi ; Binz et le musée, '
          + 'c’était hier et dimanche (au Perfekt).'),
        choice('q6', 'Que propose Tobias pour le week-end ?', [
          ['Repartir une semaine à la mer.'], ['Aller nager avec Jana à Dresde.'], ['Rester sur l’île jusqu’à dimanche.'],
          ['Voir Jana et lui montrer ses photos.', true]],
        '« Wollen wir uns am Wochenende treffen? Dann zeige ich dir meine Fotos. » : il propose de se voir le week-end, après son retour '
          + 'à Dresde vendredi.'),
      ],
    },

    // 02 · Forum : mal au dos au bureau
    {
      id: 'a2-x-lect-02', title: 'Un forum : mal au dos au bureau', tags: ['thema:gesundheit', 'gram:modaux-muessen-sollen-duerfen'],
      difficulty: 2, estimatedMinutes: 9,
      lesson: { description: lignes('Mara demande des conseils sur un forum de santé. Lisez les messages, puis répondez aux questions.', '',
        'FORUM: RÜCKENSCHMERZEN IM BÜRO',
        ...FORUM.map(([author, text]) => `${author}: ${text}`)) },
      questions: [
        choice('q1', 'Quel est le problème de Mara ?', [
          ['Elle ne trouve pas de travail.'], ['Elle a souvent mal au dos.', true], ['Elle n’a pas le temps de dormir.']],
        '« Jetzt habe ich oft Rückenschmerzen » : der Rücken, le dos ; die Schmerzen, la douleur. Elle a du travail (« seit drei Monaten '
          + 'im Büro ») ; elle manque de temps pour bouger, pas pour dormir.'),
        match('q2', 'Qui dit quoi ? Associez.', [
          ['Mara', 'Ich habe wenig Zeit für Bewegung.'], ['Jonas', 'Mittags gehe ich spazieren.'],
          ['Frau Weber', 'Machen Sie jede Stunde eine kurze Pause.']],
        'Mara écrit « Ich habe so wenig Zeit » ; Jonas : « in der Mittagspause gehe ich eine Runde spazieren » ; Frau Weber : « Stehen '
          + 'Sie jede Stunde kurz auf! ».'),
        richtigFalsch('q3', 'Jonas hatte das gleiche Problem wie Mara.', 'richtig', 'Jonas commence par « Das Problem kenne ich! » : il a '
          + 'eu lui aussi mal au dos, et depuis qu’il bouge plus, « geht es mir viel besser ».'),
        choice('q4', 'Selon Frau Weber, où doit se trouver l’écran ?', [
          ['Juste devant les yeux.', true], ['Plus bas que les yeux.'], ['Loin du bureau.']],
        '« Der Bildschirm soll direkt vor Ihren Augen stehen, nicht zu tief » : devant les yeux et pas trop bas. sollen exprime ici '
          + 'un conseil.'),
        richtigFalsch('q5', 'Frau Weber ist Ärztin.', 'falsch', 'Elle écrit « Als Physiotherapeutin sage ich » : elle est kinésithérapeute. '
          + 'Le médecin (« Mein Arzt ») est celui de Mara, qui ne participe pas au forum.'),
        choice('q6', 'Que va faire Mara à partir de lundi ?', [
          ['Prendre des comprimés chaque jour.'], ['Consulter une kinésithérapeute.'], ['Venir à vélo et se lever chaque heure.', true]],
        '« Ab Montag nehme ich auch das Fahrrad » et son téléphone lui rappelle chaque heure « aufstehen! » (se lever). Elle suit les '
          + 'conseils de Jonas et de Frau Weber.'),
      ],
      placements: [support('a2-x-lect-02-forum', { caption: 'Forum: Rückenschmerzen im Büro' })],
    },

    // 03 · Règlement d'immeuble
    {
      id: 'a2-x-lect-03', title: 'Le règlement de l’immeuble', tags: ['thema:wohnen', 'gram:modaux-muessen-sollen-duerfen'], difficulty: 2,
      estimatedMinutes: 9,
      lesson: { description: lignes('Vous venez d’emménager. Ce règlement est affiché dans l’entrée. Lisez-le, puis répondez aux questions.', '',
        'HAUSORDNUNG – LINDENSTRASSE 14',
        'Liebe Mieterinnen und Mieter, für ein gutes Zusammenleben im Haus gelten diese Regeln:',
        ...HAUSORDNUNG.map(([key, text]) => `• ${key}: ${text}`),
        'Vielen Dank! Ihre Hausverwaltung') },
      questions: [
        choice('q1', 'À qui s’adresse ce document ?', [
          ['Aux voisins de la rue.'], ['Aux nouveaux propriétaires.'], ['Aux locataires de l’immeuble.', true]],
        '« Liebe Mieterinnen und Mieter » : der Mieter, le locataire. La gérance (die Hausverwaltung) écrit à tous les habitants de '
          + 'l’immeuble, Lindenstraße 14.'),
        richtigFalsch('q2', 'Am Sonntag darf man laut Musik hören.', 'falsch', '« Von 22 bis 7 Uhr und am Sonntag müssen alle leise sein » : '
          + 'le dimanche, il faut être silencieux toute la journée.'),
        choice('q3', 'Où faut-il mettre son vélo ?', [['Dans l’escalier.'], ['Dans la cave.', true], ['Dans le jardin.']],
          '« Fahrräder dürfen nicht im Treppenhaus stehen. Stellen Sie sie bitte in den Keller. » : der Keller, la cave ; das Treppenhaus, '
            + 'la cage d’escalier, est interdite.'),
        richtigFalsch('q4', 'Im Garten darf man grillen.', 'richtig', '« Im Garten ist Grillen bis 22 Uhr erlaubt » : c’est permis au '
          + 'jardin jusqu’à 22 h. Sur le balcon, en revanche, c’est interdit.'),
        choice('q5', 'Vous voulez prendre un petit chien. Que devez-vous faire ?', [
          ['Rien : les chiens sont interdits.'], ['Demander l’accord des voisins.'], ['Payer un loyer plus élevé.'],
          ['Parler d’abord à la gérance.', true]],
        '« Katzen und kleine Hunde sind erlaubt. Bitte sprechen Sie vorher mit der Hausverwaltung. » : les petits chiens sont permis, '
          + 'mais il faut d’abord (vorher) en parler à la gérance.'),
        match('q6', 'Où va quoi ? Associez.', [
          ['das Papier', 'in die blaue Tonne'], ['das Glas', 'zum Container an der Ecke'], ['das Fahrrad', 'in den Keller'],
          ['die Wäsche', 'in die Waschmaschine im Keller']],
        'Le papier va dans la poubelle bleue, le verre au conteneur du coin de la rue, les vélos à la cave. Le linge (die Wäsche) se '
          + 'lave dans les machines de la buanderie, à la cave.'),
      ],
      placements: [support('a2-x-lect-03-hausordnung', { caption: 'Hausordnung im Eingang' })],
    },

    // 04 · Lettre du service des habitants
    {
      id: 'a2-x-lect-04', title: 'Une lettre du service des habitants', tags: ['thema:demarches', 'gram:registre-du-sie'], difficulty: 3,
      estimatedMinutes: 10,
      lesson: { description: lignes('Mme Haddad vient d’emménager. Elle reçoit une lettre du service des habitants de sa ville. Lisez-la, puis '
        + 'répondez aux questions.', '',
        'BÜRGERAMT NEUSTADT',
        'Sehr geehrte Frau Haddad,',
        'vielen Dank für Ihre Anfrage. Ihr Termin für die Anmeldung Ihrer neuen Wohnung ist am Dienstag, 14. März, um 9.30 Uhr in '
          + 'Zimmer 3.08 im dritten Stock. Bitte kommen Sie pünktlich: Wenn Sie zu spät kommen, müssen Sie einen neuen Termin machen.',
        'Bitte bringen Sie diese Unterlagen mit:',
        '• Ihren Reisepass oder Ihren Personalausweis',
        '• die Bestätigung von Ihrem Vermieter (er muss sie unterschreiben)',
        '• wenn Sie Ihren Mann auch anmelden möchten: seinen Pass und Ihre Heiratsurkunde',
        'Die Anmeldung ist kostenlos. Haben Sie am 14. März keine Zeit? Dann sagen Sie den Termin bitte bis Montag, 12 Uhr, ab.',
        'Mit freundlichen Grüßen',
        'Ihr Bürgeramt') },
      questions: [
        choice('q1', 'Pourquoi le Bürgeramt écrit-il à Mme Haddad ?', [
          ['Pour lui réclamer de l’argent.'], ['Pour confirmer son rendez-vous.', true], ['Pour lui proposer un logement.']],
        'La lettre donne « Ihr Termin für die Anmeldung » : la date et le lieu de son rendez-vous pour déclarer son nouveau domicile. '
          + 'La déclaration est gratuite (« kostenlos ») : on ne lui réclame pas d’argent.'),
        choice('q2', 'Quand et où a lieu le rendez-vous ?', [
          ['Lundi à 12 h, bureau 3.08'], ['Mardi à 9 h 30, au rez-de-chaussée'], ['Mardi à 12 h, au troisième étage'],
          ['Mardi à 9 h 30, bureau 3.08', true]],
        '« am Dienstag, 14. März, um 9.30 Uhr in Zimmer 3.08 im dritten Stock ». Lundi 12 h est seulement la limite pour annuler.'),
        richtigFalsch('q3', 'Frau Haddad kann auch eine halbe Stunde später kommen.', 'falsch', '« Bitte kommen Sie pünktlich: Wenn Sie '
          + 'zu spät kommen, müssen Sie einen neuen Termin machen. » : en retard, elle perd son rendez-vous.'),
        fill('q4', 'Complétez avec les mots de la lettre.', 'Frau Haddad bringt ihren Reisepass oder ihren [[1]] mit. Ihr [[2]] muss '
          + 'eine Bestätigung unterschreiben.', [['Personalausweis', 'Ausweis'], ['Vermieter']],
        'Les papiers demandés : « Ihren Reisepass oder Ihren Personalausweis » (la carte d’identité) et « die Bestätigung von Ihrem '
          + 'Vermieter » : le propriétaire (der Vermieter) signe une attestation de logement.'),
        richtigFalsch('q5', 'Frau Haddad muss für die Anmeldung nichts bezahlen.', 'richtig', '« Die Anmeldung ist kostenlos » : kostenlos '
          + 'veut dire gratuit.'),
        choice('q6', 'Mme Haddad ne peut pas venir le 14 mars. Que doit-elle faire ?', [
          ['Annuler le rendez-vous avant lundi midi.', true], ['Venir le lundi à 12 h.'], ['Envoyer ses papiers par la poste.']],
        '« Haben Sie am 14. März keine Zeit? Dann sagen Sie den Termin bitte bis Montag, 12 Uhr, ab. » : absagen (séparable), annuler. '
          + 'La lettre ne propose pas d’envoi par la poste.'),
      ],
      placements: [support('a2-x-lect-04-buergeramt', { caption: 'Brief vom Bürgeramt' })],
    },

    // 05 · Messages : le chauffage en panne
    {
      id: 'a2-x-lect-05', title: 'Des messages : le chauffage en panne', tags: ['thema:reparations', 'gram:weil-dass-verbe-final'],
      difficulty: 1, estimatedMinutes: 8,
      lesson: { description: lignes('Mme Lehmann écrit au concierge de son immeuble, M. Yılmaz. Lisez leurs messages, puis répondez aux questions.', '',
        'NACHRICHTEN',
        ...HEIZUNG.map(([from, , text]) => `${from}: ${text}`)) },
      questions: [
        choice('q1', 'Pourquoi Mme Lehmann écrit-elle ?', [
          ['Son chauffage ne marche plus.', true], ['Elle a perdu sa clé.'], ['Sa voisine fait trop de bruit.']],
        '« … weil die Heizung seit gestern Abend nicht mehr funktioniert » : le chauffage (die Heizung) est en panne. Avec weil, le '
          + 'verbe conjugué va à la fin.'),
        richtigFalsch('q2', 'In der Wohnung von Frau Lehmann ist es kalt.', 'richtig', '« In meiner Wohnung ist es sehr kalt » : sans '
          + 'chauffage depuis hier soir, il fait très froid chez elle.'),
        choice('q3', 'Quand le concierge peut-il venir ?', [['Ce matin.'], ['À 17 heures.'], ['À 14 heures.', true]],
          '« Heute Vormittag muss ich in die Goethestraße, aber um 14 Uhr kann ich kommen. » Le matin, il travaille ailleurs ; 17 h est '
            + 'l’heure où Mme Lehmann finit son travail.'),
        richtigFalsch('q4', 'Frau Lehmann ist um 14 Uhr zu Hause.', 'falsch', 'À la question « Sind Sie dann zu Hause? », elle répond '
          + '« Leider nicht, ich arbeite bis 17 Uhr » : à 14 h, elle n’est pas chez elle.'),
        choice('q5', 'Comment le concierge va-t-il entrer dans l’appartement ?', [
          ['Mme Lehmann laisse la porte ouverte.'], ['Il prend la clé chez la voisine.', true], ['Il a sa propre clé.']],
        '« Meine Nachbarin, Frau Ito, hat einen Schlüssel » ; le concierge répond « dann hole ich den Schlüssel bei Frau Ito ».'),
        choice('q6', 'Pourquoi la réparation peut-elle prendre du temps ?', [
          ['Le concierge part en vacances.'], ['Mme Ito n’est pas chez elle.'], ['Le chauffage est trop vieux.'],
          ['Il faut peut-être commander une pièce.', true]],
        '« Ich glaube, dass ein Teil kaputt ist. Vielleicht muss ich ein neues bestellen. » : une pièce (das Teil) est cassée et il '
          + 'faut peut-être en commander (bestellen) une neuve. Après dass, le verbe va aussi à la fin.'),
      ],
      placements: [support('a2-x-lect-05-heizung', { caption: 'Nachrichten an den Hausmeister' })],
    },

    // 06 · Offre d'emploi
    {
      id: 'a2-x-lect-06', title: 'Une offre d’emploi dans un café', tags: ['thema:arbeit'], difficulty: 2, estimatedMinutes: 8,
      lesson: { description: lignes('Vous cherchez un travail à temps partiel. Lisez cette annonce, puis répondez aux questions.', '',
        'CAFÉ KRANICH SUCHT VERSTÄRKUNG!',
        'Wir suchen ab 1. September eine freundliche Servicekraft (m/w/d) für 20 Stunden pro Woche.',
        'Ihre Aufgaben:',
        '• Sie bedienen unsere Gäste und kassieren.',
        '• Sie machen Kaffee und kleine Speisen.',
        '• Am Abend räumen Sie zusammen mit dem Team auf.',
        'Das wünschen wir uns:',
        '• Sie haben schon in einem Café oder Restaurant gearbeitet.',
        '• Sie sprechen gut Deutsch und ein bisschen Englisch, denn wir haben viele Touristen.',
        '• Sie können auch am Wochenende arbeiten.',
        'Wir bieten: 14 Euro pro Stunde, ein nettes Team und kostenloses Essen in der Pause.',
        'Interessiert? Schicken Sie bis zum 31. Juli Ihren Lebenslauf an Frau Albers, oder kommen Sie einfach vorbei: Marktplatz 7.') },
      questions: [
        choice('q1', 'Que cherche le Café Kranich ?', [
          ['Un cuisinier à plein temps pour le soir.'], ['Un ou une stagiaire pour l’été.'], ['Un serveur ou une serveuse à temps partiel.', true]],
        '« eine Servicekraft (m/w/d) für 20 Stunden pro Woche » : une personne pour le service, homme, femme ou autre (m/w/d), à '
          + 'mi-temps. Elle sert les clients et encaisse.'),
        richtigFalsch('q2', 'Die Stelle ist für 40 Stunden pro Woche.', 'falsch', 'L’annonce parle de « 20 Stunden pro Woche », vingt heures '
          + 'par semaine.'),
        choice('q3', 'Pourquoi faut-il parler un peu anglais ?', [
          ['Parce que l’équipe est internationale.'], ['Parce qu’il y a beaucoup de touristes.', true], ['Parce que la cheffe ne parle pas allemand.']],
        '« … ein bisschen Englisch, denn wir haben viele Touristen » : denn (car) donne la raison. Rien n’est dit sur l’équipe ni sur '
          + 'Frau Albers.'),
        richtigFalsch('q4', 'Man muss auch samstags oder sonntags arbeiten können.', 'richtig', '« Sie können auch am Wochenende arbeiten » '
          + 'fait partie de ce que le café souhaite : le week-end, c’est le samedi et le dimanche.'),
        choice('q5', 'Qu’offre le café à ses employés ?', [
          ['20 euros de l’heure.'], ['Un abonnement de bus gratuit.'], ['Cinq semaines de vacances.'], ['Un repas gratuit pendant la pause.', true]],
        '« Wir bieten: 14 Euro pro Stunde, ein nettes Team und kostenloses Essen in der Pause » : le repas de la pause est gratuit. '
          + 'Le salaire est de 14 euros, pas de 20 (20, c’est le nombre d’heures).'),
        choice('q6', 'Comment peut-on poser sa candidature ?', [
          ['En envoyant son CV ou en passant au café.', true], ['En téléphonant à Mme Albers le soir.'], ['En remplissant un formulaire en ligne.']],
        '« Schicken Sie … Ihren Lebenslauf an Frau Albers, oder kommen Sie einfach vorbei » : der Lebenslauf, le CV ; vorbeikommen, '
          + 'passer. Le téléphone n’est pas mentionné.'),
      ],
      placements: [support('a2-x-lect-06-stelle', { caption: 'Stellenanzeige' })],
    },

    // 07 · Billet de blog : à vélo au travail (connecteurs)
    {
      id: 'a2-x-lect-07', title: 'Un blog : au travail à vélo', tags: ['thema:connecteurs', 'gram:connecteurs-weil-denn-deshalb-trotzdem'],
      difficulty: 2, estimatedMinutes: 9,
      lesson: { description: lignes('Markus raconte sur son blog pourquoi il va au travail à vélo. Lisez son texte, puis répondez aux questions.', '',
        'WARUM ICH MIT DEM RAD ZUR ARBEIT FAHRE',
        '',
        '(A) Seit einem Jahr fahre ich jeden Tag mit dem Fahrrad zur Arbeit. Mein Büro ist elf Kilometer von meiner Wohnung entfernt, '
          + 'deshalb brauche ich ungefähr 40 Minuten.',
        '',
        '(B) Früher bin ich mit dem Auto gefahren. Aber ich habe oft im Stau gestanden, und das Parken in der Stadt war sehr teuer. '
          + 'Jetzt spare ich jeden Monat fast 150 Euro.',
        '',
        '(C) Natürlich regnet es manchmal. Trotzdem fahre ich fast immer, denn ich habe eine gute Regenjacke. Nur bei Schnee und Eis '
          + 'nehme ich die S-Bahn.',
        '',
        '(D) Und das Beste: Ich fühle mich viel fitter. Am Morgen bin ich wacher, und am Abend schlafe ich besser. Meine Kollegin Petra '
          + 'möchte jetzt auch mit dem Rad kommen.') },
      questions: [
        match('q1', 'Associez chaque paragraphe à son titre.', [
          ['Absatz A', 'Der Weg zur Arbeit'], ['Absatz B', 'Weniger Kosten'], ['Absatz C', 'Auch bei schlechtem Wetter'],
          ['Absatz D', 'Mehr Energie']],
        'A décrit le trajet (11 km, 40 minutes) ; B l’économie (fast 150 Euro) ; C la pluie (« Trotzdem fahre ich fast immer ») ; '
          + 'D la forme (fitter, wacher).'),
        richtigFalsch('q2', 'Markus braucht ungefähr 40 Minuten bis zum Büro.', 'richtig', '« … deshalb brauche ich ungefähr 40 Minuten » : '
          + 'ungefähr, environ.'),
        choice('q3', 'Pourquoi Markus a-t-il arrêté de prendre la voiture ?', [
          ['Sa voiture était souvent en panne.'], ['Son bureau est près de chez lui.'], ['Les bouchons et le prix du parking.', true]],
        '« Ich habe oft im Stau gestanden, und das Parken … war sehr teuer » : der Stau, l’embouteillage. Le bureau est à 11 km : '
          + 'ce n’est pas tout près.'),
        richtigFalsch('q4', 'Bei Regen fährt Markus mit der S-Bahn.', 'falsch', 'Quand il pleut, il prend quand même son vélo (« Trotzdem '
          + 'fahre ich fast immer »). Il prend la S-Bahn seulement quand il neige ou qu’il y a du verglas (Schnee und Eis).'),
        choice('q5', 'Combien Markus économise-t-il ?', [
          ['Environ 40 euros par semaine.'], ['Presque 150 euros par mois.', true], ['Plus de 150 euros par mois.']],
        '« Jetzt spare ich jeden Monat fast 150 Euro » : fast veut dire « presque », donc un peu moins de 150 euros. 40, ce sont les '
          + 'minutes du trajet.'),
        choice('q6', 'Quel effet le vélo a-t-il sur Markus ?', [
          ['Il est plus en forme et dort mieux.', true], ['Il dort moins bien la nuit.'], ['Il arrive plus tôt au bureau.']],
        '« Ich fühle mich viel fitter … am Abend schlafe ich besser » : il se sent en forme et dort mieux. Le texte ne dit pas qu’il '
          + 'arrive plus tôt.'),
      ],
    },

    // 08 · Courriel : reprendre contact
    {
      id: 'a2-x-lect-08', title: 'Un courriel à une amie d’école', tags: ['thema:beziehungen', 'gram:verbes-pronominaux'], difficulty: 1,
      estimatedMinutes: 8,
      lesson: { description: lignes('Anja écrit à Carla, une amie qu’elle n’a pas vue depuis longtemps. Lisez son courriel, puis répondez aux '
        + 'questions.', '',
        'Liebe Carla,',
        'wie geht es dir? Ich habe gestern unser altes Klassenfoto gefunden und sofort an dich gedacht! Wir haben uns seit fast zehn '
          + 'Jahren nicht gesehen. Weißt du noch? Wir haben zusammen im Schulchor gesungen.',
        'Ich wohne jetzt in Bern und arbeite als Krankenpflegerin in einem Kinderspital. Seit zwei Jahren bin ich verheiratet. Mein Mann '
          + 'heißt Luca, er kommt aus dem Tessin. Wir haben noch keine Kinder, aber eine Katze, Minou.',
        'Nächsten Monat besuche ich meine Eltern in Konstanz. Wohnst du noch dort? Hast du Lust auf einen Kaffee? Ich freue mich auf '
          + 'deine Antwort!',
        'Viele liebe Grüße',
        'deine Anja') },
      questions: [
        choice('q1', 'Pourquoi Anja écrit-elle à Carla ?', [
          ['Pour l’inviter à son mariage à Berne.'], ['Pour lui envoyer une photo de son chat.'], ['Pour reprendre contact avec elle.', true]],
        'Une vieille photo de classe lui a fait penser à Carla, qu’elle n’a pas vue depuis presque dix ans. Elle est déjà mariée '
          + 'depuis deux ans : ce n’est pas une invitation à un mariage.'),
        richtigFalsch('q2', 'Anja hat ein altes Foto gefunden.', 'richtig', '« Ich habe gestern unser altes Klassenfoto gefunden » : '
          + 'c’est cette photo de classe qui lui a fait penser à Carla.'),
        choice('q3', 'Qu’ont fait Anja et Carla ensemble autrefois ?', [
          ['Elles ont travaillé à l’hôpital.'], ['Elles ont chanté dans la chorale.', true], ['Elles ont habité à Berne.']],
        '« Wir haben zusammen im Schulchor gesungen » : elles chantaient dans la chorale de l’école (der Schulchor). Anja travaille '
          + 'aujourd’hui à l’hôpital, seule.'),
        choice('q4', 'Que fait Anja aujourd’hui ?', [
          ['Elle est infirmière dans un hôpital pour enfants.', true], ['Elle est professeure de musique à Berne.'],
          ['Elle travaille avec son mari au Tessin.']],
        '« Ich … arbeite als Krankenpflegerin in einem Kinderspital » : la Krankenpflegerin est une infirmière ; Kinderspital est le mot '
          + 'suisse pour un hôpital pour enfants.'),
        richtigFalsch('q5', 'Anja hat zwei Kinder.', 'falsch', '« Wir haben noch keine Kinder, aber eine Katze » : Anja et son mari '
          + 'Luca n’ont pas encore d’enfants.'),
        choice('q6', 'Que propose Anja ?', [
          ['Que Carla vienne la voir à Berne.'], ['D’aller voir les parents de Carla.'], ['De chanter de nouveau ensemble.'],
          ['De prendre un café à Constance.', true]],
        'Anja va chez ses parents à Constance le mois prochain ; elle demande si Carla y habite encore et propose : « Hast du Lust auf '
          + 'einen Kaffee? ». Ce sont les parents d’Anja, pas ceux de Carla.'),
      ],
    },

    // 09 · Programme d'un centre de quartier (verbes à préposition)
    {
      id: 'a2-x-lect-09', title: 'Le programme d’un centre de quartier', tags: ['thema:verbes-prepositions', 'gram:verbes-prepositions-cas'],
      difficulty: 3, estimatedMinutes: 9,
      lesson: { description: lignes('Un centre de quartier présente ses activités du mois. Lisez le programme, puis répondez aux questions.', '',
        'NACHBARSCHAFTSTREFF AM KANAL – PROGRAMM IM NOVEMBER',
        'Sie interessieren sich für Sprachen, Musik oder Computer? Dann kommen Sie zu uns! Alle Angebote sind kostenlos.',
        '• Montag, 18 Uhr: Sprachcafé. Sie sprechen mit Nachbarn aus vielen Ländern über Alltag, Arbeit und Familie.',
        '• Dienstag, 10 Uhr: Computerhilfe für Senioren. Junge Freiwillige helfen Ihnen bei Problemen mit dem Handy oder mit E-Mails. '
          + 'Bitte melden Sie sich vorher an.',
        '• Mittwoch, 16 Uhr: Hausaufgabenhilfe für Kinder von 8 bis 12 Jahren.',
        '• Donnerstag, 19 Uhr: Chor „Kanalstimmen“. Sie müssen keine Noten lesen können. Sie brauchen nur Lust auf Musik!',
        '• Samstag, 14 Uhr: Reparatur-Café. Bringen Sie Ihre kaputten Lampen, Toaster oder Fahrräder mit!',
        'Wir freuen uns auf Sie!') },
      questions: [
        choice('q1', 'Qu’est-ce que ce document ?', [
          ['Le programme gratuit d’un centre de quartier.', true], ['L’emploi du temps d’une école de musique.'],
          ['La liste des cours payants d’une université.']],
        'Le titre « Nachbarschaftstreff … Programm im November » annonce le programme d’un lieu de rencontre du quartier, et « Alle '
          + 'Angebote sind kostenlos » : tout est gratuit.'),
        match('q2', 'Associez chaque personne à l’activité qui lui convient.', [
          ['M. Brandl, 74 ans, ne comprend pas son nouveau téléphone', 'Dienstag, 10 Uhr'],
          ['Leyla veut parler allemand avec des voisins', 'Montag, 18 Uhr'],
          ['La lampe de Tim ne marche plus', 'Samstag, 14 Uhr'],
          ['Paula, 9 ans, a des devoirs difficiles', 'Mittwoch, 16 Uhr']],
        'Mardi : aide informatique pour les seniors (Handy) ; lundi : café des langues ; samedi : café réparation (kaputte Lampen) ; '
          + 'mercredi : aide aux devoirs pour les enfants de 8 à 12 ans.'),
        richtigFalsch('q3', 'Für den Chor muss man Noten lesen können.', 'falsch', '« Sie müssen keine Noten lesen können » : nicht müssen / '
          + 'kein … müssen veut dire « ne pas être obligé de ». Il suffit d’aimer la musique.'),
        richtigFalsch('q4', 'Für die Computerhilfe muss man sich vorher anmelden.', 'richtig', 'Pour l’aide informatique, le programme précise '
          + '« Bitte melden Sie sich vorher an » : sich anmelden, s’inscrire.'),
        choice('q5', 'Combien coûtent les activités ?', [['Cinq euros chacune.'], ['Seul le chœur est payant.'], ['Rien : tout est gratuit.', true]],
          '« Alle Angebote sind kostenlos » : toutes les activités sont gratuites, le chœur aussi.'),
        choice('q6', 'Qui aide les personnes âgées avec leur téléphone ?', [
          ['Des enfants du quartier.'], ['De jeunes bénévoles.', true], ['Les membres du chœur.']],
        '« Junge Freiwillige helfen Ihnen bei Problemen mit dem Handy » : der / die Freiwillige, le ou la bénévole. helfen se construit '
          + 'avec le datif et bei.'),
      ],
      placements: [support('a2-x-lect-09-programm', { caption: 'Programm des Nachbarschaftstreffs' })],
    },

    // 10 · Article du journal de l'école
    {
      id: 'a2-x-lect-10', title: 'Le journal de l’école : une journée verte', tags: ['thema:kultur', 'gram:perfekt-haben-sein'], difficulty: 2,
      estimatedMinutes: 8,
      lesson: { description: paragraphes(lignes('Lisez cet article du journal d’une école, puis répondez aux questions.', '',
        'EIN TAG FÜR DIE UMWELT'), ...UMWELTTAG) },
      questions: [
        choice('q1', 'De quoi parle l’article ?', [
          ['D’une fête de fin d’année avec les parents.'], ['D’une journée de l’environnement à l’école.', true],
          ['D’un nouveau parc construit près de l’école.']],
        'Le titre « Ein Tag für die Umwelt » et la première phrase parlent du premier « Umwelttag » de l’école : une journée pour '
          + 'l’environnement, sans cours normaux.'),
        richtigFalsch('q2', 'Der Umwelttag war der erste an dieser Schule.', 'richtig', '« Die ganze Schule hat ihren ersten Umwelttag '
          + 'gefeiert » : c’était la première fois. La directrice veut d’ailleurs recommencer l’an prochain.'),
        choice('q3', 'Qu’ont fait les classes 7 et 8 ?', [
          ['Ils ont ramassé des déchets au parc.'], ['Ils ont organisé un marché.'], ['Ils ont planté des arbres à l’école.', true]],
        '« Die Klassen 7 und 8 haben im Schulgarten Bäume gepflanzt » : ils ont planté des arbres dans le jardin de l’école. Les '
          + 'classes 5 et 6 ont ramassé les déchets.'),
        choice('q4', 'Que va devenir l’argent du marché aux puces ?', [
          ['Il est donné à un refuge pour animaux.', true], ['Il sert à acheter d’autres arbres.'], ['Il paie la prochaine journée.']],
        '« Das Geld bekommt ein Tierheim in der Stadt » : das Tierheim, le refuge pour animaux, reçoit les 620 euros.'),
        richtigFalsch('q5', 'Die Schüler haben 34 Bäume gepflanzt.', 'falsch', '34, c’est le nombre de sacs de déchets ramassés au parc '
          + '(« 34 Säcke »). Le texte ne dit pas combien d’arbres ont été plantés.'),
        choice('q6', 'Que demandent beaucoup d’élèves ?', [
          ['Plus de journées sans cours.'], ['Un deuxième marché aux puces.'], ['Plus d’arbres dans la cour.'],
          ['Moins de plastique à la cantine.', true]],
        '« Sie möchten, dass die Kantine weniger Plastik benutzt » : ils veulent moins de plastique à la cantine. C’est la directrice '
          + 'qui veut refaire la journée l’an prochain.'),
      ],
      placements: [support('a2-x-lect-10-schulzeitung', { caption: 'Aus der Schulzeitung' })],
    },

    // 11 · Offre de visites guidées à Berlin
    {
      id: 'a2-x-lect-11', title: 'Des visites guidées à Berlin', tags: ['thema:berlin', 'gram:comparatif-superlatif'], difficulty: 3,
      estimatedMinutes: 10,
      lesson: { description: lignes('Vous passez quelques jours à Berlin. Lisez cette offre de visites guidées, puis répondez aux questions.', '',
        'STADTFÜHRUNGEN IN BERLIN',
        'Lernen Sie Berlin mit unseren Stadtführerinnen und Stadtführern kennen! Alle Touren beginnen am Brandenburger Tor.',
        ...TOUREN.map(([name, when, how, price]) => `• ${name}: ${when}, ${how}, ${price}`),
        'Studenten bekommen 20 Prozent Rabatt. Die Fahrradtour ist die längste, aber auch die beliebteste Tour. Bei Regen gibt es keine '
          + 'Fahrradtour; Sie bekommen dann Ihr Geld zurück. Bitte reservieren Sie mindestens einen Tag vorher.') },
      questions: [
        choice('q1', 'Vous êtes à Berlin un lundi matin et vous aimez marcher. Quelle visite choisissez-vous ?', [
          ['Tour 1', true], ['Tour 2'], ['Tour 4']],
        'Le Tour 1 a lieu « täglich, 10 Uhr » (tous les jours) et se fait « zu Fuß », à pied. Le Tour 2 commence le mardi et le Tour 4 '
          + 'n’a lieu que le week-end.'),
        choice('q2', 'Quelle visite dure le plus longtemps ?', [['La visite du soir en bateau'], ['La visite du mur'], ['La visite à vélo', true]],
          '« Die Fahrradtour ist die längste » : la plus longue, avec 4 heures. Le superlatif se forme avec am … -sten ou die … -ste.'),
        choice('q3', 'Combien paie une famille de deux adultes et un enfant pour « Kreuzberg für Kinder » ?', [
          ['15 euros'], ['25 euros', true], ['30 euros'], ['20 euros']],
        'Pour le Tour 4 : « Kinder 5 Euro, Erwachsene 10 Euro ». Deux adultes (2 × 10) et un enfant (5) : 25 euros.'),
        richtigFalsch('q4', 'Die Abendtour gibt es auch am Sonntag.', 'falsch', 'Le Tour 3 « Berlin am Abend » a lieu « Freitag und Samstag, '
          + '20 Uhr » : pas le dimanche.'),
        richtigFalsch('q5', 'Wenn es regnet, bekommt man für die Fahrradtour sein Geld zurück.', 'richtig', '« Bei Regen gibt es keine '
          + 'Fahrradtour; Sie bekommen dann Ihr Geld zurück. »'),
        choice('q6', 'Que faut-il faire avant la visite ?', [
          ['Acheter son billet sur place.'], ['Montrer sa carte d’étudiant.'], ['Apporter son propre vélo.'],
          ['Réserver au moins la veille.', true]],
        '« Bitte reservieren Sie mindestens einen Tag vorher » : au moins (mindestens) un jour avant. Le vélo est compris dans le prix '
          + 'du Tour 2 (« mit Fahrrad »).'),
      ],
      placements: [support('a2-x-lect-11-touren', { caption: 'Stadtführungen in Berlin' })],
    },

    // 12 · Échange avec un magasin en ligne
    {
      id: 'a2-x-lect-12', title: 'Échanger une veste commandée', tags: ['thema:einkaufen', 'gram:adjektivendungen'], difficulty: 3,
      estimatedMinutes: 10,
      lesson: { description: lignes('Samir Benali a commandé une veste sur Internet. Lisez son courriel et la réponse du magasin, puis répondez '
        + 'aux questions.', '',
        'BESTELLUNG 4471: JACKE ZU KLEIN',
        'Sehr geehrte Damen und Herren,',
        'letzte Woche habe ich bei Ihnen eine blaue Winterjacke in Größe M bestellt. Leider ist die Jacke zu klein, und die Farbe ist auch '
          + 'dunkler als auf dem Foto. Ich möchte sie gern gegen eine größere Jacke in Größe L umtauschen, am liebsten in Grau. Ist das möglich?',
        'Mit freundlichen Grüßen',
        'Samir Benali',
        '',
        'ANTWORT VOM KUNDENSERVICE',
        'Sehr geehrter Herr Benali,',
        'vielen Dank für Ihre Nachricht. Die graue Jacke in Größe L haben wir leider nicht mehr. Wir können Ihnen die Jacke aber in '
          + 'Schwarz oder in Dunkelgrün schicken. Sie können die Jacke auch zurückschicken, dann bekommen Sie Ihr Geld zurück. Die '
          + 'Rücksendung ist für Sie kostenlos. Bitte antworten Sie uns bis Freitag.',
        'Freundliche Grüße',
        'Ihr Kundenservice') },
      questions: [
        choice('q1', 'Pourquoi Samir Benali écrit-il ?', [
          ['Il n’a pas reçu sa commande.'], ['Il veut échanger une veste.', true], ['Il veut une deuxième veste.']],
        '« Ich möchte sie gern gegen eine größere Jacke … umtauschen » : umtauschen, échanger. Il a bien reçu la veste, puisqu’il '
          + 'dit qu’elle est trop petite.'),
        richtigFalsch('q2', 'Herr Benali hat die Jacke schon bekommen.', 'richtig', 'Il a commandé la veste la semaine dernière et constate '
          + '« Leider ist die Jacke zu klein » : il l’a donc reçue et essayée.'),
        choice('q3', 'Qu’est-ce qui ne lui plaît pas non plus ?', [
          ['Le prix est plus élevé que prévu.'], ['La veste est arrivée en retard.'], ['La couleur est plus foncée que sur la photo.', true]],
        '« … und die Farbe ist auch dunkler als auf dem Foto » : dunkler als, plus foncé que (comparatif + als).'),
        choice('q4', 'Quelle veste voudrait-il recevoir ?', [
          ['Une veste bleue en taille L'], ['Une veste noire en taille M'], ['Une veste grise en taille M'], ['Une veste grise en taille L', true]],
        '« … gegen eine größere Jacke in Größe L …, am liebsten in Grau » : une veste plus grande, en L, de préférence grise.'),
        richtigFalsch('q5', 'Der Shop hat die graue Jacke noch in Größe L.', 'falsch', '« Die graue Jacke in Größe L haben wir leider '
          + 'nicht mehr. » Remarquez la terminaison de l’adjectif après l’article défini : die graue Jacke.'),
        choice('q6', 'Que propose le magasin ?', [
          ['Une autre couleur ou le remboursement.', true], ['Une réduction sur la veste bleue.'], ['D’attendre les nouvelles vestes grises.']],
        'Le magasin propose la veste en noir ou en vert foncé, ou bien de la renvoyer gratuitement pour être remboursé (« dann bekommen '
          + 'Sie Ihr Geld zurück »). Il ne parle ni de réduction ni de nouveau stock.'),
      ],
    },
  ],

  media: [
    image('a2-x-lect-02-forum', 'Forum : mal au dos au bureau', 'Un fil de forum : Mara a mal au dos au bureau et manque de temps ; Jonas va '
      + 'au travail à vélo et se promène à midi ; une kinésithérapeute conseille de se lever chaque heure et de bien placer l’écran ; '
      + 'Mara prendra le vélo dès lundi.', {
      layout: 'forum', title: 'Forum: Rückenschmerzen im Büro', icon: 'heart-pulse',
      posts: FORUM.map(([author, text], index) => ({ author, date: ['Montag', 'Montag', 'Dienstag', 'Dienstag'][index], text })),
    }),
    image('a2-x-lect-03-hausordnung', 'Règlement de l’immeuble', 'Le règlement affiché dans l’entrée : silence de 22 h à 7 h et le dimanche, '
      + 'tri des déchets, vélos à la cave, barbecue au jardin seulement, petits animaux après accord de la gérance, buanderie de 8 h à 20 h.', {
      layout: 'document', title: 'Hausordnung', subtitle: 'Lindenstraße 14', icon: 'house', size: 24,
      lines: HAUSORDNUNG.map(([key, text], index) => ({ icon: ['moon', 'recycle', 'bike', 'flame', 'dog', 'washing-machine'][index],
        text: `${key}: ${text}` })),
    }),
    image('a2-x-lect-04-buergeramt', 'Lettre du Bürgeramt', 'Une lettre du service des habitants : rendez-vous de Mme Haddad le mardi 14 mars '
      + 'à 9 h 30, bureau 3.08 ; papiers à apporter ; déclaration gratuite ; annulation possible jusqu’au lundi midi.', {
      layout: 'document', title: 'Bürgeramt Neustadt', subtitle: 'Ihr Termin zur Anmeldung', icon: 'landmark', size: 24,
      meta: [['An', 'Frau Haddad']],
      rows: [['Termin', 'Dienstag, 14. März, 9.30 Uhr'], ['Ort', 'Zimmer 3.08, dritter Stock'], ['Kosten', 'kostenlos']],
      lines: [
        { icon: 'clipboard-list', text: 'Mitbringen: Reisepass oder Personalausweis, Bestätigung vom Vermieter (mit Unterschrift)' },
        { icon: 'clock', text: 'Bitte pünktlich kommen! Absagen bis Montag, 12 Uhr.' },
      ],
    }),
    image('a2-x-lect-05-heizung', 'Messages au concierge', 'Des messages entre Mme Lehmann et le concierge : le chauffage est en panne depuis '
      + 'hier soir ; le concierge viendra à 14 h et prendra la clé chez la voisine, Mme Ito ; une pièce est peut-être à commander.', {
      layout: 'messages', title: 'Herr Yılmaz (Hausmeister)', icon: 'wrench', size: 23,
      messages: HEIZUNG.map(([from, time, text]) => ({ from, time, text, side: from === 'Frau Lehmann' ? 'right' : 'left' })),
    }),
    image('a2-x-lect-06-stelle', 'Offre d’emploi du Café Kranich', 'Une offre d’emploi : le Café Kranich cherche une personne pour le service, '
      + '20 heures par semaine dès le 1er septembre ; expérience, allemand et un peu d’anglais, travail le week-end ; 14 euros de l’heure '
      + 'et repas gratuit.', {
      layout: 'document', title: 'Café Kranich sucht Verstärkung!', subtitle: 'Servicekraft (m/w/d), 20 Stunden pro Woche', icon: 'utensils',
      size: 23,
      rows: [['Ab', '1. September'], ['Aufgaben', 'bedienen, kassieren, Kaffee machen, aufräumen'],
        ['Wir wünschen', 'Erfahrung, gutes Deutsch, etwas Englisch, Wochenende'], ['Wir bieten', '14 Euro pro Stunde, Essen in der Pause']],
      footer: 'Lebenslauf bis 31. Juli an Frau Albers, oder einfach vorbeikommen: Marktplatz 7',
    }),
    image('a2-x-lect-09-programm', 'Programme du centre de quartier', 'Le programme gratuit de novembre d’un centre de quartier : café des '
      + 'langues lundi, aide informatique pour seniors mardi, aide aux devoirs mercredi, chorale jeudi, café réparation samedi.', {
      layout: 'table', title: 'Nachbarschaftstreff am Kanal', subtitle: 'Programm im November · alles kostenlos', icon: 'calendar',
      columns: ['Tag', 'Uhrzeit', 'Angebot'],
      rows: [['Montag', '18 Uhr', 'Sprachcafé'], ['Dienstag', '10 Uhr', 'Computerhilfe für Senioren (bitte anmelden)'],
        ['Mittwoch', '16 Uhr', 'Hausaufgabenhilfe (8–12 Jahre)'], ['Donnerstag', '19 Uhr', 'Chor „Kanalstimmen“'],
        ['Samstag', '14 Uhr', 'Reparatur-Café']],
    }),
    image('a2-x-lect-10-schulzeitung', 'Article du journal de l’école', 'Un article du journal de l’école : la première journée de '
      + 'l’environnement, les déchets ramassés au parc, les arbres plantés, un marché aux puces au profit d’un refuge pour animaux.', {
      layout: 'article', kicker: 'Schulzeitung', title: 'Ein Tag für die Umwelt', icon: 'leaf', lead: UMWELTTAG[0],
      paragraphs: UMWELTTAG.slice(1),
    }),
    image('a2-x-lect-11-touren', 'Offre de visites guidées', 'Un tableau de quatre visites guidées de Berlin, avec jours, heures, durée et prix ; '
      + 'départ à la porte de Brandebourg, réduction pour les étudiants, réservation la veille au plus tard.', {
      layout: 'table', title: 'Stadtführungen in Berlin', subtitle: 'Treffpunkt: Brandenburger Tor', icon: 'map-pin', size: 22,
      columns: ['Tour', 'Wann?', 'Dauer', 'Preis'],
      rows: TOUREN.map(([name, when, how, price]) => [name, when, how, price]),
      footer: 'Studenten: 20 % Rabatt · Reservierung mindestens einen Tag vorher',
    }),
  ],
};

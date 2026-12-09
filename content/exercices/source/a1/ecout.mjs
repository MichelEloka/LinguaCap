// Banque A1 · compréhension orale et dictées (lot R4, EVO-045) : dix écoutes de 20 à 60 secondes (annonces, messages
// vocaux, dialogues du quotidien) avec six questions chacune, puis deux séries de six dictées. Scripts originaux, voix
// Kerstin et Thorsten et leurs variantes de hauteur ; débit ralenti du profil a1-suite (dictées : a1-debut).
import { choice, fill, match, niveau, order, paragraphes, son, support } from '../../lib.mjs';

const { K, richtigFalsch, dictation } = niveau('a1');

/** Description d'une écoute : consigne, situation, mots utiles (puces), rappel sur la transcription. */
const consigneEcoute = (situation, mots = []) => paragraphes(K.hoeren, `SITUATION\n${situation}`,
  mots.length ? `MOTS UTILES\n${mots.map((mot) => `• ${mot}`).join('\n')}` : null,
  'La transcription s’affiche après votre réponse.');

const ecoutes = [];
/** Une écoute : série (un son placé en tête) et son média. */
function ecoute({ id, title, tags, difficulty, minutes = 6, situation, mots, cle, titreSon, legende, script, questions }) {
  const key = `${id}-${cle}`;
  ecoutes.push({
    series: { id, title, tags, difficulty, estimatedMinutes: minutes, lesson: { description: consigneEcoute(situation, mots) },
      questions, placements: [support(key, { caption: legende })] },
    media: son(key, titreSon, script),
  });
}

// --- 01 · Premier cours ------------------------------------------------------------------------------------------------
ecoute({
  id: 'a1-x-ecout-01', title: 'Premier jour au cours d’allemand', tags: ['thema:hallo', 'thema:kurs', 'gram:heissen-kommen-sein'],
  difficulty: 1, cle: 'kurs', titreSon: 'Premier jour au cours · faire connaissance', legende: 'Au cours d’allemand',
  situation: 'C’est le premier jour du cours d’allemand. La professeure se présente, puis deux participants font connaissance.',
  mots: ['herzlich willkommen : bienvenue', 'der Raum : la salle', 'ein bisschen : un peu'],
  script: [
    ['frau3', 'Guten Morgen und herzlich willkommen im Deutschkurs! Ich heiße Ulrike Albers. Der Kurs ist am Montag und am Mittwoch, von neun bis zwölf Uhr, hier in Raum vierzehn.', 'Frau Albers'],
    ['mann3', 'Hallo, ich bin Samir. Und wie heißt du?', 'Samir'],
    ['frau2', 'Ich heiße Elena. Freut mich!', 'Elena'],
    ['mann3', 'Freut mich auch! Woher kommst du, Elena?', 'Samir'],
    ['frau2', 'Ich komme aus Portugal, aus Porto. Und du?', 'Elena'],
    ['mann3', 'Ich komme aus Tunesien. Ich wohne jetzt hier in Mainz. Ich bin Student.', 'Samir'],
    ['frau2', 'Ich wohne auch in Mainz. Ich arbeite in einem Hotel. Welche Sprachen sprichst du?', 'Elena'],
    ['mann3', 'Arabisch, Französisch und ein bisschen Deutsch. Und du?', 'Samir'],
    ['frau2', 'Portugiesisch, Englisch und jetzt auch ein bisschen Deutsch!', 'Elena'],
  ],
  questions: [
    choice('q1', 'Quels jours le cours a-t-il lieu ?', [['Am Montag und am Mittwoch', true], ['Am Montag und am Donnerstag'], ['Am Dienstag und am Mittwoch']],
      'Frau Albers dit : « Der Kurs ist am Montag und am Mittwoch. » Donnerstag (jeudi) et Dienstag (mardi) ne sont pas cités.'),
    fill('q2', K.notizen, 'Deutschkurs bei Frau Albers: Raum [[1]], von neun bis [[2]] Uhr', [['14', 'vierzehn'], ['12', 'zwölf']],
      'La professeure dit « von neun bis zwölf Uhr, hier in Raum vierzehn » : salle 14, de 9 h à 12 h. Attention : vierzehn (14) et vierzig (40) se ressemblent ; écoutez la fin -zehn.'),
    choice('q3', 'D’où vient Elena ?', [['Aus Spanien'], ['Aus Portugal', true], ['Aus Tunesien']],
      'Elena répond : « Ich komme aus Portugal, aus Porto. » C’est Samir qui vient de Tunisie (aus Tunesien).'),
    richtigFalsch('q4', 'Samir wohnt in Mainz.', 'richtig', 'Samir dit : « Ich wohne jetzt hier in Mainz. » Elena habite aussi à Mayence.'),
    richtigFalsch('q5', 'Elena ist Studentin.', 'falsch',
      'C’est Samir qui dit « Ich bin Student ». Elena travaille dans un hôtel : « Ich arbeite in einem Hotel. »'),
    match('q6', 'Qui dit quoi ? Associez chaque phrase à la bonne personne.',
      [['Ich arbeite in einem Hotel.', 'Elena'], ['Ich bin Student.', 'Samir'], ['Der Kurs ist hier in Raum vierzehn.', 'Frau Albers']],
      'Frau Albers est la professeure : elle donne les jours, les heures et la salle. Samir est étudiant ; Elena travaille dans un hôtel.'),
  ],
});

// --- 02 · Gare ------------------------------------------------------------------------------------------------------------
ecoute({
  id: 'a1-x-ecout-02', title: 'Annonces à la gare', tags: ['thema:transports', 'gram:verbes-separables'], difficulty: 1,
  cle: 'bahnhof', titreSon: 'Annonces à la gare et question au guichet', legende: 'À la gare',
  situation: 'Vous êtes à la gare. Vous entendez deux annonces, puis une voyageuse pose une question à un employé.',
  mots: ['das Gleis : la voie', 'die Abfahrt : le départ', 'später : plus tard', 'umsteigen : changer de train'],
  script: [
    ['sprecherin', 'Achtung an Gleis drei! Der Zug nach Leipzig fährt heute nicht von Gleis drei ab. Er fährt heute von Gleis sieben ab. Abfahrt: zehn Uhr zwanzig.'],
    { pause: 1 },
    ['sprecher', 'Eine Information für Fahrgäste nach Halle. Der Regionalzug nach Halle kommt heute fünfzehn Minuten später. Neue Abfahrt: elf Uhr fünf, Gleis zwei.'],
    { pause: 1 },
    ['frau2', 'Entschuldigung, wann kommt der Zug in Halle an?', 'Reisende'],
    ['mann', 'Um elf Uhr fünfzig. Sie müssen nicht umsteigen.', 'Mitarbeiter'],
    ['frau2', 'Super, vielen Dank!', 'Reisende'],
  ],
  questions: [
    choice('q1', 'De quelle voie part le train pour Leipzig aujourd’hui ?', [['Gleis drei'], ['Gleis zwei'], ['Gleis sieben', true]],
      'L’annonce dit : « Er fährt heute von Gleis sieben ab. » La voie 3 est la voie habituelle, mais pas aujourd’hui ; la voie 2 est celle du train pour Halle.'),
    choice('q2', 'À quelle heure part le train pour Leipzig ?', [['À 10 h 20', true], ['À 10 h 02'], ['À 11 h 20']],
      '« Abfahrt: zehn Uhr zwanzig » : 10 h 20. On dit d’abord l’heure (zehn Uhr), puis les minutes (zwanzig).'),
    richtigFalsch('q3', 'Der Zug nach Halle kommt heute später.', 'richtig',
      'La deuxième annonce dit : « Der Regionalzug nach Halle kommt heute fünfzehn Minuten später. » Il a un quart d’heure de retard.'),
    fill('q4', K.notizen, 'Regionalzug nach Halle: neue Abfahrt um elf Uhr [[1]], Gleis [[2]]', [['fünf', '5', '05'], ['zwei', '2']],
      '« Neue Abfahrt: elf Uhr fünf, Gleis zwei » : le train part à 11 h 05, voie 2.'),
    choice('q5', 'À quelle heure le train arrive-t-il à Halle ?', [['À 11 h 15'], ['À 11 h 50', true], ['À 12 h 05']],
      'L’employé répond « Um elf Uhr fünfzig » : 11 h 50. Fünfzig (50) se termine en -zig ; fünfzehn (15) se termine en -zehn.'),
    richtigFalsch('q6', 'Die Frau muss umsteigen.', 'falsch',
      'L’employé dit : « Sie müssen nicht umsteigen. » Le train va directement à Halle, sans changement.'),
  ],
});

// --- 03 · Marché ----------------------------------------------------------------------------------------------------------
ecoute({
  id: 'a1-x-ecout-03', title: 'Au marché', tags: ['thema:essen', 'thema:montants', 'gram:es-gibt-kein-accusatif'], difficulty: 1,
  cle: 'markt', titreSon: 'Au marché · dialogue', legende: 'Au stand de fruits et légumes',
  situation: 'Une cliente fait ses courses au marché, au stand de fruits et légumes.',
  mots: ['das Kilo : le kilo', 'zusammen : en tout', 'bar : en espèces', 'zurück : rendu (la monnaie)'],
  script: [
    ['mann2', 'Guten Morgen! Was möchten Sie?', 'Verkäufer'],
    ['frau', 'Guten Morgen! Ich möchte ein Kilo Tomaten, bitte.', 'Kundin'],
    ['mann2', 'Gern. Ein Kilo Tomaten kostet drei Euro.', 'Verkäufer'],
    ['frau', 'Gut. Und ich brauche zwei Kilo Kartoffeln.', 'Kundin'],
    ['mann2', 'Tut mir leid, heute gibt es keine Kartoffeln. Aber die Äpfel sind sehr gut. Ein Kilo kostet nur zwei Euro fünfzig.', 'Verkäufer'],
    ['frau', 'Schade. Dann nehme ich ein Kilo Äpfel. Und sechs Eier, bitte.', 'Kundin'],
    ['mann2', 'Sechs Eier, ein Euro achtzig. Möchten Sie noch etwas?', 'Verkäufer'],
    ['frau', 'Nein, danke. Was macht das zusammen?', 'Kundin'],
    ['mann2', 'Das macht sieben Euro dreißig.', 'Verkäufer'],
    ['frau', 'Kann ich mit Karte bezahlen?', 'Kundin'],
    ['mann2', 'Nein, leider nur bar.', 'Verkäufer'],
    ['frau', 'Kein Problem. Hier sind zehn Euro.', 'Kundin'],
    ['mann2', 'Und zwei Euro siebzig zurück. Danke schön und einen schönen Tag!', 'Verkäufer'],
  ],
  questions: [
    choice('q1', 'Qu’est-ce que la cliente achète ?', [['Tomaten, Kartoffeln und Eier'], ['Tomaten, Äpfel und Eier', true], ['Äpfel, Käse und Eier']],
      'Elle prend des tomates, puis des pommes (« Dann nehme ich ein Kilo Äpfel ») et six œufs. Elle voulait des pommes de terre, mais il n’y en a pas aujourd’hui.'),
    richtigFalsch('q2', 'Heute gibt es keine Kartoffeln.', 'richtig',
      'Le vendeur dit : « Tut mir leid, heute gibt es keine Kartoffeln. » Es gibt + kein : il n’y a pas de…'),
    choice('q3', 'Combien coûte un kilo de pommes ?', [['2,50 €', true], ['3,00 €'], ['1,80 €']],
      '« Ein Kilo kostet nur zwei Euro fünfzig » : 2,50 €. 3 € est le prix des tomates et 1,80 € celui des six œufs.'),
    fill('q4', K.notizen, 'Zusammen: [[1]] Euro dreißig', [['sieben', '7']],
      'Le vendeur dit : « Das macht sieben Euro dreißig. » 3 € + 2,50 € + 1,80 € = 7,30 €.'),
    richtigFalsch('q5', 'Die Kundin bezahlt mit Karte.', 'falsch',
      'Elle demande « Kann ich mit Karte bezahlen? », mais le vendeur répond « Nein, leider nur bar » : elle paie en espèces.'),
    choice('q6', 'Combien d’argent le vendeur rend-il ?', [['3,70 €'], ['2,30 €'], ['2,70 €', true]],
      'La cliente donne dix euros pour 7,30 € : le vendeur rend « zwei Euro siebzig », 2,70 €. Siebzig (70) se termine en -zig.'),
  ],
});

// --- 04 · Cabinet médical -------------------------------------------------------------------------------------------------
ecoute({
  id: 'a1-x-ecout-04', title: 'Message du cabinet médical', tags: ['thema:sante', 'gram:praepositionen-zeit'], difficulty: 2,
  cle: 'praxis', titreSon: 'Message vocal du cabinet médical', legende: 'Message sur le répondeur',
  situation: 'Monsieur Okafor écoute un message sur son répondeur. C’est le cabinet médical.',
  mots: ['der Termin : le rendez-vous', 'nicht da : absent', 'offen : ouvert', 'Auf Wiederhören! : au revoir (au téléphone)'],
  script: [
    ['frau2', 'Guten Tag, Herr Okafor, hier ist die Praxis Doktor Lindner. Sie haben am Donnerstag um zehn Uhr einen Termin. Leider ist Doktor Lindner am Donnerstag nicht da.', 'Praxis'],
    ['frau2', 'Können Sie am Freitag kommen? Wir haben einen Termin um Viertel nach acht oder um halb drei. Bitte rufen Sie uns bis morgen an.', 'Praxis'],
    ['frau2', 'Unsere Nummer ist null sechs eins, drei vier, fünf sechs, zwei null. Die Praxis ist von acht bis zwölf Uhr offen. Vielen Dank und auf Wiederhören!', 'Praxis'],
  ],
  questions: [
    choice('q1', 'Pourquoi le cabinet appelle-t-il ?', [['Monsieur Okafor a oublié son rendez-vous.'], ['Le rendez-vous de jeudi n’est pas possible.', true],
      ['Les résultats de Monsieur Okafor sont prêts.']],
      'Le message dit : « Leider ist Doktor Lindner am Donnerstag nicht da. » Le médecin est absent jeudi : il faut changer le rendez-vous. Le message ne parle ni d’oubli ni de résultats.'),
    choice('q2', 'Quel jour le cabinet propose-t-il ?', [['Am Mittwoch'], ['Am Donnerstag'], ['Am Freitag', true]],
      '« Können Sie am Freitag kommen? » : le cabinet propose vendredi. Jeudi est le jour du rendez-vous annulé.'),
    fill('q3', K.notizen, 'Neue Termine am Freitag: um Viertel nach [[1]] oder um halb [[2]]', [['acht', '8'], ['drei', '3']],
      '« um Viertel nach acht oder um halb drei » : 8 h 15 ou 14 h 30. Attention : halb drei signifie « la moitié avant trois heures », donc 2 h 30.'),
    richtigFalsch('q4', 'Herr Okafor muss bis morgen anrufen.', 'richtig',
      'Le message demande : « Bitte rufen Sie uns bis morgen an. » Anrufen est séparable : la particule an va à la fin.'),
    choice('q5', 'Quel est le numéro du cabinet ?', [['061 34 56 20', true], ['061 43 56 20'], ['016 34 65 20']],
      '« null sechs eins, drei vier, fünf sechs, zwei null » : 061 34 56 20. On dicte souvent les chiffres un par un ; écoutez-les dans l’ordre.'),
    richtigFalsch('q6', 'Die Praxis ist am Nachmittag offen.', 'falsch',
      '« Die Praxis ist von acht bis zwölf Uhr offen » : le cabinet est ouvert seulement le matin, de 8 h à 12 h.'),
  ],
});

// --- 05 · Club de sport ---------------------------------------------------------------------------------------------------
ecoute({
  id: 'a1-x-ecout-05', title: 'S’inscrire au club de sport', tags: ['thema:zahlen', 'gram:w-fragen'], difficulty: 3, minutes: 7,
  cle: 'sportverein', titreSon: 'Inscription au club de sport · appel téléphonique', legende: 'Au téléphone avec le club de sport',
  situation: 'Nadia Haddad téléphone à un club de sport. Elle veut s’inscrire à un cours. L’employé note ses coordonnées.',
  mots: ['der Sportverein : le club de sport', 'der Schwimmkurs : le cours de natation', 'im Monat : par mois', 'die Handynummer : le numéro de portable'],
  script: [
    ['mann3', 'Sportverein Blau-Weiß, guten Tag, Sie sprechen mit Jens Vogt.', 'Herr Vogt'],
    ['frau', 'Guten Tag! Mein Name ist Nadia Haddad. Ich möchte einen Schwimmkurs machen.', 'Frau Haddad'],
    ['mann3', 'Gern. Wie alt sind Sie, Frau Haddad?', 'Herr Vogt'],
    ['frau', 'Ich bin vierunddreißig Jahre alt.', 'Frau Haddad'],
    ['mann3', 'Dann passt der Kurs am Dienstag. Er beginnt um neunzehn Uhr.', 'Herr Vogt'],
    ['frau', 'Das passt gut. Was kostet der Kurs?', 'Frau Haddad'],
    ['mann3', 'Vierzig Euro im Monat. Wie ist Ihre Adresse?', 'Herr Vogt'],
    ['frau', 'Gartenstraße achtzehn, in Bochum.', 'Frau Haddad'],
    ['mann3', 'Und Ihre Handynummer?', 'Herr Vogt'],
    ['frau', 'Null eins fünf zwei, sechs drei, neunzehn, achtundvierzig.', 'Frau Haddad'],
    ['mann3', 'Ich wiederhole: null eins fünf zwei, sechs drei, neunzehn, achtundvierzig.', 'Herr Vogt'],
    ['frau', 'Ja, genau.', 'Frau Haddad'],
    ['mann3', 'Vielen Dank. Bis Dienstag!', 'Herr Vogt'],
  ],
  questions: [
    choice('q1', 'Quel cours Nadia Haddad veut-elle suivre ?', [['Un cours de tennis'], ['Un cours de natation', true], ['Un cours de danse']],
      '« Ich möchte einen Schwimmkurs machen » : schwimmen veut dire nager, der Schwimmkurs est un cours de natation.'),
    choice('q2', 'Quel âge a-t-elle ?', [['43 ans'], ['24 ans'], ['34 ans', true]],
      '« Ich bin vierunddreißig Jahre alt » : vier-und-dreißig, quatre et trente, donc 34. En allemand, on dit l’unité avant la dizaine : 43 se dirait dreiundvierzig.'),
    fill('q3', K.notizen, 'Schwimmkurs: am Dienstag um [[1]] Uhr · Preis: [[2]] Euro im Monat', [['19', 'neunzehn'], ['40', 'vierzig']],
      'Herr Vogt dit : « Er beginnt um neunzehn Uhr » (19 h) et « Vierzig Euro im Monat » (40 € par mois). Neunzehn (19) se termine en -zehn, vierzig (40) en -zig.'),
    choice('q4', 'Quelle est son adresse ?', [['Gartenstraße 18', true], ['Gartenstraße 80'], ['Gartenstraße 8']],
      '« Gartenstraße achtzehn » : 18. Achtzig serait 80 et acht serait 8.'),
    choice('q5', 'Quel est son numéro de portable ?', [['0152 36 19 84'], ['0152 63 90 48'], ['0152 63 91 48'], ['0152 63 19 48', true]],
      '« null eins fünf zwei, sechs drei, neunzehn, achtundvierzig » : 0152 63 19 48. Achtundvierzig = huit et quarante, donc 48 : l’unité se dit en premier.'),
    richtigFalsch('q6', 'Herr Vogt wiederholt die Handynummer.', 'richtig',
      'Il dit « Ich wiederhole » et relit le numéro ; Frau Haddad confirme : « Ja, genau. »'),
  ],
});

// --- 06 · Journée de travail ----------------------------------------------------------------------------------------------
ecoute({
  id: 'a1-x-ecout-06', title: 'Une journée de conductrice de bus', tags: ['thema:alltag', 'thema:arbeit', 'gram:verbes-separables'],
  difficulty: 2, cle: 'mein-tag', titreSon: 'Mein Tag · une conductrice de bus raconte sa journée', legende: 'Émission « Mein Tag »',
  situation: 'Dans une courte émission, Lena Hoffmann parle de sa journée.',
  mots: ['früh : tôt', 'die Pause : la pause', 'abholen : aller chercher', 'müde : fatigué'],
  script: [
    ['sprecher', 'Mein Tag. Heute spricht Lena Hoffmann über ihren Tag.'],
    ['frau2', 'Ich bin Busfahrerin in Freiburg. Mein Tag beginnt sehr früh. Ich stehe um halb fünf auf. Ich dusche und trinke einen Kaffee. Ich frühstücke nicht zu Hause.', 'Lena Hoffmann'],
    ['frau2', 'Um Viertel nach fünf fahre ich mit dem Fahrrad zur Arbeit. Von sechs bis vierzehn Uhr fahre ich Bus, die Linie elf. Um zehn Uhr mache ich eine Pause und esse ein Brötchen mit Käse.', 'Lena Hoffmann'],
    ['frau2', 'Am Nachmittag kaufe ich ein und hole meinen Sohn von der Schule ab. Abends kochen wir zusammen. Um neun Uhr gehe ich ins Bett. Dann bin ich sehr müde!', 'Lena Hoffmann'],
  ],
  questions: [
    choice('q1', 'Quel est le métier de Lena ?', [['Verkäuferin'], ['Busfahrerin', true], ['Lehrerin']],
      '« Ich bin Busfahrerin in Freiburg » : elle conduit un bus, la ligne 11. Verkäuferin signifie vendeuse et Lehrerin professeure.'),
    choice('q2', 'À quelle heure se lève-t-elle ?', [['À 4 h 30', true], ['À 5 h 30'], ['À 5 h 15']],
      '« Ich stehe um halb fünf auf » : halb fünf, c’est la moitié avant cinq heures, donc 4 h 30. 5 h 15 (Viertel nach fünf) est l’heure où elle part au travail.'),
    richtigFalsch('q3', 'Lena frühstückt zu Hause.', 'falsch',
      'Elle dit : « Ich frühstücke nicht zu Hause. » Le matin, elle prend seulement une douche et un café ; elle mange un petit pain à sa pause.'),
    choice('q4', 'Comment va-t-elle au travail ?', [['En bus'], ['À pied'], ['À vélo', true]],
      '« Um Viertel nach fünf fahre ich mit dem Fahrrad zur Arbeit » : à vélo. Le bus, elle le conduit pendant son travail.'),
    order('q5', 'Remettez les moments de sa journée dans l’ordre.',
      [['Sie fährt mit dem Fahrrad zur Arbeit.', 'Sie macht eine Pause.', 'Sie holt ihren Sohn ab.', 'Sie kocht am Abend.']],
      'D’abord le trajet à vélo (5 h 15), puis la pause (10 h), l’après-midi les courses et son fils à l’école, et le soir la cuisine.'),
    richtigFalsch('q6', 'Lena fährt von sechs bis vierzehn Uhr Bus.', 'richtig',
      '« Von sechs bis vierzehn Uhr fahre ich Bus » : elle conduit de 6 h à 14 h. Von … bis donne le début et la fin.'),
  ],
});

// --- 07 · Week-end --------------------------------------------------------------------------------------------------------
ecoute({
  id: 'a1-x-ecout-07', title: 'On se voit ce week-end ?', tags: ['thema:freizeit', 'gram:koennen-wollen'], difficulty: 2,
  cle: 'wochenende', titreSon: 'Projet pour le week-end · appel entre amis', legende: 'Au téléphone',
  situation: 'Selin téléphone à son ami Paul. Elle veut le voir ce week-end.',
  mots: ['schade : dommage', 'lieber : plutôt, de préférence', 'vor dem Bahnhof : devant la gare', 'mitbringen : apporter'],
  script: [
    ['frau2', 'Hallo Paul, hier ist Selin. Hast du am Samstag Zeit? Wir können zusammen ins Kino gehen.', 'Selin'],
    ['mann', 'Hallo Selin! Am Samstag kann ich leider nicht. Ich muss arbeiten, von zehn bis achtzehn Uhr.', 'Paul'],
    ['frau2', 'Schade. Und am Sonntag?', 'Selin'],
    ['mann', 'Am Sonntag habe ich Zeit.', 'Paul'],
    ['frau2', 'Am Sonntag scheint die Sonne. Wollen wir ins Schwimmbad gehen?', 'Selin'],
    ['mann', 'Ich schwimme nicht so gern. Ich fahre lieber Rad. Wir können mit dem Rad in den Park fahren!', 'Paul'],
    ['frau2', 'Gute Idee! Um wie viel Uhr?', 'Selin'],
    ['mann', 'Um elf Uhr? Ich warte vor dem Bahnhof.', 'Paul'],
    ['frau2', 'Das passt. Ich bringe Kuchen mit. Bis Sonntag!', 'Selin'],
    ['mann', 'Super, bis Sonntag!', 'Paul'],
  ],
  questions: [
    choice('q1', 'Pourquoi Paul ne peut-il pas venir samedi ?', [['Il est malade.'], ['Il doit travailler.', true], ['Il va au cinéma.']],
      'Paul dit : « Ich muss arbeiten, von zehn bis achtzehn Uhr. » C’est Selin qui propose le cinéma ; Paul n’est pas malade.'),
    richtigFalsch('q2', 'Paul geht gern schwimmen.', 'falsch',
      '« Ich schwimme nicht so gern. Ich fahre lieber Rad. » Paul préfère le vélo à la natation.'),
    choice('q3', 'Que vont-ils faire dimanche ?', [['Aller au cinéma'], ['Aller à la piscine'], ['Faire du vélo', true]],
      'Selin propose la piscine, mais Paul préfère le vélo : « Wir können mit dem Rad in den Park fahren! » Selin répond « Gute Idee! ».'),
    fill('q4', K.notizen, 'Treffpunkt: am Sonntag um [[1]] Uhr vor dem [[2]]', [['elf', '11'], ['Bahnhof']],
      'Paul propose « Um elf Uhr? Ich warte vor dem Bahnhof. » Ils se retrouvent à 11 h devant la gare.'),
    richtigFalsch('q5', 'Selin bringt Kuchen mit.', 'richtig',
      'Selin dit : « Ich bringe Kuchen mit. » Mitbringen est séparable : la particule mit va à la fin.'),
    choice('q6', 'Que propose Selin en premier ?', [['D’aller au cinéma samedi', true], ['De faire du vélo samedi'], ['D’aller nager dimanche']],
      'Au début de l’appel, elle demande : « Hast du am Samstag Zeit? Wir können zusammen ins Kino gehen. » La piscine vient plus tard, pour dimanche.'),
  ],
});

// --- 08 · Supermarché -----------------------------------------------------------------------------------------------------
ecoute({
  id: 'a1-x-ecout-08', title: 'Annonces au supermarché', tags: ['thema:essen', 'thema:montants'], difficulty: 2,
  cle: 'supermarkt', titreSon: 'Annonces au supermarché', legende: 'Annonces dans le magasin',
  situation: 'Vous faites vos courses au supermarché. Vous entendez deux annonces.',
  mots: ['im Angebot : en promotion', 'die Kasse : la caisse', 'nur : seulement'],
  script: [
    ['sprecher', 'Liebe Kundinnen und Kunden, herzlich willkommen in unserem Markt! Heute im Angebot: Bananen, ein Kilo nur ein Euro neunundzwanzig. Und frisches Brot von unserer Bäckerei: Ein Brot kostet heute nur zwei Euro. Auch der Käse ist im Angebot: zweihundert Gramm für zwei Euro neunzig.'],
    { pause: 1.2 },
    ['sprecherin', 'Eine Information für unsere Kunden: Kasse drei ist jetzt offen. Dort können Sie auch mit Karte bezahlen. Und Achtung: Heute ist Samstag. Unser Markt ist heute nur bis sechzehn Uhr offen. Vielen Dank!'],
  ],
  questions: [
    choice('q1', 'Combien coûte un kilo de bananes ?', [['1,92 €'], ['1,29 €', true], ['2,90 €']],
      '« ein Kilo nur ein Euro neunundzwanzig » : neun-und-zwanzig, neuf et vingt, donc 1,29 €. 2,90 € est le prix du fromage.'),
    choice('q2', 'Qu’est-ce qui coûte deux euros aujourd’hui ?', [['Ein Brot', true], ['Ein Kilo Äpfel'], ['Ein Stück Kuchen']],
      '« Ein Brot kostet heute nur zwei Euro. » L’annonce ne parle ni de pommes ni de gâteau.'),
    richtigFalsch('q3', 'Zweihundert Gramm Käse kosten zwei Euro neunzig.', 'richtig',
      '« Auch der Käse ist im Angebot: zweihundert Gramm für zwei Euro neunzig. » 200 g de fromage coûtent 2,90 €.'),
    fill('q4', K.notizen, 'Kasse [[1]] ist jetzt offen.', [['drei', '3']],
      'La deuxième annonce dit : « Kasse drei ist jetzt offen. » On peut y payer aussi par carte.'),
    richtigFalsch('q5', 'Heute ist der Markt bis zwanzig Uhr offen.', 'falsch',
      '« Unser Markt ist heute nur bis sechzehn Uhr offen » : aujourd’hui, le magasin ferme à 16 h, pas à 20 h.'),
    choice('q6', 'Quel jour est-ce ?', [['Freitag'], ['Sonntag'], ['Samstag', true]],
      'L’annonce dit : « Heute ist Samstag. » C’est pour cela que le magasin ferme plus tôt.'),
  ],
});

// --- 09 · Anniversaire ----------------------------------------------------------------------------------------------------
ecoute({
  id: 'a1-x-ecout-09', title: 'Une invitation à un anniversaire', tags: ['thema:familie', 'gram:possessivartikel'], difficulty: 2,
  cle: 'geburtstag', titreSon: 'Message vocal · invitation à un anniversaire', legende: 'Message vocal de Marta',
  situation: 'Kai écoute un message vocal de son amie Marta.',
  mots: ['der Geburtstag : l’anniversaire', 'ich werde dreißig : je vais avoir trente ans', 'einladen : inviter', 'der Salat : la salade'],
  script: [
    ['frau3', 'Hallo Kai, hier ist Marta! Am Samstag, den zwölften Mai, ist mein Geburtstag. Ich werde dreißig! Ich mache eine Party, und ich lade dich ein.', 'Marta'],
    ['frau3', 'Die Party beginnt um neunzehn Uhr, bei mir zu Hause, in der Lindenstraße vier. Meine Familie kommt auch: meine Eltern, mein Bruder Leon und meine Schwester.', 'Marta'],
    ['frau3', 'Kannst du bitte einen Salat mitbringen? Kuchen habe ich schon. Deine Freundin kann auch gern kommen! Kannst du mich bis Mittwoch anrufen? Bis bald!', 'Marta'],
  ],
  questions: [
    choice('q1', 'Pourquoi Marta laisse-t-elle un message ?', [['Pour demander un gâteau à Kai.'], ['Pour inviter Kai à son anniversaire.', true],
      ['Pour inviter Kai chez ses parents.']],
      'Marta dit : « Am Samstag … ist mein Geburtstag … Ich mache eine Party, und ich lade dich ein. » Le gâteau, elle l’a déjà ; ses parents viennent à la fête.'),
    choice('q2', 'Quel âge va-t-elle avoir ?', [['13 ans'], ['40 ans'], ['30 ans', true]],
      '« Ich werde dreißig! » : dreißig signifie 30, avec ß. Dreizehn serait 13 et vierzig 40.'),
    fill('q3', K.notizen, 'Party: am Samstag, [[1]]. Mai, um [[2]] Uhr', [['12', 'zwölften', 'zwölf'], ['19', 'neunzehn']],
      '« Am Samstag, den zwölften Mai » : le samedi 12 mai ; « Die Party beginnt um neunzehn Uhr » : à 19 h.'),
    richtigFalsch('q4', 'Kai bringt einen Kuchen mit.', 'falsch',
      'Marta demande une salade : « Kannst du bitte einen Salat mitbringen? Kuchen habe ich schon. »'),
    choice('q5', 'Qui vient aussi à la fête ?', [['Ses parents, son frère et sa sœur', true], ['Ses parents et ses deux frères'], ['Sa sœur et ses grands-parents']],
      '« meine Eltern, mein Bruder Leon und meine Schwester » : ses parents, son frère Leon et sa sœur. Elle ne parle pas de ses grands-parents (Großeltern).'),
    richtigFalsch('q6', 'Kais Freundin kann auch kommen.', 'richtig',
      'Marta dit : « Deine Freundin kann auch gern kommen! » Deine Freundin : l’amie (la compagne) de Kai.'),
  ],
});

// --- 10 · Chemin ----------------------------------------------------------------------------------------------------------
ecoute({
  id: 'a1-x-ecout-10', title: 'Demander le chemin de la pharmacie', tags: ['thema:stadt', 'gram:imperatif-sie', 'gram:praepositionen-ort'],
  difficulty: 3, minutes: 7, cle: 'weg', titreSon: 'Dans la rue · demander le chemin', legende: 'Dans la rue',
  situation: 'Un homme cherche une pharmacie. Il demande le chemin à une passante.',
  mots: ['zu Fuß : à pied', 'die Ampel : le feu', 'die Ecke : le coin', 'gegenüber von : en face de', 'die Haltestelle : l’arrêt'],
  script: [
    ['mann2', 'Entschuldigung, gibt es hier eine Apotheke?', 'Mann'],
    ['frau3', 'Ja, in der Bergstraße gibt es eine Apotheke. Das ist nicht weit. Sie können zu Fuß gehen, das sind nur fünf Minuten.', 'Frau'],
    ['mann2', 'Super! Und wie komme ich dahin?', 'Mann'],
    ['frau3', 'Gehen Sie hier geradeaus bis zur Ampel. An der Ampel gehen Sie links. Dann nehmen Sie die zweite Straße rechts. Das ist die Bergstraße. Die Apotheke ist dort an der Ecke, gegenüber von der Bäckerei.', 'Frau'],
    ['mann2', 'Also: geradeaus bis zur Ampel, dann links und die zweite Straße rechts.', 'Mann'],
    ['frau3', 'Genau!', 'Frau'],
    ['mann2', 'Und gibt es da auch eine Haltestelle? Ich muss später zum Bahnhof.', 'Mann'],
    ['frau3', 'Ja, vor der Apotheke ist eine Haltestelle. Der Bus Nummer acht fährt zum Bahnhof.', 'Frau'],
    ['mann2', 'Vielen Dank!', 'Mann'],
  ],
  questions: [
    choice('q1', 'Que cherche l’homme ?', [['Eine Apotheke', true], ['Eine Bäckerei'], ['Den Bahnhof']],
      'Il demande : « Gibt es hier eine Apotheke? » La boulangerie sert seulement de repère, et il ira à la gare plus tard.'),
    richtigFalsch('q2', 'Die Apotheke ist weit.', 'falsch',
      'La passante dit : « Das ist nicht weit … das sind nur fünf Minuten » à pied.'),
    order('q3', 'Remettez le chemin dans l’ordre.',
      [['Geradeaus bis zur Ampel.', 'An der Ampel links.', 'Die zweite Straße rechts.', 'Die Apotheke ist an der Ecke.']],
      'D’abord tout droit jusqu’au feu, puis à gauche au feu, ensuite la deuxième rue à droite (la Bergstraße), et la pharmacie est au coin. L’homme répète le chemin dans cet ordre.'),
    choice('q4', 'Où est exactement la pharmacie ?', [['Neben der Bäckerei am Markt'], ['Gegenüber von der Bäckerei', true], ['In der Schillerstraße']],
      '« Die Apotheke ist dort an der Ecke, gegenüber von der Bäckerei » : en face de la boulangerie, pas à côté (neben). Elle est dans la Bergstraße.'),
    richtigFalsch('q5', 'Der Mann kann zu Fuß gehen.', 'richtig',
      'La passante dit : « Sie können zu Fuß gehen, das sind nur fünf Minuten. »'),
    fill('q6', K.notizen, 'Der Bus Nummer [[1]] fährt zum [[2]].', [['acht', '8'], ['Bahnhof']],
      '« Der Bus Nummer acht fährt zum Bahnhof » : le bus 8 va à la gare. L’arrêt est devant la pharmacie.'),
  ],
});

// --- Dictées ------------------------------------------------------------------------------------------------------------
const dictees = [
  {
    id: 'a1-x-ecout-11', title: 'Dictée : se présenter, le cours, les nombres', tags: ['thema:hallo', 'thema:kurs', 'thema:zahlen'],
    difficulty: 1, estimatedMinutes: 6,
    lesson: { description: paragraphes(K.diktat,
      'Six phrases du début du niveau : se présenter, le cours d’allemand, les nombres. Écoutez chaque phrase autant de fois que nécessaire. '
        + 'Pensez aux majuscules des noms et à la ponctuation. Les nombres peuvent s’écrire en lettres ou en chiffres.') },
    questions: [
      dictation('q1', 'Wie heißen Sie und woher kommen Sie?',
        'Deux questions avec Sie (politesse) : le verbe vient juste après le mot interrogatif. Heißen s’écrit avec ß après la diphtongue ei ; la phrase finit par un point d’interrogation.', 'sprecherin'),
      dictation('q2', 'Ich wohne jetzt in Hamburg und lerne Deutsch.',
        'Wohne et lerne : terminaison -e avec ich. Deutsch prend une majuscule : c’est le nom de la langue.', 'sprecher'),
      { ...dictation('q3', 'Meine Telefonnummer ist null eins sieben drei.',
        'Meine : possessif féminin (die Telefonnummer). Les chiffres d’un numéro se dictent un par un ; « 0173 » est aussi accepté.', 'frau'),
      accept: ['Meine Telefonnummer ist null eins sieben drei.', 'Meine Telefonnummer ist 0173.', 'Meine Telefonnummer ist 0 1 7 3.'] },
      { ...dictation('q4', 'Der Kurs beginnt am Montag um neun Uhr.',
        'Am pour le jour (am Montag), um pour l’heure (um neun Uhr). Montag et Uhr sont des noms : majuscule.', 'sprecherin'),
      accept: ['Der Kurs beginnt am Montag um neun Uhr.', 'Der Kurs beginnt am Montag um 9 Uhr.'] },
      dictation('q5', 'Wir brauchen ein Heft und einen Kuli.',
        'Das Heft est neutre : ein Heft. Der Kuli est masculin : à l’accusatif, ein devient einen.', 'mann'),
      dictation('q6', 'Sprechen Sie bitte langsam, ich lerne noch Deutsch.',
        'Sprechen Sie… : demande polie, le verbe en premier. Une virgule sépare les deux parties de la phrase.', 'sprecher'),
    ],
  },
  {
    id: 'a1-x-ecout-12', title: 'Dictée : la journée, les loisirs, la ville', tags: ['thema:alltag', 'thema:freizeit', 'thema:stadt'],
    difficulty: 2, estimatedMinutes: 6,
    lesson: { description: paragraphes(K.diktat,
      'Six phrases de la vie de tous les jours : la journée, les rendez-vous, les courses et la ville. Écoutez chaque phrase autant de fois '
        + 'que nécessaire. Attention aux verbes séparables, aux majuscules des noms et aux trémas (ä, ö, ü).') },
    questions: [
      { ...dictation('q1', 'Ich stehe jeden Morgen um sechs Uhr auf.',
        'Aufstehen est séparable : stehe en deuxième position, auf à la fin. Morgen (le matin) est un nom : majuscule.', 'sprecherin'),
      accept: ['Ich stehe jeden Morgen um sechs Uhr auf.', 'Ich stehe jeden Morgen um 6 Uhr auf.'] },
      dictation('q2', 'Am Samstag möchte ich ins Kino gehen.',
        'Am Samstag en tête : le verbe möchte reste en 2e position et le sujet ich passe après lui. L’infinitif gehen va à la fin.', 'mann'),
      dictation('q3', 'Hast du am Sonntag Zeit für einen Kaffee?',
        'Question fermée : le verbe hast en premier. Zeit et Kaffee sont des noms ; der Kaffee devient einen Kaffee après für.', 'frau'),
      { ...dictation('q4', 'Ein Kilo Äpfel kostet zwei Euro.',
        'Äpfel : pluriel de der Apfel, avec Ä majuscule. Le verbe kostet s’accorde avec ein Kilo.', 'sprecher'),
      accept: ['Ein Kilo Äpfel kostet zwei Euro.', 'Ein Kilo Äpfel kostet 2 Euro.'] },
      dictation('q5', 'Gehen Sie hier geradeaus und dann links.',
        'Impératif de politesse : le verbe en premier, puis Sie. Geradeaus s’écrit en un seul mot.', 'sprecherin'),
      dictation('q6', 'Die Apotheke ist gegenüber vom Bahnhof.',
        'Gegenüber vom = gegenüber von dem : en face de la gare. Apotheke s’écrit avec th, comme en français.', 'mann'),
    ],
  },
];

export default {
  type: 'ecout',
  objective: 'Comprendre des annonces, des messages vocaux et des dialogues simples du quotidien (20 à 60 secondes) : repérer '
    + 'les jours, les heures, les prix et les lieux, savoir qui dit quoi ; écrire sous la dictée des phrases courtes du niveau A1.',
  series: [...ecoutes.map((item) => item.series), ...dictees],
  media: ecoutes.map((item) => item.media),
};

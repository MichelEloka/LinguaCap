// Banque A2 · compréhension orale et dictées (lot R4, EVO-045) : douze écoutes de 30 à 90 secondes (annonces, messages,
// dialogues du quotidien et du travail, émission de radio, visite guidée) avec six questions chacune, puis deux séries de
// six dictées. Scripts originaux, voix Kerstin et Thorsten et leurs variantes de hauteur ; débit du profil a2-suite.
import { choice, fill, match, niveau, order, paragraphes, son, support } from '../../lib.mjs';

const { K, richtigFalsch, dictation } = niveau('a2');

/** Description d'une écoute : consigne, situation, mots utiles (puces), rappel sur la transcription. */
const consigneEcoute = (situation, mots = []) => paragraphes(K.hoeren, `SITUATION\n${situation}`,
  mots.length ? `MOTS UTILES\n${mots.map((mot) => `• ${mot}`).join('\n')}` : null,
  'La transcription s’affiche après votre réponse.');

const ecoutes = [];
/** Une écoute : série (un son placé en tête) et son média. */
function ecoute({ id, title, tags, difficulty, minutes = 7, situation, mots, cle, titreSon, legende, script, questions }) {
  const key = `${id}-${cle}`;
  ecoutes.push({
    series: { id, title, tags, difficulty, estimatedMinutes: minutes, lesson: { description: consigneEcoute(situation, mots) },
      questions, placements: [support(key, { caption: legende })] },
    media: son(key, titreSon, script),
  });
}

// --- 01 · Dans le train ---------------------------------------------------------------------------------------------------
ecoute({
  id: 'a2-x-ecout-01', title: 'Retard dans le train : les correspondances', tags: ['thema:reisen', 'gram:destinations-nach-in-an'],
  difficulty: 1, cle: 'zug', titreSon: 'Annonce dans le train et conversation entre voyageurs', legende: 'Dans le train',
  situation: 'Vous êtes dans un train qui arrive bientôt à Wurtzbourg. La contrôleuse fait une annonce, puis deux voyageurs parlent.',
  mots: ['die Verspätung : le retard', 'die Störung : la panne, l’incident', 'der Anschlusszug : la correspondance',
    'gelten : être valable', 'zum Glück : heureusement'],
  script: [
    ['sprecherin', 'Sehr geehrte Fahrgäste, in wenigen Minuten erreichen wir Würzburg Hauptbahnhof. Wegen einer Störung an der Strecke haben wir leider fünfundzwanzig Minuten Verspätung. Wir bitten um Entschuldigung.', 'Zugbegleiterin'],
    ['sprecherin', 'Ihre Anschlusszüge: Der Regionalexpress nach Bamberg wartet heute und fährt um vierzehn Uhr zehn von Gleis fünf. Der Zug nach Frankfurt kann leider nicht warten. Reisende nach Frankfurt nehmen bitte den nächsten Zug um vierzehn Uhr achtunddreißig von Gleis zwei. Ihre Fahrkarte gilt auch für diesen Zug.', 'Zugbegleiterin'],
    { pause: 1 },
    ['frau', 'Entschuldigung, haben Sie das verstanden? Ich muss nach Frankfurt. Ist mein Zug schon weg?', 'Reisende'],
    ['mann3', 'Ja, leider. Aber Sie können den nächsten Zug um vierzehn Uhr achtunddreißig nehmen, von Gleis zwei. Sie brauchen keine neue Fahrkarte.', 'Reisender'],
    ['frau', 'Zum Glück! Dann rufe ich gleich meine Schwester an. Sie wartet in Frankfurt am Bahnhof auf mich.', 'Reisende'],
    ['mann3', 'Ich fahre nach Bamberg. Mein Zug wartet heute, das ist super!', 'Reisender'],
  ],
  questions: [
    choice('q1', 'Warum hat der Zug Verspätung?', [['Es gibt eine Störung an der Strecke.', true], ['Das Wetter ist heute sehr schlecht.'], ['Ein Fahrgast ist plötzlich krank.']],
      'La contrôleuse dit : « Wegen einer Störung an der Strecke haben wir leider fünfundzwanzig Minuten Verspätung. » Elle ne parle ni de météo ni de voyageur malade.'),
    choice('q2', 'Wie viele Minuten Verspätung hat der Zug?', [['15 Minuten'], ['35 Minuten'], ['25 Minuten', true]],
      '« fünfundzwanzig Minuten Verspätung » : fünf-und-zwanzig, cinq et vingt, donc 25 minutes.'),
    fill('q3', K.notizen, 'Nach Frankfurt: nächster Zug um 14.[[1]] Uhr, Gleis [[2]]', [['38', 'achtunddreißig'], ['2', 'zwei']],
      '« den nächsten Zug um vierzehn Uhr achtunddreißig von Gleis zwei » : 14 h 38, voie 2. Le train pour Bamberg part de la voie 5.'),
    richtigFalsch('q4', 'Der Zug nach Bamberg wartet heute.', 'richtig',
      'L’annonce dit : « Der Regionalexpress nach Bamberg wartet heute. » Le voyageur se réjouit : « Mein Zug wartet heute. »'),
    richtigFalsch('q5', 'Die Frau muss eine neue Fahrkarte kaufen.', 'falsch',
      '« Ihre Fahrkarte gilt auch für diesen Zug » ; le voyageur le répète : « Sie brauchen keine neue Fahrkarte. »'),
    choice('q6', 'Was macht die Frau jetzt?', [['Sie fragt am Schalter nach.'], ['Sie ruft ihre Schwester an.', true], ['Sie fährt nach Bamberg.']],
      '« Dann rufe ich gleich meine Schwester an. » Sa sœur l’attend à Francfort ; c’est l’homme qui va à Bamberg.'),
  ],
});

// --- 02 · Chez le médecin -------------------------------------------------------------------------------------------------
ecoute({
  id: 'a2-x-ecout-02', title: 'Chez la médecin', tags: ['thema:gesundheit', 'gram:modaux-muessen-sollen-duerfen'], difficulty: 2,
  cle: 'arzt', titreSon: 'Consultation chez la médecin', legende: 'Dans le cabinet médical',
  situation: 'Monsieur Brandt est malade. Il explique ses symptômes à la médecin, qui lui donne des conseils.',
  mots: ['Was fehlt Ihnen? : qu’est-ce qui ne va pas ?', 'die Erkältung : le rhume', 'krankschreiben : donner un arrêt de travail',
    'Fieber messen : prendre sa température'],
  script: [
    ['frau3', 'Guten Tag, Herr Brandt. Was fehlt Ihnen denn?', 'Ärztin'],
    ['mann', 'Guten Tag, Frau Doktor. Ich habe seit drei Tagen starke Halsschmerzen, und heute Nacht habe ich auch Fieber bekommen.', 'Herr Brandt'],
    ['frau3', 'Haben Sie auch Husten?', 'Ärztin'],
    ['mann', 'Ja, ein bisschen. Und ich bin immer so müde.', 'Herr Brandt'],
    ['frau3', 'Machen Sie bitte mal den Mund auf. Ja, der Hals ist sehr rot. Das ist eine starke Erkältung, aber keine Grippe. Ich schreibe Ihnen Tabletten auf. Nehmen Sie die Tabletten dreimal am Tag, immer nach dem Essen.', 'Ärztin'],
    ['mann', 'Muss ich zu Hause bleiben? Ich habe nächste Woche eine wichtige Prüfung.', 'Herr Brandt'],
    ['frau3', 'Sie sollen bis Freitag im Bett bleiben und viel trinken, am besten Tee mit Honig. Sie dürfen diese Woche keinen Sport machen. Ich schreibe Sie bis Freitag krank.', 'Ärztin'],
    ['mann', 'Und das Fieber?', 'Herr Brandt'],
    ['frau3', 'Messen Sie zweimal am Tag Fieber. Bei über neununddreißig Grad rufen Sie bitte sofort an. Sonst kommen Sie am Montag noch einmal zur Kontrolle.', 'Ärztin'],
    ['mann', 'Gut, vielen Dank, Frau Doktor.', 'Herr Brandt'],
  ],
  questions: [
    choice('q1', 'Seit wann hat Herr Brandt Halsschmerzen?', [['Seit gestern'], ['Seit drei Tagen', true], ['Seit einer Woche']],
      '« Ich habe seit drei Tagen starke Halsschmerzen. » La fièvre, elle, est arrivée cette nuit (heute Nacht).'),
    choice('q2', 'Was hat Herr Brandt?', [['Eine Grippe'], ['Eine Allergie'], ['Eine starke Erkältung', true]],
      'La médecin dit : « Das ist eine starke Erkältung, aber keine Grippe. » Aber marque ici la correction : pas une grippe.'),
    fill('q3', K.notizen, 'Die Tabletten: [[1]] am Tag, immer nach dem [[2]]', [['dreimal', '3-mal', '3 mal', 'drei Mal'], ['Essen']],
      '« Nehmen Sie die Tabletten dreimal am Tag, immer nach dem Essen » : trois fois par jour, après le repas. Zweimal (deux fois) concerne la température.'),
    richtigFalsch('q4', 'Herr Brandt darf diese Woche Sport machen.', 'falsch',
      '« Sie dürfen diese Woche keinen Sport machen » : nicht dürfen / kein … dürfen exprime une interdiction.'),
    richtigFalsch('q5', 'Herr Brandt soll viel Tee trinken.', 'richtig',
      '« Sie sollen bis Freitag im Bett bleiben und viel trinken, am besten Tee mit Honig. » Sollen transmet le conseil de la médecin.'),
    choice('q6', 'Wann soll Herr Brandt sofort anrufen?', [['Bei Fieber über 39 Grad', true], ['Am Montag vor der Kontrolle'], ['Nach der Prüfung nächste Woche']],
      '« Bei über neununddreißig Grad rufen Sie bitte sofort an. » Lundi, il doit revenir pour un contrôle, sans appeler avant.'),
  ],
});

// --- 03 · Visite d'appartement --------------------------------------------------------------------------------------------
ecoute({
  id: 'a2-x-ecout-03', title: 'Visite d’un appartement', tags: ['thema:wohnen', 'gram:wechselpraepositionen-wo-wohin'], difficulty: 2,
  cle: 'wohnung', titreSon: 'Visite d’un appartement · trois personnes', legende: 'Visite de l’appartement',
  situation: 'Monsieur et Madame Demir visitent un appartement. La propriétaire, Madame Lorenz, leur montre les pièces.',
  mots: ['der Stock : l’étage', 'der Aufzug : l’ascenseur', 'der Quadratmeter : le mètre carré', 'die Miete warm : le loyer charges comprises',
    'das Haustier : l’animal domestique'],
  script: [
    ['frau3', 'Guten Tag! Kommen Sie herein. Die Wohnung liegt im dritten Stock, leider ohne Aufzug.', 'Frau Lorenz'],
    ['mann2', 'Das ist kein Problem, wir sind sportlich. Wie groß ist die Wohnung?', 'Herr Demir'],
    ['frau3', 'Sie hat drei Zimmer, eine Küche und ein Bad, zusammen fünfundsiebzig Quadratmeter. Hier links ist das Wohnzimmer. Es hat einen Balkon nach Süden.', 'Frau Lorenz'],
    ['frau2', 'Oh, wie schön hell! Und die Küche?', 'Frau Demir'],
    ['frau3', 'Die Küche ist hier rechts. Der Herd und der Kühlschrank sind neu. Die Waschmaschine steht im Keller.', 'Frau Lorenz'],
    ['frau2', 'Wir haben zwei Kinder. Gibt es einen Spielplatz in der Nähe?', 'Frau Demir'],
    ['frau3', 'Ja, direkt hinter dem Haus. Und die Schule ist nur zehn Minuten zu Fuß entfernt.', 'Frau Lorenz'],
    ['mann2', 'Und was kostet die Wohnung?', 'Herr Demir'],
    ['frau3', 'Die Miete ist neunhundertzwanzig Euro warm, also mit Nebenkosten. Die Wohnung ist ab dem ersten März frei. Haustiere sind leider nicht erlaubt.', 'Frau Lorenz'],
    ['frau2', 'Das ist kein Problem, wir haben keine Haustiere. Wir überlegen es uns und rufen Sie morgen an.', 'Frau Demir'],
  ],
  questions: [
    choice('q1', 'Wo liegt die Wohnung?', [['Im dritten Stock, ohne Aufzug', true], ['Im ersten Stock, mit Aufzug'], ['Im Erdgeschoss, mit Garten']],
      'Madame Lorenz dit : « Die Wohnung liegt im dritten Stock, leider ohne Aufzug. » Monsieur Demir répond que ce n’est pas un problème.'),
    fill('q2', K.notizen, 'Größe: [[1]] Quadratmeter · Miete: [[2]] Euro warm', [['75', 'fünfundsiebzig'], ['920', 'neunhundertzwanzig']],
      '« zusammen fünfundsiebzig Quadratmeter » : 75 m² ; « Die Miete ist neunhundertzwanzig Euro warm » : 920 €, charges comprises.'),
    choice('q3', 'Wo steht die Waschmaschine?', [['In der Küche'], ['Im Bad'], ['Im Keller', true]],
      '« Die Waschmaschine steht im Keller » : stehen + im (in dem), datif, pour dire où se trouve un objet. Dans la cuisine, ce sont la cuisinière et le réfrigérateur.'),
    richtigFalsch('q4', 'Hinter dem Haus gibt es einen Spielplatz.', 'richtig',
      'À la question sur l’aire de jeux, Madame Lorenz répond : « Ja, direkt hinter dem Haus. »'),
    match('q5', 'Qui dit quoi ? Associez chaque phrase à la bonne personne.',
      [['Oh, wie schön hell!', 'Frau Demir'], ['Wie groß ist die Wohnung?', 'Herr Demir'], ['Haustiere sind leider nicht erlaubt.', 'Frau Lorenz']],
      'Madame Demir admire le salon et pose les questions sur la cuisine et l’aire de jeux ; Monsieur Demir demande la taille et le prix ; Madame Lorenz, la propriétaire, donne les règles.'),
    richtigFalsch('q6', 'Familie Demir hat einen Hund.', 'falsch',
      'Madame Demir dit : « Wir haben keine Haustiere. » Ce n’est donc pas un problème si les animaux sont interdits.'),
  ],
});

// --- 04 · Bürgeramt -------------------------------------------------------------------------------------------------------
ecoute({
  id: 'a2-x-ecout-04', title: 'Prendre rendez-vous au bureau des citoyens', tags: ['thema:demarches', 'gram:imperatif'], difficulty: 1,
  cle: 'buergeramt', titreSon: 'Bureau des citoyens · répondeur et appel', legende: 'Au téléphone avec le Bürgeramt',
  situation: 'Awa Diallo vient de déménager. Elle appelle le bureau des citoyens (das Bürgeramt) pour déclarer sa nouvelle adresse. '
    + 'Elle entend d’abord un message enregistré, puis elle parle à un employé.',
  mots: ['die Anmeldung : la déclaration de domicile', 'drücken : appuyer', 'der Ausweis : la carte d’identité',
    'die Bestätigung : l’attestation', 'kostenlos : gratuit'],
  script: [
    ['sprecherin', 'Willkommen beim Bürgeramt Neustadt. Unsere Telefonzeiten sind Montag bis Freitag von acht bis sechzehn Uhr, am Donnerstag bis achtzehn Uhr.'],
    ['sprecherin', 'Für einen Termin zur Anmeldung Ihrer Wohnung drücken Sie bitte die Eins. Für Fragen zum Reisepass drücken Sie die Zwei.'],
    { pause: 1 },
    ['sprecherin', 'Bringen Sie zu Ihrem Termin bitte einen Ausweis und die Bestätigung von Ihrem Vermieter mit. Die Anmeldung ist kostenlos. Bitte warten Sie, gleich ist ein Mitarbeiter für Sie da.'],
    { pause: 1 },
    ['mann', 'Bürgeramt, Schneider, guten Tag.', 'Herr Schneider'],
    ['frau2', 'Guten Tag, mein Name ist Awa Diallo. Ich bin letzte Woche nach Neustadt umgezogen und möchte mich anmelden.', 'Frau Diallo'],
    ['mann', 'Gern. Am Mittwoch um neun Uhr zehn habe ich einen Termin frei.', 'Herr Schneider'],
    ['frau2', 'Am Mittwochvormittag arbeite ich leider. Geht es auch später?', 'Frau Diallo'],
    ['mann', 'Am Donnerstag haben wir bis achtzehn Uhr geöffnet. Passt Ihnen Donnerstag um siebzehn Uhr fünfzehn?', 'Herr Schneider'],
    ['frau2', 'Ja, das passt sehr gut. Vielen Dank!', 'Frau Diallo'],
  ],
  questions: [
    choice('q1', 'Wann kann man das Bürgeramt am Donnerstag anrufen?', [['Von 8 bis 16 Uhr'], ['Von 8 bis 18 Uhr', true], ['Von 10 bis 18 Uhr']],
      '« Montag bis Freitag von acht bis sechzehn Uhr, am Donnerstag bis achtzehn Uhr » : le jeudi, de 8 h à 18 h.'),
    choice('q2', 'Was drückt man für einen Termin zur Anmeldung?', [['Die Eins', true], ['Die Zwei'], ['Die Drei']],
      '« Für einen Termin zur Anmeldung Ihrer Wohnung drücken Sie bitte die Eins. » La touche 2 est pour le passeport.'),
    richtigFalsch('q3', 'Die Anmeldung kostet Geld.', 'falsch', 'Le message dit : « Die Anmeldung ist kostenlos. » Kostenlos : sans frais.'),
    choice('q4', 'Was muss man zum Termin mitbringen?', [['Ein Passfoto und den Mietvertrag'], ['Den Reisepass und ein Passfoto'],
      ['Nur den Mietvertrag und eine Rechnung'], ['Einen Ausweis und die Bestätigung vom Vermieter', true]],
      '« Bringen Sie … einen Ausweis und die Bestätigung von Ihrem Vermieter mit. » Le message ne demande ni photo ni bail.'),
    richtigFalsch('q5', 'Frau Diallo kann am Mittwochvormittag nicht kommen.', 'richtig',
      '« Am Mittwochvormittag arbeite ich leider » : elle travaille, elle demande donc un rendez-vous plus tard.'),
    choice('q6', 'Wann ist ihr Termin?', [['Am Donnerstag um 18.00 Uhr'], ['Am Mittwoch um 9.10 Uhr'], ['Am Donnerstag um 17.15 Uhr', true]],
      '« Passt Ihnen Donnerstag um siebzehn Uhr fünfzehn? – Ja, das passt sehr gut. » 18 h est l’heure de fermeture, 9 h 10 le créneau refusé.'),
  ],
});

// --- 05 · Chauffage en panne ----------------------------------------------------------------------------------------------
ecoute({
  id: 'a2-x-ecout-05', title: 'Le chauffage est en panne', tags: ['thema:reparations', 'gram:perfekt-haben-sein'], difficulty: 2,
  cle: 'heizung', titreSon: 'Appel à la gérance · chauffage en panne', legende: 'Au téléphone avec la gérance',
  situation: 'Madame Kowalski téléphone à la gérance de son immeuble (die Hausverwaltung) parce que le chauffage ne marche plus.',
  mots: ['die Heizung : le chauffage', 'funktionieren : marcher, fonctionner', 'der Techniker : le technicien', 'unterwegs : en déplacement',
    'das Heizgerät : le radiateur d’appoint'],
  script: [
    ['mann3', 'Hausverwaltung Petersen, guten Morgen.', 'Herr Petersen'],
    ['frau', 'Guten Morgen, hier ist Kowalski aus der Rosenstraße zwölf, dritter Stock. Unsere Heizung funktioniert seit gestern Abend nicht mehr. Die Wohnung ist sehr kalt, und wir haben ein Baby.', 'Frau Kowalski'],
    ['mann3', 'Oh, das tut mir leid. Haben Sie schon die Nachbarn gefragt? Ist die Heizung bei ihnen auch kalt?', 'Herr Petersen'],
    ['frau', 'Ich habe heute Morgen mit Frau Wagner aus dem zweiten Stock gesprochen. Bei ihr ist alles in Ordnung. Und unser Warmwasser funktioniert.', 'Frau Kowalski'],
    ['mann3', 'Dann ist es wahrscheinlich nur Ihre Heizung. Ich schicke Ihnen einen Techniker. Er kann morgen Vormittag zwischen acht und zwölf Uhr kommen.', 'Herr Petersen'],
    ['frau', 'Erst morgen? Geht es nicht heute?', 'Frau Kowalski'],
    ['mann3', 'Heute sind leider alle Techniker unterwegs. Aber ich bringe Ihnen heute noch ein kleines Heizgerät. Ich bin um fünfzehn Uhr bei Ihnen.', 'Herr Petersen'],
    ['frau', 'Das ist sehr nett, vielen Dank. Ich bin den ganzen Tag zu Hause.', 'Frau Kowalski'],
  ],
  questions: [
    choice('q1', 'Was ist das Problem?', [['Das Warmwasser ist kalt.'], ['Die Heizung funktioniert nicht.', true], ['Das Fenster ist kaputt.']],
      '« Unsere Heizung funktioniert seit gestern Abend nicht mehr. » L’eau chaude, elle, marche : « unser Warmwasser funktioniert ».'),
    choice('q2', 'Seit wann gibt es das Problem?', [['Seit gestern Abend', true], ['Seit heute Morgen'], ['Seit einer Woche']],
      '« seit gestern Abend » : depuis hier soir. Ce matin (heute Morgen), elle a parlé avec sa voisine.'),
    richtigFalsch('q3', 'Bei Frau Wagner funktioniert die Heizung.', 'richtig',
      '« Bei ihr ist alles in Ordnung » : chez la voisine du deuxième étage, tout fonctionne. Le problème vient donc de l’appartement de Madame Kowalski.'),
    fill('q4', K.notizen, 'Techniker: morgen Vormittag zwischen [[1]] und [[2]] Uhr', [['8', 'acht'], ['12', 'zwölf']],
      '« Er kann morgen Vormittag zwischen acht und zwölf Uhr kommen » : demain entre 8 h et 12 h.'),
    choice('q5', 'Was bringt Herr Petersen heute?', [['Eine neue Heizung'], ['Eine warme Decke'], ['Ein kleines Heizgerät', true]],
      '« Ich bringe Ihnen heute noch ein kleines Heizgerät. » La réparation du chauffage, c’est demain, avec le technicien.'),
    order('q6', 'Remettez les événements dans l’ordre.',
      [['Die Heizung geht kaputt.', 'Frau Kowalski spricht mit der Nachbarin.', 'Herr Petersen bringt ein Heizgerät.', 'Der Techniker kommt.']],
      'Le chauffage tombe en panne hier soir ; ce matin, elle parle à sa voisine, puis elle appelle ; Monsieur Petersen passe aujourd’hui à 15 h ; le technicien vient demain matin.'),
  ],
});

// --- 06 · Premier jour au bureau ------------------------------------------------------------------------------------------
ecoute({
  id: 'a2-x-ecout-06', title: 'Premier jour au bureau', tags: ['thema:arbeit', 'gram:stellen-stehen-legen-liegen-haengen'], difficulty: 2,
  cle: 'buero', titreSon: 'Premier jour au bureau · accueil d’un nouveau collègue', legende: 'Au bureau',
  situation: 'Daniel Berger commence un nouveau travail. Sa collègue Katrin Wolf l’accueille et lui montre le bureau.',
  mots: ['sich duzen : se tutoyer', 'die Kantine : la cantine', 'die Gleitzeit : les horaires flexibles', 'die Teamsitzung : la réunion d’équipe',
    'einrichten : installer'],
  script: [
    ['frau2', 'Guten Morgen! Sie sind bestimmt Daniel Berger, unser neuer Kollege. Ich bin Katrin Wolf. Wir duzen uns hier alle. Ist das okay für dich?', 'Katrin'],
    ['mann', 'Ja, gern! Hallo Katrin.', 'Daniel'],
    ['frau2', 'Komm, ich zeige dir zuerst dein Büro. Du sitzt hier am Fenster, neben Tobias. Er ist heute leider krank.', 'Katrin'],
    ['mann', 'Schön hell hier! Wohin kann ich meine Jacke hängen?', 'Daniel'],
    ['frau2', 'Die Jacken hängen wir in den Schrank im Flur. Die Küche ist gleich gegenüber. Kaffee und Tee sind kostenlos. Mittags essen wir meistens zusammen in der Kantine im Erdgeschoss.', 'Katrin'],
    ['mann', 'Und wann beginnt die Arbeit morgens?', 'Daniel'],
    ['frau2', 'Wir haben Gleitzeit. Du kannst zwischen sieben und neun Uhr anfangen. Aber am Montag um zehn haben wir immer eine Teamsitzung. Da müssen alle da sein.', 'Katrin'],
    ['mann', 'Alles klar. Und mein Computer?', 'Daniel'],
    ['frau2', 'Den richtet dir Herr Schulz heute Nachmittag ein. Bis dahin kannst du schon die Unterlagen für das neue Projekt lesen. Ich habe sie dir auf den Schreibtisch gelegt.', 'Katrin'],
  ],
  questions: [
    choice('q1', 'Wer ist Daniel?', [['Ein Kunde der Firma'], ['Der Chef von Katrin'], ['Ein neuer Kollege', true]],
      'Katrin l’accueille : « Sie sind bestimmt Daniel Berger, unser neuer Kollege. » Il commence son travail aujourd’hui.'),
    richtigFalsch('q2', 'Daniel und Katrin sagen „Sie“ zueinander.', 'falsch',
      '« Wir duzen uns hier alle » : tout le monde se tutoie. Katrin passe tout de suite à du (dein Büro, du sitzt).'),
    choice('q3', 'Wohin hängt man die Jacken?', [['In den Schrank im Flur', true], ['An die Tür im Büro'], ['In die Küche gegenüber']],
      '« Die Jacken hängen wir in den Schrank im Flur. » Avec un mouvement (wohin ?), in est suivi de l’accusatif : in den Schrank.'),
    fill('q4', K.notizen, 'Arbeitsbeginn: zwischen [[1]] und neun Uhr · Teamsitzung: montags um [[2]] Uhr', [['sieben', '7'], ['zehn', '10']],
      '« Du kannst zwischen sieben und neun Uhr anfangen » ; « am Montag um zehn haben wir immer eine Teamsitzung ».'),
    richtigFalsch('q5', 'Kaffee und Tee kosten im Büro nichts.', 'richtig', 'Katrin dit : « Kaffee und Tee sind kostenlos. »'),
    choice('q6', 'Was kann Daniel bis heute Nachmittag machen?', [['Mit Tobias zu Mittag essen'], ['Die Unterlagen für das Projekt lesen', true],
      ['Herrn Schulz in der Kantine treffen']],
      '« Bis dahin kannst du schon die Unterlagen für das neue Projekt lesen. » Tobias est malade aujourd’hui, et Herr Schulz viendra installer l’ordinateur.'),
  ],
});

// --- 07 · Micro-trottoir vélo ---------------------------------------------------------------------------------------------
ecoute({
  id: 'a2-x-ecout-07', title: 'Radio : pourquoi aller au travail à vélo ?', tags: ['thema:connecteurs', 'gram:connecteurs-weil-denn-deshalb-trotzdem'],
  difficulty: 3, minutes: 8, cle: 'umfrage', titreSon: 'Micro-trottoir à la radio · le vélo au quotidien', legende: 'Micro-trottoir à la radio',
  situation: 'Pour la journée du vélo, une radio locale pose une question dans la rue : « Allez-vous au travail à vélo ? Pourquoi ? » '
    + 'Quatre personnes répondent.',
  mots: ['praktisch : pratique', 'auf dem Land : à la campagne', 'die Bewegung : l’activité physique', 'sparen : économiser',
    'das Benzin : l’essence'],
  script: [
    ['sprecher', 'Guten Morgen! Heute ist der Tag des Fahrrads. Wir haben Menschen auf der Straße gefragt: Fahren Sie mit dem Fahrrad zur Arbeit? Und warum?', 'Reporter'],
    ['frau2', 'Ja, jeden Tag, auch im Winter. Ich wohne nur vier Kilometer von meiner Firma entfernt. Mit dem Rad brauche ich fünfzehn Minuten, mit dem Bus fast eine halbe Stunde. Deshalb ist das Fahrrad für mich einfach praktischer.', 'Sabine'],
    ['mann2', 'Nein, ich fahre mit dem Auto, denn ich arbeite auf dem Land, dreißig Kilometer von hier. Und dort gibt es keinen Bus. Aber am Wochenende fahre ich gern Rad, mit meinen Kindern.', 'Murat'],
    ['frau3', 'Ich bin schon sechzig und fahre trotzdem jeden Tag mit dem Rad ins Büro. Mein Arzt sagt, dass Bewegung gut für mein Herz ist. Und ich spare viel Geld, weil ich kein Benzin brauche.', 'Gisela'],
    ['mann3', 'Im Sommer fahre ich mit dem Rad. Aber im Winter nehme ich lieber die Straßenbahn, weil es mir dann zu kalt und zu dunkel ist.', 'Felix'],
    ['sprecher', 'Vielen Dank! Und Sie, liebe Hörerinnen und Hörer? Wie kommen Sie zur Arbeit?', 'Reporter'],
  ],
  questions: [
    choice('q1', 'Worum geht es in der Umfrage?', [['Wo man in der Stadt gute Fahrräder kauft'], ['Wie die Leute zur Arbeit kommen und warum', true],
      ['Wie viel ein Fahrrad im Monat kostet']],
      'Le reporter demande : « Fahren Sie mit dem Fahrrad zur Arbeit? Und warum? » Chacun explique son moyen de transport et ses raisons.'),
    match('q2', 'Qui dit quoi ? Associez chaque idée à la bonne personne.',
      [['Mit dem Rad bin ich schneller als mit dem Bus.', 'Sabine'], ['Dort gibt es keinen Bus.', 'Murat'], ['Bewegung ist gut für mein Herz.', 'Gisela'],
        ['Im Winter ist es mir zu kalt.', 'Felix']],
      'Sabine met 15 minutes à vélo contre une demi-heure en bus ; Murat travaille à la campagne, sans bus ; Gisela cite son médecin ; Felix prend le tram en hiver.'),
    richtigFalsch('q3', 'Sabine fährt nur im Sommer mit dem Rad.', 'falsch',
      'Sabine dit : « Ja, jeden Tag, auch im Winter. » C’est Felix qui ne roule à vélo qu’en été.'),
    choice('q4', 'Warum fährt Murat mit dem Auto zur Arbeit?', [['Weil er auch am Wochenende nie Fahrrad fährt'], ['Weil er morgens seine Kinder zur Schule bringt'],
      ['Weil er auf dem Land arbeitet und es dort keinen Bus gibt', true]],
      '« …denn ich arbeite auf dem Land … Und dort gibt es keinen Bus. » Denn donne la raison avec le verbe en 2e position. Il aime le vélo : il en fait le week-end avec ses enfants, et il ne parle pas de l’école.'),
    choice('q5', 'Was sagt Gisela?', [['Sie ist sechzig, aber sie fährt jeden Tag Rad.', true], ['Sie fährt mit dem Rad, weil sie kein Auto hat.'],
      ['Sie fährt nur noch im Sommer mit dem Rad.']],
      '« Ich bin schon sechzig und fahre trotzdem jeden Tag mit dem Rad ins Büro. » Trotzdem : malgré cela. Elle ne dit pas qu’elle n’a pas de voiture ; elle économise l’essence.'),
    richtigFalsch('q6', 'Felix fährt im Winter mit der Straßenbahn.', 'richtig',
      '« Aber im Winter nehme ich lieber die Straßenbahn, weil es mir dann zu kalt und zu dunkel ist. »'),
  ],
});

// --- 08 · Un mariage ------------------------------------------------------------------------------------------------------
ecoute({
  id: 'a2-x-ecout-08', title: 'Le week-end de Jana : un mariage', tags: ['thema:beziehungen', 'gram:perfekt-haben-sein'], difficulty: 2,
  cle: 'hochzeit', titreSon: 'Lundi matin · Jana raconte le mariage de son amie', legende: 'Lundi matin, entre collègues',
  situation: 'Lundi matin, Tim demande à sa collègue Jana comment s’est passé son week-end.',
  mots: ['anstrengend : fatigant', 'heiraten : se marier', 'die Hochzeit : le mariage', 'der Bauernhof : la ferme', 'kennenlernen : faire la connaissance de'],
  script: [
    ['mann3', 'Hallo Jana! Wie war dein Wochenende?', 'Tim'],
    ['frau2', 'Super, aber sehr anstrengend! Meine beste Freundin Lea hat am Samstag geheiratet.', 'Jana'],
    ['mann3', 'Ach, wirklich? Wie schön! Wo war die Hochzeit?', 'Tim'],
    ['frau2', 'Auf einem Bauernhof in der Nähe von Lüneburg. Wir sind am Freitag mit dem Zug hingefahren und haben dort im Hotel übernachtet.', 'Jana'],
    ['mann3', 'Und wie war das Fest?', 'Tim'],
    ['frau2', 'Wunderschön! Am Nachmittag hat es zuerst geregnet, aber dann ist die Sonne gekommen. Wir haben draußen gegessen, und am Abend haben alle bis zwei Uhr nachts getanzt.', 'Jana'],
    ['mann3', 'Wie lange kennst du Lea schon?', 'Tim'],
    ['frau2', 'Seit der Schule, also seit zwanzig Jahren! Ihren Mann hat sie vor drei Jahren im Urlaub in Portugal kennengelernt. Er ist Portugiese, und seine ganze Familie ist zur Hochzeit gekommen.', 'Jana'],
    ['mann3', 'Habt ihr Deutsch oder Portugiesisch gesprochen?', 'Tim'],
    ['frau2', 'Beides, und viel Englisch! Am Sonntag bin ich dann total müde nach Hause gefahren. Heute brauche ich einen großen Kaffee.', 'Jana'],
  ],
  questions: [
    choice('q1', 'Was hat Jana am Wochenende gemacht?', [['Sie hat ihre Familie in Portugal besucht.'], ['Sie hat selbst auf einem Bauernhof geheiratet.'],
      ['Sie war auf der Hochzeit von ihrer Freundin.', true]],
      '« Meine beste Freundin Lea hat am Samstag geheiratet. » Jana était invitée au mariage ; le Portugal est le pays du mari de Lea.'),
    choice('q2', 'Wie ist Jana zur Hochzeit gefahren?', [['Mit dem Zug', true], ['Mit dem Auto'], ['Mit dem Bus']],
      '« Wir sind am Freitag mit dem Zug hingefahren. » Fahren se conjugue avec sein au Perfekt : wir sind … gefahren.'),
    order('q3', 'Remettez les moments de la fête dans l’ordre.',
      [['Es hat geregnet.', 'Die Sonne ist gekommen.', 'Alle haben draußen gegessen.', 'Alle haben bis zwei Uhr getanzt.']],
      '« Am Nachmittag hat es zuerst geregnet, aber dann ist die Sonne gekommen. Wir haben draußen gegessen, und am Abend haben alle bis zwei Uhr nachts getanzt. » Zuerst, dann et am Abend donnent l’ordre.'),
    richtigFalsch('q4', 'Jana kennt Lea seit zwanzig Jahren.', 'richtig', '« Seit der Schule, also seit zwanzig Jahren! »'),
    choice('q5', 'Wo hat Lea ihren Mann kennengelernt?', [['In der Schule'], ['Im Urlaub in Portugal', true], ['Auf einem Bauernhof']],
      '« Ihren Mann hat sie vor drei Jahren im Urlaub in Portugal kennengelernt. » L’école est l’endroit où Jana et Lea se sont connues.'),
    richtigFalsch('q6', 'Auf der Hochzeit haben alle nur Deutsch gesprochen.', 'falsch',
      'À la question de Tim, Jana répond : « Beides, und viel Englisch! » On a parlé allemand, portugais et beaucoup anglais.'),
  ],
});

// --- 09 · Interview photo -------------------------------------------------------------------------------------------------
ecoute({
  id: 'a2-x-ecout-09', title: 'Interview : une passion pour les oiseaux', tags: ['thema:verbes-prepositions', 'gram:verbes-prepositions-cas'],
  difficulty: 3, minutes: 8, cle: 'interview', titreSon: 'Émission « Mein Hobby » · interview d’une photographe amateur',
  legende: 'Émission de radio « Mein Hobby »',
  situation: 'Dans une émission de radio sur les loisirs, une journaliste interroge Ronja Becker, infirmière, qui photographie des oiseaux.',
  mots: ['der Vogel, die Vögel : l’oiseau', 'die Geduld : la patience', 'wegfliegen : s’envoler', 'die Ausstellung : l’exposition'],
  script: [
    ['sprecherin', 'In unserer Sendung Mein Hobby sprechen wir heute mit Ronja Becker. Sie ist Krankenpflegerin und fotografiert in ihrer Freizeit Vögel. Frau Becker, wie hat das angefangen?', 'Moderatorin'],
    ['frau3', 'Mein Opa hat mir zum achtzehnten Geburtstag seine alte Kamera geschenkt. Er hat sich sein ganzes Leben für Vögel interessiert. Am Anfang habe ich nur Blumen fotografiert, aber dann hat er mich mit in den Wald genommen.', 'Ronja Becker'],
    ['sprecherin', 'Und wann sind Sie unterwegs?', 'Moderatorin'],
    ['frau3', 'Meistens ganz früh am Morgen, weil die Vögel dann am aktivsten sind. Ich stehe oft um fünf Uhr auf. Meine Freunde lachen darüber, aber ich freue mich jedes Mal auf diese ruhigen Stunden. Nach der Arbeit im Krankenhaus brauche ich das.', 'Ronja Becker'],
    ['sprecherin', 'Was ist am schwierigsten?', 'Moderatorin'],
    ['frau3', 'Man braucht viel Geduld. Manchmal warte ich zwei Stunden auf ein gutes Foto, und dann fliegt der Vogel einfach weg! Darüber ärgere ich mich dann natürlich.', 'Ronja Becker'],
    ['sprecherin', 'Und was machen Sie mit Ihren Fotos?', 'Moderatorin'],
    ['frau3', 'Ich zeige sie in einem kleinen Blog. Und im nächsten Frühling gibt es eine Ausstellung in der Stadtbibliothek. Darauf freue ich mich schon sehr.', 'Ronja Becker'],
  ],
  questions: [
    choice('q1', 'Wer hat Ronja ihre erste Kamera geschenkt?', [['Ihr Vater'], ['Ihr Opa', true], ['Eine Freundin']],
      '« Mein Opa hat mir zum achtzehnten Geburtstag seine alte Kamera geschenkt. » Der Opa : le grand-père.'),
    choice('q2', 'Warum ist Ronja oft früh am Morgen unterwegs?', [['Weil die Vögel dann am aktivsten sind.', true], ['Weil sie danach zur Arbeit muss.'],
      ['Weil das Licht dann am schönsten ist.']],
      '« Meistens ganz früh am Morgen, weil die Vögel dann am aktivsten sind. » Elle ne parle pas de la lumière, et elle va dans la forêt après le travail, pas avant.'),
    richtigFalsch('q3', 'Am Anfang hat Ronja Vögel fotografiert.', 'falsch',
      '« Am Anfang habe ich nur Blumen fotografiert » ; c’est son grand-père qui l’a ensuite emmenée en forêt photographier les oiseaux.'),
    fill('q4', 'Complétez avec la préposition entendue.', 'Ihr Opa hat sich sein ganzes Leben [[1]] Vögel interessiert. Ronja freut sich [[2]] die ruhigen Stunden.',
      [['für'], ['auf']],
      'sich interessieren für + accusatif : s’intéresser à ; sich freuen auf + accusatif : se réjouir à l’avance de. Ces prépositions s’apprennent avec le verbe.'),
    richtigFalsch('q5', 'Ronja ärgert sich, wenn ein Vogel wegfliegt.', 'richtig',
      '« …und dann fliegt der Vogel einfach weg! Darüber ärgere ich mich dann natürlich. » Sich ärgern über : être agacé par.'),
    choice('q6', 'Was passiert im nächsten Frühling?', [['Sie beginnt einen Kurs für Fotografie.'], ['Sie macht eine Reise mit ihrem Opa.'],
      ['Ihre Fotos sind in einer Ausstellung.', true]],
      '« Im nächsten Frühling gibt es eine Ausstellung in der Stadtbibliothek. Darauf freue ich mich schon sehr. »'),
  ],
});

// --- 10 · Radio : sorties ------------------------------------------------------------------------------------------------
ecoute({
  id: 'a2-x-ecout-10', title: 'Radio : que faire ce week-end ?', tags: ['thema:kultur', 'gram:comparatif-superlatif'], difficulty: 1,
  cle: 'tipps', titreSon: 'Radio locale · idées de sorties pour le week-end', legende: 'Radio locale',
  situation: 'À la radio locale, deux animateurs donnent leurs idées de sorties pour le week-end, puis la météo.',
  mots: ['das Stadtfest : la fête de la ville', 'der Eintritt : l’entrée', 'die Ausstellung : l’exposition',
    'die Abendkasse : la billetterie sur place, le soir même', 'kühl : frais'],
  script: [
    ['sprecher', 'Und hier sind unsere Tipps für das Wochenende!', 'Moderator'],
    ['sprecherin', 'Am Samstag beginnt auf dem Marktplatz das Stadtfest. Es gibt Musik, Essen aus vielen Ländern und ein großes Programm für Kinder. Der Eintritt ist frei. Das Fest dauert bis Sonntagabend.', 'Moderatorin'],
    ['sprecher', 'Wer lieber ins Museum geht: Das Stadtmuseum zeigt ab Samstag eine neue Ausstellung über die Geschichte der Schule. Sie sehen alte Schulbänke, Hefte und Fotos von früher. Der Eintritt kostet sechs Euro, für Schüler und Studenten nur drei Euro.', 'Moderator'],
    ['sprecherin', 'Und am Sonntagabend um neunzehn Uhr spielt das Jugendorchester in der Stadthalle. Die Karten kosten zwölf Euro, an der Abendkasse vierzehn Euro. Kaufen Sie also lieber vorher, im Internet oder in der Touristeninformation am Bahnhof.', 'Moderatorin'],
    ['sprecher', 'Und das Wetter? Am Samstag wird es sonnig und warm, am Sonntag etwas kühler, mit ein bisschen Regen am Nachmittag.', 'Moderator'],
    ['sprecherin', 'Viel Spaß am Wochenende!', 'Moderatorin'],
  ],
  questions: [
    choice('q1', 'Was kostet der Eintritt zum Stadtfest?', [['Drei Euro'], ['Nichts', true], ['Sechs Euro']],
      '« Der Eintritt ist frei » : l’entrée est gratuite. Trois et six euros sont les prix du musée.'),
    richtigFalsch('q2', 'Das Stadtfest dauert nur einen Tag.', 'falsch',
      'La fête commence samedi et « dauert bis Sonntagabend » : elle dure deux jours.'),
    choice('q3', 'Was zeigt die Ausstellung im Stadtmuseum?', [['Die Geschichte der Schule', true], ['Fotos aus vielen Ländern'], ['Alte Musikinstrumente']],
      '« eine neue Ausstellung über die Geschichte der Schule » : de vieux bancs d’école, des cahiers et des photos d’autrefois.'),
    fill('q4', K.notizen, 'Konzert: Sonntag um [[1]] Uhr in der Stadthalle · Karte vorher: [[2]] Euro', [['19', 'neunzehn'], ['12', 'zwölf']],
      '« am Sonntagabend um neunzehn Uhr » ; « Die Karten kosten zwölf Euro, an der Abendkasse vierzehn Euro » : 12 € à l’avance, 14 € sur place.'),
    choice('q5', 'Wo kann man die Karten vorher kaufen?', [['An der Abendkasse in der Stadthalle'], ['An der Kasse im Stadtmuseum am Markt'],
      ['In der Touristeninformation am Bahnhof', true]],
      '« Kaufen Sie also lieber vorher, im Internet oder in der Touristeninformation am Bahnhof. » La billetterie du soir est plus chère.'),
    richtigFalsch('q6', 'Am Sonntag ist es wärmer als am Samstag.', 'falsch',
      '« Am Samstag wird es sonnig und warm, am Sonntag etwas kühler » : dimanche sera plus frais. Kühler est le comparatif de kühl.'),
  ],
});

// --- 11 · Visite guidée Berlin --------------------------------------------------------------------------------------------
ecoute({
  id: 'a2-x-ecout-11', title: 'Visite guidée : le Mur de Berlin', tags: ['thema:berlin', 'gram:praeteritum-modalverben-sein-haben'], difficulty: 3,
  minutes: 8, cle: 'stadtfuehrung', titreSon: 'Visite guidée à Berlin · Bernauer Straße', legende: 'Visite guidée à Berlin',
  situation: 'Un guide présente aux visiteurs un lieu de l’histoire de Berlin. Deux visiteurs posent des questions.',
  mots: ['die Mauer : le mur', 'geteilt : divisé', 'durften : avaient le droit (prétérit de dürfen)', 'die Gedenkstätte : le mémorial',
    'der Aussichtsturm : la tour d’observation'],
  script: [
    ['sprecher', 'So, liebe Gäste, jetzt stehen wir an der Bernauer Straße. Hier sehen Sie noch ein Stück von der Berliner Mauer. Von neunzehnhunderteinundsechzig bis neunzehnhundertneunundachtzig war die Stadt geteilt. Auf dieser Seite war West-Berlin, auf der anderen Seite Ost-Berlin.', 'Stadtführer'],
    ['frau2', 'Durften die Menschen aus Ost-Berlin nicht in den Westen fahren?', 'Besucherin'],
    ['sprecher', 'Nein, die meisten durften das nicht. Viele Familien konnten sich achtundzwanzig Jahre lang nicht besuchen. Die Häuser auf der Ostseite waren direkt an der Grenze. Manche Menschen sind aus den Fenstern in den Westen gesprungen.', 'Stadtführer'],
    ['mann3', 'Und wann ist die Mauer gefallen?', 'Besucher'],
    ['sprecher', 'Am neunten November neunzehnhundertneunundachtzig. In dieser Nacht haben die Menschen auf beiden Seiten zusammen gefeiert. Heute ist hier eine Gedenkstätte. Der Eintritt ist frei, und es gibt ein kleines Museum mit Fotos und Filmen.', 'Stadtführer'],
    ['frau2', 'Können wir auch auf den Turm dort gehen?', 'Besucherin'],
    ['sprecher', 'Ja, vom Aussichtsturm sieht man die alte Grenze sehr gut. Wir haben jetzt zwanzig Minuten Pause. Bitte seien Sie um halb elf wieder hier am Eingang. Dann fahren wir mit der U-Bahn weiter zum Alexanderplatz.', 'Stadtführer'],
  ],
  questions: [
    choice('q1', 'Wo ist die Gruppe gerade?', [['Am Alexanderplatz'], ['Im Museum am Bahnhof'], ['An der Bernauer Straße', true]],
      '« jetzt stehen wir an der Bernauer Straße » ; l’Alexanderplatz est la prochaine étape, après la pause.'),
    fill('q2', K.notizen, 'Die Stadt war von 1961 bis [[1]] geteilt. Die Mauer ist am [[2]]. November gefallen.',
      [['1989', 'neunzehnhundertneunundachtzig'], ['9', 'neunten', 'neun']],
      '« Von neunzehnhunderteinundsechzig bis neunzehnhundertneunundachtzig » : de 1961 à 1989. Le Mur tombe « am neunten November » : le 9 novembre 1989. Les années se disent par centaines : neunzehnhundert…'),
    richtigFalsch('q3', 'Die meisten Menschen aus Ost-Berlin durften in den Westen fahren.', 'falsch',
      '« Nein, die meisten durften das nicht. » Durften est le prétérit de dürfen : ils n’avaient pas le droit.'),
    choice('q4', 'Was gibt es heute an diesem Ort?', [['Eine Gedenkstätte mit einem kleinen Museum', true], ['Ein großes Kaufhaus mit einem Café'],
      ['Einen Park mit einem großen Spielplatz']],
      '« Heute ist hier eine Gedenkstätte … und es gibt ein kleines Museum mit Fotos und Filmen. »'),
    richtigFalsch('q5', 'Der Eintritt in die Gedenkstätte kostet nichts.', 'richtig', 'Le guide dit : « Der Eintritt ist frei. »'),
    choice('q6', 'Was macht die Gruppe nach der Pause?', [['Sie fährt mit der U-Bahn zum Alexanderplatz.', true], ['Sie sieht im Museum einen langen Film.'],
      ['Sie geht zusammen auf den Aussichtsturm.']],
      '« Bitte seien Sie um halb elf wieder hier am Eingang. Dann fahren wir mit der U-Bahn weiter zum Alexanderplatz. » La tour et le musée se visitent pendant la pause.'),
  ],
});

// --- 12 · Échanger une veste ----------------------------------------------------------------------------------------------
ecoute({
  id: 'a2-x-ecout-12', title: 'Échanger une veste', tags: ['thema:einkaufen', 'gram:adjektivendungen', 'gram:dieser-welcher-adjectif'], difficulty: 2,
  cle: 'jacke', titreSon: 'Au magasin de vêtements · échanger une veste', legende: 'Au magasin de vêtements',
  situation: 'Un client revient au magasin de vêtements avec une veste achetée la semaine dernière.',
  mots: ['umtauschen : échanger', 'eng : étroit, serré', 'der Kassenbon : le ticket de caisse', 'die Größe : la taille',
    'anprobieren : essayer'],
  script: [
    ['mann', 'Guten Tag. Ich habe letzte Woche diese Jacke hier gekauft. Ich möchte sie gern umtauschen.', 'Kunde'],
    ['frau3', 'Guten Tag. Was ist denn das Problem? Gefällt sie Ihnen nicht?', 'Verkäuferin'],
    ['mann', 'Doch, die Farbe gefällt mir sehr gut. Aber sie ist mir zu klein. Mit einem dicken Pullover ist sie zu eng.', 'Kunde'],
    ['frau3', 'Haben Sie den Kassenbon noch?', 'Verkäuferin'],
    ['mann', 'Ja, hier ist er.', 'Kunde'],
    ['frau3', 'Gut. Das ist Größe M. Welche Größe brauchen Sie?', 'Verkäuferin'],
    ['mann', 'Ich brauche L. Haben Sie die Jacke in L, auch in diesem dunklen Grün?', 'Kunde'],
    ['frau3', 'Moment, ich schaue nach. In Grün haben wir leider nur noch S und M. Aber in L haben wir sie in Dunkelblau und in Schwarz.', 'Verkäuferin'],
    ['mann', 'Hm. Die schwarze Jacke ist mir zu langweilig. Kann ich die blaue mal anprobieren?', 'Kunde'],
    ['frau3', 'Natürlich. Die Umkleidekabine ist dort hinten links.', 'Verkäuferin'],
    { pause: 1.5 },
    ['mann', 'Die blaue Jacke passt perfekt. Und sie ist sogar wärmer als die grüne, oder?', 'Kunde'],
    ['frau3', 'Ja, sie ist ein bisschen dicker. Sie kostet aber neunundachtzig Euro, also zehn Euro mehr.', 'Verkäuferin'],
    ['mann', 'Das ist in Ordnung. Ich nehme sie.', 'Kunde'],
  ],
  questions: [
    choice('q1', 'Warum möchte der Kunde die Jacke umtauschen?', [['Die Farbe gefällt ihm nicht.'], ['Sie ist kaputt.'], ['Sie ist ihm zu klein.', true]],
      '« Aber sie ist mir zu klein. » La couleur, au contraire, lui plaît : « Doch, die Farbe gefällt mir sehr gut. »'),
    richtigFalsch('q2', 'Der Kunde hat den Kassenbon nicht mehr.', 'falsch',
      'À la question « Haben Sie den Kassenbon noch? », il répond : « Ja, hier ist er. »'),
    choice('q3', 'In welchen Farben gibt es die Jacke in Größe L?', [['In Dunkelblau und Schwarz', true], ['In Dunkelgrün und Schwarz'], ['In Dunkelblau und Grün']],
      '« Aber in L haben wir sie in Dunkelblau und in Schwarz. » En vert, il ne reste que S et M.'),
    choice('q4', 'Welche Jacke nimmt der Kunde am Ende?', [['Die schwarze Jacke in L'], ['Die blaue Jacke in L', true], ['Die grüne Jacke in M']],
      'Il trouve la noire ennuyeuse, essaie la bleue : « Die blaue Jacke passt perfekt … Ich nehme sie. »'),
    fill('q5', K.notizen, 'Die blaue Jacke kostet [[1]] Euro.', [['89', 'neunundachtzig']],
      '« Sie kostet aber neunundachtzig Euro, also zehn Euro mehr » : neun-und-achtzig, 89 €. La veste verte coûtait donc 79 €.'),
    richtigFalsch('q6', 'Die blaue Jacke ist wärmer als die grüne.', 'richtig',
      'Le client demande « Und sie ist sogar wärmer als die grüne, oder? » et la vendeuse confirme : « Ja, sie ist ein bisschen dicker. » Comparatif : warm → wärmer als.'),
  ],
});

// --- Dictées ------------------------------------------------------------------------------------------------------------
const dictees = [
  {
    id: 'a2-x-ecout-13', title: 'Dictée : voyages, logement et santé', tags: ['thema:reisen', 'thema:wohnen', 'thema:gesundheit', 'gram:perfekt-haben-sein'],
    difficulty: 2, estimatedMinutes: 7,
    lesson: { description: paragraphes(K.diktat,
      'Six phrases sur les voyages, le logement et la santé. Écoutez chaque phrase autant de fois que nécessaire. '
        + 'Attention au Perfekt (avec haben ou sein), aux majuscules des noms et à la ponctuation.') },
    questions: [
      dictation('q1', 'Letzten Sommer sind wir mit dem Zug nach Wien gefahren.',
        'Fahren forme son Perfekt avec sein : wir sind … gefahren. Letzten Sommer en tête : le verbe sind reste en 2e position, avant le sujet.', 'sprecherin'),
      dictation('q2', 'Ich habe seit gestern Kopfschmerzen und muss zum Arzt.',
        'Seit + moment : depuis hier. Kopfschmerzen est un nom composé au pluriel, en un mot. Zum Arzt = zu dem Arzt.', 'mann'),
      dictation('q3', 'Die neue Wohnung ist größer, aber leider auch teurer.',
        'Comparatifs : groß → größer (avec ö), teuer → teurer (le e de -euer disparaît). Virgule devant aber.', 'frau2'),
      dictation('q4', 'Kannst du mir bitte am Samstag beim Umzug helfen?',
        'Helfen se construit avec le datif : mir. Beim = bei dem. Question fermée : le verbe kannst en premier, l’infinitif helfen à la fin.', 'sprecher'),
      dictation('q5', 'Stell die Lampe bitte auf den kleinen Tisch im Wohnzimmer.',
        'Stellen indique un mouvement : auf + accusatif, auf den kleinen Tisch. Im Wohnzimmer (datif) dit où se trouve la table. Impératif avec du : Stell !', 'frau'),
      dictation('q6', 'Wir haben im Hotel gefrühstückt und sind dann ans Meer gegangen.',
        'Frühstücken prend haben (wir haben gefrühstückt), gehen prend sein (wir sind gegangen). Ans = an das : mouvement vers la mer.', 'mann2'),
    ],
  },
  {
    id: 'a2-x-ecout-14', title: 'Dictée : relier ses idées, travail et démarches', tags: ['thema:arbeit', 'thema:demarches', 'thema:connecteurs',
      'gram:weil-dass-verbe-final'],
    difficulty: 3, estimatedMinutes: 7,
    lesson: { description: paragraphes(K.diktat,
      'Six phrases pour donner une raison, un avis ou faire une demande polie. Écoutez chaque phrase autant de fois que nécessaire. '
        + 'Attention à la place du verbe après weil, dass et les mots interrogatifs, et aux virgules devant ces subordonnées.') },
    questions: [
      dictation('q1', 'Ich kann heute nicht kommen, weil mein Sohn krank ist.',
        'Après weil, le verbe conjugué va à la fin : weil mein Sohn krank ist. Une virgule sépare la principale de la subordonnée.', 'sprecherin'),
      dictation('q2', 'Ich glaube, dass der Termin am Dienstag besser passt.',
        'Dass avec deux s ; le verbe passt va à la fin. Besser est le comparatif de gut.', 'sprecher'),
      dictation('q3', 'Wissen Sie, wann das Bürgeramt am Freitag geöffnet ist?',
        'Question indirecte : après wann, le verbe ist va à la fin. Bürgeramt prend un ü ; geöffnet un ö.', 'frau3'),
      dictation('q4', 'Es regnet, trotzdem fahre ich mit dem Fahrrad zur Arbeit.',
        'Trotzdem occupe la 1re place de la proposition : le verbe fahre suit directement, puis le sujet ich.', 'mann3'),
      dictation('q5', 'Ich interessiere mich sehr für Musik und Theater.',
        'Sich interessieren für + accusatif : s’intéresser à. Theater s’écrit avec th.', 'frau'),
      dictation('q6', 'Könnten Sie mir bitte die Rechnung per E-Mail schicken?',
        'Könnten Sie… : demande polie au subjonctif II, avec ö. E-Mail s’écrit avec un trait d’union et deux majuscules.', 'sprecher'),
    ],
  },
];

export default {
  type: 'ecout',
  objective: 'Comprendre des annonces, des messages, des dialogues du quotidien et du travail et de courtes émissions de radio (30 à 90 '
    + 'secondes) : informations essentielles, détails chiffrés, opinions et raisons, ordre des événements ; écrire sous la dictée des '
    + 'phrases du niveau A2 (Perfekt, subordonnées, comparatifs).',
  series: [...ecoutes.map((item) => item.series), ...dictees],
  media: ecoutes.map((item) => item.media),
};

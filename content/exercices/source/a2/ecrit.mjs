// Banque A2 · production écrite (lot R6) : huit courriels et invitations de 40 à 60 mots corrigés sur grille, du message
// amical au courriel formel (raconter, inviter, répondre, se renseigner, réserver, s’excuser, réclamer, conseiller).
import { GRILLES, adapte, image, lignes, paragraphes, support } from '../../lib.mjs';

/** Description d’une tâche : situation, document éventuel, points à traiter, phrases et connecteurs utiles. */
const tache = ({ situation, document = null, points, phrases }) => paragraphes(
  situation,
  document,
  lignes('À FAIRE', ...points.map((point) => `• ${point}`)),
  lignes('PHRASES UTILES', ...phrases.map((phrase) => `• ${phrase}`)),
);

export default {
  type: 'ecrit',
  objective: 'Écrire des courriels et des invitations de 40 à 60 mots au niveau A2 : raconter au passé, inviter, répondre, '
    + 'se renseigner, réserver, s’excuser, réclamer et conseiller, en reliant ses idées et en respectant le registre.',
  series: [
    {
      id: 'a2-x-ecrit-01', kind: 'mission', title: 'Raconter son week-end à une amie', tags: ['thema:beziehungen', 'gram:perfekt-haben-sein'],
      difficulty: 1, estimatedMinutes: 15,
      lesson: { description: tache({
        situation: 'Vous avez passé le week-end à la montagne avec votre frère. Votre amie Clara vous écrit. Vous lui répondez par courriel.',
        document: lignes('LE MESSAGE DE CLARA', 'Hallo! Wie geht’s dir? Du warst am Wochenende mit deinem Bruder in den Bergen, oder? '
          + 'Wie war’s? Erzähl mal! Ich bin ab Montag wieder in der Stadt. Liebe Grüße, Clara'),
        points: ['Dites comment vous êtes partis et quand.', 'Racontez deux choses que vous avez faites.',
          'Dites ce qui était bien et ce qui était moins bien.', 'Proposez à Clara un jour pour vous voir.'],
        phrases: ['Liebe Clara, danke für deine Nachricht!', 'Wir sind am Freitagabend mit dem Zug nach Garmisch gefahren.',
          'Am Samstag sind wir sechs Stunden gewandert, und am Abend haben wir gegrillt.',
          'Das Wetter war super, aber die Hütte war ein bisschen laut.', 'Zuerst … dann … danach … am Ende …',
          'Hast du am Mittwoch Zeit? Dann erzähle ich dir alles. Liebe Grüße, …'],
      }) },
      mission: {
        oral: null,
        written: { prompt: 'Écrivez à Clara un courriel de 40 à 60 mots : le voyage, deux activités, un point positif et un point '
          + 'négatif, et une proposition de rendez-vous.', maxChars: 900, minWords: 40 },
        checklist: ['Je commence par « Liebe Clara, » et je termine par une salutation.',
          'Je raconte deux activités au Perfekt, avec le participe à la fin de la phrase.',
          'Avec les verbes de déplacement, j’emploie « sein » : wir sind gefahren, wir sind gewandert.',
          'Je relie mes phrases avec zuerst, dann, aber.', 'Je propose un jour pour nous voir.'],
        criteria: adapte(GRILLES.a2.ecrit, {
          aufgabe: 'Tâche : le voyage, deux activités, un point positif et un point négatif, proposition de rendez-vous ; registre « du »' }),
      },
    },
    {
      id: 'a2-x-ecrit-02', kind: 'mission', title: 'Inviter des collègues dans son nouveau logement', tags: ['thema:wohnen', 'gram:itineraire-datif'],
      difficulty: 2, estimatedMinutes: 18,
      lesson: { description: tache({
        situation: 'Vous avez emménagé dans un nouvel appartement et vous faites une fête samedi 21 septembre, à partir de 18 heures. '
          + 'Vous invitez vos collègues par courriel. Ils ne connaissent pas votre quartier : vous expliquez le chemin depuis la gare '
          + 'centrale.',
        document: lignes('LE TRAJET', '• Hauptbahnhof : tramway (Straßenbahn) ligne 4, direction Zoo, quatre arrêts',
          '• Arrêt Rosenplatz : à pied, traverser le pont, puis la deuxième rue à gauche', '• Lindenweg 8, troisième étage'),
        points: ['Dites pourquoi vous faites une fête et invitez vos collègues.', 'Donnez le jour, la date et l’heure.',
          'Expliquez le chemin depuis la gare.', 'Dites ce que vous préparez et ce qu’ils peuvent apporter.',
          'Demandez une réponse avant une date.'],
        phrases: ['Liebe Kolleginnen und Kollegen,', 'Ich bin umgezogen und möchte meine neue Wohnung mit euch feiern.',
          'Die Party ist am Samstag, dem 21. September, ab 18 Uhr.',
          'Nehmt am Hauptbahnhof die Straßenbahn Linie 4 bis zur Haltestelle Rosenplatz.',
          'Geht dann über die Brücke und nehmt die zweite Straße links.',
          'Ich mache Salate und Getränke, bringt gern einen Nachtisch mit.', 'Sagt mir bitte bis Mittwoch Bescheid, ob ihr kommt.',
          'Ich freue mich auf euch!'],
      }) },
      placements: [support('a2-x-ecrit-02-weg', { caption: 'Le trajet de la gare à votre logement' })],
      mission: {
        oral: null,
        written: { prompt: 'Écrivez à vos collègues une invitation de 40 à 60 mots : l’occasion, le jour et l’heure, le chemin depuis '
          + 'la gare, ce que chacun apporte, et une réponse demandée avant une date.', maxChars: 1000, minWords: 40 },
        checklist: ['Je donne l’occasion, le jour, la date et l’heure.', 'J’explique le chemin en deux ou trois étapes (bis zur, über die, links).',
          'Avec « ihr », j’écris nehmt, geht, bringt, sagt.', 'Je demande une réponse avant une date précise.',
          'Je commence par une formule d’appel et je termine par une formule finale.'],
        criteria: adapte(GRILLES.a2.ecrit, {
          aufgabe: 'Tâche : occasion, date et heure, chemin depuis la gare, ce qu’il faut apporter, réponse demandée ; registre « ihr »' }),
      },
    },
    {
      id: 'a2-x-ecrit-03', kind: 'mission', title: 'Répondre à l’invitation d’une collègue', tags: ['thema:arbeit', 'gram:weil-dass-verbe-final'],
      difficulty: 1, estimatedMinutes: 15,
      lesson: { description: tache({
        situation: 'Votre collègue Sabine organise une fête d’été pour l’équipe. Vous venez avec plaisir, mais vous arriverez plus '
          + 'tard. Vous lui répondez par courriel.',
        document: lignes('L’INVITATION DE SABINE', 'Liebe alle, am Freitag, dem 12. Juli, grillen wir ab 17 Uhr im Garten hinter dem Büro. '
          + 'Die Getränke bezahlt die Firma. Wer kann einen Salat oder einen Kuchen mitbringen? Bitte antwortet mir bis Montag. Sabine'),
        points: ['Remerciez et acceptez l’invitation.', 'Dites à quelle heure vous arrivez et pourquoi.', 'Dites ce que vous apportez.',
          'Posez une question (venir avec un membre de votre famille, se garer…).'],
        phrases: ['Liebe Sabine, vielen Dank für die Einladung! Ich komme sehr gern.',
          'Ich komme aber erst um 18 Uhr, weil ich bis halb sechs einen Termin habe.', 'Ich bringe einen Nudelsalat mit.',
          'Darf ich meinen Sohn mitbringen? Er ist zehn Jahre alt.', 'Gibt es dort Parkplätze?', 'Bis Freitag! Viele Grüße, …'],
      }) },
      placements: [support('a2-x-ecrit-03-einladung', { caption: 'L’invitation de Sabine' })],
      mission: {
        oral: null,
        written: { prompt: 'Répondez à Sabine par un courriel de 40 à 60 mots : remerciez, acceptez, dites quand vous arrivez et '
          + 'pourquoi, ce que vous apportez, puis posez une question.', maxChars: 900, minWords: 40 },
        checklist: ['Je remercie et j’accepte l’invitation.', 'J’explique mon retard avec « weil » et le verbe à la fin de la phrase.',
          'Je dis ce que j’apporte.', 'Je pose une question claire.', 'Je termine par une formule finale.'],
        criteria: adapte(GRILLES.a2.ecrit, {
          aufgabe: 'Tâche : remerciement, acceptation, heure d’arrivée et raison, ce que vous apportez, une question ; registre « du »' }),
      },
    },
    {
      id: 'a2-x-ecrit-04', kind: 'mission', title: 'Se renseigner sur un atelier photo', tags: ['thema:verbes-prepositions', 'gram:question-indirecte'],
      difficulty: 2, estimatedMinutes: 18,
      lesson: { description: tache({
        situation: 'Le centre culturel de votre ville propose un atelier de photo le samedi. Il vous intéresse, mais l’annonce ne dit '
          + 'pas tout, et vous êtes en vacances le jour du premier cours. Vous écrivez à la responsable, Frau Albrecht.',
        document: lignes('L’ANNONCE', 'Fotokurs für Anfängerinnen und Anfänger · Kulturzentrum am Markt',
          'ab 5. Oktober, samstags von 10 bis 13 Uhr, sechs Termine', 'Anmeldung und Fragen: Frau Albrecht'),
        points: ['Présentez-vous et dites pourquoi l’atelier vous intéresse.', 'Demandez le prix.',
          'Demandez si vous avez besoin de votre propre appareil photo.', 'Expliquez votre absence le 5 octobre et demandez si vous '
          + 'pouvez commencer une semaine plus tard.'],
        phrases: ['Sehr geehrte Frau Albrecht,', 'ich habe Ihre Anzeige gelesen und interessiere mich sehr für den Fotokurs.',
          'Ich fotografiere gern, aber bis jetzt nur mit dem Handy.', 'Könnten Sie mir bitte sagen, wie viel der Kurs kostet?',
          'Ich möchte auch wissen, ob ich eine eigene Kamera brauche.',
          'Am 5. Oktober bin ich leider im Urlaub. Kann ich auch eine Woche später anfangen?',
          'Vielen Dank für Ihre Antwort. Mit freundlichen Grüßen'],
      }) },
      placements: [support('a2-x-ecrit-04-anzeige', { caption: 'L’annonce du centre culturel' })],
      mission: {
        oral: null,
        written: { prompt: 'Écrivez à Frau Albrecht un courriel de 40 à 60 mots : présentez-vous et dites ce qui vous intéresse, puis '
          + 'posez vos trois questions (prix, appareil photo, début plus tard).', maxChars: 1000, minWords: 40 },
        checklist: ['J’écris « Sehr geehrte Frau Albrecht, » et je termine par « Mit freundlichen Grüßen ».',
          'J’emploie « sich interessieren für » pour dire ce qui m’intéresse.',
          'Je pose au moins deux questions indirectes (ob, wie viel, wann) avec le verbe à la fin.',
          'J’explique pourquoi je ne suis pas là le 5 octobre.', 'J’emploie « Sie » et « Ihr » partout.'],
        criteria: adapte(GRILLES.a2.ecrit, {
          aufgabe: 'Tâche : présentation et intérêt, trois demandes d’information (prix, matériel, début), formules formelles ; registre « Sie »' }),
      },
    },
    {
      id: 'a2-x-ecrit-05', kind: 'mission', title: 'Réserver une chambre pour la famille', tags: ['thema:reisen', 'gram:demande-polie-koennte-waere'],
      difficulty: 2, estimatedMinutes: 18,
      lesson: { description: tache({
        situation: 'Du 3 au 7 août, vous partez au bord de la mer Baltique avec votre famille : deux adultes et deux enfants de 6 et '
          + '10 ans. Vous avez trouvé la pension « Haus Seeblick » sur Internet. Vous écrivez pour réserver.',
        points: ['Donnez les dates et le nombre de personnes.', 'Dites quelle chambre vous voulez.',
          'Posez deux questions (petit-déjeuner, location de vélos, parking…).', 'Demandez le prix et une confirmation.'],
        phrases: ['Sehr geehrte Damen und Herren,', 'ich möchte vom 3. bis 7. August ein Familienzimmer für zwei Erwachsene und zwei Kinder reservieren.',
          'Hätten Sie ein Zimmer mit Balkon?', 'Könnten Sie mir sagen, ab wann es Frühstück gibt?',
          'Kann man bei Ihnen Fahrräder leihen?', 'Wie viel kostet das Zimmer pro Nacht?',
          'Ich freue mich auf Ihre Antwort. Mit freundlichen Grüßen'],
      }) },
      mission: {
        oral: null,
        written: { prompt: 'Écrivez à la pension un courriel de 40 à 60 mots : dates, personnes, chambre souhaitée, deux questions, '
          + 'puis le prix et une confirmation.', maxChars: 1000, minWords: 40 },
        checklist: ['Je donne les dates et le nombre de personnes.', 'Je fais mes demandes avec « Hätten Sie … ? » ou « Könnten Sie … ? ».',
          'Je pose deux questions précises.', 'Je demande le prix et une confirmation.',
          'J’emploie des formules formelles au début et à la fin.'],
        criteria: adapte(GRILLES.a2.ecrit, {
          aufgabe: 'Tâche : dates, personnes, chambre souhaitée, deux questions, prix et confirmation ; formules et registre formels' }),
      },
    },
    {
      id: 'a2-x-ecrit-06', kind: 'mission', title: 'Prévenir son équipe après une blessure', tags: ['thema:gesundheit', 'gram:modaux-muessen-sollen-duerfen'],
      difficulty: 2, estimatedMinutes: 15,
      lesson: { description: tache({
        situation: 'Vous jouez au basket dans une équipe de loisir. Mardi, à l’entraînement, vous vous êtes fait mal au pied. Le '
          + 'médecin a dit : pas de sport pendant trois semaines, du repos et de la glace. Samedi, l’équipe a un match important. '
          + 'Vous écrivez au groupe de l’équipe.',
        points: ['Racontez ce qui s’est passé.', 'Dites ce que le médecin a conseillé.', 'Expliquez que vous ne pouvez pas jouer samedi.',
          'Proposez de l’aide d’une autre façon et souhaitez bonne chance.'],
        phrases: ['Hallo Leute, leider habe ich schlechte Nachrichten.', 'Beim Training am Dienstag bin ich falsch gelandet, jetzt tut mir der Fuß weh.',
          'Ich war gestern beim Arzt. Er sagt, ich darf drei Wochen keinen Sport machen.', 'Ich soll den Fuß kühlen und viel liegen.',
          'Deshalb kann ich am Samstag leider nicht spielen.', 'Aber ich komme zum Spiel und fahre gern zwei von euch mit dem Auto.',
          'Viel Glück! Eure Lina / Euer Tom'],
      }) },
      mission: {
        oral: null,
        written: { prompt: 'Écrivez au groupe de l’équipe un message de 40 à 60 mots : ce qui s’est passé, les conseils du médecin, '
          + 'votre absence samedi, une proposition d’aide et un encouragement.', maxChars: 900, minWords: 40 },
        checklist: ['Je raconte ce qui s’est passé au Perfekt.', 'Je rapporte les conseils du médecin avec « ich soll » et « ich darf nicht / keinen ».',
          'Après « deshalb », le verbe vient tout de suite : « Deshalb kann ich … ».', 'Je propose mon aide et je souhaite bonne chance.'],
        criteria: adapte(GRILLES.a2.ecrit, {
          aufgabe: 'Tâche : ce qui s’est passé, conseils du médecin, absence au match, proposition d’aide, encouragement ; registre « ihr »' }),
      },
    },
    {
      id: 'a2-x-ecrit-07', kind: 'mission', title: 'Réclamer un colis jamais reçu', tags: ['thema:einkaufen', 'gram:connecteurs-weil-denn-deshalb-trotzdem'],
      difficulty: 3, estimatedMinutes: 20,
      lesson: { description: tache({
        situation: 'Le 2 mars, vous avez commandé une lampe de bureau sur une boutique en ligne. Sur le site, on lit « livré le 14 mars », '
          + 'mais vous n’avez rien reçu : le colis n’est ni dans votre boîte aux lettres ni chez vos voisins. Vous écrivez au service client.',
        document: lignes('LA CONFIRMATION DE COMMANDE', 'Bestellnummer: 48-2231 · bestellt am 2. März',
          'Artikel: Schreibtischlampe, weiß · Preis: 39,90 €', 'Status: zugestellt am 14. März'),
        points: ['Donnez la date, le numéro et l’article de la commande.', 'Expliquez le problème.', 'Dites ce que vous avez déjà fait.',
          'Dites ce que vous demandez : un nouvel envoi ou le remboursement.'],
        phrases: ['Sehr geehrte Damen und Herren,', 'am 2. März habe ich bei Ihnen eine Schreibtischlampe bestellt (Bestellnummer 48-2231).',
          'Auf Ihrer Internetseite steht „zugestellt am 14. März“, aber ich habe das Paket nicht bekommen.',
          'Ich habe meine Nachbarn gefragt. Trotzdem habe ich das Paket nicht gefunden.',
          'Könnten Sie mir die Lampe bitte noch einmal schicken? Sonst möchte ich mein Geld zurück.',
          'Bitte antworten Sie mir bis Freitag. Mit freundlichen Grüßen'],
      }) },
      placements: [support('a2-x-ecrit-07-bestellung', { caption: 'La confirmation de commande' })],
      mission: {
        oral: null,
        written: { prompt: 'Écrivez au service client un courriel de 40 à 60 mots : la commande (date, numéro, article), le problème, '
          + 'ce que vous avez fait, et la solution que vous demandez.', maxChars: 1000, minWords: 40 },
        checklist: ['Je donne la date, le numéro de commande et l’article.', 'J’explique le problème avec « aber ».',
          'J’emploie « trotzdem » ou « deshalb » avec le verbe juste après.', 'Je demande une solution claire et je donne un délai.',
          'Je commence et je termine par des formules formelles.'],
        criteria: adapte(GRILLES.a2.ecrit, {
          aufgabe: 'Tâche : commande (date, numéro, article), problème, démarches faites, solution demandée ; formules formelles' }),
      },
    },
    {
      id: 'a2-x-ecrit-08', kind: 'mission', title: 'Conseiller une amie qui visite Berlin', tags: ['thema:berlin', 'gram:comparatif-superlatif'],
      difficulty: 3, estimatedMinutes: 20,
      lesson: { description: tache({
        situation: 'Vous habitez à Berlin. Votre amie Sofia, de Lyon, vient trois jours en mai et vous demande des conseils.',
        document: lignes('LE MESSAGE DE SOFIA', 'Hallo! Ich komme im Mai für drei Tage nach Berlin. Was soll ich unbedingt sehen? '
          + 'Und wie komme ich am besten vom Flughafen in die Stadt? Hast du auch mal Zeit für mich? Liebe Grüße, Sofia'),
        points: ['Dites votre joie de la voir.', 'Conseillez deux lieux et dites pourquoi.', 'Expliquez comment aller de l’aéroport en ville.',
          'Proposez un moment et une activité ensemble.'],
        phrases: ['Liebe Sofia, wie schön, dass du nach Berlin kommst!', 'Du musst unbedingt auf den Fernsehturm gehen: Dort ist die Aussicht am schönsten.',
          'Die Museumsinsel finde ich noch interessanter als …', 'Vom Flughafen nimmst du am besten den Zug. Er ist schneller und billiger als ein Taxi.',
          'Am Samstag habe ich Zeit: Wir könnten zusammen an der Spree spazieren gehen.', 'Ich freue mich auf dich! Liebe Grüße, …'],
      }) },
      mission: {
        oral: null,
        written: { prompt: 'Répondez à Sofia par un courriel de 40 à 60 mots : deux lieux conseillés avec une raison, le trajet depuis '
          + 'l’aéroport et une proposition pour vous voir.', maxChars: 900, minWords: 40 },
        checklist: ['Je conseille deux lieux et je donne une raison pour chacun.', 'J’emploie un comparatif (schneller als) et un superlatif (am schönsten).',
          'J’explique le trajet depuis l’aéroport.', 'Je propose un jour et une activité.', 'Je commence et je termine par une salutation amicale.'],
        criteria: adapte(GRILLES.a2.ecrit, {
          aufgabe: 'Tâche : deux lieux conseillés avec une raison, trajet depuis l’aéroport, proposition de rencontre ; registre « du »' }),
      },
    },
  ],
  media: [
    image('a2-x-ecrit-02-weg', 'Le trajet de la gare au Lindenweg', 'Un trajet en trois étapes : de la gare centrale, tramway ligne 4 '
      + 'jusqu’à l’arrêt Rosenplatz (quatre arrêts), puis cinq minutes à pied jusqu’au Lindenweg 8 : traverser le pont, deuxième rue à gauche.', {
      layout: 'route', title: 'Vom Hauptbahnhof zum Lindenweg 8',
      steps: [{ icon: 'train-front', label: 'Hauptbahnhof' }, { icon: 'tram-front', label: 'Rosenplatz', sub: 'vier Stationen' },
        { icon: 'house', label: 'Lindenweg 8', sub: 'dritter Stock' }],
      links: [{ icon: 'tram-front', label: 'Linie 4' }, { icon: 'footprints', label: '5 Minuten' }],
      note: 'Über die Brücke, dann die zweite Straße links', noteIcon: 'map-pin',
    }),
    image('a2-x-ecrit-03-einladung', 'Invitation à la fête d’été de l’équipe', 'Une invitation de Sabine : fête d’été de l’équipe le '
      + 'vendredi 12 juillet à partir de 17 heures dans le jardin derrière le bureau ; salade ou gâteau à apporter, réponse avant lundi.', {
      layout: 'document', title: 'Sommerfest unseres Teams', subtitle: 'Einladung von Sabine', icon: 'party-popper',
      lines: [{ text: 'Freitag, 12. Juli, ab 17 Uhr', icon: 'calendar' }, { text: 'Im Garten hinter dem Büro', icon: 'map-pin' },
        { text: 'Getränke bezahlt die Firma', icon: 'cup-soda' }, { text: 'Wer bringt einen Salat oder einen Kuchen mit?', icon: 'salad' },
        { text: 'Bitte antwortet bis Montag!', icon: 'mail' }],
    }),
    image('a2-x-ecrit-04-anzeige', 'Annonce de l’atelier photo', 'Une annonce du centre culturel : cours de photo pour débutants à partir '
      + 'du 5 octobre, le samedi de 10 h à 13 h, six séances ; inscription et questions auprès de Frau Albrecht. Le prix n’est pas indiqué.', {
      layout: 'document', title: 'Fotokurs für Anfängerinnen und Anfänger', subtitle: 'Kulturzentrum am Markt', icon: 'camera',
      lines: [{ text: 'ab 5. Oktober', icon: 'calendar' }, { text: 'samstags, 10 bis 13 Uhr · sechs Termine', icon: 'clock' },
        { text: 'Anmeldung und Fragen: Frau Albrecht', icon: 'mail' }],
    }),
    image('a2-x-ecrit-07-bestellung', 'Confirmation de commande', 'Une confirmation de commande : numéro 48-2231, commandé le 2 mars, '
      + 'lampe de bureau blanche à 39,90 euros, statut « livré le 14 mars ».', {
      layout: 'document', title: 'Ihre Bestellung', subtitle: 'Bestellnummer 48-2231', icon: 'package-check',
      rows: [['Bestellt am', '2. März'], ['Artikel', 'Schreibtischlampe, weiß'], ['Preis', '39,90 €'], ['Status', 'zugestellt am 14. März']],
    }),
  ],
};

// Banque A1 · production écrite (lot R6) : six tâches corrigées sur grille (formulaire, message, carte, invitation, mot,
// courriel court), d’environ 30 mots, au présent, avec le lexique et la grammaire du cours A1.
import { GRILLES, adapte, image, lignes, paragraphes, support } from '../../lib.mjs';

/** Description d’une tâche : situation, document éventuel, points à traiter et phrases utiles. */
const tache = ({ situation, document = null, points, phrases }) => paragraphes(
  situation,
  document,
  lignes('À FAIRE', ...points.map((point) => `• ${point}`)),
  lignes('PHRASES UTILES', ...phrases.map((phrase) => `• ${phrase}`)),
);

export default {
  type: 'ecrit',
  objective: 'Écrire de courts textes du quotidien au niveau A1 : remplir une fiche, prévenir d’un retard, écrire une carte, '
    + 'inviter, demander un service, commander par courriel (environ 30 mots).',
  series: [
    {
      id: 'a1-x-ecrit-01', kind: 'mission', title: 'Remplir une fiche d’inscription', tags: ['thema:zahlen', 'gram:heissen-kommen-sein'],
      difficulty: 1, estimatedMinutes: 10,
      lesson: { description: tache({
        situation: 'Vous vous inscrivez à un cours d’allemand du soir à l’école de langues Lindenhof. À l’accueil, on vous donne '
          + 'une fiche d’inscription. Vous la remplissez pour vous ; vous pouvez inventer l’adresse et le numéro de téléphone.',
        document: lignes('LA FICHE',
          '• Familienname (nom de famille) · Vorname (prénom)',
          '• Herkunftsland (pays d’origine) · Sprachen (langues)',
          '• Straße und Hausnummer · Postleitzahl und Stadt (adresse)',
          '• Telefonnummer · E-Mail-Adresse',
          '• Kurstag : Montag oder Mittwoch? (jour du cours)',
          '• Warum lernen Sie Deutsch? (pourquoi apprenez-vous l’allemand ?)'),
        points: ['Recopiez chaque rubrique, puis complétez-la : « Vorname: Amina ».',
          'Choisissez un jour pour le cours.',
          'Répondez à la dernière question en deux phrases complètes.'],
        phrases: ['Herkunftsland: Marokko · Sprachen: Arabisch, Französisch, ein bisschen Deutsch',
          'Ich brauche Deutsch für die Arbeit.', 'Ich möchte in Deutschland studieren.',
          'Ich wohne jetzt in Köln. Meine Familie wohnt auch hier.'],
      }) },
      placements: [support('a1-x-ecrit-01-anmeldung', { caption: 'La fiche d’inscription de l’école de langues' })],
      mission: {
        oral: null,
        written: { prompt: 'Remplissez la fiche pour vous : recopiez chaque rubrique et complétez-la (une rubrique par ligne). '
          + 'Choisissez le jour du cours, puis répondez à la question « Warum lernen Sie Deutsch? » en deux phrases.',
        maxChars: 600, minWords: 15 },
        checklist: ['J’ai rempli toutes les rubriques, sans en oublier une.',
          'J’ai relu les nombres : numéro de rue, code postal, téléphone.',
          'Ma réponse à « Warum lernen Sie Deutsch? » a deux phrases avec le verbe en deuxième position.',
          'Les noms allemands commencent par une majuscule : Deutsch, Arbeit, Familie.'],
        criteria: adapte(GRILLES.a1.ecrit, {
          aufgabe: 'Tâche : toutes les rubriques remplies avec des informations claires, jour du cours choisi, deux phrases sur vos raisons d’apprendre l’allemand' }),
      },
    },
    {
      id: 'a1-x-ecrit-02', kind: 'mission', title: 'Prévenir un ami d’un retard', tags: ['thema:alltag', 'gram:praepositionen-zeit'],
      difficulty: 1, estimatedMinutes: 10,
      lesson: { description: tache({
        situation: 'Vous avez rendez-vous avec votre ami Paul devant le cinéma à 18 h 45. Le film commence à 19 h 15. Vous êtes '
          + 'encore à l’arrêt de bus : le bus ne vient pas. Paul vous écrit.',
        document: lignes('LE MESSAGE DE PAUL', 'Hallo! Ich bin schon am Kino. Wo bist du? Der Film beginnt um Viertel nach sieben.'),
        points: ['Excusez-vous et dites où vous êtes.', 'Expliquez le problème.', 'Donnez l’heure de votre arrivée.',
          'Demandez à Paul d’acheter les billets et dites que vous payez après.'],
        phrases: ['Tut mir leid! / Entschuldigung!', 'Ich bin noch an der Haltestelle. Der Bus kommt nicht.',
          'Ich komme um zehn nach sieben. / Ich bin um 19.10 Uhr da.', 'Kannst du bitte zwei Karten kaufen? Ich bezahle dann.',
          'Bis gleich!'],
      }) },
      placements: [support('a1-x-ecrit-02-paul', { caption: 'Le message de Paul' })],
      mission: {
        oral: null,
        written: { prompt: 'Répondez à Paul par un message d’environ 30 mots : excusez-vous, dites où vous êtes et pourquoi vous êtes '
          + 'en retard, donnez l’heure de votre arrivée, puis demandez-lui d’acheter les billets.', maxChars: 600, minWords: 20 },
        checklist: ['Je m’excuse et je dis où je suis.', 'J’explique pourquoi je suis en retard.',
          'Je donne une heure d’arrivée avant le début du film.', 'Je demande à Paul d’acheter les billets avec « Kannst du bitte … ? ».'],
        criteria: adapte(GRILLES.a1.ecrit, {
          aufgabe: 'Tâche : excuse, lieu et raison du retard, heure d’arrivée, demande d’acheter les billets, formule finale' }),
      },
    },
    {
      id: 'a1-x-ecrit-03', kind: 'mission', title: 'Écrire une carte postale de Hambourg', tags: ['thema:freizeit', 'thema:transports'],
      difficulty: 2, estimatedMinutes: 12,
      lesson: { description: tache({
        situation: 'Vous passez le week-end chez votre amie Lea à Hambourg. Vous écrivez une carte postale à votre collègue Jonas.',
        points: ['Dites où vous êtes et chez qui.', 'Parlez du temps qu’il fait.', 'Racontez deux choses que vous faites (au présent).',
          'Dites quand vous rentrez et quand vous êtes de nouveau au travail.'],
        phrases: ['Lieber Jonas, … / Viele Grüße aus Hamburg!', 'Ich bin bei meiner Freundin Lea in Hamburg.',
          'Das Wetter ist super, die Sonne scheint. / Es regnet, aber es ist schön.',
          'Wir gehen am Hafen (le port) spazieren. Heute Abend essen wir Fisch.',
          'Am Sonntag fahre ich mit dem Zug nach Hause. Am Montag bin ich wieder im Büro.'],
      }) },
      mission: {
        oral: null,
        written: { prompt: 'Écrivez une carte postale d’environ 30 mots à Jonas : où vous êtes et avec qui, le temps, deux activités, '
          + 'votre retour. N’oubliez pas la formule d’appel et la formule finale.', maxChars: 700, minWords: 25 },
        checklist: ['Je commence par « Lieber Jonas, » et je termine par « Viele Grüße » et mon prénom.',
          'Je dis où je suis, avec qui et quel temps il fait.', 'Je raconte deux activités au présent.',
          'Je dis quand je rentre ; dans « Am Sonntag fahre ich … », le verbe est en deuxième position.'],
        criteria: adapte(GRILLES.a1.ecrit, {
          aufgabe: 'Tâche : lieu et personne, temps qu’il fait, deux activités, date du retour, formule d’appel et formule finale' }),
      },
    },
    {
      id: 'a1-x-ecrit-04', kind: 'mission', title: 'Inviter à son anniversaire', tags: ['thema:familie', 'gram:praepositionen-zeit'],
      difficulty: 2, estimatedMinutes: 12,
      lesson: { description: tache({
        situation: 'Samedi 14 juin, vous fêtez votre anniversaire chez vous. Vous invitez les personnes de votre cours d’allemand '
          + 'par un message au groupe.',
        points: ['Dites ce que vous fêtez (et votre âge, si vous voulez).', 'Donnez le jour, la date, l’heure et l’adresse.',
          'Demandez à chacun d’apporter quelque chose.', 'Demandez une réponse avant une date.'],
        phrases: ['Liebe Freunde, / Hallo zusammen,', 'Ich habe am Samstag Geburtstag und ich mache eine Party. Ich werde 30!',
          'Die Party ist am Samstag, 14. Juni, um 19 Uhr bei mir: Gartenstraße 12.',
          'Bringt bitte etwas zu trinken oder einen Salat mit.', 'Kommt ihr? Bitte antwortet bis Mittwoch. Viele Grüße, …'],
      }) },
      mission: {
        oral: null,
        written: { prompt: 'Écrivez une invitation d’environ 30 mots au groupe : la fête, le jour et l’heure, l’adresse, ce que '
          + 'chacun apporte, et une réponse demandée avant une date.', maxChars: 700, minWords: 25 },
        checklist: ['Je salue le groupe et je termine par une formule finale.', 'Je donne le jour, la date, l’heure et l’adresse.',
          'Avec « ihr », j’écris « kommt », « bringt » et « antwortet ».', 'Je demande une réponse avant une date précise.'],
        criteria: adapte(GRILLES.a1.ecrit, {
          aufgabe: 'Tâche : occasion, jour, date, heure, adresse, ce qu’il faut apporter, réponse demandée, salutation et formule finale' }),
      },
    },
    {
      id: 'a1-x-ecrit-05', kind: 'mission', title: 'Demander un service à une voisine', tags: ['thema:stadt', 'gram:koennen-wollen'],
      difficulty: 2, estimatedMinutes: 12,
      lesson: { description: tache({
        situation: 'Vous partez du vendredi au dimanche chez vos parents. Samedi, un colis (das Paket) arrive pour vous. Vous écrivez '
          + 'un mot à votre voisine, Frau Yilmaz. Vous ne la connaissez pas bien : vous écrivez avec « Sie ».',
        points: ['Dites qui vous êtes (votre appartement).', 'Expliquez que vous n’êtes pas là, et quand.',
          'Demandez-lui de réceptionner le colis (annehmen).', 'Dites quand vous venez le chercher, puis remerciez.'],
        phrases: ['Liebe Frau Yilmaz, … / Vielen Dank und viele Grüße, …', 'Ich bin Ihre Nachbarin / Ihr Nachbar aus Wohnung 5.',
          'Von Freitag bis Sonntag bin ich nicht da.', 'Am Samstag kommt ein Paket für mich. Können Sie das Paket bitte annehmen?',
          'Ich hole das Paket am Sonntagabend ab.'],
      }) },
      mission: {
        oral: null,
        written: { prompt: 'Écrivez un mot d’environ 30 mots à Frau Yilmaz : qui vous êtes, pourquoi vous n’êtes pas là, votre demande '
          + 'pour le colis, quand vous le reprenez, et un remerciement.', maxChars: 700, minWords: 25 },
        checklist: ['J’écris « Liebe Frau Yilmaz » et j’emploie « Sie » et « Ihre » partout.', 'Je dis qui je suis et quand je suis absent.',
          'Je fais ma demande avec « Können Sie bitte … ? » : l’infinitif est à la fin.', 'Je dis quand je reprends le colis et je remercie.'],
        criteria: adapte(GRILLES.a1.ecrit, {
          aufgabe: 'Tâche : présentation, dates d’absence, demande polie pour le colis, moment du retrait, remerciement, registre « Sie »' }),
      },
    },
    {
      id: 'a1-x-ecrit-06', kind: 'mission', title: 'Commander un gâteau par courriel', tags: ['thema:essen', 'thema:montants', 'gram:w-fragen'],
      difficulty: 3, estimatedMinutes: 12,
      lesson: { description: tache({
        situation: 'Votre fille a bientôt huit ans. Vous voulez commander un gâteau d’anniversaire à la boulangerie de votre quartier. '
          + 'Vous lisez l’annonce, puis vous écrivez un courriel.',
        document: lignes('L’ANNONCE', 'Bäckerei Sonnenberg · Kuchen auf Bestellung',
          'Apfelkuchen, Käsekuchen, Schokoladenkuchen · für 8 oder 12 Personen',
          'Bestellung per E-Mail: mindestens drei Tage vorher', 'Abholung: Montag bis Samstag, 7 bis 18 Uhr'),
        points: ['Saluez et dites ce que vous voulez commander.', 'Choisissez le gâteau et le nombre de personnes.',
          'Dites quel jour et à quelle heure vous venez le chercher.', 'Posez deux questions : le prix et le paiement par carte.'],
        phrases: ['Guten Tag, / Viele Grüße, …', 'Ich möchte einen Schokoladenkuchen für zwölf Personen bestellen.',
          'Ich hole den Kuchen am Samstag um zehn Uhr ab.', 'Was kostet der Kuchen?', 'Kann ich mit Karte bezahlen?'],
      }) },
      placements: [support('a1-x-ecrit-06-anzeige', { caption: 'L’annonce de la boulangerie' })],
      mission: {
        oral: null,
        written: { prompt: 'Écrivez un courriel d’environ 30 mots à la boulangerie : le gâteau choisi et pour combien de personnes, le '
          + 'jour et l’heure où vous venez le chercher, puis deux questions (prix, paiement).', maxChars: 700, minWords: 25 },
        checklist: ['Je salue et je termine par une formule finale avec mon nom.', 'Je donne le gâteau, le nombre de personnes, le jour et l’heure.',
          'Je choisis un jour et une heure possibles d’après l’annonce.', 'Je pose deux questions : « Was kostet … ? » et « Kann ich … ? ».'],
        criteria: adapte(GRILLES.a1.ecrit, {
          aufgabe: 'Tâche : commande précise (gâteau, personnes), retrait possible d’après l’annonce, deux questions, salutation et formule finale' }),
      },
    },
  ],
  media: [
    image('a1-x-ecrit-01-anmeldung', 'Fiche d’inscription au cours du soir', 'Une fiche d’inscription vide de l’école de langues '
      + 'Lindenhof : nom, prénom, pays d’origine, langues, adresse, téléphone, courriel, jour du cours et une question sur vos raisons.', {
      layout: 'form', title: 'Anmeldung · Abendkurs Deutsch A1', subtitle: 'Sprachschule Lindenhof', icon: 'clipboard-list',
      fields: [{ label: 'Familienname' }, { label: 'Vorname' }, { label: 'Herkunftsland' }, { label: 'Sprachen' },
        { label: 'Straße und Hausnummer' }, { label: 'Postleitzahl und Stadt' }, { label: 'Telefonnummer' }, { label: 'E-Mail-Adresse' },
        { label: 'Kurstag', note: 'Montag oder Mittwoch', wide: true }, { label: 'Warum lernen Sie Deutsch?', wide: true }],
      footer: 'Kurszeit: 18.30 bis 20 Uhr · Raum 4',
    }),
    image('a1-x-ecrit-02-paul', 'Message de Paul', 'Un message de Paul sur un téléphone, à 18 h 45 : il est déjà au cinéma, '
      + 'il demande où vous êtes et rappelle que le film commence à 19 h 15.', {
      layout: 'messages', title: 'Paul', icon: 'message-circle',
      messages: [{ from: 'Paul', time: '18:45', text: 'Hallo! Ich bin schon am Kino. Wo bist du? Der Film beginnt um Viertel nach sieben.', side: 'left' }],
    }),
    image('a1-x-ecrit-06-anzeige', 'Annonce de la boulangerie Sonnenberg', 'Une annonce de boulangerie : gâteaux aux pommes, au fromage '
      + 'blanc ou au chocolat, pour 8 ou 12 personnes, commande par courriel trois jours avant, retrait du lundi au samedi de 7 h à 18 h.', {
      layout: 'document', title: 'Bäckerei Sonnenberg', subtitle: 'Kuchen auf Bestellung', icon: 'cake',
      lines: [{ text: 'Apfelkuchen, Käsekuchen, Schokoladenkuchen', icon: 'cake' }, { text: 'für 8 oder 12 Personen', icon: 'users' },
        { text: 'Bestellung per E-Mail: mindestens drei Tage vorher', icon: 'mail' },
        { text: 'Abholung: Montag bis Samstag, 7 bis 18 Uhr', icon: 'clock' }],
    }),
  ],
};

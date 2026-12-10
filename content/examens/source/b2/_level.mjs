// Examen de passage B2 (lot C1, EVO-017) : structure imposée aux trois variantes (formes parallèles), thèmes réservés à
// chaque variante, sujets déjà pris par les modèles P2 de l'espace exercices. Rédaction des variantes : lot R12.
// Structure reprise des modèles P2 B2 (content/exercices/source/b2/certification-{1,2}.mjs), elle-même alignée sur les
// descriptions publiques des épreuves (formats imités, jamais copiés) ; profil de contrôle : level-profiles.mjs, b2.bank.exam.
// Consignes et stratégies en allemand avec aide française repliée (aide(), « [fr?] »), comme toutes les consignes du B2.
import { MENTION_EXAMEN, aide, fermee, lignes, production } from '../../lib.mjs';

export default {
  levelId: 'b2',
  examen: {
    title: 'Examen de passage B2',
    description: 'Examen de fin du niveau B2 : quatre épreuves chronométrées (Lesen 65 min, Hören 40 min, Schreiben 75 min, '
      + 'Sprechen 15 min) ; Lesen et Hören sur 30 points, Schreiben et Sprechen sur 100 ; le niveau est validé avec 60 % dans '
      + `chaque épreuve. ${MENTION_EXAMEN}`,
    passPercent: 60,
    variants: [1, 2, 3],
    settings: {
      successCriteria: 'Niveau B2 validé avec au moins 60 % des points dans chacune des quatre épreuves (Lesen, Hören, Schreiben, '
        + 'Sprechen). Les productions écrites et orales sont notées sur une grille de 20 points, ramenée aux points de la partie.',
    },
  },

  epreuves: {
    lesen: {
      minutes: 65,
      strategies: lignes(
        aide('Die Zeit läuft für die ganze Prüfung. Richtwerte: Teil 1 etwa 18 Minuten, Teil 2 und 3 je 12, Teil 4 etwa 13, '
          + 'Teil 5 etwa 10 Minuten.', 'Le chronomètre tourne pour toute l’épreuve. Repères : partie 1 environ 18 minutes, '
          + 'parties 2 et 3 12 chacune, partie 4 environ 13, partie 5 environ 10.'),
        aide('Verschaffen Sie sich zuerst einen Überblick über die Aufgaben, dann lesen Sie den Text gezielt Abschnitt für Abschnitt.',
          'Survolez d’abord les questions, puis lisez le texte de façon ciblée, passage par passage.'),
        aide('Eine Lösung ist fast immer umformuliert. Ein Wort, das wörtlich im Text steht, ist eher ein Hinweis auf eine Falle.',
          'La réponse est presque toujours reformulée ; un mot repris tel quel du texte signale plutôt un piège.'),
        aide('Teil 3: Lesen Sie den Satz vor und nach jeder Lücke. Pronomen und Verbindungswörter zeigen, welcher Satz passt.',
          'Partie 3 : lisez la phrase avant et après chaque trou ; pronoms et mots de liaison indiquent la phrase qui convient.'),
        aide('Teil 5: Achten Sie auf Bedingungen und Ausnahmen wie „nur“, „spätestens“, „sofern“ oder „ausgenommen“.',
          'Partie 5 : repérez les conditions et les exceptions (seulement, au plus tard, à condition que, sauf).')),
      parts: [
        fermee({ teil: 1, title: 'Ein Forum', estimatedMinutes: 18, items: 9, formats: ['c4'], words: [360, 460],
          task: 'Une question de société posée sur un forum et quatre contributions signées (PRÉNOM, âge, métier ; 90 à 115 mots '
            + 'chacune) ; 9 questions « Wer …? » avec les quatre personnes en choix ; chaque personne réponse deux ou trois fois.',
          consigne: aide('Lesen Sie die vier Beiträge im Forum. Zu welcher Person passen die Aussagen 1 bis 9? Eine Person kann '
            + 'mehrmals die Lösung sein.', 'Lisez les quatre contributions du forum. À quelle personne correspondent les '
            + 'affirmations 1 à 9 ? Une même personne peut être la réponse plusieurs fois.') }),
        fermee({ teil: 2, title: 'Ein Zeitungsartikel', estimatedMinutes: 12, items: 6, formats: ['c3'], words: [340, 420],
          task: 'Un article de presse ou de magazine (340 à 420 mots) sur une initiative, une étude ou une évolution de société ; '
            + '6 questions à trois choix dans l’ordre du texte, dont au moins une sur l’intention ou l’opinion de l’auteur.',
          consigne: aide('Lesen Sie den Artikel und die Aufgaben 1 bis 6. Wählen Sie jeweils die richtige Antwort a, b oder c.',
            'Lisez l’article et les questions 1 à 6. Choisissez chaque fois la bonne réponse : a, b ou c.') }),
        fermee({ teil: 3, title: 'Ein Text mit Lücken', estimatedMinutes: 12, items: 6, formats: ['c4'], words: [240, 320],
          task: 'Un texte de vulgarisation (240 à 320 mots) dont six phrases ont été retirées ; neuf phrases candidates (six justes, '
            + 'trois de trop) ; chaque question propose quatre phrases pour un trou (« Lücke 1: Welcher Satz passt? »).',
          consigne: aide('Im Text fehlen sechs Sätze. Lesen Sie den Text und wählen Sie für jede Lücke den passenden Satz. Drei Sätze '
            + 'passen nicht.', 'Six phrases manquent dans le texte. Lisez-le et choisissez pour chaque trou la phrase qui convient. '
            + 'Trois phrases ne conviennent pas.') }),
        fermee({ teil: 4, title: 'Leserbeiträge', estimatedMinutes: 13, items: 6, formats: ['c4'], words: [320, 420],
          task: 'Une question posée par un journal et six courts commentaires de lecteurs (50 à 70 mots) ; huit résumés de '
            + 'positions (six justes, deux de trop) ; chaque question propose quatre résumés pour un commentaire.',
          consigne: aide('Lesen Sie die Leserbeiträge. Welche Aussage fasst die Meinung der Person am besten zusammen? Zwei Aussagen '
            + 'passen nicht.', 'Lisez les commentaires des lecteurs. Quelle phrase résume le mieux l’avis de chaque personne ? Deux '
            + 'phrases ne conviennent pas.') }),
        fermee({ teil: 5, title: 'Eine Regelung lesen', estimatedMinutes: 10, items: 3, formats: ['c3'], words: [180, 250],
          task: 'Un texte réglementaire (règlement intérieur, conditions d’utilisation, directive d’un employeur ou d’une '
            + 'institution), 180 à 250 mots, en paragraphes numérotés ou titrés ; 3 questions à trois choix sur des conditions et '
            + 'des exceptions.',
          consigne: aide('Lesen Sie den Text und die Aufgaben 1 bis 3. Wählen Sie jeweils die richtige Antwort a, b oder c.',
            'Lisez le texte et les questions 1 à 3. Choisissez chaque fois la bonne réponse : a, b ou c.') }),
      ],
    },
    hoeren: {
      minutes: 40,
      strategies: lignes(
        aide('Sie können jeden Text zweimal hören. Lesen Sie vorher die Aufgaben und überlegen Sie: Wer spricht, wo und worüber?',
          'Vous pouvez écouter chaque document deux fois. Lisez d’abord les questions et demandez-vous : qui parle, où, de quoi ?'),
        aide('Nutzen Sie das erste Hören für den Gesamtsinn und das zweite für die Details, die Ihnen noch fehlen.',
          'Servez-vous de la première écoute pour le sens général, de la seconde pour les détails qui vous manquent.'),
        aide('In Interviews und Vorträgen folgen die Aufgaben dem Verlauf. Verpassen Sie eine Stelle, gehen Sie zur nächsten Aufgabe.',
          'Dans les entretiens et les exposés, les questions suivent le déroulement : si vous manquez un passage, passez à la suite.'),
        aide('Teil 3: Merken Sie sich, wer zustimmt, wer widerspricht und wer nur eine fremde Meinung wiedergibt.',
          'Partie 3 : retenez qui approuve, qui contredit et qui rapporte seulement l’avis d’un autre.')),
      parts: [
        fermee({ teil: 1, title: 'Kurze Texte', estimatedMinutes: 10, items: 10, formats: ['rf', 'c3'], seconds: [110, 150],
          supports: { audio: 5 },
          task: 'Cinq textes courts (22 à 30 s) : message vocal professionnel ou privé, annonce, information à la radio, conseil '
            + 'pratique ; deux questions par texte (vrai ou faux, puis trois choix), le même son rattaché aux deux questions.',
          consigne: aide('Sie hören fünf kurze Texte. Zu jedem Text gibt es zwei Aufgaben: zuerst richtig oder falsch, dann a, b oder c.',
            'Vous entendez cinq textes courts, chacun avec deux questions : d’abord vrai ou faux, puis a, b ou c.') }),
        fermee({ teil: 2, title: 'Ein Interview', estimatedMinutes: 10, items: 6, formats: ['c3'], seconds: [125, 165],
          supports: { audio: 1 },
          task: 'Un entretien radiophonique (125 à 165 s) avec une personne qui présente son métier, son projet ou son expérience ; '
            + '6 questions à trois choix dans l’ordre de l’entretien.',
          consigne: aide('Sie hören ein Interview. Lesen Sie zuerst die Aufgaben 1 bis 6 und wählen Sie dann jeweils a, b oder c.',
            'Vous entendez une interview. Lisez d’abord les questions 1 à 6, puis choisissez chaque fois a, b ou c.') }),
        fermee({ teil: 3, title: 'Eine Diskussion', estimatedMinutes: 8, items: 6, formats: ['c3'], seconds: [130, 165],
          supports: { audio: 1 },
          task: 'Un débat (130 à 165 s) : l’animateur ou l’animatrice et deux invités aux positions opposées ; « Wer sagt das? » '
            + 'avec les trois personnes en choix, chaque invité réponse au moins deux fois.',
          consigne: aide('Sie hören eine Diskussion. Lesen Sie zuerst die Aussagen 1 bis 6. Wer sagt was?',
            'Vous entendez un débat. Lisez d’abord les affirmations 1 à 6. Qui dit quoi ?') }),
        fermee({ teil: 4, title: 'Ein Vortrag', estimatedMinutes: 12, items: 8, formats: ['c3'], seconds: [125, 170],
          supports: { audio: 1 },
          task: 'Un exposé de vulgarisation (125 à 170 s) par une ou un spécialiste, structuré (annonce, deux ou trois points, '
            + 'conclusion) ; 8 questions à trois choix dans l’ordre de l’exposé.',
          consigne: aide('Sie hören einen Vortrag. Lesen Sie zuerst die Aufgaben 1 bis 8 und wählen Sie dann jeweils a, b oder c.',
            'Vous entendez un exposé. Lisez d’abord les questions 1 à 8, puis choisissez chaque fois a, b ou c.') }),
      ],
    },
    schreiben: {
      minutes: 75,
      strategies: lignes(
        aide('Teilen Sie die Zeit ein: etwa 50 Minuten für Teil 1, etwa 25 für Teil 2, jeweils mit einigen Minuten zum Korrekturlesen.',
          'Répartissez le temps : environ 50 minutes pour la partie 1, environ 25 pour la partie 2, relecture comprise.'),
        aide('Teil 1: Erstellen Sie vor dem Schreiben einen kurzen Plan: Einleitung, Position, Argumente mit Beispielen, Gegenargument, '
          + 'Schluss.', 'Partie 1 : faites un plan avant d’écrire : introduction, position, arguments illustrés, objection, conclusion.'),
        aide('Entwickeln Sie wenige Punkte gründlich, statt viele nur anzudeuten. Absätze machen Ihren Aufbau sichtbar.',
          'Développez quelques points à fond plutôt que d’en effleurer beaucoup ; les paragraphes rendent votre plan visible.'),
        aide('Teil 2: Betreff, formelle Anrede, sachlicher Ton, eine klare Bitte oder ein Vorschlag und ein passender Gruß.',
          'Partie 2 : objet, formule d’appel formelle, ton factuel, une demande ou une proposition claire et une salutation adaptée.')),
      parts: [
        production({ teil: 1, title: 'Ein Forumsbeitrag', estimatedMinutes: 50, maxPoints: 60, grille: 'ecrit',
          written: { minWords: 130, maxChars: 2000 },
          task: 'Contribution argumentée d’environ 150 mots au forum d’un journal en ligne sur une question de société ; quatre '
            + 'points proposés (avis justifié, situation actuelle, situation dans votre pays, objection et réponse), trois au moins '
            + 'à traiter.',
          consigne: aide('Lesen Sie die Situation und die Aufgabe. Schreiben Sie Ihren Forumsbeitrag in das Feld unten.',
            'Lisez la situation et la tâche. Écrivez votre contribution dans le champ ci-dessous.') }),
        production({ teil: 2, title: 'Eine formelle Nachricht', estimatedMinutes: 25, maxPoints: 40, grille: 'ecrit',
          written: { minWords: 100, maxChars: 1400 },
          task: 'Message formel d’environ 100 mots (supérieur, organisme de formation, service client, administration) : '
            + 'réagir à une demande ou à un problème, expliquer, proposer une solution ; registre formel, Konjunktiv II de politesse.',
          consigne: aide('Lesen Sie die Situation. Schreiben Sie eine formelle Nachricht in das Feld unten.',
            'Lisez la situation. Écrivez un message formel dans le champ ci-dessous.') }),
      ],
    },
    sprechen: {
      minutes: 15,
      strategies: lignes(
        aide('Hier hören Sie die Prüferin oder Ihre Gesprächspartnerin und nehmen Ihre Antworten auf. Hören Sie zuerst ganz zu.',
          'Ici, vous écoutez l’examinatrice ou votre interlocutrice et enregistrez vos réponses ; écoutez d’abord jusqu’au bout.'),
        aide('Notieren Sie Stichwörter zu jedem Punkt, aber keine ganzen Sätze: Sprechen Sie frei.',
          'Notez des mots-clés pour chaque point, pas de phrases entières : parlez librement.'),
        aide('Teil 1: Kündigen Sie Ihre Gliederung an und halten Sie sie ein; beantworten Sie danach die Fragen ausführlich.',
          'Partie 1 : annoncez votre plan et suivez-le ; répondez ensuite aux questions en développant.'),
        aide('Teil 2: Gehen Sie auf jedes Argument ein, bevor Sie ein eigenes bringen, und schlagen Sie am Ende einen Kompromiss vor.',
          'Partie 2 : répondez à chaque argument avant d’avancer le vôtre et proposez un compromis à la fin.')),
      parts: [
        production({ teil: 1, title: 'Einen Vortrag halten', estimatedMinutes: 8, maxPoints: 50, grille: 'oral', oral: { maxSeconds: 300 },
          supports: { audio: 3 },
          task: 'Deux sujets au choix (A, B) et les cinq étapes de l’exposé (environ quatre minutes) ; trois sons : la consigne de '
            + 'l’examinatrice, puis deux questions sur le sujet A et deux sur le sujet B.',
          consigne: aide('Wählen Sie ein Thema, A oder B, und halten Sie einen Vortrag von etwa vier Minuten. Beantworten Sie danach '
            + 'die Fragen zu Ihrem Thema.', 'Choisissez un sujet, A ou B, et faites un exposé d’environ quatre minutes. Répondez '
            + 'ensuite aux questions sur votre sujet.') }),
        production({ teil: 2, title: 'Über ein Thema diskutieren', estimatedMinutes: 7, maxPoints: 50, grille: 'oral',
          oral: { maxSeconds: 240 }, supports: { audio: 1 },
          task: 'Débat sur une question controversée avec un partenaire simulé (son de 45 à 60 s : trois arguments) ; quatre pistes '
            + '(« ANREGUNGEN ») ; réagir, argumenter avec exemples, proposer un compromis.',
          consigne: aide('Hören Sie die Argumente Ihrer Gesprächspartnerin oder Ihres Gesprächspartners. Diskutieren Sie dann und nehmen '
            + 'Sie Ihre Antwort auf.', 'Écoutez les arguments de votre interlocutrice ou interlocuteur. Débattez ensuite et '
            + 'enregistrez votre réponse.') }),
      ],
    },
  },

  // Thèmes réservés : chaque variante tire ses situations de sa liste, sans emprunter celles d'une autre variante ni des
  // modèles P2 (dejaPris). Thèmes du cours B2 (bildung, gesellschaft, gesundheit, wissenschaft, medien, wirtschaft…).
  variantes: {
    1: { title: 'Bildung und Gesellschaft', themes: [
      'apprendre tout au long de la vie, universités populaires, seniors étudiants', 'notes à l’école ou évaluation sans notes',
      'service civique et engagement des jeunes (hors année sociale obligatoire, P2)', 'quartiers, mixité et logement '
        + 'intergénérationnel (hors « chambre contre services », P2)', 'langues : dialectes, multilinguisme, langue simple',
      'apprentissage ou études supérieures'] },
    2: { title: 'Gesundheit und Lebensqualität', themes: [
      'sommeil, horaires et chronobiologie', 'bruit, lumière et santé en ville', 'activité physique au travail, bureau debout',
      'sucre, étiquetage et prévention (hors taxe sur la viande, P2)', 'soins à domicile, aidants familiaux',
      'temps libre, loisirs et ennui'] },
    3: { title: 'Technik, Medien und Konsum', themes: [
      'réparer plutôt que jeter, garantie et obsolescence', 'paiement sans espèces', 'achats en ligne et retours gratuits',
      'publicité ciblée et protection des données', 'robots et automatisation dans le commerce', 'podcasts, livres audio et '
        + 'lecture (hors fausses informations et écrans à l’école, P2)'] },
  },

  // Sujets, situations et prénoms des modèles P2 B2 (« Arbeit und Zusammenleben », « Wissen, Umwelt und Lebensstil ») :
  // à ne pas reprendre.
  dejaPris: {
    titres: ['Arbeit und Zusammenleben', 'Wissen, Umwelt und Lebensstil'],
    situations: ['argent ou sens dans le choix d’un métier (forum)', 'chambre contre services (Wohnen für Hilfe)', 'small talk au '
      + 'travail', 'année sociale obligatoire', 'directive de travail mobile', 'médiation entre voisins', 'semaine de quatre jours',
    'fausses informations', 'droit de vote à 16 ans', 'message à la supérieure (formation et clients étrangers)', 'un an à '
      + 'l’étranger après la formation', 'vivre en ville ou à la campagne', 'candidatures anonymes', 'posséder moins '
      + '(minimalisme)', 'arbres en ville', 'apprendre en dormant', 'gratuité des musées', 'location de vélos-cargos',
    'ruches sur les toits', 'interdire les vols court-courriers', 'formation des habitudes', 'sauver les aliments', 'message à un '
      + 'organisme de séminaires', 'vivre sans voiture', 'écrans à l’école', 'taxe sur la viande'],
    prenoms: ['Jonas', 'Katja', 'Malte', 'Selin', 'Birte', 'Kemal', 'Lotte', 'Ruben', 'Oskar', 'Ralf Dornbusch', 'Petra Lindholm',
      'Nina Albers', 'Jörg Kessler', 'Daniel', 'Lena', 'Frau Weinert', 'Simone Brandt', 'Herr Okafor', 'Ayla Yilmaz', 'Herr Wendt',
      'Familie Sommer', 'Dagmar Roth'],
  },
};

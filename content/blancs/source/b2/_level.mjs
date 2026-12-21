// Examens blancs B2 (lot C2, EVO-018 et EVO-020) : sujets prévus et leur format, structure imposée de chaque format,
// thèmes réservés, sujets déjà pris. Formats : content/blancs/formats.mjs (confirmés sur les pages publiques des organismes,
// 10 décembre 2026) ; profil de contrôle : level-profiles.mjs, MOCK_FORMATS. Rédaction : lots R15 (telc-1) et R16 (osd-2).
// Le format de type Goethe-Zertifikat B2 est retiré (structure non confirmée : goethe.de refuse l'accès automatique).
// Consignes et stratégies en allemand avec aide française repliée (aide(), « [fr?] »), comme toutes les consignes du B2.
import passage from '../../../examens/source/b2/_level.mjs';
import { aide, fermee, lignes, production } from '../../lib.mjs';

export default {
  levelId: 'b2',
  banque: {
    title: 'Examens blancs B2',
    description: 'Examens blancs complets du niveau B2, chronométrés comme le jour de l’examen, au format d’un certificat '
      + '(telc Deutsch B2, ÖSD Zertifikat B2), avec corrigé détaillé à la fin. Sujets originaux LinguaKlar. LinguaKlar n’est '
      + 'affilié à aucun organisme certificateur.',
  },

  sujets: [
    { numero: 1, format: 'telc-b2', title: 'Mobilität und Stadtentwicklung', themes: [
      'transports publics : billet à prix unique, gratuité, horaires de nuit', 'rues piétonnes, zones apaisées, places de '
        + 'stationnement transformées', 'télétravail et bureaux partagés hors des centres', 'logement : colocation, petites '
        + 'surfaces, rénovation d’immeubles anciens', 'trajets domicile-travail et pendularité', 'participation des habitants : '
        + 'budget participatif, réunion de quartier'] },
    { numero: 2, format: 'osd-b2', title: 'Kultur und Freizeit im Wandel', themes: [
      'bibliothèques devenues lieux de rencontre', 'festivals, concerts et billets dynamiques', 'théâtre et opéra pour un jeune '
        + 'public', 'tourisme de masse et tourisme doux dans les Alpes', 'clubs, associations et loisirs numériques',
      'patrimoine : cafés traditionnels, artisanat, musées régionaux (hors gratuité des musées, P2)'] },
  ],

  structures: {
    // telc Deutsch B2 : Lesen (3 parties) et Sprachbausteine (2 parties) en 90 min, Hören (ca. 20 min, 3 parties), Schreiben
    // (30 min, 1 partie), Sprechen (ca. 15 min, 3 parties, binôme, 20 min de préparation).
    'telc-b2': {
      epreuves: {
        lesen: {
          strategies: lignes(
            aide('Lesen und Sprachbausteine bilden einen Block von 90 Minuten: etwa 55 Minuten Lesen, 35 Minuten Sprachbausteine.',
              'Lesen et Sprachbausteine forment un bloc de 90 minutes : environ 55 minutes de lecture, 35 de Sprachbausteine.'),
            aide('Lesen Teil 1: Erfassen Sie die Hauptaussage jedes Textes, bevor Sie die Überschriften vergleichen.',
              'Lesen, partie 1 : dégagez l’idée principale de chaque texte avant de comparer les titres.'),
            aide('Lesen Teil 3: Jede Anzeige passt höchstens einmal. Prüfen Sie jede Bedingung der Situation.',
              'Lesen, partie 3 : chaque annonce sert au plus une fois ; vérifiez chaque condition de la situation.'),
            aide('Sprachbausteine: Lesen Sie den ganzen Satz. Achten Sie auf Rektion, Konnektoren, Kasus und feste Wendungen.',
              'Sprachbausteine : lisez toute la phrase ; regardez la rection, les connecteurs, le cas et les expressions figées.'),
            aide('Beantworten Sie alle Fragen: Eine leere Antwort bringt keinen Punkt.', 'Répondez à toutes les questions : une '
              + 'réponse vide ne rapporte aucun point.')),
          parts: [
            fermee({ teil: 1, title: 'Texte und Überschriften', estimatedMinutes: 15, items: 5, formats: ['liste'], liste: 10,
              words: [380, 480],
              task: 'Cinq textes courts (70 à 95 mots : brèves, extraits de magazine, comptes rendus), numérotés 1 à 5 ; liste '
                + 'partagée de dix titres (a à j), cinq titres en trop, proches par le thème ; compréhension globale.',
              consigne: aide('Lesen Sie die Texte 1 bis 5 und die Überschriften a bis j. Welche Überschrift passt zu welchem Text?',
                'Lisez les textes 1 à 5 et les titres a à j. Quel titre convient à chaque texte ?') }),
            fermee({ teil: 2, title: 'Ein Zeitungsartikel', estimatedMinutes: 20, items: 5, formats: ['c3'], words: [500, 650],
              task: 'Un article de presse (500 à 650 mots) sur une évolution de société ou un débat local ; 5 questions à trois '
                + 'choix dans l’ordre du texte, réponses reformulées, dont une sur l’intention de l’auteur ; compréhension détaillée.',
              consigne: aide('Lesen Sie den Artikel und die Aufgaben. Welche Lösung (a, b oder c) ist richtig?',
                'Lisez l’article et les questions. Quelle réponse (a, b ou c) est juste ?') }),
            fermee({ teil: 3, title: 'Anzeigen', estimatedMinutes: 20, items: 10, formats: ['liste'], liste: 12, words: [450, 600],
              task: 'Dix situations de personnes (« Situation 1 · … ») et douze annonces a à l (35 à 50 mots chacune) ; liste partagée '
                + 'de douze choix (« Anzeige a » … « Anzeige l ») ; chaque annonce sert au plus une fois, deux restent ; '
                + 'compréhension sélective (une condition de la situation écarte les annonces voisines).',
              consigne: aide('Lesen Sie die Situationen 1 bis 10 und die Anzeigen a bis l. Welche Anzeige passt zu welcher Situation?',
                'Lisez les situations 1 à 10 et les annonces a à l. Quelle annonce convient à chaque situation ?') }),
            fermee({ skill: 'sprachbausteine', teil: 1, title: 'Ein Brief mit Lücken', estimatedMinutes: 15, items: 10,
              formats: ['c3'], words: [180, 250],
              task: 'Une lettre formelle ou semi-formelle (180 à 250 mots) avec dix trous numérotés (1 à 10) ; pour chaque trou, '
                + 'trois mots ou formes (préposition régie, connecteur, pronom relatif, forme verbale, verbe à particule) ; une seule '
                + 'forme juste dans la phrase. La question rappelle le trou (« Lücke 1 ») ; l’explication cite la règle.',
              consigne: aide('Lesen Sie den Brief. Welches Wort (a, b oder c) passt in die Lücken 1 bis 10?',
                'Lisez la lettre. Quel mot (a, b ou c) convient dans les trous 1 à 10 ?') }),
            fermee({ skill: 'sprachbausteine', teil: 2, title: 'Ein Text mit Lücken', estimatedMinutes: 20, items: 10,
              formats: ['liste'], liste: 15, words: [180, 250],
              task: 'Un texte informatif ou un courriel (180 à 250 mots) avec dix trous numérotés (1 à 10) ; banque partagée de quinze '
                + 'mots (partagee()), cinq mots en trop ; chaque mot sert au plus une fois ; vocabulaire, collocations et mots de '
                + 'liaison du B2.',
              consigne: aide('Lesen Sie den Text. Welches Wort aus der Liste passt in die Lücken 1 bis 10? Jedes Wort passt nur '
                + 'einmal; fünf Wörter bleiben übrig.', 'Lisez le texte. Quel mot de la liste convient dans les trous 1 à 10 ? '
                + 'Chaque mot sert une seule fois ; cinq mots restent.') }),
          ],
        },
        hoeren: {
          strategies: lignes(
            aide('Lesen Sie vor jedem Teil die Aussagen und markieren Sie Schlüsselwörter.', 'Avant chaque partie, lisez les '
              + 'affirmations et soulignez les mots-clés.'),
            aide('Teil 1 hören Sie nur einmal, Teil 2 und Teil 3 zweimal.', 'La partie 1 passe une seule fois, les parties 2 et 3 '
              + 'deux fois.'),
            aide('Eine Aussage ist nur richtig, wenn alle Teile stimmen. Achten Sie auf Einschränkungen und Zahlen.',
              'Une affirmation n’est vraie que si toutes ses parties le sont ; attention aux restrictions et aux chiffres.')),
          parts: [
            fermee({ teil: 1, title: 'Meinungen', estimatedMinutes: 6, items: 5, formats: ['rf'], seconds: [100, 150],
              supports: { audio: 5 },
              task: 'Cinq personnes donnent leur avis sur une même question (20 à 30 s chacune, une voix par son) ; une affirmation '
                + 'vrai ou faux par personne sur l’essentiel de son avis, rattachée à son son ; écoute unique (compréhension globale).',
              consigne: aide('Sie hören fünf Meinungen einmal. Sind die Aussagen richtig oder falsch?',
                'Vous entendez cinq avis une fois. Les affirmations sont-elles vraies ou fausses ?') }),
            fermee({ teil: 2, title: 'Ein Interview', estimatedMinutes: 8, items: 10, formats: ['rf'], seconds: [180, 240],
              supports: { audio: 1 },
              task: 'Un entretien radiophonique (180 à 240 s, deux voix) avec une personne qui présente un projet ou une étude ; '
                + '10 affirmations vrai ou faux dans l’ordre de l’entretien, le son placé sur chaque question.',
              consigne: aide('Sie hören ein Interview zweimal. Sind die Aussagen richtig oder falsch?',
                'Vous entendez un entretien deux fois. Les affirmations sont-elles vraies ou fausses ?') }),
            fermee({ teil: 3, title: 'Durchsagen und Nachrichten', estimatedMinutes: 6, items: 5, formats: ['rf'], seconds: [100, 150],
              supports: { audio: 5 },
              task: 'Cinq documents courts (20 à 30 s : message sur un répondeur, annonce, information de service) ; une affirmation '
                + 'vrai ou faux par document sur un détail (date, condition, numéro), rattachée à son son.',
              consigne: aide('Sie hören fünf kurze Texte zweimal. Sind die Aussagen richtig oder falsch?',
                'Vous entendez cinq documents courts deux fois. Les affirmations sont-elles vraies ou fausses ?') }),
          ],
        },
        schreiben: {
          strategies: lignes(
            aide('Lesen Sie die Situation genau. Behandeln Sie alle vier Punkte und ergänzen Sie einen eigenen Gedanken.',
              'Lisez la situation avec soin ; traitez les quatre points et ajoutez une idée personnelle.'),
            aide('Formeller Brief: Betreff, Anrede, Einleitung mit Anlass, klare Absätze, eine Bitte oder ein Vorschlag, Gruß.',
              'Lettre formelle : objet, appel, introduction avec le motif, paragraphes clairs, une demande ou une proposition, '
                + 'formule finale.'),
            aide('Planen Sie fünf Minuten, schreiben Sie zwanzig und kontrollieren Sie fünf Minuten.',
              'Prévoyez cinq minutes de plan, vingt d’écriture, cinq de relecture.')),
          parts: [
            production({ teil: 1, title: 'Ein formeller Brief', estimatedMinutes: 30, maxPoints: 20, grille: 'ecrit',
              written: { minWords: 150, maxChars: 2500 },
              task: 'Une situation formelle (réclamation, demande d’information, proposition à une administration ou une entreprise) '
                + 'avec quatre points imposés (prompt) ; lettre d’environ 150 à 180 mots, registre soutenu.',
              consigne: aide('Lesen Sie die Situation und schreiben Sie einen formellen Brief. Behandeln Sie alle vier Punkte.',
                'Lisez la situation et écrivez une lettre formelle en traitant les quatre points.') }),
          ],
        },
        sprechen: {
          strategies: lignes(
            aide('Sie haben 20 Minuten Vorbereitungszeit für alle drei Teile. Notieren Sie Stichwörter, keine ganzen Sätze.',
              'Vous avez 20 minutes de préparation pour les trois parties : notez des mots-clés, pas des phrases entières.'),
            aide('Ihr Partner oder Ihre Partnerin ist aufgenommen. Hören Sie zu und gehen Sie auf das Gesagte ein.',
              'Votre partenaire est enregistré : écoutez et reprenez ce qu’il dit.'),
            aide('Teil 2: Begründen Sie Ihre Meinung, widersprechen Sie höflich und fassen Sie am Ende zusammen.',
              'Partie 2 : justifiez votre avis, contredisez poliment et résumez à la fin.')),
          parts: [
            production({ teil: 1, title: 'Präsentation', estimatedMinutes: 5, maxPoints: 6, grille: 'oral',
              oral: { maxSeconds: 240 }, supports: { audio: 1 },
              task: 'Présenter un court texte d’actualité (6 à 8 lignes, dans la description) : contenu, avis, expérience ; la '
                + 'partenaire (son) pose ensuite une question, puis présente brièvement son propre texte et attend une réaction.',
              consigne: aide('Stellen Sie den Inhalt Ihres Textes vor und sagen Sie Ihre Meinung. Beantworten Sie dann die Frage '
                + 'Ihrer Partnerin.', 'Présentez le contenu de votre texte et donnez votre avis, puis répondez à la question de '
                + 'votre partenaire.') }),
            production({ teil: 2, title: 'Diskussion', estimatedMinutes: 5, maxPoints: 6, grille: 'oral',
              oral: { maxSeconds: 240 }, supports: { audio: 1 },
              task: 'Discuter une affirmation controversée (dans la description, avec quatre arguments pour et contre) ; la partenaire '
                + '(son) défend la position opposée, avec des pauses pour les réponses.',
              consigne: aide('Diskutieren Sie mit Ihrer Partnerin. Begründen Sie Ihre Meinung und gehen Sie auf ihre Argumente ein.',
                'Discutez avec votre partenaire : justifiez votre avis et répondez à ses arguments.') }),
            production({ teil: 3, title: 'Gemeinsam eine Lösung finden', estimatedMinutes: 5, maxPoints: 8, grille: 'oral',
              oral: { maxSeconds: 240 }, supports: { audio: 1 },
              task: 'Résoudre ensemble un problème pratique (organiser, choisir, répartir) avec quatre points à régler (liste dans la '
                + 'description) ; la partenaire (son) propose, objecte et accepte, avec des pauses pour les réponses.',
              consigne: aide('Finden Sie gemeinsam mit Ihrer Partnerin eine Lösung. Machen Sie Vorschläge, begründen Sie sie und '
                + 'einigen Sie sich.', 'Trouvez une solution avec votre partenaire : proposez, justifiez et mettez-vous d’accord.') }),
          ],
        },
      },
    },

    // ÖSD Zertifikat B2 (ZB2) : écrit (Lesen 90 min, 4 tâches ; Hören ca. 30 min, 2 tâches ; Schreiben 90 min, 2 textes) et
    // oral (Sprechen, épreuve individuelle de 20 min environ, 3 tâches : entretien d'information, image, discussion).
    'osd-b2': {
      epreuves: {
        lesen: {
          strategies: lignes(
            aide('Die Zeit läuft für alle vier Teile. Richtwerte: Teil 1 und 3 je 20 Minuten, Teil 2 und 4 je 25 Minuten.',
              'Le chronomètre tourne pour les quatre parties. Repères : parties 1 et 3 vingt minutes chacune, parties 2 et 4 '
                + 'vingt-cinq.'),
            aide('Die Texte stammen aus Deutschland, Österreich und der Schweiz: Manche Wörter unterscheiden sich (Matura, Jänner, '
              + 'Velo, Trottoir).', 'Les textes viennent d’Allemagne, d’Autriche et de Suisse : quelques mots changent (Matura, '
              + 'Jänner, Velo, Trottoir).'),
            aide('Teil 4: „Nicht im Text“ heißt, der Text sagt dazu nichts, weder richtig noch falsch.',
              'Partie 4 : « pas dans le texte » signifie que le texte n’en dit rien, ni vrai ni faux.')),
          parts: [
            fermee({ teil: 1, title: 'Abschnitte und Überschriften', estimatedMinutes: 20, items: 6, formats: ['liste'], liste: 9,
              words: [420, 520],
              task: 'Un texte de magazine en six paragraphes numérotés (1 à 6) ; liste partagée de neuf intertitres (a à i), trois en '
                + 'trop ; chaque intertitre sert au plus une fois ; compréhension de l’idée principale de chaque paragraphe.',
              consigne: aide('Lesen Sie den Text. Welche Überschrift (a bis i) passt zu welchem Abschnitt? Drei Überschriften bleiben '
                + 'übrig.', 'Lisez le texte. Quel intertitre (a à i) convient à chaque paragraphe ? Trois intertitres restent.') }),
            fermee({ teil: 2, title: 'Ein Sachtext', estimatedMinutes: 25, items: 6, formats: ['c4'], words: [550, 700],
              task: 'Un long article ou un essai de vulgarisation (550 à 700 mots) ; 6 questions à quatre choix dans l’ordre du '
                + 'texte, sur le détail, les causes et conséquences, l’opinion de l’auteur ; réponses reformulées.',
              consigne: aide('Lesen Sie den Text und die Aufgaben. Welche Lösung (a, b, c oder d) ist richtig?',
                'Lisez le texte et les questions. Quelle réponse (a, b, c ou d) est juste ?') }),
            fermee({ teil: 3, title: 'Meinungen zu einem Thema', estimatedMinutes: 20, items: 6, formats: ['liste'], liste: 5,
              words: [420, 520],
              task: 'Cinq prises de position signées (PRÉNOM, ville ; 80 à 100 mots chacune) sur une même question ; liste partagée '
                + 'des cinq personnes (« A · Prénom » … « E · Prénom ») ; six affirmations « Wer …? », une personne peut être la '
                + 'réponse deux fois.',
              consigne: aide('Lesen Sie die Meinungen. Welche Person (A bis E) sagt das? Eine Person kann zweimal die Lösung sein.',
                'Lisez les avis. Quelle personne (A à E) dit cela ? Une même personne peut être la réponse deux fois.') }),
            fermee({ teil: 4, title: 'Ein Bericht', estimatedMinutes: 25, items: 7, formats: ['rfn'], words: [450, 600],
              task: 'Un compte rendu ou un reportage (450 à 600 mots) ; 7 affirmations richtig, falsch ou nicht im Text, dans l’ordre '
                + 'du texte ; au moins deux réponses de chaque sorte.',
              consigne: aide('Lesen Sie den Bericht. Sind die Aussagen richtig, falsch oder steht das nicht im Text?',
                'Lisez le compte rendu. Les affirmations sont-elles vraies, fausses, ou le texte n’en dit-il rien ?') }),
          ],
        },
        hoeren: {
          strategies: lignes(
            aide('Sie hören beide Texte zweimal. Lesen Sie vorher alle Aufgaben des Teils.', 'Les deux documents passent deux fois. '
              + 'Lisez d’abord toutes les questions de la partie.'),
            aide('Die Aufgaben folgen dem Text. Verpassen Sie eine Stelle, gehen Sie zur nächsten Aufgabe.',
              'Les questions suivent le document ; si vous manquez un passage, passez à la question suivante.'),
            aide('Die Sprecherinnen und Sprecher kommen aus Deutschland, Österreich oder der Schweiz.',
              'Les personnes qui parlent viennent d’Allemagne, d’Autriche ou de Suisse.')),
          parts: [
            fermee({ teil: 1, title: 'Ein Radiobeitrag', estimatedMinutes: 15, items: 10, formats: ['c3'], seconds: [240, 330],
              supports: { audio: 1 },
              task: 'Un reportage radiophonique (240 à 330 s, deux ou trois voix) sur une initiative culturelle ou de loisirs ; '
                + '10 questions à trois choix dans l’ordre du document, le son placé sur chaque question ; lexique autrichien ou '
                + 'suisse dans au moins un des deux documents de l’épreuve.',
              consigne: aide('Sie hören einen Radiobeitrag zweimal. Welche Lösung (a, b oder c) ist richtig?',
                'Vous entendez un reportage radio deux fois. Quelle réponse (a, b ou c) est juste ?') }),
            fermee({ teil: 2, title: 'Ein Vortrag', estimatedMinutes: 15, items: 10, formats: ['rfn'], seconds: [270, 360],
              supports: { audio: 1 },
              task: 'Une conférence ou un exposé (270 à 360 s, une voix) ; 10 affirmations richtig, falsch ou nicht im Text, dans '
                + 'l’ordre du document, le son placé sur chaque question ; au moins deux réponses de chaque sorte.',
              consigne: aide('Sie hören einen Vortrag zweimal. Sind die Aussagen richtig, falsch oder wird das nicht gesagt?',
                'Vous entendez un exposé deux fois. Les affirmations sont-elles vraies, fausses, ou ne sont-elles pas dites ?') }),
          ],
        },
        schreiben: {
          strategies: lignes(
            aide('Teilen Sie die Zeit ein: etwa 35 Minuten für Teil 1, etwa 55 für Teil 2, jeweils mit einigen Minuten zum '
              + 'Korrekturlesen.', 'Répartissez le temps : environ 35 minutes pour la partie 1, 55 pour la partie 2, avec quelques '
              + 'minutes de relecture.'),
            aide('Teil 1: Betreff, formelle Anrede, sachlicher Ton, alle Punkte der Aufgabe, ein passender Gruß.',
              'Partie 1 : objet, appel formel, ton factuel, tous les points de la consigne, formule finale adaptée.'),
            aide('Teil 2: Einleitung, Argumente mit Beispielen, Gegenargument, eigene Position und Schluss, in Absätzen.',
              'Partie 2 : introduction, arguments avec exemples, contre-argument, position personnelle et conclusion, en '
                + 'paragraphes.')),
          parts: [
            production({ teil: 1, title: 'Eine formelle E-Mail', estimatedMinutes: 35, maxPoints: 15, grille: 'ecrit',
              written: { minWords: 120, maxChars: 2000 },
              task: 'Un courriel formel (demande, réclamation, candidature à un engagement) avec quatre points imposés (prompt) ; '
                + 'environ 120 à 150 mots.',
              consigne: aide('Lesen Sie die Situation und schreiben Sie eine formelle E-Mail. Behandeln Sie alle Punkte.',
                'Lisez la situation et écrivez un courriel formel en traitant tous les points.') }),
            production({ teil: 2, title: 'Eine Stellungnahme', estimatedMinutes: 55, maxPoints: 25, grille: 'ecrit',
              written: { minWords: 200, maxChars: 3500 },
              task: 'Une prise de position argumentée sur une question de société (énoncé et deux opinions courtes dans le prompt) ; '
                + 'environ 200 à 250 mots.',
              consigne: aide('Lesen Sie die Aufgabe und die Meinungen. Schreiben Sie eine Stellungnahme.',
                'Lisez la consigne et les avis, puis rédigez une prise de position.') }),
          ],
        },
        sprechen: {
          strategies: lignes(
            aide('Sie sprechen mit der Prüferin, die aufgenommen ist. Hören Sie zuerst ganz zu, dann nehmen Sie Ihre Antwort auf.',
              'Vous parlez avec l’examinatrice enregistrée : écoutez d’abord en entier, puis enregistrez votre réponse.'),
            aide('Teil 2: Beschreiben Sie das Bild kurz und sprechen Sie dann über das Thema: Erfahrungen, Vergleich, Meinung.',
              'Partie 2 : décrivez brièvement l’image, puis parlez du thème : expériences, comparaison, avis.'),
            aide('Teil 3: Nehmen Sie Stellung, begründen Sie und gehen Sie auf die Einwände der Prüferin ein.',
              'Partie 3 : prenez position, justifiez et répondez aux objections de l’examinatrice.')),
          parts: [
            production({ teil: 1, title: 'Ein Informationsgespräch', estimatedMinutes: 5, maxPoints: 8, grille: 'oral',
              oral: { maxSeconds: 240 }, supports: { audio: 1 },
              task: 'Obtenir et donner des informations dans une situation pratique (s’inscrire à un cours, préparer un séjour) ; '
                + 'l’examinatrice (son) joue l’interlocutrice et pose des questions, avec des pauses pour les réponses.',
              consigne: aide('Sie möchten Informationen bekommen. Hören Sie die Prüferin, stellen Sie Ihre Fragen und antworten '
                + 'Sie auf ihre Fragen.', 'Vous souhaitez obtenir des informations : écoutez l’examinatrice, posez vos questions et '
                + 'répondez aux siennes.') }),
            production({ teil: 2, title: 'Über ein Bild sprechen', estimatedMinutes: 6, maxPoints: 10, grille: 'oral',
              oral: { maxSeconds: 240 }, supports: { audio: 1, images: 1 },
              task: 'Une photo (image) sur un thème du sujet ; l’élève la décrit, l’interprète et relie le thème à son expérience ; '
                + 'l’examinatrice (son) pose ensuite deux questions d’approfondissement.',
              consigne: aide('Beschreiben Sie das Bild und sprechen Sie über das Thema. Beantworten Sie dann die Fragen der '
                + 'Prüferin.', 'Décrivez l’image et parlez du thème, puis répondez aux questions de l’examinatrice.') }),
            production({ teil: 3, title: 'Diskussion', estimatedMinutes: 9, maxPoints: 12, grille: 'oral',
              oral: { maxSeconds: 300 }, supports: { audio: 1 },
              task: 'Discuter une thèse (dans la description, avec deux points de vue opposés) ; l’examinatrice (son) défend la '
                + 'position contraire et relance deux fois, avec des pauses pour les réponses.',
              consigne: aide('Diskutieren Sie mit der Prüferin. Nehmen Sie Stellung, begründen Sie und reagieren Sie auf ihre '
                + 'Einwände.', 'Discutez avec l’examinatrice : prenez position, justifiez et répondez à ses objections.') }),
          ],
        },
      },
    },
  },

  // Sujets, situations et prénoms déjà pris : modèles P2 B2 et examens de passage B2 (titres et thèmes des trois variantes).
  dejaPris: {
    titres: [...passage.dejaPris.titres, ...Object.values(passage.variantes).map((variante) => variante.title)],
    situations: [...passage.dejaPris.situations, ...Object.values(passage.variantes).flatMap((variante) => variante.themes)],
    prenoms: passage.dejaPris.prenoms,
  },
};

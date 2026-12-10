// Examen de passage B1 (lot C1, EVO-017) : structure imposée aux trois variantes (formes parallèles), thèmes réservés à
// chaque variante, sujets déjà pris par les modèles P2 de l'espace exercices. Rédaction des variantes : lot R11.
// Structure reprise des modèles P2 B1 (content/exercices/source/b1/certification-{1,2}.mjs), elle-même alignée sur les
// descriptions publiques des épreuves (formats imités, jamais copiés) ; profil de contrôle : level-profiles.mjs, b1.bank.exam.
// Consignes et stratégies en allemand simple avec traduction (bi(), « [fr] »), comme toutes les consignes du B1.
import { MENTION_EXAMEN, bi, fermee, lignes, production } from '../../lib.mjs';

export default {
  levelId: 'b1',
  examen: {
    title: 'Examen de passage B1',
    description: 'Examen de fin du niveau B1 : quatre épreuves chronométrées (Lesen 65 min, Hören 40 min, Schreiben 60 min, '
      + 'Sprechen 15 min) ; Lesen et Hören sur 30 points, Schreiben et Sprechen sur 100 ; le niveau est validé avec 60 % dans '
      + `chaque épreuve. ${MENTION_EXAMEN}`,
    passPercent: 60,
    variants: [1, 2, 3],
    settings: {
      successCriteria: 'Niveau B1 validé avec au moins 60 % des points dans chacune des quatre épreuves (Lesen, Hören, Schreiben, '
        + 'Sprechen). Les productions écrites et orales sont notées sur une grille de 20 points, ramenée aux points de la partie.',
    },
  },

  epreuves: {
    lesen: {
      minutes: 65,
      strategies: lignes(
        bi('Die Zeit läuft für die ganze Prüfung. Planen Sie: Teil 1 etwa 10 Minuten, Teil 2 etwa 20, Teil 3 etwa 10, Teil 4 etwa 15, '
          + 'Teil 5 etwa 10 Minuten.', 'Le chronomètre tourne pour toute l’épreuve. Prévoyez : partie 1 environ 10 minutes, partie 2 '
          + 'environ 20, partie 3 environ 10, partie 4 environ 15, partie 5 environ 10.'),
        bi('Lesen Sie zuerst die Aufgaben. Suchen Sie dann im Text die Stelle, die zur Aufgabe passt.',
          'Lisez d’abord les questions, puis cherchez dans le texte le passage qui leur correspond.'),
        bi('Die richtige Lösung sagt oft dasselbe mit anderen Wörtern. Ein Wort aus dem Text allein ist noch kein Beweis.',
          'La bonne réponse dit souvent la même chose avec d’autres mots. Un mot repris du texte ne prouve rien à lui seul.'),
        bi('Teil 3: Prüfen Sie alle Wünsche der Person. Eine Anzeige passt nur, wenn alles stimmt.',
          'Partie 3 : vérifiez toutes les attentes de la personne. Une annonce ne convient que si tout correspond.'),
        bi('Teil 4: Fragen Sie sich bei jedem Beitrag nur, ob die Person dafür oder dagegen ist.',
          'Partie 4 : pour chaque commentaire, demandez-vous seulement si la personne est pour ou contre.')),
      parts: [
        fermee({ teil: 1, title: 'Einen Blogbeitrag lesen', estimatedMinutes: 10, items: 6, formats: ['rf'], words: [230, 300],
          task: 'Un article de blog personnel (230 à 300 mots, au passé) sur une expérience ; 6 affirmations vrai ou faux dans l’ordre '
            + 'du texte, au moins deux de chaque.',
          consigne: bi('Lesen Sie den Blogbeitrag und die Aussagen 1 bis 6. Wählen Sie jeweils: richtig oder falsch.',
            'Lisez l’article de blog et les affirmations 1 à 6. Choisissez chaque fois : vrai ou faux.') }),
        fermee({ teil: 2, title: 'Zwei Zeitungsartikel lesen', estimatedMinutes: 20, items: 6, formats: ['c3'], words: [340, 420],
          task: 'Deux articles de presse (A et B, environ 180 mots chacun) sur des sujets différents ; trois questions à trois choix '
            + 'par article (« Text A: … »).',
          consigne: bi('Lesen Sie die zwei Zeitungsartikel und die Aufgaben 1 bis 6. Wählen Sie jeweils a, b oder c.',
            'Lisez les deux articles de journal et les questions 1 à 6. Choisissez chaque fois a, b ou c.') }),
        fermee({ teil: 3, title: 'Anzeigen und Personen', estimatedMinutes: 10, items: 7, formats: ['c4'], words: [260, 340],
          task: 'Dix annonces a à j (offres, cours, services) et sept personnes avec leurs attentes ; chaque question propose trois '
            + 'annonces et « keine Anzeige » ; pour exactement une personne, aucune annonce ne convient.',
          consigne: bi('Sieben Personen suchen ein Angebot. Lesen Sie die Anzeigen a bis j. Welche Anzeige passt zu welcher Person? '
            + 'Für eine Person passt keine Anzeige.', 'Sept personnes cherchent une offre. Lisez les annonces a à j. Quelle annonce '
            + 'convient à quelle personne ? Pour une personne, aucune annonce ne convient.') }),
        fermee({ teil: 4, title: 'Meinungen zu einem Thema', estimatedMinutes: 15, items: 7, formats: ['rf'], words: [280, 380],
          task: 'Une question posée par un journal et sept courts commentaires de lecteurs (40 à 55 mots) ; pour chaque personne, '
            + '« X ist dafür. Richtig oder falsch? » ; trois à quatre personnes pour, les autres contre.',
          consigne: bi('Lesen Sie die Frage und die sieben Beiträge. Ist die Person dafür? Wählen Sie jeweils: richtig oder falsch.',
            'Lisez la question et les sept commentaires. La personne est-elle pour ? Choisissez chaque fois : vrai ou faux.') }),
        fermee({ teil: 5, title: 'Regeln und Informationen lesen', estimatedMinutes: 10, items: 4, formats: ['c3|c4'], words: [170, 240],
          task: 'Un texte de règles (règlement, conditions de participation, consignes d’un service), 190 à 250 mots, avec intertitres '
            + 'en capitales ; 4 questions à trois ou quatre choix sur des détails pratiques.',
          consigne: bi('Lesen Sie den Text und die Aufgaben 1 bis 4. Wählen Sie jeweils die richtige Antwort.',
            'Lisez le texte et les questions 1 à 4. Choisissez chaque fois la bonne réponse.') }),
      ],
    },
    hoeren: {
      minutes: 40,
      strategies: lignes(
        bi('Jeder Text kommt zweimal. Lesen Sie vor dem Hören die Aufgaben und achten Sie auf Zeit, Ort, Grund und Meinung.',
          'Chaque document passe deux fois. Avant l’écoute, lisez les questions et soyez attentif à l’heure, au lieu, à la raison '
            + 'et à l’opinion.'),
        bi('Beim ersten Hören wählen Sie eine Lösung, beim zweiten Hören kontrollieren Sie sie.',
          'À la première écoute, choisissez une réponse ; à la seconde, vérifiez-la.'),
        bi('Vorsicht: Oft nennt jemand zuerst eine Möglichkeit und entscheidet sich dann anders.',
          'Attention : souvent, quelqu’un cite d’abord une possibilité, puis décide autrement.'),
        bi('Teil 4: Merken Sie sich, wer welche Meinung hat. Die Moderatorin oder der Moderator kann auch eine Lösung sein.',
          'Partie 4 : retenez qui défend quelle opinion. L’animatrice ou l’animateur peut aussi être la réponse.')),
      parts: [
        fermee({ teil: 1, title: 'Kurze Texte', estimatedMinutes: 10, items: 10, formats: ['rf', 'c3'], seconds: [95, 125],
          supports: { audio: 5 },
          task: 'Cinq textes courts (18 à 25 s) : message sur un répondeur, annonce en gare ou en magasin, information à la radio ; '
            + 'deux questions par texte (vrai ou faux, puis trois choix), le même son rattaché aux deux questions.',
          consigne: bi('Sie hören fünf kurze Texte, jeden Text zweimal. Zu jedem Text gibt es zwei Aufgaben.',
            'Vous entendez cinq textes courts, chacun deux fois. Chaque texte a deux questions.') }),
        fermee({ teil: 2, title: 'Eine Führung oder ein Vortrag', estimatedMinutes: 8, items: 5, formats: ['c3'], seconds: [70, 100],
          supports: { audio: 1 },
          task: 'Une personne présente un lieu ou une activité à un groupe (visite, accueil, information pratique), 70 à 100 s ; '
            + '5 questions à trois choix dans l’ordre du texte.',
          consigne: bi('Sie hören einen Text zweimal. Lesen Sie zuerst die Aufgaben 1 bis 5 und wählen Sie dann jeweils a, b oder c.',
            'Vous entendez un texte deux fois. Lisez d’abord les questions 1 à 5, puis choisissez chaque fois a, b ou c.') }),
        fermee({ teil: 3, title: 'Ein Gespräch', estimatedMinutes: 10, items: 7, formats: ['rf'], seconds: [85, 110],
          supports: { audio: 1 },
          task: 'Une conversation informelle entre deux personnes (85 à 110 s) sur un projet, un souvenir ou un problème ; '
            + '7 affirmations vrai ou faux dans l’ordre de la conversation.',
          consigne: bi('Sie hören ein Gespräch zweimal. Lesen Sie zuerst die Aussagen 1 bis 7. Sind sie richtig oder falsch?',
            'Vous entendez une conversation deux fois. Lisez d’abord les affirmations 1 à 7. Sont-elles vraies ou fausses ?') }),
        fermee({ teil: 4, title: 'Eine Radiodiskussion', estimatedMinutes: 12, items: 8, formats: ['c3'], seconds: [120, 150],
          supports: { audio: 1 },
          task: 'Un débat radiophonique (120 à 150 s) : l’animateur ou l’animatrice et deux invités aux avis différents ; « Wer sagt '
            + 'das? » avec les trois personnes en choix, chacune réponse au moins deux fois.',
          consigne: bi('Sie hören eine Diskussion im Radio zweimal. Lesen Sie zuerst die Aussagen 1 bis 8. Wer sagt was?',
            'Vous entendez un débat à la radio deux fois. Lisez d’abord les affirmations 1 à 8. Qui dit quoi ?') }),
      ],
    },
    schreiben: {
      minutes: 60,
      strategies: lignes(
        bi('Planen Sie: Teil 1 etwa 20 Minuten, Teil 2 etwa 25, Teil 3 etwa 15, jeweils mit zwei Minuten zum Kontrollieren.',
          'Prévoyez : partie 1 environ 20 minutes, partie 2 environ 25, partie 3 environ 15, avec chaque fois deux minutes de relecture.'),
        bi('Schreiben Sie zu jedem Punkt der Aufgabe mindestens zwei Sätze. Ein fehlender Punkt kostet viele Punkte.',
          'Écrivez au moins deux phrases sur chaque point de la tâche. Un point oublié coûte beaucoup de points.'),
        bi('Verbinden Sie Ihre Sätze: weil, deshalb, obwohl, außerdem, zum Schluss.',
          'Reliez vos phrases : weil, deshalb, obwohl, außerdem, zum Schluss.'),
        bi('Achten Sie auf die Anrede: du in Teil 1, Sie in Teil 3. Im Forum schreiben Sie ohne Anrede.',
          'Attention au registre : du dans la partie 1, Sie dans la partie 3. Sur le forum, pas de formule d’appel.')),
      parts: [
        production({ teil: 1, title: 'Eine E-Mail an eine Freundin oder einen Freund', estimatedMinutes: 20, maxPoints: 40, grille: 'ecrit',
          written: { minWords: 70, maxChars: 1000 },
          task: 'Courriel personnel d’environ 80 mots : raconter un événement, le commenter, proposer quelque chose ; trois points '
            + 'imposés (« • Beschreiben Sie … • Begründen Sie … • Machen Sie einen Vorschlag … »), registre du.',
          consigne: bi('Lesen Sie die Situation und die Aufgabe. Schreiben Sie Ihren Text in das Feld unten.',
            'Lisez la situation et la tâche. Écrivez votre texte dans le champ ci-dessous.') }),
        production({ teil: 2, title: 'Ein Beitrag in einem Forum', estimatedMinutes: 25, maxPoints: 40, grille: 'ecrit',
          written: { minWords: 70, maxChars: 1000 },
          task: 'Contribution d’environ 80 mots à un forum : une question de société et un commentaire déjà publié (30 à 50 mots) ; '
            + 'donner son avis, le justifier par un exemple, réagir au commentaire.',
          consigne: bi('Lesen Sie die Frage im Forum und den Beitrag. Schreiben Sie Ihre Meinung in das Feld unten.',
            'Lisez la question du forum et la contribution. Écrivez votre avis dans le champ ci-dessous.') }),
        production({ teil: 3, title: 'Eine formelle Nachricht', estimatedMinutes: 15, maxPoints: 20, grille: 'ecrit',
          written: { minWords: 50, maxChars: 600 },
          task: 'Message poli d’environ 50 mots à une personne en position officielle (responsable, enseignante, médecin, '
            + 'service) : s’excuser, expliquer, demander ; registre Sie.',
          consigne: bi('Lesen Sie die Situation. Schreiben Sie eine höfliche Nachricht in das Feld unten.',
            'Lisez la situation. Écrivez un message poli dans le champ ci-dessous.') }),
      ],
    },
    sprechen: {
      minutes: 15,
      strategies: lignes(
        bi('Hier hören Sie die Rolle Ihrer Gesprächspartnerin oder Ihres Gesprächspartners und nehmen Ihre Antworten auf.',
          'Ici, vous entendez le rôle de votre interlocutrice ou interlocuteur et vous enregistrez vos réponses.'),
        bi('Machen Sie sich zu jedem Punkt ein paar Stichwörter, aber lesen Sie keinen fertigen Text vor.',
          'Préparez quelques mots-clés pour chaque point, mais ne lisez pas un texte rédigé.'),
        bi('Teil 1: Reagieren Sie auf jeden Vorschlag, machen Sie eigene Vorschläge und einigen Sie sich am Ende.',
          'Partie 1 : réagissez à chaque proposition, faites les vôtres et mettez-vous d’accord à la fin.'),
        bi('Teil 2: Folgen Sie den fünf Schritten: Thema, eigene Erfahrung, Situation in Ihrem Land, Vor- und Nachteile, Schluss.',
          'Partie 2 : suivez les cinq étapes : sujet, expérience personnelle, situation dans votre pays, avantages et inconvénients, '
            + 'conclusion.')),
      parts: [
        production({ teil: 1, title: 'Gemeinsam etwas planen', estimatedMinutes: 5, maxPoints: 34, grille: 'oral', oral: { maxSeconds: 180 },
          supports: { audio: 1 },
          task: 'Organiser quelque chose avec un partenaire simulé (son de 35 à 45 s : ses propositions) ; cinq points de planification '
            + 'listés (« PLANUNG ») ; réagir, proposer, s’accorder.',
          consigne: bi('Hören Sie die Vorschläge Ihres Gesprächspartners oder Ihrer Gesprächspartnerin. Planen Sie dann gemeinsam und '
            + 'nehmen Sie Ihre Antwort auf.', 'Écoutez les propositions de votre interlocuteur ou interlocutrice. Planifiez ensuite '
            + 'ensemble et enregistrez votre réponse.') }),
        production({ teil: 2, title: 'Ein Thema präsentieren', estimatedMinutes: 6, maxPoints: 46, grille: 'oral', oral: { maxSeconds: 240 },
          supports: { audio: 1 },
          task: 'Deux sujets au choix (A, B) et les cinq étapes de la présentation ; un son court de l’examinatrice lance la '
            + 'présentation (environ trois minutes).',
          consigne: bi('Wählen Sie ein Thema, A oder B. Präsentieren Sie es in etwa drei Minuten.',
            'Choisissez un sujet, A ou B. Présentez-le en trois minutes environ.') }),
        production({ teil: 3, title: 'Über die Präsentationen sprechen', estimatedMinutes: 4, maxPoints: 20, grille: 'oral',
          oral: { maxSeconds: 150 }, supports: { audio: 3 },
          task: 'Trois sons : la courte présentation du partenaire simulé, puis les questions sur le sujet A et sur le sujet B ; '
            + 'l’élève réagit, pose une question et répond aux questions de son propre sujet.',
          consigne: bi('Hören Sie die Präsentation und reagieren Sie darauf. Hören Sie dann die Fragen zu Ihrem Thema und antworten Sie.',
            'Écoutez la présentation et réagissez. Écoutez ensuite les questions sur votre sujet et répondez-y.') }),
      ],
    },
  },

  // Thèmes réservés : chaque variante tire ses situations de sa liste, sans emprunter celles d'une autre variante ni des
  // modèles P2 (dejaPris). Les thèmes viennent du cours B1 (arbeit, gesundheit, lernen, konsum, medien, kultur…).
  variantes: {
    1: { title: 'Arbeit und Ausbildung', themes: [
      'premier emploi, stage ou apprentissage', 'formation continue et reconversion', 'collègues, horaires et pauses au travail',
      'entretien d’embauche et candidature spontanée', 'petit boulot d’étudiant ou travail saisonnier', 'créer une petite entreprise '
        + 'ou un atelier'] },
    2: { title: 'Gesundheit und Ernährung', themes: [
      'alimentation : cantine, végétarien, cuisiner soi-même', 'sport en club ou en plein air, se remettre en forme', 'sommeil, '
        + 'stress et pauses', 'chez le médecin ou à la pharmacie : prévention, vaccins, conseils', 'une journée sans écran ou sans '
        + 'sucre', 'cours de premiers soins exclus (P2) : préférer un cours de cuisine ou de yoga'] },
    3: { title: 'Medien und Kultur', themes: [
      'smartphone et réseaux sociaux au quotidien', 'lire : bibliothèque, club de lecture, livres numériques', 'musique, chorale, '
        + 'concert de quartier', 'cinéma, série, festival de films', 'jeux de société et soirées jeux', 'musée ou exposition (hors '
        + 'gratuité des musées, sujet B2 de P2)'] },
  },

  // Sujets, situations et prénoms des modèles P2 B1 (« Leben in der Stadt », « Unterwegs und miteinander ») : à ne pas reprendre.
  dejaPris: {
    titres: ['Leben in der Stadt', 'Unterwegs und miteinander'],
    situations: ['jardin partagé (blog de Mareike)', 'bibliothèque ouverte sans personnel à Hagenbrück', 'annonces de cours : '
      + 'natation, guitare, atelier vélo, café des langues, cuisine, course, couture, baby-sitting, smartphone pour seniors, danse',
    'centre-ville sans voitures', 'salle commune de l’immeuble Lindenhof', 'refuge pour animaux', 'conversation de Selin et Paul',
    'débat ville ou campagne', 'fête de quartier racontée à Daniel', 'ouverture des magasins le dimanche', 'réunion de la gérance',
    'fête de la cour avec Lukas', 'animal de compagnie en appartement, marché ou supermarché', 'offres de voyage',
    'conditions de participation', 'premier jour du cours de premiers soins', 'retour de vacances', 'bénévolat et vie quotidienne',
    'annuler un rendez-vous'],
    prenoms: ['Mareike', 'Ilse', 'Tomasz', 'Gabriele', 'Selin', 'Paul', 'Tanja Kaminski', 'Robert Vogt', 'Daniel', 'Holger',
      'Herr Albers', 'Lukas', 'Mira', 'Kai', 'Ulrike Brandt', 'Bettina Kurz', 'Jens Martin', 'Stefan Falk', 'Ben', 'Hannah',
      'Sabine Holm', 'Jakob Brenner', 'Frau Weidner'],
  },
};

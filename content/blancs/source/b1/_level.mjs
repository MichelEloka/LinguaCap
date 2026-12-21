// Examens blancs B1 (lot C2, EVO-018 et EVO-020) : sujets prévus et leur format, structure imposée de chaque format,
// thèmes réservés, sujets déjà pris. Formats : content/blancs/formats.mjs (confirmés sur les pages publiques des organismes,
// 10 décembre 2026) ; profil de contrôle : level-profiles.mjs, MOCK_FORMATS. Rédaction : lots R14 (goethe-1) et R15 (telc-2).
// Le Zertifikat B1 (examen commun du Goethe-Institut et de l'ÖSD) reprend la structure de l'examen de passage B1 (mêmes
// parties, consignes et stratégies), conforme à la description publique (5, 4, 3 et 3 tâches ; 65, 40, 60 et 15 minutes).
// Consignes et stratégies du B1 : allemand [fr] français (bi()).
import passage from '../../../examens/source/b1/_level.mjs';
import { bi, fermee, lignes, production } from '../../lib.mjs';

const { lesen, hoeren, schreiben, sprechen } = passage.epreuves;

export default {
  levelId: 'b1',
  banque: {
    title: 'Examens blancs B1',
    description: 'Examens blancs complets du niveau B1, chronométrés comme le jour de l’examen, au format d’un certificat '
      + '(Zertifikat B1 du Goethe-Institut et de l’ÖSD, Zertifikat Deutsch / telc Deutsch B1), avec corrigé détaillé à la fin. '
      + 'Sujets originaux LinguaKarl. LinguaKarl n’est affilié à aucun organisme certificateur.',
  },

  sujets: [
    { numero: 1, format: 'goethe-b1', title: 'Umwelt und Alltag', themes: [
      'réparer plutôt que jeter : café de réparation, objets d’occasion', 'économiser l’énergie à la maison et au bureau',
      'un potager urbain, une initiative de quartier', 'acheter local : marché paysan, coopérative, panier de légumes',
      'les déchets d’un festival, une fête sans plastique', 'se déplacer autrement : covoiturage, vélo-cargo, abonnement'] },
    { numero: 2, format: 'telc-b1', title: 'Vereine, Ehrenamt und Freizeit', themes: [
      'le bénévolat : aide aux devoirs, banque alimentaire, accueil de nouveaux arrivants', 'un club de sport ou de musique : '
        + 'adhésion, cotisation, assemblée', 'organiser un tournoi, une fête d’été ou une exposition', 'un échange linguistique '
        + 'et un tandem', 'louer une salle, réserver un car, une réclamation à une agence', 'les loisirs créatifs : atelier de '
        + 'poterie, chorale, théâtre amateur'] },
  ],

  structures: {
    // Zertifikat B1 (Goethe-Institut et ÖSD) : quatre modules, Lesen 65 min (5 tâches), Hören 40 min (4 tâches), Schreiben
    // 60 min (3 textes), Sprechen 15 min (binôme : planifier, exposé, retour et question).
    'goethe-b1': {
      epreuves: {
        lesen: { strategies: lesen.strategies, parts: lesen.parts },
        hoeren: { strategies: hoeren.strategies, parts: hoeren.parts },
        schreiben: { strategies: schreiben.strategies, parts: schreiben.parts },
        sprechen: { strategies: sprechen.strategies, parts: sprechen.parts },
      },
    },

    // Zertifikat Deutsch / telc Deutsch B1 : Lesen (3 parties) et Sprachbausteine (2 parties) en 90 min, Hören (ca. 30 min,
    // 3 parties), Schreiben (30 min, 1 partie), Sprechen (ca. 15 min, 3 parties, binôme, 20 min de préparation).
    'telc-b1': {
      epreuves: {
        lesen: {
          strategies: lignes(
            bi('Lesen und Sprachbausteine bilden einen Block von 90 Minuten: etwa 55 Minuten Lesen, 35 Minuten Sprachbausteine.',
              'Lesen et Sprachbausteine forment un bloc de 90 minutes : environ 55 minutes de lecture, 35 de Sprachbausteine.'),
            bi('Lesen Teil 1: Lesen Sie zuerst die Texte, dann die Überschriften. Fünf Überschriften bleiben übrig.',
              'Lesen, partie 1 : lisez d’abord les textes, puis les titres ; cinq titres restent sans texte.'),
            bi('Lesen Teil 3: Nicht für jede Situation gibt es eine passende Anzeige. Jede Anzeige passt höchstens einmal.',
              'Lesen, partie 3 : chaque annonce convient au plus une fois ; deux annonces ne servent pas.'),
            bi('Sprachbausteine: Lesen Sie den ganzen Satz. Achten Sie auf Kasus, Verbform, Präpositionen und Konnektoren.',
              'Sprachbausteine : lisez toute la phrase ; regardez le cas, la forme du verbe, les prépositions et les connecteurs.'),
            bi('Beantworten Sie alle Fragen: Eine leere Antwort bringt keinen Punkt.', 'Répondez à toutes les questions : une '
              + 'réponse vide ne rapporte aucun point.')),
          parts: [
            fermee({ teil: 1, title: 'Texte und Überschriften', estimatedMinutes: 15, items: 5, formats: ['liste'], liste: 10,
              words: [300, 400],
              task: 'Cinq textes courts (55 à 80 mots : brèves, annonces de magazine, extraits de lettres de lecteurs), numérotés 1 à '
                + '5 ; liste partagée de dix titres (a à j), cinq titres en trop, proches par le thème ; compréhension globale.',
              consigne: bi('Lesen Sie die Texte 1 bis 5 und die Überschriften a bis j. Welche Überschrift passt zu welchem Text?',
                'Lisez les textes 1 à 5 et les titres a à j. Quel titre convient à chaque texte ?') }),
            fermee({ teil: 2, title: 'Ein Zeitungsartikel', estimatedMinutes: 20, items: 5, formats: ['c3'], words: [350, 450],
              task: 'Un article de presse (350 à 450 mots) sur un sujet de société proche du quotidien ; 5 questions à trois choix '
                + 'dans l’ordre du texte, réponses reformulées ; compréhension détaillée.',
              consigne: bi('Lesen Sie den Artikel und die Aufgaben. Welche Lösung (a, b oder c) ist richtig?',
                'Lisez l’article et les questions. Quelle réponse (a, b ou c) est juste ?') }),
            fermee({ teil: 3, title: 'Anzeigen', estimatedMinutes: 20, items: 10, formats: ['liste'], liste: 12, words: [380, 500],
              task: 'Dix situations de personnes (« Situation 1 · … ») et douze petites annonces a à l (30 à 45 mots chacune) ; liste partagée '
                + 'de douze choix (« Anzeige a » … « Anzeige l ») ; chaque annonce sert au plus une fois, deux restent ; '
                + 'compréhension sélective (une condition de la situation écarte les annonces voisines).',
              consigne: bi('Lesen Sie die Situationen 1 bis 10 und die Anzeigen a bis l. Welche Anzeige passt zu welcher Situation?',
                'Lisez les situations 1 à 10 et les annonces a à l. Quelle annonce convient à chaque situation ?') }),
            fermee({ skill: 'sprachbausteine', teil: 1, title: 'Ein Brief mit Lücken', estimatedMinutes: 15, items: 10,
              formats: ['c3'], words: [150, 220],
              task: 'Une lettre ou un courriel semi-formel (150 à 220 mots) avec dix trous numérotés (1 à 10) ; pour chaque trou, '
                + 'trois mots ou formes grammaticales (article, préposition, forme verbale, connecteur, pronom) ; une seule forme '
                + 'juste dans la phrase. La question rappelle le trou (« Lücke 1 ») ; l’explication cite la règle.',
              consigne: bi('Lesen Sie den Brief. Welches Wort (a, b oder c) passt in die Lücken 1 bis 10?',
                'Lisez la lettre. Quel mot (a, b ou c) convient dans les trous 1 à 10 ?') }),
            fermee({ skill: 'sprachbausteine', teil: 2, title: 'Ein Text mit Lücken', estimatedMinutes: 20, items: 10,
              formats: ['liste'], liste: 15, words: [150, 220],
              task: 'Un texte informatif ou un courriel (150 à 220 mots) avec dix trous numérotés (1 à 10) ; banque partagée de quinze mots '
                + '(partagee()), cinq mots en trop ; chaque mot sert au plus une fois ; vocabulaire et mots de liaison du B1.',
              consigne: bi('Lesen Sie den Text. Welches Wort aus der Liste passt in die Lücken 1 bis 10? Jedes Wort passt nur '
                + 'einmal; fünf Wörter bleiben übrig.', 'Lisez le texte. Quel mot de la liste convient dans les trous 1 à 10 ? '
                + 'Chaque mot sert une seule fois ; cinq mots restent.') }),
          ],
        },
        hoeren: {
          strategies: lignes(
            bi('Sie hören jeden Text zweimal. Lesen Sie vor dem ersten Hören die Aussagen.', 'Chaque document passe deux fois. '
              + 'Lisez les affirmations avant la première écoute.'),
            bi('Teil 2: Die Aussagen folgen dem Interview. Markieren Sie beim ersten Hören, beim zweiten kontrollieren Sie.',
              'Partie 2 : les affirmations suivent l’entretien ; répondez à la première écoute, vérifiez à la seconde.'),
            bi('Eine Aussage ist nur richtig, wenn alle Teile stimmen.', 'Une affirmation n’est vraie que si toutes ses parties le sont.')),
          parts: [
            fermee({ teil: 1, title: 'Nachrichten im Radio', estimatedMinutes: 8, items: 5, formats: ['rf'], seconds: [120, 170],
              supports: { audio: 5 },
              task: 'Cinq brèves d’un journal radio régional (25 à 35 s chacune, une voix) ; une affirmation vrai ou faux par brève, '
                + 'rattachée à son son.',
              consigne: bi('Sie hören fünf Nachrichten zweimal. Sind die Aussagen richtig oder falsch?',
                'Vous entendez cinq brèves deux fois. Les affirmations sont-elles vraies ou fausses ?') }),
            fermee({ teil: 2, title: 'Ein Interview', estimatedMinutes: 12, items: 10, formats: ['rf'], seconds: [200, 260],
              supports: { audio: 1 },
              task: 'Un entretien radiophonique (200 à 260 s) avec une personne qui parle de son engagement, de son métier ou d’un '
                + 'projet ; 10 affirmations vrai ou faux dans l’ordre de l’entretien, le son placé sur chaque question.',
              consigne: bi('Sie hören ein Interview zweimal. Sind die Aussagen richtig oder falsch?',
                'Vous entendez un entretien deux fois. Les affirmations sont-elles vraies ou fausses ?') }),
            fermee({ teil: 3, title: 'Kurze Texte', estimatedMinutes: 10, items: 5, formats: ['rf'], seconds: [120, 170],
              supports: { audio: 5 },
              task: 'Cinq documents courts (25 à 35 s : message sur un répondeur, annonce, conseil à la radio) ; une affirmation vrai '
                + 'ou faux par document, rattachée à son son.',
              consigne: bi('Sie hören fünf kurze Texte zweimal. Sind die Aussagen richtig oder falsch?',
                'Vous entendez cinq documents courts deux fois. Les affirmations sont-elles vraies ou fausses ?') }),
          ],
        },
        schreiben: {
          strategies: lignes(
            bi('Lesen Sie die Situation genau. Behandeln Sie alle vier Punkte, jeden in zwei bis drei Sätzen.',
              'Lisez la situation avec soin ; traitez les quatre points, deux ou trois phrases pour chacun.'),
            bi('Achten Sie auf Anrede, Gruß, Absätze und eine sinnvolle Reihenfolge der Punkte.',
              'Soignez l’appel, la formule finale, les paragraphes et l’ordre des points.'),
            bi('Planen Sie fünf Minuten, schreiben Sie zwanzig und kontrollieren Sie fünf Minuten.',
              'Prévoyez cinq minutes de plan, vingt d’écriture, cinq de relecture.')),
          parts: [
            production({ teil: 1, title: 'Ein Brief', estimatedMinutes: 30, maxPoints: 20, grille: 'ecrit',
              written: { minWords: 80, maxChars: 1500 },
              task: 'Une situation personnelle ou semi-formelle (répondre à une lettre, demander un service, se plaindre poliment) '
                + 'avec quatre points imposés (prompt) ; lettre ou courriel d’environ 100 à 120 mots.',
              consigne: bi('Lesen Sie die Situation und schreiben Sie einen Brief. Behandeln Sie alle vier Punkte.',
                'Lisez la situation et écrivez une lettre en traitant les quatre points.') }),
          ],
        },
        sprechen: {
          strategies: lignes(
            bi('Sie haben 20 Minuten Vorbereitungszeit für alle drei Teile. Notieren Sie Stichwörter, keine ganzen Sätze.',
              'Vous avez 20 minutes de préparation pour les trois parties : notez des mots-clés, pas des phrases entières.'),
            bi('Ihr Partner oder Ihre Partnerin ist aufgenommen. Hören Sie zu und reagieren Sie auf das, was gesagt wird.',
              'Votre partenaire est enregistré : écoutez et réagissez à ce qu’il dit.'),
            bi('Teil 3: Machen Sie Vorschläge, begründen Sie, gehen Sie auf die Vorschläge ein und einigen Sie sich.',
              'Partie 3 : proposez, justifiez, répondez aux propositions et mettez-vous d’accord.')),
          parts: [
            production({ teil: 1, title: 'Kontakt aufnehmen', estimatedMinutes: 3, maxPoints: 5, grille: 'oral',
              oral: { maxSeconds: 150 }, supports: { audio: 1 },
              task: 'Faire connaissance : la partenaire (son) se présente et pose deux questions ; l’élève se présente, répond et '
                + 'pose une question à son tour (points d’appui affichés : Herkunft, Wohnort, Arbeit, Sprachen, Freizeit).',
              consigne: bi('Hören Sie Ihre Partnerin. Stellen Sie sich vor, antworten Sie auf ihre Fragen und fragen Sie zurück.',
                'Écoutez votre partenaire. Présentez-vous, répondez à ses questions et posez-lui une question.') }),
            production({ teil: 2, title: 'Über ein Thema sprechen', estimatedMinutes: 6, maxPoints: 7, grille: 'oral',
              oral: { maxSeconds: 240 }, supports: { audio: 1 },
              task: 'Une courte information de presse (4 à 6 lignes, dans la description) sur un thème de société ; l’élève résume, '
                + 'donne son avis et ses expériences ; la partenaire (son) réagit et pose une question.',
              consigne: bi('Lesen Sie die Information. Berichten Sie, was Sie gelesen haben, und sagen Sie Ihre Meinung. Reagieren '
                + 'Sie auf Ihre Partnerin.', 'Lisez l’information. Résumez-la, donnez votre avis et réagissez à votre partenaire.') }),
            production({ teil: 3, title: 'Gemeinsam etwas planen', estimatedMinutes: 6, maxPoints: 8, grille: 'oral',
              oral: { maxSeconds: 240 }, supports: { audio: 1 },
              task: 'Organiser ensemble quelque chose (fête, sortie, aide à un ami) avec quatre points à régler (liste dans la '
                + 'description) ; la partenaire (son) propose et réagit, avec des pauses pour les réponses.',
              consigne: bi('Planen Sie gemeinsam mit Ihrer Partnerin. Machen Sie Vorschläge und reagieren Sie auf ihre Vorschläge.',
                'Planifiez avec votre partenaire : proposez et réagissez à ses propositions.') }),
          ],
        },
      },
    },
  },

  // Sujets, situations et prénoms déjà pris : modèles P2 B1 et examens de passage B1 (titres et thèmes des trois variantes).
  dejaPris: {
    titres: [...passage.dejaPris.titres, ...Object.values(passage.variantes).map((variante) => variante.title)],
    situations: [...passage.dejaPris.situations, ...Object.values(passage.variantes).flatMap((variante) => variante.themes)],
    prenoms: passage.dejaPris.prenoms,
  },
};

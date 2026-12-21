// Formats des examens blancs (EVO-018, EVO-020 ; plan vague 4 §2.2, §4.2, §5.4 ; lot C2). Lu par la construction
// (build-exercices.mjs --kind blanc), le profil des formats (level-profiles.mjs, MOCK_FORMATS) et les contrôles.
//
// Règle absolue : formats IMITÉS d'après les pages publiques des organismes (structure seulement : épreuves, ordre,
// parties, durées, mode de l'oral, préparation) ; aucun sujet officiel, Modellsatz, Übungstest, manuel ni contenu de la
// Deutsche Welle lu ou repris ; aucun PDF ouvert ; rien de resource-langue/. Nom exact de l'examen, sans logo, avec
// « Sujet original LinguaKarl » et la non-affiliation (décision Q6).
//
// Confirmation (lot C2, 10 décembre 2026) : pages HTML des organismes, en lecture seule. Chaque format garde ses sources
// (URL, date) et la liste des lignes confirmées et non confirmées. Les nombres de questions, les points et le seuil de
// réussite ne figurent sur aucune page HTML (seulement dans des PDF, non ouverts) : ce sont des choix LinguaKarl,
// marqués « LinguaKarl » ci-dessous et présentés comme tels (« seuil retenu par LinguaKarl »).
//
// Formats retirés (non confirmés) : voir RETIRES en fin de fichier.

/** Date de consultation des pages publiques. */
export const CONSULTATION = '2026-12-10';

const TELC = 'https://www.telc.net/sprachpruefungen';
const OSD = 'https://osd.at/portfolio-item';

/** Seuil retenu par LinguaKarl quand l'organisme ne le publie pas sur une page HTML (60 %, usage des examens du CECRL). */
export const SEUIL_LINGUACAP = 60;

/** Compétences notées (skills) : identifiant, libellé allemand (pages des organismes), épreuve d'origine, mode, compétence. */
export const COMPETENCES_NOTEES = Object.freeze({
  lesen: Object.freeze({ label: 'Lesen', mode: 'closed', competence: 'lecture' }),
  sprachbausteine: Object.freeze({ label: 'Sprachbausteine', mode: 'closed', competence: 'lecture' }),
  hoeren: Object.freeze({ label: 'Hören', mode: 'closed', competence: 'ecoute' }),
  schreiben: Object.freeze({ label: 'Schreiben', mode: 'written', competence: 'expression-ecrite' }),
  sprechen: Object.freeze({ label: 'Sprechen', mode: 'oral', competence: 'expression-orale' }),
});

const ecritOral = (written, oral = ['sprechen']) => ({
  rule: 'blocks',
  blocks: [
    { id: 'written', label: 'Épreuve écrite', sections: written, passPercent: SEUIL_LINGUACAP },
    { id: 'oral', label: 'Épreuve orale', sections: oral, passPercent: SEUIL_LINGUACAP },
  ],
});

/**
 * Formats confirmés. Champs :
 * - id, family (goethe, telc, osd), levelId, name (nom exact, page de l'organisme), label (« Format de type … »), prepares
 *   (familles des certificats préparés, EVO-019) ;
 * - order : épreuves chronométrées dans l'ordre de l'examen (identifiants du moteur : lesen, hoeren, schreiben, sprechen) ;
 *   sections : libellé et minutes de chaque épreuve chronométrée (préparation de l'oral comprise dans les minutes de
 *   Sprechen) ; une épreuve peut regrouper plusieurs compétences notées (bloc Lesen + Schreiben, Lesen + Sprachbausteine) ;
 * - skills : compétences notées dans l'ordre, avec leur épreuve chronométrée (section) et leur nombre de parties (page) ;
 * - profil (LinguaKarl, non publié par l'organisme) : questions par compétence fermée, points par compétence de production ;
 * - scoring : règle de réussite (sections : chaque épreuve ; blocks : écrit et oral) ; oral : mode et préparation ;
 * - sources : pages lues ; confirme / nonConfirme : lignes vérifiées ou non sur ces pages.
 */
export const FORMATS_BLANCS = Object.freeze({
  'telc-a1': {
    id: 'telc-a1', family: 'telc', levelId: 'a1',
    name: 'Start Deutsch 1 / telc Deutsch A1',
    label: 'Format de type Start Deutsch 1 / telc Deutsch A1',
    prepares: ['telc'],
    order: ['hoeren', 'lesen', 'sprechen'],
    sections: { hoeren: { label: 'Hören', minutes: 20 }, lesen: { label: 'Lesen und Schreiben', minutes: 45 },
      sprechen: { label: 'Sprechen', minutes: 15 } },
    skills: [{ id: 'hoeren', section: 'hoeren', parts: 3 }, { id: 'lesen', section: 'lesen', parts: 3 },
      { id: 'schreiben', section: 'lesen', parts: 2 }, { id: 'sprechen', section: 'sprechen', parts: 3 }],
    profil: { items: { hoeren: 15, lesen: 15 }, points: { schreiben: 15, sprechen: 15 } },
    scoring: ecritOral(['hoeren', 'lesen']),
    oral: { mode: 'group', preparationMinutes: 0 },
    sources: [{ url: `${TELC}/zertifikatspruefung/deutsch/start-deutsch-1-/-telc-deutsch-a1/`, consulted: CONSULTATION },
      { url: 'https://www.telc.net/en/language-examinations/certificate-exams/german/start-german1-telc-german-a1/', consulted: CONSULTATION }],
    confirme: ['nom « Start Deutsch 1 / telc Deutsch A1 »', 'épreuve écrite : Hören (3 parties, ca. 20 min) puis Lesen et Schreiben '
      + '(3 et 2 parties, 45 min ensemble), sans pause', 'épreuve orale : Sprechen, 3 parties, ca. 15 min, en règle générale 4 '
      + 'participants, sans préparation', 'pas de passation partielle (« kann NICHT als Teilprüfung abgelegt werden »)'],
    nonConfirme: ['questions et points (LinguaKarl : 15 + 15 questions, 15 points d’écrit, 15 d’oral)',
      'règle de réussite (LinguaKarl : 60 % à l’écrit et 60 % à l’oral)',
      'identité avec le Goethe-Zertifikat A1 (goethe.de refuse l’accès automatique) : « goethe » absent de prepares'],
  },
  'osd-a1': {
    id: 'osd-a1', family: 'osd', levelId: 'a1',
    name: 'ÖSD Zertifikat A1 (ZA1)',
    label: 'Format de type ÖSD Zertifikat A1 (ZA1)',
    prepares: ['osd'],
    order: ['lesen', 'hoeren', 'schreiben', 'sprechen'],
    sections: { lesen: { label: 'Lesen', minutes: 25 }, hoeren: { label: 'Hören', minutes: 10 },
      schreiben: { label: 'Schreiben', minutes: 20 }, sprechen: { label: 'Sprechen', minutes: 10 } },
    skills: [{ id: 'lesen', section: 'lesen', parts: 3 }, { id: 'hoeren', section: 'hoeren', parts: 3 },
      { id: 'schreiben', section: 'schreiben', parts: 2 }, { id: 'sprechen', section: 'sprechen', parts: 3 }],
    profil: { items: { lesen: 15, hoeren: 12 }, points: { schreiben: 15, sprechen: 15 } },
    scoring: ecritOral(['lesen', 'hoeren', 'schreiben']),
    oral: { mode: 'solo', preparationMinutes: 0 },
    sources: [{ url: `${OSD}/osd-zertifikat-a1-za1/`, consulted: CONSULTATION }],
    confirme: ['nom « ÖSD Zertifikat A1 (ZA1) »', 'deux modules : écrit (Lesen, Hören, Schreiben) et oral (Sprechen), passés et '
      + 'certifiés séparément ou ensemble', 'Lesen : 3 tâches, 25 min', 'Hören : 3 tâches, ca. 10 min', 'Schreiben : un formulaire '
      + 'et un texte simple, 20 min', 'Sprechen : 3 tâches (présentation courte, description d’image simple, jeu de rôle), ca. '
      + '10 min ; vidéo d’exemple : épreuve individuelle'],
    nonConfirme: ['ordre des épreuves le jour de l’examen (ordre de la page retenu)', 'préparation de l’oral (aucune retenue)',
      'questions et points (LinguaKarl)', 'règle de réussite (LinguaKarl : 60 % dans chaque module)'],
  },
  'telc-a2': {
    id: 'telc-a2', family: 'telc', levelId: 'a2',
    name: 'Start Deutsch 2 / telc Deutsch A2',
    label: 'Format de type Start Deutsch 2 / telc Deutsch A2',
    prepares: ['telc'],
    order: ['hoeren', 'lesen', 'sprechen'],
    sections: { hoeren: { label: 'Hören', minutes: 20 }, lesen: { label: 'Lesen und Schreiben', minutes: 50 },
      sprechen: { label: 'Sprechen', minutes: 15 } },
    skills: [{ id: 'hoeren', section: 'hoeren', parts: 3 }, { id: 'lesen', section: 'lesen', parts: 3 },
      { id: 'schreiben', section: 'lesen', parts: 2 }, { id: 'sprechen', section: 'sprechen', parts: 3 }],
    profil: { items: { hoeren: 15, lesen: 15 }, points: { schreiben: 15, sprechen: 15 } },
    scoring: ecritOral(['hoeren', 'lesen']),
    oral: { mode: 'pair', preparationMinutes: 0 },
    sources: [{ url: `${TELC}/deutsch/start-deutsch-2-telc-deutsch-a2/`, consulted: CONSULTATION }],
    confirme: ['nom « Start Deutsch 2 / telc Deutsch A2 »', 'épreuve écrite : Hören (3 parties, ca. 20 min) puis Lesen (3 parties) '
      + 'et Schreiben (2 parties) en 50 min, sans pause', 'épreuve orale : Sprechen, 3 parties, ca. 15 min, en règle générale 2 '
      + 'participants, sans préparation', 'pas de passation partielle'],
    nonConfirme: ['questions et points (LinguaKarl)', 'règle de réussite (LinguaKarl : 60 % à l’écrit et 60 % à l’oral)'],
  },
  'osd-a2': {
    id: 'osd-a2', family: 'osd', levelId: 'a2',
    name: 'ÖSD Zertifikat A2 (ZA2)',
    label: 'Format de type ÖSD Zertifikat A2 (ZA2)',
    prepares: ['osd'],
    order: ['lesen', 'hoeren', 'schreiben', 'sprechen'],
    sections: { lesen: { label: 'Lesen', minutes: 30 }, hoeren: { label: 'Hören', minutes: 15 },
      schreiben: { label: 'Schreiben', minutes: 30 }, sprechen: { label: 'Sprechen', minutes: 10 } },
    skills: [{ id: 'lesen', section: 'lesen', parts: 2 }, { id: 'hoeren', section: 'hoeren', parts: 3 },
      { id: 'schreiben', section: 'schreiben', parts: 1 }, { id: 'sprechen', section: 'sprechen', parts: 2 }],
    profil: { items: { lesen: 12, hoeren: 15 }, points: { schreiben: 15, sprechen: 15 } },
    scoring: ecritOral(['lesen', 'hoeren', 'schreiben']),
    oral: { mode: 'solo', preparationMinutes: 0 },
    sources: [{ url: `${OSD}/osd-zertifikat-a2-za2/`, consulted: CONSULTATION }],
    confirme: ['nom « ÖSD Zertifikat A2 (ZA2) »', 'deux modules : écrit (Lesen, Hören, Schreiben) et oral (Sprechen)',
      'Lesen : 2 tâches de formats différents (compréhension globale et détaillée), 30 min', 'Hören : 3 tâches, ca. 15 min',
      'Schreiben : un courriel personnel en réponse à un texte, 30 min', 'Sprechen : 2 tâches (se présenter à partir de 5 thèmes, '
        + 'planifier une activité commune), ca. 10 min ; vidéos d’épreuve individuelle et en binôme'],
    nonConfirme: ['ordre des épreuves (ordre de la page retenu)', 'préparation de l’oral (aucune retenue)',
      'questions et points (LinguaKarl)', 'règle de réussite (LinguaKarl : 60 % dans chaque module)'],
  },
  'goethe-b1': {
    id: 'goethe-b1', family: 'goethe', levelId: 'b1',
    name: 'Zertifikat B1 (Goethe-Institut et ÖSD)',
    label: 'Format de type Zertifikat B1 (Goethe-Institut et ÖSD)',
    prepares: ['goethe', 'osd'],
    order: ['lesen', 'hoeren', 'schreiben', 'sprechen'],
    sections: { lesen: { label: 'Lesen', minutes: 65 }, hoeren: { label: 'Hören', minutes: 40 },
      schreiben: { label: 'Schreiben', minutes: 60 }, sprechen: { label: 'Sprechen', minutes: 15 } },
    skills: [{ id: 'lesen', section: 'lesen', parts: 5 }, { id: 'hoeren', section: 'hoeren', parts: 4 },
      { id: 'schreiben', section: 'schreiben', parts: 3 }, { id: 'sprechen', section: 'sprechen', parts: 3 }],
    profil: { items: { lesen: 30, hoeren: 30 }, points: { schreiben: 100, sprechen: 100 } },
    scoring: { rule: 'sections', passPercent: SEUIL_LINGUACAP },
    oral: { mode: 'pair', preparationMinutes: 0 },
    sources: [{ url: `${OSD}/osd-zertifikat-b1-zb1/`, consulted: CONSULTATION }],
    confirme: ['examen commun : « Gemeinschaftsprodukt von ÖSD, Goethe-Institut (GI) und dem Lern- und Forschungszentrum der '
      + 'Universität Freiburg/Schweiz », proposé par l’ÖSD et le Goethe-Institut', 'quatre modules (Lesen, Hören, Schreiben, '
      + 'Sprechen), passés et certifiés séparément ou ensemble', 'Lesen : 5 tâches, 65 min', 'Hören : 4 tâches, ca. 40 min',
      'Schreiben : 3 textes, 60 min', 'Sprechen : épreuve en binôme (individuelle par exception), planifier ensemble, exposé '
        + 'court, retour et question, ca. 15 min'],
    nonConfirme: ['page du Goethe-Institut (goethe.de refuse l’accès automatique)', 'ordre des épreuves (ordre de la page retenu)',
      'préparation de l’oral (aucune retenue)', 'questions et points (LinguaKarl : structure des examens de passage B1)',
      'règle de réussite (LinguaKarl : 60 % dans chaque module)'],
  },
  'telc-b1': {
    id: 'telc-b1', family: 'telc', levelId: 'b1',
    name: 'Zertifikat Deutsch / telc Deutsch B1',
    label: 'Format de type Zertifikat Deutsch / telc Deutsch B1',
    prepares: ['telc'],
    order: ['lesen', 'hoeren', 'schreiben', 'sprechen'],
    sections: { lesen: { label: 'Lesen und Sprachbausteine', minutes: 90 }, hoeren: { label: 'Hören', minutes: 30 },
      schreiben: { label: 'Schreiben', minutes: 30 }, sprechen: { label: 'Sprechen', minutes: 35 } },
    skills: [{ id: 'lesen', section: 'lesen', parts: 3 }, { id: 'sprachbausteine', section: 'lesen', parts: 2 },
      { id: 'hoeren', section: 'hoeren', parts: 3 }, { id: 'schreiben', section: 'schreiben', parts: 1 },
      { id: 'sprechen', section: 'sprechen', parts: 3 }],
    profil: { items: { lesen: 20, sprachbausteine: 20, hoeren: 20 }, points: { schreiben: 20, sprechen: 20 } },
    scoring: ecritOral(['lesen', 'hoeren', 'schreiben']),
    oral: { mode: 'pair', preparationMinutes: 20 },
    sources: [{ url: `${TELC}/deutsch/zertifikat-deutsch-telc-deutsch-b1/`, consulted: CONSULTATION }],
    confirme: ['nom « Zertifikat Deutsch / telc Deutsch B1 »', 'épreuve écrite : Lesen (3 parties) et Sprachbausteine (2 parties) '
      + 'en 90 min, Hören (3 parties, ca. 30 min), Schreiben (1 partie, 30 min), sans pause', 'épreuve orale : Sprechen, 3 '
      + 'parties, ca. 15 min, en règle générale 2 participants, 20 minutes de préparation'],
    nonConfirme: ['questions et points (LinguaKarl)', 'règle de réussite (LinguaKarl : 60 % à l’écrit et 60 % à l’oral)'],
  },
  'telc-b2': {
    id: 'telc-b2', family: 'telc', levelId: 'b2',
    name: 'telc Deutsch B2',
    label: 'Format de type telc Deutsch B2',
    prepares: ['telc'],
    order: ['lesen', 'hoeren', 'schreiben', 'sprechen'],
    sections: { lesen: { label: 'Lesen und Sprachbausteine', minutes: 90 }, hoeren: { label: 'Hören', minutes: 20 },
      schreiben: { label: 'Schreiben', minutes: 30 }, sprechen: { label: 'Sprechen', minutes: 35 } },
    skills: [{ id: 'lesen', section: 'lesen', parts: 3 }, { id: 'sprachbausteine', section: 'lesen', parts: 2 },
      { id: 'hoeren', section: 'hoeren', parts: 3 }, { id: 'schreiben', section: 'schreiben', parts: 1 },
      { id: 'sprechen', section: 'sprechen', parts: 3 }],
    profil: { items: { lesen: 20, sprachbausteine: 20, hoeren: 20 }, points: { schreiben: 20, sprechen: 20 } },
    scoring: ecritOral(['lesen', 'hoeren', 'schreiben']),
    oral: { mode: 'pair', preparationMinutes: 20 },
    sources: [{ url: `${TELC}/zertifikatspruefung/deutsch/telc-deutsch-b2/`, consulted: CONSULTATION }],
    confirme: ['nom « telc Deutsch B2 »', 'épreuve écrite : Lesen (3 parties) et Sprachbausteine (2 parties) en 90 min, Hören '
      + '(3 parties, ca. 20 min), Schreiben (1 partie, 30 min), sans pause', 'épreuve orale : Sprechen, 3 parties, ca. 15 min, '
      + 'en règle générale 2 participants, 20 minutes de préparation'],
    nonConfirme: ['questions et points (LinguaKarl)', 'règle de réussite (LinguaKarl : 60 % à l’écrit et 60 % à l’oral)'],
  },
  'osd-b2': {
    id: 'osd-b2', family: 'osd', levelId: 'b2',
    name: 'ÖSD Zertifikat B2 (ZB2)',
    label: 'Format de type ÖSD Zertifikat B2 (ZB2)',
    prepares: ['osd'],
    order: ['lesen', 'hoeren', 'schreiben', 'sprechen'],
    sections: { lesen: { label: 'Lesen', minutes: 90 }, hoeren: { label: 'Hören', minutes: 30 },
      schreiben: { label: 'Schreiben', minutes: 90 }, sprechen: { label: 'Sprechen', minutes: 20 } },
    skills: [{ id: 'lesen', section: 'lesen', parts: 4 }, { id: 'hoeren', section: 'hoeren', parts: 2 },
      { id: 'schreiben', section: 'schreiben', parts: 2 }, { id: 'sprechen', section: 'sprechen', parts: 3 }],
    profil: { items: { lesen: 25, hoeren: 20 }, points: { schreiben: 40, sprechen: 30 } },
    scoring: ecritOral(['lesen', 'hoeren', 'schreiben']),
    oral: { mode: 'solo', preparationMinutes: 0 },
    sources: [{ url: `${OSD}/osd-zertifikat-b2-zb2/`, consulted: CONSULTATION }],
    confirme: ['nom « ÖSD Zertifikat B2 (ZB2) »', 'deux modules : écrit (Lesen, Hören, Schreiben) et oral (Sprechen)',
      'Lesen : 4 tâches, 90 min', 'Hören : 2 tâches, ca. 30 min', 'Schreiben : deux textes (courriel formel ; argumentation ou '
        + 'prise de position), 90 min', 'Sprechen : épreuve individuelle ou en binôme, 3 tâches (entretien d’information, '
        + 'discussion d’une image, discussion), individuelle 15 à 20 min (20 retenues)', 'aucune révision de la structure '
        + 'annoncée (version numérique depuis le 1er janvier 2024 ; nouveau règlement d’examen au 1er août 2026 sans '
        + 'changement de structure mentionné)'],
    nonConfirme: ['ordre des épreuves (ordre de la page retenu)', 'préparation de l’oral (aucune retenue)',
      'questions et points (LinguaKarl)', 'règle de réussite (LinguaKarl : 60 % dans chaque module)'],
  },
});

/**
 * Formats du périmètre (décision Q5) retirés faute de confirmation sur une page de l'organisme (plan §4.2 : « un format
 * non confirmé n'est pas rédigé »). Ils reviennent au périmètre si le responsable produit confirme la structure sur la
 * page publique (lecture humaine, HTML seulement) : ajouter alors le format ci-dessus et son sujet dans _level.mjs.
 */
export const RETIRES = Object.freeze({
  'goethe-a2': { name: 'Goethe-Zertifikat A2', raison: 'goethe.de refuse l’accès automatique (HTTP 403, trois pages essayées) ; '
    + 'aucune autre page officielle du Goethe-Institut ne décrit l’examen' },
  'goethe-b2': { name: 'Goethe-Zertifikat B2', raison: 'goethe.de refuse l’accès automatique (HTTP 403) ; aucune autre page '
    + 'officielle du Goethe-Institut ne décrit l’examen' },
  testdaf: { name: 'TestDaF', raison: 'reporté par la décision Q5' },
});

/** Format d'un identifiant, sinon null. */
export const formatOf = (id) => FORMATS_BLANCS[id] ?? null;
/** Formats d'un niveau, dans l'ordre de déclaration. */
export const formatsOfLevel = (levelId) => Object.values(FORMATS_BLANCS).filter((format) => format.levelId === levelId);

/** Mention d'un sujet (décision Q6) : « Sujet original LinguaKarl au format de type … LinguaKarl n’est affilié … ». */
export function mentionBlanc(format) {
  const type = format.label.replace(/^Format de type /, '');
  return `Sujet original LinguaKarl au format de type ${type}. LinguaKarl n’est affilié à aucun organisme certificateur.`;
}

/**
 * Descripteur servi avec chaque sujet (colonne catalogue.exam_variants.format, plan §2.2) : forme fermée, 4 Ko au plus.
 * { family, id, label, prepares, order, skills: [{ id, label, section }], scoring, oral, mention }.
 */
export function descripteur(format) {
  return {
    family: format.family, id: format.id, label: format.label, prepares: [...format.prepares], order: [...format.order],
    skills: format.skills.map(({ id, section }) => ({ id, label: COMPETENCES_NOTEES[id].label, section })),
    scoring: JSON.parse(JSON.stringify(format.scoring)),
    oral: { ...format.oral },
    mention: mentionBlanc(format),
  };
}

package org.linguacap.catalogue;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.linguacap.common.HttpError;

/**
 * Document d'édition d'une version de parcours : réglages, diagnostic, modules (et leur vocabulaire), activités,
 * leçons, questions typées avec corrigés, explications et supports, missions. Un brouillon s'enregistre d'un bloc ;
 * la publication exige un document complet. L'ancien format (questions sans type, sans explication ni clé typée,
 * modules sans vocabulaire) reste accepté : une question sans type est une question à choix.
 * <p>
 * kind : genre de la version (EVO-045) — cours (course), banque d'entraînement de l'espace exercices (practice),
 * modèles d'épreuves au format des certifications (certification) ou banque d'examens de passage (exam, EVO-017). Une
 * banque porte ses métadonnées d'entraînement (practice des modules et des activités) et ses propres contrôles de
 * publication ; un cours n'en porte aucune. Une banque d'examens n'a ni module, ni activité, ni diagnostic, ni
 * évaluation : seulement ses sujets (variants), rangés hors des activités pour qu'aucune route de bibliothèque, de leçon,
 * de corrigé ou d'entraînement ne puisse les servir ; variants est vide pour les autres genres.
 */
public record VersionDocument(UUID id, String levelId, String levelCode, String levelTitle, int number, String status,
                              String kind, String publishedAt, String updatedAt, Settings settings, Diagnostic diagnostic,
                              List<Module> modules, List<Assessment> assessments, List<ExamVariant> variants) {

    public VersionDocument {
        variants = variants == null ? List.of() : variants;
    }

    /** Document sans sujets d'examen (genres antérieurs à EVO-017). */
    public VersionDocument(UUID id, String levelId, String levelCode, String levelTitle, int number, String status,
                           String kind, String publishedAt, String updatedAt, Settings settings, Diagnostic diagnostic,
                           List<Module> modules, List<Assessment> assessments) {
        this(id, levelId, levelCode, levelTitle, number, status, kind, publishedAt, updatedAt, settings, diagnostic,
                modules, assessments, List.of());
    }

    /** Document d'un cours (forme antérieure aux genres de version). */
    public VersionDocument(UUID id, String levelId, String levelCode, String levelTitle, int number, String status,
                           String publishedAt, String updatedAt, Settings settings, Diagnostic diagnostic,
                           List<Module> modules, List<Assessment> assessments) {
        this(id, levelId, levelCode, levelTitle, number, status, COURSE, publishedAt, updatedAt, settings, diagnostic,
                modules, assessments);
    }

    /** Genres de version : un cours est attribuable ; une banque n'est jamais proposée comme un cours. */
    static final String COURSE = "course";
    static final String PRACTICE = "practice";
    static final String CERTIFICATION = "certification";
    /** Banque d'examens de passage (EVO-017) : sujets scellés, servis à Évaluations seulement. */
    static final String EXAM = "exam";
    /**
     * Banque d'examens blancs (EVO-018, EVO-020) : rangée comme une banque d'examens de passage (sujets hors des activités,
     * servis à Évaluations seulement), chaque sujet portant le descripteur de son format ; tous les formats d'un niveau
     * dans une seule version.
     */
    static final String MOCK = "mock";
    static final List<String> VERSION_KINDS = List.of(COURSE, PRACTICE, CERTIFICATION, EXAM, MOCK);
    /** Familles de formats d'examens blancs (linguacap : modèles P2 passés en conditions d'examen). */
    static final Set<String> MOCK_FAMILIES = Set.of("goethe", "telc", "osd", "testdaf", "linguacap");
    /** Règles de réussite d'un format : chaque épreuve, total, blocs (écrit, oral), bandes sans réussite (TestDaF). */
    static final List<String> MOCK_RULES = List.of("sections", "global", "blocks", "bands");
    /** Oral d'un format : groupe simulé (A1), binôme simulé, seul. */
    static final Set<String> ORAL_MODES = Set.of("group", "pair", "solo");
    static final int MAX_MOCK_PREPARATION = 20;
    /** Banque de mots partagée d'une partie (Sprachbausteine) : 15 mots au plus. */
    static final int MAX_SHARED_OPTIONS = 15;
    /** Taille du descripteur de format enregistré (contrainte exam_variants_format_check). */
    static final int MAX_FORMAT_BYTES = 4096;
    /** Mention propre aux examens blancs (décision Q6), exigée dans le descripteur de format. */
    static final String ORIGINAL_SUBJECT = "Sujet original LinguaKarl";
    /** Banque d'examens : 3 sujets au moins pour publier (formes parallèles), 20 au plus ; 20 parties par sujet. */
    static final int MIN_EXAM_VARIANTS = 3;
    static final int MAX_EXAM_VARIANTS = 20;
    static final int MAX_EXAM_PARTS = 20;
    static final int MAX_EXAM_PART_QUESTIONS = 40;
    /** Consigne d'une partie d'examen : les textes à lire du B2 y figurent en entier. */
    static final int MAX_EXAM_INSTRUCTIONS = 12000;
    /** Seuil de chaque épreuve d'un examen de passage, sauf seuil propre (Q11, Q13 : 60 % par épreuve). */
    static final int EXAM_PASS_PERCENT = 60;
    /** Mention exigée dans la présentation de chaque sujet (décision Q18 de P2), apostrophe typographique ou droite. */
    static final String NON_AFFILIATION = "n’est affilié à aucun organisme certificateur";
    /** Réglages enregistrés pour une banque d'examens qui n'en envoie pas (ils ne servent à aucun calcul). */
    static final Settings EXAM_SETTINGS = new Settings(List.of("lecture", "ecoute", "expression-ecrite", "expression-orale"),
            "", EXAM_PASS_PERCENT, 0, 0, 0);
    /** Types d'une banque d'entraînement (un module par type), dans l'ordre de l'espace exercices. */
    static final List<String> PRACTICE_SKILLS = List.of("lecture", "ecoute", "vocabulaire", "grammaire", "prononciation",
            "ecrit", "oral");
    /** Épreuves d'un modèle de certification. */
    static final List<String> SECTIONS = List.of("lesen", "hoeren", "schreiben", "sprechen");
    /** Épreuve orale, toujours la dernière d'un format d'examen blanc. */
    static final String SPEAKING = "sprechen";
    /** Étiquette d'une série : thema:<slug>, gram:<slug>. */
    static final java.util.regex.Pattern TAG = java.util.regex.Pattern.compile("[a-z]+:[a-z0-9]+(-[a-z0-9]+)*");
    static final int MAX_TAGS = 6;
    static final int MAX_TAG = 60;
    static final int MIN_SERIES_QUESTIONS = 6;
    static final int MAX_SERIES_QUESTIONS = 12;
    /** Grille d'une production d'entraînement ou de certification : 3 à 5 critères, 20 points. */
    static final int MIN_PRODUCTION_CRITERIA = 3;
    static final int MAX_PRODUCTION_CRITERIA = 5;
    static final int PRODUCTION_POINTS = 20;

    static final String ID = "[a-z0-9]+(-[a-z0-9]+)*";
    static final Set<String> KINDS = Set.of("lesson", "exercise", "review", "assessment", "mission");
    static final Set<String> COMPETENCES = Set.of("lecture", "ecoute", "expression-ecrite", "expression-orale");
    static final Set<String> USAGES = Set.of("illustration", "audio");
    static final Set<String> TRANSCRIPTS = Set.of("on_demand", "after_answer", "hidden");
    static final Set<String> ASSESSMENT_KINDS = Set.of("midterm", "final");
    static final String CLOSED = "closed";
    static final String WRITTEN = "written";
    static final String ORAL = "oral";
    static final Set<String> MODES = Set.of(CLOSED, WRITTEN, ORAL);
    static final Set<String> ARTICLES = Set.of("der", "die", "das");
    static final Set<String> PARTS_OF_SPEECH = Set.of("noun", "verb", "adjective", "adverb", "preposition",
            "conjunction", "pronoun", "number", "expression", "other");
    /** Un exercice typé se remet en une fois (POST /assessments/exercises) : 30 questions au plus. */
    static final int MAX_TYPED_QUESTIONS = 30;
    static final int MAX_VOCABULARY = 100;
    /** Version allemande des paragraphes de tête d'une description d'exercice ou de mission (EVO-128). */
    static final int MAX_DESCRIPTION_DE = 4000;
    /**
     * Bornes techniques d'une mission, communes au catalogue, à Évaluations, à la base et à l'interface. Les
     * fourchettes propres à chaque niveau (B1 : 90 à 180 s, 1 000 à 1 500 caractères…) sont imposées par le contrôle
     * des contenus.
     */
    static final int MISSION_MIN_SECONDS = 30;
    static final int MISSION_MAX_SECONDS = 300;
    static final int MISSION_MIN_CHARS = 200;
    static final int MISSION_MAX_CHARS = 3000;
    static final int MISSION_MAX_MIN_WORDS = 400;
    static final int MISSION_MAX_CRITERIA = 6;
    static final int MISSION_CRITERION_MAX_ID = 40;
    static final int MISSION_CRITERION_MIN_LABEL = 3;
    static final int MISSION_CRITERION_MAX_LABEL = 200;
    static final int MISSION_CRITERION_MAX_POINTS = 20;

    public record Settings(List<String> expectedCompetences, String successCriteria, int passPercent, int reviewMinutes,
                           int midtermMinutes, int finalMinutes) {}

    public record Diagnostic(String title, String description, List<Question> questions) {}

    /**
     * vocabulary : lexique structuré du module (vide dans l'ancien format) ; practice : type d'exercices d'une banque ou
     * description d'un modèle de certification (null pour un cours).
     */
    public record Module(String id, String title, String objective, List<String> prerequisites, List<Activity> activities,
                         List<VocabularyEntry> vocabulary, ModulePractice practice) {
        public Module(String id, String title, String objective, List<String> prerequisites, List<Activity> activities) {
            this(id, title, objective, prerequisites, activities, List.of(), null);
        }

        public Module(String id, String title, String objective, List<String> prerequisites, List<Activity> activities,
                      List<VocabularyEntry> vocabulary) {
            this(id, title, objective, prerequisites, activities, vocabulary, null);
        }
    }

    /**
     * mission : définition d'une activité « mission » (null pour les autres types) ; practice : étiquettes, difficulté et,
     * pour une partie d'épreuve, son épreuve, son numéro et ses points (null pour un cours).
     */
    public record Activity(String id, String kind, String title, int estimatedMinutes, List<String> competences,
                           Lesson lesson, List<Question> questions, List<Placement> placements, Mission mission,
                           ActivityPractice practice,
                           @JsonInclude(JsonInclude.Include.NON_NULL) String titleDe) {
        /** Activité sans titre allemand (EVO-128). */
        public Activity(String id, String kind, String title, int estimatedMinutes, List<String> competences,
                        Lesson lesson, List<Question> questions, List<Placement> placements, Mission mission,
                        ActivityPractice practice) {
            this(id, kind, title, estimatedMinutes, competences, lesson, questions, placements, mission, practice, null);
        }

        public Activity(String id, String kind, String title, int estimatedMinutes, List<String> competences,
                        Lesson lesson, List<Question> questions, List<Placement> placements) {
            this(id, kind, title, estimatedMinutes, competences, lesson, questions, placements, null, null);
        }

        public Activity(String id, String kind, String title, int estimatedMinutes, List<String> competences,
                        Lesson lesson, List<Question> questions, List<Placement> placements, Mission mission) {
            this(id, kind, title, estimatedMinutes, competences, lesson, questions, placements, mission, null);
        }
    }

    /**
     * Métadonnées d'un module de banque : {skill} pour une banque d'entraînement (vocabulaire, grammaire, lecture, ecoute,
     * prononciation, ecrit, oral) ; {skill: "certification", model, passPercent, sections} pour un modèle d'épreuves.
     * Les champs absents ne sont pas écrits (forme du plan : {skill} seul pour une banque).
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record ModulePractice(String skill, Integer model, Integer passPercent, List<PracticeSection> sections) {
        ModulePractice normalized() {
            return new ModulePractice(skill, model, passPercent, sections == null ? null : sections.stream()
                    .map(section -> new PracticeSection(section.section(), text(section.label()), section.minutes(),
                            section.maxPoints(), section.passPercent(), text(section.strategies())))
                    .toList());
        }
    }

    /** Épreuve d'un modèle (lesen, hoeren, schreiben, sprechen) : durée, points, seuil indicatif et stratégies. */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record PracticeSection(String section, String label, Integer minutes, Integer maxPoints, Integer passPercent,
                                  String strategies) {}

    /**
     * Métadonnées d'une série ou d'une partie d'épreuve : étiquettes (thema:…, gram:…), difficulté (1 découverte,
     * 2 consolidation, 3 défi) et, pour une partie d'un modèle de certification, son épreuve, son numéro (teil) et ses
     * points.
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record ActivityPractice(List<String> tags, Integer difficulty, String section, Integer teil, Integer maxPoints) {
        ActivityPractice normalized() {
            return new ActivityPractice(tags == null ? List.of() : List.copyOf(tags), difficulty, section, teil, maxPoints);
        }
    }

    /**
     * Leçon d'une activité. descriptionDe (EVO-128, exercices et missions) : version allemande des paragraphes de tête de
     * la description (la consigne), qui remplacent en allemand les paragraphes de même rang ; null sans version allemande.
     */
    public record Lesson(String title, String description, String transcript,
                         @JsonInclude(JsonInclude.Include.NON_NULL) String descriptionDe) {
        public Lesson(String title, String description, String transcript) {
            this(title, description, transcript, null);
        }
    }

    /**
     * Question : type choice (null dans l'ancien format), fill, order, match, dictation ou speak. Les choix portent
     * le corrigé d'une question « choice » ; spec porte la clé des autres types. explanation est affichée après la
     * remise, avec le corrigé. promptDe (EVO-128) : version allemande de l'énoncé, que l'élève peut faire traduire
     * (prompt reste le français) ; null sans version allemande.
     */
    public record Question(String id, String type, String prompt, String moduleRef, String explanation,
                           List<Option> options, QuestionSpecs.Spec spec,
                           @JsonInclude(JsonInclude.Include.NON_NULL) String promptDe) {
        public Question(String id, String type, String prompt, String moduleRef, String explanation,
                        List<Option> options, QuestionSpecs.Spec spec) {
            this(id, type, prompt, moduleRef, explanation, options, spec, null);
        }

        public Question(String id, String prompt, String moduleRef, List<Option> options) {
            this(id, QuestionSpecs.CHOICE, prompt, moduleRef, null, options, null);
        }
    }

    /** feedback : retour affiché après la remise si l'élève a choisi ce choix (absent s'il n'y en a pas). */
    public record Option(String id, String label, boolean correct,
                         @JsonInclude(JsonInclude.Include.NON_NULL) String feedback) {
        public Option(String id, String label, boolean correct) {
            this(id, label, correct, null);
        }
    }

    public record Placement(String assetId, int assetVersion, String usage, String alt, String caption,
                            String transcriptVisibility, boolean decorative, String questionId, String optionId) {}

    /**
     * Mission : production orale (oral) et/ou écrite (written) remise dans l'application, avec la liste de
     * vérification que l'élève coche avant l'envoi et, aux niveaux B, la grille de critères notée par le correcteur
     * (criteria : 0 à 6 critères ; absente ou vide, la mission se corrige sans grille comme en A1 et A2). La situation
     * et la consigne sont dans la leçon de l'activité.
     */
    public record Mission(Oral oral, Written written, List<String> checklist, List<Criterion> criteria) {
        /** L'absence de grille vaut une grille vide : la mission est toujours servie avec criteria ([] sans grille). */
        public Mission {
            criteria = criteria == null ? List.of() : criteria;
        }

        public Mission(Oral oral, Written written, List<String> checklist) {
            this(oral, written, checklist, List.of());
        }

        /** Valeurs par défaut (2 min, 1 500 caractères, aucun minimum de mots) et textes sans espaces de bord. */
        Mission normalized() {
            return new Mission(
                    oral == null ? null : new Oral(text(oral.prompt()), oral.maxSeconds() == null ? 120 : oral.maxSeconds(),
                            german(oral.promptDe())),
                    written == null ? null : new Written(text(written.prompt()),
                            written.maxChars() == null ? 1500 : written.maxChars(),
                            written.minWords() == null ? 0 : written.minWords(), german(written.promptDe())),
                    nonNull(checklist).stream().map(VersionDocument::text).toList(),
                    criteria.stream().map(criterion -> new Criterion(criterion.id(), text(criterion.label()),
                            criterion.maxPoints())).toList());
        }
    }

    /** Partie orale : enregistrement de 30 à 300 secondes ; promptDe : consigne en allemand (EVO-128) ou null. */
    public record Oral(String prompt, Integer maxSeconds, @JsonInclude(JsonInclude.Include.NON_NULL) String promptDe) {
        public Oral(String prompt, Integer maxSeconds) {
            this(prompt, maxSeconds, null);
        }
    }

    /**
     * Partie écrite : texte de 200 à 3 000 caractères au plus, avec un nombre minimal de mots (0 à 400) ; promptDe :
     * consigne en allemand (EVO-128) ou null.
     */
    public record Written(String prompt, Integer maxChars, Integer minWords,
                          @JsonInclude(JsonInclude.Include.NON_NULL) String promptDe) {
        public Written(String prompt, Integer maxChars, Integer minWords) {
            this(prompt, maxChars, minWords, null);
        }
    }

    /**
     * Entrée du vocabulaire d'un module. article : der, die, das ou null ; note : précision courte (« + accusatif »,
     * « séparable : an|fangen », « toujours au pluriel ») ; translation : traduction française ; translationEn :
     * traduction anglaise, pour les élèves qui ont choisi l'anglais (EVO-070), ou null (la française la remplace).
     */
    public record VocabularyEntry(String id, String word, String article, String plural, String partOfSpeech,
                                  String translation, String example, String note, VocabularyAudio audio,
                                  String translationEn) {

        /** Entrée sans traduction anglaise. */
        public VocabularyEntry(String id, String word, String article, String plural, String partOfSpeech,
                               String translation, String example, String note, VocabularyAudio audio) {
            this(id, word, article, plural, partOfSpeech, translation, example, note, audio, null);
        }
    }

    /** Son d'une entrée : segment [start, end] (secondes) d'une version de média, publiée avec le parcours. */
    public record VocabularyAudio(String assetId, int assetVersion, double start, double end) {}

    /** Bilan intermédiaire (midterm) ou examen blanc (final) : une partie par compétence. */
    public record Assessment(String kind, String title, String description, List<Part> parts) {}

    /**
     * Partie d'évaluation : questions fermées corrigées automatiquement (closed), ou production écrite (written)
     * ou orale (oral) corrigée avec la grille de critères.
     */
    public record Part(String id, String competence, String mode, String title, String instructions,
                       List<Question> questions, List<Criterion> criteria, List<Placement> placements,
                       @JsonInclude(JsonInclude.Include.NON_NULL) String instructionsDe) {
        /** Partie sans consigne allemande (EVO-128). */
        public Part(String id, String competence, String mode, String title, String instructions,
                    List<Question> questions, List<Criterion> criteria, List<Placement> placements) {
            this(id, competence, mode, title, instructions, questions, criteria, placements, null);
        }
    }

    /** Critère de la grille de correction d'une production, noté sur maxPoints. */
    public record Criterion(String id, String label, int maxPoints) {}

    /**
     * Sujet d'une banque d'examens de passage (EVO-017) : numéro stable (1 à 99 ; un numéro publié ne change jamais de
     * contenu, un sujet renouvelé prend un nouveau numéro), titre, présentation (avec la mention de non-affiliation),
     * épreuves (lesen, hoeren, schreiben, sprechen : libellé, durée, points, seuil, conseils) et parties, corrigés
     * compris. Jamais servi par une route de bibliothèque, de leçon, de corrigé ou d'entraînement.
     */
    public record ExamVariant(int number, String title, String description, List<PracticeSection> sections,
                              List<ExamPart> parts,
                              @JsonInclude(JsonInclude.Include.NON_NULL) MockFormat format) {
        /** Sujet d'examen de passage (sans format). */
        public ExamVariant(int number, String title, String description, List<PracticeSection> sections,
                           List<ExamPart> parts) {
            this(number, title, description, sections, parts, null);
        }
    }

    /**
     * Partie d'un sujet : partie d'évaluation (questions à choix fermées, production écrite ou orale sur grille, supports)
     * rattachée à son épreuve (section), numérotée dans l'épreuve (teil, 1 à 20) et notée sur maxPoints (partie fermée :
     * un point par question ; production : sa grille ramenée à maxPoints). Examen blanc (EVO-020) : skill, compétence
     * notée du format à laquelle la partie compte (Sprachbausteine dans l'épreuve lesen, par exemple) ; sharedOptions,
     * banque de mots commune aux trous d'une partie fermée (chaque question reprend ces choix, un seul juste). Ces deux
     * champs ne sont jamais écrits quand ils sont absents : un sujet de passage garde sa forme enregistrée.
     */
    public record ExamPart(String id, String section, Integer teil, Integer maxPoints, String competence, String mode,
                           String title, String instructions, List<Question> questions, List<Criterion> criteria,
                           List<Placement> placements,
                           @JsonInclude(JsonInclude.Include.NON_NULL) String skill,
                           @JsonInclude(JsonInclude.Include.NON_NULL) List<SharedOption> sharedOptions,
                           @JsonInclude(JsonInclude.Include.NON_NULL) String instructionsDe) {
        /** Partie sans consigne allemande (EVO-128) : paragraphes de tête des consignes en allemand, ou null. */
        public ExamPart(String id, String section, Integer teil, Integer maxPoints, String competence, String mode,
                        String title, String instructions, List<Question> questions, List<Criterion> criteria,
                        List<Placement> placements, String skill, List<SharedOption> sharedOptions) {
            this(id, section, teil, maxPoints, competence, mode, title, instructions, questions, criteria, placements,
                    skill, sharedOptions, null);
        }

        /** Partie d'un sujet de passage. */
        public ExamPart(String id, String section, Integer teil, Integer maxPoints, String competence, String mode,
                        String title, String instructions, List<Question> questions, List<Criterion> criteria,
                        List<Placement> placements) {
            this(id, section, teil, maxPoints, competence, mode, title, instructions, questions, criteria, placements,
                    null, null);
        }
    }

    /** Mot de la banque partagée d'une partie (identifiant du choix, libellé). */
    public record SharedOption(String id, String label) {}

    /**
     * Descripteur de format d'un sujet d'examen blanc (EVO-020, §2.2 du plan) : famille (goethe, telc, osd, testdaf,
     * linguacap), identifiant (« telc-b1 »), nom exact de l'examen visé (« Format de type telc Deutsch B1 », sans logo),
     * description courte facultative, familles des certificats préparés, ordre des épreuves chronométrées, compétences
     * notées, règle de réussite, oral (groupe, binôme ou seul ; préparation comprise dans la durée de Sprechen) et mention
     * (« Sujet original LinguaKarl », non-affiliation). Forme MockFormat du contrat 1.16.0.
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record MockFormat(String family, String id, String label, String summary, List<String> prepares,
                             List<String> order, List<FormatSkill> skills, FormatScoring scoring, FormatOral oral,
                             String mention) {}

    /** Compétence notée d'un format et l'épreuve chronométrée qui la contient. */
    public record FormatSkill(String id, String label, String section) {}

    /**
     * Règle de réussite : sections (chaque épreuve à son seuil), global (total au seuil passPercent, 60 par défaut),
     * blocks (chaque bloc d'épreuves à son seuil : écrit, oral), bands (une bande par épreuve, sans réussite ni échec).
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record FormatScoring(String rule, Integer passPercent, List<FormatBlock> blocks, List<FormatBand> bands) {}

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record FormatBlock(String id, String label, List<String> sections, Integer passPercent) {}

    /** Bande d'estimation (« proche de TDN 4 ») à partir de from %, jamais présentée comme une note officielle. */
    public record FormatBand(int from, String label) {}

    /** Oral : mode (group, pair, solo) et minutes de préparation (0 à 20), comprises dans la durée de Sprechen. */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record FormatOral(String mode, Integer preparationMinutes) {}

    /** Version précise d'un média référencée par la version de parcours. */
    public record MediaRef(String assetId, int version) {}

    /** Point à compléter avant publication : chemin dans le document et explication. */
    public record Issue(String path, String message) {}

    public record Checks(boolean publishable, List<Issue> issues) {}

    /** Contrôle de structure à l'enregistrement : identifiants, tailles et valeurs connues (un brouillon peut être incomplet). */
    static void checkStructure(Settings settings, Diagnostic diagnostic, List<Module> modules) {
        checkStructure(settings, diagnostic, modules, List.of());
    }

    static void checkStructure(Settings settings, Diagnostic diagnostic, List<Module> modules, List<Assessment> assessments) {
        checkStructure(COURSE, settings, diagnostic, modules, assessments);
    }

    /** Genre demandé (null : cours) ; 400 pour un genre inconnu. */
    static String kind(String value) {
        if (value == null) return COURSE;
        if (!VERSION_KINDS.contains(value)) {
            throw HttpError.badRequest("Genre de version inconnu : course (cours), practice (entraînement), certification,"
                    + " exam (examens de passage) ou mock (examens blancs).");
        }
        return value;
    }

    /** Structure selon le genre : seules les banques portent des métadonnées d'entraînement, bornées. */
    static void checkStructure(String kind, Settings settings, Diagnostic diagnostic, List<Module> modules,
                               List<Assessment> assessments) {
        checkStructure(kind, settings, diagnostic, modules, assessments, List.of());
    }

    /**
     * Structure selon le genre, sujets compris : une banque d'examens ne contient que ses sujets (bornés) ; les autres
     * genres n'en portent aucun.
     */
    static void checkStructure(String kind, Settings settings, Diagnostic diagnostic, List<Module> modules,
                               List<Assessment> assessments, List<ExamVariant> variants) {
        if (EXAM.equals(kind) || MOCK.equals(kind)) {
            checkExamStructure(kind, settings, diagnostic, modules, assessments, variants);
            return;
        }
        if (!nonNull(variants).isEmpty()) {
            throw HttpError.badRequest("Seule une banque d’examens de passage ou d’examens blancs porte des sujets d’examen.");
        }
        checkStructureCommon(settings, diagnostic, modules, assessments);
        for (Module module : modules) checkPracticeStructure(kind, module);
    }

    /**
     * Banque d'examens : ni module, ni diagnostic, ni évaluation ; 20 sujets au plus, numéros distincts de 1 à 99, titre
     * rédigé ; épreuves connues une fois chacune ; 20 parties au plus, identifiants uniques dans le sujet, compétence et
     * type connus, consignes de 12 000 caractères, 40 questions et 10 critères au plus ; supports rattachés à leur partie.
     */
    private static void checkExamStructure(String kind, Settings settings, Diagnostic diagnostic, List<Module> modules,
                                           List<Assessment> assessments, List<ExamVariant> variants) {
        boolean mock = MOCK.equals(kind);
        String bank = mock ? "Une banque d’examens blancs" : "Une banque d’examens de passage";
        if (diagnostic != null || !nonNull(modules).isEmpty() || !nonNull(assessments).isEmpty()) {
            throw HttpError.badRequest(bank + " ne contient que ses sujets : ni module, ni activité,"
                    + " ni diagnostic, ni évaluation.");
        }
        if (settings != null) checkSettings(settings);
        List<ExamVariant> list = nonNull(variants);
        if (list.size() > MAX_EXAM_VARIANTS) {
            throw HttpError.badRequest("Une banque d’examens compte " + MAX_EXAM_VARIANTS + " sujets au plus.");
        }
        Set<Integer> numbers = new HashSet<>();
        for (ExamVariant variant : list) {
            if (variant == null || variant.number() < 1 || variant.number() > 99 || !numbers.add(variant.number())) {
                throw HttpError.badRequest("Chaque sujet porte un numéro distinct, de 1 à 99.");
            }
            String name = "du sujet " + variant.number();
            if (text(variant.title()).isEmpty() || text(variant.title()).length() > 120
                    || text(variant.description()).length() > 2000) {
                throw HttpError.badRequest("Donnez un titre de 120 caractères au plus et une présentation de 2 000 caractères"
                        + " au plus au sujet " + variant.number() + ".");
            }
            if (!mock && variant.format() != null) {
                throw HttpError.badRequest("Seul un sujet d’examen blanc porte un format (sujet " + variant.number() + ").");
            }
            if (mock) checkFormatStructure(variant.format(), variant.number());
            Set<String> sections = new HashSet<>();
            if (nonNull(variant.sections()).size() > SECTIONS.size()) {
                throw HttpError.badRequest("Le sujet " + variant.number() + " compte quatre épreuves au plus.");
            }
            for (PracticeSection section : nonNull(variant.sections())) {
                if (section == null || !SECTIONS.contains(section.section()) || !sections.add(section.section())
                        || text(section.label()).length() > 120 || text(section.strategies()).length() > 2000
                        || section.minutes() != null && (section.minutes() < 1 || section.minutes() > 240)
                        || section.maxPoints() != null && (section.maxPoints() < 1 || section.maxPoints() > 200)
                        || section.passPercent() != null && (section.passPercent() < 1 || section.passPercent() > 100)) {
                    throw HttpError.badRequest("Vérifiez les épreuves " + name + " : lesen, hoeren, schreiben, sprechen, une"
                            + " fois chacune, libellé de 120 et conseils de 2 000 caractères au plus.");
                }
            }
            List<ExamPart> parts = nonNull(variant.parts());
            if (parts.size() > MAX_EXAM_PARTS) {
                throw HttpError.badRequest("Le sujet " + variant.number() + " compte " + MAX_EXAM_PARTS + " parties au plus.");
            }
            Set<String> partIds = new HashSet<>();
            for (ExamPart part : parts) {
                requireId(part == null ? null : part.id(), "partie");
                String owner = "la partie " + part.id() + " " + name;
                if (!partIds.add(part.id()) || part.section() != null && !SECTIONS.contains(part.section())
                        || part.teil() != null && (part.teil() < 1 || part.teil() > 20)
                        || part.maxPoints() != null && (part.maxPoints() < 1 || part.maxPoints() > 200)
                        || !COMPETENCES.contains(part.competence()) || !MODES.contains(part.mode())
                        || text(part.title()).length() > 120 || text(part.instructions()).length() > MAX_EXAM_INSTRUCTIONS
                        || text(part.instructionsDe()).length() > MAX_EXAM_INSTRUCTIONS
                        || nonNull(part.criteria()).size() > 10 || nonNull(part.questions()).size() > MAX_EXAM_PART_QUESTIONS) {
                    throw HttpError.badRequest("Vérifiez l’identifiant, l’épreuve, le numéro (1 à 20), les points (1 à 200),"
                            + " la compétence, le type et la consigne de " + owner + ".");
                }
                if (!mock && (part.skill() != null || part.sharedOptions() != null)) {
                    throw HttpError.badRequest("Compétence notée et banque de mots concernent les examens blancs (" + owner + ").");
                }
                if (part.skill() != null && !part.skill().matches("[a-z]{2,30}")) {
                    throw HttpError.badRequest("Compétence notée invalide pour " + owner + ".");
                }
                List<SharedOption> shared = nonNull(part.sharedOptions());
                if (shared.size() > MAX_SHARED_OPTIONS) {
                    throw HttpError.badRequest("La banque de mots de " + owner + " compte " + MAX_SHARED_OPTIONS + " mots au plus.");
                }
                Set<String> sharedIds = new HashSet<>();
                for (SharedOption option : shared) {
                    requireId(option == null ? null : option.id(), "mot de la banque");
                    if (!sharedIds.add(option.id()) || text(option.label()).length() > 120) {
                        throw HttpError.badRequest("Vérifiez la banque de mots de " + owner + ".");
                    }
                }
                checkQuestions(part.questions(), owner, part.sharedOptions() == null ? 8 : MAX_SHARED_OPTIONS);
                Set<String> criterionIds = new HashSet<>();
                for (Criterion criterion : nonNull(part.criteria())) {
                    requireId(criterion == null ? null : criterion.id(), "critère");
                    if (!criterionIds.add(criterion.id()) || text(criterion.label()).length() > 200
                            || criterion.maxPoints() < 1 || criterion.maxPoints() > 100) {
                        throw HttpError.badRequest("Vérifiez la grille de " + owner + ".");
                    }
                }
                checkPlacements(part.placements(), part.questions(), owner);
            }
        }
    }

    /**
     * Descripteur de format d'un sujet d'examen blanc, à l'enregistrement : valeurs connues et tailles bornées (un
     * brouillon peut être incomplet ; la cohérence avec le sujet est contrôlée à la publication, {@link #checkMockBank}).
     */
    static void checkFormatStructure(MockFormat format, int number) {
        if (format == null) return;
        String invalid = "Vérifiez le format du sujet " + number + " : ";
        if (format.family() != null && !format.family().matches("[a-z]{2,20}")
                || format.id() != null && (!format.id().matches(ID) || format.id().length() > 40)
                || text(format.label()).length() > 120 || text(format.summary()).length() > 300
                || text(format.mention()).length() > 300) {
            throw HttpError.badRequest(invalid + "famille, identifiant, nom (120 caractères), description (300 caractères)"
                    + " et mention (300 caractères).");
        }
        List<String> prepares = nonNull(format.prepares());
        if (prepares.size() > 5 || prepares.stream().anyMatch(family -> family == null || !family.matches("[a-z]{2,20}"))
                || new HashSet<>(prepares).size() != prepares.size()) {
            throw HttpError.badRequest(invalid + "cinq familles préparées au plus, sans doublon.");
        }
        List<String> order = nonNull(format.order());
        if (order.size() > SECTIONS.size() || order.stream().anyMatch(section -> !SECTIONS.contains(section))
                || new HashSet<>(order).size() != order.size()) {
            throw HttpError.badRequest(invalid + "ordre des épreuves (lesen, hoeren, schreiben, sprechen, une fois chacune).");
        }
        List<FormatSkill> skills = nonNull(format.skills());
        Set<String> skillIds = new HashSet<>();
        if (skills.size() > 8) throw HttpError.badRequest(invalid + "huit compétences notées au plus.");
        for (FormatSkill skill : skills) {
            if (skill == null || skill.id() == null || !skill.id().matches("[a-z]{2,30}")
                    || !skillIds.add(skill.id()) || text(skill.label()).length() > 80
                    || skill.section() != null && !SECTIONS.contains(skill.section())) {
                throw HttpError.badRequest(invalid + "compétences notées (identifiant unique, libellé, épreuve).");
            }
        }
        FormatScoring scoring = format.scoring();
        if (scoring != null) {
            if (scoring.rule() != null && !MOCK_RULES.contains(scoring.rule())
                    || scoring.passPercent() != null && (scoring.passPercent() < 1 || scoring.passPercent() > 100)
                    || nonNull(scoring.blocks()).size() > SECTIONS.size() || nonNull(scoring.bands()).size() > 8) {
                throw HttpError.badRequest(invalid + "règle de réussite (sections, global, blocks ou bands), seuil, blocs et bandes.");
            }
            Set<String> blockIds = new HashSet<>();
            for (FormatBlock block : nonNull(scoring.blocks())) {
                if (block == null || block.id() == null || !block.id().matches("[a-z]{2,20}")
                        || !blockIds.add(block.id()) || text(block.label()).length() > 80
                        || nonNull(block.sections()).stream().anyMatch(section -> !SECTIONS.contains(section))
                        || block.passPercent() != null && (block.passPercent() < 1 || block.passPercent() > 100)) {
                    throw HttpError.badRequest(invalid + "blocs de la règle (identifiant, libellé, épreuves, seuil).");
                }
            }
            for (FormatBand band : nonNull(scoring.bands())) {
                if (band == null || band.from() < 0 || band.from() > 100 || text(band.label()).isEmpty()
                        || text(band.label()).length() > 80) {
                    throw HttpError.badRequest(invalid + "bandes (seuil de 0 à 100, libellé de 80 caractères).");
                }
            }
        }
        FormatOral oral = format.oral();
        if (oral != null && (oral.mode() != null && !ORAL_MODES.contains(oral.mode())
                || oral.preparationMinutes() != null
                && (oral.preparationMinutes() < 0 || oral.preparationMinutes() > MAX_MOCK_PREPARATION))) {
            throw HttpError.badRequest(invalid + "oral (group, pair ou solo) et préparation de 0 à 20 minutes.");
        }
        if (formatBytes(format) > MAX_FORMAT_BYTES) {
            throw HttpError.badRequest(invalid + "le descripteur dépasse 4 Ko.");
        }
    }

    private static final com.fasterxml.jackson.databind.ObjectMapper FORMAT_JSON = new com.fasterxml.jackson.databind.ObjectMapper();

    static int formatBytes(MockFormat format) {
        try {
            return FORMAT_JSON.writeValueAsBytes(format).length;
        } catch (com.fasterxml.jackson.core.JsonProcessingException error) {
            throw HttpError.badRequest("Le format d’un sujet est illisible.");
        }
    }

    private static void checkPracticeStructure(String kind, Module module) {
        if (COURSE.equals(kind)) {
            if (module.practice() != null || nonNull(module.activities()).stream().anyMatch(activity -> activity.practice() != null)) {
                throw HttpError.badRequest("Seules les banques d’exercices et les modèles de certification portent des"
                        + " métadonnées d’entraînement (module " + module.id() + ").");
            }
            return;
        }
        boolean certification = CERTIFICATION.equals(kind);
        ModulePractice practice = module.practice();
        if (practice != null) {
            String skill = practice.skill();
            if (skill != null && (certification ? !CERTIFICATION.equals(skill) : !PRACTICE_SKILLS.contains(skill))) {
                throw HttpError.badRequest(certification
                        ? "Un modèle de certification porte le type « certification » (module " + module.id() + ")."
                        : "Type d’exercices inconnu dans le module " + module.id() + " : " + String.join(", ", PRACTICE_SKILLS) + ".");
            }
            if (!certification && (practice.model() != null || practice.passPercent() != null || practice.sections() != null)) {
                throw HttpError.badRequest("Un module d’entraînement ne porte que son type (module " + module.id() + ") :"
                        + " modèle, seuil et épreuves concernent les modèles de certification.");
            }
            if (practice.model() != null && (practice.model() < 1 || practice.model() > 9)
                    || practice.passPercent() != null && (practice.passPercent() < 1 || practice.passPercent() > 100)
                    || nonNull(practice.sections()).size() > SECTIONS.size()) {
                throw HttpError.badRequest("Vérifiez le numéro, le seuil et les épreuves du modèle " + module.id() + ".");
            }
            Set<String> sections = new HashSet<>();
            for (PracticeSection section : nonNull(practice.sections())) {
                if (section == null || !SECTIONS.contains(section.section()) || !sections.add(section.section())
                        || text(section.label()).length() > 120 || text(section.strategies()).length() > 2000
                        || section.minutes() != null && (section.minutes() < 1 || section.minutes() > 240)
                        || section.maxPoints() != null && (section.maxPoints() < 1 || section.maxPoints() > 200)
                        || section.passPercent() != null && (section.passPercent() < 1 || section.passPercent() > 100)) {
                    throw HttpError.badRequest("Vérifiez les épreuves du modèle " + module.id() + " : lesen, hoeren,"
                            + " schreiben, sprechen, une fois chacune, libellé de 120 et stratégies de 2 000 caractères au plus.");
                }
            }
        }
        for (Activity activity : nonNull(module.activities())) {
            ActivityPractice meta = activity.practice();
            if (meta == null) continue;
            List<String> tags = nonNull(meta.tags());
            if (tags.size() > MAX_TAGS || tags.stream().anyMatch(tag -> tag == null || tag.length() > MAX_TAG
                    || !TAG.matcher(tag).matches()) || new HashSet<>(tags).size() != tags.size()
                    || meta.difficulty() != null && (meta.difficulty() < 1 || meta.difficulty() > 3)) {
                throw HttpError.badRequest("Vérifiez les étiquettes (6 au plus, thema:… ou gram:…) et la difficulté (1 à 3)"
                        + " de l’activité " + activity.id() + ".");
            }
            if (!certification && (meta.section() != null || meta.teil() != null || meta.maxPoints() != null)) {
                throw HttpError.badRequest("Épreuve, partie et points concernent les modèles de certification (activité "
                        + activity.id() + ").");
            }
            if (meta.section() != null && !SECTIONS.contains(meta.section())
                    || meta.teil() != null && (meta.teil() < 1 || meta.teil() > 20)
                    || meta.maxPoints() != null && (meta.maxPoints() < 1 || meta.maxPoints() > 200)) {
                throw HttpError.badRequest("Vérifiez l’épreuve, le numéro de partie (1 à 20) et les points (1 à 200) de"
                        + " l’activité " + activity.id() + ".");
            }
        }
    }

    private static void checkStructureCommon(Settings settings, Diagnostic diagnostic, List<Module> modules,
                                             List<Assessment> assessments) {
        if (settings == null || modules == null) throw HttpError.badRequest("Le document de version est incomplet.");
        if (modules.size() > 60) throw HttpError.badRequest("Un parcours compte 60 modules au plus.");
        checkSettings(settings);
        Set<String> moduleIds = new HashSet<>();
        Set<String> activityIds = new HashSet<>();
        for (Module module : modules) {
            requireId(module == null ? null : module.id(), "module");
            if (!moduleIds.add(module.id())) throw HttpError.badRequest("Deux modules portent l’identifiant " + module.id() + ".");
            if (text(module.title()).length() > 120 || text(module.objective()).length() > 500) {
                throw HttpError.badRequest("Titre ou objectif trop long dans le module " + module.id() + ".");
            }
            checkVocabulary(module);
            for (Activity activity : nonNull(module.activities())) {
                requireId(activity == null ? null : activity.id(), "activité");
                // Le planning réserve les révisions de module (revision-…), le bilan et l’examen blanc.
                if (activity.id().length() > 40 || activity.id().startsWith("revision-")
                        || Set.of("diagnostic", "bilan-intermediaire", "examen-blanc").contains(activity.id())) {
                    throw HttpError.badRequest("L’identifiant d’activité " + activity.id() + " est trop long ou réservé.");
                }
                if (!activityIds.add(activity.id())) {
                    throw HttpError.badRequest("Deux activités portent l’identifiant " + activity.id() + ".");
                }
                if (!KINDS.contains(activity.kind()) || activity.estimatedMinutes() < 1 || activity.estimatedMinutes() > 240
                        || text(activity.title()).length() > 120 || text(activity.titleDe()).length() > 120
                        || activity.lesson() != null && text(activity.lesson().descriptionDe()).length() > MAX_DESCRIPTION_DE
                        || !COMPETENCES.containsAll(nonNull(activity.competences()))) {
                    throw HttpError.badRequest("Vérifiez le type, le titre, la durée et les compétences de l’activité " + activity.id() + ".");
                }
                checkMissionStructure(activity);
                checkQuestions(activity.questions(), "l’activité " + activity.id());
                checkPlacements(activity.placements(), activity.questions(), "l’activité " + activity.id());
            }
        }
        if (diagnostic != null) checkQuestions(diagnostic.questions(), "diagnostic");
        Set<String> kinds = new HashSet<>();
        for (Assessment assessment : nonNull(assessments)) {
            if (assessment == null || !ASSESSMENT_KINDS.contains(assessment.kind()) || !kinds.add(assessment.kind())
                    || text(assessment.title()).length() > 120 || text(assessment.description()).length() > 2000
                    || nonNull(assessment.parts()).size() > 12) {
                throw HttpError.badRequest("Un parcours compte au plus un bilan et un examen blanc, de 12 parties au plus.");
            }
            Set<String> partIds = new HashSet<>();
            for (Part part : nonNull(assessment.parts())) {
                requireId(part == null ? null : part.id(), "partie");
                if (!partIds.add(part.id()) || !COMPETENCES.contains(part.competence()) || !MODES.contains(part.mode())
                        || text(part.title()).length() > 120 || text(part.instructions()).length() > 4000
                        || text(part.instructionsDe()).length() > 4000 || nonNull(part.criteria()).size() > 10) {
                    throw HttpError.badRequest("Vérifiez la compétence, le type et les consignes de la partie " + part.id() + ".");
                }
                checkQuestions(part.questions(), "la partie " + part.id());
                Set<String> criterionIds = new HashSet<>();
                for (Criterion criterion : nonNull(part.criteria())) {
                    requireId(criterion == null ? null : criterion.id(), "critère");
                    if (!criterionIds.add(criterion.id()) || text(criterion.label()).length() > 200
                            || criterion.maxPoints() < 1 || criterion.maxPoints() > 100) {
                        throw HttpError.badRequest("Vérifiez la grille de la partie " + part.id() + ".");
                    }
                }
                checkPlacements(part.placements(), part.questions(), "la partie " + part.id());
            }
        }
    }

    private static void checkSettings(Settings settings) {
        if (!COMPETENCES.containsAll(nonNull(settings.expectedCompetences()))) {
            throw HttpError.badRequest("Compétence inconnue dans les réglages.");
        }
        if (text(settings.successCriteria()).length() > 2000 || settings.passPercent() < 1 || settings.passPercent() > 100
                || settings.reviewMinutes() < 0 || settings.reviewMinutes() > 120 || settings.midtermMinutes() < 0
                || settings.midtermMinutes() > 240 || settings.finalMinutes() < 0 || settings.finalMinutes() > 300) {
            throw HttpError.badRequest("Vérifiez les critères, le seuil de réussite et les durées des évaluations.");
        }
    }

    /** Une mission ne porte pas de questions ; seule une activité « mission » porte une définition de mission. */
    private static void checkMissionStructure(Activity activity) {
        Mission mission = activity.mission();
        boolean isMission = "mission".equals(activity.kind());
        if (mission != null && !isMission) {
            throw HttpError.badRequest("Seule une activité de type mission porte une mission (" + activity.id() + ").");
        }
        if (isMission && !nonNull(activity.questions()).isEmpty()) {
            throw HttpError.badRequest("Une mission ne comporte pas de questions : retirez-les de " + activity.id() + ".");
        }
        if (mission == null) return;
        Oral oral = mission.oral();
        Written written = mission.written();
        if (oral != null && (text(oral.prompt()).length() > 1000 || text(oral.promptDe()).length() > 1000 || oral.maxSeconds() != null
                && (oral.maxSeconds() < MISSION_MIN_SECONDS || oral.maxSeconds() > MISSION_MAX_SECONDS))
                || written != null && (text(written.prompt()).length() > 1000 || text(written.promptDe()).length() > 1000
                || written.maxChars() != null
                && (written.maxChars() < MISSION_MIN_CHARS || written.maxChars() > MISSION_MAX_CHARS)
                || written.minWords() != null && (written.minWords() < 0 || written.minWords() > MISSION_MAX_MIN_WORDS))
                || nonNull(mission.checklist()).size() > 6
                || nonNull(mission.checklist()).stream().anyMatch(item -> item == null || text(item).length() > 160)) {
            throw HttpError.badRequest("Vérifiez la mission " + activity.id() + " : enregistrement de 30 à 300 s, texte de"
                    + " 200 à 3 000 caractères avec un minimum de 0 à 400 mots, 6 points de vérification au plus.");
        }
        List<Criterion> criteria = mission.criteria();
        if (criteria.size() > MISSION_MAX_CRITERIA) {
            throw HttpError.badRequest("La grille de la mission " + activity.id() + " compte " + MISSION_MAX_CRITERIA
                    + " critères au plus.");
        }
        Set<String> criterionIds = new HashSet<>();
        for (Criterion criterion : criteria) {
            requireId(criterion == null ? null : criterion.id(), "critère");
            if (!criterionIds.add(criterion.id())) {
                throw HttpError.badRequest("Deux critères de la mission " + activity.id() + " portent l’identifiant "
                        + criterion.id() + ".");
            }
            if (criterion.id().length() > MISSION_CRITERION_MAX_ID
                    || text(criterion.label()).length() > MISSION_CRITERION_MAX_LABEL || criterion.maxPoints() < 1
                    || criterion.maxPoints() > MISSION_CRITERION_MAX_POINTS) {
                throw HttpError.badRequest("Vérifiez le critère " + criterion.id() + " de la mission " + activity.id()
                        + " : identifiant de 40 caractères et libellé de 200 caractères au plus, de 1 à 20 points.");
            }
        }
    }

    private static void checkVocabulary(Module module) {
        List<VocabularyEntry> entries = nonNull(module.vocabulary());
        if (entries.size() > MAX_VOCABULARY) {
            throw HttpError.badRequest("Le vocabulaire du module " + module.id() + " compte " + MAX_VOCABULARY + " entrées au plus.");
        }
        Set<String> ids = new HashSet<>();
        for (VocabularyEntry entry : entries) {
            requireId(entry == null ? null : entry.id(), "mot du vocabulaire");
            VocabularyAudio audio = entry.audio();
            if (!ids.add(entry.id()) || text(entry.word()).length() > 80 || entry.article() != null && !ARTICLES.contains(entry.article())
                    || text(entry.plural()).length() > 80
                    || entry.partOfSpeech() != null && !PARTS_OF_SPEECH.contains(entry.partOfSpeech())
                    || text(entry.translation()).length() > 160 || text(entry.translationEn()).length() > 160
                    || text(entry.example()).length() > 300
                    || text(entry.note()).length() > 120
                    || audio != null && (audio.assetId() == null || !audio.assetId().matches("[a-z0-9-]{1,64}")
                            || audio.assetVersion() < 1 || audio.assetVersion() > 9999 || !(audio.start() >= 0)
                            || !(audio.end() > audio.start()) || audio.end() > 3600)) {
                throw HttpError.badRequest("Vérifiez le mot « " + text(entry.word()) + " » du vocabulaire du module " + module.id() + ".");
            }
        }
    }

    /** Un support vise un média versionné et, au besoin, une question ou un choix de réponse de son activité. */
    private static void checkPlacements(List<Placement> placements, List<Question> questions, String owner) {
        Map<String, Set<String>> options = new HashMap<>();
        for (Question question : nonNull(questions)) {
            Set<String> ids = new HashSet<>();
            nonNull(question.options()).forEach(option -> ids.add(option.id()));
            options.put(question.id(), ids);
        }
        for (Placement placement : nonNull(placements)) {
            if (placement == null || placement.assetId() == null || !placement.assetId().matches("[a-z0-9-]{1,64}")
                    || placement.assetVersion() < 1 || placement.assetVersion() > 9999 || !USAGES.contains(placement.usage())
                    || !TRANSCRIPTS.contains(placement.transcriptVisibility())
                    || text(placement.alt()).length() > 300 || text(placement.caption()).length() > 300
                    || placement.questionId() != null && !options.containsKey(placement.questionId())
                    || placement.optionId() != null && (placement.questionId() == null
                            || !options.get(placement.questionId()).contains(placement.optionId()))) {
                throw HttpError.badRequest("Un support de " + owner + " est invalide.");
            }
        }
    }

    static void checkQuestions(List<Question> questions, String owner) {
        checkQuestions(questions, owner, 8);
    }

    /** maxOptions : 8 choix au plus, 15 pour une partie à banque de mots partagée (examen blanc). */
    static void checkQuestions(List<Question> questions, String owner, int maxOptions) {
        Set<String> ids = new HashSet<>();
        for (Question question : nonNull(questions)) {
            requireId(question == null ? null : question.id(), "question");
            if (!ids.add(question.id()) || text(question.prompt()).length() > 500 || text(question.promptDe()).length() > 500
                    || nonNull(question.options()).size() > maxOptions
                    || question.moduleRef() != null && !question.moduleRef().matches(ID)) {
                throw HttpError.badRequest("Vérifiez les questions de " + owner + ".");
            }
            Set<String> optionIds = new HashSet<>();
            for (Option option : nonNull(question.options())) {
                requireId(option == null ? null : option.id(), "choix");
                if (!optionIds.add(option.id()) || text(option.label()).length() > 300) {
                    throw HttpError.badRequest("Vérifiez les choix de la question " + question.id() + ".");
                }
            }
            QuestionSpecs.checkStructure(question, owner);
        }
    }

    /** Complétude exigée à la publication (DEV-056) : tout ce qui manque est listé, rien n'est bloqué en silence. */
    static Checks check(Settings settings, Diagnostic diagnostic, List<Module> modules) {
        return check(settings, diagnostic, modules, List.of());
    }

    static Checks check(Settings settings, Diagnostic diagnostic, List<Module> modules, List<Assessment> assessments) {
        return check(COURSE, settings, diagnostic, modules, assessments);
    }

    /**
     * Complétude selon le genre : un cours comme avant ; une banque d'entraînement ou un modèle de certification
     * ajoute ses propres exigences (types, séries de 6 à 12 questions, productions sur grille, épreuves complètes).
     */
    static Checks check(String kind, Settings settings, Diagnostic diagnostic, List<Module> modules,
                        List<Assessment> assessments) {
        return check(kind, settings, diagnostic, modules, assessments, List.of());
    }

    /**
     * Complétude selon le genre, sujets compris : une banque d'examens se contrôle sur ses seuls sujets (voir
     * {@link #checkExamBank}) ; les autres genres comme avant.
     */
    static Checks check(String kind, Settings settings, Diagnostic diagnostic, List<Module> modules,
                        List<Assessment> assessments, List<ExamVariant> variants) {
        if (EXAM.equals(kind)) return checkExamBank(variants);
        if (MOCK.equals(kind)) return checkMockBank(variants);
        Checks common = checkCommon(settings, diagnostic, modules, assessments);
        if (COURSE.equals(kind)) return common;
        List<Issue> issues = new ArrayList<>(common.issues());
        if (diagnostic != null) issues.add(new Issue("diagnostic", "Une banque d’exercices n’a pas de diagnostic : retirez-le."));
        if (!nonNull(assessments).isEmpty()) {
            issues.add(new Issue("assessments", "Une banque d’exercices n’a ni bilan intermédiaire ni examen blanc : retirez-les."));
        }
        if (PRACTICE.equals(kind)) checkPracticeBank(modules, issues);
        else checkCertification(modules, issues);
        return new Checks(issues.isEmpty(), List.copyOf(issues));
    }

    /** Banque d'entraînement : un type par module, séries de 6 à 12 questions étiquetées, productions sur grille. */
    private static void checkPracticeBank(List<Module> modules, List<Issue> issues) {
        Set<String> skills = new HashSet<>();
        for (int m = 0; m < modules.size(); m++) {
            Module module = modules.get(m);
            String path = "modules[" + m + "]";
            String skill = module.practice() == null ? null : module.practice().skill();
            if (skill == null) {
                issues.add(new Issue(path + ".practice.skill", "Indiquez le type d’exercices du module « " + label(module)
                        + " » (" + String.join(", ", PRACTICE_SKILLS) + ")."));
            } else if (!skills.add(skill)) {
                issues.add(new Issue(path + ".practice.skill", "Deux modules de la banque portent le type « " + skill + " »."));
            }
            for (int a = 0; a < nonNull(module.activities()).size(); a++) {
                Activity activity = module.activities().get(a);
                String at = path + ".activities[" + a + "]";
                String name = "« " + (text(activity.title()).isBlank() ? activity.id() : text(activity.title())) + " »";
                if (!"exercise".equals(activity.kind()) && !"mission".equals(activity.kind())) {
                    issues.add(new Issue(at + ".kind", "Une banque ne contient que des séries d’exercices et des productions : "
                            + name + " est de type « " + activity.kind() + " »."));
                    continue;
                }
                if ("exercise".equals(activity.kind())) {
                    int count = nonNull(activity.questions()).size();
                    if (count < MIN_SERIES_QUESTIONS || count > MAX_SERIES_QUESTIONS) {
                        issues.add(new Issue(at + ".questions", "Une série compte " + MIN_SERIES_QUESTIONS + " à "
                                + MAX_SERIES_QUESTIONS + " questions : " + name + " en a " + count + "."));
                    }
                } else {
                    checkProductionGrid(activity, at, name, issues);
                }
                ActivityPractice meta = activity.practice();
                int tags = meta == null ? 0 : nonNull(meta.tags()).size();
                if (tags < 1) issues.add(new Issue(at + ".practice.tags", "Étiquetez la série " + name + " (thema:…, gram:…)."));
                if (meta == null || meta.difficulty() == null) {
                    issues.add(new Issue(at + ".practice.difficulty", "Indiquez la difficulté de la série " + name
                            + " (1 découverte, 2 consolidation, 3 défi)."));
                }
            }
        }
    }

    /**
     * Modèles de certification : un module par modèle, les quatre épreuves (durée de 5 à 90 min, points, stratégies,
     * seuil de 50 à 80 %), chaque partie rattachée à une épreuve par une activité, numérotée sans trou, points cohérents.
     */
    private static void checkCertification(List<Module> modules, List<Issue> issues) {
        Set<Integer> models = new HashSet<>();
        for (int m = 0; m < modules.size(); m++) {
            Module module = modules.get(m);
            String path = "modules[" + m + "]";
            String name = "« " + label(module) + " »";
            ModulePractice practice = module.practice();
            if (practice == null || !CERTIFICATION.equals(practice.skill())) {
                issues.add(new Issue(path + ".practice.skill", "Le module " + name + " doit décrire un modèle de certification."));
                continue;
            }
            if (practice.model() == null) {
                issues.add(new Issue(path + ".practice.model", "Numérotez le modèle " + name + "."));
            } else if (!models.add(practice.model())) {
                issues.add(new Issue(path + ".practice.model", "Deux modules portent le modèle " + practice.model() + "."));
            }
            if (practice.passPercent() == null || practice.passPercent() < 50 || practice.passPercent() > 80) {
                issues.add(new Issue(path + ".practice.passPercent", "Le seuil indicatif du modèle " + name
                        + " est compris entre 50 et 80 %."));
            }
            Map<String, PracticeSection> sections = new java.util.LinkedHashMap<>();
            nonNull(practice.sections()).forEach(section -> sections.put(section.section(), section));
            List<String> missing = SECTIONS.stream().filter(section -> !sections.containsKey(section)).toList();
            if (!missing.isEmpty()) {
                issues.add(new Issue(path + ".practice.sections", "Le modèle " + name + " comprend les quatre épreuves :"
                        + " ajoutez " + String.join(", ", missing) + "."));
            }
            List<PracticeSection> declared = nonNull(practice.sections());
            for (int s = 0; s < declared.size(); s++) {
                PracticeSection section = declared.get(s);
                String at = path + ".practice.sections[" + s + "]";
                String title = section.section() + " du modèle " + name;
                if (text(section.label()).isBlank()) issues.add(new Issue(at + ".label", "Nommez l’épreuve " + title + "."));
                if (section.minutes() == null || section.minutes() < 5 || section.minutes() > 90) {
                    issues.add(new Issue(at + ".minutes", "L’épreuve " + title + " dure de 5 à 90 minutes."));
                }
                if (section.maxPoints() == null) issues.add(new Issue(at + ".maxPoints", "Indiquez les points de l’épreuve " + title + "."));
                if (section.passPercent() != null && (section.passPercent() < 50 || section.passPercent() > 80)) {
                    issues.add(new Issue(at + ".passPercent", "Le seuil de l’épreuve " + title + " est compris entre 50 et 80 %."));
                }
                if (text(section.strategies()).isBlank()) {
                    issues.add(new Issue(at + ".strategies", "Rédigez les stratégies de l’épreuve " + title + "."));
                }
            }
            Map<String, List<Integer>> teile = new java.util.LinkedHashMap<>();
            Map<String, Integer> points = new HashMap<>();
            for (int a = 0; a < nonNull(module.activities()).size(); a++) {
                Activity activity = module.activities().get(a);
                String at = path + ".activities[" + a + "]";
                String part = "« " + (text(activity.title()).isBlank() ? activity.id() : text(activity.title())) + " »";
                if (!"exercise".equals(activity.kind()) && !"mission".equals(activity.kind())) {
                    issues.add(new Issue(at + ".kind", "Une partie d’épreuve est un exercice ou une production : " + part
                            + " est de type « " + activity.kind() + " »."));
                    continue;
                }
                if ("mission".equals(activity.kind())) checkProductionGrid(activity, at, part, issues);
                ActivityPractice meta = activity.practice();
                if (meta == null || meta.section() == null || !sections.containsKey(meta.section())) {
                    issues.add(new Issue(at + ".practice.section", "Rattachez la partie " + part + " à une épreuve du modèle."));
                    continue;
                }
                if (meta.teil() == null) issues.add(new Issue(at + ".practice.teil", "Numérotez la partie " + part + "."));
                else teile.computeIfAbsent(meta.section(), key -> new ArrayList<>()).add(meta.teil());
                if (meta.maxPoints() == null) issues.add(new Issue(at + ".practice.maxPoints", "Indiquez les points de la partie " + part + "."));
                else points.merge(meta.section(), meta.maxPoints(), Integer::sum);
            }
            for (int s = 0; s < declared.size(); s++) {
                PracticeSection section = declared.get(s);
                String at = path + ".practice.sections[" + s + "]";
                List<Integer> numbers = teile.getOrDefault(section.section(), List.of());
                if (numbers.isEmpty()) {
                    issues.add(new Issue(at, "Ajoutez au moins une partie à l’épreuve " + section.section() + " du modèle " + name + "."));
                    continue;
                }
                List<Integer> sorted = numbers.stream().sorted().toList();
                for (int index = 0; index < sorted.size(); index++) {
                    if (sorted.get(index) != index + 1) {
                        issues.add(new Issue(at, "Les parties de l’épreuve " + section.section() + " du modèle " + name
                                + " sont numérotées de 1 à " + sorted.size() + " sans trou ni doublon."));
                        break;
                    }
                }
                Integer total = points.get(section.section());
                if (section.maxPoints() != null && total != null && !total.equals(section.maxPoints())) {
                    issues.add(new Issue(at + ".maxPoints", "L’épreuve " + section.section() + " du modèle " + name + " compte "
                            + section.maxPoints() + " points, ses parties " + total + "."));
                }
            }
        }
    }

    /**
     * Banque d'examens de passage publiable : au moins trois sujets complets (quatre épreuves avec durée, points et seuil
     * de 50 à 80 % ; parties rattachées à leur épreuve, numérotées sans trou, points cohérents ; questions à choix
     * seulement ; productions avec consigne et grille ; sons sans transcription servie ; mention de non-affiliation) et
     * de structure identique (formes parallèles : épreuves, durées, points, seuils, parties, nombre de questions,
     * critères).
     */
    static Checks checkExamBank(List<ExamVariant> variants) {
        List<Issue> issues = new ArrayList<>();
        List<ExamVariant> list = nonNull(variants);
        if (list.size() < MIN_EXAM_VARIANTS) {
            issues.add(new Issue("variants", "Une banque d’examens de passage compte au moins " + MIN_EXAM_VARIANTS
                    + " sujets pour être publiée (" + list.size() + " à ce jour)."));
        }
        for (int v = 0; v < list.size(); v++) checkExamVariant(list.get(v), "variants[" + v + "]", issues);
        if (!list.isEmpty()) {
            List<String> reference = examShape(list.get(0));
            for (int v = 1; v < list.size(); v++) {
                String difference = firstDifference(reference, examShape(list.get(v)));
                if (difference != null) {
                    issues.add(new Issue("variants[" + v + "]", "Le sujet " + list.get(v).number() + " n’a pas la même"
                            + " structure que le sujet " + list.get(0).number() + " : " + difference + "."));
                }
            }
        }
        return new Checks(issues.isEmpty(), List.copyOf(issues));
    }

    /**
     * Banque d'examens blancs publiable (EVO-018, EVO-020) : au moins un sujet ; chaque sujet complet comme un sujet de
     * passage sur les épreuves de son format (durées, points, seuils, parties numérotées sans trou, questions à choix,
     * productions sur grille, sons sans transcription, mention de non-affiliation) ; format complet et cohérent avec le
     * sujet (ordre = épreuves du sujet, Sprechen en dernier, chaque partie comptée dans une compétence notée de son
     * épreuve, règle de réussite applicable, oral décrit, mention « Sujet original LinguaKarl ») ; banques de mots
     * partagées reprises par chaque question ; formes parallèles : les sujets d'un même format ont la même structure.
     */
    static Checks checkMockBank(List<ExamVariant> variants) {
        List<Issue> issues = new ArrayList<>();
        List<ExamVariant> list = nonNull(variants);
        if (list.isEmpty()) issues.add(new Issue("variants", "Une banque d’examens blancs compte au moins un sujet."));
        Map<String, Integer> firstOfFormat = new java.util.LinkedHashMap<>();
        for (int v = 0; v < list.size(); v++) {
            ExamVariant variant = list.get(v);
            String path = "variants[" + v + "]";
            MockFormat format = variant.format();
            if (format == null) {
                issues.add(new Issue(path + ".format", "Décrivez le format du sujet " + variant.number() + "."));
                checkExamVariant(variant, path, issues);
                continue;
            }
            List<String> order = nonNull(format.order());
            checkExamVariant(variant, path, issues, order, true);
            checkMockFormat(variant, path, issues);
            String id = text(format.id());
            if (id.isEmpty()) continue;
            Integer reference = firstOfFormat.putIfAbsent(id, v);
            if (reference != null) {
                ExamVariant first = list.get(reference);
                if (!java.util.Objects.equals(withoutMention(first.format()), withoutMention(format))) {
                    issues.add(new Issue(path + ".format", "Le sujet " + variant.number() + " décrit le format « " + id
                            + " » autrement que le sujet " + first.number() + "."));
                } else {
                    String difference = firstDifference(mockShape(first), mockShape(variant));
                    if (difference != null) {
                        issues.add(new Issue(path, "Le sujet " + variant.number() + " n’a pas la même structure que le sujet "
                                + first.number() + " du même format : " + difference + "."));
                    }
                }
            }
        }
        return new Checks(issues.isEmpty(), List.copyOf(issues));
    }

    private static MockFormat withoutMention(MockFormat format) {
        return format == null ? null : new MockFormat(format.family(), format.id(), format.label(), format.summary(),
                format.prepares(), format.order(), format.skills(), format.scoring(), format.oral(), null);
    }

    /** Structure d'un sujet blanc : celle d'un sujet de passage, compétence notée de chaque partie comprise. */
    static List<String> mockShape(ExamVariant variant) {
        List<String> shape = new ArrayList<>(examShape(variant));
        nonNull(variant.parts()).stream()
                .sorted(java.util.Comparator.comparingInt((ExamPart part) -> part.section() == null ? 99 : SECTIONS.indexOf(part.section()))
                        .thenComparingInt((ExamPart part) -> part.teil() == null ? 99 : part.teil())
                        .thenComparing(part -> String.valueOf(part.skill())))
                .forEach(part -> shape.add(sectionName(part.section()) + " Teil " + part.teil() + " : compétence "
                        + part.skill() + (part.sharedOptions() == null ? "" : ", banque de " + part.sharedOptions().size() + " mots")));
        return shape;
    }

    /** Cohérence du format avec son sujet (publication d'une banque d'examens blancs). */
    private static void checkMockFormat(ExamVariant variant, String path, List<Issue> issues) {
        MockFormat format = variant.format();
        String at = path + ".format";
        String name = "du sujet " + variant.number();
        if (format.family() == null || !MOCK_FAMILIES.contains(format.family())) {
            issues.add(new Issue(at + ".family", "Indiquez la famille du format " + name + " (goethe, telc, osd, testdaf,"
                    + " linguacap)."));
        }
        if (text(format.id()).isEmpty()) issues.add(new Issue(at + ".id", "Identifiez le format " + name + " (« telc-b1 »)."));
        if (text(format.label()).isEmpty()) {
            issues.add(new Issue(at + ".label", "Nommez le format " + name + " (« Format de type telc Deutsch B1 »)."));
        }
        String mention = text(format.mention()).replace('\'', '’');
        if (!mention.contains(ORIGINAL_SUBJECT) || !mention.contains(NON_AFFILIATION)) {
            issues.add(new Issue(at + ".mention", "La mention du format " + name + " comprend « " + ORIGINAL_SUBJECT
                    + " » et « LinguaKarl n’est affilié à aucun organisme certificateur »."));
        }
        if (nonNull(format.prepares()).isEmpty() || !MOCK_FAMILIES.containsAll(nonNull(format.prepares()))) {
            issues.add(new Issue(at + ".prepares", "Indiquez les certificats que prépare le format " + name
                    + " (goethe, telc, osd, testdaf, linguacap)."));
        }
        List<String> order = nonNull(format.order());
        Set<String> declared = new HashSet<>();
        nonNull(variant.sections()).forEach(section -> declared.add(section.section()));
        if (order.isEmpty() || !declared.equals(new HashSet<>(order))) {
            issues.add(new Issue(at + ".order", "L’ordre des épreuves du format " + name + " reprend exactement les épreuves"
                    + " du sujet."));
        }
        if (order.contains(SPEAKING) && !SPEAKING.equals(order.get(order.size() - 1))) {
            issues.add(new Issue(at + ".order", "Sprechen est la dernière épreuve du format " + name + "."));
        }
        Map<String, FormatSkill> skills = new java.util.LinkedHashMap<>();
        nonNull(format.skills()).forEach(skill -> skills.put(skill.id(), skill));
        if (skills.isEmpty()) issues.add(new Issue(at + ".skills", "Indiquez les compétences notées du format " + name + "."));
        for (FormatSkill skill : skills.values()) {
            if (text(skill.label()).isEmpty() || skill.section() == null || !order.contains(skill.section())) {
                issues.add(new Issue(at + ".skills", "La compétence « " + skill.id() + " » du format " + name
                        + " porte un libellé et appartient à une épreuve du format."));
            }
        }
        Set<String> counted = new HashSet<>();
        List<ExamPart> parts = nonNull(variant.parts());
        for (int p = 0; p < parts.size(); p++) {
            ExamPart part = parts.get(p);
            String partAt = path + ".parts[" + p + "]";
            FormatSkill skill = part.skill() == null ? null : skills.get(part.skill());
            if (skill == null || !java.util.Objects.equals(skill.section(), part.section())) {
                issues.add(new Issue(partAt + ".skill", "Rattachez la partie " + part.id() + " " + name
                        + " à une compétence notée de son épreuve."));
            } else {
                counted.add(skill.id());
            }
            if (part.sharedOptions() != null) checkSharedOptions(part, partAt, name, issues);
        }
        for (FormatSkill skill : skills.values()) {
            if (!counted.contains(skill.id())) {
                issues.add(new Issue(at + ".skills", "Aucune partie " + name + " ne compte pour la compétence « "
                        + skill.id() + " »."));
            }
        }
        FormatScoring scoring = format.scoring();
        String rule = scoring == null ? null : scoring.rule();
        if (rule == null || !MOCK_RULES.contains(rule)) {
            issues.add(new Issue(at + ".scoring.rule", "Indiquez la règle de réussite du format " + name
                    + " (sections, global, blocks ou bands)."));
        } else if ("global".equals(rule) && scoring.passPercent() != null
                && (scoring.passPercent() < 50 || scoring.passPercent() > 80)) {
            issues.add(new Issue(at + ".scoring.passPercent", "Le seuil global du format " + name + " est compris entre 50"
                    + " et 80 %."));
        } else if ("blocks".equals(rule)) {
            List<FormatBlock> blocks = nonNull(scoring.blocks());
            List<String> covered = new ArrayList<>();
            blocks.forEach(block -> covered.addAll(nonNull(block.sections())));
            boolean seuils = blocks.stream().allMatch(block -> block.passPercent() != null
                    && block.passPercent() >= 50 && block.passPercent() <= 80);
            if (blocks.isEmpty() || covered.size() != new HashSet<>(covered).size()
                    || !new HashSet<>(covered).equals(new HashSet<>(order)) || !seuils
                    || blocks.stream().anyMatch(block -> text(block.label()).isEmpty())) {
                issues.add(new Issue(at + ".scoring.blocks", "Les blocs du format " + name + " sont nommés, couvrent chaque"
                        + " épreuve une fois et ont un seuil de 50 à 80 %."));
            }
        } else if ("bands".equals(rule) && nonNull(scoring.bands()).isEmpty()) {
            issues.add(new Issue(at + ".scoring.bands", "Indiquez les bandes d’estimation du format " + name + "."));
        }
        boolean speaking = order.contains(SPEAKING);
        FormatOral oral = format.oral();
        if (oral == null || oral.mode() == null || oral.preparationMinutes() == null) {
            issues.add(new Issue(at + ".oral", "Décrivez l’oral du format " + name + " (group, pair ou solo, et minutes de"
                    + " préparation)."));
        }
        if (speaking && oral != null && oral.preparationMinutes() != null && oral.preparationMinutes() > 0) {
            Integer minutes = nonNull(variant.sections()).stream().filter(section -> SPEAKING.equals(section.section()))
                    .map(PracticeSection::minutes).filter(java.util.Objects::nonNull).findFirst().orElse(null);
            if (minutes != null && oral.preparationMinutes() >= minutes) {
                issues.add(new Issue(at + ".oral.preparationMinutes", "La préparation du format " + name + " est comprise"
                        + " dans la durée de Sprechen (" + minutes + " min) : elle est plus courte."));
            }
        }
        if (!speaking && oral != null && oral.preparationMinutes() != null && oral.preparationMinutes() > 0) {
            issues.add(new Issue(at + ".oral", "Le format " + name + " n’a pas d’épreuve Sprechen : aucune préparation à"
                    + " l’oral."));
        }
    }

    /** Banque de mots : partie fermée, 2 à 15 mots rédigés ; chaque question ne propose que des mots de la banque. */
    private static void checkSharedOptions(ExamPart part, String at, String name, List<Issue> issues) {
        List<SharedOption> shared = part.sharedOptions();
        String label = "la partie " + part.id() + " " + name;
        if (!CLOSED.equals(part.mode())) {
            issues.add(new Issue(at + ".sharedOptions", "Seule une partie fermée porte une banque de mots (" + label + ")."));
            return;
        }
        if (shared.size() < 2 || shared.stream().anyMatch(option -> text(option.label()).isEmpty())) {
            issues.add(new Issue(at + ".sharedOptions", "La banque de mots de " + label + " compte de 2 à "
                    + MAX_SHARED_OPTIONS + " mots rédigés."));
        }
        Map<String, String> words = new HashMap<>();
        shared.forEach(option -> words.put(option.id(), text(option.label())));
        for (Question question : nonNull(part.questions())) {
            boolean same = nonNull(question.options()).stream()
                    .allMatch(option -> text(option.label()).equals(words.get(option.id())));
            if (!same) {
                issues.add(new Issue(at + ".questions", "La question " + question.id() + " de " + label
                        + " ne propose que des mots de la banque, avec les mêmes identifiants et libellés."));
            }
        }
    }

    /** Seuil effectif d'une épreuve d'examen : le sien, sinon 60 %. */
    static int passPercent(PracticeSection section) {
        return section.passPercent() == null ? EXAM_PASS_PERCENT : section.passPercent();
    }

    /** Nom allemand d'une épreuve, pour les messages. */
    static String sectionName(String section) {
        return switch (section == null ? "" : section) {
            case "lesen" -> "Lesen";
            case "hoeren" -> "Hören";
            case "schreiben" -> "Schreiben";
            case "sprechen" -> "Sprechen";
            default -> String.valueOf(section);
        };
    }

    private static void checkExamVariant(ExamVariant variant, String path, List<Issue> issues) {
        checkExamVariant(variant, path, issues, SECTIONS, false);
    }

    /**
     * Sujet complet ; required : épreuves exigées (les quatre pour un examen de passage, celles du format pour un examen
     * blanc, dont l'ordre est contrôlé à part) ; bySkill : examen blanc dont une épreuve regroupe plusieurs compétences
     * notées (Schreiben dans l'épreuve Lesen de telc A1 et A2) : les parties se numérotent par compétence de l'épreuve.
     */
    private static void checkExamVariant(ExamVariant variant, String path, List<Issue> issues, List<String> required,
                                         boolean bySkill) {
        String name = "du sujet " + variant.number();
        if (text(variant.title()).isBlank()) issues.add(new Issue(path + ".title", "Donnez un titre au sujet " + variant.number() + "."));
        if (!text(variant.description()).replace('\'', '’').contains(NON_AFFILIATION)) {
            issues.add(new Issue(path + ".description", "Ajoutez à la présentation " + name + " la mention « LinguaKarl"
                    + " n’est affilié à aucun organisme certificateur »."));
        }
        Map<String, PracticeSection> sections = new java.util.LinkedHashMap<>();
        nonNull(variant.sections()).forEach(section -> sections.put(section.section(), section));
        List<String> missing = required.stream().filter(section -> !sections.containsKey(section)).toList();
        if (!missing.isEmpty()) {
            issues.add(new Issue(path + ".sections", required.size() == SECTIONS.size()
                    ? "Le sujet " + variant.number() + " comprend les quatre épreuves : ajoutez "
                            + String.join(", ", missing.stream().map(VersionDocument::sectionName).toList()) + "."
                    : "Le sujet " + variant.number() + " comprend les épreuves de son format : ajoutez "
                            + String.join(", ", missing.stream().map(VersionDocument::sectionName).toList()) + "."));
        }
        List<PracticeSection> declared = nonNull(variant.sections());
        for (int s = 0; s < declared.size(); s++) {
            PracticeSection section = declared.get(s);
            String at = path + ".sections[" + s + "]";
            String title = sectionName(section.section()) + " " + name;
            if (text(section.label()).isBlank()) issues.add(new Issue(at + ".label", "Nommez l’épreuve " + title + "."));
            if (section.minutes() == null || section.minutes() < 5 || section.minutes() > 120) {
                issues.add(new Issue(at + ".minutes", "L’épreuve " + title + " dure de 5 à 120 minutes."));
            }
            if (section.maxPoints() == null) issues.add(new Issue(at + ".maxPoints", "Indiquez les points de l’épreuve " + title + "."));
            if (section.passPercent() != null && (section.passPercent() < 50 || section.passPercent() > 80)) {
                issues.add(new Issue(at + ".passPercent", "Le seuil de l’épreuve " + title + " est compris entre 50 et 80 %."));
            }
        }
        List<ExamPart> parts = nonNull(variant.parts());
        if (parts.isEmpty()) issues.add(new Issue(path + ".parts", "Ajoutez les parties " + name + "."));
        Map<String, Map<String, List<Integer>>> teile = new java.util.LinkedHashMap<>();
        Map<String, Integer> points = new HashMap<>();
        for (int p = 0; p < parts.size(); p++) {
            ExamPart part = parts.get(p);
            String at = path + ".parts[" + p + "]";
            String label = "« " + (text(part.title()).isBlank() ? part.id() : text(part.title())) + " » " + name;
            if (part.section() == null || !sections.containsKey(part.section())) {
                issues.add(new Issue(at + ".section", "Rattachez la partie " + label + " à une épreuve du sujet."));
                continue;
            }
            if (part.teil() == null) issues.add(new Issue(at + ".teil", "Numérotez la partie " + label + "."));
            else teile.computeIfAbsent(part.section(), key -> new java.util.LinkedHashMap<String, List<Integer>>())
                    .computeIfAbsent(bySkill && part.skill() != null ? part.skill() : "", key -> new ArrayList<>())
                    .add(part.teil());
            if (part.maxPoints() == null) issues.add(new Issue(at + ".maxPoints", "Indiquez les points de la partie " + label + "."));
            else points.merge(part.section(), part.maxPoints(), Integer::sum);
            if (text(part.title()).isBlank()) issues.add(new Issue(at + ".title", "Donnez un titre à la partie " + part.id() + " " + name + "."));
            boolean production = WRITTEN.equals(part.mode()) || ORAL.equals(part.mode());
            String expected = WRITTEN.equals(part.mode()) ? "expression-ecrite" : "expression-orale";
            if (production && !expected.equals(part.competence())) {
                issues.add(new Issue(at + ".competence", "La partie " + label + " doit évaluer la compétence de sa production."));
            }
            if (!production && part.competence().startsWith("expression-")) {
                issues.add(new Issue(at + ".mode", "La partie " + label + " évalue une production : choisissez écrit ou oral."));
            }
            if (production) {
                if (text(part.instructions()).isBlank()) issues.add(new Issue(at + ".instructions", "Rédigez la consigne de la partie " + label + "."));
                if (nonNull(part.criteria()).isEmpty()) issues.add(new Issue(at + ".criteria", "Ajoutez la grille de correction de la partie " + label + "."));
                if (nonNull(part.criteria()).stream().anyMatch(criterion -> text(criterion.label()).isBlank())) {
                    issues.add(new Issue(at + ".criteria", "Chaque critère de la partie " + label + " doit avoir un libellé."));
                }
                int grid = nonNull(part.criteria()).stream().mapToInt(Criterion::maxPoints).sum();
                if (part.maxPoints() != null && !nonNull(part.criteria()).isEmpty() && grid != part.maxPoints()) {
                    issues.add(new Issue(at + ".criteria", "La grille de la partie " + label + " compte " + grid
                            + " points ; la partie en vaut " + part.maxPoints() + "."));
                }
                if (!nonNull(part.questions()).isEmpty()) {
                    issues.add(new Issue(at + ".questions", "Une production ne comporte pas de questions : retirez-les de la partie " + label + "."));
                }
            } else {
                int questions = nonNull(part.questions()).size();
                if (questions == 0) issues.add(new Issue(at + ".questions", "Ajoutez les questions de la partie " + label + "."));
                else if (part.maxPoints() != null && part.maxPoints() != questions) {
                    issues.add(new Issue(at + ".maxPoints", "Une partie fermée compte un point par question : la partie " + label
                            + " a " + questions + " questions et " + part.maxPoints() + " points."));
                }
                checkAnswers(part.questions(), part.placements(), at, issues, true);
                boolean audio = nonNull(part.placements()).stream().anyMatch(placement -> "audio".equals(placement.usage()));
                if ("hoeren".equals(part.section()) && !audio) {
                    issues.add(new Issue(at + ".placements", "Associez l’enregistrement de la partie " + label + "."));
                }
            }
            List<Placement> placements = nonNull(part.placements());
            for (int index = 0; index < placements.size(); index++) {
                if (!"hidden".equals(placements.get(index).transcriptVisibility())) {
                    issues.add(new Issue(at + ".placements[" + index + "].transcriptVisibility", "Dans un examen, la"
                            + " transcription du support " + placements.get(index).assetId() + " reste masquée (hidden)."));
                }
            }
            checkAlternatives(part.placements(), at, issues);
        }
        for (int s = 0; s < declared.size(); s++) {
            PracticeSection section = declared.get(s);
            String at = path + ".sections[" + s + "]";
            String title = sectionName(section.section()) + " " + name;
            Map<String, List<Integer>> groups = teile.getOrDefault(section.section(), Map.of());
            if (groups.isEmpty()) {
                issues.add(new Issue(at, "Ajoutez au moins une partie à l’épreuve " + title + "."));
                continue;
            }
            for (Map.Entry<String, List<Integer>> group : groups.entrySet()) {
                List<Integer> sorted = group.getValue().stream().sorted().toList();
                for (int index = 0; index < sorted.size(); index++) {
                    if (sorted.get(index) != index + 1) {
                        issues.add(new Issue(at, "Les parties de l’épreuve " + title
                                + (group.getKey().isEmpty() ? "" : " (compétence « " + group.getKey() + " »)")
                                + " sont numérotées de 1 à " + sorted.size() + " sans trou ni doublon."));
                        break;
                    }
                }
            }
            Integer total = points.get(section.section());
            if (section.maxPoints() != null && total != null && !total.equals(section.maxPoints())) {
                issues.add(new Issue(at + ".maxPoints", "L’épreuve " + title + " compte " + section.maxPoints()
                        + " points, ses parties " + total + "."));
            }
        }
    }

    /**
     * Structure d'un sujet, ligne par ligne, pour comparer les formes parallèles : épreuves (durée, points, seuil) puis
     * parties dans l'ordre des épreuves et des numéros (type, compétence, nombre de questions, points, grille).
     */
    static List<String> examShape(ExamVariant variant) {
        List<String> shape = new ArrayList<>();
        for (String name : SECTIONS) {
            nonNull(variant.sections()).stream().filter(section -> name.equals(section.section())).findFirst()
                    .ifPresent(section -> shape.add("épreuve " + sectionName(name) + " de " + section.minutes() + " min sur "
                            + section.maxPoints() + " points, seuil de " + passPercent(section) + " %"));
        }
        nonNull(variant.parts()).stream()
                .sorted(java.util.Comparator.comparingInt((ExamPart part) -> part.section() == null ? 99 : SECTIONS.indexOf(part.section()))
                        .thenComparingInt((ExamPart part) -> part.teil() == null ? 99 : part.teil())
                        .thenComparing(part -> String.valueOf(part.skill())))
                .forEach(part -> {
                    String grid = nonNull(part.criteria()).stream().map(criterion -> criterion.id() + " " + criterion.maxPoints())
                            .collect(java.util.stream.Collectors.joining(", "));
                    String kind = switch (String.valueOf(part.mode())) {
                        case WRITTEN -> "production écrite (grille " + grid + ")";
                        case ORAL -> "production orale (grille " + grid + ")";
                        default -> nonNull(part.questions()).size() + " questions (" + part.competence() + ")";
                    };
                    shape.add(sectionName(part.section()) + " Teil " + part.teil() + " : " + kind + " sur " + part.maxPoints()
                            + " points");
                });
        return shape;
    }

    private static String firstDifference(List<String> reference, List<String> shape) {
        for (int index = 0; index < Math.max(reference.size(), shape.size()); index++) {
            String expected = index < reference.size() ? reference.get(index) : null;
            String found = index < shape.size() ? shape.get(index) : null;
            if (java.util.Objects.equals(expected, found)) continue;
            if (expected == null) return "partie en trop (« " + found + " »)";
            if (found == null) return "il manque « " + expected + " »";
            return "« " + found + " » au lieu de « " + expected + " »";
        }
        return null;
    }

    /** Production d'une banque : mission corrigée sur une grille de 3 à 5 critères totalisant 20 points. */
    private static void checkProductionGrid(Activity activity, String at, String name, List<Issue> issues) {
        List<Criterion> criteria = activity.mission() == null ? List.of() : activity.mission().criteria();
        int total = criteria.stream().filter(java.util.Objects::nonNull).mapToInt(Criterion::maxPoints).sum();
        if (criteria.size() < MIN_PRODUCTION_CRITERIA || criteria.size() > MAX_PRODUCTION_CRITERIA || total != PRODUCTION_POINTS) {
            issues.add(new Issue(at + ".mission.criteria", "La production " + name + " est corrigée sur une grille de "
                    + MIN_PRODUCTION_CRITERIA + " à " + MAX_PRODUCTION_CRITERIA + " critères totalisant "
                    + PRODUCTION_POINTS + " points."));
        }
    }

    private static String label(Module module) {
        return text(module.title()).isBlank() ? module.id() : text(module.title());
    }

    private static Checks checkCommon(Settings settings, Diagnostic diagnostic, List<Module> modules,
                                      List<Assessment> assessments) {
        List<Issue> issues = new ArrayList<>();
        if (modules.isEmpty()) issues.add(new Issue("modules", "Ajoutez au moins un module."));
        if (text(settings.successCriteria()).isBlank()) issues.add(new Issue("settings.successCriteria", "Rédigez les critères de réussite."));
        if (nonNull(settings.expectedCompetences()).isEmpty()) {
            issues.add(new Issue("settings.expectedCompetences", "Indiquez les compétences évaluées."));
        }
        Set<String> moduleIds = new HashSet<>();
        modules.forEach(module -> moduleIds.add(module.id()));
        Map<String, List<String>> graph = new HashMap<>();
        for (int m = 0; m < modules.size(); m++) {
            Module module = modules.get(m);
            String path = "modules[" + m + "]";
            if (text(module.title()).isBlank()) issues.add(new Issue(path + ".title", "Donnez un titre au module " + module.id() + "."));
            if (text(module.objective()).isBlank()) {
                issues.add(new Issue(path + ".objective", "Décrivez ce que l’élève saura faire après « " + text(module.title()) + " »."));
            }
            for (String prerequisite : nonNull(module.prerequisites())) {
                if (!moduleIds.contains(prerequisite) || prerequisite.equals(module.id())) {
                    issues.add(new Issue(path + ".prerequisites", "Le prérequis « " + prerequisite + " » n’est pas un autre module du parcours."));
                }
            }
            graph.put(module.id(), nonNull(module.prerequisites()));
            if (nonNull(module.activities()).isEmpty()) {
                issues.add(new Issue(path + ".activities", "Ajoutez au moins une activité au module « " + text(module.title()) + " »."));
            }
            checkVocabularyComplete(module, path, issues);
            for (int a = 0; a < nonNull(module.activities()).size(); a++) {
                Activity activity = module.activities().get(a);
                String at = path + ".activities[" + a + "]";
                if (text(activity.title()).isBlank()) issues.add(new Issue(at + ".title", "Donnez un titre à l’activité " + activity.id() + "."));
                if ("lesson".equals(activity.kind()) && (activity.lesson() == null || text(activity.lesson().title()).isBlank()
                        || text(activity.lesson().description()).isBlank())) {
                    issues.add(new Issue(at + ".lesson", "Rédigez le titre et le texte de la leçon « " + text(activity.title()) + " »."));
                }
                if ("exercise".equals(activity.kind()) || "assessment".equals(activity.kind())) {
                    if (nonNull(activity.questions()).isEmpty()) {
                        issues.add(new Issue(at + ".questions", "Ajoutez au moins une question à « " + text(activity.title()) + " »."));
                    }
                    boolean typed = nonNull(activity.questions()).stream()
                            .anyMatch(question -> !QuestionSpecs.CHOICE.equals(QuestionSpecs.typeOf(question)));
                    if (typed && activity.questions().size() > MAX_TYPED_QUESTIONS) {
                        issues.add(new Issue(at + ".questions", "Un exercice typé compte " + MAX_TYPED_QUESTIONS
                                + " questions au plus : partagez « " + text(activity.title()) + " »."));
                    }
                    checkAnswers(activity.questions(), activity.placements(), at, issues, false);
                }
                if ("mission".equals(activity.kind())) checkMission(activity, at, issues);
                checkAlternatives(activity.placements(), at, issues);
            }
        }
        if (hasCycle(graph)) issues.add(new Issue("modules", "Les prérequis des modules forment une boucle."));
        if (diagnostic != null) {
            if (nonNull(diagnostic.questions()).isEmpty()) issues.add(new Issue("diagnostic", "Ajoutez des questions au diagnostic ou retirez-le."));
            for (int q = 0; q < nonNull(diagnostic.questions()).size(); q++) {
                Question question = diagnostic.questions().get(q);
                if (question.moduleRef() == null || !moduleIds.contains(question.moduleRef()) && !"prerequis".equals(question.moduleRef())) {
                    issues.add(new Issue("diagnostic.questions[" + q + "].moduleRef",
                            "Rattachez la question « " + text(question.prompt()) + " » à un module ou au prérequis."));
                }
            }
            checkAnswers(diagnostic.questions(), List.of(), "diagnostic", issues, true);
        }
        for (int e = 0; e < nonNull(assessments).size(); e++) {
            Assessment assessment = assessments.get(e);
            String at = "assessments[" + e + "]";
            String name = "midterm".equals(assessment.kind()) ? "bilan intermédiaire" : "examen blanc";
            if (text(assessment.title()).isBlank()) issues.add(new Issue(at + ".title", "Donnez un titre au " + name + "."));
            if (nonNull(assessment.parts()).isEmpty()) issues.add(new Issue(at + ".parts", "Ajoutez au moins une partie au " + name + "."));
            for (int p = 0; p < nonNull(assessment.parts()).size(); p++) {
                Part part = assessment.parts().get(p);
                String partAt = at + ".parts[" + p + "]";
                String label = "« " + (text(part.title()).isBlank() ? part.id() : text(part.title())) + " » du " + name;
                if (text(part.title()).isBlank()) {
                    issues.add(new Issue(partAt + ".title", "Donnez un titre à la partie " + part.id() + " du " + name + "."));
                }
                boolean production = "written".equals(part.mode()) || "oral".equals(part.mode());
                String expected = "written".equals(part.mode()) ? "expression-ecrite" : "expression-orale";
                if (production && !expected.equals(part.competence())) {
                    issues.add(new Issue(partAt + ".competence", "La partie " + label + " doit évaluer la compétence de sa production."));
                }
                if (!production && part.competence().startsWith("expression-")) {
                    issues.add(new Issue(partAt + ".mode", "La partie " + label + " évalue une production : choisissez écrit ou oral."));
                }
                if (production) {
                    if (text(part.instructions()).isBlank()) {
                        issues.add(new Issue(partAt + ".instructions", "Rédigez la consigne de la partie " + label + "."));
                    }
                    if (nonNull(part.criteria()).isEmpty()) {
                        issues.add(new Issue(partAt + ".criteria", "Ajoutez la grille de correction de la partie " + label + "."));
                    }
                    if (nonNull(part.criteria()).stream().anyMatch(criterion -> text(criterion.label()).isBlank())) {
                        issues.add(new Issue(partAt + ".criteria", "Chaque critère de la partie " + label + " doit avoir un libellé."));
                    }
                } else {
                    if (nonNull(part.questions()).isEmpty()) {
                        issues.add(new Issue(partAt + ".questions", "Ajoutez au moins une question à la partie " + label + "."));
                    }
                    checkAnswers(part.questions(), part.placements(), partAt, issues, true);
                }
                checkAlternatives(part.placements(), partAt, issues);
            }
        }
        return new Checks(issues.isEmpty(), List.copyOf(issues));
    }

    /** Mission complète : partie orale et/ou écrite avec leur consigne, 2 à 6 points de vérification, situation rédigée. */
    private static void checkMission(Activity activity, String at, List<Issue> issues) {
        String name = "« " + text(activity.title()) + " »";
        if (activity.lesson() == null || text(activity.lesson().description()).isBlank()) {
            issues.add(new Issue(at + ".lesson", "Rédigez la situation et la consigne de la mission " + name + "."));
        }
        Mission mission = activity.mission();
        if (mission == null || mission.oral() == null && mission.written() == null) {
            issues.add(new Issue(at + ".mission", "Prévoyez une partie orale ou écrite pour la mission " + name + "."));
            return;
        }
        if (mission.oral() != null && text(mission.oral().prompt()).isBlank()) {
            issues.add(new Issue(at + ".mission.oral.prompt", "Rédigez la consigne orale de la mission " + name + "."));
        }
        if (mission.written() != null && text(mission.written().prompt()).isBlank()) {
            issues.add(new Issue(at + ".mission.written.prompt", "Rédigez la consigne écrite de la mission " + name + "."));
        }
        List<String> checklist = nonNull(mission.checklist());
        if (checklist.size() < 2 || checklist.size() > 6 || checklist.stream().anyMatch(item -> text(item).isBlank())) {
            issues.add(new Issue(at + ".mission.checklist", "La mission " + name + " compte 2 à 6 points de vérification rédigés."));
        }
        // Grille facultative (A1, A2) ; si elle est présente, chaque critère est rédigé (l'unicité des identifiants
        // et les points sont contrôlés à l'enregistrement).
        List<Criterion> criteria = mission.criteria();
        for (int c = 0; c < criteria.size(); c++) {
            Criterion criterion = criteria.get(c);
            if (criterion != null && text(criterion.label()).length() < MISSION_CRITERION_MIN_LABEL) {
                issues.add(new Issue(at + ".mission.criteria[" + c + "].label", "Rédigez le critère « " + criterion.id()
                        + " » de la grille de la mission " + name + " (3 caractères au moins)."));
            }
        }
    }

    /** Vocabulaire publiable : mot, traduction et nature renseignés ; un nom a son article, sauf nom toujours au pluriel. */
    private static void checkVocabularyComplete(Module module, String path, List<Issue> issues) {
        List<VocabularyEntry> entries = nonNull(module.vocabulary());
        for (int v = 0; v < entries.size(); v++) {
            VocabularyEntry entry = entries.get(v);
            String at = path + ".vocabulary[" + v + "]";
            if (text(entry.word()).isBlank() || text(entry.translation()).isBlank() || entry.partOfSpeech() == null) {
                issues.add(new Issue(at, "Complétez le mot, sa traduction et sa nature (entrée " + entry.id() + " du module " + module.id() + ")."));
            } else if ("noun".equals(entry.partOfSpeech()) && entry.article() == null && !text(entry.note()).contains("pluriel")) {
                issues.add(new Issue(at + ".article", "Indiquez l’article du nom « " + text(entry.word()) + " »."));
            }
        }
    }

    private static void checkAlternatives(List<Placement> placements, String path, List<Issue> issues) {
        for (int p = 0; p < nonNull(placements).size(); p++) {
            Placement placement = placements.get(p);
            if ("illustration".equals(placement.usage()) && !placement.decorative() && text(placement.alt()).isBlank()) {
                issues.add(new Issue(path + ".placements[" + p + "].alt",
                        "Rédigez le texte alternatif de l’image " + placement.assetId() + " ou marquez-la comme décorative."));
            }
        }
    }

    /**
     * Versions de médias à publier avec le parcours : supports des activités et des évaluations, sons du vocabulaire,
     * supports des sujets d'une banque d'examens (lisibles ensuite par Évaluations pendant une tentative seulement).
     */
    List<MediaRef> mediaRefs() {
        Set<MediaRef> refs = new java.util.LinkedHashSet<>();
        for (Module module : nonNull(modules)) {
            for (Activity activity : nonNull(module.activities())) {
                nonNull(activity.placements()).forEach(placement -> refs.add(new MediaRef(placement.assetId(), placement.assetVersion())));
            }
            for (VocabularyEntry entry : nonNull(module.vocabulary())) {
                if (entry.audio() != null) refs.add(new MediaRef(entry.audio().assetId(), entry.audio().assetVersion()));
            }
        }
        for (Assessment assessment : nonNull(assessments)) {
            for (Part part : nonNull(assessment.parts())) {
                nonNull(part.placements()).forEach(placement -> refs.add(new MediaRef(placement.assetId(), placement.assetVersion())));
            }
        }
        for (ExamVariant variant : nonNull(variants)) {
            for (ExamPart part : nonNull(variant.parts())) {
                nonNull(part.placements()).forEach(placement -> refs.add(new MediaRef(placement.assetId(), placement.assetVersion())));
            }
        }
        return List.copyOf(refs);
    }

    /**
     * Corrigés à la publication. Le diagnostic et les parties des évaluations restent en questions à choix
     * (choiceOnly) ; une dictée exige son son, masqué jusqu'à la réponse.
     */
    private static void checkAnswers(List<Question> questions, List<Placement> placements, String path, List<Issue> issues,
                                     boolean choiceOnly) {
        for (int q = 0; q < nonNull(questions).size(); q++) {
            Question question = questions.get(q);
            String at = path + ".questions[" + q + "]";
            String type = QuestionSpecs.typeOf(question);
            if (text(question.prompt()).isBlank()) issues.add(new Issue(at + ".prompt", "Rédigez l’énoncé de la question " + question.id() + "."));
            if (choiceOnly && !QuestionSpecs.CHOICE.equals(type)) {
                issues.add(new Issue(at + ".type", "Le diagnostic et les évaluations n’utilisent que des questions à choix ("
                        + question.id() + ")."));
                continue;
            }
            QuestionSpecs.checkComplete(question, at, issues);
            if (QuestionSpecs.DICTATION.equals(type)) {
                List<Placement> sounds = nonNull(placements).stream()
                        .filter(placement -> question.id().equals(placement.questionId()) && "audio".equals(placement.usage()))
                        .toList();
                if (sounds.isEmpty()) {
                    issues.add(new Issue(at, "Associez l’enregistrement de la dictée « " + text(question.prompt()) + " »."));
                } else if (sounds.stream().anyMatch(placement -> "on_demand".equals(placement.transcriptVisibility()))) {
                    issues.add(new Issue(at, "La transcription de la dictée « " + text(question.prompt())
                            + " » doit rester masquée jusqu’à la réponse."));
                }
            }
        }
    }

    private static boolean hasCycle(Map<String, List<String>> graph) {
        Map<String, Integer> state = new HashMap<>();
        for (String node : graph.keySet()) if (visit(node, graph, state)) return true;
        return false;
    }

    private static boolean visit(String node, Map<String, List<String>> graph, Map<String, Integer> state) {
        Integer current = state.get(node);
        if (current != null) return current == 1;
        state.put(node, 1);
        for (String next : graph.getOrDefault(node, List.of())) {
            if (graph.containsKey(next) && visit(next, graph, state)) return true;
        }
        state.put(node, 2);
        return false;
    }

    private static void requireId(String id, String what) {
        if (id == null || !id.matches(ID) || id.length() > 64) {
            throw HttpError.badRequest("Identifiant de " + what + " invalide : lettres minuscules, chiffres et tirets.");
        }
    }

    static String text(String value) {
        return value == null ? "" : value.strip();
    }

    /** Version allemande d'une consigne (EVO-128) : texte sans espaces de bord, null si elle est absente ou vide. */
    static String german(String value) {
        String text = text(value);
        return text.isEmpty() ? null : text;
    }

    static <T> List<T> nonNull(List<T> list) {
        return list == null ? List.of() : list;
    }
}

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
 * kind : genre de la version (EVO-045) — cours (course), banque d'entraînement de l'espace exercices (practice) ou
 * modèles d'épreuves au format des certifications (certification). Une banque porte ses métadonnées d'entraînement
 * (practice des modules et des activités) et ses propres contrôles de publication ; un cours n'en porte aucune.
 */
public record VersionDocument(UUID id, String levelId, String levelCode, String levelTitle, int number, String status,
                              String kind, String publishedAt, String updatedAt, Settings settings, Diagnostic diagnostic,
                              List<Module> modules, List<Assessment> assessments) {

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
    static final List<String> VERSION_KINDS = List.of(COURSE, PRACTICE, CERTIFICATION);
    /** Types d'une banque d'entraînement (un module par type), dans l'ordre de l'espace exercices. */
    static final List<String> PRACTICE_SKILLS = List.of("lecture", "ecoute", "vocabulaire", "grammaire", "prononciation",
            "ecrit", "oral");
    /** Épreuves d'un modèle de certification. */
    static final List<String> SECTIONS = List.of("lesen", "hoeren", "schreiben", "sprechen");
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
    static final Set<String> MODES = Set.of("closed", "written", "oral");
    static final Set<String> ARTICLES = Set.of("der", "die", "das");
    static final Set<String> PARTS_OF_SPEECH = Set.of("noun", "verb", "adjective", "adverb", "preposition",
            "conjunction", "pronoun", "number", "expression", "other");
    /** Un exercice typé se remet en une fois (POST /assessments/exercises) : 30 questions au plus. */
    static final int MAX_TYPED_QUESTIONS = 30;
    static final int MAX_VOCABULARY = 100;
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
                           ActivityPractice practice) {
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

    public record Lesson(String title, String description, String transcript) {}

    /**
     * Question : type choice (null dans l'ancien format), fill, order, match, dictation ou speak. Les choix portent
     * le corrigé d'une question « choice » ; spec porte la clé des autres types. explanation est affichée après la
     * remise, avec le corrigé.
     */
    public record Question(String id, String type, String prompt, String moduleRef, String explanation,
                           List<Option> options, QuestionSpecs.Spec spec) {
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
                    oral == null ? null : new Oral(text(oral.prompt()), oral.maxSeconds() == null ? 120 : oral.maxSeconds()),
                    written == null ? null : new Written(text(written.prompt()),
                            written.maxChars() == null ? 1500 : written.maxChars(),
                            written.minWords() == null ? 0 : written.minWords()),
                    nonNull(checklist).stream().map(VersionDocument::text).toList(),
                    criteria.stream().map(criterion -> new Criterion(criterion.id(), text(criterion.label()),
                            criterion.maxPoints())).toList());
        }
    }

    /** Partie orale : enregistrement de 30 à 300 secondes. */
    public record Oral(String prompt, Integer maxSeconds) {}

    /** Partie écrite : texte de 200 à 3 000 caractères au plus, avec un nombre minimal de mots (0 à 400). */
    public record Written(String prompt, Integer maxChars, Integer minWords) {}

    /**
     * Entrée du vocabulaire d'un module. article : der, die, das ou null ; note : précision courte (« + accusatif »,
     * « séparable : an|fangen », « toujours au pluriel »).
     */
    public record VocabularyEntry(String id, String word, String article, String plural, String partOfSpeech,
                                  String translation, String example, String note, VocabularyAudio audio) {}

    /** Son d'une entrée : segment [start, end] (secondes) d'une version de média, publiée avec le parcours. */
    public record VocabularyAudio(String assetId, int assetVersion, double start, double end) {}

    /** Bilan intermédiaire (midterm) ou examen blanc (final) : une partie par compétence. */
    public record Assessment(String kind, String title, String description, List<Part> parts) {}

    /**
     * Partie d'évaluation : questions fermées corrigées automatiquement (closed), ou production écrite (written)
     * ou orale (oral) corrigée avec la grille de critères.
     */
    public record Part(String id, String competence, String mode, String title, String instructions,
                       List<Question> questions, List<Criterion> criteria, List<Placement> placements) {}

    /** Critère de la grille de correction d'une production, noté sur maxPoints. */
    public record Criterion(String id, String label, int maxPoints) {}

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
            throw HttpError.badRequest("Genre de version inconnu : course (cours), practice (entraînement) ou certification.");
        }
        return value;
    }

    /** Structure selon le genre : seules les banques portent des métadonnées d'entraînement, bornées. */
    static void checkStructure(String kind, Settings settings, Diagnostic diagnostic, List<Module> modules,
                               List<Assessment> assessments) {
        checkStructureCommon(settings, diagnostic, modules, assessments);
        for (Module module : modules) checkPracticeStructure(kind, module);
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
        if (!COMPETENCES.containsAll(nonNull(settings.expectedCompetences()))) {
            throw HttpError.badRequest("Compétence inconnue dans les réglages.");
        }
        if (text(settings.successCriteria()).length() > 2000 || settings.passPercent() < 1 || settings.passPercent() > 100
                || settings.reviewMinutes() < 0 || settings.reviewMinutes() > 120 || settings.midtermMinutes() < 0
                || settings.midtermMinutes() > 240 || settings.finalMinutes() < 0 || settings.finalMinutes() > 300) {
            throw HttpError.badRequest("Vérifiez les critères, le seuil de réussite et les durées des évaluations.");
        }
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
                        || text(activity.title()).length() > 120 || !COMPETENCES.containsAll(nonNull(activity.competences()))) {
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
                        || nonNull(part.criteria()).size() > 10) {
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
        if (oral != null && (text(oral.prompt()).length() > 1000 || oral.maxSeconds() != null
                && (oral.maxSeconds() < MISSION_MIN_SECONDS || oral.maxSeconds() > MISSION_MAX_SECONDS))
                || written != null && (text(written.prompt()).length() > 1000 || written.maxChars() != null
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
                    || text(entry.translation()).length() > 160 || text(entry.example()).length() > 300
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
        Set<String> ids = new HashSet<>();
        for (Question question : nonNull(questions)) {
            requireId(question == null ? null : question.id(), "question");
            if (!ids.add(question.id()) || text(question.prompt()).length() > 500 || nonNull(question.options()).size() > 8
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

    /** Versions de médias à publier avec le parcours : supports des activités et des évaluations, sons du vocabulaire. */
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

    static <T> List<T> nonNull(List<T> list) {
        return list == null ? List.of() : list;
    }
}

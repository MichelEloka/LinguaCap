package org.linguacap.learning;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.linguacap.common.Cefr;
import org.linguacap.common.HttpError;

/**
 * Règles de l'espace exercices (EVO-045) : niveaux ayant une banque publiée, progression par type d'exercices (séries
 * faites, moyenne, « à revoir »), résultats par épreuve des modèles de certification et recommandations expliquées à
 * l'élève. Les banques sont des versions de parcours de genre practice et certification ; leurs résultats sont rangés
 * par leçon (<niveau>-x<n>-<activité>, <niveau>-c<n>-<activité>) et rattachés à l'identifiant d'activité, stable d'une
 * version de la banque à la suivante. L'espace est facultatif : hors parcours, hors contrat, hors durées conseillées.
 */
final class PracticeRules {
    /** Types d'une banque d'entraînement, dans l'ordre de l'espace (Comprendre, Connaître la langue, S'exprimer). */
    static final List<String> SKILLS = List.of("lecture", "ecoute", "vocabulaire", "grammaire", "prononciation", "ecrit", "oral");
    static final Map<String, String> GROUPS = Map.of("lecture", "comprendre", "ecoute", "comprendre", "vocabulaire", "langue",
            "grammaire", "langue", "prononciation", "exprimer", "ecrit", "exprimer", "oral", "exprimer");
    static final Map<String, String> LABELS = Map.of("lecture", "Compréhension écrite", "ecoute", "Compréhension orale",
            "vocabulaire", "Vocabulaire", "grammaire", "Grammaire", "prononciation", "Prononciation",
            "ecrit", "Production écrite", "oral", "Production orale");
    /** Ce que l'élève n'a pas encore essayé (« Vous n'avez pas encore essayé … »). */
    static final Map<String, String> TRIED = Map.of("lecture", "la compréhension écrite", "ecoute", "la compréhension orale",
            "vocabulaire", "les séries de vocabulaire", "grammaire", "les séries de grammaire",
            "prononciation", "la prononciation", "ecrit", "la production écrite", "oral", "la production orale");
    static final String CERTIFICATION = "certification";
    static final List<String> SECTIONS = List.of("lesen", "hoeren", "schreiben", "sprechen");
    static final Map<String, String> SECTION_LABELS = Map.of("lesen", "Lesen · Compréhension écrite",
            "hoeren", "Hören · Compréhension orale", "schreiben", "Schreiben · Production écrite",
            "sprechen", "Sprechen · Production orale");
    /** Une série passe « à revoir » sous 60 % ; un type est faible sous 70 % de moyenne sur deux séries au moins. */
    static final int REVIEW_BELOW_PERCENT = 60;
    static final int WEAK_BELOW_PERCENT = 70;
    static final int WEAK_MIN_DONE = 2;
    static final int MAX_RECOMMENDATIONS = 3;
    static final int DEFAULT_PASS_PERCENT = 60;
    static final int MAX_NOTE = 300;
    static final int MAX_OPEN_RECOMMENDATIONS = 100;
    static final List<String> REASONS = List.of("review", "weak", "theme", "teacher", "start");
    /**
     * Recommandation de l'objectif « certificat » (EVO-021) : un examen blanc au format du certificat visé, en tête des
     * recommandations du dernier niveau ; activityId « mock:<famille> » (aucune série de banque).
     */
    static final String CERTIFICATE_REASON = "certificate";
    static final String MOCK_ACTIVITY_PREFIX = "mock:";
    /**
     * Sujet d'examen blanc proposé par l'équipe pédagogique (EVO-018, plan vague 4 §3.2) : son activityId est la clé du
     * sujet, celle que forme l'ouverture d'une tentative (POST /assessments/mock-exams { levelCode, source, number }) :
     * « b1-m3 » (sujet 3 de la banque d'examens blancs B1) ou « b1-c1 » (modèle LinguaKarl 1 passé en conditions d'examen).
     * Stable d'une version de la banque à la suivante, comme l'identifiant d'une série ; distinct de « mock:<famille> »
     * (recommandation « certificate ») et des séries des banques (<niveau>-x-…, <niveau>-c<n>-<épreuve>-<n>).
     */
    static final Pattern MOCK_SUBJECT = Pattern.compile("([abc][12])-(m[0-9]{1,2}|c[1-9])");
    /** Une tentative remise (submitted) ou corrigée (graded) fait un examen blanc proposé. */
    static final Set<String> MOCK_DONE = Set.of("submitted", "graded");
    /** Séries et parties : exercices et productions (une leçon éventuelle est lisible, sans résultat). */
    static final Set<String> SERIES_KINDS = Set.of("exercise", "mission", "lesson");
    static final Pattern LEVEL = Pattern.compile("[ABCabc][12]");
    static final Pattern ACTIVITY_ID = Pattern.compile("[a-z0-9]+(-[a-z0-9]+)*");
    /** Leçon d'une banque : <niveau>-x<n>-<activité> (entraînement) ou <niveau>-c<n>-<activité> (certification). */
    static final Pattern BANK_LESSON = Pattern.compile("([abc][12])-([xc])\\d+-([a-z0-9]+(?:-[a-z0-9]+)*)");
    /** Thème d'un module de cours : a1-wohnen, b1-arbeit-atelier → wohnen, arbeit. */
    private static final Pattern MODULE_THEME = Pattern.compile("(?:[abc][12]-)?([a-z0-9]+(?:-[a-z0-9]+)*?)(?:-atelier)?");

    private PracticeRules() {}

    // ----- Formes servies (GET /learning/practice, /learning/practice-recommendations) -----

    /**
     * Espace exercices d'un élève. languageId : null tant que la langue de l'élève est inconnue (espace vide) ; level :
     * niveau affiché, null sans banque publiée ; certification : null sans modèle publié pour ce niveau.
     */
    public record PracticeOverview(String languageId, List<PracticeLevel> levels, String level, List<SkillView> skills,
                                   CertificationView certification, List<Recommendation> recommendations) {}

    /** Niveau publié ayant au moins une banque ; current : niveau du cours en cours de l'élève. */
    public record PracticeLevel(String levelCode, String levelTitle, boolean current, UUID practiceVersionId,
                                UUID certificationVersionId) {}

    /** Type d'exercices d'un niveau ; averagePercent : moyenne des derniers résultats des séries faites, null avant. */
    public record SkillView(String skill, String group, String label, String moduleId, int seriesCount, int done,
                            int toReview, Integer averagePercent, List<Series> series) {}

    /**
     * Série d'un type : difficulty 1 à 3 (1 si la banque ne la précise pas) ; lastResult : dernière remise (exercice) ;
     * mission : dernière production ; proposed : une proposition de l'équipe pédagogique est en cours.
     */
    public record Series(String activityId, String title, String kind, int estimatedMinutes, int questionCount,
                         List<String> tags, int difficulty, LastResult lastResult, boolean toReview, MissionState mission,
                         boolean proposed) {}

    public record LastResult(int correct, int total, String submittedAt) {}

    /** status : draft, submitted, sent ou reviewed ; score et maxScore : retour sur grille, null avant. */
    public record MissionState(String status, Integer score, Integer maxScore) {}

    public record CertificationView(List<ModelView> models) {}

    public record ModelView(String moduleId, String title, int model, int passPercent, int totalMinutes,
                            List<SectionView> sections) {}

    /**
     * Épreuve d'un modèle : points, percent et passed dès que toutes ses parties ont un résultat (écrit et oral : après
     * le retour sur grille), null sinon.
     */
    public record SectionView(String section, String label, int minutes, int maxPoints, int passPercent, String strategies,
                              List<PartView> parts, Double points, Integer percent, Boolean passed) {}

    public record PartView(String activityId, int teil, String title, String kind, int minutes, int maxPoints,
                           LastResult lastResult, MissionState mission) {}

    /**
     * Recommandation expliquée : reason review, weak, theme, teacher, start ou certificate (examen blanc au format du
     * certificat visé, activityId « mock:<famille> ») ; skill : type de la série, ou « certification » pour une partie
     * d'épreuve proposée par le professeur, null pour un examen blanc (certificate, ou sujet proposé : reason teacher,
     * activityId « b1-m3 », titre du sujet).
     */
    public record Recommendation(String reason, String skill, String activityId, String title, String text) {}

    /**
     * Série, partie d'un modèle ou sujet d'examen blanc (« b1-m3 », « b1-c1 ») proposé à l'élève ; dismissedAt : null tant
     * que l'élève ne l'a pas écartée.
     */
    public record PracticeRecommendation(UUID id, UUID learnerId, String levelCode, String activityId, UUID recommendedBy,
                                         String recommendedByRole, String note, String createdAt, String dismissedAt) {}

    /**
     * Sujet d'examen blanc publié, tel que la liste d'Évaluations le sert (GET /v1/assessments/mock-exams) : titre, nom exact
     * de son format (« Format de type telc Deutsch B1 ») et dates de remise des tentatives remises ou corrigées de l'élève.
     */
    record MockSubjectState(String key, String title, String formatLabel, List<String> submittedAt) {}

    /**
     * Situation de l'élève dans son cours : niveau actif, module et titre de la prochaine séance (null sans parcours
     * actif). Le thème d'une série (thema:<module sans niveau ni -atelier>) relie la série à cette séance.
     */
    record Context(String levelCode, String moduleId, String sessionTitle) {
        static final Context NONE = new Context(null, null, null);
    }

    // ----- Contrôles -----

    /** Niveau demandé (code CECRL, casse indifférente), en majuscules ; null s'il est absent. */
    static String level(String level) {
        if (level == null) return null;
        if (!LEVEL.matcher(level).matches()) throw HttpError.badRequest("Niveau invalide (ex. A1).");
        return level.toUpperCase(Locale.ROOT);
    }

    /** Proposition d'une série : niveau, identifiant de série et note de 300 caractères au plus ; renvoie la note. */
    static String recommendationNote(String levelCode, String activityId, String note) {
        if (levelCode == null || !LEVEL.matcher(levelCode).matches()) throw HttpError.badRequest("Niveau invalide (ex. A1).");
        if (activityId == null || activityId.length() > 80 || !ACTIVITY_ID.matcher(activityId).matches()) {
            throw HttpError.badRequest("Identifiant de série invalide.");
        }
        String text = note == null ? "" : note.strip();
        if (text.length() > MAX_NOTE) {
            throw HttpError.badRequest("La note de la proposition compte " + MAX_NOTE + " caractères au plus.");
        }
        return text;
    }

    /** L'identifiant proposé désigne un sujet d'examen blanc (« b1-m3 », « b1-c1 »), et non une série. */
    static boolean isMockSubject(String activityId) {
        return activityId != null && MOCK_SUBJECT.matcher(activityId).matches();
    }

    /**
     * Sujet d'examen blanc publié pour cette langue et ce niveau, lu dans la réponse du catalogue (GET
     * /v1/internal/mock-exams?languageId=&level= : { mock: { subjects }, models: { subjects } }) : « b1-m3 » dans la banque
     * d'examens blancs, « b1-c1 » parmi les modèles LinguaKarl ; null si la clé porte sur un autre niveau ou n'est pas publiée.
     */
    static JsonNode listedMockSubject(JsonNode listing, String levelCode, String key) {
        Matcher matcher = key == null ? null : MOCK_SUBJECT.matcher(key);
        if (matcher == null || !matcher.matches() || listing == null || levelCode == null
                || !matcher.group(1).equals(levelCode.toLowerCase(Locale.ROOT))) {
            return null;
        }
        String bank = matcher.group(2).startsWith("m") ? "mock" : "models";
        for (JsonNode subject : listing.path(bank).path("subjects")) {
            if (key.equals(subject.path("key").asText())) return subject;
        }
        return null;
    }

    /**
     * Sujets publiés d'un niveau et tentatives de l'élève, lus dans la liste d'Évaluations (GET /v1/assessments/mock-exams :
     * { formats: [{ subjects: [{ key, title, format: { label }, attempts: [{ status, submittedAt }] }] }] }), par clé.
     */
    static Map<String, MockSubjectState> mockSubjects(JsonNode list) {
        Map<String, MockSubjectState> subjects = new LinkedHashMap<>();
        if (list == null) return subjects;
        for (JsonNode group : list.path("formats")) {
            for (JsonNode subject : group.path("subjects")) {
                String key = subject.path("key").asText("");
                if (!isMockSubject(key)) continue;
                List<String> submitted = new ArrayList<>();
                for (JsonNode attempt : subject.path("attempts")) {
                    JsonNode at = attempt.path("submittedAt");
                    if (MOCK_DONE.contains(attempt.path("status").asText("")) && at.isTextual()) submitted.add(at.asText());
                }
                JsonNode label = subject.path("format").path("label");
                subjects.put(key, new MockSubjectState(key, subject.path("title").asText(key),
                        label.isTextual() ? label.asText().strip() : "", List.copyOf(submitted)));
            }
        }
        return subjects;
    }

    // ----- Niveaux -----

    /**
     * Niveaux de l'espace : niveaux dont le cours est publié (GET /v1/tracks, ordre du catalogue) et qui ont une banque
     * d'entraînement ou des modèles de certification publiés (GET /v1/tracks?kind=…). Une banque d'un niveau dont le cours
     * a été retiré n'est pas proposée.
     */
    static List<PracticeLevel> levels(List<JsonNode> courses, List<JsonNode> practice, List<JsonNode> certification,
                                      String currentLevel) {
        Map<String, UUID> practiceByLevel = versions(practice);
        Map<String, UUID> certificationByLevel = versions(certification);
        List<PracticeLevel> levels = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (JsonNode course : courses) {
            String code = course.path("levelCode").asText();
            if (!seen.add(code)) continue;
            UUID practiceId = practiceByLevel.get(code);
            UUID certificationId = certificationByLevel.get(code);
            if (practiceId == null && certificationId == null) continue;
            levels.add(new PracticeLevel(code, course.path("levelTitle").asText(code), code.equals(currentLevel), practiceId,
                    certificationId));
        }
        return List.copyOf(levels);
    }

    private static Map<String, UUID> versions(List<JsonNode> tracks) {
        Map<String, UUID> versions = new HashMap<>();
        for (JsonNode track : tracks) {
            try {
                versions.putIfAbsent(track.path("levelCode").asText(), UUID.fromString(track.path("versionId").asText()));
            } catch (IllegalArgumentException ignored) {
                // Version illisible : ignorée.
            }
        }
        return versions;
    }

    /**
     * Niveau affiché : celui demandé (404 s'il n'a pas de banque), sinon le niveau en cours, sinon le plus haut niveau
     * en dessous du niveau en cours, sinon le premier ; null s'il n'y a aucune banque.
     */
    static PracticeLevel selected(List<PracticeLevel> levels, String requested, String currentLevel) {
        if (requested != null) {
            return levels.stream().filter(level -> level.levelCode().equals(requested)).findFirst()
                    .orElseThrow(() -> HttpError.notFound("Ce niveau n’a pas encore d’espace exercices."));
        }
        if (levels.isEmpty()) return null;
        if (currentLevel != null && Cefr.isLevel(currentLevel)) {
            PracticeLevel best = null;
            for (PracticeLevel level : levels) {
                if (!Cefr.isLevel(level.levelCode())) continue;
                if (Cefr.rank(level.levelCode()) <= Cefr.rank(currentLevel)
                        && (best == null || Cefr.rank(level.levelCode()) > Cefr.rank(best.levelCode()))) {
                    best = level;
                }
            }
            if (best != null) return best;
        }
        return levels.get(0);
    }

    // ----- Résultats -----

    /** Clé d'un résultat : niveau (a1), genre (x ou c) et activité. */
    static String key(String levelId, String letter, String activityId) {
        return levelId + "/" + letter + "/" + activityId;
    }

    /**
     * Dernier résultat de chaque série des banques (les résultats arrivent du plus récent au plus ancien) : la leçon
     * <niveau>-x<n>-<activité> est rattachée à l'activité, quelle que soit la version de la banque.
     */
    static Map<String, JsonNode> bankResults(JsonNode grades) {
        Map<String, JsonNode> latest = new HashMap<>();
        if (grades == null || !grades.isArray()) return latest;
        for (JsonNode grade : grades) {
            if (!CourseRules.isExerciseGrade(grade)) continue;
            Matcher lesson = BANK_LESSON.matcher(grade.path("lessonId").asText(""));
            if (!lesson.matches()) continue;
            latest.putIfAbsent(key(lesson.group(1), lesson.group(2), lesson.group(3)), grade);
        }
        return latest;
    }

    /** Dernière production de chaque activité (clé : niveau/activité), les missions arrivant des plus récentes aux plus anciennes. */
    static Map<String, JsonNode> latestMissions(JsonNode missions) {
        Map<String, JsonNode> latest = new HashMap<>();
        if (missions == null || !missions.isArray()) return latest;
        for (JsonNode mission : missions) {
            latest.putIfAbsent(mission.path("levelCode").asText() + "/" + mission.path("activityId").asText(), mission);
        }
        return latest;
    }

    /** Pourcentage d'une remise, hors réponses orales en attente de validation ; null si rien n'est encore noté. */
    static Integer percent(JsonNode grade) {
        if (grade == null) return null;
        int scored = grade.path("total").asInt() - grade.path("pending").asInt();
        return scored <= 0 ? null : Math.round(100f * grade.path("correct").asInt() / scored);
    }

    /** Pourcentage d'une production notée sur grille ; null sans retour noté. */
    static Integer percent(MissionState mission) {
        if (mission == null || mission.score() == null || mission.maxScore() == null || mission.maxScore() <= 0) return null;
        return Math.round(100f * mission.score() / mission.maxScore());
    }

    /** « À revoir » : sous 60 % ou avec des questions à revoir ; une production à reprendre ou notée sous 60 %. */
    static boolean toReview(JsonNode grade, MissionState mission, JsonNode missionSummary) {
        if (grade != null) {
            Integer percent = percent(grade);
            return !CourseRules.flagged(grade).isEmpty() || percent != null && percent < REVIEW_BELOW_PERCENT;
        }
        if (mission != null && "reviewed".equals(mission.status())) {
            Integer percent = percent(mission);
            return "to_redo".equals(missionSummary.path("decision").asText()) || percent != null && percent < REVIEW_BELOW_PERCENT;
        }
        return false;
    }

    private static LastResult lastResult(JsonNode grade) {
        return grade == null ? null : new LastResult(grade.path("correct").asInt(), grade.path("total").asInt(),
                grade.path("submittedAt").asText(null));
    }

    private static MissionState mission(JsonNode summary) {
        if (summary == null) return null;
        return new MissionState(summary.path("status").asText(), integer(summary.path("score")), integer(summary.path("maxScore")));
    }

    private static Integer integer(JsonNode node) {
        return node == null || !node.isNumber() ? null : node.asInt();
    }

    private static boolean done(String kind, JsonNode grade, MissionState mission) {
        if ("exercise".equals(kind)) return grade != null;
        return "mission".equals(kind) && mission != null && CourseRules.MISSION_DONE.contains(mission.status());
    }

    // ----- Agrégation -----

    /**
     * Données lues pour un niveau : banques publiées (structures du catalogue), résultats, productions, propositions et,
     * quand un examen blanc est proposé à ce niveau, ses sujets publiés avec les remises de l'élève (vide sinon).
     */
    record Inputs(JsonNode practiceTrack, JsonNode certificationTrack, JsonNode grades, JsonNode missions,
                  List<PracticeRecommendation> proposals, Context context, Map<String, MockSubjectState> mockSubjects) {
        Inputs {
            mockSubjects = mockSubjects == null ? Map.of() : Map.copyOf(mockSubjects);
        }

        Inputs(JsonNode practiceTrack, JsonNode certificationTrack, JsonNode grades, JsonNode missions,
               List<PracticeRecommendation> proposals, Context context) {
            this(practiceTrack, certificationTrack, grades, missions, proposals, context, Map.of());
        }
    }

    /** Espace exercices du niveau affiché ; sans niveau, un espace vide (niveaux listés pour le choix). */
    static PracticeOverview overview(String languageId, List<PracticeLevel> levels, PracticeLevel selected, Inputs inputs) {
        if (selected == null) return new PracticeOverview(languageId, levels, null, List.of(), null, List.of());
        Map<String, JsonNode> results = bankResults(inputs.grades());
        Map<String, JsonNode> missions = latestMissions(inputs.missions());
        Set<String> proposed = new HashSet<>();
        for (PracticeRecommendation proposal : inputs.proposals()) {
            if (proposal.dismissedAt() == null && proposal.levelCode().equals(selected.levelCode())) {
                proposed.add(proposal.activityId());
            }
        }
        List<SkillView> skills = skills(inputs.practiceTrack(), selected.levelCode(), results, missions, proposed);
        CertificationView certification = certification(inputs.certificationTrack(), selected.levelCode(), results, missions);
        Map<String, String> submitted = new HashMap<>();
        missions.forEach((key, mission) -> {
            if (key.startsWith(selected.levelCode() + "/") && !mission.path("submittedAt").isNull()) {
                submitted.put(key.substring(selected.levelCode().length() + 1), mission.path("submittedAt").asText(null));
            }
        });
        List<Recommendation> recommendations = recommendations(selected.levelCode(), skills, certification, inputs.proposals(),
                inputs.context(), submitted, inputs.mockSubjects());
        return new PracticeOverview(languageId, levels, selected.levelCode(), skills, certification, recommendations);
    }

    /**
     * Ajoute en tête « Examen blanc au format telc B1 » (EVO-021, §6.2) quand le niveau affiché est le niveau du
     * certificat visé, que l'élève y est (dernier niveau de son parcours) et qu'un sujet de ce format, ou qui le prépare,
     * est publié ({@code available}) ; trois recommandations au plus, la dernière cède sa place.
     */
    static List<Recommendation> withCertificate(List<Recommendation> recommendations,
                                                CertificateRules.TargetCertificate certificate, String shownLevel,
                                                String currentLevel, boolean available) {
        if (certificate == null || certificate.format() == null || !available || shownLevel == null
                || !shownLevel.equals(certificate.levelCode()) || !shownLevel.equals(currentLevel)) {
            return recommendations;
        }
        String label = CertificateRules.FAMILY_LABELS.getOrDefault(certificate.format(), certificate.format());
        List<Recommendation> result = new ArrayList<>();
        result.add(new Recommendation(CERTIFICATE_REASON, null, MOCK_ACTIVITY_PREFIX + certificate.format(),
                "Examen blanc au format " + label + " " + certificate.levelCode(),
                "Votre objectif : " + certificate.name() + ". Passez un sujet complet au format, chronométré, "
                        + "pour vous préparer à la session."));
        for (Recommendation recommendation : recommendations) {
            if (result.size() >= MAX_RECOMMENDATIONS) break;
            if (!CERTIFICATE_REASON.equals(recommendation.reason())) result.add(recommendation);
        }
        return List.copyOf(result);
    }

    /** Types de la banque d'entraînement, dans l'ordre de l'espace ; un module sans type connu est ignoré. */
    static List<SkillView> skills(JsonNode track, String levelCode, Map<String, JsonNode> results,
                                  Map<String, JsonNode> missions, Set<String> proposed) {
        if (track == null) return List.of();
        String levelId = track.path("levelId").asText(levelCode.toLowerCase(Locale.ROOT));
        Map<String, SkillView> bySkill = new LinkedHashMap<>();
        for (JsonNode module : track.path("modules")) {
            String skill = module.path("practice").path("skill").asText("");
            if (!SKILLS.contains(skill) || bySkill.containsKey(skill)) continue;
            List<Series> series = new ArrayList<>();
            int done = 0;
            int toReview = 0;
            List<Integer> percents = new ArrayList<>();
            for (JsonNode activity : module.path("activities")) {
                String kind = activity.path("kind").asText();
                if (!SERIES_KINDS.contains(kind)) continue;
                String id = activity.path("id").asText();
                JsonNode grade = "exercise".equals(kind) ? results.get(key(levelId, "x", id)) : null;
                JsonNode missionSummary = "mission".equals(kind) ? missions.get(levelCode + "/" + id) : null;
                MissionState mission = mission(missionSummary);
                boolean review = toReview(grade, mission, missionSummary);
                if (done(kind, grade, mission)) {
                    done++;
                    Integer percent = grade != null ? percent(grade) : percent(mission);
                    if (percent != null) percents.add(percent);
                }
                if (review) toReview++;
                JsonNode practice = activity.path("practice");
                List<String> tags = new ArrayList<>();
                for (JsonNode tag : practice.path("tags")) tags.add(tag.asText());
                int difficulty = practice.path("difficulty").asInt(1);
                series.add(new Series(id, activity.path("title").asText(id), kind, activity.path("estimatedMinutes").asInt(),
                        activity.path("questionCount").asInt(0), List.copyOf(tags), difficulty < 1 || difficulty > 3 ? 1 : difficulty,
                        lastResult(grade), review, mission, proposed.contains(id)));
            }
            Integer average = percents.isEmpty() ? null
                    : Math.round((float) percents.stream().mapToInt(Integer::intValue).sum() / percents.size());
            bySkill.put(skill, new SkillView(skill, GROUPS.get(skill), LABELS.get(skill), module.path("id").asText(),
                    series.size(), done, toReview, average, List.copyOf(series)));
        }
        List<SkillView> ordered = new ArrayList<>(bySkill.values());
        ordered.sort(Comparator.comparingInt(view -> SKILLS.indexOf(view.skill())));
        return List.copyOf(ordered);
    }

    /** Modèles de certification du niveau, épreuve par épreuve, avec les résultats de chaque partie. */
    static CertificationView certification(JsonNode track, String levelCode, Map<String, JsonNode> results,
                                           Map<String, JsonNode> missions) {
        if (track == null) return null;
        String levelId = track.path("levelId").asText(levelCode.toLowerCase(Locale.ROOT));
        List<ModelView> models = new ArrayList<>();
        for (JsonNode module : track.path("modules")) {
            JsonNode practice = module.path("practice");
            if (!CERTIFICATION.equals(practice.path("skill").asText())) continue;
            int modelPass = pass(practice.path("passPercent"), DEFAULT_PASS_PERCENT);
            List<SectionView> sections = new ArrayList<>();
            int totalMinutes = 0;
            for (JsonNode section : practice.path("sections")) {
                String name = section.path("section").asText();
                List<PartView> parts = new ArrayList<>();
                List<Double> earned = new ArrayList<>();
                int partsMax = 0;
                int partsMinutes = 0;
                for (JsonNode activity : module.path("activities")) {
                    JsonNode meta = activity.path("practice");
                    String kind = activity.path("kind").asText();
                    if (!name.equals(meta.path("section").asText()) || !SERIES_KINDS.contains(kind)) continue;
                    String id = activity.path("id").asText();
                    JsonNode grade = "exercise".equals(kind) ? results.get(key(levelId, "c", id)) : null;
                    MissionState mission = "mission".equals(kind) ? mission(missions.get(levelCode + "/" + id)) : null;
                    int maxPoints = meta.path("maxPoints").asInt(activity.path("questionCount").asInt(0));
                    partsMax += maxPoints;
                    partsMinutes += activity.path("estimatedMinutes").asInt();
                    earned.add(partPoints(kind, grade, mission, maxPoints));
                    parts.add(new PartView(id, meta.path("teil").asInt(parts.size() + 1), activity.path("title").asText(id), kind,
                            activity.path("estimatedMinutes").asInt(), maxPoints, lastResult(grade), mission));
                }
                parts.sort(Comparator.comparingInt(PartView::teil));
                int maxPoints = section.path("maxPoints").asInt(partsMax);
                int minutes = section.path("minutes").asInt(partsMinutes);
                int passPercent = pass(section.path("passPercent"), modelPass);
                boolean complete = !parts.isEmpty() && earned.stream().allMatch(java.util.Objects::nonNull) && maxPoints > 0;
                Double points = complete ? round1(earned.stream().mapToDouble(Double::doubleValue).sum()) : null;
                Integer percent = points == null ? null : (int) Math.round(100 * points / maxPoints);
                totalMinutes += minutes;
                sections.add(new SectionView(name, section.path("label").asText(SECTION_LABELS.getOrDefault(name, name)), minutes,
                        maxPoints, passPercent, section.path("strategies").asText(""), List.copyOf(parts), points, percent,
                        percent == null ? null : percent >= passPercent));
            }
            models.add(new ModelView(module.path("id").asText(), module.path("title").asText(""),
                    practice.path("model").asInt(models.size() + 1), modelPass, totalMinutes, List.copyOf(sections)));
        }
        models.sort(Comparator.comparingInt(ModelView::model));
        return new CertificationView(List.copyOf(models));
    }

    /**
     * Points obtenus à une partie, ramenés à ses points : questions justes (exercice) ou retour sur grille (production) ;
     * null tant que la partie n'a pas de résultat noté.
     */
    static Double partPoints(String kind, JsonNode grade, MissionState mission, int maxPoints) {
        if ("exercise".equals(kind)) {
            if (grade == null || grade.path("total").asInt() <= 0) return null;
            return (double) maxPoints * grade.path("correct").asInt() / grade.path("total").asInt();
        }
        Integer percent = "mission".equals(kind) && mission != null && "reviewed".equals(mission.status()) ? percent(mission) : null;
        return percent == null ? null : (double) maxPoints * mission.score() / mission.maxScore();
    }

    private static int pass(JsonNode value, int fallback) {
        int percent = value.asInt(fallback);
        return percent < 1 || percent > 100 ? fallback : percent;
    }

    private static double round1(double value) {
        return Math.round(value * 10) / 10.0;
    }

    // ----- Recommandations -----

    /**
     * Trois recommandations au plus, expliquées à l'élève, par ordre de priorité : séries à revoir, type faible (moyenne
     * sous 70 % sur deux séries au moins : la prochaine série non faite), thème de la séance en cours, proposition de
     * l'équipe pédagogique, type jamais essayé. Une première passe prend une recommandation de chaque sorte, la seconde
     * complète dans le même ordre ; une série n'est recommandée qu'une fois.
     */
    static List<Recommendation> recommendations(String levelCode, List<SkillView> skills, CertificationView certification,
                                                List<PracticeRecommendation> proposals, Context context,
                                                Map<String, String> missionsSubmittedAt) {
        return recommendations(levelCode, skills, certification, proposals, context, missionsSubmittedAt, Map.of());
    }

    /**
     * Même règle ; {@code mockSubjects} : sujets d'examens blancs publiés du niveau (clé → titre, format, remises), pour les
     * sujets proposés par l'équipe pédagogique (raison teacher, comme une série).
     */
    static List<Recommendation> recommendations(String levelCode, List<SkillView> skills, CertificationView certification,
                                                List<PracticeRecommendation> proposals, Context context,
                                                Map<String, String> missionsSubmittedAt,
                                                Map<String, MockSubjectState> mockSubjects) {
        Map<String, List<Recommendation>> candidates = new LinkedHashMap<>();
        REASONS.forEach(reason -> candidates.put(reason, new ArrayList<>()));

        List<Map.Entry<SkillView, Series>> review = new ArrayList<>();
        for (SkillView skill : skills) {
            for (Series series : skill.series()) if (series.toReview()) review.add(Map.entry(skill, series));
        }
        review.sort(Comparator.comparingInt(entry -> {
            Integer percent = seriesPercent(entry.getValue());
            return percent == null ? 101 : percent;
        }));
        for (Map.Entry<SkillView, Series> entry : review) {
            Series series = entry.getValue();
            Integer percent = seriesPercent(series);
            String text;
            if ("mission".equals(series.kind())) {
                text = "Votre production est à reprendre : relisez le retour de votre correcteur puis remettez-la.";
            } else if (percent != null && percent < REVIEW_BELOW_PERCENT) {
                text = "Votre dernier score est de " + percent + " % : refaites cette série pour consolider.";
            } else {
                text = "Des questions de cette série sont à revoir : refaites-la pour les reprendre.";
            }
            candidates.get("review").add(new Recommendation("review", entry.getKey().skill(), series.activityId(), series.title(), text));
        }

        for (SkillView skill : skills) {
            if (skill.done() < WEAK_MIN_DONE || skill.averagePercent() == null || skill.averagePercent() >= WEAK_BELOW_PERCENT) continue;
            Series next = firstNotDone(skill.series(), null);
            if (next == null) continue;
            candidates.get("weak").add(new Recommendation("weak", skill.skill(), next.activityId(), next.title(),
                    "Votre moyenne en " + skill.label().toLowerCase(Locale.ROOT) + " est de " + skill.averagePercent()
                            + " % sur " + skill.done() + " séries : cette série vous aidera à progresser."));
        }

        String theme = context == null || !levelCode.equals(context.levelCode()) ? null : theme(context.moduleId());
        if (theme != null) {
            for (SkillView skill : skills) {
                Series next = firstNotDone(skill.series(), series -> series.tags().contains("thema:" + theme)
                        || series.tags().contains("thema:" + context.moduleId()));
                if (next != null) {
                    candidates.get("theme").add(new Recommendation("theme", skill.skill(), next.activityId(), next.title(),
                            "En lien avec votre séance en cours : « " + (context.sessionTitle() == null
                                    || context.sessionTitle().isBlank() ? label(theme) : context.sessionTitle().strip()) + " »."));
                }
            }
        }

        for (PracticeRecommendation proposal : proposals) {
            if (proposal.dismissedAt() != null || !proposal.levelCode().equals(levelCode)) continue;
            Recommendation recommendation = isMockSubject(proposal.activityId())
                    ? proposedMock(proposal, mockSubjects == null ? null : mockSubjects.get(proposal.activityId()))
                    : proposed(proposal, skills, certification, missionsSubmittedAt);
            if (recommendation != null) candidates.get("teacher").add(recommendation);
        }

        for (SkillView skill : skills) {
            if (skill.done() > 0) continue;
            Series first = skill.series().stream().filter(series -> !"lesson".equals(series.kind()))
                    .min(Comparator.comparingInt(Series::difficulty)).orElse(null);
            if (first == null) continue;
            candidates.get("start").add(new Recommendation("start", skill.skill(), first.activityId(), first.title(),
                    "Vous n’avez pas encore essayé " + TRIED.get(skill.skill()) + " : commencez par cette série"
                            + (first.difficulty() == 1 ? " de découverte." : ".")));
        }

        List<Recommendation> chosen = new ArrayList<>();
        Set<String> used = new HashSet<>();
        for (int pass = 0; pass < 2 && chosen.size() < MAX_RECOMMENDATIONS; pass++) {
            for (String reason : REASONS) {
                for (Recommendation candidate : candidates.get(reason)) {
                    if (chosen.size() >= MAX_RECOMMENDATIONS) break;
                    if (!used.add(candidate.activityId())) continue;
                    chosen.add(candidate);
                    if (pass == 0) break;
                }
            }
        }
        return List.copyOf(chosen);
    }

    /** Auteur d'une proposition, tel que l'élève le lit. */
    private static String proposer(PracticeRecommendation proposal) {
        return switch (proposal.recommendedByRole()) {
            case "reviewer" -> "votre correcteur";
            case "admin" -> "l’équipe LinguaKarl";
            default -> "votre professeur";
        };
    }

    /**
     * Sujet d'examen blanc proposé et pas encore passé depuis la proposition (aucune tentative remise ou corrigée après
     * elle) : titre du sujet, nom exact de son format et mot de l'auteur ; null si le sujet n'est plus publié (ou si la
     * liste d'Évaluations n'a pas répondu).
     */
    static Recommendation proposedMock(PracticeRecommendation proposal, MockSubjectState subject) {
        if (subject == null) return null;
        for (String submittedAt : subject.submittedAt()) {
            if (doneSince(null, submittedAt, proposal.createdAt())) return null;
        }
        String label = subject.formatLabel();
        String format = label.isEmpty() ? "Sujet complet"
                : (label.regionMatches(true, 0, "Format de type", 0, 14) ? "Sujet complet au " : "Sujet complet, ")
                        + Character.toLowerCase(label.charAt(0)) + label.substring(1) + ",";
        String text = format + " proposé par " + proposer(proposal)
                + (proposal.note().isBlank() ? "." : " : « " + proposal.note() + " »");
        return new Recommendation("teacher", null, subject.key(), subject.title(), text);
    }

    /** Proposition en cours sur une série ou une partie encore à faire depuis la proposition ; null sinon. */
    private static Recommendation proposed(PracticeRecommendation proposal, List<SkillView> skills,
                                           CertificationView certification, Map<String, String> missionsSubmittedAt) {
        String text = "Proposée par " + proposer(proposal) + (proposal.note().isBlank() ? "." : " : « " + proposal.note() + " »");
        for (SkillView skill : skills) {
            for (Series series : skill.series()) {
                if (!series.activityId().equals(proposal.activityId())) continue;
                if (doneSince(series.lastResult(), missionsSubmittedAt.get(series.activityId()), proposal.createdAt())) return null;
                return new Recommendation("teacher", skill.skill(), series.activityId(), series.title(), text);
            }
        }
        if (certification != null) {
            for (ModelView model : certification.models()) {
                for (SectionView section : model.sections()) {
                    for (PartView part : section.parts()) {
                        if (!part.activityId().equals(proposal.activityId())) continue;
                        if (doneSince(part.lastResult(), missionsSubmittedAt.get(part.activityId()), proposal.createdAt())) {
                            return null;
                        }
                        return new Recommendation("teacher", CERTIFICATION, part.activityId(), part.title(), text);
                    }
                }
            }
        }
        return null;
    }

    /** La série a été remise après la proposition (exercice remis, ou production remise : missionSubmittedAt). */
    static boolean doneSince(LastResult result, String missionSubmittedAt, String proposedAt) {
        OffsetDateTime since = time(proposedAt);
        if (since == null) return false;
        OffsetDateTime exercise = result == null ? null : time(result.submittedAt());
        OffsetDateTime production = time(missionSubmittedAt);
        return exercise != null && exercise.isAfter(since) || production != null && production.isAfter(since);
    }

    private static OffsetDateTime time(String value) {
        if (value == null || value.isBlank()) return null;
        try {
            return OffsetDateTime.parse(value);
        } catch (DateTimeParseException error) {
            return null;
        }
    }

    private static Integer seriesPercent(Series series) {
        if (series.lastResult() != null) {
            int total = series.lastResult().total();
            return total <= 0 ? null : Math.round(100f * series.lastResult().correct() / total);
        }
        return percent(series.mission());
    }

    /** Première série non faite (exercice sans résultat, production non remise), dans l'ordre de la banque. */
    private static Series firstNotDone(List<Series> series, java.util.function.Predicate<Series> filter) {
        for (Series candidate : series) {
            if ("lesson".equals(candidate.kind()) || filter != null && !filter.test(candidate)) continue;
            boolean done = "exercise".equals(candidate.kind()) ? candidate.lastResult() != null
                    : candidate.mission() != null && CourseRules.MISSION_DONE.contains(candidate.mission().status());
            if (!done) return candidate;
        }
        return null;
    }

    /** Thème d'un module de cours (a1-wohnen, b1-arbeit-atelier → wohnen, arbeit) ; null pour une révision ou un bilan. */
    static String theme(String moduleId) {
        if (moduleId == null || moduleId.isBlank() || moduleId.startsWith("revision-") || "bilan-intermediaire".equals(moduleId)
                || "examen-blanc".equals(moduleId)) {
            return null;
        }
        Matcher matcher = MODULE_THEME.matcher(moduleId);
        return matcher.matches() ? matcher.group(1) : null;
    }

    /** Libellé d'un thème : wohnen → Wohnen, freizeit-reisen → Freizeit reisen. */
    static String label(String theme) {
        String text = theme.replace('-', ' ');
        return text.isEmpty() ? text : Character.toUpperCase(text.charAt(0)) + text.substring(1);
    }
}

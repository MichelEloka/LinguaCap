package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.linguacap.common.Cefr;
import org.linguacap.tracking.ExchangeDirectory.FollowLink;
import org.linguacap.tracking.FollowerResource.Certificate;
import org.linguacap.tracking.FollowerResource.Competence;
import org.linguacap.tracking.FollowerResource.DayMinutes;
import org.linguacap.tracking.FollowerResource.FollowerView;
import org.linguacap.tracking.FollowerResource.Freshness;
import org.linguacap.tracking.FollowerResource.LearnerCard;
import org.linguacap.tracking.FollowerResource.Level;
import org.linguacap.tracking.FollowerResource.Milestone;
import org.linguacap.tracking.FollowerResource.MockExams;
import org.linguacap.tracking.FollowerResource.MockResult;
import org.linguacap.tracking.FollowerResource.Objective;
import org.linguacap.tracking.FollowerResource.PlanStreak;
import org.linguacap.tracking.FollowerResource.SectionPercent;
import org.linguacap.tracking.FollowerResource.Teacher;
import org.linguacap.tracking.FollowerResource.ThreadInfo;
import org.linguacap.tracking.FollowerResource.Week;
import org.linguacap.tracking.FollowerResource.WeekMinutes;
import org.linguacap.tracking.FollowerStore.Facts;
import org.linguacap.tracking.FollowerStore.MilestoneRow;

/**
 * Synthèse servie au suiveur (EVO-022), règles pures : chaque champ est recopié un à un depuis le lien de suivi, la
 * synthèse d'Apprentissage et les faits de Suivi (liste blanche). Jamais de réponses, de corrigés, de copies, de textes,
 * d'enregistrements, de notes des professeurs, d'autres fils, de contrats, d'adresse ni d'autres suiveurs.
 */
final class FollowerRules {
    /** Jours de la barre quotidienne et semaines de l'historique. */
    static final int DAYS = 7;
    static final int WEEKS = 4;
    static final Set<String> LEVEL_STATUSES = Set.of("on_track", "late", "paused", "completed", "not_started");
    static final Set<String> MOCK_FAMILIES = Set.of("goethe", "telc", "osd", "testdaf", "linguacap");
    static final Set<String> SECTIONS = Set.of("lesen", "hoeren", "schreiben", "sprechen");
    private static final Pattern LANGUAGE = Pattern.compile("[a-z]{2}");
    private static final Pattern COMPETENCE = Pattern.compile("[a-z][a-z_]{1,39}");
    private static final Pattern FORMAT = Pattern.compile("[a-z]{2,20}");
    private static final Pattern DATE = Pattern.compile("\\d{4}-\\d{2}-\\d{2}");

    private FollowerRules() {}

    /**
     * Synthèse d'un élève suivi.
     *
     * @param link    lien actif lu chez Identités (nom, photo et langue de l'élève)
     * @param path    synthèse d'Apprentissage ({@code follow-summary}), ou null si elle est indisponible
     * @param facts   faits de Suivi
     */
    static FollowerView view(FollowLink link, JsonNode path, Facts facts, OffsetDateTime now) {
        return view(link, path, facts, now, false);
    }

    /**
     * underFifteen : l'élève a moins de 15 ans ; seul son suiveur voit la ligne « Rencontres » (EVO-137 : rencontres en
     * ligne tenues, date de la dernière et dernier compte rendu du professeur).
     */
    static FollowerView view(FollowLink link, JsonNode path, Facts facts, OffsetDateTime now, boolean underFifteen) {
        String language = language(link.learnerLanguageId());
        if (language == null && path != null) language = language(text(path, "languageId"));
        LearnerCard learner = new LearnerCard(link.learnerId(), link.learnerName() == null ? "" : link.learnerName(),
                link.learnerPhotoUrl(), language);
        LocalDate today = now.atZoneSameInstant(SummaryRules.PILOT_ZONE).toLocalDate();
        FollowerStore.Goal goal = facts.goal();
        int late = goal == null ? 0 : goal.lateSessions();
        String nextDue = goal == null || goal.nextDue() == null ? null
                : goal.nextDue().atZoneSameInstant(SummaryRules.PILOT_ZONE).toLocalDate().toString();
        return new FollowerView(learner, objective(path), level(path, goal), week(facts, today), weeks(facts.activity(), today),
                late, nextDue, competences(facts.results()), mockExams(facts.mockCount(), facts.lastMock()),
                milestones(facts.milestones()), facts.accompanied() ? new Teacher(facts.teacherName() == null
                        || facts.teacherName().isBlank() ? "Un professeur LinguaKlar" : facts.teacherName(),
                        link.teacherCertificatePending()) : null,
                new ThreadInfo(facts.unread(), MessageResource.instant(facts.lastMessageAt())),
                new Freshness(MessageResource.instant(facts.syncedAt())), streak(path), underFifteen ? meetings(path) : null);
    }

    /** Rencontres en ligne (EVO-137) lues dans la synthèse d'Apprentissage ; null si elle n'en porte pas. */
    static FollowerResource.Meetings meetings(JsonNode path) {
        JsonNode node = path == null ? null : path.get("meetings");
        if (node == null || !node.isObject()) return null;
        String report = text(node, "lastReport");
        return new FollowerResource.Meetings(Math.max(0, node.path("held").asInt(0)), instant(text(node, "lastHeldAt")),
                report == null ? null : ExchangeRules.truncate(report, 1000), instant(text(node, "lastReportAt")));
    }

    /** Instant ISO relu (forme UTC de l'API), ou null s'il manque ou est illisible. */
    private static String instant(String value) {
        if (value == null) return null;
        try {
            return MessageResource.instant(OffsetDateTime.parse(value));
        } catch (java.time.format.DateTimeParseException error) {
            return null;
        }
    }

    /** Série de jours prévus tenus (EVO-066), lue dans la synthèse d'Apprentissage ; null si elle manque. */
    static PlanStreak streak(JsonNode path) {
        if (path == null || !path.has("streakDays")) return null;
        return new PlanStreak(Math.max(0, path.path("streakDays").asInt(0)), Math.max(0, path.path("bestStreak").asInt(0)));
    }

    /**
     * Objectif du parcours : niveau de départ, niveau et date visés, certificat (nom, organisme, format, niveau ; rien
     * d'autre) ; null sans parcours ou si un champ requis manque. La date de session d'examen n'est pas servie par
     * Apprentissage : toujours null.
     */
    static Objective objective(JsonNode path) {
        if (path == null) return null;
        String status = path.path("status").asText("none");
        if ("none".equals(status)) return null;
        String start = text(path, "startLevel");
        String target = text(path, "targetLevel");
        String date = text(path, "targetDate");
        if (start == null || !Cefr.isStartLevel(start) || target == null || !Cefr.isLevel(target) || date == null
                || !DATE.matcher(date).matches()) {
            return null;
        }
        return new Objective(start, target, date, certificate(path.path("targetCertificate")), null);
    }

    static Certificate certificate(JsonNode node) {
        if (node == null || !node.isObject()) return null;
        String name = text(node, "name");
        String issuer = text(node, "issuer");
        String level = text(node, "levelCode");
        if (name == null || issuer == null || level == null || !Cefr.isLevel(level)) return null;
        String format = text(node, "format");
        return new Certificate(name, issuer, format != null && FORMAT.matcher(format).matches() ? format : null, level);
    }

    /**
     * Niveau en cours : code et libellé, avancement (activités faites sur prévues d'Apprentissage, à défaut séances
     * faites de l'objectif) et état ; null sans niveau connu.
     */
    static Level level(JsonNode path, FollowerStore.Goal goal) {
        String code = path == null ? null : text(path, "currentLevel");
        if (code == null && goal != null) code = goal.levelCode();
        if (code == null || !Cefr.isLevel(code)) return null;
        int percent;
        if (path != null && path.path("activitiesPlanned").asInt(0) > 0) {
            percent = percent(path.path("activitiesDone").asInt(0), path.path("activitiesPlanned").asInt(0));
        } else if (goal != null && goal.sessionsTotal() > 0) {
            percent = percent(goal.sessionsDone(), goal.sessionsTotal());
        } else {
            percent = 0;
        }
        String status = levelStatus(path == null ? null : path.path("status").asText(null),
                goal == null ? null : goal.goalStatus(), goal == null ? 0 : goal.lateSessions());
        return new Level(code, Cefr.label(code), percent, status);
    }

    /**
     * État du niveau : celui du parcours d'Apprentissage s'il est connu (completed, paused ; draft, none : pas commencé ;
     * withdrawn : en pause), sinon celui de l'objectif de Suivi ; un niveau actif est en retard s'il a des séances en
     * retard.
     */
    static String levelStatus(String pathStatus, String goalStatus, int lateSessions) {
        String state = pathStatus != null ? switch (pathStatus) {
            case "completed" -> "completed";
            case "paused", "withdrawn" -> "paused";
            case "draft", "none" -> "not_started";
            default -> null;
        } : goalStatus == null ? "not_started" : switch (goalStatus) {
            case "completed" -> "completed";
            case "paused" -> "paused";
            case "preparing" -> "not_started";
            default -> null;
        };
        if (state != null) return state;
        return lateSessions > 0 ? "late" : "on_track";
    }

    /** Semaine en cours (lundi, heure de Paris) : minutes, séances faites et prévues, minutes des 7 derniers jours. */
    static Week week(Facts facts, LocalDate today) {
        LocalDate monday = today.with(DayOfWeek.MONDAY);
        int minutes = minutes(facts.activity(), monday, today.plusDays(1));
        List<DayMinutes> days = new ArrayList<>();
        for (int offset = DAYS - 1; offset >= 0; offset--) {
            LocalDate day = today.minusDays(offset);
            days.add(new DayMinutes(day.toString(), minutes(facts.activity(), day, day.plusDays(1))));
        }
        return new Week(minutes, Math.max(0, facts.weekSessionsDone()), Math.max(0, facts.weekSessionsPlanned()), days);
    }

    /** Les 4 semaines précédant la semaine en cours, de la plus ancienne à la plus récente. */
    static List<WeekMinutes> weeks(List<OffsetDateTime> activity, LocalDate today) {
        LocalDate monday = today.with(DayOfWeek.MONDAY);
        List<WeekMinutes> weeks = new ArrayList<>();
        for (int back = WEEKS; back >= 1; back--) {
            LocalDate start = monday.minusWeeks(back);
            weeks.add(new WeekMinutes(start.toString(), minutes(activity, start, start.plusWeeks(1))));
        }
        return weeks;
    }

    /** Minutes de pratique des jours [from, to) (heure de Paris), règle des indicateurs. */
    static int minutes(List<OffsetDateTime> activity, LocalDate from, LocalDate to) {
        List<OffsetDateTime> inside = activity.stream().filter(at -> {
            LocalDate day = at.atZoneSameInstant(SummaryRules.PILOT_ZONE).toLocalDate();
            return !day.isBefore(from) && day.isBefore(to);
        }).toList();
        return (int) (RiskRules.practiceSeconds(inside) / 60);
    }

    /**
     * Pourcentage par compétence du résultat d'examen le plus récent (corrigé le plus tard) dont les scores sont donnés
     * par compétence ({@code { compétence: { points, max, percent } }}) ; aucune réponse ni aucun corrigé.
     */
    static List<Competence> competences(List<JsonNode> results) {
        JsonNode latest = null;
        String latestAt = "";
        for (JsonNode byKind : results) {
            if (byKind == null || !byKind.isObject()) continue;
            for (JsonNode result : byKind) {
                JsonNode scores = result.path("scores");
                if (!scores.isObject() || scores.isEmpty()) continue;
                String at = result.path("gradedAt").asText("");
                if (latest == null || at.compareTo(latestAt) >= 0) {
                    latest = scores;
                    latestAt = at;
                }
            }
        }
        List<Competence> competences = new ArrayList<>();
        if (latest == null) return competences;
        Map<String, Integer> sorted = new LinkedHashMap<>();
        latest.fields().forEachRemaining(entry -> {
            String competence = entry.getKey();
            JsonNode score = entry.getValue();
            if (!COMPETENCE.matcher(competence).matches() || !score.isObject()) return;
            int value;
            if (score.path("max").asInt(0) > 0) value = percent(score.path("points").asInt(0), score.path("max").asInt(0));
            else if (score.path("percent").isNumber()) value = clamp(score.path("percent").asInt());
            else return;
            sorted.put(competence, value);
        });
        sorted.forEach((competence, percent) -> competences.add(new Competence(competence, percent)));
        return competences;
    }

    /** Examens blancs faits : nombre et dernier (format, niveau, pourcentage par épreuve), jamais le contenu. */
    static MockExams mockExams(int count, JsonNode last) {
        if (count <= 0 || last == null || !last.isObject()) return new MockExams(Math.max(0, count), null);
        String family = text(last, "family");
        String level = text(last, "levelCode");
        if (family == null || !MOCK_FAMILIES.contains(family) || level == null || !Cefr.isLevel(level)) {
            return new MockExams(count, null);
        }
        List<SectionPercent> sections = new ArrayList<>();
        for (JsonNode section : last.path("sections")) {
            String id = text(section, "section");
            if (id == null || !SECTIONS.contains(id) || !section.path("percent").isNumber()) continue;
            sections.add(new SectionPercent(id, clamp(section.path("percent").asInt())));
        }
        return new MockExams(count, new MockResult(family, level, sections));
    }

    /**
     * Jalons datés, du plus récent au plus ancien (20 au plus) : parcours commencé, niveau commencé, niveau validé,
     * examen blanc fait, objectif atteint.
     */
    static List<Milestone> milestones(List<MilestoneRow> rows) {
        List<Milestone> milestones = new ArrayList<>();
        List<MilestoneRow> ordered = rows.stream()
                .sorted(Comparator.comparing(MilestoneRow::at, Comparator.reverseOrder())).toList();
        for (MilestoneRow row : ordered) {
            if (milestones.size() >= FollowerStore.MILESTONES) break;
            String date = row.at().atZoneSameInstant(SummaryRules.PILOT_ZONE).toLocalDate().toString();
            JsonNode data = row.data();
            Milestone milestone = switch (row.type()) {
                case "learning.path_started" -> new Milestone("path_started", date, "Début du parcours");
                case "learning.path_step_activated" -> {
                    String level = levelOrNull(text(data, "levelCode"));
                    yield new Milestone("level_started", date, level == null ? "Nouveau niveau commencé"
                            : "Début du niveau " + level);
                }
                case "learning.path_completed" -> {
                    String level = levelOrNull(text(data, "targetLevel"));
                    yield new Milestone("objective_reached", date, level == null ? "Objectif atteint"
                            : "Objectif atteint : niveau " + level);
                }
                case "assessment.mock_submitted" -> {
                    String family = text(data, "family");
                    String level = levelOrNull(text(data, "levelCode"));
                    String format = family != null && MOCK_FAMILIES.contains(family) ? NotificationFeed.familyLabel(family)
                            : null;
                    yield new Milestone("mock_exam", date, "Examen blanc" + (format == null ? "" : " " + format)
                            + (level == null ? "" : " " + level));
                }
                case "assessment.attempt_graded" -> {
                    String level = levelOrNull(row.levelCode());
                    yield new Milestone("level_validated", date, level == null ? "Niveau validé"
                            : "Niveau " + level + " validé");
                }
                default -> null;
            };
            if (milestone != null) milestones.add(milestone);
        }
        return milestones;
    }

    private static String levelOrNull(String code) {
        return code != null && Cefr.isLevel(code) ? code : null;
    }

    private static String language(String value) {
        return value != null && LANGUAGE.matcher(value).matches() ? value : null;
    }

    static int percent(int done, int total) {
        if (total <= 0) return 0;
        return clamp(Math.round(100f * done / total));
    }

    private static int clamp(int value) {
        return Math.max(0, Math.min(100, value));
    }

    private static String text(JsonNode node, String field) {
        if (node == null || !node.hasNonNull(field) || !node.get(field).isTextual()) return null;
        String value = node.get(field).asText().strip();
        return value.isEmpty() ? null : value;
    }

    /** Identifiant de l'élève d'une adresse (400 sinon). */
    static UUID learnerId(String value) {
        return ExchangeRules.uuid(value, "Sélectionnez un élève avec un identifiant valide.");
    }
}

package org.linguacap.tracking;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.time.DayOfWeek;
import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.function.Predicate;

/**
 * Indicateurs des avis et des notes (EVO-091), calculés sur les lignes lues par Suivi, sans accès à la base : notes par
 * genre de contenu (moyenne, répartition), tendance par semaine, invitations suivies d'une note, motifs, contenus en
 * alerte (toutes périodes), note de recommandation (% de 9–10 moins % de 0–6, tendance sur 12 mois), par rubrique et
 * par rôle, boîte de réception (délai médian de première réponse).
 *
 * <p>Comptes de test écartés de tout calcul : drapeau {@code test_account} gardé sur chaque ligne (même anonymisée) et
 * comptes de test connus d'Identités. Une ligne anonymisée (auteur effacé) reste comptée.
 */
public final class FeedbackKpis {
    private FeedbackKpis() {}

    // --- Lignes lues ----------------------------------------------------------------------------------------------

    /** Note : auteur (null après effacement), rôle, compte de test, contenu, note et motifs, dernière modification. */
    record RatingFact(UUID raterId, String raterRole, boolean testAccount, String targetKind, String targetRef,
                      String targetTitle, String levelCode, int rating, List<String> reasons, OffsetDateTime updatedAt) {}

    /** Avis : auteur, rôle, compte de test, genre, rubrique, état, création et première réponse (null sans réponse). */
    record FeedbackFact(UUID authorId, String authorRole, boolean testAccount, String kind, String area, String status,
                        OffsetDateTime createdAt, OffsetDateTime firstReplyAt) {}

    /** Réponse à la note de recommandation (auteur null après effacement). */
    record NpsFact(UUID respondentId, String role, boolean testAccount, int score, OffsetDateTime createdAt) {}

    /** Invitation à noter montrée (« <genre>:<contenu> » ou « nps:<jour> »). */
    record PromptFact(UUID userId, String key, OffsetDateTime shownAt, OffsetDateTime answeredAt) {}

    /** Période (jours de Paris, bornes comprises) et filtres facultatifs : rôle, niveau, genre de contenu. */
    record Filters(LocalDate from, LocalDate to, String role, String levelCode, String targetKind) {
        boolean inPeriod(OffsetDateTime instant) {
            if (instant == null) return false;
            LocalDate day = FeedbackRules.parisDay(instant);
            return !day.isBefore(from) && !day.isAfter(to);
        }

        boolean rating(RatingFact fact) {
            return (role == null || role.equals(fact.raterRole()))
                    && (levelCode == null || levelCode.equals(fact.levelCode()))
                    && (targetKind == null || targetKind.equals(fact.targetKind()));
        }
    }

    // --- Formes servies (FeedbackKpis du contrat) ---------------------------------------------------------------------

    public record KindStats(String targetKind, int count, Double average, List<Integer> distribution) {}

    public record WeekStats(String weekStart, int count, Double average) {}

    public record Funnel(int shown, int answered, Double rate) {}

    public record ReasonShare(String reason, int count, double share) {}

    public record LowRated(String targetKind, String targetRef, String targetTitle, String levelCode, double average,
                           int count, List<String> topReasons) {}

    public record AlertRule(double below, int minCount) {}

    public record NpsMonth(String month, Integer score, int responses) {}

    public record Nps(Integer score, int responses, int promoters, int passives, int detractors, List<NpsMonth> trend) {}

    public record AreaStats(String area, int feedback, int ratings, Double average) {}

    public record RoleStats(String role, int feedback, int ratings, Double average) {}

    public record Inbox(@JsonProperty("new") int fresh, int handled, Double medianHoursToFirstReply) {}

    public record Kpis(String from, String to, int testAccountsExcluded, List<KindStats> ratingsByKind,
                       List<WeekStats> ratingTrend, Funnel promptFunnel, List<ReasonShare> reasons, List<LowRated> lowRated,
                       AlertRule alertRule, Nps nps, List<AreaStats> byArea, List<RoleStats> byRole, Inbox inbox) {}

    public record ReasonCount(String reason, int count) {}

    /** Synthèse des notes d'un contenu (RatingSummary) : nombre, moyenne, répartition de 1 à 5, motifs. */
    public record Summary(int count, Double average, List<Integer> distribution, List<ReasonCount> reasons) {}

    // --- Calcul -----------------------------------------------------------------------------------------------------

    /**
     * Indicateurs sur la période et les filtres, sans les comptes de test (drapeau de la ligne ou identifiant connu
     * d'Identités ; {@code testIds} null : drapeau seulement). {@code testAccountsExcluded} : comptes distincts dont des
     * lignes ont été écartées (une ligne anonymisée n'a plus de compte).
     */
    static Kpis compute(Filters filters, List<RatingFact> ratings, List<FeedbackFact> feedback, List<NpsFact> nps,
                        List<PromptFact> prompts, Set<UUID> testIds) {
        Set<UUID> tests = testIds == null ? Set.of() : testIds;
        Set<UUID> excluded = new HashSet<>();
        List<RatingFact> keptRatings = new ArrayList<>();
        for (RatingFact fact : ratings) {
            if (excluded(fact.testAccount(), fact.raterId(), tests, excluded)) continue;
            keptRatings.add(fact);
        }
        List<FeedbackFact> keptFeedback = new ArrayList<>();
        for (FeedbackFact fact : feedback) {
            if (excluded(fact.testAccount(), fact.authorId(), tests, excluded)) continue;
            keptFeedback.add(fact);
        }
        List<NpsFact> keptNps = new ArrayList<>();
        for (NpsFact fact : nps) {
            if (excluded(fact.testAccount(), fact.respondentId(), tests, excluded)) continue;
            keptNps.add(fact);
        }
        List<PromptFact> keptPrompts = new ArrayList<>();
        for (PromptFact fact : prompts) {
            if (excluded(false, fact.userId(), tests, excluded)) continue;
            keptPrompts.add(fact);
        }

        List<RatingFact> allTime = keptRatings.stream().filter(filters::rating).toList();
        List<RatingFact> period = allTime.stream().filter(fact -> filters.inPeriod(fact.updatedAt())).toList();
        List<FeedbackFact> periodFeedback = keptFeedback.stream()
                .filter(fact -> filters.inPeriod(fact.createdAt()))
                .filter(fact -> filters.role() == null || filters.role().equals(fact.authorRole())).toList();
        List<NpsFact> roleNps = keptNps.stream()
                .filter(fact -> filters.role() == null || filters.role().equals(fact.role())).toList();

        List<KindStats> byKind = new ArrayList<>();
        for (String kind : FeedbackRules.TARGET_KINDS) {
            List<RatingFact> ofKind = period.stream().filter(fact -> kind.equals(fact.targetKind())).toList();
            byKind.add(new KindStats(kind, ofKind.size(), average(ofKind), distribution(ofKind)));
        }
        return new Kpis(filters.from().toString(), filters.to().toString(), excluded.size(), byKind,
                trend(filters, period), funnel(filters, keptPrompts), reasons(period), lowRated(allTime),
                new AlertRule(FeedbackRules.LOW_BELOW, FeedbackRules.LOW_MIN_COUNT), nps(filters, roleNps),
                byArea(period, periodFeedback), byRole(filters, period, periodFeedback), inbox(periodFeedback));
    }

    private static boolean excluded(boolean flag, UUID id, Set<UUID> tests, Set<UUID> excluded) {
        boolean test = flag || id != null && tests.contains(id);
        if (test && id != null) excluded.add(id);
        return test;
    }

    /** Notes par semaine (lundi, heure de Paris), chaque semaine de la période, vides comprises. */
    static List<WeekStats> trend(Filters filters, List<RatingFact> period) {
        Map<LocalDate, List<RatingFact>> weeks = new TreeMap<>();
        LocalDate week = monday(filters.from());
        while (!week.isAfter(filters.to())) {
            weeks.put(week, new ArrayList<>());
            week = week.plusWeeks(1);
        }
        for (RatingFact fact : period) {
            weeks.computeIfAbsent(monday(FeedbackRules.parisDay(fact.updatedAt())), key -> new ArrayList<>()).add(fact);
        }
        List<WeekStats> result = new ArrayList<>();
        weeks.forEach((start, facts) -> result.add(new WeekStats(start.toString(), facts.size(), average(facts))));
        return result;
    }

    private static LocalDate monday(LocalDate day) {
        return day.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
    }

    /**
     * Invitations montrées sur la période et suivies d'une note (réponse dans les 24 h) ; filtre de genre : les
     * invitations de ce genre seulement (la note de recommandation en est alors exclue).
     */
    static Funnel funnel(Filters filters, List<PromptFact> prompts) {
        int shown = 0;
        int answered = 0;
        for (PromptFact prompt : prompts) {
            if (!filters.inPeriod(prompt.shownAt())) continue;
            // EVO-127 : les demandes de fin de séance et de fin de jeu notent une fonctionnalité.
            String kind = prompt.key().startsWith("session:") || prompt.key().startsWith("game:") ? FeedbackRules.FEATURE
                    : prompt.key().substring(0, Math.max(0, prompt.key().indexOf(':')));
            if (filters.targetKind() != null && !filters.targetKind().equals(kind)) continue;
            shown++;
            if (prompt.answeredAt() != null) answered++;
        }
        return new Funnel(shown, answered, shown == 0 ? null : round(answered / (double) shown, 1000));
    }

    /** Motifs des notes de 3 ou moins de la période : nombre et part de ces notes qui citent chaque motif. */
    static List<ReasonShare> reasons(List<RatingFact> period) {
        List<RatingFact> low = period.stream().filter(fact -> fact.rating() <= 3).toList();
        List<ReasonShare> result = new ArrayList<>();
        for (String reason : FeedbackRules.REASONS) {
            int count = (int) low.stream().filter(fact -> fact.reasons().contains(reason)).count();
            result.add(new ReasonShare(reason, count, low.isEmpty() ? 0.0 : round(count / (double) low.size(), 1000)));
        }
        return result;
    }

    /**
     * Contenus en alerte, toutes périodes : au moins 5 notes et une moyenne strictement inférieure à 3 ; plus mal notés
     * d'abord (puis les plus notés) ; titre et niveau de la note la plus récente ; 3 motifs les plus cités au plus.
     */
    static List<LowRated> lowRated(List<RatingFact> ratings) {
        Map<String, List<RatingFact>> byTarget = new LinkedHashMap<>();
        for (RatingFact fact : ratings) {
            byTarget.computeIfAbsent(fact.targetKind() + "\u0000" + fact.targetRef(), key -> new ArrayList<>()).add(fact);
        }
        List<LowRated> result = new ArrayList<>();
        for (List<RatingFact> facts : byTarget.values()) {
            double exact = facts.stream().mapToInt(RatingFact::rating).average().orElse(0);
            if (!FeedbackRules.lowRated(facts.size(), exact)) continue;
            RatingFact latest = facts.stream().max(Comparator.comparing(RatingFact::updatedAt)).orElseThrow();
            String level = facts.stream().sorted(Comparator.comparing(RatingFact::updatedAt).reversed())
                    .map(RatingFact::levelCode).filter(code -> code != null).findFirst().orElse(null);
            result.add(new LowRated(latest.targetKind(), latest.targetRef(), latest.targetTitle(), level,
                    round(exact, 100), facts.size(), topReasons(facts)));
        }
        result.sort(Comparator.comparingDouble(LowRated::average).thenComparing(LowRated::count, Comparator.reverseOrder())
                .thenComparing(LowRated::targetKind).thenComparing(LowRated::targetRef));
        return result;
    }

    private static List<String> topReasons(List<RatingFact> facts) {
        Map<String, Integer> counts = new LinkedHashMap<>();
        for (String reason : FeedbackRules.REASONS) {
            int count = (int) facts.stream().filter(fact -> fact.reasons().contains(reason)).count();
            if (count > 0) counts.put(reason, count);
        }
        return counts.entrySet().stream()
                .sorted(Map.Entry.<String, Integer>comparingByValue().reversed()
                        .thenComparing(entry -> FeedbackRules.REASONS.indexOf(entry.getKey())))
                .limit(3).map(Map.Entry::getKey).toList();
    }

    /**
     * Note de recommandation de la période : % de 9–10 moins % de 0–6, arrondi (Math.round), null sans réponse ;
     * tendance des 12 mois qui finissent avec le mois de fin de période.
     */
    static Nps nps(Filters filters, List<NpsFact> responses) {
        List<NpsFact> period = responses.stream().filter(fact -> filters.inPeriod(fact.createdAt())).toList();
        int promoters = (int) period.stream().filter(fact -> fact.score() >= 9).count();
        int detractors = (int) period.stream().filter(fact -> fact.score() <= 6).count();
        int passives = period.size() - promoters - detractors;
        List<NpsMonth> trend = new ArrayList<>();
        YearMonth last = YearMonth.from(filters.to());
        for (int back = 11; back >= 0; back--) {
            YearMonth month = last.minusMonths(back);
            List<NpsFact> ofMonth = responses.stream()
                    .filter(fact -> YearMonth.from(FeedbackRules.parisDay(fact.createdAt())).equals(month)).toList();
            trend.add(new NpsMonth(month.toString(), score(ofMonth), ofMonth.size()));
        }
        return new Nps(score(period), period.size(), promoters, passives, detractors, trend);
    }

    /** % de 9–10 moins % de 0–6, arrondi au plus proche (Math.round : -12,5 donne -12) ; null sans réponse. */
    static Integer score(List<NpsFact> responses) {
        if (responses.isEmpty()) return null;
        long promoters = responses.stream().filter(fact -> fact.score() >= 9).count();
        long detractors = responses.stream().filter(fact -> fact.score() <= 6).count();
        return (int) Math.round(100.0 * (promoters - detractors) / responses.size());
    }

    /** Par rubrique : avis sur la fonctionnalité et notes de la rubrique (période), triés par rubrique. */
    static List<AreaStats> byArea(List<RatingFact> period, List<FeedbackFact> feedback) {
        Map<String, int[]> feedbackCounts = new TreeMap<>();
        Map<String, List<RatingFact>> ratingsByArea = new TreeMap<>();
        for (FeedbackFact fact : feedback) {
            if (FeedbackRules.FEATURE.equals(fact.kind()) && fact.area() != null) {
                feedbackCounts.computeIfAbsent(fact.area(), key -> new int[1])[0]++;
            }
        }
        for (RatingFact fact : period) {
            if (FeedbackRules.FEATURE.equals(fact.targetKind())) {
                ratingsByArea.computeIfAbsent(fact.targetRef(), key -> new ArrayList<>()).add(fact);
            }
        }
        Set<String> areas = new java.util.TreeSet<>(feedbackCounts.keySet());
        areas.addAll(ratingsByArea.keySet());
        List<AreaStats> result = new ArrayList<>();
        for (String area : areas) {
            List<RatingFact> facts = ratingsByArea.getOrDefault(area, List.of());
            result.add(new AreaStats(area, feedbackCounts.getOrDefault(area, new int[1])[0], facts.size(), average(facts)));
        }
        return result;
    }

    /** Par rôle (les cinq, dans l'ordre du contrat) : avis de la période, notes de la période et leur moyenne. */
    static List<RoleStats> byRole(Filters filters, List<RatingFact> period, List<FeedbackFact> feedback) {
        List<RoleStats> result = new ArrayList<>();
        for (String role : FeedbackRules.ROLES) {
            List<RatingFact> facts = period.stream().filter(fact -> role.equals(fact.raterRole())).toList();
            int count = (int) feedback.stream().filter(fact -> role.equals(fact.authorRole())).count();
            result.add(new RoleStats(role, count, facts.size(), average(facts)));
        }
        return result;
    }

    /** Boîte de réception de la période : à traiter, traités, délai médian (heures, à 0,1 près) de première réponse. */
    static Inbox inbox(List<FeedbackFact> feedback) {
        int fresh = (int) feedback.stream().filter(fact -> FeedbackRules.NEW.equals(fact.status())).count();
        int handled = (int) feedback.stream().filter(fact -> FeedbackRules.HANDLED.equals(fact.status())).count();
        List<Double> hours = feedback.stream().filter(fact -> fact.firstReplyAt() != null)
                .map(fact -> Duration.between(fact.createdAt(), fact.firstReplyAt()).toSeconds() / 3600.0).sorted().toList();
        return new Inbox(fresh, handled, hours.isEmpty() ? null : round(median(hours), 10));
    }

    static double median(List<Double> sorted) {
        int size = sorted.size();
        return size % 2 == 1 ? sorted.get(size / 2) : (sorted.get(size / 2 - 1) + sorted.get(size / 2)) / 2.0;
    }

    /**
     * Synthèse des notes d'un contenu (administration) sans les comptes de test : nombre, moyenne, répartition, motifs
     * (les six, dans l'ordre du contrat).
     */
    static Summary summary(List<RatingFact> ratings, Set<UUID> testIds) {
        Set<UUID> tests = testIds == null ? Set.of() : testIds;
        Predicate<RatingFact> real = fact -> !fact.testAccount() && (fact.raterId() == null || !tests.contains(fact.raterId()));
        List<RatingFact> kept = ratings.stream().filter(real).toList();
        List<ReasonCount> reasons = new ArrayList<>();
        for (String reason : FeedbackRules.REASONS) {
            reasons.add(new ReasonCount(reason, (int) kept.stream().filter(fact -> fact.reasons().contains(reason)).count()));
        }
        return new Summary(kept.size(), average(kept), distribution(kept), reasons);
    }

    /** Moyenne des notes à deux décimales, null sans note. */
    static Double average(List<RatingFact> facts) {
        if (facts.isEmpty()) return null;
        return round(facts.stream().mapToInt(RatingFact::rating).average().orElse(0), 100);
    }

    /** Nombre de notes 1, 2, 3, 4 et 5. */
    static List<Integer> distribution(List<RatingFact> facts) {
        int[] counts = new int[5];
        for (RatingFact fact : facts) {
            if (fact.rating() >= 1 && fact.rating() <= 5) counts[fact.rating() - 1]++;
        }
        return List.of(counts[0], counts[1], counts[2], counts[3], counts[4]);
    }

    private static double round(double value, int scale) {
        return Math.round(value * scale) / (double) scale;
    }
}

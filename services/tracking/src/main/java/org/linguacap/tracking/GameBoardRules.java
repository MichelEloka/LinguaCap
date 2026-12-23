package org.linguacap.tracking;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.linguacap.common.HttpError;

/**
 * Classements des jeux (EVO-121, lot B), sans base : meilleur score de chaque élève du périmètre (école ou classe) pour
 * un jeu et une période (semaine du lundi à Paris, depuis toujours, jour). Ex æquo au même rang (1, 1, 3), comme le
 * classement de l'école ; à égalité, le plus rapide puis l'ordre des noms. Un élève retiré du classement n'apparaît
 * pour personne d'autre que lui. Noms en « Prénom I. ».
 */
final class GameBoardRules {
    static final List<String> GAMES = List.of("match", "typing", "listening", "speed", "memory", "articles", "sentence",
            "mystery", "genders", "plurals", "cases", "verbs", "categories", "conjugation", "declension", "letters", "longest",
            "anagrams");
    static final List<String> PERIODS = List.of("week", "all", "day");

    private GameBoardRules() {}

    /** Élève du périmètre : nom complet, photo, retiré du classement. */
    record Candidate(UUID learnerId, String displayName, String photoUrl, boolean hidden) {}

    record Row(int rank, UUID learnerId, String name, String photoUrl, int score, boolean me) {}

    static String game(String value) {
        if (value == null || value.isBlank()) return "memory";
        if (!GAMES.contains(value)) throw HttpError.badRequest("Jeu inconnu.");
        return value;
    }

    static String period(String value) {
        if (value == null || value.isBlank()) return "week";
        if (!PERIODS.contains(value)) throw HttpError.badRequest("Période inconnue : week, all ou day.");
        return value;
    }

    /** Début de la période (jour de Paris) : lundi de la semaine, jour, ou 2000-01-01 depuis toujours. */
    static LocalDate periodStart(String period, OffsetDateTime now) {
        LocalDate day = now.atZoneSameInstant(SchoolRules.ZONE).toLocalDate();
        return switch (period) {
            case "week" -> day.with(DayOfWeek.MONDAY);
            case "day" -> day;
            default -> LocalDate.of(2000, 1, 1);
        };
    }

    /** Lignes classées : élèves avec un record, sans les élèves retirés (soi toujours présent). */
    static List<Row> rank(List<Candidate> candidates, Map<UUID, LearningGames.Best> bests, UUID me) {
        record Scored(Candidate candidate, LearningGames.Best best) {}
        List<Scored> scored = new ArrayList<>();
        for (Candidate candidate : candidates) {
            boolean self = candidate.learnerId().equals(me);
            if (candidate.hidden() && !self) continue;
            LearningGames.Best best = bests.get(candidate.learnerId());
            if (best == null) continue;
            scored.add(new Scored(candidate, best));
        }
        scored.sort(Comparator.comparingInt((Scored item) -> item.best().score()).reversed()
                .thenComparingInt(item -> item.best().durationMs())
                .thenComparing(item -> SchoolRules.shortName(item.candidate().displayName()), String.CASE_INSENSITIVE_ORDER)
                .thenComparing(item -> item.candidate().learnerId().toString()));
        List<Row> rows = new ArrayList<>();
        for (int index = 0; index < scored.size(); index++) {
            Scored item = scored.get(index);
            int rank = index > 0 && scored.get(index - 1).best().score() == item.best().score() ? rows.get(index - 1).rank()
                    : index + 1;
            rows.add(new Row(rank, item.candidate().learnerId(), SchoolRules.shortName(item.candidate().displayName()),
                    item.candidate().photoUrl(), item.best().score(), item.candidate().learnerId().equals(me)));
        }
        return rows;
    }
}

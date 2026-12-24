package org.linguacap.learning;

import jakarta.ws.rs.WebApplicationException;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.linguacap.learning.CardRules.CardRow;
import org.linguacap.learning.GameStore.RoundRow;

/**
 * EVO-154 : révisions des cartes par une partie en direct d'un jeu de cartes (Relier les mots, Écrire le mot, Écoute,
 * Contre-la-montre). En ligne, le tirage est commun (lexique du niveau commun, mêmes mots pour tous) : une réponse ne
 * compte comme révision que si le mot est dans le jeu de cartes de l'élève et que sa carte de la face exercée est à
 * réviser maintenant (échue, ni nouvelle ni mise de côté), une seule fois par mot et par jour (une carte sœur déjà revue
 * aujourd'hui l'exclut) ; juste → « Bien », faux → « À revoir » ; EVO-147, Écrire le mot presque juste ou avec l'indice,
 * Relier les mots juste après avoir été confondu → « Difficile » (comme en solo). Une partie ne crée jamais de carte, n'avance jamais une
 * carte qui n'est pas due et ne compte pas une manche « trop rapide ». En solo, les jeux se jouent avec les cartes du
 * jour et chaque réponse est une révision (page du jeu, comme dans « Mes cartes »).
 */
final class LiveRaceReviews {

    /** Faces révisables par jeu, de la plus proche de l'exercice à la plus lointaine (comme les jeux en solo). */
    static final Map<String, List<String>> FACETS = Map.of(
            GameRules.MATCH, List.of("meaning", "recall"),
            GameRules.TYPING, List.of("recall", "meaning", "gender"),
            GameRules.LISTENING, List.of("meaning", "pronunciation"),
            GameRules.SPEED, List.of("meaning", "recall"));

    static final String GOOD = "good";
    static final String HARD = "hard";
    static final String AGAIN = "again";

    private LiveRaceReviews() {}

    /** Réponse gardée d'une manche (première réponse à chaque élément) et sa note (good, hard ou again). */
    record Verdict(String itemId, String grade) {
        Verdict(String itemId, boolean correct) {
            this(itemId, correct ? GOOD : AGAIN);
        }
    }

    /** Carte à réviser et note. */
    record Planned(UUID cardId, String grade) {}

    /** Carte à réviser maintenant : ni mise de côté ni nouvelle, échéance passée. */
    static boolean due(CardRow card, Instant now) {
        return !card.suspended() && !CardRules.NEW.equals(card.state()) && card.dueAt() != null
                && !card.dueAt().isAfter(OffsetDateTime.ofInstant(now, java.time.ZoneOffset.UTC));
    }

    /**
     * Révisions d'une manche : pour chaque réponse dans l'ordre, la carte due du mot (source de l'élément) dont la face
     * convient au jeu, la plus proche de l'exercice puis la plus en retard ; un mot déjà révisé aujourd'hui (sources
     * de reviewedToday) ou déjà vu dans la manche est sauté.
     */
    static List<Planned> plan(String game, List<Verdict> verdicts, Map<String, String> sources, List<CardRow> cards,
                              Set<String> reviewedToday, Instant now) {
        List<String> facets = FACETS.get(game);
        if (facets == null || verdicts.isEmpty() || sources.isEmpty()) return List.of();
        Map<String, List<CardRow>> bySource = new HashMap<>();
        for (CardRow card : cards) {
            bySource.computeIfAbsent(CardRules.sourceKey(card.sourceKind(), card.sourceRef()), key -> new ArrayList<>()).add(card);
        }
        Set<String> seen = new HashSet<>(reviewedToday);
        Comparator<CardRow> closest = Comparator.comparingInt((CardRow card) -> facets.indexOf(card.facet()))
                .thenComparing(CardRow::dueAt).thenComparing(CardRow::id);
        List<Planned> planned = new ArrayList<>();
        for (Verdict verdict : verdicts) {
            String source = sources.get(verdict.itemId());
            if (source == null || !seen.add(source)) continue;
            bySource.getOrDefault(source, List.of()).stream()
                    .filter(card -> facets.contains(card.facet()) && due(card, now))
                    .min(closest)
                    .ifPresent(card -> planned.add(new Planned(card.id(), verdict.grade())));
        }
        return planned;
    }

    /** Identifiant de révision propre à la manche et à la carte : rejouer la fin ne compte rien deux fois. */
    static UUID clientId(UUID roundId, UUID cardId) {
        return UUID.nameUUIDFromBytes(("live-race-review:" + roundId + ":" + cardId).getBytes(StandardCharsets.UTF_8));
    }

    /**
     * Révisions d'une manche d'un jeu de cartes terminée dans une partie en direct (sans effet pour un autre jeu, une
     * manche seule ou une manche trop rapide), dans la transaction de la fin de manche ; renvoie le nombre de cartes
     * révisées. Plafond du jour (600 révisions) atteint : les suivantes sont laissées.
     */
    static int apply(Connection connection, RoundRow round, List<GameRules.Answer> answers, GameRules.Outcome outcome,
                     String algorithm, Instant now) throws SQLException {
        if (!FACETS.containsKey(round.game()) || outcome.flags().contains(GameRules.TOO_FAST)) return 0;
        UUID matchId = matchOf(connection, round.id());
        if (matchId == null) return 0;
        Map<String, String> sources = LiveRaceStore.sources(connection, matchId);
        if (sources.isEmpty()) return 0;
        Map<String, String> grades = new HashMap<>();
        outcome.details().forEach(detail -> grades.put(detail.itemId(), grade(round.game(), detail)));
        List<GameRules.Answer> kept = GameRules.kept(round.game(), round.items(), answers == null ? List.of() : answers,
                new LinkedHashSet<>());
        List<Verdict> verdicts = verdicts(round.game(), kept, grades);
        List<Planned> plan = plan(round.game(), verdicts, sources,
                CardStore.cards(connection, round.learnerId(), round.languageId()),
                reviewedToday(connection, round.learnerId(), now), now);
        int reviewed = 0;
        for (Planned item : plan) {
            try {
                CardStore.Reviewed done = CardStore.review(connection, round.learnerId(), item.cardId(), item.grade(), "deck",
                        null, null, clientId(round.id(), item.cardId()), now, algorithm);
                if (done != null && !done.replayed()) reviewed++;
            } catch (WebApplicationException refused) {
                if (refused.getResponse().getStatus() >= 500) throw refused;
                break;
            }
        }
        return reviewed;
    }

    /**
     * Notes des réponses gardées, dans l'ordre : celle de la correction de chaque mot (sans correction : « À revoir ») ;
     * Relier les mots (EVO-147, comme en solo) : un mot relié juste dont la traduction a d'abord été donnée à tort à un
     * autre mot (carte confondue) → « Difficile ».
     */
    static List<Verdict> verdicts(String game, List<GameRules.Answer> kept, Map<String, String> grades) {
        Set<String> confused = new HashSet<>();
        if (GameRules.MATCH.equals(game)) {
            for (GameRules.Answer answer : kept) {
                String chosen = answer.answer() != null && answer.answer().isTextual() ? answer.answer().asText() : null;
                if (chosen != null && !chosen.equals(answer.itemId()) && AGAIN.equals(grades.getOrDefault(answer.itemId(), AGAIN))) {
                    confused.add(chosen);
                }
            }
        }
        return kept.stream().map(answer -> {
            String grade = grades.getOrDefault(answer.itemId(), AGAIN);
            return new Verdict(answer.itemId(), GOOD.equals(grade) && confused.contains(answer.itemId()) ? HARD : grade);
        }).toList();
    }

    /**
     * Note d'un mot d'après la correction : faux → « À revoir » ; juste → « Bien », sauf Écrire le mot presque juste ou
     * trouvé avec l'indice (moins de 10 points, EVO-147) → « Difficile ».
     */
    static String grade(String game, GameRules.Detail detail) {
        if (!detail.correct()) return AGAIN;
        if (GameRules.TYPING.equals(game) && detail.points() != null && detail.points() < GameRules.CARD_POINTS) return HARD;
        return GOOD;
    }

    private static UUID matchOf(Connection connection, UUID roundId) throws SQLException {
        try (var query = connection.prepareStatement("select match_id from learning.game_rounds where id = ?")) {
            query.setObject(1, roundId);
            try (var rows = query.executeQuery()) {
                return rows.next() ? rows.getObject(1, UUID.class) : null;
            }
        }
    }

    /** Sources (« kind|ref ») des cartes de l'élève révisées depuis minuit (jour du pilote). */
    private static Set<String> reviewedToday(Connection connection, UUID learnerId, Instant now) throws SQLException {
        try (var query = connection.prepareStatement("""
                select distinct c.source_kind, c.source_ref from learning.review_logs l
                join learning.review_cards c on c.id = l.card_id
                where l.learner_id = ? and l.reviewed_at >= ?
                """)) {
            query.setObject(1, learnerId);
            query.setObject(2, CardRules.dayStart(CardRules.day(now)));
            try (var rows = query.executeQuery()) {
                Set<String> sources = new HashSet<>();
                while (rows.next()) sources.add(CardRules.sourceKey(rows.getString(1), rows.getString(2)));
                return sources;
            }
        }
    }
}

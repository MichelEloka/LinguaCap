package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.linguacap.tracking.TrackingSync.Event;

/**
 * Avis du défi LinguaKlar du jour et des défis de l'équipe (EVO-161), à l'import des événements d'Apprentissage
 * (NotificationFeed, même transaction que le curseur : rejouables sans doublon). Catégorie « game » (« Jeux et défis »,
 * masquable) ; avis, vignette et notification sur l'appareil par la file commune des avis, jamais de 21 h à 8 h (Paris :
 * l'avis seul).
 * <ul>
 *   <li>Ouverture ({@code learning.daily_challenge_opened}) : avis {@link #KIND_OPENED} aux élèves dont l'objectif en cours
 *   est de ce niveau ({@link LiveInviteRules#LEVEL_RECIPIENTS} au plus, les plus récemment actifs d'abord), sauf ceux qui
 *   ont masqué « Jeux et défis » ; notification sur l'appareil pour les {@link LiveInviteRules#LEVEL_PUSHES} premiers qui
 *   ont un appareil ; rien si le défi est déjà fermé à l'import.</li>
 *   <li>Annulation après l'annonce ({@code learning.daily_challenge_cancelled}, {@code announced}) : avis
 *   {@link #KIND_CANCELLED} aux élèves prévenus de l'ouverture.</li>
 *   <li>Résultats ({@code learning.daily_challenge_closed}) : avis {@link #KIND_RESULTS} à chaque joueur classé (sa place,
 *   le nombre de joueurs et ses points), sauf s'il a masqué « Jeux et défis ».</li>
 * </ul>
 * Textes : ni nom d'élève, ni texte privé (écran verrouillé) ; chaque phrase écrite en entier (traduction anglaise par
 * phrase, le nom du jeu traduit à son tour).
 */
final class DailyNotices {
    static final String OPENED = "learning.daily_challenge_opened";
    static final String CANCELLED = "learning.daily_challenge_cancelled";
    static final String CLOSED = "learning.daily_challenge_closed";
    static final String KIND_OPENED = "game_daily";
    static final String KIND_CANCELLED = "game_daily_cancelled";
    static final String KIND_RESULTS = "game_daily_results";
    static final String PAGE = "/espace/jeux/defi-du-jour";
    /** Noms des jeux dans les avis, comme dans « Jeux » (le quiz court d'un défi : « Quiz »). */
    static final Map<String, String> GAME_NAMES = Map.ofEntries(Map.entry("quiz", "Quiz"),
            Map.entry("match", "Relier les mots"), Map.entry("typing", "Écrire le mot"), Map.entry("listening", "Écoute"),
            Map.entry("speed", "Contre-la-montre"), Map.entry("memory", "Paires cachées"),
            Map.entry("articles", "Der, die, das chrono"), Map.entry("sentence", "Phrase en désordre"),
            Map.entry("genders", "Genre avancé"), Map.entry("plurals", "Pluriels"),
            Map.entry("cases", "Prépositions et cas"), Map.entry("verbs", "Verbes"),
            Map.entry("categories", "Stadt, Land, Fluss"), Map.entry("conjugation", "Conjugaison"),
            Map.entry("declension", "Déclinaison"), Map.entry("letters", "Moisson de mots"),
            Map.entry("longest", "Mot-fleuve"), Map.entry("anagrams", "Lettres mêlées"));

    private DailyNotices() {}

    static boolean handles(String type) {
        return OPENED.equals(type) || CANCELLED.equals(type) || CLOSED.equals(type);
    }

    /** Avis créés pour cet événement (0 pour un autre type, un événement sans objet ou sans destinataire). */
    static int apply(Connection connection, Event event, OffsetDateTime now) throws SQLException {
        JsonNode data = event.data();
        if (data == null || !handles(event.type())) return 0;
        String level = data.path("levelCode").asText("");
        UUID challenge = ExchangeRules.uuidOrNull(data.path("challengeId").asText(""));
        if (!level.matches("[ABC][12]") || challenge == null) return 0;
        return switch (event.type()) {
            case OPENED -> opened(connection, event, level, challenge, now);
            case CANCELLED -> cancelled(connection, event, level, challenge, now);
            default -> results(connection, event, level, challenge, now);
        };
    }

    private static int opened(Connection connection, Event event, String level, UUID challenge, OffsetDateTime now)
            throws SQLException {
        JsonNode data = event.data();
        OffsetDateTime closesAt = instant(data.path("closesAt").asText(""));
        if (closesAt == null || !now.isBefore(closesAt)) return 0;
        List<UUID> learners = LiveInvites.learners(connection, level, LiveInviteRules.LEVEL_RECIPIENTS * 2);
        Map<UUID, Set<String>> muted = Pushes.muted(connection, new LinkedHashSet<>(learners));
        List<UUID> recipients = LiveInviteRules.pick(learners.stream()
                .filter(id -> !LiveInviteRules.muted(muted.get(id))).toList(), Set.of(), LiveInviteRules.LEVEL_RECIPIENTS);
        boolean daily = "daily".equals(data.path("kind").asText());
        String game = game(data.path("game").asText(""));
        Map<UUID, UUID> created = LiveInvites.insert(connection, event.id(), recipients, KIND_OPENED,
                daily ? openedDailyTitle() : openedTeamTitle(game), openedBody(daily, level, game,
                        data.path("itemCount").asInt(0)), link(challenge));
        // Notification sur l'appareil : les 200 élèves les plus récemment actifs qui ont un appareil, jamais de 21 h à 8 h.
        Set<UUID> subscribed = LiveInvites.subscribed(connection, created.keySet());
        List<UUID> keep = LiveInviteRules.quiet(now) ? List.of()
                : recipients.stream().filter(subscribed::contains).limit(LiveInviteRules.LEVEL_PUSHES).toList();
        List<UUID> dropped = new ArrayList<>();
        for (Map.Entry<UUID, UUID> entry : created.entrySet()) if (!keep.contains(entry.getKey())) dropped.add(entry.getValue());
        LiveInvites.unqueue(connection, dropped);
        return created.size();
    }

    private static int cancelled(Connection connection, Event event, String level, UUID challenge, OffsetDateTime now)
            throws SQLException {
        if (!event.data().path("announced").asBoolean(false)) return 0;
        List<UUID> notified = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select distinct recipient_id from tracking.notifications where kind = ? and link = ? limit ?
                """)) {
            query.setString(1, KIND_OPENED);
            query.setString(2, link(challenge));
            query.setInt(3, LiveInviteRules.LEVEL_RECIPIENTS);
            try (var rows = query.executeQuery()) {
                while (rows.next()) notified.add(rows.getObject(1, UUID.class));
            }
        }
        String game = game(event.data().path("game").asText(""));
        Map<UUID, UUID> created = LiveInvites.insert(connection, event.id(), notified, KIND_CANCELLED, cancelledTitle(),
                cancelledBody(level, game), PAGE);
        if (LiveInviteRules.quiet(now)) LiveInvites.unqueue(connection, new ArrayList<>(created.values()));
        return created.size();
    }

    /** Résultats : un avis par joueur classé, avec sa place (texte propre à chacun : insertion une à une). */
    private static int results(Connection connection, Event event, String level, UUID challenge, OffsetDateTime now)
            throws SQLException {
        JsonNode data = event.data();
        int players = Math.max(0, data.path("players").asInt(0));
        Map<UUID, int[]> standings = new LinkedHashMap<>();
        for (JsonNode row : data.path("results")) {
            UUID learner = ExchangeRules.uuidOrNull(row.path("learnerId").asText(""));
            int rank = row.path("rank").asInt(0);
            if (learner == null || rank < 1) continue;
            standings.putIfAbsent(learner, new int[] {rank, Math.max(0, row.path("score").asInt(0))});
        }
        if (standings.isEmpty()) return 0;
        Map<UUID, Set<String>> muted = Pushes.muted(connection, standings.keySet());
        String game = game(data.path("game").asText(""));
        int total = Math.max(players, standings.size());
        List<UUID> created = new ArrayList<>();
        for (Map.Entry<UUID, int[]> entry : standings.entrySet()) {
            if (LiveInviteRules.muted(muted.get(entry.getKey()))) continue;
            Map<UUID, UUID> one = LiveInvites.insert(connection, event.id(), List.of(entry.getKey()), KIND_RESULTS,
                    resultsTitle(), resultsBody(level, game, entry.getValue()[0], total, entry.getValue()[1]), link(challenge));
            created.addAll(one.values());
        }
        if (LiveInviteRules.quiet(now)) LiveInvites.unqueue(connection, created);
        return created.size();
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Textes (chaque phrase en entier)

    static String game(String value) {
        return value == null || !GAME_NAMES.containsKey(value) ? "quiz" : value;
    }

    static String link(UUID challengeId) {
        return PAGE + "?defi=" + challengeId;
    }

    static String openedDailyTitle() {
        return "Défi LinguaKlar du jour";
    }

    /** « Défi LinguaKlar : Paires cachées » (défi envoyé par l'équipe). */
    static String openedTeamTitle(String game) {
        return "Défi LinguaKlar : " + GAME_NAMES.get(game(game));
    }

    /**
     * « Niveau A2 · Paires cachées, 6 paires : ouvert 24 heures. Une seule partie compte pour le classement du niveau. »
     * (équipe : « … : un défi de l’équipe LinguaKlar. … »).
     */
    static String openedBody(boolean daily, String level, String game, int items) {
        String what = what(game(game), items);
        if (daily) {
            return "Niveau " + level + " · " + what + " : ouvert 24 heures. Une seule partie compte pour le classement du niveau.";
        }
        return "Niveau " + level + " · " + what + " : un défi de l’équipe LinguaKlar. Une seule partie compte pour le classement du niveau.";
    }

    /** « Paires cachées, 6 paires », « Quiz, 10 questions », « Phrase en désordre, 5 phrases », « Écoute, 10 mots ». */
    static String what(String game, int items) {
        String name = GAME_NAMES.get(game(game));
        if (items <= 0) return name;
        return switch (game(game)) {
            case "quiz" -> name + ", " + items + " questions";
            case "memory" -> name + ", " + items + " paires";
            case "sentence" -> name + ", " + items + " phrases";
            case "articles", "genders", "plurals" -> name + ", " + items + " noms";
            case "verbs" -> name + ", " + items + " verbes";
            case "cases" -> name + ", " + items + " éléments";
            case "categories" -> name + ", " + items + " colonnes";
            case "conjugation", "declension" -> name + ", " + items + " tableaux";
            case "letters" -> name + ", " + items + (items > 1 ? " tirages" : " tirage") + " de 2 minutes";
            case "longest" -> name + ", " + items + " tirages";
            default -> name + ", " + items + " mots";
        };
    }

    static String cancelledTitle() {
        return "Défi LinguaKlar annulé";
    }

    static String cancelledBody(String level, String game) {
        return "Le défi du niveau " + level + " (" + GAME_NAMES.get(game(game)) + ") a été annulé par l’équipe LinguaKlar.";
    }

    static String resultsTitle() {
        return "Résultats du défi LinguaKlar";
    }

    /**
     * « Niveau A2 · Paires cachées : place 3 sur 41, 540 points. » ; seul joueur : « … : seul joueur classé, 540 points. » ;
     * « 0 point », « 1 point » au singulier (chaque phrase écrite en entier pour sa traduction).
     */
    static String resultsBody(String level, String game, int rank, int players, int score) {
        String name = GAME_NAMES.get(game(game));
        if (players <= 1) {
            return score > 1 ? "Niveau " + level + " · " + name + " : seul joueur classé, " + score + " points."
                    : "Niveau " + level + " · " + name + " : seul joueur classé, " + score + " point.";
        }
        return score > 1
                ? "Niveau " + level + " · " + name + " : place " + rank + " sur " + players + ", " + score + " points."
                : "Niveau " + level + " · " + name + " : place " + rank + " sur " + players + ", " + score + " point.";
    }

    private static OffsetDateTime instant(String value) {
        try {
            return value.isEmpty() ? null : OffsetDateTime.parse(value);
        } catch (DateTimeParseException invalid) {
            return null;
        }
    }
}

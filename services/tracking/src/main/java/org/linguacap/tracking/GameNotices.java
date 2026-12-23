package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.linguacap.tracking.NotificationFeed.Avis;
import org.linguacap.tracking.TrackingSync.Event;

/**
 * Avis des défis (EVO-121, lot B), catégorie « game » masquable dans les réglages, jamais à l'auteur de l'action :
 * <ul>
 *   <li>{@code learning.challenge_created} : chaque destinataire (recipientIds, ou les élèves actifs de l'école pour un
 *   défi d'école) ({@code game_challenge_received}) ;</li>
 *   <li>{@code learning.challenge_beaten} : l'auteur du défi ({@code game_challenge_beaten}) ;</li>
 *   <li>{@code learning.challenge_reminder} : les destinataires qui n'ont pas encore joué, 24 heures avant l'échéance
 *   ({@code game_challenge_reminder}) ;</li>
 *   <li>{@code learning.challenge_closed} : l'auteur et les participants qui ont joué ({@code game_challenge_closed}).</li>
 * </ul>
 * Lien : {@code /espace/jeux/defis?defi=<id>}. Aucun texte libre : noms courts figés, jeu, score, date.
 */
final class GameNotices {
    static final String PREFIX = "learning.challenge_";
    static final String CATEGORY = "game";
    static final int MAX_RECIPIENTS = 2000;
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("EEEE d MMMM 'à' H'h'mm", Locale.FRENCH);
    static final Map<String, String> GAMES = Map.ofEntries(Map.entry("match", "Relier les mots"),
            Map.entry("typing", "Écrire le mot"), Map.entry("listening", "Écoute"), Map.entry("speed", "Contre-la-montre"),
            Map.entry("memory", "Paires cachées"), Map.entry("articles", "Der, die, das chrono"),
            Map.entry("sentence", "Phrase en désordre"), Map.entry("mystery", "Mot mystère"),
            Map.entry("genders", "Genre avancé"), Map.entry("plurals", "Pluriels"),
            Map.entry("cases", "Prépositions et cas"), Map.entry("verbs", "Verbes"),
            Map.entry("categories", "Stadt, Land, Fluss"), Map.entry("conjugation", "Conjugaison"),
            Map.entry("declension", "Déclinaison"), Map.entry("letters", "Moisson de mots"),
            Map.entry("longest", "Mot-fleuve"), Map.entry("anagrams", "Lettres mêlées"));

    private GameNotices() {}

    static boolean handles(Event event) {
        return event.type().startsWith(PREFIX);
    }

    static String link(String challengeId) {
        return "/espace/jeux/defis?defi=" + challengeId;
    }

    /** Avis d'un événement de défi ; lookup.schoolLearners résout les élèves d'une école. */
    static List<Avis> avis(Event event, NotificationFeed.Lookup lookup) {
        JsonNode data = event.data();
        if (data == null) return List.of();
        String challengeId = data.path("challengeId").asText("");
        if (challengeId.isEmpty()) return List.of();
        UUID author = uuid(data.path("authorId"));
        UUID actor = uuid(data.path("actorId"));
        String game = GAMES.getOrDefault(data.path("game").asText(""), "un jeu");
        String due = day(data.path("dueAt").asText(""));
        String link = link(challengeId);
        List<Avis> avis = new ArrayList<>();
        switch (event.type()) {
            case "learning.challenge_created" -> {
                Set<UUID> recipients = recipients(data, lookup);
                String who = data.path("authorName").asText("").isBlank() ? "Un camarade" : data.path("authorName").asText();
                String scope = "class".equals(data.path("scopeKind").asText()) ? " la classe « " + data.path("scopeName").asText("")
                        + " »" : "school".equals(data.path("scopeKind").asText()) ? " toute l’école" : "";
                String target = data.hasNonNull("targetScore") ? "battre " + data.path("targetScore").asInt() + " points"
                        : "faire de votre mieux";
                for (UUID recipient : recipients) {
                    if (recipient.equals(author) || recipient.equals(actor)) continue;
                    avis.add(new Avis(recipient, "game_challenge_received", "Nouveau défi : " + game,
                            who + (scope.isEmpty() ? " vous défie" : " défie" + scope) + " : " + target
                                    + (due == null ? "." : " avant " + due + "."), link, recipient));
                }
            }
            case "learning.challenge_beaten" -> {
                UUID beater = event.learnerId();
                if (author == null || author.equals(beater)) break;
                String who = data.path("learnerName").asText("").isBlank() ? "Un élève" : data.path("learnerName").asText();
                String target = data.hasNonNull("targetScore") ? " (score à battre : " + data.path("targetScore").asInt() + ")" : "";
                avis.add(new Avis(author, "game_challenge_beaten", who + " a battu votre défi",
                        data.path("score").asInt() + " points à " + game + target + ".", link, null));
            }
            case "learning.challenge_reminder" -> {
                Set<UUID> recipients = recipients(data, lookup);
                for (JsonNode excluded : data.path("excludeIds")) {
                    UUID id = uuid(excluded);
                    if (id != null) recipients.remove(id);
                }
                String who = data.path("authorName").asText("").isBlank() ? "votre camarade" : data.path("authorName").asText();
                for (UUID recipient : recipients) {
                    if (recipient.equals(author)) continue;
                    avis.add(new Avis(recipient, "game_challenge_reminder", "Défi : plus que 24 heures",
                            "Jouez à " + game + (due == null ? "" : " avant " + due) + " pour relever le défi de " + who + ".",
                            link, recipient));
                }
            }
            case "learning.challenge_closed" -> {
                int played = data.path("played").asInt(0);
                int beaten = data.path("beaten").asInt(0);
                UUID winner = uuid(data.path("winnerId"));
                String winnerName = data.path("winnerName").asText("");
                if (author != null) {
                    String summary = played == 0 ? "Personne n’a joué." : played + (played > 1 ? " élèves ont joué" : " élève a joué")
                            + (beaten > 0 ? ", " + beaten + (beaten > 1 ? " ont battu le score." : " a battu le score.") : ".")
                            + (winner != null && !winnerName.isBlank() ? " " + winnerName + " l’emporte." : "");
                    avis.add(new Avis(author, "game_challenge_closed", "Défi terminé : " + game, summary, link, null));
                }
                for (JsonNode node : data.path("participantIds")) {
                    UUID participant = uuid(node);
                    if (participant == null || participant.equals(author)) continue;
                    boolean won = participant.equals(winner);
                    avis.add(new Avis(participant, "game_challenge_closed", won ? "Vous remportez le défi : " + game
                            : "Défi terminé : " + game, won ? "Bravo, vous avez le meilleur score."
                            : winnerName.isBlank() ? "Le défi est terminé." : winnerName + " remporte le défi avec "
                                    + data.path("winnerScore").asInt() + " points.", link, participant));
                }
            }
            default -> {
                return List.of();
            }
        }
        return avis;
    }

    /** Destinataires : recipientIds, sinon les élèves actifs de l'école (2 000 au plus). */
    private static Set<UUID> recipients(JsonNode data, NotificationFeed.Lookup lookup) {
        Set<UUID> recipients = new LinkedHashSet<>();
        if (data.path("recipientIds").isArray()) {
            for (JsonNode node : data.path("recipientIds")) {
                UUID id = uuid(node);
                if (id != null) recipients.add(id);
            }
            return recipients;
        }
        UUID school = uuid(data.path("schoolId"));
        if (school != null && "school".equals(data.path("scopeKind").asText())) {
            for (UUID id : lookup.schoolLearners(school)) {
                if (recipients.size() >= MAX_RECIPIENTS) break;
                recipients.add(id);
            }
        }
        return recipients;
    }

    /** « jeudi 24 décembre à 10h00 » (heure de Paris), ou null. */
    static String day(String instant) {
        if (instant == null || instant.isBlank()) return null;
        try {
            return OffsetDateTime.parse(instant).atZoneSameInstant(SchoolRules.ZONE).format(DAY);
        } catch (DateTimeParseException error) {
            return null;
        }
    }

    private static UUID uuid(JsonNode node) {
        if (node == null || !node.isTextual()) return null;
        try {
            return UUID.fromString(node.asText());
        } catch (IllegalArgumentException error) {
            return null;
        }
    }
}

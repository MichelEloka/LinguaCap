package org.linguacap.gateway;

import java.util.Map;
import java.util.regex.Pattern;

/**
 * Routage du quiz en direct (EVO-122) et des quiz partagés de l'école (EVO-126), lot C : toutes les routes vont à
 * Évaluations, sans le jeton de l'utilisateur (aucun fichier) ni clé d'idempotence (les écritures rejouables portent un
 * clientId dans leur corps). Gateway appelle {@link #target} au début de son routage et range {@link #QUIZ_FILTERS} et
 * {@link #GAME_FILTERS} dans ses filtres nommés. EVO-140 : quiz « LinguaKlar » d'un niveau (live/linguaklar, rejeu,
 * classements, administration) ; EVO-141 : parties rapides (live/matches), sans paramètre de requête ; EVO-154/155 : défi
 * en direct (refus : decline) et quiz en solo (live/matches/solo).
 */
final class LiveRoutes {
    private LiveRoutes() {}

    static final String SERVICE = "assessment";
    private static final String UUID = "[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}";
    private static final String QUIZ = "live/quizzes/" + UUID;
    private static final String GAME = "live/games/" + UUID;
    private static final String LINGUAKLAR = "live/linguaklar/" + UUID;
    private static final String MATCH = "live/matches/" + UUID;
    private static final Pattern READS = Pattern.compile("live/quizzes|" + QUIZ + "(/history)?|live/games|live/games/(current|scopes)"
            + "|" + GAME + "(/results)?"
            + "|live/linguaklar|live/linguaklar/admin|" + LINGUAKLAR + "/rankings|" + MATCH + "(/invitation)?");
    private static final Pattern WRITES = Pattern.compile("live/quizzes|live/quizzes/generate|" + QUIZ + "/(archive|duplicate)"
            + "|live/games|live/games/join|" + GAME + "/(start|next|cancel|answers)|" + GAME + "/players/" + UUID + "/remove"
            + "|" + LINGUAKLAR + "/(join|replay)|live/linguaklar/admin|live/linguaklar/admin/preview|live/linguaklar/admin/" + UUID
            + "/cancel|live/matches|live/matches/solo|" + MATCH + "/(wait|join|leave|ghost|decline)");
    private static final Pattern UPDATES = Pattern.compile(QUIZ);

    /** Bibliothèque des quiz : mes quiz ou ceux de l'école. */
    static final Map<String, String> QUIZ_FILTERS = Map.of("scope", "mine|school");
    /** Parties passées : périmètre et état. */
    static final Map<String, String> GAME_FILTERS = Map.of("scopeKind", "class|school", "scopeId", UUID,
            "status", "active|finished|cancelled");

    /** Service d'une route du quiz en direct (Évaluations), ou null pour une autre route. */
    static String target(String path, String method) {
        Pattern routes = switch (method) {
            case "GET" -> READS;
            case "POST" -> WRITES;
            case "PUT" -> UPDATES;
            default -> null;
        };
        return routes != null && routes.matcher(path).matches() ? SERVICE : null;
    }
}

package org.linguacap.gateway;

import java.util.Map;

/**
 * Routage des jeux, défis et classements (lot B, EVO-121, EVO-123), à part de {@link Gateway} pour limiter les
 * conflits de fusion : Gateway n'appelle que {@link #service}, {@link #filters} et {@link #needsUserToken}.
 * <ul>
 *   <li>Apprentissage : accueil des jeux, manches, mot mystère, historique, défis ;</li>
 *   <li>Suivi : classements d'une école ou d'une classe, périmètres des classements ;</li>
 *   <li>EVO-154 : parties en direct des jeux d'Apprentissage (learning/live/matches : lancement, attente, invitation,
 *   course et avancement), sans paramètre de requête ni jeton.</li>
 *   <li>EVO-161 : défi LinguaKlar du jour (learning/daily-challenges : défis du niveau, classement, partie) et envois de
 *   l'équipe (…/admin : réservoirs, aperçu, programmation, annulation), sans paramètre de requête ni jeton.</li>
 *   <li>EVO-158 : jeux de classement (Genre avancé, Pluriels, Prépositions et cas, Verbes) : mêmes routes que les autres
 *   jeux à manche (ouverture, réponses vérifiées une à une, historique, classements).</li>
 *   <li>EVO-159 : jeux de grille (Stadt, Land, Fluss, Conjugaison, Déclinaison) : de même (tableaux vérifiés un à un,
 *   mots de Stadt, Land, Fluss envoyés à la fin).</li>
 * </ul>
 * Le jeton de l'utilisateur ne part que vers l'ouverture d'une manche (sons de l'Écoute, adresses de Médias).
 */
final class GameRoutes {
    static final String LEARNING = "learning";
    static final String TRACKING = "tracking";
    private static final String UUID_PATH = "[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}";
    /**
     * EVO-158 : les jeux de classement (genders, plurals, cases, verbs) s'ouvrent, s'historisent et se classent de même ;
     * EVO-159 : les jeux de grille (categories, conjugation, declension) aussi.
     */
    private static final String SORT_GAMES = "genders|plurals|cases|verbs|categories|conjugation|declension";
    private static final String ROUND_GAMES = "(match|typing|listening|speed|memory|articles|sentence|" + SORT_GAMES + ")";
    private static final String GAMES = "match|typing|listening|speed|memory|articles|sentence|mystery|" + SORT_GAMES;
    private static final String LIMIT = "[1-9]|[1-4][0-9]|50";
    private static final Map<String, String> HISTORY = Map.of("game", GAMES, "limit", LIMIT);
    private static final Map<String, String> BOARD = Map.of("game", GAMES, "period", "week|all|day");
    private static final Map<String, String> BOXES = Map.of("box", "received|sent", "status", "open|closed");
    private static final String LIVE = "learning/live/matches";
    private static final String LIVE_MATCH = LIVE + "/" + UUID_PATH;
    private static final String DAILY = "learning/daily-challenges";

    private GameRoutes() {}

    /** Service d'une route des jeux (learning ou tracking), ou null si la route n'est pas une route des jeux. */
    static String service(String method, String path) {
        if (method.equals("GET")) {
            if (path.equals("learning/games") || path.equals("learning/games/history")
                    || path.equals("learning/games/mystery/today") || path.equals("learning/challenges")
                    || path.equals("learning/challenges/recipients") || path.matches("learning/challenges/" + UUID_PATH)
                    || path.matches(LIVE_MATCH + "(/invitation|/race)?") || path.equals(DAILY)
                    || path.equals(DAILY + "/admin") || path.matches(DAILY + "/" + UUID_PATH)) {
                return LEARNING;
            }
            if (path.matches("(schools|classes)/" + UUID_PATH + "/leaderboards") || path.equals("games/scopes")) return TRACKING;
            return null;
        }
        if (method.equals("POST")) {
            if (path.matches("learning/games/" + ROUND_GAMES + "/rounds")
                    || path.matches("learning/games/rounds/" + UUID_PATH + "/(answers|finish|abandon)")
                    || path.equals("learning/games/mystery/guesses") || path.equals("learning/challenges")
                    || path.matches("learning/challenges/" + UUID_PATH + "/(decline|cancel)")
                    || path.equals(LIVE) || path.matches(LIVE_MATCH + "/(wait|join|leave|ghost|decline|progress)")
                    || path.matches(DAILY + "/" + UUID_PATH + "/play") || path.equals(DAILY + "/admin")
                    || path.equals(DAILY + "/admin/preview") || path.matches(DAILY + "/admin/" + UUID_PATH + "/cancel")) {
                return LEARNING;
            }
        }
        return null;
    }

    /** Filtres nommés d'une lecture des jeux (forme stricte, chacun facultatif), ou null. */
    static Map<String, String> filters(String path) {
        if (path.equals("learning/games/history")) return HISTORY;
        if (path.equals("learning/challenges")) return BOXES;
        if (path.matches("(schools|classes)/" + UUID_PATH + "/leaderboards")) return BOARD;
        return null;
    }

    /** Jeton de l'utilisateur relayé : ouverture d'une manche seulement (chemin relayé, commençant par /v1/). */
    static boolean needsUserToken(String method, String path) {
        return method.equals("POST") && path.matches("/v1/learning/games/" + ROUND_GAMES + "/rounds");
    }
}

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
 *   <li>EVO-160 : jeux de lettres (Moisson de mots, Mot-fleuve, Lettres mêlées) : de même (mots vérifiés un à un) ;
 *   signalements « ce mot existe » d'une manche terminée (learning/games/rounds/{id}/word-reports) ; lexique LinguaKlar
 *   (learning/lexicon : mots, mots des cours, signalements à relire), réservé par Apprentissage au droit « Quiz
 *   LinguaKlar », sans jeton ; seule la liste des mots a des filtres (niveau, source, état, thème, texte, page).</li>
 * </ul>
 * Le jeton de l'utilisateur ne part que vers l'ouverture d'une manche (sons de l'Écoute, adresses de Médias) et, depuis
 * EVO-147, vers la fin d'une manche (son des noms de Der, die, das chrono dans la correction), vers la lecture et les
 * essais du mot mystère (son du mot à la fin) et vers la partie d'un défi LinguaKlar du jour (sons d'Écoute, d'Écrire le
 * mot et de Paires cachées) ; jamais vers l'indice (EVO-147).
 */
final class GameRoutes {
    static final String LEARNING = "learning";
    static final String TRACKING = "tracking";
    private static final String UUID_PATH = "[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}";
    /**
     * EVO-158 : les jeux de classement (genders, plurals, cases, verbs) s'ouvrent, s'historisent et se classent de même ;
     * EVO-159 : les jeux de grille (categories, conjugation, declension) aussi ; EVO-160 : les jeux de lettres (letters,
     * longest, anagrams) aussi.
     */
    private static final String SORT_GAMES = "genders|plurals|cases|verbs|categories|conjugation|declension|letters|longest"
            + "|anagrams";
    private static final String ROUND_GAMES = "(match|typing|listening|speed|memory|articles|sentence|" + SORT_GAMES + ")";
    private static final String GAMES = "match|typing|listening|speed|memory|articles|sentence|mystery|" + SORT_GAMES;
    private static final String LIMIT = "[1-9]|[1-4][0-9]|50";
    private static final Map<String, String> HISTORY = Map.of("game", GAMES, "limit", LIMIT);
    private static final Map<String, String> BOARD = Map.of("game", GAMES, "period", "week|all|day");
    private static final Map<String, String> BOXES = Map.of("box", "received|sent", "status", "open|closed");
    private static final String LIVE = "learning/live/matches";
    private static final String LIVE_MATCH = LIVE + "/" + UUID_PATH;
    private static final String DAILY = "learning/daily-challenges";
    private static final String LEXICON = "learning/lexicon";
    private static final Map<String, String> LEXICON_FILTERS = Map.of("level", "[ABC][12]", "source", "course|team|report",
            "state", "active|hidden", "theme", "[a-z]{2,20}|none", "q", "[^\\p{Cntrl}]{1,40}", "offset", "\\d{1,5}");

    private GameRoutes() {}

    /** Service d'une route des jeux (learning ou tracking), ou null si la route n'est pas une route des jeux. */
    static String service(String method, String path) {
        if (method.equals("GET")) {
            if (path.equals("learning/games") || path.equals("learning/games/history")
                    || path.equals("learning/games/mystery/today") || path.equals("learning/challenges")
                    || path.equals("learning/challenges/recipients") || path.matches("learning/challenges/" + UUID_PATH)
                    || path.matches(LIVE_MATCH + "(/invitation|/race)?") || path.equals(DAILY)
                    || path.equals(DAILY + "/admin") || path.matches(DAILY + "/" + UUID_PATH)
                    || path.matches("learning/games/rounds/" + UUID_PATH + "/word-reports")
                    || path.equals(LEXICON) || path.equals(LEXICON + "/reports")) {
                return LEARNING;
            }
            if (path.matches("(schools|classes)/" + UUID_PATH + "/leaderboards") || path.equals("games/scopes")) return TRACKING;
            return null;
        }
        if (method.equals("POST")) {
            if (path.matches("learning/games/" + ROUND_GAMES + "/rounds")
                    || path.matches("learning/games/rounds/" + UUID_PATH + "/(answers|finish|abandon)")
                    || path.matches("learning/games/mystery/(guesses|hint)") || path.equals("learning/challenges")
                    || path.matches("learning/challenges/" + UUID_PATH + "/(decline|cancel)")
                    || path.equals(LIVE) || path.matches(LIVE_MATCH + "/(wait|join|leave|ghost|decline|progress)")
                    || path.matches(DAILY + "/" + UUID_PATH + "/play") || path.equals(DAILY + "/admin")
                    || path.equals(DAILY + "/admin/preview") || path.matches(DAILY + "/admin/" + UUID_PATH + "/cancel")
                    || path.matches("learning/games/rounds/" + UUID_PATH + "/word-reports")
                    || path.equals(LEXICON + "/words") || path.matches(LEXICON + "/words/" + UUID_PATH + "(/hide|/restore)?")
                    || path.equals(LEXICON + "/course-words")
                    || path.matches(LEXICON + "/reports/" + UUID_PATH + "/(accept|refuse)")) {
                return LEARNING;
            }
        }
        return null;
    }

    /** Filtres nommés d'une lecture des jeux (forme stricte, chacun facultatif), ou null. */
    static Map<String, String> filters(String path) {
        if (path.equals("learning/games/history")) return HISTORY;
        if (path.equals(LEXICON)) return LEXICON_FILTERS;
        if (path.equals("learning/challenges")) return BOXES;
        if (path.matches("(schools|classes)/" + UUID_PATH + "/leaderboards")) return BOARD;
        return null;
    }

    /**
     * Jeton de l'utilisateur relayé (chemin relayé, commençant par /v1/) : ouverture d'une manche ; EVO-147, fin d'une
     * manche (son du cours des noms de Der, die, das chrono), lecture du mot mystère et essai (son du cours du mot de la
     * fin), partie d'un défi du jour (son des mots d'Écoute, d'Écrire le mot et de Paires cachées) : adresses demandées à
     * Médias avec le jeton du joueur.
     */
    static boolean needsUserToken(String method, String path) {
        return method.equals("POST") && path.matches("/v1/learning/games/" + ROUND_GAMES + "/rounds")
                || method.equals("POST") && path.matches("/v1/learning/games/rounds/" + UUID_PATH + "/finish")
                || method.equals("POST") && path.matches("/v1/" + DAILY + "/" + UUID_PATH + "/play")
                || method.equals("GET") && path.equals("/v1/learning/games/mystery/today")
                || method.equals("POST") && path.equals("/v1/learning/games/mystery/guesses");
    }
}

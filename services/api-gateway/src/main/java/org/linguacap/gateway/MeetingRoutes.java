package org.linguacap.gateway;

import java.util.Map;

/**
 * Routage des rencontres en ligne prof-élève (EVO-137), à part de {@link Gateway} pour limiter les conflits de fusion :
 * toutes vers Apprentissage. Gateway n'appelle que {@link #learning} et {@link #filters}. Aucun jeton d'utilisateur ne
 * part (Apprentissage lit les droits chez Identités avec son identité de service).
 * <ul>
 *   <li>GET {@code learning/meetings[?learnerId=]} (élève, ou équipe de l'élève), {@code learning/meetings/agenda}
 *   (professeur) et {@code learning/meetings/to-plan} (professeur, élèves sans rencontre prévue, EVO-143) ;</li>
 *   <li>POST {@code learning/meetings/series} (proposition) et {@code learning/meetings/series/{id}/(accept|withdraw|
 *   pause|resume|stop)} ; PUT {@code learning/meetings/series/{id}/link} ;</li>
 *   <li>POST {@code learning/meetings/{id}/(move|cancel|report)} ; PUT {@code learning/meetings/{id}/link}.</li>
 * </ul>
 */
final class MeetingRoutes {
    private static final String UUID_PATH = "[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}";
    private static final Map<String, String> LEARNER = Map.of("learnerId", UUID_PATH);

    private MeetingRoutes() {}

    /** Vrai si la route (méthode, chemin sans /api/v1/) est une route des rencontres. */
    static boolean learning(String method, String path) {
        return switch (method) {
            case "GET" -> path.equals("learning/meetings") || path.equals("learning/meetings/agenda")
                    || path.equals("learning/meetings/to-plan");
            case "POST" -> path.equals("learning/meetings/series")
                    || path.matches("learning/meetings/series/" + UUID_PATH + "/(accept|withdraw|pause|resume|stop)")
                    || path.matches("learning/meetings/" + UUID_PATH + "/(move|cancel|report)");
            case "PUT" -> path.matches("learning/meetings/series/" + UUID_PATH + "/link")
                    || path.matches("learning/meetings/" + UUID_PATH + "/link");
            default -> false;
        };
    }

    /** Filtres nommés d'une lecture des rencontres (learnerId, forme UUID), ou null. */
    static Map<String, String> filters(String path) {
        return path.equals("learning/meetings") ? LEARNER : null;
    }
}

package org.linguacap.gateway;

import java.util.Map;

/**
 * Routage du lot A (EVO-120 classes, EVO-126 ressources d'école) pour {@link Gateway} : service de destination d'une
 * route et filtres nommés de ses lectures. Une route qui n'est pas du lot rend null, et la passerelle continue avec ses
 * propres règles.
 * <ul>
 *   <li>Identités : {@code classes}, {@code classes/candidates}, {@code classes/{id}} (lecture, modification), membres,
 *   retrait d'un membre, archivage, rétablissement ;</li>
 *   <li>Suivi : {@code classes/{id}/classmates} et {@code classes/{id}/ranking} ;</li>
 *   <li>Apprentissage : partage, retrait du partage, copie et historique d'une ressource.</li>
 * </ul>
 * Aucune de ces routes ne relaie le jeton de l'utilisateur.
 */
final class ClassRoutes {
    private static final String UUID_PATH = "[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}";
    private static final String CLASS = "classes/" + UUID_PATH;
    private static final String RESOURCE = "learning/resources/" + UUID_PATH;
    /** Liste de mes classes ou de celles d'une école. */
    private static final Map<String, String> LIST_FILTERS = Map.of("schoolId", UUID_PATH, "archived", "true|false");
    /** Élèves proposés pour une classe : critère, niveau et classe existante. */
    private static final Map<String, String> CANDIDATE_FILTERS = Map.of("mode", "target|reached", "level", "[ABC][12]",
            "classId", UUID_PATH);
    private static final Map<String, String> RANKING_FILTERS = Map.of("period", "progress|week");
    /** Ressources (EVO-014, élargi par EVO-126) : celles d'un professeur (administration) et portée. */
    private static final Map<String, String> RESOURCE_FILTERS = Map.of("ownerId", UUID_PATH, "scope", "mine|school");

    private ClassRoutes() {}

    /** Adresse du service de la route (parmi celles données), ou null si la route n'est pas du lot A. */
    static String target(String method, String path, String identity, String learning, String tracking) {
        return switch (method) {
            case "GET" -> path.equals("classes") || path.equals("classes/candidates") || path.matches(CLASS) ? identity
                    : path.matches(CLASS + "/(classmates|ranking)") ? tracking
                    : path.matches(RESOURCE + "/history") ? learning : null;
            case "POST" -> path.equals("classes") || path.matches(CLASS + "/(members|archive|restore)")
                    || path.matches(CLASS + "/members/" + UUID_PATH + "/remove") ? identity
                    : path.matches(RESOURCE + "/(share|unshare|duplicate)") ? learning : null;
            case "PUT" -> path.matches(CLASS) ? identity : null;
            default -> null;
        };
    }

    /** Filtres nommés d'une lecture du lot A, ou null. */
    static Map<String, String> filters(String path) {
        if (path.equals("classes")) return LIST_FILTERS;
        if (path.equals("classes/candidates")) return CANDIDATE_FILTERS;
        if (path.matches(CLASS + "/ranking")) return RANKING_FILTERS;
        if (path.equals("learning/resources")) return RESOURCE_FILTERS;
        return null;
    }
}

package org.linguacap.gateway;

/**
 * Routage des camarades (EVO-151) pour {@link Gateway} : service de destination d'une route, ou null si elle n'est pas
 * de ce lot (la passerelle continue alors avec ses propres règles).
 * <ul>
 *   <li>Suivi : {@code GET classmates/{learnerId}}, profil d'un camarade d'école ou de classe.</li>
 * </ul>
 * Aucune de ces routes ne relaie le jeton de l'utilisateur ni n'accepte de filtre.
 */
final class ClassmateRoutes {
    private static final String UUID_PATH = "[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}";
    static final String TRACKING = "tracking";

    private ClassmateRoutes() {}

    /** Service de la route (tracking), ou null si la route n'est pas de ce lot. */
    static String service(String method, String path) {
        if ("GET".equals(method) && path.matches("classmates/" + UUID_PATH)) return TRACKING;
        return null;
    }
}

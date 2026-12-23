package org.linguacap.gateway;

import java.util.regex.Pattern;

/**
 * Routage des banques de quiz LinguaKlar (EVO-156) : toutes les routes vont au Catalogue, sans le jeton de l'utilisateur
 * ni paramètre de requête. L'import avec la clé de contenu ({@code Authorization: ContentKey …}) passe par
 * {@link Gateway#importQuizBank}, qui le relaie à la route interne du Catalogue ; sinon l'import suit le routage
 * ordinaire (session Supabase d'un administrateur qui a le droit « Quiz LinguaKlar »).
 */
final class QuizBankRoutes {
    private QuizBankRoutes() {}

    static final String IMPORT = "catalogue/quiz-banks/import";
    /** Schéma d'autorisation de la clé de contenu (le seul en-tête qu'un client et le relais web transmettent). */
    static final String CONTENT_KEY_SCHEME = "ContentKey ";
    private static final String UUID = "[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}";
    private static final String BANK = "catalogue/quiz-banks/" + UUID;
    private static final Pattern READS = Pattern.compile("catalogue/quiz-banks|" + BANK);
    private static final Pattern WRITES = Pattern.compile("catalogue/quiz-banks|" + IMPORT + "|" + BANK + "/(publish|restore)");
    private static final Pattern UPDATES = Pattern.compile(BANK);
    private static final Pattern DELETES = Pattern.compile(BANK);

    /** La route est-elle une route des banques de quiz (Catalogue) ? */
    static boolean catalogue(String method, String path) {
        Pattern routes = switch (method) {
            case "GET" -> READS;
            case "POST" -> WRITES;
            case "PUT" -> UPDATES;
            case "DELETE" -> DELETES;
            default -> null;
        };
        return routes != null && routes.matcher(path).matches();
    }

    /** Clé de contenu de l'en-tête Authorization (« ContentKey <clé> »), ou null s'il porte autre chose. */
    static String contentKey(String authorization) {
        if (authorization == null || authorization.length() <= CONTENT_KEY_SCHEME.length()
                || !authorization.regionMatches(true, 0, CONTENT_KEY_SCHEME, 0, CONTENT_KEY_SCHEME.length())) {
            return null;
        }
        return authorization.substring(CONTENT_KEY_SCHEME.length()).strip();
    }
}

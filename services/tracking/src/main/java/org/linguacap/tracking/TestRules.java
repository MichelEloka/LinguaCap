package org.linguacap.tracking;

import java.util.UUID;
import java.util.regex.Pattern;
import org.linguacap.common.HttpError;

/**
 * Règles de la recette des testeurs (EVO-058), sans accès à la base ni aux services : qui teste (le drapeau testeur
 * d'Identités, indépendant du rôle, comptes de test compris), qui lit la synthèse (l'administration), verdicts, retours
 * « ne marche pas » et avis sur les modules de cours.
 */
final class TestRules {
    static final int REVIEW_TEXT_MAX = 2000;
    static final int MODULE_TITLE_MAX = 160;
    /** Identifiant d'un module : forme Slug du contrat (80 caractères) et de la base (tirets isolés). */
    static final Pattern MODULE_ID = Pattern.compile("[a-z0-9]+(-[a-z0-9]+)*");
    static final int MODULE_ID_MAX = 80;
    private static final Pattern LEVEL = Pattern.compile("[ABC][12]");
    private static final Pattern LANGUAGE = Pattern.compile("[a-z]{2}");

    private TestRules() {}

    /** Espace « Tests » : testeurs seulement (403 sinon). */
    static void requireTester(boolean tester) {
        if (!tester) throw HttpError.forbidden("L’espace « Tests » est réservé aux testeurs.");
    }

    /** Synthèse de la recette, avis sur les modules : administration seulement (403 sinon). */
    static void requireAdmin(String role) {
        if (!ExchangeRules.ADMIN.equals(role)) {
            throw HttpError.forbidden("La synthèse des tests est réservée à l’administration.");
        }
    }

    /** Verdict du testeur : « ça marche » (ok) ou « ne marche pas » (ko) ; « à retester » est posé par l'administration. */
    static String verdict(String value) {
        if (!TestStore.OK.equals(value) && !TestStore.KO.equals(value)) {
            throw HttpError.badRequest("Verdict inconnu : ok (ça marche) ou ko (ne marche pas).");
        }
        return value;
    }

    /** Ce qui ne va pas, obligatoire pour « ne marche pas » : 1 à 1 000 caractères. */
    static String failure(String value) {
        if (value == null || value.isBlank()) throw HttpError.badRequest("Décrivez ce qui ne marche pas.");
        return ExchangeRules.text(value, ReportRules.TEXT_MAX, "Le retour");
    }

    /** Idée d'amélioration : 1 à 1 000 caractères. */
    static String idea(String value) {
        return ExchangeRules.text(value, ReportRules.TEXT_MAX, "L’idée");
    }

    /** Module évalué (chemin) : forme Slug, 80 caractères au plus (400 sinon). */
    static String moduleId(String value) {
        if (value == null || value.length() > MODULE_ID_MAX || !MODULE_ID.matcher(value).matches()) {
            throw HttpError.badRequest("Identifiant de module invalide.");
        }
        return value;
    }

    /** Filtre de module de la liste des avis : facultatif, forme Slug sinon (400). */
    static String moduleFilter(String value) {
        return value == null || value.isBlank() ? null : moduleId(value);
    }

    /**
     * Avis d'un testeur sur un module : titre (1 à 160 caractères), niveau, langue et version facultatifs mais bien
     * formés, note de 1 à 5, avis et axes d'amélioration facultatifs (vides si absents, 2 000 caractères au plus).
     */
    static TestStore.NewReview review(UUID reviewerId, String reviewerRole, String moduleId, String moduleTitle,
                                      String levelCode, String languageId, String trackVersionId, Integer rating,
                                      String opinion, String improvements) {
        String title = ExchangeRules.text(moduleTitle, MODULE_TITLE_MAX, "Le titre du module");
        String level = optional(levelCode, LEVEL, "Niveau invalide : A1 à C2.");
        String language = optional(languageId, LANGUAGE, "Langue invalide : code ISO 639-1 (deux lettres).");
        UUID version = trackVersionId == null || trackVersionId.isBlank() ? null
                : ExchangeRules.uuid(trackVersionId, "Version de parcours invalide.");
        if (rating == null || rating < 1 || rating > 5) {
            throw HttpError.badRequest("Notez la qualité du module de 1 (à revoir) à 5 (excellent).");
        }
        return new TestStore.NewReview(reviewerId, reviewerRole, moduleId, title, level, language, version, rating,
                freeText(opinion, "L’avis"), freeText(improvements, "Les axes d’amélioration"));
    }

    /** Moyenne des notes d'un module, à un chiffre après la virgule. */
    static double average(double value) {
        return Math.round(value * 10.0) / 10.0;
    }

    private static String optional(String value, Pattern pattern, String message) {
        if (value == null || value.isBlank()) return null;
        if (!pattern.matcher(value).matches()) throw HttpError.badRequest(message);
        return value;
    }

    /** Texte libre facultatif : vide si absent, sinon les règles d'un message (2 000 caractères au plus). */
    private static String freeText(String value, String what) {
        if (value == null || value.isBlank()) return "";
        return ExchangeRules.text(value, REVIEW_TEXT_MAX, what);
    }
}

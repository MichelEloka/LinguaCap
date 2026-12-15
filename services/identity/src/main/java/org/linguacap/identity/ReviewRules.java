package org.linguacap.identity;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.Locale;
import org.linguacap.common.HttpError;

/**
 * Avis des élèves sur leur professeur (EVO-073, EVO-074) : note de 1 à 5 étoiles et commentaire facultatif, un avis par
 * élève et par professeur, modifiable à tout moment ; auteur affiché « Prénom I. » ; demande d'avis du professeur, une par
 * élève tous les 30 jours ; masquage par l'administration avec un motif.
 */
final class ReviewRules {
    static final int MAX_COMMENT = 1000;
    static final int MAX_REASON = 500;
    static final Duration REQUEST_COOLDOWN = Duration.ofDays(30);

    private ReviewRules() {}

    /**
     * Lecture des avis d'un professeur : l'administration et le professeur lui-même ; tout élève pour un professeur actif
     * qu'il peut voir (un professeur compte de test n'existe que pour un testeur ou un compte de test). 404 sinon.
     */
    static void checkRead(Account viewer, Account teacher) {
        if (teacher == null || !teacher.is("teacher") || teacher.erased() || teacher.pending()) {
            throw HttpError.notFound("Professeur introuvable.");
        }
        if (viewer.is("admin")) return;
        if (viewer.is("teacher")) {
            if (viewer.id().equals(teacher.id())) return;
            throw HttpError.forbidden("Un professeur ne voit que ses propres avis.");
        }
        if (!viewer.is("learner")) {
            throw HttpError.forbidden("Les avis sont réservés aux élèves, au professeur et à l’administration.");
        }
        if (!teacher.active() || (teacher.testAccount() && !viewer.seesTestAccounts())) {
            throw HttpError.notFound("Professeur introuvable.");
        }
    }

    /** Avis donné par un élève à un professeur existant (les autres règles sont vérifiées par le service). */
    static void checkWrite(Account viewer, Account teacher) {
        if (!viewer.is("learner")) throw HttpError.forbidden("Seuls les élèves donnent un avis à un professeur.");
        if (teacher == null || !teacher.is("teacher") || teacher.erased() || teacher.pending()
                || (teacher.testAccount() && !viewer.seesTestAccounts())) {
            throw HttpError.notFound("Professeur introuvable.");
        }
    }

    /** Note (1 à 5) et commentaire (1000 caractères au plus, espaces de bord retirés) : 400 sinon. */
    static String checkReview(Integer rating, String comment) {
        if (rating == null || rating < 1 || rating > 5) {
            throw HttpError.badRequest("Choisissez une note de 1 à 5 étoiles.");
        }
        String text = comment == null ? "" : comment.strip();
        if (text.codePointCount(0, text.length()) > MAX_COMMENT) {
            throw HttpError.badRequest("Votre avis dépasse " + MAX_COMMENT + " caractères.");
        }
        return text;
    }

    /** Motif du masquage par l'administration : obligatoire, 500 caractères au plus. */
    static String checkHideReason(String reason) {
        String text = reason == null ? "" : reason.strip();
        if (text.isEmpty()) throw HttpError.badRequest("Indiquez pourquoi cet avis est masqué.");
        if (text.codePointCount(0, text.length()) > MAX_REASON) {
            throw HttpError.badRequest("Le motif dépasse " + MAX_REASON + " caractères.");
        }
        return text;
    }

    /** Auteur affiché : prénom et initiale du nom (« Léa D. ») ; un seul mot : tel quel ; vide : « Un élève ». */
    static String authorName(String displayName) {
        String[] words = displayName == null ? new String[0] : displayName.strip().split("\\s+");
        if (words.length == 0 || words[0].isEmpty()) return "Un élève";
        if (words.length == 1) return words[0];
        String last = words[words.length - 1];
        int initial = last.codePointAt(0);
        return words[0] + " " + new String(Character.toChars(initial)).toUpperCase(Locale.FRENCH) + ".";
    }

    /** Moyenne arrondie au dixième (null sans avis). */
    static BigDecimal average(long total, long count) {
        if (count <= 0) return null;
        return BigDecimal.valueOf(total).divide(BigDecimal.valueOf(count), 1, RoundingMode.HALF_UP);
    }

    /** Une nouvelle demande d'avis est possible : aucune, ou la dernière date de 30 jours ou plus. */
    static boolean canRequest(OffsetDateTime lastRequest, OffsetDateTime now) {
        return lastRequest == null || !lastRequest.plus(REQUEST_COOLDOWN).isAfter(now);
    }

    /** Demande encore ouverte : faite après le dernier avis de l'élève (ou sans avis). */
    static boolean requestPending(OffsetDateTime requestedAt, OffsetDateTime reviewUpdatedAt) {
        return requestedAt != null && (reviewUpdatedAt == null || reviewUpdatedAt.isBefore(requestedAt));
    }
}

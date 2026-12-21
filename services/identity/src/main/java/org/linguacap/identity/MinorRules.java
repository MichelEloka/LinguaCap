package org.linguacap.identity;

import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.Set;
import java.util.UUID;
import org.linguacap.common.HttpError;

/**
 * Règles des mineurs et des pièces d'identité des suiveurs (EVO-102, décisions du 16/12/2026), sans accès à la base :
 * testées unitairement.
 * <p>
 * Un élève de moins de 15 ans doit avoir un suiveur qui a accepté le lien : sans lui, son compte est supprimé
 * entièrement 30 jours après le début de l'échéance (J0), jamais bloqué avant. Rappels : J+7, J+14, J+21 puis chaque
 * jour de J+23 à J+29 (jours civils de Paris) ; l'administration voit l'élève dans « À traiter » quand il reste moins
 * de 7 jours. La pièce d'identité d'un suiveur, facultative, attend 30 jours au plus la décision de l'administration ;
 * son fichier est effacé dès la décision.
 */
final class MinorRules {
    /** Délai pour qu'un suiveur accepte le lien d'un élève de moins de 15 ans. */
    static final Duration GRACE = Duration.ofDays(30);
    static final ZoneId PARIS = ZoneId.of("Europe/Paris");
    /** Jours de rappel (J0 = début de l'échéance). */
    static final Set<Integer> REMINDER_DAYS = Set.of(7, 14, 21, 23, 24, 25, 26, 27, 28, 29);
    /** L'administration est alertée quand il reste moins de 7 jours. */
    static final Duration ADMIN_NOTICE = Duration.ofDays(7);
    /** Motif de la suppression demandée par le système (visible de l'administration dans la fiche du compte). */
    static final String DELETION_REASON = "Élève de moins de 15 ans sans suiveur accepté dans les 30 jours.";
    /** Auteur d'une suppression demandée par le système : identifiant nul, aucun compte. */
    static final UUID SYSTEM = new UUID(0L, 0L);
    /** Délai de vérification d'une pièce d'identité ; au-delà, elle expire et son fichier est effacé. */
    static final Duration CHECK_VALIDITY = Duration.ofDays(30);
    static final Set<String> CHECK_STATUSES = Set.of("pending", "verified", "refused", "withdrawn", "expired");
    static final int REASON_MAX = 500;
    /** Prolongation d'une invitation de suivi relancée (lien et activation), pour que le parent puisse encore accepter. */
    static final Duration RELAUNCH_VALIDITY = Duration.ofDays(7);

    private MinorRules() {}

    /** Jour J+n du compte à rebours : jours civils de Paris écoulés depuis le début de l'échéance (échéance − 30 jours). */
    static int day(OffsetDateTime deadline, OffsetDateTime now) {
        LocalDate start = deadline.minus(GRACE).atZoneSameInstant(PARIS).toLocalDate();
        LocalDate today = now.atZoneSameInstant(PARIS).toLocalDate();
        return (int) ChronoUnit.DAYS.between(start, today);
    }

    static boolean reminderDay(int day) {
        return REMINDER_DAYS.contains(day);
    }

    /** Jours civils restants jusqu'à l'échéance (0 le jour même ou après). */
    static int daysLeft(OffsetDateTime deadline, OffsetDateTime now) {
        LocalDate end = deadline.atZoneSameInstant(PARIS).toLocalDate();
        LocalDate today = now.atZoneSameInstant(PARIS).toLocalDate();
        return (int) Math.max(0, ChronoUnit.DAYS.between(today, end));
    }

    /** Échéance passée : le compte est supprimé par le traitement quotidien. */
    static boolean due(OffsetDateTime deadline, OffsetDateTime now) {
        return deadline != null && !deadline.isAfter(now);
    }

    /** Moins de 7 jours avant l'échéance : l'administration le voit dans « À traiter ». */
    static boolean urgent(OffsetDateTime deadline, OffsetDateTime now) {
        return deadline != null && deadline.isBefore(now.plus(ADMIN_NOTICE));
    }

    /** Filtre de la liste des pièces de l'administration : pending par défaut, all pour toutes. */
    static String checkStatusFilter(String status) {
        if (status == null || status.isBlank()) return "pending";
        if ("all".equals(status) || CHECK_STATUSES.contains(status)) return status;
        throw HttpError.badRequest("Filtre inconnu : pending, verified, refused, withdrawn, expired ou all.");
    }

    /** Motif d'un refus : obligatoire, 500 caractères au plus, espaces retirés aux extrémités. */
    static String refusalReason(String reason) {
        String trimmed = reason == null ? "" : reason.strip();
        if (trimmed.isEmpty()) throw HttpError.badRequest("Indiquez le motif du refus.");
        if (trimmed.length() > REASON_MAX) throw HttpError.badRequest("Le motif du refus compte 500 caractères au plus.");
        return trimmed;
    }

    /**
     * Qui peut envoyer une pièce : un suiveur actif seulement (400 pour un autre rôle : la pièce ne concerne que les
     * parents et tuteurs), et seulement sans pièce vérifiée ni pièce en attente (409).
     */
    static void checkSubmission(Account caller, boolean verified, boolean pending) {
        if (!caller.is("follower")) throw HttpError.forbidden("Seuls les suiveurs envoient une pièce d’identité.");
        if (verified) throw HttpError.conflict("Votre identité est déjà vérifiée.");
        if (pending) {
            throw HttpError.conflict("Une pièce attend déjà la vérification : retirez-la pour en envoyer une autre.");
        }
    }

    /** Nom de l'auteur d'une décision : jamais le supra administrateur, remplacé par l'équipe. */
    static String deciderName(String name, String rank) {
        if (AdminRights.SUPER.equals(rank)) return "L’équipe LinguaKarl";
        return name;
    }
}

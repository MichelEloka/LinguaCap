package org.linguacap.identity;

import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.Set;
import java.util.UUID;

/**
 * Comptes invités validés par l'administration (EVO-134, décision du 22/12/2026), sans base ni réseau : quelles
 * invitations attendent une validation et sous quel genre elles sont présentées.
 *
 * <ul>
 *   <li>Concernés : élève invité par un professeur ({@link #TEACHER}), élève ou professeur invité dans une école par son
 *   principal ou un professeur référent ({@link #SCHOOL}), suiveur invité par un élève ou par son professeur
 *   ({@link #FOLLOWER}), compte de test invité par un testeur ({@link #TESTER}).</li>
 *   <li>Jamais : une inscription publique (ses propres demandes, EVO-016), un administrateur ou un membre de l'équipe
 *   invité, une invitation sans auteur (premier administrateur) ou faite par l'administration (elle a déjà décidé en
 *   invitant).</li>
 * </ul>
 */
final class InvitationReviewRules {
    static final String TEACHER = "teacher";
    static final String SCHOOL = "school";
    static final String FOLLOWER = "follower";
    static final String TESTER = "tester";
    static final Set<String> KINDS = Set.of(TEACHER, SCHOOL, FOLLOWER, TESTER);
    /** Rôles d'un compte invité qui peut attendre une validation. */
    static final Set<String> REVIEWED_ROLES = Set.of("learner", "teacher", "follower");
    /** Statut d'une demande d'inscription ou de validation encore à examiner. */
    static final String AWAITING = "awaiting_approval";
    static final String SOURCE = "invitation";

    private InvitationReviewRules() {
    }

    /**
     * Genre de la validation attendue par le compte qu'ouvre cette invitation, ou null s'il s'ouvre aussitôt.
     * inviterRole : rôle actuel de l'auteur de l'invitation (null : sans auteur ou auteur effacé).
     */
    static String kind(boolean signup, String role, String inviterRole, boolean testAccount, UUID schoolId) {
        if (signup || role == null || !REVIEWED_ROLES.contains(role)) return null;
        if (inviterRole == null || "admin".equals(inviterRole)) return null;
        if ("follower".equals(role)) return FOLLOWER;
        if (schoolId != null) return SCHOOL;
        if (testAccount) return TESTER;
        return TEACHER;
    }

    /** Demande à examiner depuis plus de 14 jours : rappel en rouge, comme une inscription. */
    static boolean overdue(String status, OffsetDateTime createdAt, OffsetDateTime now) {
        return AWAITING.equals(status) && createdAt != null
                && createdAt.isBefore(now.minus(Duration.ofDays(SignupRules.OVERDUE_DAYS)));
    }

    /**
     * Phrase qui dit qui a invité, pour la page d'attente et la liste de l'administration : « Invité par le professeur
     * Marc Petit », « Invité par l'école Lycée Rabelais », « Invité par l'élève Léa Martin »…
     */
    static String invitedByText(String kind, String inviterRole, String inviterName, String schoolName) {
        String name = inviterName == null || inviterName.isBlank() ? null : inviterName.strip();
        if (SCHOOL.equals(kind) && schoolName != null && !schoolName.isBlank()) {
            return "Invité par l’école « " + schoolName.strip() + " »" + (name == null ? "" : " (" + name + ")");
        }
        String who = switch (inviterRole == null ? "" : inviterRole) {
            case "learner" -> "l’élève";
            case "teacher" -> "le professeur";
            case "follower" -> "le suiveur";
            default -> "";
        };
        if (TESTER.equals(kind)) {
            return name == null ? "Compte de test invité par un testeur" : "Compte de test invité par " + name;
        }
        if (name == null) return who.isEmpty() ? "Compte invité" : "Invité par " + who;
        return "Invité par " + (who.isEmpty() ? "" : who + " ") + name;
    }
}

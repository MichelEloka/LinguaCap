package org.linguacap.identity;

import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * Ouverture des inscriptions par rôle (EVO-092, identity.signup_settings), tenue par qui a le droit « signups.open »
 * (supra et chef administrateur d'office, ou administrateur qui l'a reçu de l'un d'eux) : learnerOpen et teacherOpen
 * ouvrent ou ferment, chacun de son côté, les demandes d'inscription publique des élèves et des professeurs. SIGNUP_OPEN
 * reste l'interrupteur général : fermé, aucune demande n'est reçue quel que soit ce réglage.
 */
record SignupSettings(boolean learnerOpen, boolean teacherOpen, UUID updatedBy, OffsetDateTime updatedAt) {
    /** Les deux rôles ouverts (ligne absente, avant la migration 20261221000200). */
    static final SignupSettings DEFAULT = new SignupSettings(true, true, null, null);

    /** Le rôle demandé reçoit-il de nouvelles demandes ? Un rôle inconnu n'est jamais ouvert. */
    boolean open(String role) {
        return switch (role == null ? "" : role) {
            case "learner" -> learnerOpen;
            case "teacher" -> teacherOpen;
            default -> false;
        };
    }

    /** Changement partiel déjà contrôlé : une valeur null garde l'état du rôle. */
    SignupSettings with(Boolean learner, Boolean teacher) {
        return new SignupSettings(learner == null ? learnerOpen : learner, teacher == null ? teacherOpen : teacher,
                updatedBy, updatedAt);
    }

    boolean sameAs(SignupSettings other) {
        return learnerOpen == other.learnerOpen && teacherOpen == other.teacherOpen;
    }

    /** Réponse 409 d'une demande d'un rôle fermé (les demandes déjà reçues ne changent pas). */
    static String closedMessage(String role) {
        return "teacher".equals(role)
                ? "Les inscriptions des professeurs sont fermées pour le moment."
                : "Les inscriptions des élèves sont fermées pour le moment.";
    }
}

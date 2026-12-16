package org.linguacap.identity;

import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * Réglages des inscriptions (identity.signup_settings, une seule ligne), tenus par l'administration.
 * <ul>
 * <li>Ouverture par rôle (EVO-092), droit « signups.open » : learnerOpen et teacherOpen ouvrent ou ferment, chacun de
 * son côté, les demandes d'inscription publique des élèves et des professeurs. SIGNUP_OPEN reste l'interrupteur
 * général : fermé, aucune demande n'est reçue quel que soit ce réglage.</li>
 * <li>Accès immédiat (EVO-095), droit « signups.immediate » : vrai, une inscription dont l'adresse est vérifiée ouvre
 * aussitôt le compte (élève comme professeur) et la demande reste à examiner ; faux, le compte attend la validation
 * de l'administration. Le réglage ne change rien aux demandes déjà reçues.</li>
 * <li>Téléphone exigé (EVO-096), supra ou chef administrateur seulement : chaque compte vérifie son numéro avant
 * d'ouvrir son espace ; sans effet tant que le service de SMS n'est pas configuré.</li>
 * </ul>
 * Les droits sont au supra et au chef administrateur d'office, ou à l'administrateur qui les a reçus de l'un d'eux.
 */
record SignupSettings(boolean learnerOpen, boolean teacherOpen, boolean immediateAccess, boolean phoneRequired,
                      UUID updatedBy, OffsetDateTime updatedAt) {
    /**
     * Ligne absente (avant les migrations 20261221000200 et 20261222000200) : les deux rôles ouverts, accès immédiat,
     * téléphone non exigé.
     */
    static final SignupSettings DEFAULT = new SignupSettings(true, true, true, false, null, null);

    /** Changement partiel demandé : une valeur null garde le réglage en place. */
    record Change(Boolean learner, Boolean teacher, Boolean immediateAccess, Boolean phoneRequired) {
        boolean empty() {
            return learner == null && teacher == null && immediateAccess == null && phoneRequired == null;
        }
    }

    /** Le rôle demandé reçoit-il de nouvelles demandes ? Un rôle inconnu n'est jamais ouvert. */
    boolean open(String role) {
        return switch (role == null ? "" : role) {
            case "learner" -> learnerOpen;
            case "teacher" -> teacherOpen;
            default -> false;
        };
    }

    /** Changement partiel déjà contrôlé : une valeur null garde le réglage en place. */
    SignupSettings with(Change change) {
        return new SignupSettings(change.learner() == null ? learnerOpen : change.learner(),
                change.teacher() == null ? teacherOpen : change.teacher(),
                change.immediateAccess() == null ? immediateAccess : change.immediateAccess(),
                change.phoneRequired() == null ? phoneRequired : change.phoneRequired(), updatedBy, updatedAt);
    }

    boolean sameAs(SignupSettings other) {
        return learnerOpen == other.learnerOpen && teacherOpen == other.teacherOpen
                && immediateAccess == other.immediateAccess && phoneRequired == other.phoneRequired;
    }

    /** Réponse 409 d'une demande d'un rôle fermé (les demandes déjà reçues ne changent pas). */
    static String closedMessage(String role) {
        return "teacher".equals(role)
                ? "Les inscriptions des professeurs sont fermées pour le moment."
                : "Les inscriptions des élèves sont fermées pour le moment.";
    }
}

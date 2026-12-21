package org.linguacap.learning;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.util.UUID;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;

/**
 * Droits sur un élève, décidés par Identités : l'élève lui-même, son professeur référent, un professeur de son école
 * (EVO-098 : membres actifs de la même école active) ou l'administration. Identités accorde l'accès ; Apprentissage
 * distingue ensuite le référent (teacherId = appelant), seul à décider du plan de l'élève avec l'administration, d'un
 * « professeur de l'école », qui lit tout, conseille et recommande (plan écoles, §2).
 */
@ApplicationScoped
class LearnerAccess {
    @Inject IdentityClient identities;

    String role(UUID callerId) {
        return identities.current(callerId).path("role").asText();
    }

    /** Résout l'élève consulté : l'appelant s'il est élève, sinon l'élève demandé auquel il a accès. */
    UUID resolve(UUID callerId, String requestedLearnerId) {
        if (requestedLearnerId != null) {
            UUID id = parse(requestedLearnerId);
            if (!callerId.equals(id)) {
                identities.learner(callerId, id);
                return id;
            }
        }
        if (!"learner".equals(role(callerId))) {
            throw HttpError.forbidden("Sélectionne un élève auquel ton compte a accès.");
        }
        return callerId;
    }

    /**
     * Vérifie que le professeur référent de l'élève ou un administrateur décide pour cet élève (attribution d'un
     * parcours) : un professeur de son école qui n'est pas son référent reçoit 403 (EVO-098). Renvoie le rôle de
     * l'appelant (teacher ou admin), déjà lu chez Identités.
     */
    String requireEducatorOf(UUID callerId, UUID learnerId) {
        String role = role(callerId);
        if (!"teacher".equals(role) && !"admin".equals(role)) {
            throw HttpError.forbidden("Seuls le professeur référent et l’administration attribuent un parcours.");
        }
        JsonNode learner = identities.learner(callerId, learnerId);
        viewerOf(callerId, learnerId, role, learner).require(Decision.ASSIGNMENT);
        return role;
    }

    /**
     * Décisions sur le plan d'un élève réservées à son professeur référent et à l'administration (plan écoles, §2) :
     * un professeur de l'école de l'élève qui n'est pas son référent reçoit 403 avec ce message. L'élève garde ses
     * propres règles (brouillon, élève autonome ou accompagné), inchangées.
     */
    enum Decision {
        ASSIGNMENT("Seul le professeur référent de l’élève lui attribue un parcours."),
        PATH_VALIDATION("Seul le professeur référent de l’élève valide son parcours."),
        AVAILABILITY("Seul le professeur référent de l’élève modifie ses jours de travail."),
        PAUSE("Seul le professeur référent de l’élève met son parcours en pause."),
        RESUME("Seul le professeur référent de l’élève organise la reprise de son parcours."),
        ADVANCE("Seul le professeur référent de l’élève ouvre son niveau suivant."),
        ADDITION("Seul le professeur référent de l’élève ajoute des cours à son parcours."),
        ADDITION_REMOVAL("Seul le professeur référent de l’élève retire un ajout de son parcours."),
        ADJUSTMENT("Seul le professeur référent de l’élève modifie son planning."),
        ADJUSTMENT_CANCEL("Seul le professeur référent de l’élève annule une modification de son planning."),
        STARTING_POINT("Seul le professeur référent de l’élève confirme son point de départ."),
        CONTRACT_PROPOSAL("Seul le professeur référent de l’élève lui propose un contrat ou un avenant."),
        CONTRACT_DECISION("Seul le professeur référent de l’élève valide ou refuse son contrat.");

        final String refusal;

        Decision(String refusal) {
            this.refusal = refusal;
        }
    }

    /**
     * Appelant d'une action sur le parcours d'un élève : l'élève lui-même, son professeur référent, un professeur de
     * son école ou l'administration. accompanied : l'élève a un professeur référent ; teacherId : ce référent ;
     * languageId : langue de l'élève si Identités la connaît.
     */
    record Viewer(UUID callerId, UUID learnerId, String role, boolean accompanied, UUID teacherId, String languageId) {
        boolean learner() {
            return callerId.equals(learnerId);
        }

        /** Tout professeur qui a accès à l'élève : son référent ou un professeur de son école. */
        boolean teacher() {
            return !learner() && "teacher".equals(role);
        }

        /** Professeur référent de l'élève (teacherId = appelant). */
        boolean referent() {
            return teacher() && callerId.equals(teacherId);
        }

        /** Professeur de l'école de l'élève qui n'est pas son référent : lecture, conseils, recommandations. */
        boolean schoolTeacher() {
            return teacher() && !referent();
        }

        boolean admin() {
            return !learner() && "admin".equals(role);
        }

        /** Décide du plan de l'élève : son professeur référent ou l'administration. */
        boolean educator() {
            return referent() || admin();
        }

        /** Équipe qui lit, conseille et recommande : tout professeur de l'élève (référent ou école) et l'administration. */
        boolean staff() {
            return teacher() || admin();
        }

        /** Droits sur le parcours : un professeur de l'école n'y est ni l'élève, ni le référent, ni l'administration. */
        PathRules.Caller caller() {
            return new PathRules.Caller(learner(), referent(), admin(), accompanied);
        }

        /** Partie au contrat : l'élève, ou l'équipe qui décide (référent, administration) ; null pour les autres. */
        ContractRules.Party party() {
            return learner() ? ContractRules.Party.LEARNER : educator() ? ContractRules.Party.EDUCATOR : null;
        }

        /** Refuse (403) une décision sur le plan de l'élève à un professeur de son école qui n'est pas son référent. */
        void require(Decision decision) {
            if (schoolTeacher()) throw HttpError.forbidden(decision.refusal);
        }
    }

    /** Vérifie l'accès (Identités répond 403 ou 404 sinon) et décrit l'appelant vis-à-vis de cet élève. */
    Viewer viewer(UUID callerId, UUID learnerId) {
        var learner = identities.learner(callerId, learnerId);
        boolean self = callerId.equals(learnerId);
        String role = self ? "learner" : role(callerId);
        if (!self && !"teacher".equals(role) && !"admin".equals(role)) {
            throw HttpError.forbidden("Seuls l’élève, ses professeurs et l’administration ont accès à ce parcours.");
        }
        return viewerOf(callerId, learnerId, role, learner);
    }

    /** Appelant décrit d'après la fiche de l'élève servie par Identités (GET /v1/learners/{id}). */
    static Viewer viewerOf(UUID callerId, UUID learnerId, String role, JsonNode learner) {
        UUID teacherId = learner.hasNonNull("teacherId") ? UUID.fromString(learner.path("teacherId").asText()) : null;
        String languageId = learner.hasNonNull("languageId") ? learner.path("languageId").asText() : null;
        return new Viewer(callerId, learnerId, role, teacherId != null, teacherId, languageId);
    }

    /**
     * Place de l'appelant dans l'équipe d'un élève, d'après la réponse d'Identités POST /v1/internal/identity/graders
     * ({@code canGrade}, {@code teacherId}, {@code reviewerId}) : l'administration, le référent, le correcteur désigné
     * (permission Correction), ou un professeur de l'école de l'élève (accès accordé par Identités sans être ni l'un ni
     * l'autre, EVO-098). null : aucun droit (canGrade faux ou élève absent).
     */
    enum Staff {
        ADMIN("admin"), REFERENT("teacher"), SCHOOL_TEACHER("teacher"), REVIEWER("reviewer");

        /** Rôle inscrit sur une proposition (recommended_by_role) : teacher, reviewer ou admin. */
        final String role;

        Staff(String role) {
            this.role = role;
        }

        /** Lit la fiche de l'élève chez Identités (sa langue) : tous sauf le correcteur désigné, qui n'y a pas accès. */
        boolean readsLearnerProfile() {
            return this != REVIEWER;
        }
    }

    static Staff staff(UUID callerId, boolean admin, JsonNode right) {
        if (right == null || !right.path("canGrade").asBoolean()) return null;
        if (admin) return Staff.ADMIN;
        if (callerId.toString().equals(right.path("teacherId").asText())) return Staff.REFERENT;
        if (callerId.toString().equals(right.path("reviewerId").asText())) return Staff.REVIEWER;
        return Staff.SCHOOL_TEACHER;
    }

    static UUID parse(String value) {
        if (value != null) {
            try {
                UUID id = UUID.fromString(value);
                if (id.toString().equalsIgnoreCase(value)) return id;
            } catch (IllegalArgumentException ignored) {
                // Même réponse pour toutes les formes invalides.
            }
        }
        throw HttpError.badRequest("Identifiant élève invalide.");
    }
}

package org.linguacap.identity;

import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.linguacap.common.HttpError;

/**
 * Droits de correction (DEV-065, DEV-068), en route interne pour Évaluations : l'administration, le professeur
 * référent de l'élève, tout professeur de l'école active de l'élève (EVO-098) et le correcteur désigné disposant de la
 * permission Correction peuvent corriger ses productions et les écouter (un professeur certifié, dans ses niveaux
 * enseignables seulement : gradableLevels) ; l'examen de passage, lui, n'est corrigé que par un correcteur indépendant
 * (canGradeCertification, EVO-108). Les autres comptes reçoivent canGrade à false. Une inscription en attente et un compte
 * supprimé (pierre tombale) sont absents de la réponse, comme un élève inconnu (EVO-016, EVO-049).
 */
@Path("/v1/internal/identity/graders")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
public class GraderResource {
    @Inject Accounts accounts;
    @Inject Database db;

    @POST
    public List<GraderRight> graders(LearnerIds request) {
        Account caller = accounts.current();
        if (request == null || request.learnerIds() == null || request.learnerIds().size() > 200) {
            throw HttpError.badRequest("Liste d’élèves invalide.");
        }
        if (request.learnerIds().isEmpty()) return List.of();
        return db.read("read graders", connection -> {
            List<GraderRight> rights = new ArrayList<>();
            // EVO-109 : niveaux qu'un professeur certifié peut corriger (null : aucune limite).
            CertificateRules.Qualification qualification = caller.is("teacher")
                    ? CertificateStore.qualification(connection, caller.id()) : null;
            List<String> gradableLevels = qualification != null && qualification.restricted()
                    ? qualification.teachableLevels() : null;
            String levelMessage = qualification == null ? null : qualification.levelMessage();
            boolean certificationAdmin = caller.active() && caller.is("admin")
                    && AdminRights.can(caller, AdminRights.CERTIFICATES_GRADE);
            try (var query = connection.prepareStatement("""
                    select p.id, p.display_name, p.teacher_id, r.reviewer_id, p.photo_url, %s as school_teacher,
                           %s as reviewer_school_teacher
                    from identity.profiles p
                    left join identity.reviewer_assignments r on r.learner_id = p.id and r.ended_at is null
                    where p.id = any(?) and p.role = 'learner' and p.status in ('active', 'disabled')
                    """.formatted(SchoolStore.sameSchool("?", "p.id"), SchoolStore.sameSchool("r.reviewer_id", "p.id")))) {
                query.setObject(1, caller.id());
                query.setArray(2, connection.createArrayOf("uuid", request.learnerIds().toArray()));
                try (var rows = query.executeQuery()) {
                    while (rows.next()) {
                        UUID teacherId = rows.getObject("teacher_id", UUID.class);
                        UUID reviewerId = rows.getObject("reviewer_id", UUID.class);
                        boolean canGrade = caller.active() && (caller.is("admin")
                                || caller.is("teacher") && (caller.id().equals(teacherId) || rows.getBoolean("school_teacher"))
                                || caller.id().equals(reviewerId) && caller.has("correction"));
                        UUID learnerId = rows.getObject("id", UUID.class);
                        // La photo n'est donnée qu'à ceux qui voient déjà le profil de l'élève (EVO-015).
                        String photoUrl = canGrade || caller.id().equals(learnerId) ? rows.getString("photo_url") : null;
                        // EVO-108 : correcteur désigné indépendant (ni le référent, ni un professeur de l'école).
                        boolean independentReviewer = reviewerId != null && !reviewerId.equals(teacherId)
                                && !rows.getBoolean("reviewer_school_teacher");
                        boolean canGradeCertification = certificationAdmin || caller.active()
                                && independentReviewer && caller.id().equals(reviewerId) && caller.has("correction");
                        rights.add(new GraderRight(learnerId, rows.getString("display_name"),
                                teacherId, reviewerId, canGrade, photoUrl, canGradeCertification,
                                independentReviewer ? reviewerId : null, gradableLevels, levelMessage));
                    }
                }
            }
            return rights;
        });
    }

    public record LearnerIds(List<UUID> learnerIds) {}

    /**
     * photoUrl : photo de l'élève, seulement pour qui peut le corriger (ou lui-même), sinon null. EVO-108 à EVO-110 :
     * canGradeCertification : l'appelant corrige l'écrit et l'oral de l'examen de passage de l'élève comme correcteur
     * indépendant (administrateur qui a le droit certificates.grade, ou correcteur désigné de l'élève, avec la permission
     * Correction, qui n'est ni son référent ni un professeur de son école) ; certificationReviewerId : correcteur désigné
     * de l'élève quand il est indépendant, sinon null ; gradableLevels : niveaux que l'appelant, professeur certifié,
     * peut corriger (null : aucune limite) ; levelMessage : refus à afficher au-delà (« Votre certificat B1 vous permet
     * d’enseigner jusqu’au niveau A2. »), ou null.
     */
    public record GraderRight(UUID learnerId, String displayName, UUID teacherId, UUID reviewerId, boolean canGrade,
                              String photoUrl, boolean canGradeCertification, UUID certificationReviewerId,
                              List<String> gradableLevels, String levelMessage) {}
}

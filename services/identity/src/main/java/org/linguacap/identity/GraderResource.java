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
 * permission Correction peuvent corriger ses productions et les écouter. Les autres comptes reçoivent canGrade à false. Une inscription en attente et un compte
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
            try (var query = connection.prepareStatement("""
                    select p.id, p.display_name, p.teacher_id, r.reviewer_id, p.photo_url, %s as school_teacher
                    from identity.profiles p
                    left join identity.reviewer_assignments r on r.learner_id = p.id and r.ended_at is null
                    where p.id = any(?) and p.role = 'learner' and p.status in ('active', 'disabled')
                    """.formatted(SchoolStore.sameSchool("?", "p.id")))) {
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
                        rights.add(new GraderRight(learnerId, rows.getString("display_name"),
                                teacherId, reviewerId, canGrade, photoUrl));
                    }
                }
            }
            return rights;
        });
    }

    public record LearnerIds(List<UUID> learnerIds) {}

    /** photoUrl : photo de l'élève, seulement pour qui peut le corriger (ou lui-même), sinon null. */
    public record GraderRight(UUID learnerId, String displayName, UUID teacherId, UUID reviewerId, boolean canGrade,
                              String photoUrl) {}
}

package org.linguacap.identity;

import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;

/**
 * Routes internes des certificats (EVO-108 à EVO-110) : délivrance par Évaluations ({@code POST
 * /v1/internal/identity/certificates}) et qualification d'un professeur pour Apprentissage et Évaluations ({@code GET
 * /v1/internal/identity/teachers/{id}/teaching}). Sous le préfixe {@code /v1/internal/identity} des autres routes
 * internes d'Identités : une classe au préfixe plus long l'emporte au routage, une méthode {@code /internal/identity/…}
 * d'une classe {@code /v1} ne serait jamais atteinte (404 sans corps JSON).
 */
@Path("/v1/internal/identity")
@Produces(MediaType.APPLICATION_JSON)
public class CertificateInternalResource {
    @Inject Actor actor;
    @Inject CertificateStore certificates;
    @Inject Mailer mailer;

    /**
     * Délivrance par Évaluations (examen de passage réussi) : { learnerId, levelCode (A1 à B2), examAttemptId,
     * examTitle, skills [{ skill, score }] } → PublicCertificate. Rejouable : la même tentative renvoie le même
     * certificat. Courriel « certificat délivré » à la première délivrance.
     */
    @POST
    @Path("/certificates")
    @Consumes(MediaType.APPLICATION_JSON)
    public CertificateResource.PublicCertificate issue(CertificateResource.IssueRequest request) {
        actor.id();
        if (request == null || request.learnerId() == null || request.examAttemptId() == null) {
            throw HttpError.badRequest("Indiquez l’élève, le niveau et la tentative du certificat.");
        }
        String level = CertificateRules.issuedLevel(request.levelCode());
        List<CertificateRules.Skill> skills = CertificateRules.skills(request.skills() == null ? null
                : request.skills().stream().map(item -> item == null ? null
                        : new CertificateRules.SkillInput(item.skill(), item.score())).toList());
        CertificateStore.Issued issued = certificates.issue(request.learnerId(), level, request.examAttemptId(),
                CertificateRules.examTitle(request.examTitle(), level), skills, actor.requestId());
        if (issued.issued() && issued.email() != null) {
            mailer.send(Mailer.Kind.CERTIFICATE_ISSUED, request.learnerId(), issued.email(),
                    Map.of("level", level, "code", issued.certificate().code()), true);
        }
        return issued.certificate().publicView();
    }

    /**
     * Qualification d'un compte pour Apprentissage et Évaluations : { teacherId, role, level, source, teachableLevels,
     * status, deadline, restricted, acceptsNewLearners, levelMessage, newLearnerMessage } ; un compte qui n'est pas
     * professeur n'est jamais limité (restricted faux, status null). 404 pour un compte inconnu ou effacé.
     */
    @GET
    @Path("/teachers/{teacherId}/teaching")
    public CertificateResource.InternalTeaching teaching(@PathParam("teacherId") UUID teacherId) {
        actor.id();
        CertificateRules.Qualification qualification = certificates.qualification(teacherId);
        if (qualification == null) throw HttpError.notFound("Compte introuvable.");
        return new CertificateResource.InternalTeaching(teacherId, qualification.role(), qualification.level(),
                qualification.source(), qualification.teachableLevels(), qualification.status(), IdentityStore.text(qualification.deadline()),
                qualification.restricted(), qualification.acceptsNewLearners(), qualification.levelMessage(),
                qualification.newLearnerMessage(), qualification.exemptUpTo());
    }
}

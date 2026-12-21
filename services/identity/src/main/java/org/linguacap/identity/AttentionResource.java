package org.linguacap.identity;

import com.fasterxml.jackson.annotation.JsonInclude;
import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import org.linguacap.common.Actor;

/**
 * « À traiter » d'Identités pour la cloche (EVO-011), route interne appelée par Suivi pour le compte de l'appelant
 * (non exposée par la passerelle). Administration active : demandes d'inscription vérifiées à examiner (signups),
 * dont celles qui attendent depuis plus de 14 jours, et suppressions en attente d'une réaffectation des élèves ou en
 * échec (deletions). Professeur actif : demandes de suivi en attente (teacherRequests, EVO-023), dont celles qui
 * attendent depuis 5 jours (teacherRequestsOverdue), et invitations d'école en attente (schoolInvitations, EVO-106).
 * Autres comptes, suiveur compris : 0. EVO-102 : pour l'administration, élèves de moins de 15 ans à moins de 7 jours
 * de l'échéance sans suiveur accepté (minorsDue) et, pour l'administrateur qui a le droit « identities.verify »,
 * pièces d'identité des suiveurs à vérifier (identityChecks, absent sans le droit).
 */
@Path("/v1/internal/identity/attention")
@Produces(MediaType.APPLICATION_JSON)
public class AttentionResource {
    @Inject Actor actor;
    @Inject IdentityStore identities;
    @Inject SignupStore signups;
    @Inject DeletionStore deletions;
    @Inject TeacherRequestStore requests;
    @Inject MinorStore minors;
    @Inject IdentityCheckStore checks;
    @Inject SchoolInvitationStore schoolInvitations;
    @Inject CertificateStore certificates;
    @Inject TeacherApplicationStore teacherApplications;

    @GET
    public Attention attention() {
        Account caller = identities.findAccount(actor.id());
        if (caller != null && caller.is("teacher") && caller.active()) {
            TeacherRequestStore.Counts pending = requests.counts(caller.id());
            return new Attention(0, 0, 0, 0, pending.pending(), pending.overdue(), null, null,
                    schoolInvitations.pendingCount(caller.id()), null, null);
        }
        if (caller == null || !caller.is("admin") || !caller.active()) {
            return new Attention(0, 0, 0, 0, 0, 0, null, null, null, null, null);
        }
        SignupStore.Counts signup = signups.counts();
        DeletionStore.Counts deletion = deletions.counts();
        Integer identityChecks = AdminRights.can(caller, AdminRights.IDENTITIES_VERIFY) ? checks.pendingCount() : null;
        // EVO-110 et EVO-111 : certificats externes à vérifier, demandes « Devenir professeur » à décider.
        Integer languageCertificates = AdminRights.can(caller, AdminRights.CERTIFICATES_VERIFY)
                ? certificates.pendingCount() : null;
        Integer applications = AdminRights.can(caller, AdminRights.SIGNUPS_DECIDE) ? teacherApplications.pendingCount()
                : null;
        return new Attention(signup.toReview(), signup.overdue(), deletion.deletionsWaiting(), deletion.deletionsFailed(),
                0, 0, minors.urgentCount(), identityChecks, null, languageCertificates, applications);
    }

    /**
     * signupsToReview : demandes vérifiées en attente de décision ; signupsOverdue : parmi elles, en attente depuis
     * plus de 14 jours ; deletionsWaiting : suppressions bloquées (élèves à confier) ; deletionsFailed : en échec,
     * reprises automatiquement ; teacherRequests : demandes de suivi en attente du professeur ; teacherRequestsOverdue :
     * parmi elles, en attente depuis 5 jours ; minorsDue (EVO-102, administration) : élèves de moins de 15 ans sans
     * suiveur accepté à moins de 7 jours de l'échéance ; identityChecks (administration avec « identities.verify ») :
     * pièces d'identité à vérifier ; schoolInvitations (EVO-106, professeur) : invitations d'école reçues en attente ;
     * languageCertificates (EVO-110, administration avec « certificates.verify ») : certificats de langue externes à
     * vérifier ; teacherApplications (EVO-111, administration avec « signups.decide ») : demandes « Devenir professeur ».
     */
    public record Attention(int signupsToReview, int signupsOverdue, int deletionsWaiting, int deletionsFailed,
                            int teacherRequests, int teacherRequestsOverdue,
                            @JsonInclude(JsonInclude.Include.NON_NULL) Integer minorsDue,
                            @JsonInclude(JsonInclude.Include.NON_NULL) Integer identityChecks,
                            @JsonInclude(JsonInclude.Include.NON_NULL) Integer schoolInvitations,
                            @JsonInclude(JsonInclude.Include.NON_NULL) Integer languageCertificates,
                            @JsonInclude(JsonInclude.Include.NON_NULL) Integer teacherApplications) {}
}

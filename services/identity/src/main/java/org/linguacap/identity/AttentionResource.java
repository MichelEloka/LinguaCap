package org.linguacap.identity;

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
 * échec (deletions). Autres comptes : 0.
 */
@Path("/v1/internal/identity/attention")
@Produces(MediaType.APPLICATION_JSON)
public class AttentionResource {
    @Inject Actor actor;
    @Inject IdentityStore identities;
    @Inject SignupStore signups;
    @Inject DeletionStore deletions;

    @GET
    public Attention attention() {
        Account caller = identities.findAccount(actor.id());
        if (caller == null || !caller.is("admin") || !caller.active()) return new Attention(0, 0, 0, 0);
        SignupStore.Counts signup = signups.counts();
        DeletionStore.Counts deletion = deletions.counts();
        return new Attention(signup.toReview(), signup.overdue(), deletion.deletionsWaiting(), deletion.deletionsFailed());
    }

    /**
     * signupsToReview : demandes vérifiées en attente de décision ; signupsOverdue : parmi elles, en attente depuis
     * plus de 14 jours ; deletionsWaiting : suppressions bloquées (élèves à confier) ; deletionsFailed : en échec,
     * reprises automatiquement.
     */
    public record Attention(int signupsToReview, int signupsOverdue, int deletionsWaiting, int deletionsFailed) {}
}

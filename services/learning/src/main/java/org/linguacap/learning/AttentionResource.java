package org.linguacap.learning;

import io.agroal.api.AgroalDataSource;
import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;

/**
 * « À traiter » d'Apprentissage pour la cloche (EVO-011), route interne appelée par Suivi pour le compte de l'appelant
 * (non exposée par la passerelle) : contrats qui attendent sa décision, comptés en direct à chaque lecture.
 * Élève : propositions de son professeur à accepter (pending_learner) sur son parcours en cours ; professeur référent :
 * propositions de ses élèves (pending_teacher) ; administration : celles des élèves sans professeur référent (Q3 : pas
 * les contrats des professeurs) ; autres comptes : 0. Même règle que GET /learning/contracts/pending, sans les détails.
 * EVO-160 : administrateur qui a le droit « Quiz LinguaKlar » : mots signalés « ce mot existe » à relire.
 */
@Path("/v1/internal/learning/attention")
@Produces(MediaType.APPLICATION_JSON)
public class AttentionResource {
    private static final Logger LOG = Logger.getLogger(AttentionResource.class);

    @Inject Actor actor;
    @Inject LearnerAccess access;
    @Inject ContractResource contracts;
    @Inject ContractStore store;
    @Inject AgroalDataSource dataSource;

    @Inject LexiconService lexicon;

    @GET
    public Attention attention() {
        UUID callerId = actor.id();
        String role = access.role(callerId);
        return switch (role) {
            case "learner" -> new Attention(awaitingLearner(callerId), null);
            case "teacher" -> new Attention(store.pendingForTeacher(
                    contracts.educatorScope(callerId, role, true).learnerIds()).size(), null);
            // EVO-160 : mots signalés « ce mot existe » à relire, pour qui a le droit « Quiz LinguaKlar ».
            case "admin" -> new Attention(store.pendingForTeacher(
                    contracts.educatorScope(callerId, role, true).learnerIds()).size(),
                    lexicon.reviews(callerId) ? lexicon.pendingWords() : null);
            default -> new Attention(0, null);
        };
    }

    /** Propositions de l'équipe qui attendent la réponse de l'élève, sur un parcours en cours. */
    private int awaitingLearner(UUID learnerId) {
        try (Connection connection = dataSource.getConnection();
             var query = connection.prepareStatement("""
                     select count(*) from learning.contracts c join learning.paths p on p.id = c.path_id
                     where p.learner_id = ? and p.status = 'active' and c.status = 'pending_learner'
                     """)) {
            query.setObject(1, learnerId);
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        } catch (SQLException error) {
            LOG.errorf("Learner attention count failed (SQLSTATE %s)", error.getSQLState());
            throw HttpError.unavailable("Les contrats sont temporairement indisponibles.");
        }
    }

    /**
     * contractsToDecide : contrats qui attendent la décision de l'appelant ; wordReports (EVO-160) : mots signalés « ce
     * mot existe » en attente (mots différents), écrit seulement pour un administrateur qui a le droit « Quiz LinguaKlar ».
     */
    public record Attention(int contractsToDecide,
                            @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
                            Integer wordReports) {}
}

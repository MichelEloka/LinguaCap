package org.linguacap.learning;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.util.Collection;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;
import org.linguacap.common.RequestLog;
import org.linguacap.common.ServiceClient;

/**
 * Niveaux enseignables du professeur appelant (EVO-109), lus chez Identités au moment de l'action : un seul appel par
 * requête, et seulement pour un professeur (l'administration et l'élève ne sont jamais limités). Identités
 * injoignable ou en erreur : 503, l'action n'est jamais laissée passer sans la règle. Route absente (404 : Identités
 * antérieur aux certificats, pendant le déploiement) : aucune limite, comme avant.
 */
@ApplicationScoped
class TeachingLevels {
    private static final Logger LOG = Logger.getLogger(TeachingLevels.class);
    static final String UNAVAILABLE = "Les certificats des professeurs sont temporairement indisponibles : réessayez dans "
            + "un instant.";

    @Inject ServiceClient services;

    @ConfigProperty(name = "lingua.services.identity")
    String identityUrl;

    /**
     * Refuse (409, message d'Identités) l'action d'un professeur certifié sur un niveau qu'il ne peut pas enseigner.
     * {@code role} : rôle de l'appelant déjà lu par la ressource ; tout autre rôle que teacher passe sans appel.
     */
    void require(UUID callerId, String role, Collection<String> levels) {
        if (!"teacher".equals(role) || levels == null || levels.isEmpty()) return;
        TeachingRules.check(teaching(callerId), levels);
    }

    /** Qualification du professeur chez Identités (GET /v1/internal/identity/teachers/{id}/teaching). */
    TeachingRules.Teaching teaching(UUID teacherId) {
        ServiceClient.Result result = services.exchange(identityUrl, "/v1/internal/identity/teachers/" + teacherId
                + "/teaching", "GET", teacherId, null, "", "", false, RequestLog.active());
        if (result.status() == 404) return TeachingRules.Teaching.NONE;
        if (result.status() != 200 || result.body() == null || !result.body().isObject()) {
            LOG.warnf("Identity teaching qualification returned HTTP %d", result.status());
            throw HttpError.unavailable(UNAVAILABLE);
        }
        return TeachingRules.parse(result.body());
    }
}

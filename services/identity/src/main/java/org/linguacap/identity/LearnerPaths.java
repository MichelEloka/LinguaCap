package org.linguacap.identity;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.Cefr;
import org.linguacap.common.HttpError;
import org.linguacap.common.ServiceClient;

/**
 * Parcours d'un élève chez Apprentissage (EVO-109 à EVO-111), par ses routes internes : niveaux du parcours ouvert
 * (comparés aux niveaux qu'un professeur certifié peut enseigner) et clôture des parcours d'un élève devenu professeur.
 */
@ApplicationScoped
class LearnerPaths {
    private static final Logger LOG = Logger.getLogger(LearnerPaths.class);
    static final String UNAVAILABLE = "Le parcours de l’élève est momentanément illisible : réessayez dans un instant.";

    @Inject ServiceClient services;
    @ConfigProperty(name = "lingua.services.learning") String learning;

    /** Niveau en cours et niveau visé du parcours ouvert (null sans parcours ouvert). */
    record Levels(String currentLevel, String targetLevel) {}

    /** Niveaux du parcours ouvert de l'élève ; 503 si Apprentissage ne répond pas. */
    Levels levels(UUID actorId, UUID learnerId, String requestId) {
        ServiceClient.Result result = services.exchange(learning, "/v1/internal/learning/learners/" + learnerId
                + "/levels", "GET", actorId, null, "", "", false, requestId);
        if (result.status() != 200 || result.body() == null || !result.body().isObject()) {
            LOG.warnf("Learning learner levels returned HTTP %d", result.status());
            throw HttpError.unavailable(UNAVAILABLE);
        }
        JsonNode body = result.body();
        return new Levels(level(body.path("currentLevel")), level(body.path("targetLevel")));
    }

    /**
     * Niveaux en cours et visés des élèves qui ont un parcours en cours (EVO-120 : propositions des classes et niveau
     * qui suit la majorité), par la route interne POST /v1/internal/learning/progress, par lots de 500 ; un élève sans
     * parcours en cours est absent. null si Apprentissage ne répond pas (les classes gardent leur niveau).
     */
    Map<UUID, Levels> progress(UUID actorId, java.util.Collection<UUID> learnerIds, String requestId) {
        List<UUID> ids = List.copyOf(new java.util.LinkedHashSet<>(learnerIds));
        Map<UUID, Levels> found = new java.util.HashMap<>();
        for (int from = 0; from < ids.size(); from += 500) {
            List<String> batch = ids.subList(from, Math.min(ids.size(), from + 500)).stream().map(UUID::toString).toList();
            ServiceClient.Result result;
            try {
                result = services.exchange(learning, "/v1/internal/learning/progress", "POST", actorId,
                        Map.of("learnerIds", batch), "", "", false, requestId);
            } catch (RuntimeException error) {
                LOG.warnf("Learning progress unavailable (%s)", error.getClass().getSimpleName());
                return null;
            }
            JsonNode body = result.body();
            JsonNode items = body == null ? null : body.isArray() ? body : body.path("items");
            if (result.status() != 200 || items == null || !items.isArray()) {
                LOG.warnf("Learning progress returned HTTP %d", result.status());
                return null;
            }
            for (JsonNode item : items) {
                try {
                    found.put(UUID.fromString(item.path("learnerId").asText()),
                            new Levels(level(item.path("currentLevel")), level(item.path("targetLevel"))));
                } catch (IllegalArgumentException ignored) {
                    // Entrée illisible : ignorée.
                }
            }
        }
        return found;
    }

    /** Clôt les parcours ouverts d'un élève devenu professeur ; faux si Apprentissage ne répond pas (rejoué ensuite). */
    boolean close(UUID actorId, UUID learnerId, String requestId) {
        try {
            ServiceClient.Result result = services.exchange(learning, "/v1/internal/learning/learners/" + learnerId
                    + "/close", "POST", actorId, Map.of("reason", CertificateRules.BECAME_TEACHER), "", "", false,
                    requestId);
            if (result.status() == 200) return true;
            LOG.warnf("Learning learner close returned HTTP %d", result.status());
        } catch (RuntimeException error) {
            LOG.warnf("Learning learner close failed (%s)", error.getClass().getSimpleName());
        }
        return false;
    }

    private static String level(JsonNode node) {
        String value = node == null || !node.isTextual() ? null : node.asText();
        return Cefr.isLevel(value) ? value : null;
    }
}

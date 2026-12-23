package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;
import org.linguacap.common.ServiceClient;

/**
 * Jeux d'Apprentissage lus par Suivi (EVO-121, lot B), avec l'acteur technique de Suivi : records d'un lot d'élèves
 * ({@code POST /v1/internal/learning/game-bests}, 500 au plus par appel) pour les classements, et clôture des défis
 * échus ({@code POST /v1/internal/learning/challenges/close-due}) et défi LinguaKlar du jour (EVO-161,
 * {@code POST /v1/internal/learning/daily-challenges/scheduled}) par le traitement de 15 minutes. Suivi décide qui voit
 * quoi ; Apprentissage ne sert que des chiffres.
 */
@ApplicationScoped
class LearningGames {
    private static final Logger LOG = Logger.getLogger(LearningGames.class);
    static final int BATCH = 500;

    /** Record d'un élève pour un jeu et une période. */
    record Best(UUID learnerId, int score, int durationMs, String achievedAt) {}

    /** Source des records (Apprentissage, ou un faux dans les essais). */
    @FunctionalInterface
    interface Source {
        Map<UUID, Best> bests(Collection<UUID> learnerIds, String game, String period);
    }

    @Inject ServiceClient services;

    @ConfigProperty(name = "lingua.services.learning") String learningUrl;

    Map<UUID, Best> bests(Collection<UUID> learnerIds, String game, String period) {
        List<UUID> ids = List.copyOf(new LinkedHashSet<>(learnerIds));
        Map<UUID, Best> found = new HashMap<>();
        for (int from = 0; from < ids.size(); from += BATCH) {
            List<UUID> batch = ids.subList(from, Math.min(ids.size(), from + BATCH));
            ServiceClient.Result result = services.exchange(learningUrl, "/v1/internal/learning/game-bests", "POST",
                    TrackingSync.SYSTEM, Map.of("learnerIds", batch, "game", game, "period", period), "", "", false, "");
            if (result.status() != 200 || result.body() == null) {
                LOG.warnf("Learning game bests unavailable (HTTP %d)", result.status());
                throw HttpError.unavailable("Les classements sont temporairement indisponibles.");
            }
            found.putAll(parse(result.body()));
        }
        return found;
    }

    /** Clôture des défis échus et rappels ; une indisponibilité est seulement notée (le passage suivant la refait). */
    void closeDue() {
        try {
            ServiceClient.Result result = services.exchange(learningUrl, "/v1/internal/learning/challenges/close-due", "POST",
                    TrackingSync.SYSTEM, Map.of(), "", "", false, "");
            if (result.status() != 200) LOG.warnf("Challenge closing unavailable (HTTP %d)", result.status());
        } catch (RuntimeException error) {
            LOG.warnf("Challenge closing failed: %s", error.getClass().getSimpleName());
        }
    }

    /**
     * Défi LinguaKlar du jour (EVO-161) : défis du jour créés, annonces et résultats dus ; une indisponibilité est
     * seulement notée (le passage suivant la refait, rien n'est créé ni annoncé deux fois).
     */
    void daily() {
        try {
            ServiceClient.Result result = services.exchange(learningUrl, "/v1/internal/learning/daily-challenges/scheduled",
                    "POST", TrackingSync.SYSTEM, Map.of(), "", "", false, "");
            if (result.status() != 200) LOG.warnf("Daily challenges unavailable (HTTP %d)", result.status());
        } catch (RuntimeException error) {
            LOG.warnf("Daily challenges failed: %s", error.getClass().getSimpleName());
        }
    }

    static Map<UUID, Best> parse(JsonNode body) {
        Map<UUID, Best> found = new HashMap<>();
        if (body == null || !body.isArray()) return found;
        for (JsonNode item : body) {
            UUID learner = ExchangeRules.uuidOrNull(item.path("learnerId").asText(null));
            if (learner == null || !item.path("score").isNumber()) continue;
            found.put(learner, new Best(learner, Math.max(0, item.path("score").asInt()),
                    Math.max(0, item.path("durationMs").asInt()), item.path("achievedAt").asText(null)));
        }
        return found;
    }
}

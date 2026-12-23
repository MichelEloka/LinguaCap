package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.ServiceClient;

/**
 * Chiffres d'un camarade lus dans Apprentissage pour son profil (EVO-151), avec l'acteur technique de Suivi :
 * {@code POST /v1/internal/learning/classmates/summary} { viewerId, learnerId }. Une indisponibilité rend null : le
 * profil reste servi sans série, records ni bilan des défis.
 */
@ApplicationScoped
class LearningClassmates {
    private static final Logger LOG = Logger.getLogger(LearningClassmates.class);

    /** Série de jours tenus : en cours et meilleure. */
    record Streak(int current, int best) {}

    /** Meilleur score de tous les temps à un jeu : le camarade (best), l'élève qui regarde (mine) ; null s'il n'a pas joué. */
    record GameBest(String game, Integer best, Integer mine) {}

    /** Défi en différé échangé entre les deux élèves, vu par celui qui regarde. */
    record Duel(UUID id, String game, String direction, String outcome, Integer myScore, Integer theirScore,
                Integer targetScore, String createdAt, String dueAt) {}

    record Challenges(int total, int won, int lost, int even, int played, int open, List<Duel> recent) {
        static final Challenges NONE = new Challenges(0, 0, 0, 0, 0, 0, List.of());
    }

    record Summary(Streak streak, List<GameBest> games, Challenges challenges) {}

    /** Source des chiffres (Apprentissage, ou un faux dans les essais). */
    @FunctionalInterface
    interface Source {
        Summary summary(UUID viewerId, UUID learnerId);
    }

    @Inject ServiceClient services;

    @ConfigProperty(name = "lingua.services.learning") String learningUrl;

    Summary summary(UUID viewerId, UUID learnerId) {
        ServiceClient.Result result;
        try {
            result = services.exchange(learningUrl, "/v1/internal/learning/classmates/summary", "POST", TrackingSync.SYSTEM,
                    Map.of("viewerId", viewerId.toString(), "learnerId", learnerId.toString()), "", "", false, "");
        } catch (jakarta.ws.rs.WebApplicationException error) {
            LOG.warn("Learning classmate summary unavailable: profile served without game figures");
            return null;
        }
        if (result.status() != 200 || result.body() == null) {
            LOG.warnf("Learning classmate summary unavailable (HTTP %d): profile served without game figures",
                    result.status());
            return null;
        }
        return parse(result.body());
    }

    /** Réponse d'Apprentissage ; champs illisibles ignorés (jamais d'erreur pour un chiffre manquant). */
    static Summary parse(JsonNode body) {
        if (body == null || !body.isObject()) return null;
        JsonNode streakNode = body.path("streak");
        Streak streak = streakNode.isObject()
                ? new Streak(Math.max(0, streakNode.path("current").asInt()), Math.max(0, streakNode.path("best").asInt()))
                : null;
        List<GameBest> games = new ArrayList<>();
        for (JsonNode game : body.path("games")) {
            String id = game.path("game").asText("");
            if (id.isBlank()) continue;
            games.add(new GameBest(id, number(game.path("best")), number(game.path("mine"))));
        }
        JsonNode node = body.path("challenges");
        Challenges challenges = Challenges.NONE;
        if (node.isObject()) {
            List<Duel> recent = new ArrayList<>();
            for (JsonNode duel : node.path("recent")) {
                UUID id = ExchangeRules.uuidOrNull(duel.path("id").asText(null));
                if (id == null) continue;
                recent.add(new Duel(id, duel.path("game").asText(""), duel.path("direction").asText(""),
                        duel.path("outcome").asText(""), number(duel.path("myScore")), number(duel.path("theirScore")),
                        number(duel.path("targetScore")), duel.path("createdAt").asText(null),
                        duel.path("dueAt").asText(null)));
            }
            challenges = new Challenges(node.path("total").asInt(), node.path("won").asInt(), node.path("lost").asInt(),
                    node.path("even").asInt(), node.path("played").asInt(), node.path("open").asInt(), recent);
        }
        return new Summary(streak, games, challenges);
    }

    private static Integer number(JsonNode node) {
        return node.isNumber() ? Integer.valueOf(Math.max(0, node.asInt())) : null;
    }
}

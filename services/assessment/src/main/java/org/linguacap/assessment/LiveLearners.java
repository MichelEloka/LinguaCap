package org.linguacap.assessment;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;
import org.linguacap.common.ServiceClient;

/**
 * Joueurs des quiz « LinguaKlar » et des parties rapides (EVO-140/141) : élève (rôle lu chez Identités), nom court
 * « Prénom I. » (même règle que le quiz en direct d'une classe, jamais plus), niveau en cours de son parcours ouvert lu
 * chez Apprentissage ({@code GET /v1/internal/learning/learners/{id}/levels}, gardé 60 secondes), et droit
 * « quizzes.linguaklar » de l'administration.
 */
@ApplicationScoped
class LiveLearners {
    static final String RIGHT = "quizzes.linguaklar";
    static final Duration LEVEL_CACHE = Duration.ofSeconds(60);
    static final List<String> LEVELS = List.of("A1", "A2", "B1", "B2", "C1", "C2");
    static final String LEARNERS_ONLY = "Les quiz LinguaKlar et les parties rapides sont réservés aux élèves.";
    static final String NO_LEVEL = "Commencez un parcours pour jouer avec les élèves de votre niveau.";

    @Inject IdentityClient identities;
    @Inject ServiceClient services;
    @ConfigProperty(name = "lingua.services.learning") String learningUrl;

    private record Cached(String level, long until) {}

    private final Map<UUID, Cached> levels = new ConcurrentHashMap<>();

    /** Élève qui joue : nom court et niveau en cours (null sans parcours ouvert). */
    record Learner(UUID id, String name, String level) {}

    /** Élève qui lit ou joue ; 403 pour un autre compte. */
    Learner learner(UUID id) {
        JsonNode me = identities.current(id);
        if (!"learner".equals(me.path("role").asText(""))) throw HttpError.forbidden(LEARNERS_ONLY);
        return new Learner(id, LiveRules.shortName(me.path("displayName").asText("")), level(id));
    }

    /** Élève avec un niveau en cours ; 409 sans parcours ouvert. */
    Learner placed(UUID id) {
        Learner learner = learner(id);
        if (learner.level() == null) throw HttpError.conflict(NO_LEVEL);
        return learner;
    }

    /** Niveau en cours (étape active, sinon niveau visé) du parcours ouvert de l'élève, ou null. */
    String level(UUID learnerId) {
        long now = System.nanoTime();
        Cached cached = levels.get(learnerId);
        if (cached != null && now - cached.until() < 0) return cached.level();
        JsonNode body = services.request(learningUrl, "/v1/internal/learning/learners/" + learnerId + "/levels", "GET",
                learnerId, null);
        String level = level(body);
        if (levels.size() > 20_000) levels.clear();
        levels.put(learnerId, new Cached(level, now + LEVEL_CACHE.toNanos()));
        return level;
    }

    /** Niveau tiré de la réponse d'Apprentissage : currentLevel, sinon targetLevel, s'il est connu. */
    static String level(JsonNode body) {
        if (body == null) return null;
        for (String field : List.of("currentLevel", "targetLevel")) {
            String value = body.path(field).asText("");
            if (LEVELS.contains(value)) return value;
        }
        return null;
    }

    /** Administration avec le droit de programmer les quiz LinguaKlar (délégable) ; 403 sinon. */
    UUID organizer(UUID id) {
        JsonNode me = identities.current(id);
        if (!organizer(me)) throw HttpError.forbidden("Programmer les quiz LinguaKlar demande le droit « Quiz LinguaKlar ».");
        return id;
    }

    /** Le compte a-t-il le droit « quizzes.linguaklar » ? (faux pour un compte inconnu d'Identités) */
    boolean isOrganizer(UUID id) {
        try {
            return organizer(identities.current(id));
        } catch (jakarta.ws.rs.WebApplicationException refused) {
            if (refused.getResponse().getStatus() >= 500) throw refused;
            return false;
        }
    }

    static boolean organizer(JsonNode me) {
        if (!"admin".equals(me.path("role").asText(""))) return false;
        for (JsonNode right : me.path("rights")) if (RIGHT.equals(right.asText())) return true;
        return false;
    }

    /** Identifiant du périmètre « niveau » d'un quiz LinguaKlar (le même pour tous les quiz de ce niveau). */
    static UUID levelScope(String levelCode) {
        return UUID.nameUUIDFromBytes(("linguaklar-level:" + levelCode).getBytes(java.nio.charset.StandardCharsets.UTF_8));
    }

    static final Set<String> LEVEL_SET = Set.copyOf(LEVELS);
}

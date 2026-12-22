package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.ServiceClient;

/**
 * Avancement des élèves lu chez Apprentissage pour les camarades et le classement (EVO-101, plan §5) : route interne
 * {@code POST /v1/internal/learning/progress} { learnerIds ≤ 500 } → [{ learnerId, targetLevel, startLevel, currentLevel,
 * sessionsDone, sessionsPlanned, progressPercent }] (parcours actif ; élève absent sinon ; currentLevel depuis EVO-120). Appelée par lots de 500 avec l'acteur
 * technique de Suivi. Une route absente (404, Apprentissage déployé après Suivi) ou une indisponibilité donnent un
 * avancement inconnu (élèves sans niveau visé ni progression), jamais une erreur de la page.
 */
@ApplicationScoped
class LearningProgress {
    private static final Logger LOG = Logger.getLogger(LearningProgress.class);
    static final int BATCH = 500;

    /**
     * Parcours actif d'un élève : niveaux de départ et visé, séances faites et prévues, part faite (0 à 100) ;
     * currentLevel : niveau en cours (EVO-120, null s'il manque, Apprentissage plus ancien compris).
     */
    record Progress(UUID learnerId, String targetLevel, String startLevel, int sessionsDone, int sessionsPlanned,
                    Integer progressPercent, String currentLevel) {
        Progress(UUID learnerId, String targetLevel, String startLevel, int sessionsDone, int sessionsPlanned,
                 Integer progressPercent) {
            this(learnerId, targetLevel, startLevel, sessionsDone, sessionsPlanned, progressPercent, null);
        }
    }

    /** Source de l'avancement (Apprentissage, ou un faux dans les essais). */
    @FunctionalInterface
    interface Source {
        Map<UUID, Progress> progress(Collection<UUID> learnerIds);
    }

    @Inject ServiceClient services;

    @ConfigProperty(name = "lingua.services.learning") String learningUrl;

    Map<UUID, Progress> progress(Collection<UUID> learnerIds) {
        List<UUID> ids = List.copyOf(new LinkedHashSet<>(learnerIds));
        Map<UUID, Progress> found = new HashMap<>();
        for (int from = 0; from < ids.size(); from += BATCH) {
            List<UUID> batch = ids.subList(from, Math.min(ids.size(), from + BATCH));
            ServiceClient.Result result;
            try {
                result = services.exchange(learningUrl, "/v1/internal/learning/progress", "POST", TrackingSync.SYSTEM,
                        Map.of("learnerIds", batch), "", "", false, "");
            } catch (jakarta.ws.rs.WebApplicationException error) {
                LOG.warn("Learning progress unavailable: classmates served without progress");
                return found;
            }
            if (result.status() != 200 || result.body() == null) {
                LOG.warnf("Learning progress unavailable (HTTP %d): classmates served without progress", result.status());
                return found;
            }
            found.putAll(parse(result.body()));
        }
        return found;
    }

    /** Réponse d'Apprentissage : tableau, ou objet { items } ; entrées illisibles écartées. */
    static Map<UUID, Progress> parse(JsonNode body) {
        Map<UUID, Progress> found = new HashMap<>();
        JsonNode items = body.isArray() ? body : body.path("items");
        if (!items.isArray()) return found;
        List<Progress> list = new ArrayList<>();
        for (JsonNode item : items) {
            UUID learner = ExchangeRules.uuidOrNull(item.path("learnerId").asText(null));
            if (learner == null) continue;
            String target = item.path("targetLevel").asText(null);
            String start = item.path("startLevel").asText(null);
            Integer percent = item.path("progressPercent").isNumber()
                    ? Math.max(0, Math.min(100, item.path("progressPercent").asInt())) : null;
            String current = item.path("currentLevel").asText(null);
            list.add(new Progress(learner, target != null && target.matches("[ABC][12]") ? target : null,
                    start != null && start.matches("A0|[ABC][12]") ? start : null, item.path("sessionsDone").asInt(0),
                    item.path("sessionsPlanned").asInt(0), percent,
                    current != null && current.matches("[ABC][12]") ? current : null));
        }
        for (Progress progress : list) found.put(progress.learnerId(), progress);
        return found;
    }
}

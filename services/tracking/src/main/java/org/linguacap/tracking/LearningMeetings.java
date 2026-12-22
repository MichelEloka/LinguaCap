package org.linguacap.tracking;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.util.Map;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.ServiceClient;

/**
 * Rencontres en ligne d'Apprentissage (EVO-137), par le traitement de 15 minutes avec l'acteur technique de Suivi :
 * {@code POST /v1/internal/learning/meetings/remind-due} crée les rencontres régulières à venir et émet les rappels
 * (veille, 15 minutes avant), importés aussitôt comme avis par le même passage. Une indisponibilité est seulement
 * notée : le passage suivant la refait (un rappel déjà émis ne repart pas).
 */
@ApplicationScoped
class LearningMeetings {
    private static final Logger LOG = Logger.getLogger(LearningMeetings.class);

    @Inject ServiceClient services;

    @ConfigProperty(name = "lingua.services.learning") String learningUrl;

    void remindDue() {
        try {
            ServiceClient.Result result = services.exchange(learningUrl, "/v1/internal/learning/meetings/remind-due", "POST",
                    TrackingSync.SYSTEM, Map.of(), "", "", false, "");
            // 404 : Apprentissage pas encore déployé avec les rencontres.
            if (result.status() != 200 && result.status() != 404) {
                LOG.warnf("Meeting reminders unavailable (HTTP %d)", result.status());
            }
        } catch (RuntimeException error) {
            LOG.warnf("Meeting reminders failed: %s", error.getClass().getSimpleName());
        }
    }
}

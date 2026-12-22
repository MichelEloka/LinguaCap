package org.linguacap.tracking;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.util.Map;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.ServiceClient;

/**
 * Quiz « LinguaKlar » d'Évaluations (EVO-140), par le traitement de 15 minutes avec l'acteur technique de Suivi :
 * {@code POST /v1/internal/assessments/live/scheduled} crée les quiz du créneau (lundi, mercredi, vendredi à 19 h,
 * Paris, à partir de 18 h 45) et annonce ceux qui ouvrent dans les 15 minutes ; leurs invitations sont importées aussitôt
 * par le même passage. Une indisponibilité est seulement notée : le passage suivant la refait (rattrapage jusqu'à
 * 19 h 20, sans doublon). Aucune tâche planifiée nouvelle.
 */
@ApplicationScoped
class AssessmentLive {
    private static final Logger LOG = Logger.getLogger(AssessmentLive.class);

    @Inject ServiceClient services;

    @ConfigProperty(name = "lingua.services.assessment") String assessmentUrl;

    void scheduled() {
        try {
            ServiceClient.Result result = services.exchange(assessmentUrl, "/v1/internal/assessments/live/scheduled", "POST",
                    TrackingSync.SYSTEM, Map.of(), "", "", false, "");
            // 404 : Évaluations pas encore déployé avec les quiz LinguaKlar.
            if (result.status() != 200 && result.status() != 404) {
                LOG.warnf("LinguaKlar quizzes unavailable (HTTP %d)", result.status());
            }
        } catch (RuntimeException error) {
            LOG.warnf("LinguaKlar quizzes failed: %s", error.getClass().getSimpleName());
        }
    }
}

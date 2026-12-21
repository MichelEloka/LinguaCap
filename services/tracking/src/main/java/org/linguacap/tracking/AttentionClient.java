package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import jakarta.annotation.PreDestroy;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.ServiceClient;

/**
 * « À traiter » comptés en direct chez leur propriétaire, pour le compte de l'appelant (EVO-011) : contrats à décider
 * chez Apprentissage ({@code GET /v1/internal/learning/attention} → { contractsToDecide }), remises à corriger chez
 * Évaluations ({@code GET /v1/internal/assessments/attention} → { copies, missions, oral }) et, pour l'administration,
 * demandes d'inscription et suppressions en attente chez Identités ({@code GET /v1/internal/identity/attention} →
 * { signupsToReview, deletionsWaiting }, vague 3). Les appels partent en parallèle ; une réponse absente après 2 s, un
 * refus ou une erreur rendent la source « indisponible » (jamais 0). Seule exception : une route d'attention
 * d'Identités encore absente (404, Identités déployé après Suivi) donne un objet vide, sans compte ni indisponibilité.
 */
@ApplicationScoped
class AttentionClient {
    private static final Logger LOG = Logger.getLogger(AttentionClient.class);
    static final Duration TIMEOUT = Duration.ofSeconds(2);

    @Inject ServiceClient services;

    @ConfigProperty(name = "lingua.services.learning") String learningUrl;
    @ConfigProperty(name = "lingua.services.assessment") String assessmentUrl;
    @ConfigProperty(name = "lingua.services.identity") String identityUrl;

    private final ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor();

    CompletableFuture<JsonNode> contracts(UUID callerId, String requestId) {
        return call(learningUrl, "/v1/internal/learning/attention", callerId, requestId);
    }

    /**
     * Évaluations : { copies, missions, oral } et, depuis EVO-109, {@code certification} (copies d'examen de passage
     * qui attendent l'appelant comme correcteur indépendant ; absent avant le déploiement d'Évaluations).
     */
    CompletableFuture<JsonNode> corrections(UUID callerId, String requestId) {
        return call(assessmentUrl, "/v1/internal/assessments/attention", callerId, requestId, false);
    }

    /**
     * Identités : pour l'administration, demandes d'inscription à examiner et suppressions en attente (EVO-016,
     * EVO-049) ; pour le professeur, demandes de suivi reçues de l'annuaire ({@code teacherRequests},
     * {@code teacherRequestsOverdue}, EVO-023 ; absentes avant le déploiement d'Identités) ; EVO-102, administration :
     * {@code minorsDue} (élèves de moins de 15 ans sans suiveur à moins de 7 jours de l'échéance) et
     * {@code identityChecks} (pièces d'identité à vérifier, seulement avec le droit « identities.verify ») ; EVO-106,
     * professeur : {@code schoolInvitations} (invitations d'école en attente) ; EVO-110 et EVO-111, administration :
     * {@code languageCertificates} (certificats de langue externes à vérifier, droit « certificates.verify ») et
     * {@code teacherApplications} (demandes « Devenir professeur », droit « signups.decide »), absents sans le droit.
     */
    CompletableFuture<JsonNode> accounts(UUID callerId, String requestId) {
        return call(identityUrl, "/v1/internal/identity/attention", callerId, requestId, true);
    }

    /**
     * Apprentissage : ce qui attend l'élève pour les rappels du soir (EVO-062, EVO-064 : { due, newAvailable,
     * reviewedToday, streakDays, total, contractsAwaiting, contractsWaitingSince }) ; un compte qui n'est pas élève, ou
     * Apprentissage pas encore déployé (404), donne un objet vide.
     */
    CompletableFuture<JsonNode> learnerReminders(UUID learnerId, String requestId) {
        return call(learningUrl, "/v1/internal/learning/reminders", learnerId, requestId, true);
    }

    /**
     * Identités : fiche d'annuaire du professeur ({@code GET /v1/me/directory-card} pour son compte : { listed, reasons },
     * EVO-064) ; un compte qui n'est pas professeur (403) ou une route absente (404) donne un objet vide.
     */
    CompletableFuture<JsonNode> directoryCard(UUID teacherId, String requestId) {
        return CompletableFuture.supplyAsync(() -> {
            var result = services.exchange(identityUrl, "/v1/me/directory-card", "GET", teacherId, null, "", "", false,
                    requestId);
            if (result.status() == 403 || result.status() == 404) return JsonNodeFactory.instance.objectNode();
            if (result.status() != 200 || result.body() == null || !result.body().isObject()) {
                throw new IllegalStateException("HTTP " + result.status());
            }
            return result.body();
        }, executor);
    }

    private CompletableFuture<JsonNode> call(String base, String path, UUID callerId, String requestId) {
        return call(base, path, callerId, requestId, false);
    }

    private CompletableFuture<JsonNode> call(String base, String path, UUID callerId, String requestId, boolean optional) {
        return CompletableFuture.supplyAsync(() -> {
            var result = services.exchange(base, path, "GET", callerId, null, "", "", false, requestId);
            if (optional && result.status() == 404) return JsonNodeFactory.instance.objectNode();
            if (result.status() != 200 || result.body() == null || !result.body().isObject()) {
                throw new IllegalStateException("HTTP " + result.status());
            }
            return result.body();
        }, executor);
    }

    /**
     * Réponse obtenue avant l'échéance ({@link System#nanoTime()}), ou null : source injoignable, en erreur ou trop
     * lente. Un appel non lancé (null) donne null.
     */
    static JsonNode await(CompletableFuture<JsonNode> call, long deadlineNanos, String what) {
        if (call == null) return null;
        try {
            long wait = Math.max(0, deadlineNanos - System.nanoTime());
            return call.get(wait, TimeUnit.NANOSECONDS);
        } catch (TimeoutException error) {
            call.cancel(true);
            LOG.warnf("Attention source %s did not answer within %d ms", what, TIMEOUT.toMillis());
            return null;
        } catch (ExecutionException error) {
            LOG.warnf("Attention source %s unavailable: %s", what, error.getCause() == null ? "?"
                    : error.getCause().getClass().getSimpleName());
            return null;
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            return null;
        }
    }

    /** Compte entier positif ou nul d'une réponse, ou -1 s'il manque (la source est alors indisponible). */
    static int count(JsonNode body, String field) {
        if (body == null || !body.path(field).canConvertToInt() || !body.path(field).isIntegralNumber()) return -1;
        int value = body.path(field).asInt();
        return value < 0 ? -1 : value;
    }

    @PreDestroy
    void close() {
        executor.shutdownNow();
    }
}

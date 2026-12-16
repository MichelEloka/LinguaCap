package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.WebApplicationException;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.RequestLog;
import org.linguacap.common.ServiceClient;

/**
 * Comptes de test (EVO-058) lus chez Identités pour les indicateurs de l'administration, sur le modèle
 * d'{@link AttentionClient} : route interne {@code GET /v1/internal/identity/test-accounts} → { ids } (comptes de test
 * non effacés), appelée pour le compte de l'appelant, jamais routée par la passerelle. Identités injoignable, en erreur
 * ou antérieur (404) : null, les indicateurs sont alors servis sans exclusion (journal d'avertissement).
 */
@ApplicationScoped
class TestAccountClient {
    private static final Logger LOG = Logger.getLogger(TestAccountClient.class);
    static final String PATH = "/v1/internal/identity/test-accounts";

    @Inject ServiceClient services;

    @ConfigProperty(name = "lingua.services.identity") String identityUrl;

    /** Comptes écartés des indicateurs (comptes de test, comptes sans accord d’analyse), ou null si Identités ne les a pas servis. */
    Set<UUID> ids(UUID callerId) {
        Excluded lists = lists(callerId);
        return lists == null ? null : lists.all();
    }

    /**
     * Comptes de test seuls et tous les comptes écartés des indicateurs (test ou sans accord), ou null si Identités ne
     * les a pas servis : une note d'un compte sans accord sort des synthèses mais n'est pas marquée « compte de test ».
     */
    Excluded lists(UUID callerId) {
        try {
            var result = services.exchange(identityUrl, PATH, "GET", callerId, null, "", "", false, RequestLog.active());
            Excluded lists = parseLists(result.status(), result.body());
            if (lists == null) LOG.warnf("Test accounts unavailable (HTTP %d): KPIs served without exclusion", result.status());
            return lists;
        } catch (WebApplicationException error) {
            LOG.warnf("Test accounts unavailable (HTTP %d): KPIs served without exclusion",
                    error.getResponse().getStatus());
            return null;
        } catch (RuntimeException error) {
            LOG.warnf("Test accounts unavailable (%s): KPIs served without exclusion", error.getClass().getSimpleName());
            return null;
        }
    }

    /** Comptes de test ({@code tests}) et tous les comptes écartés des indicateurs ({@code all}, tests compris). */
    record Excluded(Set<UUID> tests, Set<UUID> all) {}

    /**
     * Réponse d'Identités { ids: [uuid…], withoutConsent: [uuid…] } : comptes de test et comptes sans accord à l'analyse
     * d'utilisation (plan des écoles §9), tous écartés des indicateurs (identifiants illisibles ignorés) ; null : statut
     * autre que 200, forme inconnue.
     */
    static Set<UUID> parse(int status, JsonNode body) {
        Excluded lists = parseLists(status, body);
        return lists == null ? null : lists.all();
    }

    static Excluded parseLists(int status, JsonNode body) {
        if (status != 200 || body == null || !body.path("ids").isArray()) return null;
        Set<UUID> tests = uuids(body.path("ids"));
        Set<UUID> all = new LinkedHashSet<>(tests);
        all.addAll(uuids(body.path("withoutConsent")));
        return new Excluded(tests, all);
    }

    private static Set<UUID> uuids(JsonNode array) {
        Set<UUID> ids = new LinkedHashSet<>();
        for (JsonNode id : array) {
            UUID value = id.isTextual() ? ExchangeRules.uuidOrNull(id.asText()) : null;
            if (value != null) ids.add(value);
        }
        return ids;
    }
}

package org.linguacap.gateway;

import jakarta.enterprise.context.ApplicationScoped;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import java.time.Clock;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Comptes dont Identités vient de confirmer l'accès ouvert, pour la garde des comptes restreints : quelques secondes
 * sans relire {@code /v1/me} à chaque requête. Seul l'état ouvert est retenu (un compte restreint est relu à chaque
 * fois) ; toute écriture relayée vers Identités (suppression programmée, décision sur une inscription, statut d'un
 * compte…) efface la mémoire entière.
 */
@ApplicationScoped
class OpenProfiles {
    /** Nombre de comptes retenus au-delà duquel les entrées expirées sont purgées. */
    static final int MAX_ACCOUNTS = 5000;

    private final Map<UUID, Instant> open = new ConcurrentHashMap<>();
    Clock clock = Clock.systemUTC();
    @ConfigProperty(name = "lingua.gateway.open-profile-seconds", defaultValue = "15") int seconds;

    boolean recentlyOpen(UUID account) {
        Instant until = open.get(account);
        return until != null && until.isAfter(clock.instant());
    }

    void remember(UUID account) {
        if (seconds <= 0) return;
        Instant now = clock.instant();
        if (open.size() >= MAX_ACCOUNTS) {
            open.values().removeIf(until -> !until.isAfter(now));
            if (open.size() >= MAX_ACCOUNTS) open.clear();
        }
        open.put(account, now.plusSeconds(seconds));
    }

    void forgetAll() {
        open.clear();
    }
}

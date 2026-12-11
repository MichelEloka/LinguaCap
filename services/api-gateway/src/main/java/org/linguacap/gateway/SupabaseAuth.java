package org.linguacap.gateway;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.WebApplicationException;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Vérification des sessions auprès de Supabase Auth. Une session vérifiée est retenue une minute (empreinte SHA-256 du
 * jeton, jamais le jeton seul en clé) : un écran ouvre souvent plusieurs lectures à la fois, et chacune ne repasse plus
 * par Supabase. Si Supabase Auth ne répond pas, une session déjà vérifiée reste reconnue jusqu'à l'expiration de son
 * jeton ; une session refusée (401, 403) est oubliée aussitôt.
 */
@ApplicationScoped
public class SupabaseAuth {
    private static final Logger LOG = Logger.getLogger(SupabaseAuth.class);
    /** Durée pendant laquelle une session vérifiée n'est pas revérifiée. */
    static final Duration FRESH = Duration.ofSeconds(60);
    /** Nombre de sessions retenues au-delà duquel les sessions expirées sont purgées. */
    static final int MAX_SESSIONS = 5000;
    /** Pause avant la seconde tentative quand Supabase Auth ne répond pas. */
    private static final long RETRY_PAUSE_MS = 250;

    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
    private final Map<String, Verified> sessions = new ConcurrentHashMap<>();
    Clock clock = Clock.systemUTC();
    @Inject ObjectMapper json;
    @ConfigProperty(name = "lingua.supabase.url") Optional<String> url;
    @ConfigProperty(name = "lingua.supabase.publishable-key") Optional<String> key;
    @ConfigProperty(name = "lingua.cloud-run") boolean cloudRun;

    public Account verify(String authorization) {
        return verify(authorization, false);
    }

    /**
     * {@code fresh} : vérifiée chez Supabase même si elle vient de l'être (lecture du profil, qui recopie l'adresse
     * vérifiée chez Identités : une adresse changée dans Supabase Auth y arrive au /me suivant). Le repli sur la session
     * déjà vérifiée vaut aussi dans ce cas si Supabase Auth ne répond pas.
     */
    public Account verify(String authorization, boolean fresh) {
        if (authorization == null || !authorization.matches("(?i)Bearer [A-Za-z0-9_.-]{20,8192}")) {
            throw HttpError.unauthorized("Connectez-vous pour accéder à cet espace.");
        }
        String token = authorization.substring(7);
        String fingerprint = fingerprint(token);
        Instant now = clock.instant();
        Verified known = sessions.get(fingerprint);
        if (!fresh && known != null && known.freshUntil().isAfter(now)) return known.account();
        try {
            Account account = fetch(authorization, token);
            remember(fingerprint, account, now, expiry(token, now));
            return account;
        } catch (WebApplicationException error) {
            if (error.getResponse().getStatus() == 401) {
                sessions.remove(fingerprint);
            } else if (known != null && known.expiresAt().isAfter(now)) {
                // Supabase Auth injoignable : la session déjà vérifiée reste reconnue jusqu'à l'expiration du jeton, sans
                // nouvel essai pendant une minute (une panne ne ralentit pas chaque requête).
                remember(fingerprint, known.account(), now, known.expiresAt());
                return known.account();
            }
            throw error;
        }
    }

    private Account fetch(String authorization, String token) {
        try {
            var host = URI.create(url.orElseThrow(() -> HttpError.unavailable("Supabase Auth reste à configurer.")));
            if (host.getHost() == null || host.getUserInfo() != null
                    || !(host.getScheme().equals("https") || !cloudRun && host.getScheme().equals("http"))) {
                throw HttpError.unavailable("Supabase Auth reste à configurer.");
            }
            var request = HttpRequest.newBuilder(host.resolve("/auth/v1/user")).timeout(Duration.ofSeconds(5))
                    .header("Authorization", authorization)
                    .header("apikey", key.orElseThrow(() -> HttpError.unavailable("Supabase Auth reste à configurer.")))
                    .header("Accept", "application/json").GET().build();
            var result = send(request);
            if (result.statusCode() == 401 || result.statusCode() == 403) {
                throw HttpError.unauthorized("Cette session a expiré. Reconnectez-vous.");
            }
            if (result.statusCode() != 200) {
                LOG.warnf("Supabase Auth a répondu HTTP %d à la vérification d'une session", result.statusCode());
                throw HttpError.unavailable("Supabase Auth est indisponible.");
            }
            var user = json.readTree(result.body());
            if (!"authenticated".equals(user.path("aud").asText())) {
                throw HttpError.unauthorized("Cette session n’est pas reconnue.");
            }
            return new Account(UUID.fromString(user.path("id").asText()), token,
                    user.path("email").asText(""), !user.path("email_confirmed_at").asText("").isBlank());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw HttpError.unavailable("La vérification de session a été interrompue.");
        } catch (IOException | IllegalArgumentException e) {
            LOG.warnf("Supabase Auth injoignable (%s)", e.getClass().getSimpleName());
            throw HttpError.unavailable("Supabase Auth est indisponible.");
        }
    }

    /** Une seconde tentative, brève, si la connexion échoue ou si Supabase Auth répond 5xx ; jamais après un délai dépassé. */
    private HttpResponse<String> send(HttpRequest request) throws IOException, InterruptedException {
        try {
            var result = client.send(request, HttpResponse.BodyHandlers.ofString());
            if (result.statusCode() < 500) return result;
        } catch (HttpTimeoutException timeout) {
            throw timeout;
        } catch (IOException failure) {
            LOG.debugf("Supabase Auth : nouvelle tentative après %s", failure.getClass().getSimpleName());
        }
        Thread.sleep(RETRY_PAUSE_MS);
        return client.send(request, HttpResponse.BodyHandlers.ofString());
    }

    private void remember(String fingerprint, Account account, Instant now, Instant expiresAt) {
        if (!expiresAt.isAfter(now)) return;
        if (sessions.size() >= MAX_SESSIONS) {
            sessions.values().removeIf(entry -> !entry.expiresAt().isAfter(now));
            if (sessions.size() >= MAX_SESSIONS) sessions.clear();
        }
        Instant fresh = now.plus(FRESH);
        sessions.put(fingerprint, new Verified(account, fresh.isBefore(expiresAt) ? fresh : expiresAt, expiresAt));
    }

    /**
     * Expiration lue dans le jeton (claim exp), seulement pour borner la durée de retenue d'une session que Supabase vient
     * de reconnaître ; un jeton illisible n'est retenu que le temps de {@link #FRESH}.
     */
    Instant expiry(String token, Instant now) {
        try {
            String[] parts = token.split("\\.");
            if (parts.length == 3) {
                var claims = json.readTree(new String(Base64.getUrlDecoder().decode(parts[1]), StandardCharsets.UTF_8));
                if (claims.path("exp").canConvertToLong()) return Instant.ofEpochSecond(claims.path("exp").asLong());
            }
        } catch (IOException | IllegalArgumentException unreadable) {
            // Jeton opaque : durée par défaut.
        }
        return now.plus(FRESH);
    }

    private static String fingerprint(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    public record Account(UUID id, String token, String email, boolean emailVerified) {}

    /** Session reconnue : revérifiée après freshUntil, jamais reconnue après expiresAt (expiration du jeton). */
    private record Verified(Account account, Instant freshUntil, Instant expiresAt) {}
}

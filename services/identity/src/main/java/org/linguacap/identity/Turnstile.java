package org.linguacap.identity;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Optional;
import java.util.Set;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;

/**
 * Vérification anti-robot Cloudflare Turnstile côté serveur (EVO-016) : le jeton du widget est contrôlé par
 * l'API siteverify avec la clé secrète TURNSTILE_SECRET_KEY. Aucune adresse IP n'est transmise.
 * <p>
 * En local et en recette, seules les clés de test publiées par Cloudflare sont admises : sans clé configurée hors de
 * Cloud Run, la clé de test « toujours valide » est utilisée, et les clés de test sont évaluées sans réseau
 * (1x… : seul le jeton factice XXXX.DUMMY.TOKEN.XXXX passe ; 2x… : refus ; 3x… : jeton déjà utilisé). Sur Cloud Run,
 * une clé absente ou de test rend la vérification indisponible (503) : l'inscription ne s'ouvre jamais sans vraie clé.
 */
@ApplicationScoped
class Turnstile {
    private static final Logger LOG = Logger.getLogger(Turnstile.class);
    static final String SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
    /** Clés secrètes de test publiées par Cloudflare. */
    static final String TEST_PASS = "1x0000000000000000000000000000000AA";
    static final String TEST_FAIL = "2x0000000000000000000000000000000AA";
    static final String TEST_SPENT = "3x0000000000000000000000000000000AA";
    static final Set<String> TEST_SECRETS = Set.of(TEST_PASS, TEST_FAIL, TEST_SPENT);
    /** Jeton produit par les clés de site de test (refusé par une vraie clé secrète). */
    static final String DUMMY_TOKEN = "XXXX.DUMMY.TOKEN.XXXX";

    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4)).build();

    @Inject ObjectMapper json;
    @ConfigProperty(name = "lingua.turnstile.secret") Optional<String> secret;
    @ConfigProperty(name = "lingua.cloud-run") boolean cloudRun;

    /** 403 si le jeton est refusé, 503 si la vérification est indisponible. */
    void verify(String token) {
        String key = effectiveSecret(secret.orElse(""), cloudRun);
        Boolean local = testOutcome(key, token);
        if (local != null) {
            if (!local) throw refused();
            return;
        }
        HttpResponse<String> response;
        try {
            String form = "secret=" + URLEncoder.encode(key, StandardCharsets.UTF_8)
                    + "&response=" + URLEncoder.encode(token, StandardCharsets.UTF_8);
            response = client.send(HttpRequest.newBuilder(URI.create(SITEVERIFY))
                    .timeout(Duration.ofSeconds(6))
                    .header("Content-Type", "application/x-www-form-urlencoded")
                    .header("Accept", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(form)).build(), HttpResponse.BodyHandlers.ofString());
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw unavailable();
        } catch (IOException | IllegalArgumentException error) {
            LOG.warnf("Turnstile verification failed (%s)", error.getClass().getSimpleName());
            throw unavailable();
        }
        if (response.statusCode() != 200) {
            LOG.warnf("Turnstile verification returned HTTP %d", response.statusCode());
            throw unavailable();
        }
        if (!success(response.body())) throw refused();
    }

    /**
     * Clé utilisée : la clé configurée ; hors de Cloud Run, la clé de test « toujours valide » à défaut. Sur Cloud Run,
     * une clé absente ou de test est refusée (503).
     */
    static String effectiveSecret(String configured, boolean cloudRun) {
        String key = configured == null ? "" : configured.strip();
        if (cloudRun && (key.isEmpty() || TEST_SECRETS.contains(key))) {
            throw HttpError.unavailable("La vérification anti-robot n’est pas configurée.");
        }
        return key.isEmpty() ? TEST_PASS : key;
    }

    /** Résultat d'une clé de test, évalué sans réseau, ou null pour une vraie clé. */
    static Boolean testOutcome(String key, String token) {
        if (TEST_PASS.equals(key)) return DUMMY_TOKEN.equals(token);
        if (TEST_FAIL.equals(key) || TEST_SPENT.equals(key)) return false;
        return null;
    }

    /** Lecture de la réponse siteverify : { "success": true|false, "error-codes": [...] }. */
    boolean success(String body) {
        try {
            JsonNode result = json.readTree(body);
            return result.path("success").isBoolean() && result.path("success").asBoolean();
        } catch (IOException error) {
            LOG.warn("Turnstile verification returned an unreadable body");
            throw unavailable();
        }
    }

    private static RuntimeException refused() {
        return HttpError.forbidden("La vérification anti-robot a échoué : rechargez la page et réessayez.");
    }

    private static RuntimeException unavailable() {
        return HttpError.unavailable("La vérification anti-robot est indisponible : réessayez dans un instant.");
    }
}

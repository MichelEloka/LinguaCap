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
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;

/**
 * Appels d'administration à Supabase avec la clé secrète, détenue par Identités seulement : envoi des liens
 * d'activation (Supabase Auth les achemine par le SMTP configuré, Resend), suppression d'un utilisateur Auth et
 * effacement d'objets Storage aux chemins listés par Médias (EVO-049). Aucune adresse n'est journalisée ni placée
 * dans une URL : elles ne voyagent que dans le corps des requêtes.
 */
@ApplicationScoped
class SupabaseInvites {
    private static final Logger LOG = Logger.getLogger(SupabaseInvites.class);
    /** Objets effacés par requête Storage (lots de 100, §5.4). */
    static final int STORAGE_BATCH = 100;
    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4)).build();

    @Inject ObjectMapper json;
    @ConfigProperty(name = "lingua.supabase.url") Optional<String> supabaseUrl;
    @ConfigProperty(name = "lingua.supabase.admin-key") Optional<String> adminKey;
    @ConfigProperty(name = "lingua.site-url") Optional<String> siteUrl;

    void requireConfigured() {
        if (!configured() || siteUrl.filter(value -> !value.isBlank()).isEmpty()) {
            throw HttpError.unavailable("L’envoi d’invitations Supabase reste à configurer.");
        }
    }

    /** Adresse et clé d'administration présentes (suppression d'utilisateurs, Storage). */
    boolean configured() {
        return supabaseUrl.filter(value -> !value.isBlank()).isPresent()
                && adminKey.filter(value -> !value.isBlank()).isPresent();
    }

    /**
     * Envoie le lien d'activation et renvoie l'identifiant Auth du compte.
     * Si la personne a déjà validé son adresse (lien ouvert, invitation ensuite annulée ou expirée),
     * Supabase refuse une nouvelle invitation : un lien de choix du mot de passe la remplace.
     */
    UUID send(String email, String displayName, UUID knownUserId) {
        UUID userId = deliver(email, displayName, knownUserId);
        if (userId == null) {
            throw HttpError.conflict("Cette adresse a déjà un compte d’authentification : la personne peut se "
                    + "connecter, ou choisir un mot de passe avec « Mot de passe oublié ».");
        }
        return userId;
    }

    /**
     * Lien d'activation d'une inscription publique (EVO-016). Renvoie null, sans rien envoyer, si l'adresse a déjà un
     * compte d'authentification inconnu de LinguaCap : la demande est alors abandonnée en silence (aucune
     * énumération des comptes). 409 si la limite d'envoi est atteinte, 503 si Supabase est indisponible.
     */
    UUID sendSignup(String email, String displayName, UUID knownUserId) {
        return deliver(email, displayName, knownUserId);
    }

    private UUID deliver(String email, String displayName, UUID knownUserId) {
        HttpResponse<String> response = call("POST", "/auth/v1/invite",
                Map.of("email", email, "data", Map.of("display_name", displayName)), true);
        if (response.statusCode() / 100 == 2) {
            try {
                return UUID.fromString(json.readTree(response.body()).path("id").asText());
            } catch (IOException | IllegalArgumentException error) {
                throw HttpError.unavailable("L’envoi de l’invitation n’a pas abouti. Réessaie plus tard.");
            }
        }
        String code = errorCode(response);
        if ("email_exists".equals(code) || "user_already_exists".equals(code)) {
            if (knownUserId == null) return null;
            HttpResponse<String> recovery = call("POST", "/auth/v1/recover", Map.of("email", email), true);
            if (recovery.statusCode() / 100 == 2) return knownUserId;
            throw failure(recovery, errorCode(recovery));
        }
        throw failure(response, code);
    }

    /**
     * Supprime l'utilisateur Supabase Auth (adresse, mot de passe, sessions, métadonnées). Un utilisateur déjà absent
     * compte comme supprimé : l'opération est rejouable.
     */
    void deleteUser(UUID userId) {
        requireAdmin();
        HttpResponse<String> response = call("DELETE", "/auth/v1/admin/users/" + userId, null, false);
        int status = response.statusCode();
        if (status / 100 == 2 || status == 404) return;
        LOG.warnf("Supabase Auth user deletion returned HTTP %d (%s)", status, errorCode(response));
        throw HttpError.unavailable("La suppression du compte d’authentification n’a pas abouti.");
    }

    /**
     * Efface des objets d'un espace Storage par lots de 100 (DELETE /storage/v1/object/{bucket}) et renvoie le nombre
     * d'objets effacés. Un objet ou un espace déjà absent n'est pas une erreur.
     */
    int deleteObjects(String bucket, List<String> paths) {
        requireAdmin();
        int deleted = 0;
        for (int from = 0; from < paths.size(); from += STORAGE_BATCH) {
            List<String> batch = paths.subList(from, Math.min(paths.size(), from + STORAGE_BATCH));
            HttpResponse<String> response = call("DELETE", "/storage/v1/object/" + bucket,
                    Map.of("prefixes", batch), false);
            if (response.statusCode() / 100 == 2) {
                deleted += countArray(response.body());
                continue;
            }
            if (missingBucket(response)) return deleted;
            LOG.warnf("Supabase Storage deletion in %s returned HTTP %d", bucket, response.statusCode());
            throw HttpError.unavailable("L’effacement des fichiers n’a pas abouti.");
        }
        return deleted;
    }

    private void requireAdmin() {
        if (!configured()) throw HttpError.unavailable("L’accès d’administration à Supabase reste à configurer.");
    }

    /** Requête d'administration ; withRedirect ajoute le retour vers la page d'activation (liens Auth). */
    private HttpResponse<String> call(String method, String path, Object body, boolean withRedirect) {
        String base = supabaseUrl.orElseThrow().replaceAll("/+$", "");
        String key = adminKey.orElseThrow();
        String query = withRedirect
                ? "?redirect_to=" + URLEncoder.encode(siteUrl.orElseThrow(), StandardCharsets.UTF_8) : "";
        try {
            HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(base + path + query))
                    .timeout(Duration.ofSeconds(10))
                    .header("apikey", key)
                    .header("Accept", "application/json");
            if (!key.startsWith("sb_secret_")) {
                request.header("Authorization", "Bearer " + key);
            }
            if (body == null) {
                request.method(method, HttpRequest.BodyPublishers.noBody());
            } else {
                request.header("Content-Type", "application/json")
                        .method(method, HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
            }
            return client.send(request.build(), HttpResponse.BodyHandlers.ofString());
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw HttpError.unavailable("L’appel à Supabase a été interrompu.");
        } catch (IOException | IllegalArgumentException error) {
            LOG.warnf("Supabase request %s %s failed (%s)", method, pathFamily(path), error.getClass().getSimpleName());
            throw HttpError.unavailable("L’envoi de l’invitation n’a pas abouti. Réessaie plus tard.");
        }
    }

    /** Chemin journalisé sans identifiant (famille de la route seulement). */
    private static String pathFamily(String path) {
        return path.replaceAll("[0-9a-fA-F]{8}-[0-9a-fA-F-]{27}", "{id}");
    }

    private boolean missingBucket(HttpResponse<String> response) {
        if (response.statusCode() == 404) return true;
        if (response.statusCode() != 400) return false;
        try {
            JsonNode error = json.readTree(response.body());
            return "Bucket not found".equalsIgnoreCase(error.path("error").asText(""))
                    || "Bucket not found".equalsIgnoreCase(error.path("message").asText(""));
        } catch (IOException error) {
            return false;
        }
    }

    private int countArray(String body) {
        try {
            JsonNode deleted = json.readTree(body);
            return deleted.isArray() ? deleted.size() : 0;
        } catch (IOException error) {
            return 0;
        }
    }

    private String errorCode(HttpResponse<String> response) {
        try {
            JsonNode error = json.readTree(response.body());
            return error.path("error_code").asText(error.path("code").asText(""));
        } catch (IOException error) {
            return "";
        }
    }

    private RuntimeException failure(HttpResponse<String> response, String code) {
        LOG.warnf("Supabase Auth email request returned HTTP %d (%s)", response.statusCode(), code);
        if (response.statusCode() == 429 || code.startsWith("over_email_send_rate_limit")) {
            return HttpError.conflict("Un e-mail vient déjà d’être envoyé à cette adresse. Réessayez dans une minute.");
        }
        return HttpError.unavailable("L’envoi de l’invitation n’a pas abouti. Réessaie plus tard.");
    }
}

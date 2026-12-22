package org.linguacap.media;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;

import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Optional;

/**
 * Accès à Supabase Storage avec le jeton de l'utilisateur : les politiques RLS décident de chaque lecture, dépôt
 * ou suppression. Médias ne détient aucune clé capable de contourner ces politiques. Espaces : linguacap-course
 * (médiathèque), linguacap-productions (productions orales), linguacap-avatars (photos de profil, public) et
 * linguacap-resources (fichiers des ressources du professeur, EVO-014). L'effacement d'un compte (EVO-049) est fait
 * par Identités, seule à détenir la clé d'administration, aux seuls chemins listés par Médias (MediaErasure).
 */
@ApplicationScoped
class StorageSigner {
    private static final Logger LOG = Logger.getLogger(StorageSigner.class);
    /** Espace privé des fichiers des ressources du professeur. */
    static final String RESOURCES_BUCKET = "linguacap-resources";
    /** Espace privé des pièces d'identité des suiveurs (EVO-102). */
    static final String IDENTITY_BUCKET = "linguacap-identity-documents";
    /** Espace privé des pièces jointes de la messagerie (EVO-129). */
    static final String MESSAGE_FILES_BUCKET = "linguacap-message-files";
    /** Durée de validité d'une adresse signée, en secondes. */
    static final int SIGNED_SECONDS = 300;

    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();

    @Inject
    ObjectMapper json;

    @ConfigProperty(name = "lingua.supabase.url")
    Optional<String> supabaseUrl;

    @ConfigProperty(name = "lingua.supabase.public-url")
    Optional<String> publicUrl;

    @ConfigProperty(name = "lingua.supabase.publishable-key")
    Optional<String> publishableKey;

    /** Premiers octets et taille d'un objet déposé, ou null s'il n'existe pas (dépôt interrompu). */
    record Probe(long size, String contentType, byte[] head) {}

    String sign(String bucket, String objectPath, String userToken) {
        return sign(bucket, objectPath, userToken, SIGNED_SECONDS);
    }

    /** Adresse signée d'une durée choisie (pièce d'identité d'un suiveur, EVO-102 : 60 secondes). */
    String sign(String bucket, String objectPath, String userToken, int seconds) {
        String locator = "/object/sign/" + bucket + "/" + objectPath;
        try {
            var request = base(locator, userToken)
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString("{\"expiresIn\":" + seconds + "}"))
                    .build();
            var response = http.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                throw unavailable();
            }

            var payload = json.readTree(response.body());
            String signed = payload == null ? "" : payload.path("signedURL").asText("");
            URI signedUri = URI.create(signed);
            if (!locator.equals(signedUri.getRawPath()) || signedUri.isAbsolute()
                    || signedUri.getRawAuthority() != null || signedUri.getRawFragment() != null
                    || signedUri.getRawQuery() == null || !signedUri.getRawQuery().startsWith("token=")) {
                throw unavailable();
            }
            return browserOrigin() + "/storage/v1" + signed;
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw unavailable();
        } catch (IOException | IllegalArgumentException error) {
            throw unavailable();
        }
    }

    /** Adresse de dépôt direct du navigateur vers le chemin réservé (DEV-050). */
    String uploadUrl(String bucket, String objectPath) {
        return browserOrigin() + "/storage/v1/object/" + bucket + "/" + objectPath;
    }

    /** Lit la taille et les premiers octets du fichier déposé, sans télécharger le reste. */
    Probe probe(String bucket, String objectPath, String userToken) {
        try {
            var request = base("/object/authenticated/" + bucket + "/" + objectPath, userToken)
                    .header("Range", "bytes=0-" + (MediaRules.HEAD_BYTES - 1))
                    .GET().build();
            var response = http.send(request, HttpResponse.BodyHandlers.ofInputStream());
            try (InputStream body = response.body()) {
                int status = response.statusCode();
                if (status == 400 || status == 404) return null;
                if (status != 200 && status != 206) {
                    LOG.warnf("Storage probe returned HTTP %d", status);
                    throw unavailable();
                }
                byte[] head = body.readNBytes(MediaRules.HEAD_BYTES);
                long size = response.headers().firstValue("Content-Range")
                        .filter(range -> range.matches("bytes \\d+-\\d+/\\d+"))
                        .map(range -> Long.parseLong(range.substring(range.indexOf('/') + 1)))
                        .orElseGet(() -> status == 200
                                ? response.headers().firstValueAsLong("Content-Length").orElse(-1) : -1);
                String type = response.headers().firstValue("Content-Type").orElse("").split(";")[0].trim();
                return new Probe(size, type, head);
            }
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw unavailable();
        } catch (IOException | IllegalArgumentException error) {
            throw unavailable();
        }
    }

    /**
     * Octets from à to (inclus) d'un objet déposé, lus avec le jeton de l'utilisateur, ou null s'il n'existe pas :
     * fin d'un document PDF (marqueur %%EOF) sans télécharger le reste.
     */
    byte[] range(String bucket, String objectPath, String userToken, long from, long to) {
        if (from < 0 || to < from || to - from >= 64 * 1024) throw new IllegalArgumentException("range");
        try {
            var request = base("/object/authenticated/" + bucket + "/" + objectPath, userToken)
                    .header("Range", "bytes=" + from + "-" + to)
                    .GET().build();
            var response = http.send(request, HttpResponse.BodyHandlers.ofInputStream());
            try (InputStream body = response.body()) {
                int status = response.statusCode();
                if (status == 400 || status == 404) return null;
                if (status == 206) return body.readNBytes((int) (to - from + 1));
                if (status == 200) {
                    // Plage ignorée par le serveur : le fichier entier arrive, seuls les octets demandés sont gardés.
                    body.skipNBytes(from);
                    return body.readNBytes((int) (to - from + 1));
                }
                LOG.warnf("Storage range read returned HTTP %d", status);
                throw unavailable();
            }
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw unavailable();
        } catch (IOException | IllegalArgumentException error) {
            throw unavailable();
        }
    }

    /**
     * Adresse publique d'un objet d'un espace public (photos de profil à nom aléatoire) : lisible sans jeton par
     * quiconque la connaît ; Identités ne la communique qu'à ceux qui voient déjà le profil.
     */
    String publicUrl(String bucket, String objectPath) {
        return browserOrigin() + "/storage/v1/object/public/" + bucket + "/" + objectPath;
    }

    /**
     * Fichier complet déposé, lu avec le jeton de son auteur, ou null s'il n'existe pas. Au-delà de maxBytes, seuls
     * maxBytes + 1 octets sont lus : l'appelant refuse le fichier sans le charger en entier.
     */
    byte[] download(String bucket, String objectPath, String userToken, long maxBytes) {
        try {
            var request = base("/object/authenticated/" + bucket + "/" + objectPath, userToken).GET().build();
            var response = http.send(request, HttpResponse.BodyHandlers.ofInputStream());
            try (InputStream body = response.body()) {
                int status = response.statusCode();
                if (status == 400 || status == 404) return null;
                if (status != 200) {
                    LOG.warnf("Storage download returned HTTP %d", status);
                    throw unavailable();
                }
                return body.readNBytes((int) Math.min(Integer.MAX_VALUE - 8, maxBytes + 1));
            }
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw unavailable();
        } catch (IOException | IllegalArgumentException error) {
            throw unavailable();
        }
    }

    /**
     * Dépose un fichier produit par Médias (photo réencodée) avec le jeton de l'utilisateur. Le remplacement d'un
     * dépôt précédent interrompu est permis par les politiques Storage tant que la réservation est en cours.
     */
    void upload(String bucket, String objectPath, byte[] content, String contentType, String userToken) {
        try {
            var request = base("/object/" + bucket + "/" + objectPath, userToken)
                    .header("Content-Type", contentType)
                    .header("Cache-Control", "max-age=3600")
                    .header("x-upsert", "true")
                    .POST(HttpRequest.BodyPublishers.ofByteArray(content))
                    .build();
            int status = http.send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
            if (status < 200 || status >= 300) {
                LOG.warnf("Storage upload returned HTTP %d", status);
                throw unavailable();
            }
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw unavailable();
        } catch (IOException | IllegalArgumentException error) {
            throw unavailable();
        }
    }

    /**
     * Supprime plusieurs objets d'un espace en un appel (les politiques Storage décident de chacun ; un objet déjà
     * absent est ignoré). Renvoie faux en cas d'échec, journalisé sans bloquer l'utilisateur.
     */
    boolean deleteAll(String bucket, java.util.List<String> objectPaths, String userToken) {
        if (objectPaths.isEmpty()) return true;
        try {
            var request = base("/object/" + bucket, userToken)
                    .header("Content-Type", "application/json")
                    .method("DELETE", HttpRequest.BodyPublishers.ofByteArray(
                            json.writeValueAsBytes(java.util.Map.of("prefixes", objectPaths))))
                    .build();
            int status = http.send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
            if (status >= 200 && status < 300) return true;
            LOG.warnf("Storage bulk delete returned HTTP %d", status);
            return false;
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            return false;
        } catch (IOException | RuntimeException error) {
            LOG.warn("Storage bulk delete failed", error);
            return false;
        }
    }

    /** Supprime un dépôt refusé ou abandonné ; un échec est journalisé sans bloquer l'utilisateur. */
    boolean delete(String bucket, String objectPath, String userToken) {
        try {
            var request = base("/object/" + bucket + "/" + objectPath, userToken).DELETE().build();
            int status = http.send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
            if (status >= 200 && status < 300 || status == 400 || status == 404) return true;
            LOG.warnf("Storage delete returned HTTP %d", status);
            return false;
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            return false;
        } catch (IOException | RuntimeException error) {
            LOG.warn("Storage delete failed", error);
            return false;
        }
    }

    private HttpRequest.Builder base(String locator, String userToken) {
        if (userToken == null || userToken.isEmpty()) throw unavailable();
        String internalOrigin = supabaseUrl.orElseThrow(StorageSigner::unavailable).replaceAll("/+$", "");
        String key = publishableKey.orElseThrow(StorageSigner::unavailable);
        return HttpRequest.newBuilder(URI.create(internalOrigin + "/storage/v1" + locator))
                .header("apikey", key)
                .header("Authorization", "Bearer " + userToken)
                .timeout(Duration.ofSeconds(8));
    }

    private String browserOrigin() {
        String internalOrigin = supabaseUrl.orElseThrow(StorageSigner::unavailable).replaceAll("/+$", "");
        return publicUrl.filter(value -> !value.isBlank()).orElse(internalOrigin).replaceAll("/+$", "");
    }

    private static RuntimeException unavailable() {
        return HttpError.unavailable("Le média n’est pas disponible pour le moment.");
    }
}

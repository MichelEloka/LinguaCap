package org.linguacap.identity;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;
import org.linguacap.common.ServiceClient;

/**
 * Pièces d'identité des suiveurs chez Médias (EVO-102), par ses routes internes : réservation du dépôt dans l'espace
 * privé, contrôle de la pièce avec le jeton du suiveur, adresse signée de 60 secondes avec le jeton de l'administrateur,
 * fichiers à effacer. Identités efface les fichiers avec sa clé d'administration (Médias n'en détient aucune).
 */
@ApplicationScoped
class IdentityDocuments {
    private static final Logger LOG = Logger.getLogger(IdentityDocuments.class);
    static final String BUCKET = "linguacap-identity-documents";
    /** Usage d'une pièce chez Médias : pièce d'identité d'un suiveur, ou scan d'un certificat de langue (EVO-109). */
    static final String IDENTITY = "identity";
    static final String CERTIFICATE = "certificate";
    private static final String BASE = "/v1/internal/media/identity-documents";
    private static final String UNAVAILABLE = "Les pièces d’identité sont indisponibles pour le moment : réessayez dans un instant.";

    @Inject ServiceClient services;
    @ConfigProperty(name = "lingua.services.media") String media;

    /** Pièce contrôlée par Médias. */
    record Received(UUID id, String mimeType, long size) {}

    /** Fichier à effacer de Storage. */
    record Stored(UUID id, String bucket, String path) {}

    /** Réserve le dépôt : 400 (type, taille) et 409 (débit) de Médias relayés tels quels. */
    IdentityCheckResource.IdentityDocumentReservation reserve(UUID followerId, String mimeType, long size, String requestId) {
        return reserve(followerId, mimeType, size, IDENTITY, requestId);
    }

    /** Réserve le dépôt pour un usage (identity ou certificate : un scan de certificat attend la décision, sans délai). */
    IdentityCheckResource.IdentityDocumentReservation reserve(UUID followerId, String mimeType, long size, String purpose,
                                                              String requestId) {
        Map<String, Object> body = new HashMap<>();
        body.put("ownerId", followerId.toString());
        body.put("mimeType", mimeType);
        body.put("size", size);
        if (!IDENTITY.equals(purpose)) body.put("purpose", purpose);
        ServiceClient.Result result = services.exchange(media, BASE, "POST", followerId, body, "", "", false, requestId);
        relay(result, 201);
        JsonNode reservation = result.body();
        return new IdentityCheckResource.IdentityDocumentReservation(UUID.fromString(reservation.path("id").asText()),
                reservation.path("uploadUrl").asText(), reservation.path("maxBytes").asLong(),
                reservation.path("expiresAt").asText());
    }

    /** Contrôle la pièce déposée avec le jeton du suiveur : 404, 409 et 422 (refus avec sa raison) relayés. */
    Received finalize(UUID followerId, UUID documentId, String token, String requestId) {
        if (token == null || token.isEmpty()) throw HttpError.unauthorized("Le jeton de l’utilisateur est requis.");
        ServiceClient.Result result = services.exchange(media, BASE + "/" + documentId + "/finalize", "POST", followerId,
                Map.of("ownerId", followerId.toString()), token, "", false, requestId);
        relay(result, 200);
        JsonNode document = result.body();
        if (!"received".equals(document.path("status").asText())
                || !followerId.toString().equals(document.path("ownerId").asText())) {
            LOG.warn("Media returned an unexpected identity document");
            throw HttpError.unavailable(UNAVAILABLE);
        }
        return new Received(documentId, document.path("mimeType").asText(), document.path("size").asLong());
    }

    /** Adresse signée de 60 secondes pour l'administrateur (son jeton) ; 404 si la pièce n'est plus disponible. */
    IdentityCheckResource.IdentityDocumentUrl readUrl(UUID adminId, UUID documentId, String token, String requestId) {
        if (token == null || token.isEmpty()) throw HttpError.unauthorized("Le jeton de l’utilisateur est requis.");
        ServiceClient.Result result = services.exchange(media, BASE + "/" + documentId + "/read-url", "POST", adminId,
                Map.of(), token, "", false, requestId);
        relay(result, 200);
        JsonNode url = result.body();
        return new IdentityCheckResource.IdentityDocumentUrl(url.path("url").asText(), url.path("expiresAt").asText(),
                url.path("mimeType").asText());
    }

    /**
     * Retire chez Médias les pièces demandées (et, si stale, les dépôts abandonnés) et renvoie les fichiers à effacer.
     * actorId : auteur de l'action, ou l'identifiant nul pour le traitement quotidien.
     */
    List<Stored> discard(UUID actorId, List<UUID> documentIds, boolean stale, String requestId) {
        Map<String, Object> body = new HashMap<>();
        body.put("ids", documentIds.stream().map(UUID::toString).toList());
        body.put("stale", stale);
        ServiceClient.Result result = services.exchange(media, BASE + "/discard", "POST", actorId, body, "", "", false,
                requestId);
        relay(result, 200);
        List<Stored> stored = new ArrayList<>();
        for (JsonNode object : result.body().path("objects")) {
            stored.add(new Stored(UUID.fromString(object.path("id").asText()), object.path("bucket").asText(),
                    object.path("path").asText()));
        }
        return stored;
    }

    /** Fichiers effacés de Storage : Médias le note. */
    void erased(UUID actorId, List<UUID> documentIds, String requestId) {
        if (documentIds.isEmpty()) return;
        ServiceClient.Result result = services.exchange(media, BASE + "/erased", "POST", actorId,
                Map.of("ids", documentIds.stream().map(UUID::toString).toList()), "", "", false, requestId);
        relay(result, 200);
    }

    private static void relay(ServiceClient.Result result, int expected) {
        if (result.status() == expected && result.body() != null && result.body().isObject()) return;
        String message = result.body() == null ? "" : result.body().path("message").asText("");
        switch (result.status()) {
            case 400 -> throw HttpError.badRequest(message.isBlank() ? "Pièce invalide." : message);
            case 404 -> throw HttpError.notFound(message.isBlank() ? "Pièce introuvable." : message);
            case 409 -> throw HttpError.conflict(message.isBlank() ? "Cet envoi est clos : recommencez." : message);
            case 422 -> throw HttpError.unprocessable(message.isBlank() ? "Cette pièce est refusée." : message);
            default -> {
                LOG.warnf("Media identity documents returned HTTP %d", result.status());
                throw HttpError.unavailable(UNAVAILABLE);
            }
        }
    }
}

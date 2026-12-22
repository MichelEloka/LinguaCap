package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.enterprise.context.RequestScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.Response;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.ServiceClient;

/**
 * Pièces jointes de la messagerie (EVO-129) chez Médias (routes internes /v1/internal/media/message-files) : réservation
 * du dépôt, contrôle du fichier avec le jeton de son auteur, rattachement au message, adresses signées de 5 minutes avec
 * le jeton du lecteur, retrait avec le jeton de l'auteur. Suivi décide toujours qui peut quoi avant l'appel.
 */
@RequestScoped
class MessageFiles {
    private static final Logger LOG = Logger.getLogger(MessageFiles.class);
    static final String BASE = "/v1/internal/media/message-files";
    /** Fichiers joints à un message, au plus. */
    static final int PER_MESSAGE = 5;

    @Inject ServiceClient services;
    @Inject Actor actor;

    @ConfigProperty(name = "lingua.services.media") String mediaUrl;

    /** Pièce jointe vue par Suivi : fichier, nom affiché, type, taille, genre (image, pdf, audio, document). */
    record Attachment(UUID id, String name, String mimeType, long size, String kind) {}

    record Upload(UUID id, String uploadUrl, long maxBytes, String mimeType, String expiresAt) {}

    record Link(UUID id, String url, String expiresAt) {}

    Upload reserve(UUID ownerId, String fileName, String mimeType, long size) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("ownerId", ownerId);
        body.put("fileName", fileName == null ? "" : fileName);
        body.put("mimeType", mimeType == null ? "" : mimeType);
        body.put("size", size);
        JsonNode reservation = checked(services.exchange(mediaUrl, BASE, "POST", ownerId, body, actor.token(), "", false, ""));
        return new Upload(uuid(reservation, "id"), reservation.path("uploadUrl").asText(null), reservation.path("maxBytes").asLong(),
                reservation.path("mimeType").asText(null), reservation.path("expiresAt").asText(null));
    }

    Attachment finalize(UUID ownerId, UUID fileId) {
        JsonNode file = checked(services.exchange(mediaUrl, BASE + "/" + fileId + "/finalize", "POST", ownerId,
                Map.of("ownerId", ownerId), actor.token(), "", false, ""));
        return attachment(file);
    }

    /** Rattache les fichiers de l'auteur à son message (ref : identifiant d'envoi), dans l'ordre demandé. */
    List<Attachment> attach(UUID ownerId, List<UUID> fileIds, UUID ref) {
        if (fileIds.isEmpty()) return List.of();
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("ownerId", ownerId);
        body.put("ids", fileIds);
        body.put("ref", ref);
        JsonNode result = checked(services.exchange(mediaUrl, BASE + "/attach", "POST", ownerId, body, "", "", false, ""));
        List<Attachment> files = new ArrayList<>();
        for (JsonNode file : result.path("files")) files.add(attachment(file));
        return files;
    }

    /** Adresses signées pour le lecteur appelant (son jeton relayé). */
    List<Link> links(UUID readerId, Collection<UUID> fileIds) {
        if (fileIds.isEmpty()) return List.of();
        JsonNode result = checked(services.exchange(mediaUrl, BASE + "/read-urls", "POST", readerId,
                Map.of("ids", List.copyOf(fileIds)), actor.token(), "", false, ""));
        List<Link> links = new ArrayList<>();
        for (JsonNode link : result.path("links")) {
            links.add(new Link(uuid(link, "id"), link.path("url").asText(""), link.path("expiresAt").asText(null)));
        }
        return links;
    }

    /** Retire les fichiers de cet auteur (message supprimé) ; un échec est journalisé, la suppression du message reste. */
    void remove(UUID ownerId, Collection<UUID> fileIds) {
        if (fileIds.isEmpty()) return;
        try {
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("ownerId", ownerId);
            body.put("ids", List.copyOf(fileIds));
            ServiceClient.Result result = services.exchange(mediaUrl, BASE + "/remove", "POST", ownerId, body, actor.token(), "",
                    false, "");
            if (result.status() >= 400) LOG.warnf("Message files not removed (HTTP %d)", result.status());
        } catch (RuntimeException error) {
            LOG.warn("Message files not removed");
        }
    }

    private static Attachment attachment(JsonNode file) {
        return new Attachment(uuid(file, "id"), file.path("fileName").asText("Fichier joint"), file.path("mimeType").asText(""),
                file.path("size").asLong(), file.path("kind").asText("document"));
    }

    private static UUID uuid(JsonNode node, String field) {
        UUID id = ExchangeRules.uuidOrNull(node.path(field).asText(null));
        if (id == null) throw HttpError.unavailable("Les pièces jointes sont momentanément indisponibles.");
        return id;
    }

    /** Erreur de Médias (400, 404, 409, 422) relayée telle quelle ; indisponibilité sinon. */
    private static JsonNode checked(ServiceClient.Result result) {
        if (result.status() >= 400) {
            if (result.status() == 400 || result.status() == 404 || result.status() == 409 || result.status() == 422) {
                throw new WebApplicationException(Response.status(result.status()).entity(result.body()).build());
            }
            throw HttpError.unavailable("Les pièces jointes sont momentanément indisponibles.");
        }
        if (result.body() == null) throw HttpError.unavailable("Les pièces jointes sont momentanément indisponibles.");
        return result.body();
    }
}

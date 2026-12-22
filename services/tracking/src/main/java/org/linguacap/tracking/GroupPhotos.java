package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.enterprise.context.RequestScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.Response;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.ServiceClient;

/**
 * Image d'un groupe (EVO-129), tenue par Médias comme le logo d'une école : la photo déposée par la route des photos de
 * profil (sans devenir celle du compte) est contrôlée et attribuée au groupe par la route interne de Médias, avec le
 * jeton de l'appelant relayé (les fichiers remplacés sont effacés avec lui). Suivi ne garde que son adresse publique.
 */
@RequestScoped
class GroupPhotos {
    @Inject ServiceClient services;
    @Inject Actor actor;

    @ConfigProperty(name = "lingua.services.media") String mediaUrl;

    /** Adresse publique de l'image attribuée au groupe, ou null (image retirée). Erreurs de Médias relayées (404, 409). */
    String attach(UUID uploaderId, UUID groupId, UUID photoId) {
        Map<String, Object> body = new HashMap<>();
        body.put("ownerId", uploaderId);
        body.put("photoId", photoId);
        ServiceClient.Result result = services.exchange(mediaUrl, "/v1/internal/media/profile-photos/group-images/" + groupId,
                "PUT", uploaderId, body, actor.token(), "", false, "");
        if (result.status() >= 400) {
            if (result.status() == 404 || result.status() == 409 || result.status() == 400) {
                throw new WebApplicationException(Response.status(result.status()).entity(result.body()).build());
            }
            throw HttpError.unavailable("L’image du groupe ne peut pas être enregistrée pour le moment.");
        }
        JsonNode photo = result.body() == null ? null : result.body().path("photo");
        if (photo == null || photo.isNull() || photo.isMissingNode()) return null;
        String url = photo.path("url").asText("");
        return url.isBlank() || url.length() > 2048 ? null : url;
    }
}

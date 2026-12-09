package org.linguacap.identity;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;
import org.linguacap.common.ServiceClient;

/**
 * Photos de profil chez Médias (EVO-015) : Médias vérifie que la photo appartient au compte et qu'elle a été
 * contrôlée et réencodée, l'associe au profil et retire les précédentes. Le jeton de l'utilisateur, lorsque la
 * passerelle le transmet, est relayé pour que Médias efface aussitôt les fichiers retirés (politiques Storage).
 */
@ApplicationScoped
class ProfilePhotos {
    private static final Logger LOG = Logger.getLogger(ProfilePhotos.class);
    private static final String CURRENT = "/v1/internal/media/profile-photos/current";

    @Inject ServiceClient services;
    @ConfigProperty(name = "lingua.services.media") String media;

    /** Fixe la photo associée au profil d'un compte (photoId null : aucune) et renvoie son adresse publique. */
    String setCurrent(UUID callerId, UUID ownerId, UUID photoId, String token, String requestId) {
        Map<String, Object> body = new HashMap<>();
        body.put("ownerId", ownerId.toString());
        body.put("photoId", photoId == null ? null : photoId.toString());
        ServiceClient.Result result = services.exchange(media, CURRENT, "PUT", callerId, body,
                token == null ? "" : token, "", false, requestId);
        if (result.status() == 404) throw HttpError.notFound("Photo introuvable : déposez-la de nouveau.");
        if (result.status() == 409) {
            String message = result.body().path("message").asText("");
            throw HttpError.conflict(message.isBlank() ? "Cette photo n’est pas disponible." : message);
        }
        if (result.status() != 200) {
            LOG.warnf("Media profile photo update returned HTTP %d", result.status());
            throw HttpError.unavailable("La photo ne peut pas être modifiée pour le moment : réessayez dans un instant.");
        }
        if (photoId == null) return null;
        var photo = result.body().path("photo");
        String url = photo.path("url").asText("");
        if (!photoId.toString().equals(photo.path("id").asText()) || !"available".equals(photo.path("status").asText())
                || !AccountRules.validPhotoUrl(url)) {
            LOG.warn("Media returned an unexpected profile photo");
            throw HttpError.unavailable("La photo ne peut pas être modifiée pour le moment : réessayez dans un instant.");
        }
        return url;
    }
}

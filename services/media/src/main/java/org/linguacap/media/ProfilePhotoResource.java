package org.linguacap.media;

import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.util.UUID;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;

/**
 * Photo de profil (EVO-015), pour tous les comptes. Médias réserve deux noms aléatoires, le navigateur dépose
 * l'original (JPEG ou PNG de 512 Ko au plus) dans l'espace public linguacap-avatars, puis Médias le contrôle par ses
 * octets, le réencode en JPEG 256 × 256 sans métadonnées sous l'autre nom et efface l'original. Identités associe
 * ensuite la photo au profil par la route interne (ProfilePhotoInternalResource) : l'adresse publique n'est donnée
 * qu'à ceux qui voient déjà le profil. Les fichiers remplacés, retirés, refusés ou jamais associés sont effacés avec
 * le jeton disponible (politiques Storage), au moment du changement ou lors d'un dépôt suivant.
 */
@Path("/v1/media/profile-photo")
@Produces(MediaType.APPLICATION_JSON)
public class ProfilePhotoResource {
    @Inject Actor actor;
    @Inject StorageSigner storage;
    @Inject ProfilePhotoStore store;
    @Inject ProfilePhotoFiles files;

    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    public Response reserve(PhotoRequest request) {
        UUID ownerId = actor.id();
        String token = requireToken();
        if (request == null) throw HttpError.badRequest("Décrivez la photo à déposer.");
        String refusal = MediaRules.photoReservationRefusal(request.mimeType(), request.size());
        if (refusal != null) throw HttpError.badRequest(refusal);
        files.purge(token);
        ProfilePhotoStore.Photo photo = store.reserve(ownerId, request.mimeType(), request.size());
        return Response.status(Response.Status.CREATED).entity(new Reservation(photo.id(),
                storage.uploadUrl(ProfilePhotoStore.BUCKET, photo.uploadPath()), MediaRules.PHOTO_MAX_BYTES,
                photo.expiresAt().toString())).build();
    }

    /**
     * Contrôle et réencode la photo reçue. Rejouer la finalisation d'une photo disponible renvoie le même résultat ;
     * une photo refusée l'est avec sa raison (422), son fichier effacé.
     */
    @POST
    @Path("/{id}/finalize")
    @Consumes(MediaType.APPLICATION_JSON)
    public PhotoView finalize(@PathParam("id") UUID id) {
        UUID ownerId = actor.id();
        String token = requireToken();
        ProfilePhotoStore.Photo photo = store.find(id);
        if (!ownerId.equals(photo.ownerId())) throw HttpError.notFound("Photo introuvable.");
        if ("available".equals(photo.status())) return view(photo);
        if (!"pending".equals(photo.status())) {
            throw HttpError.conflict((photo.reason() == null ? "Cet envoi est clos." : photo.reason())
                    + " Choisissez de nouveau votre photo.");
        }
        if (photo.expired()) {
            storage.delete(ProfilePhotoStore.BUCKET, photo.uploadPath(), token);
            store.close(id, "removed", "Envoi non finalisé dans les " + ProfilePhotoStore.UPLOAD_MINUTES + " minutes.");
            throw HttpError.conflict("L’envoi de la photo a expiré : recommencez.");
        }
        byte[] original = storage.download(ProfilePhotoStore.BUCKET, photo.uploadPath(), token, MediaRules.PHOTO_MAX_BYTES);
        if (original == null) {
            // Finalisation simultanée déjà aboutie (l'original est alors effacé), ou fichier jamais reçu.
            ProfilePhotoStore.Photo latest = store.find(id);
            if ("available".equals(latest.status())) return view(latest);
            throw HttpError.conflict("La photo n’a pas été reçue en entier : relancez l’envoi.");
        }
        String refusal = MediaRules.photoRefusal(photo.mimeType(), photo.declaredSize(), original);
        byte[] encoded = null;
        if (refusal == null) {
            try {
                encoded = PhotoEncoder.encode(original, photo.mimeType());
            } catch (PhotoEncoder.Refused error) {
                refusal = error.getMessage();
            }
        }
        if (refusal != null) {
            storage.delete(ProfilePhotoStore.BUCKET, photo.uploadPath(), token);
            store.close(id, "rejected", refusal);
            throw HttpError.unprocessable(refusal);
        }
        storage.upload(ProfilePhotoStore.BUCKET, photo.objectPath(), encoded, "image/jpeg", token);
        // L'original (métadonnées comprises) n'est plus utile : effacé tant que le dépôt est en attente.
        storage.delete(ProfilePhotoStore.BUCKET, photo.uploadPath(), token);
        ProfilePhotoStore.Photo available = store.accept(id, encoded.length);
        if (available == null) available = store.find(id);
        if (!"available".equals(available.status())) throw HttpError.conflict("L’envoi de la photo a expiré : recommencez.");
        return view(available);
    }

    private String requireToken() {
        String token = actor.token();
        if (token.isEmpty()) throw HttpError.unauthorized("Le jeton de l’utilisateur est requis.");
        return token;
    }

    private PhotoView view(ProfilePhotoStore.Photo photo) {
        return new PhotoView(photo.id(), photo.status(), files.url(photo));
    }

    public record PhotoRequest(String mimeType, long size) {}

    public record Reservation(UUID id, String uploadUrl, long maxBytes, String expiresAt) {}

    public record PhotoView(UUID id, String status, String url) {}
}

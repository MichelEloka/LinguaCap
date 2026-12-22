package org.linguacap.media;

import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.util.UUID;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;

/**
 * Photos de profil en routes internes pour Identités (non exposées par la passerelle) : Identités contrôle les droits
 * de l'appelant (le titulaire du profil, ou l'administration pour un retrait) ; Médias vérifie que la photo appartient
 * au compte et qu'elle est disponible, tient la photo associée et retire les autres.
 */
@Path("/v1/internal/media/profile-photos")
@Produces(MediaType.APPLICATION_JSON)
public class ProfilePhotoInternalResource {
    @Inject Actor actor;
    @Inject ProfilePhotoStore store;
    @Inject ProfilePhotoFiles files;

    /** Photo d'un compte : propriétaire, état et adresse publique (404 pour la photo d'un autre compte). */
    @GET
    @Path("/{id}")
    public InternalPhoto photo(@PathParam("id") UUID id, @QueryParam("ownerId") UUID ownerId) {
        actor.id();
        if (ownerId == null) throw HttpError.badRequest("Propriétaire de la photo requis.");
        ProfilePhotoStore.Photo photo = store.find(id);
        if (!ownerId.equals(photo.ownerId())) throw HttpError.notFound("Photo introuvable.");
        return internal(photo);
    }

    /**
     * Fixe la photo associée au profil d'un compte (photoId null : aucune). La photo doit appartenir au compte et être
     * disponible (404, 409) ; les autres photos du compte sont retirées et leurs fichiers effacés avec le jeton relayé
     * par Identités, à défaut lors d'un prochain dépôt. Rejouer le même choix ne change rien.
     */
    @PUT
    @Path("/current")
    @Consumes(MediaType.APPLICATION_JSON)
    public CurrentPhoto current(CurrentRequest request) {
        actor.id();
        if (request == null || request.ownerId() == null) throw HttpError.badRequest("Propriétaire de la photo requis.");
        ProfilePhotoStore.Change change = store.setCurrent(request.ownerId(), request.photoId());
        String token = actor.token();
        if (!token.isEmpty()) {
            files.erase(change.removed(), token);
            files.purge(token);
        }
        return new CurrentPhoto(change.current() == null ? null : internal(change.current()));
    }

    /**
     * Logo d'une école (EVO-098), demandé par Identités après ses contrôles (professeur principal ou administration) :
     * ownerId a déposé la photo (par la route de la photo de profil, sans l'associer à son profil), schoolId la reçoit.
     * photoId null : l'école n'a plus de logo. Les fichiers remplacés sont effacés avec le jeton relayé, à défaut lors
     * d'un prochain dépôt.
     */
    @PUT
    @Path("/school-logos/{schoolId}")
    @Consumes(MediaType.APPLICATION_JSON)
    public CurrentPhoto schoolLogo(@PathParam("schoolId") UUID schoolId, CurrentRequest request) {
        actor.id();
        if (request == null || request.ownerId() == null) throw HttpError.badRequest("Auteur du logo requis.");
        ProfilePhotoStore.Change change = store.setSchoolLogo(request.ownerId(), schoolId, request.photoId());
        String token = actor.token();
        if (!token.isEmpty()) {
            files.erase(change.removed(), token);
            files.purge(token);
        }
        return new CurrentPhoto(change.current() == null ? null : internal(change.current()));
    }

    /**
     * Image d'un groupe de discussion (EVO-129), demandée par Suivi après ses contrôles (propriétaire ou administrateur du
     * groupe) : même règle que le logo d'une école (la photo déposée devient celle du groupe, l'ancienne est retirée et
     * ses fichiers effacés avec le jeton relayé). photoId null : le groupe n'a plus d'image.
     */
    @PUT
    @Path("/group-images/{groupId}")
    @Consumes(MediaType.APPLICATION_JSON)
    public CurrentPhoto groupImage(@PathParam("groupId") UUID groupId, CurrentRequest request) {
        actor.id();
        if (request == null || request.ownerId() == null) throw HttpError.badRequest("Auteur de l’image requis.");
        ProfilePhotoStore.Change change = store.setSchoolLogo(request.ownerId(), groupId, request.photoId());
        String token = actor.token();
        if (!token.isEmpty()) {
            files.erase(change.removed(), token);
            files.purge(token);
        }
        return new CurrentPhoto(change.current() == null ? null : internal(change.current()));
    }

    private InternalPhoto internal(ProfilePhotoStore.Photo photo) {
        return new InternalPhoto(photo.id(), photo.ownerId(), photo.status(), photo.attached(), files.url(photo));
    }

    public record CurrentRequest(UUID ownerId, UUID photoId) {}

    public record InternalPhoto(UUID id, UUID ownerId, String status, boolean attached, String url) {}

    public record CurrentPhoto(InternalPhoto photo) {}
}

package org.linguacap.media;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.UUID;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;

/**
 * Fichiers des ressources du professeur en routes internes pour Apprentissage (non exposées par la passerelle).
 * Apprentissage vérifie qu'un fichier appartient au professeur avant de l'associer à une ressource, puis décide qui
 * lit la ressource (son professeur, l'administration, un élève qui l'a dans son parcours ou une proposition ouverte) ;
 * Médias pose alors une autorisation de 60 secondes au nom du lecteur et signe une adresse de 300 secondes avec son
 * jeton : la politique Storage ne laisse lire le fichier qu'à ce lecteur, et seulement s'il est disponible.
 */
@Path("/v1/internal/media/resource-files")
@Produces(MediaType.APPLICATION_JSON)
public class ResourceFileInternalResource {
    /** Une séance ou une liste de propositions affiche quelques ressources ; la bibliothèque d'un professeur 200. */
    static final int MAX_READS = 50;

    @Inject Actor actor;
    @Inject StorageSigner storage;
    @Inject ResourceFileStore store;

    /** Fichier d'un professeur : genre, état, type, taille, dimensions (404 pour le fichier d'un autre compte). */
    @GET
    @Path("/{id}")
    public InternalFile file(@PathParam("id") UUID id, @QueryParam("ownerId") UUID ownerId) {
        actor.id();
        if (ownerId == null) throw HttpError.badRequest("Propriétaire du fichier requis.");
        ResourceFileStore.TeacherFile file = store.find(id);
        if (!ownerId.equals(file.ownerId())) throw HttpError.notFound("Fichier introuvable.");
        return internal(file);
    }

    /**
     * Adresses de lecture des fichiers disponibles parmi ceux demandés (les autres sont omis), pour le lecteur dont
     * Apprentissage a vérifié les droits ; le jeton relayé doit être le sien. Chaque lecture renouvelle les adresses.
     */
    @POST
    @Path("/read-urls")
    @Consumes(MediaType.APPLICATION_JSON)
    public List<ReadUrl> readUrls(Ids request) {
        UUID readerId = actor.id();
        String token = actor.token();
        if (token.isEmpty()) throw HttpError.unauthorized("Le jeton du lecteur est requis.");
        if (request == null || request.ids() == null || request.ids().isEmpty() || request.ids().size() > MAX_READS
                || request.ids().contains(null)) {
            throw HttpError.badRequest("Liste de fichiers invalide.");
        }
        List<ResourceFileStore.TeacherFile> files = store.available(List.copyOf(new LinkedHashSet<>(request.ids())));
        if (files.isEmpty()) return List.of();
        store.grant(readerId, files.stream().map(ResourceFileStore.TeacherFile::id).toList());
        // Échéance annoncée prise avant la signature : elle ne dépasse jamais celle de l'adresse.
        String expiresAt = Instant.now().plusSeconds(StorageSigner.SIGNED_SECONDS).toString();
        List<ReadUrl> urls = files.stream().map(file -> new ReadUrl(file.id(), file.kind(), file.servedMime(),
                file.size(), file.width(), file.height(),
                storage.sign(ResourceFileStore.BUCKET, file.objectPath(), token), expiresAt)).toList();
        store.purgeExpiredGrants();
        return urls;
    }

    /**
     * École des fichiers d'une ressource (EVO-126) { fileIds (50 au plus), schoolId | null } → { updated } : Apprentissage
     * l'appelle au partage, au retrait du partage, à la création et à la modification d'une ressource d'école. Un fichier
     * d'école reste lisible par les professeurs de l'école et n'est plus effacé avec son auteur.
     */
    @POST
    @Path("/school")
    @Consumes(MediaType.APPLICATION_JSON)
    public SchoolMarked school(SchoolFiles request) {
        actor.id();
        if (request == null || request.fileIds() == null || request.fileIds().size() > MAX_READS
                || request.fileIds().contains(null)) {
            throw HttpError.badRequest("Liste de fichiers invalide.");
        }
        return new SchoolMarked(store.markSchool(List.copyOf(new LinkedHashSet<>(request.fileIds())), request.schoolId()));
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record SchoolFiles(List<UUID> fileIds, UUID schoolId) {}

    public record SchoolMarked(int updated) {}

    private static InternalFile internal(ResourceFileStore.TeacherFile file) {
        boolean available = "available".equals(file.status());
        return new InternalFile(file.id(), file.ownerId(), file.kind(), file.status(), file.servedMime(), file.size(),
                available ? file.width() : null, available ? file.height() : null, file.createdAt().toString());
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Ids(List<UUID> ids) {}

    public record InternalFile(UUID id, UUID ownerId, String kind, String status, String mimeType, long size,
                               Integer width, Integer height, String createdAt) {}

    public record ReadUrl(UUID id, String kind, String mimeType, long size, Integer width, Integer height, String url,
                          String expiresAt) {}
}

package org.linguacap.media;

import com.fasterxml.jackson.annotation.JsonInclude;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;

/**
 * Fichiers des ressources du professeur (EVO-014), pour les professeurs et l'administration. Médias réserve un nom
 * aléatoire dans l'espace privé linguacap-resources, le navigateur y dépose le fichier avec le jeton de son auteur
 * (en-tête Content-Type égal au type renvoyé par la réservation), puis Médias le contrôle par ses octets :
 * <ul>
 *   <li>document PDF (10 Mo) et sons MP3, WAV ou M4A (15 Mo) : taille reçue, signature lue dans les premiers octets,
 *   marqueur %%EOF à la fin d'un PDF, type enregistré par Storage ; gardés tels quels ;</li>
 *   <li>images JPEG, PNG ou WebP (5 Mo) : réencodées sans métadonnées à 2 000 pixels de côté au plus sous un autre
 *   nom aléatoire (PhotoEncoder), l'original effacé.</li>
 * </ul>
 * Quotas : 500 Mo et 300 fichiers par professeur, 20 dépôts en attente, 100 dépôts par 24 heures (409). Apprentissage
 * associe ensuite le fichier à une ressource (route interne ResourceFileInternalResource) et décide qui le lit.
 */
@Path("/v1/media/resource-files")
@Produces(MediaType.APPLICATION_JSON)
public class ResourceFileResource {
    private static final Logger LOG = Logger.getLogger(ResourceFileResource.class);
    private static final Set<String> AUTHORS = Set.of("teacher", "admin");
    /** Une image réencodée à la fois par instance : la mémoire reste bornée (512 Mo par instance). */
    private static final Semaphore ENCODING = new Semaphore(1);
    private static final String BUCKET = ResourceFileStore.BUCKET;

    @Inject Actor actor;
    @Inject IdentityClient identities;
    @Inject StorageSigner storage;
    @Inject ResourceFileStore store;

    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    public Response reserve(FileRequest request) {
        UUID ownerId = actor.id();
        String token = requireToken();
        if (!AUTHORS.contains(identities.current(ownerId).path("role").asText())) {
            throw HttpError.forbidden("Les fichiers des ressources sont réservés aux professeurs et à l’administration.");
        }
        if (request == null) throw HttpError.badRequest("Décrivez le fichier à déposer.");
        String refusal = MediaRules.resourceReservationRefusal(request.mimeType(), request.size());
        if (refusal != null) throw HttpError.badRequest(refusal);
        String mimeType = MediaRules.resourceMime(request.mimeType());
        purge(ownerId, token);
        ResourceFileStore.TeacherFile file = store.reserve(ownerId, mimeType, request.size());
        return Response.status(Response.Status.CREATED).entity(new Reservation(file.id(),
                storage.uploadUrl(BUCKET, file.uploadPath()), MediaRules.resourceMaxBytes(file.kind()),
                file.expiresAt().toString(), file.declaredMime(), file.kind())).build();
    }

    /**
     * Contrôle le fichier reçu. Rejouer la finalisation d'un fichier disponible renvoie le même résultat ; un fichier
     * refusé l'est avec sa raison (422), son objet effacé ; un dépôt expiré ou clos répond 409.
     */
    @POST
    @Path("/{id}/finalize")
    @Consumes(MediaType.APPLICATION_JSON)
    public FileView finalize(@PathParam("id") UUID id) {
        UUID ownerId = actor.id();
        String token = requireToken();
        ResourceFileStore.TeacherFile file = store.find(id);
        if (!ownerId.equals(file.ownerId())) throw HttpError.notFound("Fichier introuvable.");
        if ("available".equals(file.status())) return view(file);
        if (!"pending".equals(file.status())) {
            throw HttpError.conflict((file.reason() == null ? "Cet envoi est clos." : file.reason())
                    + " Déposez de nouveau le fichier.");
        }
        if (file.expired()) {
            storage.delete(BUCKET, file.uploadPath(), token);
            store.close(id, "removed", "Envoi non finalisé dans les " + ResourceFileStore.UPLOAD_MINUTES + " minutes.");
            throw HttpError.conflict("L’envoi a expiré : déposez de nouveau le fichier.");
        }
        return file.image() ? finalizeImage(file, token) : finalizeAsIs(file, token);
    }

    /** Document PDF ou son : servi tel que déposé, après le contrôle de sa taille et de sa signature. */
    private FileView finalizeAsIs(ResourceFileStore.TeacherFile file, String token) {
        StorageSigner.Probe probe = storage.probe(BUCKET, file.uploadPath(), token);
        if (probe == null) throw HttpError.conflict("Le fichier n’a pas été reçu en entier : relancez l’envoi.");
        String refusal = MediaRules.resourceRefusal(file.declaredMime(), file.declaredSize(), probe.size(), probe.head(),
                probe.contentType());
        if (refusal == null && "document".equals(file.kind())) {
            long from = Math.max(0, probe.size() - MediaRules.PDF_TAIL_BYTES);
            byte[] tail = storage.range(BUCKET, file.uploadPath(), token, from, probe.size() - 1);
            if (tail == null) throw HttpError.conflict("Le fichier n’a pas été reçu en entier : relancez l’envoi.");
            if (!MediaRules.pdfComplete(tail)) {
                refusal = "Ce document PDF est incomplet ou endommagé : exportez-le de nouveau.";
            }
        }
        if (refusal != null) throw reject(file, refusal, token);
        return available(file.id(), store.accept(file.id(), file.declaredMime(), probe.size(), null, null));
    }

    /**
     * Image : l'original est relu en entier (5 Mo au plus), réencodé sans métadonnées sous le nom réservé au fichier
     * publié, puis effacé. L'image n'est disponible qu'une fois l'original effacé : une finalisation interrompue se
     * rejoue sans laisser l'original (et ses métadonnées) dans l'espace.
     */
    private FileView finalizeImage(ResourceFileStore.TeacherFile file, String token) {
        byte[] original = storage.download(BUCKET, file.uploadPath(), token, MediaRules.IMAGE_MAX_BYTES);
        if (original == null) {
            // Finalisation simultanée déjà aboutie (l'original est alors effacé), ou fichier jamais reçu.
            ResourceFileStore.TeacherFile latest = store.find(file.id());
            if ("available".equals(latest.status())) return view(latest);
            throw HttpError.conflict("L’image n’a pas été reçue en entier : relancez l’envoi.");
        }
        String refusal = MediaRules.resourceImageRefusal(file.declaredMime(), file.declaredSize(), original);
        PhotoEncoder.Encoded encoded = null;
        if (refusal == null) {
            try {
                encoded = encode(original, file.declaredMime());
            } catch (PhotoEncoder.Refused error) {
                refusal = error.getMessage();
            }
        }
        if (refusal != null) throw reject(file, refusal, token);
        String objectPath = ResourceFileStore.withExtension(file.objectPath(), encoded.mimeType());
        if (!objectPath.equals(file.objectPath())) store.retarget(file.id(), objectPath);
        storage.upload(BUCKET, objectPath, encoded.bytes(), encoded.mimeType(), token);
        if (!storage.delete(BUCKET, file.uploadPath(), token)) {
            throw HttpError.unavailable("L’image n’a pas pu être finalisée : réessayez dans un instant.");
        }
        return available(file.id(), store.accept(file.id(), encoded.mimeType(), encoded.bytes().length,
                encoded.width(), encoded.height()));
    }

    private static PhotoEncoder.Encoded encode(byte[] original, String mimeType) throws PhotoEncoder.Refused {
        boolean acquired;
        try {
            acquired = ENCODING.tryAcquire(8, TimeUnit.SECONDS);
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            acquired = false;
        }
        if (!acquired) {
            throw HttpError.unavailable("Plusieurs images sont en cours de traitement : réessayez dans un instant.");
        }
        try {
            return PhotoEncoder.encodeResource(original, mimeType);
        } finally {
            ENCODING.release();
        }
    }

    /** Résultat de l'acceptation ; si le dépôt a été clos entre-temps, son état réel (409 s'il n'est pas disponible). */
    private FileView available(UUID id, ResourceFileStore.TeacherFile accepted) {
        ResourceFileStore.TeacherFile file = accepted == null ? store.find(id) : accepted;
        if (!"available".equals(file.status())) throw HttpError.conflict("Cet envoi est clos : déposez de nouveau le fichier.");
        return view(file);
    }

    private WebApplicationException reject(ResourceFileStore.TeacherFile file, String refusal, String token) {
        storage.delete(BUCKET, file.uploadPath(), token);
        store.close(file.id(), "rejected", refusal);
        return HttpError.unprocessable(refusal);
    }

    /** Efface un lot de fichiers refusés ou abandonnés du professeur ; un échec est repris au dépôt suivant. */
    private void purge(UUID ownerId, String token) {
        try {
            List<ResourceFileStore.TeacherFile> files = store.purgeable(ownerId);
            if (files.isEmpty()) return;
            Set<String> paths = new LinkedHashSet<>();
            List<UUID> ids = new ArrayList<>();
            for (ResourceFileStore.TeacherFile file : files) {
                paths.add(file.uploadPath());
                paths.add(file.objectPath());
                ids.add(file.id());
            }
            if (storage.deleteAll(BUCKET, List.copyOf(paths), token)) store.deleted(ids);
        } catch (RuntimeException error) {
            LOG.warn("Teacher file purge postponed");
        }
    }

    private String requireToken() {
        String token = actor.token();
        if (token.isEmpty()) throw HttpError.unauthorized("Le jeton de l’utilisateur est requis.");
        return token;
    }

    static FileView view(ResourceFileStore.TeacherFile file) {
        boolean available = "available".equals(file.status());
        return new FileView(file.id(), file.status(), file.kind(), file.servedMime(), file.size(),
                available ? file.width() : null, available ? file.height() : null);
    }

    public record FileRequest(String mimeType, long size) {}

    /** mimeType : type canonique à donner en Content-Type du dépôt (ex. audio/mp4 pour un fichier .m4a). */
    public record Reservation(UUID id, String uploadUrl, long maxBytes, String expiresAt, String mimeType, String kind) {}

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record FileView(UUID id, String status, String kind, String mimeType, long size, Integer width,
                           Integer height) {}
}

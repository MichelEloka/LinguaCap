package org.linguacap.media;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;

/**
 * Pièces jointes de la messagerie (EVO-129) en routes internes pour Suivi (secret interne, jamais exposées par la
 * passerelle). Suivi contrôle l'appelant (auteur d'un message, participant d'une conversation) ; Médias réserve le dépôt
 * dans l'espace privé, contrôle le fichier par ses octets avec le jeton de l'auteur, le rattache à son message, signe
 * des adresses de 5 minutes avec le jeton du lecteur et retire les fichiers (avec le jeton de leur auteur).
 */
@Path("/v1/internal/media/message-files")
@Produces(MediaType.APPLICATION_JSON)
public class MessageFileInternalResource {
    @Inject Actor actor;
    @Inject StorageSigner storage;
    @Inject MessageFileStore store;

    /** Réserve le dépôt d'un fichier (201) : adresse de dépôt direct du navigateur, valable 30 minutes. */
    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    public Response reserve(ReserveRequest request) {
        actor.id();
        if (request == null || request.ownerId() == null) throw HttpError.badRequest("Décrivez le fichier à joindre.");
        String refusal = MessageFileRules.reservationRefusal(request.mimeType(), request.size());
        if (refusal != null) throw HttpError.badRequest(refusal);
        String mime = MessageFileRules.mime(request.mimeType());
        // Dépôts abandonnés et fichiers jamais joints de cet auteur : retirés au passage, avec son jeton.
        String token = actor.token();
        if (!token.isEmpty()) erase(request.ownerId(), store.remove(request.ownerId(), List.of()), token);
        MessageFileStore.MessageFile file = store.reserve(request.ownerId(), request.fileName(), mime, request.size());
        return Response.status(Response.Status.CREATED).entity(new Reservation(file.id(),
                storage.uploadUrl(MessageFileStore.BUCKET, file.uploadPath()), MessageFileRules.MAX_BYTES, mime,
                file.expiresAt().toString())).build();
    }

    /**
     * Contrôle le fichier déposé, lu avec le jeton de son auteur relayé par Suivi : taille, type réel lu dans les octets,
     * fin d'un PDF. Rejouée sur un fichier disponible, renvoie le même résultat ; refusé : 422 avec la raison, fichier
     * effacé.
     */
    @POST
    @Path("/{id}/finalize")
    @Consumes(MediaType.APPLICATION_JSON)
    public InternalFile finalize(@PathParam("id") UUID id, OwnerRequest request) {
        actor.id();
        String token = actor.token();
        if (token.isEmpty()) throw HttpError.unauthorized("Le jeton de l’utilisateur est requis.");
        if (request == null || request.ownerId() == null) throw HttpError.badRequest("Auteur du fichier requis.");
        MessageFileStore.MessageFile file = store.find(id);
        if (!request.ownerId().equals(file.ownerId())) throw HttpError.notFound("Fichier introuvable.");
        if ("available".equals(file.status())) return internal(file);
        if (!"pending".equals(file.status())) {
            throw HttpError.conflict((file.reason() == null ? "Cet envoi est clos." : file.reason()) + " Choisissez de nouveau le fichier.");
        }
        if (file.expired()) {
            storage.delete(MessageFileStore.BUCKET, file.uploadPath(), token);
            store.close(id, "removed", "Envoi non finalisé dans les " + MessageFileStore.UPLOAD_MINUTES + " minutes.");
            throw HttpError.conflict("L’envoi du fichier a expiré : recommencez.");
        }
        StorageSigner.Probe probe = storage.probe(MessageFileStore.BUCKET, file.uploadPath(), token);
        if (probe == null || probe.size() < 0) {
            MessageFileStore.MessageFile latest = store.find(id);
            if ("available".equals(latest.status())) return internal(latest);
            throw HttpError.conflict("Le fichier n’a pas été reçu en entier : relancez l’envoi.");
        }
        long size = probe.size();
        byte[] head = size <= 0 ? new byte[0] : storage.range(MessageFileStore.BUCKET, file.uploadPath(), token, 0,
                Math.min(size, MessageFileRules.HEAD_BYTES) - 1);
        byte[] tail = "application/pdf".equals(file.declaredMime()) && size > 0
                ? storage.range(MessageFileStore.BUCKET, file.uploadPath(), token, Math.max(0, size - 1024), size - 1) : null;
        String refusal = MessageFileRules.refusal(file.declaredMime(), file.declaredSize(), size, head, tail);
        if (refusal != null) {
            storage.delete(MessageFileStore.BUCKET, file.uploadPath(), token);
            store.close(id, "rejected", refusal);
            throw HttpError.unprocessable(refusal);
        }
        MessageFileStore.MessageFile accepted = store.accept(id, file.declaredMime(), size);
        if (accepted == null) accepted = store.find(id);
        if (!"available".equals(accepted.status())) throw HttpError.conflict("L’envoi du fichier a expiré : recommencez.");
        return internal(accepted);
    }

    /** Rattache des fichiers de l'auteur à un message (ref : son identifiant d'envoi) ; 409 s'ils ne sont pas prêts. */
    @POST
    @Path("/attach")
    @Consumes(MediaType.APPLICATION_JSON)
    public FileList attach(AttachRequest request) {
        actor.id();
        if (request == null || request.ownerId() == null || request.ref() == null || request.ids() == null
                || request.ids().isEmpty() || request.ids().size() > 5 || request.ids().contains(null)) {
            throw HttpError.badRequest("Liste de fichiers invalide.");
        }
        List<InternalFile> files = new ArrayList<>();
        for (MessageFileStore.MessageFile file : store.attach(request.ownerId(), request.ids(), request.ref())) files.add(internal(file));
        return new FileList(files);
    }

    /**
     * Adresses signées de 5 minutes pour le lecteur appelant (Suivi a vérifié qu'il lit la conversation) ; le jeton
     * relayé doit être le sien. Un fichier qui n'est plus disponible est omis.
     */
    @POST
    @Path("/read-urls")
    @Consumes(MediaType.APPLICATION_JSON)
    public LinkList readUrls(IdsRequest request) {
        UUID readerId = actor.id();
        String token = actor.token();
        if (token.isEmpty()) throw HttpError.unauthorized("Le jeton du lecteur est requis.");
        if (request == null || request.ids() == null || request.ids().size() > MessageFileStore.BATCH || request.ids().contains(null)) {
            throw HttpError.badRequest("Liste de fichiers invalide.");
        }
        List<MessageFileStore.MessageFile> files = store.findAll(request.ids()).stream()
                .filter(file -> "available".equals(file.status()) && file.attachRef() != null).toList();
        store.grant(readerId, files.stream().map(MessageFileStore.MessageFile::id).toList());
        String expiresAt = Instant.now().plusSeconds(MessageFileStore.READ_SECONDS).toString();
        List<Link> links = new ArrayList<>();
        for (MessageFileStore.MessageFile file : files) {
            links.add(new Link(file.id(), storage.sign(MessageFileStore.BUCKET, file.uploadPath(), token, MessageFileStore.READ_SECONDS),
                    expiresAt));
        }
        return new LinkList(links);
    }

    /**
     * Retire des fichiers de cet auteur (message supprimé) et efface leurs objets avec son jeton relayé ; les fichiers d'un
     * autre auteur sont ignorés. Rejouée, sans effet.
     */
    @POST
    @Path("/remove")
    @Consumes(MediaType.APPLICATION_JSON)
    public Removed remove(RemoveRequest request) {
        actor.id();
        if (request == null || request.ownerId() == null || request.ids() == null || request.ids().size() > MessageFileStore.BATCH
                || request.ids().contains(null)) {
            throw HttpError.badRequest("Liste de fichiers invalide.");
        }
        List<String> paths = store.remove(request.ownerId(), request.ids());
        String token = actor.token();
        if (!token.isEmpty()) erase(request.ownerId(), paths, token);
        return new Removed(request.ids().size());
    }

    /** Efface des objets retirés avec le jeton de leur auteur (politique Storage) ; un échec attend l'effacement suivant. */
    private void erase(UUID ownerId, List<String> paths, String token) {
        if (paths.isEmpty()) return;
        if (storage.deleteAll(MessageFileStore.BUCKET, paths, token)) store.erased(ownerId, paths);
    }

    private static InternalFile internal(MessageFileStore.MessageFile file) {
        return new InternalFile(file.id(), file.ownerId(), file.status(), file.fileName(), file.servedMime(), file.size(),
                file.kind(), file.attachRef());
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record ReserveRequest(UUID ownerId, String fileName, String mimeType, long size) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record OwnerRequest(UUID ownerId) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AttachRequest(UUID ownerId, List<UUID> ids, UUID ref) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record IdsRequest(List<UUID> ids) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record RemoveRequest(UUID ownerId, List<UUID> ids) {}

    public record Reservation(UUID id, String uploadUrl, long maxBytes, String mimeType, String expiresAt) {}

    /** kind : image, pdf, audio ou document ; attachRef : message auquel le fichier est joint (null avant l'envoi). */
    public record InternalFile(UUID id, UUID ownerId, String status, String fileName, String mimeType, long size, String kind,
                               UUID attachRef) {}

    public record FileList(List<InternalFile> files) {}

    public record Link(UUID id, String url, String expiresAt) {}

    public record LinkList(List<Link> links) {}

    public record Removed(int count) {}
}

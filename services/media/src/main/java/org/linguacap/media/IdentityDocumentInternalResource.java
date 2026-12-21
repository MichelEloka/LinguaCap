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
import java.util.List;
import java.util.UUID;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;

/**
 * Pièces d'identité des suiveurs (EVO-102) en routes internes pour Identités (secret interne, jamais exposées par la
 * passerelle). Identités contrôle l'appelant (un suiveur pour le dépôt, un administrateur qui a le droit
 * « identities.verify » pour la lecture) et tient la décision ; Médias réserve le dépôt dans l'espace privé, contrôle
 * la pièce par ses octets avec le jeton du suiveur, signe une adresse de 60 secondes avec le jeton de l'administrateur
 * et rend les fichiers à effacer, qu'Identités efface avec sa clé d'administration.
 */
@Path("/v1/internal/media/identity-documents")
@Produces(MediaType.APPLICATION_JSON)
public class IdentityDocumentInternalResource {
    @Inject Actor actor;
    @Inject StorageSigner storage;
    @Inject IdentityDocumentStore store;

    /** Réserve le dépôt d'une pièce (201) : adresse de dépôt direct du navigateur, valable 30 minutes. */
    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    public Response reserve(DocumentRequest request) {
        actor.id();
        if (request == null || request.ownerId() == null) throw HttpError.badRequest("Décrivez la pièce à déposer.");
        String refusal = MediaRules.identityReservationRefusal(request.mimeType(), request.size());
        if (refusal != null) throw HttpError.badRequest(refusal);
        String purpose = request.purpose() == null ? IdentityDocumentStore.IDENTITY : request.purpose();
        if (!IdentityDocumentStore.PURPOSES.contains(purpose)) throw HttpError.badRequest("Usage de la pièce inconnu.");
        IdentityDocumentStore.Document document = store.reserve(request.ownerId(), request.mimeType(), request.size(),
                purpose);
        return Response.status(Response.Status.CREATED).entity(new Reservation(document.id(),
                storage.uploadUrl(IdentityDocumentStore.BUCKET, document.uploadPath()), MediaRules.IDENTITY_MAX_BYTES,
                document.expiresAt().toString())).build();
    }

    /**
     * Contrôle la pièce déposée, lue avec le jeton du suiveur relayé par Identités : type réel, taille, fin d'un PDF.
     * Rejouée sur une pièce reçue, la finalisation renvoie le même résultat ; une pièce refusée l'est avec sa raison
     * (422), son fichier effacé.
     */
    @POST
    @Path("/{id}/finalize")
    @Consumes(MediaType.APPLICATION_JSON)
    public InternalDocument finalize(@PathParam("id") UUID id, OwnerRequest request) {
        actor.id();
        String token = actor.token();
        if (token.isEmpty()) throw HttpError.unauthorized("Le jeton de l’utilisateur est requis.");
        if (request == null || request.ownerId() == null) throw HttpError.badRequest("Auteur de la pièce requis.");
        IdentityDocumentStore.Document document = store.find(id);
        if (!request.ownerId().equals(document.ownerId())) throw HttpError.notFound("Pièce introuvable.");
        if ("received".equals(document.status())) return internal(document);
        if (!"pending".equals(document.status())) {
            throw HttpError.conflict((document.reason() == null ? "Cet envoi est clos." : document.reason())
                    + " Choisissez de nouveau votre pièce.");
        }
        if (document.expired()) {
            storage.delete(IdentityDocumentStore.BUCKET, document.uploadPath(), token);
            store.close(id, "removed", "Envoi non finalisé dans les " + IdentityDocumentStore.UPLOAD_MINUTES + " minutes.");
            throw HttpError.conflict("L’envoi de la pièce a expiré : recommencez.");
        }
        byte[] file = storage.download(IdentityDocumentStore.BUCKET, document.uploadPath(), token,
                MediaRules.IDENTITY_MAX_BYTES);
        if (file == null) {
            IdentityDocumentStore.Document latest = store.find(id);
            if ("received".equals(latest.status())) return internal(latest);
            throw HttpError.conflict("La pièce n’a pas été reçue en entier : relancez l’envoi.");
        }
        String refusal = MediaRules.identityRefusal(document.declaredMime(), document.declaredSize(), file);
        if (refusal != null) {
            storage.delete(IdentityDocumentStore.BUCKET, document.uploadPath(), token);
            store.close(id, "rejected", refusal);
            throw HttpError.unprocessable(refusal);
        }
        IdentityDocumentStore.Document received = store.accept(id, document.declaredMime(), file.length);
        if (received == null) received = store.find(id);
        if (!"received".equals(received.status())) throw HttpError.conflict("L’envoi de la pièce a expiré : recommencez.");
        return internal(received);
    }

    /**
     * Adresse signée de 60 secondes pour l'administrateur appelant (Identités a vérifié son droit) ; le jeton relayé
     * doit être le sien. 404 si la pièce n'est plus disponible (décision prise, retirée, effacée).
     */
    @POST
    @Path("/{id}/read-url")
    @Consumes(MediaType.APPLICATION_JSON)
    public ReadUrl readUrl(@PathParam("id") UUID id) {
        UUID readerId = actor.id();
        String token = actor.token();
        if (token.isEmpty()) throw HttpError.unauthorized("Le jeton du lecteur est requis.");
        IdentityDocumentStore.Document document = store.find(id);
        if (!"received".equals(document.status())) throw HttpError.notFound("Cette pièce n’est plus disponible.");
        store.grant(readerId, id);
        // Échéance annoncée prise avant la signature : elle ne dépasse jamais celle de l'adresse.
        String expiresAt = Instant.now().plusSeconds(IdentityDocumentStore.READ_SECONDS).toString();
        String url = storage.sign(IdentityDocumentStore.BUCKET, document.uploadPath(), token,
                IdentityDocumentStore.READ_SECONDS);
        return new ReadUrl(url, expiresAt, document.mimeType());
    }

    /**
     * Retire les pièces demandées (et, si stale, les dépôts abandonnés et les pièces orphelines) et rend les fichiers
     * à effacer de Storage. Rejouée, la route rend de nouveau les fichiers pas encore effacés.
     */
    @POST
    @Path("/discard")
    @Consumes(MediaType.APPLICATION_JSON)
    public Discard discard(DiscardRequest request) {
        actor.id();
        List<UUID> ids = request == null || request.ids() == null ? List.of() : request.ids();
        if (ids.size() > IdentityDocumentStore.DISCARD_BATCH || ids.contains(null)) {
            throw HttpError.badRequest("Liste de pièces invalide.");
        }
        boolean stale = request != null && request.stale();
        List<StoredObject> objects = store.discard(ids, stale).stream()
                .map(item -> new StoredObject(item.id(), IdentityDocumentStore.BUCKET, item.path())).toList();
        return new Discard(objects);
    }

    /** Fichiers effacés de Storage par Identités. */
    @POST
    @Path("/erased")
    @Consumes(MediaType.APPLICATION_JSON)
    public Erased erased(DiscardRequest request) {
        actor.id();
        if (request == null || request.ids() == null || request.ids().isEmpty()
                || request.ids().size() > IdentityDocumentStore.DISCARD_BATCH || request.ids().contains(null)) {
            throw HttpError.badRequest("Liste de pièces invalide.");
        }
        return new Erased(store.erased(request.ids()));
    }

    private static InternalDocument internal(IdentityDocumentStore.Document document) {
        return new InternalDocument(document.id(), document.ownerId(), document.status(),
                document.mimeType() == null ? document.declaredMime() : document.mimeType(), document.size());
    }

    /** purpose : identity (pièce d'identité d'un suiveur, par défaut) ou certificate (scan d'un certificat, EVO-109). */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record DocumentRequest(UUID ownerId, String mimeType, long size, String purpose) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record OwnerRequest(UUID ownerId) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record DiscardRequest(List<UUID> ids, boolean stale) {}

    public record Reservation(UUID id, String uploadUrl, long maxBytes, String expiresAt) {}

    public record InternalDocument(UUID id, UUID ownerId, String status, String mimeType, long size) {}

    public record ReadUrl(String url, String expiresAt, String mimeType) {}

    public record StoredObject(UUID id, String bucket, String path) {}

    public record Discard(List<StoredObject> objects) {}

    public record Erased(int count) {}
}

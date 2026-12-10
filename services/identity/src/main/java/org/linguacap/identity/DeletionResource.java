package org.linguacap.identity;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.linguacap.common.HttpError;
import org.linguacap.identity.AdminUserResource.AdminDeletion;

/**
 * Suppression d'un compte (EVO-049) : demande du titulaire (14 jours de grâce, annulable), consultation et annulation,
 * permises en état restreint ; liste « Suppressions » de l'administration. Les routes de l'administration sur un
 * compte (programmer, annuler) sont dans {@link AdminUserResource}.
 */
@Path("/v1")
@Produces(MediaType.APPLICATION_JSON)
public class DeletionResource {
    @Inject Accounts accounts;
    @Inject DeletionStore store;
    @Inject Erasure erasure;

    /** Demande ouverte du titulaire : { deletion } (null sans demande). */
    @GET
    @Path("/me/deletion")
    public Map<String, Object> mine() {
        Account caller = accounts.currentAnyAccess();
        return wrap(store.mine(caller.id()));
    }

    /**
     * Demande la suppression de son compte : l'adresse du compte est ressaisie (400 si elle diffère) ; le mot de passe
     * est redemandé par Supabase dans le navigateur. 409 pour le dernier administrateur actif. Une demande déjà
     * ouverte est renvoyée telle quelle (201).
     */
    @POST
    @Path("/me/deletion")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response request(DeletionRequest request) {
        Account caller = accounts.currentAnyAccess();
        if (request == null) throw HttpError.badRequest("Ressaisissez l’adresse de votre compte.");
        erasure.scheduleBySelf(caller, request.confirmEmail(), accounts.requestId());
        accounts.forget();
        return Response.status(Response.Status.CREATED).entity(wrap(store.mine(caller.id()))).build();
    }

    /** Annule sa propre demande tant que l'exécution n'a pas commencé : { deletion: null }. */
    @POST
    @Path("/me/deletion/cancel")
    @Consumes(MediaType.APPLICATION_JSON)
    public Map<String, Object> cancel(JsonNode body) {
        requireObject(body);
        Account caller = accounts.currentAnyAccess();
        store.cancel(caller.id(), caller.id(), true, accounts.requestId());
        accounts.forget();
        return wrap(null);
    }

    /**
     * Liste « Suppressions » de l'administration : sans filtre, les demandes ouvertes (programmées, en attente, en
     * cours, en échec) et celles faites depuis 30 jours ; ?status= pour un seul statut.
     */
    @GET
    @Path("/admin/deletions")
    public Map<String, List<AdminDeletion>> list(@QueryParam("status") String status) {
        accounts.requireAdmin();
        if (status != null && !DeletionStore.STATUSES.contains(status)) {
            throw HttpError.badRequest("Statut inconnu : scheduled, waiting, processing, failed, done ou cancelled.");
        }
        return Map.of("deletions", store.list(status));
    }

    /** confirmEmail : adresse du compte, ressaisie pour confirmer. */
    public record DeletionRequest(String confirmEmail) {}

    private static Map<String, Object> wrap(DeletionStore.DeletionView deletion) {
        Map<String, Object> body = new HashMap<>();
        body.put("deletion", deletion);
        return body;
    }

    /** Corps d'une action sans paramètre : objet JSON (vide) ou absent. */
    static void requireObject(JsonNode body) {
        if (body != null && !body.isNull() && !body.isObject()) throw HttpError.badRequest("Un objet JSON est attendu.");
    }
}

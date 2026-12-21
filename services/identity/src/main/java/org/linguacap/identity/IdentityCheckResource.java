package org.linguacap.identity;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;

/**
 * Mineurs et suiveurs (EVO-102). Le suiveur peut envoyer une pièce d'identité (passeport ou carte d'identité, JPEG,
 * PNG ou PDF de 5 Mo au plus), jamais exigée : réservation du dépôt chez Médias, dépôt direct du navigateur dans
 * l'espace privé, puis finalisation (contrôle des octets par Médias avec le jeton du suiveur). L'administration qui a
 * le droit « identities.verify » lit la pièce par une adresse signée de 60 secondes, la valide ou la refuse avec un
 * motif ; le fichier est effacé dès la décision ou le retrait (rattrapé par le traitement quotidien), à 30 jours sans
 * décision au plus tard. Toute l'administration voit les élèves de moins de 15 ans qui n'ont pas encore de suiveur.
 */
@Path("/v1")
@Produces(MediaType.APPLICATION_JSON)
public class IdentityCheckResource {
    private static final Logger LOG = Logger.getLogger(IdentityCheckResource.class);

    @Inject Accounts accounts;
    @Inject IdentityCheckStore checks;
    @Inject MinorStore minors;
    @Inject IdentityDocuments documents;
    @Inject SupabaseInvites supabase;

    // ---- Suiveur ----

    /** Réserve le dépôt de la pièce (201) : adresse de dépôt direct, valable 30 minutes. */
    @POST
    @Path("/me/identity-document")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response reserve(DocumentRequest request) {
        Account caller = accounts.current();
        IdentityCheckStore.State state = checks.state(caller.id());
        MinorRules.checkSubmission(caller, state.verifiedAt() != null, state.pending());
        if (request == null || request.mimeType() == null || request.size() == null) {
            throw HttpError.badRequest("Décrivez la pièce à déposer : mimeType et size.");
        }
        IdentityDocumentReservation reservation = documents.reserve(caller.id(), request.mimeType(), request.size(),
                accounts.requestId());
        return Response.status(Response.Status.CREATED).entity(reservation).build();
    }

    /** Contrôle la pièce déposée et la confie à l'administration ; rejouée, la finalisation renvoie le même état. */
    @POST
    @Path("/me/identity-document/{id}/finalize")
    @Consumes(MediaType.APPLICATION_JSON)
    public IdentityCheckState finalize(@PathParam("id") UUID documentId, JsonNode body) {
        DeletionResource.requireObject(body);
        Account caller = accounts.current();
        if (!caller.is("follower")) throw HttpError.forbidden("Seuls les suiveurs envoient une pièce d’identité.");
        IdentityDocuments.Received received = documents.finalize(caller.id(), documentId, accounts.token(),
                accounts.requestId());
        try {
            checks.submit(caller, received.id(), received.mimeType(), accounts.requestId());
        } catch (WebApplicationException refused) {
            // Pièce vérifiée ou déjà en attente entre la réservation et la finalisation : le fichier reçu est retiré.
            discard(caller.id(), List.of(received.id()));
            throw refused;
        }
        return checks.state(caller.id()).view();
    }

    @GET
    @Path("/me/identity-check")
    public IdentityCheckState mine() {
        Account caller = accounts.current();
        if (!caller.is("follower")) throw HttpError.forbidden("Cet espace est réservé aux suiveurs.");
        return checks.state(caller.id()).view();
    }

    /** Retire la pièce en attente (404 sans pièce en attente) ; son fichier est effacé aussitôt. */
    @DELETE
    @Path("/me/identity-check")
    public IdentityCheckState withdraw() {
        Account caller = accounts.current();
        if (!caller.is("follower")) throw HttpError.forbidden("Cet espace est réservé aux suiveurs.");
        IdentityCheckStore.Check check = checks.withdraw(caller.id(), accounts.requestId());
        discard(caller.id(), List.of(check.documentId()));
        return checks.state(caller.id()).view();
    }

    // ---- Administration ----

    /** Pièces à vérifier (status pending par défaut), ou d'un autre état, ou toutes (all). */
    @GET
    @Path("/admin/identity-checks")
    public Map<String, List<AdminIdentityCheck>> list(@QueryParam("status") String status) {
        verifier();
        List<IdentityCheckStore.Check> rows = checks.list(MinorRules.checkStatusFilter(status));
        Map<UUID, List<LinkedLearner>> learners = checks.learners(
                rows.stream().map(IdentityCheckStore.Check::followerId).distinct().toList());
        List<AdminIdentityCheck> items = new ArrayList<>();
        for (IdentityCheckStore.Check row : rows) items.add(admin(row, learners.getOrDefault(row.followerId(), List.of())));
        return Map.of("checks", items);
    }

    /** Adresse signée de 60 secondes pour lire la pièce (jamais publique) ; 404 si elle n'est plus disponible. */
    @GET
    @Path("/admin/identity-checks/{id}/file")
    public IdentityDocumentUrl file(@PathParam("id") UUID id) {
        Account caller = verifier();
        IdentityCheckStore.Check check = checks.find(id);
        if (!"pending".equals(check.liveStatus()) || check.fileErasedAt() != null) {
            throw HttpError.notFound("Cette pièce n’est plus disponible : la décision est prise ou le délai est passé.");
        }
        return documents.readUrl(caller.id(), check.documentId(), accounts.token(), accounts.requestId());
    }

    @POST
    @Path("/admin/identity-checks/{id}/verify")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminIdentityCheck verify(@PathParam("id") UUID id, JsonNode body) {
        DeletionResource.requireObject(body);
        Account caller = verifier();
        return decided(checks.decide(id, caller.id(), true, null, accounts.requestId()), caller);
    }

    @POST
    @Path("/admin/identity-checks/{id}/refuse")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminIdentityCheck refuse(@PathParam("id") UUID id, Refusal refusal) {
        Account caller = verifier();
        String reason = MinorRules.refusalReason(refusal == null ? null : refusal.reason());
        return decided(checks.decide(id, caller.id(), false, reason, accounts.requestId()), caller);
    }

    /** Élèves de moins de 15 ans sans suiveur accepté, échéance la plus proche d'abord (toute l'administration). */
    @GET
    @Path("/admin/minors")
    public Map<String, List<AdminMinor>> minors() {
        accounts.requireAdmin();
        return Map.of("minors", minors.list());
    }

    // ---- Commun ----

    private Account verifier() {
        Account caller = accounts.requireAdmin();
        AdminRights.require(caller, AdminRights.IDENTITIES_VERIFY);
        return caller;
    }

    /** Décision prise : le fichier est effacé aussitôt (à défaut, par le traitement quotidien). */
    private AdminIdentityCheck decided(IdentityCheckStore.Check check, Account caller) {
        discard(caller.id(), List.of(check.documentId()));
        IdentityCheckStore.Check latest = checks.find(check.id());
        return admin(latest, checks.learners(List.of(latest.followerId())).getOrDefault(latest.followerId(), List.of()));
    }

    /**
     * Retire les pièces chez Médias et efface leurs fichiers avec la clé d'administration ; une erreur est seulement
     * notée : le traitement quotidien reprend les fichiers restants.
     */
    private void discard(UUID actorId, List<UUID> documentIds) {
        try {
            List<IdentityDocuments.Stored> stored = documents.discard(actorId, documentIds, false, accounts.requestId());
            List<UUID> erased = erase(supabase, stored);
            documents.erased(actorId, erased, accounts.requestId());
            checks.erased(erased);
        } catch (WebApplicationException error) {
            LOG.warnf("Identity document erasure postponed (HTTP %d)", error.getResponse().getStatus());
        }
    }

    /** Efface les fichiers de l'espace des pièces d'identité (et lui seul) ; renvoie les pièces effacées. */
    static List<UUID> erase(SupabaseInvites supabase, List<IdentityDocuments.Stored> stored) {
        List<IdentityDocuments.Stored> allowed = stored.stream()
                .filter(item -> IdentityDocuments.BUCKET.equals(item.bucket())
                        && item.path().matches("[a-f0-9]{32}\\.(pdf|jpg|png)"))
                .toList();
        if (allowed.isEmpty()) return List.of();
        supabase.deleteObjects(IdentityDocuments.BUCKET, allowed.stream().map(IdentityDocuments.Stored::path).toList());
        return allowed.stream().map(IdentityDocuments.Stored::id).toList();
    }

    private static AdminIdentityCheck admin(IdentityCheckStore.Check check, List<LinkedLearner> learners) {
        return new AdminIdentityCheck(check.id(), check.followerId(), check.followerName(), check.liveStatus(),
                check.mimeType(), IdentityStore.text(check.submittedAt()), IdentityStore.text(check.expiresAt()),
                IdentityStore.text(check.decidedAt()), check.decidedByName(), check.refusalReason(),
                "pending".equals(check.liveStatus()) && check.fileErasedAt() == null, learners);
    }

    // ---- Formes ----

    /** mimeType : image/jpeg, image/png ou application/pdf ; size : octets (5 Mo au plus). */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record DocumentRequest(String mimeType, Long size) {}

    public record Refusal(String reason) {}

    /** Dépôt réservé : PUT ou POST direct du navigateur vers uploadUrl avec son jeton, avant expiresAt. */
    public record IdentityDocumentReservation(UUID id, String uploadUrl, long maxBytes, String expiresAt) {}

    /** Adresse signée de lecture, valable jusqu'à expiresAt (60 secondes). */
    public record IdentityDocumentUrl(String url, String expiresAt, String mimeType) {}

    /**
     * Pièce vue par son suiveur : status pending, verified, refused (refusalReason), withdrawn ou expired ; decidedAt :
     * date de la décision, du retrait ou de l'expiration.
     */
    public record IdentityCheck(UUID id, String status, String mimeType, String submittedAt, String expiresAt,
                                String decidedAt, String refusalReason) {}

    /** Situation du suiveur : verified (badge « Identité vérifiée ») depuis verifiedAt ; check : dernière pièce, ou null. */
    public record IdentityCheckState(boolean verified, String verifiedAt, IdentityCheck check) {}

    /** Élève lié au suiveur (lien invité, en attente de l'élève ou actif). */
    public record LinkedLearner(UUID learnerId, String displayName, String linkStatus, boolean under15) {}

    /**
     * Pièce vue par l'administration : decidedByName (« L’équipe LinguaKarl » pour le supra administrateur, null si
     * l'auteur a été supprimé) ; fileAvailable : la pièce se lit encore (en attente, fichier présent).
     */
    public record AdminIdentityCheck(UUID id, UUID followerId, String followerName, String status, String mimeType,
                                     String submittedAt, String expiresAt, String decidedAt, String decidedByName,
                                     String refusalReason, boolean fileAvailable, List<LinkedLearner> learners) {}

    /** Échéance d'un élève de moins de 15 ans : deadline null quand un suiveur a accepté ; daysLeft avec deadline. */
    public record MinorStatus(String deadline, boolean followerAccepted, Integer daysLeft) {}

    /** Élève de moins de 15 ans sans suiveur accepté ; urgent : moins de 7 jours avant l'échéance. */
    public record AdminMinor(UUID learnerId, String displayName, String photoUrl, UUID teacherId, String teacherName,
                             String deadline, int daysLeft, boolean urgent, int pendingFollowers) {}
}

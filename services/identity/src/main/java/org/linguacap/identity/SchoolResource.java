package org.linguacap.identity;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.identity.SchoolRules.Membership;
import org.linguacap.identity.SchoolRules.Roster;

/**
 * Écoles (EVO-098) : recherche, création, demandes d'adhésion et code d'invitation, réponses aux demandes, départ et
 * retrait, réglages, code, principal et référents, pour les élèves et les professeurs ; recherche et code lus sans
 * session à l'inscription (relayés par la passerelle avec son secret, mis en cache une minute). Règles :
 * {@link SchoolRules} ; écritures et événements identity.school_* : {@link SchoolStore}.
 */
@Path("/v1")
@Produces(MediaType.APPLICATION_JSON)
public class SchoolResource {
    @Inject Actor actor;
    @Inject Accounts accounts;
    @Inject SchoolStore store;
    @Inject ProfilePhotos photos;

    /** Écoles actives et listées dont le nom contient q (2 caractères au moins), 20 au plus ; élèves et professeurs. */
    @GET
    @Path("/schools/search")
    public List<SchoolCard> search(@QueryParam("q") String q) {
        Account caller = accounts.current();
        SchoolRules.checkMemberRole(caller);
        return store.search(SchoolRules.checkQuery(q));
    }

    /**
     * Création d'une école par un professeur sans école, qui en devient le principal (201). 400 nom ou description
     * invalides ; 403 hors professeur ; 409 adhésion existante ou nom pris.
     */
    @POST
    @Path("/schools")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response create(JsonNode body) {
        Account caller = accounts.current();
        if (!caller.is("teacher")) throw HttpError.forbidden("Seul un professeur crée une école.");
        SchoolRules.fields(body, Set.of("name", "description"));
        String name = SchoolRules.checkName(SchoolRules.text(body, "name"));
        String description = SchoolRules.checkDescription(SchoolRules.text(body, "description"));
        UUID id = store.create(caller, name, description, accounts.requestId());
        return Response.status(Response.Status.CREATED).entity(view(caller, id)).build();
    }

    /**
     * Aperçu pour l'avertissement d'un professeur avant de rejoindre ou de créer une école (EVO-103) : élèves dont il
     * est le référent et demandes de suivi en attente. 403 hors professeur.
     */
    @GET
    @Path("/schools/join-impact")
    public JoinImpact joinImpact() {
        Account caller = accounts.current();
        if (!caller.is("teacher")) throw HttpError.forbidden("Cet aperçu est réservé aux professeurs.");
        return store.joinImpact(caller.id());
    }

    /** École de l'appelant (membre actif) ou celle de sa demande en attente ; 404 sans école ; 409 école suspendue. */
    @GET
    @Path("/schools/mine")
    public SchoolDetail mine() {
        Account caller = accounts.current();
        SchoolRules.checkMemberRole(caller);
        Membership membership = store.membership(caller.id());
        if (membership == null) throw HttpError.notFound("Vous ne faites partie d’aucune école.");
        Roster roster = store.roster(membership.schoolId());
        SchoolRules.checkOpen(roster == null ? null : roster.school());
        return SchoolRules.detail(roster, roster.member(caller.id()));
    }

    /**
     * Demande d'adhésion (élève ou professeur sans école ; message de 300 caractères au plus) : 201 avec l'école et la
     * demande en attente. 404 école inconnue ; 409 école suspendue, adhésion existante, référent hors de l'école.
     */
    @POST
    @Path("/schools/{id}/requests")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response request(@PathParam("id") UUID id, JsonNode body) {
        Account caller = accounts.current();
        SchoolRules.checkMemberRole(caller);
        SchoolRules.fields(body, Set.of("message"));
        String message = SchoolRules.checkMessage(SchoolRules.text(body, "message"));
        store.request(caller, id, message, accounts.requestId());
        return Response.status(Response.Status.CREATED).entity(view(caller, id)).build();
    }

    /** Entrée d'un élève par le code de l'école (référent : le principal s'il n'en a pas). 404 « Code inconnu ». */
    @POST
    @Path("/schools/join")
    @Consumes(MediaType.APPLICATION_JSON)
    public SchoolDetail join(JsonNode body) {
        Account caller = accounts.current();
        SchoolRules.fields(body, Set.of("code"));
        if (!caller.is("learner")) throw HttpError.forbidden("Le code d’invitation d’une école est réservé aux élèves.");
        String code = SchoolRules.normalizeCode(SchoolRules.text(body, "code"));
        if (code == null) throw HttpError.notFound(SchoolRules.UNKNOWN_CODE);
        UUID id = store.joinByCode(caller, code, accounts.requestId());
        accounts.forget();
        return view(accounts.current(), id);
    }

    /** Retrait de sa demande en attente ; 404 sans demande. */
    @POST
    @Path("/schools/requests/cancel")
    @Consumes(MediaType.APPLICATION_JSON)
    public Map<String, Boolean> cancel(JsonNode body) {
        Account caller = accounts.current();
        SchoolRules.fields(body, Set.of());
        store.cancel(caller, accounts.requestId());
        return Map.of("cancelled", true);
    }

    /**
     * Acceptation d'une demande : demandes de professeurs par le principal, d'élèves par tout professeur de l'école ou
     * le principal seul (learner_approval). L'élève accepté a pour référent le professeur qui accepte s'il n'en avait
     * pas. 403 hors droit ; 404 demande inconnue ; 409 école suspendue, référent hors de l'école.
     */
    @POST
    @Path("/schools/{id}/requests/{memberId}/accept")
    @Consumes(MediaType.APPLICATION_JSON)
    public SchoolDetail accept(@PathParam("id") UUID id, @PathParam("memberId") UUID memberId, JsonNode body) {
        Account caller = accounts.current();
        String message = decisionMessage(body);
        store.accept(caller, id, memberId, message, accounts.requestId());
        return view(caller, id);
    }

    /** Refus d'une demande (mêmes droits que l'acceptation) ; message facultatif à la personne. */
    @POST
    @Path("/schools/{id}/requests/{memberId}/refuse")
    @Consumes(MediaType.APPLICATION_JSON)
    public SchoolDetail refuse(@PathParam("id") UUID id, @PathParam("memberId") UUID memberId, JsonNode body) {
        Account caller = accounts.current();
        String message = decisionMessage(body);
        store.refuse(caller, id, memberId, message, accounts.requestId());
        return view(caller, id);
    }

    /**
     * Retrait d'un membre par le principal : un professeur retiré laisse ses élèves de l'école au principal ; un élève
     * retiré devient autonome si son référent était de l'école.
     */
    @POST
    @Path("/schools/{id}/members/{memberId}/remove")
    @Consumes(MediaType.APPLICATION_JSON)
    public SchoolDetail remove(@PathParam("id") UUID id, @PathParam("memberId") UUID memberId, JsonNode body) {
        Account caller = accounts.current();
        SchoolRules.fields(body, Set.of());
        store.remove(caller, id, memberId, accounts.requestId());
        return view(caller, id);
    }

    /**
     * Départ d'un membre (même d'une école suspendue) : 409 pour le principal tant qu'un autre professeur peut reprendre
     * son rôle ; seul professeur, son départ supprime l'école (schoolDeleted vrai).
     */
    @POST
    @Path("/schools/{id}/leave")
    @Consumes(MediaType.APPLICATION_JSON)
    public Map<String, Boolean> leave(@PathParam("id") UUID id, JsonNode body) {
        Account caller = accounts.current();
        SchoolRules.fields(body, Set.of());
        boolean deleted = store.leave(caller, id, accounts.requestId());
        accounts.forget();
        if (deleted) removeLogo(photos, caller, id, accounts);
        return Map.of("left", true, "schoolDeleted", deleted);
    }

    /**
     * Nom, description et couleur principale (principal), chacun facultatif ; 400 « Couleur inconnue. » hors de la
     * palette ; 409 nom pris.
     */
    @PUT
    @Path("/schools/{id}")
    @Consumes(MediaType.APPLICATION_JSON)
    public SchoolDetail update(@PathParam("id") UUID id, JsonNode body) {
        Account caller = accounts.current();
        Change change = change(body);
        store.update(caller, id, change, false, accounts.requestId());
        return view(caller, id);
    }

    /**
     * Logo de l'école (principal) { photoId } : image déposée avant par la route de la photo de profil (sans l'associer
     * au profil) ; photoId null retire le logo. Montré aux membres à côté du logo de LinguaKlar.
     */
    @PUT
    @Path("/schools/{id}/logo")
    @Consumes(MediaType.APPLICATION_JSON)
    public SchoolDetail logo(@PathParam("id") UUID id, JsonNode body) {
        Account caller = accounts.current();
        SchoolRules.fields(body, Set.of("photoId"));
        UUID photoId = body == null || body.path("photoId").isNull() || body.path("photoId").isMissingNode() ? null
                : SchoolRules.uuid(body, "photoId", "Image du logo inconnue.");
        store.checkLogo(caller, id, false);
        String url = photos.setSchoolLogo(caller.id(), id, photoId, accounts.token(), accounts.requestId());
        store.setLogo(caller, id, url, false, accounts.requestId());
        accounts.forget();
        return view(caller, id);
    }

    /** Réglages de l'école (principal) : un ou plusieurs. */
    @PUT
    @Path("/schools/{id}/settings")
    @Consumes(MediaType.APPLICATION_JSON)
    public SchoolDetail settings(@PathParam("id") UUID id, JsonNode body) {
        Account caller = accounts.current();
        store.settings(caller, id, SchoolRules.checkSettings(body), accounts.requestId());
        return view(caller, id);
    }

    /** Nouveau code d'invitation (principal) ; l'ancien cesse aussitôt de valoir. */
    @POST
    @Path("/schools/{id}/code")
    @Consumes(MediaType.APPLICATION_JSON)
    public SchoolDetail renewCode(@PathParam("id") UUID id, JsonNode body) {
        Account caller = accounts.current();
        SchoolRules.fields(body, Set.of());
        store.renewCode(caller, id, accounts.requestId());
        return view(caller, id);
    }

    /** Transmission du rôle de principal à un professeur actif de l'école { memberId }. */
    @POST
    @Path("/schools/{id}/principal")
    @Consumes(MediaType.APPLICATION_JSON)
    public SchoolDetail principal(@PathParam("id") UUID id, JsonNode body) {
        Account caller = accounts.current();
        SchoolRules.fields(body, Set.of("memberId"));
        UUID memberId = SchoolRules.uuid(body, "memberId", "Choisissez le professeur qui devient principal.");
        store.changePrincipal(caller, id, memberId, false, accounts.requestId());
        return view(caller, id);
    }

    /** Référent d'un élève de l'école (principal), parmi les professeurs de l'école { teacherId }. */
    @PUT
    @Path("/schools/{id}/learners/{learnerId}/referent")
    @Consumes(MediaType.APPLICATION_JSON)
    public SchoolDetail referent(@PathParam("id") UUID id, @PathParam("learnerId") UUID learnerId, JsonNode body) {
        Account caller = accounts.current();
        SchoolRules.fields(body, Set.of("teacherId"));
        UUID teacherId = SchoolRules.uuid(body, "teacherId", "Choisissez le professeur référent.");
        store.changeReferent(caller, id, learnerId, teacherId, accounts.requestId());
        return view(caller, id);
    }

    /** École supprimée : ses images de logo sont retirées chez Médias (au mieux ; sinon au prochain passage). */
    static void removeLogo(ProfilePhotos photos, Account caller, UUID schoolId, Accounts accounts) {
        try {
            photos.setSchoolLogo(caller.id(), schoolId, null, accounts.token(), accounts.requestId());
        } catch (RuntimeException ignored) {
            // L'adresse du logo est déjà effacée de l'école ; les fichiers restants ne sont plus montrés.
        }
    }

    /** Recherche sans session (inscription) : mêmes règles que la recherche ; seul q est relayé par la passerelle. */
    @GET
    @Path("/public/schools")
    public List<SchoolCard> publicSearch(@QueryParam("q") String q) {
        actor.id();
        return store.search(SchoolRules.checkQuery(q));
    }

    /** École d'un code d'invitation actif, sans session (inscription) : { id, name } ; 404 sinon. */
    @GET
    @Path("/public/schools/code/{code}")
    public SchoolCodeView publicCode(@PathParam("code") String code) {
        actor.id();
        SchoolCodeView school = store.publicCode(SchoolRules.normalizeCode(code));
        if (school == null) throw HttpError.notFound(SchoolRules.UNKNOWN_CODE);
        return school;
    }

    private SchoolDetail view(Account caller, UUID schoolId) {
        Roster roster = store.roster(schoolId);
        if (roster == null) throw HttpError.notFound(SchoolRules.NOT_FOUND);
        return SchoolRules.detail(roster, roster.member(caller.id()));
    }

    private static String decisionMessage(JsonNode body) {
        SchoolRules.fields(body, Set.of("message"));
        return SchoolRules.checkMessage(SchoolRules.text(body, "message"));
    }

    /** Nom, description et couleur demandés (null : inchangés) ; un au moins. */
    record Change(String name, String description, String color) {}

    static Change change(JsonNode body) {
        SchoolRules.fields(body, Set.of("name", "description", "color"));
        boolean hasName = body != null && body.hasNonNull("name");
        boolean hasDescription = body != null && body.has("description");
        boolean hasColor = body != null && body.has("color");
        if (!hasName && !hasDescription && !hasColor) {
            throw HttpError.badRequest("Indiquez le nom, la description ou la couleur.");
        }
        return new Change(hasName ? SchoolRules.checkName(SchoolRules.text(body, "name")) : null,
                hasDescription ? SchoolRules.checkDescription(SchoolRules.text(body, "description")) : null,
                hasColor ? SchoolRules.checkColor(body.get("color").isTextual() ? body.get("color").asText() : null) : null);
    }

    /**
     * École trouvée par la recherche : faits publics, sans nom de personne (aussi sans session) ; color : couleur
     * principale (clé de la palette).
     */
    public record SchoolCard(UUID id, String name, String description, String color, String logoUrl,
                             int teacherCount, int learnerCount) {}

    /** École d'un code d'invitation (inscription sans session). */
    public record SchoolCodeView(UUID id, String name) {}

    /**
     * Adhésion du compte dans GET /me : status pending (demande) ou active ; role principal, teacher ou learner ;
     * color : couleur principale de l'école (clé de la palette), qui remplace le vert de l'interface ; logoUrl : logo
     * de l'école (adresse publique), ou null.
     */
    public record MySchool(UUID id, String name, String role, String status, String color, String logoUrl) {}

    public record SchoolPerson(UUID id, String displayName, String photoUrl) {}

    /** Adhésion de l'appelant : role, status (pending ou active), dates et message de sa demande. */
    public record SchoolMembership(String role, String status, String requestedAt, String joinedAt, String message) {}

    /** Membre actif : role principal, teacher ou learner ; referentId : référent d'un élève (null pour un professeur). */
    public record SchoolMember(UUID id, String displayName, String photoUrl, String role, String joinedAt,
                               UUID referentId) {}

    /** Demande en attente : memberId (compte qui demande), role teacher ou learner, message. */
    public record SchoolRequest(UUID memberId, String displayName, String photoUrl, String role, String message,
                                String requestedAt) {}

    public record SchoolSettings(String learnerApproval, boolean codeEnabled, boolean wallEnabled, boolean peerMessages,
                                 boolean rankingEnabled, boolean listed) {}

    /**
     * École vue par un compte (null : non visible pour lui). me : son adhésion ; demande en attente : l'école seule ;
     * élève actif : réglages et professeurs ; professeur : aussi élèves (et référents), code et demandes d'élèves qu'il
     * peut accepter ; principal : toutes les demandes.
     */
    public record SchoolDetail(UUID id, String name, String description, String color, String logoUrl, String status,
                               String createdAt,
                               SchoolPerson principal, int teacherCount, int learnerCount, SchoolMembership me,
                               SchoolSettings settings, String inviteCode, List<SchoolMember> teachers,
                               List<SchoolMember> learners, List<SchoolRequest> requests) {}

    /**
     * Aperçu avant de rejoindre ou de créer une école (EVO-103) : learners, élèves dont le professeur est le référent
     * (ils entreront dans l'école avec lui) ; pendingRequests, demandes de suivi de l'annuaire en attente (leurs élèves
     * entreront s'il les accepte).
     */
    public record JoinImpact(int learners, int pendingRequests) {}

    /**
     * Invitation d'un professeur par le principal (EVO-104) : kind new_account (adresse inconnue : compte ouvert par le
     * lien d'activation) ou existing_teacher (professeur inscrit sans école) ; status pending, accepted, declined,
     * cancelled ou expired ; decidedAt : réponse, annulation ou échéance ; teacher : compte du professeur (dès
     * l'invitation pour un professeur inscrit, à l'ouverture du compte sinon), ou null.
     */
    public record SchoolTeacherInvitation(UUID id, String email, String displayName, String kind, String status,
                                          String invitedAt, String expiresAt, String decidedAt, SchoolPerson teacher) {}

    public record SchoolTeacherInvitations(List<SchoolTeacherInvitation> invitations) {}

    /** Personne nommée d'une invitation reçue (principal, auteur). */
    public record PersonName(UUID id, String displayName) {}

    /** École qui invite : nom, couleur, logo et principal. */
    public record InvitingSchool(UUID id, String name, String color, String logoUrl, PersonName principal) {}

    /** Invitation reçue par un professeur (EVO-104), en attente et valable. */
    public record ReceivedSchoolInvitation(UUID id, InvitingSchool school, PersonName invitedBy, String invitedAt,
                                           String expiresAt) {}

    public record ReceivedSchoolInvitations(List<ReceivedSchoolInvitation> invitations) {}
}

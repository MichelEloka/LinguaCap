package org.linguacap.identity;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.linguacap.common.HttpError;
import org.linguacap.identity.SchoolInvitationRules.Invitation;
import org.linguacap.identity.SchoolResource.ReceivedSchoolInvitations;
import org.linguacap.identity.SchoolResource.SchoolDetail;
import org.linguacap.identity.SchoolResource.SchoolTeacherInvitation;
import org.linguacap.identity.SchoolResource.SchoolTeacherInvitations;
import org.linguacap.identity.SchoolRules.Roster;

/**
 * Invitations de professeurs par le principal d'une école (EVO-104). Adresse inconnue : lien d'activation Supabase
 * (comme l'invitation d'un professeur par l'administration), le compte s'ouvrant directement professeur actif de
 * l'école ; professeur inscrit sans école : avis et courriel, il accepte (ses élèves entrent avec lui, EVO-103) ou
 * refuse dans l'application. Règles : {@link SchoolInvitationRules} ; écritures : {@link SchoolInvitationStore}.
 */
@Path("/v1")
@Produces(MediaType.APPLICATION_JSON)
public class SchoolInvitationResource {
    @Inject Accounts accounts;
    @Inject SchoolInvitationStore store;
    @Inject SchoolStore schools;
    @Inject InvitationStore invitations;
    @Inject SupabaseInvites supabase;
    @Inject Mailer mailer;

    /**
     * Invitation { email, displayName } par le principal d'une école active → 201. 400 adresse ou nom invalides ; 403
     * hors principal ; 404 école inconnue ; 409 école suspendue, invitation déjà en attente pour cette adresse,
     * professeur déjà dans une école, adresse d'un autre rôle, 20 invitations en 24 heures ; 503 envoi des liens
     * d'activation non configuré (adresse inconnue).
     */
    @POST
    @Path("/schools/{id}/teacher-invitations")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response invite(@PathParam("id") UUID schoolId, JsonNode body) {
        Account caller = accounts.current();
        SchoolRules.fields(body, Set.of("email", "displayName"));
        String displayName = SchoolRules.text(body, "displayName");
        String email = AccountRules.checkInvitationFields(SchoolRules.text(body, "email"), displayName);
        displayName = displayName.strip();
        SchoolInvitationStore.Prepared prepared = store.prepare(caller, schoolId, email);
        InvitationStore.Row activation = null;
        if (SchoolInvitationRules.NEW_ACCOUNT.equals(prepared.kind())) {
            supabase.requireConfigured();
            activation = invitations.reserve(caller, email, displayName, "teacher", null, null, false,
                    AccountRules.invitationTestAccount(caller.tester(), caller.role(), null), schoolId);
        }
        Invitation created;
        try {
            created = store.create(caller, schoolId, email, displayName, prepared,
                    activation == null ? null : activation.id(), accounts.requestId());
        } catch (RuntimeException error) {
            // Invitation refusée sous verrou (envoi simultané) : le lien d'activation réservé ne doit pas rester ouvert.
            if (activation != null) invitations.cancel(activation.id(), caller.id(), accounts.requestId());
            throw error;
        }
        return Response.status(Response.Status.CREATED)
                .entity(deliver(caller, created, prepared.schoolName(), activation, false)).build();
    }

    /** Invitations de l'école (principal), les plus récentes d'abord. */
    @GET
    @Path("/schools/{id}/teacher-invitations")
    public SchoolTeacherInvitations list(@PathParam("id") UUID schoolId) {
        Account caller = accounts.current();
        OffsetDateTime now = OffsetDateTime.now();
        return new SchoolTeacherInvitations(store.list(caller, schoolId).stream().map(item -> item.view(now)).toList());
    }

    /** Annulation d'une invitation en attente (principal) ; 409 si elle est close. */
    @POST
    @Path("/schools/{id}/teacher-invitations/{invitationId}/cancel")
    @Consumes(MediaType.APPLICATION_JSON)
    public SchoolTeacherInvitation cancel(@PathParam("id") UUID schoolId, @PathParam("invitationId") UUID invitationId,
                                          JsonNode body) {
        Account caller = accounts.current();
        SchoolRules.fields(body, Set.of());
        return store.cancel(caller, schoolId, invitationId, accounts.requestId()).view(OffsetDateTime.now());
    }

    /** Renvoi d'une invitation en attente ou expirée (principal) : de nouveau valable 14 jours. */
    @POST
    @Path("/schools/{id}/teacher-invitations/{invitationId}/resend")
    @Consumes(MediaType.APPLICATION_JSON)
    public SchoolTeacherInvitation resend(@PathParam("id") UUID schoolId, @PathParam("invitationId") UUID invitationId,
                                          JsonNode body) {
        Account caller = accounts.current();
        SchoolRules.fields(body, Set.of());
        Invitation current = store.find(invitationId);
        boolean activationLink = current != null && SchoolInvitationRules.NEW_ACCOUNT.equals(current.kind())
                && current.teacherId() == null;
        if (activationLink) supabase.requireConfigured();
        Invitation reopened = store.reopen(caller, schoolId, invitationId, accounts.requestId());
        InvitationStore.Row activation = activationLink ? invitations.find(reopened.invitationId()) : null;
        Roster roster = schools.roster(schoolId);
        return deliver(caller, reopened, roster == null ? null : roster.school().name(), activation, true);
    }

    /** Invitations en attente reçues par le professeur. 403 hors professeur. */
    @GET
    @Path("/me/school-invitations")
    public ReceivedSchoolInvitations received() {
        Account caller = teacher();
        return new ReceivedSchoolInvitations(store.received(caller.id()));
    }

    /**
     * Acceptation : le professeur devient membre actif de l'école, ses élèves avec lui (EVO-103). 404 invitation
     * inconnue ; 409 invitation close ou expirée, école suspendue, autre école ou demande en attente.
     */
    @POST
    @Path("/me/school-invitations/{invitationId}/accept")
    @Consumes(MediaType.APPLICATION_JSON)
    public SchoolDetail accept(@PathParam("invitationId") UUID invitationId, JsonNode body) {
        Account caller = teacher();
        SchoolRules.fields(body, Set.of());
        UUID schoolId = store.accept(caller, invitationId, accounts.requestId());
        accounts.forget();
        Roster roster = schools.roster(schoolId);
        if (roster == null) throw HttpError.notFound(SchoolRules.NOT_FOUND);
        return SchoolRules.detail(roster, roster.member(caller.id()));
    }

    /** Refus : { declined: true }. */
    @POST
    @Path("/me/school-invitations/{invitationId}/decline")
    @Consumes(MediaType.APPLICATION_JSON)
    public Map<String, Boolean> decline(@PathParam("invitationId") UUID invitationId, JsonNode body) {
        Account caller = teacher();
        SchoolRules.fields(body, Set.of());
        store.decline(caller, invitationId, accounts.requestId());
        return Map.of("declined", true);
    }

    private Account teacher() {
        Account caller = accounts.current();
        if (!caller.is("teacher")) throw HttpError.forbidden("Les invitations d’école sont réservées aux professeurs.");
        return caller;
    }

    /**
     * Envoi : lien d'activation Supabase pour une adresse inconnue (envoi noté sur l'invitation d'activation,
     * identity.invitation_sent), courriel au professeur inscrit (une fois par jour au plus) ; puis date et nombre
     * d'envois.
     */
    private SchoolTeacherInvitation deliver(Account caller, Invitation invitation, String schoolName,
                                            InvitationStore.Row activation, boolean resent) {
        // EVO-117 : message à l'image de l'école (nom, logo, couleur) ; sans elle, le nom suffit.
        Map<String, String> brand = brand(invitation.schoolId(), schoolName);
        if (activation != null) {
            UUID userId = supabase.sendSchoolTeacher(activation.email(), activation.displayName(),
                    activation.invitedUserId(), brand);
            invitations.markSent(activation.id(), userId, caller.id(), resent, accounts.requestId());
        } else if (invitation.teacherId() != null) {
            Map<String, String> params = new LinkedHashMap<>(brand);
            params.put("school", schoolName == null ? "" : schoolName);
            params.put("principal", caller.displayName() == null ? "" : caller.displayName());
            mailer.send(Mailer.Kind.SCHOOL_TEACHER_INVITATION, invitation.teacherId(),
                    store.email(invitation.teacherId()), params, true);
        }
        return store.sent(invitation.id()).view(OffsetDateTime.now());
    }

    /** Nom, logo et couleur de l'école (EVO-117) ; à défaut (école illisible), son nom seul. */
    private Map<String, String> brand(UUID schoolId, String schoolName) {
        try {
            Roster roster = schoolId == null || schools == null ? null : schools.roster(schoolId);
            if (roster != null) return roster.school().brand();
        } catch (RuntimeException unreadable) {
            // Le message part quand même, avec le nom de l'école.
        }
        return Map.of("school", schoolName == null ? "" : schoolName);
    }
}

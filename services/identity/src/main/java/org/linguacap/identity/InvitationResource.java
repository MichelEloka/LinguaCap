package org.linguacap.identity;

import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.linguacap.common.HttpError;

@Path("/v1/invitations")
@Produces(MediaType.APPLICATION_JSON)
public class InvitationResource {
    @Inject Accounts accounts;
    @Inject IdentityStore store;
    @Inject InvitationStore invitations;
    @Inject SupabaseInvites supabase;
    @Inject SchoolStore schools;
    @Inject CertificateStore certificates;

    @ConfigProperty(name = "lingua.languages.open", defaultValue = "de")
    String openLanguages;

    /** L'administration voit toutes les invitations, un professeur celles de sa liste. */
    @GET
    public List<Invitation> list() {
        Account caller = accounts.current();
        if (caller.is("admin")) return invitations.list(null);
        if (caller.is("teacher")) return invitations.list(caller.id());
        throw HttpError.forbidden("Les invitations sont réservées aux professeurs et administrateurs.");
    }

    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    public Response invite(InvitationRequest request) {
        Account caller = accounts.current();
        // Un élève n'invite que ses suiveurs, par « Mes suiveurs » ; un suiveur ou l'équipe n'invitent personne.
        if (AccountRules.directlyInvitableRoles(caller.role()).isEmpty()) {
            throw HttpError.forbidden("Seuls les professeurs et administrateurs peuvent inviter.");
        }
        // Droit d'inviter retirable par l'administration (EVO-069).
        AdminRights.require(caller, AdminRights.INVITE);
        if (request == null) {
            throw HttpError.badRequest("Les informations de l’invitation sont requises.");
        }
        String email = AccountRules.checkInvitationFields(request.email(), request.displayName());
        String role = request.role();
        if ("follower".equals(role)) {
            throw HttpError.badRequest("Un suiveur s’invite depuis la fiche de l’élève qu’il suivra.");
        }
        if (role == null || !AccountRules.directlyInvitableRoles(caller.role()).contains(role)) {
            throw caller.is("teacher")
                    ? HttpError.forbidden("Un professeur peut inviter des élèves dans sa propre liste.")
                    : HttpError.badRequest("L’invitation doit cibler un professeur, un élève ou un membre de l’équipe.");
        }
        UUID teacherId = resolveTeacher(caller, role, request.teacherId());
        // EVO-110 : un professeur sans certificat vérifié, une fois son délai passé, n'invite plus de nouvel élève.
        if ("learner".equals(role) && teacherId != null && certificates != null) {
            CertificateRules.Qualification qualification = certificates.qualification(teacherId);
            if (qualification != null && qualification.teacher() && !qualification.acceptsNewLearners()) {
                throw HttpError.conflict(teacherId.equals(caller.id()) ? qualification.newLearnerMessage()
                        : CertificateRules.OTHERS_MESSAGE);
            }
        }
        String languageId = AccountRules.checkInvitationLanguage(role, request.languageId(),
                teacherId == null ? List.of() : store.teacherLanguages(teacherId),
                AccountRules.openLanguages(openLanguages));
        boolean under15 = AccountRules.checkInvitationUnder15(role, request.under15(), request.parentalConsent());
        boolean testAccount = AccountRules.invitationTestAccount(caller.tester(), caller.role(), request.testAccount());
        UUID schoolId = school(caller, role, request.schoolId());
        supabase.requireConfigured();

        InvitationStore.Row reserved = invitations.reserve(caller, email, request.displayName().strip(), role, teacherId,
                languageId, under15, testAccount, schoolId);
        return Response.status(Response.Status.CREATED)
                .entity(send(caller, reserved, reserved.sendCount() > 0, under15)).build();
    }

    @POST
    @Path("/{id}/resend")
    public Invitation resend(@PathParam("id") UUID id) {
        Account caller = accounts.current();
        authorize(caller, id);
        AdminRights.require(caller, AdminRights.INVITE);
        supabase.requireConfigured();
        return send(caller, invitations.extend(id), true, false);
    }

    @POST
    @Path("/{id}/cancel")
    public Invitation cancel(@PathParam("id") UUID id) {
        Account caller = accounts.current();
        authorize(caller, id);
        return invitations.cancel(id, caller.id(), accounts.requestId()).view();
    }

    /** parentalConsent : l'auteur vient de confirmer l'accord d'un parent (élève de moins de 15 ans), gardé à l'historique. */
    private Invitation send(Account caller, InvitationStore.Row invitation, boolean reissued, boolean parentalConsent) {
        // EVO-117 : élève invité dans une école, message à l'image de l'école (au mieux : sans elle, message ordinaire).
        Map<String, String> brand = invitation.schoolId() == null ? Map.of() : brand(invitation.schoolId());
        UUID userId = brand.isEmpty() ? supabase.send(invitation.email(), invitation.displayName(), invitation.invitedUserId())
                : supabase.send(invitation.email(), invitation.displayName(), invitation.invitedUserId(), brand);
        return invitations.markSent(invitation.id(), userId, caller.id(), reissued, accounts.requestId(), false,
                parentalConsent).view();
    }

    /** Nom, logo et couleur de l'école d'une invitation (EVO-117), vide si elle est illisible. */
    private Map<String, String> brand(UUID schoolId) {
        try {
            SchoolRules.Roster roster = schools == null ? null : schools.roster(schoolId);
            return roster == null ? Map.of() : roster.school().brand();
        } catch (RuntimeException unreadable) {
            return Map.of();
        }
    }

    private void authorize(Account caller, UUID id) {
        InvitationStore.Row invitation = invitations.find(id);
        // Le lien d'une inscription publique se gère depuis les demandes d'inscription, jamais par ces routes.
        // Une invitation de suiveur se gère depuis les liens de suivi de l'élève.
        // Le lien d'un professeur invité par le principal d'une école (EVO-104) se gère depuis l'école.
        boolean visible = invitation != null && !invitation.signup() && !"follower".equals(invitation.role())
                && (caller.is("admin") || caller.is("teacher") && !"teacher".equals(invitation.role())
                && (caller.id().equals(invitation.teacherId()) || caller.id().equals(invitation.invitedBy())));
        if (!visible) throw HttpError.notFound("Invitation introuvable.");
    }

    /**
     * École de l'élève invité (EVO-098, facultative) : seulement par un professeur actif de cette école active, pour
     * un élève ; il y entre à l'activation, l'inviteur restant son référent.
     */
    private UUID school(Account caller, String role, UUID schoolId) {
        if (schoolId == null) return null;
        if (!"learner".equals(role) || !caller.is("teacher")) {
            throw HttpError.badRequest("Seul un professeur d’une école invite un élève dans son école.");
        }
        if (!schools.teachesIn(caller.id(), schoolId)) {
            throw HttpError.forbidden("Vous n’enseignez pas dans cette école, ou elle n’est pas active.");
        }
        return schoolId;
    }

    private UUID resolveTeacher(Account caller, String role, UUID requestedTeacher) {
        if (caller.is("teacher")) {
            if (requestedTeacher != null && !caller.id().equals(requestedTeacher)) {
                throw HttpError.forbidden("Un professeur peut inviter des élèves dans sa propre liste.");
            }
            return caller.id();
        }
        if (requestedTeacher == null) return null;
        if (!"learner".equals(role)) {
            throw HttpError.badRequest("Le rattachement est réservé aux élèves.");
        }
        Account teacher = store.findAccount(requestedTeacher);
        if (teacher == null || !teacher.is("teacher") || !teacher.active()) {
            throw HttpError.badRequest("Le professeur sélectionné est introuvable ou désactivé.");
        }
        return requestedTeacher;
    }

    /**
     * languageId (facultatif, élèves seulement) : langue apprise, parmi les langues ouvertes et celles du professeur
     * référent. Sans langue, l'élève reçoit à l'activation la première langue de son professeur, ou la choisit.
     * under15 (facultatif, élèves seulement) : élève de moins de 15 ans (EVO-022, décision Q2) ; exige
     * parentalConsent = true, l'auteur confirmant avoir l'accord d'un parent ou du représentant légal (EVO-089).
     * testAccount (facultatif, administration testeuse seulement, vrai par défaut) : false pour inviter un vrai compte ;
     * ignoré pour tout autre inviteur, dont l'invitation suit le marquage testeur (EVO-058).
     * schoolId (facultatif, EVO-098) : école de l'inviteur, professeur actif de cette école, dans laquelle l'élève entre
     * à l'activation (référent : l'inviteur).
     */
    public record InvitationRequest(String email, String displayName, String role, UUID teacherId, String languageId,
                                    Boolean under15, Boolean testAccount, Boolean parentalConsent, UUID schoolId) {}

    /**
     * testAccount : l'invitation crée un compte de test, lui-même testeur (invitation d'un testeur, EVO-058) ;
     * schoolId : école dans laquelle l'élève entre à l'activation (EVO-098), ou null.
     */
    public record Invitation(UUID id, String email, String displayName, String role, UUID teacherId,
                             String teacherName, String languageId, UUID invitedBy, String invitedByName, String status, int sendCount,
                             String createdAt, String sentAt, String lastSentAt, String expiresAt,
                             String cancelledAt, String acceptedAt, boolean testAccount, UUID schoolId) {}
}

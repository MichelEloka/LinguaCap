package org.linguacap.tracking;

import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.linguacap.common.HttpError;
import org.linguacap.tracking.ExchangeDirectory.FollowLink;
import org.linguacap.tracking.ExchangeDirectory.Learner;
import org.linguacap.tracking.ExchangeRules.Access;
import org.linguacap.tracking.ExchangeRules.Caller;
import org.linguacap.tracking.ExchangeStore.MessageRow;

/**
 * Actions sur un message, communes aux fils à deux et aux groupes (EVO-129) : « en train d'écrire », réaction par émoji,
 * suppression par son auteur. Un message est désigné par son seul identifiant ; ses droits sont ceux de sa conversation
 * (ExchangeRules pour un fil, GroupRules pour un groupe), relus à chaque appel.
 */
@Path("/v1/messages")
@Produces(MediaType.APPLICATION_JSON)
public class MessageActionResource {
    @Inject ExchangeDirectory directory;
    @Inject ExchangeStore store;
    @Inject MessageExtras extras;
    @Inject GroupService groups;
    @Inject MessageFiles files;
    @Inject PeerResource peers;

    /**
     * « … est en train d'écrire » (204) : signal éphémère aux autres participants de la conversation ouverte, au plus un
     * toutes les 2,5 secondes par auteur ; seulement si l'appelant peut y écrire (403 sinon). Rien n'est enregistré.
     * peerId (EVO-145) : conversation entre deux élèves d'une école (« peer:<auteur> » chez l'autre élève).
     */
    @POST
    @Path("/typing")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response typing(TypingRequest request) {
        Caller caller = directory.caller();
        if (request == null) throw HttpError.badRequest("Indiquez la conversation.");
        if (request.groupId() != null && !request.groupId().isBlank()) {
            UUID groupId = ExchangeRules.uuid(request.groupId(), "Groupe invalide.");
            groups.typing(caller, groupId);
            return Response.noContent().build();
        }
        if (request.peerId() != null && !request.peerId().isBlank()) {
            peers.typing(request.peerId());
            return Response.noContent().build();
        }
        UUID learnerId = MessageResource.learnerId(request.learnerId());
        String channel = ExchangeRules.channel(request.channel());
        UUID followerId = ExchangeRules.followerParam(channel, request.followerId());
        Thread thread = thread(caller, learnerId, channel, followerId);
        ExchangeRules.requireWrite(thread.access());
        List<UUID> recipients = new ArrayList<>();
        boolean admins = false;
        if (caller.id().equals(learnerId)) {
            switch (channel) {
                case ExchangeRules.TEACHER -> recipients.add(thread.learner().teacherId());
                case ExchangeRules.REVIEWER -> recipients.add(thread.learner().reviewerId());
                case ExchangeRules.FOLLOWER -> recipients.add(followerId);
                default -> admins = true;
            }
        } else {
            recipients.add(learnerId);
            admins = ExchangeRules.TEAM.equals(channel);
        }
        String conversation = followerId == null ? learnerId + "/" + channel : learnerId + "/follower/" + followerId;
        extras.typing(recipients, admins, conversation, caller.id());
        return Response.noContent().build();
    }

    /**
     * Réaction de l'appelant sur un message (une par personne : un autre émoji la remplace, null la retire) ; il doit
     * pouvoir écrire dans la conversation, et le message ne doit être ni supprimé ni masqué. Renvoie les réactions du
     * message.
     */
    @PUT
    @Path("/{messageId}/reaction")
    @Consumes(MediaType.APPLICATION_JSON)
    public ReactionList react(@PathParam("messageId") String messageValue, ReactionRequest request) {
        Caller caller = directory.caller();
        UUID messageId = ExchangeRules.uuid(messageValue, "Message invalide.");
        String emoji = request == null || request.emoji() == null ? null : ExchangeRules.emoji(request.emoji());
        MessageRow row = store.message(messageId);
        if (row == null) {
            groups.checkReaction(caller, messageId);
        } else {
            if (row.deleted() || row.hidden()) throw HttpError.notFound("Ce message est introuvable.");
            ExchangeRules.requireWrite(thread(caller, row.learnerId(), row.channel(), row.followerId()).access());
        }
        extras.react(messageId, caller.id(), emoji);
        return new ReactionList(messageId, extras.reactions(List.of(messageId), caller.id(),
                caller.learner() || caller.follower()).getOrDefault(messageId, List.of()));
    }

    /**
     * Suppression d'un message par son auteur : « Message supprimé » pour tous, citations comprises ; ses réactions et
     * ses pièces jointes sont effacées. Rejouée, sans effet. 404 pour un message d'un autre auteur.
     */
    @POST
    @Path("/{messageId}/delete")
    @Consumes(MediaType.APPLICATION_JSON)
    public DeleteResult delete(@PathParam("messageId") String messageValue) {
        Caller caller = directory.caller();
        UUID messageId = ExchangeRules.uuid(messageValue, "Message invalide.");
        MessageRow row = store.message(messageId);
        if (row == null) {
            groups.deleteMessage(caller, messageId);
            return new DeleteResult(messageId, true);
        }
        if (!caller.id().equals(row.authorId())) throw HttpError.notFound("Ce message est introuvable.");
        thread(caller, row.learnerId(), row.channel(), row.followerId());
        if (!row.deleted()) {
            store.delete(messageId, caller.id());
            files.remove(caller.id(), extras.dropAttachments(messageId));
        }
        return new DeleteResult(messageId, true);
    }

    // --- Pièces jointes ---------------------------------------------------------------------------------------------

    /**
     * Réserve le dépôt d'une pièce jointe (201) : images, PDF, sons, documents courants, 10 Mo au plus ; dépôt direct du
     * navigateur dans l'espace privé (adresse valable 30 minutes). Élèves, personnel et suiveurs (qui écrivent dans un
     * fil) ; jamais un compte sans échange.
     */
    @POST
    @Path("/attachments")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response reserveAttachment(AttachmentRequest request) {
        Caller caller = directory.caller();
        if (!caller.learner() && !caller.staff() && !caller.follower()) throw HttpError.forbidden("Votre compte n’envoie pas de fichier.");
        if (request == null) throw HttpError.badRequest("Décrivez le fichier à joindre.");
        MessageFiles.Upload upload = files.reserve(caller.id(), request.fileName(), request.mimeType(),
                request.size() == null ? 0 : request.size());
        return Response.status(Response.Status.CREATED).entity(upload).build();
    }

    /** Contrôle du fichier déposé (type réel lu dans les octets, taille) ; 422 avec la raison s'il est refusé. */
    @POST
    @Path("/attachments/{attachmentId}/finalize")
    @Consumes(MediaType.APPLICATION_JSON)
    public MessageFiles.Attachment finalizeAttachment(@PathParam("attachmentId") String fileValue) {
        Caller caller = directory.caller();
        return files.finalize(caller.id(), ExchangeRules.uuid(fileValue, "Pièce jointe invalide."));
    }

    /**
     * Adresses signées (5 minutes) des pièces jointes que l'appelant lit : messages des fils et des groupes auxquels il
     * accède, ni supprimés ni masqués (sauf pour l'administration) ; les autres sont omises.
     */
    @POST
    @Path("/attachments/links")
    @Consumes(MediaType.APPLICATION_JSON)
    public LinkList links(LinksRequest request) {
        Caller caller = directory.caller();
        if (request == null || request.ids() == null || request.ids().isEmpty()) return new LinkList(List.of());
        if (request.ids().size() > 50) throw HttpError.badRequest("50 pièces jointes au plus à la fois.");
        List<UUID> wanted = new ArrayList<>();
        for (String value : request.ids()) wanted.add(ExchangeRules.uuid(value, "Pièce jointe invalide."));
        java.util.Map<UUID, Boolean> readable = new java.util.HashMap<>();
        List<UUID> allowed = new ArrayList<>();
        for (MessageExtras.AttachmentRow row : extras.attachmentRows(wanted)) {
            Boolean ok = readable.get(row.messageId());
            if (ok == null) {
                ok = canRead(caller, row.messageId());
                readable.put(row.messageId(), ok);
            }
            if (ok) allowed.add(row.fileId());
        }
        return new LinkList(files.links(caller.id(), allowed));
    }

    /** L'appelant lit le message (fil ou groupe), ni supprimé ni masqué hors administration ; une erreur vaut refus. */
    private boolean canRead(Caller caller, UUID messageId) {
        try {
            MessageRow row = store.message(messageId);
            if (row != null) {
                if (row.deleted() || row.hidden() && !caller.admin()) return false;
                thread(caller, row.learnerId(), row.channel(), row.followerId());
                return true;
            }
            GroupStore.MessageRow message = groups.readableMessage(caller, messageId);
            return message != null && !message.deleted() && !message.hidden();
        } catch (jakarta.ws.rs.WebApplicationException refused) {
            return false;
        }
    }

    /** Fil vu par l'appelant : l'élève (équipe lue chez Identités) et l'accès décidé par ExchangeRules. */
    private record Thread(Learner learner, Access access) {}

    private Thread thread(Caller caller, UUID learnerId, String channel, UUID followerId) {
        if (ExchangeRules.FOLLOWER.equals(channel)) {
            // Tiers refusés avant tout appel à Identités, puis lien lu en direct.
            ExchangeRules.followerThread(caller, learnerId, followerId, true, null);
            FollowLink link = directory.follow(followerId, learnerId);
            boolean active = link != null && link.active() && learnerId.equals(link.learnerId())
                    && followerId.equals(link.followerId());
            Access access = ExchangeRules.followerThread(caller, learnerId, followerId, active, null);
            return new Thread(new Learner(learnerId, "", null, null, null, false), access);
        }
        // EVO-144 : un suiveur n'écrit qu'à ses élèves suivis et dans son propre fil avec l'équipe.
        boolean ownTeam = caller.id().equals(learnerId) && ExchangeRules.TEAM.equals(channel);
        if (caller.follower() && !ownTeam) {
            throw HttpError.forbidden("Un suiveur n’accède qu’aux échanges avec les élèves qu’il suit.");
        }
        if (caller.learner() && !caller.id().equals(learnerId)) {
            throw HttpError.forbidden("Ces messages appartiennent à un autre élève.");
        }
        Learner learner = directory.owner(learnerId, channel);
        return new Thread(learner, ExchangeRules.thread(caller, learner.team(), channel));
    }

    /**
     * Conversation où l'on écrit : fil (learnerId, channel, followerId pour le canal follower), groupe (groupId) ou
     * conversation entre élèves (peerId : l'autre élève, EVO-145).
     */
    public record TypingRequest(String learnerId, String channel, String followerId, String groupId, String peerId) {
        public TypingRequest(String learnerId, String channel, String followerId, String groupId) {
            this(learnerId, channel, followerId, groupId, null);
        }
    }

    /** emoji : la réaction choisie, ou null pour retirer la sienne. */
    public record ReactionRequest(String emoji) {}

    public record ReactionList(UUID messageId, List<MessageExtras.Reaction> reactions) {}

    public record DeleteResult(UUID id, boolean deleted) {}

    /** Fichier à joindre : nom, type annoncé par le navigateur, taille en octets. */
    public record AttachmentRequest(String fileName, String mimeType, Long size) {}

    public record LinksRequest(List<String> ids) {}

    public record LinkList(List<MessageFiles.Link> links) {}
}

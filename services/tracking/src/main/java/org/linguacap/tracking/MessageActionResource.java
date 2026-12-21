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

    /**
     * « … est en train d'écrire » (204) : signal éphémère aux autres participants de la conversation ouverte, au plus un
     * toutes les 2,5 secondes par auteur ; seulement si l'appelant peut y écrire (403 sinon). Rien n'est enregistré.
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
        }
        return new DeleteResult(messageId, true);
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
        if (caller.follower()) throw HttpError.forbidden("Un suiveur n’accède qu’aux échanges avec les élèves qu’il suit.");
        if (caller.learner() && !caller.id().equals(learnerId)) {
            throw HttpError.forbidden("Ces messages appartiennent à un autre élève.");
        }
        Learner learner = directory.learner(learnerId);
        return new Thread(learner, ExchangeRules.thread(caller, learner.team(), channel));
    }

    /** Conversation où l'on écrit : fil (learnerId, channel, followerId pour le canal follower) ou groupe (groupId). */
    public record TypingRequest(String learnerId, String channel, String followerId, String groupId) {}

    /** emoji : la réaction choisie, ou null pour retirer la sienne. */
    public record ReactionRequest(String emoji) {}

    public record ReactionList(UUID messageId, List<MessageExtras.Reaction> reactions) {}

    public record DeleteResult(UUID id, boolean deleted) {}
}

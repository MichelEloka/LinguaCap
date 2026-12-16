package org.linguacap.tracking;

import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.linguacap.common.HttpError;
import org.linguacap.tracking.ExchangeRules.Caller;
import org.linguacap.tracking.ExchangeStore.Person;
import org.linguacap.tracking.SchoolRules.MemberRow;
import org.linguacap.tracking.SchoolRules.PeerAccess;
import org.linguacap.tracking.SchoolRules.PeerSide;
import org.linguacap.tracking.SchoolRules.SchoolRow;
import org.linguacap.tracking.SchoolStore.PeerRow;
import org.linguacap.tracking.SchoolStore.PeerThreadRow;

/**
 * Messages privés entre deux élèves d'une même école (EVO-100, plan §5) : conversations, page d'une conversation,
 * envoi (clientId, 20 messages par 10 minutes), accusé de lecture. Seulement entre élèves actifs d'une même école
 * active, réglage peer_messages de l'école, JAMAIS si l'un des deux a moins de 15 ans (409 explicite). Une conversation
 * dont les conditions ne tiennent plus reste lisible, sans écriture. L'administration ne lit un message qu'à son
 * signalement (cible peer_message).
 */
@Path("/v1/peers")
@Produces(MediaType.APPLICATION_JSON)
public class PeerResource {
    private static final int PAGE = 30;

    @Inject ExchangeDirectory directory;
    @Inject SchoolStore schools;
    @Inject ExchangeStore exchanges;
    @Inject TrackingSync sync;

    /** Conversations de l'élève ayant au moins un message, les plus récentes d'abord. */
    @GET
    @Path("/threads")
    public PeerThreadList threads() {
        Caller caller = directory.caller();
        if (!caller.learner()) throw HttpError.forbidden(SchoolRules.PEERS_LEARNERS);
        sync.catchUp();
        List<PeerThreadRow> rows = schools.peerThreads(caller.id());
        Set<UUID> ids = new HashSet<>();
        ids.add(caller.id());
        rows.forEach(row -> ids.add(row.otherId()));
        Set<UUID> minors = schools.under15(ids);
        if (under15(directory, schools, caller, minors.contains(caller.id()))) throw HttpError.conflict(SchoolRules.PEERS_UNDER_15);
        Map<UUID, MemberRow> memberships = schools.memberships(ids);
        MemberRow mine = memberships.get(caller.id());
        SchoolRow school = mine == null ? null : schools.school(mine.schoolId());
        PeerSide me = new PeerSide(caller.id(), mine, false);
        Map<UUID, Person> people = exchanges.people(ids);
        List<PeerThread> threads = new ArrayList<>();
        for (PeerThreadRow row : rows) {
            PeerSide other = new PeerSide(row.otherId(), memberships.get(row.otherId()), minors.contains(row.otherId()));
            PeerAccess access = SchoolRules.peerAccess(caller, me, other, school, true);
            threads.add(thread(caller, row.otherId(), people.get(row.otherId()), row.last(), row.unread(), access));
        }
        return new PeerThreadList(threads);
    }

    /** Page d'une conversation, du plus ancien au plus récent ; nextBefore : borne de la page plus ancienne. */
    @GET
    @Path("/{learnerId}/messages")
    public PeerPage page(@PathParam("learnerId") String otherValue, @QueryParam("before") String beforeValue,
                         @QueryParam("limit") Integer limitValue) {
        Context context = context(otherValue);
        OffsetDateTime before = ExchangeRules.before(beforeValue);
        int limit = ExchangeRules.limit(limitValue == null ? PAGE : limitValue);
        List<PeerRow> rows = schools.peerPage(context.me(), context.other(), before, limit + 1);
        boolean more = rows.size() > limit;
        List<PeerRow> page = more ? rows.subList(1, rows.size()) : rows;
        Map<UUID, OffsetDateTime> reads = schools.peerReads(context.me(), context.other());
        Map<UUID, Person> people = exchanges.people(List.of(context.me(), context.other()));
        List<PeerMessage> messages = new ArrayList<>();
        for (PeerRow row : page) messages.add(message(context.me(), row, reads, people));
        PeerRow last = page.isEmpty() ? null : page.get(page.size() - 1);
        int unread = 0;
        for (PeerRow row : page) {
            OffsetDateTime until = reads.get(context.me());
            if (row.recipientId().equals(context.me()) && (until == null || row.sentAt().isAfter(until))) unread++;
        }
        PeerThread thread = thread(directory.caller(), context.other(), people.get(context.other()), last, unread,
                context.access());
        return new PeerPage(thread, messages, more && !page.isEmpty() ? MessageResource.instant(page.get(0).sentAt()) : null);
    }

    /** Envoi : 201 et le message, ou 200 et le message déjà enregistré si clientId est rejoué ; règles de SchoolRules. */
    @POST
    @Path("/{learnerId}/messages")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response send(@PathParam("learnerId") String otherValue, SendRequest request) {
        Context context = context(otherValue);
        if (!context.access().write()) {
            throw HttpError.conflict(context.access().readOnlyReason() == null ? "Vous ne pouvez pas écrire à cet élève."
                    : context.access().readOnlyReason());
        }
        if (request == null) throw HttpError.badRequest("Écrivez un message avant de l’envoyer.");
        String text = ExchangeRules.text(request.text(), SchoolRules.PEER_MAX, "Le message");
        UUID clientId = ExchangeRules.clientId(request.clientId());
        SchoolStore.Posted<PeerRow> sent = schools.sendPeer(context.school().id(), context.me(), context.other(), text,
                clientId);
        PeerMessage message = message(context.me(), sent.row(), Map.of(),
                exchanges.people(List.of(context.me(), context.other())));
        return Response.status(sent.replay() ? Response.Status.OK : Response.Status.CREATED).entity(message).build();
    }

    /** Lu jusqu'à un message de la conversation ; renvoie les non-lus restants de cette conversation. */
    @POST
    @Path("/{learnerId}/read")
    @Consumes(MediaType.APPLICATION_JSON)
    public MessageResource.ReadResult read(@PathParam("learnerId") String otherValue, MessageResource.ReadRequest request) {
        Context context = context(otherValue);
        UUID upTo = ExchangeRules.uuid(request == null ? null : request.upTo(), "Indiquez le dernier message lu (upTo).");
        return new MessageResource.ReadResult(schools.markPeerRead(context.me(), context.other(), upTo));
    }

    // --- Accès ------------------------------------------------------------------------------------------------------

    /** Conversation vue par l'appelant : les deux élèves, l'école de l'appelant et l'accès (SchoolRules.peerAccess). */
    private record Context(UUID me, UUID other, SchoolRow school, PeerAccess access) {}

    private Context context(String otherValue) {
        Caller caller = directory.caller();
        if (!caller.learner()) throw HttpError.forbidden(SchoolRules.PEERS_LEARNERS);
        UUID other = MessageResource.learnerId(otherValue);
        sync.catchUp();
        Set<UUID> minors = schools.under15(List.of(caller.id(), other));
        if (under15(directory, schools, caller, minors.contains(caller.id()))) throw HttpError.conflict(SchoolRules.PEERS_UNDER_15);
        Map<UUID, MemberRow> memberships = schools.memberships(List.of(caller.id(), other));
        MemberRow mine = memberships.get(caller.id());
        SchoolRow school = mine == null ? null : schools.school(mine.schoolId());
        boolean hasMessages = !caller.id().equals(other) && schools.hasPeerMessages(caller.id(), other);
        PeerAccess access = SchoolRules.peerAccess(caller, new PeerSide(caller.id(), mine, false),
                new PeerSide(other, memberships.get(other), minors.contains(other)), school, hasMessages);
        return new Context(caller.id(), other, school, access);
    }

    /**
     * Mention « moins de 15 ans » de l'appelant : projetée par Suivi ou lue sur son profil chez Identités (/v1/me,
     * ads.child) ; une différence corrige la projection (Identités fait foi pour l'appelant).
     */
    static boolean under15(ExchangeDirectory directory, SchoolStore schools, Caller caller, boolean projected) {
        var ads = directory.me().path("ads");
        if (!ads.path("child").isBoolean()) return projected;
        boolean child = ads.path("child").booleanValue();
        if (child != projected) schools.heal(caller.id(), child, false);
        return child;
    }

    // --- Formes -----------------------------------------------------------------------------------------------------

    private static PeerThread thread(Caller caller, UUID other, Person person, PeerRow last, int unread, PeerAccess access) {
        LastPeerMessage lastMessage = last == null ? null : new LastPeerMessage(last.id(), last.senderId().equals(caller.id()),
                ExchangeRules.preview(last.hidden() ? ExchangeRules.HIDDEN_TEXT : last.text()),
                MessageResource.instant(last.sentAt()));
        return new PeerThread(other, SchoolRules.shortName(person == null ? "" : person.name()),
                person == null ? null : person.photoUrl(), lastMessage, unread, access.write(), access.readOnlyReason());
    }

    /** Message vu par un des deux élèves : readByOther, lu par son destinataire ; un message masqué n'est plus servi. */
    static PeerMessage message(UUID me, PeerRow row, Map<UUID, OffsetDateTime> reads, Map<UUID, Person> people) {
        Person author = people.get(row.senderId());
        OffsetDateTime until = reads.get(row.recipientId());
        return new PeerMessage(row.id(), row.senderId(), SchoolRules.shortName(author == null ? "" : author.name()),
                row.hidden() ? ExchangeRules.HIDDEN_TEXT : row.text(), MessageResource.instant(row.sentAt()),
                row.senderId().equals(me), until != null && !until.isBefore(row.sentAt()), row.hidden());
    }

    public record SendRequest(String text, String clientId) {}

    public record LastPeerMessage(UUID id, boolean mine, String preview, String sentAt) {}

    /** Conversation avec un autre élève : canWrite faux et readOnlyReason quand les règles ne permettent plus d'écrire. */
    public record PeerThread(UUID learnerId, String name, String photoUrl, LastPeerMessage lastMessage, int unread,
                             boolean canWrite, String readOnlyReason) {}

    public record PeerThreadList(List<PeerThread> threads) {}

    public record PeerMessage(UUID id, UUID authorId, String authorName, String text, String sentAt, boolean mine,
                              boolean readByOther, boolean hidden) {}

    public record PeerPage(PeerThread thread, List<PeerMessage> messages, String nextBefore) {}
}

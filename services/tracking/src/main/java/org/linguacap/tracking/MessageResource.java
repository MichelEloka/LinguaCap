package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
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
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.linguacap.common.HttpError;
import org.linguacap.tracking.ExchangeDirectory.FollowLink;
import org.linguacap.tracking.ExchangeDirectory.Learner;
import org.linguacap.tracking.ExchangeRules.Access;
import org.linguacap.tracking.ExchangeRules.Caller;
import org.linguacap.tracking.ExchangeStore.MessageRow;
import org.linguacap.tracking.ExchangeStore.Person;
import org.linguacap.tracking.ExchangeStore.ThreadRow;

/**
 * Messagerie dans les deux sens (EVO-012) : un fil par élève et par canal (teacher, reviewer, team), dans la table
 * historique des encouragements. Droits décidés en direct par Identités (équipe de l'élève, droit de correction) et
 * ExchangeRules ; débit, idempotence (clientId) et accusé de lecture dans ExchangeStore.
 *
 * <p>Canal follower (EVO-022) : un fil par élève et par suiveur, désigné par le paramètre {@code followerId}, obligatoire
 * pour ce canal et refusé ailleurs (aucun chemin nouveau). Le lien de suivi est lu chez Identités à chaque appel ; un
 * suiveur n'accède à aucun autre canal (403 avant tout appel à Identités), hors son propre fil avec l'équipe.
 *
 * <p>« L'équipe LinguaKlar » (EVO-144) : le fil {@code team} de tout compte qui n'est pas administrateur, désigné par
 * l'identifiant de son titulaire à la place de learnerId (professeur, principal, suiveur, personnel compris). Le
 * titulaire le voit dans ses fils dès qu'il a un message ; l'administration le trouve dans sa boîte et dans la fiche du
 * compte ({@code ?learnerId=}), et n'y écrit qu'avec le droit messages.team.
 */
@Path("/v1/messages/threads")
@Produces(MediaType.APPLICATION_JSON)
public class MessageResource {
    private static final int PAGE = 30;

    @Inject ExchangeDirectory directory;
    @Inject ExchangeStore store;
    @Inject MessageExtras extras;
    @Inject MessageFiles files;

    /**
     * Fils de l'élève (professeur s'il est accompagné, correcteur s'il en a un, équipe toujours, et les fils fermés qui
     * gardent des messages) ; pour le personnel, les fils d'un élève ({@code learnerId}) ou la boîte de réception : fils
     * « teacher » des élèves du professeur référent, « reviewer » des élèves du correcteur désigné, « team » ayant des
     * messages pour l'administration ; non-lus d'abord, puis les plus récents.
     */
    @GET
    public ThreadList threads(@QueryParam("learnerId") String requestedLearnerId) {
        Caller caller = directory.caller();
        if (caller.learner()) {
            if (requestedLearnerId != null && !caller.id().equals(learnerId(requestedLearnerId))) {
                throw HttpError.forbidden("Ces messages appartiennent à un autre élève.");
            }
            List<Thread> threads = new ArrayList<>(learnerThreads(caller));
            threads.addAll(learnerFollowerThreads(caller));
            return new ThreadList(threads);
        }
        if (caller.follower()) {
            List<Thread> threads = new ArrayList<>(followerInbox(caller,
                    requestedLearnerId == null ? null : learnerId(requestedLearnerId)));
            if (requestedLearnerId == null) threads.addAll(ownTeamThread(caller));
            return new ThreadList(threads);
        }
        if (!caller.staff()) throw HttpError.forbidden("Votre compte n’a accès à aucun fil.");
        if (requestedLearnerId != null) {
            Learner learner = directory.owner(learnerId(requestedLearnerId), ExchangeRules.TEAM);
            List<Thread> threads = new ArrayList<>(staffThreads(caller, learner));
            if (caller.admin() && !learner.account()) threads.addAll(adminFollowerThreads(caller, learner));
            return new ThreadList(threads);
        }
        return new ThreadList(inbox(caller));
    }

    /** Page d'un fil, du plus ancien au plus récent ; nextBefore : borne de la page plus ancienne (null au début). */
    @GET
    @Path("/{learnerId}/{channel}")
    public ThreadPage thread(@PathParam("learnerId") String learnerIdValue, @PathParam("channel") String channelValue,
                             @QueryParam("before") String beforeValue, @QueryParam("limit") Integer limitValue,
                             @QueryParam("followerId") String followerIdValue) {
        Caller caller = directory.caller();
        String channel = ExchangeRules.channel(channelValue);
        UUID followerId = ExchangeRules.followerParam(channel, followerIdValue);
        OffsetDateTime before = ExchangeRules.before(beforeValue);
        int limit = ExchangeRules.limit(limitValue == null ? PAGE : limitValue);
        if (followerId != null) return followerPage(caller, learnerId(learnerIdValue), followerId, before, limit);
        Learner learner = ownerFor(caller, learnerId(learnerIdValue), channel);
        Access access = ExchangeRules.thread(caller, learner.team(), channel);
        boolean learnerView = caller.id().equals(learner.id());
        ThreadRow row = first(store.threads(List.of(learner.id()), List.of(channel), caller.id(), learnerView));
        if (row == null && !access.write()) throw HttpError.notFound("Ce fil ne contient aucun message.");
        List<MessageRow> rows = store.page(learner.id(), channel, before, limit + 1);
        boolean more = rows.size() > limit;
        List<MessageRow> page = more ? rows.subList(1, rows.size()) : rows;
        Map<UUID, OffsetDateTime> reads = store.reads(learner.id(), channel);
        Map<UUID, MessageRow> cited = cited(page, cite -> cite.learnerId().equals(learner.id()) && cite.channel().equals(channel));
        List<UUID> authors = new ArrayList<>(page.stream().map(MessageRow::authorId).toList());
        cited.values().forEach(cite -> authors.add(cite.authorId()));
        Names names = names(learner, authors);
        Map<UUID, List<MessageExtras.Reaction>> reactions = reactions(caller, page);
        Map<UUID, List<MessageFiles.Attachment>> attachments = attachments(caller, page);
        List<ThreadMessage> messages = new ArrayList<>();
        for (MessageRow message : page) {
            MessageRow quoted = message.replyToId() == null ? null : cited.get(message.replyToId());
            messages.add(withAttachments(message(caller, learner, message, reads, names, reply(message.replyToId(), quoted,
                    quoted == null ? null : message(caller, learner, quoted, reads, names, null, List.of())),
                    reactions.getOrDefault(message.id(), List.of())), attachments.getOrDefault(message.id(), List.of())));
        }
        Thread thread = thread(caller, learner, channel, access, row, learnerView ? counterpart(learner, channel) : asCounterpart(learner));
        return new ThreadPage(thread, messages, more && !page.isEmpty() ? instant(page.get(0).sentAt()) : null);
    }

    /**
     * Envoi dans un fil : 201 et le message, ou 200 et le message déjà enregistré si clientId est rejoué. alertId :
     * professeur référent, canal teacher (la relance et la reprise mesurée restent celles de l'encouragement).
     */
    @POST
    @Path("/{learnerId}/{channel}")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response send(@PathParam("learnerId") String learnerIdValue, @PathParam("channel") String channelValue,
                         @QueryParam("followerId") String followerIdValue, SendRequest request) {
        Caller caller = directory.caller();
        String channel = ExchangeRules.channel(channelValue);
        UUID followerId = ExchangeRules.followerParam(channel, followerIdValue);
        if (followerId != null) return followerSend(caller, learnerId(learnerIdValue), followerId, request);
        Learner learner = ownerFor(caller, learnerId(learnerIdValue), channel);
        Access access = ExchangeRules.thread(caller, learner.team(), channel);
        ExchangeRules.requireWrite(access);
        if (request == null) throw HttpError.badRequest("Écrivez un message avant de l’envoyer.");
        List<UUID> fileIds = ExchangeRules.attachments(request.attachments());
        String text = ExchangeRules.text(request.text(), ExchangeRules.MESSAGE_MAX, "Le message", !fileIds.isEmpty());
        UUID clientId = ExchangeRules.clientId(request.clientId());
        UUID alertId = null;
        if (request.alertId() != null) {
            if (!ExchangeRules.TEACHER.equals(channel) || !ExchangeRules.TEACHER.equals(access.authorRole())) {
                throw HttpError.badRequest("Seul le professeur référent répond à une alerte, dans le fil professeur.");
            }
            alertId = ExchangeRules.uuid(request.alertId(), "Alerte invalide.");
        }
        UUID replyTo = replyTo(request.replyTo());
        List<MessageFiles.Attachment> joined = files.attach(caller.id(), fileIds, clientId);
        ExchangeStore.Sent sent = store.send(learner.id(), channel, null, caller.id(), access.authorRole(), text, clientId,
                alertId, replyTo, joined);
        MessageRow quoted = sent.message().replyToId() == null ? null : store.message(sent.message().replyToId());
        List<UUID> authors = new ArrayList<>(List.of(caller.id()));
        if (quoted != null) authors.add(quoted.authorId());
        Names names = names(learner, authors);
        ThreadMessage message = withAttachments(message(caller, learner, sent.message(), Map.of(), names,
                reply(sent.message().replyToId(), quoted,
                        quoted == null ? null : message(caller, learner, quoted, Map.of(), names, null, List.of())),
                List.of()), attachments(caller, List.of(sent.message())).getOrDefault(sent.message().id(), List.of()));
        return Response.status(sent.replay() ? Response.Status.OK : Response.Status.CREATED).entity(message).build();
    }

    /** Accusé de lecture jusqu'à un message du fil ; renvoie les non-lus restants (0 hors participants, sans effet). */
    @POST
    @Path("/{learnerId}/{channel}/read")
    @Consumes(MediaType.APPLICATION_JSON)
    public ReadResult read(@PathParam("learnerId") String learnerIdValue, @PathParam("channel") String channelValue,
                           @QueryParam("followerId") String followerIdValue, ReadRequest request) {
        Caller caller = directory.caller();
        String channel = ExchangeRules.channel(channelValue);
        UUID followerId = ExchangeRules.followerParam(channel, followerIdValue);
        if (followerId != null) {
            FollowerThread context = followerContext(caller, learnerId(learnerIdValue), followerId);
            UUID upTo = ExchangeRules.uuid(request == null ? null : request.upTo(), "Indiquez le dernier message lu (upTo).");
            if (!context.access().participant()) return new ReadResult(0);
            return new ReadResult(store.markFollowerRead(context.learner().id(), followerId, caller.id(), upTo,
                    context.learnerView()));
        }
        Learner learner = ownerFor(caller, learnerId(learnerIdValue), channel);
        Access access = ExchangeRules.thread(caller, learner.team(), channel);
        UUID upTo = ExchangeRules.uuid(request == null ? null : request.upTo(), "Indiquez le dernier message lu (upTo).");
        if (!access.participant()) return new ReadResult(0);
        return new ReadResult(store.markRead(learner.id(), channel, caller.id(), upTo, caller.id().equals(learner.id())));
    }

    // --- Listes -------------------------------------------------------------------------------------------------

    private List<Thread> learnerThreads(Caller caller) {
        Learner self = directory.learner(caller.id());
        Map<String, ThreadRow> rows = new HashMap<>();
        for (ThreadRow row : store.threads(List.of(self.id()), ExchangeRules.STAFF_CHANNELS, caller.id(), true)) {
            rows.put(row.channel(), row);
        }
        List<Thread> threads = new ArrayList<>();
        for (String channel : ExchangeRules.STAFF_CHANNELS) {
            Access access = ExchangeRules.thread(caller, self.team(), channel);
            if (!access.write() && !rows.containsKey(channel)) continue;
            threads.add(thread(caller, self, channel, access, rows.get(channel), counterpart(self, channel)));
        }
        return threads;
    }

    private List<Thread> staffThreads(Caller caller, Learner learner) {
        Map<String, ThreadRow> rows = new HashMap<>();
        for (ThreadRow row : store.threads(List.of(learner.id()), ExchangeRules.STAFF_CHANNELS, caller.id(), false)) {
            rows.put(row.channel(), row);
        }
        List<Thread> threads = new ArrayList<>();
        for (String channel : ExchangeRules.STAFF_CHANNELS) {
            Access access;
            try {
                access = ExchangeRules.thread(caller, learner.team(), channel);
            } catch (jakarta.ws.rs.WebApplicationException refused) {
                continue;
            }
            if (!access.write() && !rows.containsKey(channel)) continue;
            // Le titulaire d'un fil de l'équipe qui n'est pas élève (EVO-144) y voit l'équipe, les autres le titulaire.
            Counterpart shown = caller.id().equals(learner.id()) ? counterpart(learner, channel) : asCounterpart(learner);
            threads.add(thread(caller, learner, channel, access, rows.get(channel), shown));
        }
        if (threads.isEmpty() && !caller.admin() && !learner.canGrade()) {
            throw HttpError.forbidden("Vous n’avez accès à aucun fil de cet élève.");
        }
        return threads;
    }

    private List<Thread> inbox(Caller caller) {
        List<Thread> threads = new ArrayList<>(ownTeamThread(caller));
        Set<String> seen = new HashSet<>();
        if (caller.teacher()) {
            Map<UUID, Learner> roster = directory.roster();
            addInbox(threads, seen, caller, roster, ExchangeRules.TEACHER, true);
            // Élèves de son école (EVO-098) : leurs fils « teacher » qui ont des messages, en plus de ses élèves référents.
            Set<UUID> school = new HashSet<>(directory.schoolLearners());
            school.removeAll(roster.keySet());
            if (!school.isEmpty()) addInbox(threads, seen, caller, directory.learners(school), ExchangeRules.TEACHER, false);
        }
        if (caller.correction()) addInbox(threads, seen, caller, directory.reviewed(), ExchangeRules.REVIEWER, true);
        if (caller.admin()) {
            List<ThreadRow> team = store.threads(null, List.of(ExchangeRules.TEAM), caller.id(), false);
            if (!team.isEmpty()) {
                Map<UUID, Learner> all = directory.roster();
                Map<UUID, Learner> withMessages = new HashMap<>();
                List<UUID> others = new ArrayList<>();
                for (ThreadRow row : team) {
                    Learner learner = all.get(row.learnerId());
                    if (learner != null) withMessages.put(learner.id(), learner);
                    else others.add(row.learnerId());
                }
                addInbox(threads, seen, caller, withMessages, ExchangeRules.TEAM, false);
                // EVO-144 : fils de l'équipe des comptes qui ne sont pas élèves, nommés d'après tracking.people.
                addInbox(threads, seen, caller, accounts(others), ExchangeRules.TEAM, false);
            }
        }
        threads.sort(Comparator.comparing((Thread thread) -> thread.unread() == 0)
                .thenComparing(thread -> thread.lastMessage() == null ? Instant.MIN : Instant.parse(thread.lastMessage().sentAt()),
                        Comparator.reverseOrder())
                .thenComparing(Thread::learnerName, String.CASE_INSENSITIVE_ORDER));
        return threads;
    }

    /** Fils d'un canal pour ces élèves ; {@code withEmpty} : aussi les fils sans message (pour écrire le premier). */
    private void addInbox(List<Thread> threads, Set<String> seen, Caller caller, Map<UUID, Learner> learners, String channel,
                          boolean withEmpty) {
        if (learners.isEmpty()) return;
        Map<UUID, ThreadRow> rows = new HashMap<>();
        for (ThreadRow row : store.threads(learners.keySet(), List.of(channel), caller.id(), false)) rows.put(row.learnerId(), row);
        for (Learner learner : learners.values()) {
            ThreadRow row = rows.get(learner.id());
            if (row == null && !withEmpty) continue;
            Access access;
            try {
                access = ExchangeRules.thread(caller, learner.team(), channel);
            } catch (jakarta.ws.rs.WebApplicationException refused) {
                continue;
            }
            if (!seen.add(learner.id() + "/" + channel)) continue;
            threads.add(thread(caller, learner, channel, access, row, asCounterpart(learner)));
        }
    }

    /**
     * Fil de l'équipe de l'appelant qui n'est ni élève ni administrateur (EVO-144) : professeur, principal, suiveur,
     * personnel ; seulement quand il a un message (l'équipe écrit la première, le titulaire répond).
     */
    private List<Thread> ownTeamThread(Caller caller) {
        if (caller.learner() || caller.admin()) return List.of();
        ThreadRow row = first(store.threads(List.of(caller.id()), List.of(ExchangeRules.TEAM), caller.id(), true));
        if (row == null) return List.of();
        Learner self = directory.owner(caller.id(), ExchangeRules.TEAM);
        Access access = ExchangeRules.thread(caller, self.team(), ExchangeRules.TEAM);
        return List.of(thread(caller, self, ExchangeRules.TEAM, access, row, counterpart(self, ExchangeRules.TEAM)));
    }

    /**
     * Titulaires des fils de l'équipe qui ne sont pas élèves (EVO-144), d'après les noms, photos et rôles retenus par
     * Suivi ; un administrateur (compte promu depuis) ou un compte inconnu est ignoré.
     */
    private Map<UUID, Learner> accounts(List<UUID> ids) {
        Map<UUID, Learner> accounts = new LinkedHashMap<>();
        if (ids.isEmpty()) return accounts;
        for (Person person : store.people(ids).values()) {
            if (ExchangeDirectory.ACCOUNT_ROLES.contains(person.role())) {
                accounts.put(person.id(), Learner.account(person.id(), person.name(), person.photoUrl(), person.role()));
            }
        }
        return accounts;
    }

    // --- Canal follower (EVO-022) -------------------------------------------------------------------------------

    /** Suiveur sur un canal de l'équipe : 403, avant tout appel à Identités. */
    private static void refuseFollower(Caller caller) {
        if (caller.follower()) throw HttpError.forbidden("Un suiveur n’accède qu’aux échanges avec les élèves qu’il suit.");
    }

    /**
     * Fil d'un élève et d'un suiveur vu par l'appelant : l'élève (nom et photo), le nom et la photo du suiveur (null s'il
     * a été effacé), le lien lu chez Identités (null sans lien) et l'accès décidé par ExchangeRules.
     */
    private record FollowerThread(Learner learner, UUID followerId, String followerName, String followerPhotoUrl,
                                  FollowLink link, Access access, boolean learnerView) {}

    /**
     * Contexte d'un fil follower. Les appelants sans droit (autre élève, professeur, personnel, autre suiveur) sont
     * refusés avant tout appel à Identités ; le lien est ensuite lu en direct (sans cache).
     */
    private FollowerThread followerContext(Caller caller, UUID learnerId, UUID followerId) {
        ExchangeRules.followerThread(caller, learnerId, followerId, true, null);
        FollowLink link = directory.follow(followerId, learnerId);
        if (link != null && !(learnerId.equals(link.learnerId()) && followerId.equals(link.followerId()))) link = null;
        boolean active = link != null && link.active();
        Person known = link != null && link.followerName() != null ? null
                : store.people(List.of(followerId)).get(followerId);
        String followerName = link != null && link.followerName() != null ? link.followerName()
                : known != null && ExchangeRules.FOLLOWER.equals(known.role()) ? known.name() : null;
        String followerPhoto = active ? link.followerPhotoUrl() : null;
        Access access = ExchangeRules.followerThread(caller, learnerId, followerId, active, followerName);
        boolean learnerView = caller.id().equals(learnerId);
        Learner learner;
        if (learnerView) {
            JsonNode me = directory.me();
            learner = new Learner(learnerId, me.path("displayName").asText(""), ExchangeDirectory.text(me, "photoUrl"),
                    null, null, false);
        } else if (caller.follower()) {
            learner = new Learner(learnerId, link.learnerName() == null ? "" : link.learnerName(), link.learnerPhotoUrl(),
                    null, null, false);
        } else {
            Learner shown = directory.learner(learnerId);
            learner = new Learner(learnerId, shown.name(), shown.photoUrl(), null, null, false);
        }
        return new FollowerThread(learner, followerId, followerName, followerPhoto, link, access, learnerView);
    }

    private ThreadPage followerPage(Caller caller, UUID learnerId, UUID followerId, OffsetDateTime before, int limit) {
        FollowerThread context = followerContext(caller, learnerId, followerId);
        ThreadRow row = first(store.followerThreads(learnerId, followerId, caller.id(), context.learnerView()));
        if (row == null && !context.access().write()) throw HttpError.notFound("Ce fil ne contient aucun message.");
        List<MessageRow> rows = store.followerPage(learnerId, followerId, before, limit + 1);
        boolean more = rows.size() > limit;
        List<MessageRow> page = more ? rows.subList(1, rows.size()) : rows;
        Map<UUID, OffsetDateTime> reads = store.followerReads(learnerId, followerId);
        Map<UUID, MessageRow> cited = cited(page, cite -> cite.learnerId().equals(learnerId)
                && ExchangeRules.FOLLOWER.equals(cite.channel()) && followerId.equals(cite.followerId()));
        Map<UUID, List<MessageExtras.Reaction>> reactions = reactions(caller, page);
        Map<UUID, List<MessageFiles.Attachment>> attachments = attachments(caller, page);
        List<ThreadMessage> messages = new ArrayList<>();
        for (MessageRow message : page) {
            MessageRow quoted = message.replyToId() == null ? null : cited.get(message.replyToId());
            messages.add(withAttachments(followerMessage(caller, context, message, reads, reply(message.replyToId(), quoted,
                    quoted == null ? null : followerMessage(caller, context, quoted, reads, null, List.of())),
                    reactions.getOrDefault(message.id(), List.of())), attachments.getOrDefault(message.id(), List.of())));
        }
        return new ThreadPage(followerThreadView(caller, context, row), messages,
                more && !page.isEmpty() ? instant(page.get(0).sentAt()) : null);
    }

    private Response followerSend(Caller caller, UUID learnerId, UUID followerId, SendRequest request) {
        FollowerThread context = followerContext(caller, learnerId, followerId);
        ExchangeRules.requireWrite(context.access());
        if (request == null) throw HttpError.badRequest("Écrivez un message avant de l’envoyer.");
        List<UUID> fileIds = ExchangeRules.attachments(request.attachments());
        String text = ExchangeRules.text(request.text(), ExchangeRules.MESSAGE_MAX, "Le message", !fileIds.isEmpty());
        UUID clientId = ExchangeRules.clientId(request.clientId());
        if (request.alertId() != null) {
            throw HttpError.badRequest("Seul le professeur référent répond à une alerte, dans le fil professeur.");
        }
        List<MessageFiles.Attachment> joined = files.attach(caller.id(), fileIds, clientId);
        ExchangeStore.Sent sent = store.send(learnerId, ExchangeRules.FOLLOWER, followerId, caller.id(),
                context.access().authorRole(), text, clientId, null, replyTo(request.replyTo()), joined);
        MessageRow quoted = sent.message().replyToId() == null ? null : store.message(sent.message().replyToId());
        ThreadMessage message = withAttachments(followerMessage(caller, context, sent.message(), Map.of(),
                reply(sent.message().replyToId(), quoted,
                        quoted == null ? null : followerMessage(caller, context, quoted, Map.of(), null, List.of())),
                List.of()), attachments(caller, List.of(sent.message())).getOrDefault(sent.message().id(), List.of()));
        return Response.status(sent.replay() ? Response.Status.OK : Response.Status.CREATED).entity(message).build();
    }

    /**
     * Fils follower de l'élève : un par suiveur dont le lien est actif, ou dont le fil garde des messages (lien fini ou
     * suiveur effacé : lecture seule, « Ancien suiveur »). Les plus récents d'abord.
     */
    private List<Thread> learnerFollowerThreads(Caller caller) {
        Map<UUID, FollowLink> links = byFollower(directory.followLinksOfLearner(caller.id()));
        Map<UUID, ThreadRow> rows = new LinkedHashMap<>();
        for (ThreadRow row : store.followerThreads(caller.id(), null, caller.id(), true)) rows.put(row.followerId(), row);
        JsonNode me = directory.me();
        Learner self = new Learner(caller.id(), me.path("displayName").asText(""), ExchangeDirectory.text(me, "photoUrl"),
                null, null, false);
        Set<UUID> followers = new LinkedHashSet<>(rows.keySet());
        for (FollowLink link : links.values()) if (link.active()) followers.add(link.followerId());
        Map<UUID, Person> people = store.people(followers.stream().filter(id -> !links.containsKey(id)).toList());
        List<Thread> threads = new ArrayList<>();
        for (UUID followerId : followers) {
            FollowLink link = links.get(followerId);
            boolean active = link != null && link.active();
            Person known = people.get(followerId);
            String name = link != null && link.followerName() != null ? link.followerName()
                    : known != null && ExchangeRules.FOLLOWER.equals(known.role()) ? known.name() : null;
            Access access = ExchangeRules.followerThread(caller, caller.id(), followerId, active, name);
            FollowerThread context = new FollowerThread(self, followerId, name, active ? link.followerPhotoUrl() : null, link,
                    access, true);
            threads.add(followerThreadView(caller, context, rows.get(followerId)));
        }
        return sortedByLastMessage(threads);
    }

    /**
     * Fils du suiveur : un par élève suivi dont le lien est actif (les autres disparaissent aussitôt) ; avec
     * {@code learnerId}, celui de cet élève seul (404 s'il n'est pas suivi). Non-lus d'abord, puis les plus récents.
     */
    private List<Thread> followerInbox(Caller caller, UUID learnerId) {
        Map<UUID, FollowLink> active = new LinkedHashMap<>();
        for (FollowLink link : directory.followLinksOfFollower(caller.id())) {
            if (link.active() && caller.id().equals(link.followerId())) active.putIfAbsent(link.learnerId(), link);
        }
        if (learnerId != null) {
            FollowLink link = active.get(learnerId);
            if (link == null) throw HttpError.notFound("Élève introuvable.");
            active = Map.of(learnerId, link);
        }
        Map<UUID, ThreadRow> rows = new HashMap<>();
        for (ThreadRow row : store.followerThreads(learnerId, caller.id(), caller.id(), false)) {
            rows.put(row.learnerId(), row);
        }
        List<Thread> threads = new ArrayList<>();
        for (FollowLink link : active.values()) {
            Learner learner = new Learner(link.learnerId(), link.learnerName() == null ? "" : link.learnerName(),
                    link.learnerPhotoUrl(), null, null, false);
            Access access = ExchangeRules.followerThread(caller, link.learnerId(), caller.id(), true, link.followerName());
            FollowerThread context = new FollowerThread(learner, caller.id(), link.followerName(), link.followerPhotoUrl(),
                    link, access, false);
            threads.add(followerThreadView(caller, context, rows.get(link.learnerId())));
        }
        threads.sort(Comparator.comparing((Thread thread) -> thread.unread() == 0)
                .thenComparing(thread -> thread.lastMessage() == null ? Instant.MIN : Instant.parse(thread.lastMessage().sentAt()),
                        Comparator.reverseOrder())
                .thenComparing(Thread::learnerName, String.CASE_INSENSITIVE_ORDER));
        return threads;
    }

    /** Administration, fiche d'un élève : ses fils follower ayant des messages, en lecture seule. */
    private List<Thread> adminFollowerThreads(Caller caller, Learner learner) {
        List<ThreadRow> rows = store.followerThreads(learner.id(), null, caller.id(), false);
        if (rows.isEmpty()) return List.of();
        Map<UUID, FollowLink> links = byFollower(directory.followLinksOfLearner(learner.id()));
        Map<UUID, Person> people = store.people(rows.stream().map(ThreadRow::followerId)
                .filter(id -> !links.containsKey(id)).toList());
        Learner shown = new Learner(learner.id(), learner.name(), learner.photoUrl(), null, null, false);
        List<Thread> threads = new ArrayList<>();
        for (ThreadRow row : rows) {
            FollowLink link = links.get(row.followerId());
            Person known = people.get(row.followerId());
            String name = link != null && link.followerName() != null ? link.followerName()
                    : known != null && ExchangeRules.FOLLOWER.equals(known.role()) ? known.name() : null;
            boolean active = link != null && link.active();
            Access access = ExchangeRules.followerThread(caller, learner.id(), row.followerId(), active, name);
            FollowerThread context = new FollowerThread(shown, row.followerId(), name,
                    link != null ? link.followerPhotoUrl() : null, link, access, false);
            threads.add(followerThreadView(caller, context, row));
        }
        return sortedByLastMessage(threads);
    }

    /** Un lien par suiveur : l'actif d'abord, sinon le premier reçu (Identités les sert du plus récent au plus ancien). */
    private static Map<UUID, FollowLink> byFollower(List<FollowLink> links) {
        Map<UUID, FollowLink> byFollower = new LinkedHashMap<>();
        for (FollowLink link : links) {
            FollowLink current = byFollower.get(link.followerId());
            if (current == null || link.active() && !current.active()) byFollower.put(link.followerId(), link);
        }
        return byFollower;
    }

    private static List<Thread> sortedByLastMessage(List<Thread> threads) {
        threads.sort(Comparator.comparing((Thread thread) -> thread.lastMessage() == null ? Instant.MIN
                : Instant.parse(thread.lastMessage().sentAt()), Comparator.reverseOrder()));
        return threads;
    }

    /**
     * Fil follower selon le point de vue : l'élève voit son suiveur (titre et interlocuteur ; « Ancien suiveur » sans
     * nom, interlocuteur sans identifiant), le suiveur voit l'élève, l'administration voit le suiveur, sans écrire.
     */
    private Thread followerThreadView(Caller caller, FollowerThread context, ThreadRow row) {
        Learner learner = context.learner();
        String followerName = context.followerName() == null ? ExchangeRules.FORMER_FOLLOWER : context.followerName();
        Counterpart follower = new Counterpart(context.followerName() == null ? null : context.followerId(), followerName,
                ExchangeRules.FOLLOWER, context.followerPhotoUrl());
        String title;
        Counterpart counterpart;
        if (context.learnerView()) {
            title = followerName;
            counterpart = follower;
        } else if (caller.follower()) {
            title = learner.name().isBlank() ? "Élève suivi" : learner.name();
            counterpart = asCounterpart(learner);
        } else {
            title = ExchangeRules.title(ExchangeRules.FOLLOWER, false) + " · " + followerName;
            counterpart = follower;
        }
        LastMessage last = row == null ? null : new LastMessage(row.last().id(), row.last().authorRole(),
                lastPreview(caller, row.last()), instant(row.last().sentAt()));
        Access access = context.access();
        return new Thread(learner.id(), learner.name(), learner.photoUrl(), ExchangeRules.FOLLOWER, title, counterpart, last,
                row == null || !access.participant() ? 0 : row.unread(), access.write(), access.readOnlyReason(),
                context.followerId());
    }

    /** Message d'un fil follower : l'élève, ou le suiveur (« Ancien suiveur » s'il a été effacé). */
    private ThreadMessage followerMessage(Caller caller, FollowerThread context, MessageRow row,
                                          Map<UUID, OffsetDateTime> reads, ReplyPreview replyTo,
                                          List<MessageExtras.Reaction> reactions) {
        Learner learner = context.learner();
        String authorName = ExchangeRules.learnerSide(row.authorRole()) ? learner.name()
                : context.followerName() == null ? ExchangeRules.FORMER_FOLLOWER : context.followerName();
        return new ThreadMessage(row.id(), row.authorId(), row.authorRole(), authorName, visibleText(caller, row),
                instant(row.sentAt()), null, row.authorId().equals(caller.id()), readByOther(learner, row, reads),
                row.hidden(), null, replyTo, reactions, row.deleted());
    }

    // --- Réponses et réactions (EVO-129) --------------------------------------------------------------------------

    /** Messages cités par les réponses de la page, s'ils sont de ce fil ({@code sameThread}). */
    private Map<UUID, MessageRow> cited(List<MessageRow> page, java.util.function.Predicate<MessageRow> sameThread) {
        Set<UUID> ids = new LinkedHashSet<>();
        for (MessageRow row : page) if (row.replyToId() != null) ids.add(row.replyToId());
        Map<UUID, MessageRow> found = new HashMap<>();
        for (MessageRow row : store.messages(ids).values()) if (sameThread.test(row)) found.put(row.id(), row);
        return found;
    }

    /** Réactions des messages non supprimés de la page, vues par l'appelant. */
    private Map<UUID, List<MessageExtras.Reaction>> reactions(Caller caller, List<MessageRow> page) {
        List<UUID> ids = page.stream().filter(row -> !row.deleted()).map(MessageRow::id).toList();
        return extras.reactions(ids, caller.id(), caller.learner() || caller.follower());
    }

    /**
     * Citation d'une réponse : auteur et extrait du message cité, tel que l'appelant le lirait (masqué : texte de la
     * modération) ; « supprimé » s'il n'existe plus ou a été supprimé par son auteur. Null sans citation.
     */
    static ReplyPreview reply(UUID replyToId, MessageRow quoted, ThreadMessage shown) {
        if (replyToId == null) return null;
        if (quoted == null || quoted.deleted() || shown == null) return new ReplyPreview(replyToId, null, "", true);
        return new ReplyPreview(replyToId, shown.authorName(), ExchangeRules.preview(shown.text()), false);
    }

    /**
     * Aperçu du dernier message d'un fil : « Message supprimé » pour un message supprimé par son auteur, « Pièce jointe »
     * pour un message fait seulement de fichiers.
     */
    static String lastPreview(Caller caller, MessageRow row) {
        if (row.deleted()) return ExchangeRules.DELETED_TEXT;
        String text = visibleText(caller, row);
        return text.isBlank() && row.attachmentCount() > 0 ? ExchangeRules.ATTACHMENT_TEXT : ExchangeRules.preview(text);
    }

    /** Pièces jointes des messages de la page (ni supprimés ni masqués, hors administration). */
    private Map<UUID, List<MessageFiles.Attachment>> attachments(Caller caller, List<MessageRow> page) {
        List<UUID> ids = page.stream().filter(row -> row.attachmentCount() > 0 && !row.deleted() && (!row.hidden() || caller.admin()))
                .map(MessageRow::id).toList();
        return extras.attachments(ids);
    }

    private static ThreadMessage withAttachments(ThreadMessage message, List<MessageFiles.Attachment> attachments) {
        return new ThreadMessage(message.id(), message.authorId(), message.authorRole(), message.authorName(), message.text(),
                message.sentAt(), message.alertId(), message.mine(), message.readByOther(), message.hidden(),
                message.authorSchoolName(), message.replyTo(), message.reactions(), message.deleted(), attachments);
    }

    /** Identifiant du message cité par une réponse, facultatif (400 s'il est mal formé). */
    static UUID replyTo(String value) {
        return value == null || value.isBlank() ? null : ExchangeRules.uuid(value, "Message cité invalide.");
    }

    // --- Formes -------------------------------------------------------------------------------------------------

    private Thread thread(Caller caller, Learner learner, String channel, Access access, ThreadRow row,
                         Counterpart counterpart) {
        boolean learnerView = caller.id().equals(learner.id());
        LastMessage last = row == null ? null : new LastMessage(row.last().id(), row.last().authorRole(),
                lastPreview(caller, row.last()), instant(row.last().sentAt()));
        return new Thread(learner.id(), learner.name(), learner.photoUrl(), channel,
                ExchangeRules.title(channel, learnerView), counterpart, last,
                row == null || !access.participant() ? 0 : row.unread(), access.write(), access.readOnlyReason(), null);
    }

    /** Interlocuteur de l'élève : professeur référent, correcteur désigné ou équipe ; null si le canal n'a plus de titulaire. */
    private Counterpart counterpart(Learner self, String channel) {
        switch (channel) {
            case ExchangeRules.TEACHER -> {
                if (self.teacherId() == null) return null;
                JsonNode card = directory.teacherCard();
                Person known = store.people(List.of(self.teacherId())).get(self.teacherId());
                String name = card != null && self.teacherId().toString().equals(card.path("id").asText())
                        ? card.path("displayName").asText("") : known == null ? "" : known.name();
                String photo = card != null ? ExchangeDirectory.text(card, "photoUrl") : known == null ? null : known.photoUrl();
                return new Counterpart(self.teacherId(), name.isBlank() ? "Votre professeur" : name, ExchangeRules.TEACHER, photo);
            }
            case ExchangeRules.REVIEWER -> {
                if (self.reviewerId() == null || self.teacherId() != null) return null;
                Person known = store.people(List.of(self.reviewerId())).get(self.reviewerId());
                return new Counterpart(self.reviewerId(), known == null ? "Votre correcteur" : known.name(),
                        ExchangeRules.REVIEWER, known == null ? null : known.photoUrl());
            }
            default -> {
                return new Counterpart(null, ExchangeRules.TEAM_NAME, ExchangeRules.ADMIN, null);
            }
        }
    }

    /** Titulaire du fil vu par l'équipe : l'élève, ou le compte qui n'est pas élève avec son rôle (EVO-144). */
    private static Counterpart asCounterpart(Learner learner) {
        return new Counterpart(learner.id(), learner.name(), learner.role(), learner.photoUrl());
    }

    /** Noms des auteurs : l'élève d'après Identités, le personnel d'après tracking.people. */
    private record Names(Map<UUID, Person> people) {}

    private Names names(Learner learner, List<UUID> authors) {
        return new Names(store.people(authors.stream().filter(id -> !id.equals(learner.id())).distinct().toList()));
    }

    private ThreadMessage message(Caller caller, Learner learner, MessageRow row, Map<UUID, OffsetDateTime> reads, Names names,
                                  ReplyPreview replyTo, List<MessageExtras.Reaction> reactions) {
        boolean learnerView = caller.id().equals(learner.id());
        String authorName;
        if (ExchangeRules.learnerSide(row.authorRole())) {
            authorName = learner.name();
        } else if (learnerView && ExchangeRules.ADMIN.equals(row.authorRole())) {
            authorName = ExchangeRules.TEAM_NAME;
        } else {
            // Auteur inconnu de Suivi : compte du personnel effacé (EVO-049), ses messages restent dans le fil.
            Person person = names.people().get(row.authorId());
            authorName = person != null ? person.name() : ExchangeRules.FORMER_STAFF;
        }
        // L'équipe vue par l'élève reste « L'équipe LinguaKlar » : seul un professeur porte le nom de son école.
        String school = ExchangeRules.TEACHER.equals(row.authorRole()) ? row.authorSchoolName() : null;
        return new ThreadMessage(row.id(), row.authorId(), row.authorRole(), authorName, visibleText(caller, row),
                instant(row.sentAt()), row.alertId(), row.authorId().equals(caller.id()), readByOther(learner, row, reads),
                row.hidden(), school, replyTo, reactions, row.deleted());
    }

    /**
     * Texte servi : un message masqué par la modération (EVO-048) n'est lu en clair que par l'administration ; un message
     * supprimé par son auteur (EVO-129) n'a plus de texte.
     */
    static String visibleText(Caller caller, MessageRow row) {
        if (row.deleted()) return "";
        return row.hidden() && !caller.admin() ? ExchangeRules.HIDDEN_TEXT : row.text();
    }

    /**
     * Lu par l'autre partie : pour un message du personnel, l'élève ; pour un message de l'élève, le titulaire actuel du
     * canal (professeur référent, correcteur désigné) ou un administrateur dans le fil de l'équipe.
     */
    static boolean readByOther(Learner learner, MessageRow row, Map<UUID, OffsetDateTime> reads) {
        if (!ExchangeRules.learnerSide(row.authorRole())) {
            OffsetDateTime until = reads.get(learner.id());
            return until != null && !until.isBefore(row.sentAt());
        }
        for (Map.Entry<UUID, OffsetDateTime> read : reads.entrySet()) {
            UUID reader = read.getKey();
            boolean counterpart = switch (row.channel()) {
                case ExchangeRules.TEACHER -> reader.equals(learner.teacherId());
                case ExchangeRules.REVIEWER -> reader.equals(learner.reviewerId());
                case ExchangeRules.FOLLOWER -> reader.equals(row.followerId());
                default -> !reader.equals(learner.id());
            };
            if (counterpart && !read.getValue().isBefore(row.sentAt())) return true;
        }
        return false;
    }

    /**
     * Titulaire d'un fil : l'élève lui-même (un autre élève : 403), l'élève demandé par le personnel (404 inconnu), ou
     * (EVO-144) le compte qui n'est pas élève dans son fil de l'équipe : lui-même, ou tout compte pour l'administration.
     * Un suiveur n'accède qu'à son propre fil de l'équipe (403 avant tout appel à Identités pour un autre canal).
     */
    private Learner ownerFor(Caller caller, UUID ownerId, String channel) {
        if (!(caller.id().equals(ownerId) && ExchangeRules.TEAM.equals(channel))) refuseFollower(caller);
        if (caller.learner() && !caller.id().equals(ownerId)) {
            throw HttpError.forbidden("Ces messages appartiennent à un autre élève.");
        }
        return directory.owner(ownerId, channel);
    }

    private static ThreadRow first(List<ThreadRow> rows) {
        return rows.isEmpty() ? null : rows.get(0);
    }

    static UUID learnerId(String value) {
        return ExchangeRules.uuid(value, "Sélectionnez un élève avec un identifiant valide.");
    }

    /** Instant UTC de forme toISOString (suffixe Z), repris tel quel par before. */
    static String instant(OffsetDateTime value) {
        return value == null ? null : value.withOffsetSameInstant(ZoneOffset.UTC).toInstant().toString();
    }

    /**
     * replyTo (EVO-129, facultatif) : message du même fil auquel on répond ; attachments : fichiers déposés et contrôlés
     * (5 au plus), le texte peut alors être vide.
     */
    public record SendRequest(String text, String clientId, String alertId, String replyTo, List<String> attachments) {
        public SendRequest(String text, String clientId, String alertId) {
            this(text, clientId, alertId, null, null);
        }
    }

    public record ReadRequest(String upTo) {}

    public record ReadResult(int unread) {}

    public record ThreadList(List<Thread> threads) {}

    public record ThreadPage(Thread thread, List<ThreadMessage> messages, String nextBefore) {}

    public record Counterpart(UUID id, String name, String role, String photoUrl) {}

    public record LastMessage(UUID id, String authorRole, String preview, String sentAt) {}

    /** followerId (1.16.0, ajout compatible) : suiveur du fil pour le canal follower, null pour les autres canaux. */
    public record Thread(UUID learnerId, String learnerName, String learnerPhotoUrl, String channel, String title,
                         Counterpart counterpart, LastMessage lastMessage, int unread, boolean canWrite,
                         String readOnlyReason, UUID followerId) {}

    /**
     * hidden (vague 3, ajout compatible) : masqué par la modération ; text vaut alors HIDDEN_TEXT hors administration.
     * authorSchoolName (EVO-099, ajout compatible) : école du professeur auteur, membre de l'école de l'élève, figée à
     * l'envoi (« Prénom Nom · École »), null sinon.
     */
    /**
     * replyTo, reactions, deleted (EVO-129, ajouts compatibles) : citation du message auquel celui-ci répond (null
     * sinon), réactions par émoji, supprimé par son auteur (texte vide).
     */
    public record ThreadMessage(UUID id, UUID authorId, String authorRole, String authorName, String text, String sentAt,
                                UUID alertId, boolean mine, boolean readByOther, boolean hidden, String authorSchoolName,
                                ReplyPreview replyTo, List<MessageExtras.Reaction> reactions, boolean deleted,
                                List<MessageFiles.Attachment> attachments) {
        public ThreadMessage(UUID id, UUID authorId, String authorRole, String authorName, String text, String sentAt,
                             UUID alertId, boolean mine, boolean readByOther, boolean hidden, String authorSchoolName,
                             ReplyPreview replyTo, List<MessageExtras.Reaction> reactions, boolean deleted) {
            this(id, authorId, authorRole, authorName, text, sentAt, alertId, mine, readByOther, hidden, authorSchoolName,
                    replyTo, reactions, deleted, List.of());
        }
    }

    /**
     * Citation d'une réponse (EVO-129) : message cité, son auteur et un extrait (140 caractères) ; deleted : il n'existe
     * plus (supprimé par son auteur, compte effacé), authorName est alors null.
     */
    public record ReplyPreview(UUID id, String authorName, String preview, boolean deleted) {}
}

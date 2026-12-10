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
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.linguacap.common.HttpError;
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
 */
@Path("/v1/messages/threads")
@Produces(MediaType.APPLICATION_JSON)
public class MessageResource {
    private static final int PAGE = 30;

    @Inject ExchangeDirectory directory;
    @Inject ExchangeStore store;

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
            return new ThreadList(learnerThreads(caller));
        }
        if (requestedLearnerId != null) return new ThreadList(staffThreads(caller, directory.learner(learnerId(requestedLearnerId))));
        return new ThreadList(inbox(caller));
    }

    /** Page d'un fil, du plus ancien au plus récent ; nextBefore : borne de la page plus ancienne (null au début). */
    @GET
    @Path("/{learnerId}/{channel}")
    public ThreadPage thread(@PathParam("learnerId") String learnerIdValue, @PathParam("channel") String channelValue,
                             @QueryParam("before") String beforeValue, @QueryParam("limit") Integer limitValue) {
        Caller caller = directory.caller();
        String channel = ExchangeRules.channel(channelValue);
        OffsetDateTime before = ExchangeRules.before(beforeValue);
        int limit = ExchangeRules.limit(limitValue == null ? PAGE : limitValue);
        Learner learner = learnerFor(caller, learnerId(learnerIdValue));
        Access access = ExchangeRules.thread(caller, learner.team(), channel);
        boolean learnerView = caller.id().equals(learner.id());
        ThreadRow row = first(store.threads(List.of(learner.id()), List.of(channel), caller.id(), learnerView));
        if (row == null && !access.write()) throw HttpError.notFound("Ce fil ne contient aucun message.");
        List<MessageRow> rows = store.page(learner.id(), channel, before, limit + 1);
        boolean more = rows.size() > limit;
        List<MessageRow> page = more ? rows.subList(1, rows.size()) : rows;
        Map<UUID, OffsetDateTime> reads = store.reads(learner.id(), channel);
        Names names = names(learner, page.stream().map(MessageRow::authorId).toList());
        List<ThreadMessage> messages = new ArrayList<>();
        for (MessageRow message : page) messages.add(message(caller, learner, message, reads, names));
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
                         SendRequest request) {
        Caller caller = directory.caller();
        String channel = ExchangeRules.channel(channelValue);
        Learner learner = learnerFor(caller, learnerId(learnerIdValue));
        Access access = ExchangeRules.thread(caller, learner.team(), channel);
        ExchangeRules.requireWrite(access);
        if (request == null) throw HttpError.badRequest("Écrivez un message avant de l’envoyer.");
        String text = ExchangeRules.text(request.text(), ExchangeRules.MESSAGE_MAX, "Le message");
        UUID clientId = ExchangeRules.clientId(request.clientId());
        UUID alertId = null;
        if (request.alertId() != null) {
            if (!ExchangeRules.TEACHER.equals(channel) || !ExchangeRules.TEACHER.equals(access.authorRole())) {
                throw HttpError.badRequest("Seul le professeur référent répond à une alerte, dans le fil professeur.");
            }
            alertId = ExchangeRules.uuid(request.alertId(), "Alerte invalide.");
        }
        ExchangeStore.Sent sent = store.send(learner.id(), channel, caller.id(), access.authorRole(), text, clientId, alertId);
        Names names = names(learner, List.of(caller.id()));
        ThreadMessage message = message(caller, learner, sent.message(), Map.of(), names);
        return Response.status(sent.replay() ? Response.Status.OK : Response.Status.CREATED).entity(message).build();
    }

    /** Accusé de lecture jusqu'à un message du fil ; renvoie les non-lus restants (0 hors participants, sans effet). */
    @POST
    @Path("/{learnerId}/{channel}/read")
    @Consumes(MediaType.APPLICATION_JSON)
    public ReadResult read(@PathParam("learnerId") String learnerIdValue, @PathParam("channel") String channelValue,
                           ReadRequest request) {
        Caller caller = directory.caller();
        String channel = ExchangeRules.channel(channelValue);
        Learner learner = learnerFor(caller, learnerId(learnerIdValue));
        Access access = ExchangeRules.thread(caller, learner.team(), channel);
        UUID upTo = ExchangeRules.uuid(request == null ? null : request.upTo(), "Indiquez le dernier message lu (upTo).");
        if (!access.participant()) return new ReadResult(0);
        return new ReadResult(store.markRead(learner.id(), channel, caller.id(), upTo, caller.id().equals(learner.id())));
    }

    // --- Listes -------------------------------------------------------------------------------------------------

    private List<Thread> learnerThreads(Caller caller) {
        Learner self = directory.learner(caller.id());
        Map<String, ThreadRow> rows = new HashMap<>();
        for (ThreadRow row : store.threads(List.of(self.id()), ExchangeRules.CHANNELS, caller.id(), true)) {
            rows.put(row.channel(), row);
        }
        List<Thread> threads = new ArrayList<>();
        for (String channel : ExchangeRules.CHANNELS) {
            Access access = ExchangeRules.thread(caller, self.team(), channel);
            if (!access.write() && !rows.containsKey(channel)) continue;
            threads.add(thread(caller, self, channel, access, rows.get(channel), counterpart(self, channel)));
        }
        return threads;
    }

    private List<Thread> staffThreads(Caller caller, Learner learner) {
        Map<String, ThreadRow> rows = new HashMap<>();
        for (ThreadRow row : store.threads(List.of(learner.id()), ExchangeRules.CHANNELS, caller.id(), false)) {
            rows.put(row.channel(), row);
        }
        List<Thread> threads = new ArrayList<>();
        for (String channel : ExchangeRules.CHANNELS) {
            Access access;
            try {
                access = ExchangeRules.thread(caller, learner.team(), channel);
            } catch (jakarta.ws.rs.WebApplicationException refused) {
                continue;
            }
            if (!access.write() && !rows.containsKey(channel)) continue;
            threads.add(thread(caller, learner, channel, access, rows.get(channel), asCounterpart(learner)));
        }
        if (threads.isEmpty() && !caller.admin() && !learner.canGrade()) {
            throw HttpError.forbidden("Vous n’avez accès à aucun fil de cet élève.");
        }
        return threads;
    }

    private List<Thread> inbox(Caller caller) {
        List<Thread> threads = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        if (caller.teacher()) {
            Map<UUID, Learner> roster = directory.roster();
            addInbox(threads, seen, caller, roster, ExchangeRules.TEACHER, true);
        }
        if (caller.correction()) addInbox(threads, seen, caller, directory.reviewed(), ExchangeRules.REVIEWER, true);
        if (caller.admin()) {
            List<ThreadRow> team = store.threads(null, List.of(ExchangeRules.TEAM), caller.id(), false);
            if (!team.isEmpty()) {
                Map<UUID, Learner> all = directory.roster();
                Map<UUID, Learner> withMessages = new HashMap<>();
                for (ThreadRow row : team) {
                    Learner learner = all.get(row.learnerId());
                    if (learner != null) withMessages.put(learner.id(), learner);
                }
                addInbox(threads, seen, caller, withMessages, ExchangeRules.TEAM, false);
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

    // --- Formes -------------------------------------------------------------------------------------------------

    private Thread thread(Caller caller, Learner learner, String channel, Access access, ThreadRow row,
                         Counterpart counterpart) {
        boolean learnerView = caller.id().equals(learner.id());
        LastMessage last = row == null ? null : new LastMessage(row.last().id(), row.last().authorRole(),
                ExchangeRules.preview(visibleText(caller, row.last())), instant(row.last().sentAt()));
        return new Thread(learner.id(), learner.name(), learner.photoUrl(), channel,
                ExchangeRules.title(channel, learnerView), counterpart, last,
                row == null || !access.participant() ? 0 : row.unread(), access.write(), access.readOnlyReason());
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

    private static Counterpart asCounterpart(Learner learner) {
        return new Counterpart(learner.id(), learner.name(), ExchangeRules.LEARNER, learner.photoUrl());
    }

    /** Noms des auteurs : l'élève d'après Identités, le personnel d'après tracking.people. */
    private record Names(Map<UUID, Person> people) {}

    private Names names(Learner learner, List<UUID> authors) {
        return new Names(store.people(authors.stream().filter(id -> !id.equals(learner.id())).distinct().toList()));
    }

    private ThreadMessage message(Caller caller, Learner learner, MessageRow row, Map<UUID, OffsetDateTime> reads, Names names) {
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
        return new ThreadMessage(row.id(), row.authorId(), row.authorRole(), authorName, visibleText(caller, row),
                instant(row.sentAt()), row.alertId(), row.authorId().equals(caller.id()), readByOther(learner, row, reads),
                row.hidden());
    }

    /** Texte servi : un message masqué par la modération (EVO-048) n'est lu en clair que par l'administration. */
    static String visibleText(Caller caller, MessageRow row) {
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
                default -> !reader.equals(learner.id());
            };
            if (counterpart && !read.getValue().isBefore(row.sentAt())) return true;
        }
        return false;
    }

    /** Élève d'un fil : l'élève lui-même (un autre élève : 403), ou l'élève demandé par le personnel (404 inconnu). */
    private Learner learnerFor(Caller caller, UUID learnerId) {
        if (caller.learner() && !caller.id().equals(learnerId)) {
            throw HttpError.forbidden("Ces messages appartiennent à un autre élève.");
        }
        return directory.learner(learnerId);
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

    public record SendRequest(String text, String clientId, String alertId) {}

    public record ReadRequest(String upTo) {}

    public record ReadResult(int unread) {}

    public record ThreadList(List<Thread> threads) {}

    public record ThreadPage(Thread thread, List<ThreadMessage> messages, String nextBefore) {}

    public record Counterpart(UUID id, String name, String role, String photoUrl) {}

    public record LastMessage(UUID id, String authorRole, String preview, String sentAt) {}

    public record Thread(UUID learnerId, String learnerName, String learnerPhotoUrl, String channel, String title,
                         Counterpart counterpart, LastMessage lastMessage, int unread, boolean canWrite,
                         String readOnlyReason) {}

    /** hidden (vague 3, ajout compatible) : masqué par la modération ; text vaut alors HIDDEN_TEXT hors administration. */
    public record ThreadMessage(UUID id, UUID authorId, String authorRole, String authorName, String text, String sentAt,
                                UUID alertId, boolean mine, boolean readByOther, boolean hidden) {}
}

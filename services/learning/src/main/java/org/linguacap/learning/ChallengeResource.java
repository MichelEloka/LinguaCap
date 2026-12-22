package org.linguacap.learning;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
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
import java.sql.Connection;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;
import org.linguacap.learning.GameStore.ChallengeRow;
import org.linguacap.learning.GameStore.Counts;
import org.linguacap.learning.GameStore.EntryRow;
import org.linguacap.learning.GameStore.RoundRow;

/**
 * Défis en différé (EVO-121) : boîtes reçue et envoyée, détail (auteur, participants, professeurs du périmètre ;
 * participants en « Prénom I. »), destinataires possibles (cercles d'Identités), lancement, refus et annulation. Les
 * destinataires d'un défi de camarade ou de classe sont figés au lancement (60 au plus) ; ceux d'un défi d'école sont
 * les élèves de l'école, inscrits au premier jeu ou au refus. Un défi lancé émet learning.challenge_created (avis de
 * Suivi aux destinataires).
 */
@Path("/v1/learning/challenges")
@Produces(MediaType.APPLICATION_JSON)
public class ChallengeResource {
    @Inject Actor actor;
    @Inject IdentityClient identities;
    @Inject GameStore store;
    @Inject Circles circles;

    /** Boîte de réception (box=received, défaut) ou d'envoi (sent) ; status=open (défaut) ou closed. */
    @GET
    public ChallengeList list(@QueryParam("box") String boxValue, @QueryParam("status") String statusValue) {
        UUID callerId = actor.id();
        JsonNode me = identities.current(callerId);
        ChallengeRules.authorRole(me.path("role").asText());
        String box = boxValue == null || boxValue.isBlank() ? "received" : boxValue;
        if (!List.of("received", "sent").contains(box)) throw HttpError.badRequest("box : received ou sent.");
        String status = statusValue == null || statusValue.isBlank() ? "open" : statusValue;
        if (!List.of("open", "closed").contains(status)) throw HttpError.badRequest("status : open ou closed.");
        Circles.School school = Circles.fromProfile(callerId, me).school();
        UUID schoolId = school != null && "learner".equals(school.role()) ? school.id() : null;
        Instant now = Instant.now();
        return store.read("read challenges", connection -> {
            List<ChallengeRow> rows = "received".equals(box) && !"learner".equals(me.path("role").asText()) ? List.of()
                    : GameStore.box(connection, callerId, box, "open".equals(status), schoolId, now);
            Map<UUID, Counts> counts = GameStore.counts(connection, rows.stream().map(ChallengeRow::id).toList());
            List<Challenge> list = new ArrayList<>();
            for (ChallengeRow row : rows) {
                EntryRow entry = GameStore.entry(connection, row.id(), callerId, false);
                list.add(view(row, entry, counts.getOrDefault(row.id(), Counts.NONE), callerId, schoolId, null, now));
            }
            return new ChallengeList(list);
        });
    }

    /** Destinataires possibles : camarades (école, classes), classes de l'appelant, son école (professeur). */
    @GET
    @Path("/recipients")
    public Recipients recipients() {
        UUID callerId = actor.id();
        String role = ChallengeRules.authorRole(identities.current(callerId).path("role").asText());
        Circles.Circle circle = circles.circle(callerId);
        Map<UUID, Classmate> classmates = new LinkedHashMap<>();
        List<ClassOption> classes = new ArrayList<>();
        SchoolOption school = null;
        Circles.School mine = circle.school();
        if (ChallengeRules.LEARNER.equals(role)) {
            if (mine != null && mine.active() && "learner".equals(mine.role())) {
                for (Circles.Member member : circles.schoolMembersOrEmpty(callerId, mine.id())) {
                    if ("learner".equals(member.role()) && !member.id().equals(callerId)) {
                        classmates.putIfAbsent(member.id(), new Classmate(member.id(), name(member), member.photoUrl(), "school"));
                    }
                }
            }
            for (Circles.ClassRef ref : circle.classes()) {
                if (!"learner".equals(ref.role())) continue;
                classes.add(new ClassOption(ref.id(), ref.name(), ref.levelCode()));
                for (Circles.Member member : circles.members(callerId, ChallengeRules.CLASS, ref.id()).learners()) {
                    if (!member.id().equals(callerId)) {
                        classmates.putIfAbsent(member.id(), new Classmate(member.id(), name(member), member.photoUrl(), "class"));
                    }
                }
            }
        } else {
            for (Circles.ClassRef ref : circle.classes()) {
                if ("teacher".equals(ref.role())) classes.add(new ClassOption(ref.id(), ref.name(), ref.levelCode()));
            }
            if (mine != null && mine.active() && mine.teacher()) school = new SchoolOption(mine.id(), mine.name());
        }
        List<Classmate> sorted = new ArrayList<>(classmates.values());
        sorted.sort(java.util.Comparator.comparing(Classmate::shortName, String.CASE_INSENSITIVE_ORDER));
        return new Recipients(role, sorted, classes, school);
    }

    /** Détail d'un défi : auteur, participants et professeurs du périmètre ; 404 pour un autre compte. */
    @GET
    @Path("/{challengeId}")
    public Challenge detail(@PathParam("challengeId") String challengeValue) {
        UUID callerId = actor.id();
        UUID challengeId = id(challengeValue);
        JsonNode me = identities.current(callerId);
        Circles.Circle circle = circles.circle(callerId);
        Instant now = Instant.now();
        return store.read("read challenge", connection -> {
            ChallengeRow row = GameStore.challenge(connection, challengeId, false);
            if (row == null) throw HttpError.notFound(ChallengeRules.NOT_FOUND);
            EntryRow entry = GameStore.entry(connection, challengeId, callerId, false);
            if (!visible(row, entry, callerId, circle)) throw HttpError.notFound(ChallengeRules.NOT_FOUND);
            List<EntryRow> entries = GameStore.entries(connection, challengeId);
            Counts counts = GameStore.counts(connection, List.of(challengeId)).getOrDefault(challengeId, Counts.NONE);
            Circles.School school = circle.school();
            UUID schoolId = school != null && "learner".equals(school.role()) && "learner".equals(me.path("role").asText())
                    ? school.id() : null;
            return view(row, entry, counts, callerId, schoolId, entries, now);
        });
    }

    /**
     * Lance un défi (201 ; 200 si clientId est rejoué) : jeu, score à battre (celui d'une manche de l'auteur, ou choisi,
     * ou aucun), destinataire et échéance (1 à 14 jours, 3 par défaut). 403 hors du cercle de l'auteur, 409 aux plafonds.
     */
    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    public Response create(CreateRequest request) {
        UUID authorId = actor.id();
        if (request == null) throw HttpError.badRequest("Indiquez le jeu et le destinataire du défi.");
        JsonNode me = identities.current(authorId);
        String role = ChallengeRules.authorRole(me.path("role").asText());
        String game = ChallengeRules.game(request.game());
        int days = ChallengeRules.dueDays(request.dueInDays());
        UUID clientId = GameResource.required(request.clientId(), "clientId invalide.");
        ChallengeRules.Target to = ChallengeRules.recipient(role, request.to(), authorId);
        UUID scopeId = UUID.fromString(to.id());
        ChallengeRow replay = store.read("read challenge", connection -> GameStore.challengeByClient(connection, authorId, clientId));
        if (replay != null) return Response.ok(single(replay, authorId)).build();
        UUID roundId = request.roundId() == null ? null : GameResource.required(request.roundId(), GameResource.ROUND_NOT_FOUND);
        Integer target = ChallengeRules.target(request.targetScore());
        if (roundId != null) {
            RoundRow round = store.read("read round", connection -> GameStore.round(connection, roundId));
            if (round == null || !round.learnerId().equals(authorId) || !round.finished()) {
                throw HttpError.notFound(GameResource.ROUND_NOT_FOUND);
            }
            if (!round.game().equals(game)) throw HttpError.badRequest("Cette manche n’est pas de ce jeu.");
            if (round.flags().contains(GameRules.TOO_FAST)) {
                throw HttpError.conflict("Cette manche ne compte pas : elle a été jouée trop vite.");
            }
            target = round.score();
        }
        String displayName = me.path("displayName").asText("");
        String authorName = ChallengeRules.LEARNER.equals(role) ? Circles.shortName(displayName) : displayName;
        Circles.Circle circle = circles.circle(authorId);
        Map<UUID, String> recipients = new LinkedHashMap<>();
        String scopeName;
        UUID schoolId = circle.school() == null ? null : circle.school().id();
        switch (to.kind()) {
            case ChallengeRules.LEARNER -> {
                List<Circles.Shared> shared = circles.check(authorId, List.of(scopeId));
                Circles.Shared link = shared.stream().filter(item -> item.id().equals(scopeId)).findFirst().orElse(null);
                if (link == null || !link.school() && link.classIds().isEmpty()) {
                    throw HttpError.forbidden("Ce camarade ne partage ni votre école ni une de vos classes.");
                }
                Circles.Members members = link.school() && schoolId != null
                        ? circles.members(authorId, ChallengeRules.SCHOOL, schoolId)
                        : circles.members(authorId, ChallengeRules.CLASS, link.classIds().get(0));
                Circles.Member member = members.members().stream().filter(item -> item.id().equals(scopeId)).findFirst()
                        .orElseThrow(() -> HttpError.forbidden("Ce camarade ne partage ni votre école ni une de vos classes."));
                scopeName = name(member);
                recipients.put(scopeId, scopeName);
            }
            case ChallengeRules.CLASS -> {
                Circles.ClassRef ref = circle.classOf(scopeId);
                boolean allowed = ref != null && (ChallengeRules.LEARNER.equals(role) ? "learner".equals(ref.role())
                        : "teacher".equals(ref.role()));
                if (!allowed) {
                    throw HttpError.forbidden(ChallengeRules.LEARNER.equals(role) ? "Vous ne faites pas partie de cette classe."
                            : "Vous n’enseignez pas dans cette classe.");
                }
                scopeName = ref.name();
                schoolId = ref.schoolId();
                for (Circles.Member member : circles.members(authorId, ChallengeRules.CLASS, scopeId).learners()) {
                    if (member.id().equals(authorId) || recipients.size() >= ChallengeRules.MAX_RECIPIENTS) continue;
                    recipients.put(member.id(), name(member));
                }
            }
            default -> {
                Circles.School school = circle.school();
                if (school == null || !school.id().equals(scopeId) || !school.teacher() || !school.active()) {
                    throw HttpError.forbidden("Vous n’enseignez pas dans cette école.");
                }
                scopeName = school.name();
            }
        }
        Integer finalTarget = target;
        String finalName = scopeName;
        UUID finalSchool = schoolId;
        Instant now = Instant.now();
        boolean[] fresh = {false};
        ChallengeRow created = store.transaction("create challenge", connection -> {
            GameStore.lock(connection, authorId);
            ChallengeRow again = GameStore.challengeByClient(connection, authorId, clientId);
            if (again != null) return again;
            fresh[0] = true;
            int[] counts = GameStore.authorCounts(connection, authorId, CardRules.dayStart(CardRules.day(now)));
            ChallengeRules.rate(role, to.kind(), counts[0], counts[1], counts[2]);
            ChallengeRow row = GameStore.insertChallenge(connection, authorId, role, authorName, game, finalTarget, roundId,
                    to.kind(), scopeId, finalName, finalSchool, now, now.plus(Duration.ofDays(days)), clientId);
            GameStore.insertEntries(connection, row.id(), recipients);
            ObjectNode data = GameStore.JSON.createObjectNode().put("game", game).put("authorId", authorId.toString())
                    .put("authorRole", role).put("authorName", authorName).put("scopeKind", to.kind())
                    .put("scopeId", scopeId.toString()).put("scopeName", finalName).put("dueAt", row.dueAt().toString());
            if (finalSchool != null) data.put("schoolId", finalSchool.toString());
            if (finalTarget != null) data.put("targetScore", finalTarget);
            if (!ChallengeRules.SCHOOL.equals(to.kind())) data.set("recipientIds", GameStore.ids(recipients.keySet()));
            GameStore.emit(connection, "learning.challenge_created", row.id(),
                    ChallengeRules.LEARNER.equals(role) ? authorId : null, data);
            return row;
        });
        return Response.status(fresh[0] ? Response.Status.CREATED : Response.Status.OK).entity(single(created, authorId))
                .build();
    }

    /** Refus d'un défi reçu (sans effet s'il est déjà joué) ; 409 s'il est clos. */
    @POST
    @Path("/{challengeId}/decline")
    @Consumes(MediaType.APPLICATION_JSON)
    public Challenge decline(@PathParam("challengeId") String challengeValue, JsonNode body) {
        UUID callerId = actor.id();
        UUID challengeId = id(challengeValue);
        JsonNode me = identities.current(callerId);
        Circles.School school = Circles.fromProfile(callerId, me).school();
        String name = Circles.shortName(me.path("displayName").asText(""));
        Instant now = Instant.now();
        store.transaction("decline challenge", connection -> {
            ChallengeRow row = GameStore.challenge(connection, challengeId, true);
            if (row == null) throw HttpError.notFound(ChallengeRules.NOT_FOUND);
            EntryRow entry = GameStore.entry(connection, challengeId, callerId, true);
            boolean schoolWide = ChallengeRules.SCHOOL.equals(row.scopeKind()) && school != null
                    && school.id().equals(row.schoolId()) && "learner".equals(school.role());
            if (entry == null && !schoolWide || row.authorId().equals(callerId)) throw HttpError.notFound(ChallengeRules.NOT_FOUND);
            if (!ChallengeRules.open(row.status(), row.dueAt(), now)) throw HttpError.conflict(ChallengeRules.CLOSED);
            GameStore.decline(connection, challengeId, callerId, name, now);
            return null;
        });
        return single(store.read("read challenge", connection -> GameStore.challenge(connection, challengeId, false)), callerId);
    }

    /** Annulation par l'auteur, tant que personne n'a joué. */
    @POST
    @Path("/{challengeId}/cancel")
    @Consumes(MediaType.APPLICATION_JSON)
    public Challenge cancel(@PathParam("challengeId") String challengeValue, JsonNode body) {
        UUID callerId = actor.id();
        UUID challengeId = id(challengeValue);
        Instant now = Instant.now();
        store.transaction("cancel challenge", connection -> {
            ChallengeRow row = GameStore.challenge(connection, challengeId, true);
            if (row == null) throw HttpError.notFound(ChallengeRules.NOT_FOUND);
            boolean author = row.authorId().equals(callerId);
            if (!author && GameStore.entry(connection, challengeId, callerId, false) == null) {
                throw HttpError.notFound(ChallengeRules.NOT_FOUND);
            }
            Counts counts = GameStore.counts(connection, List.of(challengeId)).getOrDefault(challengeId, Counts.NONE);
            ChallengeRules.checkCancel(author, counts.played() > 0, row.status());
            GameStore.closeChallenge(connection, challengeId, "cancelled", now);
            return null;
        });
        return single(store.read("read challenge", connection -> GameStore.challenge(connection, challengeId, false)), callerId);
    }

    // ---------------------------------------------------------------------------------------------------------------

    private Challenge single(ChallengeRow row, UUID callerId) {
        Instant now = Instant.now();
        return store.read("read challenge", connection -> {
            EntryRow entry = GameStore.entry(connection, row.id(), callerId, false);
            Counts counts = GameStore.counts(connection, List.of(row.id())).getOrDefault(row.id(), Counts.NONE);
            return view(row, entry, counts, callerId, null, GameStore.entries(connection, row.id()), now);
        });
    }

    /** Lecture permise : auteur, destinataire, élèves de l'école d'un défi d'école, membres de la classe d'un défi de classe. */
    static boolean visible(ChallengeRow row, EntryRow entry, UUID callerId, Circles.Circle circle) {
        if (row.authorId().equals(callerId) || entry != null) return true;
        if (ChallengeRules.SCHOOL.equals(row.scopeKind())) {
            return circle.school() != null && circle.school().id().equals(row.schoolId());
        }
        if (ChallengeRules.CLASS.equals(row.scopeKind())) return circle.classOf(row.scopeId()) != null;
        if (ChallengeRules.LEARNER.equals(row.scopeKind()) && row.schoolId() != null) {
            return circle.school() != null && circle.school().teacher() && circle.school().id().equals(row.schoolId());
        }
        return false;
    }

    static Challenge view(ChallengeRow row, EntryRow entry, Counts counts, UUID callerId, UUID callerSchoolId,
                          List<EntryRow> entries, Instant now) {
        boolean open = ChallengeRules.open(row.status(), row.dueAt(), now);
        String status = open ? "open" : "open".equals(row.status()) ? "closed" : row.status();
        boolean author = row.authorId().equals(callerId);
        boolean schoolWide = ChallengeRules.SCHOOL.equals(row.scopeKind()) && callerSchoolId != null
                && callerSchoolId.equals(row.schoolId());
        String mine = entry == null ? (schoolWide ? ChallengeRules.PENDING : null) : entry.status();
        boolean participant = !author && mine != null;
        boolean canPlay = participant && open && !ChallengeRules.DECLINED.equals(mine);
        boolean canDecline = participant && open && ChallengeRules.PENDING.equals(mine);
        boolean canCancel = author && "open".equals(row.status()) && counts.played() == 0;
        List<Participant> participants = entries == null ? null : entries.stream()
                .map(item -> new Participant(item.learnerId(), item.learnerName(), item.status(), item.bestScore(),
                        item.learnerId().equals(callerId))).toList();
        return new Challenge(row.id(), row.game(), new Person(row.authorId(), row.authorName()), row.authorRole(),
                row.targetScore(), new ScopeView(row.scopeKind(), row.scopeId(), row.scopeName()), row.createdAt().toString(),
                row.dueAt().toString(), status, row.closedAt() == null ? null : row.closedAt().toString(),
                new MyPart(author ? "author" : participant ? "participant" : "viewer", author ? null : mine,
                        entry == null ? null : entry.bestScore(), canPlay, canDecline, canCancel),
                new CountsView(counts.participants(), counts.played(), counts.won()), participants);
    }

    private static String name(Circles.Member member) {
        return member.shortName() == null || member.shortName().isBlank() ? Circles.shortName(member.displayName())
                : member.shortName();
    }

    private static UUID id(String value) {
        UUID id = ChallengeRules.uuid(value);
        if (id == null) throw HttpError.notFound(ChallengeRules.NOT_FOUND);
        return id;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Formes

    public record Person(UUID id, String name) {}

    public record ScopeView(String kind, UUID id, String name) {}

    /** role : author, participant ou viewer (professeur du périmètre) ; status : état de sa participation. */
    public record MyPart(String role, String status, Integer bestScore, boolean canPlay, boolean canDecline,
                         boolean canCancel) {}

    public record CountsView(int participants, int played, int won) {}

    public record Participant(UUID learnerId, String name, String status, Integer bestScore, boolean me) {}

    /**
     * Défi : status open, closed ou cancelled (un défi échu non encore clos par le traitement est servi « closed ») ;
     * participants servis par le détail seulement (null dans les listes).
     */
    public record Challenge(UUID id, String game, Person author, String authorRole, Integer targetScore, ScopeView scope,
                            String createdAt, String dueAt, String status, String closedAt, MyPart me, CountsView counts,
                            List<Participant> participants) {}

    public record ChallengeList(List<Challenge> challenges) {}

    public record Classmate(UUID id, String shortName, String photoUrl, String via) {}

    public record ClassOption(UUID id, String name, String levelCode) {}

    public record SchoolOption(UUID id, String name) {}

    /** role : learner ou teacher ; school : l'école que le professeur peut défier (null sinon). */
    public record Recipients(String role, List<Classmate> classmates, List<ClassOption> classes, SchoolOption school) {}

    public record CreateRequest(String game, String roundId, Integer targetScore, ChallengeRules.Target to,
                                Integer dueInDays, String clientId) {}
}

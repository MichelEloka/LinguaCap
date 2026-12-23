package org.linguacap.tracking;

import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Predicate;
import org.linguacap.common.HttpError;
import org.linguacap.tracking.ExchangeRules.Caller;
import org.linguacap.tracking.ExchangeStore.Person;
import org.linguacap.tracking.JournalRules.Cursor;
import org.linguacap.tracking.SchoolRules.Candidate;
import org.linguacap.tracking.SchoolRules.MemberRow;
import org.linguacap.tracking.SchoolRules.SchoolRow;
import org.linguacap.tracking.SchoolRules.View;
import org.linguacap.tracking.SchoolStore.JournalQuery;
import org.linguacap.tracking.SchoolStore.JournalRow;
import org.linguacap.tracking.SchoolStore.WallRow;

/**
 * Pages d'une école servies par Suivi (EVO-099 à EVO-101, plan §4 et §5) : journal de l'école (ses professeurs et
 * l'administration), camarades et classement par niveau visé (membres de l'école), fil de l'école (publier : membres ;
 * masquer : professeurs de l'école et administration). L'accès est décidé d'après les écoles projetées depuis les
 * événements d'Identités (rattrapées à la lecture), sans appel à Identités hors noms manquants.
 */
@Path("/v1/schools/{schoolId}")
@Produces(MediaType.APPLICATION_JSON)
public class SchoolResource {
    @Inject ExchangeDirectory directory;
    @Inject SchoolStore schools;
    @Inject ExchangeStore exchanges;
    @Inject TrackingSync sync;
    @Inject LearningProgress learning;
    @Inject Pushes pushes;

    /**
     * Journal de l'école : actions de ses professeurs sur les élèves de l'école et événements de l'école, plus récents
     * d'abord, pages de 50 ; filtres teacherId (auteur), learnerId, from, to (jours de Paris inclus), cursor.
     */
    @GET
    @Path("/journal")
    public JournalPage journal(@PathParam("schoolId") String schoolValue, @QueryParam("teacherId") String teacherValue,
                               @QueryParam("learnerId") String learnerValue, @QueryParam("from") String fromValue,
                               @QueryParam("to") String toValue, @QueryParam("cursor") String cursorValue) {
        View view = view(schoolValue);
        SchoolRules.requireJournal(view);
        JournalQuery query = new JournalQuery(SchoolStore.Scope.SCHOOL, view.school().id(),
                JournalRules.optionalId(teacherValue, "teacherId"), JournalRules.optionalId(learnerValue, "learnerId"),
                null, null, JournalRules.from(fromValue), JournalRules.to(toValue));
        return page(schools, query, JournalRules.cursor(cursorValue));
    }

    /** Élèves actifs de l'école (sans les élèves retirés du classement, sauf soi), avancement et points de la semaine. */
    @GET
    @Path("/classmates")
    public ClassmateList classmates(@PathParam("schoolId") String schoolValue) {
        View view = view(schoolValue);
        Caller caller = directory.caller();
        OffsetDateTime now = OffsetDateTime.now();
        List<Candidate> candidates = candidates(view.school().id(), now);
        Predicate<UUID> canMessage = messaging(caller, view, candidates);
        return new ClassmateList(view.school().id(), MessageResource.instant(SchoolRules.weekStart(now)),
                SchoolRules.classmates(candidates, caller.id(), canMessage));
    }

    /**
     * Classement d'un niveau visé (level, par défaut celui de l'appelant) : progress (part du parcours faite) ou week
     * (points de la semaine, remis à zéro le lundi) ; ex æquo au même rang ; 409 si l'école l'a désactivé.
     */
    @GET
    @Path("/ranking")
    public Ranking ranking(@PathParam("schoolId") String schoolValue, @QueryParam("level") String levelValue,
                           @QueryParam("period") String periodValue) {
        View view = view(schoolValue);
        SchoolRules.requireRanking(view);
        String period = SchoolRules.period(periodValue);
        String level = SchoolRules.level(levelValue);
        Caller caller = directory.caller();
        OffsetDateTime now = OffsetDateTime.now();
        List<Candidate> candidates = candidates(view.school().id(), now);
        String shown = SchoolRules.rankingLevel(level, candidates, caller.id());
        boolean hidden = candidates.stream().anyMatch(candidate -> candidate.learnerId().equals(caller.id()) && candidate.hidden());
        return new Ranking(view.school().id(), shown, period, SchoolRules.levels(candidates),
                MessageResource.instant(SchoolRules.weekStart(now)), hidden,
                SchoolRules.ranking(candidates, caller.id(), shown, period));
    }

    /** Fil de l'école, plus récent d'abord (30 par page, cursor) ; 409 si l'école l'a désactivé. */
    @GET
    @Path("/wall")
    public WallPage wall(@PathParam("schoolId") String schoolValue, @QueryParam("cursor") String cursorValue) {
        View view = view(schoolValue);
        SchoolRules.requireWall(view);
        List<WallRow> rows = schools.wallPage(view.school().id(), JournalRules.cursor(cursorValue), SchoolRules.WALL_PAGE + 1);
        boolean more = rows.size() > SchoolRules.WALL_PAGE;
        List<WallRow> page = more ? rows.subList(0, SchoolRules.WALL_PAGE) : rows;
        Map<UUID, Person> people = exchanges.people(page.stream().map(WallRow::authorId).distinct().toList());
        Caller caller = directory.caller();
        List<WallPost> posts = new ArrayList<>();
        for (WallRow row : page) posts.add(post(caller, view, row, people));
        WallRow last = page.isEmpty() ? null : page.get(page.size() - 1);
        // EVO-145 : non-lus du membre (onglet « École » des conversations) ; l'administration ne participe pas.
        int unread = view.admin() ? 0 : schools.wallUnread(view.school().id(), caller.id());
        return new WallPage(posts, more ? new Cursor(last.createdAt(), last.id()).encode() : null,
                SchoolRules.canPost(view), SchoolRules.canModerate(view), unread);
    }

    /**
     * Lu jusqu'à une publication du fil (EVO-145, membres de l'école) : renvoie les non-lus restants ; sans effet pour
     * l'administration (0).
     */
    @POST
    @Path("/wall/read")
    @Consumes(MediaType.APPLICATION_JSON)
    public MessageResource.ReadResult wallRead(@PathParam("schoolId") String schoolValue,
                                               MessageResource.ReadRequest request) {
        View view = view(schoolValue);
        SchoolRules.requireWall(view);
        UUID upTo = ExchangeRules.uuid(request == null ? null : request.upTo(), "Indiquez la dernière publication lue (upTo).");
        if (view.admin()) return new MessageResource.ReadResult(0);
        return new MessageResource.ReadResult(schools.markWallRead(view.school().id(), directory.caller().id(), upTo));
    }

    /** Publication sur le fil (membres actifs) : 201, ou 200 et la publication enregistrée si clientId est rejoué. */
    @POST
    @Path("/wall")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response publish(@PathParam("schoolId") String schoolValue, PostRequest request) {
        View view = view(schoolValue);
        SchoolRules.requireWall(view);
        if (!SchoolRules.canPost(view)) throw HttpError.forbidden("L’administration lit et modère le fil sans y publier.");
        if (request == null) throw HttpError.badRequest("Écrivez un message avant de le publier.");
        String text = ExchangeRules.text(request.text(), SchoolRules.WALL_MAX, "La publication");
        UUID clientId = ExchangeRules.clientId(request.clientId());
        Caller caller = directory.caller();
        SchoolStore.Posted<WallRow> posted = schools.postWall(view.school().id(), caller.id(), view.role(), text, clientId);
        // EVO-146 : les avis de la publication partent aussitôt sur les appareils des membres hors connexion.
        if (!posted.replay() && pushes != null) pushes.dispatch(ExchangeStore.PUSH_WAIT);
        WallPost post = post(caller, view, posted.row(), exchanges.people(List.of(caller.id())));
        return Response.status(posted.replay() ? Response.Status.OK : Response.Status.CREATED).entity(post).build();
    }

    /** Masquage d'une publication (professeurs de l'école, administration) ; sans effet si elle l'est déjà. */
    @POST
    @Path("/wall/{postId}/hide")
    @Consumes(MediaType.APPLICATION_JSON)
    public WallPost hide(@PathParam("schoolId") String schoolValue, @PathParam("postId") String postValue,
                         com.fasterxml.jackson.databind.JsonNode body) {
        View view = view(schoolValue);
        SchoolRules.requireModerate(view);
        UUID postId = ExchangeRules.uuidOrNull(postValue);
        if (postId == null) throw HttpError.notFound("Publication introuvable.");
        Caller caller = directory.caller();
        WallRow row = schools.hideWall(view.school().id(), postId, caller.id());
        return post(caller, view, row, exchanges.people(List.of(row.authorId())));
    }

    // --- Accès ------------------------------------------------------------------------------------------------------

    /** Place de l'appelant dans l'école (après rattrapage des événements en attente) : SchoolRules.view. */
    private View view(String schoolValue) {
        Caller caller = directory.caller();
        UUID schoolId = ExchangeRules.uuidOrNull(schoolValue);
        if (schoolId == null) throw HttpError.notFound(SchoolRules.NOT_FOUND);
        sync.catchUp();
        SchoolRow school = schools.school(schoolId);
        MemberRow membership = caller.admin() ? null : schools.membership(caller.id());
        return SchoolRules.view(caller, school, membership);
    }

    /**
     * Qui l'appelant peut joindre par message privé : élève membre, messages ouverts dans l'école. Les élèves de moins de
     * 15 ans comme les autres (décision du 22/12/2026).
     */
    private Predicate<UUID> messaging(Caller caller, View view, List<Candidate> candidates) {
        if (!caller.learner() || !view.learner() || !view.school().peerMessages() || !view.school().active()) {
            return id -> false;
        }
        return id -> true;
    }

    /** Élèves actifs de l'école avec leurs noms, photos, avancement (Apprentissage), points et réglage du classement. */
    private List<Candidate> candidates(UUID school, OffsetDateTime now) {
        List<UUID> learners = schools.activeMembers(school).stream().filter(MemberRow::learner).map(MemberRow::profileId)
                .toList();
        if (learners.isEmpty()) return List.of();
        Map<UUID, Person> people = exchanges.people(learners);
        List<UUID> unnamed = learners.stream().filter(id -> people.get(id) == null || people.get(id).name().isBlank())
                .toList();
        Map<UUID, String> names = new HashMap<>();
        people.forEach((id, person) -> names.put(id, person.name()));
        if (!unnamed.isEmpty()) {
            try {
                names.putAll(directory.learnerNames(unnamed));
            } catch (WebApplicationException error) {
                // Noms manquants : la liste reste servie (nom vide).
            }
        }
        Map<UUID, String> photos = new HashMap<>();
        people.forEach((id, person) -> photos.put(id, person.photoUrl()));
        return candidates(learners, names, photos, learning::progress,
                schools.week(learners, SchoolRules.weekStart(now), SchoolRules.weekEnd(now)), schools.hidden(learners));
    }

    /** Assemblage des élèves d'une école (sans base ni service : l'avancement vient de la source donnée). */
    static List<Candidate> candidates(Collection<UUID> learners, Map<UUID, String> names, Map<UUID, String> photos,
                                      LearningProgress.Source source, Map<UUID, SchoolRules.Week> weeks, Set<UUID> hidden) {
        Map<UUID, LearningProgress.Progress> progress = learners.isEmpty() ? Map.of() : source.progress(learners);
        List<Candidate> candidates = new ArrayList<>();
        for (UUID learner : learners) {
            LearningProgress.Progress current = progress.get(learner);
            candidates.add(new Candidate(learner, names.getOrDefault(learner, ""), photos.get(learner),
                    current == null ? null : current.targetLevel(), current == null ? null : current.progressPercent(),
                    weeks.getOrDefault(learner, SchoolRules.Week.NONE).points(), hidden.contains(learner)));
        }
        return candidates;
    }

    // --- Formes -----------------------------------------------------------------------------------------------------

    /** Page du journal (50 entrées au plus, curseur de la suivante) ; partagée avec l'administration et l'historique. */
    static JournalPage page(SchoolStore schools, JournalQuery query, Cursor cursor) {
        List<JournalRow> rows = schools.journal(query, cursor, JournalRules.PAGE + 1);
        boolean more = rows.size() > JournalRules.PAGE;
        List<JournalRow> page = more ? rows.subList(0, JournalRules.PAGE) : rows;
        List<JournalEntry> entries = page.stream().map(SchoolResource::entry).toList();
        JournalRow last = page.isEmpty() ? null : page.get(page.size() - 1);
        return new JournalPage(entries, more ? new Cursor(last.occurredAt(), last.eventId()).encode() : null);
    }

    /** Entrée servie : noms figés (« Compte supprimé » après effacement, « Compte inconnu » si Suivi ne l'a jamais vu). */
    static JournalEntry entry(JournalRow row) {
        JournalActor actor = new JournalActor(row.actorId(), name(row.actorId(), row.actorName()), row.actorRole(),
                row.actorSchoolId(), row.actorSchoolName());
        JournalRef learner = row.learnerId() == null && row.learnerName() == null ? null
                : new JournalRef(row.learnerId(), name(row.learnerId(), row.learnerName()));
        JournalRef target = row.targetId() == null && row.targetName() == null ? null
                : new JournalRef(row.targetId(), name(row.targetId(), row.targetName()));
        JournalRef school = row.schoolId() == null ? null : new JournalRef(row.schoolId(), row.schoolName());
        return new JournalEntry(row.eventId(), MessageResource.instant(row.occurredAt()), row.action(), row.summary(), actor,
                learner, target, school);
    }

    private static String name(UUID id, String name) {
        if (name != null && !name.isBlank()) return name;
        return id == null ? JournalRules.DELETED : "Compte inconnu";
    }

    /**
     * Publication vue par l'appelant : nom « Prénom I. » d'un élève, nom complet d'un professeur ; texte d'une
     * publication masquée servi aux seuls modérateurs (professeurs de l'école, administration).
     */
    static WallPost post(Caller caller, View view, WallRow row, Map<UUID, Person> people) {
        Person person = people.get(row.authorId());
        String name = person == null ? "" : person.name();
        boolean moderator = SchoolRules.canModerate(view);
        return new WallPost(row.id(), row.schoolId(), row.authorId(),
                SchoolRules.LEARNER.equals(row.authorRole()) ? SchoolRules.shortName(name) : name, row.authorRole(),
                person == null ? null : person.photoUrl(), row.hidden() && !moderator ? ExchangeRules.HIDDEN_TEXT : row.text(),
                MessageResource.instant(row.createdAt()), row.hidden(), row.authorId().equals(caller.id()),
                moderator && !row.hidden());
    }

    public record PostRequest(String text, String clientId) {}

    /** Auteur d'une entrée : identifiant (null après effacement), nom figé, rôle, école à ce moment et son nom. */
    public record JournalActor(UUID id, String name, String role, UUID schoolId, String schoolName) {}

    public record JournalRef(UUID id, String name) {}

    /**
     * Entrée du journal : action (type d'événement), phrase française courte (sans texte de message), auteur, élève
     * concerné, autre compte concerné (target), école concernée.
     */
    public record JournalEntry(UUID id, String occurredAt, String action, String summary, JournalActor actor,
                               JournalRef learner, JournalRef target, JournalRef school) {}

    public record JournalPage(List<JournalEntry> entries, String nextCursor) {}

    public record ClassmateList(UUID schoolId, String weekStart, List<SchoolRules.Classmate> classmates) {}

    /** hidden : l'appelant s'est retiré du classement (il s'y voit toujours). */
    public record Ranking(UUID schoolId, String level, String period, List<String> levels, String weekStart, boolean hidden,
                          List<SchoolRules.RankRow> rows) {}

    /** canHide : l'appelant modère et la publication est visible. */
    public record WallPost(UUID id, UUID schoolId, UUID authorId, String authorName, String authorRole,
                           String authorPhotoUrl, String text, String createdAt, boolean hidden, boolean mine,
                           boolean canHide) {}

    /** unread (EVO-145, ajout compatible) : publications d'autres membres non lues par l'appelant (0 pour l'administration). */
    public record WallPage(List<WallPost> posts, String nextCursor, boolean canPost, boolean canModerate, int unread) {
        public WallPage(List<WallPost> posts, String nextCursor, boolean canPost, boolean canModerate) {
            this(posts, nextCursor, canPost, canModerate, 0);
        }
    }
}

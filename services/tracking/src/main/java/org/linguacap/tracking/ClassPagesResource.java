package org.linguacap.tracking;

import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.MediaType;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.linguacap.common.HttpError;
import org.linguacap.tracking.ClassPageRules.Learner;
import org.linguacap.tracking.ClassPageRules.View;
import org.linguacap.tracking.ClassStore.ClassMemberRow;
import org.linguacap.tracking.ClassStore.ClassRow;
import org.linguacap.tracking.ExchangeRules.Caller;
import org.linguacap.tracking.ExchangeStore.Person;
import org.linguacap.tracking.SchoolRules.SchoolRow;

/**
 * Pages d'une classe servies par Suivi (EVO-120, plan .travail/plan-classes-jeux.md §2.3) : camarades (progression,
 * niveaux, points de la semaine ; les élèves se voient en « Prénom I. », un élève retiré du classement n'apparaît pas aux
 * autres élèves) et classement de la classe (progression ou semaine, sans filtre de niveau). L'accès est décidé d'après
 * les classes et les écoles projetées depuis les événements d'Identités (rattrapées à la lecture) ; l'avancement vient
 * d'Apprentissage ({@link LearningProgress}).
 */
@Path("/v1/classes/{classId}")
@Produces(MediaType.APPLICATION_JSON)
public class ClassPagesResource {
    @Inject ExchangeDirectory directory;
    @Inject ClassStore classes;
    @Inject SchoolStore schools;
    @Inject ExchangeStore exchanges;
    @Inject TrackingSync sync;
    @Inject LearningProgress learning;

    @GET
    @Path("/classmates")
    public ClassClassmates classmates(@PathParam("classId") String classValue) {
        Caller caller = directory.caller();
        View view = view(caller, classValue);
        OffsetDateTime now = OffsetDateTime.now();
        List<ClassMemberRow> members = classes.members(view.clazz().id());
        List<Learner> learners = learners(members, now);
        List<Person> teachers = new ArrayList<>();
        Map<UUID, Person> people = exchanges.people(members.stream().filter(ClassMemberRow::teacher)
                .map(ClassMemberRow::profileId).toList());
        for (ClassMemberRow member : members) {
            if (!member.teacher()) continue;
            Person person = people.get(member.profileId());
            teachers.add(person == null ? new Person(member.profileId(), "", "teacher", null) : person);
        }
        return new ClassClassmates(view.clazz().id(), view.clazz().levelCode(),
                MessageResource.instant(SchoolRules.weekStart(now)), ClassPageRules.classmates(view, learners, caller.id()),
                teachers.stream().map(person -> new ClassTeacher(person.id(), person.name(), person.photoUrl())).toList());
    }

    /** Classement de la classe : progress (part du parcours faite, par défaut) ou week (points de la semaine). */
    @GET
    @Path("/ranking")
    public ClassRanking ranking(@PathParam("classId") String classValue, @QueryParam("period") String periodValue) {
        Caller caller = directory.caller();
        View view = view(caller, classValue);
        ClassPageRules.requireRanking(view, view.clazz().schoolId() == null ? null : schools.school(view.clazz().schoolId()));
        String period = SchoolRules.period(periodValue);
        OffsetDateTime now = OffsetDateTime.now();
        List<Learner> learners = learners(classes.members(view.clazz().id()), now);
        boolean hidden = learners.stream().anyMatch(learner -> learner.learnerId().equals(caller.id()) && learner.hidden());
        return new ClassRanking(view.clazz().id(), view.clazz().levelCode(), period, List.of(),
                MessageResource.instant(SchoolRules.weekStart(now)), hidden,
                ClassPageRules.ranking(learners, caller.id(), period));
    }

    /** Place de l'appelant (après rattrapage des événements en attente) : ClassPageRules.view. */
    private View view(Caller caller, String classValue) {
        UUID classId = ExchangeRules.uuidOrNull(classValue);
        if (classId == null) throw HttpError.notFound(ClassPageRules.NOT_FOUND);
        sync.catchUp();
        ClassRow clazz = classes.clazz(classId);
        if (caller.admin()) return ClassPageRules.view(caller, clazz, null, null, null);
        ClassMemberRow membership = clazz == null ? null : classes.membership(classId, caller.id());
        SchoolRow school = clazz == null || clazz.schoolId() == null ? null : schools.school(clazz.schoolId());
        return ClassPageRules.view(caller, clazz, membership, membership == null ? schools.membership(caller.id()) : null,
                school);
    }

    /** Élèves de la classe avec noms, photos, niveaux et avancement (Apprentissage), points et réglage du classement. */
    private List<Learner> learners(List<ClassMemberRow> members, OffsetDateTime now) {
        List<UUID> ids = members.stream().filter(ClassMemberRow::learner).map(ClassMemberRow::profileId).toList();
        if (ids.isEmpty()) return List.of();
        Map<UUID, Person> people = exchanges.people(ids);
        Map<UUID, String> names = new HashMap<>();
        people.forEach((id, person) -> names.put(id, person.name()));
        List<UUID> unnamed = ids.stream().filter(id -> names.get(id) == null || names.get(id).isBlank()).toList();
        if (!unnamed.isEmpty()) {
            try {
                names.putAll(directory.learnerNames(unnamed));
            } catch (WebApplicationException error) {
                // Noms manquants : la liste reste servie (nom vide).
            }
        }
        Map<UUID, LearningProgress.Progress> progress = learning.progress(ids);
        Map<UUID, SchoolRules.Week> weeks = schools.week(ids, SchoolRules.weekStart(now), SchoolRules.weekEnd(now));
        Set<UUID> hidden = schools.hidden(ids);
        return assemble(ids, names, people, progress, weeks, hidden);
    }

    /** Assemblage sans base ni service (testé par ClassPageRulesTest). */
    static List<Learner> assemble(List<UUID> ids, Map<UUID, String> names, Map<UUID, Person> people,
                                  Map<UUID, LearningProgress.Progress> progress, Map<UUID, SchoolRules.Week> weeks,
                                  Set<UUID> hidden) {
        List<Learner> learners = new ArrayList<>();
        for (UUID id : ids) {
            LearningProgress.Progress current = progress.get(id);
            Person person = people.get(id);
            learners.add(new Learner(id, names.getOrDefault(id, ""), person == null ? null : person.photoUrl(),
                    current == null ? null : current.currentLevel(), current == null ? null : current.targetLevel(),
                    current == null ? null : current.progressPercent(), current == null ? 0 : current.sessionsDone(),
                    current == null ? 0 : current.sessionsPlanned(), weeks.getOrDefault(id, SchoolRules.Week.NONE).points(),
                    hidden.contains(id)));
        }
        return learners;
    }

    // --- Formes (contracts/openapi.json : ClassClassmates, ClassRanking) ----------------------------------------------

    public record ClassTeacher(UUID id, String name, String photoUrl) {}

    public record ClassClassmates(UUID classId, String levelCode, String weekStart, List<ClassPageRules.Classmate> classmates,
                                  List<ClassTeacher> teachers) {}

    /** Forme du classement d'une école (levels : vide, la classe n'a pas de filtre de niveau) ; hidden : l'appelant est retiré. */
    public record ClassRanking(UUID classId, String level, String period, List<String> levels, String weekStart,
                               boolean hidden, List<SchoolRules.RankRow> rows) {}
}

package org.linguacap.tracking;

import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.MediaType;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.linguacap.common.HttpError;
import org.linguacap.tracking.ClassStore.ClassMemberRow;
import org.linguacap.tracking.ClassStore.ClassRow;
import org.linguacap.tracking.ClassmateRules.Link;
import org.linguacap.tracking.ClassmateRules.Rank;
import org.linguacap.tracking.ExchangeRules.Caller;
import org.linguacap.tracking.ExchangeStore.Person;
import org.linguacap.tracking.SchoolRules.Candidate;
import org.linguacap.tracking.SchoolRules.MemberRow;
import org.linguacap.tracking.SchoolRules.SchoolRow;

/**
 * Profil d'un camarade (EVO-151) : {@code GET /v1/classmates/{learnerId}}, réservé aux élèves, pour soi ou un camarade
 * d'école ou de classe (404 sinon). Ce qui est montré suit {@link ClassmateRules} : un élève retiré du classement ne
 * montre ni niveau, ni points, ni rang, ni série, ni scores. L'école et les classes viennent des projections de Suivi
 * (rattrapées à la lecture), l'avancement et les chiffres des jeux d'Apprentissage (servis sans eux s'il est
 * indisponible).
 */
@Path("/v1/classmates/{learnerId}")
@Produces(MediaType.APPLICATION_JSON)
public class ClassmateResource {
    @Inject ExchangeDirectory directory;
    @Inject SchoolStore schools;
    @Inject ClassStore classes;
    @Inject ExchangeStore exchanges;
    @Inject TrackingSync sync;
    @Inject LearningProgress learning;
    @Inject LearningClassmates figures;

    @GET
    public ClassmateRules.Profile profile(@PathParam("learnerId") String learnerValue) {
        Caller caller = directory.caller();
        ClassmateRules.requireLearner(caller);
        UUID other = ExchangeRules.uuidOrNull(learnerValue);
        if (other == null) throw HttpError.notFound(ClassmateRules.NOT_CLASSMATE);
        UUID me = caller.id();
        boolean self = me.equals(other);
        sync.catchUp();
        Link link = link(me, other);
        ClassmateRules.requireLink(me, other, link);

        OffsetDateTime now = OffsetDateTime.now();
        boolean hidden = schools.hidden(List.of(other)).contains(other);
        String displayName = displayName(other);
        Person person = exchanges.people(List.of(other)).get(other);
        String photo = person == null ? null : person.photoUrl();
        if (hidden && !self) {
            return ClassmateRules.profile(other, displayName, photo, false, true, link, null, 0, null, List.of(),
                    figures.summary(me, other), canMessage(caller, me, other, link));
        }

        Map<UUID, LearningProgress.Progress> progress = new HashMap<>();
        List<Rank> ranks = new ArrayList<>();
        SchoolRow school = link.school();
        if (school != null) {
            List<UUID> learners = schools.activeMembers(school.id()).stream().filter(MemberRow::learner)
                    .map(MemberRow::profileId).toList();
            progress.putAll(learning.progress(learners));
            if (school.rankingEnabled()) {
                List<Candidate> candidates = SchoolResource.candidates(learners, Map.of(), Map.of(), ids -> progress,
                        schools.week(learners, SchoolRules.weekStart(now), SchoolRules.weekEnd(now)),
                        schools.hidden(learners));
                LearningProgress.Progress theirs = progress.get(other);
                String level = theirs == null ? null : theirs.targetLevel();
                if (level != null) {
                    Rank rank = ClassmateRules.rank(ClassmateRules.SCHOOL, school.id(), school.name(), level,
                            SchoolRules.ranking(candidates, me, level, SchoolRules.WEEK), other);
                    if (rank != null) ranks.add(rank);
                }
            }
        }
        if (!progress.containsKey(other)) progress.putAll(learning.progress(List.of(other)));
        for (ClassRow clazz : link.classes()) {
            SchoolRow classSchool = clazz.schoolId() == null ? null : schools.school(clazz.schoolId());
            if (classSchool != null && !classSchool.rankingEnabled()) continue;
            List<UUID> ids = classes.members(clazz.id()).stream().filter(ClassMemberRow::learner)
                    .map(ClassMemberRow::profileId).toList();
            List<ClassPageRules.Learner> learners = ClassPagesResource.assemble(ids, Map.of(), Map.of(), Map.of(),
                    schools.week(ids, SchoolRules.weekStart(now), SchoolRules.weekEnd(now)), schools.hidden(ids));
            Rank rank = ClassmateRules.rank(ClassmateRules.CLASS, clazz.id(), clazz.name(), clazz.levelCode(),
                    ClassPageRules.ranking(learners, me, SchoolRules.WEEK), other);
            if (rank != null) ranks.add(rank);
        }
        int points = schools.week(List.of(other), SchoolRules.weekStart(now), SchoolRules.weekEnd(now))
                .getOrDefault(other, SchoolRules.Week.NONE).points();
        return ClassmateRules.profile(other, displayName, photo, self, hidden, link, progress.get(other), points,
                MessageResource.instant(SchoolRules.weekStart(now)), ranks, figures.summary(me, other),
                canMessage(caller, me, other, link));
    }

    /** École et classes actives partagées (projections), vides pour soi-même hors de toute école. */
    private Link link(UUID me, UUID other) {
        Map<UUID, MemberRow> memberships = schools.memberships(List.of(me, other));
        MemberRow mine = memberships.get(me);
        MemberRow theirs = memberships.get(other);
        SchoolRow school = mine == null ? null : schools.school(mine.schoolId());
        SchoolRow shared = ClassmateRules.sharedSchool(mine, theirs, school);
        if (me.equals(other)) shared = mine != null && mine.active() && school != null && school.active() ? school : null;
        List<ClassRow> myClasses = classes.classesOf(me);
        List<ClassRow> common = new ArrayList<>();
        List<UUID> ids = me.equals(other) ? myClasses.stream().map(ClassRow::id).toList()
                : ClassmateRules.commonClassIds(myClasses, classes.classesOf(other));
        Map<UUID, ClassRow> byId = new HashMap<>();
        for (ClassRow clazz : myClasses) byId.put(clazz.id(), clazz);
        for (UUID id : ids) {
            ClassRow clazz = byId.get(id);
            SchoolRow classSchool = clazz.schoolId() == null ? null : schools.school(clazz.schoolId());
            ClassMemberRow mineIn = classes.membership(id, me);
            ClassMemberRow theirsIn = me.equals(other) ? mineIn : classes.membership(id, other);
            if (ClassmateRules.sharedClass(clazz, mineIn, theirsIn, classSchool)) common.add(clazz);
        }
        return new Link(shared, common);
    }

    /** Nom affiché retenu par Suivi, sinon lu chez Identités (vide s'il manque). */
    private String displayName(UUID learner) {
        Person person = exchanges.people(List.of(learner)).get(learner);
        if (person != null && person.name() != null && !person.name().isBlank()) return person.name();
        try {
            return directory.learnerNames(List.of(learner)).getOrDefault(learner, "");
        } catch (WebApplicationException error) {
            return "";
        }
    }

    /** Messages entre élèves possibles (même école active, réglage de l'école) : règles de SchoolRules.checkPeer. */
    private boolean canMessage(Caller caller, UUID me, UUID other, Link link) {
        if (me.equals(other) || link.school() == null) return false;
        Map<UUID, MemberRow> memberships = schools.memberships(List.of(me, other));
        try {
            SchoolRules.checkPeer(caller, new SchoolRules.PeerSide(me, memberships.get(me), false),
                    new SchoolRules.PeerSide(other, memberships.get(other), false), link.school());
            return true;
        } catch (WebApplicationException refused) {
            return false;
        }
    }
}

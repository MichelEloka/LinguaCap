package org.linguacap.identity;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.linguacap.common.HttpError;
import org.linguacap.identity.ClassRules.Access;
import org.linguacap.identity.ClassRules.Candidate;
import org.linguacap.identity.ClassRules.ClassRow;
import org.linguacap.identity.ClassRules.Member;
import org.linguacap.identity.ClassRules.Roster;
import org.linguacap.identity.ClassRules.SchoolPlace;

/**
 * Classes du professeur et de l'école (EVO-120, plan .travail/plan-classes-jeux.md §2.3) : liste, élèves proposés,
 * création guidée (par niveau visé ou par niveau atteint), fiche, réglages (nom, description, niveau, responsable),
 * membres, archivage et rétablissement. Règles : {@link ClassRules} ; écritures et événements identity.class_* :
 * {@link ClassStore}. Les niveaux des élèves sont lus chez Apprentissage ({@link LearnerPaths#progress}) : indisponibles,
 * les propositions restent servies sans niveau et une classe « par niveau atteint » garde le sien.
 */
@Path("/v1/classes")
@Produces(MediaType.APPLICATION_JSON)
public class ClassResource {
    /** Propositions de la fiche d'une classe (élèves qui correspondent, hors de la classe) : 20 au plus. */
    static final int SUGGESTIONS = 20;

    @Inject Accounts accounts;
    @Inject ClassStore store;
    @Inject LearnerPaths learnerPaths;

    /**
     * Mes classes (membre ; archivées comprises si archived=true, jamais pour un élève), ou celles d'une école (schoolId :
     * ses professeurs et l'administration ; 403 sinon ; 409 école suspendue).
     */
    @GET
    public ClassList list(@QueryParam("schoolId") String schoolValue, @QueryParam("archived") String archivedValue) {
        Account caller = accounts.current();
        boolean archived = "true".equals(archivedValue) && !caller.is(ClassRules.LEARNER);
        SchoolPlace place = store.place(caller.id());
        UUID schoolId = null;
        if (schoolValue != null) {
            schoolId = id(schoolValue, "École introuvable.");
            if (!caller.is(ClassRules.ADMIN)) {
                if (!place.in(schoolId) || !place.teaching()) {
                    throw HttpError.forbidden("Les classes de l’école sont réservées à ses professeurs.");
                }
                if (!place.schoolActive()) throw HttpError.conflict(ClassRules.SUSPENDED);
            }
        }
        List<ClassSummary> classes = new ArrayList<>();
        for (ClassStore.Listed listed : store.list(caller.id(), schoolId, archived)) {
            ClassRow clazz = listed.clazz();
            if (caller.is(ClassRules.LEARNER) && (clazz.archived() || clazz.schoolSuspended())) continue;
            classes.add(summary(caller, place, listed));
        }
        return new ClassList(classes);
    }

    /**
     * Élèves que la classe peut accueillir, avec leurs niveaux : professeur (l'administration avec classId) ; scope school
     * (élèves actifs de son école) ou teacher (ses élèves) ; avec classId, ceux de la classe sont écartés. matches : même
     * niveau visé (target) ou même niveau atteint (reached) ; ceux qui correspondent d'abord.
     */
    @GET
    @Path("/candidates")
    public ClassCandidates candidates(@QueryParam("mode") String modeValue, @QueryParam("level") String levelValue,
                                      @QueryParam("classId") String classValue) {
        Account caller = accounts.current();
        String mode = ClassRules.checkMode(modeValue);
        String level = ClassRules.checkLevel(levelValue);
        UUID schoolId;
        UUID ownerId;
        Set<UUID> excluded = new HashSet<>();
        if (classValue != null) {
            Roster roster = store.roster(id(classValue, ClassRules.NOT_FOUND));
            ClassRules.requireManage(caller, roster, store.place(caller.id()));
            schoolId = roster.clazz().schoolId();
            ownerId = roster.clazz().ownerId();
            roster.members().forEach(member -> excluded.add(member.profileId()));
        } else {
            ClassRules.checkCreator(caller);
            schoolId = ClassRules.schoolOfNewClass(store.place(caller.id()));
            ownerId = caller.id();
            excluded.add(caller.id());
        }
        List<ClassCandidate> learners = candidates(caller.id(), schoolId, ownerId, mode, level, excluded, Integer.MAX_VALUE, false);
        List<SchoolTeacher> teachers = store.schoolTeachers(schoolId).stream()
                .filter(teacher -> !excluded.contains(teacher.profileId()) && !teacher.profileId().equals(caller.id()))
                .map(teacher -> new SchoolTeacher(teacher.profileId(), teacher.displayName(), photo(teacher.photoUrl())))
                .toList();
        return new ClassCandidates(new CandidateScope(schoolId == null ? "teacher" : "school", schoolId), learners, teachers);
    }

    /**
     * Création (professeur) : { name?, description?, mode, levelCode, learnerIds (60 au plus), teacherIds? (4 au plus),
     * clientId } → 201 ClassDetail ; 200 et la même classe si clientId est rejoué. Le nom par défaut est le nom proposé
     * (« B1 · objectif », « Niveau A2 »). 400 saisie, 403 hors professeur, 409 nom pris, élève ou professeur indisponible,
     * plafond atteint, école suspendue.
     */
    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    public Response create(JsonNode body) {
        Account caller = accounts.current();
        ClassRules.checkCreator(caller);
        SchoolRules.fields(body, Set.of("name", "description", "mode", "levelCode", "learnerIds", "teacherIds", "clientId"));
        String mode = ClassRules.checkMode(SchoolRules.text(body, "mode"));
        String level = ClassRules.checkLevel(SchoolRules.text(body, "levelCode"));
        String rawName = SchoolRules.text(body, "name");
        String name = ClassRules.checkName(rawName == null || rawName.isBlank() ? ClassRules.suggestedName(mode, level) : rawName);
        String description = ClassRules.checkDescription(SchoolRules.text(body, "description"));
        List<UUID> learners = ClassRules.ids(body, "learnerIds", ClassRules.MAX_LEARNERS, ClassRules.LEARNERS_FULL);
        List<UUID> teachers = ClassRules.ids(body, "teacherIds", ClassRules.MAX_TEACHERS - 1, ClassRules.TEACHERS_FULL);
        UUID clientId = ClassRules.uuid(body, "clientId", "Indiquez clientId (identifiant de la demande).");
        ClassStore.Created created = store.create(caller, new ClassStore.Draft(name, description, mode, level, learners,
                teachers, clientId), accounts.requestId());
        if (!created.replay()) follow(caller, created.id());
        return Response.status(created.replay() ? Response.Status.OK : Response.Status.CREATED)
                .entity(detail(caller, created.id())).build();
    }

    /** Fiche d'une classe (membres, responsable, niveau, propositions pour ses professeurs). */
    @GET
    @Path("/{classId}")
    public ClassDetail read(@PathParam("classId") String classValue) {
        Account caller = accounts.current();
        return detail(caller, id(classValue, ClassRules.NOT_FOUND));
    }

    /**
     * Nom, description, niveau (classe « par objectif » ; 409 pour une classe qui suit ses élèves) et responsable
     * (professeur de la classe ou de l'école), chacun facultatif, un au moins.
     */
    @PUT
    @Path("/{classId}")
    @Consumes(MediaType.APPLICATION_JSON)
    public ClassDetail update(@PathParam("classId") String classValue, JsonNode body) {
        Account caller = accounts.current();
        UUID classId = id(classValue, ClassRules.NOT_FOUND);
        SchoolRules.fields(body, Set.of("name", "description", "levelCode", "ownerId"));
        boolean any = body != null && (body.hasNonNull("name") || body.has("description") || body.hasNonNull("levelCode")
                || body.hasNonNull("ownerId"));
        if (!any) throw HttpError.badRequest("Indiquez le nom, la description, le niveau ou le responsable.");
        ClassStore.Change change = new ClassStore.Change(
                body.hasNonNull("name") ? ClassRules.checkName(SchoolRules.text(body, "name")) : null,
                body.has("description") ? ClassRules.checkDescription(SchoolRules.text(body, "description")) : null,
                body.hasNonNull("levelCode") ? ClassRules.checkLevel(SchoolRules.text(body, "levelCode")) : null,
                body.hasNonNull("ownerId") ? ClassRules.uuid(body, "ownerId", "Responsable inconnu.") : null);
        store.update(caller, classId, change, accounts.requestId());
        return detail(caller, classId);
    }

    /** Ajout d'élèves et de professeurs { learnerIds?, teacherIds? } (idempotent). */
    @POST
    @Path("/{classId}/members")
    @Consumes(MediaType.APPLICATION_JSON)
    public ClassDetail addMembers(@PathParam("classId") String classValue, JsonNode body) {
        Account caller = accounts.current();
        UUID classId = id(classValue, ClassRules.NOT_FOUND);
        SchoolRules.fields(body, Set.of("learnerIds", "teacherIds"));
        List<UUID> learners = ClassRules.ids(body, "learnerIds", ClassRules.MAX_LEARNERS, ClassRules.LEARNERS_FULL);
        List<UUID> teachers = ClassRules.ids(body, "teacherIds", ClassRules.MAX_TEACHERS, ClassRules.TEACHERS_FULL);
        if (!learners.isEmpty() || !teachers.isEmpty()) {
            store.addMembers(caller, classId, learners, teachers, accounts.requestId());
            if (!learners.isEmpty()) follow(caller, classId);
        } else {
            ClassRules.requireManage(caller, store.roster(classId), store.place(caller.id()));
        }
        return detail(caller, classId);
    }

    /** Retrait d'un membre par un gestionnaire (jamais le responsable : 409). */
    @POST
    @Path("/{classId}/members/{memberId}/remove")
    @Consumes(MediaType.APPLICATION_JSON)
    public ClassDetail removeMember(@PathParam("classId") String classValue, @PathParam("memberId") String memberValue,
                                    JsonNode body) {
        Account caller = accounts.current();
        UUID classId = id(classValue, ClassRules.NOT_FOUND);
        SchoolRules.fields(body, Set.of());
        store.removeMember(caller, classId, id(memberValue, "Membre introuvable."), accounts.requestId());
        follow(caller, classId);
        return detail(caller, classId);
    }

    @POST
    @Path("/{classId}/archive")
    @Consumes(MediaType.APPLICATION_JSON)
    public ClassDetail archive(@PathParam("classId") String classValue, JsonNode body) {
        Account caller = accounts.current();
        UUID classId = id(classValue, ClassRules.NOT_FOUND);
        SchoolRules.fields(body, Set.of());
        store.archive(caller, classId, accounts.requestId());
        return detail(caller, classId);
    }

    @POST
    @Path("/{classId}/restore")
    @Consumes(MediaType.APPLICATION_JSON)
    public ClassDetail restore(@PathParam("classId") String classValue, JsonNode body) {
        Account caller = accounts.current();
        UUID classId = id(classValue, ClassRules.NOT_FOUND);
        SchoolRules.fields(body, Set.of());
        store.restore(caller, classId, accounts.requestId());
        follow(caller, classId);
        return detail(caller, classId);
    }

    // --- Niveau qui suit les élèves ---------------------------------------------------------------------------------

    /**
     * Après un ajout ou un retrait : une classe « par niveau atteint » prend le niveau de la majorité stricte de ses
     * élèves (lu chez Apprentissage ; indisponible, le niveau ne change pas). Le traitement quotidien fait de même pour
     * toutes ({@link #followAll}).
     */
    private void follow(Account caller, UUID classId) {
        Roster roster = store.roster(classId);
        if (roster == null || !roster.clazz().follows() || roster.clazz().archived()) return;
        List<UUID> learners = roster.learners().stream().filter(Member::open).map(Member::profileId).toList();
        Map<UUID, LearnerPaths.Levels> levels = learners.isEmpty() ? Map.of()
                : learnerPaths.progress(caller.id(), learners, accounts.requestId());
        if (levels == null) return;
        store.follow(classId, current(levels), caller.id(), accounts.requestId());
    }

    /** Traitement quotidien (IdentityJobs) : niveau de chaque classe « par niveau atteint », par lots ; classes changées. */
    static int followAll(ClassStore store, LearnerPaths learnerPaths, UUID actorId) {
        int changed = 0;
        UUID after = null;
        while (true) {
            List<UUID> batch = store.followingClasses(after, 200);
            if (batch.isEmpty()) return changed;
            after = batch.get(batch.size() - 1);
            Map<UUID, List<UUID>> learners = store.learnersOf(batch);
            Set<UUID> all = new HashSet<>();
            learners.values().forEach(all::addAll);
            Map<UUID, LearnerPaths.Levels> levels = all.isEmpty() ? Map.of() : learnerPaths.progress(actorId, all, "");
            if (levels == null) return changed;
            Map<UUID, String> current = current(levels);
            for (UUID classId : batch) if (store.follow(classId, current, null, "")) changed++;
            if (batch.size() < 200) return changed;
        }
    }

    private static Map<UUID, String> current(Map<UUID, LearnerPaths.Levels> levels) {
        Map<UUID, String> current = new java.util.HashMap<>();
        levels.forEach((learner, value) -> current.put(learner, value.currentLevel()));
        return current;
    }

    // --- Vues -------------------------------------------------------------------------------------------------------

    private ClassDetail detail(Account caller, UUID classId) {
        Roster roster = store.roster(classId);
        Access access = ClassRules.access(caller, roster, store.place(caller.id()));
        ClassRow clazz = roster.clazz();
        List<ClassMemberView> teachers = new ArrayList<>();
        List<ClassMemberView> learners = new ArrayList<>();
        for (Member member : roster.members()) {
            if (!member.open()) continue;
            ClassMemberView view = new ClassMemberView(member.profileId(), ClassRules.nameFor(access, caller.id(), member),
                    photo(member.photoUrl()), member.role(), IdentityStore.text(member.addedAt()));
            (member.teacher() ? teachers : learners).add(view);
        }
        List<ClassCandidate> suggestions = null;
        if (access.canManage() && !clazz.archived()) {
            Set<UUID> excluded = new HashSet<>();
            roster.members().forEach(member -> excluded.add(member.profileId()));
            suggestions = candidates(caller.id(), clazz.schoolId(), clazz.ownerId(), clazz.mode(), clazz.levelCode(), excluded,
                    SUGGESTIONS, true);
        }
        return new ClassDetail(clazz.id(), clazz.name(), clazz.description(), clazz.mode(), clazz.levelCode(),
                IdentityStore.text(clazz.levelSince()), clazz.languageId(), school(clazz),
                new ClassPerson(clazz.ownerId(), clazz.ownerName()), teachers, learners,
                new ClassMe(access.role(), access.canManage()), suggestions, IdentityStore.text(clazz.createdAt()),
                IdentityStore.text(clazz.archivedAt()), clazz.archiveReason());
    }

    private ClassSummary summary(Account caller, SchoolPlace place, ClassStore.Listed listed) {
        ClassRow clazz = listed.clazz();
        String role;
        boolean manage;
        if (caller.is(ClassRules.ADMIN)) {
            role = ClassRules.ADMIN;
            manage = true;
        } else if (listed.myRole() != null) {
            role = listed.myRole();
            manage = ClassRules.TEACHER.equals(role) || clazz.ofSchool() && place.in(clazz.schoolId()) && place.principal();
        } else {
            role = clazz.ofSchool() && place.in(clazz.schoolId()) && place.principal() ? ClassRules.PRINCIPAL
                    : ClassRules.SCHOOL_TEACHER;
            manage = ClassRules.PRINCIPAL.equals(role);
        }
        return new ClassSummary(clazz.id(), clazz.name(), clazz.description(), clazz.mode(), clazz.levelCode(), school(clazz),
                new ClassPerson(clazz.ownerId(), clazz.ownerName()), listed.learners(), listed.teachers(),
                new ClassMe(role, manage), IdentityStore.text(clazz.createdAt()), IdentityStore.text(clazz.archivedAt()),
                clazz.archiveReason());
    }

    /**
     * Élèves possibles (hors excluded) avec leurs niveaux lus chez Apprentissage ; onlyMatching : seulement ceux qui
     * correspondent (propositions de la fiche) ; limit au plus.
     */
    private List<ClassCandidate> candidates(UUID callerId, UUID schoolId, UUID ownerId, String mode, String level,
                                            Set<UUID> excluded, int limit, boolean onlyMatching) {
        ClassStore.Pool pool = store.pool(schoolId, ownerId);
        List<Candidate> eligible = pool.learners().stream().filter(candidate -> !excluded.contains(candidate.id())).toList();
        if (eligible.isEmpty()) return List.of();
        Map<UUID, LearnerPaths.Levels> levels = learnerPaths.progress(callerId,
                eligible.stream().map(Candidate::id).toList(), accounts.requestId());
        List<ClassCandidate> list = new ArrayList<>();
        for (Candidate candidate : eligible) {
            LearnerPaths.Levels found = levels == null ? null : levels.get(candidate.id());
            String target = found == null ? null : found.targetLevel();
            String current = found == null ? null : found.currentLevel();
            boolean matches = ClassRules.matches(mode, level, target, current);
            if (onlyMatching && !matches) continue;
            list.add(new ClassCandidate(candidate.id(), candidate.displayName(), photo(candidate.photoUrl()), target, current,
                    matches, pool.classCounts().getOrDefault(candidate.id(), 0)));
        }
        List<ClassCandidate> sorted = ClassRules.sortCandidates(list, ClassCandidate::matches, ClassCandidate::displayName,
                ClassCandidate::id);
        return sorted.size() > limit ? sorted.subList(0, limit) : sorted;
    }

    private static ClassSchool school(ClassRow clazz) {
        return clazz.ofSchool() ? new ClassSchool(clazz.schoolId(), clazz.schoolName()) : null;
    }

    private static String photo(String url) {
        return AccountRules.validPhotoUrl(url) ? url : null;
    }

    private static UUID id(String value, String missing) {
        try {
            if (value == null) throw new IllegalArgumentException();
            return UUID.fromString(value);
        } catch (IllegalArgumentException invalid) {
            throw HttpError.notFound(missing);
        }
    }

    // --- Formes JSON (contracts/openapi.json, linguacap-react/src/integration/classes.ts) -----------------------------

    public record ClassSchool(UUID id, String name) {}

    public record ClassPerson(UUID id, String name) {}

    /** role : teacher, learner (membres), principal, school_teacher (école), admin ; canManage : gère la classe. */
    public record ClassMe(String role, boolean canManage) {}

    /** Membre vu par l'appelant : name « Prénom I. » d'un camarade pour un élève, nom complet sinon. */
    public record ClassMemberView(UUID id, String name, String photoUrl, String role, String addedAt) {}

    /** Élève possible : niveaux lus chez Apprentissage (null sans parcours en cours) ; classCount : classes actives. */
    public record ClassCandidate(UUID id, String displayName, String photoUrl, String targetLevel, String currentLevel,
                                 boolean matches, int classCount) {}

    /** Classe en liste : effectifs (comptes ouverts) et place de l'appelant. */
    public record ClassSummary(UUID id, String name, String description, String mode, String levelCode, ClassSchool school,
                               ClassPerson owner, int learnerCount, int teacherCount, ClassMe me, String createdAt,
                               String archivedAt, String archiveReason) {}

    public record ClassList(List<ClassSummary> classes) {}

    /**
     * Fiche d'une classe ; suggestions : élèves qui correspondent au critère, hors de la classe (gestionnaires d'une
     * classe active), null sinon ; archiveReason : manual, owner_erased, owner_left, school_deleted, ou null.
     */
    public record ClassDetail(UUID id, String name, String description, String mode, String levelCode, String levelSince,
                              String languageId, ClassSchool school, ClassPerson owner, List<ClassMemberView> teachers,
                              List<ClassMemberView> learners, ClassMe me, List<ClassCandidate> suggestions, String createdAt,
                              String archivedAt, String archiveReason) {}

    /** kind school (élèves actifs de l'école) ou teacher (élèves du professeur seul). */
    public record CandidateScope(String kind, UUID schoolId) {}

    public record SchoolTeacher(UUID id, String displayName, String photoUrl) {}

    /** teachers : professeurs de l'école qui peuvent devenir co-professeurs (vide pour une classe personnelle). */
    public record ClassCandidates(CandidateScope scope, List<ClassCandidate> learners, List<SchoolTeacher> teachers) {}
}

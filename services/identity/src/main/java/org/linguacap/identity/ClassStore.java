package org.linguacap.identity;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;
import org.linguacap.common.RequestLog;
import org.linguacap.identity.ClassRules.Candidate;
import org.linguacap.identity.ClassRules.ClassRow;
import org.linguacap.identity.ClassRules.Member;
import org.linguacap.identity.ClassRules.Roster;
import org.linguacap.identity.ClassRules.SchoolPlace;

/**
 * Classes du schéma identity (EVO-120, plan .travail/plan-classes-jeux.md §2.1 à §2.4). Chaque changement verrouille la
 * ligne de la classe et émet ses événements identity.class_* (sujet « class », data.by : auteur ; learner_id : l'élève
 * concerné) dans la même transaction. Une adhésion close est effacée. Les invariants avec les écoles et les référents
 * sont tenus ici, appelés dans la transaction de {@link SchoolStore} et de {@link IdentityStore#assignTeacher} :
 * {@link #leftSchool}, {@link #schoolDeleted}, {@link #joinedSchool}, {@link #followReferent}. Règles : {@link ClassRules}.
 */
@ApplicationScoped
class ClassStore {
    private static final Logger LOG = Logger.getLogger(ClassStore.class);
    static final String SUBJECT = "class";
    private static final String CLASS = """
            select c.id, c.name, c.description, c.school_id, s.name as school_name,
                   case when c.school_id is null then null when s.deleted_at is not null then 'deleted' else s.status end
                       as school_status,
                   s.principal_id, c.owner_id, po.display_name as owner_name, c.mode, c.level_code, c.level_since,
                   c.language_id, c.archived_at, c.archive_reason, c.created_by, c.created_at, c.updated_at
            from identity.classes c
            left join identity.schools s on s.id = c.school_id
            left join identity.profiles po on po.id = c.owner_id
            """;
    private static final String MEMBERS = """
            select m.profile_id, m.role, m.added_by, m.added_at, p.display_name, p.photo_url, p.status, p.teacher_id
            from identity.class_members m join identity.profiles p on p.id = m.profile_id
            where m.class_id = ?
            order by case m.role when 'teacher' then 0 else 1 end, lower(p.display_name), m.profile_id
            """;
    /** Classes actives où le compte (paramètre) est membre : non archivées, école active pour une classe d'école. */
    static final String ACTIVE_OF = """
            select count(*) from identity.class_members m
            join identity.classes c on c.id = m.class_id
            left join identity.schools s on s.id = c.school_id
            where m.profile_id = ? and c.archived_at is null
              and (c.school_id is null or (s.status = 'active' and s.deleted_at is null))
            """;

    @Inject Database db;
    @Inject IdentityStore identities;

    // ---- Lectures ----

    SchoolPlace place(UUID profileId) {
        return db.read("read class school", connection -> place(connection, profileId));
    }

    Roster roster(UUID classId) {
        return db.read("read class", connection -> roster(connection, classId, false));
    }

    /** Classes actives du compte (GET /me : classCount). */
    int activeCount(UUID profileId) {
        return db.read("count classes", connection -> count(connection, ACTIVE_OF, profileId));
    }

    /** Ligne d'une liste : classe, effectifs (comptes ouverts) et rôle de l'appelant dans la classe (ou null). */
    record Listed(ClassRow clazz, int learners, int teachers, String myRole) {}

    /**
     * Classes dont le compte est membre (archivées comprises si archived, jamais pour un élève), ou celles d'une école
     * (schoolId : ses professeurs et l'administration, accès décidé avant l'appel), les plus récentes d'abord.
     */
    List<Listed> list(UUID profileId, UUID schoolId, boolean archived) {
        return db.read("list classes", connection -> {
            StringBuilder sql = new StringBuilder("select * from (" + CLASS + ") c0 cross join lateral (select "
                    + "(select count(*) from identity.class_members m join identity.profiles p on p.id = m.profile_id "
                    + "where m.class_id = c0.id and m.role = 'learner' and p.status = 'active') as learners, "
                    + "(select count(*) from identity.class_members m join identity.profiles p on p.id = m.profile_id "
                    + "where m.class_id = c0.id and m.role = 'teacher' and p.status = 'active') as teachers, "
                    + "(select m.role from identity.class_members m where m.class_id = c0.id and m.profile_id = ?) as my_role"
                    + ") extra where ");
            List<Object> values = new ArrayList<>();
            values.add(profileId);
            if (schoolId != null) {
                sql.append("c0.school_id = ?");
                values.add(schoolId);
            } else {
                sql.append("exists (select 1 from identity.class_members m where m.class_id = c0.id and m.profile_id = ?)");
                values.add(profileId);
            }
            if (!archived) sql.append(" and c0.archived_at is null");
            sql.append(" order by c0.archived_at is not null, c0.created_at desc, c0.id limit 500");
            List<Listed> list = new ArrayList<>();
            try (PreparedStatement query = connection.prepareStatement(sql.toString())) {
                FollowerStore.bind(query, values.toArray());
                try (ResultSet rows = query.executeQuery()) {
                    while (rows.next()) {
                        list.add(new Listed(classRow(rows), rows.getInt("learners"), rows.getInt("teachers"),
                                rows.getString("my_role")));
                    }
                }
            }
            return list;
        });
    }

    /**
     * Élèves que la classe peut accueillir : élèves actifs de l'école (schoolId), sinon élèves suivis par le professeur
     * (ownerId) ; comptes ouverts ; avec le nombre de leurs classes actives.
     */
    record Pool(List<Candidate> learners, Map<UUID, Integer> classCounts) {}

    Pool pool(UUID schoolId, UUID ownerId) {
        return db.read("read class candidates", connection -> pool(connection, schoolId, ownerId));
    }

    /** Professeurs actifs de l'école (comptes ouverts), pour les co-professeurs. */
    List<Member> schoolTeachers(UUID schoolId) {
        if (schoolId == null) return List.of();
        return db.read("read school teachers", connection -> {
            List<Member> teachers = new ArrayList<>();
            try (PreparedStatement query = connection.prepareStatement("""
                    select m.profile_id, p.display_name, p.photo_url, p.status from identity.school_members m
                    join identity.profiles p on p.id = m.profile_id
                    where m.school_id = ? and m.status = 'active' and m.role in ('principal', 'teacher') and p.status = 'active'
                    order by lower(p.display_name), m.profile_id
                    """)) {
                query.setObject(1, schoolId);
                try (ResultSet rows = query.executeQuery()) {
                    while (rows.next()) {
                        teachers.add(new Member(rows.getObject("profile_id", UUID.class), ClassRules.TEACHER, null, null,
                                rows.getString("display_name"), rows.getString("photo_url"), rows.getString("status"), null));
                    }
                }
            }
            return teachers;
        });
    }

    /** Classes « par niveau atteint » actives (traitement quotidien), par lots. */
    List<UUID> followingClasses(UUID after, int limit) {
        return db.read("list following classes", connection -> {
            List<UUID> ids = new ArrayList<>();
            try (PreparedStatement query = connection.prepareStatement("""
                    select id from identity.classes where mode = 'reached' and archived_at is null
                      and (?::uuid is null or id > ?::uuid)
                    order by id limit ?
                    """)) {
                query.setObject(1, after);
                query.setObject(2, after);
                query.setInt(3, limit);
                try (ResultSet rows = query.executeQuery()) {
                    while (rows.next()) ids.add(rows.getObject(1, UUID.class));
                }
            }
            return ids;
        });
    }

    // ---- Changements (session) ----

    /** Contenu d'une classe à créer, contrôlé par {@link ClassResource}. */
    record Draft(String name, String description, String mode, String levelCode, List<UUID> learnerIds,
                 List<UUID> teacherIds, UUID clientId) {}

    /** Classe créée (ou retrouvée pour un clientId rejoué : replay vrai). */
    record Created(UUID id, boolean replay) {}

    /**
     * Création par un professeur : classe de son école s'il en est membre actif (école active), sinon classe personnelle ;
     * élèves et co-professeurs ajoutés ; plafonds (60 élèves, 5 professeurs, 10 classes par élève, 30 par responsable,
     * 200 par école) et nom libre vérifiés sous verrou.
     */
    Created create(Account caller, Draft draft, String requestId) {
        return db.transaction("create class", connection -> {
            UUID existing = byClientId(connection, caller.id(), draft.clientId());
            if (existing != null) return new Created(existing, true);
            SchoolPlace place = place(connection, caller.id());
            UUID schoolId = ClassRules.schoolOfNewClass(place);
            if (schoolId == null && !draft.teacherIds().isEmpty()) throw HttpError.badRequest(ClassRules.NO_CO_TEACHERS);
            if (schoolId != null) lockSchool(connection, schoolId);
            lock(connection, "class-owner:" + caller.id());
            lockName(connection, schoolId == null ? caller.id() : schoolId, draft.name());
            ClassRules.checkOwnerRoom(count(connection, """
                    select count(*) from identity.classes where owner_id = ? and archived_at is null
                    """, caller.id()));
            if (schoolId != null) {
                ClassRules.checkSchoolRoom(count(connection,
                        "select count(*) from identity.classes where school_id = ? and archived_at is null", schoolId));
            }
            if (nameTaken(connection, schoolId == null ? caller.id() : schoolId, draft.name(), null)) {
                throw HttpError.conflict(ClassRules.NAME_TAKEN);
            }
            ClassRules.checkLearnerRoom(draft.learnerIds().size());
            ClassRules.checkTeacherRoom(1 + draft.teacherIds().stream().filter(id -> !id.equals(caller.id())).count());
            Pool pool = pool(connection, schoolId, caller.id());
            Map<UUID, Candidate> eligible = new HashMap<>();
            for (Candidate candidate : pool.learners()) eligible.put(candidate.id(), candidate);
            for (UUID learner : draft.learnerIds()) {
                Candidate candidate = eligible.get(learner);
                if (!ClassRules.eligibleLearner(candidate, schoolId, caller.id())) {
                    throw HttpError.conflict(ClassRules.LEARNER_UNAVAILABLE);
                }
                ClassRules.checkLearnerClasses(candidate.displayName(), pool.classCounts().getOrDefault(learner, 0));
            }
            Set<UUID> schoolTeachers = schoolId == null ? Set.of() : schoolTeacherIds(connection, schoolId);
            for (UUID teacher : draft.teacherIds()) {
                if (!teacher.equals(caller.id()) && !schoolTeachers.contains(teacher)) {
                    throw HttpError.conflict(ClassRules.TEACHER_UNAVAILABLE);
                }
            }
            UUID id = UUID.randomUUID();
            FollowerStore.execute(connection, """
                    insert into identity.classes (id, name, description, school_id, owner_id, mode, level_code, client_id,
                                                  created_by)
                    values (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """, id, draft.name(), draft.description(), schoolId, caller.id(), draft.mode(), draft.levelCode(),
                    draft.clientId(), caller.id());
            Map<String, Object> created = data(id, caller.id());
            created.put("name", draft.name());
            created.put("schoolId", schoolId == null ? null : schoolId.toString());
            created.put("mode", draft.mode());
            created.put("levelCode", draft.levelCode());
            created.put("ownerId", caller.id().toString());
            event(connection, db, "identity.class_created", id, null, created, requestId);
            addMember(connection, db, id, draft.name(), schoolId, caller.id(), ClassRules.TEACHER, caller.id(), requestId);
            for (UUID teacher : draft.teacherIds()) {
                if (teacher.equals(caller.id())) continue;
                addMember(connection, db, id, draft.name(), schoolId, teacher, ClassRules.TEACHER, caller.id(), requestId);
            }
            for (UUID learner : draft.learnerIds()) {
                addMember(connection, db, id, draft.name(), schoolId, learner, ClassRules.LEARNER, caller.id(), requestId);
            }
            return new Created(id, false);
        });
    }

    /** Nom, description, niveau (classe « par objectif ») et responsable demandés (null : inchangés). */
    record Change(String name, String description, String levelCode, UUID ownerId) {}

    /**
     * Modification par un gestionnaire : nom libre (409), niveau refusé pour une classe qui suit ses élèves (409),
     * responsable parmi les professeurs de la classe ou de l'école (il devient professeur de la classe). Événements
     * identity.class_updated { fields } et identity.class_level_changed.
     */
    void update(Account caller, UUID classId, Change change, String requestId) {
        db.transaction("update class", connection -> {
            Roster roster = roster(connection, classId, true);
            ClassRules.requireManage(caller, roster, place(connection, caller.id()));
            ClassRow clazz = roster.clazz();
            if (clazz.archived()) throw HttpError.conflict(ClassRules.ARCHIVED);
            if (change.levelCode() != null && clazz.follows() && !change.levelCode().equals(clazz.levelCode())) {
                throw HttpError.conflict(ClassRules.LEVEL_FOLLOWS);
            }
            List<String> fields = ClassRules.changedFields(clazz, change.name(), change.description(), change.levelCode(),
                    change.ownerId());
            if (fields.isEmpty()) return null;
            UUID scope = clazz.ofSchool() ? clazz.schoolId() : clazz.ownerId();
            String name = change.name() == null ? clazz.name() : change.name();
            if (fields.contains("name")) {
                lockName(connection, scope, name);
                if (nameTaken(connection, scope, name, classId)) throw HttpError.conflict(ClassRules.NAME_TAKEN);
            }
            UUID owner = clazz.ownerId();
            if (fields.contains("ownerId")) {
                owner = change.ownerId();
                Member member = roster.member(owner);
                boolean schoolTeacher = clazz.ofSchool() && schoolTeacherIds(connection, clazz.schoolId()).contains(owner);
                if ((member == null || !member.teacher() || !member.open()) && !schoolTeacher) {
                    throw HttpError.conflict("Le nouveau responsable doit être un professeur de la classe ou de l’école.");
                }
                if (member == null) {
                    ClassRules.checkTeacherRoom(roster.teacherCount() + 1);
                    addMember(connection, db, classId, name, clazz.schoolId(), owner, ClassRules.TEACHER, caller.id(),
                            requestId);
                }
            }
            String level = change.levelCode() == null ? clazz.levelCode() : change.levelCode();
            FollowerStore.execute(connection, """
                    update identity.classes set name = ?, description = ?, level_code = ?, owner_id = ?,
                        level_since = case when level_code = ? then level_since else now() end, updated_at = now()
                    where id = ?
                    """, name, change.description() == null ? clazz.description() : change.description(), level, owner,
                    level, classId);
            List<String> updated = fields.stream().filter(field -> !"levelCode".equals(field)).toList();
            if (!updated.isEmpty()) {
                Map<String, Object> data = data(classId, caller.id());
                data.put("fields", updated);
                data.put("name", name);
                data.put("schoolId", clazz.schoolId() == null ? null : clazz.schoolId().toString());
                if (updated.contains("ownerId")) {
                    data.put("ownerId", owner.toString());
                    data.put("previousOwnerId", clazz.ownerId().toString());
                }
                event(connection, db, "identity.class_updated", classId, null, data, requestId);
            }
            if (fields.contains("levelCode")) levelEvent(connection, db, clazz, name, level, caller.id(), requestId);
            return null;
        });
    }

    /**
     * Ajout d'élèves et de professeurs (idempotent : un membre déjà présent est ignoré) par un gestionnaire ; classe
     * archivée : 409. Plafonds et droits comme à la création.
     */
    void addMembers(Account caller, UUID classId, List<UUID> learnerIds, List<UUID> teacherIds, String requestId) {
        db.transaction("add class members", connection -> {
            Roster roster = roster(connection, classId, true);
            ClassRules.requireManage(caller, roster, place(connection, caller.id()));
            ClassRow clazz = roster.clazz();
            if (clazz.archived()) throw HttpError.conflict(ClassRules.ARCHIVED);
            if (!clazz.ofSchool() && !teacherIds.isEmpty()) throw HttpError.badRequest(ClassRules.NO_CO_TEACHERS);
            List<UUID> newLearners = learnerIds.stream().filter(id -> roster.member(id) == null).toList();
            List<UUID> newTeachers = teacherIds.stream().filter(id -> roster.member(id) == null).toList();
            ClassRules.checkLearnerRoom(roster.learnerCount() + newLearners.size());
            ClassRules.checkTeacherRoom(roster.teacherCount() + newTeachers.size());
            if (!newLearners.isEmpty()) {
                Pool pool = pool(connection, clazz.schoolId(), clazz.ownerId());
                Map<UUID, Candidate> eligible = new HashMap<>();
                for (Candidate candidate : pool.learners()) eligible.put(candidate.id(), candidate);
                for (UUID learner : newLearners) {
                    Candidate candidate = eligible.get(learner);
                    if (!ClassRules.eligibleLearner(candidate, clazz.schoolId(), clazz.ownerId())) {
                        throw HttpError.conflict(ClassRules.LEARNER_UNAVAILABLE);
                    }
                    ClassRules.checkLearnerClasses(candidate.displayName(), pool.classCounts().getOrDefault(learner, 0));
                }
            }
            if (!newTeachers.isEmpty()) {
                Set<UUID> schoolTeachers = schoolTeacherIds(connection, clazz.schoolId());
                for (UUID teacher : newTeachers) {
                    if (!schoolTeachers.contains(teacher)) throw HttpError.conflict(ClassRules.TEACHER_UNAVAILABLE);
                }
            }
            for (UUID teacher : newTeachers) {
                addMember(connection, db, classId, clazz.name(), clazz.schoolId(), teacher, ClassRules.TEACHER, caller.id(),
                        requestId);
            }
            for (UUID learner : newLearners) {
                addMember(connection, db, classId, clazz.name(), clazz.schoolId(), learner, ClassRules.LEARNER, caller.id(),
                        requestId);
            }
            return null;
        });
    }

    /** Retrait d'un membre par un gestionnaire (raison « removed ») ; jamais le responsable (409) ; sans effet s'il est déjà parti. */
    void removeMember(Account caller, UUID classId, UUID memberId, String requestId) {
        db.transaction("remove class member", connection -> {
            Roster roster = roster(connection, classId, true);
            ClassRules.requireManage(caller, roster, place(connection, caller.id()));
            ClassRow clazz = roster.clazz();
            if (memberId.equals(clazz.ownerId())) throw HttpError.conflict(ClassRules.OWNER_STAYS);
            Member member = roster.member(memberId);
            if (member == null) return null;
            removeMember(connection, db, clazz, member.profileId(), member.role(), "removed", caller.id(), requestId);
            return null;
        });
    }

    /** Archivage manuel par un gestionnaire (sans effet si la classe l'est déjà) ; les membres restent. */
    void archive(Account caller, UUID classId, String requestId) {
        db.transaction("archive class", connection -> {
            Roster roster = roster(connection, classId, true);
            ClassRules.requireManage(caller, roster, place(connection, caller.id()));
            if (roster.clazz().archived()) return null;
            archive(connection, db, roster.clazz(), "manual", caller.id(), requestId);
            return null;
        });
    }

    /**
     * Rétablissement d'une classe archivée à la main (ou faute de responsable) : 409 pour une école supprimée ou un
     * responsable effacé, un nom repris entre-temps, ou un plafond dépassé.
     */
    void restore(Account caller, UUID classId, String requestId) {
        db.transaction("restore class", connection -> {
            Roster roster = roster(connection, classId, true);
            ClassRules.requireManage(caller, roster, place(connection, caller.id()));
            ClassRow clazz = roster.clazz();
            if (!clazz.archived()) return null;
            if ("school_deleted".equals(clazz.archiveReason()) || "owner_erased".equals(clazz.archiveReason())
                    || "deleted".equals(clazz.schoolStatus())) {
                throw HttpError.conflict(ClassRules.RESTORE_IMPOSSIBLE);
            }
            UUID scope = clazz.ofSchool() ? clazz.schoolId() : clazz.ownerId();
            lockName(connection, scope, clazz.name());
            if (nameTaken(connection, scope, clazz.name(), classId)) throw HttpError.conflict(ClassRules.NAME_TAKEN);
            ClassRules.checkOwnerRoom(count(connection,
                    "select count(*) from identity.classes where owner_id = ? and archived_at is null", clazz.ownerId()));
            if (clazz.ofSchool()) {
                ClassRules.checkSchoolRoom(count(connection,
                        "select count(*) from identity.classes where school_id = ? and archived_at is null", clazz.schoolId()));
            }
            for (Member learner : roster.learners()) {
                ClassRules.checkLearnerClasses(learner.displayName(), count(connection, ACTIVE_OF, learner.profileId()));
            }
            FollowerStore.execute(connection, """
                    update identity.classes set archived_at = null, archived_by = null, archive_reason = null, updated_at = now()
                    where id = ?
                    """, classId);
            Map<String, Object> data = data(classId, caller.id());
            data.put("className", clazz.name());
            data.put("schoolId", clazz.schoolId() == null ? null : clazz.schoolId().toString());
            event(connection, db, "identity.class_restored", classId, null, data, requestId);
            return null;
        });
    }

    /**
     * Niveau d'une classe « par niveau atteint » recalculé d'après les niveaux en cours de ses élèves (levels : élève →
     * niveau, absent sans parcours en cours) ; vrai si le niveau a changé (événement identity.class_level_changed).
     */
    boolean follow(UUID classId, Map<UUID, String> levels, UUID by, String requestId) {
        return db.transaction("follow class level", connection -> {
            Roster roster = roster(connection, classId, true);
            if (roster == null || !roster.clazz().follows() || roster.clazz().archived()) return false;
            List<String> learnerLevels = new ArrayList<>();
            for (Member learner : roster.learners()) if (learner.open()) learnerLevels.add(levels.get(learner.profileId()));
            String next = ClassRules.majority(learnerLevels, roster.clazz().levelCode());
            if (next.equals(roster.clazz().levelCode())) return false;
            FollowerStore.execute(connection, """
                    update identity.classes set level_code = ?, level_since = now(), updated_at = now() where id = ?
                    """, next, classId);
            levelEvent(connection, db, roster.clazz(), roster.clazz().name(), next, by, requestId);
            return true;
        });
    }

    // ---- Dans la transaction d'un autre magasin (invariants) ----

    /**
     * Le membre qui quitte une école (adhésion close, appelé par SchoolStore.Tx.deleteMember) quitte ses classes de cette
     * école (raison left_school), archivées comprises sauf celles d'une école supprimée ; s'il en était responsable, le
     * principal la reprend (sinon le plus ancien autre professeur de la classe ; sinon elle est archivée, owner_left).
     * Rien pour une demande en attente (jamais membre d'une classe).
     */
    static void leftSchool(Connection connection, Database db, UUID schoolId, UUID profileId, String requestId)
            throws SQLException {
        UUID by = RequestLog.actor();
        List<UUID> classIds = ids(connection, """
                select c.id from identity.classes c
                where c.school_id = ? and coalesce(c.archive_reason, '') <> 'school_deleted'
                  and (c.owner_id = ? or exists (select 1 from identity.class_members m
                                                 where m.class_id = c.id and m.profile_id = ?))
                order by c.id
                """, schoolId, profileId, profileId);
        if (classIds.isEmpty()) return;
        UUID principal = null;
        try (PreparedStatement query = connection.prepareStatement("select principal_id from identity.schools where id = ?")) {
            query.setObject(1, schoolId);
            try (ResultSet rows = query.executeQuery()) {
                if (rows.next()) principal = rows.getObject(1, UUID.class);
            }
        }
        for (UUID classId : classIds) {
            Roster roster = roster(connection, classId, true);
            ClassRow clazz = roster.clazz();
            if (clazz.ownerId().equals(profileId)) handOver(connection, db, roster, principal, profileId, "owner_left", by, requestId);
            Member member = roster.member(profileId);
            if (member != null) removeMember(connection, db, clazz, profileId, member.role(), "left_school", by, requestId);
        }
    }

    /** École supprimée (SchoolStore.Tx.deleteSchool, avant la fin des adhésions) : ses classes sont archivées (school_deleted). */
    static void schoolDeleted(Connection connection, Database db, UUID schoolId, UUID by, String requestId)
            throws SQLException {
        for (UUID classId : ids(connection, """
                select id from identity.classes where school_id = ? and archived_at is null order by id
                """, schoolId)) {
            Roster roster = roster(connection, classId, true);
            archive(connection, db, roster.clazz(), "school_deleted", by, requestId);
        }
        // Une classe déjà archivée à la main ne se rétablira plus.
        FollowerStore.execute(connection, """
                update identity.classes set archive_reason = 'school_deleted', updated_at = now()
                where school_id = ? and archived_at is not null and archive_reason <> 'school_deleted'
                """, schoolId);
    }

    /**
     * Un professeur seul qui crée ou rejoint une école (SchoolStore.Tx.attachLearners, après l'entrée de ses élèves) : ses
     * classes personnelles deviennent classes de l'école (renommées « nom (2) » si le nom est pris) ; un élève de ces
     * classes qui n'est pas élève actif de l'école les quitte (left_school).
     */
    static void joinedSchool(Connection connection, Database db, UUID schoolId, UUID teacherId, UUID by, String requestId)
            throws SQLException {
        Set<UUID> learners = new java.util.HashSet<>(ids(connection, """
                select profile_id from identity.school_members where school_id = ? and status = 'active' and role = 'learner'
                """, schoolId));
        for (UUID classId : ids(connection, """
                select id from identity.classes where owner_id = ? and school_id is null order by created_at, id
                """, teacherId)) {
            Roster roster = roster(connection, classId, true);
            ClassRow clazz = roster.clazz();
            lockName(connection, schoolId, clazz.name());
            String name = clazz.archived() ? clazz.name()
                    : ClassRules.freeName(clazz.name(), candidate -> takenQuietly(connection, schoolId, candidate, classId));
            FollowerStore.execute(connection, """
                    update identity.classes set school_id = ?, name = ?, updated_at = now() where id = ?
                    """, schoolId, name, classId);
            Map<String, Object> data = data(classId, by);
            data.put("fields", name.equals(clazz.name()) ? List.of("schoolId") : List.of("schoolId", "name"));
            data.put("name", name);
            data.put("schoolId", schoolId.toString());
            data.put("reason", "school_joined");
            event(connection, db, "identity.class_updated", classId, null, data, requestId);
            ClassRow moved = roster(connection, classId, false).clazz();
            for (Member learner : roster.learners()) {
                if (!learners.contains(learner.profileId())) {
                    removeMember(connection, db, moved, learner.profileId(), ClassRules.LEARNER, "left_school", by, requestId);
                }
            }
        }
    }

    /**
     * L'élève dont le professeur seul cesse d'être le référent (IdentityStore.assignTeacher) quitte les classes
     * personnelles de ce professeur (raison accompaniment_ended).
     */
    static void followReferent(Connection connection, Database db, UUID learnerId, UUID previousTeacherId, UUID teacherId,
                               UUID by, String requestId) throws SQLException {
        if (previousTeacherId == null || previousTeacherId.equals(teacherId)) return;
        for (UUID classId : ids(connection, """
                select c.id from identity.classes c join identity.class_members m on m.class_id = c.id
                where c.school_id is null and c.owner_id = ? and m.profile_id = ? and m.role = 'learner' order by c.id
                """, previousTeacherId, learnerId)) {
            Roster roster = roster(connection, classId, true);
            removeMember(connection, db, roster.clazz(), learnerId, ClassRules.LEARNER, "accompaniment_ended", by, requestId);
        }
    }

    /**
     * Effacement d'un compte (EVO-049), avant celui de son adhésion à une école : ses adhésions sont effacées (raison
     * account_erased) ; ses classes d'école passent au principal (ou au plus ancien autre professeur de la classe ; sinon
     * archivées) ; ses classes personnelles sont archivées (owner_erased), description vidée. Rejouable.
     */
    static Map<String, Object> erase(Connection connection, Database db, UUID userId, UUID actorId, String requestId)
            throws SQLException {
        Map<String, Object> counts = new LinkedHashMap<>();
        int memberships = 0;
        int archived = 0;
        int handed = 0;
        for (UUID classId : ids(connection, """
                select c.id from identity.classes c
                where c.owner_id = ? or exists (select 1 from identity.class_members m where m.class_id = c.id and m.profile_id = ?)
                order by c.id
                """, userId, userId)) {
            Roster roster = roster(connection, classId, true);
            ClassRow clazz = roster.clazz();
            if (clazz.ownerId().equals(userId)) {
                if (clazz.ofSchool() && !"deleted".equals(clazz.schoolStatus())) {
                    // Principal effacé : le professeur qui reprendra son rôle (le plus ancien) reprend aussi la classe.
                    UUID heir = !userId.equals(clazz.principalId()) ? clazz.principalId() : ids(connection, """
                            select profile_id from identity.school_members
                            where school_id = ? and status = 'active' and role = 'teacher' and profile_id <> ?
                            order by joined_at, profile_id limit 1
                            """, clazz.schoolId(), userId).stream().findFirst().orElse(null);
                    if (handOver(connection, db, roster, heir, userId, "owner_erased", actorId, requestId)) handed++;
                    else archived++;
                } else {
                    if (!clazz.archived()) {
                        archive(connection, db, clazz, "owner_erased", actorId, requestId);
                        archived++;
                    } else {
                        FollowerStore.execute(connection, """
                                update identity.classes set archive_reason = 'owner_erased', updated_at = now()
                                where id = ? and archive_reason <> 'owner_erased'
                                """, classId);
                    }
                    FollowerStore.execute(connection, "update identity.classes set description = '' where id = ?", classId);
                }
            }
            Member member = roster.member(userId);
            if (member != null) {
                removeMember(connection, db, clazz, userId, member.role(), "account_erased", actorId, requestId);
                memberships++;
            }
        }
        counts.put("classMembers", memberships);
        counts.put("classesArchived", archived);
        counts.put("classesHandedOver", handed);
        return counts;
    }

    /** Export personnel : classes du compte (nom, rôle, entrée) et classes dont il est responsable. */
    static List<Map<String, Object>> export(Connection connection, UUID userId) throws SQLException {
        List<Map<String, Object>> list = new ArrayList<>();
        try (PreparedStatement query = connection.prepareStatement("""
                select c.id, c.name, c.mode, c.level_code, c.school_id, c.archived_at, c.owner_id, m.role, m.added_at
                from identity.classes c left join identity.class_members m on m.class_id = c.id and m.profile_id = ?
                where m.profile_id is not null or c.owner_id = ?
                order by c.created_at, c.id
                """)) {
            query.setObject(1, userId);
            query.setObject(2, userId);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) {
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("classId", rows.getObject("id", UUID.class).toString());
                    item.put("name", rows.getString("name"));
                    item.put("mode", rows.getString("mode"));
                    item.put("levelCode", rows.getString("level_code"));
                    item.put("schoolId", Objects.toString(rows.getObject("school_id", UUID.class), null));
                    item.put("role", rows.getString("role"));
                    item.put("owner", userId.equals(rows.getObject("owner_id", UUID.class)));
                    item.put("addedAt", IdentityStore.text(rows.getObject("added_at", OffsetDateTime.class)));
                    item.put("archivedAt", IdentityStore.text(rows.getObject("archived_at", OffsetDateTime.class)));
                    list.add(item);
                }
            }
        }
        return list;
    }

    // ---- Écritures ----

    /** Nouveau membre (sans effet s'il l'est déjà) ; événement identity.class_member_added (avis class_added). */
    static void addMember(Connection connection, Database db, UUID classId, String className, UUID schoolId, UUID profileId,
                          String role, UUID by, String requestId) throws SQLException {
        int inserted = FollowerStore.execute(connection, """
                insert into identity.class_members (class_id, profile_id, role, added_by) values (?, ?, ?, ?)
                on conflict (class_id, profile_id) do nothing
                """, classId, profileId, role, by);
        if (inserted == 0) return;
        Map<String, Object> data = data(classId, by);
        data.put("memberId", profileId.toString());
        data.put("role", role);
        data.put("schoolId", schoolId == null ? null : schoolId.toString());
        data.put("className", className);
        event(connection, db, "identity.class_member_added", classId, ClassRules.LEARNER.equals(role) ? profileId : null,
                data, requestId);
    }

    static void removeMember(Connection connection, Database db, ClassRow clazz, UUID profileId, String role, String reason,
                             UUID by, String requestId) throws SQLException {
        int deleted = FollowerStore.execute(connection,
                "delete from identity.class_members where class_id = ? and profile_id = ?", clazz.id(), profileId);
        if (deleted == 0) return;
        Map<String, Object> data = data(clazz.id(), by);
        data.put("memberId", profileId.toString());
        data.put("role", role);
        data.put("reason", reason);
        data.put("className", clazz.name());
        data.put("schoolId", clazz.schoolId() == null ? null : clazz.schoolId().toString());
        event(connection, db, "identity.class_member_removed", clazz.id(), ClassRules.LEARNER.equals(role) ? profileId : null,
                data, requestId);
    }

    static void archive(Connection connection, Database db, ClassRow clazz, String reason, UUID by, String requestId)
            throws SQLException {
        FollowerStore.execute(connection, """
                update identity.classes set archived_at = now(), archived_by = ?, archive_reason = ?, updated_at = now()
                where id = ? and archived_at is null
                """, by, reason, clazz.id());
        Map<String, Object> data = data(clazz.id(), by);
        data.put("reason", reason);
        data.put("className", clazz.name());
        data.put("schoolId", clazz.schoolId() == null ? null : clazz.schoolId().toString());
        // Destinataires de l'avis class_archived (Suivi ne lit pas la base pour le rédiger).
        data.put("learnerIds", ids(connection, """
                select profile_id from identity.class_members where class_id = ? and role = 'learner' order by profile_id
                """, clazz.id()).stream().map(UUID::toString).toList());
        event(connection, db, "identity.class_archived", clazz.id(), null, data, requestId);
    }

    /**
     * Classe d'école reprise au départ (owner_left) ou à l'effacement (owner_erased) de son responsable : le principal
     * (s'il n'est pas celui qui part), sinon le plus ancien autre professeur de la classe ; le nouveau responsable devient
     * professeur de la classe. Sans successeur, la classe est archivée. Vrai si elle a été confiée.
     */
    static boolean handOver(Connection connection, Database db, Roster roster, UUID principal, UUID leaving, String reason,
                            UUID by, String requestId) throws SQLException {
        ClassRow clazz = roster.clazz();
        UUID heir = principal != null && !principal.equals(leaving) ? principal : null;
        if (heir == null) {
            for (Member member : roster.teachers()) {
                if (!member.profileId().equals(leaving) && member.open()) {
                    heir = member.profileId();
                    break;
                }
            }
        }
        if (heir == null) {
            if (!clazz.archived()) archive(connection, db, clazz, "owner_left".equals(reason) ? "owner_left" : "owner_erased", by,
                    requestId);
            return false;
        }
        if (roster.member(heir) == null) {
            addMember(connection, db, clazz.id(), clazz.name(), clazz.schoolId(), heir, ClassRules.TEACHER, by, requestId);
        }
        FollowerStore.execute(connection, "update identity.classes set owner_id = ?, updated_at = now() where id = ?", heir,
                clazz.id());
        Map<String, Object> data = data(clazz.id(), by);
        data.put("fields", List.of("ownerId"));
        data.put("name", clazz.name());
        data.put("schoolId", clazz.schoolId() == null ? null : clazz.schoolId().toString());
        data.put("ownerId", heir.toString());
        data.put("previousOwnerId", leaving.toString());
        data.put("reason", reason);
        event(connection, db, "identity.class_updated", clazz.id(), null, data, requestId);
        return true;
    }

    private static void levelEvent(Connection connection, Database db, ClassRow clazz, String name, String to, UUID by,
                                   String requestId) throws SQLException {
        Map<String, Object> data = data(clazz.id(), by);
        data.put("from", clazz.levelCode());
        data.put("to", to);
        data.put("mode", clazz.mode());
        data.put("className", name);
        data.put("schoolId", clazz.schoolId() == null ? null : clazz.schoolId().toString());
        // Destinataires de l'avis class_level_changed : membres du moment.
        data.put("memberIds", ids(connection, "select profile_id from identity.class_members where class_id = ? order by profile_id",
                clazz.id()).stream().map(UUID::toString).toList());
        event(connection, db, "identity.class_level_changed", clazz.id(), null, data, requestId);
    }

    static void event(Connection connection, Database db, String type, UUID classId, UUID learnerId, Map<String, Object> data,
                      String requestId) throws SQLException {
        db.record(connection, type, SUBJECT, classId, learnerId, requestId, data);
    }

    private static Map<String, Object> data(UUID classId, UUID by) {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("classId", classId.toString());
        data.put("by", by == null ? null : by.toString());
        return data;
    }

    // ---- Lecture en base ----

    /** École active ou suspendue (non supprimée) dont le compte est membre actif ; NONE sinon. */
    static SchoolPlace place(Connection connection, UUID profileId) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement("""
                select m.school_id, s.name, m.role, s.status from identity.school_members m
                join identity.schools s on s.id = m.school_id
                where m.profile_id = ? and m.status = 'active' and s.deleted_at is null
                """)) {
            query.setObject(1, profileId);
            try (ResultSet rows = query.executeQuery()) {
                if (!rows.next()) return SchoolPlace.NONE;
                return new SchoolPlace(rows.getObject("school_id", UUID.class), rows.getString("name"), rows.getString("role"),
                        "active".equals(rows.getString("status")));
            }
        }
    }

    /** Classe et ses membres, verrouillée (lock) pour un changement ; null si elle n'existe pas. */
    static Roster roster(Connection connection, UUID classId, boolean lock) throws SQLException {
        if (classId == null) return null;
        if (lock) {
            try (PreparedStatement query = connection.prepareStatement(
                    "select id from identity.classes where id = ? for update")) {
                query.setObject(1, classId);
                query.executeQuery().close();
            }
        }
        ClassRow clazz;
        try (PreparedStatement query = connection.prepareStatement(CLASS + " where c.id = ?")) {
            query.setObject(1, classId);
            try (ResultSet rows = query.executeQuery()) {
                if (!rows.next()) return null;
                clazz = classRow(rows);
            }
        }
        List<Member> members = new ArrayList<>();
        try (PreparedStatement query = connection.prepareStatement(MEMBERS)) {
            query.setObject(1, classId);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) {
                    members.add(new Member(rows.getObject("profile_id", UUID.class), rows.getString("role"),
                            rows.getObject("added_by", UUID.class), rows.getObject("added_at", OffsetDateTime.class),
                            rows.getString("display_name"), rows.getString("photo_url"), rows.getString("status"),
                            rows.getObject("teacher_id", UUID.class)));
                }
            }
        }
        return new Roster(clazz, members);
    }

    static Pool pool(Connection connection, UUID schoolId, UUID ownerId) throws SQLException {
        List<Candidate> learners = new ArrayList<>();
        String sql = schoolId != null ? """
                select p.id, p.display_name, p.photo_url, p.teacher_id from identity.school_members m
                join identity.profiles p on p.id = m.profile_id
                where m.school_id = ? and m.status = 'active' and m.role = 'learner' and p.status = 'active'
                order by lower(p.display_name), p.id
                """ : """
                select p.id, p.display_name, p.photo_url, p.teacher_id from identity.profiles p
                where p.teacher_id = ? and p.role = 'learner' and p.status = 'active'
                order by lower(p.display_name), p.id
                """;
        try (PreparedStatement query = connection.prepareStatement(sql)) {
            query.setObject(1, schoolId != null ? schoolId : ownerId);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) {
                    learners.add(new Candidate(rows.getObject("id", UUID.class), rows.getString("display_name"),
                            rows.getString("photo_url"), rows.getObject("teacher_id", UUID.class), schoolId != null));
                }
            }
        }
        Map<UUID, Integer> counts = new HashMap<>();
        if (!learners.isEmpty()) {
            try (PreparedStatement query = connection.prepareStatement("""
                    select m.profile_id, count(*) from identity.class_members m
                    join identity.classes c on c.id = m.class_id
                    left join identity.schools s on s.id = c.school_id
                    where m.profile_id = any(?) and c.archived_at is null
                      and (c.school_id is null or (s.status = 'active' and s.deleted_at is null))
                    group by m.profile_id
                    """)) {
                query.setArray(1, connection.createArrayOf("uuid", learners.stream().map(Candidate::id).toArray()));
                try (ResultSet rows = query.executeQuery()) {
                    while (rows.next()) counts.put(rows.getObject(1, UUID.class), rows.getInt(2));
                }
            }
        }
        return new Pool(learners, counts);
    }

    private static Set<UUID> schoolTeacherIds(Connection connection, UUID schoolId) throws SQLException {
        if (schoolId == null) return Set.of();
        return new LinkedHashSet<>(ids(connection, """
                select m.profile_id from identity.school_members m join identity.profiles p on p.id = m.profile_id
                where m.school_id = ? and m.status = 'active' and m.role in ('principal', 'teacher') and p.status = 'active'
                """, schoolId));
    }

    private static UUID byClientId(Connection connection, UUID creator, UUID clientId) throws SQLException {
        if (clientId == null) return null;
        try (PreparedStatement query = connection.prepareStatement(
                "select id from identity.classes where created_by = ? and client_id = ?")) {
            query.setObject(1, creator);
            query.setObject(2, clientId);
            try (ResultSet rows = query.executeQuery()) {
                return rows.next() ? rows.getObject(1, UUID.class) : null;
            }
        }
    }

    /** Nom déjà porté par une autre classe active du même périmètre (école, ou professeur seul), sans casse. */
    static boolean nameTaken(Connection connection, UUID scope, String name, UUID except) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement("""
                select 1 from identity.classes
                where coalesce(school_id, owner_id) = ? and lower(btrim(name)) = lower(btrim(?)) and archived_at is null
                  and (?::uuid is null or id <> ?::uuid)
                """)) {
            query.setObject(1, scope);
            query.setString(2, name);
            query.setObject(3, except);
            query.setObject(4, except);
            try (ResultSet rows = query.executeQuery()) {
                return rows.next();
            }
        }
    }

    private static boolean takenQuietly(Connection connection, UUID scope, String name, UUID except) {
        try {
            return nameTaken(connection, scope, name, except);
        } catch (SQLException error) {
            LOG.warnf("Class name check failed (SQLSTATE %s)", error.getSQLState());
            return true;
        }
    }

    private static void lockName(Connection connection, UUID scope, String name) throws SQLException {
        lock(connection, "class-name:" + scope + ":" + name.toLowerCase(java.util.Locale.ROOT));
    }

    private static void lock(Connection connection, String key) throws SQLException {
        try (PreparedStatement lock = connection.prepareStatement("select pg_advisory_xact_lock(hashtextextended(?, 0))")) {
            lock.setString(1, key);
            lock.execute();
        }
    }

    private static void lockSchool(Connection connection, UUID schoolId) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement("select id from identity.schools where id = ? for update")) {
            query.setObject(1, schoolId);
            query.executeQuery().close();
        }
    }

    private static int count(Connection connection, String sql, Object... values) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement(sql)) {
            FollowerStore.bind(query, values);
            try (ResultSet rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    static List<UUID> ids(Connection connection, String sql, Object... values) throws SQLException {
        List<UUID> ids = new ArrayList<>();
        try (PreparedStatement query = connection.prepareStatement(sql)) {
            FollowerStore.bind(query, values);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) ids.add(rows.getObject(1, UUID.class));
            }
        }
        return ids;
    }

    static ClassRow classRow(ResultSet rows) throws SQLException {
        return new ClassRow(rows.getObject("id", UUID.class), rows.getString("name"), rows.getString("description"),
                rows.getObject("school_id", UUID.class), rows.getString("school_name"), rows.getString("school_status"),
                rows.getObject("principal_id", UUID.class), rows.getObject("owner_id", UUID.class),
                rows.getString("owner_name"), rows.getString("mode"), rows.getString("level_code"),
                rows.getObject("level_since", OffsetDateTime.class), rows.getString("language_id"),
                rows.getObject("archived_at", OffsetDateTime.class), rows.getString("archive_reason"),
                rows.getObject("created_by", UUID.class), rows.getObject("created_at", OffsetDateTime.class),
                rows.getObject("updated_at", OffsetDateTime.class));
    }

    /** Identifiants des élèves (comptes ouverts) d'une liste de classes, pour lire leurs niveaux en un appel. */
    Map<UUID, List<UUID>> learnersOf(Collection<UUID> classIds) {
        if (classIds.isEmpty()) return Map.of();
        return db.read("read class learners", connection -> {
            Map<UUID, List<UUID>> found = new LinkedHashMap<>();
            try (PreparedStatement query = connection.prepareStatement("""
                    select m.class_id, m.profile_id from identity.class_members m join identity.profiles p on p.id = m.profile_id
                    where m.class_id = any(?) and m.role = 'learner' and p.status = 'active' order by m.class_id, m.profile_id
                    """)) {
                query.setArray(1, connection.createArrayOf("uuid", classIds.toArray()));
                try (ResultSet rows = query.executeQuery()) {
                    while (rows.next()) {
                        found.computeIfAbsent(rows.getObject(1, UUID.class), id -> new ArrayList<>())
                                .add(rows.getObject(2, UUID.class));
                    }
                }
            }
            return found;
        });
    }
}

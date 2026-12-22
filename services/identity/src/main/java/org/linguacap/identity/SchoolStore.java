package org.linguacap.identity;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.WebApplicationException;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Savepoint;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;
import org.linguacap.identity.AdminSchoolResource.AdminSchool;
import org.linguacap.identity.SchoolResource.SchoolCard;
import org.linguacap.identity.SchoolResource.SchoolCodeView;
import org.linguacap.identity.SchoolResource.SchoolPerson;
import org.linguacap.identity.SchoolRules.Intent;
import org.linguacap.identity.SchoolRules.Member;
import org.linguacap.identity.SchoolRules.Membership;
import org.linguacap.identity.SchoolRules.Roster;
import org.linguacap.identity.SchoolRules.School;
import org.linguacap.identity.SchoolRules.Settings;

/**
 * Écoles et adhésions du schéma identity (EVO-098). Chaque changement verrouille d'abord la ligne de l'école, puis les
 * comptes concernés, et émet ses événements identity.school_* (sujet « school », data.by : auteur) dans la même
 * transaction ; un changement de référent passe par {@link IdentityStore#assignTeacher} (source « school »). Une
 * adhésion close est effacée. Les règles sont celles de {@link SchoolRules}.
 */
@ApplicationScoped
class SchoolStore {
    private static final Logger LOG = Logger.getLogger(SchoolStore.class);
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final String SCHOOL = """
            select s.id, s.name, s.description, s.principal_id, s.status, s.invite_code, s.learner_approval,
                   s.code_enabled, s.wall_enabled, s.peer_messages, s.ranking_enabled, s.listed, s.created_at,
                   s.updated_at, s.created_by, s.suspended_at, s.suspension_reason, s.deleted_at, s.deletion_reason,
                   s.color, s.logo_url
            from identity.schools s
            """;
    private static final String MEMBERS = """
            select m.profile_id, m.role, m.status, m.requested_at, m.joined_at, m.decided_by, m.message,
                   p.display_name, p.photo_url, p.status as account_status, p.teacher_id
            from identity.school_members m
            join identity.profiles p on p.id = m.profile_id
            where m.school_id = ?
            order by case m.role when 'principal' then 0 when 'teacher' then 1 else 2 end, p.display_name, m.profile_id
            """;
    /** Adhésion d'un compte (une école supprimée n'a plus de membre). */
    private static final String MEMBERSHIP = """
            select m.school_id, s.name, s.status, m.role, m.status as member_status, s.color, s.logo_url
            from identity.school_members m
            join identity.schools s on s.id = m.school_id
            where m.profile_id = ? and s.deleted_at is null
            """;
    /** Comptes ouverts parmi les membres actifs d'une école (s), par rôle. */
    private static final String COUNTS = """
            (select count(*) from identity.school_members m join identity.profiles p on p.id = m.profile_id
             where m.school_id = s.id and m.status = 'active' and m.role in ('principal', 'teacher')
               and p.status = 'active') as teachers,
            (select count(*) from identity.school_members m join identity.profiles p on p.id = m.profile_id
             where m.school_id = s.id and m.status = 'active' and m.role = 'learner' and p.status = 'active') as learners,
            (select count(*) from identity.school_members m where m.school_id = s.id and m.status = 'pending') as pending
            """;

    @Inject Database db;
    @Inject IdentityStore identities;

    /**
     * Accès d'un professeur à un élève par l'école : sameSchool (membres actifs de la même école active) ;
     * learnerSchoolId : école active dont l'élève est membre actif, ou null.
     */
    record Context(boolean sameSchool, UUID learnerSchoolId) {
        static final Context NONE = new Context(false, null);
    }

    /**
     * Condition SQL : le professeur (expression teacher) et l'élève (expression learner) sont membres actifs de la même
     * école active ; seul cet accès élargi s'ajoute au référent (§2).
     */
    static String sameSchool(String teacher, String learner) {
        return """
                exists (select 1 from identity.school_members t
                        join identity.school_members l on l.school_id = t.school_id
                        join identity.schools s on s.id = t.school_id
                        where t.profile_id = %s and t.status = 'active' and t.role in ('principal', 'teacher')
                          and l.profile_id = %s and l.status = 'active' and l.role = 'learner'
                          and s.status = 'active' and s.deleted_at is null)""".formatted(teacher, learner);
    }

    /** Expression SQL : école active dont le compte (expression profile) est membre actif avec ces rôles, ou null. */
    static String activeSchoolOf(String profile, String roles) {
        return """
                (select m.school_id from identity.school_members m join identity.schools s on s.id = m.school_id
                 where m.profile_id = %s and m.status = 'active' and m.role in (%s)
                   and s.status = 'active' and s.deleted_at is null)""".formatted(profile, roles);
    }

    // ---- Lectures ----

    Membership membership(UUID profileId) {
        return db.read("read school membership", connection -> membership(connection, profileId));
    }

    Roster roster(UUID schoolId) {
        return db.read("read school", connection -> roster(connection, schoolId, false));
    }

    Context context(UUID callerId, UUID learnerId) {
        return db.read("read school access", connection -> {
            try (PreparedStatement query = connection.prepareStatement("select "
                    + activeSchoolOf("?", "'learner'") + " as learner_school, "
                    + activeSchoolOf("?", "'principal', 'teacher'") + " as caller_school")) {
                query.setObject(1, learnerId);
                query.setObject(2, callerId);
                try (ResultSet rows = query.executeQuery()) {
                    rows.next();
                    UUID learnerSchool = rows.getObject("learner_school", UUID.class);
                    UUID callerSchool = rows.getObject("caller_school", UUID.class);
                    return new Context(learnerSchool != null && learnerSchool.equals(callerSchool), learnerSchool);
                }
            }
        });
    }

    /** Écoles actives et listées dont le nom contient le texte (casse ignorée), celles qui commencent par lui d'abord. */
    List<SchoolCard> search(String query) {
        return db.read("search schools", connection -> {
            try (PreparedStatement statement = connection.prepareStatement("select s.id, s.name, s.description, s.color, s.logo_url, "
                    + COUNTS + " from identity.schools s "
                    + "where s.deleted_at is null and s.status = 'active' and s.listed "
                    + "and position(lower(?) in lower(s.name)) > 0 "
                    + "order by position(lower(?) in lower(s.name)) = 1 desc, lower(s.name), s.id limit ?")) {
                statement.setString(1, query);
                statement.setString(2, query);
                statement.setInt(3, SchoolRules.SEARCH_LIMIT);
                try (ResultSet rows = statement.executeQuery()) {
                    List<SchoolCard> cards = new ArrayList<>();
                    while (rows.next()) {
                        cards.add(new SchoolCard(rows.getObject("id", UUID.class), rows.getString("name"),
                                rows.getString("description"), rows.getString("color"), logo(rows.getString("logo_url")),
                                rows.getInt("teachers"), rows.getInt("learners")));
                    }
                    return cards;
                }
            }
        });
    }

    /** École active d'un code d'invitation actif (inscription sans session), ou null. */
    SchoolCodeView publicCode(String code) {
        if (code == null) return null;
        return db.read("read school code", connection -> {
            try (PreparedStatement query = connection.prepareStatement("""
                    select id, name from identity.schools
                    where invite_code = ? and deleted_at is null and status = 'active'
                    """)) {
                query.setString(1, code);
                try (ResultSet rows = query.executeQuery()) {
                    return rows.next() ? new SchoolCodeView(rows.getObject("id", UUID.class), rows.getString("name")) : null;
                }
            }
        });
    }

    /**
     * Contrôle en base d'une intention d'école à l'inscription (409 explicites) : nom libre (create), école existante
     * et active (join, code), listée dans la recherche (join, EVO-105). Renvoie l'intention avec l'école du code.
     */
    Intent checkIntent(Intent intent) {
        if (intent == null) return null;
        return db.read("check school intent", connection -> {
            switch (intent.action()) {
                case "create" -> {
                    if (nameTaken(connection, intent.name(), null)) throw HttpError.conflict(SchoolRules.NAME_TAKEN);
                    return intent;
                }
                case "join" -> {
                    School school = school(connection, "s.id = ?", intent.schoolId());
                    if (school == null || school.deleted()) throw HttpError.conflict("Cette école n’existe plus.");
                    if (school.suspended()) throw HttpError.conflict(SchoolRules.SUSPENDED);
                    // EVO-105 : une école retirée de la recherche se rejoint par son code ou par invitation.
                    if (!school.settings().listed()) throw HttpError.conflict(SchoolRules.NOT_LISTED);
                    return intent;
                }
                default -> {
                    School school = school(connection, "s.invite_code = ? and s.deleted_at is null", intent.code());
                    if (school == null) {
                        throw HttpError.conflict("Ce code d’école est inconnu : vérifiez-le ou inscrivez-vous sans école.");
                    }
                    if (school.suspended()) throw HttpError.conflict(SchoolRules.SUSPENDED);
                    return intent.withSchool(school.id());
                }
            }
        });
    }

    /** Le professeur est membre actif (professeur ou principal) de cette école active. */
    boolean teachesIn(UUID teacherId, UUID schoolId) {
        return db.read("check school teacher", connection -> {
            try (PreparedStatement query = connection.prepareStatement("""
                    select 1 from identity.school_members m join identity.schools s on s.id = m.school_id
                    where m.school_id = ? and m.profile_id = ? and m.status = 'active'
                      and m.role in ('principal', 'teacher') and s.status = 'active' and s.deleted_at is null
                    """)) {
                query.setObject(1, schoolId);
                query.setObject(2, teacherId);
                try (ResultSet rows = query.executeQuery()) {
                    return rows.next();
                }
            }
        });
    }

    /** Liste de l'administration : actives et suspendues par défaut, ou un état (deleted compris), 500 au plus. */
    List<AdminSchool> adminList(String query, String status) {
        String where = status == null ? "s.deleted_at is null"
                : "deleted".equals(status) ? "s.deleted_at is not null" : "s.deleted_at is null and s.status = ?";
        return db.read("list schools", connection -> {
            try (PreparedStatement statement = connection.prepareStatement("""
                    select s.id, s.name, s.color, s.logo_url, s.status, s.listed, s.deleted_at, s.created_at, s.principal_id,
                           pp.display_name as principal_name, pp.photo_url as principal_photo, %s
                    from identity.schools s left join identity.profiles pp on pp.id = s.principal_id
                    where %s %s
                    order by lower(s.name), s.id limit 500
                    """.formatted(COUNTS, where, query == null ? "" : "and position(lower(?) in lower(s.name)) > 0"))) {
                int index = 1;
                if (status != null && !"deleted".equals(status)) statement.setString(index++, status);
                if (query != null) statement.setString(index, query);
                try (ResultSet rows = statement.executeQuery()) {
                    List<AdminSchool> list = new ArrayList<>();
                    while (rows.next()) {
                        UUID principal = rows.getObject("principal_id", UUID.class);
                        list.add(new AdminSchool(rows.getObject("id", UUID.class), rows.getString("name"),
                                rows.getString("color"), logo(rows.getString("logo_url")),
                                rows.getObject("deleted_at") != null ? "deleted" : rows.getString("status"),
                                rows.getBoolean("listed"), principal == null ? null : new SchoolPerson(principal,
                                rows.getString("principal_name"), rows.getString("principal_photo")),
                                rows.getInt("teachers"), rows.getInt("learners"), rows.getInt("pending"),
                                IdentityStore.text(rows.getObject("created_at", OffsetDateTime.class))));
                    }
                    return list;
                }
            }
        });
    }

    // ---- Changements (session) ----

    /** Création par un professeur sans école, qui en devient le principal ; renvoie l'école. */
    UUID create(Account caller, String name, String description, String requestId) {
        return db.transaction("create school", connection -> {
            Tx tx = new Tx(connection, db, identities, requestId);
            Account fresh = tx.lockAccount(caller.id());
            SchoolRules.checkCreate(fresh, membership(connection, caller.id()));
            return tx.createSchool(fresh, name, description, caller.id());
        });
    }

    /** Demande d'adhésion d'un élève ou d'un professeur (message de 300 caractères au plus). */
    void request(Account caller, UUID schoolId, String message, String requestId) {
        db.transaction("request school membership", connection -> {
            Tx tx = new Tx(connection, db, identities, requestId);
            Roster roster = roster(connection, schoolId, true);
            Account fresh = tx.lockAccount(caller.id());
            SchoolRules.checkRequest(fresh, membership(connection, caller.id()), roster);
            tx.requestMembership(fresh, roster, message, caller.id());
            return null;
        });
    }

    /** Entrée d'un élève par le code d'invitation ; renvoie l'école. */
    UUID joinByCode(Account caller, String code, String requestId) {
        return db.transaction("join school by code", connection -> {
            Tx tx = new Tx(connection, db, identities, requestId);
            UUID schoolId = code == null ? null : schoolIdByCode(connection, code);
            Roster roster = schoolId == null ? null : roster(connection, schoolId, true);
            Account fresh = tx.lockAccount(caller.id());
            Membership current = membership(connection, caller.id());
            SchoolRules.checkJoinByCode(fresh, current, roster);
            tx.enterAsLearner(roster, fresh, current, "code", null, caller.id());
            return schoolId;
        });
    }

    /** Retrait de sa demande en attente (404 sans demande). */
    void cancel(Account caller, String requestId) {
        db.transaction("cancel school request", connection -> {
            Membership current = membership(connection, caller.id());
            if (current == null || !current.pending()) throw HttpError.notFound("Vous n’avez aucune demande en attente.");
            roster(connection, current.schoolId(), true);
            FollowerStore.execute(connection, """
                    delete from identity.school_members where school_id = ? and profile_id = ? and status = 'pending'
                    """, current.schoolId(), caller.id());
            return null;
        });
    }

    /**
     * Acceptation d'une demande : l'adhésion devient active ; un élève reçoit pour référent le professeur qui accepte
     * (s'il n'en avait pas) ; message facultatif porté par l'événement.
     */
    void accept(Account caller, UUID schoolId, UUID memberId, String message, String requestId) {
        db.transaction("accept school request", connection -> {
            Tx tx = new Tx(connection, db, identities, requestId);
            Roster roster = roster(connection, schoolId, true);
            Member request = SchoolRules.checkDecide(caller, roster, memberId);
            Account account = tx.lockAccount(memberId);
            if (account == null || account.erased() || !account.is(request.role())) {
                throw HttpError.conflict("Ce compte n’est plus disponible.");
            }
            UUID referent = "learner".equals(request.role())
                    ? SchoolRules.referentOnEntry(account.teacherId(), roster, caller.id()) : null;
            tx.activate(schoolId, memberId, caller.id());
            Map<String, Object> data = data(schoolId, caller.id());
            data.put("memberId", memberId.toString());
            data.put("role", request.role());
            data.put("via", "request");
            if (!message.isEmpty()) data.put("message", message);
            tx.event("identity.school_member_joined", schoolId, learnerOf(request.role(), memberId), data);
            if (referent != null) tx.assignReferent(memberId, referent, caller.id());
            // Professeur accepté : ses élèves entrent avec lui (EVO-103).
            if ("teacher".equals(request.role())) tx.attachLearners(roster.school(), memberId, caller.id());
            return null;
        });
    }

    /**
     * Retrait d'un membre par l'administration (EVO-104, droit « schools.manage ») : mêmes suites que le retrait par le
     * principal (raison « removed »), motif interne porté par l'événement (note) ; jamais le principal.
     */
    void adminRemove(Account admin, UUID schoolId, UUID memberId, String note, String requestId) {
        db.transaction("remove school member (administration)", connection -> {
            Tx tx = new Tx(connection, db, identities, requestId);
            Roster roster = roster(connection, schoolId, true);
            Member target = SchoolRules.checkAdminRemove(roster, memberId);
            tx.memberLeft(roster, target, "removed", admin.id(), note);
            return null;
        });
    }

    /**
     * Aperçu avant de rejoindre ou de créer une école (EVO-103) : élèves dont le professeur est le référent (ils
     * entreront avec lui) et demandes de suivi de l'annuaire en attente (leurs élèves entreront s'il les accepte).
     */
    SchoolResource.JoinImpact joinImpact(UUID teacherId) {
        return db.read("read school join impact", connection -> {
            try (PreparedStatement query = connection.prepareStatement("""
                    select (select count(*) from identity.profiles l
                            where l.teacher_id = ? and l.role = 'learner' and l.status <> 'erased') as learners,
                           (select count(*) from identity.teacher_requests r
                            where r.teacher_id = ? and r.status = 'pending' and r.expires_at > now()) as pending
                    """)) {
                query.setObject(1, teacherId);
                query.setObject(2, teacherId);
                try (ResultSet rows = query.executeQuery()) {
                    rows.next();
                    return new SchoolResource.JoinImpact(rows.getInt("learners"), rows.getInt("pending"));
                }
            }
        });
    }

    /** Refus d'une demande : effacée ; message facultatif porté par l'événement. */
    void refuse(Account caller, UUID schoolId, UUID memberId, String message, String requestId) {
        db.transaction("refuse school request", connection -> {
            Tx tx = new Tx(connection, db, identities, requestId);
            Roster roster = roster(connection, schoolId, true);
            Member request = SchoolRules.checkDecide(caller, roster, memberId);
            tx.deleteMember(schoolId, memberId);
            Map<String, Object> data = data(schoolId, caller.id());
            data.put("memberId", memberId.toString());
            if (!message.isEmpty()) data.put("message", message);
            tx.event("identity.school_request_refused", schoolId, learnerOf(request.role(), memberId), data);
            return null;
        });
    }

    /** Retrait d'un membre par le principal (raison « removed »). */
    void remove(Account caller, UUID schoolId, UUID memberId, String requestId) {
        db.transaction("remove school member", connection -> {
            Tx tx = new Tx(connection, db, identities, requestId);
            Roster roster = roster(connection, schoolId, true);
            Member target = SchoolRules.checkRemove(caller, roster, memberId);
            tx.memberLeft(roster, target, "removed", caller.id());
            return null;
        });
    }

    /** Départ d'un membre ; le principal seul professeur supprime l'école. Renvoie vrai si l'école est supprimée. */
    boolean leave(Account caller, UUID schoolId, String requestId) {
        return db.transaction("leave school", connection -> {
            Tx tx = new Tx(connection, db, identities, requestId);
            Roster roster = roster(connection, schoolId, true);
            boolean deleteSchool = SchoolRules.checkLeave(caller, roster);
            if (deleteSchool) {
                tx.deleteSchool(roster, caller.id(), "", caller.id(), false);
            } else {
                tx.memberLeft(roster, roster.member(caller.id()), "left", caller.id());
            }
            return deleteSchool;
        });
    }

    /**
     * Nom, description et couleur (null : inchangés), par le principal (école active) ou l'administration (école non
     * supprimée) ; nom libre parmi les écoles non supprimées (409). Événement identity.school_updated { name, color }.
     */
    void update(Account caller, UUID schoolId, SchoolResource.Change change, boolean admin, String requestId) {
        db.transaction("update school", connection -> {
            Tx tx = new Tx(connection, db, identities, requestId);
            Roster roster = roster(connection, schoolId, true);
            if (admin) {
                requireNotDeleted(roster);
            } else {
                SchoolRules.checkOpen(roster == null ? null : roster.school());
                SchoolRules.requirePrincipal(caller, roster);
            }
            School school = roster.school();
            String nextName = change.name() == null ? school.name() : change.name();
            String nextDescription = change.description() == null ? school.description() : change.description();
            String nextColor = change.color() == null ? school.color() : change.color();
            if (nextName.equals(school.name()) && nextDescription.equals(school.description())
                    && nextColor.equals(school.color())) {
                return null;
            }
            if (!nextName.equalsIgnoreCase(school.name())) {
                tx.lockName(nextName);
                if (nameTaken(connection, nextName, schoolId)) throw HttpError.conflict(SchoolRules.NAME_TAKEN);
            }
            FollowerStore.execute(connection, """
                    update identity.schools set name = ?, description = ?, color = ?, updated_at = now() where id = ?
                    """, nextName, nextDescription, nextColor, schoolId);
            Map<String, Object> data = data(schoolId, caller.id());
            data.put("name", nextName);
            data.put("color", nextColor);
            tx.event("identity.school_updated", schoolId, null, data);
            return null;
        });
    }

    /**
     * Logo : contrôle avant l'appel à Médias (principal d'une école active, ou administration pour une école non
     * supprimée, qui ne peut que le retirer).
     */
    void checkLogo(Account caller, UUID schoolId, boolean admin) {
        db.read("check school logo", connection -> {
            Roster roster = roster(connection, schoolId, false);
            if (admin) {
                requireNotDeleted(roster);
            } else {
                SchoolRules.checkOpen(roster == null ? null : roster.school());
                SchoolRules.requirePrincipal(caller, roster);
            }
            return null;
        });
    }

    /** Logo posé ou retiré (adresse publique donnée par Médias) ; événement identity.school_updated { logo }. */
    void setLogo(Account caller, UUID schoolId, String url, boolean admin, String requestId) {
        db.transaction("set school logo", connection -> {
            Tx tx = new Tx(connection, db, identities, requestId);
            Roster roster = roster(connection, schoolId, true);
            if (admin) {
                requireNotDeleted(roster);
            } else {
                SchoolRules.checkOpen(roster == null ? null : roster.school());
                SchoolRules.requirePrincipal(caller, roster);
            }
            FollowerStore.execute(connection, "update identity.schools set logo_url = ?, updated_at = now() where id = ?",
                    url, schoolId);
            Map<String, Object> data = data(schoolId, caller.id());
            data.put("name", roster.school().name());
            data.put("logo", url == null ? "removed" : "set");
            tx.event("identity.school_updated", schoolId, null, data);
            return null;
        });
    }

    /** Réglages (principal) : désactiver le code l'efface, le réactiver en crée un nouveau. */
    void settings(Account caller, UUID schoolId, SchoolRules.SettingsChange change, String requestId) {
        db.transaction("update school settings", connection -> {
            Tx tx = new Tx(connection, db, identities, requestId);
            Roster roster = roster(connection, schoolId, true);
            SchoolRules.checkOpen(roster == null ? null : roster.school());
            SchoolRules.requirePrincipal(caller, roster);
            Settings current = roster.school().settings();
            Settings next = current.with(change);
            if (next.equals(current)) return null;
            String code = !next.codeEnabled() ? null
                    : current.codeEnabled() ? roster.school().inviteCode() : tx.uniqueCode();
            FollowerStore.execute(connection, """
                    update identity.schools
                    set learner_approval = ?, code_enabled = ?, wall_enabled = ?, peer_messages = ?, ranking_enabled = ?,
                        listed = ?, invite_code = ?, updated_at = now()
                    where id = ?
                    """, next.learnerApproval(), next.codeEnabled(), next.wallEnabled(), next.peerMessages(),
                    next.rankingEnabled(), next.listed(), code, schoolId);
            Map<String, Object> data = data(schoolId, caller.id());
            data.putAll(next.data());
            tx.event("identity.school_settings_changed", schoolId, null, data);
            return null;
        });
    }

    /** Nouveau code d'invitation (principal) ; 409 quand le code est désactivé. */
    void renewCode(Account caller, UUID schoolId, String requestId) {
        db.transaction("renew school code", connection -> {
            Tx tx = new Tx(connection, db, identities, requestId);
            Roster roster = roster(connection, schoolId, true);
            SchoolRules.checkOpen(roster == null ? null : roster.school());
            SchoolRules.requirePrincipal(caller, roster);
            if (!roster.school().settings().codeEnabled()) {
                throw HttpError.conflict("Activez d’abord le code d’invitation dans les réglages de l’école.");
            }
            FollowerStore.execute(connection, "update identity.schools set invite_code = ?, updated_at = now() where id = ?",
                    tx.uniqueCode(), schoolId);
            Map<String, Object> data = data(schoolId, caller.id());
            data.putAll(roster.school().settings().data());
            data.put("codeRenewed", true);
            tx.event("identity.school_settings_changed", schoolId, null, data);
            return null;
        });
    }

    /** Transmission du rôle de principal à un professeur actif de l'école (principal, ou administration). */
    void changePrincipal(Account caller, UUID schoolId, UUID memberId, boolean admin, String requestId) {
        db.transaction("change school principal", connection -> {
            Tx tx = new Tx(connection, db, identities, requestId);
            Roster roster = roster(connection, schoolId, true);
            Member target = SchoolRules.checkPrincipalChange(caller, roster, memberId, admin);
            tx.promote(roster, target, caller.id());
            return null;
        });
    }

    /** Référent d'un élève de l'école changé par le principal (identity.teacher_assigned, source « school »). */
    void changeReferent(Account caller, UUID schoolId, UUID learnerId, UUID teacherId, String requestId) {
        db.transaction("change school referent", connection -> {
            Tx tx = new Tx(connection, db, identities, requestId);
            Roster roster = roster(connection, schoolId, true);
            SchoolRules.checkReferentChange(caller, roster, learnerId, teacherId);
            Account learner = identities.lockOrNull(connection, learnerId);
            CertificateStore.requireAcceptsNewLearners(connection, teacherId, learner == null ? null : learner.teacherId(),
                    caller.id().equals(teacherId));
            tx.assignReferent(learnerId, teacherId, caller.id());
            return null;
        });
    }

    // ---- Changements (administration) ----

    void suspend(Account admin, UUID schoolId, String reason, String requestId) {
        db.transaction("suspend school", connection -> {
            Tx tx = new Tx(connection, db, identities, requestId);
            Roster roster = roster(connection, schoolId, true);
            requireNotDeleted(roster);
            if (roster.school().suspended()) throw HttpError.conflict("Cette école est déjà suspendue.");
            FollowerStore.execute(connection, """
                    update identity.schools
                    set status = 'suspended', suspended_at = now(), suspended_by = ?, suspension_reason = ?, updated_at = now()
                    where id = ?
                    """, admin.id(), reason, schoolId);
            tx.event("identity.school_suspended", schoolId, null, data(schoolId, admin.id()));
            return null;
        });
    }

    void reactivate(Account admin, UUID schoolId, String requestId) {
        db.transaction("reactivate school", connection -> {
            Tx tx = new Tx(connection, db, identities, requestId);
            Roster roster = roster(connection, schoolId, true);
            requireNotDeleted(roster);
            if (!roster.school().suspended()) throw HttpError.conflict("Cette école n’est pas suspendue.");
            FollowerStore.execute(connection, """
                    update identity.schools
                    set status = 'active', suspended_at = null, suspended_by = null, suspension_reason = '', updated_at = now()
                    where id = ?
                    """, schoolId);
            tx.event("identity.school_reactivated", schoolId, null, data(schoolId, admin.id()));
            return null;
        });
    }

    /** Suppression par l'administration : adhésions closes (school_deleted), élèves gardant leur référent, comptes intacts. */
    void delete(Account admin, UUID schoolId, String reason, String requestId) {
        db.transaction("delete school", connection -> {
            Tx tx = new Tx(connection, db, identities, requestId);
            Roster roster = roster(connection, schoolId, true);
            requireNotDeleted(roster);
            tx.deleteSchool(roster, admin.id(), reason, null, false);
            return null;
        });
    }

    private static void requireNotDeleted(Roster roster) {
        if (roster == null) throw HttpError.notFound(SchoolRules.NOT_FOUND);
        if (roster.school().deleted()) throw HttpError.conflict(SchoolRules.DELETED);
    }

    // ---- Dans la transaction d'un autre magasin ----

    /**
     * Intention d'école d'une inscription, appliquée quand le compte s'ouvre (accès immédiat, inscription terminée par
     * une session, ou validation) : école créée (create), demande d'adhésion (join) ou entrée directe (code, via
     * « signup », référent : le principal). Un échec (école supprimée ou suspendue, nom pris, adhésion déjà faite…)
     * n'empêche jamais l'ouverture du compte : l'intention est abandonnée, son issue notée dans la demande (outcome,
     * reason), sans donnée personnelle dans le journal.
     */
    static void applyIntent(Connection connection, Database db, IdentityStore identities, UUID signupRequestId,
                            UUID userId, String requestId) throws SQLException {
        Intent intent;
        try (PreparedStatement query = connection.prepareStatement("""
                select school_intent::text, school_intent ->> 'outcome' is not null from identity.signup_requests
                where id = ?
                """)) {
            query.setObject(1, signupRequestId);
            try (ResultSet rows = query.executeQuery()) {
                if (!rows.next() || rows.getString(1) == null || rows.getBoolean(2)) return;
                intent = Intent.of(read(rows.getString(1)));
            }
        }
        if (intent == null) return;
        Savepoint savepoint = connection.setSavepoint();
        String reason = null;
        try {
            Tx tx = new Tx(connection, db, identities, requestId);
            Account account = identities.findAccount(connection, userId);
            switch (intent.action()) {
                case "create" -> {
                    SchoolRules.checkCreate(account, membership(connection, userId));
                    tx.createSchool(account, intent.name(), intent.description() == null ? "" : intent.description(), userId);
                }
                case "join" -> {
                    Roster roster = roster(connection, intent.schoolId(), true);
                    SchoolRules.checkRequest(account, membership(connection, userId), roster);
                    tx.requestMembership(account, roster, "", userId);
                }
                default -> {
                    Roster roster = intent.schoolId() == null ? null : roster(connection, intent.schoolId(), true);
                    Membership current = membership(connection, userId);
                    SchoolRules.checkJoinByCode(account, current, roster);
                    tx.enterAsLearner(roster, account, current, "signup", null, userId);
                }
            }
            connection.releaseSavepoint(savepoint);
        } catch (WebApplicationException | SQLException error) {
            connection.rollback(savepoint);
            reason = reason(error);
            LOG.infof("Signup school intent abandoned (%s): %s", intent.action(), reason);
        }
        Map<String, Object> outcome = new LinkedHashMap<>();
        outcome.put("outcome", reason == null ? "applied" : "abandoned");
        if (reason != null) outcome.put("reason", reason);
        FollowerStore.execute(connection, """
                update identity.signup_requests set school_intent = school_intent || ?::jsonb, updated_at = now() where id = ?
                """, write(outcome), signupRequestId);
    }

    /**
     * Élève invité par un professeur de l'école (invitation avec schoolId) : il entre dans l'école à l'activation, via
     * « invitation », son référent restant l'inviteur. Un échec (école supprimée ou suspendue, inviteur parti) n'empêche
     * pas l'activation : l'élève reste l'élève personnel de l'inviteur.
     */
    static void applyInvitation(Connection connection, Database db, IdentityStore identities, UUID schoolId,
                                UUID learnerId, UUID inviterId, String requestId) throws SQLException {
        Savepoint savepoint = connection.setSavepoint();
        try {
            Tx tx = new Tx(connection, db, identities, requestId);
            Roster roster = roster(connection, schoolId, true);
            Account account = identities.findAccount(connection, learnerId);
            SchoolRules.checkOpen(roster == null ? null : roster.school());
            SchoolRules.checkFree(membership(connection, learnerId));
            if (inviterId == null || !roster.teaches(inviterId)) {
                throw HttpError.conflict("L’auteur de l’invitation ne fait plus partie de cette école.");
            }
            tx.enterAsLearner(roster, account, null, "invitation", inviterId, inviterId);
            connection.releaseSavepoint(savepoint);
        } catch (WebApplicationException | SQLException error) {
            connection.rollback(savepoint);
            LOG.infof("Invitation school membership not applied: %s", reason(error));
        }
    }

    /**
     * L'élève suit son référent (EVO-103), après chaque écriture de identity.profiles.teacher_id (rattachement par
     * l'administration, demande de l'annuaire acceptée, fin de l'accompagnement, invitation, validation d'une
     * inscription, changement par l'école) : référent membre actif d'une école non supprimée → l'élève y entre (via
     * « teacher »), quittant son école précédente ou annulant sa demande vers une autre école ; plus de référent (fin de
     * l'accompagnement) ou référent hors de toute école alors que l'ancien référent enseigne dans l'école de l'élève →
     * l'élève quitte son école (accompaniment_ended, referent_changed) ; l'élève qui l'avait rejointe seul y reste.
     * Idempotent : rien quand l'élève est déjà où il doit être. by : auteur porté par les événements.
     */
    static void followReferent(Connection connection, Database db, IdentityStore identities, UUID learnerId,
                               UUID previousTeacherId, UUID teacherId, UUID by, String requestId) throws SQLException {
        Membership current = membership(connection, learnerId);
        TeacherSchool target = teacherId == null ? null : teacherSchool(connection, teacherId);
        TeacherSchool previous = previousTeacherId == null || current == null || !current.active() ? null
                : teacherSchool(connection, previousTeacherId);
        boolean referentWasMember = previous != null && previous.id().equals(current.schoolId());
        SchoolRules.Follow follow = SchoolRules.follow(current, target == null ? null : target.id(), referentWasMember);
        if (follow == SchoolRules.Follow.NONE) return;
        Tx tx = new Tx(connection, db, identities, requestId);
        if (follow == SchoolRules.Follow.LEAVE) {
            tx.leaveWithReferent(learnerId, current, previousTeacherId, SchoolRules.leaveReason(teacherId), by);
        } else {
            tx.joinWithTeacher(learnerId, current, target, teacherId, by);
        }
    }

    /** École non supprimée dont le professeur est membre actif (professeur ou principal) : id, nom, principal. */
    record TeacherSchool(UUID id, String name, UUID principalId) {}

    static TeacherSchool teacherSchool(Connection connection, UUID teacherId) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement("""
                select s.id, s.name, s.principal_id from identity.school_members m
                join identity.schools s on s.id = m.school_id
                where m.profile_id = ? and m.status = 'active' and m.role in ('principal', 'teacher')
                  and s.deleted_at is null
                """)) {
            query.setObject(1, teacherId);
            try (ResultSet rows = query.executeQuery()) {
                return rows.next() ? new TeacherSchool(rows.getObject("id", UUID.class), rows.getString("name"),
                        rows.getObject("principal_id", UUID.class)) : null;
            }
        }
    }

    /**
     * Effacement d'un compte (EVO-049) : son adhésion est effacée (raison account_deleted). Ses élèves de l'école
     * passent au principal (ou au professeur le plus ancien) ; s'il était principal, le rôle passe au professeur actif
     * le plus ancien, sinon l'école est supprimée (description vidée, élèves détachés). Rejouable.
     */
    static Map<String, Object> erase(Connection connection, Database db, IdentityStore identities, UUID userId,
                                     UUID actorId, String requestId) throws SQLException {
        Map<String, Object> counts = new LinkedHashMap<>();
        counts.put("schoolMembers", 0);
        counts.put("schoolsDeleted", 0);
        Membership membership = membership(connection, userId);
        if (membership == null) return counts;
        Tx tx = new Tx(connection, db, identities, requestId);
        Roster roster = roster(connection, membership.schoolId(), true);
        Member member = roster.member(userId);
        counts.put("schoolMembers", 1);
        if (member.pending()) {
            tx.deleteMember(roster.school().id(), userId);
        } else if (member.principal()) {
            Member successor = SchoolRules.successor(roster, userId);
            if (successor == null) {
                tx.deleteSchool(roster, actorId, "", userId, true);
                counts.put("schoolsDeleted", 1);
            } else {
                List<UUID> learners = SchoolRules.learnersOf(roster, userId);
                for (UUID learner : learners) {
                    tx.assignReferent(learner, successor.profileId(), actorId, tx.teacherLeft(roster.school()));
                }
                tx.promote(roster, successor, actorId);
                // Élèves confiés au nouveau principal (avis groupé, EVO-106), comme au départ d'un professeur.
                Map<String, Object> extra = new LinkedHashMap<>();
                extra.put("heirId", successor.profileId().toString());
                extra.put("learners", learners.size());
                extra.put("principalId", successor.profileId().toString());
                extra.put("schoolName", roster.school().name());
                tx.leftEvent(roster.school().id(), member, "account_deleted", actorId, extra);
                tx.deleteMember(roster.school().id(), userId);
            }
        } else {
            tx.memberLeft(roster, member, "account_deleted", actorId);
        }
        return counts;
    }

    /**
     * Professeur qui change de rôle (administration) : son adhésion prend fin (raison removed) ; 409 pour un principal,
     * dont le rôle doit d'abord passer à un autre professeur.
     */
    static void leaveOnRoleChange(Connection connection, Database db, IdentityStore identities, UUID targetId,
                                  UUID callerId, String requestId) throws SQLException {
        Membership membership = membership(connection, targetId);
        if (membership == null) return;
        Tx tx = new Tx(connection, db, identities, requestId);
        Roster roster = roster(connection, membership.schoolId(), true);
        Member member = roster.member(targetId);
        if (member.principal()) {
            throw HttpError.conflict("Ce professeur est principal d’une école : transmettez d’abord ce rôle depuis la "
                    + "fiche de l’école.");
        }
        if (member.pending()) tx.deleteMember(roster.school().id(), targetId);
        else tx.memberLeft(roster, member, "removed", callerId);
    }

    /**
     * Élève devenu professeur (EVO-111, « Devenir professeur ») : son adhésion d'élève prend fin (school_member_left,
     * raison became_teacher, le principal est prévenu) ; une demande d'adhésion en attente est annulée
     * (school_request_cancelled, became_teacher). Rien sans adhésion. À appeler avant la fin de l'accompagnement, pour
     * que la sortie de l'école porte cette raison.
     */
    static void leaveAsNewTeacher(Connection connection, Database db, IdentityStore identities, UUID learnerId, UUID by,
                                  String requestId) throws SQLException {
        Membership current = membership(connection, learnerId);
        if (current == null || !"learner".equals(current.role())) return;
        Tx tx = new Tx(connection, db, identities, requestId);
        Roster roster = roster(connection, current.schoolId(), true);
        Member member = roster == null ? null : roster.member(learnerId);
        if (member == null) return;
        tx.deleteMember(current.schoolId(), learnerId);
        if (member.pending()) {
            Map<String, Object> data = data(current.schoolId(), by);
            data.put("memberId", learnerId.toString());
            data.put("reason", CertificateRules.BECAME_TEACHER);
            tx.event("identity.school_request_cancelled", current.schoolId(), learnerId, data);
            return;
        }
        Map<String, Object> extra = new LinkedHashMap<>();
        extra.put("principalId", roster.principal() == null ? null : roster.principal().profileId().toString());
        extra.put("schoolName", roster.school().name());
        tx.leftEvent(current.schoolId(), member, CertificateRules.BECAME_TEACHER, by, extra);
    }

    // ---- Lecture en base ----

    static Membership membership(Connection connection, UUID profileId) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement(MEMBERSHIP)) {
            query.setObject(1, profileId);
            try (ResultSet rows = query.executeQuery()) {
                if (!rows.next()) return null;
                return new Membership(rows.getObject("school_id", UUID.class), rows.getString("name"),
                        rows.getString("status"), rows.getString("role"), rows.getString("member_status"),
                        rows.getString("color"), rows.getString("logo_url"));
            }
        }
    }

    /** École et ses adhésions, verrouillée (lock) pour un changement ; null si elle n'existe pas. */
    static Roster roster(Connection connection, UUID schoolId, boolean lock) throws SQLException {
        if (schoolId == null) return null;
        if (lock) {
            try (PreparedStatement query = connection.prepareStatement(
                    "select id from identity.schools where id = ? for update")) {
                query.setObject(1, schoolId);
                query.executeQuery().close();
            }
        }
        School school = school(connection, "s.id = ?", schoolId);
        if (school == null) return null;
        List<Member> members = new ArrayList<>();
        try (PreparedStatement query = connection.prepareStatement(MEMBERS)) {
            query.setObject(1, schoolId);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) {
                    members.add(new Member(rows.getObject("profile_id", UUID.class), rows.getString("role"),
                            rows.getString("status"), rows.getObject("requested_at", OffsetDateTime.class),
                            rows.getObject("joined_at", OffsetDateTime.class), rows.getObject("decided_by", UUID.class),
                            rows.getString("message"), rows.getString("display_name"), rows.getString("photo_url"),
                            rows.getString("account_status"), rows.getObject("teacher_id", UUID.class)));
                }
            }
        }
        return new Roster(school, members);
    }

    private static School school(Connection connection, String condition, Object value) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement(SCHOOL + " where " + condition)) {
            query.setObject(1, value);
            try (ResultSet rows = query.executeQuery()) {
                if (!rows.next()) return null;
                return new School(rows.getObject("id", UUID.class), rows.getString("name"), rows.getString("description"),
                        rows.getObject("principal_id", UUID.class), rows.getString("status"), rows.getString("invite_code"),
                        new Settings(rows.getString("learner_approval"), rows.getBoolean("code_enabled"),
                                rows.getBoolean("wall_enabled"), rows.getBoolean("peer_messages"),
                                rows.getBoolean("ranking_enabled"), rows.getBoolean("listed")),
                        rows.getObject("created_at", OffsetDateTime.class), rows.getObject("updated_at", OffsetDateTime.class),
                        rows.getObject("created_by", UUID.class), rows.getObject("suspended_at", OffsetDateTime.class),
                        rows.getString("suspension_reason"), rows.getObject("deleted_at", OffsetDateTime.class),
                        rows.getString("deletion_reason"), rows.getString("color"), rows.getString("logo_url"));
            }
        }
    }

    private static UUID schoolIdByCode(Connection connection, String code) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement(
                "select id from identity.schools where invite_code = ? and deleted_at is null")) {
            query.setString(1, code);
            try (ResultSet rows = query.executeQuery()) {
                return rows.next() ? rows.getObject(1, UUID.class) : null;
            }
        }
    }

    /** Nom déjà porté par une autre école non supprimée (casse ignorée). */
    private static boolean nameTaken(Connection connection, String name, UUID except) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement("""
                select 1 from identity.schools where lower(name) = lower(?) and deleted_at is null
                  and (?::uuid is null or id <> ?::uuid)
                """)) {
            query.setString(1, name);
            query.setObject(2, except);
            query.setObject(3, except);
            try (ResultSet rows = query.executeQuery()) {
                return rows.next();
            }
        }
    }

    /** Logo servi seulement s'il a la forme d'une adresse publique (règle de la photo d'un profil). */
    private static String logo(String url) {
        return AccountRules.validPhotoUrl(url) ? url : null;
    }

    private static Map<String, Object> data(UUID schoolId, UUID by) {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("schoolId", schoolId.toString());
        data.put("by", by == null ? null : by.toString());
        return data;
    }

    /** Élève concerné par un événement d'adhésion (learner_id de l'enveloppe), ou null. */
    private static UUID learnerOf(String role, UUID memberId) {
        return "learner".equals(role) ? memberId : null;
    }

    /** Raison d'un échec, sans donnée personnelle : message de la règle, ou état SQL. */
    private static String reason(Exception error) {
        if (error instanceof WebApplicationException web && web.getResponse().getEntity() instanceof Map<?, ?> body
                && body.get("message") instanceof String message) {
            return message;
        }
        if (error instanceof SQLException sql) return "SQLSTATE " + sql.getSQLState();
        return error.getClass().getSimpleName();
    }

    private static com.fasterxml.jackson.databind.JsonNode read(String text) {
        try {
            return JSON.readTree(text);
        } catch (JsonProcessingException error) {
            return null;
        }
    }

    static String write(Map<String, Object> value) {
        try {
            return JSON.writeValueAsString(value);
        } catch (JsonProcessingException error) {
            throw new IllegalStateException("Intention d’école non sérialisable", error);
        }
    }

    /** Écritures d'un changement, dans la transaction ouverte (aussi pour les invitations de professeurs, EVO-104). */
    static final class Tx {
        private final Connection connection;
        private final Database db;
        private final IdentityStore identities;
        private final String requestId;

        Tx(Connection connection, Database db, IdentityStore identities, String requestId) {
            this.connection = connection;
            this.db = db;
            this.identities = identities;
            this.requestId = requestId;
        }

        void event(String type, UUID schoolId, UUID learnerId, Map<String, Object> data) throws SQLException {
            db.record(connection, type, "school", schoolId, learnerId, requestId, data);
        }

        Account lockAccount(UUID id) throws SQLException {
            return identities.lockOrNull(connection, id);
        }

        /** Deux créations ou renommages simultanés vers le même nom se suivent (index unique sans casse). */
        void lockName(String name) throws SQLException {
            try (PreparedStatement lock = connection.prepareStatement("select pg_advisory_xact_lock(hashtextextended(?, 0))")) {
                lock.setString(1, "school-name:" + name.toLowerCase(java.util.Locale.ROOT));
                lock.execute();
            }
        }

        String uniqueCode() throws SQLException {
            for (int attempt = 0; attempt < 10; attempt++) {
                String code = SchoolRules.newCode();
                if (schoolIdByCode(connection, code) == null) return code;
            }
            throw HttpError.unavailable("Aucun code d’invitation n’a pu être créé : réessayez.");
        }

        UUID createSchool(Account teacher, String name, String description, UUID by) throws SQLException {
            lockName(name);
            if (nameTaken(connection, name, null)) throw HttpError.conflict(SchoolRules.NAME_TAKEN);
            UUID id = UUID.randomUUID();
            FollowerStore.execute(connection, """
                    insert into identity.schools (id, name, description, principal_id, invite_code, created_by)
                    values (?, ?, ?, ?, ?, ?)
                    """, id, name, description, teacher.id(), uniqueCode(), by);
            insertMember(id, teacher.id(), "principal", "active", teacher.id(), "");
            Map<String, Object> created = data(id, by);
            created.put("name", name);
            created.put("principalId", teacher.id().toString());
            event("identity.school_created", id, null, created);
            Map<String, Object> joined = data(id, by);
            joined.put("memberId", teacher.id().toString());
            joined.put("role", "principal");
            joined.put("via", "creation");
            event("identity.school_member_joined", id, null, joined);
            // Ses élèves entrent avec lui (EVO-103).
            attachLearners(id, name, teacher.id(), teacher.id(), by);
            return id;
        }

        /** Arrivée d'un professeur (EVO-103) dans cette école : ses élèves y entrent. */
        int attachLearners(School school, UUID teacherId, UUID by) throws SQLException {
            return attachLearners(school.id(), school.name(), school.principalId(), teacherId, by);
        }

        /**
         * Point d'entrée unique de l'arrivée d'un professeur (création d'école, demande acceptée, invitation acceptée,
         * compte ouvert par une invitation d'école) : chacun de ses élèves non effacés y entre (via « teacher »), en
         * quittant son école précédente ou en voyant sa demande vers une autre école annulée ; un seul événement de
         * synthèse identity.school_learners_attached { teacherId, count } pour les avis groupés (rien sans élève).
         */
        int attachLearners(UUID schoolId, String schoolName, UUID principalId, UUID teacherId, UUID by)
                throws SQLException {
            List<UUID> learners = new ArrayList<>();
            try (PreparedStatement query = connection.prepareStatement("""
                    select id from identity.profiles
                    where teacher_id = ? and role = 'learner' and status <> 'erased' order by id
                    """)) {
                query.setObject(1, teacherId);
                try (ResultSet rows = query.executeQuery()) {
                    while (rows.next()) learners.add(rows.getObject(1, UUID.class));
                }
            }
            TeacherSchool target = new TeacherSchool(schoolId, schoolName, principalId);
            int count = 0;
            for (UUID learner : learners) {
                identities.lockOrNull(connection, learner);
                Membership current = membership(connection, learner);
                SchoolRules.Follow follow = SchoolRules.follow(current, schoolId, false);
                if (follow != SchoolRules.Follow.JOIN && follow != SchoolRules.Follow.MOVE) continue;
                joinWithTeacher(learner, current, target, teacherId, by);
                count++;
            }
            if (count > 0) {
                Map<String, Object> data = data(schoolId, by);
                data.put("teacherId", teacherId.toString());
                data.put("count", count);
                data.put("principalId", principalId == null ? null : principalId.toString());
                data.put("schoolName", schoolName);
                event("identity.school_learners_attached", schoolId, null, data);
            }
            // EVO-120 : ses classes personnelles deviennent classes de l'école (après l'entrée de ses élèves).
            ClassStore.joinedSchool(connection, db, schoolId, teacherId, by, requestId);
            return count;
        }

        /**
         * L'élève entre dans l'école de son référent (via « teacher ») : une demande en attente auprès d'elle est
         * convertie ; une demande vers une autre école est annulée (school_request_cancelled, joined_with_teacher) ; une
         * adhésion à une autre école prend fin (school_member_left, referent_changed). Son référent ne change pas.
         */
        void joinWithTeacher(UUID learnerId, Membership current, TeacherSchool target, UUID teacherId, UUID by)
                throws SQLException {
            boolean converted = false;
            if (current != null && current.schoolId().equals(target.id()) && current.pending()) {
                activate(target.id(), learnerId, teacherId);
                converted = true;
            } else if (current != null) {
                lockSchool(current.schoolId());
                deleteMember(current.schoolId(), learnerId);
                if (current.pending()) {
                    Map<String, Object> data = data(current.schoolId(), by);
                    data.put("memberId", learnerId.toString());
                    data.put("reason", "joined_with_teacher");
                    event("identity.school_request_cancelled", current.schoolId(), learnerId, data);
                } else {
                    Map<String, Object> data = data(current.schoolId(), by);
                    data.put("memberId", learnerId.toString());
                    data.put("role", current.role());
                    data.put("reason", "referent_changed");
                    data.put("schoolName", current.schoolName());
                    event("identity.school_member_left", current.schoolId(), learnerId, data);
                }
            }
            if (!converted) insertMember(target.id(), learnerId, "learner", "active", teacherId, "");
            Map<String, Object> data = data(target.id(), by);
            data.put("memberId", learnerId.toString());
            data.put("role", "learner");
            data.put("via", "teacher");
            data.put("teacherId", teacherId.toString());
            data.put("schoolName", target.name());
            event("identity.school_member_joined", target.id(), learnerId, data);
        }

        /**
         * L'élève quitte son école en suivant son référent : fin de l'accompagnement (accompaniment_ended : le principal
         * et l'ancien professeur sont prévenus) ou référent hors de toute école (referent_changed).
         */
        void leaveWithReferent(UUID learnerId, Membership current, UUID previousTeacherId, String reason, UUID by)
                throws SQLException {
            Roster roster = roster(connection, current.schoolId(), true);
            Member member = roster == null ? null : roster.member(learnerId);
            if (member == null || !member.active()) return;
            deleteMember(current.schoolId(), member.profileId());
            Map<String, Object> extra = new LinkedHashMap<>();
            extra.put("teacherId", previousTeacherId == null ? null : previousTeacherId.toString());
            extra.put("principalId", roster.principal() == null ? null : roster.principal().profileId().toString());
            extra.put("schoolName", roster.school().name());
            leftEvent(current.schoolId(), member, reason, by, extra);
        }

        /** Données du rattachement d'un élève au successeur d'un professeur qui part (avis school_referent_changed). */
        Map<String, Object> teacherLeft(School school) {
            Map<String, Object> extra = new LinkedHashMap<>();
            extra.put("schoolId", school.id().toString());
            extra.put("schoolName", school.name());
            extra.put("cause", "teacher_left");
            return extra;
        }

        /**
         * Entrée d'un professeur invité par le principal (EVO-104) : adhésion active (via « invitation »,
         * décidée par l'auteur de l'invitation), puis ses élèves avec lui.
         */
        void joinAsInvitedTeacher(Roster roster, UUID teacherId, UUID invitedBy, UUID invitationId, UUID by)
                throws SQLException {
            UUID schoolId = roster.school().id();
            insertMember(schoolId, teacherId, "teacher", "active", invitedBy, "");
            Map<String, Object> data = data(schoolId, by);
            data.put("memberId", teacherId.toString());
            data.put("role", "teacher");
            data.put("via", "invitation");
            data.put("invitationId", invitationId.toString());
            event("identity.school_member_joined", schoolId, null, data);
            attachLearners(roster.school(), teacherId, by);
        }

        void lockSchool(UUID schoolId) throws SQLException {
            try (PreparedStatement query = connection.prepareStatement(
                    "select id from identity.schools where id = ? for update")) {
                query.setObject(1, schoolId);
                query.executeQuery().close();
            }
        }

        void requestMembership(Account account, Roster roster, String message, UUID by) throws SQLException {
            UUID schoolId = roster.school().id();
            insertMember(schoolId, account.id(), account.role(), "pending", null, message);
            Map<String, Object> data = data(schoolId, by);
            data.put("memberId", account.id().toString());
            data.put("role", account.role());
            event("identity.school_request_created", schoolId, learnerOf(account.role(), account.id()), data);
        }

        /**
         * Entrée directe d'un élève (code, inscription ou invitation) : référent du principal (code, inscription) ou de
         * l'inviteur s'il n'en a pas ; une demande en attente auprès de la même école est convertie.
         */
        void enterAsLearner(Roster roster, Account account, Membership current, String via, UUID decidedBy, UUID by)
                throws SQLException {
            UUID schoolId = roster.school().id();
            UUID entering = decidedBy != null ? decidedBy : roster.principal().profileId();
            UUID referent = SchoolRules.referentOnEntry(account.teacherId(), roster, entering);
            if (current != null && current.pending()) activate(schoolId, account.id(), decidedBy);
            else insertMember(schoolId, account.id(), "learner", "active", decidedBy, "");
            Map<String, Object> data = data(schoolId, by);
            data.put("memberId", account.id().toString());
            data.put("role", "learner");
            data.put("via", via);
            event("identity.school_member_joined", schoolId, account.id(), data);
            if (referent != null) assignReferent(account.id(), referent, by);
        }

        void insertMember(UUID schoolId, UUID profileId, String role, String status, UUID decidedBy, String message)
                throws SQLException {
            FollowerStore.execute(connection, """
                    insert into identity.school_members (school_id, profile_id, role, status, requested_at, joined_at,
                                                         decided_by, message)
                    values (?, ?, ?, ?, case when ? = 'pending' then now() end, case when ? = 'active' then now() end, ?, ?)
                    """, schoolId, profileId, role, status, status, status, decidedBy, message == null ? "" : message);
        }

        void activate(UUID schoolId, UUID profileId, UUID decidedBy) throws SQLException {
            FollowerStore.execute(connection, """
                    update identity.school_members set status = 'active', joined_at = now(), decided_by = ?
                    where school_id = ? and profile_id = ?
                    """, decidedBy, schoolId, profileId);
        }

        void deleteMember(UUID schoolId, UUID profileId) throws SQLException {
            FollowerStore.execute(connection, "delete from identity.school_members where school_id = ? and profile_id = ?",
                    schoolId, profileId);
            // EVO-120 : qui quitte l'école quitte ses classes d'école (le principal reprend celles dont il était responsable).
            ClassStore.leftSchool(connection, db, schoolId, profileId, requestId);
        }

        /** Référent changé (null : autonome) ; ses demandes de suivi en attente retirées quand il en reçoit un. */
        void assignReferent(UUID learnerId, UUID teacherId, UUID by) throws SQLException {
            assignReferent(learnerId, teacherId, by, Map.of());
        }

        /** extra : données ajoutées à identity.teacher_assigned (départ d'un professeur, EVO-106). */
        void assignReferent(UUID learnerId, UUID teacherId, UUID by, Map<String, Object> extra) throws SQLException {
            boolean changed = identities.assignTeacher(connection, by, learnerId, teacherId, requestId, "school", extra);
            if (changed && teacherId != null) {
                TeacherRequestStore.withdrawPending(connection, db, learnerId, by, "assigned", requestId);
            }
        }

        void leftEvent(UUID schoolId, Member member, String reason, UUID by) throws SQLException {
            leftEvent(schoolId, member, reason, by, Map.of());
        }

        void leftEvent(UUID schoolId, Member member, String reason, UUID by, Map<String, Object> extra)
                throws SQLException {
            Map<String, Object> data = data(schoolId, by);
            data.put("memberId", member.profileId().toString());
            data.put("role", member.role());
            data.put("reason", reason);
            data.putAll(extra);
            event("identity.school_member_left", schoolId, learnerOf(member.role(), member.profileId()), data);
        }

        void memberLeft(Roster roster, Member member, String reason, UUID by) throws SQLException {
            memberLeft(roster, member, reason, by, null);
        }

        /**
         * Fin d'une adhésion active : les élèves dont le professeur qui part était le référent passent au principal
         * (ou au professeur le plus ancien), l'événement portant heirId et learners (nombre d'élèves confiés) pour les
         * avis (EVO-106) ; un élève qui part (left, removed) devient autonome si son référent était de l'école. note :
         * motif interne d'un retrait par l'administration (EVO-104), ou null.
         */
        void memberLeft(Roster roster, Member member, String reason, UUID by, String note) throws SQLException {
            UUID schoolId = roster.school().id();
            Map<String, Object> extra = new LinkedHashMap<>();
            if (member.teaching()) {
                Member heir = SchoolRules.heir(roster, member.profileId());
                List<UUID> learners = SchoolRules.learnersOf(roster, member.profileId());
                if (heir != null) {
                    for (UUID learner : learners) {
                        assignReferent(learner, heir.profileId(), by, teacherLeft(roster.school()));
                    }
                }
                extra.put("heirId", heir == null ? null : heir.profileId().toString());
                extra.put("learners", heir == null ? 0 : learners.size());
                Member principal = roster.principal();
                extra.put("principalId", principal == null ? null : principal.profileId().toString());
                extra.put("schoolName", roster.school().name());
            }
            if (note != null && !note.isEmpty()) {
                extra.put("admin", true);
                extra.put("note", note);
            }
            boolean autonomous = member.learner() && !"account_deleted".equals(reason)
                    && SchoolRules.becomesAutonomous(roster, member);
            deleteMember(schoolId, member.profileId());
            leftEvent(schoolId, member, reason, by, extra);
            if (autonomous) assignReferent(member.profileId(), null, by);
        }

        /** Rôle de principal transmis : l'ancien redevient professeur. */
        void promote(Roster roster, Member target, UUID by) throws SQLException {
            UUID schoolId = roster.school().id();
            Member previous = roster.principal();
            if (previous != null) {
                FollowerStore.execute(connection, """
                        update identity.school_members set role = 'teacher' where school_id = ? and profile_id = ?
                        """, schoolId, previous.profileId());
            }
            FollowerStore.execute(connection, """
                    update identity.school_members set role = 'principal' where school_id = ? and profile_id = ?
                    """, schoolId, target.profileId());
            FollowerStore.execute(connection, "update identity.schools set principal_id = ?, updated_at = now() where id = ?",
                    target.profileId(), schoolId);
            Map<String, Object> data = data(schoolId, by);
            data.put("from", previous == null ? null : previous.profileId().toString());
            data.put("to", target.profileId().toString());
            event("identity.school_principal_changed", schoolId, null, data);
        }

        /**
         * École supprimée : demandes refusées (reason school_deleted), adhésions closes (school_deleted ; left ou
         * account_deleted pour le principal qui part), élèves gardant leur référent ; code retiré, description vidée à
         * l'effacement du principal.
         */
        void deleteSchool(Roster roster, UUID by, String reason, UUID leaverId, boolean erasure) throws SQLException {
            UUID schoolId = roster.school().id();
            // EVO-120 : ses classes sont archivées (school_deleted) avant la fin des adhésions.
            ClassStore.schoolDeleted(connection, db, schoolId, by, requestId);
            for (Member member : roster.members()) {
                deleteMember(schoolId, member.profileId());
                if (member.pending()) {
                    Map<String, Object> data = data(schoolId, by);
                    data.put("memberId", member.profileId().toString());
                    data.put("reason", "school_deleted");
                    event("identity.school_request_refused", schoolId, learnerOf(member.role(), member.profileId()), data);
                } else {
                    leftEvent(schoolId, member, !member.profileId().equals(leaverId) ? "school_deleted"
                            : erasure ? "account_deleted" : "left", by);
                }
            }
            // Invitations de professeurs en attente (EVO-104) : annulées, et leur lien d'activation avec elles.
            FollowerStore.execute(connection, """
                    update identity.invitations set cancelled_at = now()
                    where accepted_at is null and cancelled_at is null and id in (
                        select invitation_id from identity.school_teacher_invitations
                        where school_id = ? and status = 'pending' and invitation_id is not null)
                    """, schoolId);
            FollowerStore.execute(connection, """
                    update identity.school_teacher_invitations set status = 'cancelled', decided_at = now(), decided_by = ?
                    where school_id = ? and status = 'pending'
                    """, by, schoolId);
            FollowerStore.execute(connection, """
                    update identity.schools
                    set deleted_at = now(), deleted_by = ?, deletion_reason = ?, invite_code = null, logo_url = null,
                        description = case when ? then '' else description end, updated_at = now()
                    where id = ?
                    """, by, reason == null ? "" : reason, erasure, schoolId);
            event("identity.school_deleted", schoolId, null, data(schoolId, by));
        }
    }
}

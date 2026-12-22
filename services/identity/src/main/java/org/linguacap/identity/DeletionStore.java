package org.linguacap.identity;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.linguacap.common.HttpError;
import org.linguacap.identity.AdminUserResource.AdminDeletion;

/**
 * Demandes de suppression d'un compte (EVO-049) : programmation (titulaire ou administration), annulation, listes,
 * registre des étapes de l'exécution orchestrée par {@link Erasure}, et anonymisation des tables d'Identités
 * (inventaire §5.2). Aucune donnée personnelle dans les étapes ni dans les erreurs enregistrées.
 */
@ApplicationScoped
class DeletionStore {
    static final List<String> OPEN = List.of("scheduled", "waiting", "processing", "failed");
    static final Set<String> STATUSES = Set.of("scheduled", "cancelled", "waiting", "processing", "failed", "done");
    /** Exécution interrompue (processing figé) reprise après ce délai. */
    static final String STALE_PROCESSING = "30 minutes";
    private static final TypeReference<Map<String, Object>> MAP = new TypeReference<>() {};
    private static final String ADMIN_VIEW = """
            select d.id, d.user_id, p.display_name, p.role, d.status, d.requested_by_role, case when rb.admin_rank = 'super' then 'L’équipe LinguaKlar' else rb.display_name end as requested_by_name,
                   d.requested_at, d.scheduled_for, d.reason, d.steps::text as steps, d.last_error, d.cancelled_at,
                   d.completed_at,
                   case when p.role = 'teacher' then (select count(*) from identity.profiles l
                        where l.teacher_id = d.user_id and l.status <> 'erased') else 0 end as learners
            from identity.account_deletions d
            join identity.profiles p on p.id = d.user_id
            left join identity.profiles rb on rb.id = d.requested_by
            """;
    private static final ObjectMapper STEPS = new ObjectMapper();

    @Inject Database db;
    @Inject IdentityStore identities;
    @Inject ObjectMapper json;

    /** Demande programmée : run vaut vrai si son exécution doit suivre immédiatement (« now »). */
    record Scheduled(UUID id, UUID userId, String email, OffsetDateTime scheduledFor, String requestedBy,
                     boolean created, boolean run) {}

    /** Demande vue par son titulaire. */
    record DeletionView(UUID id, String status, String requestedBy, String requestedAt, String scheduledFor,
                        boolean cancellable) {}

    /** Compte réclamé pour une exécution : rôle, statut et adresse du profil lus avant l'effacement. */
    record Claim(UUID id, UUID userId, UUID requestedBy, String role, String accountStatus, String email) {}

    /** Demande du titulaire (14 jours de grâce) ; la demande ouverte existante est renvoyée telle quelle. */
    Scheduled requestBySelf(UUID userId, String requestId) {
        return db.transaction("request own deletion", connection -> {
            Account target = identities.lock(connection, userId);
            if (target.deletion() != null) return existing(connection, target, false);
            AccountRules.checkLastAdmin(target, adminsStaying(connection, target));
            return insert(connection, target, userId, "self", "", false, requestId);
        });
    }

    /**
     * Demande de l'administration ; « now » relance aussi une demande ouverte non commencée ou en échec (exécution
     * immédiate). 409 pour une demande « grace » sur un compte qui en a déjà une.
     */
    Scheduled requestByAdmin(UUID adminId, UUID targetId, String when, String reason, String requestId) {
        return db.transaction("request account deletion", connection -> {
            Account target = identities.lockOrNull(connection, targetId);
            String motive = AccountRules.checkAdminDeletion(adminId, target, when, reason);
            boolean now = "now".equals(when);
            if (target.deletion() != null) {
                if (!now || "processing".equals(target.deletion().status())) {
                    throw HttpError.conflict("Une suppression est déjà programmée pour ce compte.");
                }
                try (PreparedStatement update = connection.prepareStatement("""
                        update identity.account_deletions set scheduled_for = least(scheduled_for, now()), updated_at = now(),
                            reason = case when ? <> '' then ? else reason end
                        where id = ?
                        """)) {
                    update.setString(1, motive);
                    update.setString(2, motive);
                    update.setObject(3, target.deletion().id());
                    update.executeUpdate();
                }
                return existing(connection, target, true);
            }
            AccountRules.checkLastAdmin(target, adminsStaying(connection, target));
            return insert(connection, target, adminId, "admin", motive, now, requestId);
        });
    }

    /**
     * Suppression immédiate dans la transaction en cours (inscription refusée ou retirée) : renvoie la demande ouverte
     * existante, ou en crée une.
     */
    UUID scheduleNow(Connection connection, Account target, UUID requestedBy, String role, String requestId)
            throws SQLException {
        if (target.deletion() != null) return target.deletion().id();
        return insert(connection, target, requestedBy, role, "", true, requestId).id();
    }

    /**
     * Suppression demandée par le système (EVO-102) : élève de moins de 15 ans sans suiveur accepté à l'échéance.
     * Immédiate, avec son motif, auteur nul (MinorRules.SYSTEM) ; une demande ouverte non commencée est avancée à
     * maintenant. Jamais annulable par l'élève.
     */
    UUID scheduleBySystem(Connection connection, Account target, String reason, String requestId) throws SQLException {
        if (target.deletion() != null) {
            try (PreparedStatement update = connection.prepareStatement("""
                    update identity.account_deletions set scheduled_for = least(scheduled_for, now()), updated_at = now()
                    where id = ? and status in ('scheduled', 'failed')
                    """)) {
                update.setObject(1, target.deletion().id());
                update.executeUpdate();
            }
            return target.deletion().id();
        }
        return insert(connection, target, MinorRules.SYSTEM, "system", reason, true, requestId).id();
    }

    private Scheduled insert(Connection connection, Account target, UUID requestedBy, String role, String reason,
                             boolean now, String requestId) throws SQLException {
        // Personne, pas même lui, ne programme la suppression du supra administrateur (EVO-069).
        if (AdminRights.superAdmin(target)) {
            throw HttpError.conflict("Le supra administrateur ne peut pas être supprimé : transférez d’abord ce rôle.");
        }
        UUID id;
        OffsetDateTime scheduledFor;
        try (PreparedStatement insert = connection.prepareStatement("""
                insert into identity.account_deletions (user_id, requested_by, requested_by_role, reason, scheduled_for)
                values (?, ?, ?, ?, case when ? then now() else now() + make_interval(days => ?) end)
                returning id, scheduled_for
                """)) {
            insert.setObject(1, target.id());
            insert.setObject(2, requestedBy);
            insert.setString(3, role);
            insert.setString(4, reason);
            insert.setBoolean(5, now);
            insert.setInt(6, (int) AccountRules.DELETION_GRACE.toDays());
            try (ResultSet rows = insert.executeQuery()) {
                rows.next();
                id = rows.getObject("id", UUID.class);
                scheduledFor = rows.getObject("scheduled_for", OffsetDateTime.class);
            }
        }
        Map<String, Object> data = new HashMap<>();
        data.put("by", role);
        data.put("when", now ? "now" : "grace");
        data.put("scheduledFor", IdentityStore.text(scheduledFor));
        db.record(connection, "identity.deletion_requested", "account", target.id(),
                target.is("learner") ? target.id() : null, requestId, data);
        return new Scheduled(id, target.id(), target.email(), scheduledFor, role, true, now);
    }

    private Scheduled existing(Connection connection, Account target, boolean run) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement(
                "select scheduled_for, requested_by_role from identity.account_deletions where id = ?")) {
            query.setObject(1, target.deletion().id());
            try (ResultSet rows = query.executeQuery()) {
                rows.next();
                return new Scheduled(target.deletion().id(), target.id(), target.email(),
                        rows.getObject("scheduled_for", OffsetDateTime.class), rows.getString("requested_by_role"), false, run);
            }
        }
    }

    /**
     * Administrateurs actifs, autres que la cible, sans suppression ouverte (verrouillés : deux demandes simultanées
     * ne peuvent pas retirer le dernier).
     */
    private long adminsStaying(Connection connection, Account target) throws SQLException {
        if (!target.is("admin")) return 1;
        try (PreparedStatement lock = connection.prepareStatement(
                "select id from identity.profiles where role = 'admin' order by id for update")) {
            lock.executeQuery().close();
        }
        try (PreparedStatement count = connection.prepareStatement("""
                select count(*) from identity.profiles p
                where p.role = 'admin' and p.status = 'active' and p.id <> ?
                  and not exists (select 1 from identity.account_deletions d
                                  where d.user_id = p.id and d.status in ('scheduled', 'waiting', 'processing', 'failed'))
                """)) {
            count.setObject(1, target.id());
            try (ResultSet rows = count.executeQuery()) {
                rows.next();
                return rows.getLong(1);
            }
        }
    }

    /** Demande ouverte du titulaire, ou null. */
    DeletionView mine(UUID userId) {
        return db.read("read own deletion", connection -> {
            try (PreparedStatement query = connection.prepareStatement("""
                    select id, status, requested_by_role, requested_at, scheduled_for from identity.account_deletions
                    where user_id = ? and status in ('scheduled', 'waiting', 'processing', 'failed')
                    """)) {
                query.setObject(1, userId);
                try (ResultSet rows = query.executeQuery()) {
                    if (!rows.next()) return null;
                    String status = rows.getString("status");
                    String by = rows.getString("requested_by_role");
                    return new DeletionView(rows.getObject("id", UUID.class), status, by,
                            IdentityStore.text(rows.getObject("requested_at", OffsetDateTime.class)),
                            IdentityStore.text(rows.getObject("scheduled_for", OffsetDateTime.class)),
                            new Account.OpenDeletion(null, status, null, by).cancellableBySelf());
                }
            }
        });
    }

    /**
     * Annule la demande ouverte d'un compte tant que l'exécution n'a pas commencé. Le titulaire n'annule que sa propre
     * demande (403 pour celle de l'administration) ; 404 sans demande ouverte ; 409 si l'exécution a commencé.
     */
    AdminDeletion cancel(UUID userId, UUID callerId, boolean self, String requestId) {
        UUID deletionId = db.transaction("cancel deletion", connection -> {
            UUID id;
            String status;
            String by;
            try (PreparedStatement query = connection.prepareStatement("""
                    select id, status, requested_by_role from identity.account_deletions
                    where user_id = ? and status in ('scheduled', 'waiting', 'processing', 'failed')
                    for update
                    """)) {
                query.setObject(1, userId);
                try (ResultSet rows = query.executeQuery()) {
                    if (!rows.next()) throw HttpError.notFound("Aucune suppression n’est programmée pour ce compte.");
                    id = rows.getObject("id", UUID.class);
                    status = rows.getString("status");
                    by = rows.getString("requested_by_role");
                }
            }
            if (self && "admin".equals(by)) {
                throw HttpError.forbidden("Cette suppression a été programmée par l’administration : contactez-la pour l’annuler.");
            }
            if (!"scheduled".equals(status) && !"waiting".equals(status)) {
                throw HttpError.conflict("La suppression a déjà commencé : elle ne peut plus être annulée.");
            }
            try (PreparedStatement update = connection.prepareStatement("""
                    update identity.account_deletions
                    set status = 'cancelled', cancelled_at = now(), cancelled_by = ?, updated_at = now()
                    where id = ?
                    """)) {
                update.setObject(1, callerId);
                update.setObject(2, id);
                update.executeUpdate();
            }
            db.record(connection, "identity.deletion_cancelled", "account", userId, null, requestId,
                    Map.of("by", self ? "self" : "admin"));
            return id;
        });
        return view(deletionId);
    }

    /**
     * Liste de l'administration : sans filtre, les demandes ouvertes et celles faites depuis 30 jours ; avec un
     * statut, celles de ce statut (200 au plus).
     */
    List<AdminDeletion> list(String status) {
        String where = status == null
                ? "where d.status in ('scheduled', 'waiting', 'processing', 'failed') "
                  + "or (d.status = 'done' and d.completed_at > now() - interval '30 days')"
                : "where d.status = ?";
        return db.read("list deletions", connection -> {
            try (PreparedStatement query = connection.prepareStatement(ADMIN_VIEW + where
                    + " order by case when d.status = 'done' then 1 else 0 end, d.scheduled_for, d.id limit 200")) {
                if (status != null) query.setString(1, status);
                try (ResultSet rows = query.executeQuery()) {
                    List<AdminDeletion> list = new ArrayList<>();
                    while (rows.next()) list.add(adminView(rows));
                    return list;
                }
            }
        });
    }

    AdminDeletion view(UUID deletionId) {
        return db.read("read deletion", connection -> {
            try (PreparedStatement query = connection.prepareStatement(ADMIN_VIEW + "where d.id = ?")) {
                query.setObject(1, deletionId);
                try (ResultSet rows = query.executeQuery()) {
                    if (!rows.next()) throw HttpError.notFound("Suppression introuvable.");
                    return adminView(rows);
                }
            }
        });
    }

    /** Dernière demande d'un compte (fiche de l'administration), ou null. */
    static AdminDeletion latest(Connection connection, UUID userId) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement(ADMIN_VIEW
                + "where d.user_id = ? order by d.requested_at desc, d.id limit 1")) {
            query.setObject(1, userId);
            try (ResultSet rows = query.executeQuery()) {
                return rows.next() ? adminView(rows) : null;
            }
        }
    }

    private static AdminDeletion adminView(ResultSet rows) throws SQLException {
        Map<String, Object> steps;
        try {
            steps = STEPS.readValue(rows.getString("steps"), MAP);
        } catch (JsonProcessingException error) {
            steps = Map.of();
        }
        return new AdminDeletion(rows.getObject("id", UUID.class), rows.getObject("user_id", UUID.class),
                rows.getString("display_name"), rows.getString("role"), rows.getString("status"),
                rows.getString("requested_by_role"), rows.getString("requested_by_name"),
                IdentityStore.text(rows.getObject("requested_at", OffsetDateTime.class)),
                IdentityStore.text(rows.getObject("scheduled_for", OffsetDateTime.class)), rows.getString("reason"),
                steps, rows.getString("last_error"),
                IdentityStore.text(rows.getObject("cancelled_at", OffsetDateTime.class)),
                IdentityStore.text(rows.getObject("completed_at", OffsetDateTime.class)), rows.getInt("learners"));
    }

    // ---- Registre de l'exécution (Erasure) ----

    /** Demandes échues à exécuter : programmées, en attente, en échec, ou figées en cours. */
    List<UUID> due(int limit) {
        return db.read("list due deletions", connection -> {
            try (PreparedStatement query = connection.prepareStatement("""
                    select id from identity.account_deletions
                    where scheduled_for <= now()
                      and (status in ('scheduled', 'waiting', 'failed')
                           or (status = 'processing' and updated_at < now() - interval '%s'))
                    order by scheduled_for, id limit ?
                    """.formatted(STALE_PROCESSING))) {
                query.setInt(1, limit);
                try (ResultSet rows = query.executeQuery()) {
                    List<UUID> ids = new ArrayList<>();
                    while (rows.next()) ids.add(rows.getObject(1, UUID.class));
                    return ids;
                }
            }
        });
    }

    /**
     * Réclame une demande échue pour l'exécuter (processing) ; null si elle n'est pas exécutable (annulée, faite,
     * pas encore échue ou déjà en cours ailleurs). Lit le rôle, le statut et l'adresse du compte avant l'effacement.
     */
    Claim claim(UUID deletionId) {
        return db.transaction("claim deletion", connection -> {
            UUID userId;
            UUID requestedBy;
            try (PreparedStatement update = connection.prepareStatement("""
                    update identity.account_deletions set status = 'processing', updated_at = now(), last_error = null
                    where id = ? and scheduled_for <= now()
                      and (status in ('scheduled', 'waiting', 'failed')
                           or (status = 'processing' and updated_at < now() - interval '%s'))
                    returning user_id, requested_by
                    """.formatted(STALE_PROCESSING))) {
                update.setObject(1, deletionId);
                try (ResultSet rows = update.executeQuery()) {
                    if (!rows.next()) return null;
                    userId = rows.getObject("user_id", UUID.class);
                    requestedBy = rows.getObject("requested_by", UUID.class);
                }
            }
            try (PreparedStatement profile = connection.prepareStatement(
                    "select role, status, email from identity.profiles where id = ?")) {
                profile.setObject(1, userId);
                try (ResultSet rows = profile.executeQuery()) {
                    rows.next();
                    return new Claim(deletionId, userId, requestedBy, rows.getString("role"), rows.getString("status"),
                            rows.getString("email"));
                }
            }
        });
    }

    /**
     * Raison d'attendre avant d'exécuter : professeur qui a encore des élèves (« learners », avec leur nombre) ou
     * dernier administrateur actif (« last_admin ») ; null si rien ne bloque. Les élèves de son école qu'un autre
     * professeur actif de l'école reprendra à l'effacement (EVO-098) ne comptent pas.
     */
    Map<String, Object> blocker(UUID userId, String role) {
        return db.read("check deletion blockers", connection -> {
            if ("teacher".equals(role)) {
                try (PreparedStatement count = connection.prepareStatement("""
                        select count(*) from identity.profiles l
                        where l.teacher_id = ? and l.status <> 'erased'
                          and not exists (
                              select 1 from identity.school_members lm
                              join identity.school_members tm on tm.school_id = lm.school_id
                                   and tm.profile_id = l.teacher_id and tm.status = 'active'
                              join identity.schools s on s.id = lm.school_id and s.deleted_at is null
                              where lm.profile_id = l.id and lm.status = 'active' and lm.role = 'learner'
                                and exists (select 1 from identity.school_members o
                                            join identity.profiles op on op.id = o.profile_id
                                            where o.school_id = lm.school_id and o.status = 'active'
                                              and o.role in ('principal', 'teacher') and o.profile_id <> l.teacher_id
                                              and op.status = 'active'))
                        """)) {
                    count.setObject(1, userId);
                    try (ResultSet rows = count.executeQuery()) {
                        rows.next();
                        int learners = rows.getInt(1);
                        if (learners > 0) return Map.of("reason", "learners", "learners", learners);
                    }
                }
            }
            if ("admin".equals(role)) {
                try (PreparedStatement count = connection.prepareStatement("""
                        select (select status from identity.profiles where id = ?) = 'active'
                           and not exists (select 1 from identity.profiles
                                           where role = 'admin' and status = 'active' and id <> ?)
                        """)) {
                    count.setObject(1, userId);
                    count.setObject(2, userId);
                    try (ResultSet rows = count.executeQuery()) {
                        rows.next();
                        if (rows.getBoolean(1)) return Map.of("reason", "last_admin");
                    }
                }
            }
            return null;
        });
    }

    void step(UUID deletionId, String step, Map<String, Object> report) {
        Map<String, Object> entry = new LinkedHashMap<>(report);
        entry.put("at", OffsetDateTime.now().toString());
        db.read("record deletion step", connection -> {
            try (PreparedStatement update = connection.prepareStatement("""
                    update identity.account_deletions
                    set steps = steps || jsonb_build_object(?::text, ?::jsonb), updated_at = now()
                    where id = ?
                    """)) {
                update.setString(1, step);
                update.setString(2, write(entry));
                update.setObject(3, deletionId);
                return update.executeUpdate();
            }
        });
    }

    void waiting(UUID deletionId, Map<String, Object> blocked) {
        Map<String, Object> entry = new LinkedHashMap<>(blocked);
        entry.put("at", OffsetDateTime.now().toString());
        db.read("record deletion wait", connection -> {
            try (PreparedStatement update = connection.prepareStatement("""
                    update identity.account_deletions
                    set status = 'waiting', steps = steps || jsonb_build_object('blocked', ?::jsonb), updated_at = now()
                    where id = ? and status = 'processing'
                    """)) {
                update.setString(1, write(entry));
                update.setObject(2, deletionId);
                return update.executeUpdate();
            }
        });
    }

    void failed(UUID deletionId, String error) {
        String message = error.length() > 500 ? error.substring(0, 500) : error;
        db.read("record deletion failure", connection -> {
            try (PreparedStatement update = connection.prepareStatement("""
                    update identity.account_deletions set status = 'failed', last_error = ?, updated_at = now()
                    where id = ? and status = 'processing'
                    """)) {
                update.setString(1, message);
                update.setObject(2, deletionId);
                return update.executeUpdate();
            }
        });
    }

    /** Fin de l'exécution : motif vidé (la demande reste comme pierre tombale de l'opération). */
    void done(UUID deletionId) {
        db.read("record deletion done", connection -> {
            try (PreparedStatement update = connection.prepareStatement("""
                    update identity.account_deletions
                    set status = 'done', completed_at = now(), reason = '', last_error = null,
                        steps = steps - 'blocked', updated_at = now()
                    where id = ? and status = 'processing'
                    """)) {
                update.setObject(1, deletionId);
                return update.executeUpdate();
            }
        });
    }

    /**
     * Anonymise les tables d'Identités (§5.2), rejouable : profil en pierre tombale (« Compte supprimé », sans
     * adresse, photo, présentation ni référent), invitations et demandes d'inscription de la personne effacées,
     * invitations encore ouvertes vers ce professeur annulées, permissions et acceptations effacées, désignations de
     * correcteur closes, présentation du professeur vidée, journal des courriels effacé ; vague 4 : liens de suivi et
     * invitations de suiveur de l'élève effacés (FollowerStore.erase), demandes de suivi effacées et motif de masquage
     * de l'annuaire vidé (TeacherRequestStore.erase), indicateurs « moins de 15 ans » et majorité déclarée remis à zéro ;
     * EVO-096 : numéro de téléphone (vérifié ou en attente) remis à null, journal des codes SMS effacé ;
     * EVO-098 : adhésion à une école effacée (SchoolStore.erase) ; EVO-104 : invitations d'école reçues effacées,
     * auteur et décideur des autres vidés (SchoolInvitationStore.erase) ; EVO-108 à EVO-111 : certificats de langue,
     * rappels du délai et demandes « Devenir professeur » effacés, auteurs des décisions vidés, délai vidé.
     * L'événement identity.account_erased { role } n'est émis qu'au premier passage.
     */
    Map<String, Object> anonymize(UUID userId, UUID actorId, String requestId) {
        return db.transaction("anonymize account", connection -> {
            Account target = identities.lock(connection, userId);
            db.setActor(connection, actorId);
            Map<String, Object> counts = new LinkedHashMap<>();
            String email = target.email();
            Set<UUID> invitations = ids(connection, """
                    select id from identity.invitations where invited_user_id = ? or (? is not null and email = ?)
                    """, userId, email, email);
            Set<UUID> requests = ids(connection, """
                    select id from identity.signup_requests where user_id = ? or (? is not null and email = ?)
                    """, userId, email, email);
            requests.addAll(ids(connection, """
                    select signup_request_id from identity.invitations
                    where id = any(?) and signup_request_id is not null
                    """, uuidArray(connection, invitations)));
            invitations.addAll(ids(connection,
                    "select id from identity.invitations where signup_request_id = any(?)", uuidArray(connection, requests)));
            // EVO-102 : rappels du compte à rebours de l'élève ou d'une invitation effacée avec lui (avant les
            // invitations), pièces d'identité du suiveur (fichiers effacés par l'étape Médias) ; une décision prise par
            // un administrateur supprimé reste, sans son auteur.
            counts.put("minorReminders", update(connection, """
                    delete from identity.minor_reminders
                    where learner_id = ? or invitation_id = any(?)
                       or invitation_id in (select id from identity.invitations where follow_learner_id = ?)
                    """, userId, uuidArray(connection, invitations), userId));
            counts.put("identityChecks", update(connection,
                    "delete from identity.identity_checks where follower_id = ?", userId));
            counts.put("identityDecisions", update(connection,
                    "update identity.identity_checks set decided_by = null where decided_by = ?", userId));
            // EVO-108 à EVO-111 : certificats (un certificat LinguaKlar n'est plus vérifiable), rappels et demandes
            // « Devenir professeur » de la personne effacés (scans effacés par l'étape Médias) ; une décision prise par
            // un administrateur supprimé reste, sans son auteur.
            counts.putAll(CertificateStore.erase(connection, userId));
            counts.putAll(TeacherApplicationStore.erase(connection, userId));
            // Avant l'effacement des invitations : un lien de suivi peut viser l'invitation de la personne.
            counts.putAll(FollowerStore.erase(connection, db, userId, uuidArray(connection, invitations), requestId));
            counts.putAll(TeacherRequestStore.erase(connection, db, userId, requestId));
            // Classes (EVO-120), avant l'école : adhésions effacées, classes d'école reprises par le principal, classes
            // personnelles archivées.
            counts.putAll(ClassStore.erase(connection, db, userId, actorId, requestId));
            // Adhésion à une école (EVO-098) : effacée ; élèves de l'école repris, rôle de principal transmis ou école
            // supprimée.
            counts.putAll(SchoolStore.erase(connection, db, identities, userId, actorId, requestId));
            // Invitations de professeurs (EVO-104) : celles reçues par la personne effacées, son nom d'auteur retiré.
            counts.putAll(SchoolInvitationStore.erase(connection, userId, email));
            // EVO-134 : demandes de validation du compte invité effacées ; invitant, élève suivi et décideur vidés.
            counts.putAll(InvitationReviewStore.erase(connection, userId));
            update(connection, """
                    update identity.signup_requests set invitation_id = null
                    where id = any(?) or invitation_id = any(?)
                    """, uuidArray(connection, requests), uuidArray(connection, invitations));
            counts.put("invitations", update(connection, "delete from identity.invitations where id = any(?)",
                    uuidArray(connection, invitations)));
            counts.put("signupRequests", update(connection, "delete from identity.signup_requests where id = any(?)",
                    uuidArray(connection, requests)));
            counts.put("invitationsCancelled", update(connection, """
                    update identity.invitations set cancelled_at = now()
                    where teacher_id = ? and accepted_at is null and cancelled_at is null
                    """, userId));
            counts.put("permissions", update(connection, "delete from identity.permissions where profile_id = ?", userId));
            counts.put("rights", update(connection, "delete from identity.account_rights where profile_id = ?", userId));
            // Avis donnés ou reçus et demandes d'avis (EVO-073, EVO-074).
            counts.put("teacherReviews", update(connection,
                    "delete from identity.teacher_reviews where learner_id = ? or teacher_id = ?", userId, userId));
            counts.put("reviewRequests", update(connection,
                    "delete from identity.review_requests where learner_id = ? or teacher_id = ?", userId, userId));
            counts.put("reviewerAssignmentsClosed", update(connection, """
                    update identity.reviewer_assignments set ended_at = now()
                    where (learner_id = ? or reviewer_id = ?) and ended_at is null
                    """, userId, userId));
            counts.put("teacherProfile", update(connection, """
                    update identity.teacher_profiles set bio = '', updated_at = now() where profile_id = ? and bio <> ''
                    """, userId));
            counts.put("termsAcceptances", update(connection, "delete from identity.terms_acceptances where user_id = ?",
                    userId));
            counts.put("mails", update(connection, "delete from identity.mail_log where user_id = ?", userId));
            // Journal des envois et des essais de code SMS (EVO-096) : il porte le numéro de téléphone.
            counts.put("phoneChecks", update(connection, "delete from identity.phone_checks where user_id = ?", userId));
            boolean first = !target.erased();
            // Marquage testeur retiré ; test_account gardé (sans donnée personnelle, il sépare les chiffres, EVO-058).
            try (PreparedStatement erase = connection.prepareStatement("""
                    update identity.profiles
                    set status = 'erased', display_name = ?, email = null, photo_id = null, photo_url = null, bio = '',
                        teacher_id = null, last_seen_at = null, disabled_at = null, under_15 = false,
                        adult_declared_at = null, tester = false, tester_since = null, admin_rank = null,
                        self_deactivated_at = null, native_language = null,
                        phone = null, phone_pending = null, phone_verified_at = null,
                        analytics_consent = false, analytics_consent_at = null, certificate_deadline_at = null,
                        erased_at = coalesce(erased_at, now()), updated_at = now()
                    where id = ?
                    """)) {
                erase.setString(1, AccountRules.ERASED_NAME);
                erase.setObject(2, userId);
                erase.executeUpdate();
            }
            counts.put("profile", first ? "erased" : "already_erased");
            if (first) {
                db.record(connection, "identity.account_erased", "account", userId,
                        target.is("learner") ? userId : null, requestId, Map.of("role", target.role()));
            }
            return counts;
        });
    }

    /** Compte « À traiter » de l'administration (cloche, EVO-011). */
    record Counts(int deletionsWaiting, int deletionsFailed) {}

    Counts counts() {
        return db.read("count deletions", connection -> {
            try (PreparedStatement query = connection.prepareStatement("""
                    select count(*) filter (where status = 'waiting'), count(*) filter (where status = 'failed')
                    from identity.account_deletions where status in ('waiting', 'failed')
                    """); ResultSet rows = query.executeQuery()) {
                rows.next();
                return new Counts(rows.getInt(1), rows.getInt(2));
            }
        });
    }

    private String write(Map<String, Object> value) {
        try {
            return json.writeValueAsString(value);
        } catch (JsonProcessingException error) {
            throw new IllegalStateException("Étape non sérialisable", error);
        }
    }

    private static java.sql.Array uuidArray(Connection connection, Set<UUID> ids) throws SQLException {
        return connection.createArrayOf("uuid", ids.toArray());
    }

    private static Set<UUID> ids(Connection connection, String sql, Object... values) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement(sql)) {
            bind(query, values);
            try (ResultSet rows = query.executeQuery()) {
                Set<UUID> ids = new LinkedHashSet<>();
                while (rows.next()) ids.add(rows.getObject(1, UUID.class));
                return ids;
            }
        }
    }

    private static int update(Connection connection, String sql, Object... values) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement(sql)) {
            bind(statement, values);
            return statement.executeUpdate();
        }
    }

    private static void bind(PreparedStatement statement, Object... values) throws SQLException {
        for (int index = 0; index < values.length; index++) {
            Object value = values[index];
            if (value instanceof java.sql.Array array) statement.setArray(index + 1, array);
            else if (value == null) statement.setNull(index + 1, java.sql.Types.VARCHAR);
            else statement.setObject(index + 1, value);
        }
    }
}
